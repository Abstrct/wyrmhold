import { audio } from '../core/audio';
import { h } from '../core/dom';
import { lore } from '../lore';
import { icon } from '../ui/frame';
import { seatBanners } from '../ui/omens';
import { portrait } from '../ui/portrait';
import type { Tale } from './catalogue';
import type { Game, Hearth, Reading } from './game';
import { clamp, circle, glint } from './ink';
import { dawn, recall, record, save, session, type Tape } from './play';

const hz = { pluck:548, good:748, great:1024, miss:147, warn:260, step:380 };
const keys: Record<string,string> = {Space:'Space',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Enter:'↵'};
function button(label:string, act:()=>void, style='hg-sub') {
  // If the menu replaces a held key, a phone may send the release AND
  // its click to a new button under the thumb. Keyboard clicks have no count.
  let pressed=false;
  return h('button',{class:style,type:'button',
    onpointerdown:()=>{ pressed=true; },
    onpointercancel:()=>{ pressed=false; },
    onclick:(e:MouseEvent)=>{
      if (e.detail && !pressed) return;
      pressed=false;
      act();
    },
  },label);
}
const update = (el:HTMLElement,value:string) => { if (el.textContent!==value) el.textContent=value; };

function portraits(redraw:()=>void): Hearth['portrait'] {
  const sheets=new Map<string,HTMLImageElement>();
  return (c,id,x,y,d)=>{
    const name=id===5?'harpy':id<=12?'beasts':'hallows';
    let sheet=sheets.get(name);
    if (!sheet) {
      sheet=new Image();
      sheets.set(name,sheet);
      sheet.onload=redraw;
      sheet.src=import.meta.env.BASE_URL+'img/'+name+'.webp';
    }
    c.save();
    circle(c,x,y,d/2,'#1c1420','#ecd198',3);
    if (sheet.naturalWidth) {
      c.clip();
      const i=(id-1)%12;
      const w=sheet.naturalWidth/4, v=sheet.naturalHeight/3;
      if (id===5) c.drawImage(sheet,x-d/2,y-d/2,d,d);
      else c.drawImage(sheet,(i%4)*w,Math.floor(i/4)*v,w,v,x-d/2,y-d/2,d,d);
    }
    c.restore();
  };
}

