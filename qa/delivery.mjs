/** Exercise the bundled game on loopback. No dev transforms, live accounts or analytics.
 * From the project root run node qa/delivery.mjs [--nested] [--gpu]. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, preview } from 'vite';
import { freePort } from './lib/app.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { QUIET, sleep } from './lib/game.mjs';

const host = '127.0.0.1', port = await freePort(5620);
const base = process.argv.includes('--nested') ? '/isles/' : '/';
const url = 'http://' + host + ':' + port + base;
await mkdir('qa/reports', { recursive: true });
const dir = await mkdtemp('qa/reports/delivery-');
const outDir = resolve(dir, 'site');
const ledger = await new Ledger(null).start({ blockMs: 2000 });
let browser, server, child;
try {
  const sky = standardSky(ledger.lcdUrl);
  ledger.world = sky.w;
  Object.assign(process.env, {
    VITE_SITE_URL: url, VITE_LCD_URL: ledger.lcdUrl, VITE_RPC_WS_URL: ledger.wsUrl,
    VITE_GRASS_URL: 'off', VITE_RELAY_URL: 'off', VITE_DEFAULT_GUILD: '0-1',
  });
  const options = { mode: 'qa', build: { outDir }, logLevel: 'warn', envDir: false };
  await build(options);
  if (base === '/') {
    child = spawn(process.execPath, ['serve.mjs'], { env: { ...process.env, HOST: host, PORT: String(port), STATIC_DIR: outDir } });
    for (let i = 0; i < 60; i++) {
      if ((await fetch(url).catch(() => null))?.ok) break;
      await sleep(100);
    }
  } else {
    server = await preview({ ...options, preview: { host, port, strictPort: true, open: false } });
  }
  // Validate every released page, including those that only differ by creature.
  const siteMap = await readFile(outDir + '/sitemap.xml', 'utf8');
  const places = Array.from(siteMap.matchAll(/<loc>([^<]+)<\/loc>/g), match => match[1]);
  assert.ok(places.length >= 20);
  const assets = new Set();
  for (const place of places) {
    assert.ok(place.startsWith(url));
    const response = await fetch(place);
    assert.equal(response.status, 200, place);
    const html = await response.text();
    assert.ok(html.includes('rel="canonical" href="' + place + '"'), 'canonical ' + place);
    assert.doesNotMatch(html, /googletagmanager|\bstructs?\b/i);
    assert.ok(html.includes('class="lander"'));
    for (const [, src] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
      assert.ok(src.startsWith(base), src);
      if (!src.endsWith('/') && /\.[a-z\d]+$/i.test(src)) assets.add(src);
    }
    if (base === '/') assert.equal(response.headers.get('cache-control'), 'no-cache');
  }
  for (const asset of assets) {
    const res = await fetch(new URL(asset, url));
    assert.equal(res.status, 200, asset);
    assert.ok(!res.headers.get('content-type')?.includes('text/html'), asset);
    if (base === '/' && asset.startsWith('/assets/')) assert.match(res.headers.get('cache-control'), /immutable/);
  }
  console.log(dir, base, places.length, 'pages,', assets.size, 'linked files');
  browser = await launchChrome({ gpu: process.argv.includes('--gpu') });
  const page = await browser.newPage();
  const attempts = new Set(), failed = new Set();
  const check = (src) => {
    if (/^(https?|wss?):/.test(src) && ![url, ledger.lcdUrl + '/', ledger.wsUrl].some(root => src.startsWith(root))) attempts.add(new URL(src).origin + new URL(src).pathname);
  };
  page.on('Network.webSocketCreated', e => check(e.url));
  page.on('Network.requestWillBeSent', e => check(e.request.url));
  page.on('Network.responseReceived', ({response: r}) => {
    if (r.url.startsWith(url) && r.status >= 400) failed.add(r.url);
  });
  await page.send('Network.setCacheDisabled', { cacheDisabled: true });
  const restrict = (...extra) => page.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*', ...extra] });
  await restrict();
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.assign(localStorage,' + JSON.stringify(QUIET) + ')' });
  const foe = '?warden=' + sky.foe.pid;
  const ready = async (name) => {
    await page.waitFor("!document.querySelector('#boot') && document.body.dataset.route === " + JSON.stringify(name), { timeout: 18000, what: 'cold open ' + name });
    if (await page.eval("!!document.querySelector('.stage')"))
      await page.waitFor("!!document.querySelector('canvas.awake')", { timeout: 18000, what: 'world ' + name });
    await page.eval('await document.fonts.ready; return true');
    assert.deepEqual(page.exceptions, [], name);
    assert.deepEqual([...attempts], [], 'unexpected requests');
    assert.deepEqual([...failed], [], 'missing assets');
    assert.equal(await page.eval("document.documentElement.scrollWidth > innerWidth + 1"), false, name);
    assert.doesNotMatch(await page.eval('document.body.innerText'), /\bstructs?\b/i);
  };
  for (const link of ['', 'hold/' + foe, 'atlas/' + foe, 'skirmish/' + foe, 'leyweave/', 'grimoire/', 'bestiary/', 'bestiary/stone-troll', 'bestiary/trial',
    'brood/?challenge=stone','coven/','rookery/','muster/','eyrie/','oaths/','pacts/']) {
    const name = link.split('/')[0] || 'gate', small = ['atlas', 'bestiary', 'grimoire','brood','rookery','pacts'].includes(name);
    await page.setViewport(small ? 360 : 1280, small ? 740 : 800, { mobile: small });
    await page.goto(url + link);
    await ready(name);
    console.log(link, 'ready', await page.eval("Math.round(performance.now())"), 'ms');
    await sleep(name === 'atlas' ? 2600 : 650);
    await page.screenshot(dir + '/' + (link.split('/')[1]?.replace(/\?.*/, '') || name) + '.png');
  }
  await page.setViewport(320, 568, { mobile: true });
  // Hold back the application and the art independently. fonts.ready alone
  // misses the period where fallback glyphs and the camera must coexist.
  const deferred = new Set();
  page.on('Fetch.requestPaused', ({ requestId, resourceType }) => {
    deferred.add(resourceType);
    const delay = resourceType === 'Script' ? 1050 : 3100;
    setTimeout(() => page.send('Fetch.continueRequest', { requestId }).catch(() => {}), delay);
  });
  await page.send('Fetch.enable', { patterns: [
    { urlPattern: '*/assets/index-*.js' }, { urlPattern: '*.woff2' }, { urlPattern: '*.webp' },
  ] });
  await page.goto(url + 'atlas/' + foe, { waitLoad: false });
  await page.waitFor("!!document.querySelector('#boot-step') && document.readyState!=='loading'");
  await sleep(360);
  assert.equal(await page.eval("getComputedStyle(document.getElementById('boot')).visibility"), 'visible');
  await page.screenshot(dir + '/delayed-script.png');
  await page.waitFor("!!document.querySelector('canvas.awake') && !document.querySelector('#boot:not(.gone)')", {timeout:18000});
  await page.screenshot(dir + '/delayed-first-frame.png');
  await ready('atlas');
  await page.waitFor("!!document.querySelector('.atlas-expand')", {timeout:15000});
  await sleep(950);
  await page.screenshot(dir + '/delayed-settled.png');
  assert.ok(deferred.has('Script') && deferred.has('Font'), 'deferred script and fonts');
  await page.send('Fetch.disable');
  console.log('Delayed', [...deferred].join(', '), 'at 320px, route restored');
  await page.emulateMedia({ 'prefers-reduced-motion': 'reduce' });
  await restrict('*/assets/index-*.js', '*.woff2', '*.webp');
  await page.goto(url + 'hold/' + foe);
  const visible = "getComputedStyle(document.querySelector('.boot a')).visibility === 'visible'";
  assert.equal(await page.eval(visible), false);
  await page.waitFor(visible, { timeout: 16000, what: 'static reload link' });
  await page.screenshot(dir + '/unreachable.png');
  await restrict();
  await page.clickSel('[data-reload]');
  await ready('hold');
  assert.equal(await page.eval('location.search'), foe);
  assert.equal(ledger.broadcasts, 0);
  console.log('Reload restored the destination. No orders sent.');
} finally {
  await browser?.close();
  await server?.close();
  child?.kill();
  await ledger.stop();
}
process.exit(0);
