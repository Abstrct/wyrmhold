/* Sky Atlas, Leyweave, Grimoire: the reading screens. Lists are complete and searchable, cards say
 * true things, wells are named for their covens, the Grimoire's roads all lead somewhere. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, ctl, stage, lookAtStage, visibleText, ALLOW, sleep } from '../lib/game.mjs';
import { readTx, fieldsOf, vaultAddress } from '../lib/ledger.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const sky = ctx.sky;
  const withIsle = [...sky.w.players.values()].filter((p) => p.Player.planetId).length;

  await t.test('the Atlas lists every warden with an isle, named (or "Warden <sigil>"), grouped by coven', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/atlas', { sworn: true, playerId: sky.me.pid });
    await awake(page);
    await page.waitFor(`document.querySelectorAll('[aria-label="Wardens"] .list .item').length >= ${withIsle}`, { what: 'the warden list', timeout: 25000 });
    await sleep(1500);
    const r = await page.eval(`({ items: [...document.querySelectorAll('[aria-label="Wardens"] .list .item')].map((b) => b.innerText.replace(/\\s+/g, ' ')), chips: [...document.querySelectorAll('[aria-label="Covens"] .chip')].map((c) => c.textContent.trim()), foot: document.querySelector('[aria-label="Wardens"] p.faint').textContent })`);
    expect.eq(r.items.length, withIsle, 'wardens listed');
    expect.ok(r.items.some((i) => /Grimwald/.test(i)) && r.items.some((i) => /Warden \d+-\d+|Warden/.test(i)), 'named and unnamed wardens', r.items.slice(0, 6));
    for (const cv of ['The First Hearth', 'The Gilded Mire', 'Lanternwatch']) expect.ok(r.chips.some((ch) => ch.includes(cv)), `coven chip ${cv}`, r.chips);
    expect.ok(!r.items.some((i) => /#\d|\b0-\d+\b/.test(i)), 'no raw coven or planet ids');
    await page.screenshot(c.evidencePath('atlas.png'));
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('searching narrows the list; choosing one shows the isle card with Raid this hold; your own says Your Hold', 'S1', async () => {
    await page.clickSel('#warden-search');
    await page.type('grim');
    await sleep(400);
    let items = await page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .list .item')].map((b) => b.innerText)`);
    expect.eq(items.length, 1, 'one match for "grim"', items);
    await page.eval(`document.querySelector('[aria-label="Wardens"] .list .item').click()`);
    await sleep(800);
    let card = await page.eval(`document.querySelector('[aria-label="Chosen isle"]') ? document.querySelector('[aria-label="Chosen isle"]').innerText : ''`);
    expect.includes(card, 'Grimwald', 'the card names them');
    expect.ok(/Raid this hold/.test(card), 'Raid this hold is offered');
    expect.ok(/wildroot/i.test(card), 'their plunderable wildroot is told', card);
    const st = await stage(page); expect.ok(st.finite, 'camera finite after choosing');
    await page.eval(`const s = document.getElementById('warden-search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.waitFor(`document.querySelectorAll('[aria-label="Wardens"] .list .item').length > 5`, { what: 'the full list again' });
    // your own isle is listed as "Your Hold", never by your name
    await page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .list .item')].find((b) => /Your Hold/.test(b.textContent)).click()`);
    await sleep(600);
    card = await page.eval(`document.querySelector('[aria-label="Chosen isle"]').innerText`);
    expect.includes(card, 'Your Hold', 'your own isle is yours');
    expect.ok(!/Raid this hold/.test(card), 'you cannot raid yourself');
  });
  await t.test('scouting: a chosen foe’s card tells their Elder Wyrm, what wins, and which of your beasts can reach it', 'S2', async () => {
    await page.eval(`const s = document.getElementById('warden-search'); s.value = 'grim'; s.dispatchEvent(new Event('input', { bubbles: true }));`);
    await sleep(400);
    await page.eval(`document.querySelector('[aria-label="Wardens"] .list .item').click()`);
    await page.waitFor(`/Their Elder Wyrm/.test(document.querySelector('[aria-label="Scouting"]') ? document.querySelector('[aria-label="Scouting"]').innerText : '')`, { what: 'the scouting block', timeout: 20000 });
    const scout = await page.eval(`document.querySelector('[aria-label="Scouting"]').innerText.replace(/\s+/g, ' ')`);
    expect.ok(/at home, in (Starfall|the Skies|the Wilds|the Deeps)/.test(scout), 'where their Wyrm stands', scout);
    expect.ok(/To win: fell their/.test(scout), 'what wins', scout);
    expect.ok(/can reach their Wyrm|can soar there|can reach their Wyrm in/.test(scout), 'which of your beasts can reach it', scout);
    await page.eval(`const s = document.getElementById('warden-search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true }));`);
    await sleep(300);
  });
  await t.test('the "unbrewed wildroot" filter keeps only wardens with stores, and the sky glows for them', 'S2', async () => {
    await page.clickSel('[data-tut=rich]');
    await page.waitFor(`document.querySelector('[data-tut=rich]').getAttribute('aria-pressed') === 'true'`, { what: 'the filter on' });
    const items = await page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .list .item')].map((b) => b.innerText)`);
    // your own isle is never a raid: it is left out of the filter
    const rich = [...sky.w.players.values()].filter((p) => p.Player.planetId && Number(p.gridAttributes.ore) > 0 && p.Player.id !== sky.me.pid).length;
    expect.eq(items.length, rich, 'wardens with unbrewed wildroot', items);
    await page.clickSel('[data-tut=rich]');
    await page.waitFor(`document.querySelector('[data-tut=rich]').getAttribute('aria-pressed') === 'false'`, { what: 'the filter off' });
  });
  await t.test('a coven chip narrows to that coven; wardens who slept long are marked', 'S2', async () => {
    await page.clickSel('[aria-label="Covens"] .chip', { text: 'Lanternwatch' });
    await sleep(500);
    const items = await page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .list .item')].map((b) => b.innerText)`);
    const inWatch = [...sky.w.players.values()].filter((p) => p.Player.planetId && p.Player.guildId === sky.guilds.watch.id).length;
    expect.eq(items.length, inWatch, 'Lanternwatch wardens', items);
    expect.ok(!items.some((i) => /\b\d+-\d+\b/.test(i)) || items.every((i) => !/^\d/.test(i)), 'no bare ids');
  });

  await t.test('the Leyweave names every coven’s wellspring with fuel and flow, your shrine, and your tithe', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/leyweave', { sworn: true, playerId: sky.me.pid });
    // the tithe is matched by address: the soulstone's own, which only the browser knows
    const addr = await page.eval(`(await import('/src/wallet/wallet.ts')).wallet.active.address`);
    for (const i of sky.w.infusions) if (i.playerId === sky.me.pid) i.address = addr;
    await page.eval(`location.hash = '#/hold'`); await sleep(300); await page.eval(`location.hash = '#/leyweave'`);
    await awake(page);
    await page.waitFor(`document.querySelectorAll('.grid-cards .card-btn, .grid-cards > *').length >= 3`, { what: 'the wells', timeout: 25000 });
    await sleep(1200);
    const text = await visibleText(page);
    for (const cv of ['The First Hearth', 'The Gilded Mire', 'Lanternwatch']) expect.includes(text, cv, 'well of ' + cv);
    expect.ok(/Tithe/.test(text), 'Tithe is offered');
    expect.ok(/Unbind/.test(text), 'your tithe can be unbound');
    expect.ok(/mana/i.test(text) && /alpha/i.test(text), 'mana and alpha are the words');
    expect.ok(!/\b(reactor|substation|infusion|kW|W\b)/.test(text), 'no engine words', text.match(/\b(reactor|substation|infusion|kW)\b/g));
    expect.ok(!/\b[0-9]-\d+\b/.test(text.replace(/\d+-\d+ (?:spare|of)/g, '')), 'no ledger ids', text.match(/\b\d-\d+\b/g));
    await page.screenshot(c.evidencePath('leyweave.png'));
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('the Tithe dialog opens, previews, and refuses nonsense amounts without a rite', 'S1', async () => {
    const before = ctx.ledger.broadcasts || 0;
    await page.clickSel('button[aria-label^="Tithe to"]');
    await page.waitFor(`document.querySelector('.veil [role=dialog]')`, { what: 'the Tithe dialog' });
    const d = await page.eval(`document.querySelector('.veil [role=dialog]').innerText`);
    expect.ok(/Tithe to/.test(d), 'titled', d.slice(0, 100));
    const input = await page.eval(`!!document.querySelector('.veil input')`);
    expect.ok(input, 'an amount field');
    await page.eval(`const i = document.querySelector('.veil input'); i.value = '-5'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
    const go = await page.eval(`[...document.querySelectorAll('.veil .btn.gold')].map((b) => b.textContent)`);
    expect.ok(go.length, 'a confirm button', go);
    await page.clickSel('.veil .btn.gold');
    await sleep(800);
    expect.eq(ctx.ledger.broadcasts || 0, before, 'no rite for a negative tithe');
    await page.key('Escape'); await sleep(200);
    await page.eval(`document.querySelectorAll('.veil').forEach((v) => v.remove())`);
  });

  /* Ledger v0.22.0 keeps a warden's alpha in a vault of its own and tithes from it; the soulstone's
   * address keeps only what stayed there. These read what was actually sealed. */
  const pid = sky.me.pid, me = sky.w.players.get(pid), vault = vaultAddress(pid);
  const hearthWell = sky.w.reactors.get(sky.guilds.hearth.reactorId).Reactor;
  const empireSays = (expr) => `(async () => { const p = (await import('/src/game/empire.ts')).empire.commander; return !!p && (${expr}); })()`;
  /** Run `act` and return the first tx broadcast while it runs, read. */
  async function sealed(act) {
    const L = ctx.ledger, sent = [], was = L.onBroadcast;
    L.onBroadcast = (hash, raw) => { sent.push(raw); if (was) was(hash, raw); };
    try {
      await act();
      const t0 = Date.now(); while (!sent.length && Date.now() - t0 < 40000) await sleep(250);
      expect.ok(sent.length, 'a rite was broadcast');
      return readTx(sent[0]);
    } finally { L.onBroadcast = was; }
  }
  const types = (tx) => tx.msgs.map((m) => m.type.replace('/structs.structs.', ''));

  await t.test('a tithe the vault cannot cover collects only the shortfall from the soulstone’s own alpha, in the same rite, with a lifetime', 'S0', async () => {
    const addr = await page.eval(`(await import('/src/wallet/wallet.ts')).wallet.active.address`);
    const had = me.playerInventory.rocks.amount;
    me.playerInventory.rocks.amount = '1000000';
    ctx.ledger.spendable.set(addr, '5000000');
    try {
      await page.eval(`(await import('/src/game/empire.ts')).empire.refresh(${JSON.stringify(pid)})`);
      await page.waitFor(empireSays(`p.inVault === 1000000n && p.retained === 5000000n && p.alpha === 6000000n`), { what: 'the warden read with 1 α in the vault and 5 α at the soulstone', timeout: 20000 });
      const tx = await sealed(async () => {
        await page.clickSel('button[aria-label="Tithe to The First Hearth"]');
        await page.waitFor(`document.querySelector('.veil #tithe-amt')`, { what: 'the Tithe dialog' });
        const d = await page.eval(`document.querySelector('.veil [role=dialog]').innerText`);
        expect.includes(d, 'You hold 6', 'the dialog counts both purses');
        await page.eval(`const i = document.querySelector('.veil #tithe-amt'); i.value = '3'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
        await page.clickSel('.veil .btn.gold');
      });
      expect.same(types(tx), ['MsgPlayerSend', 'MsgReactorInfuse'], 'the collection and the tithe, one rite');
      const send = fieldsOf(tx.msgs[0].value), inf = fieldsOf(tx.msgs[1].value);
      expect.same([send[2], send[3], send[4]], [addr, vault, '2000000ualpha'], 'only the 2 α shortfall moves, from the soulstone into the vault');
      expect.same([inf[5], inf[2] ?? '', inf[3], inf[4]], [pid, '', hearthWell.validator, '3000000ualpha'], 'the tithe names the warden as owner (their vault), no delegator');
      const life = tx.timeoutHeight - sky.w.height;
      expect.ok(life > 50 && life <= 61, 'it can land only in the next 60 bells', `timeout ${tx.timeoutHeight} at height ${sky.w.height}`);
    } finally {
      me.playerInventory.rocks.amount = had;
      ctx.ledger.spendable.delete(addr);
      await page.eval(`document.querySelectorAll('.veil').forEach((v) => v.remove())`);
    }
  });

  await t.test('unbinding takes from the vault’s tithe first, then the one at the soulstone’s address, in one rite', 'S0', async () => {
    const addr = await page.eval(`(await import('/src/wallet/wallet.ts')).wallet.active.address`);
    const val = hearthWell.validator;
    // the old tithe (made from the soulstone before the vaults came) and a new one at the vault
    const extra = { destinationType: 'reactor', destinationId: hearthWell.id, fuel: '1000000', power: '1000000', commission: '0.1', playerId: pid, ownerId: pid, address: vault, ratio: '1', defusing: '0' };
    sky.w.infusions.push(extra);
    ctx.ledger.delegations.push({ validator: val, address: vault, amount: 1000000 }, { validator: val, address: addr, amount: 2000000 });
    try {
      await page.eval(`location.hash = '#/hold'`); await sleep(300); await page.eval(`location.hash = '#/leyweave'`);
      await awake(page);
      await page.waitFor(`/Your tithe: 3\\b/.test(document.body.innerText)`, { what: 'both tithes at the hearth, summed', timeout: 25000 });
      const tx = await sealed(async () => {
        await page.clickSel('button[aria-label="Unbind your tithe from The First Hearth"]');
        await page.waitFor(`document.querySelector('.veil #tithe-amt')`, { what: 'the Unbind dialog' });
        await page.eval(`const i = document.querySelector('.veil #tithe-amt'); i.value = '2.5'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
        await page.clickSel('.veil .btn.ember');
        await page.waitFor(`document.querySelector('.veil [aria-label="Unbind this tithe?"]')`, { what: 'the unbind confirmation' });
        await page.clickSel('.veil [aria-label="Unbind this tithe?"] .btn.ember');
      });
      expect.same(types(tx), ['MsgReactorDefuse', 'MsgReactorDefuse'], 'two legs, one rite');
      const a = fieldsOf(tx.msgs[0].value), b = fieldsOf(tx.msgs[1].value);
      expect.same([a[5], a[2] ?? '', a[4]], [pid, '', '1000000ualpha'], 'all of the vault’s tithe first, chosen by owner');
      expect.same([b[2], b[5] ?? '', b[4]], [addr, '', '1500000ualpha'], 'then the rest from the soulstone’s own tithe, by its address');
    } finally {
      sky.w.infusions.splice(sky.w.infusions.indexOf(extra), 1);
      ctx.ledger.delegations.length = 0;
      await page.eval(`document.querySelectorAll('.veil').forEach((v) => v.remove())`);
    }
  });

  await t.test('spends are built from the ledger at sealing: alpha to a warden goes vault to vault, a spend beyond both purses is refused unsent', 'S1', async () => {
    const addr = await page.eval(`(await import('/src/wallet/wallet.ts')).wallet.active.address`);
    const other = [...sky.w.players.keys()].find((x) => x !== pid);
    const had = me.playerInventory.rocks.amount;
    me.playerInventory.rocks.amount = '4000000';
    try {
      const r = await page.eval(`(async () => {
        const { prepare } = await import('/src/chain/hoard.ts');
        const brief = (ms) => ms.map((m) => [m.typeUrl.replace('/structs.structs.', ''), m.value]);
        const out = {};
        out.toWarden = brief(await prepare(${JSON.stringify(pid)}, ${JSON.stringify(addr)}, { kind: 'send', to: ${JSON.stringify(other)}, amount: '2000000' }));
        out.toAddress = brief(await prepare(${JSON.stringify(pid)}, ${JSON.stringify(addr)}, { kind: 'send', to: 'structs1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq', amount: '2000000' }));
        out.feed = brief(await prepare(${JSON.stringify(pid)}, ${JSON.stringify(addr)}, { kind: 'feed', structId: '5-1', amount: '1000000' }));
        try { await prepare(${JSON.stringify(pid)}, ${JSON.stringify(addr)}, { kind: 'tithe', validator: ${JSON.stringify(hearthWell.validator)}, amount: '9000000' }); out.refused = null; } catch (e) { out.refused = e.message; }
        return out;
      })()`);
      expect.same(r.toWarden.map((m) => m[0]), ['MsgVaultSend'], 'one vault send', r.toWarden);
      expect.same([r.toWarden[0][1].ownerId, r.toWarden[0][1].recipientOwnerId, r.toWarden[0][1].amount[0].amount], [pid, other, '2000000'], 'from the warden’s vault to theirs');
      expect.same([r.toAddress[0][0], r.toAddress[0][1].from_address], ['MsgPlayerSend', vault], 'to an address: from the vault', r.toAddress);
      expect.same(r.feed.map((m) => m[0]), ['MsgStructGeneratorInfuse'], 'feeding within the vault needs no collection', r.feed);
      expect.ok(/Not enough alpha/.test(r.refused || ''), 'beyond both purses: refused before anything is sealed', r.refused);
    } finally { me.playerInventory.rocks.amount = had; }
  });

  await t.test('spare mana counts only the power the ledger will use: a stored figure it does not back is not spare', 'S1', async () => {
    const g = me.gridAttributes, cap = BigInt(g.capacity), share = BigInt(sky.w.substations.get(me.Player.substationId)?.gridAttributes?.connectionCapacity || '0');
    const load = BigInt(g.load) + BigInt(g.structsLoad);
    // leave the hold 1 short of what its beasts drink
    ctx.ledger.unbacked.set(pid, String(cap + share - load + 1n));
    try {
      await page.eval(`(await import('/src/game/empire.ts')).empire.refresh(${JSON.stringify(pid)})`);
      await page.waitFor(empireSays(`!p.online && p.unbacked > 0n`), { what: 'the warden read as short of usable power', timeout: 20000 });
      await page.eval(`location.hash = '#/hold'`); await sleep(300); await page.eval(`location.hash = '#/leyweave'`);
      await page.waitFor(`/short/.test(document.querySelector('.ley-main').innerText)`, { what: 'the Leyweave saying the hold is short', timeout: 20000 });
    } finally {
      ctx.ledger.unbacked.delete(pid);
      await page.eval(`(await import('/src/game/empire.ts')).empire.refresh(${JSON.stringify(pid)})`);
      await page.waitFor(empireSays(`p.online && !p.unbacked`), { what: 'the warden whole again', timeout: 20000 });
    }
  });

  await t.test('a chant keeps its ledger anchor but its bar follows a retuned catalogue', 'S1', async () => {
    const st = sky.w.structTypes.find((x) => String(x.id) === '7');
    const was = st.buildDifficulty;
    const chant = `(async () => { const { pow } = await import('/src/pow/pow.ts'); const kind = (await import('/src/data/catalogue.ts')).typeOf(7).type; const t = [...pow.tasks.values()].find((x) => x.kind === 'build' && x.label.includes(kind)); return t && { id: t.id, range: t.range, blockStart: t.blockStart }; })()`;
    try {
      const before = await page.waitFor(chant, { what: 'the summoning chant of the beast being drawn', timeout: 20000 });
      st.buildDifficulty = String(Number(was) * 2);
      await page.eval(`(async () => { const n = await (await import('/src/data/catalogue.ts')).refreshCatalogue(); if (n) (await import('/src/pow/pow.ts')).pow.discover(); return n; })()`);
      const after = await page.eval(chant);
      expect.eq(after.id, before.id, 'the same chant (its anchor is the ledger’s, never restarted)');
      expect.eq(after.blockStart, before.blockStart, 'the same anchor');
      expect.eq(after.range, Number(was) * 2, 'its bar follows the ledger’s new difficulty');
    } finally {
      st.buildDifficulty = was;
      await page.eval(`(async () => { if (await (await import('/src/data/catalogue.ts')).refreshCatalogue()) (await import('/src/pow/pow.ts')).pow.discover(); return true; })()`);
    }
  });

  await t.test('the Grimoire has its sections, a jump nav that lands, the beast table with 22 rows, and no engine words', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/grimoire');
    await sleep(1500);
    // every jump lands its section's heading near the top of the page
    const jumps = await page.eval(`[...document.querySelectorAll('.codex-jumps button, .codex-jumps a')].map((b) => b.textContent.trim())`);
    expect.gte(jumps.length, 4, 'jumps in the Grimoire', jumps);
    const missed = [];
    for (const j of jumps) {
      await page.eval(`[...document.querySelectorAll('.codex-jumps button, .codex-jumps a')].find((b) => b.textContent.trim() === ${JSON.stringify(j)}).click()`);
      await sleep(900);
      // the heading reaches the top, or, for the last sections, the page has run out of room and the heading is in view
      const at = await page.eval(`(() => { const h = [...document.querySelectorAll('section h2')].find((x) => x.textContent.trim() === ${JSON.stringify(j)}); if (!h) return null; const sc = h.closest('.scrolls') || document.scrollingElement; const end = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4; return { top: Math.round(h.getBoundingClientRect().top), end, h: innerHeight }; })()`);
      if (!at || at.top < -10 || (at.top > 260 && !(at.end && at.top < at.h - 40))) missed.push(`${j}: heading at ${at && at.top}`);
    }
    expect.eq(missed.length, 0, 'jumps that do not land on their section', missed);
    const r = await page.eval(`({ jumps: [], sections: [...document.querySelectorAll('section h2')].map((h) => h.textContent), rows: document.querySelectorAll('table').length ? [...document.querySelectorAll('table')].map((t) => t.querySelectorAll('tbody tr').length) : [], text: document.body.innerText })`);
    expect.gte(r.sections.length, 5, 'sections', r.sections);
    for (const [label, href, found] of r.jumps) expect.ok(found, `jump "${label}" (${href}) lands on a section`);
    expect.ok(r.rows.includes(22), 'the beast table has 22 rows', r.rows);
    const bad = r.text.match(/\b(struct|planet|fleet|guild|wallet|energy|reactor|substation|player|testnet|blockchain|proof of work|hash)\b/gi);
    expect.ok(!bad, 'engine words in the Grimoire', bad);
    await page.screenshot(c.evidencePath('grimoire.png'));
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('the Gate: title, the three moves, the oath call, and the wardens abroad ticker', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/');
    await awake(page);
    await page.waitFor(`document.querySelectorAll('.marquee a').length > 0`, { what: 'the ticker', timeout: 20000 });
    const r = await page.eval(`({ h1: document.querySelector('h1').textContent, moves: [...document.querySelectorAll('.how li b')].map((b) => b.textContent), enter: document.querySelector('[data-tut=begin]').textContent, ticker: document.querySelectorAll('.marquee a').length, count: document.querySelector('.gate-foot .mono').textContent })`);
    expect.eq(r.h1, 'Wyrmhodl', 'title');
    expect.eq(JSON.stringify(r.moves), JSON.stringify(['Raise', 'Brew', 'Raid']), 'three moves');
    expect.includes(r.enter, 'Swear the oath', 'the stranger’s call');
    expect.gte(r.ticker, withIsle, 'wardens in the ticker');
    expect.includes(r.count, String(withIsle), 'the count');
    await page.screenshot(c.evidencePath('gate.png'));
    const seen = await lookAtStage(page); expect.ok(seen.mean > 12, 'sky lit');
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await page.close();
}
