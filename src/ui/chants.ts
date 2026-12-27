/* Incantations (the proof-of-work engine's tasks) and the Chronicle (the transaction queue),
 * told in the realm's words. Both are live views over the borrowed ledger modules. */
import { h, clear, toast, keepFocus } from '../core/dom';
import { pow, type PowTask } from '../pow/pow';
import { txq, type TxJob } from '../wallet/queue';
import { live } from '../chain/live';
import { retell, retellError, secondsAsTime, bellsAsTime, agoMs, beastName } from '../lore';
import { bellSeconds } from '../core/bells';
import { OPENING_BITS, ageForBits } from '../pow/work';
import { dayTurns, rigKind } from '../game/daily';
import { empire } from '../game/empire';
import { AGAIN_MS, canRetry } from '../game/actions';
import { wallet } from '../wallet/wallet';
import { leader } from '../core/leader';
import { audio } from '../core/audio';
import { proclaim } from './omens';

const KIND: Record<PowTask['kind'], [string, string]> = {
  build: ['Summoning chant', 'var(--gold)'], mine: ['Delving chant', 'var(--root)'], refine: ['Brewing chant', '#7dffb0'], raid: ['Plunder chant', 'var(--ember)'],
};
/** What each chant is for, so a summoning's drawn circle, or the sheaf before, never reads as this chant done. */
const lead = (t: PowTask) => (t.daily ? `Day ${t.daily.step} of ${t.daily.of}` : t.kind === 'raid' ? 'Through their ward' : 'Circle drawn');

function fmtRate(r: number) { return r >= 1e9 ? `${(r / 1e9).toFixed(1)} G` : r >= 1e6 ? `${(r / 1e6).toFixed(1)} M` : r >= 1e3 ? `${(r / 1e3).toFixed(0)} k` : `${Math.round(r)}`; }

/* ── How long a chant takes, told plainly ─────────────────────────────
 * Summoning and plunder: the ledger lowers the chant's bar with every bell (pow.required), whether or not
 * Wyrmhodl is open. A closed tab loses nothing: once the bar has fallen to what this device finds in moments,
 * the chant is ripe, and on return it is finished in moments. An open tab only adds luck. The one thing that
 * needs the page is the final word, so a ripe chant waits for its warden.
 * Delving and brewing: the same work each day, sung here in a minute or a few, and only good until the day
 * turns. A closed tab sings nothing, so that one does need the page. */

let felt = 0, feltAt = 0;
/** Tries a second this device manages, felt over about half a minute. Before it has chanted (or while another
 * tab does the chanting), what its threads usually manage, as the chant engine itself assumes. */
function strength(): number {
  const now = Date.now();
  if (pow.rate > 0) { felt += (pow.rate - felt) * (felt && feltAt ? Math.min(1, (now - feltAt) / 30_000) : 1); feltAt = now; }
  return felt || pow.settings.threads * 2.5e6;
}

/** The leading zero bits this device finds within about a minute: a chant whose bar has fallen that far is ripe. */
export function quickBits(): number { return Math.max(1, Math.min(OPENING_BITS, Math.floor(Math.log2(strength() * 60)))); }

/** Bells until a chant is ripe: its bar falls to the best chant already found, or to one found in moments. */
export function bellsToRipe(t: PowTask): number { return pow.blocksUntil(t, Math.max(t.best?.bits ?? 0, quickBits())); }

/** A wait, roughly, as a person says it: "~40 min", "~9 h", "~2 days" (hours and days as secondsAsTime has them). */
export function roughWait(bells: number): string { return roughly(Math.max(0, bells) * bellSeconds()); }
function roughly(s: number): string {
  const m = s / 60;
  if (m < 1.5) return '~1 min';
  if (m < 10) return `~${Math.round(m)} min`;
  if (m < 50) return `~${Math.round(m / 5) * 5} min`;
  if (m < 90) return '~1 h';
  return '~' + secondsAsTime(s);
}

/** Daily work expires. Only compare a measured rate for this specific
 * chant with the remaining time on the ledger's clock. Its length is an
 * average, not a deterministic countdown. */
