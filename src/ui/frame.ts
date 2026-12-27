/* The frame every screen shares: the sigil, the realm's roads, the ledger's pulse, the warden's
 * soulstone, and the five meters of a hold (alpha, wildroot, mana, breath, ward). */
import { h } from '../core/dom';
import { exactAlpha } from '../core/alpha';
import { live } from '../chain/live';
import { wallet } from '../wallet/wallet';
import { empire, type PlayerState } from '../game/empire';
import { num } from '../chain/lcd';
import { fmtAlpha, fmtBreath, fmtMana, sheaves } from '../lore';
import { enlisting } from '../game/enlist';
import { ambience, audio } from '../core/audio';
import { glyph } from './glyphs';
import { bellSeconds } from '../core/bells';

export function sigil(size = 34, color = '#e8c872') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 40 40'); svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', color); svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('aria-hidden', 'true');
  for (const [d, fill] of [['M20 2 L37 20 L20 38 L3 20 Z', ''], ['M8 20 C13 12, 27 12, 32 20 C27 28, 13 28, 8 20 Z', ''], ['M20 13 C22 17, 22 23, 20 27 C18 23, 18 17, 20 13 Z', color]]) {
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); if (fill) p.setAttribute('fill', fill); svg.append(p);
  }
  return svg;
}

