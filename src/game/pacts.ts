/* Price a lease in the ledger's exact units. The pledge is spent from
 * the warden's own vault. Binding its new line is a separate decision. */
import { lcd, LCD_URL, type RawProvider, type RawAllocation, type RawPlayer, type Grid } from '../chain/lcd';
import { vaultOf } from '../chain/hoard';
import { exactAlpha } from '../core/alpha';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { typeUrlOf } from '../wallet/encode';
import { manaText, playerId, projectShare, readShrine, readWatcher } from './watch';
import { purse } from './eyrie';

export interface Provider extends RawProvider {
  rateCapacity:string; closing:boolean; reserveSetAside:boolean;
  consumerCancellationPenalty:string; providerCancellationPenalty:string;
}
export interface Pact {
  id:string; owner:string; providerId:string; allocationId:string;
  startBlock:string; endBlock:string; capacity:string;
}
export type Request={ op:'open'|'extend'|'close'|'bind'; provider:string; pact?:string; power:bigint; bells:bigint };
const SCALE=10n**18n;
const MAX_BELL=(1n<<63n)-1n;
function need(ok:unknown,why='Incomplete pact. Ask the keeper again.'):asserts ok {
  if(!ok)throw new Error(why);
}
function units(n:string) {
  need(typeof n==='string' && /^\d{1,78}$/.test(n));
  return BigInt(n);
}
function fraction(s:string) {
  need(typeof s==='string' && /^(0|1)(\.\d{1,18})?$/.test(s));
  const [n,d='']=s.split('.');
  const result=BigInt(n)*SCALE+BigInt(d.padEnd(18,'0'));
  need(result<=SCALE);
  return result;
}
export function percent(s:string) {
  const n=fraction(s)*100n;
  return String(n/SCALE)+('.'+String(n%SCALE).padStart(18,'0')).replace(/\.?0+$/,'')+'%';
}
export function coins(n:bigint,p:Provider) {
  const d=p.rate.denom;
  return d==='ualpha'?exactAlpha(n)+' alpha':/^uguild\.0-\d+$/.test(d)?exactAlpha(n)+' marks · '+d.slice(7):String(n)+' '+d;
}
export function details(p:Provider) {
  need(/^10-\d+$/.test(p.id) && /^4-\d+$/.test(p.substationId) && typeof p.rate?.denom==='string' && !!p.rate.denom);
  const unit=units(p.rateCapacity || '0')||1n;
  const min=(units(p.capacityMinimum)+unit-1n)/unit*unit || unit;
  const max=units(p.capacityMaximum), shortest=units(p.durationMinimum)||1n,longest=units(p.durationMaximum);
  need(min<=max && shortest<=longest);
  return {unit,min,max,shortest,longest,rate:units(p.rate.amount),penalty:fraction(p.consumerCancellationPenalty)};
}
export function quotePrice(p:Provider,power:bigint,bells:bigint) {
  const {unit,rate}=details(p);
  need(power>0n && power%unit===0n,'Choose a multiple of '+manaText(unit)+' mana.');
  need(bells>0n && bells<=MAX_BELL,'Choose a whole number of bells.');
  const n=power/unit*bells*rate;
  need(n<(1n<<256n),'This pledge is too large.');
  return n;
}
export function canOpen(p:Provider,power:bigint,bells:bigint) {
  const {min,max,shortest,longest}=details(p);
  need(!p.closing&&!p.reserveSetAside && ['openMarket','guildMarket'].includes(p.accessPolicy),'This keeper is closed to new pacts.');
  need(power>=min && power<=max,'Choose between '+manaText(min)+' and '+manaText(max)+' mana.');
  need(bells>=shortest && bells<=longest,'Choose between '+shortest+' and '+longest+' bells.');
  return quotePrice(p,power,bells);
}
export function settlement(p:Provider,a:Pact,height:bigint) {
  const start=units(a.startBlock),end=units(a.endBlock);
  need(end>start && end<=MAX_BELL);
  const left=height>=end?0n:end-(height<start?start:height);
  const unused=left?quotePrice(p,units(a.capacity),left):0n;
  const fee=p.closing ? 0n : (unused*fraction(p.consumerCancellationPenalty)+SCALE-1n)/SCALE;
  const served=end-start-left;
  const bonus=p.closing && served>0n ? quotePrice(p,units(a.capacity),served)*fraction(p.providerCancellationPenalty)/SCALE : 0n;
  return {left,fee,bonus,refund:unused-fee+bonus};
}
export async function market(pid?:string) {
  const [list,agreements,tip]=await Promise.all([
    lcd.list<Provider>('provider','Provider'),
    pid?lcd.list<Pact>('agreement','Agreement'):[],
    lcd.latestHeight(),
  ]);
  const providers=list.filter(p=>{try{details(p);fraction(p.providerCancellationPenalty);return true;}catch{return false;}});
  return {providers,skipped:list.length-providers.length,height:tip.height,
    mine:agreements.filter(a=>a.owner===pid && /^11-\d+$/.test(a.id) && /^6-\d+$/.test(a.allocationId))};
}

