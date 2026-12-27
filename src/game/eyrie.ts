/* The Eyrie. A coven's price board is for browsing. Every oath gets its own
 * one-beast quote against the actual warden and place, including after the
 * chant, and again in the queue before signing. Amounts stay in millionths. */
import { LCD_URL } from '../chain/lcd';
import { vaultOf } from '../chain/hoard';
import { exactAlpha } from '../core/alpha';
import { AMBITS, AMBIT_FLAG, typeOf, type Ambit } from '../data/catalogue';
import { fmtMana, REALM_NAME, REALM_OF_AMBIT } from '../lore';
import { MAX_SCORE, proofOf, scoreOf, toHex } from '../pow/work';
import type { Msg } from '../wallet/encode';
import type { PlayerState } from './empire';
import { sha256 } from '@noble/hashes/sha2.js';

export interface Offer {
  typeId: number;
  stock: bigint;
  maximum: bigint;
  ask: bigint;
  bid: bigint;
  sells: bigint;
  takes: bigint;
}
export interface Eyrie {
  id: string; guild: string; denom: string; station: string;
  closing: boolean; supply: bigint; draw: bigint; balance: bigint;
  height: number; offers: Offer[];
}
export interface Place { ambit: Ambit; slot: number; id?: string }
export type Side = 'buy' | 'sell';
export interface Order extends Place {
  side: Side; typeId: number; depot: string; denom: string; price: bigint;
  player: string; account: number; address: string; fleet: string; planet: string;
}
export interface SaleWork {
  challenge: string; limit: bigint; work: number; reference: number; expires: number;
}
export interface Quote {
  order: Order; balance: bigint; height: number; time: number; work?: SaleWork;
}
export interface Seal { nonce: string; proof: string }
export const marks = exactAlpha;
export const QUOTE_MS = 45_000;
const root = '/structs/fleet-depot';
const version = 'structs/fleet-depot-sell/v1';

class Refusal extends Error {}
export function refusal(error: unknown) {
  return error instanceof Refusal ? error.message : 'The keeper could not verify the exchange. Refresh before trading.';
}
function need(value: unknown, message = 'The keeper returned an incomplete record. Refresh before trading.'): asserts value {
  if (!value) throw new Refusal(message);
}

async function read<T>(path: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(LCD_URL + path, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Refusal('The keeper could not read this exchange. Try again in a moment.');
    return await res.json() as T;
  } finally { clearTimeout(timer); }
}

function units(value: unknown, max = MAX_SCORE) {
  need(typeof value === 'string' && value.length <= 78 && /^(0|[1-9]\d*)$/.test(value));
  const n = BigInt(value);
  need(n <= max);
  return n;
}
function height(v: unknown) {
  const n = Number(units(v));
  need(Number.isSafeInteger(n) && n > 0);
  return n;
}

type View = {
  depot: { id: string; substationId: string; listings: { typeId: string; bid: string; ask: string; maximum: string; stock: string }[] };
  guildId: string; denom: string; closing: boolean; supply: string; draw: string; balance: string; height: string;
  fills: { typeId: string; bidQuantity: string; askQuantity: string }[];
};

export function readView(v: View): Eyrie {
  const d = v?.depot;
  need(/^12-[1-9]\d*$/.test(d?.id) && v.guildId === '0-' + d.id.slice(3) && v.denom === 'uguild.' + v.guildId);
  need((d.substationId === '' || /^4-[1-9]\d*$/.test(d.substationId)) && typeof v.closing === 'boolean');
  need(Array.isArray(d.listings) && d.listings.length === 12 && Array.isArray(v.fills) && v.fills.length === 12);
  const supply = units(v.supply), draw = units(v.draw), balance = units(v.balance);
  const offers = d.listings.map((row, i) => {
    const typeId = i + 2, fill = v.fills[i];
    need(row.typeId === String(typeId) && fill.typeId === row.typeId);
    const stock = units(row.stock), maximum = units(row.maximum), ask = units(row.ask), bid = units(row.bid);
    const takes = units(fill.bidQuantity), sells = units(fill.askQuantity);
    need(!sells || (ask && sells <= stock));
    need(!takes || (bid && stock + takes <= maximum && takes * bid <= balance));
    return { typeId, stock, maximum, ask, bid, sells, takes };
  });
  return { id: d.id, guild: v.guildId, denom: v.denom, station: d.substationId, closing: v.closing,
    height: height(v.height), balance, supply, draw, offers };
}

