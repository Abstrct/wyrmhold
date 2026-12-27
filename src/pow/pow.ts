/* The proof-of-work engine. Finds every proof your empire owes the ledger — beasts being
 * built, today's delving and brewing, raids to finish — hashes them on a pool of Web Workers,
 * and submits each proof the moment the chain will accept it (work.ts says when that is).
 *
 * Timed work (builds, raids) falls with age: nothing passes until it is down to 31 bits, then it
 * keeps falling to 4. The engine keeps the best proof found so far (the lowest score) and submits as
 * soon as the bar for the *next* block drops to meet it, so hashing a little ahead is never wasted.
 * Daily work (delving, brewing) is the same size all day, and only counts until the day turns.
 * Workers go to the tasks closest to finishing; a WebGPU device, when there is one (gpu.ts), takes
 * the hardest task it can still finish within a minute. */
import { live } from '../chain/live';
import { empire, type PlayerState } from '../game/empire';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { splitScore } from './sha';
import { MAX_SCORE, OPENING_BITS, ageForBits, bitsOf, buildChallenge, limitForBits, proofOf, raidChallenge, raidRange, scoreOf, timedBits } from './work';
import { GpuHasher } from './gpu';
import { safeEach } from '../core/util';
import { leader } from '../core/leader';
import { num } from '../chain/lcd';
import { chainId } from '../wallet/tx';

export type TaskKind = 'build' | 'mine' | 'refine' | 'raid';
export type TaskStatus = 'idle' | 'hashing' | 'submitting' | 'done' | 'failed';

export interface PowTask {
  id: string;
  kind: TaskKind;
  objectId: string;        // struct (build/mine/refine) or fleet (raid)
  planetId?: string;
  /** The 32 bytes a nonce is hashed with, in hex. Other bytes are other work. */
  challenge: string;
  blockStart: number;
  /** Timed work: the age at which its bar is lowest. 0 for daily work, whose bar never moves. */
  range: number;
  /** Daily work: the step due, of how many, the score that passes, its average tries, and when the day turns (ms). */
  daily?: { step: number; of: number; limit: bigint; work: number; deadline: number };
  account: number;
  playerId: string;
  label: string;
  /** The lowest score found so far, and the leading zero bits it has. */
  best: { score: bigint; bits: number; nonce: string; hash: string } | null;
  hashes: number;
  rate: number;            // hashes / s, smoothed
  workers: number;
  status: TaskStatus;
  jobId?: string;
  error?: string;
  /** No auto-submit before this height (after a refusal). */
  holdUntil?: number;
  /** A raid's isle owner: their Elder Wyrm, standing at home, keeps the plunder out. */
  owner?: string;
  /** Why a ripe chant is not being spoken yet (their Wyrm still guards the isle, raiders hang over ours). */
  waits?: string;
  createdAt: number;
  doneAt?: number;
  /** Missing from the last reading, without a confirmed completion. */
  interrupted?: boolean;
}

type Fn = () => void;
const SETTINGS = 'wyrmhold.chant';

export type PowEngineKind = 'auto' | 'cpu' | 'gpu';
interface PowSettings { enabled: boolean; threads: number; autoSubmit: boolean; engine: PowEngineKind; signers?: Record<string, number> }
/** The GPU lane: `available` once a WebGPU device is up; `error` says why it isn't. */
export interface GpuState { available: boolean; adapter: string; rate: number; task: string | null; error?: string }

/** Hash a timed task this many bits before it can open: the best found by then still counts. */
const AHEAD_BITS = 36;
/** The first proof worth a word: anything easier is found again in a blink. */
const FIRST_SCORE = MAX_SCORE >> 16n;

class PowEngine {
  /** The chain every challenge names; '' until the node has said. */
  private chain = '';
  tasks = new Map<string, PowTask>();
  private workers: { w: Worker; task: string | null }[] = [];
  private listeners = new Set<Fn>();
  private emitTimer = 0;
  settings: PowSettings;
  totalHashes = 0;
  rate = 0;
  private rateWindow: { t: number; n: number }[] = [];
  gpu: GpuState = { available: false, adapter: '', rate: 0, task: null };
  private gpuHasher: GpuHasher | null = null;
  private gpuOpening = false;

