/* The REST channel: the chain's LCD (Cosmos REST). Read-only, CORS-open on the
 * public testnet. Numbers arrive as strings; models keep big values as
 * strings and convert small, bounded fields (slots, health, status) once,
 * here at the boundary. */

import type { Opening } from '../pow/work.ts';

const ENV = (import.meta as { env?: Record<string, string | undefined> }).env || {};
export const LCD_URL = ENV.VITE_LCD_URL || 'https://public.testnet.structs.network';

export class LcdError extends Error {
  status: number; code?: number;
  constructor(message: string, status: number, code?: number) { super(message); this.status = status; this.code = code; }
}

/** The same read asked twice at once is one request; each caller still parses its own copy. */
const inflight = new Map<string, Promise<{ status: number; ok: boolean; text: string }>>();

async function fetchText(path: string, timeoutMs: number) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(LCD_URL + path, { signal: ctl.signal });
    return { status: res.status, ok: res.ok, text: await res.text() };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new LcdError('The ledger-keeper took too long to answer', 0);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function get<T>(path: string, timeoutMs = 20000): Promise<T> {
  let pending = inflight.get(path);
  if (!pending) {
    pending = fetchText(path, timeoutMs).finally(() => inflight.delete(path));
    inflight.set(path, pending);
  }
  const res = await pending;
  let body: unknown;
  try { body = JSON.parse(res.text); } catch { throw new LcdError(`The ledger-keeper answered ${res.status} in a strange tongue`, res.status); }
  if (!res.ok) {
    const b = body as { message?: string; code?: number };
    throw new LcdError(b?.message || `The ledger-keeper answered ${res.status}`, res.status, b?.code);
  }
  return body as T;
}

/* ── Raw shapes (as the LCD sends them) ─────────────────────────────────── */

export interface RawPlayer {
  id: string; index: string; guildId: string; substationId: string; creator: string; primaryAddress: string;
  planetId: string; fleetId: string; guildRank: string; name: string; pfp: string; pfpClientRenderAttributes: string;
}
export interface Grid {
  ore?: string; fuel?: string; capacity?: string; load?: string; structsLoad?: string; power?: string;
  connectionCapacity?: string; connectionCount?: string; lastAction?: string; nonce?: string; ready?: string;
}
export interface RawPlanet {
  id: string; maxOre: string; creator: string; owner: string; space: string[]; air: string[]; land: string[]; water: string[];
  spaceSlots: string; airSlots: string; landSlots: string; waterSlots: string; status: string; name: string;
  locationListStart: string; locationListLast: string; locationListExtra: string; locationListCount: string;
  /** The raid now open on it (v0.24.0): what the first warband in its queue must prove. */
  raidOpening?: Opening | null; sector?: string;
}
export interface PlanetAttributes {
  planetaryShield?: string; repairNetworkQuantity?: string; defensiveCannonQuantity?: string; coordinatedGlobalShieldNetworkQuantity?: string;
  lowOrbitBallisticsInterceptorNetworkQuantity?: string; advancedLowOrbitBallisticsInterceptorNetworkQuantity?: string;
  lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator?: string; lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator?: string;
  orbitalJammingStationQuantity?: string; advancedOrbitalJammingStationQuantity?: string; blockStartRaid?: string; blockRaiderArrived?: string;
  blockStartOreMine?: string; blockStartOreRefine?: string; oreMiningActiveQuantity?: string; oreRefiningActiveQuantity?: string;
}
export interface RawFleet {
  id: string; owner: string; locationType: string; locationId: string; status: string; locationListForward: string; locationListBackward: string;
  space: string[]; air: string[]; land: string[]; water: string[]; commandStruct: string;
}
export interface RawStruct { id: string; index: string; type: string; creator: string; owner: string; locationType: string; locationId: string; operatingAmbit: string; slot: string;
  /** While it is being built (v0.24.0): what its proof is bound to. */
  buildOpening?: Opening | null }
