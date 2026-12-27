/* Lantern Watch. The coven can give us a list of names, never the figures or
 * the authority for a rite. Each inspected hold gets a fresh ledger reading. */
import { lcd, LCD_URL, type Grid, type RawAllocation, type RawPlayer, type RawSubstation } from '../chain/lcd';
import { speak } from '../lore';
import { playerName, wardens } from '../realm';
import { clean } from '../guild/rookery-frames';
import { typeUrlOf, type Msg } from '../wallet/encode';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { guildApi } from './onboard';

export interface Shrine {
  id: string; owner: string; name: string; capacity: bigint; load: bigint;
  connections: bigint; share: bigint; cap: bigint | null; closing: boolean;
}
export interface Watcher {
  id: string; name: string; guildId: string; rank: string; planetId: string;
  shrineId: string; shrine: Shrine | null; load: bigint; draw: bigint;
  own: bigint | null; share: bigint | null; short: bigint | null;
}
export interface WatchName { id: string; name: string }
export const playerId = (id: string) => typeof id === 'string' && /^1-[1-9]\d{0,19}$/.test(id);
const max = (1n << 64n) - 1n;
const positive = (n: bigint) => n > 0n ? n : 0n;
const min = (a: bigint, b: bigint) => a < b ? a : b;
function exact(n: unknown): bigint {
  if (typeof n !== 'string' || !/^\d{1,20}$/.test(n) || BigInt(n) > max) throw new Error('The ledger gave an incomplete reading.');
  return BigInt(n);
}

/** Keep every thousandth. A rounded display here can turn a shortage into a full lantern. */
export function manaText(raw: bigint, group = true) {
  const whole = raw / 1000n;
  const fraction = String(raw % 1000n).padStart(3, '0').replace(/0+$/, '');
  return (group ? whole.toLocaleString('en-US') : String(whole)) + (fraction ? '.' + fraction : '');
}
export function parseMana(text: string): bigint | null {
  if (!/^(?:\d{1,17}(?:[.,]\d{0,3})?|[.,]\d{1,3})$/.test(text.trim())) return null;
  const [whole, part = ''] = text.trim().split(/[.,]/);
  const n = BigInt(whole || '0') * 1000n + BigInt(part.padEnd(3, '0'));
  return n <= max ? n : null;
}

/** Operating loss rounds down first. The optional ceiling applies only after the split. */
export function projectShare(s: Shrine, add: bigint, extraHolds = 0n) {
  if (s.cap === null || s.closing || add < 0n || s.capacity + add > max || extraHolds < 0n) return null;
  const each = positive((s.capacity + add) * 9n / 10n - s.load) / ((s.connections + extraHolds) || 1n);
  return s.cap ? min(each, s.cap) : each;
}
export function manaNeeded(s: Shrine, target: bigint): bigint | null {
  if (projectShare(s, 0n) !== s.share || (s.cap && target > s.cap)) return null;
  if (target <= s.share) return 0n;
  const total = ((target * (s.connections || 1n) + s.load) * 10n + 8n) / 9n;
  return total <= max ? positive(total - s.capacity) : null;
}

type ShrinePool = Map<string, Promise<Shrine>>;
export async function readShrine(id: string): Promise<Shrine> {
  if (!/^4-\d+$/.test(id)) throw new Error('Unknown shrine.');
  const { Substation: s, gridAttributes: g } = await lcd.entity<{
    Substation: RawSubstation & { deletionPending?: boolean; deletion_pending?: boolean };
    gridAttributes: Grid & { connectionCapacityMaximum?: string };
  }>('substation', id);
  if (s.id !== id) throw new Error('The shrine’s sigil changed.');
  const closing = !!(s.deletionPending || s.deletion_pending);
  return { id, name: speak(clean(s.name, 100)), owner: s.owner, closing, capacity: exact(g.capacity), load: exact(g.load),
    connections: exact(g.connectionCount), share: closing ? 0n : exact(g.connectionCapacity),
    cap: g.connectionCapacityMaximum == null ? null : exact(g.connectionCapacityMaximum) };
}
async function primary(id: string, stored: bigint) {
  if (stored === 0n) return 0n;
  const proof = await lcd.ownerPower(id);
  const usable = exact(proof.usablePrimaryCapacity);
  return proof.infusionInventoryComplete === true && exact(proof.storedCapacity) === stored && usable <= stored ? usable : null;
}
export async function readWatcher(id: string, pool: ShrinePool = new Map()): Promise<Watcher> {
  if (!playerId(id)) throw new Error('Unknown warden.');
  const { Player: p, gridAttributes: g } = await lcd.player(id);
  if (p.id !== id || !g || typeof p.substationId !== 'string') throw new Error('Missing warden record.');
  const shrineId = p.substationId;
  const stored = exact(g.capacity), load = exact(g.load), draw = load + exact(g.structsLoad);
  if (draw >= max) throw new Error('The hold’s draw is uncertain.');
  if (shrineId && !pool.has(shrineId)) pool.set(shrineId, readShrine(shrineId));
  const [own, shrine] = await Promise.all([primary(id, stored).catch(() => null), pool.get(shrineId)?.catch(() => null) ?? null]);
  const share = shrineId ? shrine?.share ?? null : 0n;
  return { id, name: speak(playerName({ name: clean(p.name, 100), playerId: id })), guildId: p.guildId, rank: p.guildRank, planetId: p.planetId,
    shrineId, shrine, load, draw, own, share, short: own === null || share === null ? null : positive(draw - own - share) };
}

