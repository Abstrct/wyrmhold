import { LCD_URL, attributeEvent, lcd, num } from '../chain/lcd';
import { live } from '../chain/live';
import { grass, grassGrid, type GrassMsg } from '../chain/grass';
import { guildList } from '../guild/api';
import { safeEach } from '../core/util';

/* ── Omen-sight: who holds wildroot unbrewed, and who has slept ─────── */

export interface Sight { ore: number; lastAction: number }

/* The sight of every warden, read whole once and then kept current from GRASS: each wildroot or
 * bell change patches one entry. GRASS never says when a value is cleared (the indexer deletes
 * the row and sends nothing), and wildroot is cleared whenever it is all brewed or all plundered,
 * so a wildroot movement in the ledger of goods (mined, refined, seized) re-reads that one warden.
 * Without GRASS, or after any gap in it, the whole sight is read again once it is a minute old. */
const sight = {
  map: new Map<string, Sight>(),
  /** When the last whole read landed (0: never, or since a gap). */
  at: 0,
  /** Ordering is by the start of the read. A delayed profile may predate
   * a newer complete reading, even for a value that has since been cleared. */
  lastWhole: 0,
  readingSince: 0,
  /** Entries GRASS changed while a whole read was in flight: they are newer than what it brings. */
  during: null as Map<string, Partial<Sight>> | null,
  reading: null as Promise<Map<string, Sight>> | null,
  listeners: new Set<(map:Map<string,Sight>, ready:boolean) => void>(),
  recheck: new Set<string>(),
  recheckT: 0 as ReturnType<typeof setTimeout> | 0,
};

/** Hear when the sight changes (a patch from GRASS or a whole read). */
let timer = 0;
function refreshOpenSight() {
  if (sight.listeners.size && !document.hidden) void omenSight().catch(() => {});
}
export function onSight(f:(map:Map<string,Sight>, ready:boolean)=>void) {
  sight.listeners.add(f);
  if (sight.listeners.size===1) {
    // While the feed is healthy these checks only look at the cache.
    timer=window.setInterval(refreshOpenSight,30_000);
    document.addEventListener('visibilitychange',refreshOpenSight);
  }
  return () => {
    sight.listeners.delete(f);
    if (!sight.listeners.size) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange',refreshOpenSight);
    }
  };
}
function sightChanged() {
  if (sight.at) safeEach(sight.listeners,f=>f(sight.map,true));
}

function sightEntry(pid: string): Sight {
  let s = sight.map.get(pid);
  if (!s) { s = { ore: 0, lastAction: 0 }; sight.map.set(pid, s); }
  return s;
}

/** Every warden's stored (plunderable) wildroot and last-stirred bell. */
export async function omenSight(force = false): Promise<Map<string, Sight>> {
  const fresh = sight.at && (grass.live ? true : Date.now() - sight.at < 60_000);
  if (!force && fresh) return sight.map;
  if (sight.reading && !force) return sight.reading;
  // a forced read starts after any read already under way: that one may predate what the caller knows
  const before = sight.reading?.catch(() => null);
  const p: Promise<Map<string, Sight>> = (before ? before.then(readSight) : readSight()).finally(() => { if (sight.reading === p) sight.reading = null; });
  sight.reading = p;
  return p;
}

async function readSight(): Promise<Map<string, Sight>> {
  sight.readingSince = sightOrder();
  sight.during = new Map();
  try {
    const rows = await sightFromGuild() ?? await sightFromLedger();
    const map = new Map<string, Sight>();
    const at = (pid: string) => { let s = map.get(pid); if (!s) { s = { ore: 0, lastAction: 0 }; map.set(pid, s); } return s; };
    for (const r of rows) {
      if (r.attr === 'ore') at(r.pid).ore = r.value; else at(r.pid).lastAction = r.value;
    }
    for (const [pid, s] of sight.during) map.set(pid, { ...at(pid), ...s });
    // patch the one map in place: screens holding it see the new sight at once
    sight.map.clear();
    for (const pid of updated.keys()) if (!map.has(pid)) updated.delete(pid);
    for (const [k, v] of map) sight.map.set(k, v);
    sight.lastWhole = sight.readingSince;
    sight.at = Date.now();
    sightChanged();
    return sight.map;
  } catch (e) {
    sight.at = 0;
    safeEach(sight.listeners,f=>f(sight.map,false));
    throw e;
  } finally { sight.during = null; }
}

type SightRow = { pid: string; attr: 'ore' | 'lastAction'; value: number };

async function sightFromGuild(): Promise<SightRow[] | null> {
  const read = async (attr: 'ore' | 'lastAction') => {
    // A full page does not prove that the last row was reached. Use the
    // node's continuation keys if the index outgrows one complete page.
    const rows = await guildList<{ object_id: string; val: string }>(`grid/attribute-type/${attr}/object-type/player`, 10_000);
    if (!rows || rows.length >= 10_000 || rows.some(r => !/^1-\d+$/.test(r.object_id) || !/^\d+$/.test(r.val))) return null;
    return rows.map(g => ({ pid: g.object_id, attr, value: Number(g.val) }));
  };
  const [ore, last] = await Promise.all([read('ore'), read('lastAction')]);
  return ore && last ? [...ore, ...last] : null;
}

