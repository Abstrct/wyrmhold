/* The Atlas reads the occupied places, then the pieces in them. Keep the
 * overview cheap: no wallet lookups, balance queries, per-warden subscriptions
 * or global history scans. A selected hold still uses Empire's full reading. */
import { LCD_URL, STATUS_FLAGS as S, attributeEvent, type RawFleet, type RawPlanet, type RawStruct, type StructFull } from '../chain/lcd';
import { live } from '../chain/live';
import { grass } from '../chain/grass';
import { AMBITS, typeOf, type Ambit } from '../data/catalogue';
import { REALM_OF_AMBIT } from '../lore';
import { empire, touchedIds, type PlayerState } from './empire';
import type { IsleUnit, Warden } from '../realm';

export interface AtlasUnit extends IsleUnit { ambit: Ambit; slot: number; hidden: boolean }
export interface Chart {
  /** Only [] means a verified empty island. null means no reliable reading yet. */
  units: AtlasUnit[] | null;
  complete: boolean;
}
type WardenKey = Pick<Warden, 'id' | 'planetId' | 'fleetId'>;
type Piece = Pick<RawStruct, 'id' | 'owner' | 'type' | 'locationType' | 'locationId' | 'operatingAmbit' | 'slot'>;
type Status = { attributeId: string; value: string };
type Berth = { id: string; location: string; fleet: boolean; ambit?: Ambit; slot?: number };
type Places = { slots: Berth[]; complete: boolean };

function places(w: WardenKey, island?: RawPlanet | null, fleet?: RawFleet | null): Places {
  const slots: Berth[] = [];
  let complete = true;
  const add = (id: string, location: string, fleet: boolean, ambit?: Ambit, slot?: number) => {
    if (id === '') return;
    if (typeof id === 'string' && /^5-\d+$/.test(id)) slots.push({ id, location, fleet, ambit, slot });
    else complete = false;
  };
  const holder = (h: RawPlanet | RawFleet, ship: boolean) => {
    for (const key of AMBITS) {
      if (!Array.isArray(h[key])) { complete = false; continue; }
      h[key].forEach((id, slot) => add(id, h.id, ship, key, slot));
    }
  };
  if (island && island.id === w.planetId && island.owner === w.id) holder(island, false);
  else complete = false;
  if (w.fleetId) {
    if (fleet?.id !== w.fleetId || fleet.owner !== w.id) complete = false;
    else if (fleet.status === 'onStation' && fleet.locationId === w.planetId) {
      if (fleet.commandStruct !== undefined) add(fleet.commandStruct, fleet.id, true);
      holder(fleet, true);
    } else if (fleet.status !== 'away') complete = false;
  }
  return { slots, complete };
}

// Some protobuf JSON encoders omit a zero slot. The holder's array must
// still agree with that default before we put a piece at the first place.
const slotOf = (u: Piece) => u.slot === undefined ? 0 : /^\d+$/.test(u.slot) ? Number(u.slot) : NaN;

function matches(u: Piece, owner: string, place: Berth) {
  return u.id === place.id && u.owner === owner && u.locationId === place.location &&
    u.locationType === (place.fleet ? 'fleet' : 'planet') && Number.isSafeInteger(slotOf(u)) &&
    (place.ambit === undefined ? Number(u.type) === 1 :
      u.operatingAmbit === place.ambit && slotOf(u) === place.slot);
}

const absent = (st: number) => !(st & S.materialized) || !!(st & (S.shippedOut | S.stored | S.destroyed));

/** A listing never manufactures a species from its place. A stale or contradictory
 * pair of reads stays unknown until the next sighting. A veil is private to its owner. */
