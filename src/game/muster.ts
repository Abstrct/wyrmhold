/* The room and activity feed can suggest an isle. Neither can name a
 * target for battle. Follow the first visiting fleet back to its keeper. */
import { lcd } from '../chain/lcd';
import { empire } from './empire';
import { guildRead } from '../guild/api';
import { playerName } from '../realm';
import { speak } from '../lore';
import type { Raid } from '../guild/rookery-frames';

export const isleMark = (s?: string): s is string => !!s && /^2-[1-9]\d{0,19}$/.test(s);
const warden = (s:string) => /^1-[1-9]\d{0,19}$/.test(s);
export interface Muster extends Raid {
  defenderName: string; raiderName: string; since: number; visitors: number; shield: number | null;
}
export async function musterRaid(planet: string): Promise<Muster | null> {
  const me = empire.commander;
  if (!isleMark(planet) || !me?.guildId || me.restored) return null;
  const { Planet:p, planetAttributes:a } = await lcd.planet(planet);
  if (p.id !== planet || !warden(p.owner) || !/^9-[1-9]\d{0,19}$/.test(p.locationListStart)) return null;
  const [f, { Player:d }] = await Promise.all([lcd.fleet(p.locationListStart), lcd.player(p.owner)]);
  if (f.id !== p.locationListStart || f.status !== 'away' || f.locationId !== planet || !warden(f.owner) || f.owner === d.id ||
      d.id !== p.owner || d.planetId !== planet || d.guildId !== me.guildId) return null;
  const { Player:r } = await lcd.player(f.owner);
  if (r.id !== f.owner || r.fleetId !== f.id || empire.commander?.playerId !== me.playerId || empire.commander.guildId !== d.guildId) return null;
  const home = isleMark(r.planetId) && r.planetId !== planet ? r.planetId : '';
  if (home && (await lcd.planet(home)).Planet.owner !== r.id) return null;
  return {
    planet, member:d.id, attacker:r.id, fleet:f.id, home,
    defenderName:speak(playerName({playerId:d.id, name:d.name})), raiderName:speak(playerName({playerId:r.id,name:r.name})),
    since:Number(a?.blockRaiderArrived || a?.blockStartRaid) || 0, visitors:Number(p.locationListCount) || 1,
    shield:a?.planetaryShield && /^\d+$/.test(a.planetaryShield) ? Number(a.planetaryShield) : null,
  };
}

export const sameRaid = (a:Raid,b:Raid) => a.planet===b.planet && a.member===b.member &&
  a.attacker===b.attacker && a.fleet===b.fleet && a.home===b.home;

/** A bounded sample, newest reports first. Recheck all candidates even
 * when their status appears current, as old nonterminal entries persist. */
export async function reportedIsles(guildId:string) {
  const statuses = ['initiated','ongoing','shieldsVulnerable'];
  const results = await Promise.allSettled(statuses.map(async status => {
    const rows = await guildRead<{planet_id:string;updated_at?:string;defender_guild_id?:string}[]>(
      'planet-raid/status/'+status+'/page/1?limit=16');
    if (!Array.isArray(rows)) throw new Error('No reports');
    return rows.slice(0,16).filter(x=>isleMark(x?.planet_id) && (!x.defender_guild_id || x.defender_guild_id===guildId));
  }));
  if (results.every(r=>r.status==='rejected')) return null;
  const rows = results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
  rows.sort((a,b)=>(Date.parse(b.updated_at || '')||0)-(Date.parse(a.updated_at || '')||0));
  return [...new Set(rows.map(x=>x.planet_id))].slice(0,6);
}
