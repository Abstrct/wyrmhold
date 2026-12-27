import './hearth.css';
import { h } from '../core/dom';
import { empire, type PlayerState } from '../game/empire';
import { earned, games, hearthPath, type Tale } from '../hearth/catalogue';
import type { Game } from '../hearth/game';
import { dawn, record } from '../hearth/play';
import { arena } from '../hearth/arena';
import { lore, slugOf } from '../lore';
import { icon, ICON, sigil } from '../ui/frame';
import { portrait } from '../ui/portrait';
import { seatBanners } from '../ui/omens';
import { wallet } from '../wallet/wallet';
import type { Ctx, Screen } from './types';

const loaders = import.meta.glob<{default:Game}>([
  '../hearth/{amber,moon,carry,simmer,storm,tide,weave,dust,flame}.ts',
]);
const lock = 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2';
const back = 'M19 12H5m6-6-6 6 6 6';

function art(t: Tale) {
  return h('div',{class:'hg-art scene-'+t.art,'aria-hidden':'true'},h('div'));
}
const road = (href:string, name:string) => h('a',{class:'hg-road', href},icon(back,17),name);

function shelf(g: Tale, warden: string, day: string, open: boolean) {
  const book=record(warden,g.slug,day);
  return h('a',{class:'hg-tale'+(open?'':' shut'),href:hearthPath(g),style:{'--gleam':g.gold}},
    art(g),
    h('span',{class:'hg-rank'},open ? [icon(ICON.arrow,15),'Play'] : [icon(lock,14),'Sealed']),
    h('div',{class:'hg-legend'},
      h('div',{class:'hg-host'},portrait(g.type,33),lore(g.type).name),
      h('h2',null,g.title),
      h('div',{class:'hg-tale-foot'},book.today ?
        [h('b',{'aria-label':book.today.stars+' stars'},'★'.repeat(book.today.stars)+'☆'.repeat(3-book.today.stars)),
          ' Today’s best  ·  '+book.today.score.toLocaleString()] : g.pitch)));
}

// A slot and its occupant can arrive on separate reads. A missing
// response should pause a round, never erase it or unlock a new one.
function incomplete(home:PlayerState|null,tale:Tale) {
  if (!home || home.restored) return true;
  const host=tale.type<=12 ? home.fleet : home.planet?.Planet;
  if (!host) return !!(tale.type<=12 ? home.fleetId : home.planetId);
  return [host.space,host.air,host.land,host.water].some(row=>
    row?.some(id=>!!id && !home.structs.has(id)));
}

export function hearth(ctx: Ctx): Screen {
  // All text here is authored in the Hold's own words. Keep literal keys
  // and clues intact, even when a word has another meaning on the ledger.
  const el=h('main',{class:'screen hg','data-raw':''});
  const tale=games.find(g=>g.slug===ctx.param);
  let state='', cut: (()=>void) | undefined;
  let active:ReturnType<typeof arena> | undefined;
  const retry=(warden:string)=>h('button',{type:'button',class:'btn',onclick:()=>void empire.refresh(warden)},'Read the Hold again');
  function render(force=false) {
    const day=dawn();
    const warden=wallet.unlocked ? wallet.active?.playerId || '' : '';
    const home=empire.commander;
    const open=(g:Tale)=>earned(home,warden,g.type);
    const unlocked=games.filter(open);
    const waiting=!!warden && !!tale && !open(tale) && incomplete(home,tale);
    if (active && active.warden===warden) {
      active.wait(waiting);
      if (waiting) {
        if (!el.querySelector('.hg-await')) el.append(h('div',{class:'hg-await'},
          h('div',{class:'hg-cover'},h('p',{role:'status'},'Round paused while the Hold answers.'),retry(warden),road('/hearth','All nine'))));
        return;
      }
      el.querySelector('.hg-await')?.remove();
    }
    const stamp=JSON.stringify([warden,wallet.state,waiting,tale ? open(tale) : [day,unlocked.map(g=>g.slug)]]);
    if (!force && stamp===state) return;
    state=stamp;
    cut?.(); cut=undefined; active=undefined;
    const oath = h('button',{type:'button',class:'btn gold',onclick:()=>ctx.oath()},wallet.unlocked ? 'Find your isle' : 'Open soulstone');
    const hold = road('/hold','The Hold');
    const homeLink = road('/hearth','All nine');
    if (!tale) {
      const notices=h('div',{class:'hg-notices'});
      cut=seatBanners(notices);
      const stars=games.reduce((n,g)=>n+(record(warden,g.slug,day).today?.stars || 0),0);
      el.replaceChildren(h('div',{class:'hg-library'},
        h('header',null,hold,sigil(40),h('span',null,unlocked.length+' of 9 open')),
        h('h1',null,'Hearth Games',notices),
        h('p',{class:'hg-intro'},'When the watch is quiet, the Hold plays. Each beast or hallow below brings a game when its summoning is complete.'),
        h('div',{class:'hg-day'},warden ? [h('strong',null,'★ '+stars+' / 27'), 'stars today'] : oath,
          h('span',null,'Fresh games at midnight UTC')),
        h('div',{class:'hg-grid'},games.map(g=>shelf(g,warden,day,open(g)))),
        h('p',{class:'hg-fine'},'Free to play. Your best scores and echoes stay on this device. The games never spend breath or change your Hold.')));
      return;
    }
    const g=tale;
    el.style.setProperty('--gleam',g.gold);
    const host=lore(g.type);
    const foreground=h('div',{class:'hg-foreground'});
    el.replaceChildren(art(g),foreground);
    function cover(message:string, action?:HTMLElement) {
      foreground.replaceChildren(h('div',{class:'hg-cover'},homeLink,portrait(g.type,74),
        h('div',{class:'hg-kicker'},host.name+'  ·  '+host.epithet),h('h1',null,g.title),
        h('p',{class:'hg-intro'},g.pitch),h('p',{role:'status'},message),
        h('div',{class:'hg-choices'},action, h('a',{class:'btn ghost',href:'/bestiary/'+slugOf(g.type)},'Meet the '+host.name)), hold));
    }
    if (!open(g)) {
      if (waiting) cover('Listening for your Hold…',retry(warden));
      else cover('This game opens when the '+host.name+' is fully summoned in your Hold. Even a sleeping one can play.',
        warden ? h('a',{class:'btn gold',href:'/hold'},'Visit your Hold') : oath);
      return;
    }
    foreground.append(h('p',{class:'hg-fine',role:'status'},'Kindling the hearth…'));
    const loader=loaders['../hearth/'+g.slug+'.ts'];
    void (loader ? loader() : Promise.reject()).then(({default:game})=>{
      if (!foreground.isConnected || state!==stamp) return;
      active=arena(foreground,g,game,warden,art(g),homeLink,hold);
      cut=active.leave;
    }).catch(()=>{
      if (foreground.isConnected) cover('The fire went out. Check your connection and try again.',
        h('button',{type:'button',class:'btn gold',onclick:()=>render(true)},'Try again'));
    });
  }
  const refresh=()=>render();
  function storage(event:StorageEvent) {
    if (!tale && event.key?.startsWith('wyrmhold.hearth.') && !event.key.endsWith('.echo')) render(true);
  }
  window.addEventListener('storage',storage);
  const off=empire.onChange(refresh), offWallet=wallet.onChange(refresh);
  const timer=tale ? 0 : window.setInterval(refresh,30000);
  return {el,title:tale?.title || 'Hearth Games',leave(){
    window.removeEventListener('storage',storage);
    off(); offWallet(); clearInterval(timer); cut?.();
  }};
}