function chart(w: WardenKey, at: Places, read: (id: string) => { unit?: Piece; status?: number }, own = false): Chart {
  const units: AtlasUnit[] = [], seen = new Set<string>();
  let complete = at.complete;
  for (const place of at.slots) {
    const { id, fleet } = place;
    if (seen.has(id)) continue;
    seen.add(id);
    const { unit: u, status: st } = read(id);
    if (st === undefined || !Number.isSafeInteger(st) || st < 0) { complete = false; continue; }
    if (absent(st)) continue;
    if ((st & S.hidden) && !own) continue;
    const type = u && typeOf(u.type);
    if (!u || !matches(u, w.id, place) || !type || type.category !== u.locationType ||
        !AMBITS.includes(u.operatingAmbit as Ambit)) { complete = false; continue; }
    const ambit = u.operatingAmbit as Ambit, slot = slotOf(u);
    const item: AtlasUnit = { id, type: type.id, slot, ambit, hidden: !!(st & S.hidden),
      building: !(st & S.built), offline: !!(st & S.built) && !(st & S.online) };
    if (fleet) item.realm = REALM_OF_AMBIT[ambit];
    else item.plot = slot + (ambit === 'water' ? 4 : 0);
    units.push(item);
  }
  return { units: complete || units.length ? units : null, complete };
}

/** Normalize a direct reading to the same rules as the page reads. Don't infer
 * a fallen Wyrm or vacant land from an unsuccessful network request. */
export function chartForPlayer(p: PlayerState, own: boolean): Chart {
  if (p.restored) return { units: null, complete: false };
  const w = { id: p.playerId, planetId: p.planetId, fleetId: p.fleetId };
  return chart(w, places(w, p.planet?.Planet, p.fleet), (id) => {
    const s = p.structs.get(id);
    if (!s) return {};
    const unit: Piece = { id, owner: w.id, type: String(s.typeId), slot: String(s.slot), operatingAmbit: s.ambit,
      locationId: s.locationId, locationType: s.locationType };
    return { unit, status: s.status };
  }, own);
}

/* Read only the neighbourhoods containing wanted keys. The node sorts byte
 * strings. For example 5-104 precedes 5-11. The distance is just an estimate
 * for the page size. If there are more intervening records, jump to the next
 * wanted key, never follow the history of unrelated wardens. */
const endpoints = { fleet: 'Fleet', planet: 'Planet', struct: 'Struct', struct_attribute: 'structAttributeRecords' };
type Kind = keyof typeof endpoints;
const PAGE = 768;

// Two streams, paced independently. Reserve most of each pass for reading the
// occupants. Even a sky of 400 unrelated isles cannot start 400 profile reads.
const pageBudget = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ? 24 : 72;
type Budget = { left: number; holderPages: number; limited: boolean };

function ranges(ids: string[]) {
  const spans: { keys: string[]; limit: number }[] = [];
  for (let i = 0; i < ids.length;) {
    const first = i++;
    let span = 1;
    for (; i < ids.length; i++) {
      const a = ids[i - 1].slice(2), b = ids[i].slice(2);
      const length = Math.max(a.length, b.length);
      const gap = Math.max(1, Number(b.padEnd(length, '0')) - Number(a.padEnd(length, '0')));
      if (gap > 64 || span + gap > PAGE || span + gap > 10 * (i - first + 1) + 12) break;
      span += gap;
    }
    spans.push({ keys: ids.slice(first, i), limit: Math.min(PAGE, Math.ceil(span * 1.14)) });
  }
  return spans;
}

/** The same permanent piece id never acquires a new kind. Keep a bounded set
 * of static identities in memory across visits. Its occupancy and status must
 * be verified again. A Wyrm can change realms so always read it fresh. */
const fixed = new Map<string, Piece>();
function remember(u: Piece) {
  const type = typeOf(u.type);
  if (!type || type.movable || type.category !== u.locationType) return;
  if (fixed.size >= 16_384) fixed.delete(fixed.keys().next().value!);
  fixed.set(u.id, { id: u.id, type: u.type, owner: u.owner, locationType: u.locationType,
    locationId: u.locationId, slot: u.slot, operatingAmbit: u.operatingAmbit });
}

/** A small number of requests at a time, all cancellable when leaving. On a
 * throttled or unavailable node, stop after the first failure in that series. */
