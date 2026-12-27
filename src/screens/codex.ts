/* The Grimoire: the realm's own book. How the sky broke, what alpha is, every rite and what it
 * costs, every beast and hallow, and the laws of war — all in the realm's tongue. Numbers come
 * from the catalogue; no word here belongs to any other world. */
import { h } from '../core/dom';
import { portrait } from '../ui/portrait';
import type { Ctx, Screen } from './types';
import { topbar } from '../ui/frame';
import { STRUCT_TYPES } from '../data/catalogue';
import { markPath, resetPath } from '../ui/guide';
import { resetTour } from '../ui/tour';
import { HALLOW_COLOR, REALM_COLOR, REALM_NAME, WARD_CRAFT, fmtMana, lore, reachOf, slugOf } from '../lore';
import { TALE, THINGS, RITES, laws } from '../grimoire';
import { chantTime } from '../ui/chants';

export function codex(ctx: Ctx): Screen {
  const bar = topbar('/grimoire', ctx.oath, { meters: true });
  // The same table reflows into labelled rows on a phone. Keep the table roles
  // for browsers that drop them when a row is laid out with CSS grid.
  function table(kind: 'things' | 'rites' | 'beasts', heads: string[], rows: (string | Node)[][], cls: string[]) {
    const header = heads.map((x) => h('th', { scope: 'col', role: 'columnheader' }, x));
    const body = rows.map((r) => h('tr', { role: 'row' }, ...r.map((c, i) =>
      h('td', { class: cls[i] || '', role: 'cell' },
        (kind === 'beasts' && i >= 2 || kind === 'rites' && i === 1) && h('span', { class: 'codex-field', 'aria-hidden': 'true' }, heads[i]),
        c))));
    return h('div', { class: 'table-box' }, h('table', { class: 't codex-' + kind, role: 'table' },
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ...header)), h('tbody', { role: 'rowgroup' }, ...body)));
  }
  const slug = (t: string) => 'gr-' + t.toLowerCase().replace(/[^a-z]+/g, '-');
  function jump(to: HTMLElement | null) {
    if (!to) return;
    to.focus({ preventScroll: true });
    to.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
  const section = (title: string, ...kids: Node[]) => h('section', null,
    h('div', { class: 'codex-heading' },
      h('h2', { id: slug(title), class: 'display', tabIndex: -1 }, title),
      h('button', { type: 'button', class: 'linkish', onclick: () => jump(searchBar) }, '↑ Index')), ...kids);
  // the page is long: a row of quick jumps (buttons, since the hash is the router's)
  const jumps = h('nav', { class: 'row codex-jumps', 'aria-label': 'In the Grimoire' }, h('span', { class: 'label' }, 'Jump to'),
    ...['Things of the realm', 'Rites', 'Beasts and hallows', 'The laws of war', 'The warden’s oath'].map((t) =>
      h('button', { type: 'button', class: 'linkish', onclick: () => jump(document.getElementById(slug(t))) }, t)));
  const beasts = STRUCT_TYPES.map((t) => {
    const hallow = t.category === 'planet';
    const home = reachOf(t.possibleAmbit)[0];
    const realm = hallow ? 'Hallow' : t.id === 1 ? 'Every realm' : REALM_NAME[home];
    const color = hallow || t.id === 1 ? HALLOW_COLOR : REALM_COLOR[home];
    return [h('a', { href: `/bestiary/${slugOf(t.id)}`, class: 'codex-beast' }, portrait(t.id, 32), lore(t.id).name), h('span', { style: { color } }, realm),
      // the summoning chant as a time, the same one the Summon dialog and Incantations give
      String(t.maxHealth), fmtMana(t.passiveDraw), h('span', { title: `Chant length ${t.buildDifficulty.toLocaleString('en-US')}` }, chantTime(t.buildDifficulty)), WARD_CRAFT[t.unitDefenses] || '—'];
  });
  const query = h('input', { type: 'search', placeholder: 'Find a beast, rite or law…', 'aria-label': 'Search the Grimoire' });
  const matches = h('span', { class: 'muted', role: 'status' });
  const clear = h('button', { type: 'button', hidden: true, class: 'btn small', onclick: () => { query.value = ''; search(); query.focus(); } }, 'Clear');
  const searchBar = h('div', { class: 'field codex-find', role: 'search', tabIndex: -1 }, h('div', { class: 'row' }, query, clear), matches);
  const el = h('div', { class: 'screen scrolls codex-page' },
    h('div', { style: { padding: '12px clamp(12px, 2vw, 24px) 0' } }, bar.el),
    h('main', { class: 'codex' },
      h('div', { class: 'codex-hero' },
        h('div', null,
          h('p', { class: 'eyebrow' }, 'The Grimoire'),
          h('h1', { class: 'display', style: { fontSize: 'clamp(44px, 6vw, 76px)', marginTop: '10px' } }, 'Of alpha, and the broken sky'),
          h('div', { class: 'row', style: { marginTop: '14px' } },
            h('a', { class: 'btn small', href: '/prologue' }, 'Prologue'),
            h('button', { type: 'button', class: 'btn small ghost', onclick: () => { resetPath(); } }, 'Warden’s Path'),
            h('button', { type: 'button', class: 'btn small ghost', onclick: () => { resetTour(); ctx.go('/hold'); } }, 'Tour the Hold')),
          searchBar, jumps),
        h('div', { class: 'codex-wyrm', 'aria-hidden': 'true' })),
      ...TALE.map((p, i) => h('p', { class: i === 0 ? 'tale-first' : null, 'data-tut': i === 0 ? 'tale' : null, style: { maxWidth: '760px', fontSize: i ? '18px' : '21px', color: i ? '#cfc5dd' : 'var(--ink)', fontFamily: i ? undefined : 'var(--serif)' } }, p)),
      section('Things of the realm', table('things', ['Name', 'What it is'], THINGS, ['f', 'muted'])),
      section('Rites', table('rites', ['Rite', 'Breath', 'What it does'], RITES, ['f', 'mono', 'muted'])),
      section('Beasts and hallows', table('beasts', ['Name', 'Realm', 'Vigor', 'Mana', 'Chant', 'Ward-craft'], beasts, ['f'])),
      section('The laws of war', h('div', { class: 'grid-cards', style: { marginTop: '16px' } }, ...laws().map(([k, v]) => h('div', { class: 'card-btn', style: { cursor: 'default' } }, h('b', null, k), h('span', { class: 'muted', style: { fontSize: '15px' } }, v))))),
      section('The warden’s oath', h('ul', { style: { marginTop: '14px', paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '17px', color: '#ddd4ea' } },
        h('li', null, 'Your soulstone never leaves this browser. Wyrmhodl asks it to set its seal on a rite; it never sends it anywhere.'),
        h('li', null, 'No rite is spoken until you speak it, and the Hold watches the sky after every rite before it tells you what happened.'),
        h('li', null, 'Before every summoning, your spare mana is weighed. If the leylines cannot bear it, the circle is not offered.'),
        h('li', null, 'Summoning and plunder chants ripen with time, even while Wyrmhodl is closed, and are spoken the moment you return to them. Delving and brewing are sung only while it is open, and must land before the day turns. While it is open, Wyrmhodl chants on this device with its spare strength, so a lucky chant lands sooner; that work can warm a phone and drain it faster. “Chant gently” under Incantations uses less of it.')))));
  // Search the actual catalogue and rules on the page so retuned values stay in sync.
  const entries = [...el.querySelectorAll<HTMLElement>('.codex > p, tbody tr, .card-btn, section li')].map((node) => ({
    node, text: [node.closest('section')?.querySelector('h2')?.textContent, ...Array.from(node.childNodes, (c) => c.textContent)].join(' ').toLowerCase(),
  }));
  function search() {
    const terms = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const { node, text } of entries) {
      node.hidden = !terms.every((term) => text.includes(term));
      if (!node.hidden) count++;
    }
    el.querySelectorAll('section').forEach((s) => {
      s.hidden = !s.querySelector('tbody tr:not([hidden]), .card-btn:not([hidden]), li:not([hidden])');
    });
    jumps.hidden = !!terms.length;
    clear.hidden = !terms.length;
    matches.textContent = !terms.length ? '' : count ? `${count} ${count === 1 ? 'entry' : 'entries'} found` : 'No entries found. Try a shorter name.';
  }
  query.addEventListener('input', search);
  markPath('grimoire');
  return { el, title: 'Grimoire', leave: bar.dispose };
}
