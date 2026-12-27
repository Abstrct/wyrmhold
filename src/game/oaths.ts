/* A rank is an upper bound. Smaller numbers have wider access. Management
 * itself requires a named grant or ownership and an authorised signing key. */
import { lcd, type RawGuild, type RawPlayer } from '../chain/lcd';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { typeUrlOf, type Msg } from '../wallet/encode';
import { clean } from '../guild/rookery-frames';
import { speak } from '../lore';
import { playerName } from '../realm';
import { pages } from './watch';

const ADMIN=2n, MEMBERS=512n;
export const duties = [
  [MEMBERS,'Membership','Invite, approve and remove wardens under the coven’s rules.'],
  [16777216n,'Heraldry','Change names and portraits on coven holdings.'],
  [256n,'Mana supply','Draw leylines from coven reserves. This can reduce the mana left to share.'],
  [2048n,'Leylines','Connect the coven’s mana allocations to their destinations.'],
  [4n,'Stewardship','Change settings governed by the coven’s general update permission.'],
  [65536n,'Entry shrine','Choose the shrine that new wardens join.'],
  [32768n,'Entry terms','Change the minimum tithe and the rules for invitations and petitions.'],
  [16n,'Treasury','Transfer the coven’s funds. A recipient could spend the entire treasury.'],
] as const;
export const guildMark=(s:string)=>/^0-[1-9]\d{0,19}$/.test(s);
export const wardenMark=(s:string)=>/^1-[1-9]\d{0,19}$/.test(s);
export function rankValue(text:string) {
  if (!/^[1-9]\d{0,19}$/.test(text) || BigInt(text)>18446744073709551615n) throw new Error('Enter a whole rank starting at 1.');
  return BigInt(text);
}
export type Petition={playerId:string;guildId:string;joinType:string;registrationStatus:string;substationId:string;proposer:string};
type Rule={objectId:string;guildId:string;permissions:string;rank:string};
type Named={permissionId:string;value:string};
type Charter=RawGuild & {joinInfusionMinimumBypassByInvite?:string};
export interface Book {
  guild:Charter; me:RawPlayer|null; target:RawPlayer|null; address:string; ceiling:bigint;
  rules:Rule[]; names:Named[]; petitions:Petition[]; incoming:Petition[];
}
const exact=(s:string)=> typeof s==='string' && /^\d{1,20}$/.test(s)?BigInt(s):0n;
export const titleOf=(p:RawPlayer)=>speak(playerName({name:clean(p.name,90).replace(/\s+/g,' '),playerId:p.id}));
const otherPowers:[bigint,string][]=[
  [32n,'treasury tithes'],[64n,'moving tithes'],[128n,'unbinding tithes'],
  [4096n,'confiscating and burning marks'],[8192n,'minting marks (also needs treasury authority)'],
  [16384n,'changing the coven’s messenger address'],
];
export const named=(b:Book,id:string)=>exact(b.names.find(n=>n.permissionId===b.guild.id+'@'+id)?.value || '');
export const limit=(b:Book,bit:bigint,g=b.guild.id)=>exact(b.rules.find(r=>r.guildId===g && !!(exact(r.permissions)&bit))?.rank || '');
function fromRank(b:Book,p:RawPlayer,bit:bigint,rank=exact(p.guildRank)) {
  return bit!==ADMIN && !!p.guildId && rank>0n && rank<=limit(b,bit,p.guildId);
}
export function standing(b:Book,p:RawPlayer,bit:bigint,rank=exact(p.guildRank)) {
  if (b.guild.owner===p.id) return 'owner';
  if (named(b,p.id)&bit) return 'by name';
  return fromRank(b,p,bit,rank)?'by rank':'';
}
export function can(b:Book,bit:bigint) {
  return !!(b.me && (b.ceiling&bit) && standing(b,b.me,bit));
}
export const manages=(b:Book)=>can(b,ADMIN);
export function canInvite(b:Book) {
  const policy=b.guild.joinInfusionMinimumBypassByInvite;
  if (!b.me || !(b.ceiling&MEMBERS))return false;
  return policy==='permissioned'?can(b,MEMBERS):policy==='member'&&(b.me.guildId===b.guild.id||b.me.id===b.guild.owner);
}
export async function readBook(id:string, pid=''):Promise<Book> {
  if (!guildMark(id)||pid && !wardenMark(pid))throw new Error('Choose a coven and a valid warden mark.');
  const a=wallet.active, mine=a?.playerId;
  const [guild,me,target,auth,rules,names,petitions]=await Promise.all([
    lcd.guild(id) as Promise<Charter>,
    mine?lcd.player(mine).then(r=>r.Player):null,
    pid?lcd.player(pid).then(r=>r.Player):null,
    mine && a ? lcd.address(a.address).catch(()=>null) as Promise<{address:string;playerId:string;permissions:string}|null> : null,
    lcd.list<Rule>('guild_rank_permission/object/'+id,'guild_rank_permission_records'),
    lcd.list<Named>('permission/object/'+id,'permissionRecords'),
    lcd.list<Petition>('guild_membership_application','GuildMembershipApplication'),
  ]);
  if(guild.id!==id || !wardenMark(guild.owner) || (pid&&target?.id!==pid) || (mine&&me?.id!==mine) ||
      rules.some(r=>r.objectId!==id || !guildMark(r.guildId) || !exact(r.rank) || !exact(r.permissions))) throw new Error('Incomplete records.');
  const address=a?.address || '';
  const ceiling=auth && auth.address===address && auth.playerId===mine?exact(auth.permissions):0n;
  const open=petitions.filter(p=>p.registrationStatus==='proposed' && guildMark(p.guildId) && wardenMark(p.playerId));
  return {guild,me,target,address,ceiling,rules,names,
    petitions:open.filter(p=>p.guildId===id),
    incoming:open.filter(p=>p.playerId===mine && p.joinType==='invite' && p.guildId!==me?.guildId),
  };
}
export type OathChange='rank'|'grant'|'withdraw'|'rule'|'unrule'|'invite'|'revoke'|'accept'|'decline';
function order(b:Book,act:OathChange,bit:bigint,value:string) {
  const p=b.target, g=b.guild, duty=duties.find(d=>d[0]===bit);
  const rule=act==='rule'||act==='unrule';
  const invite=act==='invite'||act==='revoke';
  const answering=act==='accept'||act==='decline';
  if (!b.me || !duty || !(answering ? !!(b.ceiling&MEMBERS) : invite?canInvite(b):manages(b))) throw new Error('This seal lacks authority for the change.');
  if (!rule && !p) throw new Error('Find the warden first.');
  if (!rule && !answering && p?.id===b.me.id) throw new Error('Choose another warden. You cannot change your own standing here.');
  const guildId=g.id, playerId=p?.id || '', objectId=g.id;
  const summary=[speak(clean(g.name,90).replace(/\s+/g,' ') || 'Coven')+' · '+g.id+' · signed by '+titleOf(b.me)+' ('+b.me.id+')'];
  if(!rule && p)summary.push(titleOf(p)+' · '+playerId);
  const msg=(name:string,values:Msg['value'],label:string)=>({
    label,summary,msg:{typeUrl:typeUrlOf('Msg'+name),value:{creator:b.address,...values}},
  });
  if (answering) {
    const letter=b.petitions.find(x=>x.playerId===playerId && x.joinType==='invite');
    if(!letter || playerId!==b.me.id || b.me.guildId===g.id)throw new Error('This invitation is no longer open to you.');
    if(act==='decline'){
      summary.push('This invitation will close. Your present oath and shrine stay intact.');
      return msg('GuildMembershipInviteDeny',{guildId,playerId},'Decline invitation');
    }
    const dest=letter.substationId||g.entrySubstationId;
    if(!/^4-\d+$/.test(dest))throw new Error('The invitation has no entry shrine.');
    summary.push('Leave '+(b.me.guildId||'your current standing')+' and join '+guildId+' at rank '+g.entryRank+'.',
      'Your shrine changes from '+(b.me.substationId||'none')+' to '+dest+'. Your mana supply and rank-based duties may change. This takes effect immediately.');
    return msg('GuildMembershipInviteApprove',{guildId,playerId,substationId:''},'Change coven');
  }
  if (invite) {
    if (p!.guildId===g.id)throw new Error('This warden already belongs to your coven.');
    const entry=b.petitions.find(x=>x.playerId===playerId);
    if (act==='revoke') {
      if (entry?.joinType!=='invite')throw new Error('No outstanding invitation.');
      summary.push('Withdraw the invitation to join shrine '+(entry.substationId||g.entrySubstationId)+'.');
      return msg('GuildMembershipInviteRevoke',{guildId,playerId},'Withdraw invitation');
    }
    if (entry)throw new Error('An invitation or petition is already open.');
    summary.push('Offer entry at rank '+g.entryRank+' and shrine '+g.entrySubstationId+'. The warden must accept before joining.');
    return msg('GuildMembershipInvite',{guildId,playerId,substationId:''},'Invite warden');
  }
  if (act==='rank') {
    if (p!.guildId!==g.id)throw new Error('Only members of this coven hold a rank here.');
    const next=rankValue(value);
    if (next===exact(p!.guildRank))throw new Error('This is their current rank.');
    summary.push('Rank '+p!.guildRank+' → '+next+'. Lower numbers have more authority.');
    const changes=[...duties,...otherPowers].flatMap(([flag,label])=>!!standing(b,p!,flag)===!!standing(b,p!,flag,next)?[]:[(standing(b,p!,flag,next)?'Gain ':'Lose ')+label.toLowerCase()]);
    summary.push(changes.length?changes.join(' · '):'The duties shown here stay the same.',
      'Other powers tied to this rank can change here and on other holdings, including shrines and treasuries. Named grants remain.');
    return msg('PlayerUpdateGuildRank',{guildId,playerId,guildRank:String(next)},'Change rank');
  }
  if (!can(b,bit))throw new Error('Both you and your soulstone must hold this duty.');
  const permission=String(bit);
  summary.push(duty[1]+' · '+duty[2]);
  if (rule) {
    const old=limit(b,bit);
    const next=act==='rule'?rankValue(value):0n;
    if (next===old)throw new Error('This is already the rule.');
    summary.push('Applies to all current and future members of this coven. '+(old?'Through rank '+old:'No ranks')+' → '+(next?'through rank '+next+' inclusive.':'no ranks.')+' Named grants remain.');
    return next?msg('PermissionGuildRankSet',{guildId,objectId,permission,rank:String(next)},'Set rank rule'):
      msg('PermissionGuildRankRevoke',{guildId,objectId,permission},'Remove rank rule');
  }
  const grant=act==='grant';
  if (grant && p!.guildId!==g.id)throw new Error('Only members may be given a duty here.');
  if (grant===!!(named(b,playerId)&bit) || p!.id===g.owner)throw new Error('This duty cannot be changed here.');
  summary.push(grant?'This is a personal grant on the coven. It persists after leaving or changing rank until explicitly withdrawn.':
    fromRank(b,p!,bit)?'The warden keeps this duty through rank. Only the named grant ends.':'Remove this named grant on the coven.');
  return msg('Permission'+(grant?'Grant':'Revoke')+'OnObject',{objectId,playerId,permissions:permission},grant?'Entrust duty':'Withdraw duty');
}