/** Six lanterns on entry. The much larger name roll loads only on request. */
export async function nearby(guildId: string, pinned: string[]) {
  const list = await wardens().catch(() => []);
  const ids = new Set([...pinned, ...list.filter(w => w.guildId === guildId).map(w => w.id)].filter(playerId));
  return [...ids].slice(0, 6);
}
export async function memberCount(guildId: string, signal: AbortSignal): Promise<number | null> {
  const r = await guildApi<{ count: string }>(guildId, 'guild/' + guildId + '/members/count', { signal });
  return r.status === 200 && r.success && /^\d{1,9}$/.test(r.data?.count) ? Number(r.data.count) : null;
}

// Fail closed on incomplete pagination. Avoid retaining the whole world's player
// records on a phone, even when we have to use the ledger as the fallback.
export async function pages<T>(kind: 'player' | `allocation_by_source/${string}`, signal: AbortSignal, visit: (r: T) => void) {
  const field = kind === 'player' ? 'Player' : 'Allocation';
  let key = '';
  const seen = new Set<string>();
  do {
    if (seen.has(key) || seen.size >= 200) throw new Error('The roll is incomplete.');
    seen.add(key);
    const res = await fetch(LCD_URL + '/structs/' + kind + '?pagination.limit=1000' + (key ? '&pagination.key=' + encodeURIComponent(key) : ''), { signal, cache: 'no-store' });
    if (!res.ok) throw new Error('The ledger did not answer.');
    const page = await res.json();
    if (!Array.isArray(page[field]) || !page.pagination) throw new Error('The roll is incomplete.');
    page[field].forEach(visit);
    key = page.pagination.next_key || page.pagination.nextKey || '';
  } while (key);
}
export async function readRoster(guildId: string, signal: AbortSignal) {
  const names = new Map<string, string>();
  const add = (id: string, name: string) => { if (playerId(id)) names.set(id, clean(name, 100)); };
  const r = await guildApi<{ id: string; guild_id: string; username: string }[]>(guildId, 'guild/' + guildId + '/roster', { signal }).catch(() => null);
  if (r?.status === 200 && r.success && Array.isArray(r.data)) {
    if (!r.data.length) return [];
    for (const p of r.data) if (p?.guild_id === guildId) add(p.id, p.username);
  }
  if (!names.size) await pages<RawPlayer>('player', signal, p => { if (p.guildId === guildId) add(p.id, p.name); });
  return [...names].map(([id, name]) => ({ id, name }));
}

export interface Thread { id: string; power: bigint; destination: string }
export interface Offer {
  donor: Watcher; account: number; address: string; spare: bigint;
  mayDraw: boolean; mayConnect: boolean; mayRelease: boolean; threads: Thread[];
}
const owned = (a: RawAllocation, id: string) => a.type === 'dynamic' && a.sourceObjectId === id && a.controller === id;
async function readThread(id: string, owner: string): Promise<Thread> {
  const { Allocation: a, gridAttributes: g } = await lcd.entity<{ Allocation: RawAllocation; gridAttributes: Grid }>('allocation', id);
  if (a.id !== id || !owned(a, owner) || typeof a.destinationId !== 'string') throw new Error('A leyline changed hands.');
  return { id, power: exact(g.power), destination: a.destinationId };
}

/** Only personal, self-controlled dynamic lines. No guild reserves, delegated
 * control, replacement of another destination or provider agreements. */
export async function readOffer(target: Watcher, signal: AbortSignal, pool: ShrinePool = new Map()): Promise<Offer> {
  const a = wallet.active, id = a?.playerId;
  if (!wallet.unlocked || !a || !id || !playerId(id)) throw new Error('Unlock the soulstone to offer aid.');
  const ids = new Set<string>();
  const [donor, auth] = await Promise.all([
    readWatcher(id, pool),
    lcd.address(a.address) as Promise<{ playerId: string; address: string; permissions: string }>,
    pages<RawAllocation>(`allocation_by_source/${id}`, signal, r => {
      if (owned(r, id) && (!r.destinationId || r.destinationId === target.shrineId) && /^6-\d+$/.test(r.id)) ids.add(r.id);
    }),
  ]);
  if (auth.playerId !== id || auth.address !== a.address || !donor.guildId || donor.guildId !== target.guildId) {
    throw new Error('This oath cannot draw mana for that coven.');
  }
  const permissions = exact(auth.permissions);
  const threads: Thread[] = [];
  const lines = [...ids];
  for (let i = 0; i < lines.length; i += 4) {
    if (signal.aborted) throw new Error('The reading ended.');
    threads.push(...await Promise.all(lines.slice(i, i + 4).map(line => readThread(line, id))));
  }
  if (threads.some(t => t.destination && t.destination !== target.shrineId)
    || threads.reduce((n, t) => n + t.power, 0n) > donor.load) throw new Error('The leyline draw has changed.');
  const spare = donor.own === null || donor.share === null ? 0n
    : positive(min(donor.own - donor.load, donor.own + donor.share - donor.draw));
  return { donor, address: a.address, account: a.index, spare, threads,
    mayDraw: !!(permissions & 256n), mayConnect: !!(permissions & 2048n), mayRelease: !!(permissions & (256n | 8n)) };
}

