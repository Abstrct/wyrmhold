/* A one-warden market bound to the in-process ledger. The Stone Troll
 * carries the v0.24 keeper's published sale vector (fleet_depot_test.go).
 * The browser can replay it without spending minutes on a real chant. */
import { newWorld, addGuild, addWarden, typeOf } from './lib/world.mjs';
import { fieldsOf, readTx, vaultAddress } from './lib/ledger.mjs';

export const vector = {
  nonce: '155425483',
  proof: '00000001838c8025d2418c320b638e1acf500cc76034b6052277bf02d635823b',
  challenge: '5421adf1af355b55cd13e8ebb675cf4ba450383f6cd3d616788055036b77ca37',
};
export function exchange(ledger) {
  const w = newWorld(), route = ledger.route, old = ledger.world, paused = ledger.paused;
  w.chainId = 'depot-test-1';
  w.next.player = 42;
  w.next.struct = 122;
  w.height = 100;
  const guild = addGuild(w, { name: 'The First Hearth', endpointBase: ledger.lcdUrl });
  addGuild(w, { name: 'The Gilded Mire', endpointBase: ledger.lcdUrl });
  const me = addWarden(w, { name: 'The Keeper', guildId: guild.id, beasts: [[1], [9], [5, 7, { health: 1 }], [8, 3]] });
  w.anyAddressPlayer = me.pid;
  ledger.reset(w);
  ledger.paused = true;
  const state = { permissions: '17', blocked: '', price: '2600100', badWork: false, wrongDenom: false, stale: false,
    quotes: [], sent: [], malformed: false, purse: '5500500' };
  const view = (n) => {
    const listings = Array.from({ length: 12 }, (_, i) => ({
      typeId: String(i + 2), bid: '1100000', ask: i === 7 ? '9007199254740993' : state.price,
      maximum: '10', stock: i === 4 ? '0' : '3',
    }));
    const draw = listings.reduce((v, l) => v + Number(l.stock) * typeOf(Number(l.typeId)).passiveDraw * 4, 0);
    return { depot: { id: '12-' + n, substationId: '4-' + n, listings },
      guildId: '0-' + n, denom: 'uguild.0-' + n, closing: false, supply: n === 1 ? '1000000000' : '1',
      draw: String(draw), balance: '900000000', height: String(w.height),
      fills: listings.map(l => ({ typeId: l.typeId, bidQuantity: n === 1 ? '7' : '0', askQuantity: n === 1 ? l.stock : '0' })) };
  };
  ledger.route = function (method, path, q, body, res) {
    const reply = data => {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (path.startsWith('/structs/address/')) return reply({ address: path.split('/').at(-1), playerId: me.pid, permissions: state.permissions });
    if (path.includes('/spendable_balances/') && q.get('denom')?.startsWith('uguild.')) {
      return reply({ balance: { denom: q.get('denom'), amount: path.includes(vaultAddress(me.pid)) ? state.purse : '0' } });
    }
    if (path === '/structs/fleet-depot') return reply({ depots: state.malformed ? [{}] : [view(1), view(2)], pagination: { next_key: null } });
    if (path === '/structs/fleet-depot/12-1') return reply({ view: view(1) });
    if (path === '/structs/fleet-depot/12-1/quote') {
      state.quotes.push(Object.fromEntries(q));
      const sell = !!q.get('structId'), id = Number(q.get('typeId')), price = sell ? '1100000' : state.price;
      return reply({ unitPrice: price, total: price, denom: state.wrongDenom ? 'uguild.0-2' : 'uguild.0-1',
        requiredPower: String((sell ? 4 : 1) * typeOf(id).passiveDraw), height: state.stale ? '1' : String(w.height),
        blockedReason: state.blocked });
    }
    if (path === '/structs/fleet-depot/sell-work/5-123') return reply({
      structId: '5-123', playerId: '1-42', typeId: '9', referenceHeight: '100', expiresAt: '3700',
      work: '600000000', limit: '30744573456', header: Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('hex'),
      challenge: state.badWork ? '0'.repeat(64) : vector.challenge, height: String(w.height), blockedReason: '', version: 'structs/fleet-depot-sell/v1',
    });
    return route.call(this, method, path, q, body, res);
  };
  ledger.onBroadcast = (_, raw) => {
    const m = readTx(raw).msgs[0];
    state.sent.push({ type: m.type, f: fieldsOf(m.value) });
    setTimeout(() => { if (ledger.world === w) { ledger.paused = false; ledger.tick(); ledger.paused = true; } }, 130);
  };
  return { state, world: w, player: me.pid, stop() { ledger.route = route; ledger.onBroadcast = null; ledger.reset(old); ledger.paused = paused; } };
}