/** A rule can affect members without an isle. Stream the full ledger roll
 * only for a rule review, including its two checks around simulation.
 * Keep just member marks and the changed ranks, independent of page order. */
async function ruleImpact(b:Book,bit:bigint,next:bigint) {
  const old=limit(b,bit), gid=b.guild.id, members=new Set<string>();
  const grants=new Set<string>();
  const affected: {rank:bigint; id:string; name:string}[]=[];
  const incomplete='The member roll is incomplete. No rule can be sealed until every rank is checked.';
  try {
    for(const row of b.names){
      if(!row.permissionId.startsWith(gid+'@') || typeof row.value!=='string' || !/^\d{1,20}$/.test(row.value))throw new Error();
      if(exact(row.value)&bit)grants.add(row.permissionId.slice(gid.length+1));
    }
    await pages<RawPlayer>('player',AbortSignal.timeout(15000),p=>{
      if(typeof p.guildId!=='string')throw new Error();
      if(p.guildId!==gid)return;
      if(!wardenMark(p.id) || members.has(p.id)) throw new Error();
      members.add(p.id);
      if(p.id===b.guild.owner || grants.has(p.id))return;
      const rank=rankValue(p.guildRank);
      if((rank<=old)!==(rank<=next))affected.push({rank,id:p.id,name:titleOf(p)});
    });
    for(const p of [b.me,b.target])if(p?.guildId===gid && !members.has(p.id))throw new Error();
  }catch{throw new Error(incomplete);}
  affected.sort((a,b)=>a.rank===b.rank?(a.id<b.id?-1:1):a.rank<b.rank?-1:1);
  const n=affected.length;
  const scope=members.size+' current '+(members.size===1?'member':'members')+' checked. Signing keys still need the duty.';
  if(!n)return ['No current warden gains or loses this duty. '+scope];
  return [(next>old?'Gain':'Lose')+' this duty · '+n+' '+(n===1?'warden':'wardens'),
    ...affected.map(p=>p.name+' · '+p.id+' · Rank '+p.rank),scope];
}

