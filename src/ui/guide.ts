/* The Warden's Path: a living tutorial. Ysolde, a grey owl spirit, walks a new warden from soulstone
 * to first strike. Every step is judged from the warden's real state on the ledger (or a rite that
 * landed), so it can never be "faked" past — and a warden who arrives already strong finds the early
 * steps already lit. "Show me" carries you to the right place and makes the right control glow. */
import { h, clear } from '../core/dom';
import { ROUTE_EVENT, go, here as whereNow } from '../core/nav';
import { portrait } from './portrait';
import { wallet } from '../wallet/wallet';
import { empire, type PlayerState } from '../game/empire';
import { buildBlock } from '../game/actions';
import { rigDay } from '../game/daily';
import { typeOf } from '../data/catalogue';
import { txq } from '../wallet/queue';
import { audio } from '../core/audio';
import { enlisting } from '../game/enlist';
import { live } from '../chain/live';
import { freeCircle, omenSight, playerName, skyFull } from '../realm';
import { longAsleep, alive, blowsWord, exposure, guardsOf, inRealm, kinds, raidOdds, wardKeeper, warbandKnown, type RaidOdds } from '../game/war';

interface Step {
  id: string;
  title: string;
  say: string;                // Ysolde's words while the step waits
  do: string;                 // the plain thing to do, always shown
  done?: string;              // her words when it lands
  route: string;              // where "Show me" goes
  glow?: string;              // data-tut target to make glow
  alt?: string[];             // data-tut targets standing in for the glow when it is not on screen (a list to choose from)
  aim?: string;               // the target's name, as Ysolde says it ("Ysolde points to Summon")
  test: (p: PlayerState | null) => boolean;
  slow?: boolean;             // ripens over many bells: the path may walk on
  ready?: (p: PlayerState | null) => boolean; // not possible yet: the path walks on and comes back
}

const HIDE_KEY = 'wyrmhold.path.hidden';
/** Each warden walks their own path: remembered moments are kept per warden sigil. */
const flagsKey = () => `wyrmhold.path.${wallet.active?.playerId || wallet.active?.address || 'unbound'}`;
let flagsFor = '';
let flags: Record<string, boolean> = {};
function loadFlags() {
  const k = flagsKey();
  if (k === flagsFor) return;
  // Binding a soulstone and swearing move the same warden from 'unbound' to an address to a
  // sigil: carry the moments already walked along, and keep celebrating what lands next.
  const same = !!flagsFor && (flagsFor.endsWith('.unbound') || flagsFor === `wyrmhold.path.${wallet.active?.address}`);
  let loaded: Record<string, boolean> = {};
  try {
    const saved = JSON.parse(localStorage.getItem(k) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) loaded = saved;
  } catch { /* a lost reading starts with the steps the sky can confirm */ }
  flagsFor = k;
  // only a warden sworn this very visit keeps the fanfare going; a restored one starts quiet
  if (same) { flags = { ...flags, ...loaded }; save(); lastSig = ''; if (!enlisting.current) ready = false; return; }
  flags = loaded;
  walkedAt = 0;
  lastSig = ''; lastSaid = ''; ready = false;
}
const save = () => { try { localStorage.setItem(flagsKey(), JSON.stringify(flags)); } catch { /* memory only */ } };

/** Screens call this when the warden does something the path watches for. */
export function markPath(id: string) { loadFlags(); if (!flags[id]) { flags[id] = true; save(); paintSoon(); } }
/** Whether a watched moment of the path has happened (e.g. the warden has met their Wyrm). */
export function pathHas(id: string) { loadFlags(); return !!flags[id]; }

const owns = (p: PlayerState | null, type: number, built = false) => !!p && [...p.structs.values()].some((s) => s.typeId === type && !s.destroyed && (!built || s.built));

/** Their Delver has been woken for its daily work at least once. */
const delved = (p: PlayerState | null) => !!p?.daily && (!!p.daily.mine.job || p.daily.mine.doneToday || p.daily.mine.kept > 0);

function canSummon(p: PlayerState | null, id: number) {
  const kind = typeOf(id);
  return !!p && !!kind && !buildBlock(p, kind) && !!freeCircle(p, kind);
}

function delverDay(p: PlayerState | null) {
  const rig = p && [...p.structs.values()].find(s => s.typeId === 14 && s.locationId === p.planetId && !s.destroyed);
  return p && rig ? rigDay(p, rig) : null;
}

/** Use the same daily requirements as the Hold, including after a retune. */
export function wakeDays(kind: 'mine' | 'refine') {
  const count = empire.commander?.daily?.[kind].of ?? (kind === 'mine' ? 3 : 6);
  return count === 1 ? 'once' : `${count} days running`;
}