  constructor() {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    this.settings = { enabled: true, threads: Math.max(1, Math.min(8, Math.floor(cores / 2))), autoSubmit: true, engine: 'auto' };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(SETTINGS) || '{}')); } catch { /* defaults */ }
    if (typeof window === 'undefined') return;
    try { this.helping = new Map(JSON.parse(localStorage.getItem('wyrmhold.chant.help') || '[]')); } catch { /* none */ }
    for (const pid of this.helping.keys()) empire.watch(pid);
    empire.onChange(() => this.discover());
    const learn = () => { chainId().then((id) => { this.chain = id; this.discover(); }, () => setTimeout(learn, 5000)); };
    learn();
    // forgotten or replaced in any tab: every tab hears it, and its chants for that soulstone stop
    wallet.onForget(() => this.resetForVault());
    leader.onChange(() => this.schedule());
    live.onBlock(() => { this.tick(); });
    txq.onSettled((j) => {
      for (const t of this.tasks.values()) {
        if (t.jobId !== j.id) continue;
        if (j.status === 'success') { t.status = 'done'; t.doneAt = Date.now(); this.release(t.id); }
        else {
          // Keep the proof: it stays good for as long as its challenge does. One spoken early waits for
          // the height the ledger named; any other refusal (their Wyrm up, raiders overhead, a bar that
          // rose with the ward) holds the task a while. Read the warden again: the work may have changed.
          const opens = Number(/ripens at bell (\d+)/.exec(j.error || '')?.[1]) || 0;
          t.status = 'idle'; t.error = opens ? undefined : j.error; t.jobId = undefined;
          t.holdUntil = opens ? opens - 1 : live.height + 12;
          void empire.refresh(t.playerId);
        }
        this.emit();
      }
    });
    setInterval(() => this.sampleRate(), 1000);
  }

  onChange(f: Fn) { this.listeners.add(f); f(); return () => this.listeners.delete(f); }
  private emit() {
    if (this.emitTimer) return;
    this.emitTimer = window.setTimeout(() => { this.emitTimer = 0; safeEach(this.listeners, (f) => f()); }, 120);
  }

  save(patch: Partial<PowSettings>) {
    Object.assign(this.settings, patch);
    try { localStorage.setItem(SETTINGS, JSON.stringify(this.settings)); } catch { /* ignore */ }
    if (patch.threads != null) { for (const x of this.workers) x.w.terminate(); this.workers = []; }
    this.schedule();
    this.emit();
  }

  /** Leading zero bits a proof needs if it is included in the next block (256: far from open). */
  required(t: PowTask, height = live.height): number {
    if (t.daily) return bitsOf(t.daily.limit);
    return height ? timedBits(height + 1 - t.blockStart, t.range) : 256;
  }
  /** The highest score the next block would take; 0 while nothing would pass. */
  limit(t: PowTask, height = live.height): bigint { return t.daily ? t.daily.limit : limitForBits(this.required(t, height)); }
  /** The best proof held would pass in the next block. */
  met(t: PowTask): boolean { return !!t.best && t.best.score <= this.limit(t); }

  /** Blocks from now until a timed task's bar is down to `bits` (never before it opens). */
  blocksUntil(t: PowTask, bits: number): number {
    if (t.daily) return 0;
    return Math.max(0, t.blockStart + ageForBits(Math.min(bits, OPENING_BITS), t.range) - (live.height + 1));
  }

  /** How near a task is to being spoken, 0 to 1: a timed one by its age, a daily one by the chance that
   * the tries made so far would have found it. */
  ripeness(t: PowTask, quickBits = this.reachable()): number {
    if (t.status === 'submitting' || this.met(t)) return 1;
    if (t.daily) return 1 - Math.exp(-t.hashes / t.daily.work);
    const left = this.blocksUntil(t, Math.max(t.best?.bits ?? 0, quickBits)), age = Math.max(0, live.height + 1 - t.blockStart);
    return Number.isFinite(left) ? age / Math.max(1, age + left) : 0;
  }

  get active() { return [...this.tasks.values()].filter((t) => t.status !== 'done'); }

  /* ── Discovery: what does the empire owe? ─────────────────────────── */

  /** Guildmates whose proofs this browser grinds (player id → our signing account). The chain
   * accepts a proof from anyone the owner granted the matching Hash permission. */
  helping = new Map<string, number>();

  help(playerId: string, signer: number) {
    const fresh = !this.helping.has(playerId);
    this.helping.set(playerId, signer);
    this.saveHelping();
    if (fresh) empire.watch(playerId);
    this.discover();
  }
  private raidWatch = new Set<string>();
  stopHelping(playerId: string) {
    this.helping.delete(playerId);
    this.saveHelping();
    empire.unwatch(playerId);
    this.discover();
  }
  /** Sign one player's proofs with another key (a linked field key with the Hash permissions). */
  setSigner(playerId: string, account: number | null) {
    const m = { ...(this.settings.signers || {}) };
    if (account == null) delete m[playerId]; else m[playerId] = account;
    // Tasks already found keep their signer: let them be found again with the new one.
    for (const [id, t] of this.tasks) if (t.playerId === playerId && t.status !== 'submitting') { this.release(id); this.tasks.delete(id); }
    this.save({ signers: m });
    this.discover();
  }
  /** The soulstone was forgotten or replaced (in this tab or another): its chants stop here, unsung and
   * unspoken, and every per-vault setting (crew, signers) goes, since they name accounts of a phrase that is gone. */
  resetForVault() {
    for (const id of this.tasks.keys()) this.release(id);
    this.tasks.clear();
    const crew = [...this.helping.keys()];
    this.helping.clear();
    this.saveHelping();
    for (const pid of crew) empire.unwatch(pid);
    this.save({ signers: {} });
    this.discover();
  }
  private saveHelping() { try { localStorage.setItem('wyrmhold.chant.help', JSON.stringify([...this.helping])); } catch { /* ignore */ } }

  discover() {
    const seen = new Set<string>();
    for (const p of empire.players.values()) {
      // a warden whose soulstone was just forgotten lingers in the empire a moment: it owes us nothing now
      if (p.account >= 0 && !wallet.byPlayer(p.playerId)) continue;
      for (const t of tasksFor(p, this.chain, p.account < 0 ? this.helping.get(p.playerId) : this.settings.signers?.[p.playerId])) {
        seen.add(t.id);
        // the challenge is in the id, so a known task keeps its age and its best proof; its bar follows
        // the ledger's current numbers (a retuned catalogue, a raised ward)
        const had = this.tasks.get(t.id);
        if (!had) this.tasks.set(t.id, t);
        else {
          // A temporary gap in the warden or hallow reading can hide work
          // for a bell. Only the exact same task can resume, and a confirmed
          // completion stays retired even if a stale reading arrives later.
          if (had.interrupted) {
            had.interrupted = false;
            had.status = 'idle';
            had.doneAt = undefined;
            had.account = t.account;
            had.rate = 0;
          }
          had.range = t.range; had.waits = t.waits; if (t.daily) had.daily = t.daily;
        }
      }
    }
    // a raid's isle owner is followed while the raid lasts: the chant waits on their Elder Wyrm
    const owners = new Set([...this.tasks.values()].filter((t) => t.kind === 'raid' && seen.has(t.id) && t.owner).map((t) => t.owner!));
    for (const o of owners) if (!this.raidWatch.has(o)) { this.raidWatch.add(o); empire.watch(o); }
    for (const o of [...this.raidWatch]) if (!owners.has(o)) { this.raidWatch.delete(o); empire.unwatch(o); }
    for (const t of this.tasks.values()) if (t.kind === 'raid') t.waits = raidWaits(t);
    // A task whose condition went away (built, clock reset, raid over) retires.
    for (const [id, t] of this.tasks) {
      if (!seen.has(id) && t.status !== 'submitting') {
        if (t.status !== 'done') { t.status = 'done'; t.interrupted = true; t.doneAt = Date.now(); }
        this.release(id);
        if (Date.now() - (t.doneAt || 0) > 10 * 60_000) this.tasks.delete(id);
      }
    }
    this.schedule();
    this.emit();
  }

  /* ── Each block: submit what's ready, re-plan the workers ─────────── */

  private tick() {
    for (const t of this.tasks.values()) if (t.status !== 'done' && t.status !== 'submitting') { if (t.kind === 'raid') t.waits = raidWaits(t); this.speak(t); }
    this.schedule();
    this.emit();
  }

  /** Submit a task's best proof if the next block would take it and nothing stands in its way. */
  private speak(t: PowTask) {
    // A restored view can show yesterday’s work. Wait for the fresh
    // reading to reconcile it before putting anything in the queue.
    if (empire.players.get(t.playerId)?.restored) return;
    if (!leader.isLeader || !this.settings.autoSubmit || !this.met(t) || t.waits || (t.holdUntil && live.height < t.holdUntil)) return;
    // the day has turned: this step can no longer be paid, and the ledger would only refuse it
    if (t.daily && live.now() >= t.daily.deadline) return;
    this.submit(t);
  }

  submit(t: PowTask) {
    if (!t.best || !wallet.account(t.account)) return;
    const value: Record<string, unknown> = t.kind === 'raid'
      ? { fleetId: t.objectId, proof: t.best.hash, nonce: t.best.nonce }
      : { structId: t.objectId, proof: t.best.hash, nonce: t.best.nonce };
    const type = { build: 'MsgStructBuildComplete', mine: 'MsgStructOreMinerComplete', refine: 'MsgStructOreRefineryComplete', raid: 'MsgPlanetRaidComplete' }[t.kind];
    // A reload restores the queue separately from the chants. Let an
    // earlier completion for the same warden and subject settle first.
    if (txq.active.some(j => j.playerId === t.playerId && j.msgs.some(m =>
      m.typeUrl.endsWith(type) && (m.value.structId ?? m.value.fleetId) === t.objectId))) return;
    try {
      const job = txq.enqueue({ typeUrl: `/structs.structs.${type}`, value }, { account: t.account, playerId: t.playerId, source: 'pow', label: `${t.label} · chant of ${t.best.bits}`, front: true, maxAttempts: 2 });
      t.jobId = job.id;
      t.status = 'submitting';
      this.release(t.id);
    } catch (e) {
      t.error = (e as Error).message;
    }
    this.emit();
  }

  /** Point the worker pool at the most promising tasks. */
  private schedule() {
    // Only the signing tab hashes, and only while its vault is open: a locked vault grinds nothing.
    const active = this.settings.enabled && leader.isLeader;
    const gpuOn = active && this.settings.engine !== 'cpu';
    if (gpuOn) this.openGpu();
    const g = gpuOn ? this.gpuHasher : null;
    const want = active && !(g && this.settings.engine === 'gpu') ? this.settings.threads : 0;
    const height = live.height;
    const candidates = [...this.tasks.values()]
      .filter((t) => (t.status === 'idle' || t.status === 'hashing') && height > 0)
      .filter((t) => wallet.account(t.account))
      // a proof in hand that passes the moment its work opens needs nothing more, only its time
      .filter((t) => !this.met(t) && !(t.best && !t.daily && t.best.bits >= OPENING_BITS) && !(t.daily && live.now() >= t.daily.deadline))
      .map((t) => ({ t, req: this.required(t, height) }))
      .filter(({ req }) => req <= AHEAD_BITS || req <= this.reachable())
      .sort((a, b) => a.req - b.req || a.t.createdAt - b.t.createdAt);
    // The GPU takes the hardest task it can expect to crack within a minute (else the easiest),
    // leaving the CPU threads the rest; with a single task they share it.
    let gpuTask: string | null = null;
    if (g && candidates.length) {
      const reach = Math.log2(Math.max(1e6, g.rate || 5e8) * 60);
      gpuTask = (candidates.filter((c) => c.req <= reach).pop() ?? candidates[0]).t.id;
      if (candidates.length > 1) candidates.splice(candidates.findIndex((c) => c.t.id === gpuTask), 1);
    }
    if (g) {
      if (gpuTask) { const t = this.tasks.get(gpuTask)!; g.run(t.id, t.challenge, t.best?.score ?? FIRST_SCORE); } else g.stop();
      this.gpu.task = g.task;
    } else if (this.gpuHasher) { this.gpuHasher.stop(); this.gpu.task = null; this.gpu.rate = 0; }
    // Spread threads: each candidate gets ⌊want/n⌋, the closest get the remainder.
    const plan = new Map<string, number>();
    if (candidates.length && want) {
      const n = Math.min(candidates.length, want);
      for (let i = 0; i < want; i++) { const id = candidates[i % n].t.id; plan.set(id, (plan.get(id) || 0) + 1); }
    }
    // Grow or shrink the pool.
    while (this.workers.length < want) this.workers.push({ w: this.spawn(), task: null });
    while (this.workers.length > want) this.workers.pop()!.w.terminate();
    // Keep workers already on a planned task; reassign the rest.
    const have = new Map<string, number>();
    for (const x of this.workers) if (x.task && plan.has(x.task) && (have.get(x.task) || 0) < plan.get(x.task)!) have.set(x.task, (have.get(x.task) || 0) + 1); else if (x.task) { x.w.postMessage({ type: 'stop' }); x.task = null; }
    for (const x of this.workers) {
      if (x.task) continue;
      const next = [...plan].find(([id, k]) => (have.get(id) || 0) < k);
      if (!next) break;
      const t = this.tasks.get(next[0])!;
      have.set(t.id, (have.get(t.id) || 0) + 1);
      x.task = t.id;
      const [hi, lo] = splitScore(t.best?.score ?? FIRST_SCORE);
      x.w.postMessage({ type: 'start', taskId: t.id, challenge: t.challenge, hi, lo });
    }
    for (const t of this.tasks.values()) {
      t.workers = this.workers.filter((x) => x.task === t.id).length;
      const busy = t.workers > 0 || this.gpu.task === t.id;
      if (t.status === 'idle' && busy) t.status = 'hashing';
      if (t.status === 'hashing' && !busy) t.status = 'idle';
    }
  }

  /** Bits the pool can expect to find within about five minutes. */
  private reachable(): number { return Math.floor(Math.log2((this.rate || this.settings.threads * 2.5e6) * 300)); }

  private release(id: string) {
    for (const x of this.workers) if (x.task === id) { x.w.postMessage({ type: 'stop' }); x.task = null; }
    if (this.gpuHasher && this.gpu.task === id) { this.gpuHasher.stop(); this.gpu.task = null; this.gpu.rate = 0; }
  }

  /** Bring up the GPU lane once; without WebGPU this quietly leaves the CPU pool in charge. */
  private openGpu() {
    if (this.gpuHasher || this.gpuOpening || this.gpu.error) return;
    this.gpuOpening = true;
    void GpuHasher.open().then((g) => {
      this.gpuOpening = false;
      if (!g) { this.gpu.error = 'WebGPU unavailable'; this.emit(); return; }
      this.gpuHasher = g;
      Object.assign(this.gpu, { available: true, adapter: g.adapter });
      g.onProgress = (taskId, n, ms) => {
        this.gpu.rate = g.rate;
        this.progress(taskId, n);
        const t = this.tasks.get(taskId);
        if (t && !t.workers) t.rate = n / (ms / 1000);   // with CPU threads too, their reports add the GPU's rate
        this.emit();
      };
      g.onFound = (f) => {
        const t = this.tasks.get(f.taskId);
        if (!t) return;
        this.found(t, f.nonce, f.hash);
        if (this.met(t)) this.schedule();   // bar met: move the GPU on now, not next block
      };
      g.onFail = (why) => {
        this.gpuHasher = null;
        Object.assign(this.gpu, { available: false, rate: 0, task: null, error: why });
        this.schedule();
        this.emit();
      };
      this.schedule();
      this.emit();
    });
  }

  private progress(taskId: string, n: number) {
    const t = this.tasks.get(taskId);
    if (t) t.hashes += n;
    this.totalHashes += n;
    this.rateWindow.push({ t: performance.now(), n });
  }

  private found(t: PowTask, nonce: string, hash: string) {
    const score = scoreOf(hash);
    if (t.best && score >= t.best.score) return;
    t.best = { score, bits: bitsOf(score), nonce, hash };
    const [hi, lo] = splitScore(score);
    for (const x of this.workers) if (x.task === t.id) x.w.postMessage({ type: 'floor', taskId: t.id, hi, lo });
    if (this.gpuHasher && this.gpu.task === t.id) this.gpuHasher.run(t.id, t.challenge, score);
    if (t.kind === 'raid') t.waits = raidWaits(t);
    if (t.status !== 'submitting' && t.status !== 'done') this.speak(t);
    this.emit();
  }

  private spawn(): Worker {
    const w = new Worker(new URL('./hash.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: string; taskId: string; nonce?: string; hashes?: number; ms?: number };
      const t = this.tasks.get(m.taskId);
      if (!t) return;
      if (m.type === 'progress') {
        this.progress(t.id, m.hashes!);
        const r = m.hashes! / (m.ms! / 1000) * t.workers + (this.gpu.task === t.id ? this.gpu.rate : 0);
        t.rate = t.rate ? t.rate * 0.8 + r * 0.2 : r;
        this.emit();
      } else if (m.type === 'found') this.found(t, m.nonce!, proofOf(t.challenge, m.nonce!));
    };
    w.onerror = (e) => { console.error('[pow] worker', e.message); };
    return w;
  }

  private sampleRate() {
    const now = performance.now();
    this.rateWindow = this.rateWindow.filter((x) => now - x.t < 4000);
    const n = this.rateWindow.reduce((s, x) => s + x.n, 0);
    this.rate = this.rateWindow.length ? n / 4 : 0;
  }
}

