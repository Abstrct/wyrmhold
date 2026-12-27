/* Two keepers for comparing whole increments and effective cost. No
 * calls leave the local ledger. Settlement changes only the fixture. */
import { readTx } from './lib/ledger.mjs';
export function winterMarket({ledger,sky}) {
  const { w, me, guilds:{hearth,mire} }=sky;
  const route=ledger.route;
  const template={ id:'10-1', owner:sky.foe.pid, substationId:mire.subId,rate:{denom:'ualpha',amount:'250'},
    accessPolicy:'openMarket',capacityMinimum:'500',capacityMaximum:'2000000',durationMinimum:'50',durationMaximum:'30000',
    rateCapacity:'500',consumerCancellationPenalty:'0.025000000000000000',providerCancellationPenalty:'0.010000000000000000',closing:false,reserveSetAside:false };
  const offers=[template,{...template,id:'10-2',rate:{denom:'uguild.0-2',amount:'1500'},rateCapacity:'3000',capacityMinimum:'5000'}];
  const terms={offers,leases:[],dest:'',sent:[]};
  const neighbour=sky.fill[0].pid;
  for(const {Player:p} of w.players.values())if(p.substationId===hearth.subId && p.id!==me.pid && p.id!==neighbour)p.substationId='';
  Object.assign(w.players.get(neighbour).gridAttributes,{capacity:'0',load:'0',structsLoad:'45250'});
  const station=w.substations.get(hearth.subId);
  Object.assign(station.gridAttributes,{capacity:'100000',load:'0',connectionCount:'2',connectionCapacity:'45000',connectionCapacityMaximum:'0'});
  ledger.route=function(method,path,q,body,res){
    const ok=data=>{res.writeHead(200,{'content-type':'application/json','access-control-allow-origin':'*'});res.end(JSON.stringify(data));};
    if(path.startsWith('/structs/address/'))return ok({address:path.split('/').pop(),playerId:me.pid,permissions:'33554431'});
    if(path==='/structs/provider')return ok({Provider:offers});
    if(path==='/structs/provider/10-1')return ok({Provider:template});
    if(path==='/structs/agreement')return ok({Agreement:terms.leases});
    if(path==='/structs/agreement/11-1')return ok({Agreement:terms.leases[0]});
    if(path==='/structs/allocation/6-8')return ok({Allocation:{id:'6-8',sourceObjectId:mire.subId,controller:me.pid,type:'providerAgreement',destinationId:terms.dest},gridAttributes:{power:'1000'}});
    if(path==='/cosmos/tx/v1beta1/txs' && method==='POST'){
      const tx=readTx(JSON.parse(body).tx_bytes);
      for(const m of tx.msgs) {
        const name=m.type.split('.').pop(); terms.sent.push(name);
        if(name==='MsgAgreementOpen')terms.leases.push({id:'11-1',providerId:template.id,owner:me.pid,allocationId:'6-8',capacity:'1000',startBlock:String(w.height),endBlock:String(w.height+100)});
        if(name==='MsgSubstationAllocationConnect'){
          terms.dest=hearth.subId;
          Object.assign(station.gridAttributes,{capacity:'101000',connectionCapacity:'45450'});
        }
        if(name==='MsgAgreementDurationIncrease')terms.leases[0].endBlock=String(Number(terms.leases[0].endBlock)+100);
        if(name==='MsgAgreementClose'){
          terms.leases.length=0;
          terms.dest='';
          Object.assign(station.gridAttributes,{capacity:'100000',connectionCapacity:'45000'});
        }
      }
    }
    return route.call(this,method,path,q,body,res);
  };
  return {...terms,stop(){ledger.route=route;}};
}
