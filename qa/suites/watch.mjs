/* A tiny shrine in the isolated QA ledger. Expose the public roster routes,
 * simulate line ownership and collect proposals before any signature. */
import { expect } from '../lib/report.mjs';
import { openGame, go, sleep, ALLOW } from '../lib/game.mjs';
import { raid } from '../lib/world.mjs';

export default async function (t, ctx) {
  const p = await ctx.newPage();
  const { me, w, fill, guilds: { hearth } } = ctx.sky;
  const target = fill[0].pid;
  const shrine = w.substations.get(hearth.subId);
  const recipient = w.players.get(target);
  const donor = w.players.get(me.pid);
  Object.assign(shrine.gridAttributes, { capacity: '4000000', load: '400000', connectionCount: '4', connectionCapacity: '800000', connectionCapacityMaximum: '0' });
  Object.assign(recipient.gridAttributes, { capacity: '0', load: '0', structsLoad: '980000', connectionCapacity: '10000000' });
  Object.assign(donor.gridAttributes, { capacity: '5200000', load: '1000000', structsLoad: '1000000' });
  const before = ctx.ledger.broadcasts;
  const api = ctx.ledger.guildApi;
  let rosterReads = 0;
  ctx.ledger.guildApi = function (gid, path, method, body, res) {
    const endpoint = 'api/guild/' + gid;
    if (method !== 'GET' || ![endpoint + '/roster', endpoint + '/members/count'].includes(path)) {
      return api.call(this, gid, path, method, body, res);
    }
    const members = [...w.players.values()].filter(v => v.Player.guildId === gid)
      .map(({ Player: v }) => ({ id: v.id, guild_id: gid, username: v.name }));
    const all = path.endsWith('/roster');
    if (all) rosterReads++;
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ success: true, data: all ? members : { count: String(members.length) } }));
  };
  const wait = selector => p.waitFor('!!document.querySelector(' + JSON.stringify(selector) + ')', { what: selector, timeout: 10000 });
  const type = (selector, text) => p.eval(`const f=document.querySelector(${JSON.stringify(selector)}); f.value=${JSON.stringify(text)}; f.dispatchEvent(new Event('input',{bubbles:true}));`);
  const approve = async () => { await wait('.veil [role=dialog]'); await p.clickSel('.veil [role=dialog] button:not([data-dismiss])'); };
  const sent = () => p.eval('window.__watch.sent');

  await t.test('a visitor sees verified draw, exact shrine split and the mobile roll', 'S1', async c => {
    await openGame(p, ctx.app.url, '#/coven/' + target, { viewport: { width: 1366, height: 900 } });
    await wait('.lw-amount');
    await wait('.lw-list:not([aria-busy]) .lw-row');
    expect.eq(await p.eval("document.querySelector('.lw-amount').value"), '800', 'covering 180 per hold requires 800');
    expect.ok(await p.eval("document.querySelector('.lw-projection').innerText.includes('800 → 980') && document.querySelector('.lw-projection').innerText.includes('784')"), 'another hold reduces the share');
    expect.ok(await p.eval("!document.querySelector('.lw-check') && document.querySelectorAll('.lw-row').length<=6"), 'public forecast and bounded first page');
    expect.eq(rosterReads, 0, 'no full roster on entry');
    await p.waitFor("!document.querySelector('#boot') || getComputedStyle(document.querySelector('#boot')).visibility==='hidden'", { what: 'boot fade complete' });
    await p.eval('await document.fonts.ready');
    await p.screenshot(c.evidencePath('watch.png'));
    await type('.lw-amount', '0.0001');
    expect.eq(await p.eval("document.querySelector('.lw-amount').getAttribute('aria-invalid')"), 'true', 'refuse amounts finer than the ledger');
    await p.clickSel('.lw-input button');
    for (const [width, height] of [[390,844],[844,390],[320,568],[768,1024]]) {
      await p.setViewport(width, height, { mobile: true });
      await sleep(220);
      await p.screenshot(c.evidencePath('watch-' + width + '.png'));
      const misses = await p.eval(`[...document.querySelectorAll('.lw :is(input,select,button,a)')].filter(x=>{const r=x.getBoundingClientRect();return r.width&&(r.left < -1 || r.right>innerWidth+1 || r.height<42)}).map(x=>[x.textContent,x.offsetWidth,x.offsetHeight])`);
      expect.eq(misses.length, 0, width + ' × ' + height + ' controls in bounds', misses);
    }
    await p.clickSel('.lw-expand');
    await wait('.lw-roll input');
    expect.eq(rosterReads, 1, 'one complete roll requested');
    await type('.lw-roll input', 'Ysmay');
    await p.waitFor("document.querySelector('.lw-list').innerText.includes('No matching wardens')", { what: 'a different coven is excluded', timeout: 5000 });
    await type('.lw-roll input', 'Testwarden');
    await wait('.lw-row[data-warden="' + me.pid + '"]');
    await p.clickSel('.lw-row');
    await p.waitFor("document.querySelector('.lw-heading').innerText.includes('Testwarden')", { what: 'selecting a warden' });
    expect.noErrors(p.errors(ALLOW), 'console');
  });

  await t.test('the split rounds down, the rescue rounds up, and caps and incomplete records stop unsafe forecasts', 'S1', async () => {
    await openGame(p, ctx.app.url, '#/coven/' + target);
    await wait('.lw-amount');
    const checks = await p.eval(`
      const {readWatcher,projectShare,manaNeeded,manaText,parseMana}=await import('/src/game/watch.ts');
      const w=await readWatcher(${JSON.stringify(target)});
      const s=w.shrine;
      let exact=true;
      for(const connections of [1n,2n,17n,500n]){
        for(let capacity=0n;capacity<31n;capacity++){
          const model={...s,connections,capacity,load:7n};
          model.share=projectShare(model,0n);
          const need=model.share+3n;
          const cost=manaNeeded(model,need);
          if(cost===null || projectShare(model,cost)<need || projectShare(model,cost-1n)>=need)exact=false;
        }
      }
      const huge=18446744073709551615n;
      return [exact,parseMana(manaText(huge,false))===huge,parseMana('18446744073709551.616')===null,
        projectShare({...s,cap:920000n},800000n)===920000n,manaNeeded({...s,cap:920000n},920001n)===null,
        projectShare({...s,cap:null},1n)===null,projectShare({...s,closing:true},1n)===null,
        manaNeeded({...s,share:s.share+1n},1001000n)===null,w.short===180000n];
    `);
    expect.ok(checks.every(Boolean), 'exact small and large readings, including a stale player share', checks);
    shrine.Substation.deletionPending = true;
    try {
      await p.clickSel('.lw-refresh');
      await p.waitFor("document.querySelector('.lw-details').textContent.includes('closing')", { what: 'a closing shrine is visible' });
      expect.ok(await p.eval("!document.querySelector('.lw-amount') && !document.querySelector('.lw-pledge')"), 'no aid to closing shrines');
    } finally { delete shrine.Substation.deletionPending; }
    expect.noErrors(p.errors(ALLOW), 'console');
  });

  await t.test('a reservation is separate from binding, changing power and reclaiming an unbound line', 'S0', async c => {
    raid(w, ctx.sky.foe.pid, target);
    await openGame(p, ctx.app.url, '#/coven/' + hearth.id, { viewport: { width: 390, height: 844, mobile: true }, sworn: true, playerId: me.pid });
    await p.eval(`
      const {txq}=await import('/src/wallet/queue.ts');
      const id=${JSON.stringify(me.pid)}, station=${JSON.stringify(hearth.subId)};
      const watch=window.__watch={sent:[],permissions:'33554431',lines:[], power:'800000'};
      const original=window.fetch;
      const respond=body=>Promise.resolve(Response.json(body));
      window.fetch=(url,opts)=>{
        const path=new URL(typeof url==='string'?url:url.url,location.href).pathname;
        if(path.startsWith('/structs/address/'))return respond({address:path.split('/').pop(),playerId:id,permissions:watch.permissions});
        if(path==='/structs/allocation_by_source/'+id)return respond({Allocation:[...watch.lines,
          {id:'6-7',controller:'1-10',sourceObjectId:id,type:'dynamic',destinationId:station},
          {id:'6-6',controller:id,sourceObjectId:id,type:'providerAgreement',destinationId:''},
          {id:'6-5',controller:id,sourceObjectId:id,type:'dynamic',destinationId:'4-99'}
        ],pagination:{next_key:null}});
        if(path==='/structs/allocation/6-9')return respond({Allocation:watch.lines[0],gridAttributes:{power:watch.power}});
        return original(url,opts);
      };
      txq.submit=async(msg,opts)=>{
        if(watch.changeAtSigning)watch.power='800001';
        await opts.beforeSign();
        watch.sent.push(msg);
        if(msg.typeUrl.endsWith('MsgAllocationCreate'))watch.lines=[{type:'dynamic',id:'6-9',sourceObjectId:id,controller:id,destinationId:''}];
        if(msg.typeUrl.endsWith('MsgSubstationAllocationConnect'))watch.lines[0].destinationId=station;
        if(msg.typeUrl.endsWith('MsgAllocationDelete'))watch.lines=[];
        return {height:1088};
      };
    `);
    await go(p, '#/coven/' + target);
    await wait('.lw-check');
    await wait('.lw-links [href*="/oaths/"][href*="' + target + '"]');
    await wait('.lw-links [href*="/muster/"][href*="' + recipient.Player.planetId + '"]');
    await p.clickSel('.lw-check');
    await wait('.lw-pledge:not(:disabled)');
    await type('.lw-amount', '4100');
    expect.ok(await p.eval("document.querySelector('.lw-pledge').disabled"), 'refuse an amount that would dim the donor');
    await p.clickSel('.lw-input button');
    await p.clickSel('.lw-pledge');
    await wait('.veil [role=dialog]');
    await p.screenshot(c.evidencePath('review.png'));
    await p.clickSel('.veil [data-dismiss]');
    expect.eq((await sent()).length, 0, 'cancel never submits');
    await p.clickSel('.lw-pledge');
    await p.eval("window.__watch.permissions='256'");
    await approve();
    await p.waitFor("document.querySelector('.lw-source [role=status]').textContent.includes('cannot bind')", { what: 'lost authority refuses the rite', timeout: 5000 });
    expect.eq((await sent()).length, 0, 'permissions checked again after review');
    await p.eval("window.__watch.permissions='33554431'");
    await p.clickSel('.lw-pledge');
    await approve();
    await wait('.lw-bind');
    const create = await sent();
    expect.eq(create.length, 1, 'never auto-connect');
    expect.eq(create[0].value.power, '800000', 'exact power in a personal line');
    expect.eq(create[0].value.sourceObjectId, me.pid, 'personal supply only');
    shrine.Substation.deletionPending = true;
    try {
      await p.clickSel('.lw-refresh');
      await p.waitFor("document.querySelector('.lw-details').textContent.includes('closing')", { what: 'shrine closes between approvals' });
      await p.clickSel('.lw-check');
      await wait('.lw-release:not(:disabled)');
      expect.ok(await p.eval("document.querySelector('.lw-bind').disabled"), 'a closing shrine cannot accept a reserved line');
      await p.clickSel('.lw-release');
      await approve();
      await p.waitFor("window.__watch.sent.length===2 && document.querySelector('.lw-source').innerText.includes('no unbound')", { what: 'release available despite shrine closure' });
    } finally { delete shrine.Substation.deletionPending; }
    await p.clickSel('.lw-refresh');
    await wait('.lw-amount');
    await p.clickSel('.lw-check');
    await wait('.lw-pledge:not(:disabled)');
    expect.ok((await sent())[1].typeUrl.endsWith('MsgAllocationDelete'), 'release one unbound line');
    await p.clickSel('.lw-pledge');
    await approve();
    await wait('.lw-bind');
    await p.setViewport(844,390,{mobile:true});
    await p.clickSel('.lw-bind');
    await wait('.veil [role=dialog]');
    await p.eval("(await import('/src/core/dom.ts')).toast('Mana reserved.', 'player', 2600)");
    await sleep(450);
    expect.ok(await p.eval(`(() => {
      const r=document.querySelector('.herald').getBoundingClientRect();
      return !document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.herald');
    })()`), 'a receipt cannot cover the terms of the next approval');
    await p.screenshot(c.evidencePath('landscape-approval.png'));
    await approve();
    await wait('.lw-pledge:not(:disabled)');
    expect.eq((await sent())[3].value.destinationId, hearth.subId, 'bind to the selected shrine only');
    await p.eval('window.__watch.changeAtSigning=true');
    await p.clickSel('.lw-pledge');
    await approve();
    await p.waitFor("document.querySelector('.lw-source [role=status]').textContent.includes('has changed')", { what: 'the final signing check sees a changed line', timeout: 5000 });
    expect.eq((await sent()).length,4,'changed line never submitted');
    await p.eval("window.__watch.changeAtSigning=false;window.__watch.power='800000'");
    await p.clickSel('.lw-pledge');
    await approve();
    await p.waitFor('window.__watch.sent.length===5', { what: 'increase an existing line' });
    const update = (await sent())[4];
    expect.ok(update.typeUrl.endsWith('MsgAllocationUpdate'), 'increase only a linked dynamic line');
    expect.eq(update.value.power, '1600000', 'the updated power is absolute');
    expect.eq(ctx.ledger.broadcasts, before, 'the fixture never broadcasts a rite');
    expect.noErrors(p.errors(ALLOW), 'console');
  });
  ctx.ledger.guildApi = api;
  await p.close();
}
