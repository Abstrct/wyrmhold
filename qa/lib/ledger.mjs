/* A ledger the tests own: the LCD (REST), the live feed (Tendermint WebSocket) and a guild's GRASS
 * stream (NATS over a WebSocket, at /grass) of a small sky, served from memory with deterministic
 * bells, and enough of each guild's API for the oath and for the reads the client takes from it.
 * Faults can be injected (down, slow, failing paths, an indexer that lags), state can be changed
 * between reads, and events can be struck on either feed at will.
 * No dependencies beyond the game's own: the WebSocket server is the few lines of RFC 6455 the client needs. */
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Work } from './work.mjs';

const json = (res, status, body, extra = {}) => { const s = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-length': Buffer.byteLength(s), ...extra }); res.end(s); };
const notFound = (res, what) => json(res, 404, { code: 5, message: `${what} not found`, details: [] });

/** One typed event as the node writes it: each field of the event is an attribute of JSON. Most have one
 * (`key`, `data`); an event with several gives them as `fields`. */
export const asEvent = (e) => ({ type: 'structs.structs.' + e.type, attributes: [...(e.fields ? Object.entries(e.fields).map(([key, v]) => ({ key, value: JSON.stringify(v) })) : [{ key: e.key || Object.keys(e.data || {})[0] || 'detail', value: typeof e.data === 'string' ? e.data : JSON.stringify(e.data) }]), { key: 'msg_index', value: '0' }] });

export class Ledger {
  constructor(world) {
    this.sockets = new Set();
    this.grassSockets = new Set();
    this.ticking = 0;
    this.reset(world);
  }

  /** Start a fresh fixture on the same loopback servers and heartbeat. */
  reset(world) {
    this.dropSockets();
    this.dropGrass();
    this.world = world;
    this.paused = false;
    this.broadcasts = 0;
    this.chartPageLimit = undefined;
    this.req = this.onBroadcast = this.onSimulate = null;
    this.faults = { down: false, latencyMs: 0, failPaths: [], failStatus: 503, wsDown: false };
    this.log = [];
    this.txs = new Map();   // hash → { height, raw }
    /** Every rite struck on the live feed, as the node's indexer keeps it for its search (`GET /cosmos/tx/v1beta1/txs?query=`). */
    this.indexed = [];
    /** Each search asked of it: { query, page, limit, order, at }. */
    this.searches = [];
    this.sequences = new Map();
    this.refusals = [];   // txs sealed by one key for another's messages, as the ante handler refuses them
    this.onRequest = null;
    /* GRASS and the Guild API */
    this.grassDown = false;
    /** guild id → session ids its API has signed in; every API read lands in `guildReads`. */
    this.guildSessions = new Map();
    this.guildReads = [];
    this.logins = [];
    /** How many blocks the guilds' indexer trails the ledger by, and what it says of itself. */
    this.indexerLag = 0;
    this.indexerStatus = 'current';
    /** The readiness a v0.22 guild stamps on each API answer (null: an older guild's, height only). */
    this.apiMeta = null;
    /* Alpha as ledger v0.22.0 keeps it: each warden's vault (`vaultAddress(pid)`) holds what their
     * playerInventory says; any other address holds what `spendable` sets (none by default). Stakes are
     * `delegations` rows { validator, address, amount }; running unbondings, `unbondings` rows { validator, address, entries }. */
    this.spendable = new Map();
    this.delegations = [];
    this.unbondings = [];
    /** owner id → stored primary capacity the ledger won't count as usable (a jailed wellspring, say). */
    this.unbacked = new Map();
    /** Judges every proof and keeps the daily work (work.mjs). */
    this.work = new Work(this);
  }

  async start({ lcdPort = 0, wsPort = 0, blockMs = 1000 } = {}) {
    this.blockMs = blockMs;
    // a client that gives up mid-request (a timeout, a page that navigates away) aborts the socket: that is
    // the client's right, and must never take the mock ledger down with it
    this.http = createServer((req, res) => { this.handle(req, res).catch(() => { try { res.destroy(); } catch { /* gone */ } }); });
    this.http.on('clientError', (_e, socket) => { try { socket.destroy(); } catch { /* gone */ } });
    await new Promise((r) => this.http.listen(lcdPort, '127.0.0.1', r));
    this.lcdPort = this.http.address().port;
    this.wsServer = createServer((req, res) => { res.writeHead(426); res.end(); });
    this.wsServer.on('upgrade', (req, socket) => this.upgrade(req, socket));
    await new Promise((r) => this.wsServer.listen(wsPort, '127.0.0.1', r));
    this.wsPort = this.wsServer.address().port;
    this.lcdUrl = `http://127.0.0.1:${this.lcdPort}`;
    this.wsUrl = `ws://127.0.0.1:${this.wsPort}/websocket`;
    this.grassUrl = `ws://127.0.0.1:${this.wsPort}/grass`;
    this.ticking = setInterval(() => this.tick(), blockMs);
    return this;
  }
  async stop() {
    clearInterval(this.ticking);
    for (const s of [...this.sockets, ...this.grassSockets]) { try { s.destroy(); } catch { /* ignore */ } }
    await Promise.all([new Promise((r) => this.http.close(() => r())), new Promise((r) => this.wsServer.close(() => r()))]);
  }

  /* ── bells ─────────────────────────────────────────────────────────── */
  tick() {
    if (!this.world || this.paused) return;
    const w = this.world; w.height++;
    for (const t of this.txs.values()) if (!t.height) t.height = w.height;
    if (!this.faults.wsDown) this.broadcast({ jsonrpc: '2.0', id: 1, result: { query: "tm.event='NewBlock'", data: { type: 'tendermint/event/NewBlock', value: { block: { header: { height: String(w.height), time: new Date().toISOString() }, data: { txs: [] } } } } } });
    // the indexer's heartbeat, as structs-sync-state sends it once a block is in
    this.emitGrass('consensus', { category: 'block', height: w.height - this.indexerLag, updated_at: new Date().toISOString() });
  }
  /** Send one GRASS message (the payload gains its `subject`, as the triggers add it). */
  emitGrass(subject, payload) {
    if (this.grassDown) return;
    const body = Buffer.from(JSON.stringify({ subject, ...payload }));
    for (const s of this.grassSockets) {
      const sid = s.subs.find((x) => natsMatch(x.subject, subject))?.sid;
      if (!sid) continue;
      try { s.write(encodeFrame(Buffer.concat([Buffer.from(`MSG ${subject} ${sid} ${body.length}\r\n`), body, Buffer.from('\r\n')]), 2)); } catch { /* gone */ }
    }
  }
  /** Drop every GRASS socket (the stream went away); clients reconnect on their own. */
  dropGrass() { for (const s of this.grassSockets) { try { s.destroy(); } catch { /* ignore */ } } this.grassSockets.clear(); }
  /** Strike a transaction's events on the live feed, as the node would. */
  emitTx(events, { hash = randomBytes(16).toString('hex').toUpperCase(), signer = '', action = '' } = {}) {
    const evs = events.map(asEvent);
    evs.unshift({ type: 'message', attributes: [{ key: 'sender', value: signer }, { key: 'action', value: action }] });
    // the indexer keeps it, so a client that was away can search for it later (the same rite twice is one)
    const kept = { hash, height: this.world.height, at: Date.now(), events: evs };
    const i = this.indexed.findIndex((t) => t.hash === hash);
    if (i >= 0) this.indexed[i] = kept; else this.indexed.push(kept);
    this.broadcast({ jsonrpc: '2.0', id: 2, result: { query: "tm.event='Tx'", data: { type: 'tendermint/event/Tx', value: { TxResult: { height: String(this.world.height), result: { events: evs } } } }, events: { 'tx.hash': [hash] } } });
  }
  broadcast(msg) { const frame = encodeFrame(JSON.stringify(msg)); for (const s of this.sockets) { try { s.write(frame); } catch { /* gone */ } } }
  /** Drop every live socket (the node went away); clients reconnect on their own. */
  dropSockets() { for (const s of this.sockets) { try { s.destroy(); } catch { /* ignore */ } } this.sockets.clear(); }

  /* ── the live feed ─────────────────────────────────────────────────── */
  upgrade(req, socket) {
    const grass = (req.url || '').startsWith('/grass');
    if (grass ? this.grassDown : this.faults.wsDown) { socket.destroy(); return; }
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    if (grass) return this.grassSocket(socket);
    this.sockets.add(socket);
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const f = decodeFrame(buf); if (!f) break;
        buf = buf.subarray(f.size);
        if (f.opcode === 8) { socket.end(); break; }
        if (f.opcode === 9) { socket.write(encodeFrame(f.payload, 10)); continue; }
        if (f.opcode === 1) {
          try { const m = JSON.parse(f.payload.toString()); if (m.method === 'subscribe') socket.write(encodeFrame(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }))); } catch { /* ignore */ }
        }
      }
    });
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => this.sockets.delete(socket));
  }

  /* ── GRASS: the NATS protocol, as much as a subscriber speaks ──────── */
  grassSocket(socket) {
    socket.subs = [];
    this.grassSockets.add(socket);
    const send = (text) => { try { socket.write(encodeFrame(Buffer.from(text), 2)); } catch { /* gone */ } };
    send(`INFO {"server_id":"qa","server_name":"qa-grass","version":"2.10.0","proto":1,"headers":true,"max_payload":1048576}\r\n`);
    let buf = Buffer.alloc(0), text = '';
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const f = decodeFrame(buf); if (!f) break;
        buf = buf.subarray(f.size);
        if (f.opcode === 8) { socket.end(); return; }
        if (f.opcode === 9) { socket.write(encodeFrame(f.payload, 10)); continue; }
        text += f.payload.toString();
        let nl;
        while ((nl = text.indexOf('\r\n')) >= 0) {
          const line = text.slice(0, nl); text = text.slice(nl + 2);
          const [op, ...rest] = line.split(' ');
          if (op === 'SUB') socket.subs.push({ subject: rest[0], sid: rest[rest.length - 1] });
          else if (op === 'PING') send('PONG\r\n');
        }
      }
    });
    socket.on('close', () => this.grassSockets.delete(socket));
    socket.on('error', () => this.grassSockets.delete(socket));
  }

  /* ── the LCD ───────────────────────────────────────────────────────── */
  async handle(req, res) {
    const world = this.world;
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    this.log.push({ method: req.method, path, q: url.search, at: Date.now() });
    if (this.onRequest) this.onRequest(req.method, path);
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }); res.end(); return; }
    if (this.faults.down) { req.socket.destroy(); return; }
    if (this.faults.latencyMs) await new Promise((r) => setTimeout(r, this.faults.latencyMs));
    if (this.faults.failPaths.some((re) => re.test(path))) return json(res, this.faults.failStatus, { code: 13, message: 'the keeper stumbled', details: [] });
    let body = '';
    if (req.method === 'POST') { try { for await (const c of req) body += c; } catch { return; } }
    // A delayed request from a finished suite must never touch its successor.
    if (this.world !== world) { res.destroy(); return; }
    this.req = req;
    try { return this.route(req.method, path, url.searchParams, body, res); }
    catch (e) { return json(res, 500, { code: 2, message: String(e && e.message || e) }); }
  }

  route(method, path, q, body, res) {
    const w = this.world;
    const seg = path.split('/').filter(Boolean);
    const dec = (s) => decodeURIComponent(s || '');
    // guild.json and the mock Guild API live on the same origin
    const mg = /^\/guilds\/([^/]+)\/guild\.json$/.exec(path);
    if (mg) {
      const g = w.guilds.get(mg[1]);
      if (!g) return notFound(res, 'guild');
      const guild_api = g.signupClosed ? null : `${this.lcdUrl}/guildapi/${g.id}`;
      return json(res, 200, { guild: { id: g.id, name: g.meta.name, tag: g.meta.tag, description: g.meta.description, logo: '', website: '', services: { guild_api, grass_nats_websocket: this.grassUrl, matrix: null, explorer: null } } });
    }
    const ma = /^\/guildapi\/([^/]+)\/(.*)$/.exec(path);
    if (ma) return this.guildApi(ma[1], ma[2] + (q.toString() ? '?' + q.toString() : ''), method, body, res);
    if (seg[0] === 'structs') {
      const [, kind, id] = seg;
      const empty={provider:'Provider',agreement:'Agreement',guild_rank_permission:'guild_rank_permission_records',
        permission:'permissionRecords',guild_membership_application:'GuildMembershipApplication','fleet-depot':'depots'}[kind];
      if (empty && (!id || id==='object')) return json(res,200,{[empty]:[],pagination:{next_key:null,total:'0'}});
      // The chart seeks to the first needed key. Keys sort as bytes ("5-10"
      // precedes "5-2") and a page starts at the key itself, inclusively.
      if (!id && ['planet', 'fleet', 'struct', 'struct_attribute'].includes(kind)) {
        const field = { planet:'Planet', fleet:'Fleet', struct:'Struct', struct_attribute:'structAttributeRecords' }[kind];
        const rows = kind === 'planet' ? [...w.planets.values()].map(p => p.Planet)
          : kind === 'fleet' ? [...w.fleets.values()]
          : kind === 'struct' ? [...w.structs.values()].map(s => s.Struct)
          : [...w.structs.values()].flatMap(s => ['health', 'status', 'blockStartBuild'].map((name, i) => ({
            attributeId: i + '-' + s.Struct.id, value: String(s.structAttributes?.[name] || 0)
          })));
        const prefix = Buffer.from(q.get('pagination.key') || '', 'base64').toString();
        const key = r => r.attributeId || r.id;
        const limit = Math.min(this.chartPageLimit || Infinity, Number(q.get('pagination.limit') || 100));
        const list = rows.filter(r => key(r) >= prefix).sort((a,b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
        const next_key = list[limit] ? Buffer.from(key(list[limit])).toString('base64') : null;
        return json(res, 200, { [field]: list.slice(0, limit), pagination: { next_key, total: String(rows.length) } });
      }
      const page = (rows, field) => { const limit = Number(q.get('pagination.limit') || 100), rev = q.get('pagination.reverse') === 'true'; const list = rev ? [...rows].reverse() : rows; return json(res, 200, { [field]: list.slice(0, limit), pagination: { next_key: null, total: String(rows.length) } }); };
      switch (kind) {
        case 'player': if (id) { const p = w.players.get(dec(id)); return p ? json(res, 200, p) : notFound(res, 'player'); } return page([...w.players.values()].map((p) => p.Player).filter((p) => !p.hidden), 'Player');
        case 'planet': { const p = w.planets.get(dec(id)); return p ? json(res, 200, { ...p, Planet: { ...p.Planet, raidOpening: this.work.raidOpening(p) } }) : notFound(res, 'planet'); }
        case 'production': return seg[2] === 'player' && w.players.has(dec(seg[3])) ? json(res, 200, this.work.production(dec(seg[3]))) : notFound(res, 'production');
        case 'planet_by_player': return json(res, 200, { Planet: [...w.planets.values()].filter((p) => p.Planet.owner === dec(id)).map((p) => p.Planet) });
        case 'fleet': { const f = w.fleets.get(dec(id)); return f ? json(res, 200, { Fleet: f }) : notFound(res, 'fleet'); }
        case 'struct': { const s = w.structs.get(dec(id)); return s ? json(res, 200, { ...s, Struct: { ...s.Struct, buildOpening: this.work.buildOpening(s) } }) : notFound(res, 'struct'); }
        case 'guild': if (id) { const g = w.guilds.get(dec(id)); return g ? json(res, 200, { Guild: g.chain }) : notFound(res, 'guild'); } return page([...w.guilds.values()].map((g) => g.chain), 'Guild');
        case 'reactor': if (id) { const r = w.reactors.get(dec(id)); return r ? json(res, 200, r) : notFound(res, 'reactor'); } return page([...w.reactors.values()].map((r) => r.Reactor), 'Reactor');
        case 'substation': { const s = w.substations.get(dec(id)); return s ? json(res, 200, s) : notFound(res, 'substation'); }
        case 'infusion': return page(w.infusions, 'Infusion');
        case 'address': { const a = dec(id); const pid = w.addresses.get(a) || w.anyAddressPlayer; return pid ? json(res, 200, { playerId: pid }) : notFound(res, 'address'); }
        case 'vault': { const o = dec(id); return /^[01]-\d+$/.test(o) ? json(res, 200, { ownerId: o, address: vaultAddress(o), provisioned: w.players.has(o) }) : json(res, 400, { code: 3, message: 'invalid owner id', details: [] }); }
        case 'struct_type': return page(w.structTypes, 'StructType');
        case 'owner': {
          if (seg[3] !== 'reactor-diversity') return notFound(res, path);
          const o = dec(id), stored = BigInt(w.players.get(o)?.gridAttributes?.capacity || '0'), less = BigInt(this.unbacked.get(o) || 0);
          const usable = stored > less ? stored - less : 0n;
          return json(res, 200, { stored: { ownerId: o, power: String(stored), squaredPower: String(stored * stored), appliedBonus: '0' }, liveBonus: '0', usableBonus: '0', livePortfolioComplete: true, maxBonusBps: '5000', targetExtraReactors: '9', initialized: true, storedCapacity: String(stored), usablePrimaryCapacity: String(usable), infusionInventoryComplete: true });
        }
        case 'grid': {
          const key = q.get('pagination.key') ? Buffer.from(q.get('pagination.key'), 'base64').toString() : '';
          const recs = w.gridRecords.filter((g) => g.attributeId.startsWith(key)).map((g) => ({ attributeId: g.attributeId, value: String(g.value) }));
          return json(res, 200, { gridRecords: recs, pagination: { next_key: null } });
        }
        default: return notFound(res, kind);
      }
    }
    if (path === '/cosmos/base/tendermint/v1beta1/blocks/latest') return json(res, 200, { block: { header: { height: String(w.height), time: new Date().toISOString(), chain_id: w.chainId } } });
    if (path === '/cosmos/base/tendermint/v1beta1/node_info') return json(res, 200, { default_node_info: { network: w.chainId } });
    if (seg[0] === 'cosmos' && seg[1] === 'auth') { const addr = dec(seg[4]); const n = this.sequences.get(addr) || 0; return json(res, 200, { account: { '@type': '/cosmos.auth.v1beta1.BaseAccount', address: addr, account_number: '7', sequence: String(n) } }); }
    if (seg[0] === 'cosmos' && seg[1] === 'bank' && seg[3] === 'spendable_balances' && seg[5] === 'by_denom') return json(res, 200, { balance: { denom: q.get('denom'), amount: q.get('denom') === 'ualpha' ? this.spendableOf(dec(seg[4])) : '0' } });
    if (seg[0] === 'cosmos' && seg[1] === 'bank') return json(res, 200, { balances: [{ denom: 'ualpha', amount: '5000000' }] });
    if (path === '/cosmos/staking/v1beta1/params') return json(res, 200, { params: { unbonding_time: '345600s', max_validators: 100, max_entries: 7, historical_entries: 10000, bond_denom: 'ualpha', min_commission_rate: '0.000000000000000000' } });
    const sd = /^\/cosmos\/staking\/v1beta1\/validators\/([^/]+)\/delegations\/([^/]+)(\/unbonding_delegation)?$/.exec(path);
    if (sd) {
      const [, val, addr, unb] = sd.map((x) => x && dec(x));
      if (unb) { const u = this.unbondings.find((x) => x.validator === val && x.address === addr); return u ? json(res, 200, { unbond: { delegator_address: addr, validator_address: val, entries: Array.from({ length: u.entries }, () => ({ balance: '1' })) } }) : json(res, 404, { code: 5, message: `unbonding delegation with delegator ${addr} not found for validator ${val}`, details: [] }); }
      const d = this.delegations.find((x) => x.validator === val && x.address === addr);
      return d ? json(res, 200, { delegation_response: { delegation: { delegator_address: addr, validator_address: val, shares: `${d.amount}.000000000000000000` }, balance: { denom: 'ualpha', amount: String(d.amount) } } }) : json(res, 404, { code: 5, message: `delegation with delegator ${addr} not found for validator ${val}`, details: [] });
    }
    if (path === '/cosmos/tx/v1beta1/simulate') {
      if (w.refuse) return json(res, 400, { code: 3, message: w.refuse });
      { let raw = ''; try { raw = JSON.parse(body).tx_bytes || ''; } catch { /* ignore */ } const why = this.stranger(raw); if (why) return json(res, 400, { code: 8, message: why }); }
      // a rig that plays the chain's part (the arena) may refuse a rite the way the chain would
      if (this.onSimulate) { let raw = ''; try { raw = JSON.parse(body).tx_bytes || ''; } catch { /* ignore */ } const why = this.onSimulate(raw); if (why) return json(res, 400, { code: 2, message: why }); }
      return json(res, 200, { gas_info: { gas_used: '120000' } });
    }
    if (path === '/cosmos/tx/v1beta1/txs' && method === 'POST') {
      let raw = ''; try { raw = JSON.parse(body).tx_bytes || ''; } catch { /* ignore */ }
      const hash = createHash('sha256').update(Buffer.from(raw, 'base64')).digest('hex').toUpperCase();
      const why = this.stranger(raw);
      if (why) return json(res, 200, { tx_response: { code: 8, codespace: 'sdk', raw_log: why, txhash: hash } });
      this.txs.set(hash, { height: 0, raw, at: Date.now(), signer: readTx(raw)?.signer });
      this.broadcasts = (this.broadcasts || 0) + 1;
      // the signer's sequence moves on; the client keeps its own and re-reads on a mismatch
      const signer = w.lastSigner; if (signer) this.sequences.set(signer, (this.sequences.get(signer) || 0) + 1);
      // proofs and the waking of rigs are judged as the ledger would; the outcome reads back with the tx
      for (const m of readTx(raw)?.msgs || []) {
        const r = this.work.play({ type: m.type, f: fieldsOf(m.value) });
        if (!r) continue;
        const t = this.txs.get(hash);
        if (r.code) { Object.assign(t, { code: r.code, log: r.log }); return json(res, 200, { tx_response: { code: 0, codespace: '', raw_log: '[]', txhash: hash } }); }
        t.events = r.events.map(asEvent);
        this.emitTx(r.events, { hash });
      }
      if (this.onBroadcast) this.onBroadcast(hash, raw);
      return json(res, 200, { tx_response: { code: 0, codespace: '', raw_log: '[]', txhash: hash } });
    }
    if (path === '/cosmos/tx/v1beta1/txs' && method === 'GET') return this.searchTxs(q, res);
    const mt = /^\/cosmos\/tx\/v1beta1\/txs\/([0-9A-Fa-f]+)$/.exec(path);
    if (mt) { const t = this.txs.get(mt[1].toUpperCase()); if (!t || !t.height) return json(res, 404, { code: 5, message: `tx not found: ${mt[1]}` }); return json(res, 200, { tx_response: { txhash: mt[1], height: String(t.height), code: t.code || 0, raw_log: t.log || '[]', gas_used: '110000', events: t.events || [] } }); }
    return notFound(res, path);
  }

  /** The node's tx search, as far as clients ask it: conditions joined by AND, each `<type>.<attribute> CONTAINS '<text>'`,
   * `<type>.<attribute> = '<text>'` or `tx.height <op> N`; newest first with order_by=ORDER_BY_DESC; paged by page/limit
   * (the node ignores pagination.*, and refuses a page past the last, as this one does). */
  searchTxs(q, res) {
    const query = q.get('query') || '';
    if (!query.trim()) return json(res, 400, { code: 3, message: 'query cannot be empty', details: [] });
    const conds = [];
    for (const part of query.split(/\s+AND\s+/i)) {
      const c = part.trim();
      let m;
      if ((m = /^tx\.height\s*(>=|<=|>|<|=)\s*(\d+)$/.exec(c))) conds.push({ op: m[1], n: Number(m[2]) });
      else if ((m = /^([\w.]+)\.(\w+)\s+CONTAINS\s+'(.*)'$/.exec(c))) conds.push({ type: m[1], attr: m[2], has: m[3] });
      else if ((m = /^([\w.]+)\.(\w+)\s*=\s*'(.*)'$/.exec(c))) conds.push({ type: m[1], attr: m[2], is: m[3] });
      else return json(res, 500, { code: 13, message: `failed to search for txs: unsupported condition: ${c}`, details: [] });
    }
    const cmp = (h, { op, n }) => (op === '>' ? h > n : op === '>=' ? h >= n : op === '<' ? h < n : op === '<=' ? h <= n : h === n);
    const hit = (t) => conds.every((c) => (c.op ? cmp(t.height, c) : t.events.some((e) => e.type === c.type && e.attributes.some((a) => a.key === c.attr && (c.has != null ? String(a.value).includes(c.has) : String(a.value) === c.is)))));
    const order = q.get('order_by') || '';
    let found = this.indexed.filter(hit);
    found = order === 'ORDER_BY_DESC' || order === '2' ? [...found].reverse().sort((a, b) => b.height - a.height) : [...found].sort((a, b) => a.height - b.height);
    const limit = Math.max(1, Math.min(100, Number(q.get('limit') || 100))), page = Math.max(1, Number(q.get('page') || 1));
    this.searches.push({ query, page, limit, order, at: Date.now() });
    const last = Math.max(1, Math.ceil(found.length / limit));
    if (page > last) return json(res, 500, { code: 13, message: `failed to search for txs: page should be within [1, ${last}] range, given ${page}`, details: [] });
    const rows = found.slice((page - 1) * limit, page * limit).map((t) => ({ height: String(t.height), txhash: t.hash, codespace: '', code: 0, data: '', raw_log: '', logs: [], info: '', gas_wanted: '200000', gas_used: '110000', tx: null, timestamp: new Date(t.at).toISOString().replace(/\.\d+Z$/, 'Z'), events: t.events }));
    return json(res, 200, { txs: [], tx_responses: rows, pagination: null, total: String(found.length) });
  }

  /** Spendable ualpha at an address: a vault holds its warden's inventory; others what `spendable` says. */
  spendableOf(addr) {
    if (this.spendable.has(addr)) return String(this.spendable.get(addr));
    for (const [pid, p] of this.world.players) if (vaultAddress(pid) === addr) return String(p.playerInventory?.rocks?.amount ?? '0');
    return '0';
  }

  /** The ante handler's first check: every message's creator must be the key that sealed the tx. The
   * refusal reads as the chain's does ("PubKey does not match signer address … invalid pubkey"). */
  stranger(raw) {
    const t = readTx(raw);
    const bad = t && t.msgs.find((m) => m.creator && m.creator !== t.signer);
    if (!bad) return null;
    this.refusals.push({ signer: t.signer, creator: bad.creator, type: bad.type, at: Date.now() });
    return `pubKey does not match signer address ${bad.creator} with signer index: 0: invalid pubkey`;
  }

  /** The mock coven's scribe: enough of the Guild API for the oath. */
  guildApi(gid, rest, method, body, res) {
    const w = this.world;
    const ok = (data) => json(res, 200, { success: true, status: 200, data, errors: {}, ...(this.apiMeta ? { meta: this.apiMeta } : {}) });
    if (rest === 'api/auth/signup' && method === 'POST') {
      let b = {}; try { b = JSON.parse(body); } catch { /* ignore */ }
      if (w.signupRefuse) return json(res, 400, { success: false, status: 400, data: null, errors: { username: w.signupRefuse } });
      const pid = w.enlist ? w.enlist(b) : null;
      return ok({ player_id: pid, playerId: pid, username: b.username, address: b.address });
    }
    if (rest === 'api/auth/check-username' || /^api\/username\//.test(rest)) return ok({ available: true });
    if (rest === 'api/guild/'+gid+'/members/count') return ok({count:String([...this.world.players.values()].filter(x=>x.Player.guildId===gid).length)});
    if (rest === 'api/timestamp') return ok({ unix_timestamp: Math.floor(Date.now() / 1000) });
    if (rest === 'api/auth/login' && method === 'POST') return this.guildLogin(gid, body, res);
    // everything below needs the session the sign-in set (the relay's jar carries the cookie)
    const sid = /(?:^|;\s*)PHPSESSID=([^;]+)/.exec(this.req?.headers.cookie || '')?.[1];
    if (!sid || !this.guildSessions.get(gid)?.has(sid)) return json(res, 401, { success: false, errors: { authentication_error: 'Login required' }, data: null });
    this.guildReads.push({ gid, rest, at: Date.now() });
    const rows = this.guildRows(gid, rest);
    if (rows === undefined) return json(res, 404, { success: false, errors: { route: 'no such read in the mock' }, data: null });
    return ok(rows);
  }

  /** POST /api/auth/login: `LOGIN_GUILD{guild}ADDRESS{address}DATETIME{unix}`, signed by the address's key, for a member of this guild. */
  guildLogin(gid, body, res) {
    const w = this.world;
    let b = {}; try { b = JSON.parse(body); } catch { /* ignore */ }
    const msg = `LOGIN_GUILD${b.guild_id}ADDRESS${b.address}DATETIME${b.unix_timestamp}`;
    let valid = false;
    try { valid = secp256k1.verify(Buffer.from(String(b.signature), 'hex').subarray(0, 64), sha256(new TextEncoder().encode(msg)), Buffer.from(String(b.pubkey), 'hex'), { prehash: false }); } catch { valid = false; }
    const fresh = Math.abs(Date.now() / 1000 - Number(b.unix_timestamp)) < 600;
    const pid = w.addresses.get(b.address) || w.anyAddressPlayer;
    const member = pid && w.players.get(pid)?.Player.guildId === gid && b.guild_id === gid;
    this.logins.push({ gid, address: b.address, valid, fresh, member: !!member, at: Date.now() });
    if (!valid || !fresh) return json(res, 401, { success: false, errors: { signature_validation_failed: 'Invalid signature' }, data: null });
    if (!member) return json(res, 401, { success: false, errors: { player_address_does_not_exists: 'Player address does not exist' }, data: null });
    const sid = randomBytes(12).toString('hex');
    if (!this.guildSessions.has(gid)) this.guildSessions.set(gid, new Set());
    this.guildSessions.get(gid).add(sid);
    return json(res, 200, { success: true, errors: [], data: null }, { 'set-cookie': `PHPSESSID=${sid}; path=/; HttpOnly; SameSite=Lax` });
  }

  /** The rows a Guild API read answers with (snake_case, numbers as strings), or undefined for a route the mock lacks. */
  guildRows(gid, rest) {
    const w = this.world;
    const [path] = rest.split('?');
    const q = new URLSearchParams(rest.split('?')[1] || '');
    const m = (re) => re.exec(path);
    let r;
    if (path === 'api/block') {
      const height = w.height - this.indexerLag;
      return { chain_id: w.chainId, height, tip_height: w.height, lag_blocks: this.indexerLag, status: this.indexerStatus, updated_at: new Date().toISOString() };
    }
    const paged = (list, page) => { const limit = Math.min(Number(q.get('limit') || 100), 10000); return list.slice((page - 1) * limit, page * limit); };
    const GRID = { 0: 'ore', 11: 'lastAction' };
    const gridOf = (objectId) => {
      const t = objectId.split('-')[0];
      const src = t === '1' ? w.players.get(objectId) : t === '3' ? w.reactors.get(objectId) : t === '4' ? w.substations.get(objectId) : t === '2' ? w.planets.get(objectId) : null;
      return Object.entries(src?.gridAttributes || {}).filter(([, v]) => v !== '' && v != null && v !== '0').map(([a, v]) => ({ id: `${a}-${objectId}`, attribute_type: a, object_type: { 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation' }[t], object_index: Number(objectId.split('-')[1]), object_id: objectId, val: String(v), updated_at: '' }));
    };
    if ((r = m(/^api\/grid\/attribute-type\/([^/]+)\/object-type\/([^/]+)\/page\/(\d+)$/))) {
      const [, attr, ot, page] = r;
      let rows;
      // player wildroot and bells come from the same records the LCD's grid pages read
      if (ot === 'player') rows = w.gridRecords.map((g) => { const x = /^(\d+)-1-(\d+)$/.exec(g.attributeId); return x && GRID[x[1]] === attr && Number(g.value) ? { object_id: '1-' + x[2], attribute_type: attr, object_type: 'player', val: String(g.value) } : null; }).filter(Boolean);
      else if (ot === 'reactor') rows = [...w.reactors.keys()].flatMap(gridOf).filter((g) => g.attribute_type === attr);
      else rows = [];
      return paged(rows, Number(page));
    }
    if ((r = m(/^api\/grid\/object\/([^/]+)\/page\/(\d+)$/))) return paged(gridOf(decodeURIComponent(r[1])), Number(r[2]));
    if ((r = m(/^api\/reactor\/all\/page\/(\d+)$/))) return paged([...w.reactors.values()].map(({ Reactor: x }) => ({ id: x.id, validator: x.validator, guild_id: x.guildId, default_commission: x.defaultCommission, owner: x.owner })), Number(r[1]));
    if ((r = m(/^api\/infusion\/list\/address\/([^/]+)\/page\/(\d+)$/))) {
      const addr = decodeURIComponent(r[1]);
      // the mock maps every address to the sworn warden, so their tithes are any address's
      const pid = w.addresses.get(addr) || w.anyAddressPlayer;
      return paged(w.infusions.filter((i) => i.address === addr || i.playerId === pid).map((i) => ({ destination_type: i.destinationType, destination_id: i.destinationId, fuel_p: i.fuel, power_p: i.power, commission: i.commission, player_id: i.playerId, address: addr, ratio_p: i.ratio, defusing_p: i.defusing })), Number(r[2]));
    }
    if ((r = m(/^api\/infusion\/list\/player\/([^/]+)\/page\/(\d+)$/))) {
      const pid = decodeURIComponent(r[1]);
      return paged(w.infusions.filter((i) => (i.ownerId || i.playerId) === pid).map((i) => ({ destination_type: i.destinationType, destination_id: i.destinationId, fuel_p: i.fuel, power_p: i.power, commission: i.commission, player_id: i.playerId, owner_id: i.ownerId || '', address: i.address, ratio_p: i.ratio, defusing_p: i.defusing })), Number(r[2]));
    }
    if ((r = m(/^api\/fleet\/list\/location\/([^/]+)\/page\/(\d+)$/))) {
      const at = decodeURIComponent(r[1]);
      return paged([...w.fleets.values()].filter((f) => f.locationId === at).map((f) => ({ id: f.id, owner: f.owner, status: f.status, location_type: f.locationType, location_id: f.locationId, location_list_forward: f.locationListForward, location_list_backward: f.locationListBackward })), Number(r[2]));
    }
    return undefined;
  }
}

/** NATS subject matching: `*` is one token, `>` the rest. */
function natsMatch(pattern, subject) {
  const p = pattern.split('.'), s = subject.split('.');
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '>') return s.length > i;
    if (i >= s.length || (p[i] !== '*' && p[i] !== s[i])) return false;
  }
  return p.length === s.length;
}

/* ── A signed tx, read as far as the ante handler reads it ─────────── */
function fields(buf) {
  const out = new Map();
  let i = 0;
  const vint = () => { let r = 0n, s = 0n; for (;;) { if (i >= buf.length) throw new Error('truncated'); const b = buf[i++]; r |= BigInt(b & 127) << s; if (!(b & 128)) return r; s += 7n; } };
  while (i < buf.length) {
    const key = Number(vint()), no = key >>> 3, wire = key & 7;
    let v;
    if (wire === 0) v = vint();
    else if (wire === 2) { const n = Number(vint()); v = buf.subarray(i, i + n); i += n; }
    else if (wire === 1) { v = buf.subarray(i, i + 8); i += 8; }
    else if (wire === 5) { v = buf.subarray(i, i + 4); i += 4; }
    else throw new Error('wire type ' + wire);
    if (!out.has(no)) out.set(no, []);
    out.get(no).push(v);
  }
  return out;
}
const one = (buf, no) => (buf ? fields(buf).get(no) || [] : [])[0];

const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32(hrp, bytes) {
  const words = [];
  let acc = 0, bits = 0;
  for (const b of bytes) { acc = ((acc << 8) | b) & 0xfff; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } }
  if (bits) words.push((acc << (5 - bits)) & 31);
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let c = 1;
  for (const v of [...[...hrp].map((x) => x.charCodeAt(0) >> 5), 0, ...[...hrp].map((x) => x.charCodeAt(0) & 31), ...words, 0, 0, 0, 0, 0, 0]) { const top = c >> 25; c = ((c & 0x1ffffff) << 5) ^ v; for (let k = 0; k < 5; k++) if ((top >> k) & 1) c ^= GEN[k]; }
  c ^= 1;
  return hrp + '1' + [...words, ...Array.from({ length: 6 }, (_, k) => (c >> (5 * (5 - k))) & 31)].map((x) => B32[x]).join('');
}

/** Who sealed a signed tx (the address of its first signer's public key), the creator each of its
 * messages names (field 1 of every structs message), each message's bytes (`fieldsOf(m.value)`), and
 * the height after which it can never land (0: none). Null when the bytes are not a tx. */
export function readTx(b64) {
  try {
    const raw = Buffer.from(b64, 'base64');
    const pk = one(one(one(one(one(raw, 2), 1), 1), 2), 1);
    const body = one(raw, 1);
    const msgs = (fields(body).get(1) || []).map((a) => ({ type: Buffer.from(one(a, 1)).toString(), creator: Buffer.from(one(one(a, 2), 1) || []).toString(), value: one(a, 2) }));
    return { signer: bech32('structs', createHash('ripemd160').update(createHash('sha256').update(pk).digest()).digest()), msgs, timeoutHeight: Number(one(body, 3) || 0n) };
  } catch { return null; }
}

/** A message's fields as text: field number → its first value (a string, a number, or for a Coin "<amount><denom>";
 * a repeated Coin is the list of them). Enough for a check to read what was sealed. */
export function fieldsOf(value) {
  const out = {};
  for (const [no, vals] of fields(value)) {
    const text = vals.map((v) => {
      if (typeof v === 'bigint') return Number(v);
      try { const c = fields(v); const d = c.get(1)?.[0], a = c.get(2)?.[0]; if (d && a && /^\d+$/.test(Buffer.from(a).toString()) && /^[a-z]/.test(Buffer.from(d).toString())) return Buffer.from(a).toString() + Buffer.from(d).toString(); } catch { /* not a coin */ }
      return Buffer.from(v).toString();
    });
    out[no] = vals.length > 1 ? text : text[0];
  }
  return out;
}

/** The address a warden's (or guild's) vault has in this mock: fixed per owner, like the ledger's. */
export function vaultAddress(ownerId) {
  return bech32('structs', createHash('sha256').update('vault:' + ownerId).digest().subarray(0, 20));
}

/* ── RFC 6455, the little we need ─────────────────────────────────── */
export function encodeFrame(payload, opcode = 1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  let head;
  if (data.length < 126) head = Buffer.from([0x80 | opcode, data.length]);
  else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(data.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
  return Buffer.concat([head, data]);
}
export function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f, masked = !!(buf[1] & 0x80);
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); off = 10; }
  const mask = masked ? buf.subarray(off, off + 4) : null; if (masked) off += 4;
  if (buf.length < off + len) return null;
  const payload = Buffer.from(buf.subarray(off, off + len));
  if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
  return { opcode, payload, size: off + len };
}
