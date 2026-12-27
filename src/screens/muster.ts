import './muster.css';
import { h, keepFocus, toast } from '../core/dom';
import { wallet } from '../wallet/wallet';
import { empire } from '../game/empire';
import { guildLabel } from '../guild/directory';
import { relayEnabled, openRallies, onBirds, type RallyNotice } from '../guild/rookery';
import { isleMark, musterRaid, reportedIsles, sameRaid, type Muster } from '../game/muster';
import { harms, onRaidlog } from '../game/raidlog';
import { harmLine, who } from '../ui/harm';
import { icon } from '../ui/frame';
import { portrait } from '../ui/portrait';
import { glyph } from '../ui/glyphs';
import { agoMs, speak } from '../lore';
import { covenHall } from './coven';
import type { Ctx, Screen } from './types';

const bell = 'M9 4V3a3 3 0 0 1 6 0v1 M4 17c4-4 0-12 8-13 8 1 4 9 8 13l1 2H3z M10 21q2 3 4 0M6 15h12M12 7l2 3-2 3-2-3z';
export function muster(ctx:Ctx):Screen {
  const { el, content, dispose } = covenHall(ctx);
  const chime = h('div',{class:'ms-orb'},icon(bell,53));
  const subtitle = h('div',{class:'eyebrow'});
  const status = h('p',{role:'status'});
  const refresh = h('button',{class:'btn small',onclick:()=>void scan()},'Check skies');
  const lead = h('header',{class:'ms-lead'},chime,
    h('div',null,subtitle,h('h1',{class:'display'},'The Muster Bell'),status),refresh);
  const front = h('section',{class:'ms-front','aria-label':'Verified raids'});
  const log = h('aside',{class:'ms-log'});
  const body = h('div',{class:'ms-grid'},front,log);
  content.append(lead,body);

  let key = '', generation = 0, dead = false, loading = false;
  let timeout=0;
  function identity(){
    const p=empire.commander;
    return [wallet.active?.address,p?.playerId,p?.guildId,p?.planetId,p?.restored,p?.planet?.Planet.locationListStart].join('|');
  }
  function record() {
    const p=empire.commander;
    const rows=p ? harms(p.playerId).slice().sort((a,b)=>b.height-a.height).slice(0,7) : [];
    log.replaceChildren(h('h2',{class:'display'},'Your chronicle'),
      ...rows.map(row=>h('article',null,h('span',{class:'ms-when'},'Bell '+row.height+' · '+agoMs(row.at)),h('p',null,harmLine(row)))),
      !rows.length ? h('p',null,'Blows against your warband and raids on your isle are recorded here.') : '',
      h('a',{href:'/brood',class:'btn'},glyph('skirmish',18),'Practice a defence'));
  }
  const road = (path:string,label:string,gold=false) => h('a',{href:path,class:'btn'+(gold?' gold':'')},label);
  function quiet(message:string) {
    return h('div',{class:'ms-quiet'},portrait('ysolde',58),h('div',null,
      h('h2',{class:'display'},message),
      h('p',null,'When a warband reaches one of our isles, call the coven. One rider can strike back at the raider’s home while the rest keep watch.'),
      h('div',{class:'ms-acts'},road('/coven','Lantern Watch'),road('/rookery','Read letters'))));
  }
  async function battle(r:Muster, button:HTMLButtonElement) {
    const v=generation; button.disabled=true;
    try {
      const current=await musterRaid(r.planet);
      if (dead || v!==generation) return;
      if (current && sameRaid(current,r)) ctx.go('/skirmish/'+r.attacker);
      else { toast('The warbands moved. Checking the sky again.','warn'); void scan(); }
    } catch { toast('The lookout lost sight of the raider. Check again.','warn'); }
    finally { button.disabled=false; }
  }
  function card(r:Muster, letter:RallyNotice|undefined) {
    const own=r.member===empire.commander?.playerId;
    const self=r.attacker===empire.commander?.playerId;
    const claimed=letter?.claimedBy && letter.claimedBy!==empire.commander?.playerId;
    const note=letter?.note;
    return h('article',{class:'ms-raid','data-isle':r.planet},
      h('span',{class:'eyebrow'},(own?'Your isle':r.defenderName+'’s isle')+' · '+r.planet),
      h('h2',{class:'display'},r.raiderName+' rides against '+(own?'you':r.defenderName)),
      h('div',{class:'ms-facts'},
        r.since ? h('span',null,'Since bell ',r.since) : null,
        r.shield!=null?h('span',null,glyph('ward',17),'Ward ',r.shield):null,
        h('span',null,r.visitors,r.visitors===1?' warband':' warbands')),
      note?h('blockquote',null,speak(note)):null,
      letter?h('p',null,letter.claimedBy ? who(letter.claimedBy)+' volunteered to ride.' : 'No rider has answered.',
        ' Watching ',letter.defending,' · Offering help ',letter.contributing,'. A pledge reserves no place in the sky.'):
        h('p',null,!relayEnabled?'You can watch or fight here. Sending a call needs a connected Rookery.':own?'Defend your isle or summon your coven to help.':'Follow the raid or call for a rider to strike back.'),
      h('div',{class:'ms-acts'},
        !self && (own || r.home && !claimed) ? h('button',{class:'btn gold','data-key':'battle-'+r.planet,onclick:(e:Event)=>void battle(r,e.currentTarget as HTMLButtonElement)},
          glyph('skirmish',18),own?'Defend my isle':'Scout their home') : null,
        letter?road('/rookery/event-'+letter.eventId,'Answer the call'):relayEnabled?road('/rookery/rally-'+r.planet,'Ring the bell'):null,
        road('/hold/'+r.member,'Watch the isle')));
  }
  async function scan() {
    if (dead || loading || document.hidden) return;
    const me=empire.commander, v=++generation;
    record();
    refresh.hidden=!me?.guildId;
    subtitle.textContent=me?.guildId?speak(guildLabel(me.guildId).name):'A call to arms';
    if (!me?.guildId || me.restored) {
      status.textContent=me?.restored?'Reading your oath…':'Join a coven to hear its calls for aid.';
      front.replaceChildren(quiet('A bronze bell hangs in every hall'));
      if (!me?.restored) front.prepend(h('button',{class:'btn gold',onclick:()=>ctx.oath()},'Take the oath'));
      return;
    }
    loading=refresh.disabled=true;
    const stale=()=>dead || v!==generation || key!==identity();

    if (!front.childElementCount) status.textContent='Searching the skies…';
    try {
      const letters=openRallies();
      const pinned=[ctx.param,me.planetId,...letters.slice(-6).map(x=>x.planet)].filter(isleMark);
      const found:Muster[]=[];
      let missing=0;
      const visited=new Set<string>();
      async function look(ids:string[]) {
        const queue=[...new Set(ids)].filter(id=>!visited.has(id));
        async function next() {
          while(queue.length && !stale()) {
            const id=queue.shift()!;
            visited.add(id);
            try { const r=await musterRaid(id); if(r)found.push(r); }
            catch { missing++; }
          }
        }
        await Promise.all([next(),next(),next()]);
      }
      const feed=Promise.race([reportedIsles(me.guildId).catch(()=>null),
        new Promise<null>(resolve=>{ timeout=window.setTimeout(()=>resolve(null),5800); })]);
      let partial = false;
      await look(pinned);
      const render=()=>{
        if(stale())return;
        chime.classList.toggle('ringing',found.length>0);
        status.textContent=(found.length?found.length+(found.length===1?' raid':' raids')+' in sight. ':'')+
          (missing?missing+' out of sight. ':'')+(partial?'Watching your isle and recent calls. Wider reports unavailable.':'Checking your isle, calls and recent reports every 20 seconds.');
        const order=(id:string)=>pinned.includes(id)?pinned.indexOf(id):pinned.length;
        found.sort((a,b)=>order(a.planet)-order(b.planet) || b.since-a.since);
        keepFocus(front,()=>front.replaceChildren(...(found.length?found.map(r=>card(r,letters.find(l=>sameRaid(l,r)))):[
          quiet(missing?'A cloud over the lookout':ctx.param?'No current raid confirmed here':'No raids in sight')])));
      };
      if(found.length)render();
      const reports=await feed;
      partial=reports===null;
      await look(reports||[]);
      render();
    } finally {
      if(v===generation)clearTimeout(timeout);
      if (v===generation) loading=refresh.disabled=false;
    }
  }
  function update(){
    if (dead || key===identity())return;
    key=identity(); generation++; loading=false;
    front.replaceChildren(); log.replaceChildren(); status.textContent=''; chime.classList.remove('ringing');
    void scan();
  }
  const again=()=>void scan();
  const offs=[empire.onChange(update),wallet.onChange(update),onBirds(again),onRaidlog(record)];
  document.addEventListener('visibilitychange',again);
  const timer=setInterval(again,20000);
  return {el,leave(){
    dead=true; generation++; clearInterval(timer); document.removeEventListener('visibilitychange',again);
    offs.forEach(off=>off()); dispose();
  }};
}
