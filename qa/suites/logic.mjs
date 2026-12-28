/* Game logic, run in the game's own modules: the catalogue the client ships, the realm mapping the
 * scenes use, the tongue every sentence passes through, and the rules that decide what a warden may do. */
import { expect } from '../lib/report.mjs';
import { TYPES } from '../lib/world.mjs';
import { bitsAt, raidRangeOf, Work } from '../lib/work.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  await page.goto(ctx.app.url + 'qa/blank.html');
  const m = async (path) => page.eval(`window.__m = window.__m || {}; window.__m[${JSON.stringify(path)}] = await import(${JSON.stringify(path)}); return Object.keys(window.__m[${JSON.stringify(path)}])`);
  await m('/src/lore.ts'); await m('/src/data/catalogue.ts'); await m('/src/realm.ts'); await m('/src/core/util.ts'); await m('/src/world/wyrmkit.js'); await m('/src/game/actions.ts'); await m('/src/game/empire.ts');
  const L = (expr) => page.eval(`const lore = window.__m['/src/lore.ts'], cat = window.__m['/src/data/catalogue.ts'], realm = window.__m['/src/realm.ts'], util = window.__m['/src/core/util.ts'], K = window.__m['/src/world/wyrmkit.js'].default, actions = window.__m['/src/game/actions.ts'], empire = window.__m['/src/game/empire.ts']; ${expr.includes('return') ? expr : 'return (' + expr + ')'}`);

  await t.test('a Hold fixture started just before UTC midnight keeps its day until the test turns it', 'S1', async () => {
    const { w, me } = ctx.worldLib.standardSky();
    const start = Date.parse('2026-12-27T23:59:59Z') / 1000;
    const work = new Work({ world: w }, start);
    const { window, mine } = work.production(me.pid);
    expect.eq(Number(window.deadline) - start, window.rules.windowSeconds, 'a fresh test gets a full work window');
    expect.ok(mine.online, 'the initial Delver is working');
    work.daily.day++;
    work.daily.deadline += window.rules.windowSeconds;
    expect.ok(!work.production(me.pid).mine.online, 'an explicit day change still puts the Delver to sleep');
  });
  await t.test('the catalogue has 22 types with the fields the screens read', 'S1', async () => {
    const r = await L(`cat.STRUCT_TYPES.map((x) => [x.id, x.type, x.category, x.maxHealth, x.possibleAmbit, x.buildDraw, x.passiveDraw, x.primaryWeaponAmbits, x.unitDefenses])`);
    expect.eq(r.length, 22, 'types');
    for (const [id, name, cat, hp, amb] of r) { expect.ok(name && cat && hp > 0 && amb > 0, `type ${id} is complete`, r); }
    expect.eq(new Set(r.map((x) => x[1])).size, 22, 'names are unique');
  });
  await t.test('exact values: uint64 survives encoding whole, imprecise numbers are refused, decimals scale once at the wire', 'S0', async () => {
    const r = await page.eval(`(async () => {
      const { encodeMsg } = await import('/src/wallet/encode.ts');
      const { legacyDec, readFields } = await import('/src/wallet/proto.ts');
      const max = '18446744073709551615';
      const f = readFields(encodeMsg({ typeUrl: '/structs.structs.MsgGuildRankPurchase', value: { creator: 'structs1x', guildId: '0-1', targetRank: max, maxPrice: 9007199254740993n, expectedRank: '7' } }));
      const out = { target: String(f.get(3)?.[0]), price: String(f.get(4)?.[0]), dec: legacyDec('0.1'), decWhole: legacyDec('1') };
      try { encodeMsg({ typeUrl: '/structs.structs.MsgGuildRankPurchase', value: { creator: 'x', guildId: '0-1', maxPrice: 2 ** 53 + 2 } }); out.lossy = 'accepted'; } catch (e) { out.lossy = e.message; }
      try { encodeMsg({ typeUrl: '/structs.structs.MsgGuildRankPurchase', value: { creator: 'x', guildId: '0-1', maxPrice: '18446744073709551616' } }); out.over = 'accepted'; } catch (e) { out.over = e.message; }
      return out;
    })()`);
    expect.eq(r.target, '18446744073709551615', 'the largest uint64 is encoded whole');
    expect.eq(r.price, '9007199254740993', 'a bigint past 2^53 keeps its last digit');
    expect.eq(r.dec, '100000000000000000', 'LegacyDec: 0.1 becomes 10^17 on the wire');
    expect.eq(r.decWhole, '1000000000000000000', 'LegacyDec: 1 becomes 10^18');
    expect.ok(/exact whole number/.test(r.lossy), 'a JS number past 2^53 is refused, not rounded', r.lossy);
    expect.ok(/too large/.test(r.over), 'past uint64 is refused', r.over);
  });

  await t.test('proofs are the ledger’s own bytes and bars (structsd v0.24.0 vectors)', 'S0', async () => {
    const r = await page.eval(`(async () => {
      const W = await import('/src/pow/work.ts');
      // x/structs/types/timed_work_test.go and the v0.24.0 notes; the build is live testnet work read on 2026-12-26
      const bits = [], ages = [2, 17, 18, 24, 25, 93, 97, 700, 1498, 3599, 3600], ranges = [25, 34, 160, 175, 700, 3600, 5000];
      for (const range of ranges) for (const age of ages) bits.push([age, range, W.timedBits(age, range), W.ageForBits(31, range)]);
      const vec = [['879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005', '24258', '0000b42cf43edec03a788ba0f7dab46f73d3a14b4107846174d05e8f12eff837'], ['9524bace7104fc9bf3f80c50b81f41e014837d98c958b8696fd8f353222614ad', '7933', '0000d7da858bf518f33db1a8b2d464db65618514685baa1a44d806790aafd5f4']];
      return { bits, shields: [0, 24, 25, 26, 29, 212, 224, 225, 226, 275].map(W.raidRange), proofs: vec.map(([c, n, p]) => W.proofOf(c, n) === p),
        build: W.buildChallenge('structstestnet-111', '1-6855', '5-1196895', 18, { startHeight: '4943999', header: 'AOANYo5gB5uuZncwnIAhCk9kH+GLSYxa2fgeoSYVexY=' }), buildIs: W.toHex(W.fromB64('MdT0ScbAdETKHyGp7oyEO7Hff8WIoGsELatO+OUBnh4=')),
        bare: W.buildChallenge('c', '1-1', '5-1', 2, null), first: W.ageForBits(31, 3600), limit: String(W.limitForBits(31)), shut: String(W.limitForBits(32)), floor: String(W.limitForBits(4)) };
    })()`);
    expect.same(r.bits.filter(([a, g, b]) => bitsAt(a, g) !== b), [], 'the bar at every age, against the mock ledger’s own reckoning');
    expect.same(r.bits.filter(([, g, , at]) => !(bitsAt(at, g) <= 31 && (at <= 2 || bitsAt(at - 1, g) > 31))), [], 'work opens at the first age that needs 31 bits');
    expect.same(r.shields, [0, 0, 25, 25, 28, 165, 174, 175, 176, 225], 'what a ward is worth to a raid');
    expect.same(r.shields.map((x, i) => x === raidRangeOf([0, 24, 25, 26, 29, 212, 224, 225, 226, 275][i])).filter((x) => !x), [], 'and the mock ledger agrees');
    expect.same(r.proofs, [true, true], 'production proofs hash to the published digests');
    expect.eq(r.build, r.buildIs, 'a live summoning’s challenge is rebuilt byte for byte');
    expect.eq(r.first, 1498, 'a Barrow Vault opens 1,498 bells in, as the ledger said');
    expect.same([r.bare, r.limit, r.shut, r.floor], [null, '8589934591', '0', '1152921504606846975'], 'no opening, no work; the limits at 31, 32 and 4 bits');
  });

  await t.test('the chanting threads and the lantern (GPU) find only true proofs, and lower ones each time', 'S0', async () => {
    const r = await page.eval(`(async () => {
      const W = await import('/src/pow/work.ts'), S = await import('/src/pow/sha.ts');
      const C = '9524bace7104fc9bf3f80c50b81f41e014837d98c958b8696fd8f353222614ad', out = {};
      // the kernel against a full search by the reference hash
      const h = new S.Hasher(C); let best = W.MAX_SCORE, n = 0, at = -1;
      while (n < 3000) { const k = h.scan(7, n, 3000 - n, ...S.splitScore(best)); if (k > 0) { best = S.joinScore(h.hi, h.lo); at = n + k - 1; } n += Math.abs(k); }
      let ref = W.MAX_SCORE, refAt = -1; for (let i = 0; i < 3000; i++) { const s = W.scoreOf(W.proofOf(C, S.nonceText(7, i))); if (s < ref) { ref = s; refAt = i; } }
      out.kernel = best === ref && at === refAt;
      out.known = new S.Hasher(C).scan(0, 7933, 1, ...S.splitScore(W.MAX_SCORE / 65536n + 1n)) === 1;
      const seek = async (start) => { const got = []; await start((nonce) => got.push(W.scoreOf(W.proofOf(C, nonce)))); return { n: got.length, falling: got.every((s, i) => !i || s < got[i - 1]), bits: got.length ? W.bitsOf(got[got.length - 1]) : 0 }; };
      out.thread = await seek((found) => new Promise((done) => { const w = new Worker('/src/pow/hash.worker.ts', { type: 'module' }); w.onmessage = (e) => { if (e.data.type === 'found') found(e.data.nonce); }; const [hi, lo] = S.splitScore(W.MAX_SCORE); w.postMessage({ type: 'start', taskId: 't', challenge: C, hi, lo }); setTimeout(() => { w.terminate(); done(); }, 2500); }));
      const { GpuHasher } = await import('/src/pow/gpu.ts'), g = await GpuHasher.open({ allowFallback: true });
      if (g) { let why = ''; g.onFail = (w) => { why = w; }; out.gpu = await seek((found) => new Promise((done) => { g.onFound = (f) => { if (W.proofOf(C, f.nonce) === f.hash) found(f.nonce); }; g.run('t', C, W.MAX_SCORE); setTimeout(() => { g.destroy(); done(); }, 2500); })); out.gpuFail = why; }
      return out;
    })()`);
    expect.ok(r.kernel && r.known, 'the kernel matches a full search by the reference hash', r);
    for (const k of ['thread', 'gpu']) if (r[k]) expect.ok(r[k].n >= 1 && r[k].falling && r[k].bits >= 14, `${k}: true proofs, each better than the last`, JSON.stringify(r));
    expect.ok(!r.gpuFail, 'the lantern never disagreed with the reference hash', r.gpuFail);
    if (!r.gpu) return { warn: 'no WebGPU here: the lantern was not checked' };
  });

  await t.test('the catalogue follows the ledger: an upgrade’s new numbers replace the shipped ones, the realm’s names stay', 'S1', async () => {
    const st = ctx.sky.w.structTypes.find((x) => String(x.id) === '1');
    const was = { charge: st.buildCharge, type: st.type };
    st.buildCharge = String(Number(was.charge) + 2); st.type = 'Command Ship';
    try {
      const r = await page.eval(`(async () => { const cat = await import('/src/data/catalogue.ts'); const n = await cat.refreshCatalogue(); const t = cat.typeOf(1); return { n, charge: t.buildCharge, type: t.type }; })()`);
      expect.ok(r.n >= 1, 'something changed', JSON.stringify(r));
      expect.eq(r.charge, Number(was.charge) + 2, 'the ledger’s build charge, as a number');
      expect.ok(r.type !== 'Command Ship', 'the realm’s name is kept, not the ledger’s', r.type);
    } finally {
      st.buildCharge = was.charge; st.type = was.type;
      await page.eval(`(async () => (await import('/src/data/catalogue.ts')).refreshCatalogue())()`);
    }
  });

  await t.test('every type has lore (name, epithet, tale) and the lore names match the catalogue', 'S2', async () => {
    const r = await L(`cat.STRUCT_TYPES.map((x) => ({ id: x.id, cat: x.type, l: lore.lore(x.id) }))`);
    for (const x of r) { expect.ok(x.l.name && x.l.epithet && x.l.tale, `type ${x.id} has full lore`); expect.eq(x.l.name, x.cat, `lore name for ${x.id}`); }
  });
  await t.test('an unknown type still has a name and never throws', 'S1', async () => {
    const r = await L(`[lore.lore(99).name, lore.beastName(0), lore.lore(-1).name]`);
    for (const l of r) expect.ok(l && !/undefined|NaN/.test(l), 'fallback name', r);
  });
  await t.test('the scenes’ home realm for every type agrees with the chain’s possible ambit', 'S1', async () => {
    const r = await L(`cat.STRUCT_TYPES.map((x) => ({ id: x.id, scene: K.REALM[x.id], reach: lore.reachOf(x.possibleAmbit) }))`);
    for (const x of r) expect.ok(x.reach.includes(x.scene), `type ${x.id}: scene realm ${x.scene} not in possible ${x.reach}`);
  });
  await t.test('realm names, colours and ambit tables are complete and consistent', 'S1', async () => {
    const r = await L(`lore.REALMS.map((r) => [r, lore.REALM_NAME[r], lore.REALM_COLOR[r], lore.AMBIT_OF_REALM[r], lore.REALM_OF_AMBIT[lore.AMBIT_OF_REALM[r]]])`);
    for (const [realm, name, color, ambit, back] of r) { expect.ok(name && /^#/.test(color) && ambit, `realm ${realm} complete`); expect.eq(back, realm, 'ambit round-trips'); }
  });
  await t.test('reachOf decodes every mask the catalogue uses', 'S1', async () => {
    const r = await L(`[lore.reachOf(2), lore.reachOf(4), lore.reachOf(8), lore.reachOf(16), lore.reachOf(24), lore.reachOf(30), lore.reachOf(32), lore.reachOf(0)]`);
    expect.eq(JSON.stringify(r), JSON.stringify([['deeps'], ['wilds'], ['skies'], ['starfall'], ['starfall', 'skies'], ['starfall', 'skies', 'wilds', 'deeps'], [], []]), 'masks');
  });
  await t.test('the tongue: raw ledger errors come out in the realm’s words', 'S2', async () => {
    const raw = ['planet (2-999) not found', 'fleet 9-12 is away', 'struct 5-1 is offline but must be online for activate', 'not enough energy: capacity 500 W', 'account sequence mismatch', 'insufficient charge', 'Build Ore Extractor', 'Move Command Ship → fleet air 0', 'player (1-5) has no planet', 'guild 0-1 refused', 'wallet locked', 'tx failed: out of gas', 'shield too low', 'reactor 3-1 infusion', 'mempool is full', 'planet (2-3) is empty, nothing to mine', 'rpc error: code = Unknown desc = struct (5-3) is destroyed and cannot activate', 'failed to execute message; message index: 0: fleet 9-2 is away'];
    const out = await L(`${JSON.stringify(raw)}.map((s) => [s, lore.speak(s)])`);
    const forbidden = /\b(planet|fleet|struct|guild|wallet|energy|shield|reactor|mempool|charge|ore|block|tx|chain|player|capacity|power|explore|build|online|offline|stealth|mine|rpc|desc|code =|message index)\b/i;
    const ids = /\b\d+-\d+\b/;
    const bad = out.filter(([, s]) => forbidden.test(s) || ids.test(s)).map((b) => `${b[0]} → ${b[1]}`);
    expect.eq(bad.length, 0, 'sentences that still speak the engine’s tongue', bad);
  });
  // 2026-10-13 playtest: riders read "warband cannot move while queue_full". Every state refusal in the
  // ledger's keeper (errors_structured.go: fleet, planet and struct states) is said in words
  await t.test('the ledger’s state refusals (queue_full, not_active, raid_clock_unset…) come out as plain words', 'S2', async () => {
    const raw = ['rpc error: code = Unknown desc = failed to execute message; message index: 0: fleet (9-12) cannot move while queue_full', 'planet (2-7) cannot move while not_active',
      'fleet (9-3) cannot raid_complete while on_station', 'fleet (9-3) cannot raid_complete while not_first_in_queue', 'planet (2-7) cannot raid_complete while not_active',
      'planet (2-7) cannot raid_complete while raid_clock_unset', 'planet (2-7) cannot raid_complete while shields_active', 'fleet (9-3) cannot build while away', 'fleet (9-3) cannot explore while away',
      'new planet cannot be explored while current planet (2-7) has ore available for mining', 'planet (2-7) cannot mine while under_raid', 'planet (2-7) cannot refine while under_raid',
      'planet (2-7) is already complete, move on bud, no work to be done here', 'struct (5-3) is offline but must be online for readiness_check', 'struct (5-3) is destroyed but must be active for trash',
      'struct (5-3) is online but must be offline for activation', 'struct (5-3) is not_defending but must be defending for defense_clear', 'struct (5-3) is built but must be building for build_cancel',
      'fleet (9-3) needs a command struct before deploy', 'fleet (9-3) needs an online command struct before deploy',
      'struct (5-3) is destroyed and cannot activate'];
    const out = await L(`${JSON.stringify(raw)}.map((s) => [s, lore.speak(s), lore.speak(lore.speak(s))])`);
    const forbidden = /\b(planet|fleet|struct|explore|build|online|offline|mine|deploy|bud)\b|\b[a-z]+_[a-z_]+\b|\b\d+-\d+\b/i;
    const bad = out.filter(([, s]) => forbidden.test(s)).map((b) => `${b[0]} → ${b[1]}`);
    expect.eq(bad.length, 0, 'refusals that still speak in codes', bad);
    const unstable = out.filter(([, a, b]) => a !== b).map((b) => `${b[1]} → ${b[2]}`);
    expect.eq(out.at(-1)[1],'that beast has fallen, so it cannot awaken','no revival of a fallen beast');
    expect.eq(unstable.length, 0, 'retelling a retold refusal changes it', unstable);
    expect.ok(/already hangs over that isle/.test(out[0][1]) && /once it leaves/.test(out[0][1]), 'a full sky says what happened and what to do', out[0][1]);
  });
  await t.test('a ride into a full sky is warned of before it rides; one already there is not', 'S2', async () => {
    await m('/src/realm.ts');
    const r = await L(`const R = window.__m['/src/realm.ts'];
      const isle = (count, extra = '') => ({ Planet: { id: '2-9', locationListCount: String(count), locationListExtra: extra } });
      const rider = { planetId: '2-1', fleet: { status: 'onStation', locationId: '2-1' } };
      return [R.skyFull(isle(0), rider), R.skyFull(isle(1), rider), R.skyFull(isle(1, '1'), rider), R.skyFull(isle(1), { planetId: '2-1', fleet: { status: 'away', locationId: '2-9' } }), R.skyFull(isle(1), { planetId: '2-9', fleet: null }), R.skyFull(null, rider)]`);
    expect.eq(r[0], null, 'an empty sky');
    expect.ok(typeof r[1] === 'string' && /only one raider/.test(r[1]) && !/\b\d+-\d+\b|queue/.test(r[1]), 'a full sky is warned of, plainly', r[1]);
    expect.eq(r[2], null, 'an isle with an extra place still has room');
    expect.eq(r[3], null, 'a warband already there');
    expect.eq(r[4], null, 'riding home');
    expect.eq(r[5], null, 'an isle not read yet');
  });
  // 2026-10-13 playtest: an "Again" tapped twenty minutes late rode a new Wyrm to an isle already plundered
  await t.test('"Again" is offered only for a fresh refusal, and never to seek a new isle blind', 'S1', async () => {
    const r = await L(`
      const { wallet } = await import('/src/wallet/wallet.ts');
      const playerId='1-401', fleetId='9-401', planetId='2-401';
      const p={playerId,fleetId,planetId,fleet:{locationId:planetId}};
      const now=Date.now(), move={typeUrl:'/structs.structs.MsgFleetMove',value:{fleetId,destinationLocationId:'2-402'}};
      const retry=(opts={})=>actions.canRetry({id:'x',playerId,status:'failed',updatedAt:now-5000,msgs:[move],...opts},now);
      const byPlayer=wallet.byPlayer;
      wallet.byPlayer=id=>id===playerId ? {playerId} : null;
      const players=empire.empire.players;
      players.set(playerId,p);
      try {
        const checks=[retry(),retry({updatedAt:now-actions.AGAIN_MS-1000}),retry({status:'success'}),actions.AGAIN_MS];
        const oldFleet=retry({msgs:[{...move,value:{...move.value,fleetId:'9-1'}}]});
        const empty=retry({msgs:[{...move,value:{fleetId,destinationLocationId:''}}]});
        const seek=retry({msgs:[{typeUrl:'/structs.structs.MsgPlanetExplore',value:{playerId}}]});
        p.planetId='';
        return [...checks,oldFleet,empty,seek,retry()];
      } finally { players.delete(playerId); wallet.byPlayer=byPlayer; }
    `);
    expect.eq(r[0], true, 'a refusal just heard may be tried again');
    expect.eq(r[1], false, 'an old one may not');
    expect.eq(r[2], false, 'only a failure');
    expect.lte(r[3], 5 * 60_000, 'the window is short');
    expect.eq(r[4], false, 'a replacement warband needs fresh orders');
    expect.eq(r[5], false, 'no empty destination');
    expect.eq(r[6], false, 'no blind replacement of the present isle');
    expect.eq(r[7], false, 'no route without a home to ride back to');
  });
  await t.test('one sheaf is a sheaf', 'S3', async () => {
    const r = await L(`[lore.sheaves(1), lore.sheaves(2), lore.sheaves(1200), lore.speak('Raiders took 1 ore'), lore.speak('Raiders took 3 ore')]`);
    expect.eq(JSON.stringify(r), JSON.stringify(['1 sheaf', '2 sheaves', '1,200 sheaves', 'Raiders took 1 sheaf of wildroot', 'Raiders took 3 sheaves of wildroot']), 'sheaves');
  });
  await t.test('the tongue never doubles articles or capitals', 'S3', async () => {
    const out = await L(`['The Build Ore Extractor', 'a Explore', 'Build The Tank', 'a energy'].map((s) => lore.speak(s))`);
    for (const s of out) expect.ok(!/\b(the The|a The|a isle|a alpha)\b/.test(s), 'clean articles: ' + s);
  });
  const bell = (s) => page.eval(`(await import('/src/core/bells.ts')).setBellSeconds(${s})`);
  await t.test('bells read as time a person can feel', 'S2', async () => {
    await bell(6);
    const r = await L(`[0, 1, 5, 10, 60, 600, 900, 6000, 14400, 100000].map((n) => lore.bellsAsTime(n))`);
    await bell(1.6);
    expect.eq(JSON.stringify(r), JSON.stringify(['5 s', '5 s', '30 s', '1 min', '6 min', '60 min', '2 h', '10 h', '24 h', '7 days']), 'bells');
    const odd = r.filter((x) => /^1 (days|mins|hours)$/.test(x)); expect.eq(odd.length, 0, 'plural slips', odd);
  });
  await t.test('chant waits read as a person says them: rough times, the part of the day they end, never only an upper bound', 'S2', async () => {
    await m('/src/ui/chants.ts'); await bell(6);
    const r = await page.eval(`const c = window.__m['/src/ui/chants.ts']; const at = (d, hr) => new Date(2026, 9, d, hr), H = 600; return {
      rough: [0, 5, 60, 400, 700, 5600, 10600, 30000].map((n) => c.roughWait(n)),
      when: [c.whenAfter(3 * H, at(14, 15)), c.whenAfter(7 * H, at(14, 15)), c.whenAfter(11 * H, at(14, 15)), c.whenAfter(20 * H, at(14, 15)), c.whenAfter(2 * H, at(14, 2)), c.whenAfter(50 * H, at(14, 15))],
      ripe: [c.ripeWhen(300), c.ripeWhen(9 * H)], bits: c.quickBits() }`);
    await bell(1.6);
    const now = await page.eval(`const c = window.__m['/src/ui/chants.ts']; return { vault: c.chantTime(3600), wyrm: c.chantTime(160), worldroot: c.chantTime(5000) }`);
    expect.eq(JSON.stringify(r.rough), JSON.stringify(['~1 min', '~1 min', '~6 min', '~40 min', '~1 h', '~9 h', '~18 h', '~2 days']), 'rough waits', r.rough);
    expect.eq(JSON.stringify(r.when), JSON.stringify(['this evening', 'tonight', 'late tonight', 'tomorrow morning', 'before dawn', 'Friday evening']), 'when a wait ends', r.when);
    expect.eq(r.ripe[0], 'ripe in ~30 min', 'a short wait');
    expect.ok(/^ripe .+ \(~9 h\)$/.test(r.ripe[1]), 'a long wait says when, and about how long: ' + r.ripe[1]);
    expect.ok(r.bits >= 24 && r.bits <= 31, 'what a device finds in a minute, never past what the ledger opens', r.bits);
    const min = (s) => (/h$/.test(s) ? 60 : 1) * Number((s.match(/^~(\d+)/) || [])[1]);
    expect.ok(min(now.wyrm) <= 5 && min(now.vault) >= 30 && min(now.vault) <= 60 && min(now.worldroot) <= 90, 'at the ledger’s pace now, a Wyrm hatches in minutes and a Barrow Vault in under an hour', now);
  });
  await t.test('mana, alpha, breath and hearts format as the Grimoire says', 'S2', async () => {
    const r = await L(`[lore.fmtMana(75000), lore.fmtMana(2275000), lore.fmtAlpha(122000000n), lore.fmtAlpha(1500n), lore.fmtBreath(5), lore.fmtBreath(99), lore.fmtBreath(240), util.formatAlpha('999950000'), util.formatPower('999960'), util.formatPower('0')]`);
    expect.eq(JSON.stringify(r), JSON.stringify(['75', '2,275', '122', '0.002', '5', 'full', 'full', '1.0 kg', '1 kW', '0 W']), 'formats');
  });
  await t.test('event payloads name the objects they touch (routing of live events)', 'S1', async () => {
    const r = await L(`[empire.touchedIds('EventStruct', { structure: { id: '5-9', owner: '1-7', locationId: '9-7' } }), empire.touchedIds('EventGrid', { gridRecord: { attributeId: '0-1-7', value: '3' } }), empire.touchedIds('EventRaid', { eventRaidDetail: { planetId: '2-3', fleetId: '9-8' } }), empire.touchedIds('EventAttack', { eventAttackDetail: { attackerStructId: '5-1', eventAttackShotDetail: [{ targetStructId: '5-2', targetPlayerId: '1-2' }] } }), empire.touchedIds('EventProduction', { window: { day: '1' }, production: { playerId: '1-7', structId: '5-3' } }), empire.touchedIds('EventWork', { job: { objectId: '9-8', planetId: '2-3' } }), empire.touchedIds('EventFleetDepotShipOut', { eventFleetDepotShipOutDetail: { playerId: '1-7', structId: '5-4', stock: { depotId: '12-1' } } }), empire.touchedIds('Weird', null)]`);
    expect.eq(JSON.stringify(r), JSON.stringify([['5-9', '1-7', '9-7'], ['1-7'], ['2-3', '9-8'], ['5-1', '5-2', '1-2'], ['1-7', '5-3'], ['9-8', '2-3'], ['1-7', '5-4', '12-1'], []]), 'ids');
  });
  await t.test('units of a warden: fallen and abroad beasts are left off the isle, hallows keep their plots', 'S1', async () => {
    const r = await L(`
      const mk = (id, typeId, o) => ({ id, typeId, type: cat.typeOf(typeId), ambit: o.ambit || 'land', slot: o.slot || 0, built: o.built !== false, online: o.online !== false, destroyed: !!o.destroyed, hidden: false, locationId: 'x', locationType: 'x', health: 3, status: 7, materialized: true, locked: false, blockStartBuild: 0, blockStartOreMine: 0, blockStartOreRefine: 0, defenders: [], protectedStructIndex: 0, ore: 0 });
      const structs = new Map([['5-1', mk('5-1', 1, { ambit: 'air' })], ['5-2', mk('5-2', 10, {})], ['5-3', mk('5-3', 13, { destroyed: true })], ['5-4', mk('5-4', 14, { slot: 2 })], ['5-5', mk('5-5', 15, { ambit: 'water', slot: 1 })], ['5-6', mk('5-6', 7, { built: false })], ['5-7', mk('5-7', 9, { online: false })]]);
      const p = { structs, fleet: { status: 'onStation' } };
      const home = realm.unitsOf(p); const away = realm.unitsOf({ structs, fleet: { status: 'away' } });
      return { home, away, realmOfSpace: realm.realmOf({ ambit: 'space' }), realmOfOdd: realm.realmOf({ ambit: 'lava' }) }`);
    expect.eq(r.home.length, 6, 'home units (the fallen one off)');
    expect.ok(r.home.find((u) => u.id === '5-4').plot === 2 && r.home.find((u) => u.id === '5-5').plot === 5, 'hallow plots (water + 4)');
    expect.ok(r.home.find((u) => u.id === '5-6').building && r.home.find((u) => u.id === '5-7').offline, 'building and offline flags');
    expect.eq(r.away.length, 2, 'only hallows while the warband is abroad');
    expect.eq(r.realmOfSpace, 'starfall', 'space is Starfall'); expect.eq(r.realmOfOdd, 'wilds', 'an unknown ambit falls to the Wilds');
  });
  await t.test('verbs: what a beast may do in each state, and why a summoning is refused', 'S1', async () => {
    const r = await L(`
      const base = { id: '5-1', typeId: 6, type: cat.typeOf(6), built: true, online: true, hidden: false, destroyed: false, protectedStructIndex: 0 };
      const ids = (s) => actions.verbsFor({}, s).map((v) => v.id);
      const p = { online: true, fleet: { status: 'onStation', commandStruct: '5-0' }, structs: new Map([['5-0', { destroyed: false, online: true }]]), load: 100n, structsLoad: 100n, capacity: 10000000n, connectionCapacity: 0n };
      return { awake: ids(base), asleep: ids({ ...base, online: false }), veiled: ids({ ...base, hidden: true }), building: ids({ ...base, built: false }), fallen: ids({ ...base, destroyed: true }), guarding: ids({ ...base, protectedStructIndex: 4 }),
        ok: actions.buildBlock(p, cat.typeOf(14)), tooHungry: actions.buildBlock(p, cat.typeOf(22)), abroad: actions.buildBlock({ ...p, fleet: { status: 'away' } }), overdrawn: actions.buildBlock({ ...p, online: false }), noWyrm: actions.buildBlock({ ...p, structs: new Map() }) }`);
    expect.eq(JSON.stringify(r.awake), JSON.stringify(['off', 'stealth']), 'awake Shade Owl');
    expect.eq(JSON.stringify(r.asleep), JSON.stringify(['on', 'stealth']), 'asleep');
    expect.eq(JSON.stringify(r.veiled), JSON.stringify(['off', 'unstealth']), 'veiled');
    expect.eq(JSON.stringify(r.building), JSON.stringify(['cancel']), 'building'); expect.eq(r.fallen.length, 0, 'fallen'); expect.ok(r.guarding.includes('undefend'), 'guarding');
    expect.eq(r.ok, null, 'a Delver may be summoned');
    expect.includes(r.tooHungry, 'spare mana', 'the Worldroot is too hungry');
    for (const k of ['tooHungry', 'abroad', 'overdrawn', 'noWyrm']) { expect.ok(typeof r[k] === 'string' && r[k].length > 10, `${k} refused with a reason`); expect.ok(!/\b\d+-\d+\b/.test(r[k]), `${k} reason has no ledger id: ${r[k]}`); }
  });
  await t.test('a free circle honours each realm’s slots and queued summonings', 'S1', async () => {
    const r = await L(`const p = { playerId: '1-7', planet: { Planet: { land: ['5-1', '', '5-3'], landSlots: '3', water: ['', ''], waterSlots: '2', space: [], spaceSlots: '0', air: [], airSlots: '0' } }, fleet: { land: ['5-9', ''], landSlots: '2', space: ['', ''], spaceSlots: '2', air: [], airSlots: '0', water: [], waterSlots: '0' } }; return [realm.freeCircle(p, cat.typeOf(14)), realm.freeCircle(p, cat.typeOf(16)), realm.freeCircle(p, cat.typeOf(10)), realm.freeCircle(p, cat.typeOf(2)), realm.freeCircle({ ...p, planet: null }, cat.typeOf(14))]`);
    expect.eq(JSON.stringify(r), JSON.stringify([{ ambit: 'land', slot: 1 }, null, { ambit: 'land', slot: 1 }, { ambit: 'space', slot: 0 }, null]), 'circles');
  });
  if (ctx.net) await t.test('the shipped catalogue matches the public ledger’s struct types (numbers, not names)', 'S1', async () => {
    const r = await fetch('https://public.testnet.structs.network/structs/struct_type?pagination.limit=100', { signal: AbortSignal.timeout(20000) }).then((x) => x.json());
    const live = r.StructType || [];
    expect.eq(live.length, TYPES.length, 'type count');
    const skip = new Set(['type', 'class', 'classAbbreviation', 'defaultCosmeticModelNumber', 'defaultCosmeticName']);
    const diffs = [];
    for (const l of live) { const b = TYPES.find((x) => String(x.id) === String(l.id)); if (!b) { diffs.push(`type ${l.id} missing`); continue; } for (const k of Object.keys(l)) if (!skip.has(k) && String(l[k]) !== String(b[k])) diffs.push(`type ${l.id}.${k}: ledger ${l[k]} ≠ shipped ${b[k]}`); }
    expect.eq(diffs.length, 0, 'drift between the ledger and the shipped catalogue', diffs);
  });
  await page.close();
}
