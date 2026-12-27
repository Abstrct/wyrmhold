/* The Sky Atlas: the newest wardens on the ledger, each isle a real planet, drawn around its
 * coven's wellspring. Ride out signs a real MsgFleetMove. */
import './atlas.css';
import { relayEnabled } from '../guild/rookery';
import { h, clear, toast, keepFocus, confirmBox } from '../core/dom';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';
import { topbar, icon, ICON } from '../ui/frame';
import { cursorTip } from '../ui/tip';
import { omenSight, onSight, skyFull, wardens, wardenName, type Sight, type Warden } from '../realm';
import { live } from '../chain/live';
import { guilds, onGuilds, type GuildEntry } from '../guild/directory';
import { empire } from '../game/empire';
import { AtlasSurvey, chartForPlayer, type AtlasUnit, type Chart } from '../game/atlas';
import { portrait } from '../ui/portrait';
import { lcd } from '../chain/lcd';
import { act, pendingRide } from '../game/actions';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { bellsIn } from '../core/bells';
import { longAsleep } from '../game/war';
import { covenColor, covenName, retellError, bellsAsTime, beastName } from '../lore';
import { markPath } from '../ui/guide';
import { hearts } from '../ui/frame';
import { alive, guardsOf, inRealm, reach, warbandKnown, wyrmOf } from '../game/war';
import { worldView, openSky, paintedSky, keepFramed, PHONE_UPRIGHT, PHONE_SIDEWAYS } from '../ui/world';

interface AtlasController {
  dispose(): void;
  select(i: number | null): void;
  filter(indices: number[] | null): void;
  indicate(index: number | null, touch?: boolean): void;
  inspectUnit(id: string | null): void;
  ride(i: number, from: string): Promise<void>;
  glowRich(o: number[]): void;
  setHome(id?: string): void;
  setUnits(i: number, units: AtlasUnit[] | null, planetId: string): void;
  frame(dx: number, dy: number, fit?: number, width?: number, height?: number): void;
  home(): void;
}

// Only bookmarks live here. Names, allegiance, stores and scouting always come
// from the current sky, so no old snapshot can pass for a fresh sighting.
const STAR_KEY = 'wyrmhold.atlas.stars';
const STAR = 'M12 2l3 6.5 7 .9-5.2 5 1.4 7L12 18l-6.2 3.4 1.4-7L2 9.4l7-.9z';
const state = (u: AtlasUnit) => u.building ? 'Summoning' : u.hidden ? 'Veiled' : u.offline ? 'Slumbering' : 'Awake';
function readStars() {
  try {
    const ids = JSON.parse(localStorage.getItem(STAR_KEY) || '[]');
    if (Array.isArray(ids)) return new Set<string>(ids.filter((id) => typeof id === 'string'));
  } catch { /* Private browsing may have no storage. */ }
  return new Set<string>();
}