type Feed = {Allocation:RawAllocation; gridAttributes?:Grid};
async function feed(a:Pact,p:Provider) {
  const data=await lcd.entity<Feed>('allocation',a.allocationId);
  const l=data.Allocation;
  need(l.id===a.allocationId && l.type==='providerAgreement' && l.sourceObjectId===p.substationId && l.controller===a.owner);
  return data;
}

// This ledger exposes the number of connections, but no roll by shrine.
// Use a bounded page for discovery, then verify each hold separately.
// Never read the whole realm for each open agreement or signing check.
async function candidates(shrine:string,owner:string) {
  const ids=new Set<string>([owner]);
  try {
    const res=await fetch(LCD_URL+'/structs/player?pagination.limit=500&pagination.reverse=true',
      {cache:'no-store',signal:AbortSignal.timeout(5000)});
    if (res.ok) for (const p of (await res.json()).Player as RawPlayer[]) {
      if (p.substationId===shrine && playerId(p.id)) ids.add(p.id);
      if (ids.size>=6) break;
    }
  } catch { /* The owner can still be checked. */ }
  return [...ids];
}

export async function expiry(a:Pact,p:Provider,reading?:Feed,previous?:string[]) {
  const data=reading??await feed(a,p);
  const id=data.Allocation.destinationId;
  const uncertain={ids:[] as string[],lines:['The change per hold is unknown. Any hold on this shrine could lose mana.']};
  if(!id)return {ids:[] as string[],lines:['This line is unbound. No shrine will lose its share.']};
  const shrine=await readShrine(id).catch(()=>null);
  const power=units(a.capacity);
  if (!shrine || !shrine.connections || !power || power>shrine.capacity ||
      data.gridAttributes?.power!==String(power) || projectShare(shrine,0n)!==shrine.share) return uncertain;
  const after=projectShare({...shrine,capacity:shrine.capacity-power},0n);
  if(after===null)return uncertain;
  if(after===shrine.share)return {ids:[] as string[],lines:['The shrine would still supply '+manaText(after)+' mana per hold at today’s draw.']};
  const ids=previous??await candidates(id,a.owner);
  const pool=new Map([[id,Promise.resolve(shrine)]]);
  const holds=await Promise.all(ids.map(pid=>readWatcher(pid,pool).catch(()=>null)));
  const lines=['Share per hold · '+manaText(shrine.share)+' → '+manaText(after)+' mana at today’s draw.'];
  let checked=0n;
  for(const w of holds) {
    if(!w || w.shrineId!==id || w.own===null || w.short===null)continue;
    checked++;
    const shortage=w.draw-w.own-after;
    if(shortage>0n)lines.push(w.name.replace(/\s+/g,' ').slice(0,42)+' ('+w.id+') · '+
      (w.short?'shortfall grows from '+manaText(w.short)+' to '+manaText(shortage)+' mana':manaText(shortage)+' mana short'));
  }
  if(checked>shrine.connections)return uncertain;
  if(checked && lines.length===1) lines.push('No shortage among the holds checked.');
  if(checked<shrine.connections) lines.push('Checked '+checked+' of '+shrine.connections+' holds. Others may lose power.');
  return {ids,lines};
}