export type Rite = 'reserve' | 'connect' | 'increase' | 'release';
export interface Plan { rite: Rite; threadId?: string; amount: bigint }
export function blocked(target: Watcher, offer: Offer, plan: Plan): string {
  const { amount, rite, threadId } = plan;
  const s = target.shrine, old = offer.threads.find(t => t.id === threadId);
  if (rite !== 'reserve' && (!old || (rite === 'increase' ? !old.destination || old.destination !== s?.id : !!old.destination || old.power !== amount))) return 'That leyline has changed.';
  if (rite === 'release') return offer.mayRelease ? '' : 'This key cannot release a leyline.';
  if (!s || s.closing || !s.connections || projectShare(s, 0n) !== s.share || target.short === null) return 'The shrine’s share is uncertain.';
  if (amount <= 0n || amount > max || (rite === 'increase' && (old?.power || 0n) + amount > max)) return 'Enter how much to add.';
  const after = projectShare(s, amount);
  if (!after || after <= s.share) return 'This would give the holds no extra mana.';
  if (rite === 'reserve' || rite === 'increase') {
    if (!offer.mayDraw) return 'This key cannot draw mana.';
    if (offer.donor.id === target.id && target.short) return 'Your own draw would rise faster than your share.';
    if (amount > offer.spare) return 'This would draw more than your hold can spare.';
  }
  if ((rite === 'connect' || rite === 'reserve') && !offer.mayConnect) return 'This key cannot bind a leyline.';
  return '';
}

function message(plan: Plan, offer: Offer, target: Watcher): Msg {
  const creator = offer.address, allocationId = plan.threadId;
  const id = offer.donor.id;
  switch (plan.rite) {
    case 'reserve': return { typeUrl: typeUrlOf('MsgAllocationCreate'), value: { creator, controller: id, sourceObjectId: id, allocationType: 'dynamic', power: String(plan.amount) } };
    case 'increase': return { typeUrl: typeUrlOf('MsgAllocationUpdate'), value: { creator, allocationId, power: String(offer.threads.find(t => t.id === allocationId)!.power + plan.amount) } };
    case 'connect': return { typeUrl: typeUrlOf('MsgSubstationAllocationConnect'), value: { creator, allocationId, destinationId: target.shrineId } };
    case 'release': return { typeUrl: typeUrlOf('MsgAllocationDelete'), value: { creator, allocationId } };
  }
}

function proof(w: Watcher) {
  const s = w.shrine;
  return [w.id, w.guildId, w.shrineId, w.load, w.draw, w.own, w.share, s?.owner, s?.capacity, s?.load, s?.connections, s?.cap, s?.closing].join('|');
}

/** One approval, one fixed message. Recheck the exact source, authority, line,
 * recipient and split both after confirmation and in the signing tab. */
export async function sealAid(plan: Plan, offer: Offer, target: Watcher, label: string, current: () => boolean) {
  const valid = () => current() && wallet.unlocked && wallet.active?.index === offer.account && wallet.active?.address === offer.address && wallet.active?.playerId === offer.donor.id;
  const changed = 'The watch has changed. Read the lanterns again before sealing.';
  const beforeSign = async () => {
    if (!valid()) throw new Error(changed);
    const pool: ShrinePool = new Map();
    const [fresh, now] = await Promise.all([
      readWatcher(target.id, pool), readOffer(target, AbortSignal.timeout(16000), pool),
    ]);
    const lines = (o: Offer) => o.threads.map(t => [t.id, t.power, t.destination].join('/')).sort().join(',');
    if (!valid() || now.address !== offer.address || now.account !== offer.account || proof(fresh) !== proof(target)
      || proof(now.donor) !== proof(offer.donor) || lines(now) !== lines(offer)) throw new Error(changed);
    const refusal = blocked(fresh, now, plan);
    if (refusal) throw new Error(refusal);
  };
  const busy = () => txq.active.some(j => j.account === offer.account && j.msgs.some(m => /Msg(?:Substation)?Allocation/.test(m.typeUrl)));
  if (busy()) throw new Error('Another leyline rite is still in the wind.');
  await beforeSign();
  if (busy() || !valid()) throw new Error(changed);
  return txq.submit(message(plan, offer, target), { label, account: offer.account, playerId: offer.donor.id, lane: 'immediate', maxAttempts: 1, beforeSign });
}
