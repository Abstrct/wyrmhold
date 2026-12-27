/* Practice has its own roster, clock and camera. It cannot enqueue rites. */
import './brood.css';
import { h } from '../core/dom';
import { mark, url } from '../core/nav';
import { brood, BROODS, type Brood } from '../game/brood';
import type { Ambit } from '../data/catalogue';
import type { OwnedStruct } from '../game/empire';
import { beastName, REALM_OF_AMBIT, REALM_NAME } from '../lore';
import { icon, ICON, hearts } from '../ui/frame';
import { portrait } from '../ui/portrait';
import { glyph } from '../ui/glyphs';
import { openSky, paintedSky, keepFramed } from '../ui/world';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';

const rewind = 'M3 11a9 9 0 1 1 2 7M3 4v7h7';
const share = 'M8 8H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-3M12 15V2m-5 5 5-5 5 5';
const pack = (list: OwnedStruct[]) => list.filter(s => !s.destroyed).map(s => ({
  id: s.id, type: s.typeId, label: beastName(s.typeId), realm: REALM_OF_AMBIT[s.ambit as Ambit],
}));
const savedKey = 'wyrmhodl.brood.v1.';
function best(id: string) {
  try { return Math.min(3, Math.max(0, Math.floor(Number(localStorage.getItem(savedKey + id))) || 0)); }
  catch { return 0; }
}

