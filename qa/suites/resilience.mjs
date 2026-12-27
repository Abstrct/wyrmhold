/* Resilience: the ledger goes quiet, slow, or wrong; the live feed drops; data arrives that the
 * client never expected. The warden must always be told plainly, offered a way on, and never crash. */
import { expect } from '../lib/report.mjs';
import { openGame, freshOrigin, awake, go, stage, visibleText, ALLOW, sleep } from '../lib/game.mjs';
import { readTx } from '../lib/ledger.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const L = ctx.ledger;
  const reset = () => { L.faults = { down: false, latencyMs: 0, failPaths: [], failStatus: 503, wsDown: false }; L.paused = false; };

  await t.test('ledger down from the start: the Hold says it is not answering and offers "Try again"; the Atlas and Leyweave say so too', 'S1', async (c) => {
    L.faults.down = true;
    await openGame(page, ctx.app.url, '#/hold', { sworn: false, waitBoot: true });
    // a sworn warden whose ledger is silent: seed the soulstone with the vault only (no resolve)
    await page.eval(`const { wallet } = await import('/src/wallet/wallet.ts'); if (wallet.state === 'empty') await wallet.createInstant(); wallet.setAccount(0, { playerId: ${JSON.stringify(ctx.sky.me.pid)} }); return true`);
    await sleep(1000);
    let text = await visibleText(page);
    expect.ok(/Reading your hold|not answering/.test(text), 'the Hold explains the wait', text.slice(0, 300));
    await page.waitFor(`/not answering/.test(document.body.innerText)`, { what: 'the honest "not answering" after the patience runs out', timeout: 20000 });
    text = await visibleText(page);
    expect.includes(text, 'Try again', 'a way to ask again');
    await page.screenshot(c.evidencePath('hold-ledger-down.png'));
    await page.eval("localStorage.setItem('wyrmhold.world.atlas','1')");
    await go(page, '#/atlas'); await sleep(2500);
    text = await visibleText(page);
    expect.ok(/quiet|not answering|could not|again/i.test(text), 'the Atlas says the ledger is quiet', text.slice(0, 400));
    expect.includes(text,'Try again','a remembered panorama leaves retry in sight');
    expect.ok(await page.eval(`!document.querySelector('.world-btn').offsetWidth &&
      getComputedStyle(document.querySelector('.stage'),'::after').display==='none' &&
      localStorage.getItem('wyrmhold.world.atlas')==='1'`),'camera waits for a sky and the preference survives');
    await page.screenshot(c.evidencePath('atlas-offline.png'));
    await page.eval("localStorage.removeItem('wyrmhold.world.atlas')");
    await go(page, '#/leyweave'); await sleep(2500);
    text = await visibleText(page);
    expect.ok(/quiet|not answering|could not|again|Reading/i.test(text), 'the Leyweave says so too', text.slice(0, 400));
    // Firefox words a dropped connection as a blocked cross-origin read ("CORS request did not succeed")
    expect.noErrors(page.errors([...ALLOW, /Failed to fetch|ERR_CONNECTION|net::|CORS request did not succeed|NetworkError when attempting to fetch/]), 'console (network failures are expected, exceptions are not)');
    const st = await stage(page); expect.ok(!st || st.finite, 'camera finite');
  });
  await t.test('…and when the ledger returns, the screens recover on their own', 'S1', async () => {
    reset();
    await go(page, '#/hold');
    await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the hold to be read once the ledger answers', timeout: 40000 });
    await go(page, '#/atlas');
    await page.waitFor(`document.querySelectorAll('[aria-label="Wardens"] .list .item').length > 5`, { what: 'the atlas to recover', timeout: 40000 });
  });
  await t.test('a missing rival reading can be retried from each view without issuing an order', 'S1', async c => {
    const id=ctx.sky.foe.pid, count=L.broadcasts;
    try {
      for (const route of ['atlas','hold','skirmish']) {
        L.faults.failPaths=[new RegExp('/player/'+id+'$')];
        await openGame(page,ctx.app.url,'#/'+route+'/'+id,{sworn:true,playerId:ctx.sky.me.pid});
        await page.waitFor(`[...document.querySelectorAll('button')].some(b => b.offsetWidth && b.innerText.includes('Scry again'))`,
          {what:'a fresh reading from '+route,timeout:25000});
        await awake(page);
        const button = "[...document.querySelectorAll('button')].find(b => b.offsetWidth && b.innerText.includes('Scry again'))";
        await page.eval(button+".scrollIntoView({block:'center'})");
        await sleep(200);
        await page.screenshot(c.evidencePath('unanswered-'+route+'.png'));
        L.faults.failPaths=[];
        await page.clickSel('button',{text:'Scry again'});
        await page.waitFor(`(await import('/src/game/empire.ts')).empire.players.has('${id}') && !(${button})`,
          {what:'the rival reappears on '+route,timeout:25000});
        expect.eq(L.broadcasts,count,'only reading from '+route);
      }
    } finally { reset(); }
  });
  await t.test('a slow ledger (3 s per answer): one sky, one roster, no duplicate scenes', 'S1', async () => {
    L.faults.latencyMs = 3000;
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page);
    await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster', timeout: 60000 });
    await sleep(4000);
    const r = await page.eval(`({ canvases: document.querySelectorAll('#app canvas').length, rosters: document.querySelectorAll('.roster-panel').length, tagBoxes: document.querySelectorAll('.unit-tags').length })`);
    expect.eq(r.canvases, 1, 'one canvas'); expect.eq(r.rosters, 1, 'one roster'); expect.lte(r.tagBoxes, 1, 'one tag box');
    reset();
  });
  await t.test('the ledger answers 503 for structs: the hold still reads what it can and throws nothing', 'S1', async () => {
    L.faults.failPaths = [/\/structs\/struct\//];
    await openGame(page, ctx.app.url, '#/hold', { sworn: false });
    await page.eval(`const { wallet } = await import('/src/wallet/wallet.ts'); if (wallet.state === 'empty') await wallet.createInstant(); await wallet.resolvePlayers(); return true`);
    await sleep(6000);
    expect.noErrors(page.errors([...ALLOW, /503|stumbled/]), 'no uncaught exceptions');
    const st = await stage(page); expect.ok(!st || st.finite, 'camera finite');
    reset();
  });
  await t.test('Seek Isle keeps a spent Hold safe through partial reads and changes under the warning', 'S0', async c => {
    const { w, spent } = ctx.sky;
    const oldAccount = w.anyAddressPlayer, oldBroadcast = L.onBroadcast;
    const id = spent.pid, isle = w.planets.get(spent.planetId).Planet;
    const hallow = spent.hallows[1].Struct;
    const slots = isle[hallow.operatingAmbit];
    const P = "(await import('/src/game/empire.ts')).empire.commander";
    const Q = "(await import('/src/wallet/queue.ts')).txq";
    const queued = () => page.eval(`${Q}.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('MsgPlanetExplore'))).length`);
    const dialog = '.veil [role=dialog]';
    const seek = async (title) => {
      await page.clickSel('nav.rites .rite', { text: 'Seek Isle' });
      await page.waitFor(`document.querySelector('${dialog} h2')?.textContent.includes(${JSON.stringify(title)})`, { what: title });
    };
    const refresh = async (condition) => {
      await page.eval(`await (await import('/src/game/empire.ts')).empire.refresh('${id}')`);
      await page.waitFor(condition, { what: 'the new Hold reading' });
    };
    let sent = 0;
    L.onBroadcast = (hash, raw) => {
      if (readTx(raw)?.msgs.some(m => m.type.endsWith('MsgPlanetExplore'))) sent++;
      oldBroadcast?.(hash, raw);
    };
    try {
      w.anyAddressPlayer = id;
      L.faults.failPaths = [new RegExp('/planet/' + spent.planetId + '$')];
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: id });
      await awake(page);
      expect.ok(await page.eval(`!!${P}.planetId && !${P}.planet`), 'only the isle read failed');
      await seek('Check your Hold');
      expect.eq(await queued(), 0, 'a failed read is not a first isle');
      await sleep(450);
      await page.screenshot(c.evidencePath('seek-partial.png'));
      // The island returns, but one hallow is still missing.
      L.faults.failPaths = [new RegExp('/struct/' + hallow.id + '$')];
      await page.clickSel(dialog + ' button', { text: 'Read again' });
      await page.waitFor(`!!${P}.planet && !${P}.structs.has('${hallow.id}')`);
      await seek('Check your Hold');
      expect.eq(await queued(), 0, 'a missing hallow is not an empty plot');
      await page.key('Escape');
      L.faults.failPaths = [new RegExp('/fleet/' + spent.fleetId + '$')];
      await refresh(`!${P}.fleet && ${P}.structs.has('${hallow.id}')`);
      await seek('Check your Hold');
      await page.key('Escape');
      // A resumed oath reads the warden before making a first claim.
      L.faults.failPaths = [new RegExp('/player/' + id + '$')];
      const first = "(await import('/src/game/onboard.ts')).explore(0,'" + id + "')";
      expect.ok(await page.eval(`await ${first}.then(()=>false,()=>true)`), 'failed player read stops first seek');
      reset();
      expect.ok(await page.eval(`await ${first}===null`), 'resumed oath leaves an existing isle alone');
      await refresh(`!!${P}.fleet`);
      await seek('Seek a new isle');
      const warning = await page.eval(`document.querySelector('${dialog}').innerText`);
      for (const name of ['Root Delver','Dawn Cauldron']) expect.includes(warning, name, 'hallows named');
      slots[hallow.slot] = '';
      await refresh(`!${P}.structs.has('${hallow.id}')`);
      await page.clickSel(dialog + ' button', { text: 'Leave them and seek' });
      await page.waitFor(`document.querySelector('${dialog} h2')?.textContent.includes('Hold has changed')`);
      expect.eq(await queued(), 0, 'stale confirmation stops before the queue');
      expect.eq(sent, 0, 'nothing was sent while information was missing or stale');
      await sleep(450);
      await page.screenshot(c.evidencePath('seek-changed.png'));
      await page.key('Escape');
      await seek('Seek a new isle');
      await page.clickSel(dialog + ' button', { text: 'Leave it and seek' });
      await page.waitFor(`${Q}.jobs.some(j=>j.status==='success' && j.msgs.some(m=>m.typeUrl.endsWith('MsgPlanetExplore')))`, { what: 'a fresh, confirmed move' });
      expect.eq(sent, 1, 'the freshly confirmed move was sent once');
      expect.noErrors(page.errors([...ALLOW, /503|stumbled/]), 'no uncaught exceptions');
    } finally {
      slots[hallow.slot] = hallow.id;
      w.anyAddressPlayer = oldAccount;
      L.onBroadcast = oldBroadcast;
      reset();
    }
  });
  await t.test('a delayed Ride Home accepts one order across rapid taps and a change of destination', 'S1', async () => {
    const { w, me, foe, crowd } = ctx.sky;
    const fleet = w.fleets.get(me.fleetId);
    const { status, locationId } = fleet;
    const oldBroadcast = L.onBroadcast;
    let moves = 0;
    L.onBroadcast = (hash, raw) => {
      if (readTx(raw)?.msgs.some(m => m.type.endsWith('MsgFleetMove'))) moves++;
      oldBroadcast?.(hash, raw);
    };
    try {
      Object.assign(fleet, { status: 'away', locationId: foe.planetId });
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: me.pid });
      await awake(page);
      await page.waitFor(`/Ride Home/.test(document.querySelector('nav.rites')?.textContent)`);
      L.faults.latencyMs = 450;
      const r = await page.eval(`
        const { act, pendingRide } = await import('/src/game/actions.ts');
        const p = (await import('/src/game/empire.ts')).empire.commander;
        const { txq } = await import('/src/wallet/queue.ts');
        const go = [...document.querySelectorAll('nav.rites .rite')].find(b => /Ride Home/.test(b.textContent));
        go.click(); go.click();
        let error;
        try { act.fleetMove(p, '${crowd.planetId}'); } catch (e) { error = e.message; }
        const current = pendingRide(p.playerId);
        return { error, count: txq.active.filter(j => j.msgs.some(m=>m.typeUrl.endsWith('MsgFleetMove'))).length,
          id: current?.id, destination: current?.msgs[0].value.destinationLocationId };
      `);
      expect.eq(r.count, 1, 'one active order');
      expect.eq(r.destination, me.planetId, 'the original destination is kept');
      expect.includes(r.error || '', 'already on the move', 'a new destination must wait');
      await page.waitFor(`(await import('/src/wallet/queue.ts')).txq.jobs.find(j=>j.id==='${r.id}')?.status==='success'`);
      expect.eq(moves, 1, 'one move reached the ledger');
      expect.ok(await page.eval(`!(await import('/src/game/actions.ts')).pendingRide('${me.pid}')`), 'the warband is free after landing');
      expect.noErrors(page.errors(ALLOW));
    } finally {
      Object.assign(fleet, { status, locationId });
      L.onBroadcast = oldBroadcast;
      reset();
    }
  });
  await t.test('the live feed drops and returns: the top bar says so, and the hold re-reads after the reconnect', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page);
    L.faults.wsDown = true; L.dropSockets();
    await page.waitFor(`!/the sky is awake/.test(document.querySelector('.topbar').innerText)`, { what: 'the quiet state', timeout: 20000 });
    L.faults.wsDown = false;
    await page.waitFor(`/the sky is awake/.test(document.querySelector('.topbar').innerText)`, { what: 'live again', timeout: 40000 });
    const h0 = await page.eval(`(await import('/src/chain/live.ts')).live.height`);
    await sleep(2500);
    const h1 = await page.eval(`(await import('/src/chain/live.ts')).live.height`);
    expect.ok(h1 > h0, 'bells flow again after the reconnect');
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('bells stop (a stalled node): the client notices within a minute and does not freeze', 'S2', async (c) => {
    L.paused = true;
    const t0 = Date.now();
    await page.waitFor(`!/the sky is awake/.test(document.querySelector('.topbar').innerText)`, { what: 'the stall to be noticed', timeout: 70000 }).catch(() => c.warn('a stalled feed (no bells for 60 s) is not reported in the top bar'));
    ctx.report.note(`stall noticed after ${Math.round((Date.now() - t0) / 1000)} s`);
    L.paused = false;
    await page.waitFor(`/the sky is awake/.test(document.querySelector('.topbar').innerText)`, { what: 'awake again', timeout: 60000 });
  });
  await t.test('strange data: a struct with no type, a planet that vanished, a fleet pointing nowhere', 'S1', async () => {
    const w = ctx.sky.w, me = ctx.sky.me;
    const odd = { Struct: { id: '5-7777', index: '7777', type: '', creator: 'x', owner: me.pid, locationType: 'fleet', locationId: me.fleetId, operatingAmbit: 'land', slot: '3' }, structAttributes: { health: '3', status: '7' } };
    w.structs.set('5-7777', odd);
    const fleet = w.fleets.get(me.fleetId); fleet.land[3] = '5-7777';
    const planet = w.planets.get(me.planetId); const savedPlanet = planet; w.planets.delete(me.planetId);
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: me.pid });
    await awake(page); await sleep(3000);
    expect.noErrors(page.errors([...ALLOW, /404|not found/]), 'no uncaught exceptions with a missing planet and a typeless struct');
    const st = await stage(page); expect.ok(st.finite, 'camera finite');
    w.planets.set(me.planetId, savedPlanet); fleet.land[3] = ''; w.structs.delete('5-7777');
  });
  await t.test('a fallen beast offers a fresh reading, never a second order from a stale card', 'S1', async (c) => {
    const w = ctx.sky.w;
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(800);
    // a refusal time cannot fix (a charge or network refusal only waits and retries, which is right)
    w.refuse = 'rpc error: code = Unknown desc = struct (5-3) is destroyed and cannot activate';
    try {
    await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(ctx.sky.me.beasts[2].Struct.id)}]').click()`); await sleep(300);
    await page.clickSel('[aria-label="Chosen beast"] button', { text: 'Awaken' });
    await page.waitFor(`/did not land|refused|failed/.test(document.querySelector('[aria-label="Chosen beast"]').innerText + (document.getElementById('heralds') ? document.getElementById('heralds').innerText : ''))`, { what: 'the refusal told', timeout: 40000 });
    const text = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').innerText + '\\n' + (document.getElementById('heralds') ? document.getElementById('heralds').innerText : '')`);
    expect.ok(!/rpc error|code = |desc =|\b5-3\b|\bstruct\b/.test(text), 'the refusal is retold, not quoted', text.slice(-300));
    expect.includes(text,'that beast has fallen, so it cannot awaken','the reason for refusal');
    expect.ok(!/Try again|Again/.test(text),'no replay for a lost beast');
    expect.ok(!await page.eval(`[...document.querySelectorAll('[aria-label="Chosen beast"] button')].some(b=>/awaken|banish/i.test(b.innerText))`),'no fresh command on the stale card');
    await page.screenshot(c.evidencePath('refused-rite.png'));
    const sent=L.broadcasts;
    const jobs=()=>page.eval("(await import('/src/wallet/queue.ts')).txq.jobs.length");
    const count=await jobs();
    await page.clickSel('[aria-label="Chosen beast"] button',{text:'Read Hold'});
    await sleep(600);
    expect.eq(await jobs(),count,'no queued replay');
    expect.eq(L.broadcasts,sent,'reading is free');
    } finally { w.refuse = null; }
  });

  await t.test('a sealed rite that vanishes is sealed again only once its lifetime has passed with its sequence unused; a used sequence or no lifetime leaves it unknown, never resent', 'S0', async () => {
    const w = ctx.sky.w, me = ctx.sky.me;
    const Q = `(await import('/src/wallet/queue.ts')).txq`;
    const addr = await page.eval(`(await import('/src/wallet/wallet.ts')).wallet.active.address`);
    // the node never hears of these: every broadcast is dropped on the floor
    // (chants that ripen meanwhile speak for themselves, and are not counted: only the rites this check sends)
    const sent = [], was = L.onBroadcast;
    const lose = (hash, raw) => { if (!readTx(raw)?.msgs.some((m) => m.type.endsWith('MsgPlanetExplore'))) return; L.txs.delete(hash); sent.push(hash); if (was) was(hash, raw); };
    L.onBroadcast = lose;
    const job = (id) => page.eval(`(async () => { const j = ${Q}.jobs.find((x) => x.id === ${JSON.stringify(id)}); return j && { status: j.status, hash: j.hash, seq: j.signedSeq, timeout: j.timeoutHeight, error: j.error }; })()`);
    const rite = async (label) => {
      const id = await page.eval(`${Q}.enqueue({ typeUrl: '/structs.structs.MsgPlanetExplore', value: { playerId: ${JSON.stringify(me.pid)} } }, { account: 0, label: ${JSON.stringify(label)} }).id`);
      await page.waitFor(`(async () => { const j = ${Q}.jobs.find((x) => x.id === ${JSON.stringify(id)}); return j?.status === 'pending' && !!j.hash; })()`, { what: `${label} to be sealed and sent`, timeout: 30000 });
      return { id, ...(await job(id)) };
    };
    const settle = (id) => page.waitFor(`(async () => { const j = ${Q}.jobs.find((x) => x.id === ${JSON.stringify(id)}); return j && j.status !== 'pending' && j.status !== 'signing' ? { status: j.status, hash: j.hash, error: j.error } : null; })()`, { what: 'the rite to be judged', timeout: 30000 });
    try {
      // 1. dropped: lifetime passed, sequence unused → sealed again, with a new lifetime
      const a = await rite('A dropped rite');
      expect.ok(a.timeout > w.height && a.timeout <= w.height + 61, 'it carries a 60-bell lifetime', JSON.stringify(a));
      L.sequences.set(addr, Number(a.seq));
      const n = sent.length;
      await sleep(4000);
      expect.eq(sent.length, n, 'not sealed again while it may still land');
      expect.eq((await job(a.id)).status, 'pending', 'still waiting within its lifetime');
      w.height = a.timeout + 1;
      await page.waitFor(`(async () => { const j = ${Q}.jobs.find((x) => x.id === ${JSON.stringify(a.id)}); return j?.status === 'pending' && j.hash !== ${JSON.stringify(a.hash)}; })()`, { what: 'the dropped rite to be sealed again', timeout: 30000 });
      const a2 = await job(a.id);
      expect.ok(a2.timeout > a.timeout, 'the new seal has a new lifetime', JSON.stringify(a2));
      expect.eq(a2.seq, a.seq, 'at the same sequence, so at most one of the two can ever land');
      // let it land, and the queue is clear for the next case
      L.onBroadcast = was;
      L.txs.set(a2.hash, { height: w.height, raw: '', at: Date.now() });
      expect.eq((await settle(a.id)).status, 'success', 'the reseal lands');
      L.onBroadcast = lose;

      // 2. uncertain: lifetime passed, but the sequence moved on → it may have landed: never resent
      const b = await rite('An uncertain rite');
      L.sequences.set(addr, Number(b.seq) + 1);
      const m = sent.length;
      w.height = b.timeout + 1;
      const bj = await settle(b.id);
      expect.eq(bj.status, 'failed', 'judged, not resent');
      expect.ok(/may have landed/.test(bj.error || ''), 'the warden is told it may have landed', bj.error);
      expect.eq(sent.length, m, 'nothing sealed again');

      // 3. a rite sealed before rites had a lifetime: whether it landed can never be proven → unknown
      const c = await rite('An old rite');
      L.sequences.set(addr, Number(c.seq));
      const k = sent.length;
      await page.eval(`(async () => { const j = ${Q}.jobs.find((x) => x.id === ${JSON.stringify(c.id)}); delete j.timeoutHeight; j.pendingSince = Date.now() - 120000; return true; })()`);
      const cj = await settle(c.id);
      expect.eq(cj.status, 'failed', 'judged, not resent');
      expect.ok(/unknown/.test(cj.error || ''), 'its outcome is called unknown', cj.error);
      expect.eq(sent.length, k, 'nothing sealed again');
    } finally {
      L.onBroadcast = was;
      L.sequences.delete(addr);
    }
  });
  if (ctx.browser.kind === 'chrome') {
    await t.test('a missing page script offers a reload at the same island instead of a permanent boot veil', 'S1', async c => {
      await freshOrigin(page,ctx.app.url,{viewport:{width:320,height:568,mobile:true}});
      const url = ctx.app.url+'#/skirmish/'+ctx.sky.foe.pid;
      const before = L.broadcasts;
      await page.send('Network.setBlockedURLs',{urls:['*/src/screens/skirmish.ts*']});
      try {
        await page.goto(url);
        await page.waitFor("document.querySelector('.lost-road button') && !document.querySelector('#boot')",{what:'a visible retry',timeout:15000});
        expect.eq(await page.eval("document.activeElement.tagName"),'H1','recovery has focus');
        await page.screenshot(c.evidencePath('missing-page.png'));
      } finally {
        await page.send('Network.setBlockedURLs',{urls:[]});
      }
      await page.clickSel('.lost-road button');
      await page.waitFor("document.body.dataset.route === 'skirmish' && !!document.querySelector('canvas.awake')",{what:'the original destination'});
      expect.eq(await page.eval("new URLSearchParams(location.search).get('warden')"),ctx.sky.foe.pid,'the chosen warden');
      expect.eq(L.broadcasts,before,'reloading did not issue a rite');
    });
  }
  await page.close();
}