const STEPS: Step[] = [
  { id: 'stone', title: 'Bind your soulstone', route: '/', glow: 'begin', aim: 'Swear the oath',
    say: 'Hoo. A new light on the old wind. First you need a soulstone: your name in the sky, sealed to this browser.',
    do: 'Press “Swear the oath” to begin.',
    done: 'There. The stone is warm. It knows your hand now.', test: () => wallet.state !== 'empty' },
  { id: 'oath', title: 'Swear to a coven', route: '/', glow: 'begin', aim: 'Swear the oath',
    say: 'No warden survives alone up here. A coven lends you a leyline until your own springs run.',
    do: 'Press “Swear the oath”, name your warden and choose a coven.',
    done: 'Sworn. The coven’s scribe has written you in.', test: () => !!wallet.active?.playerId },
  { id: 'isle', title: 'Seek your isle', route: '/hold', glow: 'seek', aim: 'Seek Isle',
    say: 'Somewhere below the clouds drifts a shard with no one on it. Something old will hatch there to meet you.',
    do: 'Press Seek Isle in the bar at the bottom.',
    done: 'Feel that? Your isle. And listen: the egg is cracking.', test: (p) => !!p?.planetId },
  { id: 'wyrm', title: 'Meet your Elder Wyrm', route: '/hold', glow: 'wyrm', aim: 'your Elder Wyrm',
    say: 'Your Elder Wyrm is bound to you alone. Every raid you ride, you ride on its back.',
    do: 'Choose your Elder Wyrm on the isle or in the beast list.',
    done: 'It knows your scent now. Guard it: if it falls mid-raid, the raid breaks.', test: () => !!flags.wyrm },
  { id: 'delver', title: 'Summon a Root Delver', route: '/hold', glow: 'summon', aim: 'Summon',
    say: 'Your isle’s marrow is full of wildroot. A Root Delver lifts it up for you.',
    do: 'Press Summon, then choose the Root Delver.',
    done: 'The Delver’s chant ripens even while Wyrmhodl is closed.', test: (p) => owns(p, 14) },
  { id: 'chant', title: 'Let the chant ripen', route: '/hold', glow: 'chants', aim: 'Incantations',
    say: 'Your Delver’s chant ripens even while Wyrmhodl is closed. Come back when it’s ripe to finish the summoning.',
    do: 'See Incantations for the time left. Once the Delver arrives, wake it for its first day.',
    done: 'Heard! The Delver is yours. It sleeps until you wake it.', test: (p) => owns(p, 14, true), slow: true },
  { id: 'delve', title: 'Wake your Root Delver', route: '/hold', glow: 'delve', aim: 'Wake it',
    get say() { return `Wake your Delver ${wakeDays('mine')} to lift a sheaf of wildroot. Miss a day and it begins again.`; },
    do: 'Press “Wake it” or choose the Delver and press Awaken. Keep Wyrmhodl open until today’s chant lands.',
    done: 'Wake it again after the day turns.', test: (p) => !!flags.delve || delved(p),
    ready: (p) => { const day = delverDay(p); return !!p?.online && day?.state === 'idle' && !day.short; } },
  { id: 'cauldron', title: 'Raise a Dawn Cauldron', route: '/hold', glow: 'summon', aim: 'Summon',
    get say() { return `Raiders can carry off wildroot. Wake a Dawn Cauldron ${wakeDays('refine')} to brew it into alpha. No raider can take that.`; },
    do: 'Press Summon, then choose the Dawn Cauldron.',
    done: 'Good. When a sheaf is up, wake the Cauldron each day, and in time you hold alpha no raider can take.', test: (p) => owns(p, 15), ready: (p) => canSummon(p, 15) },
  { id: 'alpha', title: 'Understand alpha', route: '/grimoire', glow: 'tale', aim: 'the old tale',
    say: 'Alpha is the first light, fallen when the sky broke. It feeds your springs, calls your beasts, and the covens honour it as coin.',
    do: 'Open the Grimoire and read the old tale.',
    done: 'Now you know why every warden up here is hungry.', test: () => !!flags.grimoire },
  { id: 'tithe', title: 'Tithe to your wellspring', route: '/leyweave', glow: 'tithe', aim: 'Tithe',
    say: 'Your beasts drink mana. Lend a little alpha to your coven’s wellspring and your mana flow rises.',
    do: 'In Leyweave, press Tithe to review the amount. Unbinding takes many days.',
    done: 'Your flow rises. The leylines hum your name.', test: () => !!flags.tithe, ready: (p) => !!p && p.alpha > 0n },
  { id: 'atlas', title: 'Read the sky', route: '/atlas', glow: 'rich', aim: 'Unbrewed wildroot',
    say: 'Every light out there is a warden: sleeping, scheming, or watching you. Isles marked with wildroot hold a prize. Raiding is a choice, never a duty: a warden may keep to their own isle, guard it, and brew in peace.',
    do: 'In the Sky Atlas, press “Unbrewed wildroot” to show the rich isles.',
    done: 'You see them now. Some of them see you.', test: (p) => !!flags.atlas || !!flags.ride || p?.fleet?.status === 'away' },
  { id: 'ride', title: 'Ride out', route: '/atlas', glow: 'ride', alt: ['atlas'],
    say: 'While your warband is abroad your own hold stands unguarded, and their beasts can strike your Elder Wyrm over their isle. Choose a hold that cannot fell it.',
    do: 'In the Sky Atlas, choose a hold whose card says “long asleep”, or whose beasts cannot reach your Wyrm. Press Raid this hold, then Ride out.',
    done: 'The wind is under you. Fell their Elder Wyrm, and your plunder chant breaks their ward.', test: (p) => !!flags.ride || p?.fleet?.status === 'away' },
  { id: 'strike', title: 'Strike', route: '/skirmish', glow: 'unleash', aim: 'Unleash',
    say: 'Read the odds before you swing. Their beasts answer your blows, and any that reach your Elder Wyrm can strike it while you stay.',
    do: 'In the Skirmish the wisest blow is chosen for you. Read what it will do and what can strike your Wyrm, then press Unleash.',
    done: 'Blood in the clouds. You are a warden now, truly.', test: () => !!flags.strike },
];

/* ── Counsel: the raid steps send a young warband only where it comes home ── */

/** The route the warden stands on ('/skirmish/1-2'). */
const route = () => whereNow();

/** The warden's Elder Wyrm stands no more, and no new one is hatching: they have lost it. */
function grieving(p: PlayerState | null): boolean {
  if (!p?.planetId) return false;
  const wyrms = [...p.structs.values()].filter((s) => s.typeId === 1);
  if (wyrms.some((s) => !s.destroyed)) return false;
  // a new egg already laid (Hatch anew pressed): its hatching may not be read back for a while, so it is not grief
  if (hatchLaid(p.playerId)) return false;
  return wyrms.length > 0 || !!flags.wyrm;
}
/** A Hatch anew on its way, or landed within the hour (the new Wyrm may not be listed until it wakes). */
function hatchLaid(pid: string): boolean {
  return txq.jobs.some((j) => j.playerId === pid
    && j.msgs.some((m) => /MsgStructBuildInitiate$/.test(m.typeUrl) && Number((m.value as { structTypeId?: number | string }).structTypeId) === 1)
    && (['queued', 'waiting', 'signing', 'pending'].includes(j.status) || (j.status === 'success' && Date.now() - j.updatedAt < 3_600_000)));
}
/** What Ysolde says when the warden's Wyrm has fallen: a kind word and the way back, never a cheer. */
const GRIEF: Step = { id: 'grief', title: 'Your Elder Wyrm has fallen', route: '/hold', glow: 'hatch', aim: 'Hatch anew',
  say: 'Oh, warden. Your Elder Wyrm has fallen, and I am sorry: it was brave. Wounds never mend up here, but a fallen Wyrm hatches anew at full hearts. Until it does, your hold lies open to raiders.',
  do: 'At your Hold, press Hatch anew. When your new Wyrm wakes, we walk on together.', test: () => false };

