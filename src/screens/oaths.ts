import './steward.css';
import { h, confirmBox, toast } from '../core/dom';
import { mark } from '../core/nav';
import { wallet } from '../wallet/wallet';
import { empire } from '../game/empire';
import { guilds, guildLabel, DEFAULT_GUILD } from '../guild/directory';
import { glyph } from '../ui/glyphs';
import { portrait } from '../ui/portrait';
import { speak } from '../lore';
import { covenHall } from './coven';
import type { Ctx, Screen } from './types';
import { can, canInvite, duties, guildMark, limit, manages, named, readBook, reviewOath, signOath, standing, titleOf, wardenMark, type OathChange, type Book } from '../game/oaths';

export function oaths(ctx:Ctx):Screen {
  const {el,content,dispose}=covenHall(ctx);
  let dead=false, pending=false, revision=0, identity='';
  let gid=guildMark(ctx.param||'')?ctx.param!:'', pid=wardenMark(ctx.param||'')?ctx.param!:'';
  const picker=h('select',{'aria-label':'Coven',onchange:()=>{gid=picker.value;pid='';mark('/oaths/'+gid);void load();}});
  const field=h('input',{type:'search',placeholder:'Warden mark, e.g. 1-24','aria-label':'Warden mark',autocomplete:'off',maxLength:22});
  const find=h('form',{class:'st-row',onsubmit:(e:Event)=>{
    e.preventDefault();
    const id=field.value.trim();
    if (!wardenMark(id)){ field.setCustomValidity('Use the warden’s full mark, such as 1-24.');field.reportValidity();return; }
    pid=id;void load();
  }},field,h('button',{type:'submit',class:'btn'},'Find warden'));
  field.oninput=()=>field.setCustomValidity('');
  const headline=h('header',{class:'st-head'},portrait('soulstone',68),
    h('div',null,h('div',{class:'eyebrow'},'Stewardship'),h('h1',{class:'display'},'The Oath Book')),
    picker);
  const status=h('p',{class:'st-status',role:'status'});
  const main=h('div',{class:'st-columns'});
  content.append(headline,status,main);
  const action=(label:string,on:()=>void,cls='')=>h('button',{type:'button',class:'btn small '+cls,onclick:on},label);
  const rank=(v:string,label:string)=>h('input',{'aria-label':label,inputMode:'numeric',maxLength:20,value:v,placeholder:'Rank',class:'st-rank'});
  const group=(title:string,...items:HTMLElement[])=>h('section',{class:'st-sheet'},h('h2',{class:'display'},title),...items);
  const para=(s:string)=>h('p',null,s);
  async function review(b:Book,act:OathChange,bit=512n,v='',progress?:HTMLElement) {
    if(pending)return;
    const ver=revision;
    const valid=()=>!dead && ver===revision && wallet.active?.address===b.address && wallet.unlocked;
    pending=true;
    try{
      if(!valid()){ ctx.oath();return; }
      if(progress)progress.textContent='Checking every member’s rank and named duties…';
      const o=await reviewOath(b,act,bit,v);
      if(!valid())return;
      if(progress)progress.textContent='';
      if (!await confirmBox(o.label+'?',o.summary,o.label,'enemy',{safeFirst:true,literal:true,stay:'Leave unchanged'}) || !valid())return;
      status.textContent='Waiting for the ledger…';
      if(progress)progress.textContent='Checking the roll again before sealing…';
      await signOath(b,act,bit,v,o,valid);
      toast(o.label+' · sealed.','player');
      if(valid())void load();
    } catch(e){
      if(!dead && ver===revision){
        status.textContent=speak((e as Error).message||'The oath could not be sealed.');
        if(progress)progress.textContent=status.textContent;
        toast(status.textContent,'warn');
      }
    } finally{pending=false;}
  }
  function show(b:Book) {
    const {guild:g,me,target:p}=b;
    const isMember=p?.guildId===g.id;
    const edit=manages(b), other=p && p.id!==me?.id;
    const open=(id:string)=>{pid=id;field.value=pid;void load();};
    const seal=me?titleOf(me)+(me.guildId===g.id?' · Rank '+me.guildRank:' · Visiting'):'Guest';
    const left=group('The keeper’s seal',h('b',null,seal),
      para(me?edit?'You can change ranks and entrust duties.':'Read only for rank changes. The keeper or a named administrator must sign.':'Take the oath to learn which duties your seal carries.'),
      h('div',{class:'st-row'},me?action('My standing',()=>open(me.id)):action('Take the oath',()=>ctx.oath(),'gold'),
        h('a',{class:'btn small ghost',href:'/coven/'+g.id},'Find marks')));
    if(me && b.incoming.length) {
      left.append(h('hr'),h('h3',null,'Invitations for you'),
        h('div',{class:'st-row st-incoming'},...b.incoming.map(x=>{
          const label=speak(guildLabel(x.guildId).name)+' · '+x.guildId;
          return x.guildId===g.id?action(label,()=>open(me.id)):
            h('a',{class:'btn small',href:'/oaths/'+x.guildId},label);
        })));
    }
    left.append(h('hr'),h('h3',null,'Warden'),find);
    if(p) {
      const tag=h('article',{class:'st-target'},h('b',null,titleOf(p)),para(p.id+' · '+(isMember?'Rank '+p.guildRank:'Outside this coven')));
      if(isMember && edit && other){
        const level=rank(p.guildRank,'New rank');
        tag.append(h('div',{class:'st-row'},level,action('Review rank',()=>void review(b,'rank',512n,level.value),'gold')));
      }
      if (!isMember && me?.id===p.id && b.petitions.some(x=>x.playerId===p.id && x.joinType==='invite')){
        tag.append(para('You have an invitation to this coven.'));
        if(b.ceiling & 512n)tag.append(h('div',{class:'st-row'},
          action('Review invitation',()=>void review(b,'accept'),'gold'),
          action('Decline',()=>void review(b,'decline'))));
        else tag.append(para('Open a soulstone with membership authority to answer.'));
      }
      if(!isMember && canInvite(b) && other){
        const invitation=b.petitions.find(x=>x.playerId===p.id);
        tag.append(!invitation?action('Review invitation',()=>void review(b,'invite'),'gold'):
          invitation.joinType==='invite'?action('Withdraw invitation',()=>void review(b,'revoke')):para('A petition is already open.'));
      }
      left.append(tag);
    }
    const policy=g.joinInfusionMinimumBypassByInvite;
    const invitations=b.petitions.filter(x=>x.joinType==='invite');
    left.append(h('hr'),h('h3',null,'Invitations'),
      para((policy==='member'?'Members and the keeper may invite.':policy==='permissioned'?'Only wardens with membership authority may invite.':policy==='closed'?'Invitations are closed.':'Invitation policy unavailable.')+' New members enter at rank '+g.entryRank+'.'),
      h('div',{class:'st-row'},...invitations.map(x=>action(x.playerId,()=>open(x.playerId)))));
    const right=group('Duties of the coven',para('Rank 1 is the highest. A rule through rank 5 covers ranks 1–5. A named duty follows its warden even after a change of rank.'));
    for(const [bit,label,detail] of duties){
      const ceiling=limit(b,bit), held=p&&standing(b,p,bit), granted=p && !!(named(b,p.id)&bit);
      const row=h('article',{class:'st-duty'},
        h('div',{class:'st-row'},glyph(bit===256n?'mana':bit===16n?'alpha':'oath',18),
          h('strong',null,label),h('small',null,ceiling?'Ranks 1–'+ceiling:'No rank rule')),
        para(detail));
      if(p)row.append(h('div',{class:'st-row'},h('span',{class:held?'st-held':'muted'},titleOf(p)+' · '+(held||'No standing')),
        edit&&other&&can(b,bit)&&p.id!==g.owner&&(isMember||granted)?
          action(granted?'Withdraw':'Entrust',()=>void review(b,granted?'withdraw':'grant',bit)):null));
      if(edit && can(b,bit)) {
        const entry=rank(ceiling?String(ceiling):'',label+' rank limit');
        const progress=h('div',{role:'status',class:'st-check'});
        row.append(h('details',null,h('summary',null,'Change rule for all members'),
          h('div',{class:'st-row'},entry, action('Review rule',()=>void review(b,'rule',bit,entry.value,progress)),
            ceiling?action('Remove rule',()=>void review(b,'unrule',bit,'',progress),'ghost'):null),progress));
      }
      right.append(row);
    }
    status.textContent=speak(g.name||guildLabel(g.id).name)+' · '+g.id+' · Keeper '+g.owner+' · Each signing key must also hold the duty.';
    main.replaceChildren(left,right);
  }
  async function load() {
    const version=++revision;
    const id=gid||empire.commander?.guildId||DEFAULT_GUILD;
    picker.value=id;
    field.value=pid;
    main.replaceChildren();
    status.textContent='Opening the coven’s book…';
    try{
      const b=await readBook(id,pid||wallet.active?.playerId);
      if(!dead && version===revision)show(b);
    }catch{
      if(dead || version!==revision)return;
      status.textContent='Could not read this oath. Check the mark or try again.';
      main.replaceChildren(group('Find a warden',find,action('Return to the book',()=>{pid='';void load();})));
    }
  }
  const update=()=>{
    const k=[wallet.active?.address,wallet.active?.playerId,empire.commander?.guildId,wallet.unlocked].join('|');
    if(k!==identity){identity=k;void load();}
  };
  const offs=[empire.onChange(update),wallet.onChange(update)];
  void guilds().then(rows=>{
    if(dead)return;
    picker.replaceChildren(...rows.map(r=>h('option',{value:r.id},speak(guildLabel(r.id).name)+' · '+r.id)));
    picker.value=gid||empire.commander?.guildId||DEFAULT_GUILD;
  }).catch(()=>{picker.hidden=true;});
  return {el,leave(){dead=true;offs.forEach(off=>off());dispose();}};
}