export function icon(path: string, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); svg.append(p);
  return svg;
}
export const ICON = { close: 'M6 6l12 12M18 6L6 18', arrow: 'M5 12h14M13 6l6 6-6 6', warn: 'M12 3l10 18H2zM12 10v5M12 18v.5', key: 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l2.1-2.1A4 4 0 0 1 15 7z', menu: 'M4 7h16M4 12h16M4 17h16' };

/** The roads, grouped by what they are for: play, the economy of mana, and learning. */
const ROADS: [string, string, string][][] = [
  [['/hold', 'The Hold', 'Your isle and beasts'], ['/atlas', 'Sky Atlas', 'Every isle in the sky: find one to raid'], ['/skirmish', 'Skirmish', 'Fight and plunder']],
  [['/coven', 'Coven', 'The Watch, letters and the Muster Bell'], ['/leyweave', 'Leyweave', 'Mana: tithe alpha for more']],
  [['/hearth', 'Hearth', 'Hearth Games · Daily games of your Hold'], ['/bestiary', 'Bestiary', 'Every beast and hallow'], ['/grimoire', 'Grimoire', 'The lore and the glossary']],
];

/** The top bar. Returns the element and a disposer for its listeners. `world` is a screen's own control for its
 * sky (see ui/world.ts); it sits first among the bar's buttons. */
export function topbar(route: string, onSoulstone: (start?: 'words') => void, opts: { meters?: boolean; world?: HTMLElement } = {}) {
  const atGate = route === '/';
  const dot = h('span', { class: 'link-dot' });
  const bell = h('span', { class: 'mono faint', style: { fontSize: '12px' } });
  const stone = h('button', { type: 'button', class: 'btn small', 'data-tut': 'soulstone', title: 'Your soulstone: your warden, soul-words and details', onclick: () => onSoulstone() });
  // A soulstone forged here whose words were never written down: the one thing worth nagging about.
  const nag = h('button', { type: 'button', class: 'btn small nag', 'aria-label': 'Keep your soul-words', title: 'Your soul-words are the only way back if this browser forgets you', onclick: () => onSoulstone('words') },
    icon(ICON.warn, 15), h('span', { class: 't' }, 'Keep your soul-words'));
  const music = h('button', { type: 'button', class: 'icon-btn music-btn', style: { width: '36px', height: '36px' }, onclick: () => ambience.toggle() });
  const help = h('button', { type: 'button', class: 'icon-btn help-btn', style: { width: '36px', height: '36px' }, 'aria-label': 'How to play', title: 'How to play', onclick: () => { void import('./help').then((m) => m.openHelp()); } }, '?');
  const meterBox = h('div', { class: 'meters' });
  const paths = atGate ? [[['/', 'The Gate', 'Return to the Gate'], ...ROADS.flat()]] : ROADS;
  const roads = h('nav', { class: 'nav', id: 'realm-roads', 'aria-label': 'Realms' },
    atGate ? null : h('a', { class: 'gate-link', href: '/' }, 'The Gate'),
    ...paths.flatMap((group, gi) => [gi ? h('span', { class: 'nav-sep', 'aria-hidden': 'true' }) : null,
    ...group.map(([href, label, tip]) => h('a', { href, title: tip, class: route === href ? 'on' : '', 'aria-current': route === href ? 'page' : null }, label))]));
  // a phone held sideways has room for one slim row: the roads fold into a menu named for where you are
  const here = paths.flat().find(([href]) => href === route)?.[1] || 'Roads';
  const menu = h('button', { type: 'button', class: 'btn small nav-menu', 'aria-expanded': 'false', 'aria-controls': 'realm-roads', 'aria-label': `Roads: ${here}`, title: 'Every road in the realm', onclick: () => fold(!bar.classList.contains('nav-open')) },
    icon(ICON.menu, 16), h('span', { class: 't' }, here));
  const bar = h('header', { class: 'glass topbar' + (opts.meters ? ' with-meters' : '') },
    h('a', { class: 'brand', href: '/', 'aria-label': 'Wyrmhodl · The Gate' }, h('img', { class: 'crest', src: import.meta.env.BASE_URL + 'img/crest.svg', width: 40, height: 40, alt: '' }), h('span', null, h('b', null, 'Wyrmhodl'), h('small', null, h('span', { class: 'row', style: { gap: '6px' } }, dot, bell)))),
    opts.meters ? meterBox : null,
    menu, roads,
    h('div', { class: 'row bar-actions', style: { gap: '6px' } }, opts.world || null, nag, help, music, stone));
  roads.addEventListener('click', (e) => { if ((e.target as Element)?.closest('a')) fold(false); });
  const away = (e: Event) => { if (!(e.target as HTMLElement)?.closest?.('.nav, .nav-menu')) fold(false); };
  const escMenu = (e: KeyboardEvent) => { if (e.key === 'Escape') { fold(false); menu.focus({ preventScroll: true }); } };
  function fold(open: boolean) {
    bar.classList.toggle('nav-open', open);
    menu.setAttribute('aria-expanded', String(open));
    document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', escMenu);
    if (!open) return;
    roads.style.setProperty('--menu-x', `${menu.offsetLeft}px`);
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', escMenu);
    (roads.querySelector<HTMLElement>('a.on') || roads.querySelector<HTMLElement>('a'))?.focus({ preventScroll: true });
  }
  const bellTitle = () => `Bell ${live.height.toLocaleString('en-US')}. About ${bellSeconds().toFixed(1)} seconds between bells.`;
  const paint = () => {
    dot.className = 'link-dot ' + (live.state === 'live' ? 'live' : live.state === 'down' ? 'down' : '');
    bell.textContent = live.state === 'live' ? 'the sky is awake' : live.state === 'down' ? 'the sky is silent' : 'reaching the sky…';
    bell.title = live.state === 'live' ? bellTitle() : '';
    const a = wallet.active;
    stone.textContent = '';
    const name = wallet.state === 'empty' ? (atGate ? 'Soulstone' : 'Bind your soulstone')
        : enlisting.running ? 'Swearing the oath…'
          : a?.playerId ? (a.label && a.label !== 'Commander' ? a.label : 'Your warden') : wallet.unlocked ? 'Finish the oath' : 'Soulstone sealed';
    const compact = wallet.state === 'empty' ? 'Soulstone'
      : enlisting.running ? 'Swearing…'
        : a?.playerId ? name : wallet.unlocked ? 'Finish oath' : 'Sealed';
    stone.append(glyph('oath', 20), h('span', { class: 'stone-label' }, name));
    if (compact !== name) stone.append(h('span', { class: 'stone-compact' }, compact));
    stone.setAttribute('aria-label', name);
    nag.hidden = !(wallet.unlocked && wallet.deviceSealed && !wallet.backedUp);
    if (opts.meters) paintMeters(meterBox, empire.commander);
    music.textContent = '';
    music.setAttribute('aria-label', ambience.on ? 'Hush the sky’s music' : 'Let the sky sing');
    music.setAttribute('aria-pressed', String(ambience.on));
    music.title = ambience.on ? 'Hush the music' : 'Let the sky sing';
    music.append(icon('M3 9h4l5-5v16l-5-5H3z ' + (ambience.on ? 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5a10 10 0 0 1 0 14' : 'M16 9.5l5 5m0-5-5 5'), 19));
  };
  // A bell changes the timestamp and breath. Leave focused controls and their icons intact.
  const offs = [live.onBlock(() => {
    if (live.state === 'live') bell.title = bellTitle();
    if (opts.meters) paintMeters(meterBox, empire.commander);
  }), live.onState(paint), wallet.onChange(paint), empire.onChange(paint), enlisting.onChange(paint), ambience.onChange(paint)];
  paint();
  // heralds on narrower screens speak just below the bar, not over its buttons
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (bar.isConnected) document.documentElement.style.setProperty('--bar-bottom', `${Math.max(0, Math.round(bar.getBoundingClientRect().bottom + (bar.closest('.scrolls')?.scrollTop ?? 0)))}px`); }) : null;
  ro?.observe(bar);
  return { el: bar, dispose: () => { offs.forEach((f) => f()); closeGloss(); ro?.disconnect(); fold(false); } };
}

export function wardOf(p: PlayerState | null) { return num(p?.planet?.planetAttributes?.planetaryShield); }

/** Each meter, said plainly: what it is, and how to get more. */
export const GLOSS: Record<string, [string, string, string]> = {
  alpha: ['Alpha', 'Treasure brewed from wildroot, safe from raiders. Tithe it to a wellspring for mana.', 'Wake your Dawn Cauldron each day to brew more.'],
  root: ['Wildroot', 'Your Root Delver digs it from the isle. Raiders can steal every sheaf you leave unbrewed.', 'Wake your Delver each day. Brew the harvest into alpha in a Dawn Cauldron.'],
  mana: ['Mana', 'Your leylines pour mana and your awake beasts drink it. Spare mana lets you summon more beasts.', 'Running short? Tithe alpha in the Leyweave or let a beast slumber.'],
  breath: ['Breath', 'Summoning, striking, riding out and guarding each need a little breath to begin and spend it all.', 'You regain one breath every bell.'],
  ward: ['Ward', 'A stronger ward makes raiders chant longer to plunder your hold.', 'Raise a Ward Lantern, Veil Moon, Thunder Spire or Barrow Vault.'],
};

let gloss: { anchor: HTMLElement; value: HTMLElement; close: () => void } | null = null;
function closeGloss() { gloss?.close(); gloss = null; }
function openGloss(anchor: HTMLElement, key: string) {
  const was = gloss?.anchor;
  closeGloss();
  if (was === anchor) return;
  const [name, what, more] = GLOSS[key];
  const value = h('span', null, anchor.dataset.value);
  const dismiss = () => { closeGloss(); anchor.focus({ preventScroll: true }); };
  const panel = h('div', { class: 'gloss glass', role: 'dialog', 'aria-label': name, 'data-key': key, tabindex: '-1' },
    h('div', { class: 'row between' }, h('div', null, h('b', null, name), value),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: dismiss }, icon(ICON.close))),
    h('p', null, what), h('p', { class: 'more' }, more));
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const css = getComputedStyle(panel);
    const edge = (side: string) => Math.max(8, parseFloat(css.getPropertyValue('--safe-' + side)) || 0);
    const top = Math.max(8, r.bottom + 8);
    panel.style.left = Math.max(edge('left'), Math.min(innerWidth - panel.offsetWidth - edge('right'), r.left + r.width / 2 - panel.offsetWidth / 2)) + 'px';
    panel.style.top = top + 'px';
    panel.style.maxHeight = Math.max(0, innerHeight - top - edge('bottom')) + 'px';
  };
  const outside = (e: Event) => { if (!panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeGloss(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); dismiss(); } };
  // Rotation, changing text size and a changing balance can all move the meter.
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
  const listeners = new AbortController();
  const options = { signal: listeners.signal, capture: true };
  gloss = { anchor, value, close: () => {
    listeners.abort();
    observer?.disconnect();
    anchor.setAttribute('aria-expanded', 'false');
    panel.remove();
  } };
  document.body.append(panel);
  anchor.setAttribute('aria-expanded', 'true');
  place();
  observer?.observe(anchor);
  observer?.observe(anchor.parentElement!);
  window.addEventListener('resize', place, options);
  document.addEventListener('scroll', place, options);
  document.addEventListener('pointerdown', outside, options);
  document.addEventListener('focusin', outside, options);
  document.addEventListener('keydown', esc, options);
  panel.focus({ preventScroll: true });
}