/** The proofs one player owes, from their live state. `signer` grinds and signs for a player we
 * only watch (crew help); without it, watched players owe us nothing. */
function tasksFor(p: PlayerState, chain: string, signer?: number): PowTask[] {
  const out: PowTask[] = [];
  if (!chain || (p.account < 0 && signer == null)) return out;
  const base = { account: signer ?? p.account, playerId: p.playerId, best: null, hashes: 0, rate: 0, workers: 0, status: 'idle' as const, createdAt: Date.now() };
  const add = (t: Omit<PowTask, keyof typeof base | 'id' | 'best' | 'status'>) => out.push({ ...base, ...t, id: `${t.kind}:${t.objectId}:${t.challenge}` });
  for (const s of p.structs.values()) {
    const t = s.type;
    if (!t || s.destroyed || s.built || !s.materialized || !(s.blockStartBuild > 0)) continue;
    // an opening from another start is old news: the read under way brings the new one
    const challenge = num(s.opening?.startHeight) === s.blockStartBuild ? buildChallenge(chain, p.playerId, s.id, s.typeId, s.opening) : null;
    if (challenge) add({ kind: 'build', objectId: s.id, challenge, blockStart: s.blockStartBuild, range: t.buildDifficulty, label: `Summoning chant · ${t.type}` });
  }
  // today's delving and brewing, for whichever hallows were woken for it
  const d = p.daily;
  if (d) for (const kind of ['mine', 'refine'] as const) {
    const r = d[kind], s = p.structs.get(r.structId);
    if (!r.job || r.doneToday || !s?.type || s.destroyed || !s.built || !s.online || s.locationId !== p.planetId) continue;
    add({ kind, objectId: r.structId, planetId: p.planetId, challenge: r.job.challenge, blockStart: r.job.start, range: 0,
      daily: { step: r.job.step, of: r.of, limit: BigInt(d.limit), work: d.work, deadline: d.deadline },
      label: `${kind === 'mine' ? 'Delving' : 'Brewing'} chant · ${s.type.type}`, waits: dailyWaits(p, kind) });
  }
  // A raid: our fleet away and first in line at a planet whose raid is open (the chain also wants the
  // defender's command ship down — a proof sent before that is refused and the task waits).
  const tgt = p.target, ta = tgt?.planetAttributes || {};
  const raidStart = num(ta.blockStartRaid), range = raidRange(num(ta.planetaryShield));
  if (tgt && p.fleet && p.fleet.status === 'away' && raidStart > 0 && range > 0 && tgt.Planet.locationListStart === p.fleetId && num(tgt.Planet.raidOpening?.startHeight) === raidStart) {
    const challenge = raidChallenge(chain, p.fleetId, tgt.Planet.id, tgt.Planet.raidOpening);
    if (challenge) add({ kind: 'raid', objectId: p.fleetId, planetId: tgt.Planet.id, owner: tgt.Planet.owner, challenge, blockStart: raidStart, range, label: 'Plunder chant · their isle' });
  }
  if (signer != null && p.account < 0) for (const t of out) t.label = `${p.name}: ${t.label}`;
  return out;
}