async function byInvitation(p:Provider,m:RawPlayer) {
  if (p.owner===m.id)return true;
  if (p.owner.startsWith('0-') && (await lcd.guild(p.owner)).owner===m.id)return true;
  const [names,rules]=await Promise.all([
    lcd.list<{permissionId:string;value:string}>('permission/object/'+p.id,'permissionRecords'),
    lcd.list<{guildId:string;permissions:string;rank:string}>('guild_rank_permission/object/'+p.id,'guild_rank_permission_records'),
  ]);
  return names.some(x=>x.permissionId===p.id+'@'+m.id && !!(units(x.value)&262144n)) ||
    rules.some(x=>x.guildId===m.guildId && !!(units(x.permissions)&262144n) && units(m.guildRank)>0n && units(m.guildRank)<=units(x.rank));
}
const labels={open:'Seal winter pact',bind:'Bind rented mana',extend:'Extend winter pact',close:'End winter pact'};
export async function reviewPact(req:Request,previous?:string[]) {
  const active=wallet.active, ownerId=active?.playerId;
  need(active && ownerId && wallet.unlocked,'Unseal your soulstone first.');
  const creator=active.address, {op,provider:providerId,power,bells,pact:agreementId}=req;
  need(/^10-\d+$/.test(providerId));
  const [{Provider:p},{Player:m},auth,tip]=await Promise.all([
    lcd.entity<{Provider:Provider}>('provider',providerId),
    lcd.player(ownerId),
    lcd.address(creator) as Promise<{playerId:string;address:string;permissions:string}>,
    lcd.latestHeight(),
  ]);
  need(p.id===providerId && m.id===ownerId && auth.address===creator && auth.playerId===ownerId);
  const current=BigInt(tip.height);
  const {shortest,longest}=details(p);
  const permissions=units(auth.permissions);
  const right=(flag:bigint)=>need(permissions&flag,'Your soulstone lacks this permission.');
  const lines=['Warden '+ownerId+' · Keeper '+p.id+' · Shrine '+p.substationId];
  let price=0n, name='', fields:Record<string,string>={}, effect='';
  let sampled:string[]|undefined;
  const terms=[p.owner,p.substationId,p.rate.denom,p.rate.amount,p.rateCapacity,p.consumerCancellationPenalty,p.providerCancellationPenalty,p.accessPolicy,
    p.capacityMinimum,p.capacityMaximum,p.durationMinimum,p.durationMaximum,String(p.closing),String(p.reserveSetAside)];
  if(op==='open'){
    right(16n); right(2048n);
    price=canOpen(p,power,bells);
    need(current+bells<=MAX_BELL);
    if(p.accessPolicy==='guildMarket'){right(262144n);need(await byInvitation(p,m),'This keeper rents by invitation only.');}
    const source=await readShrine(p.substationId);
    need(!source.closing && source.capacity*9n/10n>=source.load+power,'The keeper’s shrine cannot supply that much mana right now.');
    need(m.substationId && m.substationId!==p.substationId,'A rented line must run to a different shrine. Choose another keeper.');
    const dest=await readShrine(m.substationId);
    need(!dest.closing,'Your shrine is closing.');
    const share=projectShare(dest,power);
    need(projectShare(dest,0n)===dest.share && share!==null,'Cannot verify your shrine’s share. Read it again before paying.');
    need(share>dest.share,'No increase at this shrine. Check its limit or choose a larger amount.');
    effect=dest.id+' · '+manaText(dest.share)+' → '+manaText(share)+' mana per hold after binding';
    need(bells>1n,'One bell would leave no time to bind the line. Choose a longer pact.');
    if (bells<50n) lines.push('Very short pact. The pledge runs down while you review and bind the line and may expire before it is usable.');
    lines.push(manaText(power)+' mana for '+bells+' bells. Ends around bell '+(current+bells)+'.',
      'Your shrine '+effect+'. Service begins immediately. Bind the new line separately or the mana will go unused.');
    name='AgreementOpen';fields={ownerId,providerId,capacity:String(power),duration:String(bells)};
  }else{
    need(agreementId && /^11-\d+$/.test(agreementId));
    const {Agreement:a}=await lcd.entity<{Agreement:Pact}>('agreement',agreementId);
    need(a.id===agreementId && a.providerId===providerId && a.owner===ownerId && units(a.capacity)===power && /^6-\d+$/.test(a.allocationId));
    const {left,refund,fee,bonus}=settlement(p,a,current);
    need(left>0n,'The pact has ended.');
    terms.push(a.id,a.startBlock,a.endBlock,a.allocationId,a.capacity);
    const reading=await feed(a,p),l=reading.Allocation;
    terms.push(l.destinationId);
    lines.push('Pact '+a.id+' · '+manaText(power)+' mana · expires at bell '+a.endBlock+'.');
    if(op==='bind'){
      right(2048n);
      need(!l.destinationId && m.substationId && m.substationId!==l.sourceObjectId,'Only an unbound line can be connected here.');
      const d=await readShrine(m.substationId);
      need(!d.closing,'Your shrine is closing.');
      const share=projectShare(d,power);
      effect='Shrine '+d.id+' · '+manaText(d.share)+' → '+(share===null?'unknown':manaText(share))+' mana per hold.';
      lines.push(effect,'This line ends with the pact. No further payment.');
      name='SubstationAllocationConnect';fields={allocationId:l.id,destinationId:d.id};
    }else if(op==='extend'){
      right(4n);right(16n);
      const total=units(a.endBlock)-units(a.startBlock)+bells;
      need(!p.closing&&!p.reserveSetAside && total<=longest && total>=shortest && units(a.endBlock)+bells<=MAX_BELL,'Extension outside this keeper’s terms.');
      price=quotePrice(p,power,bells);
      lines.push('Add '+bells+' bells. New expiry at bell '+(units(a.endBlock)+bells)+'.');
      name='AgreementDurationIncrease';fields={agreementId,durationIncrease:String(bells)};
    }else{
      right(4n);
      const impact=await expiry(a,p,reading,previous);
      sampled=impact.ids;
      terms.push(...impact.lines);
      if(l.destinationId) lines.push('Shrine '+l.destinationId+' loses this line immediately.');
      lines.push(...impact.lines,
        p.closing?'The keeper is closing. At bell '+current+' the estimated refund is '+coins(refund,p)+', including '+coins(bonus,p)+' compensation. No early fee.':
        'At bell '+current+' the early fee is '+coins(fee,p)+' and the estimated refund is '+coins(refund,p)+'. Each passing bell uses more of the pledge.');
      name='AgreementClose';fields={agreementId};
    }
  }
  if(op==='open'||op==='extend'){
    const d=p.rate.denom;
    need(d==='ualpha'||/^uguild\.0-\d+$/.test(d),'The vault cannot verify that currency.');
    const available=d==='ualpha'?await lcd.spendable(await vaultOf(ownerId)):await purse(ownerId,d);
    need(available>=price,'Your vault holds '+coins(available,p)+'. The pledge needs '+coins(price,p)+'.');
    lines.push('Pay '+coins(price,p)+' up front. Vault after payment · '+coins(available-price,p)+'.',
      'Ending early costs '+percent(p.consumerCancellationPenalty)+' of the unused pledge, rounded up. There is no automatic renewal.');
    terms.push(String(available));
  }
  const msg={typeUrl:typeUrlOf('Msg'+name),value:{creator,...fields}};
  return {label:labels[op],lines,msg,req,ownerId,sampled,stamp:JSON.stringify([ownerId,msg,terms,effect,String(price)]),at:Date.now()};
}
export function signPact(review:Awaited<ReturnType<typeof reviewPact>>,active:()=>boolean) {
  if(txq.active.some(j=>j.source==='pacts'))throw new Error('Wait for the last pact to settle.');
  const beforeSign=async()=>{
    const now=await reviewPact(review.req,review.sampled);
    if(!active() || now.stamp!==review.stamp || Date.now()-review.at>60000)throw new Error('The terms changed or the offer expired. Review it again.');
  };
  return txq.submit(review.msg,{label:review.label,playerId:review.ownerId,source:'pacts',beforeSign});
}