/** Treasure that changes should be seen changing: the meter glows and the difference floats up. */
let lastFor = '';
const lastVal: Record<string, bigint> = {};
const glowUntil: Record<string, { until: number; up: boolean }> = {};
function noticeChange(p: PlayerState, box: HTMLElement) {
  const now: Record<string, bigint> = { alpha: p.alpha, root: BigInt(p.ore), ward: BigInt(wardOf(p)) };
  if (lastFor !== p.playerId) { lastFor = p.playerId; Object.assign(lastVal, now); return; }
  for (const k of Object.keys(now)) {
    const d = now[k] - (lastVal[k] ?? now[k]);
    lastVal[k] = now[k];
    if (d === 0n) continue;
    glowUntil[k] = { until: Date.now() + 1800, up: d > 0n };
    // brewed alpha rings a small high bell: the sound of treasure that cannot be taken
    if (k === 'alpha' && d > 0n) audio.bell(1318.5, 0.05, 1.4);
    const text = (d > 0n ? '+' : '−') + (k === 'alpha' ? `${exactAlpha(d > 0n ? d : -d)} α` : k === 'root' ? `${d > 0n ? d : -d} wildroot` : `${d > 0n ? d : -d} ward`);
    requestAnimationFrame(() => {
      const m = box.querySelector(`[data-key="${k}"]`) as HTMLElement | null;
      if (!m || !m.offsetParent) return;
      const r = m.getBoundingClientRect();
      const chip = h('div', { class: 'meter-delta' + (d > 0n ? ' up' : ' down'), 'aria-hidden': 'true' }, text);
      document.body.append(chip);
      const margin = chip.offsetWidth / 2 + 4;
      Object.assign(chip.style, { left: `${Math.max(margin, Math.min(innerWidth - margin, r.left + r.width / 2))}px`, top: `${r.bottom + 4}px` });
      setTimeout(() => chip.remove(), 1700);
    });
  }
}