/** The hold the warden means to raid: the one their warband hangs over, the Skirmish's foe, or the Atlas's chosen isle. */
function foeInView(p: PlayerState): PlayerState | null {
  const ride = document.querySelector('a[data-tut="ride"]')?.getAttribute('href') || '';
  const id = (p.fleet?.status === 'away' ? p.target?.Planet.owner : undefined)
    ?? /^\/skirmish\/([^/?#]+)/.exec(route())?.[1]
    ?? /skirmish\/(?:\?warden=)?([\w-]+)/.exec(ride)?.[1];
  // The route reader already decoded the warden in the query.
  const f = id ? empire.players.get(id) : null;
  return f && f.playerId !== p.playerId ? f : null;
}

/** Whether any hold in sight has long slept (null: not known yet). The sight is read at most once a minute. */
let sightAt = 0, anyAsleep: boolean | null = null;
function someoneAsleep(p: PlayerState): boolean | null {
  if (Date.now() - sightAt > 60_000) {
    sightAt = Date.now();
    void omenSight().then((m) => {
      const was = anyAsleep, at = live.height;
      anyAsleep = !!at && [...m].some(([pid, s]) => pid !== p.playerId && s.lastAction > 0 && at - s.lastAction > longAsleep());
      if (was !== anyAsleep) { lastSig = ''; paintSoon(); }
    }).catch(() => { /* unknown: she says nothing of it */ });
  }
  return anyAsleep;
}

/** Why a raid on `who` is or is not one a young warband comes home from, in Ysolde's words. */
function oddsLine(o: RaidOdds, who: string): string {
  const ex = o.ex, reaching = ex && ex.by.length ? `their ${kinds(ex.by.map((b) => b.s))}` : 'their beasts';
  switch (o.why) {
    case 'open': return `${who}’s ward is open, and nothing of theirs at home can strike your Elder Wyrm. Ride while it lasts.`;
    case 'asleep': return `${who} has long slept. Their beasts will answer your blows, but they are unlikely to strike your Elder Wyrm. A fair first raid.`;
    case 'unreached': return `Nothing of ${who}’s can reach your Elder Wyrm where it flies, and their answers will not fell it. A fair raid.`;
    case 'guarded': return `${reaching.charAt(0).toUpperCase() + reaching.slice(1)} can reach your Elder Wyrm, but your guard takes their blows first and should hold while you break ${who}’s ward.`;
    case 'reached': return `Careful. ${who} is awake, and ${reaching} can reach your Elder Wyrm while you hang over their isle${ex && Number.isFinite(ex.blows) ? `: ${blowsWord(ex.blows)} would fell it` : ''}. That raid could cost you your Wyrm.`;
    case 'answers': return `Careful. ${who}’s beasts answer every blow, and their answers alone would fell your Elder Wyrm before their own Wyrm falls.`;
    case 'unreachable': return `None of your beasts can bring down ${who}’s Elder Wyrm from where they fly.`;
    default: return '';
  }
}

/** Ysolde's words for the raid steps, from where the warden really stands. She never sends a young warband
 * where it would likely lose its Elder Wyrm, and when no hold is safe she says what to do first. */
function counsel(step: Step, p: PlayerState | null): Partial<Step> | null {
  if (!p || (step.id !== 'ride' && step.id !== 'strike')) return null;
  const w = [...p.structs.values()].find((s) => s.typeId === 1 && !s.destroyed);
  if (!w) return null;
  if (w.built && !w.online) return { title: 'Wake your Elder Wyrm', say: 'Your warband needs its Elder Wyrm awake to ride.', do: 'At your Hold, choose your Elder Wyrm and press Awaken.', route: '/hold', glow: 'wyrm', alt: undefined, aim: 'your Elder Wyrm' };
  if (!w.built) return { title: 'Wait for your Wyrm', say: 'Your new Elder Wyrm is still hatching. Every raid rides on its back, so we wait for it to wake.', do: 'Its hatching chant sings under Incantations, at your Hold.', route: '/hold', glow: 'chants', alt: undefined, aim: 'Incantations' };
  const f = foeInView(p), at = route(), onSk = at.startsWith('/skirmish');
  const sk = f ? `/skirmish/${f.playerId}` : '/skirmish';
  if (f && (!warbandKnown(f) || !warbandKnown(p) || !f.planet)) {
    return { title:'Scry the warbands again', say:'I can’t yet see who stands guard.',
      do:'Check the warbands in Skirmish before risking your Wyrm.', route:onSk ? at : sk };
  }
  if (p.fleet?.status === 'away' && f) {
    // in their sky: the danger first, then what the raid still needs
    const theirs = f.fleet?.status !== 'away' ? [...f.structs.values()].filter((s) => alive(s) && s.type?.category === 'fleet') : [];
    const ex = exposure(w, theirs, p);
    const asleep = !!f.lastAction && live.height - f.lastAction > longAsleep();
    if (ex.falls && !asleep) return { title: 'Ride home', say: `Their ${kinds(ex.by.map((b) => b.s))} can reach your Elder Wyrm here, and one blow from each would fell it. Ride home: a raid can wait, and a Wyrm cannot.`, do: 'Press Ride home in the Skirmish.', route: onSk ? at : sk, glow: 'home', alt: undefined, aim: 'Ride home' };
    if (!wardKeeper(f)) return { title: 'Hold their sky', say: `${playerName(f)}’s Elder Wyrm stands guard no more: their ward is open. Hold their sky while your plunder chant sings.`, do: 'Watch the plunder chant in the Skirmish’s war bar, then ride home once it lands.', route: onSk ? at : sk, glow: 'warbar', alt: undefined, aim: 'the war bar' };
    return step.id === 'strike' ? { route: onSk ? at : sk } : null;
  }
  // choosing a hold: only one a young warband comes home from
  const guarded = guardsOf(w, p).length > 0;
  const firstGuard = `Every hold I can see is awake, and an awake warden’s beasts strike whoever hangs over their isle. Set a guard beside your Elder Wyrm before you ride: a beast in ${inRealm(w.ambit)}, its own realm, takes the blows meant for it.`;
  const toGuard = { title: 'Guard your Wyrm first', do: 'At your Hold, summon a beast of your Wyrm’s realm, then press Guard… on it and choose your Elder Wyrm.', route: '/hold', glow: 'summon', alt: undefined, aim: 'Summon' };
  if (f) {
    // their sky already holds as many raiders as it can: that is the reason, before any odds
    if (skyFull(f.planet, p)) return { title: 'Choose another hold', say: `Another warband already hangs over ${playerName(f)}’s isle, and their sky holds no more. You can ride there once it leaves.`, do: 'In the Sky Atlas, choose another hold.', route: '/atlas', glow: 'atlas', alt: undefined, aim: 'the wardens of the sky' };
    const o = raidOdds(p, f, live.height);
    if (o.safe) return { say: oddsLine(o, playerName(f)), do: onSk ? 'Press Ride out.' : 'Press Raid this hold, then Ride out.', route: onSk ? at : '/atlas', glow: 'ride', alt: undefined };
    if (!guarded && someoneAsleep(p) === false) return { ...toGuard, say: `${oddsLine(o, playerName(f))} ${firstGuard}` };
    return { title: 'Choose a safer hold', say: `${oddsLine(o, playerName(f))} Choose a hold that has long slept, or one whose beasts cannot reach your Wyrm.`, do: 'In the Sky Atlas, choose another hold.', route: '/atlas', glow: 'atlas', alt: undefined, aim: 'the wardens of the sky' };
  }
  // no hold chosen yet: if none in sight is safe, say so plainly and what to do first
  if (!guarded && someoneAsleep(p) === false) return { ...toGuard, say: firstGuard };
  return step.id === 'strike' ? { say: 'Your warband is home. Choose a hold that cannot fell your Elder Wyrm, ride out, and strike from their sky.', do: step.do, route: '/atlas', glow: 'atlas', aim: 'the wardens of the sky' } : null;
}

/** The step as Ysolde tells it now: the warden's loss comes before every step; the raid steps take counsel. */
function effective(step: Step | undefined, p: PlayerState | null): Step | undefined {
  if (grieving(p)) return GRIEF;
  if (!step) return step;
  // A delayed rite can be the only step left. Point to its prerequisite instead
  // of a Wake or Tithe button that the warden cannot use.
  if (p && step.id === 'wyrm' && !owns(p, 1) && !p.restored && !hatchLaid(p.playerId)) {
    return { ...step, title: 'Hatch an Elder Wyrm', glow: 'hatch', aim: 'Hatch anew',
      say: 'Your isle needs an Elder Wyrm before you can summon anything else.',
      do: 'Press Hatch anew at your Hold. When your Wyrm appears, choose it in the beast list.' };
  }
  if (p && ((step.id === 'delver' && !canSummon(p, 14)) || (step.ready && !step.ready(p)))) {
    if (step.id === 'tithe') return { ...step, title: 'Brew your first alpha', route: '/hold', glow: 'alpha', aim: 'Alpha',
      say: 'You need alpha to tithe. A Root Delver digs up wildroot and a Dawn Cauldron brews it into alpha.',
      do: 'At your Hold, check today’s work. Wake each hallow daily when it has work to do.' };
    const day = step.id === 'delve' ? delverDay(p) : null;
    if (day?.state === 'barred') return { ...step, title: 'Find more wildroot', glow: 'seek', aim: 'Seek Isle',
      say: day.line, do: 'Check Seek Isle to see what moving would cost. Moving destroys every hallow on this isle.' };
    return { ...step, title: 'Check your Hold', glow: 'mana', aim: 'Mana',
      say: day?.line || 'Summoning needs a free circle, spare mana and an awake Elder Wyrm at home.',
      do: 'Check your mana and the notices at your Hold before trying again.' };
  }
  const c = counsel(step, p);
  return c ? { ...step, ...c } : step;
}

let panel: HTMLElement | null = null;
let body: HTMLElement | null = null;

let lastDone = new Set<string>();
let ready = false;
let paintTimer = 0;
function paintSoon() { if (!paintTimer) paintTimer = window.setTimeout(() => { paintTimer = 0; paint(); }, 60); }

let hiddenThisVisit: boolean | undefined;
function hidden() {
  if (hiddenThisVisit !== undefined) return hiddenThisVisit;
  try { const v = localStorage.getItem(HIDE_KEY); if (v != null) return v === '1'; } catch { /* default */ }
  // On a phone Ysolde starts folded into her lantern: one tap opens her.
  return matchMedia('(max-width: 720px)').matches;
}
function setHidden(v: boolean) {
  hiddenThisVisit = v;
  try { localStorage.setItem(HIDE_KEY, v ? '1' : '0'); } catch { /* memory */ }
  openHere = !v;
  dodged = '';
  cancelPoint();
  lastSig = '';
  paint();
}
/** Opened by hand on a screen that is not the step's own: stays open until the warden moves on. */
let openHere = false;
function openGuide() {
  setHidden(false);
  // Opening the card moves it out of the toolbar. Keep the first Tab in the
  // guide, and let a reader hear the step before deciding where to go.
  queueMicrotask(() => panel?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }));
}
function foldGuide() {
  setHidden(true);
  queueMicrotask(() => {
    const pill = panel?.querySelector<HTMLElement>('.path-pill');
    // Only a deliberate request reveals the guide on the Gate.
    const back = pill?.offsetWidth ? pill : document.querySelector<HTMLElement>('.gate .help-btn');
    back?.focus({ preventScroll: true });
  });
}
/** When the last step was walked in this visit (her farewell shows in full for a while). */
let walkedAt = 0;
const FAREWELL_MS = 20000;
// '/hold/<someone>' is their hold, not yours: only the Skirmish and Atlas count a sub-path as theirs
const here = (route: string) => { const at = whereNow(); return route === '/' ? at === '/' : at === route || (route !== '/hold' && at.startsWith(route + '/')); };

