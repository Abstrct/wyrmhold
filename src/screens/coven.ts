import './coven.css';
import { h } from '../core/dom';
import { topbar } from '../ui/frame';
import { glyph } from '../ui/glyphs';
import { HALLS } from '../pages';
import type { Ctx } from './types';

export function covenHall(ctx: Ctx) {
  const bar = topbar('/coven', ctx.oath);
  const roads = h('nav', { class:'hall-roads', 'aria-label':'Coven halls' },
    ...HALLS.map(([route, label, rune]) => h('a', { href:route, 'aria-current':route===ctx.route?'page':null }, glyph(rune,19), label)));
  const compact = h('select', { 'aria-label':'Coven hall', class:'hall-switch',
    onchange:()=>ctx.go(compact.value) }, ...HALLS.map(([route,label])=>h('option',{value:route},label)));
  compact.value=ctx.route;
  bar.el.querySelector('.nav-menu')?.after(compact);
  const content = h('main', { class:'hall-content' });
  const el = h('div', {class:'screen scrolls coven-hall'},
    h('div',{class:'hud hall-hud'},bar.el), roads, content);
  return { el, content, dispose:bar.dispose };
}