export function atlas(ctx: Ctx): Screen {
  const canvas = h('canvas');
  // "look at the world": the panels tuck away; once the eye has flown to an isle, a way back to the whole sky
  const world = worldView('atlas', { home: () => scene?.get()?.home(), homeLabel: 'Whole sky' });
  // Keep navigation and retry available until there is a sky to show.
  // Don't overwrite the saved camera preference during an outage.
  const panorama = world.on;
  world.set(false, false);
  world.el.hidden = true;
  const bar = topbar('/atlas', ctx.oath, { meters: true, world: world.el });
  const search = h('input', { id: 'warden-search', type: 'search', placeholder: 'A warden’s name', autocomplete: 'off' }) as HTMLInputElement;
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Covens' });
  let stars = readStars(), starredOnly = false;
  const total = h('span');
  const starred = h('button', { type: 'button', class: 'atlas-stars', 'aria-pressed': 'false', title: 'Show only wardens starred in this browser', onclick: () => {
    starredOnly = !starredOnly;
    filterSky();
  } }, icon(STAR, 16), 'Starred ', total);
  function toggleStar(id: string) {
    if (stars.has(id)) stars.delete(id); else stars.add(id);
    try { localStorage.setItem(STAR_KEY, JSON.stringify([...stars])); }
    catch { toast('This browser can only keep your stars until you leave the Atlas.', 'warn'); }
    paint();
  }
  function syncStars(e: StorageEvent) {
    if (e.key === STAR_KEY || e.key === null) { stars = readStars(); paint(); }
  }
  window.addEventListener('storage', syncStars);
  const list = h('ul', { class: 'list scroll-y', 'data-tut': 'atlas' });
  const foot = h('span');
  const surveyed = h('span');
  const resume = h('button', { type: 'button', class: 'linkish', onclick: () => {
    const box = list.getBoundingClientRect();
    const visible = [...list.querySelectorAll<HTMLElement>('.item')].filter(b => {
      const r = b.getBoundingClientRect();
      return r.bottom > box.top && r.top < box.bottom;
    });
    if (visible.length) survey.prioritize(visible.map(b => b.dataset.key!));
    survey.more();
  } });
  const progress = h('span', { class: 'atlas-survey', hidden: true }, surveyed, resume);
  const footer = h('p', { class: 'faint', style: { margin: '0', fontSize: '12px' } }, foot, progress);
  const ask = h('button', { type:'button', class:'btn gold', onclick:()=>again() }, 'Try again') as HTMLButtonElement;
  const outage = h('div', {class:'atlas-outage glass', hidden:true},
    h('h2',{class:'display'},'The sky is out of sight'),
    h('p', { role:'status' },'The ledger is not answering. The Atlas will open when it returns.'),
    h('div',{class:'row'},ask,h('a',{href:'/hold',class:'btn'},'Go to your Hold')));
  const card = h('div', { class: 'atlas-card scroll-y' });
  const tip = cursorTip(canvas);
  const legend = h('footer', { class: 'glass row', style: { alignSelf: 'center', justifyContent: 'center', gap: '16px', padding: '10px 18px', borderRadius: '999px', fontSize: '13px' } });
  const el = h('div', { class: 'screen sky-atlas' }, h('div', { class: 'stage' }, canvas),
    h('div', { class: 'hud' }, bar.el,
      outage,
      h('div', { class: 'isle-window', 'aria-hidden': 'true' }),
      h('div', { class: 'cols through' },
        h('aside', { class: 'glass panel col-l', 'aria-label': 'Wardens' },
          h('div', { class: 'field', style: { marginTop: 0 } }, h('div', { class: 'row between' }, h('label', { for: 'warden-search' }, 'Find a warden'), starred), search), chips, list, footer),
        card),
      legend));

  let all: Warden[] = [];
  let covens: string[] = [];
  let meta = new Map<string, GuildEntry>();
  let coven: string | null = null;
  let richOnly = false;
  let matches: number[] | null = null;
  let sight = new Map<string, Sight>();
  let sightOk = false, readingStores = false;
  let failed = false;
  let again = () => {};
  const oreOf = (w: Warden) => sightOk ? sight.get(w.id)?.ore ?? 0 : 0;
  const sleptFor = (w: Warden) => { const l = sight.get(w.id)?.lastAction ?? 0; return sightOk && l && live.height ? live.height - l : 0; };
  let sel = -1, focusUnit: string | null = null, expanded = false;
  let voyage: { player: string; to: string; stage: 'calling' | 'flying' | 'accepted' } | null = null;
  let voyageTimer = 0;
  let scene: ReturnType<typeof mountScene<AtlasController>> | null = null;
  const positions = new Map<string, number>(), changedIsles = new Set<string>();
  let lit: HTMLElement | null=null;
  function indicate(i: number | null) {
    lit?.classList.remove('atlas-lit');
    lit=i==null ? null : list.querySelector<HTMLElement>(`[data-isle="${i}"]`);
    lit?.classList.add('atlas-lit');
    scene?.get()?.indicate(i);
  }
  function indicateRow(e: Event) {
    if (e instanceof PointerEvent && e.pointerType==='touch') return;
    const item=(e.target as HTMLElement).closest<HTMLElement>('[data-isle]');
    if (item) indicate(Number(item.dataset.isle));
  }
  list.addEventListener('focusin',indicateRow);
  list.addEventListener('focusout',()=>indicate(null));
  list.addEventListener('pointerover',indicateRow);
  // A touch generates pointerleave before its click. Let the selection
  // consume prepared figures. A swipe sends pointercancel instead.
  list.addEventListener('pointerleave',e=>{ if (e.pointerType!=='touch') indicate(null); });
  list.addEventListener('pointerdown', e => {
    const row=(e.target as HTMLElement).closest<HTMLElement>('[data-isle]');
    if (row && e.pointerType==='touch') scene?.get()?.indicate(Number(row.dataset.isle),true);
  });
  list.addEventListener('pointercancel',()=>indicate(null));
  let flush = 0, rosterChanged = false;
  const survey = new AtlasSurvey((id, _chart, moved) => {
    rosterChanged ||= moved;
    changedIsles.add(id);
    refreshIsles();
  }, refreshIsles);
  function refreshIsles() {
    if (flush) return;
    flush = requestAnimationFrame(() => {
      flush = 0;
      if (rosterChanged) {
        rosterChanged = false;
        // Retain stable map indices while a spent isle is replaced. An
        // empty planet id is a departure, never a dispatch destination.
        if (sel >= 0 && !all[sel]?.planetId) pick(null);
        else paint();
      }
      for (const owner of changedIsles) {
        const i = positions.get(owner), data = survey.record(owner);
        if (i == null || !data) continue;
        scene?.get()?.setUnits(i, data.units, all[i].planetId);
        if (i === sel) {
          keepFocus(card, () => paintChart(all[i], data));
          if (!scene?.get()) framer.soon();
        }
      }
      changedIsles.clear();
      const { charted, total, busy, limited } = survey.summary();
      progress.hidden = charted === total;
      if (!progress.hidden) {
        surveyed.textContent = (busy ? 'Scrying… ' : '') + charted + ' of ' + total + ' charted';
        resume.hidden = busy;
        if (!busy) resume.textContent = limited ? 'Scry more' : 'Scry again';
      }
    });
  }
  /** Keep the chosen isle in the open sky between the list and its card (on a phone, in the window above them). */
  function reframe() {
    const ctl = scene?.get();
    if (!canvas.isConnected) return;
    const wardensBox = el.querySelector('[aria-label="Wardens"]');
    const g = openSky(canvas, {
      window: el.querySelector('.isle-window'),
      tops: [bar.el], bottoms: [legend, document.querySelector('.path.min')],
      sides: matchMedia(PHONE_SIDEWAYS).matches ? [wardensBox, card, legend] : [wardensBox, card],
    });
    if (ctl && g) ctl.frame(g.dx, g.dy, undefined, g.w, g.h);
    else if (!ctl) {
      const w=all[sel], units=w && survey.record(w.id)?.units;
      const subject=focusUnit ? units?.find(u=>u.id===focusUnit) : units?.find(u=>u.type===1) ?? units?.[0];
      paintedSky(canvas,g,subject?.type);
    }
  }
  const framer = keepFramed(reframe, bar.el);
  const offWorld = world.onChange(() => framer.soon());

  const name = (id: string) => covenName(id, meta.get(id)?.meta?.name);

  /** The warden being scouted: read from the ledger while their isle is chosen, so the card can say how their hold stands. */
  let scouted: string | null = null;
  function scout(id: string | null) {
    if (id === scouted) return;
    const previous = scouted;
    scouted = id;
    if (previous) empire.unwatch(previous);
    if (id) empire.watch(id);
  }
  // GRASS keeps the sight current while the Atlas is open: a warden digs, brews or is plundered and their isle glows or dims
  function showStores(map: Map<string,Sight>, ready: boolean) {
    if (left) return;
    sight=map; sightOk=ready;
    if (!scene) return;
    paint(); scene.get()?.glowRich(all.map(w=>oreOf(w)));
  }
  const offSight = onSight(showStores);
  async function readStores() {
    if (readingStores || sightOk || left) return;
    readingStores = true;
    if (scene) paint();
    try {
      const map = await omenSight();
      if (!sightOk) showStores(map, true); // a warm cache has no change event
    } catch { /* The retry stays available. */ }
    finally {
      readingStores = false;
      if (!left && !sightOk) paint();
    }
  }
  const offScout = empire.onChange(() => {
    const me = empire.commander;
    for (const p of empire.players.values()) survey.confirm(p, p === me);
    if (scouted && sel >= 0 && all[sel]?.id === scouted) {
      paint();
    }
  });

  const andList = (xs: string[]) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs[0] || '');
  /** How their hold stands before you ride: their Wyrm, its guards, who rides at home, and which of yours can reach it. */
  function scoutBlock(pid: string) {
    const f = empire.players.get(pid), me = empire.commander;
    if (!f && empire.watchFailed(pid)) return h('div', { class:'scout', role:'group', 'aria-label':'Scouting' },
      h('p', { class:'scout-k' }, 'Scouting'),
      h('p', { role:'status' }, 'Their ward and guards are out of sight.'),
      h('button', { type:'button', class:'btn small', onclick:()=>void empire.refresh(pid) }, 'Scry again'));
    if (!f) return h('div', { class: 'scout', 'aria-busy': 'true' },
      h('p', { class: 'scout-k' }, 'Scouting'),
      h('p', { class: 'scout-verdict', role: 'status' }, 'Scrying their hold…'),
      h('p', { class: 'faint' }, 'Their ward and guards are still unknown.'));
    const chart = chartForPlayer(f, false);
    const w = wyrmOf(f), home = f.fleet?.status !== 'away';
    const guards = w ? guardsOf(w, f) : [];
    if (!chart.complete || !warbandKnown(f)) return h('div', { class: 'scout' }, h('p', { class: 'faint' },
      'The mists obscure their defences. Scry again before riding out. ',
      survey.record(pid)?.complete ? h('button', { type:'button', class:'linkish', onclick: () => void empire.refresh(pid) }, 'Scry again') : null));
    if (w?.hidden || guards.some(g => g.hidden)) return h('div', { class: 'scout' }, h('p', { class: 'faint' }, 'A veil conceals their defences.'));
    const riders = chart.units?.filter(u => !u.building && u.realm && u.type !== 1).length || 0;
    const spire = chart.units?.some(u => u.type === 19 && !u.offline && !u.building);
    const state = !w || w.destroyed ? 'fallen' : !home ? 'abroad' : !w.built ? 'summoning' : !w.online ? 'slumbering' : 'home';
    const verdict = state === 'fallen' ? 'No Elder Wyrm guards their isle. Their ward is open.'
      : state === 'abroad' ? 'Their warband is abroad with their Wyrm. The ward is open.' + (spire ? ' Their Thunder Spire can still answer a strike against a hallow.' : '')
      : state === 'summoning' ? 'Their Elder Wyrm is being summoned. The ward is open until it wakes.'
      : state === 'slumbering' ? 'Their Elder Wyrm slumbers: their ward is open while it sleeps.'
      : guards.length ? `To win: fell their ${andList(guards.map((g) => beastName(g.typeId)))}, then their Elder Wyrm.`
      : 'To win: fell their Elder Wyrm. Nothing guards it.';
    // which of our beasts could strike their Wyrm where it hangs
    const mine = me ? [...me.structs.values()].filter((s) => alive(s) && s.online && s.type!.category === 'fleet') : [];
    const reachers = w && alive(w) && home ? mine.filter((a) => reach(a, w).weapon) : [];
    const soar = w && alive(w) && home && !reachers.length ? mine.find((a) => reach(a, w).soar) : undefined;
    return h('div', { class: 'scout', role: 'group', 'aria-label': 'Scouting' },
      h('p', { class: 'scout-k' }, 'Scouting'),
      w && alive(w) ? h('p', { class: 'scout-row' }, h('span', null, 'Their Elder Wyrm'), h('span', { class: 'hearts', role: 'img', 'aria-label': `vigor ${w.health} of ${w.type!.maxHealth}` }, hearts(w.health, w.type!.maxHealth)), h('span', { class: 'faint' }, state === 'home' ? `at home, in ${inRealm(w.ambit)}` : state)) : null,
      guards.length ? h('p', { class: 'scout-row' }, h('span', null, 'Guarded by'), h('span', { style: { color: '#ddd0ff' } }, guards.map((g) => beastName(g.typeId)).join(', '))) : null,
      home ? h('p', { class: 'scout-row' }, h('span', null, 'In sight'), h('span', null, `${riders || 'no'} ${riders === 1 ? 'beast' : 'beasts'}${state === 'fallen' ? '' : ' besides the Wyrm'}`)) : null,
      h('p', { class: 'scout-verdict' }, verdict),
      me && warbandKnown(me) && w && alive(w) && home ? h('p', { class: 'scout-reach' }, reachers.length ? `Your ${andList(reachers.map((a) => beastName(a.typeId)))} can reach their Wyrm.` : soar ? `Your Elder Wyrm can soar to reach theirs in ${inRealm(w.ambit)}.` : `None of your beasts can reach their Wyrm in ${inRealm(w.ambit)}.`) : null,
    );
  }

  function pick(i: number | null) {
    tip.show(null);
    focusUnit = null;
    expanded = false;
    sel = i ?? -1; scene?.get()?.select(i); paint();
    if (i != null && matchMedia(PHONE_UPRIGHT).matches) window.scrollTo({ top: 0 });
    reframe();
    // Bring the card into view, keeping the scene visible above it on phones.
    if (i != null) requestAnimationFrame(() => {
      if (matchMedia(PHONE_UPRIGHT).matches) return;
      const r = card.getBoundingClientRect();
      if (r.top < 0 || r.top > innerHeight - 120) card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
  }

  // the panels rebuild as the ledger moves (the scouted warden is read again and again):
  // each section repaints only when what it says has changed, and keyboard focus survives it
  const sigs: Record<string, string> = {};
  /** One section repaints only when what it says has changed. */
  const changed = (k: string, sig: string) => { if (sigs[k] === sig) return false; sigs[k] = sig; return true; };
  /** Which wardens' "Ledger marks" were left open, so a rebuilt card keeps them open. */
  const marksOpen = new Set<string>();
  let facts: HTMLElement | null = null, scoutBox: HTMLElement | null = null, cardFor: string | null = null;
  const chartBox = h('div', { class: 'atlas-chart' });

  function inspect(id: string | null) {
    const w = all[sel];
    if (!w) return;
    const data = survey.record(w.id);
    focusUnit = id;
    if (focusUnit) expanded = true;
    scene?.get()?.inspectUnit(focusUnit);
    if (!scene?.get()) framer.soon();
    keepFocus(chartBox, () => paintChart(w, data));
    if (matchMedia(PHONE_UPRIGHT).matches) window.scrollTo({ top: 0 });
  }

  /** Keep the roster in step with the miniature. It is informational only.
   * Choosing a portrait turns the camera and never queues a rite. */
  function paintChart(w: Warden, data: Chart | undefined) {
    const units = data?.units || [];
    if (focusUnit && !units.some(u => u.id === focusUnit)) {
      tip.show(null);
      focusUnit = null;
      scene?.get()?.inspectUnit(null);
    }
    if (!changed('chart', JSON.stringify([w.id, data, expanded, focusUnit]))) return;
    if (!data) { chartBox.replaceChildren(h('span', { class: 'atlas-mist' }, 'Scrying the isle…')); return; }
    const n = units.filter(u => u.plot != null).length, b = units.length - n;
    const count = [n && n + (n === 1 ? ' hallow' : ' hallows'), b && b + (b === 1 ? ' beast' : ' beasts')].filter(Boolean).join(' · ');
    const rail = h('div', { class: 'atlas-pieces', id: 'atlas-pieces', hidden: !expanded });
    const show = h('button', { class: 'atlas-expand', type: 'button', 'data-key': 'expand', 'aria-expanded': String(expanded), 'aria-controls': rail.id, onclick: () => {
      expanded = !expanded;
      if (!expanded && focusUnit) inspect(null);
      else keepFocus(chartBox, () => paintChart(w, data));
    } }, icon('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0', 17), count,
    icon('M6 9l6 6 6-6', 16));
    const prior = chartBox.querySelector('.atlas-strip')?.scrollLeft ?? 0;
    const current = units.findIndex(u => u.id === focusUnit);
    if (expanded && units.length) {
      const numbers = new Map<number, number>();
      // One tab stop even when the island has thirty figures. The arrow
      // keys tour the same ordered roster as the previous and next buttons.
      const step = (index: number, focus: boolean) => {
        inspect(units[(index+units.length)%units.length].id);
        if (focus) chartBox.querySelector<HTMLElement>('.atlas-piece[aria-pressed=true]')?.focus({preventScroll:true});
      };
      const strip = h('div', { class: 'atlas-strip', role: 'toolbar', 'aria-label': 'Inspect the isle' });
      let caption = 'Choose a portrait to look closer.';
      for (const [i,u] of units.entries()) {
        const num = (numbers.get(u.type) || 0) + 1;
        numbers.set(u.type, num);
        const label = beastName(u.type) + (num > 1 ? ' ' + num : '') + ' · ' + state(u);
        if (i===current) caption=label;
        strip.append(h('button', { type: 'button', class: 'atlas-piece', 'data-key': 'view:' + u.id, 'aria-pressed': String(u.id === focusUnit),
          tabindex:i===Math.max(0,current) ? 0 : -1,
          onkeydown: (e: KeyboardEvent) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const next = e.key==='ArrowRight' ? i+1 : e.key==='ArrowLeft' ? i-1 : e.key==='Home' ? 0 : e.key==='End' ? units.length-1 : null;
            if (next===null) return;
            e.preventDefault();
            step(next,true);
          },
          title: label, 'aria-label': label, onclick: () => inspect(focusUnit === u.id ? null : u.id) }, portrait(u.type, 36)));
      }
      const turn = (delta: -1 | 1) => h('button', {type:'button', class:'atlas-step',
        'aria-label': delta===1 ? 'Next figure' : 'Previous figure',
        onclick: () => step(current<0 ? (delta===1 ? 0 : -1) : current+delta,false)},
        icon(delta===1 ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6',18));
      rail.append(units.length>5 ? h('div',{class:'atlas-cycle'},turn(-1),strip,turn(1)) : strip,
        h('div', { class: 'atlas-caption' },
          h('span', { 'aria-live': 'polite' }, caption),
          current>=0 ? h('button', { type: 'button', class: 'linkish', onclick: () => {
            inspect(null);
            chartBox.querySelector<HTMLElement>('.atlas-expand')?.focus({preventScroll:true});
          } }, 'Whole isle') : null));
    }
    chartBox.replaceChildren();
    if (units.length) chartBox.append(show, rail);
    else if (data.complete) chartBox.append(h('span', { class: 'atlas-mist' }, 'No hallows or beasts in sight.'));
    if (!data.complete) chartBox.append(h('span', { class: 'atlas-mist' }, units.length ? 'Some signs are unreadable. ' : 'The isle is shrouded. ',
      h('button', { type: 'button', class: 'linkish', onclick: () => {
        survey.retry(w.id);
        void empire.refresh(w.id);
      } }, 'Scry again')));
    const strip = rail.querySelector('.atlas-strip');
    if (strip) {
      strip.scrollLeft = prior;
      const chosen = strip.querySelector<HTMLElement>('[aria-pressed=true]');
      if (chosen) {
        const r = chosen.getBoundingClientRect(), box = strip.getBoundingClientRect();
        if (r.left < box.left || r.right > box.right) strip.scrollLeft += (r.left + r.right - box.left - box.right) / 2;
      }
    }
  }

  function filterSky() {
    if (sel>=0) pick(null);
    else paint();
    // A tapped chip is often at the bottom of the visible map after
    // scrolling. Keep the search field still while the keyboard is open.
    if (document.activeElement!==search && matchMedia(PHONE_UPRIGHT).matches)
      window.scrollTo({ top:0 });
  }
  function chooseCoven(c: string) {
    coven = coven === c ? null : c;
    filterSky();
  }
  function paint() { keepFocus(el, paintNow); framer.soon(); }
  function paintNow() {
    el.classList.toggle('has-isle', sel >= 0);
    const q = search.value.trim().toLowerCase();
    const meId = empire.commander?.playerId;
    const marked = (w: Warden) => w.id !== meId && stars.has(w.id);
    const present = all.filter(w => w.planetId);
    const nStars = present.filter(marked).length;
    starred.setAttribute('aria-pressed', String(starredOnly));
    if (total.textContent !== String(nStars)) total.textContent = String(nStars);
    const rich = present.filter((w) => oreOf(w) > 0 && w.id !== meId).length;
    if (changed('chips', JSON.stringify([richOnly, coven, rich, sightOk, !sightOk && readingStores, covens.map((c) => [c, name(c)])]))) {
      clear(chips);
      chips.append(h('button', { type: 'button', class: 'chip' + (richOnly ? ' on' : ''), 'aria-pressed': String(richOnly),
        'data-tut': 'rich', 'data-key': 'rich', disabled: !sightOk && readingStores, onclick: () => {
          if (!sightOk) { void readStores(); return; }
          richOnly = !richOnly;
          if (richOnly) markPath('atlas');
          filterSky();
        } },
        h('span', { class: 'gem', style: { background: 'var(--root)', width: '8px', height: '8px' } }),
        sightOk ? 'Unbrewed wildroot' : readingStores ? 'Scrying wildroot…' : 'Scry wildroot again',
        sightOk ? h('span', { class: 'n' }, String(rich)) : null));
      for (const c of covens) chips.append(h('button', { type: 'button', class: 'chip' + (coven === c ? ' on' : ''), 'aria-pressed': String(coven === c), 'data-key': 'coven:' + c, onclick: () => chooseCoven(c) },
        h('span', { class: 'gem', style: { background: covenColor(c), width: '8px', height: '8px' } }), name(c)));
    }
    const shown = all.map((w, i) => ({ w, i })).filter(({ w }) => w.planetId && (!starredOnly || marked(w)) && (!coven || w.guildId === coven) && (!richOnly || (oreOf(w) > 0 && w.id !== meId)) && (!q || wardenName(w).toLowerCase().includes(q) || w.id.includes(q) || w.planetId.includes(q)));
    if (richOnly) shown.sort((a, b) => oreOf(b.w) - oreOf(a.w));
    // your own hold always leads the list, so home is never lost among hundreds
    else { const k = shown.findIndex(({ w }) => w.id === meId); if (k > 0) shown.unshift(...shown.splice(k, 1)); }
    const indices = starredOnly || richOnly || coven || q || present.length !== all.length ? shown.map(s=>s.i) : null;
    if (changed('region',JSON.stringify(indices))) {
      matches=indices;
      scene?.get()?.filter(matches);
    }
    if (changed('list', JSON.stringify([meId, !!scene, !!present.length, starredOnly, nStars, richOnly && !sightOk, shown.map(({ w, i }) => [i, w.id, w.name, marked(w), oreOf(w), sleptFor(w) > bellsIn(3600)])]))) {
      survey.prioritize(shown.map(({ w }) => w.id));
      indicate(null);
      clear(list);
      if (scene && !present.length) list.append(h('li', { class: 'atlas-empty' }, 'No wardens in the recent sky have claimed an isle yet.'));
      else if (!shown.length && present.length) list.append(h('li', { class: 'atlas-empty' },
        richOnly && !sightOk ? 'Stores unknown. Scry wildroot again to see your matches.' :
          starredOnly && !nStars ? 'Choose a warden in the recent sky and press Star to keep them in this browser.' : 'No wardens match these filters.',
        h('button', { type: 'button', class: 'btn small', onclick: () => { search.value = ''; starredOnly = richOnly = false; coven = null; filterSky(); search.focus(); } }, 'Show all wardens')));
      for (const { w, i } of shown) {
        const you = w.id === meId;
        list.append(h('li', null, h('button', { type: 'button', class: 'item', 'data-key': w.id, 'data-isle':i, style: { minHeight: '46px' }, onclick: () => pick(i) },
          h('span', { class: 'l' }, marked(w) ? h('span', { class: 'atlas-mark', role: 'img', 'aria-label': 'Starred' }, icon(STAR, 16)) : h('span', { class: 'gem', style: { background: you ? '#fff1c4' : covenColor(w.guildId), boxShadow: `0 0 8px ${covenColor(w.guildId)}` } }), h('span', { class: 'nm', style: { fontSize: '15px' } }, you ? 'Your Hold' : wardenName(w))),
          oreOf(w) > 0 && !you ? h('span', { style: { fontSize: '12.5px', color: 'var(--root)' } }, `${oreOf(w)} wildroot`)
            : you ? ''
              : sleptFor(w) > bellsIn(3600) ? h('span', { class: 'faint', style: { fontSize: '12.5px' }, title: 'Not stirred for a long while: unlikely to defend' }, 'asleep') : ''),
        ));
      }
    }
    // the chosen one is lit in place: choosing does not rebuild hundreds of rows
    const w = all[sel];
    for (const b of list.querySelectorAll<HTMLElement>('.item')) {
      const chosen = !!w && b.dataset.key === w.id;
      if (chosen !== b.classList.contains('on')) {
        b.classList.toggle('on', chosen);
        if (chosen) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
    }
    // the sky could not be read: say so plainly (and keep saying it), with a way to ask again
    const count = scene ? `${shown.length} of ${present.length} wardens · newest on the ledger` : 'Reading the ledger…';
    if (changed('foot', count)) foot.textContent = count;
    scout(w && w.id !== meId ? w.id : null);
    paintCard(w, meId);
    if (changed('legend', JSON.stringify([coven,covens.map((c) => [c, name(c)])]))) {
      clear(legend);
      for (const c of covens) legend.append(h('button', { type:'button', class: 'row atlas-region', 'aria-pressed': String(coven === c), 'data-key':'region:'+c, onclick: () => chooseCoven(c) },
        h('span', { class: 'gem', style: { background: covenColor(c) } }), name(c)));
    }
  }

  /** The chosen isle's card. Built once per warden; only its facts and the scouting change as the ledger moves. */
  function paintCard(w: Warden | undefined, meId: string | undefined) {
    const you = !!w && w.id === meId;
    const own = empire.commander;
    const needsIsle = !!own && !own.restored && !own.planetId;
    const full = w && !you && skyFull(empire.players.get(w.id)?.planet, empire.commander);
    const trip = w && voyage?.player === meId && voyage?.to === w.planetId ? voyage.stage : null;
    const here = w && !you && empire.commander?.fleet?.locationId === w.planetId;
    const travel = trip === 'calling' || trip === 'flying' ? trip : here ? 'here' : trip;
    if (here && trip === 'accepted') voyage = null; // the refreshed fleet is authoritative
    if (changed('card', JSON.stringify(w ? [w.id, w.name, w.planetId, w.fleetId, you, name(w.guildId), oreOf(w), sightOk, full, stars.has(w.id), travel, needsIsle] : null))) {
      clear(card); facts = scoutBox = null; delete sigs.facts; delete sigs.scout;
      if (w) {
        // it rises when a warden is chosen, not every time it is built again
        const fresh = w.id !== cardFor;
        if (fresh) card.scrollTop = 0;
        facts = h('div');
        scoutBox = you ? null : h('div');
        card.append(h('section', { class: 'glass panel' + (fresh ? ' rise' : ''), 'aria-label': 'Chosen isle' },
          h('div', { class: 'atlas-heading' },
            h('p', { class: 'eyebrow row', style: { color: covenColor(w.guildId), gap: '8px' } }, h('span', { class: 'gem', style: { background: covenColor(w.guildId), width: '8px', height: '8px' } }), name(w.guildId)),
            you ? null : h('button', { type: 'button', class: 'atlas-star', 'data-key': 'star:' + w.id, 'aria-label': 'Star ' + wardenName(w), 'aria-pressed': String(stars.has(w.id)), title: 'Keep this warden in the Atlas on this browser', onclick: () => toggleStar(w.id) },
              icon(STAR, 17), stars.has(w.id) ? 'Starred' : 'Star'),
            h('h1', { class: 'display' }, you ? 'Your Hold' : wardenName(w))),
          travel ? h('div', {class:'atlas-voyage', role:'status'},
            h('span', null, icon(ICON.arrow,17), travel === 'calling' ? 'Calling your warband…'
              : travel === 'flying' ? 'Your warband is riding' : travel === 'here' ? 'Your warband is here' : 'Ride confirmed'),
            h('a', {href: `/skirmish/${w.id}`, 'data-tut': 'ride'}, 'Continue to Skirmish', icon(ICON.arrow,16))) : null,
          chartBox, facts,
          // One road to a raid: the Skirmish walks it step by step (ride out, strike, plunder).
          you ? h('a', { class: 'btn gold block atlas-route', href: '/hold' }, 'Go to your Hold')
            // a full sky cannot be ridden into: the road stays open to look, but it is not the bright call to war
            : needsIsle ? h('a', { class:'btn gold block atlas-route', href:'/hold' }, 'Find your first isle')
            : travel ? null : full
              ? h('a', { class: 'btn block atlas-route', href: `/skirmish/${w.id}`, 'data-tut': 'ride', style: { fontSize: '16px' } }, 'Look at their hold', icon(ICON.arrow, 18))
              : h('a', { class: 'btn ember block atlas-route', href: `/skirmish/${w.id}`, 'data-tut': 'ride', style: { fontSize: '17px' } }, 'Raid this hold', icon(ICON.arrow, 18)),
          full ? h('p', { class: 'atlas-occupied', role:'status' }, full) : null,
          // a raid on an empty hold only breaks things: say so before the ride
          !you && sightOk && oreOf(w) === 0 ? h('p', { class: 'faint', style: { margin: '6px 0 0', fontSize: '13px' } }, 'Nothing unbrewed to plunder there right now. Amber isles hold a prize.') : '',
          scoutBox,
          you ? '' : h('div', { class: 'row', style: { marginTop: '8px', gap: '8px' } },
            h('a', { class: 'btn small', href: `/hold/${w.id}`, style: { flex: '1' } }, 'Scry their isle'),
            full || travel || needsIsle ? null : h('button', { type: 'button', class: 'btn small', 'data-key': 'ride-only', style: { flex: '1' }, onclick: () => rideOut(w) }, 'Send warband…')),
          h('div',{class:'row',style:{flexWrap:'wrap',margin:'8px 0'}},
            relayEnabled && !you ? h('a',{href:'/rookery/'+w.id, class:'btn small','data-key':'letter'},'Write a letter') : null,
            relayEnabled && w.planetId ? h('a',{href:'/rookery/'+w.planetId, class:'btn small','data-key':'whispers'},'Isle Whispers') : null,
            w.guildId ? h('a',{href:'/coven/'+w.id, class:'btn small ghost','data-key':'watch'},'Lantern Watch') : null),
          h('details', { class: 'more', open: marksOpen.has(w.id), ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open) marksOpen.add(w.id); else marksOpen.delete(w.id); } }, h('summary', { 'data-key': 'marks' }, 'Ledger marks'),
            h('dl', { class: 'facts' },
              h('div', null, h('dt', null, 'Warden'), h('dd', { class: 'mono' }, w.id)),
              h('div', null, h('dt', null, 'Isle'), h('dd', { class: 'mono' }, w.planetId)),
              h('div', null, h('dt', null, 'Coven'), h('dd', { class: 'mono' }, w.guildId || '—')),
              h('div', null, h('dt', null, 'Warband'), h('dd', { class: 'mono' }, w.fleetId || '—')))),
          h('button', { type: 'button', class: 'btn ghost block', style: { marginTop: '10px' }, onclick: () => pick(null) }, 'Back to the whole sky')));
      }
      cardFor = w?.id ?? null;
    }
    if (!w) return;
    paintChart(w, survey.record(w.id));
    // how long they have slept moves with every bell: only those words change, not the card
    const stirred = you ? '' : sleptFor(w) ? (sleptFor(w) > longAsleep() ? 'Long asleep' : `${bellsAsTime(sleptFor(w))} ago`) : '—';
    if (facts && changed('facts', JSON.stringify([stirred, !sightOk && readingStores]))) facts.replaceChildren(h('dl', { class: 'facts' },
      you ? null : h('div', null, h('dt', null, 'Last stirred'), h('dd', null, stirred)),
      h('div', { style: { gridColumn: you ? 'span 2' : 'auto' } },
        h('dt', null, you ? 'Unbrewed wildroot (raiders could take it)' : 'Wildroot to plunder'),
        h('dd', { style: { color: oreOf(w) > 0 ? 'var(--root)' : undefined } },
          !sightOk ? 'Stores unknown' : oreOf(w) > 0 ? `${oreOf(w)} ${oreOf(w) === 1 ? 'sheaf' : 'sheaves'}` : 'none — nothing to take',
          !sightOk && !readingStores ? h('button', {
            type:'button', class:'linkish', 'aria-label':'Scry wildroot again',
            style: {display:'block', minHeight:'44px'}, onclick:()=>void readStores(),
          }, 'Scry again') : null))));
    // the scouting is read again on every ledger change; it holds no controls, so its words are its signature
    if (scoutBox) { const sb = scoutBlock(w.id); if (changed('scout', sb.outerHTML)) scoutBox.replaceChildren(sb); }
  }

  let riding = false;
  async function rideOut(w: Warden) {
    if (riding) return;
    const p = empire.commander;
    if (!p) { toast('Swear the oath to lead a warband.', 'warn', 5000, { label: 'Oath', run: ctx.oath }); return; }
    if (!wallet.unlocked) { toast('Your soulstone is sealed.', 'warn', 5000, { label: 'Unseal', run: ctx.oath }); return; }
    const from = p.fleet?.locationId || p.planetId;
    const destination = w.planetId, target = w.id, warden = p.playerId, fleet = p.fleetId;
    const check = () => {
      const me = empire.commander, foe = empire.players.get(target);
      if (!me || me.playerId !== warden || me.fleetId !== fleet || !wallet.unlocked ||
          (me.fleet?.locationId || me.planetId) !== from || all[sel]?.id !== target ||
          all[sel]?.planetId !== destination || (foe && foe.planetId !== destination))
        return 'The sky has changed. Choose your destination again.';
      if (!me.planetId) return 'Choose Seek Isle in your Hold before you ride out.';
      if (from === destination) return 'Your warband is already there.';
      if (!foe?.planet || foe.planet.Planet.id !== destination || foe.planet.Planet.owner !== target ||
          !warbandKnown(foe) || !warbandKnown(me)) {
        void empire.refresh(target);
        void empire.refresh(warden);
        return 'Still scrying the warbands. Check their defences before you ride.';
      }
      if (pendingRide(warden))
        return 'Your warband is already on the move.';
      const wyrm = wyrmOf(me);
      if (!wyrm || !alive(wyrm)) return 'Hatch an Elder Wyrm at your Hold before you ride.';
      if (!wyrm.online) return 'Wake your Elder Wyrm at your Hold before you ride.';
      return skyFull(foe?.planet, me);
    };
    const blocked = check();
    if (blocked) { toast(blocked, 'warn', 7000); return; }
    const wyrm = wyrmOf(p)!;
    const store = p.ore ? ` Raiders could take your ${p.ore === 1 ? 'last sheaf' : p.ore + ' sheaves'} of wildroot.` : '';
    const abroad = from !== p.planetId;
    riding = true;
    try {
      const ok = await confirmBox(`Ride to ${wardenName(w)}’s isle?`, [
        `Your Elder Wyrm leads the whole warband with ${wyrm.health} ${wyrm.health === 1 ? 'heart' : 'hearts'}. Their beasts may strike first. Wounds never mend.`,
        (abroad ? 'Your Hold will remain unguarded.' : 'Your Hold will be unguarded until you ride home.') + store,
        (!sightOk ? 'Their stores are unknown. ' : !oreOf(w) ? 'No wildroot is in sight. ' : '') + 'You choose when to strike or plunder in Skirmish.',
      ], 'Send warband', 'enemy', { stay: 'Stay here', safeFirst: true });
      if (!ok || left) return;
      // The player, destination and fleet can change while the dialog is open.
      const changed = check();
      if (changed) { toast(changed, 'warn', 7000); return; }
      const job = act.fleetMove(empire.commander!, destination, 'atlas');
      window.clearTimeout(voyageTimer);
      voyage = { player: warden, to: destination, stage: 'calling' };
      paint();
      if (matchMedia(PHONE_UPRIGHT).matches) window.scrollTo({ top: 0 });
      card.querySelector<HTMLAnchorElement>('.atlas-voyage a')?.focus({preventScroll:true});
      // The common herald handles refused rides. A queued or refused move
      // should never leave an animated Wyrm on a rival's island.
      const landed = await txq.waitFor(job.id).catch(() => null);
      if (!landed || left || empire.commander?.playerId !== warden) return;
      if (all[sel]?.id === target && all[sel].planetId === destination) {
        voyage.stage = 'flying';
        paint();
        if (focusUnit) inspect(null);
        await scene?.get()?.ride(sel, from);
      } else toast(`Your warband reached ${wardenName(w)}’s isle.`, 'player', 5000);
      if (left) return;
      // Give the fleet read time to catch up to the confirmed transaction.
      // Never keep reporting an old move once that read arrives.
      voyage.stage = 'accepted';
      voyageTimer = window.setTimeout(() => { voyage = null; if (!left) paint(); }, 12000);
    } catch (e) { toast(retellError((e as Error).message), 'enemy'); }
    finally {
      riding = false;
      if (voyage?.stage === 'calling') voyage = null;
      if (!left) paint();
    }
  }

  search.addEventListener('input', filterSky);
  // A momentary interruption gets two quiet retries. Then wait for the warden.
  let left = false, retry = 0, attempts = 0, gen = 0;
  async function recent() {
    const ws = (await wardens()).map(w => ({ ...w }));
    // A bookmarked road can lead to an older warden outside the recent page.
    const id = ctx.param;
    if (id && /^1-\d+$/.test(id) && !ws.some(w => w.id === id)) {
      const p = await lcd.player(id).then(r => r.Player, () => null);
      if (p?.id === id && p.planetId) ws.push({ id, name: p.name || '', planetId: p.planetId, guildId: p.guildId, fleetId: p.fleetId, address: p.primaryAddress });
    }
    return ws;
  }
  // The roster is enough to stand up the sky. Slow coven directories and
  // store readings can fill in their own labels without rebuilding it.
  const offGuilds = onGuilds(gs => {
    const before = covens.map(name);
    meta = new Map(gs.map(g => [g.id, g]));
    if (scene && !left && covens.some((c,i) => name(c) !== before[i])) paint();
  });
  const read = () => {
    const g = ++gen;
    void guilds().catch(() => {});
    void readStores();
    return recent().then(ws => {
      // Only the newest read counts, and the sky is built once.
      if (left || g !== gen || scene) return;
      clearTimeout(retry);
      el.classList.remove('atlas-offline');
      outage.hidden = true;
      world.el.hidden = false;
      if (panorama && !failed && !search.value && !starredOnly && !richOnly && !el.contains(document.activeElement)) world.set(true, false);
      failed = false;
      all = ws.slice();
      addMe();
      buildSky(ctx.param || null);
    }, () => {
      if (left || g !== gen || scene) return;
      failed = true;
      el.classList.add('atlas-offline');
      outage.hidden = false;
      ask.disabled = false;
      ask.textContent = 'Try again';
      paint();
      clearTimeout(retry);
      if (attempts < 2) retry = window.setTimeout(read, 8000 * ++attempts);
    });
  };
  /** Your own isle belongs in the sky even when the ledger's newest-first page left it out. */
  function addMe(): boolean {
    const me = empire.commander;
    if (!me || !me.planetId || all.some((w) => w.id === me.playerId)) return false;
    all.unshift({ id: me.playerId, name: me.name, guildId: me.guildId, planetId: me.planetId, fleetId: me.fleetId, address: me.address });
    return true;
  }
  /** Build the 3D sky from `all`, choosing the warden `focus` (by id) once it stands. */
  function buildSky(focus: string | null) {
    positions.clear();
    all.forEach((w, i) => positions.set(w.id, i));
    survey.start(all);
    for (const p of empire.players.values()) survey.confirm(p, p === empire.commander);
    covens = [...new Set(all.map((w) => w.guildId).filter(Boolean))].sort();
    const colors: Record<string, number> = {};
    for (const c of covens) colors[c] = parseInt(covenColor(c).slice(1), 16);
    scene = mountScene(canvas, (c) => K.atlas(c, {
      covens, colors, isles: all.map((w) => ({ id: w.id, name: wardenName(w), coven: w.guildId, planetId: w.planetId,
        units: survey.record(w.id)?.units ?? null, you: w.id === empire.commander?.playerId })), onPick: pick, onView: (m: boolean) => world.moved(m),
      onFigure: inspect, titleFor: beastName,
      onHover: (i: number | null, unitId?: string) => {
        indicate(sel<0 ? i : null);
        const w = i == null ? undefined : all[i], you = w?.id === empire.commander?.playerId;
        if (w && unitId) {
          const u = survey.record(w.id)?.units?.find(u => u.id === unitId);
          if (u) { tip.show(beastName(u.type), state(u) + (unitId === focusUnit ? ' · whole isle' : ' · look closer')); return; }
        }
        tip.show(w ? (you ? 'Your Hold' : wardenName(w)) : null, w && !you && oreOf(w) > 0 ? `${oreOf(w)} wildroot to plunder` : 'click to look closer');
      },
    }), (c) => {
      c.glowRich(all.map((w) => oreOf(w)));
      if (matches) c.filter(matches);
      // A choice from the list while the sky loads takes precedence over the initial route.
      if (sel >= 0) c.select(sel);
      if (focusUnit) c.inspectUnit(focusUnit);
      reframe();
      framer.soon();
    });
    // A direct route must open the card even if WebGL never starts.
    const requested=focus && sel<0 ? positions.get(focus) : undefined;
    if (requested!=null) pick(requested);
    else paint();
  }
  again = () => {
    if (left || scene || ask.disabled) return;
    clearTimeout(retry);
    attempts = 0;
    ask.disabled = true;
    ask.textContent = 'Reading…';
    void read();
  };
  void read();
  paint();
  // when your own warden is read after the sky, the list learns which hold is yours (and pins it)
  let knownMe = empire.commander?.playerId;
  const rebuild = new MutationObserver(markHome);
  function markHome() {
    if (left || !scene) return;
    // Signing in can finish while the first sky's shaders are compiling. Let them
    // finish before releasing their WebGL programs. The list is already usable.
    if (scene.get() && !canvas.classList.contains('awake') && !canvas.parentElement?.classList.contains('no-world')) {
      rebuild.observe(canvas, { attributes: true, attributeFilter: ['class'] });
      return;
    }
    rebuild.disconnect();
    const focus = !scene.get() ? ctx.param || null : null;
    if (addMe() && sel >= 0) sel++;
    tip.show(null);
    scene.dispose();
    buildSky(focus);
  }
  const offMe = empire.onChange(() => {
    const id = empire.commander?.playerId;
    if (id === knownMe || left) return;
    if (knownMe) survey.release(knownMe);
    knownMe = id;
    if (!scene) return;
    paint();
    rebuild.disconnect();
    if (!id || all.some((w) => w.id === id)) {
      scene.get()?.setHome(id);
      return;
    }
    markHome();
  });
  return { el, title: 'Sky Atlas', leave: () => { left = true; window.clearTimeout(voyageTimer); rebuild.disconnect(); cancelAnimationFrame(flush); survey.dispose(); window.removeEventListener('storage', syncStars); framer.dispose(); offWorld(); world.dispose(); offMe(); offScout(); offSight(); offGuilds(); scout(null); clearTimeout(retry); scene?.dispose(); tip.dispose(); bar.dispose(); } };
}