export function dailyPace(work: number, rate: number, deadline: number, now: number): string {
  if (now >= deadline) return 'the day has turned. Reading the new day…';
  const due = 'before the day turns at ' + dayTurns(deadline);
  if (!(rate > 0)) return 'measuring the pace… Keep this page open ' + due;
  const average = work / rate;
  if (average * 1000 >= deadline - now)
    return 'time is short at this pace. Keep this page open for a chance to finish ' + due;
  const duration = average < 30 ? 'under a minute' : roughly(average).slice(1);
  return (average < 30 ? '' : 'about ') + duration + ' on average, ' + due;
}

/** About how long a chant of this length takes from its first bell until it is ripe ("~40 min"). */
export function chantTime(range: number): string { return roughWait(ageForBits(quickBits(), range)); }

/** When a wait ends, as a person says it: "this evening", "late tonight", "tomorrow morning", "Friday night". */
export function whenAfter(bells: number, now = new Date()): string {
  const at = new Date(now.getTime() + Math.max(0, bells) * bellSeconds() * 1000);
  const hr = at.getHours();
  const part = hr < 5 ? 'night' : hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : hr < 21 ? 'evening' : 'night';
  const day = (d: Date) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 864e5);
  const days = day(at) - day(now);
  if (days <= 0) return hr < 5 ? 'before dawn' : part === 'night' ? 'tonight' : `this ${part}`;
  if (days === 1) return hr < 5 ? 'late tonight' : `tomorrow ${part}`;
  if (days < 7) return `${at.toLocaleDateString('en-US', { weekday: 'long' })} ${part}`;
  return `in ${days} days`;
}

/** "ripe in ~40 min", or for a longer wait "ripe this evening (~9 h)". */
export function ripeWhen(bells: number): string {
  return bells * bellSeconds() < 90 * 60 ? `ripe in ${roughWait(bells)}` : `ripe ${whenAfter(bells)} (${roughWait(bells)})`;
}

/* ── Chanting gently: one thread and no lantern (the GPU), for a phone's sake ── */

/** The chant engine's own default: half the device's threads, up to eight. */
const FULL_THREADS = Math.max(1, Math.min(8, Math.floor((typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) / 2)));
const isGentle = () => pow.settings.threads <= 1 && pow.settings.engine === 'cpu';
function chantGently(on: boolean) { pow.save(on ? { threads: 1, engine: 'cpu' } : { threads: FULL_THREADS, engine: 'auto' }); }
// Only the signing tab chants, and the engine reads its settings once: when another tab changes how hard
// to chant, this one follows (saving only a difference, so two tabs never echo each other).
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== 'wyrmhold.chant' || !e.newValue) return;
  try {
    const s = JSON.parse(e.newValue) as { threads?: number; engine?: 'auto' | 'cpu' | 'gpu' };
    if (s.threads && s.engine && (s.threads !== pow.settings.threads || s.engine !== pow.settings.engine)) pow.save({ threads: s.threads, engine: s.engine });
  } catch { /* not a setting this tab can read */ }
});

/** The queue can be waiting on a read, another rite or the warden. Breath
 * is only one of those reasons. Use the same words in both panels. */
function waitForRite(j: TxJob) {
  const reason = j.waitReason || '';
  if (reason.startsWith('charging ')) return 'gathers breath ' + reason.slice(9);
  if (reason === 'soulstone sealed') return 'waits for you to unseal your soulstone';
  if (reason === 'reading the ledger') return 'waits for a fresh reading of your Hold';
  if (reason === 'next bell') return 'waits for the next bell';
  if (['signing', 'behind another action', 'previous action landing'].includes(reason)) return 'waits for the previous rite';
  return reason ? 'waits · ' + retellError(reason) : 'waits';
}

