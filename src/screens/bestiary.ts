/* The Summoning Circle. The index and the dais follow the same rune. Practice uses the
 * Skirmish's own rules, entirely in memory, and leaves a warden's Hold untouched. */
import './bestiary.css';
import { h, keepFocus } from '../core/dom';
import { audio } from '../core/audio';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';
import { ICON, icon, topbar } from '../ui/frame';
import { glyph } from '../ui/glyphs';
import { portrait } from '../ui/portrait';
import { STRUCT_TYPES, typeOf, type StructType } from '../data/catalogue';
import { empire, type OwnedStruct } from '../game/empire';
import { wallet } from '../wallet/wallet';
import { forecast, inRealm, reach, type Forecast } from '../game/war';
import { AMBIT_OF_REALM, HALLOW_COLOR, REALMS, REALM_COLOR, REALM_NAME, WARD_CRAFT, fmtMana, homeOf, lore, reachOf, slugOf, typeFromSlug, type Realm } from '../lore';
import { mark } from '../core/nav';
import { pageTitle } from '../pages';
import { owned } from '../realm';
import { chantTime } from '../ui/chants';
import { worldView, openSky, fitFor, keepFramed, PHONE_UPRIGHT, PHONE_SIDEWAYS } from '../ui/world';

const groups = ['bound', ...REALMS, 'hallow'] as const;
type Home = typeof groups[number];
const nameOf = (home: Home) => home === 'bound' ? 'The Bound' : home === 'hallow' ? 'Hallows' : REALM_NAME[home];
const tint = (home: Home) => home === 'bound' || home === 'hallow' ? HALLOW_COLOR : REALM_COLOR[home];
const ids = STRUCT_TYPES.map((t) => t.id);