export interface StructAttributes {
  health?: string; status?: string; blockStartBuild?: string; protectedStructIndex?: string;
  isMaterialized?: boolean; isBuilt?: boolean; isOnline?: boolean; isHidden?: boolean; isDestroyed?: boolean; isLocked?: boolean; isShippedIn?: boolean; isShippedOut?: boolean;
}
export interface RawGuild {
  id: string; index: string; endpoint: string; creator: string; owner: string; joinInfusionMinimum: string; primaryReactorId: string;
  entrySubstationId: string; entryRank: string; name: string; pfp: string;
}

export interface RawReactor { id: string; validator: string; guildId: string; defaultCommission: string; owner: string }
export interface RawSubstation { id: string; owner: string; creator: string; name: string; pfp: string }
export interface RawAllocation { id: string; type: string; sourceObjectId: string; index: string; destinationId: string; controller: string }
export interface RawProvider { id: string; substationId: string; rate: { denom: string; amount: string }; accessPolicy: string; capacityMinimum: string; capacityMaximum: string; durationMinimum: string; durationMaximum: string; owner: string }
/** `ownerId` (v0.22.0) names the asset owner; empty means the legacy `playerId` is. */
export interface RawInfusion { destinationType: string; destinationId: string; fuel: string; power: string; commission: string; playerId: string; address: string; ratio: string; defusing: string; ownerId?: string; generatorDisabled?: boolean }

export interface PlayerFull { Player: RawPlayer; gridAttributes?: Grid; playerInventory?: { rocks?: { denom: string; amount: string } } }
export interface PlanetFull { Planet: RawPlanet; gridAttributes?: Grid; planetAttributes?: PlanetAttributes }
export interface StructFull { Struct: RawStruct; structAttributes?: StructAttributes; gridAttributes?: Grid; structDefenders?: string[] }

/* Daily work (v0.24.0): each extractor and refinery proves one step a day, after being woken for it. */
export interface RawProductionWindow { chainId: string; height: string; day: string; deadline: string; work: string; limit: string }
export interface RawProductionView {
  structId: string; planetId: string; required: number; progress: number; solvedToday: boolean; online: boolean; nextStep: number;
  activationBlocker: string; submissionBlocker: string; job?: { startHeight: string; challenge: string; step: number } | null;
}
export interface RawProduction { window: RawProductionWindow; mine: RawProductionView; refine: RawProductionView }

/* ── Queries ────────────────────────────────────────────────────────────── */

