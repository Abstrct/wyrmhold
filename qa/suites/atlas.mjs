/* Sky Atlas, Leyweave, Grimoire: the reading screens. Lists are complete and searchable, cards say
 * true things, wells are named for their covens, the Grimoire's roads all lead somewhere. */
import { expect } from '../lib/report.mjs';
import { freshOrigin, openGame, awake, ctl, stage, lookAtStage, visibleText, ALLOW, sleep, swear } from '../lib/game.mjs';
import { readTx, fieldsOf, vaultAddress } from '../lib/ledger.mjs';
import { addWarden, grantIsle, newWorld, raid, removeWarden, ST } from '../lib/world.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const sky = ctx.sky;
  const withIsle = [...sky.w.players.values()].filter((p) => p.Player.planetId).length;
  async function ensureChart() {
    if (await page.eval("!!document.querySelector('#warden-search')")) return;
    await openGame(page, ctx.app.url, '#/atlas', { sworn: true, playerId: sky.me.pid });
    await awake(page);
    await page.waitFor("!!document.querySelector('[data-tut=rich]')");
  }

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
    await ensureChart();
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
    expect.noErrors(page.errors(ALLOW), 'switching the detailed island between rival and home');
  });
  await t.test('scouting: a chosen foe’s card tells their Elder Wyrm, what wins, and which of your beasts can reach it', 'S2', async () => {
    await ensureChart();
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
    await ensureChart();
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
    await ensureChart();
    await page.clickSel('[aria-label="Covens"] .chip', { text: 'Lanternwatch' });
    await sleep(500);
    const items = await page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .list .item')].map((b) => b.innerText)`);
    const inWatch = [...sky.w.players.values()].filter((p) => p.Player.planetId && p.Player.guildId === sky.guilds.watch.id).length;
    expect.eq(items.length, inWatch, 'Lanternwatch wardens', items);
    const view=await ctl(page,'k.census()');
    expect.eq(view.selected,-1,'the previous scouting view has closed');
    expect.eq(view.shown?.length,inWatch,'the chart agrees with the roster');
    expect.ok(view.shown.every(i=>sky.w.players.get(view.isles[i].id)?.Player.guildId===sky.guilds.watch.id),'every mapped isle belongs to this coven');
    const markers=view.shown.reduce((n,i)=>n+(view.isles[i].units?.length||0),0);
    expect.eq(view.markers,markers,'all and only the matching miniatures');
    await page.clickSel('.atlas-region[aria-pressed=true]');
    expect.eq(await ctl(page,'k.census().shown'),null,'return to all covens from the legend');
    expect.ok(!items.some((i) => /\b\d+-\d+\b/.test(i)) || items.every((i) => !/^\d/.test(i)), 'no bare ids');
  });

  await t.test('a watched isle can lose its last sheaf without a matching aggregate event', 'S1', async () => {
    const {pid}=sky.foe;
    const owner=sky.w.players.get(pid).gridAttributes, before=owner.ore;
    try {
      await openGame(page,ctx.app.url,'#/atlas',{sworn:true,playerId:sky.me.pid});
      await awake(page);
      await page.clickSel('[data-tut=rich]');
      await page.clickSel('[aria-label="Wardens"] .item',{text:'Grimwald'});
      await page.waitFor("document.querySelector('.atlas-card')?.innerText.includes('4 sheaves')");
      await page.waitFor("!!document.querySelector('.atlas-expand')");
      const point=()=>page.eval("const p=window.__wyrmStage.scene.getObjectByName('charted island').position; return [p.x,p.z]");
      const original=await point();
      owner.ore='0';
      await page.eval(`await (await import('/src/game/empire.ts')).empire.refresh('${pid}')`);
      await page.waitFor("document.querySelector('.atlas-card').innerText.includes('nothing to take')");
      expect.ok(!await page.eval("document.querySelector('[aria-label=Wardens]').innerText.includes('Grimwald')"),'unbrewed list dropped the warden');
      expect.same(await point(),original,'the island stayed still during inspection');
      await page.clickSel('.world-home');
      const map=await ctl(page,'k.census()');
      expect.ok(map.shown.every(i=>map.isles[i].id!==pid),'the island left the filtered map');
      const sight=await page.eval(`
        const s=await import('/src/game/sight.ts'), start=s.sightOrder();
        s.confirmSight('${pid}',{ore:6});
        s.confirmSight('${pid}',{ore:1,lastAction:234},start);
        return (await s.omenSight()).get('${pid}');
      `);
      expect.same(sight,{ore:6,lastAction:234},'late player read preserves a newer patch to one field');
    } finally { owner.ore=before; }
  });

  await t.test('Atlas stars survive a visit, combine with search and never send a rite', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/atlas', { sworn: true, playerId: sky.me.pid });
    await awake(page);
    const before = ctx.ledger.broadcasts || 0;
    await page.clickSel('[aria-label="Wardens"] .item', { text: 'Grimwald' });
    await page.clickSel('.atlas-star');
    expect.eq(await page.eval(`document.querySelector('.atlas-star').getAttribute('aria-pressed')`), 'true', 'chosen warden starred');
    await page.screenshot(c.evidencePath('starred.png'));
    await page.goto(ctx.app.url + '#/atlas');
    await page.waitFor(`document.querySelector('.atlas-mark')`, { what: 'a saved star after revisiting', timeout: 30000 });
    await awake(page);
    await page.clickSel('.atlas-stars');
    const names = () => page.eval(`[...document.querySelectorAll('[aria-label="Wardens"] .item .nm')].map(b => b.textContent)`);
    expect.same(await names(), ['Grimwald'], 'starred wardens');
    expect.eq(await ctl(page,'k.census().shown.length'),1,'a single starred island on the chart');
    const star=await ctl(page,'k.census()');
    expect.eq(star.isles[star.preview]?.id,sky.foe.pid,'one hit brings its real miniature forward');
    expect.eq(star.selected,-1,'previewing a bookmark leaves scouting closed');
    await page.eval(`document.querySelector('[aria-label="Wardens"] .item').focus()`);
    expect.eq(await ctl(page,'k.census().indicated'),star.preview,'keyboard focus on the list highlights the island');
    await page.clickSel('#warden-search');
    await page.type('ash');
    expect.same(await names(), [], 'starred and search both apply');
    expect.eq(await ctl(page,'k.census().shown.length'),0,'an empty search leaves no unlisted isle to tap');
    await page.clickSel('.atlas-empty button');
    expect.eq((await names()).length, withIsle, 'reset all filters');
    await page.clickSel('[aria-label="Wardens"] .item', { text: 'Grimwald' });
    await page.clickSel('.atlas-star');
    expect.eq(await page.eval(`document.querySelectorAll('.atlas-mark').length`), 0, 'star removed');
    expect.eq(ctx.ledger.broadcasts || 0, before, 'no rite sent');
    expect.noErrors(page.errors(ALLOW));
  });

  const census = 'document.querySelector(".stage canvas").__wyrmCtl?.census()';
  const findIsle = (pid) => census + '.isles.find(i=>i.id===' + JSON.stringify(pid) + ')';
  await t.test('Atlas miniatures and the inspected isle match the occupied places in every hold, including our own', 'S1', async c => {
    const L = ctx.ledger, w = sky.w, before = L.log.length, broadcasts = L.broadcasts || 0;
    const empty = addWarden(w, { name:'Bare Shale', guildId:sky.guilds.watch.id });
    const absent = addWarden(w, { name:'Roving', guildId:sky.guilds.watch.id,
      fleetStatus:'away', fleetAt:sky.me.planetId, beasts:[[1],[3]], hallows:[[14],[15,ST.offline],[19,ST.building],[16,ST.fallen]] });
    const outsider = addWarden(w, { name:'Tarn', guildId:sky.guilds.mire.id, beasts:[[1],[4,256],[9,ST.fallen],[6,ST.veiled]], hallows:[[16]] });
    try {
      await openGame(page, ctx.app.url, '#/atlas', { sworn:true, playerId:sky.me.pid });
      await awake(page);
      await page.waitFor(census + '.isles.every(i=>Array.isArray(i.units))', { what:'all islands surveyed' });
      await page.waitFor(findIsle(sky.me.pid) + '.units.some(u=>u.hidden)', { what:'own veiled beast after sign-in' });
      const snapshot = await ctl(page, 'k.census()');
      expect.eq(snapshot.isles.length, withIsle + 3, 'one island per warden');
      let count = 0;
      for (const isle of snapshot.isles) {
        const owner = w.players.get(isle.id).Player;
        const fleet = w.fleets.get(owner.fleetId);
        expect.eq(isle.planetId,owner.planetId,'current isle');
        const expected = [...w.structs.values()].filter(s => {
          const u = s.Struct, st = Number(s.structAttributes.status);
          return u.owner === owner.id && Number(u.type) <= 22 && !(st & (32|256)) &&
            (!(st & 16) || owner.id === sky.me.pid) && (u.locationId === owner.planetId || (u.locationId === owner.fleetId && fleet.status !== 'away'));
        });
        count += expected.length;
        expect.same(isle.units.map(u=>u.id).sort(),expected.map(s=>s.Struct.id).sort(),'matching pieces on '+owner.name);
        for (const u of isle.units) {
          const raw=w.structs.get(u.id), flags=Number(raw.structAttributes.status);
          expect.same([u.type,u.slot,u.ambit,u.building,u.offline],
            [Number(raw.Struct.type), Number(raw.Struct.slot), raw.Struct.operatingAmbit, !(flags&2), !!(flags&2) && !(flags&4)],'true appearance for '+u.id);
        }
      }
      await page.waitFor(census + '.markers===' + count, { what:'one distant marker per occupant, including duplicates' });
      const pages = L.log.slice(before).filter(r => /^\/structs\/(planet|fleet|struct|struct_attribute)$/.test(r.path));
      expect.lte(pages.length,8,'the overview reads pages instead of following every warden');
      expect.ok(pages.every(p=>p.q.includes('pagination.key=')),'each page begins at a needed record');
      expect.ok(!L.log.slice(before).some(r => /^\/structs\/player\/1-/.test(r.path) && !r.path.endsWith('/'+sky.me.pid)), 'no profile queries for other wardens');
      await page.clickSel('[aria-label="Wardens"] .item', { text:'Grimwald' });
      const grim = snapshot.isles.find(i=>i.id===sky.foe.pid).units;
      const desired = grim.map(u=>u.id).sort();
      await page.waitFor(census + '.visible.length===' + grim.length,{what:'inspected models'});
      expect.same((await ctl(page,'k.census().visible')).sort(),desired,'inspected isle mirrors distant markers');
      await page.clickSel('.atlas-expand');
      await page.clickSel('.atlas-piece[aria-label^="Barrow Vault"]');
      const vault = grim.find(u=>u.type===18);
      expect.eq(await ctl(page,'k.census().focus'),vault.id,'the portrait focuses its exact figure');
      await sleep(2000); await page.screenshot(c.evidencePath('vault.png'));
      const active = () => page.eval(`const items=[...document.querySelectorAll('.atlas-piece')];
        return [items.findIndex(b=>b.getAttribute('aria-pressed')==='true'),items.findIndex(b=>b===document.activeElement),items.filter(b=>b.tabIndex===0).length]`);
      await page.eval("document.querySelector('.atlas-piece[aria-pressed=true]').focus()");
      await page.key('End');
      expect.same(await active(),[grim.length-1,grim.length-1,1],'End reaches the last piece in a single toolbar');
      await page.key('Home');
      expect.same(await active(),[0,0,1],'Home returns to the first piece');
      await page.key('ArrowLeft');
      expect.same(await active(),[grim.length-1,grim.length-1,1],'a left arrow wraps to the last piece');
      await page.key('ArrowRight');
      expect.same(await active(),[0,0,1],'the tour wraps without losing keyboard focus');
      await page.clickSel('button[aria-label="Previous figure"]');
      expect.eq((await active())[0],grim.length-1,'previous figure wraps back');
      await page.clickSel('.atlas-caption button');
      expect.eq(await ctl(page,'k.census().focus'),null,'back to the whole isle');
      await page.clickSel('[aria-label="Wardens"] .item', { text:'Bare Shale' });
      await page.waitFor('document.querySelector(".atlas-chart").innerText.includes("No hallows")', {what:'honest empty island'});
      expect.same(await ctl(page,'k.census().visible'),[],'no model carried over to an empty isle');
      await page.clickSel('[aria-label="Wardens"] .item', { text:'Your Hold' });
      const own = snapshot.isles.find(i=>i.id===sky.me.pid).units;
      await page.waitFor(census + '.visible.length===' + own.length,{what:'home stands'});
      expect.same((await ctl(page,'k.census().visible')).sort(),own.map(u=>u.id).sort(),'own model roster');
      expect.eq(L.broadcasts || 0,broadcasts,'no rite while inspecting');
      expect.noErrors(page.errors(ALLOW));
    } finally {
      for (const p of [empty,absent,outsider]) removeWarden(w,p.pid);
    }
  });

  await t.test('Atlas follows short pages, distant changes, lost targets and a returning warband', 'S1', async c => {
    const L=ctx.ledger, f=sky.foe, fleet=sky.w.fleets.get(f.fleetId);
    const prevFleet={...fleet}, h=f.hallows[1], old=h.structAttributes.status;
    const status = value => {
      h.structAttributes.status=String(value);
      L.emitTx([{ type:'EventStructAttribute', key:'structAttributeRecord', data:{attributeId:'1-'+h.Struct.id,value:String(value)} }]);
    };
    try {
      L.chartPageLimit=11;
      await openGame(page,ctx.app.url,'#/atlas');
      await awake(page);
      await page.waitFor(census + '.isles.every(i=>i.units?.length)', { what:'all compact pages assembled' });
      const row=findIsle(f.pid)+'.units';
      const vessel=row+'.find(u=>u.type===15)';
      expect.ok(await page.eval(vessel),'the Cauldron is standing');
      const from=L.log.length;
      status(ST.offline);
      await page.waitFor(vessel+'?.offline',{what:'distant Cauldron slumbers'});
      expect.lte(L.log.length-from,12,'one change stays local to the affected hold');
      fleet.status='away';fleet.locationId=sky.me.planetId;
      L.emitTx([{type:'EventFleet',key:'fleet',data:fleet}]);
      await page.waitFor(row+'.every(u=>u.plot!=null)',{what:'a departed warband disappears'});
      Object.assign(fleet,prevFleet);
      L.emitTx([{type:'EventFleet',key:'fleet',data:fleet}]);
      await page.waitFor(row+'.some(u=>u.type===1)',{what:'a Wyrm returns'});
      await page.clickSel('[aria-label="Wardens"] .item',{text:'Grimwald'});
      await page.waitFor('document.querySelector("[aria-label=Scouting] .hearts")',{what:'close scouting'});
      await page.clickSel('.atlas-expand');
      await page.clickSel('.atlas-piece[aria-label^="Dawn Cauldron"]');
      expect.eq(await ctl(page,'k.census().focus'),h.Struct.id,'portrait selects a slumbering hallow');
      status(ST.fallen);
      await page.waitFor(census+'.focus===null && !'+census+'.visible.includes('+JSON.stringify(h.Struct.id)+')',{what:'lost target releases the camera'});
      expect.ok(!await page.eval('!!document.querySelector(\'.atlas-piece[aria-label^="Dawn Cauldron"]\')'),'the lost hallow leaves the roster');
      await sleep(900); await page.screenshot(c.evidencePath('after-loss.png'));
      expect.ok((await stage(page)).finite,'camera recovered');
      expect.noErrors(page.errors(ALLOW));
    } finally { delete L.chartPageLimit; Object.assign(fleet,prevFleet); h.structAttributes.status=old; }
  });

  await t.test('Atlas recovers partial readings and follows a hallow to a new owner without a stale copy', 'S1', async c => {
    const L=ctx.ledger, w=sky.w, faults=L.faults.failPaths;
    const before=addWarden(w,{name:'Oak',hallows:[[14]]}), after=addWarden(w,{name:'Yew'});
    const h=before.hallows[0].Struct, ambit=h.operatingAmbit, slot=Number(h.slot);
    const left=w.planets.get(before.planetId).Planet, right=w.planets.get(after.planetId).Planet;
    try {
      L.faults.failPaths=[/^\/structs\/struct_attribute$/];
      await openGame(page,ctx.app.url,'#/atlas');
      await awake(page);
      await page.waitFor('document.querySelector(".atlas-survey button")?.offsetWidth',{what:'an explicit way to resume'});
      expect.eq(await page.eval(findIsle(before.pid)+'.units'),null,'an unavailable status is not an empty isle');
      expect.same(await page.eval(findIsle(after.pid)+'.units'),[],'a known empty isle stays distinguishable');
      await page.screenshot(c.evidencePath('interrupted.png'));
      L.faults.failPaths=faults;
      await page.clickSel('.atlas-survey button');
      await page.waitFor(findIsle(before.pid)+'.units?.length===1',{what:'manual retry restored occupancy'});
      left[ambit][slot]=''; right[ambit][slot]=h.id;
      h.owner=after.pid; h.locationId=after.planetId;
      // Deliberately omit the trade event. The two new slot readings are
      // enough to disprove the old identity cached on the first visit.
      L.emitTx([left,right].map(data=>({type:'EventPlanet',key:'planet',data})));
      await page.waitFor(findIsle(after.pid)+'.units?.[0]?.id==='+JSON.stringify(h.id),{what:'the new owner now has the hallow'});
      expect.same(await page.eval(findIsle(before.pid)+'.units'),[],'no duplicate left behind');
      expect.noErrors(page.errors([...ALLOW,/503.*struct_attribute/]));
    } finally {
      L.faults.failPaths=faults;
      removeWarden(w,before.pid); removeWarden(w,after.pid);
    }
  });

  await t.test('a delayed store reading never blocks the sky, invents empty holds or loses a filter', 'S1', async c => {
    await openGame(page, ctx.app.url, '#/bestiary', { viewport:{width:390,height:844,mobile:true} });
    await awake(page);
    await page.eval(`
      const s = await import('/src/game/sight.ts');
      window.originalFetch = window.fetch;
      window.fetch = (url,opts) => String(url).includes('/structs/grid?') ?
        Promise.resolve(Response.json({}, {status:503})) : originalFetch(url,opts);
      await s.omenSight(true).catch(()=>{});
      window.stalled = new Promise(resolve=>window.releaseStores=resolve);
      window.fetch = async (url,opts) => {
        if (!String(url).includes('/structs/grid?')) return originalFetch(url,opts);
        await stalled;
        return Response.json({}, {status:503});
      };
      location.hash='#/atlas/${sky.foe.pid}';
    `);
    await page.waitFor("!!document.querySelector('.atlas-card .atlas-expand')", {what:'an inspected roster while store requests are paused'});
    await awake(page);
    await page.eval('window.firstSky=document.querySelector(".stage canvas").__wyrmCtl');
    expect.ok(await page.eval('!!firstSky && document.querySelector("[data-tut=rich]").disabled'), 'sky navigable, prize filter waiting');
    expect.ok(!await page.eval('/nothing to take|nothing unbrewed/i.test(document.querySelector(".atlas-card").innerText)'), 'no false absence');
    await page.eval('releaseStores()');
    const retry = '.atlas-card [aria-label="Scry wildroot again"]';
    await page.waitFor(`!!document.querySelector('${retry}')`, {what:'retry after failure'});
    await sleep(1600); // the direct route's camera has flown to the island
    await page.screenshot(c.evidencePath('stores-unknown.png'));
    await page.eval('window.fetch=originalFetch');
    await page.clickSel(retry);
    await page.waitFor("document.querySelector('.atlas-card').innerText.includes('4 sheaves')", {what:'stores recovered in the existing card'});
    await page.clickSel('.world-home');
    await page.clickSel('[data-tut=rich]');
    await page.waitFor("document.querySelector('[data-tut=rich]').getAttribute('aria-pressed')==='true'");
    await page.eval(`
      const sight = await import('/src/game/sight.ts');
      window.fetch = (url,opts) => String(url).includes('/structs/grid?') ?
        Promise.resolve(Response.json({}, {status:503})) : originalFetch(url,opts);
      await sight.omenSight(true).catch(()=>{});
      window.fetch=originalFetch;
    `);
    await page.waitFor("document.querySelector('.atlas-empty')?.textContent.includes('Stores unknown')", {what:'lost stores explicitly suspend a filter'});
    await page.clickSel('[data-tut=rich]');
    await page.waitFor("document.querySelector('[aria-label=Wardens] .list')?.textContent.includes('Grimwald')", {what:'matches return after retry'});
    expect.ok(await page.eval("document.querySelector('[data-tut=rich]').getAttribute('aria-pressed')==='true' && firstSky===document.querySelector('.stage canvas').__wyrmCtl"), 'kept filter and original sky');
    await page.setViewport(1280,800);
  });

  await t.test('late scouting leaves the raid link, chosen figure and camera in place', 'S1', async c => {
    await openGame(page,ctx.app.url,'#/atlas',{sworn:true,playerId:sky.me.pid,viewport:{width:1280,height:800}});
    await awake(page);
    await page.waitFor(`window.__wyrmStage.canvas.__wyrmCtl.census().isles.find(s=>s.id==='${sky.foe.pid}')?.units?.length>0`);
    const delay = ctx.ledger.faults.latencyMs;
    try {
      ctx.ledger.faults.latencyMs=1100;
      const first=await page.eval(`
        window.chart=window.__wyrmStage.canvas.__wyrmCtl;
        window.raidTop=()=>document.querySelector('.atlas-card [data-tut=ride]').getBoundingClientRect().top;
        document.querySelector('[aria-label=Wardens] [data-key="${sky.foe.pid}"]').click();
        return {y:raidTop(),shrouded:!!document.querySelector('.scout[aria-busy=true]')};
      `);
      expect.ok(first.shrouded,'no early claim to know their defences');
      await page.screenshot(c.evidencePath('before-scouting.png'));
      const chosen=await page.eval(`
        document.querySelector('.atlas-expand').click();
        document.querySelector('.atlas-piece[aria-label^="Dawn Cauldron"]').click();
        return chart.census().focus;
      `);
      expect.ok(chosen,'the model can be viewed before the scout returns');
      await page.waitFor("!!document.querySelector('[aria-label=Scouting]')",{what:'delayed scouting',timeout:16000});
      await sleep(1100);
      expect.eq(await page.eval('chart.census().focus'),chosen,'same cauldron');
      expect.ok(await page.eval(`chart===__wyrmStage.canvas.__wyrmCtl && document.querySelector('.atlas-piece[aria-pressed=true]').dataset.key==='view:'+chart.census().focus`),'same chart and portrait');
      await page.screenshot(c.evidencePath('after-scouting.png'));
      await page.eval("document.querySelector('.atlas-expand').click()");
      const last=await page.eval('raidTop()');
      expect.lte(Math.abs(last-first.y),18,'the centre of the original link remains over the same action',{first,last});
      expect.noErrors(page.errors(ALLOW));
    } finally { ctx.ledger.faults.latencyMs=delay; }
  });

  await t.test('inspection keeps conflicting pieces shrouded, recognises a sale and recovers on a fresh read', 'S1', async () => {
    const w = sky.w, rival = addWarden(w, { name:'Ash', beasts:[[1],[4,256]], hallows:[[14],[15],[19]] });
    const [changed, unknown, unplaced] = rival.hallows;
    const slot = unplaced.Struct.slot;
    changed.Struct.owner = sky.foe.pid;
    delete unknown.structAttributes.status;
    delete unplaced.Struct.slot;
    const pid = JSON.stringify(rival.pid);
    try {
      await openGame(page, ctx.app.url, '#/atlas/' + rival.pid);
      await awake(page);
      const read = `(async () => {
        const {empire} = await import('/src/game/empire.ts');
        const p = empire.players.get(${pid});
        return p && (await import('/src/game/atlas.ts')).chartForPlayer(p, false);
      })()`;
      await page.waitFor(read, {what:'profile of the conflicting holder'});
      const first = await page.eval(read);
      expect.eq(first.complete, false, 'missing status and position are not verified absences');
      expect.same(first.units.map(u=>u.id), [rival.beasts[0].Struct.id], 'no sold, unconfirmed or transferred pieces');
      await page.waitFor("document.querySelector('.atlas-chart')?.textContent.includes('Some signs are unreadable')", {what:'the card explains the partial reading'});
      changed.Struct.owner = rival.pid;
      delete changed.Struct.slot; // a zero slot may be omitted in protobuf JSON
      unknown.structAttributes.status = '7';
      unplaced.Struct.slot = slot;
      await page.clickSel('.atlas-chart .linkish');
      await page.waitFor(`(async () => (await ${read})?.complete)()`, {what:'the profile recovers'});
      await page.waitFor(findIsle(rival.pid) + '.units?.length===4', {what:'the models recover'});
      expect.ok(!await page.eval("document.querySelector('.atlas-chart')?.textContent.includes('unreadable')"),'no lingering warning');
    } finally {
      changed.Struct.owner = rival.pid;
      removeWarden(w, rival.pid);
    }
  });

  await t.test('a departed isle disappears from the map until the warden settles again', 'S1', async () => {
    const w = sky.w, mover = addWarden(w, { name:'Morrowfen', beasts:[[1]], hallows:[[14]] });
    const player = w.players.get(mover.pid).Player, fleet = w.fleets.get(mover.fleetId);
    const change = () => ctx.ledger.emitTx([{type:'EventPlayer', key:'player', data:player}]);
    const row = findIsle(mover.pid);
    try {
      await openGame(page, ctx.app.url, '#/atlas');
      await awake(page);
      await page.waitFor(row+'.units?.length===2', {what:'the old island'});
      player.planetId = ''; fleet.locationId = '';
      change();
      await page.waitFor("!document.querySelector('[aria-label=Wardens]').textContent.includes('Morrowfen')", {what:'no selectable departed island'});
      const map = await ctl(page, 'k.census()');
      expect.ok(map.shown.every(i=>map.isles[i].id!==mover.pid), 'the old island leaves the visible sky');
      expect.eq(await page.eval(row+'.units'), null, 'the old garrison is released');
      const next = grantIsle(w, mover.pid);
      change();
      await page.waitFor(row+'.planetId==='+JSON.stringify(next)+' && '+row+'.units?.length===1', {what:'only the returning warband on the new island'});
      expect.eq((await page.eval(row+'.units'))[0].id, mover.beasts[0].Struct.id, 'no hallow followed the warden');
      expect.ok(await page.eval("document.querySelector('[aria-label=Wardens]').textContent.includes('Morrowfen')"), 'the warden is back in the list');
    } finally {
      w.planets.delete(mover.planetId);
      removeWarden(w,mover.pid);
    }
  });

  await t.test('an occupied sky opens again, then a new claim invalidates an open ride warning', 'S1', async c => {
    const w=sky.w, count=ctx.ledger.broadcasts;
    const rival=addWarden(w,{name:'Thornbridge', beasts:[[1,ST.offline],[2]], hallows:[[14],[15,ST.building]], ore:3, lastAction:1});
    const guest=addWarden(w,{name:'Gravel',beasts:[[1],[8],[9]]});
    const refresh=()=>page.eval(`await (await import('/src/game/empire.ts')).empire.refresh('${rival.pid}')`);
    const row=findIsle(rival.pid);
    const send='[data-key="ride-only"]';
    try {
      raid(w,guest.pid,rival.pid);
      await openGame(page,ctx.app.url,'#/atlas/'+rival.pid,{sworn:true,playerId:sky.me.pid,viewport:{width:1280,height:800}});
      await awake(page);
      await page.waitFor("!!document.querySelector('.atlas-occupied') && "+row+".units?.length===4",{what:'only the occupants of the land'});
      expect.ok(!await page.eval(`!!document.querySelector('${send}')`),'another warband occupies the only berth');
      expect.eq(await page.eval("document.querySelectorAll('.atlas-occupied').length"),1,'the warning is told once');
      const oldSky=await page.eval('window.keepAtlas=window.__wyrmStage; return '+census+'.visible.sort()');
      expect.same(oldSky,[...rival.beasts,...rival.hallows].map(x=>x.Struct.id).sort(),'no visitor listed as a resident');
      await sleep(900);
      await page.screenshot(c.evidencePath('full-sky.png'));
      const pl=w.planets.get(rival.planetId);
      Object.assign(pl.Planet,{locationListStart:'',locationListCount:'0'});
      Object.assign(w.fleets.get(guest.fleetId),{status:'onStation',locationId:guest.planetId});
      await refresh();
      await page.waitFor(`!!document.querySelector('${send}')`);
      await page.clickSel(send);
      await page.waitFor("!!document.querySelector('.veil [role=dialog]')");
      const fleet=w.fleets.get(rival.fleetId);
      fleet.locationId='';
      const replacement=grantIsle(w,rival.pid);
      await refresh();
      await page.waitFor(`${row}.planetId==='${replacement}' && ${census}.visible.length===2`,{what:'only the warband followed'});
      expect.ok(await page.eval('window.__wyrmStage===window.keepAtlas'), 'the old chart remains live');
      await page.clickSel('.veil button',{text:'Send warband'});
      await page.waitFor("document.querySelector('#heralds')?.innerText.includes('Choose your destination again')",{what:'stale destination declined'});
      expect.eq(ctx.ledger.broadcasts,count,'no ride into a stale sky');
      expect.same(await page.eval(census+'.visible.sort()'),rival.beasts.map(x=>x.Struct.id).sort(),'no hallow transferred onto new land');
      await page.screenshot(c.evidencePath('new-claim.png'));
      expect.noErrors(page.errors(ALLOW));
    } finally {
      w.planets.delete(rival.planetId);
      removeWarden(w,rival.pid); removeWarden(w,guest.pid);
    }
  });

  await t.test('Atlas keeps older routes and a late home in one stable sky', 'S1', async () => {
    const w=sky.w, me=w.players.get(sky.me.pid).Player, old=me.hidden;
    const elder=addWarden(w,{name:'Windsong',hidden:true,beasts:[[1]],hallows:[[14]]});
    try {
      // Not on the recent page. Both are still accessible by a known id.
      me.hidden=true;
      await openGame(page,ctx.app.url,'#/atlas/'+elder.pid);
      await awake(page);
      const chosen=census+'.isles['+census+'.selected]';
      await page.waitFor(chosen+'?.id==='+JSON.stringify(elder.pid)+' && '+census+'.visible.length===2',{what:'the older road opens its destination'});
      expect.ok(!await page.eval(findIsle(me.id)),'home initially omitted');
      await swear(page,me.id);
      await page.waitFor(findIsle(me.id)+'?.units?.some(u=>u.hidden)',{what:'the omitted home is read after the oath'});
      await awake(page);
      await page.eval('window.restingSky=document.querySelector(".stage canvas").__wyrmCtl');
      await sleep(1500);
      expect.ok(await page.eval('restingSky===document.querySelector(".stage canvas").__wyrmCtl'),'no repeated remount');
      expect.eq(await page.eval(chosen+'.id'),elder.pid,'signing in keeps the chosen hold');
      expect.eq(await page.eval(census+'.isles.length'),withIsle+1,'one new home, no duplicates');
      expect.noErrors(page.errors(ALLOW));
    } finally { me.hidden=old; removeWarden(w,elder.pid); }
  });

  await t.test('distant daily work follows the ledger day and stores follow public clears with no guild feed', 'S1', async () => {
    const L = ctx.ledger, w = sky.w;
    const {pid:id,planetId,fleetId,hallows} = addWarden(w, {ore:3,hallows:[[14]]});
    const delver = `book.record('${id}')?.units?.[0]`;
    await freshOrigin(page,ctx.app.url);
    try {
      await page.eval(`
        const { AtlasSurvey } = await import('/src/game/atlas.ts');
        const { live } = await import('/src/chain/live.ts');
        const { omenSight } = await import('/src/game/sight.ts');
        window.book = new AtlasSurvey(() => {});
        book.start([${JSON.stringify({id,planetId,fleetId})}]);
        window.stores = await omenSight(true);
        live.start();
      `);
      await page.waitFor(`${delver}?.offline===false && (await import('/src/chain/live.ts')).live.time>0`, {what:'first bell and awake Delver'});
      expect.eq(await page.eval(`stores.get('${id}').ore`),3,'initial stores');
      L.emitTx([{type:'EventGrid',key:'gridRecord',data:{attributeId:'0-'+id,value:'0'}}]);
      await page.waitFor(`stores.get('${id}').ore===0`, {what:'a public clearing'});
      hallows[0].structAttributes.status = String(ST.offline);
      const header = {height:String(w.height+1),time:new Date(Date.now()+86_400_000).toISOString()};
      L.broadcast({jsonrpc:'2.0', id:1, result:{ data:{type:'tendermint/event/NewBlock',value:{block:{header}}} }});
      await page.waitFor(delver+'?.offline===true', {what:'the unfinished rig sleeps without a separate transaction'});
    } finally {
      await page.recycle();
      removeWarden(w,id);
    }
  });

  await t.test('store pages follow the requested range, preserve clears and decline a looping ledger', 'S1', async () => {
    await freshOrigin(page, ctx.app.url);
    const got = await page.eval(`
      const s = await import('/src/game/sight.ts');
      const get = fetch;
      const pages = [];
      let bad = false;
      window.fetch = async (url,opts) => {
        const u = new URL(url);
        if (!u.pathname.endsWith('/grid')) return get(url,opts);
        const key = atob(u.searchParams.get('pagination.key'));
        pages.push(key);
        const [next, values] = {
          '0-1-': ['0-1-3', [['0-1-2', 3]]],
          '0-1-3': ['0-2-1', [['0-1-3', 4]]],
          '11-1-': ['11-2-1', [['11-1-3', 300]]],
        }[key];
        return Response.json({gridRecords:values.map(([attributeId,value])=>({attributeId,value:String(value)})),
          pagination:{ next_key:btoa(bad ? key : next) }});
      };
      try {
        const began = s.sightOrder(), map = await s.omenSight(true);
        const ok = pages.slice().sort();
        s.confirmSight('1-3',{ore:12},began);
        s.confirmSight('1-4',{ore:15},began);
        bad = true;
        const failed = await s.omenSight(true).then(()=>false,()=>true);
        return {ok, failed, three:map.get('1-3'), four:map.has('1-4')};
      } finally { window.fetch = get; }
    `);
    expect.same(got.ok,['0-1-','0-1-3','11-1-'], 'only pages containing the two wanted ranges');
    expect.ok(got.failed,'a looping continuation was rejected');
    expect.same(got.three,{ore:4,lastAction:300},'keep the last reliable totals when the page fails');
    expect.eq(got.four,false,'a stale profile cannot restore cleared stores');
  });

  await t.test('Atlas limits a dispersed sky, resumes where it stopped and cancels work on departure', 'S1', async () => {
    // Ten unrelated keys per hold, across the full page of 400, without
    // requiring a graphics device to render this deliberately sparse sky.
    const L = ctx.ledger, prev = L.world, w = newWorld(), next = w.id;
    w.next.struct = 10_000_000;
    w.next.planet = w.next.fleet = 1_000_000;
    w.id = kind => {
      if (kind === 'fleet' || kind === 'planet' || kind === 'struct') w.next[kind] += 100;
      return next(kind);
    };
    const keys = Array.from({ length:400 }, () => {
      const { pid:id, planetId, fleetId } = addWarden(w, { beasts:[[1],[2]], hallows:[[14],[15],[16],[17],[18],[19],[20],[21]] });
      return { id, planetId, fleetId };
    });
    // The prior signed-in page left a warden in storage. Importing the
    // survey can restore them and issue an unrelated full Hold read.
    await freshOrigin(page, ctx.app.url);
    try {
      L.world = w;
      await page.eval(`const { AtlasSurvey } = await import('/src/game/atlas.ts');
        window.probe = new AtlasSurvey(() => {});
        const get = fetch;
        window.requests = []; window.active = 0; window.peak = 0; window.stopped = 0;
        window.fetch = async (url, opts) => {
          if (!url.includes('/structs/')) return get(url,opts);
          requests.push(url); peak = Math.max(peak, ++active);
          opts.signal.addEventListener('abort', () => stopped++);
          try { return await get(url,opts); } finally { active--; }
        };
        probe.start(${JSON.stringify(keys)});
        probe.prioritize(['1-400']);`);
      const result = async () => {
        await page.waitFor('!probe.summary().busy', { what:'end of bounded batch' });
        return page.eval('({ ...probe.summary(), peak, calls:requests.length, distinct:new Set(requests).size })');
      };
      const first = await result();
      expect.eq(first.total,400,'the full roster participates');
      expect.ok(first.limited && first.charted < 400,'unfinished islands remain unknown');
      expect.lte(first.calls,72,'hard cap on the initial background reading');
      expect.lte(first.peak,2,'two request streams at most');
      expect.eq(await page.eval('probe.record("1-400").units.length'),10,'a filtered hold gets first turn');
      expect.eq(await page.eval('probe.record("1-399").units'),null,'unread is different from vacant');
      await sleep(1300);
      expect.eq(await page.eval('requests.length'),first.calls,'no idle polling');
      await page.eval('probe.prioritize(["1-399"]); probe.more()');
      const nextPass = await result();
      expect.lte(nextPass.calls-first.calls,72,'continuations are bounded too');
      expect.eq(nextPass.calls,nextPass.distinct,'continuation reuses successful reads');
      expect.ok(nextPass.charted > first.charted && await page.eval('probe.record("1-399").complete'),'progress and fresh priority');
      L.faults.latencyMs=900;
      await page.eval('probe.more()');
      await page.waitFor('active > 0',{what:'a page in flight'});
      const count = await page.eval('probe.dispose(); return requests.length');
      await sleep(1100);
      expect.ok(await page.eval('stopped > 0 && active === 0'),'in-flight page cancelled');
      expect.eq(await page.eval('requests.length'),count,'no new pages after disposal');
    } finally { L.faults.latencyMs = 0; L.world = prev; await page.recycle(); }
  });

  await t.test('the Leyweave distinguishes an empty sky from a returning warden still being read', 'S1', async (c) => {
    const L = ctx.ledger, prev = L.world, before = L.broadcasts || 0;
    const { w, me } = ctx.worldLib.standardSky(L.lcdUrl);
    const wells = w.reactors;
    w.reactors = new Map();
    // Someone without a shrine can still have a tithe. Its read must not
    // depend on the shrine being present, or on entering the page twice.
    w.players.get(me.pid).Player.substationId = '';
    w.anyAddressPlayer = me.pid;
    L.world = w;
    try {
      await openGame(page, ctx.app.url, '#/leyweave', { viewport: { width: 390, height: 844, mobile: true } });
      await awake(page);
      await page.waitFor(`/No wellsprings/.test(document.querySelector('.well-cards').innerText)`, { what: 'a successful empty read' });
      const text = await page.eval(`document.querySelector('.ley-main').innerText`);
      expect.eq(text.match(/Your leyweave/gi)?.length, 1, 'one personal heading');
      expect.includes(text, 'Swear the oath', 'an invitation for a visitor');
      await page.waitFor(`!document.getElementById('boot')`, { what: 'the opening fade to finish' });
      await page.screenshot(c.evidencePath('empty-leyweave.png'));
      w.reactors = wells;
      await page.clickSel('.well-cards button', { text: 'Refresh' });
      await page.waitFor(`document.querySelector('.well-actions .btn')`, { what: 'wells after refreshing' });
      await page.eval(`window.scrollTo(0, 0); document.querySelector('.ley-page').scrollTop = 0`);
      // Let public reads finish first. Release the warden and their tithes
      // separately so neither assertion depends on how fast a frame draws.
      await page.eval(`
        const get = window.fetch;
        const hold = new Promise(resolve => { window.releaseHold = resolve; });
        const tithes = new Promise(resolve => { window.releaseTithes = resolve; });
        window.fetch = async (url, options) => {
          const path = new URL(url, location.href).pathname;
          if (path === '/structs/player/${me.pid}') await hold;
          if (path === '/structs/infusion') await tithes;
          return get(url, options);
        };
        const { wallet } = await import('/src/wallet/wallet.ts');
        await wallet.createInstant();
        await wallet.resolvePlayers();
      `);
      await page.waitFor(`/Reading your hold/.test(document.querySelector('.ley-summary').innerText)`, { what: 'the bound warden' });
      await page.screenshot(c.evidencePath('waiting-leyweave.png'));
      await page.clickSel('.well-actions .btn');
      await page.waitFor(`/Reading your hold/.test(document.querySelector('#heralds').innerText)`, { what: 'a premature tithe explained' });
      expect.ok(!/Swear the oath|No warden/.test(await visibleText(page)), 'no new oath while the hold loads');
      await page.eval('window.releaseHold()');
      await page.waitFor(`document.querySelector('.ley-meter')`, { what: 'mana while the tithes load' });
      expect.ok(!/tithed nothing/.test(await visibleText(page)), 'a missing answer is not a zero balance');
      await page.eval('window.releaseTithes()');
      await page.waitFor(`/Your tithe: 2/.test(document.querySelector('.well-cards').innerText)`, { what: 'the returning warden’s tithe' });
      expect.eq(L.broadcasts || 0, before, 'no rite sent while reading');
      expect.noErrors(page.errors(ALLOW), 'console');
    } finally { L.world = prev; await page.recycle(); }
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
      // The new balance can arrive before the previous tithe’s receipt.
      // The wellspring offers Unbind again only when that rite has settled.
      const unbind = 'button[aria-label="Unbind your tithe from The First Hearth"]';
      await page.waitFor(`document.querySelector(${JSON.stringify(unbind)})`, { what: 'the wellspring ready for another rite', timeout: 25000 });
      const tx = await sealed(async () => {
        await page.clickSel(unbind);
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
    await page.clickSel('.codex-find input');
    await page.type('storm gryphon');
    const found = await page.eval(`[...document.querySelectorAll('.codex-beast')].filter(a => a.getClientRects().length).map(a => a.textContent)`);
    expect.eq(found.join(), 'Storm Gryphon', 'a search leaves the matching bestiary link');
    await page.clickSel('.codex-find button');
    expect.eq(await page.eval(`document.querySelectorAll('.codex-beast .beast-portrait').length`), 22, 'every beast and hallow has a likeness');
    expect.eq(await page.eval(`document.querySelectorAll('.codex tbody tr[hidden]').length`), 0, 'clearing search restores every row');
    expect.eq(await page.eval(`document.querySelectorAll('#app canvas').length`), 0, 'the book needs no 3D scene');
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('the Gate: title, oath, real wardens abroad and a playable trial', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/');
    await awake(page);
    await page.waitFor(`document.querySelectorAll('.visitors a').length > 0`, { what: 'the wardens', timeout: 20000 });
    const r = await page.eval(`({ h1: document.querySelector('h1').textContent, moves: document.querySelector('.gate-motto').textContent, enter: document.querySelector('[data-tut=begin]').textContent, wardens: document.querySelectorAll('.visitors a[href*="hold"]').length, count: document.querySelector('.visitor-count').textContent })`);
    expect.eq(r.h1, 'Wyrmhodl', 'title');
    expect.eq(r.moves, 'Bind beasts. Brew alpha. Hold the sky.', 'three moves');
    expect.includes(r.enter, 'Swear the oath', 'the stranger’s call');
    expect.gte(r.wardens, withIsle, 'links to the wardens’ holds');
    expect.includes(r.count, String(withIsle), 'the count');
    await page.screenshot(c.evidencePath('gate.png'));
    const seen = await lookAtStage(page); expect.ok(seen.mean > 12, 'sky lit');
    await page.clickSel('.gate-options a');
    await page.waitFor(`document.querySelectorAll('.in-trial .trial-answer').length >= 2`, { what: 'opening challenge' });
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('a slow tithe waits for its receipt and reports it once, off the battlefield', 'S1', async c=>{
    const L=ctx.ledger, previous=L.onBroadcast;
    const before=L.broadcasts, key='[data-key="tithe:'+hearthWell.id+'"]';
    const account = sky.w.infusions.find(i => i.destinationId === hearthWell.id && i.playerId === sky.me.pid);
    const fuel = account.fuel;
    let held;
    try {
      await openGame(page,ctx.app.url,'#/leyweave',{sworn:true,playerId:sky.me.pid,viewport:{width:390,height:844,mobile:true}});
      await awake(page);
      await page.waitFor(`!!document.querySelector('${key}')`);
      L.onBroadcast=(hash,raw)=>{
        previous?.(hash,raw);
        if (!readTx(raw).msgs.some(m=>m.type.endsWith('MsgReactorInfuse'))) return;
        held=[hash,L.txs.get(hash)];
        L.txs.delete(hash);
      };
      await page.clickSel(key);
      await page.waitFor("!!document.querySelector('#tithe-amt')");
      await page.eval("const i=document.querySelector('#tithe-amt'); i.value='1'; i.dispatchEvent(new Event('input',{bubbles:true}))");
      await page.clickSel('.veil .btn.gold');
      await page.waitFor("!!document.querySelector('.well-actions[role=status]')",{what:'pending at that wellspring'});
      for(let n=0;n<60 && !held;n++) await sleep(150);
      expect.ok(held,'one pending tithe');
      await sleep(750);
      expect.ok(!await page.eval(`!!document.querySelector('${key},.herald.receipt') || /alpha sinks/i.test(document.querySelector('#heralds')?.textContent)`),'no second button or early celebration');
      await page.screenshot(c.evidencePath('pending-tithe.png'));
      account.fuel = '3000000';
      L.txs.set(held[0],{...held[1],height:sky.w.height});
      await page.waitFor("document.querySelector('.herald.receipt')?.textContent.includes('Tithed 1 alpha')",{what:'one confirmed tithe'});
      expect.eq(await page.eval("document.querySelectorAll('.herald.receipt').length"),1,'one announcement');
      await page.waitFor("document.querySelector('.well-cards').innerText.includes('Your tithe: 3')",{what:'the new total without leaving Leyweave'});
      await page.eval(`(await import('/src/core/nav.ts')).go('/skirmish/${sky.foe.pid}')`);
      await page.waitFor("!!document.querySelector('.sk-hud')");
      expect.ok(!await page.eval("!!document.querySelector('.herald.receipt')"), 'old news clears when the player moves on');
      expect.eq(L.broadcasts,before+1,'one broadcast');
    } finally {
      account.fuel = fuel;
      L.onBroadcast=previous;
      if (held && !L.txs.has(held[0])) L.txs.set(held[0],held[1]);
    }
  });
  await t.test('the Atlas ride warns about the exposed Hold, can be declined and follows one confirmed move', 'S1', async c => {
    const before = ctx.ledger.broadcasts || 0;
    await openGame(page,ctx.app.url,'#/atlas',{sworn:true,playerId:sky.me.pid,viewport:{width:390,height:844,mobile:true}});
    await awake(page);
    await page.waitFor(`[...document.querySelectorAll('[data-tut=atlas] .item')].some(b=>b.textContent.includes('Hoarder'))`);
    await page.eval(`[...document.querySelectorAll('[data-tut=atlas] .item')].find(b=>b.textContent.includes('Hoarder')).click()`);
    await page.waitFor(`!!document.querySelector('.atlas-expand')`);
    const button = '[data-key="ride-only"]';
    const ctl = "document.querySelector('.stage canvas').__wyrmCtl";
    // The phone returns to the top of the island when the selection changes.
    // Wait for the reveal before scrolling the dispatch button into view.
    await page.waitFor(`scrollY===0 && !document.querySelector('[aria-label="Chosen isle"]').getAnimations().some(a=>a.playState==='running')`);
    await page.clickSel(button);
    await page.waitFor(`!!document.querySelector('.veil [role=dialog]')`,{what:'the dispatch warning'});
    const warning=await page.eval(`document.querySelector('.veil [role=dialog]').innerText`);
    for (const text of ['unguarded', '2 sheaves', 'Wounds never mend']) expect.includes(warning,text,'ride warning');
    expect.eq(await page.eval("document.activeElement.innerText"),'Stay here','the safe answer is focused');
    await page.key('Tab', {code:'Tab'});
    expect.eq(await page.eval("document.activeElement.innerText"),'Send warband','focus wraps inside the warning');
    await page.key('Tab', {code:'Tab'});
    expect.eq(await page.eval("document.activeElement.innerText"),'Stay here','focus returns to the safe answer');
    await page.screenshot(c.evidencePath('ride-confirm.png'));
    await page.key('Escape');
    await page.waitFor(`!document.querySelector('.veil')`);
    expect.eq(ctx.ledger.broadcasts || 0,before,'no ride on Escape');
    await page.clickSel(button);
    await page.clickSel('.veil button',{text:'Send warband'});
    await page.waitFor(ctl+'.census().riding',{what:'ride animation after the move lands'});
    expect.eq(ctx.ledger.broadcasts,before+1,'one ride');
    const move = await page.eval(`(await import('/src/wallet/queue.ts')).txq.jobs.find(j=>j.msgs.some(m=>m.typeUrl.endsWith('MsgFleetMove')))`);
    expect.eq(move.status,'success','the ledger accepted the move before takeoff');
    expect.eq(move.msgs[0].value.destinationLocationId,sky.crowd.planetId,'right island');
    await sleep(1500);
    await page.screenshot(c.evidencePath('ride-flight.png'));
    await page.waitFor('!'+ctl+'.census().riding',{what:'the flight to end'});
    expect.eq(await page.eval('scrollY'),0,'the destination is in sight');
    expect.ok(!await page.eval("!!window.__wyrmStage.scene.getObjectByName('riding Wyrm')"),'the rider retired');
    await page.clickSel('.world-home');
    await page.waitFor(ctl+'.census().selected===-1');
    expect.ok(!await page.eval("!!document.querySelector('.atlas-expand')"),'left the inspected card');
    expect.noErrors(page.errors(ALLOW));
  });
  await page.close();
}
