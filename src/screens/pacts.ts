import './steward.css';
import { h, confirmBox } from '../core/dom';
import { live } from '../chain/live';
import { lcd, type RawAllocation } from '../chain/lcd';
import { wallet } from '../wallet/wallet';
import { empire } from '../game/empire';
import { bellsAsTime, speak } from '../lore';
import { manaText, parseMana } from '../game/watch';
import { canOpen, coins, details, expiry, market, percent, reviewPact, settlement, signPact, type Request, type Provider, type Pact } from '../game/pacts';
import { portrait } from '../ui/portrait';
import { glyph } from '../ui/glyphs';
import { covenHall } from './coven';
import type { Ctx, Screen } from './types';

const line=(s:string)=>h('p',null,s);
const action=(label:string,fn:()=>void,cls='')=>h('button',{type:'button',class:'btn '+cls,onclick:fn},label);
const field=(value:string,decimal=false)=>h('input',{inputMode:decimal?'decimal':'numeric',maxLength:21,value,autocomplete:'off'});
function count(s:string){
  if(!/^\d{1,19}$/.test(s.trim()))throw new Error('Choose a whole number of bells.');
  return BigInt(s);
}
const duration=(bells:bigint)=>bells+' bells'+(bells<100000000n?' · about '+bellsAsTime(Number(bells)):'');
export function pacts(ctx:Ctx):Screen {
  const {el,content,dispose}=covenHall(ctx);
  const power=field('1',true),bells=field('100');
  let dead=false, pending=false, rev=0, key='', height=0;
  let offers:Provider[]=[], mine:Pact[]=[], updates:(()=>void)[]=[];
  const refresh=action('Read again',()=>void load(),'small');
  const status=h('p',{class:'st-status',role:'status'});
  const heading=h('header',{class:'st-head'},portrait(22,68),h('div',null,
    h('div',{class:'eyebrow'},'The long frost'),h('h1',{class:'display'},'Winter Pacts')),refresh);
  const terms=h('div',{class:'wp-terms'},
    h('label',null,'Mana',power),h('label',null,'Bells',bells));
  const time=h('p',{class:'wp-time'});
  const rates=h('section',{class:'st-sheet wp-market'},h('h2',{class:'display'},'Compare keepers'),
    line('A rented leyline feeds your shrine. Its mana is shared by all connected holds.'),terms,time);
  const list=h('div',{class:'wp-list'});
  const active=h('section',{class:'st-sheet wp-active'});
  rates.append(list);
  content.append(heading,status,h('div',{class:'st-columns wp-grid'},rates,active));
  function tell(s:string) {
    status.textContent=s;
    status.style.color='#ffb09c';
    status.scrollIntoView({block:'nearest'});
  }
  async function review(r:Request,version:number) {
    if(dead || pending || version!==rev)return;
    if(!wallet.unlocked || !wallet.active?.playerId){ctx.oath();return;}
    pending=true;
    status.style.color='';
    active.querySelector('.wp-receipt')?.remove();
    content.setAttribute('aria-busy','true');
    const current=()=>!dead && version===rev;
    try{
      status.textContent='Checking the shrine, your vault and the keeper’s terms…';
      const offer=await reviewPact(r);
      if(!current())return;
      status.textContent='Each rite needs its own seal.';
      if(!await confirmBox(offer.label+'?',offer.lines,offer.label,'enemy',{safeFirst:true,literal:true,stay:'Leave unchanged'}) || !current())return;
      status.textContent='Waiting for the ledger…';
      await signPact(offer,current);
      if(!current())return;
      await load(r.op==='open'?'Pact sealed. Bind the new leyline to your shrine.':
        r.op==='bind'?'Leyline bound. Check which holds rely on it.':
        r.op==='extend'?'Pact extended. Check the new expiry.':'Pact ended. The line is gone.');
    } catch(e){ if(current())tell(speak((e as Error).message||'Could not verify this pact.')); }
    finally{pending=false;content.removeAttribute('aria-busy');}
  }
  function price(p:Provider,version:number) {
    const {min,max,unit,shortest,longest,rate}=details(p);
    const trigger=action('Review pact',()=>void review({op:'open',power:parseMana(power.value)||0n,bells:count(bells.value),provider:p.id},version),'gold small wp-review');
    const total=h('b');
    const reason=h('p',{class:'wp-reason'});
    const ready=['openMarket','guildMarket'].includes(p.accessPolicy)&&!p.closing&&!p.reserveSetAside;
    const label=ready?(p.accessPolicy==='guildMarket'?'By invitation':'Open'):'Closed';
    const use=action('Use minimum',()=>{power.value=manaText(min,false);bells.value=String(shortest);reprice();},'ghost small');
    function paint(){
      try {
        const pledge=canOpen(p,parseMana(power.value)||0n,count(bells.value));
        total.textContent=coins(pledge,p);
        reason.textContent='';
        trigger.hidden=false;
      }catch(e){
        reason.textContent=(e as Error).message;
        total.textContent='';
        trigger.hidden=true;
      }
      use.hidden=!ready||!trigger.hidden;
    }
    updates.push(paint);
    return h('article',{class:'st-duty wp-offer','data-offer':p.id},
      h('div',{class:'st-row'},glyph('mana',20),h('strong',null,'Keeper '+p.id),h('small',null,label)),
      line(coins(rate,p)+' per '+manaText(unit)+' mana each bell'),
      h('div',{class:'st-row wp-price'},total,trigger),reason,use,
      h('details',null,h('summary',null,'Terms and early exit'),
        line('Shrine '+p.substationId+' · Held by '+p.owner+'.'),
        line(manaText(min)+'–'+manaText(max)+' mana, in steps of '+manaText(unit)+'. '+shortest+'–'+longest+' bells.'),
        line('End early and pay '+percent(p.consumerCancellationPenalty)+' of unused service. Keeper cancellation rate · '+percent(p.providerCancellationPenalty)+'.')));
  }
  function reprice(){
    try { const n=count(bells.value); time.textContent=n>0n?duration(n)+' · full pledge due up front.':''; }
    catch {time.textContent='Enter a duration in bells.';}
    updates.forEach(update=>update());
  }
  function contract(a:Pact,version:number){
    const p=offers.find(o=>o.id===a.providerId);
    if(!p)return line('Pact '+a.id+' · terms unavailable.');
    const power=BigInt(a.capacity), ends=BigInt(a.endBlock);
    const req=(op:Request['op'],extra=0n)=>void review({op,provider:a.providerId,pact:a.id,power,bells:extra},version);
    const bind=action('Bind leyline',()=>req('bind'),'gold small wp-bind');
    bind.hidden=true;
    const forecast=h('div',{class:'wp-forecast',role:'status','data-raw':''});
    const check=action('Check expiry',async()=>{
      check.disabled=true;
      forecast.replaceChildren(line('Reading the holds on this shrine…'));
      try{
        const {lines}=await expiry(a,p);
        if(dead || version!==rev || ends<=BigInt(height)) return;
        forecast.replaceChildren(h('strong',null,'Without this line · bell '+height),...lines.map(line));
        check.textContent='Check again';
      }catch{forecast.replaceChildren(line('Could not read this leyline. Check again before ending the pact.'));}
      finally{check.disabled=false;}
    },'small wp-check');
    check.hidden=true;
    const state=line('Reading leyline…');
    void lcd.entity<{Allocation:RawAllocation}>('allocation',a.allocationId).then(({Allocation:l})=>{
      if (version!==rev || dead)return;
      if (l.id!==a.allocationId || l.type!=='providerAgreement' || l.controller!==a.owner || l.sourceObjectId!==p.substationId)throw new Error();
      state.textContent=l.destinationId?'Feeding shrine '+l.destinationId:'Unbound · the pledge is running.';
      bind.hidden=!!l.destinationId;
      check.hidden=!l.destinationId;
    }).catch(()=>{state.textContent='Leyline unavailable.';});
    const remaining=h('p'), refund=h('p',{'data-raw':''});
    const extra=field('100');
    const buttons=h('div',{class:'wp-buttons'},bind,check,forecast,
      h('details',null,h('summary',null,'Extend or end'),
        h('label',null,'Extra bells',extra),action('Review extension',()=>{
          try{req('extend',count(extra.value));}catch{tell('Enter whole bells.');}
        },'small wp-extend'),refund,action('Review early exit',()=>req('close'),'small ghost wp-end')));
    const update=()=>{
      const {left,fee,refund:back,bonus}=settlement(p,a,BigInt(height));
      remaining.textContent=left?'Ends at bell '+ends+' · '+duration(left)+' left.':'Expired · read again for settlement.';
      remaining.className=left<=100n?'wp-soon':'';
      buttons.hidden=!left;
      refund.textContent=(p.closing?'Keeper closing · compensation '+coins(bonus,p):'Early exit now · fee '+coins(fee,p))+' · estimated return '+coins(back,p)+'.';
    };
    update();clocks.push(update);
    return h('article',{class:'st-duty'},h('strong',null,manaText(power)+' mana · '+a.id),remaining,state,buttons);
  }
  let clocks:(()=>void)[]=[];
  async function load(receipt?:string){
    const v=++rev;
    updates=[];clocks=[];
    refresh.disabled=true;
    status.style.color='';
    list.replaceChildren();active.replaceChildren();
    status.textContent='Reading the winter ledger…';
    try{
      const data=await market(wallet.active?.playerId);
      if(dead||rev!==v)return;
      ({providers:offers,mine,height}=data);
      status.textContent=offers.length+' keepers · '+mine.length+' of your pacts. '+(data.skipped?'Some terms could not be read. ':'')+'Pacts end at their stated bell. No automatic renewal.';
      list.replaceChildren(...offers.map(p=>price(p,v)));
      if(!offers.length)list.append(line('No keepers are offering terms.'));
      reprice();
      active.replaceChildren(h('h2',{class:'display'},'Your pacts'),
        ...mine.map(a=>{try{return contract(a,v);}catch{return line('Cannot verify pact '+a.id+'.');}}));
      if(!mine.length)active.append(wallet.active?.playerId?line('No pacts in force. Any new lines must be bound separately.'):
        line('You can compare offers as a guest. Take the oath to rent mana or see existing pacts.'));
      active.append(h('hr'),h('h3',null,'Before the frost'),line('A pact starts when it is sealed. Afterward, bind the new line to your shrine. Check its share before the pact runs out.'),
        h('a',{href:'/coven',class:'btn small'},'Lantern Watch'));
    }catch{ if(!dead && rev===v)status.textContent='The keepers could not be reached. Read again in a moment.'; }
    finally{
      if(!dead && rev===v){
        refresh.disabled=false;
        if(receipt){
          const notice=h('p',{role:'status',class:'wp-receipt',style:{color:'var(--verdigris)'}},receipt);
          if(active.firstElementChild)active.firstElementChild.after(notice);
          else active.append(notice);
          active.scrollIntoView({block:'start'});
        }
      }
    }
  }
  power.oninput=bells.oninput=reprice;
  const update=()=>{
    const now=[wallet.active?.address,wallet.active?.playerId,empire.commander?.substationId,wallet.unlocked].join('|');
    if(now!==key){key=now;void load();}
  };
  const offs=[empire.onChange(update),wallet.onChange(update),live.onBlock(b=>{height=b.height;clocks.forEach(tick=>tick());})];
  return {el,leave(){dead=true;offs.forEach(off=>off());dispose();}};
}