/** The ledger node's grid records, keyed "<attr>-1-<warden index>": 0 is stored wildroot, 11 the last rite's bell. */
async function sightFromLedger(): Promise<SightRow[]> {
  const signal = AbortSignal.timeout(20_000);
  const range = async (prefix: string, attr: SightRow['attr']) => {
    const rows: SightRow[] = [], seen = new Set<string>();
    let key = btoa(prefix);
    // A node may cap even the first page well below the requested size.
    // An interrupted or cycling response must not make a prize disappear.
    while (key && atob(key).startsWith(prefix)) {
      if (seen.has(key) || seen.size >= 32) throw new Error('The ledger did not finish listing the stores');
      seen.add(key);
      const r = await fetch(`${LCD_URL}/structs/grid?pagination.limit=8000&pagination.key=${encodeURIComponent(key)}`, { signal });
      if (!r.ok) throw new Error(`The ledger answered ${r.status}`);
      const page = await r.json();
      if (!Array.isArray(page?.gridRecords)) throw new Error('The ledger omitted the stores');
      for (const g of page.gridRecords) {
        if (!g.attributeId.startsWith(prefix)) continue;
        const pid = '1-' + g.attributeId.slice(prefix.length);
        if (!/^1-\d+$/.test(pid) || !/^\d+$/.test(g.value)) throw new Error('The ledger could not say what was stored');
        rows.push({ pid, attr, value: Number(g.value) });
      }
      key = page.pagination?.next_key;
    }
    return rows;
  };
  const [ore, last] = await Promise.all([range('0-1-', 'ore'), range('11-1-', 'lastAction')]);
  return [...ore, ...last];
}

// A player reading includes both values, but can finish after an event
// has changed one of them. Give each field its own order, including clears.
let order=0;
export function sightOrder() { return ++order; }
const updated=new Map<string,Sight>();
function sightPatch(pid:string, patch:Partial<Sight>, began=sightOrder()) {
  if (began < sight.lastWhole) return false;
  const row=sightEntry(pid);
  const when=updated.get(pid) ?? {ore:0,lastAction:0};
  updated.set(pid,when);
  let changed=false;
  for (const key of ['ore','lastAction'] as const) {
    const value=patch[key];
    if (value==null || !Number.isSafeInteger(value) || value<0 || when[key]>began) continue;
    when[key]=began;
    if (row[key]!==value) { row[key]=value; changed=true; }
    if (sight.during && began > sight.readingSince) sight.during.set(pid,{...sight.during.get(pid),[key]:value});
  }
  return changed;
}

/** Bring a watched profile and its beacon into step without another GET. */
export function confirmSight(pid:string, patch:Partial<Sight>, began?:number) {
  if (!sight.at && !sight.during) return;
  if (sightPatch(pid,patch,began)) sightChanged();
}

/** Read again, from the ledger node, the wildroot of wardens GRASS says moved some. A handful at a time. */
function recheckOre(pid: string) {
  sight.recheck.add(pid);
  if (sight.recheckT) return;
  sight.recheckT = setTimeout(async () => {
    sight.recheckT = 0;
    const ids = [...sight.recheck].slice(0, 12);
    for (const id of ids) sight.recheck.delete(id);
    const began=sightOrder();
    const got = await Promise.all(ids.map((id) => lcd.player(id).then(p =>
      p.Player?.id === id && p.gridAttributes ? { id, ore: num(p.gridAttributes.ore) } : null, () => null)));
    let any = false;
    for (const g of got) if (g && sightPatch(g.id,{ore:g.ore},began)) any=true;
    if (any) sightChanged();
    if (sight.recheck.size) recheckOre([...sight.recheck][0]);
  }, 1500);
}

/* ── Following GRASS ───────────────────────────────────────────────── */

if (typeof window !== 'undefined') {
  // The public event feed still names changes and clears when the guild's
  // indexer is unavailable, even for wardens the player is not inspecting.
  live.onTx(tx => {
    if (grass.live || (!sight.at && !sight.during)) return;
    let changed = false;
    for (const e of tx.events) {
      if (e.type !== 'EventGrid') continue;
      const r = attributeEvent(e.type,e.data);
      if (r && /^1-\d+$/.test(r.objectId) && (r.name === 'ore' || r.name === 'lastAction')) {
        if (sightPatch(r.objectId, { [r.name]: num(r.value) })) changed = true;
      }
    }
    if (changed) sightChanged();
  });
  grass.onMsg((m: GrassMsg) => {
    if (!sight.at && !sight.during) return;
    const g = grassGrid(m);
    if (g) {
      if (g.objectType !== 'player' || (g.attr !== 'ore' && g.attr !== 'lastAction')) return;
      confirmSight(g.objectId, g.attr === 'ore' ? { ore: Number(g.value) || 0 } : { lastAction: Number(g.value) || 0 });
      return;
    }
    // structs.inventory.ore.<guild>.<player>.<address>: wildroot dug, brewed or carried off
    if (m.parts[1] === 'inventory' && m.parts[2] === 'ore') {
      for (const id of [m.parts[4], m.data.counterparty_player_id]) if (typeof id === 'string' && /^1-\d+$/.test(id)) recheckOre(id);
      return;
    }
    // a raid that seized wildroot: the isle's warden has less now
    if (m.parts[1] === 'planet' && m.category === 'raid_status' && /^1-\d+$/.test(m.parts[3] || '')) recheckOre(m.parts[3]);
  });
  // whatever passed while GRASS was away was missed: read whole again when next asked
  grass.onReconnect(() => {
    sight.at = 0;
    // A request already in flight may have started before the gap.
    if (sight.listeners.size && !document.hidden) void omenSight(!!sight.reading).catch(() => {});
  });
  grass.onState((s) => { if (s === 'down') sight.at = Math.min(sight.at, Date.now() - 55_000) || 0; });
}