function chantState(t: PowTask, met: boolean, left: number, now: number) {
  const day = t.daily;
  const job = t.jobId && txq.jobs.find(j => j.id === t.jobId);
  if (t.status === 'submitting' && job && (job.status === 'pending' || job.status === 'signing'))
    return job.status === 'pending' ? 'spoken. Waiting for the ledger to confirm it.' : 'being sealed…';
  if (day && now >= day.deadline) return 'the day has turned. Reading the new day…';
  if (empire.players.get(t.playerId)?.restored) return 'last seen. Waiting for a fresh reading of your Hold.';
  if (job && job.status === 'waiting') return waitForRite(job);
  if (t.status === 'submitting') return 'waiting to be spoken…';
  const due = day ? ` before the day turns at ${dayTurns(day.deadline)}` : '';
  if (wallet.state === 'locked') return 'unseal your soulstone to continue' + due;
  if (!live.height || live.state !== 'live') return 'waiting for the bells to return' + due;
  if (t.waits) {
    if (t.kind === 'raid') return `waits: ${t.waits}. Fell it to open the ward.`;
    return `waits: ${t.waits}. It must land${due}.`;
  }
  if (t.holdUntil && t.holdUntil > live.height)
    return `checks again in about ${bellsAsTime(t.holdUntil - live.height)}${t.error ? ' · ' + retellError(t.error) : ''}`;
  if (!leader.isLeader) return 'another tab leads the chants. Keep that tab open' + due;
  if (!pow.settings.enabled && !met) return 'chanting is paused' + due;
  if (met && !pow.settings.autoSubmit) return 'ready. Automatic completion is off.';
  if (t.status === 'failed' || (t.error && !t.holdUntil)) return 'interrupted' + (t.error ? ' · ' + retellError(t.error) : '');
  if (day && !met) return dailyPace(day.work, t.workers || pow.gpu.task === t.id ? t.rate : 0, day.deadline, now);
  return met || left <= 0 ? 'ripe: finishing…' : Number.isFinite(left) ? ripeWhen(left) : 'listening for the bells…';
}

