/* The mock ledger's judge of proofs, as structsd v0.24.0 judges them (x/structs/types/timed_work.go,
 * production_work.go, keeper/production.go). Written from the chain's own rules, never from the client's
 * code, so a proof that passes here was built right.
 *
 *   timed    summonings and raids: the bar falls with age and nothing passes before 31 bits
 *   daily    a Delver's three days and a Cauldron's six: woken, proved, rested, once a day
 *
 * `daily.work` starts so large that no chant ever lands by itself (a hold in another suite must not
 * change under its test); a check that wants one to land sets it small. Likewise a proved summoning is
 * taken, but its beast wakes only while `finishes` is set. `daily.day` and
 * `daily.deadline` can be moved to turn the day. */
import { createHash } from 'node:crypto';

const sha = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest();
const u8 = (n) => Buffer.from([n]);
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
const lp = (s) => { const b = Buffer.from(String(s)), l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
const MAX = 2n ** 64n - 1n;
const DAY = 86_400;

/** The header hash of a bell, as the opening of anything that began on it carries. */
export const headerAt = (height) => sha(Buffer.from('bell:' + height));

/** 256 less the largest k with range^k ≤ age^252, one step at a time. */
export function bitsAt(age, range) {
  if (age < 2 || range < 2) return 256;
  if (age >= range) return 4;
  const a = BigInt(age) ** 252n, r = BigInt(range);
  let k = 0, p = r;
  while (k < 252 && p <= a) { k++; p *= r; }
  return 256 - k;
}
export const raidRangeOf = (shield) => { if (shield < 25) return 0; const band = Math.min(200, shield - 25); return shield - band + Math.floor((75 * band) / 100); };

export class Work {
  constructor(ledger, now = Math.floor(Date.now() / 1000)) {
    this.ledger = ledger;
    // The suite controls when the simulated day turns. Give it a full window
    // even when the runner starts seconds before UTC midnight.
    this.daily = { work: 2 ** 44, day: Math.floor(now / DAY), deadline: now + DAY, mine: 3, refine: 6 };
    /** player id → { mine, refine }: the rig bound, its kept days, the last day done, the open job. */
    this.slots = new Map();
    /** Each proof judged: { kind, id, ok, why }. */
    this.judged = [];
    this.finishes = false;
  }
  get w() { return this.ledger.world; }

  /* ── timed ── */
  buildOpening(s) {
    const start = Number(s.structAttributes.blockStartBuild);
    return start > 0 && !(Number(s.structAttributes.status) & 2) ? { startHeight: String(start), header: headerAt(start).toString('base64') } : null;
  }
  raidOpening(pl) {
    const start = Number(pl.planetAttributes.blockStartRaid);
    return start > 0 && pl.Planet.locationListStart ? { startHeight: String(start), header: headerAt(start).toString('base64') } : null;
  }
  price(view, start, range, challenge, height) {
    const bits = bitsAt(height - start, range), open = bits <= 31;
    return { ...view, status: open ? 'eligible' : 'waiting', challenge, start, range, bits, limit: open ? MAX / (1n << BigInt(bits)) : 0n };
  }
  build(id, height = this.w.height) {
    const s = this.w.structs.get(id), start = Number(s?.structAttributes.blockStartBuild || 0);
    if (!s || !this.buildOpening(s)) return { status: 'closed' };
    const type = this.w.structTypes.find((t) => String(t.id) === s.Struct.type);
    return this.price({}, start, Number(type.buildDifficulty), sha(Buffer.from('structs/build/v1'), lp(this.w.chainId), lp(s.Struct.owner), lp(id), u64(s.Struct.type), u64(start), headerAt(start)), height);
  }
  raid(fleetId, height = this.w.height) {
    const f = this.w.fleets.get(fleetId), pl = f && this.w.planets.get(f.locationId);
    if (!pl || f.status !== 'away' || pl.Planet.locationListStart !== fleetId || !this.raidOpening(pl)) return { status: 'closed' };
    const start = Number(pl.planetAttributes.blockStartRaid);
    return this.price({}, start, raidRangeOf(Number(pl.planetAttributes.planetaryShield)), sha(Buffer.from('structs/raid/v1'), lp(this.w.chainId), lp(fleetId), lp(pl.Planet.id), u64(start), headerAt(start)), height);
  }

  /** Open (or shut) the raid over an isle, as the ledger does when its Wyrm stops guarding it: the events. */
  openRaid(pl, on = true) {
    const id = pl.Planet.id, fleetId = pl.Planet.locationListStart, start = on ? this.w.height : 0;
    pl.planetAttributes.blockStartRaid = String(start);
    const v = on ? this.raid(fleetId) : { status: 'closed' };
    return [{ type: 'EventPlanetAttribute', key: 'planetAttributeRecord', data: { attributeId: `10-${id}`, value: String(start) } },
      { type: 'EventWork', fields: { action: on ? 'opened' : 'closed', job: { category: 'raid', objectId: fleetId, planetId: id, status: v.status, proofVersion: 1, challenge: v.challenge?.toString('base64') ?? null, height: String(this.w.height), startHeight: String(start) } } }];
  }

  /* ── daily ── */
  rigOf(pid, kind) {
    const planet = this.w.players.get(pid)?.Player.planetId;
    return [...this.w.structs.values()].find((s) => s.Struct.owner === pid && s.Struct.locationId === planet && s.Struct.type === (kind === 'mine' ? '14' : '15') && !(Number(s.structAttributes.status) & 32));
  }
  slot(pid, kind) {
    if (!this.slots.has(pid)) this.slots.set(pid, {});
    const own = this.slots.get(pid);
    if (!own[kind]) {
      const rig = this.rigOf(pid, kind);
      own[kind] = { structId: '', kept: 0, solved: null, attempt: 0, job: null };
      // a fixture's waking rig was woken a few bells ago, for its first day
      if (rig && Number(rig.structAttributes.status) & 4) this.open(pid, kind, rig, this.w.height - 3);
    }
    const s = own[kind];
    // the day turned: an open job lapses, its rig sleeps, and a day missed loses the run
    if (s.job && s.job.day !== this.daily.day) { this.sleep(s.structId); s.job = null; }
    return s;
  }
  steps(s) { return s.solved != null && this.daily.day - s.solved <= 1 ? s.kept : 0; }
  sleep(id) { const x = this.w.structs.get(id); if (x) { const v = Number(x.structAttributes.status) & ~4; x.structAttributes.status = String(v); x.structAttributes.isOnline = false; } }
  open(pid, kind, rig, start) {
    const s = this.slots.get(pid)[kind], step = this.steps(s) + 1, k = kind === 'mine' ? 1 : 2;
    Object.assign(s, { structId: rig.Struct.id, attempt: s.attempt + 1 });
    const challenge = sha(Buffer.from('structs/production/v1'), lp(this.w.chainId), u8(k), lp(pid), lp(rig.Struct.locationId), lp(rig.Struct.id), u64(this.daily.day), u8(step), u64(s.attempt), u64(start), u64(this.daily.work), headerAt(start));
    s.job = { day: this.daily.day, step, start, work: this.daily.work, challenge };
  }
  window() {
    const d = this.daily, limit = MAX / BigInt(d.work);
    return { chainId: this.w.chainId, version: 1, height: String(this.w.height), day: String(d.day), deadline: String(d.deadline), work: String(d.work), limit: String(limit), rules: { work: String(d.work), windowSeconds: DAY, mineSteps: d.mine, refineSteps: d.refine }, requiredBits: 64 - limit.toString(2).length };
  }
  view(pid, kind) {
    const s = this.slot(pid, kind), solved = s.solved === this.daily.day, rig = this.w.structs.get(s.structId);
    const p = this.w.players.get(pid), pl = this.w.planets.get(p?.Player.planetId), ore = kind === 'mine' ? Number(pl?.gridAttributes?.ore || 0) > 0 : Number(p?.gridAttributes.ore) > 0;
    const raided = !!pl?.Planet.locationListStart;
    const v = { playerId: pid, structId: rig ? s.structId : '', planetId: rig ? rig.Struct.locationId : '', kind: kind === 'mine' ? 1 : 2, required: this.daily[kind], progress: this.steps(s), solvedToday: solved, online: !!s.job, solvedDay: String(s.solved ?? 0), hasSolved: s.solved != null, attempt: String(s.attempt), job: null, nextStep: solved ? 0 : this.steps(s) + 1, activationBlocker: solved ? 'solved_today' : !rig ? 'unbound' : ore ? '' : 'no_ore', submissionBlocker: 'inactive', underRaid: raided, hasOre: ore, powerChecked: false, firstLegalHeight: '0' };
    if (s.job) Object.assign(v, { activationBlocker: 'active', submissionBlocker: raided ? 'under_raid' : ore ? '' : 'no_ore', firstLegalHeight: String(s.job.start + 1), job: { day: String(s.job.day), startHeight: String(s.job.start), step: s.job.step, work: String(s.job.work), challenge: s.job.challenge.toString('base64'), version: 1 } });
    return v;
  }
  production(pid) { const mine = this.view(pid, 'mine'), refine = this.view(pid, 'refine'); return { window: this.window(), mine, refine }; }

  /* ── what a rite does ── */
  passes(challenge, limit, proof, nonce) {
    if (!/^[0-9a-f]{64}$/.test(proof) || !/^(0|[1-9]\d{0,19})$/.test(nonce)) return false;
    const digest = sha(challenge, u64(nonce));
    return digest.toString('hex') === proof && digest.readBigUInt64BE(0) <= limit;
  }
  /** Play one message at the next bell: null when it is none of this judge's business, else
   * { code, log } for a refusal or { events } for what it did. */
  play(m) {
    const type = m.type.split('.').pop(), [, , id, proof, nonce] = [0, 1, m.f[2], m.f[3], m.f[4]], height = this.w.height + 1;
    const no = (log, code = 1800) => { this.judged.push({ type, id, ok: false, why: log }); return { code, log: `failed to execute message; message index: 0: ${log}` }; };
    const yes = (events = []) => { this.judged.push({ type, id, ok: true }); return { events }; };
    const timed = (v, what) => (v.status === 'closed' ? no(`work failure for input () when trying to ${what} on struct ${id}: no_open_job`)
      : v.status === 'waiting' ? no(`work failure for input (${v.challenge.toString('hex')}) when trying to ${what} on struct ${id}: not_open until height ${this.opens(v)}`)
      : this.passes(v.challenge, v.limit, proof, nonce) ? null : no(`work failure for input (${v.challenge.toString('hex')}) when trying to ${what} on struct ${id}: proof_rejected`));
    if (type === 'MsgPlanetRaidComplete') return timed(this.raid(id, height), 'raid') || (this.judged.push({ type, id, ok: true }), null);
    if (type === 'MsgStructBuildComplete') {
      const bad = timed(this.build(id, height), 'build'); if (bad) return bad;
      if (!this.finishes) return yes();
      const s = this.w.structs.get(id), rig = s.Struct.type === '14' || s.Struct.type === '15', v = rig ? 3 : 7;
      Object.assign(s.structAttributes, { status: String(v), blockStartBuild: '0', isBuilt: true, isOnline: !rig });
      return yes([this.statusEvent(id, v), { type: 'EventStruct', key: 'structure', data: { id, owner: s.Struct.owner } }]);
    }
    const s = this.w.structs.get(id), kind = s?.Struct.type === '14' ? 'mine' : s?.Struct.type === '15' ? 'refine' : null;
    if (!kind) return null;
    const pid = s.Struct.owner, slot = this.slot(pid, kind);
    if (type === 'MsgStructActivate') {
      if (slot.solved === this.daily.day) return no(`struct (${id}) is solved_today but must be next_window for activate`, 1250);
      if (slot.job) return no(`struct (${id}) is online but must be offline for activation`, 1250);
      this.open(pid, kind, s, this.w.height);
      const v = Number(s.structAttributes.status) | 4; Object.assign(s.structAttributes, { status: String(v), isOnline: true });
      return yes([this.statusEvent(id, v), this.productionEvent(pid, kind, 'activated')]);
    }
    if (type === 'MsgStructDeactivate') { this.sleep(id); slot.job = null; return yes([this.statusEvent(id, 3), this.productionEvent(pid, kind, 'cancelled')]); }
    if (type !== (kind === 'mine' ? 'MsgStructOreMinerComplete' : 'MsgStructOreRefineryComplete')) return null;
    if (!slot.job) return no(`struct (${id}) is stale but must be live for production`, 1250);
    if (!this.passes(slot.job.challenge, MAX / BigInt(slot.job.work), proof, nonce)) return no(`work failure for input (${slot.job.challenge.toString('hex')}) when trying to ${kind} on struct ${id}: proof_rejected`);
    const step = slot.job.step, paid = step === this.daily[kind], p = this.w.players.get(pid), pl = this.w.planets.get(p.Player.planetId);
    const events = [];
    if (paid && kind === 'mine') { p.gridAttributes.ore = String(Number(p.gridAttributes.ore) + 1); pl.gridAttributes.ore = String(Number(pl.gridAttributes.ore) - 1); events.push({ type: 'EventOreMine', key: 'eventOreMineDetail', data: { playerId: pid, amount: '1' } }); }
    if (paid && kind === 'refine') { p.gridAttributes.ore = String(Number(p.gridAttributes.ore) - 1); p.playerInventory.rocks.amount = String(Number(p.playerInventory.rocks.amount) + 1_000_000); events.push({ type: 'EventAlphaRefine', key: 'eventAlphaRefineDetail', data: { playerId: pid, amount: '1' } }); }
    Object.assign(slot, { solved: this.daily.day, kept: step % this.daily[kind], job: null });
    this.sleep(id);
    return yes([...events, this.statusEvent(id, 3), this.productionEvent(pid, kind, 'credited', step, paid)]);
  }
  opens(v) { let a = 2; while (bitsAt(a, v.range) > 31) a++; return v.start + a; }
  statusEvent(id, value) { return { type: 'EventStructAttribute', key: 'structAttributeRecord', data: { attributeId: `1-${id}`, value: String(value) } }; }
  productionEvent(pid, kind, action, creditedStep = 0, payout = false) { return { type: 'EventProduction', key: 'production', data: { window: this.window(), production: this.view(pid, kind), creditedStep, payout, action } }; }
}