async function readPages<T extends RawPlanet | RawFleet | RawStruct | Status>(
  kind: Kind, ids: string[], signal: AbortSignal, budget: Budget, mark: (id: string) => void, accept: (id: string, row: T) => void,
  single?: (s: StructFull) => void,
) {
  const prefix = kind === 'struct_attribute' ? '1-' : '';
  const wanted = new Map(ids.map((id, i) => [id, i]));
  const chunks = ranges([...wanted.keys()].sort())
    .map(span => ({ ...span, rank: Math.min(...span.keys.map(k => wanted.get(k)!)) }))
    .sort((a, b) => a.rank - b.rank);
  let allowance = kind === 'planet' || kind === 'fleet' ? budget.holderPages : Infinity;
  let next = 0;
  for (const { keys, limit } of chunks) {
    let from = 0;
    while (from < keys.length && !signal.aborted) {
      const key = keys[from];
      if (!wanted.has(key)) { from++; continue; }
      if (!budget.left || !allowance) { budget.limited = true; return; }
      const wait = next - performance.now();
      if (wait > 0) await new Promise(resolve => window.setTimeout(resolve, wait));
      if (signal.aborted) return;
      if (!budget.left) { budget.limited = true; return; }
      allowance--; budget.left--;
      mark(key);
      next = performance.now() + 150;
      const solo = single && keys.length - from === 1;
      const page = 'pagination.limit=' + limit + '&pagination.key=' + encodeURIComponent(btoa(prefix + key));
      const url = LCD_URL + '/structs/' + kind + (solo ? '/' + key : '?' + page);
      const ctl = new AbortController(), stop = () => ctl.abort();
      const timer = window.setTimeout(stop, 12_000);
      signal.addEventListener('abort', stop, { once: true });
      try {
        const res = await fetch(url, { signal: ctl.signal, credentials: 'omit' });
        if (!res.ok) {
          if (res.status === 429) budget.left = 0;
          if (solo && res.status === 404) break;
          return;
        }
        const json = await res.json();
        if (solo) {
          if (json?.Struct?.id === key) single!(json);
          break;
        }
        const list: T[] = json?.[endpoints[kind]];
        if (!Array.isArray(list) || !list.length) break;
        let last = '';
        for (const r of list) {
          if (!r || typeof r !== 'object') continue;
          const field = 'attributeId' in r ? r.attributeId : r.id;
          if (typeof field !== 'string' || !field.startsWith(prefix)) continue;
          last = field.slice(prefix.length);
          if (wanted.delete(last)) accept(last, r);
        }
        if (!json.pagination?.next_key || last < key) break;
        while (from < keys.length && keys[from] <= last) from++;
      } catch { return; }
      finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
      }
    }
  }
}

interface Draft {
  since: number;
  planet?: RawPlanet;
  fleet?: RawFleet;
  pieces: Map<string, Piece>;
  status: Map<string, number>;
}

interface Island {
  w: WardenKey;
  revision: number;
  attempted: number;
  objects: string[];
  draft?: Draft;
  chart?: Chart;
}

/** One book per open screen. Survey the sky in the background while the
 * commander and a chosen hold take precedence through their existing watch. */
export class AtlasSurvey {
  private readonly islands = new Map<string, Island>();
  private readonly owner = new Map<string, string>();
  private readonly dirty = new Set<Island>();
  private readonly controller = new AbortController();
  private readonly off: (() => void)[] = [];
  private order = new Map<string, number>();
  private running = false;
  private limited = false;
  private timer = 0;
  private nextRead = 0;
  private renewal = 0;