export function borrowedBrood(ctx: Ctx): Screen {
  let state = brood(ctx.param), picked = 0, busy = false, version = 0;
  let watching: number[] | null = null, saved = state, slowFlight = 0;
  const canvas = h('canvas', { 'aria-label': 'Practice battlefield. Select a blow below or tap a beast.' });
  const sceneBox = h('div', { class: 'stage' }, canvas);
  const heading = h('h1', { class: 'display' }, 'The Borrowed Brood');
  const shareBtn = h('button', { type: 'button', class: 'bb-tool bb-share', 'aria-label':'Challenge a friend', title: 'Copy a fresh challenge link', onclick: copy },
    icon(share), h('span', null, 'Challenge a friend'));
  const link = h('input', { type: 'text', readOnly: true, hidden: true, 'aria-label': 'Challenge link', onfocus: () => link.select() });
  const select = h('select', { 'aria-label': 'Practice battle', onchange: () => start(select.value) });
  const head = h('header', { class: 'bb-bar' },
    h('a', { href: '/', 'aria-label': 'Return to the Gate' }, h('img', { width: 36, height: 36, alt: '', src: import.meta.env.BASE_URL + 'img/crest.svg' })),
    h('div', { class: 'bb-name' }, h('span', { class: 'eyebrow' }, 'Practice · No stakes'), heading),
    select, shareBtn, h('a', { href: '/skirmish', class: 'bb-tool', 'aria-label': 'Leave practice for Skirmish', title: 'Leave practice' }, icon(ICON.close)));
  const feedback=h('span',{class:'bb-copied',role:'status'});
  let copyTimer=0;
  const stage = h('section', { class: 'bb-sky', 'aria-label': 'The battle' }, sceneBox,feedback,
    h('span',{class:'bb-dream'},'Practice · No stakes'));
  const count = h('span', { class: 'eyebrow' });
  const call = h('h2', { tabindex: '-1' });
  const note = h('p');
  const summary = h('div', { class: 'bb-summary', role: 'status', 'aria-atomic': 'true' }, count, call, note);
  const moves = h('div', { class: 'bb-moves' });
  const footer = h('div', { class: 'bb-acts' });
  const controls = h('section', { class: 'bb-deck', 'aria-label': 'Battle decisions' }, summary, moves, footer);
  const el = h('main', { class: 'screen bb' }, head, link, stage, controls);
  let scene: ReturnType<typeof mountScene<any>> | undefined;
  const timing = new Set<number>();
  function later(ms: number, f: () => void) {
    const v = version;
    const key = window.setTimeout(() => { timing.delete(key); if (version === v) f(); }, ms);
    timing.add(key);
  }
  function stop() {
    clearTimeout(slowFlight);
    version++;
    clearTimeout(copyTimer);
    feedback.textContent='';
    link.hidden=true;
    timing.forEach(t => clearTimeout(t));
    timing.clear();
    scene?.dispose();
    scene = undefined;
  }
  function options() {
    select.replaceChildren(...BROODS.map((c,i) => h('option', { value: c.id }, (i+1) + ' · ' + c.title + ' ' + '★'.repeat(best(c.id)))));
    select.value = state.challenge.id;
  }
  async function copy() {
    const address = new URL(url('/brood/' + state.challenge.id), location.origin).href;
    const v=version;
    try {
      await navigator.clipboard.writeText(address);
      if(v!==version)return;
      feedback.textContent='Link copied. Your friend starts at the first blow.';
      clearTimeout(copyTimer);
      copyTimer=window.setTimeout(()=>{feedback.textContent='';},3400);
    } catch {
      if(v!==version)return;
      link.value = address; link.hidden = false; link.focus(); link.select();
    }
  }
  link.onblur = () => { link.hidden = true; };
  function paintSky() {
    const ctl = scene?.get();
    const gap = openSky(canvas, {});
    if (!gap) return;
    const choice = busy ? undefined : state.choices[picked];
    const verdict = !busy && !watching && state.status !== 'play';
    const victor = verdict ? (state.status === 'won' ? state.ours : state.theirs)[0] : undefined;
    if (sceneBox.classList.contains('no-world')) {
      if (victor) paintedSky(canvas, gap, victor.typeId);
      else paintedSky(canvas, gap, choice?.a.typeId ?? state.last?.attackerType, choice?.t.typeId ?? state.last?.shots[0]?.targetType);
    }
    if (!ctl) return;
    const d = gap.cw < gap.ch ? 128 : 82;
    ctl.frame(gap.dx, gap.dy, Math.max(.76, 61 / gap.w * gap.ch / (.689*d), 36 / (.689*d)), gap);
    ctl.mark('a', choice?.a.id ?? (state.status==='won' ? victor?.id : null) ?? null);
    ctl.mark('t', choice?.t.id ?? (state.status==='lost' ? victor?.id : null) ?? null);
    ctl.mark('g', choice?.f.guard?.id || null);
  }
  const framer = keepFramed(paintSky, stage);
  const observer = new MutationObserver(() => {
    if (sceneBox.classList.contains('no-world')) { if (busy) finish(); paintSky(); }
  });
  observer.observe(sceneBox, { attributes: true, attributeFilter: ['class'] });
  function mount() {
    const i = BROODS.findIndex(c => c.id === state.challenge.id);
    scene = mountScene(canvas, c => K.skirmish(c, {
      ours: pack(state.ours), theirs: pack(state.theirs),
      oursIsle: '2-' + (17+i*3), theirsIsle: '2-' + (53+i*9),
      onPick(id: string) {
        if (busy || watching || !id) return;
        const opts = state.choices.map((m,j) => m.a.id === id || m.t.id === id ? j : -1).filter(j => j>=0);
        if (opts.length) choose(opts.find(j => j>picked) ?? opts[0]);
      },
    }), () => framer.soon());
    paintSky();
  }
  function start(id: string, replay?: number[]) {
    stop();
    state = brood(id);
    picked = 0; busy = false; watching = replay ?? null;
    if (!replay) mark('/brood/' + state.challenge.id);
    mount(); draw();
    if (replay) later(800, advance);
  }
  function choose(i: number) {
    picked = i;
    for (const [j,b] of Array.from(moves.children).entries()) b.setAttribute('aria-pressed', String(j === i));
    const m = state.choices[i];
    const target = m.f.guard ?? m.t;
    const name = (s:OwnedStruct) => s.typeId===1?'Wyrm':beastName(s.typeId);
    const shift = (s:OwnedStruct,dmg:number) => s.health+' → '+Math.max(0,s.health-dmg)+' ♥';
    const intercepted = m.f.back.filter(r=>r.why==='guard').reduce((n,r)=>n+r.dmg,0)>=m.a.health;
    note.replaceChildren(
      h('span',{class:'bb-damage'},intercepted?'Guard strikes first':(m.f.guard?'Guard · ':'')+name(target)+' '+shift(target,m.f.dmg.min)),
      h('span',{class:m.f.backMax?'bb-danger':'bb-safe'},m.f.backMax?'Your '+name(m.a)+' '+shift(m.a,m.f.backMax):'No reply'));
    paintSky();
  }
  function button(label: string, on: () => void, cls = '', symbol?: string) {
    return h('button', { type: 'button', class: 'btn ' + cls, onclick: on }, symbol && icon(symbol, 16), label);
  }
  function draw() {
    const { challenge: c, status, path } = state;
    const i = BROODS.findIndex(b => b.id === c.id);
    const won = status === 'won';
    el.dataset.phase = busy ? 'striking' : watching ? 'replay' : status;
    options();
    count.textContent = (watching ? 'Replay' : 'Fell their Wyrm') + ' · Blow ' + Math.max(1, Math.min(c.limit, path.length + (busy || status !== 'play' ? 0 : 1))) + ' of ' + c.limit;
    moves.replaceChildren(); footer.replaceChildren();
    if (busy || watching) {
      call.textContent = state.last ? beastName(state.last.attackerType) + ' strikes' : c.title;
      note.textContent = state.line;
      footer.append(button(watching ? 'End replay' : 'Skip flight', skip, 'bb-skip', ICON.arrow));
    } else if (status === 'play') {
      call.textContent = state.line || c.lesson;
      moves.append(...state.choices.map((m,j) => {
        const side = (s: OwnedStruct) => h('span', { class: 'bb-beast' }, portrait(s.typeId, 42),
          h('span', { class: 'bb-hp', 'aria-label': s.health + ' hearts' }, hearts(s.health, s.type!.maxHealth)));
        return h('button', { type: 'button', class: 'bb-move', onclick: () => choose(j), 'aria-pressed': String(j === picked) },
          side(m.a), h('span', { class: 'bb-label' }, h('b', null, m.label),
          h('small', null, REALM_NAME[REALM_OF_AMBIT[m.a.ambit as Ambit]], ' → ', REALM_NAME[REALM_OF_AMBIT[m.t.ambit as Ambit]])), side(m.t));
      }));
      choose(picked);
      const unleash = button('Unleash', () => strike(picked), 'gold bb-fire');
      unleash.prepend(glyph('skirmish', 22));
      footer.append(unleash);
      if (path.length) footer.append(button('Restart', () => start(c.id), 'ghost', rewind));
    } else {
      if (won && state.stars > best(c.id)) {
        try { localStorage.setItem(savedKey + c.id, String(state.stars)); } catch { /* optional local record */ }
        options();
      }
      const lost = brood(c.id).ours.reduce((n,b,j)=>n+b.health-state.ours[j].health,0);
      count.replaceChildren(won?h('span',{class:'bb-stars','aria-label':state.stars+' stars'},'★'.repeat(state.stars)+'☆'.repeat(3-state.stars)):'The dream breaks');
      call.textContent = won ? (state.stars===3?'Flawless victory':'Their Elder Wyrm falls') : 'Try a different blow';
      note.textContent = won?path.length+' blows · '+lost+(lost===1?' heart lost':' hearts lost'):state.line;
      const history=h('ol',{class:'bb-trail','aria-label':'Your blows'}, ...path.map((index,j)=>{
        const blow=brood(c.id,path.slice(0,j)).choices[index];
        return h('li',null, h('span',null, String(j+1)), portrait(blow.a.typeId,26), blow.label);
      }));
      moves.append(h('div',{class:'bb-recap'},
        h('p', { class: 'bb-lesson' }, portrait('ysolde',42),
          won ? (state.stars === 3 ? ['“A fine first flight. Now try a guard with stone for skin.”','“Stone cracks. Next, watch the skies and the Deeps at once.”','“A clean sky, and every beast home. I knew I could trust you.”'][i] : 'Keep every beast standing for two stars. Come home unwounded for three.') : c.lesson),
        history,
        h('div',{class:'bb-map'},...BROODS.map((b,j)=>h('button',{type:'button','aria-current':i===j?'step':null,
          'aria-label':b.title+' · '+best(b.id)+' stars', onclick:()=>start(b.id)},portrait([12,9,7][j],32),
          h('span',null,'★'.repeat(best(b.id))+'☆'.repeat(3-best(b.id))))))));
      footer.append(button('Replay', () => { saved = state; start(c.id, path); }, 'bb-replay', rewind),
        button('Try again', () => start(c.id), won ? 'bb-again' : 'gold bb-again'));
      if (won) footer.append(i+1 < BROODS.length ? button('Next battle', () => start(BROODS[i+1].id), 'gold bb-next', ICON.arrow)
        : h('a', { class: 'btn gold', href: '/hold' }, 'Visit the Hold'));
    }
    controls.scrollTop = 0;
    framer.soon();
  }
  function skip() {
    stop();
    if (watching) { state = saved; watching = null; }
    busy = false;
    mount(); draw();
    call.focus({ preventScroll: true });
  }
  function advance() {
    if (!watching) return;
    const pick = watching[state.path.length];
    if (pick == null || !state.choices[pick]) { watching = null; draw(); return; }
    strike(pick);
  }
  function finish() {
    if (!busy) return;
    clearTimeout(slowFlight);
    busy = false;
    scene?.get()?.engage();
    draw();
    paintSky();
    call.focus({ preventScroll: true });
    if (watching) later(860, advance);
  }
  function strike(i: number) {
    if (busy || !state.choices[i]) return;
    busy = true;
    const before: Brood = state, v = version;
    state = brood(state.challenge.id, [...state.path, i]);
    picked = 0;
    draw();
    const b = state.last!, sh = b.shots[0], ctl = scene?.get();
    if (!ctl || !sh || !canvas.classList.contains('awake') || sceneBox.classList.contains('no-world')) {
      if (sh?.targetFelled) ctl?.fell(sh.targetId);
      if (sh?.blockerFelled) ctl?.fell(sh.blockerId);
      if (b.attackerFelled) ctl?.fell(b.attackerId);
      later(420, () => { if (!ctl && scene?.get()) { stop(); mount(); } finish(); });
      return;
    }
    // The verdict is already known. On a software renderer the flight
    // clock can crawl, or stop on context loss. Keep the same turn and
    // let the player finish the match (including replays) in the still sky.
    const rescue=()=>{
      if (!busy || version!==v) return;
      if(document.hidden){slowFlight=window.setTimeout(rescue,6000);return;}
      stop();
      sceneBox.classList.add('no-world');
      finish();
    };
    slowFlight=window.setTimeout(rescue,7500);
    const who = sh.blockerId || sh.targetId;
    const shift = ctl.engage(b.attackerId, sh.targetId, sh.blockerId || null);
    const after = (s: number, fn: () => void) => ctl.after(s, () => { if (v === version && busy) fn(); }, Math.min(s,.35));
    const guard = before.theirs.find(s => s.id === sh.blockerId);
    note.textContent = guard ? beastName(guard.typeId) + ' steps between them!' : 'The blow flies toward ' + beastName(sh.targetType) + '.';
    const answer = (j: number) => {
      const r = j < sh.counters.length ? sh.counters[j] : j > sh.counters.length && sh.back && j === sh.counters.length + 1 ? { by:sh.targetId, dmg:sh.back } : null;
      if (j === sh.counters.length && sh.hits) {
        fly();
        return;
      }
      if (!r) {
        if (b.attackerFelled) ctl.fell(b.attackerId);
        after(b.attackerFelled || sh.targetFelled || sh.blockerFelled ? 1.2 : .55, finish);
        return;
      }
      const foe = before.theirs.find(s => s.id === r.by);
      call.textContent = (foe ? beastName(foe.typeId) : 'The guard') + (j < sh.counters.length ? ' intercepts' : ' strikes back');
      note.textContent = 'Your ' + beastName(b.attackerType) + ' takes ' + r.dmg + (r.dmg === 1 ? ' heart.' : ' hearts.');
      ctl.strike(r.by, b.attackerId, { color: 0xb9a1ff, dur: .53, done() {
        if (v !== version || !busy) return;
        ctl.pop(b.attackerId, '−' + r.dmg, 'back'); ctl.jolt(b.attackerId);
        note.textContent = state.line;
        after(.27, () => answer(j+1));
      } });
    };
    const fly = () => {
      call.textContent = beastName(b.attackerType) + ' strikes';
      note.textContent = guard ? beastName(guard.typeId) + ' takes the blow!' : 'The blow flies toward ' + beastName(sh.targetType) + '.';
      ctl.strike(b.attackerId, who, { guided: b.guided, miss: sh.evaded, dur: .73, done() {
      if (v !== version || !busy) return;
      ctl.pop(who, sh.evaded ? 'Evaded' : '−' + sh.damage, sh.blockerId ? 'guard' : 'hit');
      if (sh.blockerId) ctl.pop(sh.targetId, 'Guarded', 'guard');
      note.textContent = state.line;
      if (!sh.evaded) { ctl.shake(sh.targetFelled ? 1 : .32); ctl.jolt(who); }
      if (sh.targetFelled || sh.blockerFelled) after(.3, () => ctl.fell(who));
      after(.34, () => answer(sh.counters.length + 1));
      } });
    };
    after(shift ? .46 : .1, () => answer(0));
  }
  return { el, enter() { draw(); mount(); }, leave() { stop(); observer.disconnect(); framer.dispose(); } };
}