/** Make a control glow until it is used (or for a while). Screens repaint, so the glow is
 * re-applied to whatever element carries the tag until it is touched or the moment passes. "Show me"
 * also brings the control into view, moves the keyboard there, and says so. */
let glowing: { tag: string; until: number; target?: HTMLElement; aim?: string } | null = null;
let pointTimer = 0;
function cancelPoint() {
  clearTimeout(pointTimer);
  pointTimer = 0;
  glowing?.target?.removeAttribute('data-guide-target');
  glowing = null;
}
/** Targets no screen tags itself: found by what they say, and tagged here so they can glow. */
const FIND: Record<string, () => HTMLElement | null> = {
  alpha: () => document.querySelector('.meter.m-alpha'),
  mana: () => document.querySelector('.meter.m-mana'),
  warbar: () => document.querySelector('.warbar-slot'),
  hatch: () => [...document.querySelectorAll<HTMLElement>('.hold-omens button')].find((b) => /^Hatch anew/.test(b.textContent?.trim() || '')) || null,
};
function tagFinds() {
  const tag = glowing?.tag || shownStep?.glow;
  if (!tag || !Object.hasOwn(FIND, tag) || document.querySelector(`[data-tut="${tag}"]`)) return;
  const el = FIND[tag]();
  if (el) el.dataset.tut = tag;
}
/** The first element with this tag that stands on screen (not inside Ysolde). */
function onScreen(tag: string, sel = `[data-tut="${CSS.escape(tag)}"]`): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(sel)) {
    if (el.closest('.path')) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) return el;
  }
  return null;
}
/** A control's own name, as a screen reader hears it first: its label up to any colon, or its first line of words. */
const nameOf = (el: HTMLElement) => (el.getAttribute('aria-label') || el.innerText || '').split(/\n|:/)[0].trim().slice(0, 60);
/** Bring a control into view and put the keyboard on it, and say so politely. */
function point(el: HTMLElement, aim?: string) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior = reduce ? 'auto' : 'smooth';
  // On a phone the button sits below the battle. Centring the button
  // can scroll both combatants off the top just before the first strike.
  const battle = el.matches('.unleash') && el.closest('.sk-hud');
  const sky = battle && battle.querySelector<HTMLElement>('.isle-window');
  if (battle && sky && sky.offsetHeight) {
    const bottom = el.getBoundingClientRect().bottom;
    const top = sky.getBoundingClientRect().top;
    if (top < 0 || bottom > innerHeight - 8) {
      const bar = battle.querySelector('.warbar-slot');
      const fits = (start: number) => bottom - start <= innerHeight - 12;
      if (bar && fits(bar.getBoundingClientRect().top)) bar.scrollIntoView({ block: 'start', behavior });
      else if (fits(top)) sky.scrollIntoView({ block: 'start', behavior });
      else el.scrollIntoView({ block: 'end', behavior });
    }
  } else el.scrollIntoView?.({ block: 'center', behavior });
  if (!el.matches('a[href], button, input, select, textarea, summary, [tabindex]')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
  announce(`Ysolde points to ${aim || nameOf(el) || 'the next step'}.`);
}
setInterval(() => {
  if (!panel || document.hidden) return;
  tagFinds();
  stepAside();
  if (!glowing) return;
  if (Date.now() > glowing.until) { cancelPoint(); return; }
  const previous = glowing.target;
  if (previous?.isConnected) {
    if (previous.dataset.tut !== glowing.tag) cancelPoint();
    return;
  }
  if (document.querySelector('.veil, .tour, [aria-modal="true"]')) { cancelPoint(); return; }
  const el = onScreen(glowing.tag) || document.querySelector<HTMLElement>(`[data-tut="${CSS.escape(glowing.tag)}"]`);
  // The warning that hides a daily action may arrive after the screen itself.
  if (!previous && !el && (glowing.tag === 'delve' || glowing.tag === 'hatch')) {
    document.querySelector<HTMLButtonElement>('.omens-more[aria-expanded="false"]')?.click();
  }
  if (!el?.offsetHeight || el.matches(':disabled')) return;
  // A new Wyrm may have both a welcome card and a roster entry. Light
  // only the control we pointed at. A repaint never moves focus again.
  glowing.target = el;
  el.setAttribute('data-guide-target', '');
  if (!previous) { point(el, glowing.aim); stepAside(); }
}, 250);
// “Show me” can cross screens or wait on a reading. The next player input
// wins over a pending scroll, especially while typing or opening a dialog.
function interruptPoint() { if (pointTimer || (glowing && !glowing.target)) cancelPoint(); }
// Enter activates buttons on keydown. If it is still held when focus
// reaches a rite, its auto-repeat must never press that rite for us.
let guideEnter = false;
document.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    if (event.repeat && guideEnter) { event.preventDefault(); event.stopPropagation(); return; }
    guideEnter = event.target instanceof HTMLElement && event.target.matches('.path-show');
  }
  interruptPoint();
}, true);
document.addEventListener('keyup', event => { if (event.key === 'Enter') guideEnter = false; }, true);
document.addEventListener('pointerdown', interruptPoint, true);
document.addEventListener('wheel', interruptPoint, { capture: true, passive: true });
document.addEventListener('click', (e) => {
  if (glowing && (e.target as HTMLElement)?.closest?.(`[data-tut="${glowing.tag}"]`)) cancelPoint();
}, true);
export function glow(tag: string) {
  cancelPoint();
  glowing = { tag, until: Date.now() + 12000, aim: shownStep?.glow === tag ? shownStep.aim : undefined };
}

