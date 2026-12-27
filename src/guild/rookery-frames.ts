/* Matrix messages carry a plain-text fallback alongside a small interoperable
 * frame. Ignore unknown versions, malformed references and untrusted senders.
 * No incoming content is executable, a receipt or authority to give an order. */
export const ASK = 'structs.power_ask';
export const RALLY = 'structs.rally';
export const PING = 'structs.ping';
export const LADDER = 'structs.ladder';
export const ANSWERS = [':raiding:', ':defending:', ':contributing:', ':cant:'];
export const HEART = '💛';
export const DAY = 86_400_000;
export const isId = (v: unknown, type: number): v is string => typeof v === 'string' && v.startsWith(type + '-') && /^\d+-[1-9]\d{0,19}$/.test(v);
export const isEvent = (v: unknown): v is string => typeof v === 'string' && /^\$[A-Za-z0-9_.~+:=/-]{1,254}$/.test(v);
export const isRoom = (v: unknown): v is string => typeof v === 'string' && /^![A-Za-z0-9_.~+:=/-]{1,254}$/.test(v);
export function clean(s: unknown, n = 1800) {
  return typeof s === 'string' ? s.slice(0, n).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').trim() : '';
}
export const slug = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
export const askText = (mw: number) => (mw / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
export type RecordData = Record<string, unknown>;
export const object = (v: unknown): RecordData =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as RecordData : {};
export const array = (v: unknown) => Array.isArray(v) ? v as unknown[] : [];
export interface Raid { planet: string; member: string; attacker: string; fleet: string; home: string }
export interface RallyNotice extends Raid {
  eventId: string; at: number; note: string; asks: string[]; caller?: string; claimedBy?: string;
  defending: number; contributing: number; cant: number;
}
export interface BeaconNotice {
  eventId: string; player: string; station: string; need_mw: number; short_mw: number; at: number;
}
export interface Letter {
  id: string; body: string; at: number; from: string; author: string; name: string; reply?: string;
  reactions: Map<string, Map<string, string>>;
  beacon?: BeaconNotice; done?: string; rally?: RallyNotice; target?: string;
}
export interface Identity { id: string; name: string; rank: number; member: boolean }
export function rallyFrame({ planet, member, attacker, fleet, home }: Raid, asks: string[], note: string) {
  return { v: 1, kind: 'rally', raid: { planet, member, attacker, fleet }, ...(home && { home }), asks, direct: false, note };
}
function readRally(f: RecordData, eventId: string, at: number): RallyNotice | undefined {
  const { planet, member, attacker, fleet } = object(f.raid);
  const home = f.home ?? '', note = f.note ?? '';
  if (f.v !== 1 || f.kind !== 'rally' || !isId(planet, 2) || !isId(member, 1) || !isId(attacker, 1) ||
      !isId(fleet, 9) || (home !== '' && !isId(home, 2)) || home === planet || !Array.isArray(f.asks) || (!home && f.asks.includes('raid')) ||
      !f.asks.length || f.asks.length > 3 || !f.asks.every(a => ['raid', 'contribute', 'watch'].includes(a)) ||
      typeof note !== 'string' || note.length > 280) return;
  return { planet, member, attacker, fleet, home, eventId, at, asks: f.asks, note: clean(note), cant: 0, defending: 0, contributing: 0 };
}
function mw(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1e15;
}
export function readTimeline(raw: unknown[], verified: Map<string, Identity>, owner: string, lobby: boolean, now = Date.now()) {
  const events = raw.map(object);
  const removed = new Set(events.filter(e => e.type === 'm.room.redaction').map(e => e.redacts || object(e.content).redacts));
  const ordered = events.filter(e => isEvent(e.event_id) && !removed.has(e.event_id) && !object(e.unsigned).redacted_because &&
    typeof e.sender === 'string' && typeof e.origin_server_ts === 'number' && e.origin_server_ts > 0 && e.origin_server_ts <= now + 60_000)
    .sort((a, b) => Number(a.origin_server_ts) - Number(b.origin_server_ts));
  const messages = new Map<string, Letter>();
  const beacons = new Map<string, BeaconNotice>();
  let maxRank = 5;
  for (const e of ordered) {
    const sender = verified.get(String(e.sender)), f = object(e.content);
    if (lobby && e.type === LADDER && sender?.member && sender.id === owner && f.v === 1 &&
        [f.rally, f.set_ladder, f.direct, f.publish].every(r => Number.isInteger(r) && Number(r) > 0 && Number(r) <= 101)) maxRank = Number(f.rally);
  }
  for (const e of ordered) {
    const at = Number(e.origin_server_ts), id = String(e.event_id), from = String(e.sender), sender = verified.get(from);
    const c = object(e.content);
    if (e.type !== 'm.room.message' || !['m.text', 'm.notice', 'm.emote'].includes(String(c.msgtype)) || !clean(c.body) || messages.has(id)) continue;
    const reply = object(object(c['m.relates_to'])['m.in_reply_to']).event_id;
    const text = clean(c.body);
    const letter: Letter = { id, at, from, body: isEvent(reply) ? text.replace(/^(?:>[^\n]*\n)+\n/, '') : text,
      author: sender?.id || '', name: sender?.name || 'Unverified guest', reply: isEvent(reply) ? reply : undefined, reactions: new Map() };
    messages.set(id, letter);
    if (!sender) continue;
    const ping = object(c[PING]), target = object(ping.subject);
    if (ping.v === 1 && (ping.kind === 'target' || ping.kind === 'raid_warning') &&
        ['planet', 'raid'].includes(String(target.kind)) && isId(target.id, 2)) letter.target = target.id;
    if (!lobby || !sender.member) continue;
    if (sender.rank > 0 && sender.rank <= maxRank) letter.rally = readRally(object(c[RALLY]), id, at);
    const { v, kind, player, station, need_mw, short_mw, ask } = object(c[ASK]);
    if (v !== 1 || !isId(player, 1)) continue;
    if (kind === 'ask' && player === sender.id && isId(station, 4) && mw(need_mw) && need_mw > 0 && mw(short_mw)) {
      letter.beacon = { eventId: id, at, player, station, need_mw, short_mw };
      if (now - at < DAY) beacons.set(player, letter.beacon);
    }
    if (kind === 'done' && isEvent(ask) && beacons.get(player)?.eventId === ask) {
      beacons.delete(player); letter.done = ask;
    }
  }
  for (const e of ordered) {
    if (e.type !== 'm.reaction') continue;
    const flag = object(object(e.content)['m.relates_to']), sender = verified.get(String(e.sender));
    if (flag.rel_type !== 'm.annotation' || !isEvent(flag.event_id) || !sender || typeof flag.key !== 'string') continue;
    const msg = messages.get(flag.event_id);
    if (!msg || !(flag.key === HEART || (msg.rally && sender.member && ANSWERS.includes(flag.key)))) continue;
    const r = msg.reactions.get(flag.key) ?? new Map<string, string>();
    r.set(sender.id, String(e.event_id)); msg.reactions.set(flag.key, r);
  }
  const rallies: RallyNotice[] = [];
  for (const msg of messages.values()) if (msg.rally && now - msg.at < DAY) {
    const votes = ANSWERS.map(k => msg.reactions.get(k));
    const r = msg.rally;
    r.caller = msg.author;
    r.claimedBy = votes[0]?.keys().next().value;
    r.defending = votes[1]?.size ?? 0; r.contributing = votes[2]?.size ?? 0; r.cant = votes[3]?.size ?? 0;
    rallies.push(r);
  }
  return { messages, beacons: [...beacons.values()], rallies, maxRank };
}
