/* A disposable homeserver and sign-in service. Only the local ledger handles
 * membership and verifies the test vault's seals. No remote requests. */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';

export async function roost({ sky, ledger }) {
  const { w, me, guilds, fresh } = sky;
  const guild = w.guilds.get(guilds.hearth.id);
  const before = guild.chain.endpoint;
  const api = ledger.lcdUrl + '/guildapi/' + guild.id;
  if (new URL(api).hostname !== '127.0.0.1') throw Error('Local ledger required');
  let state = '', challenge = '', callback = '', seq = 0;
  const opts = { mismatch: false, joined: [], auth: 0, logouts: 0, sends: [], pins: [], third: false, encrypted: false, created: 0,
    hallAccess: 'invite', canonical: true };
  const rooms = new Map();
  const pins = new Map();
  const book = {};
  const server = createServer(async (req, res) => {
    const result = (data, code = 200, headers = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*',
        'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'OPTIONS,GET,POST,PUT', ...headers });
      res.end(JSON.stringify(data));
    };
    const bounce = location => result({}, 302, { location });
    const url = new URL(req.url, base), path = decodeURIComponent(url.pathname);
    const q = url.searchParams;
    if (req.method === 'OPTIONS') return result({});
    let raw = '';
    try { for await (const chunk of req) raw += chunk; }
    catch (err) { if (req.aborted) return; throw err; }
    const data = raw[0] === '{' ? JSON.parse(raw) : {};
    if (path === '/guild.json') return result({ guild: { id: guild.id, ...guild.meta, services: { guild_api: base, matrix: base } } });
    if (path === '/api/chat/room/ensure') {
      if (!data.signature || !data.id || data.kind !== 'planet') return result({}, 403);
      opts.created++;
      return result({ success: true, data: { room_id: isle, server_name: host } });
    }
    if (path.startsWith('/api/')) {
      const answer = await fetch(api + req.url, { method: req.method, headers: { 'content-type': 'application/json', cookie: req.headers.cookie || '' }, body: raw || undefined, redirect: 'error' });
      const cookie = answer.headers.get('set-cookie');
      return result(await answer.json(), answer.status, cookie ? { 'set-cookie': cookie } : {});
    }
    if (path === '/_matrix/client/v1/auth_metadata') return result({
      issuer: base, authorization_endpoint: base + '/authorize', registration_endpoint: base + '/register', token_endpoint: base + '/token',
    });
    if (path === '/register') return result({ client_id: 'qa-rookery' });
    if (path === '/authorize') {
      opts.auth++;
      state = q.get('state'); challenge = q.get('code_challenge'); callback = q.get('redirect_uri');
      return bounce('/?oidc=approved');
    }
    if (path === '/') return result({});
    if (path === '/oauth/resume') {
      if (!req.headers.cookie || q.get('request_id') !== 'approved') return result({}, 401);
      return bounce(callback + '?code=qa-seal&state=' + state);
    }
    if (path === '/token') {
      const form = new URLSearchParams(raw);
      if (form.get('code') !== 'qa-seal' || createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== challenge)
        return result({}, 401);
      return result({ access_token: 'qa-owl-in-memory', expires_in: 3600 });
    }
    if (!path.startsWith('/_matrix/client/v3/') || req.headers.authorization !== 'Bearer qa-owl-in-memory') return result({}, 403);
    const route = path.slice('/_matrix/client/v3'.length);
    if (route === '/account/whoami') return result({ user_id: opts.mismatch ? peer : uid });
    if (route === '/logout') { opts.logouts++; return result({}); }
    if (route === '/sync') return result({
      account_data: { events: [{ type: 'm.direct', content: book }] },
      rooms: { join: Object.fromEntries([...rooms.keys()].map(id => [id, {}])) },
    });
    if (route === '/user/' + uid + '/account_data/m.direct') {
      if (req.method === 'PUT') Object.assign(book, data);
      return result(book);
    }
    if (route === '/directory/room/#the-first-hearth:' + host) return result({ room_id: hall });
    if (route === '/directory/room/#planet-' + me.planetId + ':' + host && opts.created) return result({ room_id: isle });
    if (route === '/createRoom' && data.invite?.[0] === peer && data.is_direct && data.preset === 'private_chat') {
      opts.joined.push(dm);
      return result({ room_id: dm });
    }
    if (route.startsWith('/join/') && rooms.has(route.slice(6))) {
      opts.joined.push(route.slice(6)); return result({ room_id: route.slice(6) });
    }
    const [, , id, op, sub] = route.split('/');
    const messages = rooms.get(id);
    if (!messages || !opts.joined.includes(id)) return result({}, 404);
    const member = state_key => ({ type: 'm.room.member', state_key, content: { membership: 'join' } });
    if (op === 'state' && sub === 'm.room.pinned_events') {
      pins.set(id, data.pinned); opts.pins = data.pinned; return result({ event_id: '$pin' });
    }
    if (op === 'state') return result([
      member(uid), member(peer), ...(opts.third ? [member('@observer:' + host)] : []),
      { type: 'm.room.history_visibility', content: { history_visibility: 'shared' } },
      { type: 'm.room.pinned_events', content: { pinned: pins.get(id) || [] } },
      { type: 'm.room.join_rules', content: { join_rule: id === isle ? 'public' : id === hall ? opts.hallAccess : 'invite' } },
      ...(id === hall && opts.canonical ? [{ type: 'm.room.canonical_alias', content: { alias: '#the-first-hearth:' + host } }] : []),
      { type: 'm.room.power_levels', content: { users: { [uid]: 100 } } },
      ...(opts.encrypted ? [{ type: 'm.room.encryption', content: {} }] : []),
    ]);
    if (op === 'messages') return result({ chunk: [...messages].reverse() });
    if (op === 'send') {
      const event_id = '$qa' + ++seq;
      const event = { event_id, origin_server_ts: Date.now(), type: sub, sender: uid, content: data, room_id: id };
      messages.push(event); opts.sends.push(event); return result({ event_id });
    }
    if (op === 'redact') {
      const i = messages.findIndex(e => e.event_id === sub);
      if (i >= 0) messages.splice(i, 1);
      return result({ event_id: '$removed' });
    }
    if (op === 'report') return result({});
    return result({}, 404);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + server.address().port, base = 'http://' + host;
  const hall = '!hall:' + host, isle = '!isle:' + host, dm = '!dm:' + host;
  const uid = '@' + me.pid + ':' + host, peer = '@' + fresh.pid + ':' + host;
  rooms.set(hall, [{ event_id: '$greeting', type: 'm.room.message', origin_server_ts: Date.now() - 120000,
    sender: peer, content: { body: 'A quiet dawn. Anyone seen the Elder Wyrm?', msgtype: 'm.text', formatted_body: '<script>throw Error()</script>' } }]);
  rooms.set(isle, []); rooms.set(dm, []);
  guild.chain.endpoint = base + '/guild.json';
  return { opts, hall, dm, isle, close: () => { guild.chain.endpoint = before; server.close(); server.closeAllConnections(); } };
}
