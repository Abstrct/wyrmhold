/* One ephemeral session per unlocked warden. Only the configured relay sees
 * the login proof. Authenticated chat traffic goes to that coven's published
 * homeserver, never a URL from a room, message, query or DM recipient. */
import { lcd, LCD_URL, type RawPlayer } from '../chain/lcd';
import { wallet } from '../wallet/wallet';
import { guildEntry } from './directory';
import { RELAY_BASE, relayFetch } from './relay';
import { array, object, clean, isId, isEvent, isRoom, slug, readTimeline, DAY, ASK, RALLY, LADDER,
  type BeaconNotice, type RallyNotice, type Identity, type RecordData, type Letter } from './rookery-frames';

export type { BeaconNotice, RallyNotice };
const listeners = new Set<() => void>();
let beacons: BeaconNotice[] = [], rallies: RallyNotice[] = [];
export function openRallies(): readonly RallyNotice[] { return rallies.filter(r => Date.now() - r.at < DAY); }
export function openBeacons(): readonly BeaconNotice[] { return beacons.filter(r => Date.now() - r.at < DAY); }
export function onBirds(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(a: BeaconNotice[], r: RallyNotice[], force = false) {
  if (!force && JSON.stringify([a, r]) === JSON.stringify([beacons, rallies])) return;
  beacons = a; rallies = r;
  for (const listener of listeners) listener();
}

const segment = encodeURIComponent;
const local = (u: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
function endpoint(url: string) {
  const u = new URL(url);
  if (u.username || u.password || u.search || u.hash ||
      !(u.protocol === 'https:' || (u.protocol === 'http:' && local(u) && local(new URL(LCD_URL))))) throw new Error('The messenger’s route is unsafe.');
  return u;
}
export const relayEnabled = RELAY_BASE !== null && (() => {
  // Vite serves its own relay on loopback, including when reading a
  // public ledger. A directory entry can never grant itself this exception.
  if (import.meta.env.DEV && RELAY_BASE === '' && location.protocol === 'http:' && local(new URL(location.origin))) return true;
  try { endpoint(new URL(RELAY_BASE || '/', location.origin).href); return true; } catch { return false; }
})();
async function home(guild: string) {
  if (!isId(guild, 0)) throw new Error('Join a coven to call its owls.');
  const g = await guildEntry(guild);
  if (!g?.services?.matrix || !g.services.guild_api || g.id !== guild) throw new Error('This coven has no known Rookery.');
  const base = g.services.matrix.replace(/\/+$/, '');
  const server = endpoint(base).host;
  endpoint(g.services.guild_api);
  return { base, server, guild, name: clean(g.meta?.name || g.chain.name, 80), owner: g.chain.owner };
}
async function clock(guild: string) {
  const r = await relayFetch('/__relay/guild/' + guild + '/api/timestamp', { signal: AbortSignal.timeout(10000), redirect: 'error' });
  const t = Number(object(object(await r.json()).data).unix_timestamp);
  if (!r.ok || !Number.isSafeInteger(t) || t <= 0) throw new Error('The coven’s clock could not be read.');
  return t;
}

export class BirdError extends Error {}
const refuse = (msg: string): never => { throw new BirdError(msg); };
const lost = 'The owl lost its way. Check your connection and try again.';
const invalid = 'Your seal has changed. Reconnect the owls.';
export const birdError = (error: unknown) => error instanceof BirdError ? error.message : lost;
let current: Flight | null = null;
let version = 0;
export const flight = () => current;
export function disconnect() {
  version++;
  const old = current; current = null;
  old?.close();
  publish([], [], !!old);
}
if (typeof window !== 'undefined') {
  wallet.onChange(() => { if (!current?.matches()) disconnect(); });
  wallet.onForget(disconnect);
  window.addEventListener('pagehide', e => { if (!e.persisted) disconnect(); });
}

export async function connect() {
  disconnect();
  const generation = version;
  const me = wallet.active;
  const id = me?.playerId;
  if (!relayEnabled || !me || !wallet.unlocked || !isId(id, 1)) return refuse(invalid);
  const belongs = () => generation === version && wallet.unlocked && wallet.active?.address === me.address && wallet.active.playerId === id;
  const [{ Player: player }, address] = await Promise.all([lcd.player(id), lcd.address(me.address)]);
  if (address.playerId !== id || player.id !== id || !isId(player.guildId, 0)) return refuse('Swear to a coven first.');
  const h = await home(player.guildId).catch(() => refuse('This coven has no known Rookery.'));
  const t = await clock(h.guild);
  if (!belongs()) return refuse(invalid);
  const proof = wallet.signMessage(me.index, 'LOGIN_GUILD' + h.guild + 'ADDRESS' + me.address + 'DATETIME' + t);
  if (proof.address !== me.address) return refuse(invalid);
  const r = await relayFetch('/__relay/matrix/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ ...proof, guildId: h.guild, playerId: id, unix_timestamp: t, homeserver: h.base, consent: true }),
  });
  if (!r.ok || !belongs()) return refuse('The coven did not confirm your identity. Reconnect to try again.');
  const j = object(await r.json());
  const uid = '@' + id + ':' + h.server;
  if (j.homeserver !== h.base || j.user_id !== uid || typeof j.access_token !== 'string' || !j.access_token || !belongs()) return refuse(invalid);
  const expires = Number(j.expires_at) || Date.now() + 60 * 60_000;
  const session = new Flight(h, id, me.address, uid, j.access_token, expires);
  current = session;
  try {
    // A token from the relay has to prove its identity to this browser too.
    const who = object(await session.call('/account/whoami'));
    if (who.user_id !== uid || !belongs()) return refuse(invalid);
    return session;
  } catch (error) {
    if (current === session) disconnect();
    throw error;
  }
}

type Home = Awaited<ReturnType<typeof home>>;
export interface Destination {
  kind: 'coven' | 'isle' | 'direct';
  title: string; alias: string; server: string; guild: string; id: string; peer?: string;
}
export interface Room extends Destination { room: string }
export interface Bundle extends ReturnType<typeof readTimeline> {
  privateRoom: boolean; pins: string[]; canPin: boolean; member: RawPlayer;
  signalAudience: 'public' | 'invite' | null;
}
type Wire = RecordData;
const root = '/_matrix/client/v3';
const withRoom = (room: Room) => '/rooms/' + segment(room.room);
const audienceError = 'The audience changed. Reopen this conversation before writing.';
const eventType = (state: Wire[], type: string) => object(state.find(e => e.type === type && !e.state_key)?.content);
const keyFor = (pid: string, server: string) => '@' + pid + ':' + server;
const asUser = (s: string) => s.match(/^@(1-[1-9]\d{0,19}):[^\s]+$/)?.[1];

export class Flight {
  readonly stop = new AbortController();
  private expiry: ReturnType<typeof setTimeout>;
  private token: string;
  private readonly direct = new Map<string, string>();
  readonly entered = new Set<string>();
  private readonly directory = new Map<string, { at: number; id: Identity }>();
  private hall?: Room;
  private poll?: number;
  private checking = false;
  private ladder?: { at: number; frames: Wire[]; owner: string };
  constructor(readonly host: Home, readonly player: string, readonly address: string, readonly uid: string, token: string, expires: number) {
    this.token = token;
    this.loadBlocks();
    this.expiry = setTimeout(() => { if (current === this) disconnect(); }, Math.max(0, Math.min(expires - Date.now(), 86400000)));
  }
  matches() { return wallet.unlocked && wallet.active?.address === this.address && wallet.active.playerId === this.player; }
  check() { if (current !== this || !this.matches() || this.stop.signal.aborted) refuse(invalid); }
  close() {
    clearTimeout(this.expiry);
    window.clearInterval(this.poll);
    this.stop.abort();
    if (this.token) void fetch(this.host.base + root + '/logout', { method: 'POST', body: '{}',
      headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' },
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000) }).catch(() => {});
    this.token = ''; this.direct.clear(); this.directory.clear();
  }
  async call(path: string, method = 'GET', body?: Wire, missing = false): Promise<unknown> {
    this.check();
    const response = await fetch(this.host.base + root + path, {
      method, headers: { authorization: 'Bearer ' + this.token, ...(body ? { 'content-type': 'application/json' } : {}) },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(16000)]),
      body: body ? JSON.stringify(body) : undefined,
    });
    this.check();
    if (response.status === 401) { disconnect(); return refuse('Your messenger’s seal expired. Reconnect the owls.'); }
    if (response.status === 404 && missing) return null;
    if (response.status === 429) return refuse('The roost is busy. Wait a few bells before trying again.');
    if (response.status === 403) return refuse('You do not have permission here. Check your coven or invitation.');
    if (!response.ok) return refuse(lost);
    const data: unknown = await response.json();
    this.check();
    return data;
  }
  async member() {
    const p = (await lcd.player(this.player)).Player;
    this.check();
    if (p.id !== this.player || p.guildId !== this.host.guild) { disconnect(); return refuse(invalid); }
    return p;
  }
  /** Blocks belong to one warden on this browser. They never modify
   * a server's invite list, power levels or membership. */
  readonly blocked = new Set<string>();
  private get blockKey() { return 'wyrmhodl.rookery.blocks.' + this.uid; }
  private loadBlocks() {
    try {
      const ids:unknown=JSON.parse(localStorage.getItem(this.blockKey) || '[]');
      if (Array.isArray(ids)) for(const id of ids) if(isId(id,1) && id!==this.player)this.blocked.add(id);
    } catch { /* unavailable storage */ }
  }
  setBlock(id:string, block:boolean) {
    this.check();
    if (!isId(id,1) || id===this.player) return refuse(invalid);
    const next=new Set(this.blocked);
    if(block)next.add(id);else next.delete(id);
    try { localStorage.setItem(this.blockKey,JSON.stringify([...next])); }
    catch {return refuse('Could not save the block list on this device. You can still mute letters for this session.');}
    if (block) {
      this.blocked.add(id);
      publish(beacons.filter(b=>b.player!==id),rallies.filter(r=>r.caller!==id));
    } else this.blocked.delete(id);
  }
  private allowLetter(id:string) {
    if(this.blocked.has(id))return refuse('This warden is blocked on this device. Unblock them in Direct letters to write again.');
  }
  async destination(id: string): Promise<Destination> {
    if (isId(id, 1)) {
      if (id === this.player) return refuse('Choose another warden for a letter.');
      this.allowLetter(id);
      const { Player: peer } = await lcd.player(id);
      if (peer.id !== id) return refuse('That warden could not be found.');
      const h = await home(peer.guildId).catch(() => refuse('That warden’s coven has no known Rookery.'));
      return { kind: 'direct', id, title: clean(peer.name, 80) || 'Fellow warden', alias: '', guild: h.guild, server: h.server, peer: keyFor(id, h.server) };
    }
    if (isId(id, 2)) {
      const { Planet: island } = await lcd.planet(id);
      if (island.id !== id || !isId(island.owner, 1)) return refuse('The isle has no known keeper.');
      const { Player: owner } = await lcd.player(island.owner);
      if (owner.id !== island.owner) return refuse('The keeper of this isle could not be confirmed.');
      const h = await home(owner.guildId).catch(() => refuse('This isle’s coven has no known Rookery.'));
      return { kind: 'isle', id, title: clean(island.name || owner.name, 80) || 'Isle whispers',
        alias: '#planet-' + id + ':' + h.server, server: h.server, guild: h.guild };
    }
    const label = slug(this.host.name);
    if (id || !label) return refuse('The owls cannot find this room.');
    return { kind: 'coven', id: this.host.guild, title: this.host.name, alias: '#' + label + ':' + this.host.server,
      server: this.host.server, guild: this.host.guild };
  }
  private async identity(uid: string, fresh = false): Promise<Identity | undefined> {
    const id = asUser(uid);
    if (!id || uid.length > 255) return;
    const cached = this.directory.get(uid);
    if (!fresh && cached && cached.at > Date.now() - 60000) return cached.id;
    const p = (await lcd.player(id)).Player;
    if (p.id !== id || !isId(p.guildId, 0)) return;
    const h = p.guildId === this.host.guild ? this.host : await home(p.guildId);
    if (keyFor(id, h.server) !== uid) return;
    const who = { id, name: clean(p.name, 80) || 'Unnamed warden', rank: Number(p.guildRank), member: p.guildId === this.host.guild };
    this.directory.set(uid, { id: who, at: Date.now() });
    return who;
  }
  async find(dest: Destination) {
    if (dest.peer) return this.direct.get(dest.peer) ?? '';
    const r = await this.call('/directory/room/' + segment(dest.alias), 'GET', undefined, true);
    if (r === null) return '';
    const id = object(r).room_id;
    if (!isRoom(id)) return refuse('That room has no clear address.');
    return id;
  }
  async inbox() {
    // No messages fetched here. Accept only one verified invite sender, and
    // re-read the whole membership after joining before allowing a DM.
    const filter = { presence: { types: [] }, account_data: { types: ['m.direct'] },
      room: { state: { types: [] }, ephemeral: { types: [] }, account_data: { types: [] }, timeline: { limit: 0 } } };
    const sync = object(await this.call('/sync?timeout=0&set_presence=offline&filter=' + segment(JSON.stringify(filter))));
    const book = array(object(sync.account_data).events).map(object).find(e => e.type === 'm.direct');
    const peers = new Map<string, string>();
    for (const [uid, ids] of Object.entries(object(book?.content))) {
      const room = array(ids).find(id => isRoom(id) && Object.hasOwn(object(object(sync.rooms).join), id));
      if (isRoom(room) && asUser(uid)) peers.set(uid, room);
    }
    for (const [room, invite] of Object.entries(object(object(sync.rooms).invite))) {
      const events = array(object(object(invite).invite_state).events).map(object);
      const me = events.find(e => e.type === 'm.room.member' && e.state_key === this.uid && object(e.content).membership === 'invite');
      if (me && isRoom(room) && object(me.content).is_direct === true && typeof me.sender === 'string' && asUser(me.sender) && !peers.has(me.sender))
        peers.set(me.sender, room);
    }
    const contacts: Identity[] = [];
    await Promise.all([...peers].filter(([uid])=>!this.blocked.has(asUser(uid)!)).slice(0, 24).map(async ([uid, room]) => {
      const who = await this.identity(uid).catch(() => undefined);
      if (!who) return;
      this.direct.set(uid, room); contacts.push(who);
    }));
    return contacts;
  }
  async open(dest: Destination, roomId: string) {
    const me = await this.member();
    if (dest.peer) {
      this.allowLetter(dest.id);
      if (!(await this.identity(dest.peer, true))) return refuse(audienceError);
      if (!roomId) {
        const created = object(await this.call('/createRoom', 'POST', { invite: [dest.peer], is_direct: true, preset: 'private_chat', visibility: 'private' }));
        if (!isRoom(created.room_id)) return refuse(lost);
        roomId = created.room_id;
      } else await this.join(dest, roomId);
      // Verify the current membership before retaining an invite as a DM.
      await this.audience({ ...dest, room: roomId });
      this.direct.set(dest.peer, roomId);
      // A missing bookmark must not discard a room just created.
      const path = '/user/' + segment(this.uid) + '/account_data/m.direct';
      try {
        const book = object(await this.call(path, 'GET', undefined, true));
        if (!array(book[dest.peer]).includes(roomId))
          await this.call(path, 'PUT', { ...book, [dest.peer]: [roomId, ...array(book[dest.peer])] });
      } catch { /* retained for this session */ }
    } else {
      if (!roomId && dest.kind === 'isle') {
        const check = await this.destination(dest.id);
        if (check.guild !== dest.guild || check.server !== dest.server) return refuse(audienceError);
        const t = await clock(dest.guild);
        this.check();
        const proof = wallet.signMessage(wallet.active!.index, 'CHATROOMplanet' + dest.id + 'ADDRESS' + this.address + 'DATETIME' + t);
        const r = await relayFetch('/__relay/guild/' + dest.guild + '/api/chat/room/ensure', {
          method: 'POST', headers: { 'content-type': 'application/json' }, signal: this.stop.signal, redirect: 'error',
          body: JSON.stringify({ ...proof, id: dest.id, kind: 'planet', unix_timestamp: t }),
        });
        if (r.status === 409) return refuse('The isle changed hands. Reopen the isle to find its keeper.');
        const result = object(object(await r.json()).data);
        if (!r.ok || !isRoom(result.room_id) || result.server_name !== dest.server) return refuse('The keeper could not open this isle’s room.');
        roomId = result.room_id;
      }
      if (!roomId || me.guildId !== this.host.guild || await this.find(dest) !== roomId) return refuse(audienceError);
      await this.join(dest, roomId);
    }
    this.entered.add(roomId);
    return { ...dest, room: roomId };
  }
  private async join(dest: Destination, roomId: string) {
    if (!isRoom(roomId)) return refuse(lost);
    const result = object(await this.call('/join/' + segment(roomId) + '?via=' + segment(dest.server), 'POST', {}));
    if (result.room_id !== roomId) return refuse(audienceError);
  }

  private async audience(dest: Room) {
    const state = array(await this.call(withRoom(dest) + '/state')).map(object);
    const membership = (uid: string) => object(state.find(e => e.type === 'm.room.member' && e.state_key === uid)?.content).membership;
    if (membership(this.uid) !== 'join') return refuse(audienceError);
    if (state.some(e => e.type === 'm.room.tombstone')) return refuse('This room has moved. Check its new address before writing.');
    const alias = eventType(state, 'm.room.canonical_alias').alias;
    if (alias && (dest.peer || alias !== dest.alias)) return refuse(audienceError);
    if (state.some(e => e.type === 'm.room.encryption')) return refuse('This room uses encryption. Open it with an encryption-capable messenger.');
    const visibility = eventType(state, 'm.room.history_visibility').history_visibility;
    const join = eventType(state, 'm.room.join_rules').join_rule;
    const privateRoom = join === 'invite' &&
      (visibility === 'joined' || visibility === 'invited' || visibility === 'shared');
    // A lobby can be public even if it isn't in the public directory.
    // Require a matching canonical alias for open calls, and don't guess
    // the audience of a room with missing or unfamiliar access rules.
    const signalAudience: Bundle['signalAudience'] = dest.kind !== 'coven' ? null :
      privateRoom ? 'invite' : join === 'public' && alias === dest.alias ? 'public' : null;
    if (dest.peer) {
      const third = state.some(e => e.type === 'm.room.member' && e.state_key !== this.uid && e.state_key !== dest.peer &&
        ['join','invite'].includes(String(object(e.content).membership)));
      if (third || !privateRoom || !['join','invite'].includes(String(membership(dest.peer)))) return refuse('This conversation is no longer just the two of you. No letters will be sent.');
    }
    const power = eventType(state, 'm.room.power_levels');
    const mine = Number(object(power.users)[this.uid] ?? power.users_default ?? 0);
    const pinLevel = Number(object(power.events)['m.room.pinned_events'] ?? power.state_default ?? 50);
    const pins = array(eventType(state, 'm.room.pinned_events').pinned).filter(isEvent);
    return { privateRoom, signalAudience, pins, canPin: mine >= pinLevel };
  }

  /** Ladder changes are sparse, often older than the latest page of chat.
   * Ask for those events by type, and trust only the current ledger owner. */
  private async authority(room: Room, fresh: boolean) {
    if (!fresh && this.ladder && this.ladder.at > Date.now() - 60_000) return this.ladder;
    const filter = segment(JSON.stringify({ types: [LADDER] }));
    const [g, page] = await Promise.all([lcd.guild(this.host.guild),
      this.call(withRoom(room) + '/messages?dir=b&limit=12&filter=' + filter)]);
    if (g.id !== this.host.guild || !isId(g.owner, 1)) return refuse('The coven’s captain is unknown.');
    const frames = array(object(page).chunk).map(object).filter(e => e.type === LADDER && e.sender === keyFor(g.owner, this.host.server));
    return this.ladder = { at: Date.now(), frames, owner: g.owner };
  }

  /** Keep the watch and muster current only after the player entered the
   * hall, and only while one of those screens is open in a visible tab. */
  private watch(room: Room) {
    this.hall = room;
    if (this.poll != null) return;
    this.poll = window.setInterval(async () => {
      if (!this.hall || this.checking || document.hidden || !listeners.size ||
          !['muster', 'coven', 'hold'].includes(document.body.dataset.route ?? '')) return;
      this.checking = true;
      try { await this.read(this.hall); } catch { /* keep the dated reports until the next read */ }
      finally { this.checking = false; }
    }, 20000);
  }

  async read(room: Room, focus = ''): Promise<Bundle> {
    if(room.peer)this.allowLetter(room.id);
    const lobby = room.kind === 'coven';
    const [audience, member] = await Promise.all([this.audience(room), this.member()]);
    const [recent, rules] = await Promise.all([this.call(withRoom(room) + '/messages?dir=b&limit=80'),
      lobby ? this.authority(room, false) : null]);
    const page = object(recent);
    const raw = array(page.chunk).slice(0, 80);
    if (isEvent(focus) && !raw.some(e => object(e).event_id === focus)) {
      const more = object(await this.call(withRoom(room) + '/context/' + segment(focus) + '?limit=12', 'GET', undefined, true));
      const seen = new Set(raw.map(e => object(e).event_id));
      for (const e of [more.event, ...array(more.events_before), ...array(more.events_after)])
        if (e && !seen.has(object(e).event_id)) raw.push(e);
    }
    for (const frame of rules?.frames ?? []) if (!raw.some(e => object(e).event_id === frame.event_id)) raw.push(frame);
    const verified = new Map<string, Identity>();
    const authors = new Set(raw.map(e => object(e).sender).filter((s): s is string => typeof s === 'string' && !!asUser(s)));
    if (rules?.frames.length) authors.add(keyFor(rules.owner, this.host.server));
    await Promise.all([...authors].slice(0, 36).map(async uid => {
      const p = await this.identity(uid).catch(() => undefined);
      if (p) verified.set(uid, p);
    }));
    // Only hide correspondence. A blocked keeper's posting rules and
    // moderation events still apply to the room.
    const visible=raw.filter(event=>{
      const {type,sender}=object(event);
      return (type!=='m.room.message' && type!=='m.reaction') ||
        typeof sender!=='string' || !this.blocked.has(asUser(sender) ?? '');
    });
    const timeline = readTimeline(visible, verified, rules?.owner ?? '', !!audience.signalAudience);
    this.check();
    if (lobby) { this.watch(room); publish(timeline.beacons, timeline.rallies); }
    return { ...timeline, ...audience, member };
  }
  private async beforeWriting(room: Room, previous: Bundle) {
    const [audience, member, address] = await Promise.all([this.audience(room), this.member(), this.find(room)]);
    if(room.peer)this.allowLetter(room.id);
    if (address !== room.room || audience.privateRoom !== previous.privateRoom || audience.signalAudience !== previous.signalAudience ||
        room.peer && !await this.identity(room.peer, true)) return refuse(audienceError);
    if (room.kind === 'isle' && (await this.destination(room.id)).alias !== room.alias) return refuse(audienceError);
    return { ...audience, member };
  }

  async post(room: Room, previous: Bundle, body: string, frame: Wire = {}, reply?: Letter) {
    if (Object.keys(frame).length && room.kind !== 'coven') return refuse(audienceError);
    if ((frame[ASK] || frame[RALLY]) && !previous.signalAudience) return refuse(audienceError);
    let maxRank: number | undefined;
    if (frame[RALLY]) {
      const rules = await this.authority(room, true);
      const sender = keyFor(rules.owner, this.host.server);
      const owner = rules.frames.length ? await this.identity(sender, true) : null;
      if (rules.frames.length && !owner?.member) return refuse('The coven’s captain could not be confirmed.');
      maxRank = readTimeline(rules.frames, new Map(owner ? [[sender, owner]] : []), rules.owner, true).maxRank;
    }
    const { member } = await this.beforeWriting(room, previous);
    const rank = Number(member.guildRank);
    if (maxRank != null && !(rank > 0 && rank <= maxRank))
      return refuse('Your coven has reserved the bell for its captains.');
    const text = clean(body);
    if (!text) return refuse('Give the owl a message first.');
    const payload: Wire = { ...frame, msgtype: 'm.text', body: text };
    if (reply) {
      payload['m.relates_to'] = { 'm.in_reply_to': { event_id: reply.id } };
      payload.body = '> <' + reply.from + '> ' + reply.body.slice(0, 180).replace(/\n/g, '\n> ') + '\n\n' + text;
    }
    const result = object(await this.call(withRoom(room) + '/send/m.room.message/' + crypto.randomUUID(), 'PUT', payload));
    if (!isEvent(result.event_id)) return refuse('Delivery is uncertain. Check the room before you try again.');
    return result.event_id;
  }
  async react(room: Room, previous: Bundle, letter: Letter, key: string) {
    await this.beforeWriting(room, previous);
    const existing = letter.reactions.get(key)?.get(this.player);
    if (existing) return this.redact(room, existing);
    await this.call(withRoom(room) + '/send/m.reaction/' + crypto.randomUUID(), 'PUT', {
      'm.relates_to': { rel_type: 'm.annotation', event_id: letter.id, key },
    });
  }
  async redact(room: Room, id: string) {
    if (!isEvent(id)) return refuse(lost);
    await this.call(withRoom(room) + '/redact/' + segment(id) + '/' + crypto.randomUUID(), 'PUT', {});
  }
  async pin(room: Room, previous: Bundle, letter: Letter) {
    const { pins, canPin } = await this.beforeWriting(room, previous);
    if (!canPin || pins.includes(letter.id) !== previous.pins.includes(letter.id)) return refuse('Pins changed. Check this room again.');
    const pinned = pins.includes(letter.id) ? pins.filter(id => id !== letter.id) : [...pins, letter.id];
    await this.call(withRoom(room) + '/state/m.room.pinned_events', 'PUT', { pinned });
  }
  readonly muted = new Set<string>();
  async report(room: Room, letter: Letter) {
    await this.call(withRoom(room) + '/report/' + segment(letter.id), 'POST', { score: -100, reason: 'Abusive or unwanted message' });
  }
}
