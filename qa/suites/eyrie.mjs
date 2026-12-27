/* Coven exchange. Sign only with an isolated browser's throwaway soulstone
 * on the matching local fixture. A known keeper vector skips the long wait. */
import { expect } from '../lib/report.mjs';
import { openGame, swear, sleep, ALLOW } from '../lib/game.mjs';
import { exchange, vector } from '../eyrie-fixture.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const mock = exchange(ctx.ledger), { state } = mock;
  const query = sel => 'document.querySelector(' + JSON.stringify(sel) + ')';
  const wait = sel => page.waitFor('!!' + query(sel), { timeout: 8000 });
  const see = async text => {
    try { await page.waitFor('document.body.innerText.includes(' + JSON.stringify(text) + ')', { timeout: 10000 }); }
    catch { throw Error('Missing ' + text + ' in ' + await page.eval("document.body.innerText.slice(-800)") + JSON.stringify(page.errors(ALLOW).slice(-2))); }
  };
  const click = async sel => {
    await wait(sel);
    if(page.touchInput)await page.clickSel(sel);
    else await page.eval(query(sel) + '.click()');
  };
  const card = id => click('[data-key="ey-' + id + '"]');
  const close = async () => { if (await page.eval('!!' + query('.ey-close'))) await click('.ey-close'); };
  const begin = async (mode = 'buy', id = 5) => {
    await close();
    await click('[data-side="' + mode + '"]');
    await card(id);
  };
  const review = async (...args) => { await begin(...args); await click('.ey-review'); };
  try {
    await openGame(page, ctx.app.url, '#/eyrie/0-1', { viewport: { width: 1350, height: 900 } });
    const endpoint = await page.eval("(await import('/src/chain/lcd.ts')).LCD_URL");
    expect.eq(endpoint, ctx.ledger.lcdUrl, 'the Eyrie is on the local ledger');
    await see('3 available');
    await t.test('a guest can browse and filter but cannot trade', 'S0', async () => {
      expect.eq(await page.eval("document.querySelectorAll('.ey-card').length"), 12, 'all 12 kinds');
      await click('.ey-filters button:nth-child(3)');
      expect.eq(await page.eval("document.querySelectorAll('.ey-card').length"), 3, 'three beasts of the Skies');
      await card(5);
      await see('Swear the Oath');
      expect.ok(!await page.eval("document.querySelector('.ey-review')"), 'no review for guests');
      await close();
      await click('.ey-filters button');
    });
    await swear(page, mock.player);
    await see('5.5005 marks');
    await t.test('only a current oath from a living, safe Hold can trade', 'S0', async () => {
      const gates = await page.eval(`
        const { markets, places, tradeBlock, current } = await import('/src/game/eyrie.ts');
        const p = (await import('/src/game/empire.ts')).empire.commander, e = (await markets())[0];
        const l = e.offers.find(x => x.typeId === 5), place = places(p,5,'buy')[0];
        const block = patch => tradeBlock({...p, ...patch},e,l,'buy',place,5500500n);
        const q = { time: 100, height: 100 };
        return [!block({}), !!block({restored:true}), !!block({fleet:{...p.fleet,status:'away'}}),
          !!block({fleet:{...p.fleet,commandStruct:''}}), !!block({capacity:0n,connectionCapacity:0n}),
          !!block({planet:{ Planet:{...p.planet.Planet,locationListCount:'1'} }}),
          !!block({fleet:{...p.fleet,air:['x','x','x','x']}}), current(q,101,101),
          !current(q,112,101), !current(q,101,45100), !current({...q, work:{expires:102}},101,101)];
      `);
      expect.ok(gates.every(Boolean), 'ready, cached, away, asleep, overdrawn, raided, full, quote and expiry gates', gates);
    });
    await t.test('prices, damaged beasts and unavailable offers are honest', 'S0', async () => {
      await begin('sell', 5);
      await see('Restore every heart');
      expect.ok(await page.eval("document.querySelector('.ey-review').disabled"), 'damaged beast is blocked');
      await begin('sell', 8);
      await see('Only a fully bound');
      await begin('buy', 6);
      await see('None in the roost');
      await begin('buy', 9);
      await see('9,007,199,254.740993 marks');
      await close();
      await page.eval("const select=document.querySelector('.ey-tools select'); select.value='0-2'; select.dispatchEvent(new Event('change'));");
      await see('Trade sleeps');
      await see('5.5005 marks');
      await card(5);
      await wait('.ey-review');
      await see('four times the usual draw');
      await see('Another arrival would leave the roost short');
      expect.ok(await page.eval("document.querySelector('.ey-review')?.disabled"), 'power shortage blocks an offer');
      await close();
      await page.eval("const select=document.querySelector('.ey-tools select'); select.value='0-1'; select.dispatchEvent(new Event('change'));");
      await see('5.5005 marks');
    });
    await t.test('browse and review at desktop, portrait and landscape sizes', 'S1', async c => {
      for (const [width, height] of [[1350, 900], [390, 844], [844, 390], [320, 560]]) {
        await page.setViewport(width, height, { mobile: width < 900 });
        if (!page.geometryOnly) await sleep(350);
        await page.screenshot(c.evidencePath('eyrie-' + width + '.png'));
        expect.lte(await page.eval("document.querySelector('.coven-hall').scrollWidth - document.querySelector('.coven-hall').clientWidth"), 1, 'no horizontal page overflow ' + width);
        await review();
        await wait('.ey-confirm');
        if (!page.geometryOnly) await sleep(400);
        await page.screenshot(c.evidencePath('purchase-' + width + '.png'));
        expect.lte(await page.eval("document.querySelector('.ey-ticket').scrollWidth - document.querySelector('.ey-ticket').clientWidth"), 1, 'no clipped dialog ' + width);
        await page.eval("document.querySelector('.ey-confirm').scrollIntoView({block:'nearest'})");
        const hit = await page.eval("const x=document.querySelector('.ey-confirm'), r=x.getBoundingClientRect(); return document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)===x");
        expect.ok(hit, 'confirmation reachable at ' + width);
        await close();
      }
      expect.eq(state.sent.length, 0, 'browsing never signs');
    });
    await t.test('no signing with old quotes, wrong coin, blocked ship, missing permissions or changed price', 'S0', async () => {
      for (const [key, change, text] of [
        ['stale', true, 'reading is old'], ['wrongDenom', true, 'price changed'],
        ['blocked', 'fleet depot: planet_unavailable', 'free from raiders'], ['permissions', '1', 'needs permission'],
        ['badWork', true, 'another beast or sky'],
      ]) {
        const old = state[key];
        try {
          state[key] = change;
          await review(...(key === 'badWork' ? ['sell', 9] : []));
          await see(text);
          expect.ok(!await page.eval("!!document.querySelector('.ey-confirm')"), 'no confirmation for ' + key);
        } finally { state[key] = old; }
      }
      await review();
      await wait('.ey-confirm');
      state.price = '2700100';
      try {
        await click('.ey-confirm');
        await see('exchange was not confirmed');
        expect.eq(state.sent.length, 0, 'no send when the price changed after review');
      } finally { state.price = '2600100'; }
      await close();
      await click('.ey-refresh');
      await see('2.6001 marks');
      await see('5.5005 marks');
    });
    await t.test('cancelling a real worker leaves the beast and vault alone', 'S0', async () => {
      await review('sell', 9);
      await click('.ey-confirm');
      await see('Singing the parting chant');
      await sleep(400);
      await close();
      expect.eq(state.sent.length, 0, 'cancel never signs');
    });
    await t.test('one fixed sale proof, a second review, then one signed sale', 'S0', async c => {
      await page.setViewport(390, 844, { mobile: true });
      await page.eval(`const Real = window.Worker; window.Worker = class {
        constructor(url, options) { if (!String(url).includes('hash.worker')) return new Real(url, options); }
        terminate(){}
        postMessage(m) { if(m.challenge === '${vector.challenge}') setTimeout(() => this.onmessage({ data: { type:'found', taskId:m.taskId, nonce:'${vector.nonce}' } }), 25); }
      };`);
      await review('sell', 9);
      await click('.ey-confirm');
      await see('Confirm sale');
      expect.eq(state.sent.length, 0, 'the completed chant is not consent');
      if (!page.geometryOnly) await sleep(400);
      await page.screenshot(c.evidencePath('sale.png'));
      await click('.ey-confirm');
      await see('A parting gift');
      const sale = state.sent.at(-1), f = sale.f;
      expect.eq(sale.type, '/structs.structs.MsgFleetDepotSell', 'sell message');
      expect.same([f[2], f[3], f[4], f[5], f[6], f[7], f[8]], ['12-1', '5-123', 'uguild.0-1', 1100000, 100, vector.proof, vector.nonce], 'all sale terms');
      expect.eq(state.quotes.at(-1).typeId, '9', 'sale quote included the type');
      await close();
    });
    await t.test('buy confirms the exact cap, delivery realm and chosen perch once', 'S0', async () => {
      await page.setViewport(844, 390, { mobile: true });
      await see('5.5005 marks');
      await begin();
      await page.eval("const s=document.querySelector('.ey-ticket select'); s.selectedIndex=1; s.dispatchEvent(new Event('change'));");
      await click('.ey-review');
      await see('Confirm purchase');
      await click('.ey-confirm');
      await see('A new bond');
      const buy = state.sent.at(-1), f = buy.f;
      expect.eq(buy.type, '/structs.structs.MsgFleetDepotBuy', 'buy message');
      expect.same([f[2], f[3], f[4], f[5], f[6], f[7], f[8], f[10]], ['12-1', 5, 'uguild.0-1', 2600100, 'fleet', 3, 2, 1], 'all purchase terms');
      expect.eq(state.sent.length, 2, 'one sale and one buy');
      await close();
      expect.noErrors(page.errors(ALLOW), 'Eyrie console');
    });
    await t.test('malformed exchange data offers only the Bestiary', 'S0', async () => {
      state.malformed = true;
      await wait('.ey-refresh:not([disabled])');
      await click('.ey-refresh');
      await see('incomplete record');
      expect.ok(!await page.eval("!!document.querySelector('.ey-review')"), 'no trading on a broken ledger');
    });
  } finally { await page.close(); mock.stop(); }
}
