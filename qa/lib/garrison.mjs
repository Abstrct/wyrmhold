/* Densest ordinary roster in the local ledger. Keep every assigned slot
 * within the existing four per realm on the fleet and 8/4/4 on the isle.
 * A command beast occupies its own place. */
import { addWarden, ST } from './world.mjs';

export function fullHold(w, { name='Highwater', guildId, wyrmRealm='space' }={}) {
  const ready=(type,ambit)=>[type,ST.awake,{ambit}];
  const rank=(type,ambit,count=4)=>Array.from({length:count},()=>ready(type,ambit));
  return addWarden(w,{
    name, guildId, ore:4, lastAction:w.height-20,
    beasts:[ready(1,wyrmRealm),...rank(2,'space'),...rank(7,'air'),...rank(8,'land'),...rank(11,'water')],
    hallows:[...rank(18,'land',8),...[14,15,20,22].map(type=>ready(type,'water')),...rank(16,'space',3),ready(17,'space')]
  });
}
