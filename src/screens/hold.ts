/* The Hold: your isle, read live from the ledger. Every beast and hallow is a struct you own;
 * every button signs a real transaction through the rite queue. `/hold/<playerId>` watches
 * another warden's hold, read-only. */
import './hold.css';
import { flight, onBirds, openBeacons, openRallies, relayEnabled } from '../guild/rookery';
import { manaText } from '../game/watch';
import { h, clear, toast, heraldTray, confirmBox, keepFocus, holdFocus } from '../core/dom';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';
import { topbar, hearts, icon, ICON } from '../ui/frame';
import { alphaField } from '../ui/alpha';
import { exactAlpha } from '../core/alpha';
import { chantsPanel, chroniclePanel } from '../ui/chants';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { act, actionBlock, buildBlock, canHatch, canRetry, exploreConfirmed, fallenRefusal, pendingSwitch, verbsFor } from '../game/actions';
import { wallet } from '../wallet/wallet';
import { txq, type TxJob } from '../wallet/queue';
import { claimJob, releaseClaim } from '../core/claims';
import { markPath, pathHas } from '../ui/guide';
import { NO_MENDING, wyrmOf } from '../game/war';
import { STRUCT_TYPES, typeOf, type Ambit } from '../data/catalogue';
import { num } from '../chain/lcd';
import { live } from '../chain/live';
import { AMBIT_OF_REALM, HALLOW_COLOR, REALMS, REALM_COLOR, REALM_NAME, WARD_CRAFT, beastName, fmtBreath, fmtMana, lore, reachOf, retell, retellError, sheaves, slugOf, type Realm } from '../lore';
import { freeCircle, owned, playerName, raiderWatch, realmOf, unitsOf } from '../realm';
import { glyph } from '../ui/glyphs';
import { portrait } from '../ui/portrait';
import { gameOf, hearthPath, present, rememberCard, returnCard } from '../hearth/catalogue';
import { holdTour } from '../ui/tour';
import { cursorTip } from '../ui/tip';
import { proclaim } from '../ui/omens';
import { chantTime } from '../ui/chants';
import { RIG_WORD, rigDay, rigKind, dayTurns, type RigDay } from '../game/daily';
import { awayCard, harmChronicle } from '../ui/harm';
import { worldView, openSky, paintedSky, fitFor, keepFramed, PHONE_UPRIGHT, PHONE_SIDEWAYS } from '../ui/world';

/** An isle by its warden's name, never its ledger mark. */
const isleName = (planetId: string) => { for (const pl of empire.players.values()) if (pl.planetId === planetId) return `${playerName(pl)}’s isle`; return 'a far isle'; };
const VERB_NAME: Record<string, string> = { on: 'Awaken', off: 'Slumber', stealth: 'Veil', unstealth: 'Drop veil', undefend: 'Stand down', cancel: 'Abandon the summoning' };

function dayPips(rig: RigDay) {
  if (!rig.of || !rig.day || rig.state === 'barred') return null;
  const kept = rig.day - (rig.state === 'done' ? 0 : 1);
  return h('span', { class: 'rig-pips', role: 'img', 'aria-label': `Day ${rig.day} of ${rig.of}` },
    ...Array.from({ length: rig.of }, (_, i) => h('i', { class: i < kept ? 'kept' : i === kept && rig.state === 'working' ? 'now' : '' })));
}