export async function markets() {
  const all = new Map<string, Eyrie>();
  let key = '';
  do {
    const q = '?pagination.limit=100' + (key ? '&pagination.key=' + encodeURIComponent(key) : '');
    const page = await read<{ depots: View[]; pagination?: { next_key?: string } }>(root + q);
    need(Array.isArray(page.depots));
    for (const v of page.depots) {
      const e = readView(v);
      need(!all.has(e.id));
      all.set(e.id, e);
    }
    key = page.pagination?.next_key || '';
    need(!key || (typeof key === 'string' && page.depots.length && all.size < 20_000));
  } while (key);
  return [...all.values()];
}

export async function purse(player: string, denom: string) {
  need(/^1-[1-9]\d*$/.test(player) && /^uguild\.0-[1-9]\d*$/.test(denom));
  const vault = await vaultOf(player);
  const v = await read<{balance?: {denom: string; amount: string}}>(
    '/cosmos/bank/v1beta1/spendable_balances/' + encodeURIComponent(vault) + '/by_denom?denom=' + encodeURIComponent(denom));
  need(v.balance?.denom === denom);
  return units(v.balance.amount, (1n << 256n) - 1n);
}

export function closed(e: Eyrie) {
  if (!e.station) return 'No ley shrine feeds this Eyrie.';
  if (!e.supply || e.draw > e.supply) return 'Trade sleeps until this Eyrie has enough mana.';
  return '';
}

export function marketBlock(e: Eyrie, l: Offer, side: Side) {
  if (closed(e)) return closed(e);
  if (side === 'buy') {
    if (!l.ask) return 'The coven has set no selling price.';
    if (!l.stock) return 'None in the roost just now.';
    if (!l.sells) return 'The coven cannot release this beast now.';
  } else {
    if (!l.bid) return 'The coven has made no offer for this beast.';
    if (l.stock >= l.maximum) return 'The roost is full for this kind.';
    if (e.balance < l.bid) return 'The coven lacks the marks to pay you.';
    if (!l.takes) return 'The coven lacks the mana for another of this kind.';
  }
  return '';
}

export function places(p: PlayerState | null, typeId: number, side: Side): Place[] {
  const f = p?.fleet;
  if (!p || !f) return [];
  const available: Place[] = [];
  for (const ambit of AMBITS) {
    if (!(typeOf(typeId).possibleAmbit & AMBIT_FLAG[ambit]) || !Array.isArray(f[ambit])) continue;
    f[ambit].forEach((id, slot) => {
      if (side === 'buy' && id === '') available.push({ ambit, slot });
      const s = p.structs.get(id);
      if (side === 'sell' && s?.typeId === typeId && !s.destroyed && s.locationId === f.id &&
          s.slot === slot && s.ambit === ambit) available.push({ ambit, slot, id });
    });
  }
  return available;
}

export function placeName(place: Place) {
  return REALM_NAME[REALM_OF_AMBIT[place.ambit]] + ' · perch ' + (place.slot + 1);
}

/** Local checks explain why an offer cannot be taken. Only the keeper's own
 * one-beast quote can affirm that it can be taken. */
export function tradeBlock(p: PlayerState | null, e: Eyrie, l: Offer, side: Side, place: Place | undefined, balance: bigint | null) {
  const market = marketBlock(e, l, side);
  if (market) return market;
  if (!p) return 'Swear the Oath to trade.';
  const f = p.fleet, isle = p.planet?.Planet;
  if (p.restored || !f || !isle || f.owner !== p.playerId || f.id !== p.fleetId ||
      isle.owner !== p.playerId || isle.id !== p.planetId) return 'Your warband needs a fresh reading.';
  if (f.status !== 'onStation' || f.locationType !== 'planet' || f.locationId !== isle.id) return 'Recall your warband to trade.';
  if (isle.status !== 'active') return 'Seek a new isle to trade.';
  if (isle.locationListStart || isle.locationListLast || isle.locationListCount !== '0') return 'Drive off the raiders before trading.';
  const room = p.capacity + p.connectionCapacity - p.load - p.structsLoad;
  if (!p.online || room < 0n) return 'Restore mana to your Hold before trading.';
  const t = typeOf(l.typeId);
  if (side === 'buy') {
    const elder = p.structs.get(f.commandStruct);
    if (!elder?.built || !elder.online || elder.destroyed || elder.typeId !== 1 || elder.locationId !== f.id)
      return 'Your Elder Wyrm must be awake in the warband.';
    if (room < BigInt(t.passiveDraw)) return 'You need ' + fmtMana(t.passiveDraw) + ' spare mana to keep it awake.';
    if (t.buildLimit && [...p.structs.values()].filter(s => s.built && !s.destroyed && s.typeId === l.typeId).length >= t.buildLimit)
      return 'You have bound as many of this kind as you can.';
  }
  if (!place || !places(p, l.typeId, side).some(s => s.ambit === place.ambit && s.slot === place.slot && s.id === place.id))
    return side === 'buy' ? 'No matching perch is free.' : 'None in your warband.';
  if (side === 'sell') {
    const beast = p.structs.get(place.id!);
    if (!beast?.built || !beast.online || ![7, 23, 135, 151].includes(beast.status)) return 'Only a fully bound, awake beast can leave.';
    if (beast.health !== t.maxHealth) return 'Restore every heart before selling this beast.';
    if (beast.defenders.length > 64) return 'Release some guards from this beast before selling.';
  }
  if (balance == null) return 'Your vault has yet to be read.';
  if (side === 'buy' && balance < l.ask) return 'You need ' + marks(l.ask - balance) + ' more coven marks.';
  return '';
}

