/* The few DOM helpers the ledger modules (borrowed from the ledger client) ask for,
 * dressed for Wyrmhodl: a herald's scroll for toasts and a sealed-oath dialog for confirms. */
import { speak } from '../lore';
import { url } from './nav';

type Kind = '' | 'player' | 'enemy' | 'warn' | 'receipt';
type Props = Record<string, unknown>;
type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    // custom properties (--dx) only take through setProperty; Object.assign drops them silently
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v as Record<string, string>)) { if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else (el.style as unknown as Record<string, string>)[sk] = sv; }
    else if (k === 'class') el.className = String(v);
    // a route ('/hold') becomes the site's address for it (core/nav.ts); '//host' and full URLs pass
    else if (k === 'href' && typeof v === 'string' && /^\/(?!\/)/.test(v)) el.setAttribute('href', url(v));
    else if (k in el && k !== 'list' && k !== 'form') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : String(c));
  };
  children.forEach(add);
  return el;
}

export function clear(el: Element) { while (el.firstChild) el.removeChild(el.firstChild); }

/** Screens rebuild as the ledger moves. Rebuild `box` without throwing away the keyboard focus:
 * the control that had it (known by data-key, aria-label or its words) gets it back. */
export function keepFocus(box: Element, rebuild: () => void) {
  const id = (e: Element) => ((e as HTMLElement).dataset?.key || e.getAttribute('aria-label') || e.textContent || '').trim();
  const a = document.activeElement;
  const had = a && a !== document.body && box.contains(a) && !(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) ? id(a) : null;
  rebuild();
  if (had == null || (document.activeElement && box.contains(document.activeElement))) return;
  const back = [...box.querySelectorAll('button, a[href], summary, select, [tabindex]')].find((e) => id(e) === had) as HTMLElement | undefined;
  back?.focus({ preventScroll: true });
}

/** iOS can pan the visual viewport over a full-height page when the
 * keyboard opens. Keep the active field inside the visible parchment,
 * without moving the page underneath or following pinch zoom. */
function fitKeyboard(veil: HTMLElement) {
  const viewport = window.visualViewport;
  if (!viewport || !veil.classList.contains('veil')) return;
  let frame = 0;
  function fit() {
    frame = 0;
    if (!viewport || !veil.isConnected) return;
    const raised = Math.abs(viewport.scale - 1) < .01 && viewport.height < innerHeight - 1;
    veil.style.top = raised ? viewport.offsetTop + 'px' : '';
    veil.style.height = raised ? viewport.height + 'px' : '';
    const field = document.activeElement;
    if (!raised || !field?.matches('input, textarea') || !veil.contains(field)) return;
    const pane = field.closest('.scroll');
    if (!pane) return;
    const box = pane.getBoundingClientRect(), r = field.getBoundingClientRect();
    if (r.top < box.top + 8 || r.height > box.height - 16) pane.scrollTop += r.top - box.top - 8;
    else if (r.bottom > box.bottom - 8) pane.scrollTop += r.bottom - box.bottom + 8;
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  veil.addEventListener('focusin', schedule);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    veil.removeEventListener('focusin', schedule);
  };
}

/** A modal veil keeps the keyboard: focus goes in (to `first`, else its first control), Tab wraps inside it,
 * Escape closes it, and closing gives focus back to whatever opened it. Call once the veil is in the page. */
export function holdFocus(veil: HTMLElement, first?: HTMLElement | null, closed?: () => void) {
  const stopFitting = fitKeyboard(veil);
  const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const controls = () => [...veil.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]')]
    .filter((e) => e.tabIndex >= 0 && !e.matches(':disabled') && !e.closest('[inert]') && e.getClientRects().length > 0);
  // Focus in the opening gesture, before a second key can reach the
  // page behind the dialog. This also lets the phone open its keypad.
  (first?.isConnected && first.getClientRects().length ? first : controls()[0])?.focus();
  veil.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); veil.remove(); return; }
    if (e.key !== 'Tab') return;
    const list = controls();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
    else if (!e.shiftKey && (i === -1 || i === list.length - 1)) { e.preventDefault(); list[0].focus(); }
  });
  new MutationObserver((_, mo) => {
    if (veil.isConnected) return;
    mo.disconnect();
    stopFitting?.();
    if (opener?.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true });
    closed?.();
  }).observe(document.body, { childList: true });
}