export function hold(ctx: Ctx): Screen {
  const watching = ctx.param && !wallet.byPlayer(ctx.param) ? ctx.param : null;
  const swornHere = () => !!wallet.active?.playerId;
  // The Bestiary can bring a warden here to see one kind. Consume the hint before any
  // asynchronous read. It may only open a card or a preview, never submit a summoning.
  let preview = 0;
  const visiting = wallet.active?.playerId;
  let fromHearth = returnCard(ctx.param ? undefined : visiting);
  try {
    const kind = Number(sessionStorage.getItem('wyrmhold.preview'));
    sessionStorage.removeItem('wyrmhold.preview');
    if (!ctx.param && visiting && typeOf(kind)) preview = kind;
  } catch { /* private storage unavailable: open the Hold normally */ }
  /** How long this warden's hold has been awaited: timed per warden, from when we started waiting for them. */
  let readingFor: string | undefined, readingSince = Date.now(), slowCheck = 0;
  function trackReading() {
    const pid = ctx.param || wallet.active?.playerId;
    if (pid === readingFor) return;
    readingFor = pid; readingSince = Date.now();
    clearTimeout(slowCheck); slowCheck = window.setTimeout(() => paint(), 15500);
  }
  if (watching) empire.watch(watching);
  const player = (): PlayerState | null => (watching ? empire.players.get(watching) ?? null : ctx.param ? empire.players.get(ctx.param) ?? null : empire.commander);

  let sel: string | null = null;
  let filter: Realm | 'all' | 'hallows' = 'all';
  // The roster still lists a travelling warband. At home, only the
  // hallows are present, even when inspecting a beast's card.
  const fleetRealm = () => filter !== 'all' && filter !== 'hallows';
  const viewAtHome = () => fleetRealm() && player()?.fleet?.status === 'away' ? 'all' : filter;
  let wasAbroad = false;
  let first = true;
  let raiders: { fleetId: string; owner: string }[] = [];
  let disposed = false;
  const checkRaiders = raiderWatch(() => disposed ? null : player(), 4000, () => paint());

  const canvas = h('canvas');
  // "look at my world": the panels tuck away; once the camera wanders, a way back to the whole isle
  const world = worldView('hold', { home: wholeIsle });
  const bar = topbar('/hold', ctx.oath, { meters: true, world: world.el });
  // The frame already offers the backup flow. Keep its warning meaningful at icon-only widths too.
  const backup = bar.el.querySelector<HTMLButtonElement>('.nag');
  backup?.setAttribute('aria-label', `Keep your soul-words. ${backup.title}`);
  const chants = chantsPanel(ctx.oath);
  if (watching) {
    const title = chants.el.querySelector('h2');
    if (title) title.textContent = 'Your incantations';
  }
  chants.el.setAttribute('data-tut', 'chants');
  const ownHold = () => { const p = player(); return !!p && !watching && empire.commands(p.playerId); };
  // what others did to your hold is told beside your own rites, and the news since your last visit leads
  const chron = chroniclePanel((j) => { const p = player(); return !!p && j.playerId === p.playerId; }, 30, harmChronicle(player, ownHold, ctx.go));
  const away = awayCard(player, ownHold, ctx.go);
  const omens = h('div', { class: 'stack hold-omens', style: { alignItems: 'center' } });
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by realm' });
  const roster = h('ul', { class: 'list scroll-y' });
  const rosterHead = h('div', { class: 'row between' });
  const card = h('section', { class: 'glass panel hold-card', 'aria-label': 'Chosen beast' });
  const rites = h('nav', { class: 'glass rites', 'aria-label': 'Rites' });
  const banner = h('div', { class: 'hold-banner' });

  const rosterPanel = h('aside', { class: 'glass panel col-l roster-panel', 'aria-label': 'Bound to you' }, rosterHead, filters, roster);
  const colR = h('div', { class: 'col-r' }, away.el, card, chants.el, chron.el);
  // "While you were away" leads in the right column or above both panels when they stack.
  const stacked = matchMedia(`${PHONE_UPRIGHT}, ${PHONE_SIDEWAYS}`);
  const narrow = matchMedia('(max-width: 980px) and (min-height: 561px)');
  const compact = matchMedia('(min-width: 560px) and (max-width: 720px) and (max-height: 440px)');
  const isleWindow = h('div', { class: 'isle-window', 'aria-hidden': 'true' });
  const guideDock = watching ? null : h('div', { class: 'hold-guide' });
  const columns = h('div', { class: 'cols through' }, rosterPanel, colR);
  const el = h('div', { class: 'screen hold-screen' },
    h('div', { class: 'stage' }, canvas),
    h('div', { class: 'hud' }, bar.el, banner, guideDock, omens, isleWindow, columns, rites));

  // In a single column, a new selection belongs just below the sky, ahead of even a long roster.
  // Keep the real elements in reading order so Tab follows the same route as a finger.
  function placePanels() {
    const side = stacked.matches;
    if (side || narrow.matches) {
      if (omens.nextElementSibling !== isleWindow) isleWindow.before(omens);
      // A second notice can push the whole row of rites off a short phone.
      const afterRites = compact.matches ? banner : columns;
      if (rites.nextElementSibling !== afterRites) afterRites.before(rites);
    } else {
      // Notices occupy the gap above the isle without pushing both side panels down.
      if (omens.nextElementSibling !== colR) colR.before(omens);
      if (rites.previousElementSibling !== columns) columns.after(rites);
    }
    if (side) {
      if (card.nextElementSibling !== rosterPanel) rosterPanel.before(card);
      if (columns.firstElementChild !== away.el) columns.prepend(away.el);
    } else {
      if (card.parentElement !== colR) colR.prepend(card);
      if (colR.firstElementChild !== away.el) colR.prepend(away.el);
    }
  }
  const tip = cursorTip(canvas, { anchored: true });
  const scene = mountScene(canvas, (c) => K.hold(c, { units: [], planetId: player()?.planetId, tooltip: tip.el, onPick: (id: string | null) => pick(id), onView: (moved: boolean) => world.moved(moved), onHover: (id: string | null) => {
    const s = id ? player()?.structs.get(id) : undefined;
    tip.show(s?.type ? beastName(s.typeId) : null, watching ? 'theirs' : 'click to see what it can do');
  } }), () => paint());

  function pick(id: string | null) {
    const last = sel;
    if (!id && !last) return;
    const fromCard = card.contains(document.activeElement);
    const p = player();
    sel = id;
    if (id && p?.fleet?.status === 'away' && p.structs.get(id)?.type?.category === 'fleet') {
      scene.get()?.select(null);
      scene.get()?.home();
    } else scene.get()?.select(id);
    if (cardNote && cardNote.sid !== id) cardNote = null;
    if (id && p && empire.commands(p.playerId) && p.structs.get(id)?.typeId === 1 && !pathHas('wyrm')) {
      markPath('wyrm');
      scene.get()?.sync(namedUnits(p), false);
    }
    const outsideFilter = id && !shown.some((s) => s.id === id);
    keepFocus(el, () => {
      if (outsideFilter) { filter = 'all'; paintRoster(p); }
      else for (const row of roster.querySelectorAll<HTMLButtonElement>('.item')) {
        const on = row.dataset.key === id;
        row.classList.toggle('on', on);
        row.setAttribute('aria-pressed', String(on));
      }
      paintOmens(p);
      paintCard(p);
    });
    const row = roster.querySelector<HTMLButtonElement>('.item.on');
    if (row && row.offsetHeight) {
      const r = row.getBoundingClientRect(), list = roster.getBoundingClientRect();
      if (r.top < list.top || r.bottom > list.bottom) roster.scrollTop += r.top - list.top - (list.height - r.height) / 2;
    }
    if (!id && last) {
      scene.get()?.focus(viewAtHome());
      if (fromCard) [...roster.querySelectorAll<HTMLButtonElement>('.item')].find((b) => b.dataset.key === last)?.focus({ preventScroll: true });
    }
    if (!world.on) {
      if (!stacked.matches) colR.scrollTop = card.offsetTop - colR.offsetTop;
      if (stacked.matches || narrow.matches) {
        const panel = id ? card : rosterPanel;
        if (id && !card.contains(document.activeElement)) card.querySelector<HTMLElement>('.hold-back')?.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'start' });
      }
    }
    framer.soon();
  }

  /** Run a rite, or say why it can't be spoken. */
  /** A rite started from the beast card speaks its trouble on that card, beside its buttons. */
  let cardNote: { sid: string; text: string; label?: string; run?: () => void } | null = null;
  // A background poll can repeat an out-of-date reading immediately after
  // a refusal. Keep the reason visible until the unit leaves, or the
  // warden asks for a new reading and that reading actually arrives.
  const disputed = new Map<string, { text: string; checking?: OwnedStruct }>();
  function checkBeast(playerId: string, id: string) {
    const p = player(), entry = disputed.get(id);
    if (!p || p.playerId !== playerId || !empire.commands(playerId) || !entry) return;
    entry.checking = p.structs.get(id);
    return empire.refresh(playerId);
  }
  const watching$: (() => unknown)[] = [];
  const pendingClaims = new Set<string>();
  // Only the matching controls change when an order enters or leaves the
  // queue. Keep the rest of the panel, including its scroll position.
  function switchButton(button: HTMLButtonElement, target?: string) {
    const p = player();
    if (!target || !p) return button;
    button.dataset.switch = target;
    button.dataset.ready = button.firstChild!.textContent!;
    updateSwitch(button, p);
    return button;
  }
  function updateSwitch(button: HTMLButtonElement, p: PlayerState) {
    const waiting = pendingSwitch(p, button.dataset.switch!);
    if (waiting === button.disabled) return;
    button.disabled = waiting;
    button.firstChild!.textContent = waiting ? 'Waiting…' : button.dataset.ready!;
    if (waiting) button.setAttribute('aria-label', `Waiting for the ledger · ${button.dataset.ready}`);
    else button.removeAttribute('aria-label');
  }
  function updateSwitches() {
    const p = player();
    if (p) for (const button of el.querySelectorAll<HTMLButtonElement>('button[data-switch]')) updateSwitch(button, p);
  }
  function switchUnit(p: PlayerState, s: OwnedStruct, verb: 'on' | 'off') {
    const current = player();
    if (current !== p || current.structs.get(s.id) !== s || disputed.has(s.id) || pendingSwitch(p, s.id)) return;
    // A daily deadline can pass while the pointer is still over the card.
    const choice = verbsFor(p, s).find(v => v.id === verb);
    if (choice) rite(p, choice.run, verb === 'on', s.id);
    else paint();
  }
  function note(sid: string | undefined, text: string, label?: string, run?: () => void) {
    if (!sid || sid !== sel) { toast(text, 'enemy', 6000, label && run ? { label, run } : undefined); return; }
    cardNote = { sid, text, label, run };
    paintCard(player());
  }
  function rite(p: PlayerState, run: () => unknown, needsGrid = true, sid?: string) {
    if (!empire.commands(p.playerId)) { toast('This hold is not yours to command.', 'warn'); return; }
    if (!wallet.unlocked) { note(sid, 'Your soulstone is sealed.', 'Unseal', ctx.oath); return; }
    const why = needsGrid ? actionBlock(p) : null;
    if (why) { note(sid, retellError(why)); return; }
    if (sid && cardNote?.sid === sid) { cardNote = null; paintCard(p); }
    try {
      const job = run() as TxJob | undefined;
      if (sid && job && typeof job === 'object' && 'id' in job) {
        claimJob(job.id); pendingClaims.add(job.id);
        const off = txq.onSettled((j) => {
          if (j.id !== job.id) return;
          off(); pendingClaims.delete(j.id);
          if (j.status !== 'failed') return;
          const text = `That rite did not land: ${retellError(j.error || 'the ledger refused')}.`;
          if (fallenRefusal(j)) {
            const stale = player()?.structs.get(sid);
            if (stale) { disputed.set(sid, {text}); paint(); }
            if (!stale || sel !== sid) toast(text, 'enemy', 8000, {
              label:'Read Hold', run: () => void checkBeast(p.playerId,sid)
            });
            return;
          }
          // trying again goes back through rite, so a second failure is heard too; a stale one is not sent blind
          const again = () => {
            if (!canRetry(j)) { note(sel === sid ? sid : undefined, 'That was a while ago, and the sky has moved on. Start the rite afresh if you still want it.'); return; }
            rite(p, () => { txq.retry(j.id); return j; }, needsGrid, sel === sid ? sid : undefined);
          };
          // the card now shows another beast: say it at the edge instead of losing it
          const offer = canRetry(j);
          if (sel !== sid) toast(text, 'enemy', 8000, offer ? { label: 'Try again', run: again } : undefined);
          else if (offer) note(sid, text, 'Try again', again); else note(sid, text);
        });
        watching$.push(off);
      }
    } catch (e) { note(sid, retellError((e as Error).message)); }
  }

  function stateOf(s: OwnedStruct, p: PlayerState | null = player()): [string, string] {
    if (disputed.has(s.id)) return ['Needs a fresh reading', 'var(--ember-ink)'];
    if (!s.built) return ['Being summoned', 'var(--gold)'];
    const rig = p && rigDay(p, s);
    if (rig) return [RIG_WORD[rig.kind][rig.state], rig.state === 'working' ? '#7dffb0' : rig.state === 'idle' ? 'var(--gold)' : 'var(--faint)'];
    if (!s.online) return ['Slumbering', 'var(--faint)'];
    if (s.hidden) return ['Veiled', 'var(--violet)'];
    if (s.protectedStructIndex) return ['On guard', 'var(--violet)'];
    return ['Awake', '#7dffb0'];
  }

  function needsDelver(p: PlayerState) {
    return num(p.planet?.gridAttributes?.ore) > 0 && !owned(p, 14) && pathHas('wyrm');
  }
  function paintOmens(p: PlayerState | null) {
    clear(omens);
    // omens queue up; the most urgent two show, the rest wait behind "more"
    const queued: { rank: number; el: HTMLElement }[] = [];
    const omen = (tone: 'ember' | 'gold' | 'teal', text: string, action?: [string, () => void, string?], rank?: number, tut?: string) => queued.push({ rank: rank ?? (tone === 'ember' ? 0 : tone === 'gold' ? 1 : 2), el: h('div', { role: 'status', class: 'glass row', style: {
      padding: '8px 10px 8px 16px', borderRadius: '999px', fontSize: '15px', flexWrap: 'nowrap',
      borderColor: tone === 'ember' ? 'rgba(255,122,77,.55)' : tone === 'gold' ? 'rgba(232,200,114,.5)' : 'rgba(95,211,181,.5)',
      background: tone === 'ember' ? 'rgba(60,24,18,.82)' : undefined, color: tone === 'ember' ? 'var(--ember-ink)' : undefined,
    } }, h('span', { class: 'hold-omen-mark', style: { color: tone === 'ember' ? 'var(--ember)' : tone === 'gold' ? 'var(--gold)' : 'var(--verdigris)' } },
      tone === 'ember' ? icon(ICON.warn, 17) : glyph(tone === 'gold' ? 'oath' : 'wildroot', 18)),
      h('span', null, text), action ? switchButton(h('button', { type: 'button', class: 'btn small', 'data-tut': tut || null, onclick: action[1] }, action[0]), action[2]) : null) });
    if (!p) return;
    const mine = empire.commands(p.playerId);
    const fallen = wyrmOf(p)?.destroyed;
    const needsWyrm = canHatch(p);
    const who = (pid: string) => (wallet.byPlayer(pid) ? 'your' : `${empire.players.get(pid) ? playerName(empire.players.get(pid)!) : 'another warden'}’s`);
    if (needsWyrm && !mine && !p.ore) omen('gold', 'No Elder Wyrm guards this hold. No unbrewed wildroot remains.');
    if (needsWyrm && mine) omen('ember', (fallen ? 'Your Elder Wyrm has fallen.' : 'No Elder Wyrm guards your Hold.') + ' Until a new one hatches, your ward lies open.', ['Hatch anew', () => {
      const t = typeOf(1);
      if (!t || player() !== p || pendingSwitch(p, 'hatch')) return;
      if (p.capacity + p.connectionCapacity - p.load - p.structsLoad < BigInt(t.buildDraw)) { toast('Not enough spare mana to hatch a Wyrm. Let something slumber, or feed a spring.', 'warn', 6000); return; }
      rite(p, () => act.build(p, t, 'land', 0), false);
    }, 'hatch'], -1);
    for (const r of raiders) {
      if (mine) omen('ember', `Raiders hang over your isle: ${who(r.owner)} warband. Fell their Elder Wyrm and the plunder breaks.`, ['Defend', () => ctx.go(`/skirmish/${r.owner}`)], -1);
      else omen('gold', `${who(r.owner).replace(/^./, (c) => c.toUpperCase())} warband hangs over this isle. Fell their Elder Wyrm and the plunder chant runs.`, wallet.byPlayer(r.owner) ? ['Fight', () => ctx.go(`/skirmish/${p.playerId}`)] : undefined);
    }
    if (!p.online) omen('ember', mine ? 'Your leylines are overdrawn: every beast gutters until load fits the flow. Slumber something, or feed a spring.' : 'Their leylines are overdrawn: their beasts gutter.');
    // The rites bar always leads to the raid. Keep one notice and one
    // route even when both a fallen Wyrm and a full store are in sight.
    if (p.ore > 0 && !mine) omen('gold', (needsWyrm ? 'No Elder Wyrm stands watch. ' : '') +
      `${sheaves(p.ore)} of wildroot ${p.ore === 1 ? 'lies' : 'lie'} open to plunder.`);
    const rigOf = (typeId: number): [OwnedStruct, RigDay] | null => { for (const x of p.structs.values()) { const r = x.typeId === typeId && x.locationId === p.planetId ? rigDay(p, x) : null; if (r) return [x, r]; } return null; };
    const wake = (x: OwnedStruct): [string, () => void, string] => ['Wake it', () => switchUnit(p, x, 'on'), x.id];
    // wildroot in store: what the Cauldron is doing about it today
    const cauldron = mine ? rigOf(15) : null;
    if (p.ore > 0 && mine) {
      const them = p.ore === 1 ? 'it' : 'them', store = `${p.ore === 1 ? 'A sheaf of wildroot waits' : `${p.ore} sheaves of wildroot wait`} in your stores`;
      const r = cauldron?.[1];
      omen(r?.state === 'working' || r?.state === 'done' ? 'teal' : 'ember', r?.state === 'working' ? `Raiders can steal ${sheaves(p.ore)} of wildroot until the brew is done.`
        : r?.state === 'done' ? `${store}. Your Dawn Cauldron has done its day; until it finishes a run, raiders can steal ${them}.`
        : r?.short ? `${store}, and raiders can steal ${them}. Your Dawn Cauldron needs more spare mana than you have to brew.`
        : r?.state === 'idle' ? `${store}, and raiders can steal ${them}. Wake your Dawn Cauldron to brew: day ${r.day} of ${r.of}.`
        : `${store}. Raiders can steal ${them} until a Dawn Cauldron brews ${them} into alpha.`,
      r?.short ? ['Find mana', () => ctx.go('/leyweave')] : r?.state === 'idle' ? wake(cauldron![0]) : owned(p, 15) ? undefined : ['Summon a Cauldron', () => summonDialog(p, 15)]);
    }
    // the Delver's day: one step, and only if it is woken for it
    const delver = mine && p.online ? rigOf(14) : null;
    if (delver?.[1].state === 'idle') { const r = delver[1]; if (r.short) omen('gold', `Your Root Delver waits for day ${r.day} of ${r.of}, but needs more spare mana than you have.`, ['Find mana', () => ctx.go('/leyweave')]); else omen('gold', r.day > 1 ? `Your Root Delver waits for day ${r.day} of ${r.of}. Miss a day and its digging starts over.` : `Your Root Delver sleeps. Wake it each day: ${r.of} days running bring up a sheaf of wildroot.`, wake(delver[0]), undefined, 'delve'); }
    if (p.planetId && p.fleet?.status === 'away') omen('gold', mine ? `Your warband is abroad at ${isleName(p.fleet.locationId)}. Your hold has no beasts to defend it.` : 'Their warband is abroad: this hold has no beasts to defend it.', mine ? ['Ride home', () => rite(p, () => act.fleetMove(p, p.planetId), false)] : undefined);
    const ground = num(p.planet?.gridAttributes?.ore);
    if (!p.planetId || (p.planet && ground <= 0 && p.ore === 0)) omen('teal', !mine ? (p.planetId ? 'Their isle is spent: nothing left to dig or take.' : 'This warden holds no isle.') : p.planetId ? 'Your isle is spent: no wildroot left in its marrow.' : 'You hold no isle yet.', mine ? [p.planetId ? 'Seek a new isle' : 'Find your first isle', () => rite(p, () => exploreConfirmed(p), false)] : undefined);
    // a brand-new warden hears one next step at a time: first meet the Wyrm (Ysolde says so), then this
    else if (mine && needsDelver(p)) omen('teal', `The ground of your isle still holds ${sheaves(ground)} of wildroot. A Root Delver would dig ${ground === 1 ? 'it' : 'them'} up.`, ['Summon a Delver', () => summonDialog(p, 14)]);
    const sorted = queued.map((q, i) => ({ ...q, i })).sort((a, b) => a.rank - b.rank || a.i - b.i);
    // a short screen hears the most urgent notice only, so the roster below keeps its room
    const room = stacked.matches || narrow.matches || short.matches ? 1 : 2;
    const shown = omensAll ? sorted : sorted.slice(0, room);
    omens.append(...shown.map((q) => q.el));
    if (sorted.length > room) omens.append(h('button', { type: 'button', class: 'omens-more', 'aria-expanded': String(omensAll), 'data-key': 'omens-more', onclick: () => { omensAll = !omensAll; keepFocus(omens, () => paintOmens(player())); framer.soon(); } },
      omensAll ? 'Show fewer' : `${sorted.length - room} more ${sorted.length - room === 1 ? 'notice' : 'notices'}`));
  }
  let omensAll = false;

  let shown: OwnedStruct[] = [];
  function wholeIsle() {
    scene.get()?.home();
    if (filter === 'all') return;
    filter = 'all';
    keepFocus(el, () => { paintRoster(player()); paintCard(player()); });
    framer.soon();
  }
  function showRealm(next: typeof filter) {
    filter = next; sel = null; cardNote = null;
    scene.get()?.select(null);
    scene.get()?.focus(viewAtHome());
    keepFocus(el, () => { paintRoster(player()); paintCard(player()); });
    roster.scrollTop = colR.scrollTop = 0;
    // On a phone the chips can be reached with the sky entirely above
    // the fold. Bring both into view together whenever there is room.
    const sky = isleWindow.getBoundingClientRect();
    if (sky.height && (sky.top < 0 || sky.bottom > innerHeight)) {
      isleWindow.scrollIntoView({ block: 'start' });
    }
    framer.soon();
  }
  // With the roster focused, browse the current realm without tabbing through every creature.
  roster.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.metaKey || ev.ctrlKey) return;
    const rows = [...roster.querySelectorAll<HTMLButtonElement>('.item')];
    const at = rows.indexOf(ev.target as HTMLButtonElement);
    if (at < 0) return;
    const index = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 } as Record<string, number>)[ev.key];
    if (index == null) return;
    ev.preventDefault();
    rows[(index + rows.length) % rows.length].focus();
  });

  function paintRoster(p: PlayerState | null) {
    clear(rosterHead); clear(filters); clear(roster);
    shown = [];
    // its name matches whose hold this is
    rosterPanel.setAttribute('aria-label', watching ? (p ? `Bound to ${playerName(p)}` : 'Bound to them') : 'Bound to you');
    const structs = p ? [...p.structs.values()].filter((s) => !s.destroyed && s.type) : [];
    rosterHead.append(h('h2', { class: 'display' }, watching ? (p ? `Bound to ${playerName(p)}` : 'Bound to them') : 'Bound to you'), h('span', { class: 'mono faint', style: { fontSize: '12px' } }, `${structs.length} bound`));
    const matches = (s: OwnedStruct, f: typeof filter) => f === 'all' || (f === 'hallows' ? s.type!.category === 'planet' : s.type!.category === 'fleet' && realmOf(s) === f);
    const count = (f: typeof filter) => structs.filter((s) => matches(s,f)).length;
    // A chosen Wyrm can change realms while its card stays open.
    if (sel && structs.some(s => s.id === sel && !matches(s,filter))) filter = 'all';
    const opts: [typeof filter, string, string][] = [['all', 'All', HALLOW_COLOR], ...REALMS.map((r) => [r, REALM_NAME[r], REALM_COLOR[r]] as [Realm, string, string]), ['hallows', 'Hallows', HALLOW_COLOR]];
    // A handful of beasts needs no sorting: the realm chips appear once the warband grows.
    filters.hidden = structs.length < 5 && filter === 'all';
    for (const [k, label, color] of opts) filters.append(h('button', { type: 'button', class: 'chip' + (filter === k ? ' on' : ''), 'data-key': `filter-${k}`, 'aria-pressed': String(filter === k), onclick: () => showRealm(k) },
      h('span', { style: { color } }, glyph(k === 'all' ? 'summon' : k === 'hallows' ? 'hallow' : k, 15)), label, h('span', { class: 'n' }, String(count(k)))));
    if (!p) { roster.append(h('li', null, h('p', { class: 'empty' }, watching ? 'Reading their hold from the ledger…' : swornHere() ? 'Reading your warband from the ledger…' : 'No warden is bound to this soulstone yet.'))); return; }
    shown = structs.filter((s) => matches(s,filter))
      .sort((a, b) => (a.type!.category === 'planet' ? 1 : 0) - (b.type!.category === 'planet' ? 1 : 0) || a.typeId - b.typeId);
    if (!shown.length) roster.append(h('li', null, h('p', { class: 'empty', style: { fontSize: '15px' } }, 'None bound in this realm. ',
      filter !== 'all' ? h('button', { type: 'button', class: 'btn small', onclick: () => showRealm('all') }, 'Show all') : null)));
    for (const s of shown) {
      const [state, color] = stateOf(s);
      const hallow = s.type!.category === 'planet';
      const away = !hallow && p.fleet?.status === 'away';
      roster.append(h('li', null, h('button', { type: 'button', class: 'item' + (sel === s.id ? ' on' : ''), 'aria-pressed': String(sel === s.id), 'data-key': s.id, 'data-tut': s.typeId === 1 ? 'wyrm' : null, onclick: () => pick(s.id) },
        h('span', { class: 'l' }, portrait(s.typeId, 38),
          h('span', { style: { minWidth: '0' } }, h('span', { class: 'nm' }, beastName(s.typeId)),
            h('span', { class: 'sub', style: { color } }, (hallow ? 'Hallow' : REALM_NAME[realmOf(s)]) + ' · ' + (away ? 'Riding abroad' : state)))),
        h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${s.health} of ${s.type!.maxHealth}` }, hearts(s.health, s.type!.maxHealth)))));
    }
  }

  /** One useful lead. Room notices point to a fresh reading, never an order. */
  function watchToday(p: PlayerState) {
    if (!p.guildId || p.restored) return null;
    const session=flight();
    const listening=session?.player===p.playerId && session.host.guild===p.guildId;
    const calls=listening ? openBeacons() : [];
    const answered=calls.find(b=>b.player===p.playerId && b.station===p.substationId);
    const need=p.load+p.structsLoad-p.capacity-p.connectionCapacity;
    const lead=(title:string,hint:string,href:string)=>h('a',{class:'hold-day day-watch',href,'data-key':'day-watch'},
      portrait('ysolde',32),h('span',{class:'day-name'},title,h('small',null,hint)),icon(ICON.arrow,14));
    if (listening) {
      const danger=openRallies().find(r=>r.member===p.playerId);
      if(danger)return lead('The bell rang for you','Check the raider’s last position','/muster/'+danger.planet);
    }
    if (answered)return lead(need>0n?'Your beacon is lit':'Your mana has returned',
      need>0n?'Read the replies in the hall':'Check your shrine and lower the beacon','/rookery/event-'+answered.eventId);
    if(need>0n && p.substationId)return lead('Short by '+manaText(need)+' mana',
      relayEnabled?'Check the shortage and ask for help':'See what your shrine can share',
      relayEnabled?'/rookery/beacon':'/coven/'+p.playerId);
    const call=calls.find(b=>b.player!==p.playerId);
    if(call)return lead('A beacon in the coven','Check the shrine and see who needs mana','/coven/'+call.player);
    const raid=listening && openRallies()[0];
    return raid?lead('Your coven calls for aid','See who answered the Muster Bell','/muster/'+raid.planet):null;
  }

  /** Daily progress comes only from the warden's record. Opening either row inspects the
   * hallow or previews a summoning, leaving the actual rite to its own controls. */
  function showDay(p: PlayerState) {
    const here = [...p.structs.values()].filter((s) => !s.destroyed && s.locationId === p.planetId);
    if (!here.some((s) => s.typeId === 14 || s.typeId === 15) && !pathHas('wyrm')) return false;
    const days = h('div', { class: 'hold-days' },watchToday(p));
    for (const type of [14, 15]) {
      const s = here.find((x) => x.typeId === type);
      const r = s ? rigDay(p, s) : null;
      const digging = type === 14;
      const amount = digging ? num(p.planet?.gridAttributes?.ore) : p.ore;
      const line = r ? r.short ? 'Needs mana' : RIG_WORD[r.kind][r.state] : s ? 'Being summoned' : 'Summon…';
      days.append(h('button', { type: 'button', class: 'hold-day', 'data-key': `day-${type}`, onclick: () => s ? pick(s.id) : summonDialog(p, type) },
        h('span', { class: 'day-mark' }, glyph(digging ? 'wildroot' : 'alpha', 21)),
        h('span', { class: 'day-name' }, beastName(type),
          h('small', null, digging && !p.planet ? 'Checking the ground' : `${sheaves(amount)} ${digging ? 'in the ground' : 'in store'}`)),
        h('span', { class: 'day-state', 'data-state': r?.state }, line, r && dayPips(r)),
        icon(ICON.arrow, 14)));
    }
    card.append(h('div', { class: 'row between' }, h('h2', { class: 'display' }, 'Today'),
      p.daily && !p.restored ? h('span', { class: 'day-turn' }, live.now() >= p.daily.deadline ? 'Checking the new day' : `Day turns at ${dayTurns(p.daily.deadline)}`) : null), days);
    return true;
  }

  function browse(s: OwnedStruct) {
    const at = shown.findIndex((x) => x.id === s.id);
    const step = (delta: number) => {
      const next = shown[(at + delta + shown.length) % shown.length];
      if (next) pick(next.id);
    };
    const change = (delta: number) => h('button', { type: 'button', class: 'hold-step', 'aria-label': `${delta > 0 ? 'Next' : 'Previous'} beast or hallow`, onclick: () => step(delta) },
      icon(delta > 0 ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7', 17));
    return h('div', { class: 'hold-browse' },
      h('button', { type: 'button', class: 'hold-back', onclick: () => pick(null) }, glyph('seek', 18), 'Back to list'),
      at >= 0 && shown.length > 1 ? [change(-1), h('span', { class: 'mono' }, `${at + 1} / ${shown.length}`), change(1)] : null);
  }

  const moreOpen = new Set<string>();
  function paintCard(p: PlayerState | null) {
    clear(card);
    const s = p && sel ? p.structs.get(sel) : undefined;
    if (!p || !s || !s.type) {
      if (p?.fleet?.status === 'away' && fleetRealm()) {
        card.append(h('p', { class: 'empty' }, 'The warband is abroad. Choose a beast from the list to inspect it.'));
        return;
      }
      if (p?.planet && ownHold() && showDay(p)) return;
      if (p && ownHold()) {
        const wyrm = [...p.structs.values()].find((x) => x.typeId === 1 && !x.destroyed);
        if (wyrm) {
          card.append(h('button', { type: 'button', class: 'hold-welcome', 'data-tut': 'wyrm', onclick: () => pick(wyrm.id) },
            portrait(1, 58), h('span', null, h('span', { class: 'eyebrow' }, 'Heart of the Hold'),
              h('span', { class: 'display' }, wyrm.built ? 'Meet your Elder Wyrm' : 'Watch your egg')), icon(ICON.arrow)));
          return;
        }
      }
      const invite = !p ? (watching || swornHere() ? 'Reading the ledger…' : 'Your Elder Wyrm will hatch here when you swear the oath.')
        : !p.planetId ? (watching ? 'This warden has yet to claim an isle.' : 'Choose Seek Isle to find a home for your Elder Wyrm.')
        : watching ? 'Touch one of their beasts to learn what it can do.' : 'Touch a beast or hallow on your isle, or choose one from the list.';
      card.append(h('p', { class: 'empty' }, invite));
      if (watching && p && [...p.structs.values()].some(s => s.hidden && !s.destroyed)) {
        card.append(h('p', { class: 'faint' }, 'Scrying a Hold reveals veiled beasts that the Sky Atlas leaves unseen.'));
      }
      return;
    }
    const t = s.type, L = lore(s.typeId), hallow = t.category === 'planet';
    const abroad = !hallow && p.fleet?.status === 'away';
    const [state, color] = stateOf(s);
    const reach = [...new Set([...reachOf(t.primaryWeaponAmbits), ...reachOf(t.secondaryWeaponAmbits)])];
    const mine = empire.commands(p.playerId);
    const rig = rigDay(p, s);
    card.append(
      browse(s),
      h('div', { class: 'hold-name' },
        portrait(s.typeId, 54),
        h('div', null,
          h('div', { class: 'row between' },
            h('p', { class: 'eyebrow', style: { color: hallow ? HALLOW_COLOR : REALM_COLOR[realmOf(s)] } }, hallow ? 'Hallow' : `${REALM_NAME[realmOf(s)]} realm`),
            h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${s.health} of ${t.maxHealth}` }, hearts(s.health, t.maxHealth))),
          h('h3', { class: 'display' }, L.name),
          h('p', { class: 'italic' }, L.epithet))),
      h('dl', { class: 'facts' },
        abroad ? h('div', null, h('dt', null, 'Warband'), h('dd', { style: { color: 'var(--gold)' } }, 'Riding abroad')) : null,
        h('div', null, h('dt', null, 'State'), h('dd', { style: { color } }, state)),
        h('div', null, h('dt', null, 'Mana draw'), h('dd', null, fmtMana(t.passiveDraw))),
        // hallows neither strike nor dodge: only beasts list their reach and ward-craft
        hallow ? null : h('div', null, h('dt', null, 'Strikes into'), h('dd', null, s.typeId === 1 ? 'Its own realm' : reach.length ? reach.map((r) => REALM_NAME[r]).join(', ') : '—')),
        hallow ? null : h('div', null, h('dt', null, 'Ward-craft'), h('dd', null, WARD_CRAFT[t.unitDefenses] || 'None'))),
      // a beast still being summoned: say where its progress shows and that it needs nothing more
      !s.built ? h('p', { class: 'path-wait', style: { marginTop: '10px' } }, h('span', { class: 'k' }, 'Summoning'),
        mine && wallet.unlocked ? `Its chant is being sung in Incantations below. ${rigKind(t) ? 'Wake it here once the chant lands.' : 'It wakes on its own when the chant lands.'}` : 'Its summoning is not finished yet.') : '',
      // a Delver or Cauldron: its run of days, and what is asked of the warden today
      rig ? h('div', { class: 'rig-day', style: { marginTop: '10px' } },
        dayPips(rig),
        h('p', { class: 'muted', style: { margin: '6px 0 0', fontSize: '14px' } }, rig.line)) : '',
      // no rite heals: a wounded beast's hearts are what it has left, and the card says so plainly
      s.built && s.health < t.maxHealth ? h('p', { class: 'path-wait wound-note', style: { marginTop: '10px' } }, h('span', { class: 'k' }, 'Wounded'),
        `${s.health} of ${t.maxHealth} hearts. ${NO_MENDING}`) : '');
    // its tale follows what it can do: on a short screen the card's buttons (the Wyrm's realms) stay in view
    const tale = h('p', { class: 'card-tale' }, L.tale, ' ', h('a', { href: `/bestiary/${slugOf(s.typeId)}` }, 'Bestiary'));
    if (!mine) { card.append(tale, h('p', { class: 'faint', style: { marginTop: '12px', fontSize: '14px' } }, 'You are watching. Only its warden can command it.')); return; }
    const refusal = disputed.get(s.id);
    if (refusal) {
      const check = h('button', { type:'button', class:'linkish', onclick: async () => {
        if (player() !== p) return;
        check.disabled = true;
        try { await checkBeast(p.playerId,s.id); } finally { check.disabled = false; }
      } }, 'Read Hold') as HTMLButtonElement;
      card.append(h('p', { class:'inline-err', role:'alert' }, icon(ICON.warn,15), h('span',null,refusal.text), check), tale);
      return;
    }
    const row = h('div', { class: 'row', style: { marginTop: '14px' } });
    if (rig?.state === 'unknown') {
      const read = h('button', { type: 'button', class: 'btn small', 'data-key': 'check-day', onclick: async () => {
        read.disabled = true;
        read.textContent = 'Reading…';
        try { await empire.refresh(p.playerId); }
        finally { read.disabled = false; read.textContent = 'Read again'; }
      } }, 'Read again') as HTMLButtonElement;
      row.append(read);
    }
    // Safe rites lead; the ones that cannot be taken back wait behind "More".
    const more = h('div', { class: 'row', style: { marginTop: '10px' } });
    // a slumbering Wyrm halts every summoning: that switch waits behind "More" too
    for (const v of verbsFor(p, s)) {
      const power = v.id === 'on' || v.id === 'off' ? v.id : null;
      const controls = v.danger || (power === 'off' && s.typeId === 1) ? more : row;
      const button = h('button', { type: 'button', class: v.danger ? 'btn small ghost' : 'btn small', style: v.danger ? { color: 'var(--ember-ink)' } : undefined,
        title: retellError(v.hint), 'data-tut': rig?.kind === 'mine' && power === 'on' ? 'delve' : null,
        onclick: () => power ? switchUnit(p, s, power) : rite(p, v.run, v.id !== 'cancel', s.id) },
        VERB_NAME[v.id] || retell(v.label), v.cost ? h('span', { class: 'cost' }, `${v.cost} breath`) : null);
      controls.append(switchButton(button, power ? s.id : undefined));
    }
    if (s.built && t.generatingRate > 0) row.append(h('button', { type: 'button', class: 'btn small', onclick: () => feedDialog(p, s) }, 'Feed alpha'));
    if (s.built && !hallow && s.typeId !== 1 && !s.protectedStructIndex) row.append(h('button', { type: 'button', class: 'btn small', onclick: () => guardDialog(p, s) }, 'Guard…', h('span', { class: 'cost' }, `${t.defendChangeCharge} breath`)));
    // On phones meeting the Wyrm scrolls its card into view and the next-step notice out of sight.
    if (s.typeId === 1 && s.built && s.online && needsDelver(p)) row.append(h('button', { type: 'button', class: 'btn small gold', 'data-key': 'first-delver', onclick: () => summonDialog(p, 14) }, 'Summon a Delver'));
    if (!hallow && s.built && s.online) row.append(h('a', { class: 'btn small', href: '/skirmish', style: { borderColor: 'rgba(255,122,77,.5)', color: 'var(--ember-ink)' } }, abroad ? 'View the raid' : 'Plan a raid'));
    if (s.built && s.typeId !== 1) more.append(h('button', { type: 'button', class: 'btn small ghost', style: { color: 'var(--ember-ink)' }, onclick: async () => {
      if (await confirmBox(`Banish the ${L.name}?`, 'It is released for good, and cannot be called back. Its circle frees for another summoning.', 'Banish it', 'enemy', { safeFirst: true, stay: 'Keep it' })) rite(p, () => act.trash(p, s), true, s.id);
    } }, 'Banish'));
    card.append(row);
    // the one easy switch with a hidden cost: say it where it is pressed
    if (s.online && s.built && hallow && (rig ? rig.state === 'working' : t.generatingRate > 0)) card.append(h('p', { class: 'faint', style: { margin: '6px 0 0', fontSize: '12.5px' } }, `Slumber frees its ${fmtMana(t.passiveDraw)} mana, ${rig ? 'but today’s chant is lost, and must be sung anew if you wake it again' : 'but it does no work while it sleeps'}.`));
    const game = gameOf(s.typeId);
    if (game && present(s) && !p.restored && ownHold() && wallet.unlocked && p.playerId===wallet.active?.playerId) {
      card.append(h('a', { href:hearthPath(game), class:'hold-hearth', onclick:(e:MouseEvent)=>{
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) rememberCard(p.playerId,s.id);
      } },
        glyph('raid',25), h('span',null,h('small',null,'Hearth Games'), 'Play '+game.title), icon(ICON.arrow)));
    }
    if (cardNote && cardNote.sid === s.id) {
      const n = cardNote;
      card.append(h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, n.text),
        n.label && n.run ? h('button', { type: 'button', class: 'linkish', onclick: () => { cardNote = null; n.run!(); paintCard(player()); } }, n.label) : null));
    }
    if (s.typeId === 1 && s.built) {
      card.append(h('div', { role: 'group', 'aria-label': 'Soar to a realm', style: { marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(243,235,221,.1)' } },
        h('p', { class: 'label', style: { margin: '0 0 4px' } }, `Soar to · ${t.moveCharge} breath`),
        h('p', { class: 'faint', style: { margin: '0 0 8px', fontSize: '12.5px' } }, 'It strikes only beasts in the realm where it stands.'),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' } }, ...REALMS.map((r) => {
          const here = realmOf(s) === r;
          return h('button', { type: 'button', class: 'chip' + (here ? ' on' : ''), 'aria-pressed': String(here), style: { justifyContent: 'center', minHeight: '40px', borderColor: here ? REALM_COLOR[r] : undefined },
            onclick: () => { if (!here) rite(p, () => act.move(p, s, 'fleet', AMBIT_OF_REALM[r], 0), true, s.id); } }, REALM_NAME[r]);
        }))));
    }
    card.append(tale);
    // the card is rebuilt as the ledger moves: remember which "More" the warden left open
    if (more.childElementCount) card.append(h('details', { class: 'more', open: moreOpen.has(s.id), ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open) moreOpen.add(s.id); else moreOpen.delete(s.id); } }, h('summary', { 'data-key': 'more:' + s.id }, 'More'), more));
  }

  // the rites are rebuilt only when what they say changes: a glow from Ysolde, a hover or a
  // press is not reset on every bell. Their handlers read the newest record, not a stale one.
  let ritesSig = '', riteP: PlayerState | null = null;
  function paintRites(p: PlayerState | null) {
    riteP = p;
    const mine = !!p && empire.commands(p.playerId);
    const sig = [mine, watching, swornHere(), p?.playerId, p?.planetId, num(p?.planet?.gridAttributes?.ore) > 0, p?.fleet?.status].join('|');
    if (sig === ritesSig && rites.childElementCount) return;
    ritesSig = sig;
    clear(rites);
    const face = (mark: string, label: string, sub: string, color: string) => [h('span', { class: 'rite-mark', style: { color } }, glyph(mark, 24)), h('b', { style: { color } }, label), h('small', null, sub)];
    const btn = (mark: string, label: string, sub: string, color: string, run: () => void, disabled = false, tut?: string) =>
      h('button', { type: 'button', class: 'rite', disabled, 'data-tut': tut || null, onclick: run }, ...face(mark, label, sub, color));
    const link = (mark: string, label: string, sub: string, color: string, href: string) => h('a', { class: 'rite', href }, ...face(mark, label, sub, color));
    if (!p || !mine) {
      // a sworn warden whose hold is still being read is not offered the oath again
      if (watching && p?.planetId) rites.append(link('raid', 'Plan a raid', 'on this hold', 'var(--ember)', '/skirmish/' + p.playerId));
      else if (!watching && !swornHere()) rites.append(btn('oath', 'Swear the oath', 'bind · swear · seek', 'var(--gold)', ctx.oath));
      rites.append(link('atlas', 'Sky Atlas', 'every warden', 'var(--violet)', '/atlas'));
      return;
    }
    rites.append(
      btn('summon', 'Summon', `${typeOf(2)?.buildCharge ?? 1} breath`, 'var(--gold)', () => { if (riteP) summonDialog(riteP); }, false, 'summon'),
      btn('seek', 'Seek Isle', !p.planetId ? 'begin here' : !p.planet ? 'a new shard' : num(p.planet?.gridAttributes?.ore) > 0 ? 'once yours is dug out' : 'yours is dug out', 'var(--violet)', () => { const q = riteP; if (q) rite(q, () => exploreConfirmed(q), false); }, false, 'seek'),
      !p.planetId ? link('atlas', 'Sky Atlas', 'scout the skies', 'var(--sky)', '/atlas') : p.fleet?.status === 'away'
        ? btn('home', 'Ride Home', 'your hold is unguarded', 'var(--sky)', () => { const q = riteP; if (q) rite(q, () => act.fleetMove(q, q.planetId), false); })
        : link('ride', 'Ride Out', 'find a foe', 'var(--sky)', '/atlas'),
      link('skirmish', 'Skirmish', 'strike & plunder', 'var(--ember)', '/skirmish'),
      link('bestiary', 'Bestiary', 'know your beasts', 'var(--verdigris)', '/bestiary'));
  }

  function summonDialog(p: PlayerState, only?: number) {
    const ch = empire.charge(p);
    const list = h('div', { class: 'scroll-y summon-list' });
    const jumps = h('nav', { class: 'hold-summons', 'aria-label': 'Summoning groups' });
    // What a new warden needs first leads; then mana, wards, and the beasts of war.
    const next = !owned(p, 14) ? 14 : !owned(p, 15) ? 15 : 0;
    const GROUPS: [string, string, number[]][] = [
      ['Grow your hold', `Dig wildroot and brew it into alpha. Each works one step a day when you wake it: ${p.daily?.mine.of ?? 3} days to lift a sheaf, ${p.daily?.refine.of ?? 6} to brew it. Start here.`, [14, 15]],
      ['Mana', 'Feed alpha in and they pour mana for more beasts.', [20, 21, 22]],
      ['Guard your hold', 'Raise your ward so raiders chant longer to break in.', [16, 17, 18, 19]],
      ['Beasts of war', 'They ride with your Wyrm to raid, and stand to defend.', [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]],
    ];
    const card = (t: (typeof STRUCT_TYPES)[number]) => {
      const limit = t.buildLimit && owned(p, t.id) >= t.buildLimit;
      const circle = freeCircle(p, t);
      const why = limit ? 'Only one may be bound to a warden.' : !circle ? 'No free circle in a realm it can stand in.' : buildBlock(p, t);
      const L = lore(t.id), hallow = t.category === 'planet';
      const realms = reachOf(t.possibleAmbit);
      const reach = [...new Set([...reachOf(t.primaryWeaponAmbits), ...reachOf(t.secondaryWeaponAmbits)])];
      return h('button', { type: 'button', class: 'card-btn' + (t.id === next ? ' rec' : ''), disabled: !!why, onclick: () => {
        veil.remove();
        rite(p, () => act.build(p, t, circle!.ambit as Ambit, circle!.slot));
        toast(`Drawing the circle for the ${L.name}…`, 'player', 2600);
      } },
      h('span', { class: 'summon-kind' }, portrait(t.id, 48), h('span', null,
        t.id === next && !why ? h('span', { class: 'rec-tag' }, 'Start here') : h('span', { class: 'label', style: { color: hallow ? HALLOW_COLOR : REALM_COLOR[realms[0]] } }, hallow ? 'Hallow' : realms.map((r) => REALM_NAME[r]).join(' · ')),
        h('b', null, L.name))),
      h('span', { class: 'summon-talent' }, hallow ? L.epithet : `${t.maxHealth} hearts · Strikes into ${reach.map((r) => REALM_NAME[r]).join(', ')}`),
      h('span', { class: 'row between', style: { fontSize: '12.5px', color: 'var(--ink-2)' } },
        h('span', { title: 'Mana it drinks while awake', style: { color: 'var(--sky)', fontSize: '13.5px', fontWeight: '700' } }, `${fmtMana(t.buildDraw)} mana`),
        h('span', { title: 'About how long its summoning chant takes to ripen. It ripens even while Wyrmhodl is closed.' }, `${chantTime(t.buildDifficulty)} chant`),
        h('span', { style: { color: ch >= t.buildCharge ? 'var(--verdigris)' : 'var(--root)' } }, `${t.buildCharge} breath`)),
      why ? h('span', { class: 'why' }, retellError(why)) : null);
    };
    for (const [i, [title, line, ids]] of GROUPS.entries()) {
      const types = ids.map((id) => STRUCT_TYPES.find((t) => t.id === id)).filter((t): t is (typeof STRUCT_TYPES)[number] => !!t && (!only || t.id === only));
      if (!types.length) continue;
      const heading = h('div', { class: 'summon-group', tabIndex: 0 }, h('p', { class: 'label', style: { margin: 0 } }, title), h('p', { class: 'faint', style: { margin: '2px 0 0', fontSize: '13px' } }, line));
      jumps.append(h('button', { type: 'button', onclick: () => {
        heading.focus({ preventScroll: true });
        list.scrollTop += heading.getBoundingClientRect().top - list.getBoundingClientRect().top;
      } }, glyph(['wildroot', 'mana', 'ward', 'skirmish'][i], 16), ['Grow', 'Mana', 'Guard', 'War'][i]));
      list.append(heading, h('div', { class: 'grid-cards' }, ...types.map(card)));
    }
    const veil = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === veil) veil.remove(); } },
      h('section', { class: 'scroll wide hold-summon', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Summon' },
        h('div', { class: 'row between', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
          h('div', null, h('h2', null, 'Summon'), h('p', { style: { margin: '4px 0 12px', color: 'var(--muted)' } },
            `Spare mana ${fmtMana(p.capacity + p.connectionCapacity - p.load - p.structsLoad)} · Breath ${fmtBreath(ch)}. Choose a circle to bind its mana now. The chant ripens even while Wyrmhodl is closed.`)),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => veil.remove() }, '✕')),
        only ? null : jumps, list));
    document.body.append(veil);
    holdFocus(veil, veil.querySelector('.icon-btn'));
  }

  function feedDialog(p: PlayerState, s: OwnedStruct) {
    const feed = h('button', { type: 'button', class: 'btn gold' }, 'Feed it');
    const available = () => {
      const now = player();
      return now?.playerId === p.playerId ? now.alpha : 0n;
    };
    const { field, input, read, stock } = alphaField('feed-amt', 'Alpha to feed', feed, available,
      (amount, balance) => `Feed ${exactAlpha(amount)} α and keep ${exactAlpha(balance - amount)} α.`);
    const veil = h('div', { class: 'veil' }, h('section', { class: 'scroll', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Feed alpha' },
      h('h2', null, `Feed the ${beastName(s.typeId).replace(/^The /, '')}`),
      h('p', null, 'You hold ', stock, ' α. Alpha fed here becomes mana flow for good. You cannot take it back.'),
      field, h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => veil.remove() }, 'Not now'), feed)));
    feed.onclick = () => {
      const u = read();
      if (!u || !veil.isConnected) return;
      veil.remove(); rite(p, () => act.infuseGenerator(p, s, u), false);
    };
    document.body.append(veil);
    holdFocus(veil, input, empire.onChange(read));
    input.select();
  }

  function guardDialog(p: PlayerState, s: OwnedStruct) {
    // the Elder Wyrm first (it is what most need guarding), then beasts, then hallows, each kind in a fixed order,
    // so a list that is read again never moves a choice under the pointer
    const rank = (x: OwnedStruct) => (x.typeId === 1 ? 0 : x.type?.category === 'planet' ? 2 : 1);
    const allies = [...p.structs.values()].filter((x) => x.id !== s.id && !x.destroyed && x.built)
      .sort((a, b) => rank(a) - rank(b) || a.typeId - b.typeId || a.id.localeCompare(b.id, undefined, { numeric: true }));
    // the ledger: a guard steps in front only for a ward in its own realm; elsewhere it can only answer strikers it reaches
    const sameRealm = (a: OwnedStruct) => a.ambit === s.ambit;
    const veil = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === veil) veil.remove(); } }, h('section', { class: 'scroll', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Guard' },
      h('div', { class: 'row between', style: { flexWrap: 'nowrap' } },
        h('h2', null, `Whom shall the ${beastName(s.typeId)} guard?`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => veil.remove() }, icon(ICON.close))),
      h('p', null, `A guard takes the blows aimed at a ward in its own realm (your ${beastName(s.typeId)} stands in ${REALM_NAME[realmOf(s)]}). For a ward in another realm it can only strike back at whoever it can reach.`),
      h('div', { class: 'stack scroll-y', style: { maxHeight: '50vh' } }, ...allies.map((a) => h('button', { type: 'button', class: 'choice', onclick: () => { veil.remove(); rite(p, () => act.defend(p, s, a.id)); } },
        // several of a kind are told apart by number, never by their ledger mark
        h('span', null, beastName(a.typeId) + (allies.filter((x) => x.typeId === a.typeId).length > 1 ? ` ${allies.filter((x) => x.typeId === a.typeId).indexOf(a) + 1}` : ''), h('small', null, (a.type?.category === 'planet' ? 'Hallow' : REALM_NAME[realmOf(a)]) + (sameRealm(a) ? ' · it takes its blows' : ' · another realm: it will not take its blows'))), h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${a.health} of ${a.type?.maxHealth || 0}` }, hearts(a.health, a.type?.maxHealth || 0)))))));
    document.body.append(veil);
    holdFocus(veil, veil.querySelector('.choice'));
  }

  function paintBanner(p: PlayerState | null) {
    clear(banner);
    if (watching && !p && (empire.watchFailed(watching) || Date.now() - readingSince >= 15000)) {
      banner.append(h('div', { class:'glass row', role:'status', style:{ margin:'0 auto', width:'fit-content', padding:'8px 12px', flexWrap:'wrap' } },
        h('span', null, 'Their Hold is out of sight.'),
        h('button', { type:'button', class:'btn small', onclick:()=>{ readingSince=Date.now(); void empire.refresh(watching); } }, 'Scry again'),
        h('a',{href:'/hold'},'Back to your own')));
    } else if (watching) banner.append(h('div', { class: 'glass row', style: { alignSelf: 'center', padding: '8px 16px', borderRadius: '999px', margin: '0 auto', width: 'fit-content' } },
      h('span', { class: 'italic' }, `You are looking at ${p ? playerName(p) : 'another warden'}’s hold`), h('a', { href: '/hold' }, 'Back to your own')));
    else if (!p && wallet.state !== 'empty' && wallet.active?.playerId) {
      // a ledger that stays silent is said plainly, with a way to ask again
      if (Date.now() - readingSince < 15000) banner.append(h('p', { class: 'italic', style: { textAlign: 'center' } }, 'Reading your hold from the ledger…'));
      else banner.append(h('div', { class: 'glass row', role: 'status', style: { alignSelf: 'center', margin: '0 auto', width: 'fit-content', maxWidth: '100%', padding: '8px 10px 8px 16px', borderRadius: '999px', flexWrap: 'wrap' } },
        h('span', null, 'The ledger is not answering yet. Your hold appears the moment it does.'),
        h('button', { type: 'button', class: 'btn small', onclick: () => empire.refresh(ctx.param || wallet.active?.playerId) }, 'Try again')));
    } else if (p?.restored) {
      // painted from the last visit while the ledger is read: say so, and say it plainly if the ledger stays silent
      if (Date.now() - readingSince < 15000) banner.append(h('p', { class: 'italic', style: { textAlign: 'center' } }, 'Reading your hold from the ledger… this is how you left it.'));
      else banner.append(h('div', { class: 'glass row', role: 'status', style: { alignSelf: 'center', margin: '0 auto', width: 'fit-content', maxWidth: '100%', padding: '8px 10px 8px 16px', borderRadius: '999px', flexWrap: 'wrap' } },
        h('span', null, 'The ledger is not answering yet. This is your hold as you left it; your rites wait until it answers.'),
        h('button', { type: 'button', class: 'btn small', onclick: () => empire.refresh(p.playerId) }, 'Try again')));
    }
  }

  // On a phone the meters and notices scroll away. Use the freed space
  // until the sticky rites approach, then put the stack below them.
  const heralds = heraldTray();
  function placeHeralds() {
    if (!isleWindow.clientHeight) { document.body.style.removeProperty('--after-omens'); return; }
    const strip = rites.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(rites).top) || 0;
    const sky = Math.max(8, inset, isleWindow.getBoundingClientRect().top);
    const below = strip.bottom > 0 && strip.top < sky + heralds.offsetHeight + 6;
    document.body.style.setProperty('--after-omens', Math.ceil(below ? strip.bottom + 6 : sky) + 'px');
  }
  /** Keep the isle (or the chosen beast) centred in the open sky: between the panel columns, below the bar and above
   * the rites; on a phone held upright, in the window above the panels; held sideways, left of the panel column. */
  function reframe() {
    const ctl = scene.get();
    if (!canvas.isConnected) return;
    arrival?.align();
    placeHeralds();
    const rightCol = el.querySelector('.cols > .col-r') as HTMLElement | null;
    const right = rightCol && [...rightCol.children].some((k) => !(k as HTMLElement).hidden && (k as HTMLElement).offsetHeight > 0) ? rightCol : null;
    const sideways = stacked.matches && !isleWindow.clientHeight;
    const g = openSky(canvas, {
      window: isleWindow,
      tops: [bar.el, banner, omens], bottoms: [rites, !ctl ? document.querySelector('.proclaim.hatch') : null,
        !ctl && sideways ? document.querySelector('.path:has(.path-pill)') : null],
      sides: sideways ? [columns, banner, omens, rites, guideDock] : [rosterPanel, right],
    });
    // the isle was framed for a gap about 45% of the screen wide: stand back when the gap is narrower
    if (ctl && g) ctl.frame(g.dx, g.dy, fitFor(g, 0.45, 1.4), g);
    else if (!ctl) {
      const p=player();
      const type=sel ? p?.structs.get(sel)?.typeId : p && unitsOf(p).find(u=>filter==='all' ? u.type===1 : shown.some(s=>s.id===u.id))?.type;
      paintedSky(canvas,g,type ?? undefined);
    }
  }
  // the Stage resizes on its own observer: reframe after it has, two frames on (and when the page or panels scroll,
  // and when the panels are tucked away or brought back)
  const framer = keepFramed(reframe, bar.el);
  const offWorld = world.onChange(() => framer.soon());
  const guideSize = guideDock && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(framer.soon) : null;
  const heraldSize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(placeHeralds) : null;
  heraldSize?.observe(heralds);
  if (guideDock) guideSize?.observe(guideDock);

  function namedUnits(p: PlayerState) {
    const meetWyrm = ownHold() && !pathHas('wyrm');
    return unitsOf(p).map((u) => ({
      ...u, quest: meetWyrm && u.type === 1,
      label: beastName(u.type) + (disputed.has(u.id) ? ' · unconfirmed' : u.building ? ' · summoning' : u.offline ? ' · slumbering' : ''),
    }));
  }

  // Start at the first painted frame, or when the readable fallback is up.
  // A slow first render must not spend the hatching's time behind a veil.
  function firstLook(playerId: string) {
    let hatch = false;
    try {
      hatch = sessionStorage.getItem('wyrmhold.hatch') === '1';
      sessionStorage.removeItem('wyrmhold.hatch');
    } catch { /* the tour works without a stored oath */ }
    let timer = 0;
    let dismissHatch: (() => void) | undefined;
    let announcement: HTMLElement | null = null;
    // Follow the lower edge of the phone's window without covering the
    // rites, even if its top bar grows a row or the player scrolls.
    function align() {
      // A painted portrait fills that window. Give its caption room below.
      const below = announcement && !scene.get() && innerHeight > 440 && isleWindow.clientHeight ? announcement.offsetHeight + 12 : 0;
      if (below || isleWindow.style.marginBottom) isleWindow.style.marginBottom = below ? below + 'px' : '';
      if (announcement) announcement.style.setProperty('--floor', (innerHeight - isleWindow.getBoundingClientRect().bottom + 6 - below) + 'px');
    }
    let observer: MutationObserver;
    const stillHere = () => canvas.isConnected && player()?.playerId === playerId && ownHold()
      && !sel && !world.on && !document.querySelector('.veil, .prologue, .tour');
    function tour() {
      // Wait through the actual fade and any queued announcements.
      const active = document.querySelector<HTMLElement>('.proclaim');
      announcement = active?.classList.contains('hatch') ? active : null;
      align();
      if (!scene.get()) framer.soon();
      if (active) return;
      observer.disconnect();
      if (stillHere()) holdTour();
    }
    function begin() {
      if (!canvas.classList.contains('awake') && !canvas.parentElement?.classList.contains('no-world')) return;
      observer.disconnect();
      timer = window.setTimeout(() => {
        if (!stillHere()) return;
        if (hatch) dismissHatch = proclaim('Your Elder Wyrm hatches', 'Bound to you alone. Every raid you ride, you ride on its back.', 'gold', { hatch: true });
        observer = new MutationObserver(tour);
        observer.observe(document.body, { childList: true });
        tour();
      }, hatch ? 1800 : 2600);
    }
    observer = new MutationObserver(begin);
    const changes = { attributeFilter: ['class'] };
    observer.observe(canvas, changes);
    observer.observe(canvas.parentElement!, changes);
    begin();
    return { hatch, align, dispose: () => { observer.disconnect(); clearTimeout(timer); dismissHatch?.(); } };
  }
  let arrival: ReturnType<typeof firstLook> | null = null;
  /** Whose beasts stand on the isle and whose rites the Chronicle tells. */
  let shownFor: string | null = null;
  let turnTimer = 0;
  function paint() {
    trackReading();
    const p = player();
    // Retire yesterday's controls on time, even when the feed has stalled.
    clearTimeout(turnTimer);
    const left = p?.daily ? p.daily.deadline - live.now() : 0;
    if (left > 0) turnTimer = window.setTimeout(paint, Math.min(left + 10, 86_400_000));
    // a warden gone (forgotten here or in another tab) or switched: the isle goes back to a stranger's, bare and
    // unwarded, the choice is let go, and whoever comes next is set down quietly, as on a first look
    if ((p?.playerId ?? null) !== shownFor) {
      disputed.clear();
      if (shownFor) {
        arrival?.dispose();
        arrival = null;
        sel = null; filter = 'all'; cardNote = null; first = true;
        const isle = scene.get();
        if (isle) { isle.sync([], true); isle.home(); isle.setWard(0); }
      }
      shownFor = p?.playerId ?? null;
      chron.repaint();
    }
    for (const [id, entry] of disputed) {
      const s = p?.structs.get(id);
      if (!s || s.destroyed || (entry.checking && s !== entry.checking)) disputed.delete(id);
    }
    if (sel && (!p?.structs.get(sel)?.type || p.structs.get(sel)?.destroyed)) {
      sel = null; cardNote = null; scene.get()?.focus(viewAtHome());
    }
    raiders = checkRaiders();
    keepFocus(el, () => { placePanels(); paintBanner(p); paintOmens(p); paintRoster(p); paintCard(p); paintRites(p); });
    if (!arrival && p && ownHold()) arrival = firstLook(p.playerId);
    const ctl = scene.get();
    if (!ctl) framer.soon();
    ctl?.setIsle(p?.planetId);
    if (ctl && p) {
      const abroad = p.fleet?.status === 'away';
      const moved = !first && abroad !== wasAbroad;
      wasAbroad = abroad;
      // Travelling neither destroys the old figures nor summons new ones.
      ctl.sync(namedUnits(p), moved || (first && !arrival?.hatch));
      const rider = sel && p.structs.get(sel)?.type?.category === 'fleet';
      if (first || (moved && (sel ? rider : fleetRealm()))) {
        if (filter !== 'all' || (abroad && rider)) ctl.focus(viewAtHome());
        if (sel && !(abroad && rider)) ctl.select(sel);
      }
      framer.soon();
      first = false;
      const shield = num(p.planet?.planetAttributes?.planetaryShield);
      ctl.setWard(Math.min(1.4, shield / 125));
    }
    showPreview();
  }

  function showPreview() {
    if (fromHearth && !preview && canvas.isConnected) {
      const p=player();
      if (!p || p.restored) return;
      const bound=p.structs.get(fromHearth);
      fromHearth=undefined;
      if (bound && present(bound) && p.playerId===visiting && ownHold()) pick(bound.id);
      return;
    }
    if (!preview || !canvas.isConnected) return;
    const p = player();
    if (!p || p.restored) return;
    const type = typeOf(preview);
    preview = 0;
    fromHearth=undefined;
    if (!type || p.playerId !== visiting || !ownHold() || document.querySelector('.veil')) return;
    const capped = type.id === 1 || (type.buildLimit && owned(p, type.id) >= type.buildLimit);
    if (!capped) { summonDialog(p, type.id); return; }
    const bound = [...p.structs.values()].find((x) => x.typeId === type.id && !x.destroyed);
    world.set(false);
    if (bound) pick(bound.id);
  }

  // When a rite of this hold lands, the isle answers.
  const onLanded = txq.onSettled((j) => {
    const p = player();
    if (j.status !== 'success' || !p || j.playerId !== p.playerId) return;
    if (j.msgs.some(m => m.typeUrl.endsWith('MsgStructBuildInitiate') && Number(m.value.structTypeId) === 1))
      toast('An egg is laid in the Wilds. The hatching chant can begin.', 'receipt', 5000);
    const urls = j.msgs.map((m) => m.typeUrl).join();
    const ctl = scene.get();
    if (!ctl) return;
    if (/OreMinerComplete/.test(urls)) ctl.rite('delve');
    if (/OreRefineryComplete/.test(urls)) ctl.rite('brew');
    if (/GeneratorInfuse/.test(urls)) ctl.rite('tithe');
    if (/PlanetExplore/.test(urls)) ctl.rite('seek');
    if (/DefenseSet|StealthActivate/.test(urls)) ctl.rite('ward');
  });
  const short = matchMedia('(max-height: 780px)');
  const media = [stacked, narrow, short, compact];
  for (const mq of media) mq.addEventListener('change', paint);
  const offs = [onBirds(()=>{ if(!disposed && !sel && ownHold())keepFocus(el,()=>paintCard(player())); }), empire.onChange(paint), wallet.onChange(paint), txq.onChange(updateSwitches), onLanded, () => clearTimeout(slowCheck), () => clearTimeout(turnTimer), () => guideSize?.disconnect(), () => arrival?.dispose(),
    () => { heraldSize?.disconnect(); document.body.style.removeProperty('--after-omens'); },
    () => media.forEach((mq) => mq.removeEventListener('change', paint))];
  paint();

  return {
    el, title: watching ? 'Watching a hold' : 'The Hold',
    enter() { showPreview(); if (!watching && !swornHere()) holdTour(); },
    leave: () => { disposed = true; framer.dispose(); offWorld(); world.dispose(); offs.forEach((f) => f()); watching$.forEach((f) => f()); pendingClaims.forEach(releaseClaim); scene.dispose(); tip.dispose(); bar.dispose(); chants.dispose(); chron.dispose(); away.dispose(); if (watching) empire.unwatch(watching); document.querySelectorAll('.veil').forEach((v) => v.remove()); },
  };
}

