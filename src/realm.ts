/* Reading the ledger as a realm: a warden's beasts and hallows on an isle, free summoning
 * circles (slots), and the wardens abroad. */
import { LCD_URL, lcd, num, type PlanetFull, type RawFleet, type RawPlayer } from './chain/lcd';
import type { OwnedStruct, PlayerState } from './game/empire';
import { reservedSlots } from './game/actions';
import { AMBIT_FLAG, AMBITS, type Ambit, type StructType } from './data/catalogue';
import { REALM_OF_AMBIT, skyHolds, type Realm } from './lore';
import { grass } from './chain/grass';
import { guildList } from './guild/api';
export { onSight, omenSight, type Sight } from './game/sight';
import { txq } from './wallet/queue';

export interface IsleUnit { id: string; type: number; realm?: Realm; offline?: boolean; building?: boolean; plot?: number }

/** Where a struct stands in the realm, or null if it isn't on the isle (destroyed, or away with the warband). */
export function realmOf(s: OwnedStruct): Realm { return REALM_OF_AMBIT[(s.ambit as Ambit)] || 'wilds'; }

export function unitsOf(p: PlayerState): IsleUnit[] {
  const out: IsleUnit[] = [];
  const away = p.fleet?.status === 'away';
  for (const s of p.structs.values()) {
    if (s.destroyed || !s.typeId) continue;
    const fleetBeast = s.type?.category === 'fleet';
    if (fleetBeast && away) continue;
    const u: IsleUnit = { id: s.id, type: s.typeId, offline: s.built && !s.online, building: !s.built };
    if (fleetBeast) u.realm = realmOf(s);
    else u.plot = s.slot + (s.ambit === 'water' ? 4 : 0);
    out.push(u);
  }
  return out;
}

/** A free circle for a summoning of type `t`, honouring queued summonings. */
export function freeCircle(p: PlayerState, t: StructType): { ambit: Ambit; slot: number } | null {
  const where = t.category;
  const holder = (where === 'planet' ? p.planet?.Planet : p.fleet) as unknown as Record<string, string[] | string> | undefined;
  if (!holder) return null;
  const held = reservedSlots(p.playerId);
  for (const a of AMBITS) {
    if (!(t.possibleAmbit & AMBIT_FLAG[a])) continue;
    const ids = (holder[a] as string[]) || [];
    const n = Math.max(num(holder[a + 'Slots'] as string), ids.length);
    for (let i = 0; i < n; i++) if (!ids[i] && !held.has(`${where}:${a}:${i}`)) return { ambit: a, slot: i };
  }
  return null;
}

export function owned(p: PlayerState, typeId: number) {
  let n = 0;
  for (const s of p.structs.values()) if (s.typeId === typeId && !s.destroyed) n++;
  return n;
}

/* ── Wardens abroad ─────────────────────────────────────────────────── */

export interface Warden { id: string; name: string; guildId: string; planetId: string; fleetId: string; address: string }

let roster: { at: number; list: Warden[] } | null = null;

/** The newest wardens with isles, straight from the ledger (one page, newest first). While GRASS
 * streams, the list is kept current from it (a warden renamed, a new isle claimed, a newcomer) and
 * lives half an hour; without it, five minutes. */
export async function wardens(limit = 400): Promise<Warden[]> {
  if (roster && Date.now() - roster.at < (grass.live ? 30 : 5) * 60_000) return roster.list;
  const r = await fetch(`${LCD_URL}/structs/player?pagination.limit=${limit}&pagination.reverse=true`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`The ledger answered ${r.status}`);
  const body = await r.json() as { Player?: RawPlayer[] };
  const list = (body.Player || [])
    .filter((p) => p.planetId)
    .map((p) => ({ id: p.id, name: p.name || '', guildId: p.guildId, planetId: p.planetId, fleetId: p.fleetId, address: p.primaryAddress }));
  roster = { at: Date.now(), list };
  return list;
}

/** A player row from GRASS (structs.player.<guild>.<player>, snake_case): fold it into the roster. */
function rosterPatch(d: Record<string, unknown>) {
  if (!roster || typeof d.id !== 'string') return;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const i = roster.list.findIndex((w) => w.id === d.id);
  const name = s(d.username) || s(d.name);
  if (i >= 0) {
    const w = roster.list[i];
    const next = { ...w, name: name || w.name, guildId: s(d.guild_id) || w.guildId, planetId: s(d.planet_id) || w.planetId, fleetId: s(d.fleet_id) || w.fleetId };
    // a warden whose isle is gone (spent and not yet replaced) leaves the sky
    if ('planet_id' in d && !d.planet_id) roster.list.splice(i, 1); else roster.list[i] = next;
  } else if (s(d.planet_id)) {
    roster.list.unshift({ id: d.id, name, guildId: s(d.guild_id), planetId: s(d.planet_id), fleetId: s(d.fleet_id), address: s(d.primary_address) });
  }
}

export const wardenName = (w: { name: string; id: string }) => w.name || `Warden ${w.id}`;
/** A player's name for display. The player record stands its sigil in for a missing name; say "Warden 1-3" instead. */
export const playerName = (p: { name?: string; playerId: string }) => (p.name && p.name !== p.playerId ? p.name : `Warden ${p.playerId}`);

/* ── Raiders overhead ───────────────────────────────────────────────── */