export function arena(root:HTMLElement,tale:Tale,game:Game,warden:string,art:HTMLElement,back:HTMLElement,hold:HTMLElement) {
  const canvas=h('canvas',{tabIndex:0,'aria-label':tale.title+'. '+game.goal});
  const c=canvas.getContext('2d')!;
  const board=h('div',{class:'hg-board'},art,canvas);
  const menu=h('div',{class:'hg-menu'});
  const score=h('b'), detail=h('span'), stars=h('span',{class:'hg-stars'});
  const tip=h('p',{class:'hg-tip'}), rival=h('span',{class:'hg-rival'});
  const actions=h('div',{class:'hg-actions'});
  const stats=h('div',{class:'hg-score'},h('div',null,score, stars),detail);
  const buttons=new Map<string,HTMLButtonElement>();
  const pause=button('Pause',()=>pauseGame(),'hg-sub hg-pause');
  const help=button('How to play',()=>instructions());
  const sound=button('',()=>{
    muted=!muted; soundText();
    try { localStorage.setItem('wyrmhold.hearth.quiet',muted?'yes':'no'); } catch { /* session only */ }
    artKit.sound('pluck');
  });
  let muted=false;
  try { muted=localStorage.getItem('wyrmhold.hearth.quiet')==='yes'; } catch { /* default */ }
  function soundText() {
    sound.replaceChildren(icon(muted?'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6':'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12',17));
    sound.setAttribute('aria-label',muted?'Enable game sounds':'Mute game sounds');
    sound.title=sound.getAttribute('aria-label')!;
  }
  soundText();
  const notices=h('div',{class:'hg-notices'});
  const title=h('div',{class:'hg-name'},notices,portrait(tale.type,51),h('div',null,
    h('div',{class:'hg-kicker'},lore(tale.type).name),h('h1',null,tale.title)));
  const rail=h('section',{class:'hg-rail'},h('nav',null,back,hold,sound),title,stats,menu);
  const table=h('div',{class:'hg-table'},board,rail);
  root.replaceChildren(table);
  const slug=tale.slug;
  let day=dawn(), book=record(warden,slug,day);
  let best=recall(warden,slug,book,game), last:Tape|undefined, chase=false;
  let phase:'ready'|'playing'|'paused'|'finished'='ready';
  let watching=false, how=false, closed=false;
  let frame=0, stamp=0, bank=0, finishLine='', outcome='';
  const artKit:Omit<Hearth,'random'>={
    reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
    portrait:portraits(()=>{ if (!closed) draw(); }),
    sound(cue){ if (!muted && !watching) audio.bell(hz[cue],cue==='step'?.035:.095,cue==='great'?.8:.29); },
  };
  let play=session(game,slug,day,artKit), ghost:typeof play|undefined;
  let echo:Reading|undefined;
  function draw() {
    c.save();
    c.setTransform(canvas.width/600,0,0,canvas.height/600,0,0);
    c.clearRect(0,0,600,600);
    play.run.draw(c);
    if (echo?.echo && !echo.done) {
      const [x,y]=echo.echo;
      circle(c,x,y,17,'#aaddff44','#c3f3fc',2);
      glint(c,x,y,9,'#e0ffff');
    }
    c.restore();
  }
  function size() {
    if (closed) return;
    const side=Math.min(1400,Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2)));
    if (side && (canvas.width!==side || canvas.height!==side)) {
      canvas.width=canvas.height=side;
      draw();
    }
  }
  const observer=new ResizeObserver(size);
  observer.observe(board);
  void document.fonts.ready.then(()=>{ if (!closed) draw(); });

  const held=new Map<string,string>();
  let finger:number|undefined;
  function key(source:string, id?:string) {
    if (phase!=='playing' || watching) return;
    const prev=held.get(source);
    if (id===prev) return;
    held.delete(source);
    const others=new Set(held.values());
    if (prev && !others.has(prev)) play.input({kind:'release',key:prev,x:0,y:0});
    if (id) {
      if (!others.has(id)) play.input({kind:'press',key:id,x:0,y:0});
      held.set(source,id);
    }
  }
  function release() {
    if (finger!==undefined) play.input({kind:'cancel',x:0,y:0,key:''});
    finger=undefined;
    for (const source of held.keys()) key(source);
    held.clear();
  }
  function pointer(e:PointerEvent,kind:'down'|'move'|'up'|'cancel') {
    if (phase!=='playing' || watching) return;
    if (kind==='down') {
      if (finger!==undefined || e.button!==0) return;
      finger=e.pointerId;
      canvas.setPointerCapture(finger);
    }
    if (e.pointerId!==finger) return;
    e.preventDefault();
    const r=canvas.getBoundingClientRect();
    play.input({kind,x:clamp((e.clientX-r.left)*600/r.width,0,600),y:clamp((e.clientY-r.top)*600/r.height,0,600),key:''});
    if (kind==='up' || kind==='cancel') finger=undefined;
  }
  canvas.onpointerdown=e=>pointer(e,'down');
  canvas.onpointermove=e=>pointer(e,'move');
  canvas.onpointerup=e=>pointer(e,'up');
  canvas.onlostpointercapture=canvas.onpointercancel=e=>pointer(e,'cancel');
  table.oncontextmenu=e=>{ if (board.contains(e.target as Node) || actions.contains(e.target as Node)) e.preventDefault(); };

  for (const {id,label,codes} of game.controls) {
    const code=codes[0];
    const b=h('button',{type:'button',class:'hg-key','data-key':id},h('span',null,label),
      code ? h('kbd',null,keys[code] || code.replace(/^(Key|Digit)/,'')) : null);
    b.onpointerdown=e=>{
      if (e.button!==0 || b.getAttribute('aria-disabled')==='true') return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      key('#'+e.pointerId,id);
    };
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>key('#'+e.pointerId);
    b.onclick=e=>{ if (!e.detail && b.getAttribute('aria-disabled')!=='true') { key('assist',id); key('assist'); } };
    buttons.set(id,b);
    actions.append(b);
  }
  function onKey(e:KeyboardEvent) {
    if (table.inert || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.veil')) return;
    if (e.code==='Escape' && e.type==='keydown') {
      if (e.repeat) return;
      if (how) show();
      else if (phase==='playing') pauseGame();
      else if (phase==='paused') resume();
      return;
    }
    if (phase!=='playing' || watching) return;
    const ctrl=game.controls.find(b=>b.codes.includes(e.code));
    if (!ctrl) return;
    e.preventDefault();
    if (!e.repeat) key(e.code,e.type==='keydown'?ctrl.id:undefined);
  }

  function hud(r:Reading) {
    update(score,r.score.toLocaleString());
    update(detail,r.detail);
    const marks='★'.repeat(r.stars)+'☆'.repeat(3-r.stars);
    if (stars.textContent!==marks) {
      stars.textContent=marks;
      stars.setAttribute('aria-label',r.stars+' of 3 stars');
    }
    update(tip,r.tip);
    update(rival,echo?'Echo  ·  '+echo.score.toLocaleString():'');
    for (const {id,label} of game.controls) {
      const b=buttons.get(id)!;
      update(b.firstElementChild as HTMLElement,r.labels?.[id] ?? label);
      b.classList.toggle('lit',!!r.active?.includes(id));
      const dim=String(!!r.disabled?.includes(id));
      if (b.getAttribute('aria-disabled')!==dim) b.setAttribute('aria-disabled',dim);
    }
  }
  function turn(now:number) {
    if (closed || phase!=='playing') return;
    // Safari can stall while its toolbar changes size. Discard the gap.
    // Only actually leaving the page or turning the device pauses play.
    if (stamp && now-stamp<=250) bank+=Math.max(0,now-stamp);
    stamp=now;
    while (bank>=1000/60) {
      bank-=1000/60;
      play.step();
      if (ghost && !echo?.done) { ghost.step(); echo=ghost.run.read(); }
      if (play.run.read().done) {
        finish();
        return;
      }
    }
    draw(); hud(play.run.read());
    frame=requestAnimationFrame(turn);
  }
  function fresh() {
    if (day===dawn()) return;
    day=dawn();
    book=record(warden,slug,day);
    best=recall(warden,slug,book,game);
    last=undefined; chase=false;
  }
  function start(replay?:Tape) {
    const ready=phase==='ready' && day===dawn() && !replay;
    if (!replay) fresh();
    watching=!!replay;
    // The opening pose is already a playable round at tick zero. Keep
    // the painted mural and other finished artwork on the first tap.
    if (!ready) play=session(game,slug,day,artKit,replay);
    ghost=!watching && chase && best ? session(game,slug,day,{...artKit,sound(){}},best) : undefined;
    echo=ghost?.run.read(); bank=0;
    resume();
  }
  function resume() {
    phase='playing'; stamp=0;
    show();
    canvas.focus({preventScroll:true});
    frame=requestAnimationFrame(turn);
  }
  function pauseGame() {
    if (phase!=='playing') return;
    cancelAnimationFrame(frame);
    release();
    phase='paused'; show();
  }
  function finish() {
    const result=play.run.read();
    held.clear(); finger=undefined;
    phase='finished';
    if (watching) {
      finishLine='Echo complete'; outcome='Replays leave your record untouched.';
    } else {
      last=play.tape();
      const saved=save(warden,slug,day,result,last);
      finishLine=saved.won ? (book.today ? 'New daily best' : 'First score of the day') : 'Round complete';
      book=saved.book;
      if (saved.won) best=last;
      outcome=!saved.stored ? 'Score for this visit only.' :
        saved.won && !saved.kept ? 'Score kept. No room for this echo.' : '';
    }
    show();
  }
  function instructions() {
    pauseGame();
    how=true;
    table.dataset.phase='help';
    menu.replaceChildren(h('div',{class:'hg-help'},h('h2',null,'How to play'),
      game.help.map(t=>h('p',null,t)),h('p',{class:'hg-fine'},'A new challenge at midnight UTC. Scores and replays stay on this device.')),
      button('Back',()=>show(),'btn gold'));
    menu.querySelector('button')?.focus({preventScroll:true});
  }
  function show() {
    how=false;
    table.dataset.phase=phase;
    const primary=(text:string,f:()=>void)=>button(text,f,'btn gold');
    const row=(...items:(HTMLElement|false|undefined)[])=>h('div',{class:'hg-tools'},items);
    const recordLine=h('div',{class:'hg-record'},h('span',null,'Today ',h('b',null,book.today?.score.toLocaleString()??'—')),
      h('span',null,'Best ever ',h('b',null,book.attempts||book.best ? book.best.toLocaleString():'—')));
    if (phase==='playing') {
      menu.replaceChildren(tip,watching?h('div',{class:'hg-kicker'},'Watching an echo'):actions,
        row(pause,rival,watching?button('End replay',()=>{ pauseGame(); phase='finished'; finishLine='Replay stopped'; outcome=''; show(); }):help));
    } else if (phase==='paused') {
      menu.replaceChildren(h('h2',null,'By the fireside'),tip,primary('Resume',resume),row(help,button('Start over',()=>start())));
    } else {
      const ready=phase==='ready';
      const echoSwitch=button(chase?'Echo on':'Echo off',()=>{
        chase=!chase; show();
      });
      echoSwitch.title='Play alongside your best run today';
      echoSwitch.setAttribute('aria-pressed',String(chase));
      const replay=ready?best:last||best;
      menu.replaceChildren(...(ready?[h('p',{class:'hg-goal'},game.goal)]:[
        h('h2',{role:'status'},finishLine),tip,...(outcome?[h('small',null,outcome)]:[])]),
        recordLine,primary(ready?'Begin':'Play again',()=>start()),
        row(help,replay && button(ready?'Watch best':'Replay',()=>start(replay)),best && echoSwitch));
    }
    hud(play.run.read()); draw();
    if (phase==='paused' || phase==='finished') menu.querySelector('button')?.focus({preventScroll:true});
  }
  const hide=()=>{ if (document.hidden) pauseGame(); };
  const landscape=matchMedia('(orientation: landscape)');
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('blur',pauseGame);
  landscape.addEventListener('change',pauseGame);
  window.addEventListener('keydown',onKey);
  window.addEventListener('keyup',onKey);
  size(); show();
  const releaseSeat=seatBanners(notices);
  function leave() {
    closed=true; releaseSeat(); cancelAnimationFrame(frame); observer.disconnect();
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('blur',pauseGame);
    landscape.removeEventListener('change',pauseGame);
    window.removeEventListener('keydown',onKey);
    window.removeEventListener('keyup',onKey);
  }
  return { warden, leave, wait(pending:boolean) {
    if (table.inert===pending) return;
    if (pending) pauseGame();
    table.inert=pending;
  } };
}
