/* A first look around the Hold: a light on each thing a new warden must find (the warband, the
 * meters, the rites, help, the guide). Arrow keys walk the stops. Escape ends it. */
import { h, holdFocus } from '../core/dom';
import { ROUTE_EVENT } from '../core/nav';
import { wallet } from '../wallet/wallet';

const KEY = 'wyrmhold.tour.hold';
const seen = () => { try { return localStorage.getItem(KEY) === 'seen'; } catch { return true; } };

interface Stop { sel: string; title: string; text: string }
const VISITOR_STOPS: Stop[] = [
  { sel: '.roster-panel', title: 'Your first beast', text: 'When your Elder Wyrm hatches, choose it here or on the isle to learn what it can do.' },
  { sel: 'nav.rites', title: 'Explore the sky', text: 'Visit other isles in the Sky Atlas. Swear the oath when you want a Hold of your own.' },
];
const STOPS: Stop[] = [
  { sel: '.roster-panel', title: 'Bound to you', text: 'Choose a beast or hallow here or on the isle to learn its powers.' },
  { sel: '.topbar .meters', title: 'Your meters', text: 'Tap your treasure, mana, breath or ward to see how to gain more.' },
  { sel: 'nav.rites', title: 'Rites', text: 'Summon a beast, ride out or raid. A greyed rite tells you why it has to wait.' },
];
const LAST_STOPS: Stop[] = [
  { sel: '.help-btn', title: 'Help, any time', text: 'Find the four moves and a glossary under the question mark.' },
  { sel: '.path', title: 'Ysolde', text: 'Ask your guide for the next step. “Show me” lights the way.' },
];

let running = false;
let requested = false;