export function makeOrder(p: PlayerState, e: Eyrie, l: Offer, side: Side, place: Place): Order {
  return Object.freeze({ ...place, typeId: l.typeId, depot: e.id, denom: e.denom, price: side === 'buy' ? l.ask : l.bid,
    side, player: p.playerId, account: p.account, address: p.address, fleet: p.fleetId, planet: p.planetId });
}

function unblocked(why: string) {
  if (why === '') return;
  const errors: Record<string, string> = {
    insufficient_funds: 'The paying vault lacks the marks for this exchange.',
    insufficient_stock: 'Another warden took the last one.',
    not_home_online: 'Your warband must be at home with mana flowing.',
    planet_unavailable: 'Trade needs a living isle free from raiders.',
    command_required: 'Awaken your Elder Wyrm before buying.',
    ship_capacity: 'Check the mana and free perches in your Hold.',
    ineligible_hull: 'This beast must be awake and in your warband.',
    damaged_or_unaccounted_ship: 'Only a beast with every heart can leave.',
    reference_window: 'This chant has expired. Begin again.',
  };
  const code = /fleet depot: (\w+)/.exec(why)?.[1] || '';
  throw new Refusal(errors[code] || 'The keeper declined the exchange. Refresh and check the new terms.');
}

type WorkRecord = {
  version: string; structId: string; playerId: string; typeId: string; referenceHeight: string;
  height: string; expiresAt: string; work: string; limit: string; header: string; challenge: string; blockedReason: string;
};
const expectedWork = (id: number) => [3, 5, 9].includes(id) ? 600_000_000 : [2, 11, 12].includes(id) ? 2_400_000_000 : 1_200_000_000;

/** Validate the returned v0.24 identity envelope before asking the existing
 * chant worker for any work. This window is fixed, unlike a summoning. */
export function saleWork(v: WorkRecord, o: Order, chain: string, head: number): SaleWork {
  unblocked(v.blockedReason);
  const ref = height(v.referenceHeight), expires = height(v.expiresAt), work = Number(units(v.work)), limit = units(v.limit);
  need(v.version === version && o.side === 'sell' && o.id && v.structId === o.id && v.typeId === String(o.typeId) && v.playerId === o.player);
  need(work === expectedWork(o.typeId) && limit === MAX_SCORE / BigInt(work));
  need(Math.abs(height(v.height) - head) <= 3 && ref <= height(v.height) && expires === ref + 3600 && expires > head + 1,
    'This chant has expired. Begin again.');
  need(/^[0-9a-f]{64}$/.test(v.header) && chain.length > 0 && chain.length <= 256);
  const enc = new TextEncoder();
  const tagged = (s: string) => { const a = enc.encode(s); return [a.length >> 8, a.length & 255, ...a]; };
  const numbers = new Uint8Array(24);
  [o.typeId, ref, work].forEach((n, i) => new DataView(numbers.buffer).setBigUint64(8 * i, BigInt(n)));
  const bytes = Uint8Array.from([...enc.encode(version), ...[chain, o.player, o.id].flatMap(tagged), ...numbers,
    ...v.header.match(/../g)!.map(x => parseInt(x, 16))]);
  need(toHex(sha256(bytes)) === v.challenge, 'The chant belongs to another beast or sky.');
  return { challenge: v.challenge, limit, work, expires, reference: ref };
}