/** Why the ledger would refuse today's proof though the chant is sound: it keeps until they are gone. */
function dailyWaits(p: PlayerState, kind: 'mine' | 'refine'): string | undefined {
  const blocker = p.daily?.[kind].proofBlock;
  if (blocker === 'under_raid' || p.planet?.Planet.locationListStart) return 'raiders hang over your isle';
  if (blocker === 'no_ore' || (kind === 'mine' ? num(p.planet?.gridAttributes?.ore) <= 0 : p.ore <= 0))
    return kind === 'mine' ? 'no wildroot is left in the ground' : 'no wildroot is left to brew';
  return undefined;
}

/** The ledger refuses a plunder while the isle's owner has an Elder Wyrm awake at home (their
 * ward holds): say so, and keep the ripe chant until it falls. Unknown owners are tried. */
function raidWaits(t: PowTask): string | undefined {
  if (t.kind !== 'raid' || !t.owner) return undefined;
  const o = empire.players.get(t.owner);
  if (!o || !o.fleet || o.fleet.status === 'away' || !o.fleet.commandStruct) return undefined;
  const w = o.structs.get(o.fleet.commandStruct);
  return w && !w.destroyed && w.online ? 'their Elder Wyrm still guards the isle' : undefined;
}

export const pow = new PowEngine();