  constructor(private publish: (id: string, current: Chart, moved: boolean) => void, private progress = () => {}) {
    const mark = (object: string) => {
      const id = this.owner.get(object);
      const island = id && this.islands.get(id);
      if (island && !empire.isTracked(island.w.id)) this.queue(island);
    };
    let nextRenew = 0;
    const renew = () => {
      if (this.renewal) return;
      // Coalesce short reconnects without losing the final gap.
      if (Date.now() < nextRenew) {
        this.renewal = window.setTimeout(() => { this.renewal = 0; renew(); }, nextRenew - Date.now());
        return;
      }
      nextRenew = Date.now() + 60_000;
      for (const island of this.islands.values()) if (!empire.isTracked(island.w.id)) this.queue(island);
    };
    let lastBell = live.time;
    let deadline = empire.commander?.daily?.deadline;
    this.off.push(live.onTx((tx) => {
      for (const e of tx.events) {
        if (e.type === 'EventStructAttribute') {
          const change = attributeEvent(e.type, e.data);
          if (change?.name === 'status') {
            if (absent(Number(change.value))) fixed.delete(change.objectId);
            mark(change.objectId);
          }
        } else if (e.type === 'EventPlayer') {
          const row = e.data?.player ?? e.data;
          this.moved(row?.id, row?.planetId, row?.fleetId);
        } else if (/^Event(Planet|Fleet|Struct|FleetDepotShipIn|FleetDepotShipOut|StructDestroyed)$/.test(e.type)) {
          for (const id of touchedIds(e.type, e.data)) { fixed.delete(id); mark(id); }
        }
      }
    }), live.onReconnect(renew), grass.onReconnect(() => {
      if (live.state !== 'live') renew();
    }), live.onBlock(({ time }) => {
      // At the daily boundary an unfinished rig goes to sleep without a
      // transaction. Use the ledger clock, never this device's local date.
      const now = Date.parse(time);
      if (!now || now <= lastBell) return;
      const turn = deadline || (Math.floor(lastBell / 86_400_000) + 1) * 86_400_000;
      if (lastBell && lastBell < turn && now >= turn) {
        for (const island of this.islands.values()) {
          if (empire.isTracked(island.w.id)) continue;
          const awake = island.chart?.units?.some(u => (u.type === 14 || u.type === 15) && !u.building && !u.offline);
          if (awake || island.draft?.status.size) this.queue(island);
        }
      }
      lastBell = now;
      deadline = empire.commander?.daily?.deadline;
      if (deadline && deadline <= now) deadline = undefined;
    }), grass.onMsg((m) => {
      if (live.state === 'live') return;
      if (m.parts[1] === 'planet' && (m.stub || /struct|fleet/.test(m.category))) mark(m.parts[2]);
      if (m.parts[1] === 'player') this.moved(m.data.id, m.data.planet_id, m.data.fleet_id);
    }));
  }

  start(ws: Warden[]) {
    for (const w of ws) {
      if (this.islands.has(w.id)) continue;
      const island: Island = { w, revision: 0, attempted: 0, objects: [] };
      this.islands.set(w.id, island);
      this.track(island, []);
      this.queue(island);
    }
  }

  /** Forget departed occupants, including an old hold that the warden replaced. */
  private track(island: Island, ids: string[]) {
    const w = island.w;
    for (const id of island.objects) if (this.owner.get(id) === w.id) this.owner.delete(id);
    island.objects = [w.id, w.planetId, w.fleetId, ...ids].filter(Boolean);
    for (const id of island.objects) this.owner.set(id, w.id);
  }

  private moved(id: string, planet?: string, fleet?: string) {
    const island = this.islands.get(id);
    if (!island || empire.isTracked(id)) return;
    const w = island.w;
    const planetId = typeof planet === 'string' && (planet === '' || /^2-\d+$/.test(planet)) ? planet : w.planetId;
    const fleetId = typeof fleet === 'string' && (fleet === '' || /^9-\d+$/.test(fleet)) ? fleet : w.fleetId;
    if (planetId === w.planetId && fleetId === w.fleetId) return;
    w.planetId = planetId;
    w.fleetId = fleetId;
    this.track(island, []);
    this.update(island, { units: null, complete: false }, true);
    this.queue(island);
  }

  private queue(island: Island, resume = false) {
    if (!resume) island.draft = undefined;
    island.revision++;
    if (!island.w.planetId) { this.dirty.delete(island); return; }
    this.dirty.add(island);
    this.schedule();
  }