type Head = { block: { header: { time: string; height: string; chain_id: string } } };
type Price = { height: string; blockedReason: string; total: string; unitPrice: string; denom: string; requiredPower: string };
export function current(q: Quote, head: number, now = Date.now()) {
  return now >= q.time && now - q.time < QUOTE_MS && head < q.height + 12 && (!q.work || q.work.expires > head + 1);
}

/** Re-read the precise order, never follow a different price or fill. */
export async function quote(o: Order, p: PlayerState, chain: string, head: number, previous?: SaleWork): Promise<Quote> {
  need(p.playerId === o.player && p.address === o.address && p.account === o.account && p.fleetId === o.fleet && p.planetId === o.planet);
  need(/^12-[1-9]\d*$/.test(o.depot) && o.denom === 'uguild.0-' + o.depot.slice(3) && o.price > 0n);
  const buy = o.side === 'buy', path = root + '/' + o.depot;
  const args = new URLSearchParams({ typeId: String(o.typeId), playerId: o.player, quantity: '1' });
  if (buy) { args.set('operatingAmbit', o.ambit); args.set('slot', String(o.slot)); }
  else { need(/^5-[1-9]\d*$/.test(o.id || '')); args.set('structId', o.id!); }
  const ref = previous ? '?referenceHeight=' + previous.reference : '';
  const [view, q, balance, permissions, block, record] = await Promise.all([
    read<{view: View}>(path), read<Price>(path + '/quote?' + args), purse(o.player, o.denom),
    read<{address: string; playerId: string; permissions: string}>('/structs/address/' + encodeURIComponent(o.address)),
    read<Head>('/cosmos/base/tendermint/v1beta1/blocks/latest'),
    buy ? null : read<WorkRecord>(root + '/sell-work/' + o.id + ref),
  ]);
  const e = readView(view.view), l = e.offers.find(x => x.typeId === o.typeId);
  const h = block.block.header, last = height(h.height), at = height(q.height);
  need(chain && chain === h.chain_id && Math.abs(Date.now() - Date.parse(h.time)) < 60_000 &&
    last >= head - 3 && Math.abs(last - at) <= 3 && Math.abs(last - e.height) <= 3,
    'The keeper’s reading is old. Refresh before trading.');
  need(permissions.address === o.address && permissions.playerId === o.player && (units(permissions.permissions) & 17n) === 17n,
    'This soulstone needs permission to command the warband and move coven marks.');
  unblocked(q.blockedReason);
  need(e.id === o.depot && l && e.denom === o.denom && q.denom === o.denom &&
    (buy ? l.ask : l.bid) === o.price && units(q.total) === o.price && units(q.unitPrice) === o.price,
    'The price changed. Refresh and review the new offer.');
  const why = tradeBlock(p, e, l, o.side, o, balance);
  need(!why, why);
  need(units(q.requiredPower) === BigInt(typeOf(o.typeId).passiveDraw) * (buy ? 1n : 4n),
    'The mana cost changed. Refresh before trading.');
  const work = record ? saleWork(record, o, chain, last) : undefined;
  if (!buy) need(work && (previous ? previous.challenge === work.challenge : Math.abs(work.reference - last) <= 3),
    'The chant changed. Begin again.');
  return { order: o, time: Date.now(), height: at, balance, work };
}

export function message(q: Quote, seal?: Seal): Msg {
  const { order: o, work } = q;
  const common = { creator: o.address, depotId: o.depot, denom: o.denom };
  if (o.side === 'buy') return { typeUrl: '/structs.structs.MsgFleetDepotBuy', value: {
    ...common, typeId: String(o.typeId), deliveryMode: 'fleet', maximumTotal: String(o.price), operatingAmbit: o.ambit,
    slot: String(o.slot), recipientDepotId: '', quantity: '1',
  } };
  need(work && seal && units(seal.nonce) <= MAX_SCORE && proofOf(work.challenge, seal.nonce) === seal.proof &&
    scoreOf(seal.proof) <= work.limit, 'The sale needs a completed chant.');
  return { typeUrl: '/structs.structs.MsgFleetDepotSell', value: {
    ...common, structId: o.id, minimumTotal: String(o.price), referenceHeight: String(work.reference), proof: seal.proof, nonce: seal.nonce,
  } };
}
