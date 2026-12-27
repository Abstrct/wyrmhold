/* Optional WebKit playthrough with a local mock realm. Supply Playwright
 * externally so neither the game nor the other QA suites depend on it.
 *   WY_PLAYWRIGHT=/absolute/path/to/playwright/index.mjs node qa/webkit.mjs 390x844 1440x900
 */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { startApp } from './lib/app.mjs';
import { QUIET } from './lib/game.mjs';

const { webkit } = await import(process.env.WY_PLAYWRIGHT || 'playwright');
const panels = process.argv.includes('--no-webgl');
const sizes = process.argv.slice(2).filter(arg => arg !== '--no-webgl');
if (!sizes.length) sizes.push('390x844', '1440x900');
await mkdir('qa/reports', { recursive: true });
const dir = await mkdtemp('qa/reports/webkit-');
const ledger = await new Ledger(null).start({ blockMs: 3000 });
const sky = standardSky(ledger.lcdUrl);
sky.w.anyAddressPlayer = sky.me.pid;
ledger.world = sky.w;

let browser, app;
async function play(size) {
  assert.match(size, /^\d+x\d+$/);
  const [width, height] = size.split('x').map(Number);
  const mobile = Math.min(width,height) < 560;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
  });
  const page = await context.newPage();
  const timeout = setTimeout(() => void context.close().catch(() => {}), 180000);
  try {
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message.slice(0,200)));
    page.on('console', msg => {
      if (panels && msg.text().includes('Error creating WebGL context.')) return;
      if (msg.type() === 'error') errors.push(msg.text().slice(0,200));
    });
    if (panels) {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
          return String(kind).includes('webgl') ? null : original.call(this, kind, ...args);
        };
      });
    } else {
      // On a cold WebKit worker even an empty canvas can lose its context
      // before the first frame. Diagnose that separately from game startup.
      await page.setContent('<canvas width="64" height="64"></canvas>');
      const driver = await page.evaluate(async () => {
        const gl = document.querySelector('canvas').getContext('webgl2');
        if (!gl) return 'WebGL 2 unavailable';
        const healthy = () => !gl.isContextLost() &&
          gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT)?.precision > 0;
        if (!healthy()) return 'WebGL unavailable on first use';
        await new Promise(resolve => setTimeout(resolve,1500));
        return healthy() ? 'ready' : 'WebGL lost before navigation';
      });
      assert.equal(driver, 'ready', 'Cold WebKit graphics check · ' + driver);
    }
    await page.addInitScript(settings => {
      for (const [key,value] of Object.entries(settings)) localStorage.setItem(key,value);
    }, QUIET);
    const shot = async (name, delay = 1250) => {
      await page.waitForFunction(() => !document.querySelector('.stage') || document.querySelector('canvas.awake,.stage.no-world'));
      await page.waitForTimeout(delay);
      const check = await page.evaluate(async () => {
        await document.fonts.ready;
        return {
          width: document.body.scrollWidth,
          masked: !!document.querySelector('.veil,#words,.seed,input[type=password]'),
          flat: !!document.querySelector('.stage.no-world')
        };
      });
      assert.ok(!check.masked, 'Skip any sensitive or interrupted view');
      assert.deepEqual(errors, []);
      if (!panels) assert.ok(!check.flat, name + ' lost WebGL');
      else if (['hold','atlas','inspect','skirmish'].includes(name)) {
        assert.ok(check.flat, name + ' lost the fallback');
        assert.equal(await page.locator('.world-btn:visible').count(), 0);
      }
      assert.ok(check.width <= width+1, name + ' overflowed');
      assert.equal(ledger.broadcasts, 0, 'only browsing');
      await page.screenshot({ path: dir + '/' + size + '-' + name + '.png' });
      console.log(size, name);
    };
    const go = async route => {
      await page.evaluate(path => { location.hash = '#/' + path; }, route);
      await page.waitForFunction(name => document.body.dataset.route === name, route.split('/')[0] || 'gate');
    };
    const press = item => mobile ? item.tap() : item.click();
    await page.goto(app.url+'#/hold');
    await page.waitForSelector('.hold-screen');
    await shot('guest');
    await page.evaluate(async () => {
      const { wallet } = await import('/src/wallet/wallet.ts');
      await wallet.createInstant();
      await wallet.resolvePlayers();
    });
    await page.waitForSelector('.roster-panel .item');
    await shot('hold', 2500);
    await press(page.locator('.roster-panel .item').first());
    if (!panels) await page.waitForSelector('.hold-back');
    await shot('portrait');
    await go('atlas');
    const select = pid => press(page.locator('[aria-label="Wardens"] [data-key="'+pid+'"]'));
    await page.waitForSelector('[aria-label="Wardens"] .item');
    await shot('atlas');
    await select(sky.foe.pid);
    await page.waitForSelector('.atlas-expand');
    await shot('inspect');
    await press(page.locator('.atlas-expand'));
    await press(page.locator('.atlas-piece[aria-label^="Barrow Vault"]'));
    await page.waitForSelector('.atlas-piece[aria-pressed=true]');
    await shot('vault');
    await select(sky.crowd.pid);
    await shot('crowd');
    if (!panels) {
      await press(page.locator('[aria-label="Look at the world"]'));
      await shot('panorama');
      await press(page.locator('[aria-label="Show panels"]'));
    }
    for (const route of ['skirmish/'+sky.foe.pid, 'leyweave', 'bestiary/7', 'grimoire', '']) {
      await go(route);
      await shot(route.split('/')[0] || 'gate');
    }
  } finally {
    clearTimeout(timeout);
    await context.close();
  }
}
try {
  app = await startApp({ lcdUrl:ledger.lcdUrl, wsUrl:ledger.wsUrl });
  browser = await webkit.launch();
  console.log(dir, 'WebKit', browser.version(), panels ? 'panels only' : '3D');
  for (const size of sizes) await play(size);
} finally {
  await browser?.close();
  await app?.stop();
  await ledger.stop();
}
process.exit(0);