/* ── Ysolde never covers what she points at ──────────────────────────── */

/** The step she shows now (for its target), and the tags that stand for it on screen. */
let shownStep: Step | undefined;
/** The pill's corner when the home corner (bottom left) would cover the target. */
let spot = '';
const SPOTS = ['br', 'tr', 'tl'];
/** She folded to step aside from her target, for this step on this screen. */
let dodged = '';
const dodgeKey = () => `${shownStep?.id || ''}|${shownStep?.title || ''}|${route()}`;
/** Targets already scrolled clear of her once (she never fights the warden's own scrolling). */
const scrolledClear = new WeakSet<Element>();
function setSpot(s: string) { if (!panel) return; for (const x of SPOTS) panel.classList.toggle('at-' + x, x === s); spot = s; }
function targetEl(): HTMLElement | null {
  const tags = glowing ? [glowing.tag] : shownStep ? [shownStep.glow, ...(shownStep.alt || [])].filter((t): t is string => !!t) : [];
  for (const t of tags) { const el = onScreen(t); if (el) return el; }
  // with no step of hers here, she still keeps clear of the Skirmish's one big button (a pill sat on Leo's Guard)
  return onScreen('', '.btn.unleash');
}
/** What of the target she must leave clear: all of it, or of a tall list, its first rows. */
function targetRect(el: HTMLElement): DOMRect {
  const r = el.getBoundingClientRect(), top = Math.max(0, r.top), tall = Math.min(innerHeight, r.bottom) - top;
  return tall > innerHeight * 0.4 ? new DOMRect(r.left, top, r.width, Math.min(tall, 140)) : r;
}
const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
/** If she covers the control she points at, she folds to her pill, and the pill takes the first corner that
 * leaves it clear; with no corner clear, the control is scrolled into the open, once. Every size. */
