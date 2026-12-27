import { expect } from '../lib/report.mjs';
import { openGame, go, ALLOW, sleep } from '../lib/game.mjs';
import { startApp } from '../lib/app.mjs';
import { raid } from '../lib/world.mjs';
import { roost } from '../rookery-server.mjs';

export default async function(t, ctx) {
  const { me, fresh, foe, w } = ctx.sky, L = ctx.ledger;
  const server = await roost(ctx);
  const app = await startApp({ port: 5233, lcdUrl: L.lcdUrl, wsUrl: L.wsUrl,
    env: { VITE_RELAY_URL: '', STRUCTS_LCD: L.lcdUrl, RELAY_ALLOW_LOCAL: '1' } });
  const p = await ctx.newPage(), { opts } = server;
  const wait = async (exp, what = exp) => {
    try { return await p.waitFor(exp, { what, timeout: 9000 }); }
    catch (e) { throw Error(e.message + ' · ' + (await p.eval('document.body.innerText.slice(-600)'))); }
  };
  const has = selector => wait('!!document.querySelector(' + JSON.stringify(selector) + ')', selector);
  const next = async selector => { await has(selector); await p.clickSel(selector); };
  const confirm = () => next('.veil [role=dialog] button:not([data-dismiss])');
  const post = async text => { await p.clickSel('.rook-post textarea'); await p.type(text); await p.clickSel('.rook-send'); };
  const see = text => wait('document.querySelector(".rook-scroll")?.innerText.includes(' + JSON.stringify(text) + ')', text);
  const depart = async path => { await go(p, '#/rookery/' + path); await has('.rook-room'); };
  const views = async (c, label, sel = '.rookery') => {
    for (const [width,height] of [[1440,900],[390,844],[844,390],[320,568],[768,1024]]) {
      await p.setViewport(width, height, { mobile: width < 1400 });
      if (!p.geometryOnly) await sleep(140);
      await p.eval('document.querySelector(' + JSON.stringify(sel) + ')?.scrollIntoView({block:"nearest"})');
      if (!p.geometryOnly) await sleep(140);
      await p.screenshot(c.evidencePath(label + '-' + width + '.png'));
      expect.lte(await p.eval("const h=document.querySelector('.coven-hall');return h.scrollWidth-h.clientWidth"),1,'overflow at '+width);
      if (label === 'direct' || label === 'rally') {
        const selector = label === 'direct' ? '.rook-send' : '.rook-ring';
        const overlaps = await p.eval('const r=document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); const a=document.querySelector(".raid-alert:not([hidden])")?.getBoundingClientRect(); return !!a && a.left<r.right && r.left<a.right && r.bottom>a.top && a.bottom>r.top;');
        expect.ok(!overlaps, 'raid alert clears ' + selector + ' at ' + width);
      }
    }
    await p.setViewport(1440,900,{ mobile:false });
  };
  async function freshHall(join=true) {
    w.players.get(me.pid).Player.guildRank='2';
    await openGame(p, app.url, '#/rookery');
    await p.eval("const {wallet}=await import('/src/wallet/wallet.ts'); const {newMnemonic}=await import('/src/wallet/keys.ts'); await wallet.create(newMnemonic(24),'qa-rookery-passphrase'); await wallet.resolvePlayers(); return true");
    await wait("(await import('/src/game/empire.ts')).empire.commander?.playerId === " + JSON.stringify(me.pid));
    await has('.rook-connect');
    if (join) {
      await next('.rook-connect');
      await next('.rook-join');
      await has('.rook-post');
    }
  }
  const current = () => opts.sends.at(-1)?.content;
  try {
    await t.test('static editions explain the missing messenger without trying to sign in', 'S1', async c => {
      await openGame(p, ctx.app.url, '#/rookery');
      await has('.rook-intro');
      expect.includes(await p.eval('document.body.innerText'), 'no sign-in relay', 'relay disabled');
      expect.ok(!await p.eval("document.body.innerText.includes('leave a public note')"), 'no unavailable invitation');
      await views(c,'resting');
      expect.eq(opts.auth, 0, 'no silent login');
    });
    await t.test('opt-in checks the sign-in and room separately, then delivers replies, hearts, pins and redactions', 'S0', async c => {
      await freshHall(false);
      await views(c,'consent');
      expect.eq(opts.auth, 0, 'no sign-in on landing');
      await p.clickSel('.rook-connect');
      await has('.rook-join');
      expect.eq(opts.auth, 1, 'one explicit relay sign-in');
      expect.ok(L.logins.some(r => r.valid && r.member && r.fresh), 'valid login proof');
      expect.eq(opts.joined.length, 0, 'no implicit joins');
      await p.clickSel('.rook-join');
      await see('A quiet dawn');
      expect.eq(await p.eval('document.querySelectorAll(".rook-scroll script").length'),0,'no remote markup');
      await p.clickSel('.rook-letter button',{text:'Reply'});
      await post('The old one sleeps. Meet the fleet (2-5).');
      await see('The old one sleeps. Meet the fleet (2-5).');
      expect.eq(current()['m.relates_to']['m.in_reply_to'].event_id, '$greeting', 'reply relation');
      await p.clickSel('.rook-heart');
      await has('.rook-heart[aria-pressed=true]');
      await p.clickSel('.rook-heart');
      await wait('!document.querySelector(".rook-heart[aria-pressed=true]")');
      await p.clickSel('.rook-letter button',{text:'Pin'});
      await has('.rook-pins button');
      expect.eq(opts.pins[0], '$greeting', 'pin');
      await views(c,'letters','.rook-post');
      await p.clickSel('.rook-letter button',{text:'Unpin'});
      await wait('!document.querySelector(".rook-pins button")');
      await p.clickSel('.rook-letter button',{text:'Remove'});
      await has('.veil [role=dialog]');
      const review = await p.eval("document.querySelector('.veil [role=dialog]').innerText");
      await confirm();
      await wait('!document.querySelector(".rook-letter.own")');
      expect.includes(review,'Meet the fleet (2-5).','verbatim letter review');
      expect.ok(await p.eval("![...Object.values(localStorage),...Object.values(sessionStorage)].join('').includes('qa-owl-in-memory')"), 'no persistent bearer');
    });
    await t.test('block a verified sender here, reconnect and refuse a direct link until unblocked','S0',async c=>{
      await freshHall();
      const before=opts.sends.length;
      await see('A quiet dawn');
      await p.setViewport(390,844,{mobile:true});
      await next('.rook-block');
      await has('.veil [role=dialog]');
      await confirm();
      await has('.rook-unblock');
      await has('.rook-post');
      expect.ok(!await p.eval("document.querySelector('.rook-scroll').innerText.includes('A quiet dawn')"),'letter hidden');
      await next('.rook-disconnect');
      await next('.rook-connect');
      await has('.rook-unblock');
      await depart(fresh.pid);
      await wait("document.querySelector('.rook-room .rook-status')?.textContent.includes('blocked on this device')");
      expect.ok(!await p.eval("!!document.querySelector('.rook-join,.rook-post')"),'cannot invite or compose');
      await next('.rook-unblock');
      await has('.rook-join');
      expect.eq(opts.sends.length,before,'nothing was posted');
      expect.eq(L.broadcasts,0,'no rites');
    });
    await t.test('Today carries a shortage to the right room without signing in or posting','S0',async c=>{
      const grid=w.players.get(me.pid).gridAttributes, saved={...grid};
      const before=[opts.auth,opts.sends.length,L.broadcasts];
      try {
        Object.assign(grid,{capacity:'0',load:'250000',structsLoad:'4500'});
        await openGame(p,app.url,'#/hold',{sworn:true,playerId:me.pid,viewport:{width:390,height:844,mobile:true}});
        await has('.hold-days .day-watch');
        const read=await p.eval("document.querySelector('.day-watch').innerText");
        expect.includes(read,'4.5 mana','shortage from the active Hold');
        await p.eval("document.querySelector('.day-watch').scrollIntoView({block:'center'})");
        await p.screenshot(c.evidencePath('today.png'));
        await p.clickSel('.day-watch');
        await has('.rook-connect');
        expect.eq(await p.eval("new URLSearchParams(location.search).get('room')"),'beacon','draft destination');
        expect.same([opts.auth,opts.sends.length,L.broadcasts],before,'no implicit login, letter or transaction');
      } finally {Object.assign(grid,saved);}
    });
    await t.test('shared beacons and musters require confirmation and recheck the latest ledger facts', 'S0', async c => {
      await freshHall();
      const grid = w.players.get(me.pid).gridAttributes;
      Object.assign(grid, { capacity: '0', load: '250000', structsLoad: '4500' });
      await depart('beacon');
      await next('.rook-beacon');
      grid.structsLoad = '5000';
      const before = opts.sends.length;
      await confirm();
      await wait("document.querySelector('.rook-room .rook-status')?.textContent.includes('watch has changed')");
      expect.eq(opts.sends.length,before,'no stale beacon');
      grid.structsLoad = '4500';
      await next('.rook-beacon');
      await confirm();
      await see('4.5 mana');
      expect.eq(current()['structs.power_ask'].short_mw,4500,'exact beacon amount');
      expect.eq(await p.eval("(await import('/src/guild/rookery.ts')).openBeacons().length"),1,'open beacon');
      grid.structsLoad = '0';
      await p.clickSel('.rook-letter button',{ text:'Check for relief' });
      await confirm();
      await see('burns bright again');
      expect.eq(await p.eval("(await import('/src/guild/rookery.ts')).openBeacons().length"),0,'resolved beacon');
      raid(w, foe.pid, me.pid);
      L.emitTx([
        { type: 'EventRaid', key: 'eventRaidDetail', data: { fleetId: foe.fleetId, planetId: me.planetId, status: 'initiated', seized_ore: '0' } },
        { type: 'EventFleet', key: 'fleet', data: { id: foe.fleetId, owner: foe.pid, locationType: 'planet', locationId: me.planetId, status: 'away' } },
      ]);
      await depart('rally-' + me.planetId);
      await has('.rook-ring');
      await views(c,'rally','.rook-ring');
      await p.clickSel('.rook-draft input');
      await p.clickSel('.rook-ring');
      await confirm();
      await has('.rook-letter.signal a[href*="muster"]');
      expect.eq(current()['structs.rally'].home,foe.planetId,'raider home');
      expect.ok(current()['structs.rally'].asks.includes('raid'),'requested counter-raid');
      const id = opts.sends.at(-1).event_id;
      await depart('event-' + id);
      await has('.rook-letter.lit');
      await p.clickSel('.rook-letter.lit button',{text:'Ride'});
      await confirm();
      await see('Ride · 1');
      expect.eq(current()['m.relates_to'].key,':raiding:','claim reaction');
      expect.eq(await p.eval("(await import('/src/guild/rookery.ts')).openRallies()[0]?.claimedBy"),me.pid,'claim tied to identity');
    });
    await t.test('public whispers, scout marks and direct letters preserve their audience and fail closed on a new reader', 'S0', async c => {
      await freshHall();
      await depart(me.planetId);
      await has('.rook-join');
      expect.eq(opts.created, 0, 'no room creation from a link');
      await next('.rook-join');
      await has('.rook-post');
      expect.includes(await p.eval("document.querySelector('.rook-audience').innerText"),'Public','public audience');
      await p.setViewport(390,844,{mobile:true});
      await post('Smoke above the cliffs.');
      await see('Smoke above the cliffs.');
      expect.eq(opts.sends.at(-1).room_id,server.isle,'isle delivery');
      await p.clickSel('.rook-side a',{text:'Share with hall'});
      await has('.rook-draft button');
      await p.clickSel('.rook-draft button',{text:'Share mark'});
      await confirm();
      await see('Open isle whispers');
      expect.eq(current()['structs.ping'].subject.id,me.planetId,'correct scout mark');
      expect.eq(opts.sends.at(-1).room_id,server.hall,'scout to hall');
      await depart(fresh.pid);
      await next('.rook-join');
      await has('.rook-post');
      await p.setViewport(844,390,{mobile:true});
      await post('A letter for you.');
      await see('A letter for you.');
      expect.eq(opts.sends.at(-1).room_id,server.dm,'direct delivery');
      await views(c,'direct','.rook-post');
      opts.third = true;
      const before = opts.sends.length;
      await post('Keep this unsent.');
      await wait("document.querySelector('.rook-room .rook-status')?.textContent.includes('two of you')");
      expect.eq(opts.sends.length,before,'third member blocked delivery');
      await p.clickSel('.rook-disconnect');
      await has('.rook-connect');
      expect.eq(await p.eval("(await import('/src/guild/rookery.ts')).openRallies().length"),0,'disconnect clears activity');
      expect.eq(L.broadcasts,0,'no chain writes');
      // A missing isle room is the explicit first-visitor case exercised here.
      expect.noErrors(p.errors([...ALLOW,/^Failed to load resource: .*404 .* @ http:\/\/127\.0\.0\.1:\d+\/_matrix\/client\/v3\/directory\/room\//]),'console');
    });
    await t.test('identity mismatch, encryption and a locked vault cannot expose or send letters', 'S0', async () => {
      await freshHall(false);
      const before = opts.sends.length, rooms = opts.joined.length;
      opts.third = false; opts.mismatch = true;
      await next('.rook-connect');
      await wait("document.querySelector('.rook-status')?.innerText.includes('did not confirm')");
      expect.eq(opts.joined.length, rooms, 'identity mismatch stops before room access');
      opts.mismatch = false; opts.encrypted = true;
      await next('.rook-connect');
      await next('.rook-join');
      await wait("document.querySelector('.rook-status')?.innerText.includes('uses encryption')");
      expect.ok(!await p.eval("!!document.querySelector('.rook-post')"), 'no plaintext composer');
      await p.eval("(await import('/src/wallet/wallet.ts')).wallet.lock()");
      await has('.rook-intro');
      expect.ok(!await p.eval("!!(await import('/src/guild/rookery.ts')).flight()"), 'locking disconnects');
      expect.eq(opts.sends.length, before, 'no letters sent');
    });
    await t.test('a canonical public hall warns before publishing, cancels safely and refuses changed audiences', 'S0', async c => {
      Object.assign(opts, { mismatch: false, encrypted: false, third: false, hallAccess: 'public', canonical: false });
      const self = w.players.get(me.pid);
      self.Player.guildRank = '2';
      Object.assign(self.gridAttributes, { capacity: '0', load: '250000', structsLoad: '6500' });
      raid(w, foe.pid, me.pid);
      const before = opts.sends.length;
      await openGame(p, app.url, '#/rookery/beacon', { sworn:true, playerId:me.pid, viewport:{width:390,height:844,mobile:true} });
      await next('.rook-connect');
      await next('.rook-join');
      await wait("document.querySelector('.rook-draft')?.textContent.includes('Unconfirmed hall')");
      expect.eq(await p.eval("document.querySelectorAll('.rook-beacon').length"),0,'no beacon without a canonical alias');
      opts.canonical = true;
      await depart('rally-' + me.planetId);
      const reviewPublic = async button => {
        await has(button);
        expect.includes(await p.eval("document.querySelector('.rook-draft').innerText"),'including rivals','draft warning');
        await p.clickSel(button);
        await has('.veil [role=dialog]');
        const copy = await p.eval("document.querySelector('.veil [role=dialog]').innerText");
        expect.includes(copy,'including rivals','public confirmation');
        expect.includes(copy,'Send publicly','explicit public action');
        expect.ok(await p.eval("document.activeElement.matches('[data-dismiss]')"), 'cancel holds focus');
      };
      await reviewPublic('.rook-ring');
      expect.includes(await p.eval("document.querySelector('.veil [role=dialog]').innerText"),foe.planetId,'shared home mark');
      await sleep(380);
      await p.screenshot(c.evidencePath('public-muster.png'));
      await p.clickSel('.veil [data-dismiss]');
      expect.eq(opts.sends.length,before,'no public muster after cancellation');
      await wait("!document.querySelector('.rook-room .rook-refresh')?.disabled && !document.querySelector('.rook-post textarea')?.readOnly");
      await reviewPublic('.rook-ring');
      await confirm();
      await wait("!document.querySelector('.rook-ring')");
      expect.eq(current()['structs.rally'].raid.planet,me.planetId,'confirmed public muster');
      expect.eq(opts.sends.at(-1).room_id,server.hall,'canonical hall');
      await p.setViewport(844,390,{mobile:true});
      await depart('beacon');
      await reviewPublic('.rook-beacon');
      opts.hallAccess = 'invite';
      await confirm();
      await wait("document.querySelector('.rook-room .rook-status')?.innerText.includes('audience changed')");
      expect.eq(opts.sends.length,before+1,'no stale beacon');
      opts.hallAccess = 'public';
      await reviewPublic('.rook-beacon');
      await sleep(380);
      await p.screenshot(c.evidencePath('public-beacon.png'));
      await confirm();
      await see('6.5 mana');
      expect.eq(current()['structs.power_ask'].short_mw,6500,'confirmed public beacon');
      expect.eq(opts.sends.at(-1).room_id,server.hall,'beacon sent to canonical hall');
      expect.eq(opts.sends.length,before+2,'only two approved public posts');
      expect.eq(L.broadcasts,0,'no chain writes');
      expect.noErrors(p.errors(ALLOW),'console');
    });
  } finally {
    await p.close(); await app.stop(); server.close();
  }
}
