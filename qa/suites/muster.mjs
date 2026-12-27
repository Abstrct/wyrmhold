import {expect} from '../lib/report.mjs';
import {openGame, sleep, ALLOW} from '../lib/game.mjs';
import {raid} from '../lib/world.mjs';

export default async function(t,ctx) {
  const page=await ctx.newPage();
  const {me,foe,w}=ctx.sky;
  const patch=()=>w.planets.get(me.planetId).Planet;
  await t.test('the Muster Bell identifies the first hostile warband and drops a stale call','S0',async c=>{
    raid(w,foe.pid,me.pid);
    await openGame(page,ctx.app.url,'#/muster/'+me.planetId,{sworn:true,playerId:me.pid,viewport:{width:1440,height:900}});
    await page.waitFor("!!document.querySelector('.ms-raid button')",{what:'confirmed first raider'});
    expect.ok((await page.eval("document.querySelector('.ms-raid').innerText")).includes('Defend my isle'),'coven defence');
    for(const [width,height] of [[1440,900],[390,844],[844,320],[320,560],[768,1024]]) {
      await page.setViewport(width,height,{mobile:width<1400});
      await sleep(360);
      await page.screenshot(c.evidencePath('raid-'+width+'.png'));
      const out=await page.eval("const h=document.querySelector('.coven-hall'); return h.scrollWidth - h.clientWidth");
      expect.lte(out,1,'overflow at '+width);
    }
    const old=patch().locationListStart;
    patch().locationListStart='';
    await page.clickSel('.ms-raid button');
    await page.waitFor("!!document.querySelector('.ms-quiet')",{what:'standing down'});
    expect.eq(await page.eval('document.body.dataset.route'),'muster','stale call refused');
    patch().locationListStart=old;
    await page.clickSel('.ms-lead button');
    await page.waitFor("!!document.querySelector('.ms-raid button')");
    await page.clickSel('.ms-raid button');
    await page.waitFor("document.body.dataset.route==='skirmish'");
    expect.eq(await page.eval("new URLSearchParams(location.search).get('warden')"),foe.pid,'fight the right raider');
    expect.eq(ctx.ledger.broadcasts,0,'scouting is free');
    expect.noErrors(page.errors(ALLOW),'console');
  });
  await page.close();
}