function stepAside() {
  if (!panel || !body || document.body.classList.contains('in-prologue')) return;
  if (dodged && dodged !== dodgeKey()) { dodged = ''; lastSig = ''; paintSoon(); }
  // Docked guides already have a dedicated row or toolbar space. Only
  // floating cards need to measure controls or try other corners.
  if (panel.parentElement !== document.body || document.body.classList.contains('world-view') ||
      (document.body.dataset.route === 'gate' && !openHere)) return;
  const el = targetEl();
  if (!el) { if (spot) setSpot(''); return; }
  const tr = targetRect(el);
  if (!panel.classList.contains('min')) {
    // opened by hand to be read, she stays until "Show me" or the fold
    if (openHere && !glowing) return;
    if (overlaps(tr, panel.getBoundingClientRect())) { dodged = dodgeKey(); openHere = false; lastSig = ''; paint(); }
    return;
  }
  // the home corner whenever it is clear, else the first other corner that is
  for (const s of ['', ...SPOTS]) { setSpot(s); if (!overlaps(tr, panel.getBoundingClientRect())) return; }
  setSpot('');
  if (!scrolledClear.has(el)) { scrolledClear.add(el); el.scrollIntoView?.({ block: 'center' }); }
}

/** A polite voice for those who cannot see her: each new step once, and where "Show me" points. */
let liveEl: HTMLElement | null = null;
function announce(text: string) {
  if (!liveEl) return;
  const el = liveEl;
  el.textContent = '';
  window.setTimeout(() => { el.textContent = text; }, 80);
}
/** Steps already announced this visit; the first one shown at boot is not spoken over the page's own. */
const announced = new Set<string>();
let lastRaidHeard = '';
let announcedFirst = false;

/** Set the full line before the first paint. Growing it character by
 * character rewrapped words and moved Show me out from under a thumb. */
function speakInto(el: HTMLElement, text: string) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = text; return; }
  const phrases = text.match(/(?:\S+\s*){1,3}/g) || [text];
  const beat = Math.min(85, 800 / phrases.length);
  el.replaceChildren(...phrases.map((part, index) =>
    h('span', { style: { animationDelay: `${index * beat}ms` } }, part)));
}