export async function reviewOath(b:Book,act:OathChange,bit:bigint,value:string) {
  const approval=order(b,act,bit,value);
  if(act==='rule'||act==='unrule') {
    const impact=await ruleImpact(b,bit,act==='rule'?rankValue(value):0n);
    approval.summary=approval.summary.concat(impact);
  }
  return approval;
}

export async function signOath(b:Book,act:OathChange,bit:bigint,value:string,approval:Awaited<ReturnType<typeof reviewOath>>,active:()=>boolean) {
  const beforeSign=async()=>{
    if(!active())throw new Error('The oath changed. Read the book again.');
    const fresh=await readBook(b.guild.id,b.target?.id);
    const check=await reviewOath(fresh,act,bit,value);
    if (!active() || wallet.active?.address!==b.address || fresh.me?.id!==b.me?.id ||
      JSON.stringify(check)!==JSON.stringify(approval) ||
      JSON.stringify(fresh.petitions.filter(x=>x.playerId===b.target?.id))!==JSON.stringify(b.petitions.filter(x=>x.playerId===b.target?.id)) ||
      fresh.guild.owner!==b.guild.owner || JSON.stringify(fresh.rules)!==JSON.stringify(b.rules) ||
      named(fresh,b.target?.id||'')!==named(b,b.target?.id||'')) throw new Error('The oath changed. Read the book again.');
  };
  if(txq.active.some(j=>j.source==='oaths'))throw new Error('An oath is already awaiting the ledger.');
  return txq.submit(approval.msg,{source:'oaths',label:approval.label,playerId:b.me!.id,beforeSign});
}
