/** Rerender the live screens against one local sky.
 * Run node qa/lookbook.mjs [--gpu] [--retina] [1440x900 390x844 ...]
 * No receipts or recovery screens are opened. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, go, awake, sleep, ALLOW } from './lib/game.mjs';

const args=process.argv.slice(2), sizes=args.filter(s=>/^\d+x\d+$/.test(s));
if (!sizes.length) sizes.push('1440x900','390x844');
await mkdir('qa/reports',{recursive:true});
const dir=await mkdtemp('qa/reports/lookbook-');
console.log(dir);
const ledger=await new Ledger(null).start({blockMs:4000});
const sky=standardSky(ledger.lcdUrl);
ledger.world=sky.w;
sky.w.anyAddressPlayer=sky.me.pid;
const app=await startApp({lcdUrl:ledger.lcdUrl,wsUrl:ledger.wsUrl});
let browser;
try {
  browser=await launchChrome({gpu:args.includes('--gpu')});
  const page=await browser.newPage();
  for (const size of sizes) {
    const [width,height]=size.split('x').map(Number);
    const viewport={width,height,mobile:Math.min(width,height)<=560,scale:args.includes('--retina')?2:1};
    async function shot(name,wait=1300) {
      await awake(page);
      await sleep(wait);
      await page.eval('await document.fonts.ready;return true');
      assert.ok(!await page.eval("!!document.querySelector('.veil, #words, input[type=password], .seed')"));
      assert.equal(ledger.broadcasts,0);
      assert.deepEqual(page.errors(ALLOW),[]);
      await page.screenshot(dir+'/'+size+'-'+name+'.png');
      console.log(size,name);
    }
    async function scene(route,name) {
      await go(page,'#/'+route);
      await page.waitFor('document.body.dataset.route==='+JSON.stringify(route.split('/')[0]));
      await shot(name || route);
    }
    await openGame(page,app.url,'#/',{viewport});
    await shot('gate');
    await scene('bestiary/trial','practice');
    await openGame(page,app.url,'#/hold',{viewport,sworn:true,playerId:sky.me.pid});
    await shot('hold',2600);
    await scene('skirmish/'+sky.foe.pid,'skirmish');
    await scene('atlas');
    await page.waitFor("!!document.querySelector('.map-name:not([hidden])')");
    const pick=pid=>page.clickSel('[aria-label="Wardens"] .item[data-key="'+pid+'"]');
    await pick(sky.foe.pid);
    await page.waitFor("!!document.querySelector('.atlas-expand')");
    await shot('inspect');
    await page.clickSel('.atlas-expand');
    await page.clickSel('.atlas-piece[aria-label^="Barrow Vault"]');
    await shot('vault');
    await pick(sky.crowd.pid);
    await shot('crowd');
    await page.clickSel('[aria-label="Look at the world"]');
    await shot('panorama');
    await page.key('Escape');
    await scene('leyweave');
    await scene('bestiary/1','bestiary');
    await scene('grimoire');
  }
} finally {
  await browser?.close();
  await app.stop();
  await ledger.stop();
}
process.exit(0);