interface ApiFleet { id: string; owner: string; status: string; location_type: string; location_id: string; location_list_forward: string; location_list_backward: string }

/** Foreign warbands hanging in an isle's sky, first in line first. One Guild API read of every
 * warband at the isle when it can answer; else the ledger's visitor list, one warband at a time. */
export async function raidersAt(planet: { Planet: { id: string; owner: string; locationListStart: string } } | null): Promise<{ fleetId: string; owner: string }[]> {
  if (!planet?.Planet.locationListStart) return [];
  const isle = planet.Planet;
  const keep = (f: { owner: string; status: string; locationId: string }) => f.owner !== isle.owner && f.status === 'away' && f.locationId === isle.id;
  const here = await guildList<ApiFleet>(`fleet/list/location/${encodeURIComponent(isle.id)}`, 200);
  if (here) {
    // walk the ledger's own line through the rows, so the order is the ledger's
    const byId = new Map(here.map((f) => [f.id, f]));
    const out: { fleetId: string; owner: string }[] = [];
    const seen = new Set<string>();
    for (let id = isle.locationListStart; id && byId.has(id) && !seen.has(id); id = byId.get(id)!.location_list_forward) {
      seen.add(id);
      const f = byId.get(id)!;
      if (keep({ owner: f.owner, status: f.status, locationId: f.location_id })) out.push({ fleetId: f.id, owner: f.owner });
    }
    // nothing matched the isle's own line: the indexer and the isle disagree, so ask the ledger
    if (seen.size) return out;
  }
  const out: { fleetId: string; owner: string }[] = [];
  let id = isle.locationListStart;
  for (let guard = 0; id && guard < 24; guard++) {
    const f = await lcd.fleet(id).catch(() => null);
    if (!f) break;
    if (keep(f)) out.push({ fleetId: f.id, owner: f.owner });
    id = f.locationListForward;
  }
  return out;
}

/** The list of visitors may arrive after the warband has left or the
 * warden has changed Hold. Invalidate it as soon as the queue changes,
 * including when a visitor departs and comes back during an earlier read. */
export function raiderWatch(current: () => PlayerState | null, interval: number, changed: (rows: Raiders) => void) {
  function key(p: PlayerState | null) {
    const isle = p?.planet?.Planet;
    if (!p || p.restored || !isle?.locationListStart || isle.id !== p.planetId || isle.owner !== p.playerId) return '';
    const a = p.planet?.planetAttributes;
    return [p.playerId, isle.id, isle.locationListStart, isle.locationListCount, isle.locationListLast,
      a?.blockStartRaid, a?.blockRaiderArrived].join('|');
  }
  let mark = '', version = 0, next = 0, reading = false;
  let rows: Raiders = [];
  return (force = false) => {
    const p = current(), now = key(p);
    if (mark !== now) {
      mark = now;
      version++;
      rows = [];
      reading = false;
      next = 0;
    }
    if (!mark || !p?.planet || reading || (!force && Date.now() < next)) return rows;
    const ticket = version;
    next = Date.now() + interval;
    reading = true;
    void raidersAt(p.planet).then(result => {
      if (ticket !== version || now !== key(current())) return;
      if (JSON.stringify(rows) === JSON.stringify(result)) return;
      rows = result;
      changed(rows);
    }, () => { /* ask again on the next reading */ }).finally(() => { if (ticket === version) reading = false; });
    return rows;
  };
}
type Raiders = Awaited<ReturnType<typeof raidersAt>>;

/** A ride of `playerId`'s warband to `isle` is queued, in flight, or landed within the last minute and a half. */
function ridingTo(playerId: string | undefined, isle: string): boolean {
  if (!playerId) return false;
  return txq.jobs.some((j) => j.playerId === playerId
    && j.msgs.some((m) => /MsgFleetMove$/.test(m.typeUrl) && (m.value as { destinationLocationId?: string }).destinationLocationId === isle)
    && (['queued', 'waiting', 'signing', 'pending'].includes(j.status) || (j.status === 'success' && Date.now() - j.updatedAt < 90_000)));
}

/** An isle's sky holds 1 + its extra places of foreign warbands at once (msg_server_fleet_move.go), and the
 * ledger refuses a ride into a full one ("queue_full"). Why `rider` cannot ride there now, or null if it can. */
export function skyFull(isle: PlanetFull | null | undefined, rider?: { planetId: string; fleet: RawFleet | null; playerId?: string } | null): string | null {
  if (!isle || isle.Planet.id === rider?.planetId) return null;
  // a warband already in that sky is one of the raiders it holds
  if (rider?.fleet?.status === 'away' && rider.fleet.locationId === isle.Planet.id) return null;
  // our own ride there is on its way or just landed: the isle may count our warband before our record does
  if (ridingTo(rider?.playerId, isle.Planet.id)) return null;
  const cap = 1 + num(isle.Planet.locationListExtra);
  return num(isle.Planet.locationListCount) >= cap ? `Another warband already hangs over that isle, and ${skyHolds(cap)}. You can ride out once it leaves.` : null;
}

if (typeof window !== 'undefined') {
  grass.onMsg(m=>{
    if (m.parts[1]!=='player') return;
    if (!m.stub) rosterPatch(m.data);
    else if (roster) roster.at=0;
  });
  grass.onReconnect(()=>{ if (roster) roster.at=0; });
}
