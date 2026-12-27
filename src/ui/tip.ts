/* A name that follows the cursor over the 3D world, so the isle says what each thing is before
 * you click it. Mouse only: touch has no hover, and a tap selects anyway. */
import { h } from '../core/dom';

export function cursorTip(host: HTMLElement, { anchored = false } = {}) {
  const el = h('div', { class: anchored ? 'cursor-tip scene-tip' : 'cursor-tip', role: 'tooltip', hidden: true });
  // Busy scenes place their tip with their other labels. It stays with
  // the creature and can move aside for a nearby wing or a panel.
  if (!anchored) document.body.append(el);
  let x = 0, y = 0;
  const place = () => { el.style.left = `${Math.min(window.innerWidth - el.offsetWidth - 8, x + 16)}px`; el.style.top = `${y + 18}px`; };
  const mv = (e: PointerEvent) => { x = e.clientX; y = e.clientY; if (!el.hidden) place(); };
  if (!anchored) host.addEventListener('pointermove', mv);
  return {
    el,
    show(text: string | null, sub?: string, brief?: string) {
      if (!text) { el.hidden = true; return; }
      el.textContent = '';
      el.append(h('b', null, text), sub ? h('span', null, sub) : '');
      el.hidden = false;
      if (anchored) {
        el.dataset.brief = brief || '';
        el.style.visibility = 'hidden';
      } else place();
    },
    dispose() { host.removeEventListener('pointermove', mv); el.remove(); },
  };
}