export function chantsPanel(unseal?: () => void) {
  const list = h('ul', { class: 'list', style: { gap: '12px' } });
  const meta = h('span', { class: 'mono faint', style: { fontSize: '11px' } });
  const pace = (on: boolean, label: string, title: string) => h('button', { type: 'button', class: 'chip', title, onclick: () => { chantGently(on); mark(); } }, label);
  const gently = pace(true, 'Chant gently', 'Uses less of this device: cooler, and kinder to a phone. Chants may ripen a little later.');
  const fully = pace(false, 'Chant with all my strength', 'Uses this device’s spare strength: a lucky chant lands sooner, and a phone may grow warm.');
  const open = h('button', { type: 'button', class: 'btn small', onclick: unseal }, 'Unseal soulstone');
  const resume = h('button', { type: 'button', class: 'btn small', onclick: () => pow.save({ enabled: true }) }, 'Resume chanting');
  const paceControls = h('div', { class: 'chips', role: 'group', 'aria-label': 'How hard this device chants while Wyrmhodl is open', style: { marginTop: '8px' } }, gently, fully);
  // built once and only marked, so a press never loses its focus to a repaint
  const mark = () => { for (const [b, on] of [[gently, isGentle()], [fully, !isGentle()]] as const) if (b.getAttribute('aria-pressed') !== String(on)) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } };
  const el = h('section', { class: 'glass panel', 'aria-label': 'Incantations' },
    h('div', { class: 'row between', style: { marginBottom: '10px' } }, h('h2', { class: 'display', style: { fontSize: '19px' } }, 'Incantations'), meta), list,
    // the truth about time (see above): a closed Wyrmhodl loses nothing, an open one only adds luck
    h('p', { class: 'faint chant-truth', style: { margin: '10px 0 0', fontSize: '12px' } },
      'Summoning and plunder chants ripen even while Wyrmhodl is closed: come back to finish them in moments. Delving and brewing are sung only here, and must land before the day turns.'),
    paceControls, open, resume);
  mark();
  let sig = '', deadline = 0, timer = 0;
  const paint = () => {
    const tasks = pow.active.filter((t) => t.account >= 0);
    const now = live.now();
    const nextDeadline = Math.min(...tasks.map(t => t.daily && t.daily.deadline > now ? t.daily.deadline : Infinity));
    if (deadline !== nextDeadline) {
      clearTimeout(timer);
      deadline = nextDeadline;
      if (Number.isFinite(deadline)) timer = window.setTimeout(() => { deadline = 0; paint(); }, Math.min(deadline - now + 10, 86_400_000));
    }
    const current = tasks.some(t => !t.daily || t.daily.deadline > now);
    open.hidden = !current || !unseal || wallet.state !== 'locked';
    resume.hidden = !current || pow.settings.enabled || !wallet.unlocked;
    paceControls.hidden = !current || !wallet.unlocked || !pow.settings.enabled;
    // the rate is for the curious; the warden only needs to know the Hold is singing
    const singing = pow.rate && wallet.unlocked && pow.settings.enabled && leader.isLeader &&
      tasks.some(t => t.status === 'hashing' && (!t.daily || now < t.daily.deadline)) ? (isGentle() ? 'singing softly…' : 'singing…') : '';
    if (meta.textContent !== singing) meta.textContent = singing;
    meta.title = pow.rate ? `${fmtRate(pow.rate)} chants a second, on this device` : '';
    // An empty panel only explains itself: it shows once a chant is sounding.
    el.hidden = !tasks.length;
    if (!tasks.length) { if (sig) clear(list); sig = ''; return; }
    const rows = tasks.map((t) => {
      const [name, color] = KIND[t.kind];
      const left = live.height ? bellsToRipe(t) : Infinity;
      const met = t.status === 'submitting' || pow.met(t), ripe = met || (!t.daily && left <= 0);
      // a timed bar fills with the bells, steady whatever luck the open tab has; a daily one with the
      // chance that the tries made so far would have found it
      const pct = ripe ? 100 : live.height ? Math.min(99, Math.floor(pow.ripeness(t, quickBits()) * 100)) : 0;
      const state = chantState(t, met, left, now);
      const what = retell(t.label).replace(/^[^·]*chant · /i, '').replace(/ · chant of \d+$/, '');
      const note = `${lead(t)} · ${state}`;
      return { name, color, what, pct, note, expired: !!t.daily && now >= t.daily.deadline };
    });
    // repaint only when what is shown changes: the engine reports many times a second
    const next = JSON.stringify(rows);
    if (next === sig) return;
    sig = next;
    clear(list);
    for (const r of rows) {
      list.append(h('li', { class: 'chant' },
        h('div', { class: 'top' }, h('span', null, r.name, h('span', { class: 'faint' }, ' · ' + r.what)), r.expired ? null : h('span', { class: 'mono faint', style: { fontSize: '12px' }, 'aria-hidden': 'true' }, `${r.pct}%`)),
        r.expired ? null : h('span', { class: 'bar', role: 'progressbar', 'aria-label': `${r.name} · ${r.what}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(r.pct), 'aria-valuetext': `${r.pct}% · ${r.note}` }, h('i', { style: { width: Math.max(4, r.pct) + '%', background: r.color } })),
        h('span', { class: 'faint', style: { fontSize: '12px' } }, r.note)));
    }
  };
  const offs = [pow.onChange(() => { paint(); mark(); }), empire.onChange(paint), live.onBlock(paint), live.onState(paint), wallet.onChange(paint),
    leader.onChange(paint), txq.onChange(paint), () => clearTimeout(timer)];
  paint();
  return { el, dispose: () => offs.forEach((f) => f()) };
}

/* ── A chant sung to its end, told once ───────────────────────────────
 * main.ts's herald hands every chant that lands here. A beast that wakes is a moment (a banner, and a word for
 * screen readers, whom a freshly drawn banner does not reach); a sheaf delved or brewed is one plain herald.
 * The same kind is told at most once a minute and a half: on a fast sky they land every few bells. */

let news: HTMLElement | null = null;
/** Say something once to a screen reader, politely, through a region that was there before the words. */
function say(text: string) {
  if (!news) { news = h('div', { class: 'chant-news', role: 'status', 'aria-live': 'polite', style: { position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' } }); document.body.append(news); }
  const n = news;
  n.textContent = '';
  setTimeout(() => { n.textContent = text; }, 150);
}

/** The beast or hallow a chant was sung for, when this tab knows it. */
function beastOf(j: TxJob) {
  const id = String((j.msgs[0]?.value as { structId?: unknown } | undefined)?.structId ?? '');
  return j.playerId ? empire.players.get(j.playerId)?.structs.get(id) : undefined;
}
/** The day of delving or brewing a rite finished, from the ledger's own word on it. */
function dayDone(j: TxJob): { step: number; of: number; paid: boolean; deadline: number } | null {
  const d = j.events?.find((e) => e.type === 'EventProduction')?.data as Record<string, any> | undefined;
  const r = d?.creditedStep != null || d?.window ? d : d?.production;
  const step = Number(r?.creditedStep), of = Number(r?.production?.required), deadline = Number(r?.window?.deadline) * 1000;
  if (!Number.isInteger(step) || !Number.isInteger(of) || step < 1 || step > of || !(deadline > 0)) return null;
  return { step, of, paid: r.payout === true || r.payout === 'true', deadline };
}

const toldAt = new Map<string, number>();
export function chantSung(j: TxJob) {
  const what = retell(j.label).replace(/ · chant of \d+$/, '');
  // a crewmate's chant, sung by this device on their behalf
  if (!j.playerId || !wallet.byPlayer(j.playerId)) { toast(`${what}: sung to its end.`, 'player'); return; }
  const msg = j.msgs.map((m) => m.typeUrl).join();
  if (/StructBuildComplete/.test(msg)) {
    const beast = what.replace(/^.*chant · /i, '').replace(/^The /, '') || 'beast';
    const rig = rigKind(beastOf(j)?.type);
    if (rig) {
      proclaim(`The ${beast} is summoned`, `Wake it at your Hold to begin its first day of ${rig === 'mine' ? 'delving' : 'brewing'}.`, 'gold', { quiet: true });
      say(`Your ${beast} is summoned. Wake it at your Hold to begin its work.`);
      audio.stinger('alpha', 0.6);
      return;
    }
    proclaim(`The ${beast} wakes`, 'Your summoning is sung. It is bound to you now, and works on its own.', 'gold', { quiet: true });
    say(`Your ${beast} has woken. It is bound to you now.`);
    audio.stinger('alpha', 0.6);
    return;
  }
  // a plunder is told by the omens, from the raid itself
  if (/PlanetRaidComplete/.test(msg)) return;
  // Two consecutive days can settle either side of the turn, seconds
  // apart. A receipt without a credited day mustn't mute a later payout.
  const brew = /OreRefineryComplete/.test(msg), day = dayDone(j);
  const key = [j.playerId, brew, day?.deadline, day?.step, day?.paid].join('|');
  const now = Date.now();
  for (const [id, at] of toldAt) if (now - at >= 90_000) toldAt.delete(id);
  if (toldAt.has(key)) return;
  toldAt.set(key, now);
  const beast = beastOf(j), nm = beast ? beastName(beast.typeId).replace(/^The /, '') : brew ? 'Dawn Cauldron' : 'Root Delver';
  if (!day) { toast(`Your ${nm} chant landed. Check today’s work at your Hold.`, 'player', 6000); return; }
  if (!day.paid) {
    const next = live.now() >= day.deadline || day.step === day.of ? 'Check today’s work at your Hold.'
      : `Wake your ${nm} again once the day turns at ${dayTurns(day.deadline)}, or its run starts over.`;
    toast(`Day ${day.step} of ${day.of} is done. ${next}`, 'player', 7000);
    return;
  }
  toast(brew ? 'A sheaf of wildroot was brewed into alpha. No raider can take it now.' : 'A sheaf of wildroot came up. Wake a Dawn Cauldron to brew it before raiders take it.', 'player', 6000);
  audio.stinger('alpha', 0.5);
}

const STATUS: Record<TxJob['status'], [string, string]> = {
  queued: ['awaits', 'var(--muted)'], waiting: ['waits', 'var(--verdigris)'], signing: ['is being sealed', 'var(--gold)'], pending: ['awaits confirmation', 'var(--gold)'],
  success: ['is done', '#7dffb0'], failed: ['failed', 'var(--ember)'], cancelled: ['was let go', 'var(--faint)'],
};

/** A line the Chronicle tells beside the warden's own rites (what others did to their hold). `sig` changes
 * whenever its words or controls would. */
export interface ChronicleLine { at: number; key: string; sig: string; el: () => HTMLElement }
export interface ChronicleExtra { lines(): ChronicleLine[]; on(repaint: () => void): () => void }

export function chroniclePanel(filter: (j: TxJob) => boolean = () => true, max = 30, extra?: ChronicleExtra) {
  const list = h('ol', { class: 'list chron scroll-y', style: { gap: '6px', maxHeight: '170px' } });
  const el = h('section', { class: 'glass panel', 'aria-label': 'Chronicle', style: { display: 'flex', flexDirection: 'column' } },
    h('h2', { class: 'display', style: { fontSize: '19px', marginBottom: '8px' } }, 'Chronicle'), list);
  let last: TxJob[] = [];
  let sig = '';
  const paint = (jobs: TxJob[]) => {
    last = jobs;
    // the same rite done again and again reads as one line with a count; so does the same refusal,
    // however the rows between fell (eight taps on a full sky are one line, ×8, newest first)
    const sorted = jobs.filter(filter).slice().sort((a, b) => b.updatedAt - a.updatedAt);
    const shown: TxJob[] = [], times = new Map<TxJob, number>();
    const keys = new Map<TxJob, string>();
    const said = (j: TxJob) => { let k = keys.get(j); if (k == null) { k = j.label.replace(/ · chant of \d+$/, '') + (j.status === 'failed' ? '|' + retellError(j.error || '') : ''); keys.set(j, k); } return k; };
    for (const j of sorted) {
      const prev = shown[shown.length - 1];
      const same = j.status === 'failed' ? shown.find((s) => s.status === 'failed' && said(s) === said(j))
        : prev && prev.status === 'success' && j.status === 'success' && said(prev) === said(j) ? prev : undefined;
      if (same) { times.set(same, (times.get(same) || 1) + 1); continue; }
      if (shown.length >= max) break;
      shown.push(j);
    }
    // the warden's rites and what was done to them, interleaved, newest first
    const rows: ({ at: number; job: TxJob } | { at: number; line: ChronicleLine })[] = [...shown.map((j) => ({ at: j.updatedAt, job: j })), ...(extra ? extra.lines().map((l) => ({ at: l.at, line: l })) : [])];
    rows.sort((a, b) => b.at - a.at);
    if (rows.length > max) rows.length = max;
    // repaint only when what it says changes, so a reader or a focused button is not reset
    const now = rows.map((r) => ('job' in r ? `${r.job.id}|${r.job.status}|${times.get(r.job) || 0}|${r.job.waitReason || ''}|${r.job.error || ''}|${canRetry(r.job)}|${agoMs(r.at)}` : `${r.line.sig}|${agoMs(r.at)}`)).join('\n');
    if (now === sig && list.childElementCount) return;
    sig = now;
    // Like the chants: an empty chronicle waits out of sight until there is something to tell.
    el.hidden = !rows.length;
    keepFocus(list, () => { clear(list); for (const r of rows) list.append('job' in r ? jobRow(r.job, times.get(r.job)) : r.line.el()); });
  };
  const jobRow = (j: TxJob, n?: number) => {
    const [status, color] = STATUS[j.status];
    const word = j.status === 'waiting' ? waitForRite(j) : status;
    return h('li', null,
      h('span', { class: 'when', title: (j.height ? `Bell ${j.height} · ` : '') + new Date(j.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, agoMs(j.updatedAt)),
      h('span', null, h('span', null, retell(j.label).replace(/ · chant of \d+$/, '')), ' ', h('span', { style: { color } }, word), n ? h('span', { class: 'herald-n', style: { marginLeft: '6px' } }, `×${n}`) : null,
        j.status === 'failed' && j.error ? h('span', { style: { color: 'var(--ember-ink)' } }, ` — ${retellError(j.error)}`) : null,
        // a stale refusal is only told: sent again blind, it could ride a new Wyrm to a plundered isle
        j.status === 'failed' && canRetry(j) ? [' ', h('button', { type: 'button', class: 'btn small ghost', style: { marginLeft: '6px', minHeight: '28px' }, 'aria-label': `Again: ${retell(j.label).replace(/ · chant of \d+$/, '')}`, onclick: () => { if (canRetry(j)) txq.retry(j.id); else paint(last); } }, 'Again')] : null));
  };
  const off = txq.onChange(paint);
  const offExtra = extra?.on(() => paint(last));
  // A slot can be vacated without any change to the local queue. Retire
  // its retry button with the figure, including on another player's turn.
  const offReading = empire.onChange(() => {
    if (last.some(j => j.status === 'failed' && Date.now() - j.updatedAt <= AGAIN_MS && filter(j))) paint(last);
  });
  // "just now" ages: refresh the times twice a minute
  const tick = setInterval(() => paint(last), 30_000);
  // repaint: the filter's answer changed without the queue changing (whose rites these are)
  return { el, repaint: () => paint(last), dispose: () => { off(); offExtra?.(); offReading(); clearInterval(tick); } };
}
