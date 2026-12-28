/* The Skirmish: your warband against a real warden's hold. Their beasts are read from the ledger
 * (their hallows and any warband at home); yours are your warband. Strikes sign MsgStructAttack;
 * the plunder chant (MsgPlanetRaidComplete) is sung by the chant engine once their ward is open.
 *
 * The screen always says three things: what wins (fell their Elder Wyrm, then plunder), what the
 * chosen blow will likely do (it lands, who takes it, who strikes back), and what each blow did,
 * yours and theirs, as the ledger tells it. A wise blow is chosen for you until you choose. */
import './skirmish.css';
import { h, clear, toast, keepFocus } from '../core/dom';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';
import { topbar, hearts, icon, ICON } from '../ui/frame';
import { portrait } from '../ui/portrait';
import { glyph } from '../ui/glyphs';
import { onPlunder } from '../ui/omens';
import { claimJob, releaseClaim } from '../core/claims';
import { cursorTip } from '../ui/tip';
import { worldView, openSky, paintedSky, keepFramed, PHONE_UPRIGHT, PHONE_SIDEWAYS } from '../ui/world';
import { audio } from '../core/audio';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { act, actionBlock, pendingRide } from '../game/actions';
import { wallet } from '../wallet/wallet';
import { txq, type TxJob } from '../wallet/queue';
import { live } from '../chain/live';
import { pow } from '../pow/pow';
import { typeOf, type Ambit } from '../data/catalogue';
import { REALM_COLOR, REALM_NAME, WARD_CRAFT, beastName, bellsAsTime, retellError } from '../lore';
import { playerName, raiderWatch, realmOf, skyFull } from '../realm';
import { longAsleep, NO_MENDING, alive, blowsWord, exposure, forecast, guardsOf, inRealm, isWyrm, kinds, moves, pct, reach, readBlow, tellBlow, warbandKnown, wardKeeper, wisest, wyrmOf, type Blow, type Exposure, type Forecast, type Move } from '../game/war';

type Side = 'ours' | 'theirs';
interface Told { blow: Blow; at: number; ours: boolean; fresh: boolean }