function celebrate(step: Step) {
  audio.bell(783.99, 0.18, 2.6);
  setTimeout(() => audio.bell(1046.5, 0.14, 2.2), 180);
  const burst = h('div', { class: 'path-burst', 'aria-hidden': 'true' });
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, d = 70 + Math.random() * 90;
    burst.append(h('i', { style: { '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d}px`, animationDelay: `${Math.random() * 120}ms` } as unknown as Record<string, string> }));
  }
  panel?.append(burst);
  setTimeout(() => burst.remove(), 1600);
  void step;
}

let lastSaid = '';
let lastSig = '';
/** A left-hand column that runs down to where Ysolde stands open stops just above her. Measured,
 * not guessed: the columns start lower on some screens (a stepper, notices) than on others. */
function fitColumns() {
  if (!panel) return;
  // On an upright phone the owl takes the crest's place, away from the scrolling
  // roster. Keep the open guide outside the HUD, which clips and blurs its children.
  const inline = window.innerWidth <= 720 || (window.innerWidth <= 980 && window.innerHeight > 560);
  const sideways = window.innerWidth > 720 && window.innerHeight <= 560;
  const dock = window.innerWidth <= 720 ? '.screen:not(.gate) .topbar'
    : window.innerWidth <= 1220 && window.innerHeight > 560 ? '.screen:not(.gate) .bar-actions'
    : sideways ? '.screen:is(.scrolls,.hold-screen,.folio) .bar-actions'
    : '.screen.scrolls .bar-actions';
  // The Hold reserves room beside the rites on a laptop and above the isle on an upright phone.
  // On a short screen the guide strip would cover the pond or dais.
  // Dock the folded owl beside the menu and keep its full card available.
  const shortPhone = sideways || (window.innerWidth <= 720 && window.innerHeight <= 440);
  const holdDock = !shortPhone && document.querySelector('#app .hold-guide');
  const host = (panel.classList.contains('min') && (holdDock ? inline && holdDock : document.querySelector('#app ' + dock))) || document.body;
  if (panel.parentNode !== host) {
    const active = document.activeElement;
    const keep = active instanceof HTMLElement && panel.contains(active);
    host.append(panel);
    if (keep) active.focus({ preventScroll: true });
  }
  const open = document.body.classList.contains('has-path') && window.innerWidth > 720;
  const pr = panel.getBoundingClientRect();
  document.querySelectorAll<HTMLElement>('.cols > .col-l').forEach((col) => {
    const r = col.getBoundingClientRect();
    if (!open || r.left > pr.right) { if (col.dataset.fit) { col.style.maxHeight = ''; delete col.dataset.fit; } return; }
    col.style.maxHeight = `min(100%, ${Math.max(170, Math.round(pr.top - r.top - 12))}px)`; col.dataset.fit = '1';
  });
}

/** As the card folds, an unrelated beast or order can slide under the
 * same finger. Consume only a quick repeat at the old button's position.
 * The next distinct tap and all keyboard actions stay available. */
function guardRepeatTap(first: MouseEvent) {
  if (!first.detail) return;
  const guard = new AbortController();
  const catchRepeat = (event: MouseEvent) => {
    if (event.type === 'click' && !event.detail) return;
    if (event.button || event.timeStamp - first.timeStamp > 340) return;
    if (Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) > 24) {
      // A player can finish the step and return to the same button
      // quickly. A complete click elsewhere ends the double-tap.
      if (event.type === 'click') guard.abort();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const options = { capture: true, signal: guard.signal };
  window.addEventListener('pointerdown', catchRepeat, options);
  window.addEventListener('click', catchRepeat, options);
  window.setTimeout(() => guard.abort(), 420);
}

function showStep(step: Step) {
  return h('button', { type: 'button', class: 'btn small gold path-show', onclick: (event: MouseEvent) => {
    guardRepeatTap(event);
    cancelPoint();
    // Going there again would rebuild this screen and lose filters the warden has chosen.
    const there = here(step.route);
    if (!there) go(step.route);
    else if (openHere) { openHere = false; paintSoon(); }
    // A realm filter can hide the Wyrm. Show the row without picking it on the player's behalf.
    if (there && step.glow === 'wyrm' && !document.querySelector('.hold-screen [data-tut="wyrm"]')) {
      document.querySelector<HTMLButtonElement>('.roster-panel [data-key="filter-all"]')?.click();
    }
    if (step.glow) pointTimer = window.setTimeout(() => {
      pointTimer = 0;
      const wanted = step.glow!;
      const tags = [wanted, ...(step.alt || [])];
      const tag = tags.find(t => document.querySelector(`[data-tut="${t}"]`)) || wanted;
      glow(tag);
    }, there ? 0 : 450);
  } }, 'Show me');
}

function paint() {
  queueMicrotask(fitColumns);
  if (!panel || !body) return;
  loadFlags();
  const p = empire.commander;
  // a sworn warden whose hold is still being read: wait for it before deciding what is new
  const loading = !!wallet.active?.playerId && !p;
  // while a sworn warden's hold is still being read, keep what is shown (or a plain pill) rather than
  // falling back to early steps that only look undone because nothing has been read yet
  if (loading) {
    if (lastSig) return;
    lastSig = 'loading';
    panel.classList.add('min'); document.body.classList.remove('has-path'); document.body.classList.add('has-pill');
    clear(body);
    body.append(h('button', { type: 'button', class: 'path-pill', disabled: true, 'aria-label': 'Reading the Warden’s Path' }, h('span', { class: 'faint' }, 'The Warden’s Path · reading…')));
    return;
  }
  const done = new Set(STEPS.filter((s) => s.test(p)).map((s) => s.id));
  // a warden who has just lost their Elder Wyrm hears no cheer: every step that landed is heard quietly
  const grief = grieving(p);
  if (grief) { let any = false; for (const s of STEPS) if (done.has(s.id) && !flags['heard:' + s.id]) { flags['heard:' + s.id] = true; any = true; } if (any) save(); }
  // first paint: whatever is already true is simply lit, without fanfare, and already heard
  if (ready) {
    // never a celebration in the same breath as a loss
    if (!grief) for (const id of done) if (!lastDone.has(id)) celebrate(STEPS.find((x) => x.id === id)!);
    // Keep the farewell in the guide. A second proclamation used to
    // obscure both the duel and Ysolde herself on a phone held sideways.
    if (done.size === STEPS.length && lastDone.size < STEPS.length && !flags['heard:path']) {
      flags['heard:path'] = true; save();
      if (!grief) {
        // she says farewell in full, then steps back into her lantern
        walkedAt = Date.now(); setTimeout(() => { lastSig = ''; paintSoon(); }, FAREWELL_MS + 300);
      }
    }
  } else if (!loading) {
    let any = false;
    for (const id of done) if (!flags['heard:' + id]) { flags['heard:' + id] = true; any = true; }
    if (done.size === STEPS.length && !flags['heard:path']) { flags['heard:path'] = true; any = true; }
    if (any) save();
  }
  lastDone = done;
  if (!loading) ready = true;
  // A step that ripens slowly, or cannot be done yet, steps aside: the path walks on and comes back.
  const pending = STEPS.filter((s) => !done.has(s.id));
  const next = pending.find((s) => !s.slow && (!s.ready || s.ready(p))) ?? pending[0];
  const waiting = next ? pending.filter((s) => s !== next && STEPS.indexOf(s) < STEPS.indexOf(next)) : [];
  // the raid steps take counsel from where the warden stands, and a fallen Wyrm comes before any step
  const cur = effective(next, p);
  shownStep = cur;
  // each new step is said once, politely, for those who cannot see her (not the one she shows at boot)
  // the raid steps keep their title while her counsel changes with the hold chosen: those are heard each time they change
  const raid = !!cur && (cur.id === 'ride' || cur.id === 'strike');
  const heard = cur ? `${cur.id}|${cur.title}${raid ? '|' + cur.say : ''}` : 'walked';
  if (raid ? heard !== lastRaidHeard : !announced.has(heard)) {
    if (raid) lastRaidHeard = heard; else announced.add(heard);
    if (announcedFirst) announce(cur ? `Ysolde: ${cur === GRIEF ? '' : 'next, '}${cur.title}. ${raid ? cur.say + ' ' : ''}${cur.do}` : 'Ysolde: the whole path is walked.');
  }
  announcedFirst = true;
  // one measure everywhere, the pill and the card alike: how many steps are walked. A step's place in
  // the list would jump about, since slow steps are stepped past and some come undone (a Delver falls).
  const n = done.size;
  // Ysolde speaks in full only where her step is done; elsewhere she folds to a "Next" pill and
  // keeps clear of the controls.
  // on a cramped screen (small laptop, tablet) she waits as a pill even on her own screen until asked
  const cramped = window.innerWidth < 1180 || window.innerHeight < 700;
  // she also folds, wherever she is, when standing open would cover the control she points at
  const stepped = !!dodged && dodged === dodgeKey();
  // with the path walked she keeps to a quiet pill (after her farewell), opened only when asked
  const folded = hidden() || stepped || (!openHere && (cramped || (cur ? !here(cur.route) : Date.now() - walkedAt > FAREWELL_MS)));
  panel.classList.toggle('requested', openHere && !folded);
  panel.classList.toggle('path-finished', !cur);
  const sig = [...done].join(',') + '|' + folded + '|' + whereNow() + '|' + (cur?.id || '') + '|' + waiting.map((w) => w.id).join(',') + '|' + cramped;
  // counsel changes her words without changing the step: what she says is part of what she shows
  const shows = sig + '|' + route() + '|' + (cur ? `${cur.title}|${cur.say}|${cur.do}|${cur.route}|${cur.glow}` : '');
  if (shows === lastSig) return;
  lastSig = shows;
  panel.classList.toggle('min', folded);
  panel.scrollTop = 0;
  if (!folded) setSpot('');
  document.body.classList.toggle('has-path', !folded);
  document.body.classList.toggle('has-pill', folded);
  // A new reading may change the step or its counsel while the warden is
  // using the keyboard. Keep the same control whenever it still exists.
  const active = document.activeElement;
  if (active && body.contains(active)) {
    const control = active.matches('.path-show') ? '.path-show' : active.matches('.icon-btn') ? '.icon-btn' : 'h2';
    queueMicrotask(() => {
      if (document.activeElement !== document.body || pointTimer || glowing) return;
      const next = panel?.querySelector<HTMLElement>(folded ? '.path-pill' : control);
      (next || panel?.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
    });
  }
  clear(body);
  if (folded) {
    body.append(h('button', { type: 'button', class: 'path-pill', onclick: openGuide, 'aria-label': `Open the Warden’s Path: ${n} of ${STEPS.length} steps walked${cur ? `, ${cur === GRIEF ? '' : 'next '}${cur.title}` : ''}` },
      h('span', { class: 'mono' }, `${n}/${STEPS.length}`), cur ? h('span', null, h('span', { class: 'faint' }, cur === GRIEF ? '' : 'Next: '), cur.title) : h('span', null, 'The path is walked')));
    if (cur && here('/hold')) body.append(showStep(cur));
    queueMicrotask(stepAside);
    return;
  }
  const said = h('p', { class: 'path-say', id: 'path-voice' });
  // The latest step walked since Ysolde last spoke earns its line (even when the path skipped
  // past a slow step); any older unheard ones are quietly heard.
  const recent = [...STEPS].reverse().find((s) => done.has(s.id) && s.done && !flags['heard:' + s.id]);
  for (const s of STEPS) if (done.has(s.id) && s !== recent) flags['heard:' + s.id] = true;
  const last = 'The sky is yours to explore. Look for me in the Grimoire when you need the old words. Hoo.';
  const line = cur ? (recent ? `${recent.done} ${cur.say}` : cur.say) : recent ? `${recent.done} ${last}` : last;
  const todo = cur ? h('p', { class: 'path-do', id: 'path-next' }, h('span', { class: 'k' }, 'Next'), cur.do) : '';
  const ripening = waiting.length ? h('p', { class: 'path-wait' }, h('span', { class: 'k' }, 'Soon'), waiting.map((w) => w.id === 'tithe' ? 'Tithe, once your Cauldron brews alpha' : w.title).join(' · ')) : '';
  if (recent) { flags['heard:' + recent.id] = true; save(); }
  body.append(
    h('div', { class: 'path-head' },
      h('div', null, h('p', { class: 'eyebrow', style: { color: 'var(--gold)' } }, `The Warden’s Path · ${here('/hold') ? `${n}/${STEPS.length}` : `${n} of ${STEPS.length} walked`}`),
        h('h2', { class: 'display', tabIndex: -1, 'aria-describedby': cur ? 'path-voice path-next' : 'path-voice', style: { fontSize: '21px', marginTop: '3px' } }, cur ? cur.title : 'The path is walked')),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fold the guide away', title: 'Fold away', onclick: foldGuide }, '–')),
    h('div', { class: 'path-steps', 'aria-hidden': 'true' }, ...STEPS.map((s) => h('i', { class: done.has(s.id) ? 'on' : s.id === cur?.id ? 'cur' : waiting.includes(s) ? 'wait' : '' }))),
    said,
    todo,
    ripening,
    cur ? h('div', { class: 'row', style: { marginTop: '10px' } },
      showStep(cur),
      cur.slow ? h('span', { class: 'faint', style: { fontSize: '12px' } }, 'This one ripens slowly.') : '')
      : here('/grimoire') ? '' : h('a', { class: 'btn small path-book', href: '/grimoire' }, 'Open the Grimoire'));
  if (line !== lastSaid) { lastSaid = line; speakInto(said, line); } else said.textContent = line;
  queueMicrotask(stepAside);
}

export function mountGuide() {
  if (panel) return;
  body = h('div', { class: 'path-body' });
  // her polite voice: each new step once, and where "Show me" points (seen by no one, heard by screen readers)
  liveEl = h('p', { class: 'path-live sr-only', role: 'status', 'aria-live': 'polite' });
  panel = h('aside', { class: 'path glass', 'aria-label': 'The Warden’s Path — Ysolde the grey owl guides you' },
    h('div', { class: 'path-portrait' }, portrait('ysolde', 76), h('span', { class: 'path-name' }, 'Ysolde')), body, liveEl);
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || panel?.classList.contains('min')) return;
    e.preventDefault();
    foldGuide();
  });
  document.body.append(panel);
  // the Atlas's chosen isle changes what she counsels for a raid: hear it when it changes
  let chosen = '';
  setInterval(() => { const r = document.querySelector('a[data-tut="ride"]')?.getAttribute('href') || ''; if (r !== chosen) { chosen = r; paintSoon(); } }, 500);
  // the side columns stop above Ysolde, however tall her words run
  if (typeof ResizeObserver !== 'undefined') {
    let queued = 0;
    const soon = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; fitColumns(); }); };
    const ro = new ResizeObserver(soon);
    // each screen's .cols row resizes when notices or banners above it come and go; a new screen brings new ones
    const watchCols = () => { ro.disconnect(); ro.observe(panel!); document.querySelectorAll('.cols').forEach((c) => ro.observe(c)); soon(); };
    const app = document.getElementById('app');
    if (app) new MutationObserver(watchCols).observe(app, { childList: true });
    watchCols();
  }
  window.addEventListener('resize', fitColumns);
  empire.onChange(paintSoon); wallet.onChange(paintSoon); enlisting.onChange(paintSoon);
  txq.onSettled((j) => {
    if (j.status !== 'success' || !j.playerId || j.playerId !== wallet.active?.playerId) return;
    const player = empire.players.get(j.playerId);
    if (j.spend?.kind === 'tithe') markPath('tithe');
    const move = j.msgs.find(m => m.typeUrl.endsWith('MsgFleetMove'));
    const to = (move?.value as { destinationLocationId?: string } | undefined)?.destinationLocationId;
    if (to && player?.planetId && to !== player.planetId) markPath('ride');
    if (j.msgs.some(m => m.typeUrl.endsWith('MsgStructActivate') && player?.structs.get(String((m.value as { structId?: unknown }).structId))?.typeId === 14)) markPath('delve');
    // a plunder that lands with no blow struck (their ward was already open) is a raid struck all the same
    if (j.msgs.some(m => /Msg(StructAttack|PlanetRaidComplete)$/.test(m.typeUrl))) markPath('strike');
  });
  window.addEventListener(ROUTE_EVENT, () => { cancelPoint(); openHere = false; paintSoon(); });
  window.addEventListener('resize', paintSoon);
  paint();
}

/** Start the path again from the first unlit step (flags for watched moments are kept). */
export function resetPath() {
  loadFlags();
  // Reopen on the first unfinished step. Completed rites should stay
  // quiet, even if several landed while the guide was folded.
  ready = false;
  lastSaid = '';
  // Help restores focus to its opener as the dialog closes. Let it finish
  // before bringing the keyboard into the guide.
  if (document.querySelector('.veil')) requestAnimationFrame(openGuide);
  else openGuide();
}
