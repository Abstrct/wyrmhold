/* How to play, on one page: the loop a warden lives by, where each part happens, and the few
 * words worth knowing. Opened from the "?" in the top bar, wherever the warden is. */
import { h, holdFocus } from '../core/dom';
import { ROUTE_EVENT, go as goTo, here } from '../core/nav';
import { slugOf } from '../lore';
import { icon, ICON, GLOSS } from './frame';
import { portrait } from './portrait';
import { glyph } from './glyphs';
import { resetPath, wakeDays } from './guide';
import { resetTour, holdTour } from './tour';

let open: HTMLElement | null = null;

const LOOP = [
  { title: 'Summon', face: 14, route: `/bestiary/${slugOf(14)}`, label: 'Bestiary',
    text: 'Meet the Root Delver in the Bestiary. Summon one at your Hold, then raise a Dawn Cauldron.' },
  { title: 'Dig and brew', face: 15, route: '/hold', label: 'Your Hold',
    get text() { return `Wake your Delver ${wakeDays('mine')} for a sheaf of wildroot. Wake your Cauldron ${wakeDays('refine')} to brew it into alpha. Miss a day and the run starts over.`; } },
  { title: 'Grow', face: 20, route: '/leyweave', label: 'Leyweave',
    text: 'Tithe alpha to your coven’s wellspring for more mana. Unbinding takes many days. Extra mana sustains more beasts and wards.' },
  { title: 'Raid', face: 1, route: '/atlas', label: 'Sky Atlas',
    text: 'A raid leaves your Hold exposed. In Skirmish, check who can reach your Wyrm. Once their ward opens, stay until your plunder chant lands.' },
];

export function openHelp() {
  if (open) return;
  const close = () => {
    veil.remove();
    open = null;
    document.removeEventListener('keydown', esc);
    window.removeEventListener(ROUTE_EVENT, close);
  };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const tour = () => {
    resetTour();
    close();
    if (here() === '/hold') {
      // Let the Help dialog restore focus before the tour claims it.
      requestAnimationFrame(() => { if (here() === '/hold') holdTour(); });
    } else goTo('/hold');
  };
  const tools = h('div', { class: 'help-tools' },
    h('a', { class: 'btn small ghost', href: '/brood', onclick: close }, glyph('skirmish', 18), 'Practice battle'),
    h('a', { class: 'btn small ghost', href: '/coven', onclick: close }, glyph('ward', 18), 'Coven'),
    h('button', { type: 'button', class: 'btn small ghost help-tour', onclick: tour }, glyph('home', 18), 'Tour the Hold'),
    h('button', { type: 'button', class: 'btn small ghost help-guide', onclick: () => { resetPath(); close(); } },
      portrait('ysolde', 26), 'Warden’s Path'),
    h('a', { class: 'btn small ghost', href: '/grimoire', onclick: close }, glyph('bestiary', 18), 'Grimoire'));
  const steps = h('ol', { class: 'help-loop' }, ...LOOP.map(({ title, face, route, label, text }, i) =>
    h('li', null,
      h('div', { class: 'help-face' }, portrait(face, 46),
        h('div', null, h('span', { class: 'n' }, '0' + (i + 1)), h('b', null, title))),
      h('p', null, text),
      h('a', { class: 'btn small', href: route, onclick: close }, label, icon(ICON.arrow, 14)))));
  const time = h('div', { class: 'help-time' },
    h('p', null, h('b', null, 'A summoning takes minutes to an hour or so. '),
      'That chant ripens even while Wyrmhodl is closed. Your Delver and Cauldron need a few minutes every day. Wake them and keep Wyrmhodl open until their chant lands. Brew your wildroot as soon as you can, because raiders can steal it.'),
    h('p', null, 'Chanting uses this device’s spare strength and can warm a phone. Choose “Chant gently” under Incantations to ease the strain.'));
  const words = h('dl', { class: 'help-words' },
    ...Object.values(GLOSS).map(([name, what]) => h('div', null, h('dt', null, name), h('dd', null, what))),
    h('div', null, h('dt', null, 'Chant'), h('dd', null, 'The work behind a summoning, a dig, a brew or a plunder. A summoning or a plunder grows easier with time, even while Wyrmhodl is closed. A day’s dig or brew needs the sky open and must land before the day turns.')),
    h('div', null, h('dt', null, 'Soulstone'), h('dd', null, 'Your key, sealed in this browser. Its 24 soul-words are the only way to bring your warden back anywhere else.')));
  const closeButton = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon(ICON.close));
  const veil = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === veil) close(); } },
    h('section', { class: 'scroll wide help', role: 'dialog', tabIndex: -1, 'aria-modal': 'true', 'aria-labelledby': 'help-title' },
      h('header', { class: 'help-head' },
        h('div', null, h('p', { class: 'eyebrow' }, 'How to play'), h('h2', { id: 'help-title' }, 'The warden’s round')),
        closeButton),
      h('div', { class: 'help-body', tabIndex: 0, role: 'region', 'aria-label': 'Four moves and words worth knowing' },
        tools, steps, time, h('p', { class: 'label' }, 'Words worth knowing'), words)));
  open = veil;
  document.body.append(veil);
  document.addEventListener('keydown', esc);
  window.addEventListener(ROUTE_EVENT, close);
  holdFocus(veil, closeButton);
}