/** A single blow against an awake, visible mark at full hearts, without guards. */
function sparringPartner(t: StructType, realm: Realm): OwnedStruct {
  return {
    id: slugOf(t.id), typeId: t.id, type: t, ambit: AMBIT_OF_REALM[realm], health: t.maxHealth,
    built: true, online: true, hidden: false, destroyed: false, defenders: [], materialized: true, locked: false,
    status: 0, slot: 0, locationId: '', locationType: '', blockStartBuild: 0, blockStartOreMine: 0, blockStartOreRefine: 0, protectedStructIndex: 0, ore: 0,
  };
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const hearts = (n: number) => n === 1 ? '1 heart' : n + ' hearts';
type Test = { goal: 'reach' | 'damage' | 'reply'; prompt: string; test: (f: Forecast) => boolean };
type Round = NonNullable<ReturnType<typeof question>>;

/** Every question has exactly one valid answer. Test reach first, then offer closer
 * calls where a dodge, a reply or stone-skin makes the difference. */
function question(id: number, advanced: boolean) {
  const t = typeOf(id), realm = shuffle(reachOf(t.possibleAmbit))[0];
  if (!realm) return;
  const mark = sparringPartner(t, realm);
  const choices = shuffle(STRUCT_TYPES.filter((a) => a.category === 'fleet' && !a.movable && a.id !== id)).map((a) => {
    const from = reachOf(a.possibleAmbit)[0], striker = sparringPartner(a, from);
    const w = reach(striker, mark).weapon;
    const f = w && forecast(striker, mark, w, null);
    const range = REALMS.filter(r => reach(striker, { ...mark, ambit: AMBIT_OF_REALM[r] }).weapon);
    const report = !f ? 'Out of reach' : t.category === 'planet' ? 'Within reach'
      : f.land < 1 ? `${f.dodgeBy || 'Ward'} turns aside ${Math.round(100 * (1 - f.land))}%`
      : `${f.dmg.min < f.dmg.max ? f.dmg.min + '–' + f.dmg.max + ' hearts' : hearts(f.dmg.min)} · ${f.backMax ? `${f.backMax} back` : 'no reply'}`;
    return { id: a.id, from, f, report, range };
  });
  const tests: Test[] = [
    { goal: 'damage', prompt: 'Whose blow is sure to take two or more hearts?', test: f => f.land === 1 && f.dmg.min >= 2 },
    { goal: 'reply', prompt: 'Who can land a sure blow without a reply?', test: f => f.land === 1 && f.dmg.min > 0 && !f.backMax },
  ];
  // A hallow's reply also depends on its isle. Ask about reach alone in that case.
  if (!advanced || t.category === 'planet') tests.length = 0;
  shuffle(tests).push({ goal: 'reach', prompt: 'Who can reach this mark?', test: () => true });
  for (const {goal, prompt, test} of tests) {
    const right = choices.find(({ f }) => f && test(f));
    const wrong = choices.filter(({ f }) => !f || !test(f)).sort((a, b) => Number(!!b.f) - Number(!!a.f));
    if (!right?.f || wrong.length < 2) continue;
    const striker = lore(right.id).name, where = inRealm(mark.ambit);
    const explanation = goal === 'reach' ? `The ${striker} can strike into ${where}.`
      : goal === 'damage' ? `The ${striker} takes at least ${hearts(right.f.dmg.min)}${right.f.cracks ? ', piercing stone-skin' : ''}.`
      : !right.f.arm.counterable ? `No mark can answer the ${striker}’s blow.`
      : `The ${lore(id).name} cannot answer the ${striker}’s blow.`;
    function missed(a: typeof choices[number]) {
      const name = lore(a.id).name, f = a.f;
      if (!f) return `The ${name} cannot reach ${where}.`;
      if (f.land < 1) return `${f.dodgeBy || 'A ward'} can turn the ${name} aside.`;
      if (goal === 'reply' && f.backMax) return `The ${name} risks ${hearts(f.backMax)} in return.`;
      return f.dmg.min === 0 ? `The ${name} can miss.` : `The ${name} may take only ${hearts(f.dmg.min)}.`;
    }
    return { id, realm, goal, prompt, right, explanation, missed, answers: shuffle([right, ...wrong.slice(0, 2)]) };
  }
}

export function bestiary(ctx: Ctx): Screen {
  let type = typeFromSlug(ctx.param) || 1;
  if (ctx.param && ctx.param !== 'trial' && ctx.param !== slugOf(type)) mark(`/bestiary/${slugOf(type)}`);
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const world = worldView('bestiary', { home: () => scene.get()?.home(), homeLabel: 'Reset view' });
  const bar = topbar('/bestiary', ctx.oath, { meters: true, world: world.el });
  const index = h('aside', { class: 'glass panel col-l scroll-y folio-index', 'aria-label': 'Bestiary index' });
  const sheet = h('section', { class: 'glass panel scroll-y folio-sheet', 'aria-label': 'Beast lore' });
  const windowOnSky = h('div', { class: 'isle-window', 'aria-hidden': 'true' });
  const plate = h('div', { class: 'folio-seal' }, portrait(type, 160));
  const caption = h('figcaption', null, lore(type).name);
  const still = h('figure', { class: 'folio-portrait' }, plate, caption);
  const el = h('div', { class: 'screen folio' }, h('div', { class: 'stage' }, canvas),
    h('div', { class: 'hud' }, bar.el, windowOnSky, h('div', { class: 'cols through beast-cols' }, index, still, sheet)));
  const gesture = h('span', {class:'folio-gesture', 'aria-hidden':'true'}, '↔  Drag to turn');
  canvas.after(gesture);
  const gazeLabel=h('span',null,'Meet the Elder’s gaze');
  const gaze=h('button', {type:'button', class:'btn folio-gaze', hidden:type!==1, 'aria-pressed':'false', onclick:()=>{
    showDais();
    scene.get()?.gaze(gaze.getAttribute('aria-pressed')!=='true');
  }}, glyph('bestiary',18), gazeLabel);
  function onGaze(on:boolean) {
    gaze.setAttribute('aria-pressed',String(on));
    gazeLabel.textContent=on?'See the whole Wyrm':'Meet the Elder’s gaze';
    if (on) gesture.remove();
  }
  const scene = mountScene(canvas, (c) => K.circle(c, {type: trial.hidden ? type : showing, onGaze, onView: (m:boolean) => {
    if (m) gesture.remove();
    world.moved(m);
  }}), () => framer.soon());

  function reframe() {
    const ctl = scene.get();
    if (!ctl || !canvas.isConnected) return;
    const g = openSky(canvas, { window: windowOnSky, tops: [bar.el], sides: [index, sheet] });
    if (!g) return;
    // A tall tablet's side panel can leave less room than a phone. Fit both the
    // wingspan and the height of the open window, even after a rotation.
    const portrait = windowOnSky.clientHeight;
    const subject = trial.hidden ? type : showing;
    // In profile the Elder and Gryphon sweep nearly the whole height of
    // the window. Allow for both extremes of the beat on the shorter trial page.
    const profile = subject === 1 || subject === 7;
    const highWing = profile || subject === 5 || subject === 6;
    const fit = portrait
      ? Math.max(1, .7 * g.ch / g.w, (profile ? .6 : .48) * g.ch / portrait)
      : Math.max(fitFor(g, .47), .64 * g.ch / g.w, .39 * g.ch / g.h);
    // The mine, cauldron and vault sit low and have broad, projecting bases.
    const bias = highWing ? .09 : [14, 15, 18].includes(subject) ? -.035 : .035;
    const headroom = portrait ? Math.min(portrait, g.h) * bias : 0;
    const face = Math.max(1, .94*g.ch/Math.max(1,g.h), 1.62*g.ch/Math.max(1,g.w));
    ctl.frame(g.dx, g.dy + headroom, Math.min(highWing ? 3 : 2, fit),face);
    gesture.style.left=(g.cw/2+g.dx)+'px';
    gesture.style.top=(g.ch/2+g.dy+g.h/2-23)+'px';
  }
  const framer = keepFramed(reframe, bar.el);
  const hud = el.querySelector<HTMLElement>('.hud')!;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function showDais() {
    sheet.scrollTop = 0;
    hud.scrollTop = 0;
    if (window.scrollY) window.scrollTo({ top: 0 });
    framer.soon();
  }

  // Keep one set of index buttons across selections and updates, including their focus and scroll.
  const rows = new Map<number, HTMLButtonElement>();
  const jump = h('select', { 'aria-label': 'Choose a beast or hallow', onchange: () => choose(Number(jump.value)) });
  for (const home of groups) {
    const list = h('ul', { class: 'list' });
    const options = h('optgroup', { label: nameOf(home) });
    for (const id of ids.filter((n) => homeOf(n) === home)) {
      const button = h('button', { type: 'button', class: 'item', onclick: () => choose(id) },
        portrait(id, 36), h('span', { class: 'nm' }, lore(id).name), h('small', { class: 'folio-owned' }));
      rows.set(id, button);
      list.append(h('li', null, button));
      options.append(h('option', { value: String(id) }, lore(id).name));
    }
    jump.append(options);
    index.append(h('section', { style: { '--realm': tint(home) } },
      h('h2', { class: 'eyebrow' }, glyph(home === 'bound' ? 'oath' : home, 18), nameOf(home)), list));
  }

  function reveal() {
    const current = rows.get(type);
    if (!current || !index.clientHeight) return;
    const r = current.getBoundingClientRect(), box = index.getBoundingClientRect();
    if (r.bottom > box.bottom - 8 || r.top < box.top + 8) index.scrollTop += r.top - box.top - index.clientHeight * .35;
  }
  // Keep the painted plate current in case the 3D context drops mid-trial.
  function show(id: number) {
    gaze.hidden=id!==1;
    if (gaze.getAttribute('aria-pressed')==='true') scene.get()?.gaze(false);
    plate.replaceChildren(portrait(id, 160));
    caption.textContent = lore(id).name;
    scene.get()?.show(id);
  }
  function choose(id: number) {
    if (type !== id) show(id);
    type = id;
    const path = `/bestiary/${slugOf(id)}`;
    mark(path);
    document.title = pageTitle(path) || document.title;
    paint();
    showDais();
    reveal();
  }
  function step(delta: number) { choose(ids[(ids.indexOf(type) + delta + ids.length) % ids.length]); }

  const position = h('span', { class: 'mono' });
  const pager = h('div', { class: 'folio-pager' },
    h('button', { type: 'button', class: 'icon-btn folio-prev', 'aria-label': 'Previous rune', onclick: () => step(-1) }, icon('M15 5l-7 7 7 7')),
    h('span', { class: 'folio-number' }, glyph('bestiary', 20), position),
    h('label', { class: 'folio-jump' }, glyph('bestiary', 20), 'Index', icon('M7 10l5 5 5-5', 14), jump),
    h('button', { type: 'button', class: 'icon-btn folio-next', 'aria-label': 'Next rune', onclick: () => step(1) }, icon('M9 5l7 7-7 7')));
  const name = h('h1', { class: 'display', 'aria-live': 'polite' });
  const title = h('header', { class: 'folio-title' });
  const summon = h('button', { type: 'button', class: 'btn folio-summon', onclick: () => {
    showDais(); scene.get()?.summon(type);
  } }, glyph('summon', 19), 'Watch it summoned');
  const play = h('button', { type: 'button', class: 'btn folio-trial', onclick: () => startTrial() }, glyph('skirmish', 19), 'Warden’s Trial');
  const tale = h('p', { class: 'folio-tale' });
  const facts = h('dl', { class: 'folio-facts' });
  const ranges = h('div', { class: 'folio-ranges' });
  const destination = h('div', { class: 'folio-destination' });
  const guide = h('div', { class: 'folio-guide' }, pager, title, h('div', { class: 'folio-actions' }, summon, play), gaze, tale, facts, ranges, destination);
  const trial = h('div', { class: 'folio-challenge', hidden: true });
  sheet.append(guide, trial);

  // The page, HUD and sheet each own the scroll position in different layouts.
  // Restore the current step after a turn, leaving ordinary toolbar resizes alone.
  const narrow = matchMedia(PHONE_UPRIGHT);
  const layouts = [narrow, matchMedia(PHONE_SIDEWAYS), matchMedia('(orientation: landscape)')];
  let turn = 0;
  function revealTrial(target: Element) {
    target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    // With the address bar expanded, iOS can treat a just-revealed button
    // below the bottom toolbar as visible. Only the narrow layout scrolls
    // the page. Move it by the remaining gap, leaving pinch zoom alone.
    const view = window.visualViewport;
    if (!narrow.matches || !view || Math.abs(view.scale - 1) > .01) return;
    const box = target.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(target).scrollMarginBottom) || 0;
    const gap = box.bottom + margin - (view.offsetTop + view.height);
    if (gap > 1 && box.height + margin <= view.height) window.scrollBy({ top: gap, behavior: 'instant' });
  }
  function restoreTrial() {
    if (turn || trial.hidden || world.on) return;
    turn = requestAnimationFrame(() => {
      turn = 0;
      if (trial.hidden || world.on) return;
      showDais();
      const next = trial.querySelector('.trial-next:not([hidden])');
      const answers = trial.querySelector('.trial-hint[aria-pressed="true"]') && trial.querySelector('.trial-answers');
      const target = next || answers;
      if (target) revealTrial(target);
    });
  }
  for (const layout of layouts) layout.addEventListener('change', restoreTrial);
  const offWorld = world.onChange(() => { framer.soon(); restoreTrial(); });

  // A practice run is open to everyone. Keep the next step live if the
  // warden swears or changes soulstones while the scorecard is open.
  const sworn = () => !!wallet.active?.playerId || wallet.state === 'locked';
  const entryLabel = h('span');
  const entry = h('a', { class: 'btn gold trial-enter', href: '/hold',
    onclick: (e: Event) => { if (!sworn()) { e.preventDefault(); ctx.oath(); } } }, entryLabel, icon(ICON.arrow, 16));
  const updateEntry = () => { entryLabel.textContent = sworn() ? 'Enter your Hold' : wallet.unlocked ? 'Finish the oath' : 'Swear the oath'; };
  updateEntry();
  const offWallet = wallet.onChange(updateEntry);

  function fact(k: string, text: string, symbol: SVGSVGElement, color: string) {
    return h('div', { style: { '--accent': color } }, symbol, h('dt', null, k), h('dd', null, text));
  }
  // Carry the open page to the Hold once, for a preview or a visit to the beast.
  // A modified click may be leaving this tab and should not change its next visit.
  function preview(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    try { sessionStorage.setItem('wyrmhold.preview', String(type)); } catch { /* the Hold still opens */ }
  }
  let previous = '';
  function paint() {
    const t = typeOf(type), L = lore(type), home = homeOf(type), p = empire.commander;
    const held = p && Object.fromEntries(ids.map((id) => [id, owned(p, id)]));
    const wait = chantTime(t.buildDifficulty);
    // A bell changes the top bar, but should not make a screen reader announce
    // this page again or replace its controls while the warden is reading.
    const signature = JSON.stringify([t, wait, held]);
    if (previous === signature) return;
    previous = signature;
    const color = tint(home), count = held?.[type] || 0;
    for (const [id, button] of rows) {
      const n = held?.[id];
      button.classList.toggle('on', type === id);
      button.setAttribute('aria-current', String(type === id));
      button.querySelector('small')!.textContent = n ? `yours ×${n}` : '';
    }
    jump.value = String(type);
    position.textContent = `Rune ${String(ids.indexOf(type) + 1).padStart(2, '0')} / ${ids.length}`;
    sheet.style.setProperty('--realm', color);
    name.textContent = L.name;
    title.replaceChildren(h('p', { class: 'eyebrow' }, glyph(home === 'bound' ? 'oath' : home, 18), nameOf(home)),
      name, h('p', { class: 'italic' }, L.epithet));
    tale.textContent = L.tale;
    const breath = [...new Set([t.primaryWeaponCharge, t.secondaryWeaponCharge].filter(Boolean))];
    const realms = reachOf(t.possibleAmbit);
    facts.replaceChildren(
      fact('Vigor', `${t.maxHealth} hearts`, icon('M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z', 19), 'var(--heart)'),
      fact('Mana draw', fmtMana(t.passiveDraw), glyph('mana'), 'var(--sky)'),
      fact('Summoning chant', wait, glyph('summon'), 'var(--gold)'),
      breath.length ? fact('Breath to strike', breath.join(' or '), glyph('breath'), 'var(--verdigris)')
        : fact('Can stand in', realms.map((r) => REALM_NAME[r]).join(' or '), glyph('hallow'), 'var(--verdigris)'));
    ranges.replaceChildren();
    if (t.category === 'fleet') {
      const reach = type === 1 ? realms : reachOf(t.primaryWeaponAmbits | t.secondaryWeaponAmbits);
      ranges.append(h('div', { class: 'folio-reach-title' }, h('span', { class: 'eyebrow' }, 'Strikes into'),
        type === 1 ? 'Its current realm only' : WARD_CRAFT[t.unitDefenses] && t.unitDefenses !== 'noUnitDefenses' ? `Ward-craft · ${WARD_CRAFT[t.unitDefenses]}` : ''),
        h('ul', null, ...REALMS.map((r) => h('li', { class: reach.includes(r) ? 'lit' : '', style: { '--tint': REALM_COLOR[r] },
          'aria-label': REALM_NAME[r] + (reach.includes(r) ? ' within reach' : ' out of reach') }, glyph(r, 22), REALM_NAME[r]))));
    }
    const capped = t.buildLimit && count >= t.buildLimit;
    const invitation = type === 1 && count ? 'Meet yours at your Hold' : type === 1 || capped ? 'Visit your Hold' : 'Summon at your Hold';
    keepFocus(destination, () => destination.replaceChildren(...(p ? [
      h('span', null, count ? `You hold ${count}.` : 'You hold none yet.'),
      h('a', { class: 'btn gold', href: '/hold', onclick: preview }, invitation, icon(ICON.arrow, 16))
    ] : [h('button', { type: 'button', class: 'btn gold', onclick: () => ctx.oath() }, 'Swear the oath first', icon(ICON.arrow, 16))])));
  }

  /** Five marks, starting with the open page. Keep the address and the book's place
   * intact, even when a live update arrives in the middle of a question. */
  let showing = type;
  function startTrial(retry?: Round[]) {
    if (gaze.getAttribute('aria-pressed')==='true') scene.get()?.gaze(false);
    // Keep the same mark, realm, goal and choices on a retry. Shuffle only their positions.
    const rounds: Round[] = retry?.map(q => ({ ...q, answers: shuffle([...q.answers]) })) ?? [];
    if (!retry) for (const id of [type, ...shuffle(ids.filter((n) => n !== type && typeOf(n).category === 'fleet'))]) {
      const q = question(id, rounds.length > 0);
      if (q) rounds.push(q);
      if (rounds.length === 5) break;
    }
    if (!rounds.length) return;
    if (world.on) world.set(false);
    let round = 0, score = 0;
    if (trial.hidden) showing = type;
    const results: boolean[] = [];
    guide.hidden = true;
    index.hidden = true;
    trial.hidden = false;
    sheet.setAttribute('aria-label', 'Warden’s Trial');
    el.classList.add('in-trial');
    const exit = h('button', { class: 'trial-exit', type: 'button', onclick: () => {
      if (ctx.param === 'trial') { mark('/bestiary/' + slugOf(type)); document.title = pageTitle('/bestiary/' + slugOf(type)) || document.title; }
      if (showing !== type) show(type);
      guide.hidden = false; index.hidden = false; trial.hidden = true;
      sheet.setAttribute('aria-label', 'Beast lore');
      el.classList.remove('in-trial');
      trial.replaceChildren();
      play.focus({ preventScroll: true });
      showDais(); reveal();
    } }, icon(ICON.close, 16), 'End trial');
    const rail = h('div', { class: 'trial-rail', 'aria-hidden': 'true' });
    function progress() {
      rail.replaceChildren(...rounds.map((_, i) => h('i', { class: results[i] == null ? i === round ? 'now' : '' : results[i] ? 'won' : 'miss' })));
    }
    function ask() {
      const q = rounds[round];
      progress();
      const head = h('div', { class: 'trial-head' }, h('span', { class: 'eyebrow' }, retry ? 'Second chance' : 'Warden’s Trial'), exit, rail);
      trial.replaceChildren(head);
      if (!q) {
        exit.lastChild!.textContent = 'Back to book';
        const missed = rounds.filter((_, i) => !results[i]);
        const complete = h('h1', { class: 'display', tabIndex: -1 }, missed.length ? 'Trial complete' : retry ? 'All caught up' : 'Master of the skies');
        trial.append(complete, h('p', { class: 'trial-result' }, `${score} of ${rounds.length} correct`));
        const retryMisses = missed.length ? h('button', { class: 'btn trial-retry', type: 'button', onclick: () => startTrial(missed) },
          'Retry ' + (missed.length === 1 ? 'missed mark' : missed.length + ' missed marks')) : null;
        trial.append(h('a', { class: 'btn trial-fight', href: '/brood' }, glyph('skirmish', 20),
          h('span', null, 'Borrow a warband ', h('span', { class: 'trial-battle' }, 'Free battle'))), entry,
          h('div', { class: 'trial-replay' }, retryMisses,
          h('button', { class: 'btn', type: 'button', onclick: () => startTrial() }, 'Play again')),
          h('h2', { class: 'eyebrow trial-recap-title' }, 'Review your marks'),
          h('ol', { class: 'trial-recap' }, ...rounds.map((r, i) =>
            h('li', { class: results[i] ? 'won' : 'miss' },
              portrait(r.id, 32),
              h('span', null,
                h('span', { class: 'trial-review-line' }, lore(r.id).name, h('em',null, results[i] ? 'Correct' : 'Missed')),
                h('small', null, 'Correct choice · ', lore(r.right.id).name))))));
        complete.focus({ preventScroll: true });
        showDais();
        return;
      }
      if (showing !== q.id) show(q.id);
      showing = q.id;
      const heading = h('h1', { class: 'display', tabIndex: -1 }, lore(q.id).name);
      const verdict = h('p', { class: 'trial-verdict', role: 'status' });
      const answers = h('div', { class: 'trial-answers' });
      const count = h('p', { class: 'trial-count' });
      head.append(count);
      const updateScore = () => { count.textContent = `Mark ${round + 1} of ${rounds.length} · ${score} correct`; };
      updateScore();
      const next = h('button', { class: 'btn gold trial-next', type: 'button', hidden: true, onclick: () => { round++; ask(); } },
        round + 1 === rounds.length ? 'See your score' : 'Next mark', icon(ICON.arrow, 17));
      const hint = h('button', { class: 'trial-hint', type: 'button', 'aria-pressed': 'false', onclick: () => {
        const show = hint.getAttribute('aria-pressed') !== 'true';
        hint.setAttribute('aria-pressed', String(show));
        for (const [i, button] of buttons.entries()) {
          const a = q.answers[i];
          button.querySelector('small')!.textContent = !show ? REALM_NAME[a.from]
            : q.goal === 'reach' ? 'Strikes into ' + a.range.map((r) => REALM_NAME[r]).join(', ') : a.report;
        }
        if (show) revealTrial(answers);
      } }, glyph('bestiary', 16), q.goal === 'reach' ? 'Show reach' : 'Compare blows');
      const buttons = q.answers.map((a) => h('button', { type: 'button', class: 'trial-answer', style: { '--realm': tint(a.from) },
        onclick: () => {
          if (!next.hidden) return;
          const won = a === q.right;
          hint.disabled = true;
          results.push(won);
          if (won) score++;
          progress();
          updateScore();
          for (const [i, button] of buttons.entries()) {
            const choice = q.answers[i];
            button.disabled = true;
            button.classList.add(choice === q.right ? 'right' : choice === a ? 'wrong' : 'other');
            button.querySelector('small')!.textContent = choice.report;
            if (choice === q.right || choice === a) button.append(icon(choice === q.right ? 'M4 12l5 5L20 6' : ICON.close, 20));
          }
          verdict.textContent = (won ? 'Well read! ' : q.missed(a) + ' ') + q.explanation;
          audio.bell(won ? 660 : 246, .06, .7);
          if (won && !motion.matches) scene.get()?.summon(q.id);
          next.hidden = false;
          next.focus({ preventScroll: true });
          revealTrial(next);
        } }, portrait(a.id, 44), h('span', null, lore(a.id).name, h('small', null, REALM_NAME[a.from]))));
      answers.append(...buttons);
      trial.append(
        h('div', { class: 'trial-mark' }, heading, h('p', { class: 'trial-position' }, h('span', null, 'Fighting in '),
          h('span', { class: 'trial-realm', style: { color: tint(q.realm) } }, glyph(q.realm, 20), REALM_NAME[q.realm]))),
        h('p', { class: 'trial-question' }, q.prompt),
        h('div', { class: 'trial-terms' }, h('span', null, 'Full hearts, no veil or guards.', h('br'), 'Practice costs nothing.'), hint),
        answers, verdict, next);
      heading.focus({ preventScroll: true });
      showDais();
    }
    ask();
  }

  function keys(e: KeyboardEvent) {
    if (world.on || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ||
        document.querySelector('.veil, .tour, [role="dialog"]') || (e.target instanceof Element && e.target.closest('select, input, textarea, .topbar, .path'))) return;
    if (!trial.hidden) {
      if (e.key === 'Escape') trial.querySelector<HTMLButtonElement>('.trial-exit')?.click();
      return;
    }
    if (e.key==='Escape' && gaze.getAttribute('aria-pressed')==='true') {
      e.preventDefault();
      scene.get()?.gaze(false);
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    if (e.repeat) return;
    step(e.key === 'ArrowLeft' ? -1 : 1);
    if (index.contains(document.activeElement)) rows.get(type)?.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', keys);
  const off = empire.onChange(paint);
  paint();
  return { el, title: 'Bestiary', enter: () => { if (ctx.param === 'trial') startTrial(); else reveal(); }, leave: () => {
    document.removeEventListener('keydown', keys);
    for (const layout of layouts) layout.removeEventListener('change', restoreTrial);
    cancelAnimationFrame(turn);
    off(); offWallet(); framer.dispose(); offWorld(); world.dispose(); scene.dispose(); bar.dispose();
  } };
}