  private schedule() {
    if (this.timer || this.running || !this.dirty.size || this.controller.signal.aborted) return;
    this.timer = window.setTimeout(() => { this.timer = 0; void this.read(); }, Math.max(125, this.nextRead - Date.now()));
    this.progress();
  }

  record(id: string) { return this.islands.get(id)?.chart; }

  /** Signing out must also close the veil on a previously commanded isle. */
  release(id: string) {
    const island = this.islands.get(id);
    const current = island?.chart;
    if (island && current?.units?.some(u => u.hidden)) {
      const visible = current.units.filter(u => !u.hidden);
      this.update(island, { ...current, units: current.complete || visible.length ? visible : null });
    }
  }

  retry(id: string) {
    const island = this.islands.get(id);
    if (island) this.queue(island);
  }

  prioritize(shown: string[]) {
    this.order = new Map(shown.map((id, i) => [id, i]));
  }

  summary() {
    let charted = 0, total = 0;
    for (const island of this.islands.values()) if (island.w.planetId) {
      total++;
      if (island.chart?.complete) charted++;
    }
    return { total, charted, busy: this.running || !!this.timer, limited: this.limited };
  }

  more() {
    if (this.running || this.timer) return;
    for (const island of this.islands.values()) if (!island.chart?.complete) this.queue(island, true);
  }

  private update(island: Island, current: Chart, moved = false) {
    const prev = island.chart;
    if (!moved && prev && prev.complete === current.complete && JSON.stringify(prev.units) === JSON.stringify(current.units)) return;
    island.chart = current;
    this.publish(island.w.id, current, moved);
  }

  confirm(p: PlayerState, own: boolean) {
    const island = this.islands.get(p.playerId);
    if (!island || p.restored || typeof p.planetId !== 'string') return;
    const moved = island.w.planetId !== p.planetId || island.w.fleetId !== p.fleetId;
    island.w.planetId = p.planetId;
    island.w.fleetId = p.fleetId;
    this.track(island, [...p.structs.keys()]);
    const current = p.planetId ? chartForPlayer(p, own) : { units: null, complete: false };
    // An older aggregate request must never overwrite a fresh direct read,
    // even if that new reading could only verify part of the garrison.
    island.revision++;
    this.dirty.delete(island);
    island.draft = undefined;
    this.update(island, current, moved);
  }

  /** On a sparse sky, continue where the last pass stopped. A filter comes
   * first. Within that group, give unread keys a turn before failed keys. */
  private pending() {
    const rank = (s: Island) => this.order.get(s.w.id) ?? this.order.size;
    const group = (s: Island) => Number(!this.order.has(s.w.id));
    const pending = [...this.dirty].sort((a, b) => group(a) - group(b) || a.attempted - b.attempted || rank(a) - rank(b));
    this.dirty.clear();
    const now = Date.now();
    return pending.map(island => {
      if (!island.draft || !(island.draft.planet || island.draft.fleet) || now - island.draft.since > 120_000) {
        island.draft = { since: now, pieces: new Map(), status: new Map() };
      }
      return { island, version: island.revision, draft: island.draft };
    });
  }