export const lcd = {
  player: (id: string) => get<PlayerFull>(`/structs/player/${encodeURIComponent(id)}`),
  planet: (id: string) => get<PlanetFull>(`/structs/planet/${encodeURIComponent(id)}`),
  fleet: (id: string) => get<{ Fleet: RawFleet }>(`/structs/fleet/${encodeURIComponent(id)}`).then((r) => r.Fleet),
  struct: (id: string) => get<StructFull>(`/structs/struct/${encodeURIComponent(id)}`),
  guild: (id: string) => get<{ Guild: RawGuild }>(`/structs/guild/${encodeURIComponent(id)}`).then((r) => r.Guild),
  address: (addr: string) => get<{ playerId: string }>(`/structs/address/${encodeURIComponent(addr)}`),
  planetsByPlayer: (id: string) => get<{ Planet: RawPlanet[] }>(`/structs/planet_by_player/${encodeURIComponent(id)}`).then((r) => r.Planet || []),
  /** Any entity with its grid attributes: reactor, substation, allocation, provider… */
  entity: <T>(kind: string, id: string) => get<T>(`/structs/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
  /** A player's extraction and refinement: today's step, what blocks it, and when the day turns. */
  production: (playerId: string) => get<RawProduction>(`/structs/production/player/${encodeURIComponent(playerId)}`),
  latestHeight: () => get<{ block: { header: { height: string; time: string } } }>(`/cosmos/base/tendermint/v1beta1/blocks/latest`)
    .then((r) => ({ height: Number(r.block.header.height), time: r.block.header.time })),
  /** The vault a player's (or guild's) assets live in since v0.22.0. It says where, not how much. */
  vault: (ownerId: string) => get<{ ownerId: string; address: string; provisioned: boolean }>(`/structs/vault/${encodeURIComponent(ownerId)}`),
  /** Alpha an address can spend now (locked coins excluded), in ualpha. */
  spendable: (address: string) => get<{ balance?: { denom: string; amount: string } }>(`/cosmos/bank/v1beta1/spendable_balances/${encodeURIComponent(address)}/by_denom?denom=ualpha`)
    .then((r) => exact(r.balance?.denom === 'ualpha' ? r.balance.amount : undefined, 'spendable alpha')),
  /** ualpha an address has staked with a validator; 0 when it has none there. */
  delegation: (validator: string, address: string) => get<{ delegation_response?: { balance?: { denom: string; amount: string } } }>(`/cosmos/staking/v1beta1/validators/${encodeURIComponent(validator)}/delegations/${encodeURIComponent(address)}`)
    .then((r) => exact(r.delegation_response?.balance?.amount, 'staked alpha'), (e) => absent(e, 0n)),
  /** How many unbondings an address has running from a validator (each pair takes at most `max_entries`). */
  unbondings: (validator: string, address: string) => get<{ unbond?: { entries?: unknown[] } }>(`/cosmos/staking/v1beta1/validators/${encodeURIComponent(validator)}/delegations/${encodeURIComponent(address)}/unbonding_delegation`)
    .then((r) => r.unbond?.entries?.length ?? 0, (e) => absent(e, 0)),
  /** An owner's primary power as the ledger judges it (v0.22.0): `usablePrimaryCapacity` is what readiness and
   * every new load are measured against; it can fall below the stored `capacity` while backing is repaired. */
  ownerPower: (ownerId: string) => get<{ storedCapacity?: string; usablePrimaryCapacity?: string; infusionInventoryComplete?: boolean }>(`/structs/owner/${encodeURIComponent(ownerId)}/reactor-diversity`),
  stakingParams: () => get<{ params: { max_entries: number; bond_denom: string } }>('/cosmos/staking/v1beta1/params').then((r) => r.params),

  /** Page through a list endpoint; `onPage` sees each page as it lands. */
  async list<T>(entity: string, field: string, opts: { limit?: number; onPage?: (rows: T[]) => void; signal?: { cancelled: boolean } } = {}): Promise<T[]> {
    const out: T[] = [];
    let key = '';
    const limit = opts.limit ?? 5000;
    for (let guard = 0; guard < 200; guard++) {
      if (opts.signal?.cancelled) break;
      const q = `pagination.limit=${limit}` + (key ? `&pagination.key=${encodeURIComponent(key)}` : '');
      const page = await get<Record<string, unknown> & { pagination?: { next_key: string | null } }>(`/structs/${entity}?${q}`, 45000);
      const rows = (page[field] as T[]) || [];
      out.push(...rows);
      opts.onPage?.(rows);
      key = page.pagination?.next_key || '';
      if (!key) break;
    }
    return out;
  },
};

/* ── Small conversions ──────────────────────────────────────────────────── */

/** An amount the ledger must have stated exactly: a missing or malformed one is an error, never 0. */
function exact(v: string | undefined, what: string): bigint {
  if (typeof v !== 'string' || !/^\d+$/.test(v)) throw new LcdError(`The ledger-keeper did not say the ${what}`, 0);
  return BigInt(v);
}
/** "Not found" (code 5) is an answer: nothing there. Anything else is still an error. */
function absent<T>(e: unknown, none: T): T {
  if ((e as LcdError)?.code === 5 || (e as LcdError)?.status === 404) return none;
  throw e;
}

export const num = (v: string | number | undefined | null) => (v == null || v === '' ? 0 : Number(v));
export const big = (v: string | undefined | null) => { try { return BigInt(String(v || '0').split('.')[0]); } catch { return 0n; } };

/** Struct status bit flags (types/keys.go). */
export const STATUS_FLAGS = { materialized: 1, built: 2, online: 4, stored: 8, hidden: 16, destroyed: 32, locked: 64, shippedIn: 128, shippedOut: 256 } as const;
export function statusText(mask: number): string {
  if (mask & 256) return 'Sold';
  if (mask & 32) return 'Destroyed';
  if (!(mask & 2)) return mask & 1 ? 'Building' : 'Planned';
  if (mask & 16) return 'Hidden';
  if (mask & 4) return 'Online';
  return 'Offline';
}

/** the ledger node grid attribute ids: the first part of a gridRecord's `attributeId` ("<attr>-<objectType>-<index>"). */
const GRID_FIELDS: Record<number, keyof Grid> = { 0: 'ore', 1: 'fuel', 2: 'capacity', 3: 'load', 4: 'structsLoad', 5: 'power', 6: 'connectionCapacity', 7: 'connectionCount', 11: 'lastAction', 12: 'nonce' };

/* Every attribute store, by the index its records' ids begin with (types/keys.go; the order the
 * entity JSON lists them, checked live by structs-universe's perception). */
export const GRID_ATTRS = ['ore', 'fuel', 'capacity', 'load', 'structsLoad', 'power', 'connectionCapacity', 'connectionCount',
  'allocationPointerStart', 'allocationPointerEnd', 'proxyNonce', 'lastAction', 'nonce', 'ready', 'checkpointBlock', 'connectionCapacityMaximum'] as const;
export const STRUCT_ATTRS = ['health', 'status', 'blockStartBuild', 'blockStartOreMine', 'blockStartOreRefine', 'protectedStructIndex', 'typeCount'] as const;
export const PLANET_ATTRS = ['planetaryShield', 'repairNetworkQuantity', 'defensiveCannonQuantity', 'coordinatedGlobalShieldNetworkQuantity',
  'lowOrbitBallisticsInterceptorNetworkQuantity', 'advancedLowOrbitBallisticsInterceptorNetworkQuantity',
  'lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator', 'lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator',
  'orbitalJammingStationQuantity', 'advancedOrbitalJammingStationQuantity', 'blockStartRaid', 'blockRaiderArrived',
  'blockStartOreMine', 'blockStartOreRefine', 'oreMiningActiveQuantity', 'oreRefiningActiveQuantity'] as const;
export type AttrStore = 'grid' | 'struct' | 'planet';
export interface AttrRecord { store: AttrStore; name: string; objectId: string; value: string }

/** An attribute event (EventGrid, EventStructAttribute, EventPlanetAttribute) as its store, attribute
 * name, object and new value — always the whole new value, 0 when the ledger cleared it. Null for
 * any other event, an index this client doesn't know, or a sub-indexed record (typeCount's). */
export function attributeEvent(type: string, data: unknown): AttrRecord | null {
  const spec = ({ EventGrid: ['grid', 'gridRecord', GRID_ATTRS], EventStructAttribute: ['struct', 'structAttributeRecord', STRUCT_ATTRS], EventPlanetAttribute: ['planet', 'planetAttributeRecord', PLANET_ATTRS] } as const)[type as 'EventGrid'];
  if (!spec) return null;
  const rec = ((data as Record<string, unknown>)?.[spec[1]] ?? data) as { attributeId?: unknown; value?: unknown } | null;
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(String(rec?.attributeId ?? ''));
  const name = m ? (spec[2] as readonly string[])[Number(m[1])] : undefined;
  const value = rec?.value == null || rec.value === '' ? '0' : String(rec.value);
  if (!m || !name || !/^\d+$/.test(value)) return null;
  return { store: spec[0], name, objectId: `${m[2]}-${m[3]}`, value };
}

/** An EventGrid payload as the object it touched, the field and the new value; null if it isn't one. */
export function gridRecord(data: unknown): { objectId: string; objectType: number; field: keyof Grid; value: string } | null {
  const rec = ((data as { gridRecord?: unknown })?.gridRecord ?? data) as { attributeId?: unknown; value?: unknown } | null;
  if (!rec || typeof rec !== 'object') return null;
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(String(rec.attributeId ?? ''));
  if (!m) return null;
  const field = GRID_FIELDS[Number(m[1])];
  if (!field || rec.value == null || !/^-?\d+$/.test(String(rec.value))) return null;
  return { objectId: `${m[2]}-${m[3]}`, objectType: Number(m[2]), field, value: String(rec.value) };
}
