/* Touch, keyboard, text enlargement and page zoom in an isolated local game.
 *   node qa/magnifier.mjs qa/reports/magnifier --gpu
 *   node qa/magnifier.mjs qa/reports/check --gpu oath hold amounts forecast danger roster search status
 * Section names are optional. No order is accepted or broadcast, and the
 * camera never runs while a word list or filled secret field is present.
 * Desktop zoom is modelled as a 1280x800 display with CSS viewport divided
 * by the zoom factor and device scale multiplied by it. The separate text
 * stress pass grows computed type in the named controls, leaving icons alone.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { fullHold } from './lib/garrison.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, go, awake, sleep, ALLOW } from './lib/game.mjs';

const args = process.argv.slice(2).filter(x => !x.startsWith('--'));
const out = args.shift() || 'qa/reports/magnifier';
mkdirSync(out, { recursive: true });
const phones = [[320, 568], [360, 740], [390, 844], [430, 932], [844, 390]];
const desktop = [[1024, 640, 1.25], [640, 400, 2]];
const tiny = phones[0], side = phones.at(-1);
const long = 'W'.repeat(20), accent = 'Éléonore-Étoiledorée';
const profile = '.topbar [data-tut=soulstone]';
const ledger = new Ledger(null);
const frames = [], failures = [], targets = {};
let app, browser, page, world, me, foe, mobile;
const evaluate = (fn, ...args) => page.eval('(' + fn + ')(...' + JSON.stringify(args) + ')');
const wait = q => page.waitFor('!!document.querySelector(' + JSON.stringify(q) + ')', { what: q, timeout: 25000 });
const check = (ok, message) => { if (!ok) failures.push(message); };

async function open(route, { name = long, sworn = true, crowd = false } = {}) {
  const sky = standardSky(ledger.lcdUrl);
  world = sky.w;
  me = crowd ? fullHold(world) : sky.me;
  foe = crowd ? sky.crowd : sky.foe;
  ledger.world = world;
  world.anyAddressPlayer = sworn ? me.pid : null;
  world.players.get(me.pid).Player.name = name;
  world.players.get(foe.pid).Player.name = accent;
  mobile = true;
  await openGame(page, app.url, '#/' + route.replace('@', foe.pid), {
    viewport: { width: tiny[0], height: tiny[1], mobile }, sworn, playerId: me.pid
  });
  await awake(page);
  await sleep(750);
}

async function navigate(route) {
  await go(page, '#/' + route);
  await page.waitFor('document.body.dataset.route===' + JSON.stringify(route));
  await awake(page);
  await sleep(600);
}

async function size([width, height, scale]) {
  mobile = !scale;
  await page.setViewport(width, height, { mobile, scale: scale || 1 });
  await sleep(280);
  assert.deepEqual(await evaluate(() => [innerWidth, innerHeight, devicePixelRatio]), [width, height, scale || 1]);
}

async function typeScale(factor = 1, scope = '.topbar,.veil,.gloss,.warbar,.strike-panel') {
  await evaluate((factor, scope) => {
    for (const e of document.querySelectorAll('[data-qa-size]')) {
      e.style.setProperty('font-size', e.dataset.qaSize, e.dataset.qaPriority);
      delete e.dataset.qaSize;
      delete e.dataset.qaPriority;
    }
    if (factor === 1) return;
    const nodes = [...document.querySelectorAll(':is(' + scope + '), :is(' + scope + ') *')]
      .filter(e => e instanceof HTMLElement && !e.closest('svg'));
    const sizes = nodes.map(e => parseFloat(getComputedStyle(e).fontSize));
    nodes.forEach((el, i) => {
      if (!sizes[i]) return;
      el.dataset.qaSize = el.style.fontSize;
      el.dataset.qaPriority = el.style.getPropertyPriority('font-size');
      el.style.setProperty('font-size', sizes[i] * factor + 'px', 'important');
    });
  }, factor, scope);
  await sleep(120);
}

// Audit the active region, including descendants below the fold. A deliberate
// horizontal strip can scroll, but every individual meter must fit its label.
async function snap(name, scope = '.veil .scroll') {
  const info = await evaluate(scope => {
    if (document.querySelector('.words') ||
        [...document.querySelectorAll('input[type=password], #words')].some(x => x.value)) throw Error('Private screen');
    const roots = [...document.querySelectorAll(scope)].filter(e => e.clientWidth);
    if (!roots.length) throw Error('Missing ' + scope);
    const clipped = [];
    const nodes = new Set(roots.flatMap(e => [e, ...e.querySelectorAll('*')]));
    for (const e of nodes) {
      if (!e.clientWidth || !(e instanceof HTMLElement) || e.closest('svg,.sr-only,[hidden]') ||
          e.matches('input,textarea,.meters,.stone-label,.nav-menu .t')) continue;
      const css = getComputedStyle(e);
      if (e.clientWidth === 1 && e.clientHeight === 1 && css.clip !== 'auto') continue; // spoken alert
      const dx = e.scrollWidth - e.clientWidth, dy = e.scrollHeight - e.clientHeight;
      if (dx > 2 || (dy > 2 && /hidden|clip/.test(css.overflowY))) {
        clipped.push([e.localName + '.' + e.className, dx, dy]);
      }
    }
    return { width: innerWidth, height: innerHeight, scale: devicePixelRatio, clipped,
      overflow: document.documentElement.scrollWidth - innerWidth,
      readout: document.querySelector('.fc-readout')?.clientHeight,
      focus: document.activeElement.id || document.activeElement.className };
  }, scope);
  check(!info.clipped.length, name + ' clipped ' + JSON.stringify(info.clipped.slice(0, 4)));
  check(info.overflow <= 1, name + ' page overflow ' + info.overflow);
  if (info.readout != null) check(info.readout >= 60, name + ' forecast height ' + info.readout);
  frames.push({ name, ...info });
  await page.screenshot(out + '/' + name + '.png');
}

async function target(q, text, align = 'center') {
  const box = await evaluate(async (q, text, align) => {
    const find = () => [...document.querySelectorAll(q)].find(e => e.clientWidth && (!text || e.textContent.includes(text)));
    find()?.scrollIntoView({ block: align, inline: 'center', behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const e = find();
    if (!e) return {};
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, w: r.width, h: r.height, accessible: e.contains(hit), blocked: hit?.className, disabled: !!e.disabled };
  }, q, text, align);
  assert.ok(box.accessible, q + ' out of reach ' + JSON.stringify(box));
  if (mobile) {
    check(box.w >= 35 && box.h >= 35, q + ' small touch area ' + [box.w, box.h]);
    targets[q] = [Math.min(targets[q]?.[0] ?? Infinity, box.w), Math.min(targets[q]?.[1] ?? Infinity, box.h)];
  }
  return box;
}

async function tap(q, text, align) {
  const { x, y, disabled } = await target(q, text, align);
  assert.ok(!disabled, 'Disabled ' + q);
  if (mobile) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else await page.click(x, y);
  await sleep(240);
}

async function swipe(q, sideways = false) {
  const [x, y, length] = await evaluate((q, sideways) => {
    const r = document.querySelector(q).getBoundingClientRect();
    return [r.left + r.width * (sideways ? .78 : .5), r.top + r.height * (sideways ? .5 : .72),
      Math.min(155, (sideways ? r.width : r.height) * .5)];
  }, q, sideways);
  for (let i = 0; i <= 8; i++) {
    const d = length * i / 8;
    await page.send('Input.dispatchTouchEvent', {
      type: i ? 'touchMove' : 'touchStart',
      touchPoints: [{ x: x - (sideways ? d : 0), y: y - (sideways ? 0 : d) }]
    });
    await sleep(22);
  }
  await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(315);
}

async function escape() { await page.key('Escape'); await sleep(150); }
async function fill(q, text) {
  await evaluate(q => { const el = document.querySelector(q); el.focus(); el.select(); }, q);
  await page.send('Input.insertText', { text });
  await sleep(95);
}
async function noMistakes() {
  assert.equal(ledger.broadcasts || 0, 0, 'Unexpected order');
  assert.equal(page.errors(ALLOW).length, 0, 'Console exception');
}


async function oath() {
  await open('hold', { sworn: false });
  await tap(profile);
  await snap('first-oath');
  await tap('.veil .choice', 'Return to');
  await wait('#words');
  await typeScale(2);
  await target('#words');
  await snap('restore-200');
  assert.ok(await page.eval('document.activeElement.id==="words" && !document.activeElement.spellcheck'));
  await typeScale();
  await tap('.veil .btn', 'Back');
  await tap('.veil .choice', 'I’m new');
  await wait('.words');
  // Measure only geometry, with no screenshots or reads of the word list.
  await typeScale(2);
  await target('.veil label.check');
  assert.ok(await page.eval('const e=document.querySelector(".words");return e.scrollWidth<=e.clientWidth+1'));
  await typeScale();
  await tap('.veil .ghost', 'Remind me later');
  await wait('#warden-name');
  await wait('.veil [role=radio]');
  await sleep(250);
  assert.ok(await page.eval('document.activeElement.id==="warden-name" && !document.querySelector(".soulstone").scrollTop'));
  assert.ok(await page.eval('document.querySelector(".veil .btn.gold").disabled'));
  await snap('name-empty');
  await fill('#warden-name', 'Élodie');
  assert.ok(await page.eval('document.querySelector(".veil .btn.gold").disabled && document.querySelector("#name-rule").textContent.includes("accents")'));
  await snap('name-accent');
  await fill('#warden-name', 'Ash Moon');
  assert.equal(await page.eval('document.querySelector("#warden-name").value'), 'Ash_Moon');
  await fill('#warden-name', long + 'x');
  assert.equal(await page.eval('document.querySelector("#warden-name").value'), long);
  assert.ok(await page.eval('!document.querySelector(".veil .btn.gold").disabled'));
  await snap('name-long');
  for (const factor of [1.25, 2]) {
    await typeScale(factor);
    await target('#warden-name');
    await snap('name-' + factor * 100);
    await target('.veil [role=radio][aria-checked=true]');
    await snap('coven-' + factor * 100);
    await target('.veil .btn.gold');
    await snap('swear-' + factor * 100);
  }
  await typeScale();
  await tap('.veil [role=radio][aria-checked=true]');
  await page.key('ArrowDown');
  assert.ok(await page.eval('document.activeElement.matches("[role=radio][aria-checked=true]") && document.activeElement.previousElementSibling'));
  await page.key('Tab');
  assert.ok(await page.eval('document.activeElement.matches(".veil .btn.gold")'));
  await page.key('Tab');
  assert.ok(await page.eval('document.activeElement.matches(".oath-head .icon-btn")'));
  await escape();
  await noMistakes();

  await open('hold', { sworn: false });
  world.anyAddressPlayer = me.pid;
  await page.eval('const {wallet}=await import("/src/wallet/wallet.ts"); const {newMnemonic}=await import("/src/wallet/keys.ts"); await wallet.create(newMnemonic(24),"local-magnifier-fixture"); await wallet.resolvePlayers();');
  await wait('.m-mana');
  await tap(profile);
  await tap('.veil .btn', 'soul-words');
  await wait('#pass-words');
  await typeScale(2);
  await target('#pass-words');
  await snap('reveal-200');
  await typeScale();
  await escape();
  await page.eval('(await import("/src/wallet/wallet.ts")).wallet.lock()');
  await tap(profile);
  await wait('#pass');
  await typeScale(2);
  await target('#pass');
  await snap('unseal-200');
  await typeScale();
  await escape();
}

async function hold() {
  await open('hold');
  await wait('.m-mana');
  for (const sizeKey of phones) {
    const [width] = sizeKey;
    await size(sizeKey);
    await snap('hold-' + width, '.topbar');
    for (const q of ['.topbar .help-btn', '.topbar .music-btn', '.topbar .nag', '.topbar .nav-menu']) await target(q);
    await tap(profile);
    assert.equal(await page.eval('document.querySelector("#oath-title").textContent'), long);
    await tap('.soulstone summary');
    await snap('profile-' + width);
    await tap('.soulstone [aria-label=Close]');
    if (width === 320 || width === 844) {
      await tap('.m-mana');
      for (const factor of [1.25, 2]) {
        await typeScale(factor);
        await snap('mana-' + width + '-' + factor * 100, '.topbar,.gloss');
        assert.ok(await page.eval('document.querySelector(".gloss").getBoundingClientRect().bottom <= innerHeight'));
        if (factor === 2) {
          await page.eval('document.querySelector(".gloss").scrollTop=0');
          await swipe('.gloss');
          check(await page.eval('document.querySelector(".gloss").scrollTop > 0'), 'Meter explanation did not scroll');
        }
        await page.key('End');
        await sleep(340);
        assert.ok(await page.eval('const g=document.querySelector(".gloss"); return g.scrollHeight-g.clientHeight-g.scrollTop<=2'));
      }
      await typeScale();
      await escape();
      assert.ok(await page.eval('document.activeElement.matches(".m-mana[aria-expanded=false]")'));
    }
  }
  await size(tiny);
  await typeScale(2);
  await page.eval('document.querySelector(".meters").scrollLeft=0');
  await swipe('.meters', true);
  assert.ok(await page.eval('document.querySelector(".meters").scrollLeft > 10'), 'Drag to the rightmost meter');
  await snap('meter-swipe', '.topbar');
  for (const key of ['alpha', 'root', 'mana', 'breath', 'ward']) {
    await tap('.m-' + key, null, 'nearest');
    await wait('.gloss');
    assert.equal(await page.eval('document.querySelector(".gloss").dataset.key'), key);
    await tap('.gloss .icon-btn');
  }
  await typeScale();
  await tap('.m-alpha');
  await size(side);
  await snap('meter-rotate', '.gloss');
  await escape();
  await size(tiny);
  await tap(profile);
  await tap('.soulstone summary');
  await typeScale(2);
  await target('.soulstone details .btn');
  await snap('profile-details-200');
  await tap('.soulstone details .btn', 'Forget');
  await typeScale(2);
  await snap('forget-heading-200');
  await target('.veil .oath [data-dismiss]');
  await snap('forget-footer-200');
  await escape();
  assert.equal(await page.eval('document.querySelectorAll(".veil").length'), 1);
  await typeScale();
  await escape();
  await noMistakes();

  for (const name of ['', accent]) {
    await open('hold', { name });
    await tap(profile);
    assert.equal(await page.eval('document.querySelector("#oath-title").textContent'), name || 'Warden');
    await snap(name ? 'profile-accent' : 'profile-empty');
    await escape();
  }
}


async function amounts() {
  await open('hold');
  const cases = await page.eval('const {readAlpha,exactAlpha} = await import("/src/core/alpha.ts"); return [' +
    '["0.000001",".5","1.","0003.002","9007199254.740993"].map(x=>exactAlpha(readAlpha(x,10000000000000000n))),' +
    '["","0","0.0000009","-1","1e308","1e-6","1,000","1 2","1.2.3","26","9".repeat(10000)].every(x=>typeof readAlpha(x,25000000n)==="string")]');
  assert.deepEqual(cases, [['0.000001','0.5','1','3.002','9,007,199,254.740993'], true]);
  await tap('.roster-panel [data-key="' + me.hallows[6].Struct.id + '"]');
  await tap('.hold-card button', 'Feed');
  await edit('feed', '#feed-amt');
  await navigate('leyweave');
  await wait('[data-tut=tithe]');
  await tap('[data-tut=tithe]');
  await edit('tithe', '#tithe-amt');
  await tap('[data-key^="unbind:"]');
  await edit('unbind', '#tithe-amt');
}

async function edit(kind, q) {
  await wait(q);
  assert.ok(await evaluate(q => document.activeElement.matches(q) && document.activeElement.inputMode === 'decimal', q));
  for (const text of [' ', '0', '-1', '1e308', '1,5', '9999999', '0.0000007']) {
    await fill(q, text);
    assert.ok(await page.eval('document.querySelector(".veil .btn:is(.gold,.ember)").disabled'), kind + ' accepted ' + text);
  }
  await snap(kind + '-invalid');
  if (kind !== 'unbind') {
    // A moving balance must revoke a stale offer without discarding the edit.
    const vault = world.players.get(me.pid).playerInventory.rocks;
    const original = vault.amount;
    const balance = async amount => {
      vault.amount = amount;
      await page.eval('(await import("/src/game/empire.ts")).empire.refresh(' + JSON.stringify(me.pid) + ')');
      await page.waitFor('(await import("/src/game/empire.ts")).empire.commander.alpha === ' + amount + 'n');
    };
    await fill(q, '1.01');
    await balance('1');
    assert.ok(await page.eval('document.querySelector(".veil .btn.gold").disabled && document.querySelector(".veil p").textContent.includes("0.000001")'));
    assert.equal(await evaluate(q => document.querySelector(q).value, q), '1.01');
    await snap(kind + '-changed');
    await balance(original);
    assert.ok(!await page.eval('document.querySelector(".veil .btn.gold").disabled'));
  }
  await fill(q, '0.000001');
  assert.ok(await page.eval('document.querySelector(".alpha-field .rule").textContent.includes("0.000001") && !document.querySelector(".veil .btn:is(.gold,.ember)").disabled'));
  await snap(kind + '-micro');
  await size([320, 350]); // Reduced space for the edit, as with an on-screen keyboard.
  await target(q);
  await snap(kind + '-editing');
  await size(tiny);
  for (const factor of [1.25, 2]) {
    await typeScale(factor);
    await target('.veil .btn:is(.gold,.ember)');
    await snap(kind + '-' + factor * 100);
  }
  if (kind === 'unbind') {
    await tap('.veil .btn.ember');
    await wait('.veil .oath');
    assert.ok(await page.eval('document.querySelector(".veil .oath .btn.ember").textContent.includes("0.000001")'));
    await typeScale(2);
    await target('.veil .oath [data-dismiss]');
    await target('.veil .oath .btn.ember');
    await snap('confirm-unbind-200');
    await typeScale();
    for (const zoom of desktop) {
      await size(zoom);
      await target('.veil .oath [data-dismiss]');
      await snap('confirm-unbind-zoom-' + zoom[2] * 100);
    }
    await size(tiny);
    await tap('.veil .oath [data-dismiss]');
    assert.equal(await page.eval('document.querySelector("#tithe-amt").value'), '0.000001');
  }
  await typeScale();
  await tap('.veil .btn', 'Not now');
  await noMistakes();
}


async function forecast() {
  await open('skirmish/@');
  await wait('.fc-details');
  for (const dims of [...phones, ...desktop]) {
    await size(dims);
    for (const factor of dims[2] ? [1] : [1, 1.25, 2]) await inspectForecast(dims, factor);
  }
}

async function danger() {
  await open('skirmish/@', { crowd: true });
  await wait('.fc-details');
  // Place the fixture's fleet abroad directly on the mock ledger. No
  // simulated button on the page orders a journey, guard or attack.
  const fleet = world.fleets.get(me.fleetId), target = world.planets.get(foe.planetId);
  fleet.status = 'away';
  fleet.locationId = foe.planetId;
  target.Planet.locationListStart = fleet.id;
  target.Planet.locationListCount = '1';
  target.planetAttributes.blockStartRaid = String(world.height);
  ledger.emitTx([{ type: 'EventFleet', key: 'fleet', data: { id: fleet.id, owner: me.pid, locationId: fleet.locationId } }]);
  await wait('.fc-danger');
  await sleep(1200);
  for (const dims of [tiny, phones[2], side, ...desktop]) {
    await size(dims);
    for (const factor of dims[2] ? [1] : [1, 2]) await inspectForecast(dims, factor, true);
  }
}

async function inspectForecast([width, , scale], factor, danger = false) {
  const name = (danger ? 'danger-' : 'strike-') + width + '-' + 100 * (scale || factor);
  const forecast = '.strike-panel';
  await typeScale(factor);
  if (factor === 2 && [320, 844].includes(width)) {
    await evaluate(() => document.querySelector('.warbar').scrollIntoView({ block: 'center' }));
    await snap(name + '-status', '.warbar');
  }
  await evaluate(() => {
    const panel = document.querySelector('.strike-panel');
    panel.scrollTop = 0;
    panel.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  await sleep(180);
  if (danger) {
    const visible = await evaluate(() => {
      const warning = document.querySelector('.fc-danger b').getBoundingClientRect();
      const visible = document.querySelector('.fc-readout').getBoundingClientRect();
      return warning.top >= Math.max(0, visible.top) - 1 && warning.bottom <= Math.min(innerHeight, visible.bottom) + 1;
    });
    check(visible, name + ' warning below fold');
    await snap(name, forecast);
    await target('.fc-danger [data-tut=home]');
  }
  await target('.strike-panel .unleash');
  await target('.fc-details');
  await page.eval('document.querySelector(".fc-details").focus()');
  await page.key('Enter');
  await sleep(160);
  assert.ok(await page.eval('document.activeElement.matches(".fc-readout")'), name + ' cannot scroll with keys');
  const first = await evaluate(() => {
    const label = document.querySelector('.fc-chip .k').getBoundingClientRect();
    const view = document.querySelector('.fc-readout').getBoundingClientRect();
    return label.top >= Math.max(0, view.top) - 1 && label.bottom <= Math.min(innerHeight, view.bottom) + 1;
  });
  check(first, name + ' skips the first figure');
  await snap(name + '-figures', forecast);
  await page.key('End');
  await sleep(340);
  check(await page.eval('const r=document.querySelector(".fc-readout");return r.scrollHeight-r.scrollTop-r.clientHeight<=2'), name + ' final warning unreachable');
  await tap('.fc-details');
  assert.equal(await page.eval('document.querySelector(".fc-readout").scrollTop'), 0);
  for (const text of ['Ours', 'Theirs', 'Both']) await target('.fc-controls .seg button', text);
  if (!danger && width === 320 && factor === 2) {
    for (const text of ['Theirs', 'Ours', 'Both']) {
      await tap('.fc-controls .seg button', text);
      assert.equal(await page.eval('document.querySelector(".fc-controls .seg [aria-pressed=true]").textContent'), text);
      await typeScale(factor);
    }
  }
  await typeScale();
}


async function roster() {
  await open('skirmish/@');
  await wait('.fc-details');
  for (const dims of [...phones, desktop[1]]) {
    await size(dims);
    const factor = dims[2] ? 1 : 2;
    const name = 'roster-' + dims[0];
    await typeScale(factor);
    for (const q of ['.sk-ours .item', '[aria-label="Their hold"] .item']) {
      // A centered roster row once hit Unleash instead. Verify the hit test
      // before dispatching any touch and see the revised matchup afterwards.
      await target(q);
      if (q.includes('ours')) await snap(name, '.strike-panel');
      await tap(q);
      await sleep(780);
      await typeScale(factor);
      check(await evaluate(() => {
        const r = document.querySelector('.strike-panel .unleash').getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight + 1;
      }), name + ' selection did not reveal the forecast');
    }
    await snap(name + '-picked', '.strike-panel');
    await typeScale();
  }
}

async function search() {
  await open('atlas');
  await wait('#warden-search');
  for (const factor of [1.25, 2]) {
    await typeScale(factor, '.field:has(#warden-search)');
    await tap('#warden-search');
    await fill('#warden-search', accent);
    await snap('atlas-search-' + factor * 100, '.field:has(#warden-search)');
  }
  await typeScale();
  await navigate('grimoire');
  await wait('.codex-find input');
  for (const factor of [1.25, 2]) {
    await typeScale(factor, '.codex-find');
    await tap('.codex-find input');
    await fill('.codex-find input', 'No entry fits');
    assert.match(await page.eval('document.querySelector(".codex-find [role=status]").innerText'), /No entries/);
    await snap('grimoire-search-' + factor * 100, '.codex-find');
    await tap('.codex-find button', 'Clear');
    assert.ok(await page.eval('document.activeElement.matches(".codex-find input") && !document.activeElement.value'));
  }
}


async function status() {
  await open('hold');
  await wait('.hold-omens [role=status]');
  for (const factor of [1.25, 2]) {
    await typeScale(factor, '.hold-omens');
    await snap('omen-' + factor * 100, '.hold-omens');
  }
  await typeScale();
  await page.eval('const {toast}=await import("/src/core/dom.ts");toast("Your tithe is awaiting confirmation.", "warn", 15000)');
  await wait('.herald.on');
  await typeScale(2, '#heralds');
  await target('.herald-close');
  await snap('herald-200', '#heralds');
  await tap('.herald-close');
  await typeScale();
  await go(page, '#/');
  await wait('.gate-welcome:not(:empty)');
  await awake(page);
  await typeScale(2, '.gate-welcome');
  await page.eval('document.querySelector(".gate-welcome").scrollIntoView({block:"center"})');
  await snap('gate-welcome-200', '.gate-welcome');
  await typeScale();
  await navigate('bestiary');
  await wait('.folio-trial');
  for (const vp of [side, tiny]) {
    await size(vp);
    for (const factor of [1.25, 2]) {
      await typeScale(factor, '.folio-pager');
      await target('.folio-prev');
      await target('.folio-next');
      await target('select[aria-label="Choose a beast or hallow"]');
      await snap('bestiary-index-' + vp[0] + '-' + factor * 100, '.folio-pager');
    }
    await typeScale();
  }
  await tap('.folio-trial');
  await wait('.trial-answer');
  await tap('.trial-answer');
  await wait('.trial-next:not([hidden])');
  for (const factor of [1.25, 2]) {
    await typeScale(factor, '.folio-challenge');
    await target('.trial-next');
    await snap('trial-' + factor * 100, '.folio-challenge');
  }
  await typeScale();
  await navigate('atlas');
  await wait('#warden-search');
  await fill('#warden-search', accent);
  await tap('.item[data-isle]', accent);
  await wait('.scout');
  await sleep(620);
  for (const factor of [1.25, 2]) {
    await typeScale(factor, '.scout');
    await page.eval('document.querySelector(".scout").scrollIntoView({block:"center"})');
    await snap('scout-' + factor * 100, '.scout');
  }
}


const sections = { oath, hold, amounts, forecast, danger, roster, search, status };
try {
  await ledger.start({ blockMs: 2600 });
  app = await startApp({ port: 5680, lcdUrl: ledger.lcdUrl, wsUrl: ledger.wsUrl });
  for (const url of [ledger.lcdUrl, ledger.wsUrl, app.url]) assert.equal(new URL(url).hostname, '127.0.0.1');
  // Separate this browser from the main runner, even when both are
  // checking the same build on loopback.
  browser = await launchChrome({ port: 18000 + process.pid % 16000, gpu: process.argv.includes('--gpu'),
    extraArgs: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  page = await browser.newPage();
  for (const name of args.length ? args : Object.keys(sections)) {
    assert.ok(Object.hasOwn(sections, name), 'Unknown section ' + name);
    if (frames.length) await page.recycle();
    const before = frames.length;
    try {
      await sections[name]();
      await noMistakes();
    } catch (e) {
      failures.push(name + ' ' + e.message);
      console.error(name, e.stack);
    }
    console.log(name, frames.length - before, 'frames,', failures.length, 'issues,', ledger.broadcasts || 0, 'orders');
    if (ledger.broadcasts || browser.closed) break;
  }
} finally {
  writeFileSync(out + '/review.json', JSON.stringify({ frames, targets, failures, orders: ledger.broadcasts || 0 }, null, 2));
  await browser?.close();
  await app?.stop();
  await ledger.stop();
}
if (failures.length) {
  for (const failure of failures) console.error(failure);
  process.exitCode = 1;
}
process.exit(process.exitCode || 0);