export function heraldTray(): HTMLElement {
  let t = document.getElementById('heralds');
  if (!t) { t = h('div', { id: 'heralds', role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  return t;
}

interface Herald {
  el: HTMLElement;
  n: number;
  hide: () => void;
  renew: () => void;
}
const heralds = new Map<string, Herald>();

/** Confirmed spending remains in the Chronicle. Retire only its brief
 * receipt on route changes. Warnings, attacks and retries stay available. */
export function dismissReceipts() {
  for (const note of heralds.values()) if (note.el.classList.contains('receipt')) note.hide();
  // Expiry releases the slot immediately, but its element can still be
  // fading for 360ms. Don't carry that last frame onto the next screen.
  document.querySelectorAll('#heralds .receipt[inert]').forEach(el => el.remove());
}

export function toast(text: string, kind: Kind = '', ms = 3600, action?: { label: string; run: () => void }) {
  const key = [kind, text, action?.label].join('|'), same = heralds.get(key);
  if (same && same.el.isConnected) {
    same.n++; same.renew();
    let badge = same.el.querySelector('.herald-n');
    if (!badge) { badge = h('b', { class: 'herald-n' }); same.el.prepend(badge); }
    badge.textContent = '×' + same.n;
    return;
  }
  // A replacement can arrive while the previous herald is fading, even
  // from the action itself. Only the owner of the timer can clear its slot.
  let timer: ReturnType<typeof setTimeout>;
  let hovering = false;
  const hide = (fade = false) => {
    clearTimeout(timer);
    if (heralds.get(key)?.el === el) heralds.delete(key);
    if (!fade) { el.remove(); return; }
    el.inert = true;
    el.classList.remove('on');
    setTimeout(() => el.remove(), 360);
  };
  const renew = () => {
    clearTimeout(timer);
    if (!hovering && !el.contains(document.activeElement))
      timer = setTimeout(() => hide(true), ms);
  };
  // A space keeps the spoken words separate from the action's name.
  const el = h('div', { class: `herald ${kind === 'receipt' ? 'player receipt' : kind}` }, h('span', { class: 'herald-text' }, speak(text)),
    action ? [' ', h('button', { type: 'button', onclick: () => { hide(); action.run(); } }, speak(action.label))] : null,
    h('button', { type: 'button', class: 'herald-close', 'aria-label': 'Dismiss message', onclick: () => hide() }));
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', () => queueMicrotask(() => { if (el.isConnected) renew(); }));
  el.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') { hovering = true; clearTimeout(timer); }
  });
  el.addEventListener('pointerleave', () => { hovering = false; if (!el.inert && el.isConnected) renew(); });
  const t = heraldTray();
  t.append(el);
  // Let a warden finish using a focused action even if several bells strike.
  while (t.children.length > 3) {
    const oldest = [...t.children].find(child => !child.contains(document.activeElement))!;
    const entry = [...heralds.values()].find(x => x.el === oldest);
    if (entry) entry.hide(); else oldest.remove();
  }
  heralds.set(key, { el, n: 1, hide: () => hide(), renew });
  renew();
  requestAnimationFrame(() => {
    if (!el.isConnected || el.inert) return;
    el.classList.add('on');
  });
}

/** Ask before a rite. `stay` names the safe answer ("Not now" unless given). With `safeFirst` the safe
 * answer is the bright button and holds the focus, and the rite is the quiet one: for a choice that loses
 * something for good. With `ok` null the box only tells, and the safe answer is the only one. Escape
 * always answers safe (main.ts looks for data-dismiss). */
export function confirmBox(title: string, text: string | string[], ok: string | null = 'Confirm', tone: 'player' | 'enemy' = 'enemy', o: { stay?: string; safeFirst?: boolean; literal?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (v: boolean) => { veil.remove(); resolve(v); };
    const bright = !!o.safeFirst || ok == null;
    const stay = h('button', { type: 'button', class: bright ? 'btn gold' : 'btn ghost', 'data-dismiss': '', onclick: () => done(false) }, speak(o.stay || 'Not now'));
    const go = ok == null ? null : h('button', { type: 'button', class: bright ? 'btn ghost' : `btn ${tone === 'enemy' ? 'ember' : 'gold'}`, onclick: () => done(true) }, speak(ok));
    const veil = h('div', { class: 'veil' },
      h('section', { class: 'scroll oath', role: 'dialog', 'aria-modal': 'true', 'aria-label': speak(title) },
        h('h2', null, speak(title)), ...(Array.isArray(text) ? text : [text]).map((t) => h('p', o.literal ? { 'data-raw':'' } : null, o.literal ? t : speak(t))),
        h('div', { class: 'row end' }, ...(bright ? [go, stay] : [stay, go]))));
    document.body.append(veil);
    // Escape and navigation both remove the veil. Settle an unanswered
    // question safely even if a route change removed its entire screen.
    holdFocus(veil, stay, () => resolve(false));
    // A long receipt opens on the signer and terms. Focus stays on the
    // safe answer, even when the controls are below the fold.
    if (o.literal && veil.firstElementChild) veil.firstElementChild.scrollTop=0;
  });
}