export function holdTour() {
  // A guest can ask for a look around without taking the oath. The
  // meters and full set of rites appear only after they have a warden.
  const guest = !wallet.active?.playerId;
  if (running || (!requested && (guest || seen()))) return;
  const stops = [...(guest ? VISITOR_STOPS : STOPS), ...LAST_STOPS];
  requested = false;
  running = true;
  let i = 0;
  const hole = h('div', { class: 'tour-hole', 'aria-hidden': 'true' });
  const step = h('p', { class: 'tour-n' });
  const title = h('h3', { class: 'display' });
  const text = h('p', { class: 'tour-text' });
  const next = h('button', { type: 'button', class: 'btn gold small', onclick: () => go(i + 1) });
  const reading = h('div', { role: 'status', 'aria-atomic': 'true' }, step, title, text);
  const card = h('div', { class: 'tour-card glass', role: 'dialog', tabIndex: -1, 'aria-modal': 'true', 'aria-label': 'A first look around' },
    reading,
    h('div', { class: 'row between' },
      h('button', { type: 'button', class: 'btn ghost small', onclick: () => end() }, 'Skip'), next));
  const veil = h('div', { class: 'tour', onclick: (e: Event) => { if (!card.contains(e.target as Node)) go(i + 1); } }, hole, card);
  // Some engines still chain wheel input through a fixed backdrop.
  const scrollable = (target: EventTarget | null) => reading.scrollHeight > reading.clientHeight && reading.contains(target as Node);
  veil.addEventListener('wheel', e => { if (!e.ctrlKey && !scrollable(e.target)) e.preventDefault(); }, { passive: false });
  veil.addEventListener('touchmove', e => { if (e.touches.length === 1 && !scrollable(e.target)) e.preventDefault(); }, { passive: false });
  document.body.append(veil);
  holdFocus(veil, next, () => {
    const current = document.activeElement;
    if (current?.matches('.help-btn:focus-visible')) current.scrollIntoView({ block: 'nearest' });
  });
  // the first look speaks alone: the Hold's notices and hints wait until it is done
  document.body.classList.add('touring');
  // On a phone Ysolde moves out of the previous screen's toolbar and
  // into the Hold just after it mounts, shifting every row below her.
  const layout = new ResizeObserver(() => requestAnimationFrame(place));
  // Watch the words as well. At high text zoom the outer card may
  // already be at its height limit while its reading area keeps growing.
  for (const part of [card, title, text]) layout.observe(part);
  document.querySelectorAll('.hold-guide, .hold-screen .topbar, .hold-banner, .hold-omens').forEach(el => layout.observe(el));

  function place() {
    if (!veil.isConnected) return;
    const el = document.querySelector(stops[i].sel) as HTMLElement | null;
    if (!el?.offsetHeight) { go(i + 1); return; }
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    let r = el.getBoundingClientRect();
    const sideways = window.innerWidth <= 720 && window.innerHeight <= 440;
    const cw = Math.min(sideways ? 540 : 320, window.innerWidth - 24);
    card.style.width = `${cw}px`;
    card.style.maxHeight = '';
    let ch = card.offsetHeight;
    const fit = (room: number) => {
      if (ch + 27 <= room) return;
      // Enlarged type can leave less room than the normal card needs.
      // Scroll its text, keeping the controls and the target in reach.
      card.style.maxHeight = `${Math.max(140, Math.floor(room - 28))}px`;
      ch = card.offsetHeight;
    };
    // beside the light if there is room, else above or below it
    let x = r.right + 20, y = r.top;
    if (x + cw > window.innerWidth - 12) x = r.left - cw - 20;
    if (x < 12) {
      x = Math.max(12, Math.min(window.innerWidth - cw - 12, r.left + r.width / 2 - cw / 2));
      const below = innerHeight - r.bottom;
      if (below >= ch + 28 || (r.top < ch + 28 && !window.scrollY && r.top < below)) {
        fit(below);
        y = r.bottom + 16;
      } else {
        // A long roster can fill the phone. Keep its heading and first
        // rows lit below the card, even when centering left too little room.
        if (window.scrollY && r.top < ch + 28) {
          window.scrollBy({ top: r.top - ch - 28, behavior: 'instant' });
          r = el.getBoundingClientRect();
        }
        fit(r.top);
        y = r.top - ch - 16;
      }
    }
    reading.tabIndex = reading.scrollHeight > reading.clientHeight + 1 ? 0 : -1;
    const left = Math.max(3, r.left - 8), top = Math.max(3, r.top - 8);
    const right = Math.min(innerWidth - 3, r.right + 8), bottom = Math.min(innerHeight - 3, r.bottom + 8);
    Object.assign(hole.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    Object.assign(card.style, { left: `${x}px`, top: `${Math.max(12, Math.min(window.innerHeight - ch - 12, y))}px` });
  }
  function go(n: number) {
    if (n >= stops.length) { end(); return; }
    i = n;
    const s = stops[i];
    step.textContent = `A first look · ${i + 1} of ${stops.length}`;
    title.textContent = s.title;
    text.textContent = s.text;
    reading.scrollTop = 0;
    next.textContent = i === stops.length - 1 ? 'Got it' : 'Next';
    requestAnimationFrame(place);
    next.focus();
  }
  function end() {
    // Leave the full first look available after the oath.
    if (!guest) try { localStorage.setItem(KEY, 'seen'); } catch { /* once per visit then */ }
    layout.disconnect();
    veil.remove(); running = false; document.body.classList.remove('touring');
    window.removeEventListener('resize', place); document.removeEventListener('keydown', key, true); window.removeEventListener(ROUTE_EVENT, end);
  }
  const key = (e: KeyboardEvent) => {
    // a dialog opened over the tour keeps its own keys
    if (document.querySelector('.veil')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); go(i - 1); }
  };
  window.addEventListener('resize', place);
  document.addEventListener('keydown', key, true);
  window.addEventListener(ROUTE_EVENT, end);
  go(0);
}

/** A deliberate replay works even when this browser blocks storage. */
export function resetTour() { requested = true; }
