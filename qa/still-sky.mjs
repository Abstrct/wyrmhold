/* Run with node qa/still-sky.mjs. This browser has no WebGL at all,
 * including software acceleration. Check the same actions in the panels
 * with a previously saved camera-only preference on a phone and desktop. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, sleep, QUIET } from './lib/game.mjs';

const out='qa/reports/still-sky';
mkdirSync(out,{recursive:true});
const ledger=new Ledger(null);
await ledger.start({blockMs:2000});
const sky=standardSky(ledger.lcdUrl);
ledger.world=sky.w;
sky.w.anyAddressPlayer=sky.me.pid;
const app=await startApp({port:5581,lcdUrl:ledger.lcdUrl,wsUrl:ledger.wsUrl});
let browser;
try {
  browser=await launchChrome({extraArgs:['--disable-gpu','--disable-webgl']});
  const page=await browser.newPage();
  async function visible(q) {
    await page.waitFor(`!!document.querySelector(${JSON.stringify(q)})?.offsetWidth`,{what:q});
  }
  const shots=async width=>{
    const viewport={width,height:width>900?900:width>540?390:844,mobile:width<900};
    const shot=async label=>{
      await sleep(520);
      await page.screenshot(out+'/'+width+'-'+label+'.png');
      assert.equal(await page.eval('document.documentElement.scrollWidth>innerWidth+1'),false,'horizontal overflow '+label);
      console.log(width,label);
    };
    const route=async (name,path=name)=>{
      await openGame(page,app.url,'#/'+path,{sworn:true,playerId:sky.me.pid,viewport,
        storage:{...QUIET,['wyrmhold.world.'+name]:'1'}});
      await page.waitFor("!!document.querySelector('.stage.no-world') && !document.body.classList.contains('world-view')",{what:'fallback '+name});
      assert.equal(await page.eval("!!document.querySelector('.world-btn')?.offsetWidth"),false,name+' camera hidden');
      await visible('.topbar');
      await shot(name);
    };
    await route('hold');
    await visible('.hold-screen .item');
    await page.clickSel('.hold-screen .item');
    await shot('focus');
    await route('atlas','atlas/'+sky.foe.pid);
    await visible('.atlas-expand');
    await page.clickSel('.atlas-expand');
    await visible('.atlas-piece');
    await page.clickSel('.atlas-piece');
    await visible('.atlas-piece[aria-pressed=true]');
    await shot('scout');
    await route('skirmish','skirmish/'+sky.foe.pid);
    await visible('.strike-panel');
    assert.equal(await page.eval("!!document.querySelector('[aria-label=\"Camera view\"]')?.offsetWidth"),false,'no unusable camera controls');
    await route('bestiary');
    await visible('.folio-portrait .beast-portrait');
    assert.equal(await page.eval("!!document.querySelector('.folio-summon')?.offsetWidth"),false,'no summoning veil');
    await visible('.folio-trial');
    await route('trial','bestiary/trial');
    await visible('.trial-answers button');
    await page.clickSel('.trial-answers button');
    await visible('.trial-next');
    await route('leyweave');
    await visible('.ley-summary');
    assert.equal(ledger.broadcasts||0,0,'no transaction');
  };
  for (const width of process.argv.length>2 ? process.argv.slice(2).map(Number) : [390,1440,844]) await shots(width);
  await page.close();
} finally {
  await browser?.close();
  await app.stop();
  await ledger.stop();
}
process.exit(0);