export function paintMeters(box: HTMLElement, p: PlayerState | null) {
  if (!p) {
    if (gloss && box.contains(gloss.anchor)) closeGloss();
    box.textContent = '';
    return;
  }
  const cap = p.capacity + p.connectionCapacity, load = p.load + p.structsLoad;
  const pct = cap > 0n ? Math.min(100, Number((load * 100n) / cap)) : 100;
  const breath = empire.charge(p);
  // mana leads with what is spare, the number every summoning asks about
  const spare = cap - load;
  const said: Record<string, string> = { alpha: `${exactAlpha(p.alpha)} alpha`, root: sheaves(p.ore), mana: spare >= 0n ? `${fmtMana(spare)} spare of ${fmtMana(cap)}` : `${fmtMana(-spare)} short`, breath: fmtBreath(breath), ward: String(wardOf(p)) };
  noticeChange(p, box);
  const lit = (key: string) => { const g = glowUntil[key]; return g && g.until > Date.now() ? (g.up ? ' lit-up' : ' lit-down') : ''; };
  // Keep each button in place across bells so the warden's touch, focus and
  // open explanation survive a change in breath.
  const meter = (key: string, cls: string, build: () => Node[], stamp = said[key]) => {
    let button = box.querySelector<HTMLButtonElement>(`[data-key="${key}"]`);
    if (!button) {
      button = h('button', { type: 'button', 'data-key': key, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: (e: Event) => openGloss(e.currentTarget as HTMLElement, key) });
      box.append(button);
    }
    const style = 'meter ' + cls + lit(key);
    if (button.className !== style) button.className = style;
    if (button.dataset.stamp === stamp) return;
    button.dataset.stamp = stamp;
    if (button.dataset.value !== said[key]) {
      button.dataset.value = said[key];
      button.setAttribute('aria-label', `${GLOSS[key][0]}, ${said[key]}. Press to learn what it means.`);
      if (gloss?.anchor === button) gloss.value.textContent = said[key];
    }
    button.replaceChildren(...build());
  };
  meter('alpha', 'm-alpha', () => [
    h('span', { class: 'k' }, h('span', null, glyph('alpha', 13), 'Alpha')), h('span', { class: 'v' }, p.alpha > 0n && p.alpha < 1000n ? '<0.001' : fmtAlpha(p.alpha), h('small', { class: 'alpha-glyph' }, ' α'))
  ]);
  meter('root', 'm-root' + (p.ore > 0 ? ' risk' : ''), () => [
    h('span', { class: 'k' }, h('span', null, glyph('wildroot', 13), h('span', { class: 'long' }, 'Wildroot'), h('span', { class: 'short' }, 'Root'))), h('span', { class: 'v' }, String(p.ore), h('small', null, p.ore === 1 ? ' sheaf' : ' sheaves'))
  ]);
  meter('mana', 'm-mana', () => [
    h('span', { class: 'k' }, h('span', null, glyph('mana', 13), 'Mana'), h('span', { title: `Your beasts drink ${fmtMana(load)} of the ${fmtMana(cap)} your leylines pour` },
      h('span', { class: 'long' }, spare >= 0n ? `${fmtMana(spare)} spare` : `${fmtMana(-spare)} short`), h('span', { class: 'short' }, spare >= 0n ? fmtMana(spare) : `−${fmtMana(-spare)}`))),
    // full bar = plenty spare, like breath; it runs ember as the leylines near their end
    h('span', { class: 'bar' }, h('i', { style: { width: (100 - pct) + '%', background: pct > 90 || !p.online ? 'var(--ember)' : 'var(--sky)' } }))
  ], `${cap}/${load}/${p.online}`);
  meter('breath', 'm-breath', () => [
    h('span', { class: 'k' }, h('span', null, glyph('breath', 13), 'Breath'), h('span', null, fmtBreath(breath))),
    h('span', { class: 'bar' }, h('i', { style: { width: Math.min(100, breath / 8 * 100) + '%', background: 'var(--verdigris)' } }))
  ]);
  meter('ward', 'm-ward', () => [
    h('span', { class: 'k' }, h('span', null, glyph('ward', 13), 'Ward')), h('span', { class: 'v' }, String(wardOf(p)))
  ]);
}

export function hearts(hp: number, max: number) { return '♥'.repeat(Math.max(0, hp)) + '♡'.repeat(Math.max(0, max - hp)); }