export function skirmish(ctx: Ctx): Screen {
  const canvas = h('canvas');
  const tip = cursorTip(canvas, { anchored: true });
  // "look at the world": the panels tuck away, a compact strike stays (styles.css), so the fight goes on in view
  const world = worldView('skirmish', { homeLabel: 'Reset view', home: () => scene?.get()?.view(view) });
  const bar = topbar('/skirmish', ctx.oath, { meters: true, world: world.el });
  const ours = h('aside', { class: 'glass panel sk-ours sk-roster', 'aria-label': 'Your warband' });
  const theirs = h('aside', { class: 'glass panel col-l sk-roster', 'aria-label': 'Their hold' });
  // the strike panel keeps its button between paints, so a click never lands on a control being replaced
  const sHead = h('div', { class: 'fc-head' });
  const sBrief = h('div', { class: 'fc-brief' });
  const sBody = h('div', { class: 'fc-body', id: 'strike-details', hidden: true });
  const details = h('button', { type: 'button', class: 'btn small fc-details', 'aria-expanded': 'false', 'aria-controls': sBody.id, onclick: (e: MouseEvent) => {
    sBody.hidden = !sBody.hidden;
    details.setAttribute('aria-expanded', String(!sBody.hidden));
    // Show the first newly disclosed value, even when the description
    // that follows is taller than a phone. Collapse back to the warning.
    strike.scrollTop = 0;
    readout.scrollTop = sBody.hidden ? 0 : readout.scrollTop + sBody.getBoundingClientRect().top - readout.getBoundingClientRect().top;
    if (!sBody.hidden && !e.detail) {
      // Once keyboard focus moves here it needs to be on screen. Do not
      // move the controls under a finger when tapping the same disclosure.
      readout.focus({ preventScroll: true });
      readout.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    framer.soon();
  } }, 'Details', icon(ICON.arrow, 13));
  const sBtnLabel = h('span', { class: 'ub-l' }, 'Unleash');
  const sBtnSub = h('span', { class: 'ub-s' });
  const sBtnFill = h('span', { class: 'ub-fill', 'aria-hidden': 'true' });
  // A late result can disable the button or replace an ally before
  // release. Only honour the order the player pressed down on.
  let intent = '', held: boolean | undefined, spaceHeld = false;
  const sBtn = h('button', { type: 'button', class: 'btn ember unleash', 'data-tut': 'unleash',
    onpointerdown: () => { held = !sBtn.disabled; },
    onpointercancel: () => { held = undefined; },
    onclick: (e: MouseEvent) => {
      const stale = held === false && e.detail > 0;
      held = undefined;
      if (stale) return;
      pressAt = e.timeStamp || performance.now();
      press();
    },
  }, sBtnFill, sBtnLabel, sBtnSub);
  const sPending = h('div', { class: 'fc-pending', role: 'status', 'aria-live': 'polite' });
  const sNote = h('div');
  // Warnings scroll inside the readout. A new warning must never move Ride home under a finger pressing Unleash.
  const sDanger = h('div');
  const viewSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Camera view' });
  // Fight on: the wisest blow, struck each time breath fills, until the Wyrm would be at risk
  const fightOnBtn = h('button', { type: 'button', class: 'fight-on', 'aria-pressed': 'false', title: 'Strike the wisest blow each time your breath fills. Stops if your Elder Wyrm would be at risk.', onclick: () => { fightOn = !fightOn; fightNote = ''; if (fightOn) chose = false; sigs.strike = ''; paint(); } },
    h('span', { class: 'fo-pip', 'aria-hidden': 'true' }), h('span', null, 'Fight on'));
  const readout = h('div', { class: 'fc-readout scroll-y', role: 'region', 'aria-label': 'Strike forecast', tabindex: '0' }, sDanger, sHead, sBrief, sBody, sPending, sNote);
  const strike = h('section', { class: 'glass panel strike-panel', 'aria-label': 'Strike' }, readout,
    h('div', { class: 'row fc-act' }, sBtn, fightOnBtn, h('div', { class: 'fc-controls' }, details, viewSeg)));
  // Enter activates on keydown. Auto-repeat can outlive the previous
  // focus, a confirmation window or even a change from Ride to Unleash.
  strike.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
    if (e.target === sBtn && e.key === ' ' && !e.repeat) spaceHeld = true;
  });
  // A native Space press activates on keyup, even if the order changed
  // while the same button retained focus.
  sBtn.addEventListener('blur', () => { spaceHeld = false; });
  sBtn.addEventListener('keyup', e => {
    if (e.key !== ' ') return;
    if (!spaceHeld) e.preventDefault();
    spaceHeld = false;
  });
  // focusable, so a keyboard can scroll back through a long fight (it scrolls under a finger or a wheel as well)
  const fray = h('ol', { class: 'fray-list', 'aria-label': 'Blows struck', tabindex: '0' });
  // each new blow is spoken once (the list itself is rebuilt as the ledger moves, so it cannot be the live region)
  const frayVoice = h('p', { class: 'sr-only', role: 'log', 'aria-live': 'polite' });
  const frayBox = h('section', { class: 'glass panel fray', 'aria-label': 'The fray' },
    h('div', { class: 'row between', style: { marginBottom: '8px' } }, h('h2', { class: 'display', style: { fontSize: '19px' } }, 'The fray'), h('span', { class: 'faint', style: { fontSize: '12px' } }, 'every blow, as the ledger tells it')), fray);
  // the slot is the live region: the war bar is rebuilt inside it, and a node inserted with its own live role is seldom read
  const status = h('div', { class: 'warbar-slot', role: 'status', 'aria-live': 'polite' });
  const isleWindow = h('div', { class: 'isle-window', 'aria-hidden': 'true' });
  const stacked = matchMedia(`${PHONE_UPRIGHT}, ${PHONE_SIDEWAYS}`);
  // your side holds your warband and the fray; theirs, their hold; the strike floats between them
  const el = h('div', { class: 'screen' }, h('div', { class: 'stage' }, canvas),
    h('div', { class: 'hud sk-hud' }, bar.el, status,
      isleWindow,
      h('div', { class: 'cols through' }, h('div', { class: 'col-l sk-left' }, ours, frayBox), theirs),
      h('div', { class: 'row strike-row' }, strike)));

  let targetPid: string | null = ctx.param || null;
  /** A raid won here this visit: the war bar ends on Plunder ✓ instead of starting over. */
  let won: { pid: string; seized: number; home?: boolean } | null = null;
  const offWon = onPlunder((d) => {
    const f = foe();
    if (!f || d.planetId !== f.planetId) return;
    const first = won?.pid !== f.playerId;
    won = { pid: f.playerId, seized: d.seized };
    paint();
    if (first) scene?.get()?.victory();
  });
  /** The striker and the mark, and whether the warden chose them (else the wisest blow is kept chosen). */
  let atk: string | null = null, mark: string | null = null, chose = false;
  let sceneKey = '';
  let scene: ReturnType<typeof mountScene<any>> | null = null;
  const watched = new Set<string>();
  const fallen = new Set<string>();
  /** Beasts the ledger says fell whose bolt is still in the air: they tumble when it lands, not before. */
  const fallingSoon = new Set<string>();
  const told: Told[] = [];
  /** This raid's tale: our blows, theirs felled, ours lost (reset when a fight begins). */
  // `hearts`: each of our beasts' hearts when the fight began, so the tale can tell wounds as well as falls
  let tally = { blows: 0, felled: [] as string[], lost: [] as string[], hearts: new Map<string, number>() }, wasFighting = false;
  const heartsNow = () => new Map([...(empire.commander?.structs.values() || [])].filter((s) => !s.destroyed).map((s) => [s.id, s.health] as [string, number]));
  const listOf = (xs: string[]) => { const c = new Map<string, number>(); for (const x of xs) c.set(x, (c.get(x) || 0) + 1); const parts = [...c].map(([n, k]) => (k > 1 ? `${k} ${n}s` : `their ${n}`)); return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || ''; };
  /** Our beasts that came out of this fight with fewer hearts (and still standing): "your Elder Wyrm took 4 wounds (2 of 6 left)". */
  const woundsTold = () => {
    const hurt = [...(empire.commander?.structs.values() || [])].filter((s) => !s.destroyed && tally.hearts.has(s.id) && s.health < tally.hearts.get(s.id)!)
      .map((s) => { const n = tally.hearts.get(s.id)! - s.health; return `your ${beastName(s.typeId)} took ${n} ${n === 1 ? 'wound' : 'wounds'} (${s.health} of ${s.type?.maxHealth ?? '?'} left)`; });
    return hurt.length > 1 ? hurt.slice(0, -1).join(', ') + ' and ' + hurt[hurt.length - 1] : hurt[0] || '';
  };
  const tale = () => {
    if (!tally.blows) return '';
    const wounds = woundsTold();
    // "lost nothing" only when nothing was lost and nothing hurt: wounds never mend, and the warden should know
    const lost = tally.lost.length ? `, and lost ${listOf(tally.lost).replace(/their /g, 'your ')}` : wounds ? '' : ', and lost nothing';
    return ` In ${tally.blows} ${tally.blows === 1 ? 'blow' : 'blows'} you felled ${tally.felled.length ? listOf(tally.felled) : 'nothing'}${lost}.${wounds ? ` ${wounds.charAt(0).toUpperCase() + wounds.slice(1)}: wounds never mend.` : ''}`;
  };
  const toldKeys = new Set<string>();
  const sigs: Record<string, string> = {};

  const me = () => empire.commander;
  const foe = (): PlayerState | null => (targetPid ? empire.players.get(targetPid) ?? null : null);
  const foeName = () => { const f = foe(); return f ? playerName(f) : 'their warden'; };

  /** If our warband is already abroad, the hold it circles is the foe. */
  const checkRaiders = raiderWatch(() => left || targetPid ? null : me(), 4000, () => paint());
  function resolveTarget() {
    const p = me();
    if (!targetPid && p?.fleet?.status === 'away' && p.target) targetPid = p.target.Planet.owner;
    // Raiders over our own isle: they are the foe.
    if (!targetPid) targetPid = checkRaiders()[0]?.owner ?? null;
    if (targetPid && !watched.has(targetPid) && !wallet.byPlayer(targetPid)) { watched.add(targetPid); empire.watch(targetPid); }
  }

  function ourBeasts(p: PlayerState | null) { return p ? [...p.structs.values()].filter((s) => alive(s) && s.type!.category === 'fleet') : []; }
  /** Our warband hangs over their isle. */
  function oursAbroad(): boolean {
    const p = me(), f = foe();
    return !!(p?.planetId && f?.planetId && p.fleet?.status === 'away' && p.fleet.locationId === f.planetId);
  }
  /** Their warband hangs over our isle while ours is home: we defend. */
  function defending(): boolean {
    const p = me(), f = foe();
    return !!(p?.planetId && f && f.fleet?.status === 'away' && f.fleet.locationId === p.planetId && p.fleet?.status !== 'away');
  }
  function theirBeasts(f: PlayerState | null) {
    if (!f) return [];
    if (defending()) return [...f.structs.values()].filter((s) => alive(s) && s.type!.category === 'fleet');
    const home = f.fleet?.status !== 'away';
    return [...f.structs.values()].filter((s) => alive(s) && (s.type!.category === 'planet' || home));
  }
  const inFight = () => oursAbroad() || defending();

  /** Every blow our warband could strike, wisest first. */
  function allMoves(): Move[] { return moves(ourBeasts(me()), theirBeasts(foe()), me(), foe()); }
  /** Once their ward is open, only awake defenders warrant a suggested blow.
   * The warden can still choose another legal mark, even a sleeping one. */
  function suggestion(list = allMoves()): Move | null {
    const f = foe();
    const open = !defending() && f && warbandKnown(f) && !wardKeeper(f);
    return wisest(open ? list.filter(m => m.t.type?.category === 'fleet' && m.t.online) : list);
  }
  /** In their sky with their ward broken: the raid is won by holding the sky, so hallows are not worth a blow. */
  const wardOpen = () => {
    const f=foe();
    return f && oursAbroad() && warbandKnown(f) && !wardKeeper(f);
  };
  function uncertain(p:PlayerState,f:PlayerState) {
    return !warbandKnown(p) || !warbandKnown(f) || (!inFight() && !f.planet);
  }
  function scry(p:PlayerState,f:PlayerState) {
    void empire.refresh(p.playerId);
    void empire.refresh(f.playerId);
  }

  /** Keep the striker and mark sensible as the fight changes; follow the wisest blow until the warden chooses. */
  function settlePicks(list: Move[]) {
    const p = me(), f = foe();
    const a = p?.structs.get(atk || ''), t = f?.structs.get(mark || '');
    if (atk && (!a || !alive(a))) { atk = null; chose = false; }
    if (mark && (!t || !alive(t) || !theirBeasts(f).some((s) => s.id === mark))) { mark = null; chose = false; }
    if (!chose || !atk || !mark) {
      const best = suggestion(list);
      if (best) { atk = best.a.id; mark = best.t.id; return; }
      // nothing in reach: point the Wyrm at their Wyrm, so the panel can say how to get there
      const ow = wyrmOf(p), tw = wyrmOf(f);
      if (!atk && ow && alive(ow)) atk = ow.id;
      if (!mark && tw && alive(tw) && theirBeasts(f).some((s) => s.id === tw.id)) mark = tw.id;
      else if (!mark) mark = theirBeasts(f).find((s) => s.type?.category === 'fleet')?.id || theirBeasts(f)[0]?.id || null;
    }
  }
  // If the matchup is already pinned above the roster, leave the player's scroll position alone.
  function showMatchup() {
    if (world.on || strike.hidden || (!stacked.matches && !isleWindow.clientHeight)) return;
    strike.scrollTop = 0;
    const r = strike.getBoundingClientRect();
    const bottom = parseFloat(getComputedStyle(strike).getPropertyValue('--safe-bottom')) || 0;
    if (r.top >= 0 && r.bottom <= innerHeight - bottom) return;
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    // A short phone needs the full height for the forecast and controls.
    // On a larger one the panel layer scrolls with room for the header.
    if (matchMedia(PHONE_SIDEWAYS).matches) bar.el.parentElement?.scrollTo({ top: 0, behavior });
    else strike.scrollIntoView({ block: isleWindow.clientHeight ? 'center' : 'start', behavior });
  }
  /** Choosing a mark brings a striker that can reach it (the one the warden chose, if it can). */
  function chooseMark(id: string) {
    const list = allMoves().filter((m) => m.t.id === id);
    if (atk && !list.some((m) => m.a.id === atk)) { const best = list[0]; if (best) atk = best.a.id; }
    else if (!atk && list[0]) atk = list[0].a.id;
    mark = id; chose = true; strikeNote = ''; paint(); showMatchup();
  }
  /** Choosing a striker keeps the mark if it can reach it, else takes its wisest mark. */
  function chooseStriker(id: string) {
    atk = id; chose = true; strikeNote = '';
    const p = me(), f = foe(), a = p?.structs.get(id), t = f?.structs.get(mark || '');
    if (a && (!t || !reach(a, t).weapon)) { const best = allMoves().find((m) => m.a.id === id); if (best) mark = best.t.id; }
    paint(); showMatchup();
  }

  function remountScene(p: PlayerState | null, f: PlayerState | null) {
    // The current scene owns the impact clock. Reconcile missing models
    // after the last answer, even when an entire raiding party departs.
    if (playing && scene?.get()) return;
    // the first sky waits (a few seconds at most) for both warbands, so it is built once, not twice
    if (!scene && Date.now() - openedAt < 4000 && ((targetPid && !f) || (wallet.active?.playerId && !p))) {
      if (!firstWait) firstWait = window.setTimeout(() => { firstWait = 0; paint(); }, 4000 - (Date.now() - openedAt));
      return;
    }
    const mineList = ourBeasts(p), theirList = theirBeasts(f);
    const key = mineList.map((s) => s.id).join(',') + '|' + theirList.map((s) => s.id).join(',');
    if (key === sceneKey && scene) {
      // The same Wyrm can descend to a different realm without changing the roster.
      for (const s of [...mineList, ...theirList]) if (s.type?.category === 'fleet') scene.get()?.realm(s.id, realmOf(s));
      return;
    }
    // beasts that only fell have already tumbled out of the sky: no need to wake the whole isle again
    const had = new Set(sceneKey.split(/[|,]/).filter(Boolean)), now = key.split(/[|,]/).filter(Boolean);
    if (scene?.get() && now.every((id) => had.has(id)) && [...had].every((id) => now.includes(id) || fallen.has(id) || fallingSoon.has(id))) { sceneKey = key; return; }
    // a beast that just fell tumbles on the scene it fell in; rebuild once the tumble is over
    const since = Date.now() - fellAt;
    if (scene && since < 2600) { if (!remountLater) remountLater = window.setTimeout(() => { remountLater = 0; paint(); }, 2700 - since); return; }
    const pack = (list: OwnedStruct[]) => list.map((s) => ({ id: s.id, type: s.typeId, realm: s.type!.category === 'fleet' ? realmOf(s) : undefined, roams: s.type!.category === 'fleet', label: beastName(s.typeId) }));
    // Joining as a guest and then binding a warden, or receiving a late
    // answer for just one side, needn't tear down the whole battlefield.
    const running=scene?.get();
    const [oldOurs,oldTheirs]=sceneKey.split('|'), [newOurs,newTheirs]=key.split('|');
    if (running && (!oldOurs || oldOurs===newOurs) && (!oldTheirs || oldTheirs===newTheirs)
      && (oldOurs===newOurs || running.arrive('ours',pack(mineList),p ? playerName(p) : undefined,oursAbroad()))
      && (oldTheirs===newTheirs || running.arrive('theirs',pack(theirList),f ? playerName(f) : undefined,defending()))) {
      sceneKey=key;
      return;
    }
    sceneKey = key;
    tip.show(null); // the old scene's hover never says goodbye
    scene?.dispose();
    world.moved(false);
    scene = mountScene(canvas, (c) => K.skirmish(c, {
      tooltip: tip.el,
      ours: pack(mineList), theirs: pack(theirList),
      oursIsle: p?.planetId, theirsIsle: f?.planetId,
      // a nameless warden is "Warden 1-2", never a bare ledger mark
      oursName: me() ? playerName(me()!) : undefined, theirsName: foe() ? playerName(foe()!) : undefined, hasFoe: !!targetPid,
      oursAbroad: oursAbroad(), theirsAbroad: defending(),
      onView: (m: boolean) => world.moved(m),
      onPick: (id: string | null) => {
        if (playing || !id || fallingSoon.has(id) || fallen.has(id)) return;
        if (ourBeasts(me()).some((s) => s.id === id)) chooseStriker(id);
        else if (theirBeasts(foe()).some((s) => s.id === id)) chooseMark(id);
      },
      onHover: (id: string | null) => {
        const o = id && me()?.structs.get(id), t = id && foe()?.structs.get(id), s = o || t;
        if (s && (!alive(s) || fallingSoon.has(s.id))) { tip.show(null); return; }
        if (!s) { tip.show(null); return; }
        const name=beastName(s.typeId), max=s.type!.maxHealth;
        tip.show(`${name} · ${s.health} of ${max} hearts`, o ? 'yours · click to strike with it' : 'theirs · click to mark it',
          `${name} · ${s.health}/${max} ♥`);
      },
    }), (c) => { c.mark('a', atk); c.mark('t', mark); c.mark('g', guardId); if (view !== 'all') c.view(view); framer.soon(); });
  }

  /** Keep the gulf in the open sky: between the two sides, under the war bar and above the strike; on a phone held
   * upright, in the window above the panels; held sideways, left of the panel column. */
  function reframe() {
    const ctl = scene?.get();
    if (!canvas.isConnected) return;
    const sideL = el.querySelector('.sk-left'), row = el.querySelector('.strike-row');
    const sideways = stacked.matches && !isleWindow.clientHeight;
    const g = openSky(canvas, {
      window: isleWindow,
      tops: [bar.el, status], bottoms: [row, sideways ? document.querySelector('.path:has(.path-pill)') : null],
      sides: sideways ? [status, row, sideL, theirs] : [sideL, theirs],
    });
    // The strike is the one panel that stays in World. Account for its
    // live size, including a wrapped warning or the Fight on control.
    if (g && world.on && !strike.hidden) {
      const c = canvas.getBoundingClientRect(), b = strike.getBoundingClientRect();
      if (b.left > c.left + c.width / 2) {
        g.w = b.left - c.left - 6;
        g.dx = (g.w - g.cw) / 2;
      } else if (b.height > 0) {
        const top = Math.min(g.ch * .1, world.el.getBoundingClientRect().bottom - c.top + 4);
        g.h = Math.max(90, b.top - c.top - top - 6);
        g.dy = top + (g.h - g.ch) / 2;
      }
    }
    if (!ctl?.frame) {
      paintedSky(canvas,g,me()?.structs.get(atk || '')?.typeId,foe()?.structs.get(mark || '')?.typeId);
      return;
    }
    if (!g) return;
    // A 38° vertical field of view spans 0.689 times the viewing distance.
    // Leave room for the labelled front rank at the top and both near rims below.
    const both = view === 'all';
    const distance = (g.cw < g.ch ? 128 : 82) * (both ? 1 : .72);
    const fit = Math.max(.82, (both ? 66 : 54) / g.w * g.ch / (.689 * distance), 34 / g.h * g.ch / (.689 * distance));
    ctl.frame(g.dx, g.dy, fit, g);
  }
  const framer = keepFramed(reframe, bar.el);
  // Scroll only the relevant list. scrollIntoView here would pull the entire page off the battle.
  function revealPick(panel: HTMLElement) {
    const row = panel.querySelector<HTMLElement>('.item[aria-pressed="true"]');
    const list = row?.closest('ul');
    if (!row || !list || list.scrollHeight <= list.clientHeight) return;
    const b = row.getBoundingClientRect(), clip = list.getBoundingClientRect();
    if (b.top < clip.top || b.bottom > clip.bottom) {
      // Begin with a complete row rather than cutting a portrait in half at the header.
      const offset = Math.min(b.top - (clip.height - b.height) / 2, clip.top + list.scrollHeight - clip.height - list.scrollTop);
      const first = [...list.children].reverse().find((child) => child.getBoundingClientRect().top <= offset);
      list.scrollTop += (first || row).getBoundingClientRect().top - clip.top;
    }
  }
  const rosterResize = new ResizeObserver((entries) => {
    for (const { target } of entries) revealPick(target as HTMLElement);
  });
  rosterResize.observe(ours);
  rosterResize.observe(theirs);
  const offWorld = world.onChange(() => framer.soon());
  let fellAt = 0, remountLater = 0, firstWait = 0, left = false, guardId: string | null = null;
  const openedAt = Date.now();
  let readingSince = 0, slowCheck = 0, readingFor: string | undefined;   // when we began waiting for a sworn warden's warband to be read

  /* ── striking ─────────────────────────────────────────────────────── */

  /** The strike rite in flight for this warden, if any (one at a time: breath is shared). */
  const pendingStrike = (): TxJob | undefined => { const p = me(); return p ? txq.active.find((j) => j.playerId === p.playerId && j.msgs.some((m) => /MsgStructAttack$/.test(m.typeUrl))) : undefined; };
  const canCancel = (job?: TxJob) => job?.status === 'waiting' || job?.status === 'queued';
  const moving = (p:PlayerState) => !!pendingRide(p.playerId);

  /** The big button does the next thing: ride out when at home, strike when in their sky. */
  function press() {
    const p = me(), f = foe();
    if (!p || !f) return;
    const job = pendingStrike();
    // Another warden's blow must not steal the chance to cancel a waiting order.
    if (job && canCancel(job)) {
      txq.cancel(job.id);
      if (fightOn) { fightOn = false; fightNote = 'Fight on rests: you called the blow off.'; sigs.strike = ''; }
      paint(); return;
    }
    if (playing) return;
    if (won && won.pid === targetPid) { ctx.go('/hold'); return; }
    if (moving(p)) return;
    if (!inFight()) {
      if (!p.planetId || !f.planetId) return;
      if (uncertain(p,f)) { scry(p,f); return; }
      const w = wyrmOf(p), g = w && alive(w) && !unguardedOk ? guardFor(p, w) : null;
      if (g && w && !guarding) { guardWyrm(g, w); return; }
      // a Wyrm on its last hearts rides only on a second, deliberate press: a raid rides on it
      if (w && alive(w) && w.health <= 2 && menaced(w) && !confirmed('ride')) return;
      armed = null;
      rideOut(); return;
    }
    const wise = fightDefault();
    if (wise === 'guard') { const w = wyrmOf(p)!, g = guardFor(p, w)!; guardWyrm(g, w); return; }
    if (wise === 'home') { rideHome(); return; }
    unleash();
  }
  function rideOut() {
    const p = me(), f = foe();
    if (!p || !f) return;
    if (uncertain(p,f)) { scry(p,f); return; }
    const full = skyFull(f.planet, p);
    if (full) { say(full); return; }
    try { act.fleetMove(p, f.planetId, 'skirmish'); } catch (e) { say(retellError((e as Error).message)); }
  }
  function rideHome() {
    const p = me(); if (!p) return;
    try { act.fleetMove(p, p.planetId, 'skirmish'); } catch (e) { say(retellError((e as Error).message)); }
  }
  /** Trouble is told under the button, where the warden is looking. */
  function say(t: string) { if (strike.hidden) { toast(t, 'enemy', 7000); return; } strikeNote = t; paint(); }

  function unleash() {
    const p = me(), f = foe();
    const a = p?.structs.get(atk || ''), t = f?.structs.get(mark || '');
    if (!p || !a || !t) return;
    if (!wallet.unlocked) { say('Your soulstone is sealed: unseal it from the top bar to strike.'); return; }
    const block = actionBlock(p); if (block) { say(retellError(block)); return; }
    if (!a.online) { say(`Your ${beastName(a.typeId)} slumbers: wake it at your Hold to strike with it.`); return; }
    const r = reach(a, t);
    if (!r.weapon) { if (r.soar) soar(a, r.soar); else say(retellError(r.why)); return; }
    // a blow whose answer would likely fell your Wyrm is struck only on a second, deliberate press
    const fc = forecast(a, t, r.weapon, f);
    // a deadly blow asks twice; at home it does not: their warband strikes the Wyrm whether or not it swings,
    // and a question read while they strike cost a defender her one blow
    if (fc && isWyrm(a) && fc.lost >= 0.5 && !fightOn && !defending() && !confirmed(`${a.id}>${t.id}`)) return;
    armed = null;
    strikeNote = '';
    try {
      const job = act.attack(p, a, [t.id], r.weapon);
      claimJob(job.id); pendingClaims.add(job.id);
      // the queue says "done" a moment before this blow's events are read: Fight on waits for them
      unheard = job.id;
      const off = txq.onSettled((j) => {
        if (j.id !== job.id) return;
        off(); pendingClaims.delete(j.id);
        if (unheard === j.id) unheard = null;
        if (j.status === 'success') hear(j.events || [], j.hash || j.id, j.height);
        else if (j.status === 'failed') {
          // Fight on never strikes again into a refusal: it rests and says why
          if (fightOn) { fightOn = false; fightNote = 'Fight on stops: the last blow was refused.'; }
          say(`The blow did not land: ${retellError(j.error || 'the ledger refused')}.`);
        }
        paint();
      });
      settleOffs.push(off);
      // a strike chosen for us this time is still ours next time: stop following the suggestion
      chose = true;
      paint();
    } catch (e) { say(retellError((e as Error).message)); }
  }
  /** The Elder Wyrm strikes only in its own realm: soaring there is one rite. */
  function soar(a: OwnedStruct, to: Ambit) {
    const p = me(); if (!p) return;
    if (!wallet.unlocked) { say('Your soulstone is sealed: unseal it from the top bar.'); return; }
    try { act.move(p, a, 'fleet', to, 0); toast(`Your Elder Wyrm soars into ${inRealm(to)}.`, 'player', 3500); } catch (e) { say(retellError((e as Error).message)); }
  }
  let strikeNote = '', lastAM = '';
  /** A deadly blow (or ride) pressed once: it waits for a second, deliberate press. */
  let armed: { key: string; at: number } | null = null, armTimer = 0, pressAt = 0;
  /** A second press this soon after the first is the same tap twice (a double-tap, a held key), not a choice. */
  const ARM_GAP = 600;
  /** True when this press confirms the deadly `key`; otherwise it arms it (or is ignored as too quick) and
   * the button asks again. The question stays while the pointer or the focus is on the button, and goes
   * a few seconds after both have left. */
  function confirmed(key: string): boolean {
    // when the press happened, not when it was heard: a busy page can hear a double-tap's two taps far apart
    const at = pressAt || performance.now();
    if (armed?.key === key) {
      const quick = at - armed.at < ARM_GAP;
      // a double-tap's second tap, or a held key's repeats: ignored, and each one restarts the wait
      armed.at = at;
      return !quick;
    }
    armed = { key, at };
    clearTimeout(armTimer);
    const check = () => {
      if (!armed || armed.key !== key || left) return;
      if (sBtn.matches(':hover') || document.activeElement === sBtn) { armTimer = window.setTimeout(check, 1000); return; }
      armed = null; paintButton();
    };
    armTimer = window.setTimeout(check, 5000);
    paintButton();
    // said once, out loud, without a new line under the button: a button that moved would catch a double-tap's
    // second tap on whatever slid under it, and lose the pointer that keeps the question standing
    sAlert.textContent = armWarn;
    return false;
  }
  /** What the armed button will do, in a sentence (set when the button is painted armed). */
  let armWarn = '';
  let fightOn = false, fightNote = '', autoBusy = false, unheard: string | null = null;
  /** The blow Fight on would strike: the wisest that never risks the Elder Wyrm, and never one that could fell the striker outright. */
  /** Fight on's blow: never one that could fell our Wyrm, and none that would wound it while another of ours can
   * strike instead (wounds never mend: two players came out of their first Fight on with a Wyrm at 2 of 6). */
  function autoMove(list: Move[]): Move | null {
    const clean = (m: Move) => (isWyrm(m.a) ? m.f.lost === 0 && m.f.backMax === 0 : m.f.lost < 0.5);
    return wisest(list, clean) ?? wisest(list, (m) => (isWyrm(m.a) ? m.f.lost === 0 : m.f.lost < 0.5));
  }
  /** Each bell: if Fight on is set and breath allows, strike; stop, and say why, when it should not go on. */
  function fightOnTick() {
    if (!fightOn || autoBusy || left) return;
    const p = me(); if (!p) return;
    const stop = (why: string) => { fightOn = false; fightNote = why; sigs.strike = ''; queueMicrotask(paint); };
    if (!inFight() || (won && won.pid === targetPid)) { stop(''); return; }
    // once their ward is broken the raid is won by holding their sky, not by striking: rest
    const f=foe();
    if (!f || uncertain(p,f)) { stop('Fight on rests until both warbands are in sight.'); return; }
    if (moving(p)) { stop('Fight on rests while your warband rides.'); return; }
    if (wardOpen()) { stop('Fight on rests. Their ward is broken. Hold their sky while your chant plunders.'); return; }
    if (pendingStrike() || unheard || guarding) return;
    const w = wyrmOf(p);
    // a Wyrm whose guard fell is guarded again before the next blow, as the big button would
    const g = w && alive(w) && !unguardedOk ? guardFor(p, w) : null;
    if (g && w) { autoBusy = true; queueMicrotask(() => { try { guardWyrm(g, w); } finally { autoBusy = false; } }); return; }
    const m = autoMove(allMoves());
    if (!m) { stop('Fight on stops: no blow in reach is safe for your Wyrm.'); return; }
    // a wounded Wyrm fights on only to strike the blow that surely ends it
    const finisher = isWyrm(m.t) && m.f.fellMark >= 0.995;
    if (w && alive(w) && w.health <= 2 && oursAbroad() && menaced(w) && !finisher) { stop(`Fight on stops: your Elder Wyrm has ${w.health} ${w.health === 1 ? 'heart' : 'hearts'}. Strike by hand, or ride home.`); return; }
    if (atk !== m.a.id || mark !== m.t.id) { atk = m.a.id; mark = m.t.id; chose = false; sigs.strike = ''; }
    const cost = m.f.arm.charge;
    if (empire.charge(p) < cost) return;
    autoBusy = true;
    // strike outside this paint: unleash repaints the screen itself
    queueMicrotask(() => {
      try {
        strikeNote = '';
        unleash(); chose = false;
        // a blow that could not even be sent (a sealed soulstone, an overdrawn leyweave) ends Fight on
        if (strikeNote && !pendingStrike()) { fightOn = false; fightNote = 'Fight on stops: ' + strikeNote.charAt(0).toLowerCase() + strikeNote.slice(1); sigs.strike = ''; paint(); }
      } finally { autoBusy = false; }
    });
  }
  const settleOffs: (() => unknown)[] = [];
  const pendingClaims = new Set<string>();

  /* ── the fray: every blow, told and shown ─────────────────────────── */

  const whose = (ownerId?: string) => { const p = me(); if (p && ownerId === p.playerId) return 'your'; const o = ownerId ? empire.players.get(ownerId) : null; return o ? `${playerName(o)}’s` : 'their'; };
  function ownerOf(structId: string): string | undefined { for (const pl of empire.players.values()) if (pl.structs.has(structId)) return pl.playerId; return undefined; }
  const who = (id: string, typeId: number, ownerId?: string) => `${whose(ownerId || ownerOf(id))} ${beastName(typeId || empire.ownerOf(id)?.structs.get(id)?.typeId || 0)}`;

  /** What the ledger says a blow did is true now, before the next read of either warden lands: hearts, falls,
   * and the striker's spent breath. Without this, Fight on struck a beast that had already fallen. */
  function applyBlow(bw: Blow, height?: number) {
    const find = (id: string) => { for (const pl of empire.players.values()) { const st = pl.structs.get(id); if (st) return { pl, st }; } return null; };
    const set = (id: string | undefined, hp: number | undefined, felled: boolean) => {
      const f = id ? find(id) : null; if (!f) return;
      if (hp != null && Number.isFinite(hp)) f.st.health = hp;
      if (felled) { f.st.health = 0; f.st.destroyed = true; }
    };
    for (const sh of bw.shots) {
      set(sh.targetId, sh.targetHpAfter, sh.targetFelled);
      if (sh.blockerId) set(sh.blockerId, sh.blockerHpAfter, sh.blockerFelled);
    }
    set(bw.attackerId, bw.attackerHpAfter, bw.attackerFelled);
    // any rite spends all of a warden's breath: the striker's owner starts again from this bell
    const owner = bw.attackerOwner ? empire.players.get(bw.attackerOwner) : null;
    if (owner && height && height > owner.lastAction) owner.lastAction = height;
  }

  /** A rite's events (from our own settled strike, or the live feed): tell each blow once. */
  function hear(events: { type: string; data: unknown }[], key: string, height?: number) {
    events.forEach((e, i) => {
      if (e.type !== 'EventAttack') return;
      const k = `${key}:${i}`;
      const bw = readBlow(e.data, k, (id) => typeOf(id));
      if (!bw) return;
      // Both the live feed and our settled rite can tell the same blow.
      // A wound to the mark never repeats. Two evades or intercepted
      // blows can leave identical hearts, so keep their receipt identity.
      const wound = bw.shots.some(s => !s.evaded && !s.blockerId && (s.damage > 0 || s.targetFelled));
      const sig = JSON.stringify([wound ? null : key.toUpperCase(), bw.attackerId, bw.attackerHpAfter,
        bw.shots.map(s => [s.targetId, s.targetHpAfter, s.evaded, s.damage, s.blockerId, s.blockerHpAfter])]);
      if (toldKeys.has(sig)) return;
      const p = me(), f = foe();
      const party = new Set([p?.playerId, f?.playerId].filter(Boolean) as string[]);
      const touches = party.has(bw.attackerOwner) || bw.shots.some((s) => party.has(s.targetOwner));
      if (!touches) return;
      toldKeys.add(sig);
      armed = null;
      if (scene?.get()) for (const sh of bw.shots) { if (sh.targetFelled) fallingSoon.add(sh.targetId); if (sh.blockerFelled && sh.blockerId) fallingSoon.add(sh.blockerId); }
      if (scene?.get() && bw.attackerFelled) fallingSoon.add(bw.attackerId);
      applyBlow(bw, height);
      const ours = !!p && bw.attackerOwner === p.playerId;
      told.unshift({ blow: bw, at: Date.now(), ours, fresh: true });
      // the tale keeps count
      if (ours) tally.blows++;
      const fell = (id: string, typeId: number, owner?: string) => { const o = owner || ownerOf(id); if (o === p?.playerId) tally.lost.push(beastName(typeId)); else if (o === f?.playerId) tally.felled.push(beastName(typeId)); };
      for (const sh of bw.shots) { if (sh.targetFelled) fell(sh.targetId, sh.targetType, sh.targetOwner); if (sh.blockerFelled && sh.blockerId) fell(sh.blockerId, sh.blockerType || 0); }
      if (bw.attackerFelled) fell(bw.attackerId, bw.attackerType, bw.attackerOwner);
      if (told.length > 12) told.length = 12;
      show(bw, ours);
      // Pull authoritative hearts immediately. Playback never delays the
      // roster, Fight on, or the next legal move.
      if (p) void empire.refresh(p.playerId);
      if (f && f.playerId !== p?.playerId) void empire.refresh(f.playerId);
    });
    paintFray();
    paint();
  }
  const offTx = live.onTx((tx) => { if (tx.events.some((e) => e.type === 'EventAttack')) hear(tx.events, tx.hash || String(tx.height), tx.height); });

  // Events can arrive faster than a bolt and its answer. Only the visual
  // sequence waits. Every shot retains its own attacker, target and guard.
  const shots: (() => void)[] = [];
  let playing = false;
  let incoming: { title: string; line: string; shot: string } | null = null;
  let exchange: { ours: boolean; attacker: number; target: number; result: string; flight: string } | null = null;
  function playNext() {
    if (left) return;
    const next = shots.shift();
    if (next) { playing = true; next(); return; }
    const ctl = scene?.get();
    const release = () => {
      exchange = null;
      playing = false;
      if (shots.length) playNext();
      else queueMicrotask(paint);
    };
    // Leave the action disabled until both new figures are on their seals.
    if (ctl?.engage()) ctl.after(.44, release);
    else release();
  }

  function show(bw: Blow, ours: boolean) {
    const ctl = scene?.get();
    const theirWyrm = wyrmOf(foe())?.id, myWyrm = wyrmOf(me())?.id;
    const defendingNow = defending(), name = foeName();
    const herald = (id: string) => {
      if (theirWyrm && id === theirWyrm) {
        audio.bell(523.25, 0.2, 3);
        ctl?.after(.2, () => audio.bell(783.99, 0.16, 3));
        if (defendingNow) announce('The raid is broken!', name + '’s Elder Wyrm falls over your isle. Their warband flees.', 'gold');
        else announce('Their Elder Wyrm falls!', 'The ward breaks. Stay for the plunder.', 'gold');
      } else if (myWyrm && id === myWyrm) {
        audio.stinger('vulnerable', 1);
        announce('Your Elder Wyrm has fallen', defendingNow ? 'Your isle lies open to their chant.' : 'The raid is broken. Your warband limps home. A fallen Wyrm hatches anew at full hearts.', 'ember');
      }
    };
    if (!ctl || !bw.shots.length) {
      for (const sh of bw.shots) {
        if (sh.targetFelled) herald(sh.targetId);
        if (sh.blockerFelled && sh.blockerId) herald(sh.blockerId);
      }
      if (bw.attackerFelled) herald(bw.attackerId);
      return;
    }
    const color = ours ? 0xffc04a : 0xff5a3a, answer = ours ? 0xb49bff : 0x8fd8ff;
    function fall(id: string) {
      fallingSoon.delete(id);
      if (fallen.has(id)) return;
      fallen.add(id);
      fellAt = Date.now();
      herald(id);
      ctl.pop(id, 'Falls!', 'fell');
      ctl.after(.32, () => ctl.fell(id), 1.9);
    }
    bw.shots.forEach((sh, index) => shots.push(() => {
      const last = index === bw.shots.length - 1;
      const moved = ctl.engage(ours ? bw.attackerId : sh.targetId, ours ? sh.targetId : bw.attackerId, sh.blockerId || null);
      const victim = sh.blockerId || sh.targetId;
      const guard = sh.blockerId && sh.blockerType ? beastName(sh.blockerType) : '';
      const beat = {
        ours, attacker: bw.attackerType, target: sh.targetType, result: '',
        flight: guard ? `${ours ? 'Their' : 'Your'} ${guard} steps in to guard.` : bw.guided ? 'A seeking blow closes in.' : 'The blow is in flight.',
      };
      exchange = beat;
      queueMicrotask(paint);
      if ((sh.targetFelled || sh.blockerFelled) && (victim === theirWyrm || victim === myWyrm)) {
        incoming = {
          title: (ours ? 'Your ' : name + '’s ') + beastName(bw.attackerType) + ' strikes',
          line: 'The blow bears down on ' + (victim === myWyrm ? 'your' : name + '’s') + ' Elder Wyrm.',
          shot: bw.guided ? 'Seeking blow' : 'Flung blow',
        };
        paintWarbar(me(), foe());
        framer.soon();
      }
      tip.show(null);
      ctl.after(moved ? .46 : 0, () => ctl.strike(bw.attackerId, victim, {
        color, guided: bw.guided, miss: sh.evaded,
        done: () => {
          incoming = null;
          const struck = (ours ? 'Their ' : 'Your ') + (guard || beastName(sh.targetType));
          const fallen = sh.blockerFelled || sh.targetFelled;
          beat.result = sh.evaded ? `${struck} evaded the blow.`
            : `${struck} took ${sh.damage || 'no'} damage${guard ? ' guarding ' + beastName(sh.targetType) : ''}${fallen ? ' and fell' : ''}.`;
          queueMicrotask(paint);
          if (sh.evaded) ctl.pop(sh.targetId, sh.evadedBy ? sh.evadedBy + '!' : 'Turned aside', 'miss');
          else if (sh.blockerId) {
            ctl.pop(sh.blockerId, sh.damage ? '−' + sh.damage : 'No harm', 'guard');
            ctl.pop(sh.targetId, 'Guarded', 'guard');
          } else ctl.pop(sh.targetId, sh.damage ? '−' + sh.damage : 'No harm', sh.damage ? 'hit' : 'miss');
          if (!sh.evaded) audio.bell(ours ? 220 : 174.6, 0.1, 1.1);
          if (!sh.evaded && sh.damage >= 2) ctl.shake(.45);
          const lethal = sh.targetFelled || sh.blockerFelled;
          if (lethal) ctl.shake(sh.targetType === 1 ? 1.3 : .8);
          if (sh.blockerFelled && sh.blockerId) fall(sh.blockerId);
          if (sh.targetFelled) { fall(sh.targetId); audio.bell(130.8, .18, 2.6); }
          else if (!ours && myWyrm === sh.targetId && !sh.evaded && !sh.blockerId && sh.damage && sh.targetHpAfter <= 2) {
            const hp = sh.targetHpAfter;
            toast(`Your Elder Wyrm is down to ${hp} ${hp === 1 ? 'heart' : 'hearts'}, and wounds never mend. If it falls, ${oursAbroad() ? 'the raid breaks' : 'your isle lies open'}.`, 'enemy', 6000);
          }
          let delay = .32;
          const back = (from: string, dmg: number) => {
            ctl.after(delay, () => ctl.strike(from, bw.attackerId, {
              color: answer, dur: .55, done: () => ctl.pop(bw.attackerId, '−' + dmg, 'back'),
            }));
            delay += .28;
          };
          for (const c of sh.counters) if (c.dmg) back(c.by, c.dmg);
          if (sh.back) back(sh.targetId, sh.back);
          if (last && bw.cannon) back(sh.targetId, bw.cannon);
          const answered = delay > .32 ? delay + .32 : 0;
          if (last && bw.attackerFelled) ctl.after(answered, () => fall(bw.attackerId));
          const recoil = last && bw.attackerFelled ? 1.95 : .54;
          ctl.after(Math.max(lethal ? 1.95 : 0, answered + recoil), playNext, lethal || (last && bw.attackerFelled) ? 1.95 : 0);
        },
      }));
    }));
    if (!playing) playNext();
  }

  // Put the cry in the existing live war bar. Its current legal action
  // and progress stay visible and no second card can cover the battle.
  let notice: { title: string; line: string; tone: 'gold' | 'ember' } | null = null;
  let noticeTimer = 0;
  function announce(title: string, line: string, tone: 'gold' | 'ember') {
    clearTimeout(noticeTimer);
    notice = { title, line, tone };
    paintWarbar(me(), foe());
    framer.soon();
    noticeTimer = window.setTimeout(() => { notice = null; paint(); }, 3600);
  }

  function paintFray() {
    clear(fray);
    frayBox.hidden = !told.length;
    const spoken: string[] = [];
    for (const t of told.slice(0, 8)) {
      const { head, bits } = tellBlow(t.blow, who);
      if (t.fresh) spoken.unshift([head, ...bits.map((b) => b.text)].join('. ').replace(/\.\./g, '.'));
      // only a blow just told slides in; the rest stay put as the list is rebuilt
      const cls = 'fray-row ' + (t.ours ? 'ours' : 'theirs') + (t.fresh ? ' fresh' : '');
      t.fresh = false;
      fray.append(h('li', { class: cls },
        h('span', { class: 'fray-ic', 'aria-hidden': 'true' }, glyph(t.ours ? 'skirmish' : 'ward', 15)),
        h('div', { class: 'fray-txt' }, h('p', { class: 'fray-head' }, head),
          h('p', { class: 'fray-bits' }, ...bits.map((b) => h('span', { class: 'fb ' + b.tone }, b.text))))));
    }
    if (spoken.length) frayVoice.textContent = spoken.join(' ');
  }

  /* ── painting ─────────────────────────────────────────────────────── */

  // the panels rebuild as the ledger moves; keyboard focus survives it
  function paint() { if (!left) { keepFocus(el, paintNow); framer.soon(); } }
  function paintNow() {
    if (left) return; // a late ledger answer after leaving must not watch anyone again
    resolveTarget();
    const p = me(), f = foe();
    if (p) { readingSince = 0; clearTimeout(slowCheck); }
    const ctl = scene?.get();
    // A warden's history can contain losses from before this fight.
    // Leave time to tumble only if a model actually started its fall.
    for (const pl of [f, p]) if (pl) for (const s of pl.structs.values()) {
      if (!s.destroyed || fallen.has(s.id) || fallingSoon.has(s.id)) continue;
      fallen.add(s.id);
      if (ctl?.fell(s.id)) fellAt = Date.now();
    }
    const list = allMoves();
    settlePicks(list);
    const am = `${atk || ''}|${mark || ''}`;
    if (am !== lastAM) { lastAM = am; strikeNote = ''; armed = null; }
    const a = p?.structs.get(atk || ''), t = f?.structs.get(mark || '');
    const r = a && t ? reach(a, t) : null;
    const fc: Forecast | null = a && t && r?.weapon ? forecast(a, t, r.weapon, f) : null;
    guardId = fc?.guard?.id || null;
    remountScene(p, f);
    const sc = scene?.get();
    sc?.setIsle('ours', p?.planetId);
    sc?.setIsle('theirs', f?.planetId);
    sc?.mark('a', atk); sc?.mark('t', mark); sc?.mark('g', guardId);
    // a warband over the other isle is drawn there, and flies when it rides
    sc?.abroad('ours', oursAbroad()); sc?.abroad('theirs', defending());
    // a fight that begins starts a new tale
    const fighting = inFight();
    if (fighting && !wasFighting && !(won && won.pid === targetPid)) tally = { blows: 0, felled: [], lost: [], hearts: heartsNow() };
    wasFighting = fighting;
    // a won raid stays won until the warband rides out again (a new raid, even on the same hold)
    if (won && won.pid === targetPid && !inFight()) won.home = true;
    if (won && won.home && inFight()) won = null;

    paintOurs(p, list);
    paintTheirs(p, f, list);
    paintStrike(p, a, t, r, fc, list);
    paintButton();
  }

  /** One section repaints only when what it says has changed. */
  const changed = (k: string, sig: string) => { if (sigs[k] === sig) return false; sigs[k] = sig; return true; };

  function chant(p: PlayerState) {
    const task = pow.active.find(x => x.kind === 'raid' && x.playerId === p.playerId && x.objectId === p.fleetId && x.planetId === p.fleet?.locationId);
    if (p.restored) return { pct: null, note: 'Reading the raid' };
    if (!task) return { pct: null, note: 'Awaiting raid bell' };
    const met = pow.met(task);
    const note = task.status === 'submitting' ? 'Sending' : wallet.state === 'locked' ? 'Unseal to continue'
      : live.state !== 'live' ? 'Waiting for bells' : task.waits ? 'Checking ward'
      : task.holdUntil && live.height < task.holdUntil ? 'Retry pending'
      : !pow.settings.enabled && !met ? 'Chant paused' : !pow.settings.autoSubmit && met ? 'Auto-finish off'
      : task.status === 'failed' ? 'Interrupted' : met ? 'Ready' : '';
    return { pct: Math.round(pow.ripeness(task) * 100), note };
  }

  /** Where the raid stands, what wins it, and the one thing to do next. */
  function paintWarbar(p: PlayerState | null, f: PlayerState | null) {
    const lines: { step?: number; title: string; line: string; tone: 'gold' | 'ember' | 'calm'; act?: [string, () => void, boolean?]; wyrm?: OwnedStruct | null; guards?: OwnedStruct[]; plunder?: number | null; warn?: string }[] = [];
    const myW = wyrmOf(p);
    const lowWyrm = myW && alive(myW) && myW.health <= Math.ceil(myW.type!.maxHealth / 3) && inFight() ? `Your Elder Wyrm has ${myW.health} of ${myW.type!.maxHealth} hearts. If it falls, ${defending() ? 'your isle lies open' : 'the raid breaks'}. ${NO_MENDING}` : undefined;
    // a wounded Wyrm at home: no rite heals it, and the warden should know before riding on it
    const wounded = myW && alive(myW) && myW.health < myW.type!.maxHealth && !inFight() ? `Your Elder Wyrm has ${myW.health} of ${myW.type!.maxHealth} hearts. ${NO_MENDING}` : undefined;
    if (!p) {
      if (!wallet.active?.playerId) lines.push({ title: 'Borrow a warband', line: 'Try a free battle with Ysolde’s beasts. Swear the oath to raid for real.', tone: 'calm', act: ['Play a battle', () => ctx.go('/brood'), true] });
      else {
        // a ledger that stays silent is said plainly, with a way to ask again
        if (!readingSince || readingFor !== wallet.active.playerId) { readingFor = wallet.active.playerId; readingSince = Date.now(); clearTimeout(slowCheck); slowCheck = window.setTimeout(() => paint(), 15500); }
        lines.push(Date.now() - readingSince < 15000 ? { title: 'Reading your warband…', line: 'From the ledger.', tone: 'calm' }
          : { title: 'The ledger is not answering yet', line: 'Your warband appears the moment it does.', tone: 'calm', act: ['Try again', () => empire.refresh(wallet.active?.playerId)] });
      }
    } else if (won && won.pid === targetPid) {
      lines.push({ step: 4, title: won.seized > 0 ? 'Raid won!' : 'Raid won, but the cupboard was bare', line: (won.seized > 0 ? `${won.seized === 1 ? 'A sheaf of wildroot rides' : `${won.seized} sheaves of wildroot ride`} home with you. Brew ${won.seized === 1 ? 'it' : 'them'} before anyone takes ${won.seized === 1 ? 'it' : 'them'} back.` : 'Their isle held nothing unbrewed this time.') + tale(), tone: 'gold', act: ['Go to your Hold', () => ctx.go('/hold'), true] });
    } else if (!p.planetId && !p.restored) {
      lines.push({ title:'Your warband needs a home', line:'Choose Seek Isle in your Hold before you ride out.', tone:'calm', act:['Go to your Hold', () => ctx.go('/hold'), true] });
    } else if (!targetPid) {
      lines.push({ step: 0, title: 'Choose a hold to raid', line: 'Wardens with wildroot left unbrewed are worth the ride. Find one in the Sky Atlas.', tone: 'calm', act: ['Open the Atlas', () => ctx.go('/atlas'), true] });
    } else if (!f) {
      const id=targetPid;
      if (empire.watchFailed(id)) lines.push({ title:'Their Hold is out of sight', line:'Their ward and guards are unknown.', tone:'calm', act:['Scry again', () => void empire.refresh(id)] });
      else lines.push({ step: 0, title: 'Scrying their hold…', line: 'Reading their beasts from the ledger.', tone: 'calm' });
    } else if (!f.planetId && !inFight() && !f.restored) {
      lines.push({ title:'This warden holds no isle', line:'Choose a rival with an isle in the Sky Atlas.', tone:'calm', act:['Open the Atlas', () => ctx.go('/atlas'), true] });
    } else if (uncertain(p,f)) {
      lines.push({ title:'The warbands are out of sight', tone:'calm', act:['Scry again', () => scry(p,f)],
        line:inFight() ? 'Part of the field is hidden. Check who stands guard before striking.' : 'The ledger gave a partial answer. Check who stands guard before riding out.' });
    } else if (defending()) {
      const tw = wyrmOf(f);
      lines.push({ title: 'Raiders over your isle!', line: tw && alive(tw) ? `Fell ${foeName()}’s Elder Wyrm and their raid breaks. Until then they chant against your ward.` : `${foeName()}’s Elder Wyrm has fallen: their raid is broken.`, tone: 'ember', wyrm: tw, guards: tw ? guardsOf(tw, f) : [], warn: lowWyrm });
    } else if (!oursAbroad() && (!myW || !alive(myW) || !myW.online)) {
      // a warband rides on its Elder Wyrm: without one awake, it cannot leave the isle
      const dead = !myW || !alive(myW);
      lines.push({ step: 1, title: dead ? 'Your Elder Wyrm has fallen' : 'Your Elder Wyrm slumbers', line: (dead ? 'Every raid rides on its back. Hatch a new one at your Hold, then come back for them.' : 'A warband rides on its Wyrm: wake it at your Hold before you ride out.') + (dead ? tale() : ''), tone: 'ember', act: [dead ? 'Hatch anew at your Hold' : 'Wake it at your Hold', () => ctx.go('/hold'), true] });
    } else if (!oursAbroad()) {
      const keeper = wardKeeper(f), tw = wyrmOf(f);
      const loot = f.ore > 0 ? `their ${f.ore} ${f.ore === 1 ? 'sheaf' : 'sheaves'} of wildroot` : 'whatever wildroot they leave unbrewed';
      const goal = keeper ? 'Fell their Elder Wyrm' : 'Their ward is open. Ride out';
      const warning = 'Your hold stays unguarded while you’re away.';
      lines.push({ step: 1, title: `Raid ${foeName()}’s hold`, line: `${goal} to plunder ${loot}. ${warning}`, tone: 'gold', wyrm: keeper ? tw : null, guards: keeper && tw ? guardsOf(tw, f) : [], warn: wounded });
    } else {
      const keeper = wardKeeper(f), tw = wyrmOf(f);
      if (keeper) {
        const g = guardsOf(keeper, f);
        lines.push({ step: 2, title: `Fell ${foeName()}’s Elder Wyrm`, line: g.length ? `Their ${g.map((x) => beastName(x.typeId)).join(' and ')} ${g.length > 1 ? 'guard' : 'guards'} it and ${g.length > 1 ? 'take' : 'takes'} the blows meant for it. While their Wyrm stands, their ward holds and the plunder waits.` : 'While it stands, their ward holds and the plunder waits.', tone: 'ember', act: ['Ride home', rideHome], wyrm: tw, guards: g, warn: lowWyrm });
      } else {
        lines.push({ step: 3, title: 'Their ward is broken', line: f.ore > 0 ? `Stay to seize ${f.ore} ${f.ore === 1 ? 'sheaf' : 'sheaves'} of wildroot.` : 'No wildroot yet. Your chant takes any that ripens.', tone: 'gold', act: ['Ride home', rideHome], warn: lowWyrm });
      }
    }
    const L = lines[0];
    if (incoming && !won) {
      Object.assign(L, incoming, { tone: 'ember', plunder: null, wyrm: null });
      if (L.step === 3) L.step = 2;
    } else if (notice && !won) {
      Object.assign(L, notice);
      if (notice.tone==='gold') L.wyrm=null;
    }
    // The ward can fall before the ledger starts a raid clock. Reserve
    // the same row for that wait, then show the real chant as it matures.
    const progress = p && f && !incoming && !won && oursAbroad() && (L.step===3 || notice?.tone==='gold') ? chant(p) : null;
    L.plunder = progress?.pct;
    if (progress && notice?.tone==='gold' && f?.ore) L.line = `Stay to seize ${f.ore} ${f.ore===1 ? 'sheaf' : 'sheaves'} of wildroot.`;
    const lowerHome = !strike.hidden && (sBtn.dataset.tut==='home' || sDanger.querySelector('[data-order="home"]'));
    if (lowerHome && L.act?.[0]==='Ride home') L.act = undefined;
    // a Wyrm without a guard, in a fight or about to ride: one tap sets the best one beside it
    const wg = myW && alive(myW) && !(won && won.pid === targetPid) && f && ((!sDanger.childElementCount && inFight()) || L.step === 1) ? guardFor(p!, myW) : null;
    // the plunder bar moves every few seconds: it is updated in place, never by a rebuild under the cursor
    const sig = JSON.stringify([L.step, L.title, L.line, L.tone, incoming?.shot, progress?.note, L.act?.[0], L.wyrm?.health, L.wyrm?.id, (L.guards || []).map((g) => g.id + g.health), L.plunder != null, L.warn, !!p && !defending(), wg?.id, guarding, unguardedOk, inFight()]);
    if (!changed('warbar', sig)) { if (L.plunder != null && plunderBar && plunderPct) { plunderBar.style.width = Math.max(4, L.plunder) + '%'; plunderPct.textContent = `${L.plunder}%`; } return; }
    clear(status);
    plunderBar = L.plunder != null ? h('i', { style: { width: Math.max(4, L.plunder) + '%' } }) : null;
    plunderPct = L.plunder != null ? h('span', { class: 'mono' }, `${L.plunder}%`) : null;
    const steps: [string, number][] = [['Choose a foe', 0], ['Ride out', 1], ['Fell their Wyrm', 2], ['Plunder', 3]];
    const at = L.step ?? -1;
    const stepper = p && !defending() && L.step != null ? h('ol', { class: 'stepper', 'aria-label': 'Raid steps' }, ...steps.map(([label, i]) => {
      const state = at === 4 || i < at ? 'done' : i === at ? (i === 3 ? 'run' : 'now') : '';
      return h('li', { class: state, 'aria-current': state === 'now' || state === 'run' ? 'step' : undefined }, h('span', { class: 'n' }, state === 'done' ? '✓' : String(i + 1)), h('span', { class: 't' }, label));
    })) : null;
    status.append(h('div', { class: `glass warbar ${L.tone}` },
      stepper,
      h('div', { class: 'wb-main' },
        h('div', { class: 'wb-text' },
          h('p', { class: 'wb-title' }, L.title, defending() ? [' · ', h('a',{href:'/muster'},'Muster Bell')] : null),
          h('p', { class: 'wb-line' }, L.line),
          incoming && !won ? h('p', { class: 'wb-incoming' }, glyph('skirmish', 14), incoming.shot) : null,
          L.wyrm && alive(L.wyrm) ? h('p', { class: 'wb-wyrm' }, h('span', { class: 'k' }, 'Their Elder Wyrm'),
            h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${L.wyrm.health} of ${L.wyrm.type!.maxHealth}` }, hearts(L.wyrm.health, L.wyrm.type!.maxHealth)),
            ...(L.guards || []).map((g) => h('span', { class: 'wb-guard' }, glyph('ward', 13), `${beastName(g.typeId)} guards it`, h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${g.health} of ${g.type!.maxHealth}` }, hearts(g.health, g.type!.maxHealth))))) : null,
          progress ? h('p', { class: 'wb-plunder' }, h('span', { class: 'k' }, 'Plunder chant'),
            progress.note ? h('span', null, progress.note) : plunderBar ? h('span', { class: 'bar' }, plunderBar) : null, plunderPct) : null,
          L.warn ? h('p', { class: 'wb-warn' }, icon(ICON.warn, 14), L.warn) : null,
          wg ? h('p', { class: 'wb-guardme' }, glyph('ward', 14), h('span', null, 'Your Elder Wyrm stands unguarded.'),
            h('button', { type: 'button', class: 'btn small', disabled: guarding, onclick: () => guardWyrm(wg, myW!) }, guarding ? 'Setting the guard…' : `Guard it with your ${beastName(wg.typeId)}`, h('span', { class: 'cost' }, `${wg.type!.defendChangeCharge} breath`)),
            !inFight() && !unguardedOk ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { unguardedOk = true; sigs.warbar = ''; rideOut(); } }, 'Ride out unguarded') : null) : null),
        !p && !wallet.active?.playerId ? h('button', { class: 'btn small', type: 'button', onclick: ctx.oath }, 'Swear the oath') : null,
        L.act ? h('button', { type: 'button', class: L.act[2] ? 'btn gold' : 'btn small', 'data-tut': L.act[0] === 'Ride home' ? 'home' : null, onclick: L.act[1] }, L.act[0]) : null)));
  }

  let plunderBar: HTMLElement | null = null, plunderPct: HTMLElement | null = null;
  let guarding = false;
  /** In a fight, what the big button should do before any blow: guard an unguarded Wyrm again, or take a Wyrm
   * on its last hearts home when something of theirs can still strike it and no blow surely ends their Wyrm. Never while a blow is in flight or chosen by hand. */
  function fightDefault(): 'guard' | 'home' | null {
    const p = me(); if (!p || !inFight() || chose || pendingStrike() || guarding) return null;
    const w = wyrmOf(p); if (!w || !alive(w)) return null;
    if (!unguardedOk && guardFor(p, w)) return 'guard';
    if (oursAbroad() && w.health <= 2 && menaced(w)) {
      const best = suggestion();
      const finisher = best && isWyrm(best.t) && best.f.fellMark >= 0.995 && best.f.lost === 0;
      if (!finisher) return 'home';
    }
    return null;
  }
  /** Something of theirs still stands that can strike our Wyrm in its realm: only then is a low Wyrm in danger. */
  function menaced(w: OwnedStruct): boolean { return theirBeasts(foe()).some((s) => !!reach(s, w).weapon); }
  /** The warden chose to ride without setting a guard: the big button stops offering one. */
  let unguardedOk = false;
  /** The best guard for our Wyrm: one in its realm blocks the blow, any other still strikes back; the hardiest first. */
  function guardFor(p: PlayerState, w: OwnedStruct): OwnedStruct | null {
    if (guardsOf(w, p).length) return null;
    const free = ourBeasts(p).filter((s) => s.id !== w.id && s.online && s.type!.canDefend && !s.protectedStructIndex);
    free.sort((a, b) => Number(b.ambit === w.ambit) - Number(a.ambit === w.ambit) || b.health - a.health);
    return free[0] || null;
  }
  function guardWyrm(g: OwnedStruct, w: OwnedStruct) {
    const p = me(); if (!p) return;
    if (!wallet.unlocked) { say('Your soulstone is sealed: unseal it from the top bar.'); return; }
    try {
      const job = act.defend(p, g, w.id);
      guarding = true; sigs.warbar = ''; paint();
      toast(`Your ${beastName(g.typeId)} ${g.ambit === w.ambit ? 'will take the blows meant for your Elder Wyrm' : 'will strike back at whoever strikes your Elder Wyrm'}.`, 'player', 4500);
      const off = txq.onSettled((j) => { if (j.id !== job.id) return; off(); guarding = false; sigs.warbar = ''; if (j.status === 'failed') { unguardedOk = true; say(`The guard was not set: ${retellError(j.error || 'the ledger refused')}.`); } void empire.refresh(p.playerId); paint(); });
      settleOffs.push(off);
    } catch (e) { say(retellError((e as Error).message)); }
  }

  function paintOurs(p: PlayerState | null, list: Move[]) {
    const mine = ourBeasts(p);
    const sig = JSON.stringify([!!p, wallet.active?.playerId, atk, inFight(), mine.map((s) => [s.id, s.health, s.online, s.ambit, s.defenders, list.filter((m) => m.a.id === s.id).length])]);
    if (!changed('ours', sig)) return;
    clear(ours);
    // The war bar already invites a guest to swear the oath.
    ours.classList.toggle('guest', !p && !wallet.active?.playerId);
    ours.append(h('h2', { class: 'display', style: { marginBottom: '8px' } }, 'Your warband'));
    if (!mine.length) ours.append(h('p', { class: 'empty' }, !p ? (wallet.active?.playerId ? 'Reading…' : 'No warband yet.')
      : h('span', null, 'No beasts ride with you yet. ', h('a', { href: '/hold' }, 'Summon one at your Hold'), '.')));
    // the Wyrm first: every raid rides on it
    const sorted = [...mine].sort((x, y) => Number(isWyrm(y)) - Number(isWyrm(x)));
    ours.append(h('ul', { class: 'list scroll-y' }, ...sorted.map((s) => {
      const n = list.filter((m) => m.a.id === s.id).length;
      const t = s.type!;
      const g = guardsOf(s, p);
      const sub = `${REALM_NAME[realmOf(s)]} · ${!s.online ? 'slumbering' : !t.primaryWeaponCharge ? 'cannot strike' : inFight() ? (n ? `${n} in reach` : 'nothing in reach') : `strikes for ${t.primaryWeaponCharge} breath`}${g.length ? ` · guarded by ${g.map((x) => beastName(x.typeId)).join(', ')}` : ''}`;
      return h('li', null, h('button', { type: 'button', class: 'item' + (atk === s.id ? ' on' : ''), 'data-key': 'ours:' + s.id, 'aria-pressed': String(atk === s.id), onclick: () => chooseStriker(s.id) },
        h('span', { class: 'l' }, portrait(s.typeId, 34),
          h('span', { style: { minWidth: '0' } }, h('span', { class: 'nm' }, beastName(s.typeId), isWyrm(s) ? h('span', { class: 'badge wyrm' }, 'heart of the raid') : null), h('span', { class: 'sub' }, sub))),
        h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${s.health} of ${t.maxHealth}` }, hearts(s.health, t.maxHealth))));
    })));
    revealPick(ours);
  }

  function paintTheirs(p: PlayerState | null, f: PlayerState | null, list: Move[]) {
    // No foe yet: the far isle's own plate says so; empty battle panels would only look broken.
    theirs.hidden = !targetPid;
    const foes = theirBeasts(f);
    const best = suggestion(list);
    const tw = wyrmOf(f);
    const mine = ourBeasts(p);
    const rows = foes.map((s) => {
      const hits = list.filter((m) => m.t.id === s.id);
      const strikers = [...new Set(hits.map((m) => m.a.id))].map((id) => mine.find((x) => x.id === id)!).filter(Boolean);
      // nobody reaches it: say why for the striker in hand (or the Wyrm, who could soar)
      const a = p?.structs.get(atk || '') || wyrmOf(p);
      const why = !strikers.length && a && alive(a) ? reach(a, s) : null;
      const guards = guardsOf(s, f).map((g) => beastName(g.typeId));
      const guarding = tw && s.id !== tw.id && tw.defenders?.includes(s.id);
      return { s, strikers, why, guards, guarding };
    });
    const sig = JSON.stringify([targetPid, !!f, mark, best?.t.id, atk, rows.map((r) => [r.s.id, r.s.health, r.s.hidden, r.strikers.map((x) => x.id), r.why?.why, r.guards])]);
    if (!changed('theirs', sig)) return;
    clear(theirs);
    theirs.append(h('h2', { class: 'display', style: { marginBottom: '8px', color: 'var(--ember-ink)' } }, f ? `${playerName(f)}’s hold` : 'Their hold'));
    if (f && !foes.length) theirs.append(h('p', { class: 'empty' }, warbandKnown(f) && f.planet ? 'Nothing stands on their isle.' : 'Still scrying their hold…'));
    // their Wyrm first, then its guards, then whatever strikes, then hallows
    const rank = (r: typeof rows[number]) => (isWyrm(r.s) ? 0 : r.guarding ? 1 : r.s.type!.category === 'fleet' ? 2 : 3);
    rows.sort((x, y) => rank(x) - rank(y));
    theirs.append(h('ul', { class: 'list scroll-y' }, ...rows.map((r) => {
      const s = r.s, hallow = s.type!.category === 'planet';
      const craft = WARD_CRAFT[s.type!.unitDefenses] && s.type!.unitDefenses !== 'noUnitDefenses' ? WARD_CRAFT[s.type!.unitDefenses] : '';
      const tags = [hallow ? 'Hallow' : REALM_NAME[realmOf(s)], s.hidden ? 'Veiled' : '', craft && !s.hidden ? craft : ''].filter(Boolean).join(' · ');
      const reachLine = r.strikers.length ? h('span', { class: 'reach' }, 'in reach of ', ...r.strikers.slice(0, 3).map((x) => h('span', { class: 'rch', style: { color: REALM_COLOR[realmOf(x)] } }, beastName(x.typeId))))
        : r.why ? h('span', { class: 'reach none' }, r.why.soar ? `Your Wyrm can soar into ${inRealm(r.why.soar)} to reach it` : retellError(r.why.why)) : null;
      const off = !r.strikers.length && !(r.why && r.why.soar);
      return h('li', null, h('button', { type: 'button', class: 'item foe' + (mark === s.id ? ' mark' : '') + (off ? ' far' : ''), 'data-key': 'theirs:' + s.id, 'aria-pressed': String(mark === s.id), title: off && r.why ? retellError(r.why.why) : '', onclick: () => chooseMark(s.id) },
        h('span', { class: 'l' }, portrait(s.typeId, 34),
          h('span', { style: { minWidth: '0' } },
            h('span', { class: 'nm' }, beastName(s.typeId),
              isWyrm(s) ? h('span', { class: 'badge foe-wyrm' }, 'keeps their ward') : null,
              r.guarding ? h('span', { class: 'badge guard' }, 'guards their Wyrm') : null,
              best && best.t.id === s.id ? h('span', { class: 'badge best' }, 'wisest blow') : null),
            h('span', { class: 'sub' }, tags, r.guards.length ? ` · guarded by ${r.guards.join(', ')}` : ''),
            reachLine)),
        h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${s.health} of ${s.type!.maxHealth}` }, hearts(s.health, s.type!.maxHealth))));
    })));
    revealPick(theirs);
  }

  /** Hearts with the ones a blow would take shown going. */
  function hpShift(hp: number, lose: number, max: number, label: string) {
    const keep = Math.max(0, hp - lose), going = Math.min(hp, lose);
    return h('span', { class: 'hearts hp-shift', role: 'img', 'aria-label': `${label}: vigor ${hp} of ${max}${going ? `, ${keep} after` : ''}` },
      h('span', null, '♥'.repeat(keep)), h('span', { class: 'lose' }, '♥'.repeat(going)), h('span', { class: 'gone' }, '♡'.repeat(Math.max(0, max - hp))));
  }

  /** Who of theirs can strike `ex.on` while the warbands share a sky, in a sentence. `first`: what this blow's answer takes first. */
  function exposedLine(ex: Exposure, first: number, asleep: boolean): string {
    const f = foe();
    const mine = isWyrm(ex.on) ? 'your Elder Wyrm' : `your ${beastName(ex.on.typeId)}`;
    if (!inFight() && f?.fleet?.status === 'away') return `Their warband is abroad: nothing of theirs at home can strike ${mine}.`;
    const where = defending() ? 'While their warband hangs over your isle' : oursAbroad() ? 'While you hang here' : 'Once you hang over their isle';
    if (!ex.by.length) return `${where}, nothing of theirs can reach ${mine} in ${inRealm(ex.on.ambit)}.`;
    let s = `${where}, their ${kinds(ex.by.map((b) => b.s))} can reach ${mine}`;
    const after = first ? 'after this blow’s answer, ' : '';
    if (ex.blows === Infinity) s += ex.guard ? `, but your ${beastName(ex.guard.typeId)} takes every blow.` : ', but cannot hurt it.';
    else if (ex.guard) s += `. Your ${beastName(ex.guard.typeId)} takes their blows first: ${after}${blowsWord(ex.blows)} in all would fell ${isWyrm(ex.on) ? 'your Wyrm' : 'it'}.`;
    else if (!ex.blows) s += ': this blow’s answer alone would fell it.';
    else s += `: ${after}${blowsWord(ex.blows)} would fell it.`;
    if (asleep && !defending()) s += ` ${foeName()} has long slept, though: unlikely to strike.`;
    return s;
  }
  /** The danger, said once to a screen reader each time it begins (or the Wyrm loses hearts while it lasts). */
  let dangerSaid = '';
  const sAlert = h('p', { role: 'status', 'aria-live': 'polite', style: { position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } });
  strike.append(sAlert);
  // the fray's voice lives on the screen itself: the fray's panel starts hidden, and a hidden region says nothing
  el.append(frayVoice);

  /** The chosen blow, told before it is struck. */
  function paintStrike(p: PlayerState | null, a?: OwnedStruct, t?: OwnedStruct, r?: ReturnType<typeof reach> | null, fc?: Forecast | null, list: Move[] = []) {
    // a won raid is told by the war bar; the strike waits until the warband rides again
    const f = foe(), myW = wyrmOf(p);
    strike.hidden = !targetPid || !p?.planetId || (!!f && !f.planetId && !inFight()) || !!(won && won.pid === targetPid);
    const best = suggestion(list);
    const isBest = !!(best && a && t && best.a.id === a.id && best.t.id === t.id);
    const plundering = !!wardOpen() && !exchange;
    // what of theirs can strike your Elder Wyrm (and the striker) while you hang over their isle, by realm reach
    const foes = theirBeasts(f);
    const answer = a && fc && isWyrm(a) && inFight() ? fc.backMax : 0;
    const exW = p && f && myW && alive(myW) ? exposure(myW, foes, p, answer) : null;
    const exA = p && f && a && !isWyrm(a) && alive(a) ? exposure(a, foes, p) : null;
    const asleep = !!f?.lastAction && live.height - f.lastAction > longAsleep();
    // their next round (and this blow's answer) could fell it: say so where the warden is looking
    const danger = !!exW && exW.falls && inFight() && !(asleep && !defending());
    const g = danger && myW ? guardFor(p!, myW) : null;
    const exSig = (ex: Exposure | null) => ex && [ex.on.id, ex.on.health, ex.on.ambit, ex.blows, ex.falls, ex.guard?.id, ex.by.map((b) => b.s.id + ':' + b.dmg)];
    const sig = JSON.stringify([!!p, targetPid, a?.id, a?.health, a?.ambit, a?.online, t?.id, t?.health, t?.hidden, r?.why, fc && [fc.land, fc.dmg, fc.fell, fc.fellMark, fc.backMax, fc.lost, fc.guard?.id, fc.guard?.health, fc.verdict.text], isBest, inFight(), view, strikeNote, won?.pid,
      exSig(exW), exSig(exA), asleep, f?.fleet?.status, danger, g?.id, guarding, oursAbroad(), playing, exchange, plundering]);
    if (!changed('strike', sig)) return;
    clear(sHead); clear(sBrief); clear(sBody); clear(sNote); clear(sDanger);
    const fighter = (type: number, owner: string) => [
      portrait(type, 36), h('span', null, h('small', null, owner), ' ', beastName(type)),
    ];
    const leftType = exchange ? exchange.ours ? exchange.attacker : exchange.target : a?.typeId;
    const rightType = exchange ? exchange.ours ? exchange.target : exchange.attacker : t?.typeId;
    sHead.append(
      h('p', { class: 'fc-who' },
        h('span', { class: 'fc-a' }, leftType ? fighter(leftType, 'Your') : 'Choose a striker'),
        h('span', { class: exchange && !exchange.ours ? 'fc-arrow incoming' : 'fc-arrow' },
          exchange ? h('span', { class: 'badge' }, exchange.result ? 'result' : 'in flight')
            : plundering && a && t ? h('span', { class: 'badge' }, 'optional')
            : isBest ? h('span', { class: 'badge best' }, 'wisest blow') : best && a && t
            ? h('button', { type: 'button', class: 'btn small ghost fc-best', onclick: () => { atk = best.a.id; mark = best.t.id; chose = false; paint(); } }, 'Suggest a blow')
            : null, icon(ICON.arrow, 17)),
        h('span', { class: 'fc-t' }, rightType ? fighter(rightType, `${foeName()}’s`) : 'Choose a mark')));
    const exTone = (ex: Exposure) => (ex.falls ? 'bad' : ex.by.length && ex.blows !== Infinity && !asleep ? 'warn' : 'good');
    if (exchange) {
      sBrief.append(h('p', { class: 'fc-blow' }, glyph('skirmish', 16), exchange.result || exchange.flight));
    } else if (a && t && fc) {
      const on = fc.hitsOn, guarded = on.id !== t.id;
      const damage = fc.dmg.max === fc.dmg.min ? String(fc.dmg.max) : `${fc.dmg.min}–${fc.dmg.max}`;
      const hit = fc.land >= 0.995 ? '' : `${pct(fc.land)} to hit · `;
      const counter = fc.backMax ? `up to ${fc.backMax} in return` : 'no counterattack';
      sBrief.append(h('p', { class: 'fc-blow' }, glyph('skirmish', 16),
        h('span', null, guarded ? `Hits their ${beastName(on.typeId)} (guard) · ` : '', hit, h('strong', null, `${damage} damage`), ` · ${counter}`)));
      if (fc.lost > 0 || fc.fell > 0 || fc.verdict.tone === 'futile') sBrief.append(h('p', { class: 'fc-verdict ' + fc.verdict.tone }, fc.verdict.text));
      if (isWyrm(a) && fc.backMax > 0 && fc.lost < 0.995) sBrief.append(h('p', { class: 'fc-wound' }, 'Your Elder Wyrm’s wounds never mend.'));
      const chip = (k: string, v: string, tone = '', sub?: string) => h('span', { class: 'fc-chip ' + tone }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v), sub ? h('span', { class: 's' }, sub) : null);
      // "Hits back" is this blow's answer; "Their blows" is what can strike your Wyrm while you stay
      const theirBlows = exW ? (!inFight() && f?.fleet?.status === 'away' ? chip('Their blows', 'none home', 'good', 'their warband is abroad')
        : !exW.by.length ? chip('Their blows', 'none reach', 'good', 'your Elder Wyrm')
        : exW.blows === Infinity ? chip('Their blows', 'all held', 'good', `by your ${beastName(exW.guard?.typeId || 0)}`)
        : chip('Their blows', `${exW.blows} to fell`, exTone(exW), asleep ? 'your Wyrm · they sleep' : 'your Elder Wyrm')) : null;
      sBody.append(
        h('div', { class: 'fc-chips' },
          chip('Lands', fc.land >= 0.995 ? 'always' : `${pct(fc.land)}`, fc.land < 0.5 ? 'bad' : ''),
          chip(guarded ? `Hits their ${beastName(on.typeId)}` : 'Deals', damage, guarded ? 'guard' : ''),
          fc.fell > 0 ? chip(guarded ? 'Fells the guard' : 'Fells it', fc.fell >= 0.995 ? 'yes' : pct(fc.fell), 'good')
            : chip('Leaves it at', `${Math.max(1, on.health - fc.dmg.max)} ♥`),
          chip('Hits back', fc.backMax ? `up to ${fc.backMax}` : 'none', fc.lost > 0 ? 'bad' : fc.backMax ? 'warn' : 'good', 'this blow only'),
          theirBlows,
          chip('Breath', String(fc.arm.charge))),
        h('div', { class: 'fc-hp' },
          h('span', { class: 'fc-hp-row' }, h('span', { class: 'k' }, `${guarded ? 'Their ' + beastName(on.typeId) + ' (guard)' : 'Their ' + beastName(on.typeId)}`), hpShift(on.health, fc.land > 0 ? fc.dmg.max : 0, on.type!.maxHealth, 'their beast')),
          h('span', { class: 'fc-hp-row' }, h('span', { class: 'k' }, `Your ${beastName(a.typeId)}`), hpShift(a.health, fc.backMax, a.type!.maxHealth, 'your beast'))),
        h('p', { class: 'fc-why' },
          fc.dodgeBy && fc.land < 0.995 ? `${fc.dodgeBy} turns aside ${Math.round((1 - fc.land) * 3) === 2 ? 'two' : 'some'} of every three ${fc.arm.guided ? 'seeking' : 'flung'} blows. ` : '',
          fc.stone ? `Stone-skin softens it by ${fc.stone}. ` : fc.cracks ? 'It cracks stone-skin. ' : '',
          ...fc.back.map((b) => `${b.why === 'guard' ? `Their ${beastName(b.by.typeId)} (a guard)` : b.why === 'spire' ? 'Their Thunder Spire' : 'It'} strikes back for ${b.dmg}${b.why === 'mark' ? ' if it lives' : ''}. `)));
    } else if (a && t && r && !r.weapon) {
      sBrief.append(h('p', { class: 'fc-verdict fair' }, retellError(r.why)));
      if (r.soar) {
        sBrief.append(h('p', { class: 'fc-why' }, `Soar there for ${a.type!.moveCharge} breath, then strike.`));
        // where it soars to, other beasts of theirs may reach it: say so before it goes
        const there = exposure({ ...a, ambit: r.soar }, foes, p);
        sBrief.append(h('p', { class: 'fc-exposed ' + exTone(there) }, there.by.length
          ? `In ${inRealm(r.soar)}, their ${kinds(there.by.map((b) => b.s))} can reach it${there.blows === Infinity ? ', but cannot hurt it' : `: ${blowsWord(there.blows)} would fell it`}.`
          : `In ${inRealm(r.soar)}, nothing of theirs can reach it.`));
      }
    } else if (p && targetPid) {
      sBrief.append(h('p', { class: 'fc-why' }, !ourBeasts(p).length ? 'No beasts ride with you yet.' : 'Choose a beast of yours, then one of theirs to preview a blow.'));
    }
    // what can strike your Wyrm while you stay, whatever blow is chosen; when it could fall before your next
    // blow, that is said first and loudest, with the safe moves beside it
    const vulnerable = exA && exA.by.length && exA.blows !== Infinity ? exA : null;
    const alsoA = vulnerable ? ` Their ${kinds(vulnerable.by.map((b) => b.s))} can reach your ${beastName(vulnerable.on.typeId)} too: ${blowsWord(vulnerable.blows)} would fell it.` : '';
    if (!exchange && exW) sBody.append(h('p', { class: 'fc-exposed ' + exTone(exW) }, icon(ICON.warn, 14), h('span', null, exposedLine(exW, answer, asleep), alsoA)));
    if (plundering && t && fc && a) {
      const enemy = exW?.by.some(b => b.s.id === t.id && b.dmg) ? 'your Elder Wyrm'
        : exA?.by.some(b => b.s.id === t.id && b.dmg) ? 'your ' + beastName(a.typeId) : '';
      sBrief.append(h('p', { class: 'fc-risk' }, glyph('ward', 16),
        enemy ? `Their ${beastName(t.typeId)} can strike ${enemy} ${asleep ? 'if they wake' : 'while you wait'}.` : 'You can plunder without another blow.'));
    }
    const warning = danger && myW ? `Your Wyrm (${myW.health} ${myW.health === 1 ? 'heart' : 'hearts'}) could fall before your next blow.` : '';
    if (danger && exW && myW) {
      sDanger.append(h('div', { class: 'fc-danger', role: 'group', 'aria-label': 'Your Elder Wyrm is in danger' },
        h('p', null, h('b', null, warning)),
        h('div', { class: 'fc-danger-act' },
          oursAbroad() ? h('button', { type: 'button', class: 'btn small gold', 'data-tut': 'home', 'data-order': 'home', onclick: () => rideHome() }, 'Ride home') : null,
          g ? h('button', { type: 'button', class: 'btn small', 'data-order': `guard:${g.id}:${myW.id}`, disabled: guarding, onclick: () => guardWyrm(g, myW) }, guarding ? 'Setting the guard…' : `Guard your Wyrm with your ${beastName(g.typeId)}`, h('span', { class: 'cost' }, `${g.type!.defendChangeCharge} breath`)) : null)));
    } else if (!exchange && exW && !plundering) {
      const when = answer ? 'After the counterattack' : defending() ? 'Here' : oursAbroad() ? 'While you stay' : 'On arrival';
      const risk = exW.blows === Infinity ? 'Enemy strikes can’t hurt your Wyrm.' : !exW.blows ? 'The counterattack could fell your Wyrm.'
        : `${when}, ${exW.blows} ${exW.blows === 1 ? 'blow' : 'blows'} could fell your Wyrm.`;
      const strikerRisk = vulnerable ? ` Your ${beastName(vulnerable.on.typeId)} could fall in ${blowsWord(vulnerable.blows)}.` : '';
      sBrief.append(h('p', { class: 'fc-risk ' + exTone(exW) }, glyph('ward', 16), h('span', null, risk, strikerRisk)));
    }
    details.hidden = !sBody.childElementCount;
    readout.scrollTop = 0;
    const say = warning && oursAbroad() ? warning + ' Ride home to retreat.' : warning;
    if (say !== dangerSaid) { dangerSaid = say; sAlert.textContent = say; }
    if (strikeNote) sNote.append(h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, strikeNote)));
    // the camera
    clear(viewSeg);
    viewSeg.append(h('span', { class: 'k' }, 'View'), ...(['ours', 'all', 'theirs'] as (Side | 'all')[]).map((v) => h('button', { type: 'button', 'aria-pressed': String(view === v), class: view === v ? 'on' : '', onclick: () => { view = v; scene?.get()?.view(v); sigs.strike = ''; paint(); } }, v === 'all' ? 'Both' : v === 'ours' ? 'Ours' : 'Theirs')));
  }

  /** The big button: what it does now, and the breath it is waiting for. */
  function paintButton() {
    const p = me(), f = foe();
    const a = p?.structs.get(atk || ''), t = f?.structs.get(mark || '');
    const r = a && t ? reach(a, t) : null;
    const job = pendingStrike();
    const breath = p ? empire.charge(p) : 0;
    let label = 'Unleash', sub = '', disabled = true, fill = 0, why = '', order = '';
    if (!p) why = wallet.active?.playerId ? 'Your warband is still being read.' : 'Swear the oath first.';
    else if (won && won.pid === targetPid) { label = 'Go to your Hold'; sub = 'brew what you carried home'; disabled = false; }
    else if (!f) why = targetPid ? 'Reading their hold…' : 'Choose a foe in the Sky Atlas first.';
    else if (moving(p)) { label = 'Warband riding…'; sub = 'Waiting for the ledger'; }
    else if (!inFight() && uncertain(p,f)) { label = 'Ride out'; why = 'Scry both warbands before riding out.'; }
    else if (!inFight() && !(wyrmOf(p) && alive(wyrmOf(p)!) && wyrmOf(p)!.online)) { label = 'Ride out'; why = wyrmOf(p) && alive(wyrmOf(p)!) ? 'Your Elder Wyrm slumbers: wake it at your Hold to ride.' : 'No raid can ride without an Elder Wyrm: hatch a new one at your Hold.'; }
    // their sky holds one raider at a time: say so before the ride, not after the ledger refuses it
    else if (!inFight() && !guarding && skyFull(f.planet, p)) { label = 'Ride out'; why = skyFull(f.planet, p)!; }
    else if (!inFight() && guarding) { label = 'Setting the guard…'; sub = 'then ride out'; }
    else if (!inFight() && !unguardedOk && wyrmOf(p) && guardFor(p, wyrmOf(p)!)) {
      const w = wyrmOf(p)!, g = guardFor(p, w)!;
      order = `guard:${g.id}:${w.id}`;
      label = 'Guard your Wyrm'; sub = `with your ${beastName(g.typeId)} · ${g.type!.defendChangeCharge} breath · then ride out`; disabled = false;
    }
    else if (!inFight() && armed?.key === 'ride') { label = 'Ride out anyway?'; sub = `your Elder Wyrm has ${wyrmOf(p)!.health} ${wyrmOf(p)!.health === 1 ? 'heart' : 'hearts'} · press again to ride`; disabled = false; armWarn = `Ride out anyway? Their beasts can reach your Elder Wyrm over their isle, and it has only ${wyrmOf(p)!.health} ${wyrmOf(p)!.health === 1 ? 'heart' : 'hearts'} left. ${NO_MENDING} Press again to ride.`; }
    else if (!inFight()) {
      label = p.fleet?.status === 'away' ? `Ride to ${foeName()}’s isle` : 'Ride out';
      const cost = r?.weapon && a ? (r.weapon === 'primaryWeapon' ? a.type!.primaryWeaponCharge : a.type!.secondaryWeaponCharge) : null;
      sub = (wyrmOf(p)?.health ?? 9) <= 2 ? `your Elder Wyrm has only ${wyrmOf(p)!.health} ${wyrmOf(p)!.health === 1 ? 'heart' : 'hearts'}`
        : !wardKeeper(f) && !chose ? 'Their ward is open · hold their sky'
        : cost != null ? `Strike after arrival · ${cost} breath` : 'You can strike after arrival';
      disabled = false;
    }
    else if (job) {
      const cost = job.chargeCost || 0;
      if (canCancel(job)) { label = 'Gathering breath…'; sub = cost && breath < cost ? `${breath} of ${cost} · ${bellsAsTime(cost - breath)} · press to call it off` : 'press to call it off'; fill = cost ? Math.min(1, breath / cost) : 0; disabled = false; }
      else { label = 'Striking…'; sub = 'the blow is on the wind'; fill = 1; }
    } else if (fightDefault() === 'guard') {
      const w = wyrmOf(p)!, g = guardFor(p, w)!;
      order = `guard:${g.id}:${w.id}`;
      label = 'Guard your Wyrm'; sub = `with your ${beastName(g.typeId)} · ${g.type!.defendChangeCharge} breath`; disabled = false;
    } else if (fightDefault() === 'home') {
      order = 'home';
      label = 'Ride home'; sub = `your Elder Wyrm has ${wyrmOf(p)!.health} ${wyrmOf(p)!.health === 1 ? 'heart' : 'hearts'}: save it`; disabled = false;
    } else if (wardOpen() && !chose && !suggestion()) {
      const { pct:pc, note } = chant(p);
      label = 'Hold their sky';
      sub = 'Plunder chant · ' + (note || `${pc}%`);
      fill = pc != null ? pc / 100 : 0;
    } else if (!a) why = 'Choose a striker from your warband.';
    else if (!t) why = 'Choose a mark in their hold.';
    else if (!a.online) why = `Your ${beastName(a.typeId)} slumbers: wake it at your Hold.`;
    else if (!r?.weapon) { if (r?.soar) { label = `Soar into ${inRealm(r.soar)}`; sub = `${a.type!.moveCharge} breath · then strike`; disabled = false; } else why = retellError(r?.why || ''); }
    else {
      const cost = r.weapon === 'primaryWeapon' ? a.type!.primaryWeaponCharge : a.type!.secondaryWeaponCharge;
      disabled = false; fill = Math.min(1, breath / Math.max(1, cost));
      sub = breath >= cost ? `${cost} breath · ready` : `${breath} of ${cost} breath · strikes when full (${bellsAsTime(cost - breath)})`;
      if (armed && armed.key === `${a.id}>${t.id}`) {
        const fc = forecast(a, t, r.weapon, f), sure = !!fc && fc.lost >= 0.995;
        label = 'Unleash anyway?'; sub = `This blow will ${sure ? '' : 'likely '}fell your Elder Wyrm · press again to strike`;
        armWarn = `Unleash anyway? This blow will ${sure ? '' : 'likely '}fell your Elder Wyrm: ${fc ? `the answer strikes for up to ${fc.backMax}, and it has ${a.health} ${a.health === 1 ? 'heart' : 'hearts'}` : 'it cannot take the answer'}. If it falls, the raid breaks. Press again to strike anyway.`;
      }
    }
    if (canCancel(job)) {
      disabled = false;
      if (!inFight() || won) { label = 'Call off strike'; sub = 'Gathering breath…'; }
    } else if (playing) {
      disabled = true;
      label = 'In the fray';
      sub = 'Next strike after this exchange';
      fill = 0;
    }
    const optional = !disabled && label==='Unleash' && !!wardOpen();
    if (optional) label = 'Optional strike';
    // An order can change when a queued action clears or an exchange ends,
    // without a new forecast. Keep every distinct escape in reach.
    if (sDanger.childElementCount) {
      for (const action of sDanger.querySelectorAll<HTMLButtonElement>('button[data-order]')) {
        const duplicate = !disabled && action.dataset.order === order;
        if (action.hidden === duplicate) continue;
        action.hidden = duplicate;
        if (action.dataset.order === 'home') {
          if (duplicate) delete action.dataset.tut;
          else action.dataset.tut = 'home';
        }
      }
    }
    const next = job && canCancel(job) ? 'cancel-' + job.id : [label,order,p?.playerId,targetPid,atk,mark].join('|');
    if (disabled || next !== intent) {
      if (held) held = false;
      spaceHeld = false;
    }
    intent = next;
    sBtnLabel.textContent = label; sBtnSub.textContent = sub;
    sBtn.dataset.tut = !disabled && order === 'home' ? 'home' : /^(Ride|Guard|Setting)/.test(label) ? 'ride' : 'unleash';
    // Fight on only makes sense in their sky (or defending your own)
    fightOnBtn.hidden = !inFight() || !!(won && won.pid === targetPid) || (!fightOn && !!wardOpen());
    fightOnBtn.disabled = !fightOn && (playing || !p || !f || uncertain(p,f) || moving(p));
    fightOnBtn.setAttribute('aria-pressed', String(fightOn));
    fightOnBtn.classList.toggle('on', fightOn);
    if (fightOn && !why) { const m = autoMove(allMoves()); why = m ? `Fighting on: next, your ${beastName(m.a.typeId)} strikes their ${beastName(m.t.typeId)} when breath fills.` : ''; }
    if (!inFight() || (won && won.pid === targetPid)) fightNote = '';
    if (!fightOn && fightNote && !why) why = fightNote;
    fightOnTick();
    sBtn.disabled = disabled;
    sBtn.classList.toggle('optional', optional);
    sBtn.classList.toggle('waiting', !!job || (fill > 0 && fill < 1));
    sBtn.classList.toggle('deadly', /anyway\?$/.test(label));
    // a button that has turned from striking to keeping safe (guard the Wyrm, take it home) wears gold, not ember,
    // so a warden pressing again and again sees at once that it no longer strikes
    sBtn.classList.toggle('safe', /^(Guard your Wyrm|Ride home|Hold their sky)/.test(label));
    sBtn.style.setProperty('--fill', String(fill));
    sBtn.setAttribute('aria-label', sub ? `${label}: ${sub}` : label);
    // why the button waits, in one line
    const w = why ? why : '';
    if (sPending.textContent !== w) sPending.textContent = w;
    // A danger warning can take over Ride home. Resolve the live order
    // before the war bar so there is always exactly one way back.
    paintWarbar(p, f);
  }
  let view: Side | 'all' = 'all';

  // the ledger moves, a rite changes state, a bell strikes (breath grows): each repaints what it touches
  const offs = [empire.onChange(paint), wallet.onChange(paint), txq.onChange(() => paintButton()), live.onBlock(() => { if (!left) paintButton(); }), pow.onChange(() => { if (!left && oursAbroad()) paintWarbar(me(), foe()); })];
  paint();
  paintFray();
  return {
    el, title: 'Skirmish',
    leave: () => { left = true; shots.length = 0; clearTimeout(noticeTimer); rosterResize.disconnect(); framer.dispose(); offWorld(); world.dispose(); clearTimeout(slowCheck); clearTimeout(firstWait); offWon(); offTx(); settleOffs.forEach((f) => f()); pendingClaims.forEach(releaseClaim); clearTimeout(remountLater); offs.forEach((f) => f()); scene?.dispose(); tip.dispose(); bar.dispose(); for (const w of watched) empire.unwatch(w); },
  };
}