  private async read() {
    const { signal } = this.controller;
    if (signal.aborted || !this.dirty.size) { this.progress(); return; }
    this.running = true;
    const pending = this.pending();
    // On a dispersed map, filling the queue faster than we can read the
    // figures causes old partial reads to expire before we reach them.
    // Keep one page free for a newly prioritised island on every pass.
    const ready = pending.filter(({ island, draft }) => draft.planet && (!island.w.fleetId || draft.fleet)).length;
    const left = pageBudget();
    const budget = { left, holderPages: Math.max(1, left / 6 - ready), limited: false };
    const mark = (id: string) => {
      const island = this.islands.get(this.owner.get(id) || '');
      if (island) island.attempted = Date.now();
    };
    try {
      const planets = new Map<string, Draft>(), fleets = new Map<string, Draft>();
      for (const { island: { w }, draft } of pending) {
        if (!draft.planet) planets.set(w.planetId, draft);
        if (w.fleetId && !draft.fleet) fleets.set(w.fleetId, draft);
      }
      await Promise.all([
        readPages<RawPlanet>('planet', [...planets.keys()], signal, budget, mark, (id, p) => { planets.get(id)!.planet = p; }),
        readPages<RawFleet>('fleet', [...fleets.keys()], signal, budget, mark, (id, f) => { fleets.get(id)!.fleet = f; }),
      ]);
      if (signal.aborted) return;
      const finish: (() => void)[] = [];
      const todo = new Set<string>(), status = new Set<string>();
      const waiting = new Map<string, { draft: Draft; done: () => void }>();
      // Finish partially read isles before investing in the next set.
      pending.sort((a, b) => Number(this.order.has(b.island.w.id)) - Number(this.order.has(a.island.w.id)) ||
        Number(!!b.draft.pieces.size) - Number(!!a.draft.pieces.size) || a.draft.since - b.draft.since);
      for (const { island, version, draft } of pending) {
        if (version !== island.revision) continue;
        const w = island.w;
        const at = places(w, draft.planet, draft.fleet);
        this.track(island, at.slots.map(s => s.id));
        const missing = new Set<string>();
        let sent = false;
        const send = () => {
          if (sent || version !== island.revision || signal.aborted) return;
          sent = true;
          const current = chart(w, at, id => ({ unit: draft.pieces.get(id), status: draft.status.get(id) }), w.id === empire.commander?.playerId);
          // Resume interrupted work, but do not pin a contradictory holder
          // in the draft. A retry must ask for its slots again.
          if (current.complete || (!missing.size && draft.planet && (!w.fleetId || draft.fleet))) island.draft = undefined;
          this.update(island, current);
        };
        for (const place of at.slots) {
          const { id } = place;
          const u = fixed.get(id);
          if (u && !matches(u, w.id, place)) fixed.delete(id);
          else if (u) draft.pieces.set(id, u);
          if (!draft.pieces.has(id)) todo.add(id);
          if (!draft.status.has(id)) status.add(id);
          if (!todo.has(id) && !status.has(id)) continue;
          missing.add(id);
          waiting.set(id, { draft, done: () => {
            if (version !== island.revision || signal.aborted) return;
            const u = draft.pieces.get(id)!;
            if (!matches(u, w.id, place) || absent(draft.status.get(id)!)) fixed.delete(id);
            else remember(u);
            missing.delete(id);
            if (!missing.size) send();
          } });
        }
        if (!missing.size) send();
        finish.push(send);
      }
      const singles = new Set(ranges([...todo].sort()).filter(b => b.keys.length === 1).map(b => b.keys[0]));
      const got = (id: string, u?: Piece, st?: string) => {
        const row = waiting.get(id);
        if (!row) return;
        if (u) row.draft.pieces.set(id, u);
        if (st != null && /^\d+$/.test(st)) row.draft.status.set(id, Number(st));
        if (row.draft.pieces.has(id) && row.draft.status.has(id)) {
          waiting.delete(id);
          row.done();
        }
      };
      await Promise.all([
        readPages<RawStruct>('struct', [...todo], signal, budget, mark, got, s => got(s.Struct.id, s.Struct, s.structAttributes?.status)),
        readPages<Status>('struct_attribute', [...status].filter(id => !singles.has(id)), signal, budget, mark, (id, s) => got(id, undefined, s.value)),
      ]);
      for (const send of finish) send();
    } finally {
      this.running = false;
      this.limited = budget.limited;
      if (!signal.aborted) {
        this.nextRead = Date.now() + 1000;
        this.schedule();
        this.progress();
      }
    }
  }

  dispose() {
    clearTimeout(this.timer);
    clearTimeout(this.renewal);
    this.controller.abort();
    for (const f of this.off) f();
  }
}
