/* Screens & devices: the matrix a studio ships to. On each, every screen boots, no sideways scroll,
 * the primary controls sit inside the viewport, touch targets are big enough, nothing overflows its box. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, go, stage, lookAtStage, ROUTES, ALLOW, sleep } from '../lib/game.mjs';

export const DEVICES = [
  ['desktop 1440×900', { width: 1440, height: 900 }],
  ['laptop 1280×800', { width: 1280, height: 800 }],
  ['small laptop 1024×700', { width: 1024, height: 700 }],
  ['tablet 768×1024', { width: 768, height: 1024, mobile: true }],
  ['tablet landscape 1180×820', { width: 1180, height: 820, mobile: true }],
  ['phone 390×844', { width: 390, height: 844, mobile: true }],
  ['phone landscape 844×390', { width: 844, height: 390, mobile: true }],
];
const PRIMARY = { '#/': '[data-tut=begin]', '#/hold': 'nav.rites .rite', '#/bestiary': '[aria-label="Beast lore"]', '#/atlas': '#warden-search', '#/skirmish': '[aria-label="Strike"]', '#/leyweave': 'button[aria-label^="Tithe to"]', '#/grimoire': '.codex-jumps' };

export default async function (t, ctx) {
  const page = await ctx.newPage();
  await t.test('Safari toolbar, camera cutout and home indicator leave room to scout and ride', 'S1', async (c) => {
    const { me, foe } = ctx.sky;
    const viewport = { width: 874, height: 318, mobile: true };
    await openGame(page, ctx.app.url, '#/', { viewport });
    // Match an iPhone 16 Pro with Safari's address and tab bars both showing.
    const cutout = () => page.eval(`const css = document.documentElement.style;
      for (const edge of ['left', 'right']) css.setProperty('--safe-' + edge, '62px');
      css.setProperty('--safe-bottom', '21px');`);
    await cutout();
    const fits = (selector) => page.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left >= 62 && r.right <= innerWidth - 62 &&
        r.top >= 0 && r.bottom <= innerHeight - 21 + 1 && el.scrollWidth <= el.clientWidth + 1;
    })()`);
    await page.waitFor("document.querySelector('.visit-atlas') && document.fonts.status === 'loaded'");
    expect.ok(await fits('.visit-atlas'), 'the Gate footer clears the home indicator');
    await sleep(700);
    await page.screenshot(c.evidencePath('safe-gate.png'));
    await go(page, '#/atlas/' + foe.pid);
    await page.waitFor("!!document.querySelector('.atlas-expand')");
    await awake(page);
    await sleep(650);
    for (const sel of ['.topbar', '.atlas-star', '.atlas-expand', '.atlas-route'])
      expect.ok(await fits(sel), sel + ' is in the safe area');
    await page.screenshot(c.evidencePath('safe-atlas.png'));
    await page.clickSel('.atlas-route');
    await page.waitFor("!!document.querySelector('.sk-hud')");
    await awake(page);
    expect.ok(await fits('.sk-hud .topbar'), 'Skirmish controls remain clear');
    expect.ok(await page.eval("!document.querySelector('.sk-ours')?.offsetHeight"), 'guests see a single invitation');
    await page.screenshot(c.evidencePath('safe-battle.png'));
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: me.pid, viewport: { width: 390, height: 645, mobile: true } });
    await page.waitFor("!!document.querySelector('.roster-panel .item')");
    await page.eval('window.scrollTo(0, 200)');
    await page.waitFor('scrollY > 50');
    await page.eval(`(await import('/src/core/nav.ts')).go('/atlas/${foe.pid}')`);
    await page.waitFor("!!document.querySelector('.atlas-expand')");
    expect.eq(await page.eval('window.scrollY'), 0, 'a new road opens at the top on a phone');
    await page.setViewport(viewport.width, viewport.height, { mobile: true });
    await cutout();
    await page.waitFor("document.querySelector('.topbar .meter') && document.querySelector('.world-home:not([hidden])')");
    await sleep(500);
    await page.screenshot(c.evidencePath('safe-meters.png'));
    expect.ok(await fits('.topbar'), 'all five meters and camera controls fit');
    await page.clickSel('.topbar .nav-menu');
    expect.ok(await fits('.nav-open .nav'), 'the road menu stays within reach');
    await page.key('Escape');
    await page.setViewport(780, 290, { mobile: true });
    await page.eval(`for (const edge of ['left', 'right']) document.documentElement.style.setProperty('--safe-' + edge, '50px');`);
    await sleep(400);
    await page.screenshot(c.evidencePath('mini-meters.png'));
    const cropped = await page.eval(`[...document.querySelectorAll('.topbar .meter, .topbar .meter .k, .topbar .meter .v')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.innerText)`);
    expect.eq(cropped.length, 0, 'the smaller phone still shows each balance and label', cropped);
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('the keyboard can shrink and pan a modal without hiding its focused field', 'S1', async () => {
    const before = ctx.ledger.broadcasts;
    await openGame(page, ctx.app.url, '#/leyweave', { sworn: true, playerId: ctx.sky.me.pid,
      viewport: { width: 812, height: 320, mobile: true } });
    const button = 'button[aria-label^="Tithe to"]';
    await page.waitFor(`document.querySelectorAll('${button}').length >= 3 && /spare|short/.test(document.querySelector('.ley-main h3').textContent)`);
    await page.clickSel(button);
    await page.waitFor("document.activeElement.id === 'tithe-amt' && !document.querySelector('.veil .scroll').getAnimations().some(a => a.playState === 'running')");
    // A hardware keyboard doesn't resize the test browser. Reproduce the
    // visual viewport events of a software keyboard over a tall layout.
    await page.eval(`Object.defineProperties(visualViewport, {
      height: { value: 112, configurable: true }, offsetTop: { value: 78, configurable: true }
    }); visualViewport.dispatchEvent(new Event('resize'))`);
    await page.waitFor(`(() => {
      const r = document.activeElement.getBoundingClientRect(), box = document.querySelector('.veil .scroll').getBoundingClientRect();
      return box.top >= 78 && box.bottom <= 190 && r.top >= box.top && r.bottom <= box.bottom;
    })()`, { what: 'field above the simulated keyboard' });
    await page.eval(`delete visualViewport.height; delete visualViewport.offsetTop;
      visualViewport.dispatchEvent(new Event('resize'))`);
    await page.waitFor("document.querySelector('.veil').offsetHeight === innerHeight");
    await page.key('Escape');
    expect.eq(ctx.ledger.broadcasts, before, 'closing a keyboard never submits the amount');
  });
  for (const [dev, vp] of DEVICES) {
    await t.test(`${dev}: every screen boots, fits, and keeps its primary control on screen`, 'S1', async (c) => {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: vp });
      const findings = [];
      for (const [name, route] of Object.entries(ROUTES)) {
        await go(page, route === '#/skirmish' ? '#/skirmish/' + ctx.sky.foe.pid : route);
        const state = await awake(page);
        await sleep(1200);
        const r = await page.eval(`(() => {
          const de = document.documentElement, scrolls = !!document.querySelector('.screen.scrolls');
          const sideways = de.scrollWidth > innerWidth + 1;
          const sel = ${JSON.stringify(PRIMARY)}[${JSON.stringify(route)}];
          const el = sel && document.querySelector(sel);
          const b = el && el.getBoundingClientRect();
          // a page that scrolls as a whole (phones) only has to let the control be scrolled to
          // whichever box scrolls (a reading screen, or the whole page on a phone) must be able to bring it into view
          let sc = null;
          for (let a = el && el.parentElement; a && a !== document.body; a = a.parentElement) { const oy = getComputedStyle(a).overflowY; if ((oy === 'auto' || oy === 'scroll') && a.scrollHeight > a.clientHeight + 4) { sc = a; break; } }
          sc = sc || document.scrollingElement;
          const scTop = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
          const pageScrolls = sc.scrollHeight > sc.clientHeight + 4;
          const reach = b ? b.top - scTop + sc.scrollTop : 0;
          const onScreen = !el ? null : (b.width > 0 && b.right > 0 && b.left < innerWidth && (b.top < innerHeight || (pageScrolls && reach < sc.scrollHeight)));
          const screensDown = b ? +(reach / innerHeight).toFixed(1) : 0;
          // text that spills out of a box that clips it
          const clipped = [...document.querySelectorAll('#app *')].filter((e) => { const cs = getComputedStyle(e); if (!/hidden|clip/.test(cs.overflowX) || e.scrollWidth <= e.clientWidth + 2 || !e.innerText || !e.innerText.trim()) return false; if (e.closest('.list, .scroll-y, .path-live, .sr-only, .nav, .chips, .codex-jumps, .unit-tags')) return false; return e.getBoundingClientRect().width > 0; }).slice(0, 5).map((e) => (e.className || e.tagName) + ': ' + e.innerText.trim().slice(0, 30));
          const small = ${vp.mobile ? 'true' : 'false'} ? [...document.querySelectorAll('#app button, #app a.btn, #app .rite, #app .item')].filter((e) => e.offsetParent !== null).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 0 && (r.height < 36 || r.width < 36)).slice(0, 8).map(([e, r]) => ({ t: (e.innerText || e.getAttribute('aria-label') || e.className).trim().replace(/\\s+/g, ' ').slice(0, 24), w: Math.round(r.width), h: Math.round(r.height) })) : [];
          const topbar = document.querySelector('.topbar'); const tb = topbar && topbar.getBoundingClientRect();
          return { sideways, onScreen, clipped, small, topbarFits: !tb || (tb.left >= -1 && tb.right <= innerWidth + 1 && topbar.scrollWidth <= topbar.clientWidth + 2), scrolls, screensDown };
        })()`);
        if (r.sideways) findings.push(`${name}: the page scrolls sideways`);
        if (r.onScreen === false) findings.push(`${name}: primary control (${PRIMARY[route]}) is off screen`);
        if (!r.topbarFits) findings.push(`${name}: the top bar overflows the viewport`);
        if (name === 'leyweave') {
          // The caption fades into the sky. Measure its actual first line, beyond the gradient.
          const sky = await page.eval(`(() => {
            const labels = [...document.querySelectorAll('.ley-sky .sky-landmarks span:not([hidden])')];
            const copy = document.createRange();
            copy.selectNodeContents(document.querySelector('.ley-story'));
            return { count: labels.length, gap: Math.floor(copy.getBoundingClientRect().top -
              Math.max(...labels.map(e => e.getBoundingClientRect().bottom))) };
          })()`);
          if (sky.count !== 3 || sky.gap < 12) findings.push(`leyweave: ${sky.count} names, ${sky.gap}px before the caption`);
        }
        if (name === 'skirmish') {
          // A forecast can fit while collapsing the panels on either side to a few pixels.
          const heights = await page.eval(`['.sk-ours', '[aria-label="Their hold"]'].map((sel) => {
            const panel = document.querySelector(sel);
            if (!panel?.querySelector('.item')) return 0;
            return Math.min(panel.clientHeight, panel.closest('.col-l').clientHeight, panel.closest('.cols').clientHeight);
          })`);
          if (heights.some((h) => h < 150)) findings.push('skirmish: unreadable warbands (' + heights.join('px, ') + 'px)');
        }
        if (r.clipped.length) c.warn(`${name}: text clipped by its box`, r.clipped);
        if (r.screensDown > 2) c.warn(`${name}: the primary control sits ${r.screensDown} screens down`);
        const tiny = r.small.filter((x) => x.h < 24 || x.w < 24);
        if (tiny.length) findings.push(`${name}: touch targets under the 24px minimum: ${tiny.map((x) => `${x.t} ${x.w}×${x.h}`).join(', ')}`);
        const smallish = r.small.filter((x) => x.h >= 24 && x.w >= 24);
        if (smallish.length) c.warn(`${name}: touch targets under 36px`, smallish.map((x) => `${x.t} ${x.w}×${x.h}`));
        if (state === 'awake') { const st = await stage(page); if (!st.finite) findings.push(`${name}: camera NaN`); const seen = await lookAtStage(page); if (seen.mean < 12) findings.push(`${name}: sky black (mean ${seen.mean.toFixed(1)})`); }
        await page.screenshot(c.evidencePath(`${name}.png`));
        if (vp.width > 720 && vp.height <= 560 && (name === 'hold' || name === 'bestiary')) {
          await page.clickSel('.topbar .path.min .path-pill');
          await page.waitFor(`document.activeElement.matches('.path:not(.min) h2')`, { what: 'the open guide on ' + name });
          await page.key('Escape');
          await page.waitFor(`document.activeElement.matches('.topbar .path.min .path-pill')`, { what: 'focus back on the owl' });
        }
      }
      expect.eq(findings.length, 0, 'layout failures', findings);
      expect.noErrors(page.errors(ALLOW), 'console');
    });
  }
  await t.test('the Hold’s roster shows a useful number of rows on every device (not two of fifteen)', 'S1', async (c) => {
    const rows = [], bad = [];
    for (const [dev, vp] of DEVICES) {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: vp });
      await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(1200);
      const r = await page.eval(`(() => { const list = document.querySelector('.roster-panel .list'); const li = list.querySelector('li'); const lb = list.getBoundingClientRect(); const own = getComputedStyle(list).overflowY !== 'visible' && list.scrollHeight > list.clientHeight + 2; const pageScrolls = document.scrollingElement.scrollHeight > innerHeight + 4; const visible = Math.floor(lb.height / Math.max(1, li.offsetHeight)); return { visible, listH: Math.round(lb.height), rowH: li.offsetHeight, own, pageScrolls }; })()`);
      // a list that scrolls in its own box must show a few rows; on a page that scrolls as a whole the rows simply follow on
      if (!r.own && r.pageScrolls) { rows.push(`${dev}: the roster flows with the page`); continue; }
      rows.push(`${dev}: ${r.visible} rows visible (list ${r.listH}px, row ${r.rowH}px)`);
      if (r.visible < 2) bad.push(`${dev}: only ${r.visible} roster rows visible in its box (list ${r.listH}px)`);
      else if (r.visible < 3) c.warn(`${dev}: only ${r.visible} roster rows visible before scrolling`);
    }
    ctx.report.note('roster rows by device: ' + rows.join(' · '));
    expect.eq(bad.length, 0, 'devices where the roster shows (almost) nothing', bad);
  });
  await t.test('Ysolde never covers the control she points at (phone, phone sideways, tablet), at rest and after "Show me"', 'S1', async (c) => {
    // the 2026-10-13 playtests: her card or pill sat over Summon, the Atlas list, Guard and Tithe right after "Show me"
    const { w, guilds } = ctx.sky;
    const nw = ctx.worldLib.addWarden(w, { name: 'Lantern', guildId: guilds.hearth.id, beasts: [[1]], planetOre: 5 });
    w.anyAddressPlayer = nw.pid;
    const bad = [], seen = [];
    const measure = (when, dev) => page.eval(`(() => {
      const t = [...document.querySelectorAll('[data-tut="summon"]')].find((e) => e.getBoundingClientRect().width), p = document.querySelector('.path');
      if (!t || !p) return { missing: !t ? 'Summon' : 'Ysolde' };
      const a = t.getBoundingClientRect(), b = p.getBoundingClientRect(), on = a.bottom > 0 && a.top < innerHeight;
      return { on, hit: on && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top, folded: p.classList.contains('min'),
        target: [a.left, a.top, a.right, a.bottom].map(Math.round), ysolde: [b.left, b.top, b.right, b.bottom].map(Math.round) };
    })()`).then((r) => { seen.push(`${dev} ${when}: ${JSON.stringify(r)}`); if (r.missing) bad.push(`${dev} ${when}: no ${r.missing}`); else if (r.hit) bad.push(`${dev} ${when}: Ysolde ${r.ysolde} covers Summon ${r.target}`); return r; });
    try {
      for (const [dev, vp] of [['phone 390×844', { width: 390, height: 844, mobile: true }], ['phone landscape 844×390', { width: 844, height: 390, mobile: true }], ['tablet 1180×820', { width: 1180, height: 820, mobile: true }]]) {
        const storage = { 'wyrmhold.prologue': 'seen', 'wyrmhold.tour.hold': 'seen', 'wyrmhold.music': 'off', 'wyrmhold.path.hidden': '0', ['wyrmhold.path.' + nw.pid]: JSON.stringify({ wyrm: true }) };
        await openGame(page, ctx.app.url, '#/hold', { storage, sworn: true, playerId: nw.pid, viewport: vp });
        await awake(page);
        await page.waitFor(`document.querySelector('[data-tut="summon"]') && document.querySelector('.path .path-pill, .path .path-say')`, { what: 'Summon and Ysolde', timeout: 30000 });
        await sleep(1500);
        await measure('at rest', dev);
        // open her if she waits as a pill, then "Show me"
        if (await page.eval(`document.querySelector('.path').classList.contains('min')`)) { await page.eval(`document.querySelector('.path-pill').click()`); await sleep(700); }
        await page.eval(`[...document.querySelectorAll('.path button')].find((b) => /Show me/.test(b.textContent)).click()`);
        // she points (focus on Summon), the page scrolls it into view, and she steps aside if she would cover it
        await page.waitFor(`document.activeElement && document.activeElement.dataset.tut === 'summon'`, { what: '"Show me" to reach Summon', timeout: 20000 }).catch(() => null);
        await page.waitFor(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`, { what: 'Summon in view', timeout: 10000 }).catch(() => null);
        await sleep(1500);
        const r = await measure('after Show me', dev);
        if (!r.missing && !r.on) bad.push(`${dev}: Summon is not brought into view`);
        await page.screenshot(c.evidencePath(`ysolde-${vp.width}x${vp.height}.png`));
      }
    } finally { w.anyAddressPlayer = ctx.sky.me.pid; }
    ctx.report.note('Ysolde and her target: ' + seen.join(' · '));
    expect.eq(bad.length, 0, 'Ysolde over the control she points at', bad);
  });
  await t.test('resizing a live screen (desktop → phone → desktop) keeps the sky and panels sound', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: { width: 1280, height: 800 } });
    await awake(page); await sleep(800);
    for (const vp of [{ width: 390, height: 844, mobile: true }, { width: 844, height: 390, mobile: true }, { width: 1440, height: 900 }]) {
      await page.setViewport(vp.width, vp.height, { mobile: !!vp.mobile }); await sleep(900);
      const st = await stage(page); expect.ok(st.finite, `camera finite at ${vp.width}×${vp.height}`);
      const r = await page.eval(`({ sideways: document.documentElement.scrollWidth > innerWidth + 1, canvasW: document.querySelector('#app canvas').clientWidth })`);
      expect.ok(!r.sideways, `no sideways scroll at ${vp.width}`);
      expect.ok(Math.abs(r.canvasW - vp.width) < 4, `the canvas follows the viewport (${r.canvasW} vs ${vp.width})`);
    }
    expect.noErrors(page.errors(ALLOW), 'console');
  });

  /* ── The world behind the panels (2026-10-14 playtests: "Bro let me SEE my dragon") ── */
  const PHONE_UP = { width: 390, height: 844, mobile: true }, PHONE_SIDE = { width: 844, height: 390, mobile: true }, TABLET = { width: 1180, height: 820, mobile: true };
  /** The share of the screen where a touch lands on the sky itself (a grid of probes; tags and windows let touches through). */
  const openShare = () => page.eval(`(() => { const c = document.querySelector('#app .stage canvas'); let open = 0, n = 0; for (let y = 4; y < innerHeight; y += innerHeight / 16) for (let x = 4; x < innerWidth; x += innerWidth / 24) { n++; if (document.elementFromPoint(x, y) === c) open++; } return open / n; })()`);
  /** Where a unit is on screen this frame (through the scene's own camera), and whether a touch there would reach the sky. */
  const onScreen = (id) => page.eval(`(() => { const c = document.querySelector('#app .stage canvas'), k = c.__wyrmCtl, st = window.__wyrmStage; const w = k && k.where(${JSON.stringify(id)}); if (!w || !st) return null; const v = st.camera.position.clone().set(w[0], w[1], w[2]); st.camera.updateMatrixWorld(); v.project(st.camera); const b = c.getBoundingClientRect(); const x = b.left + (v.x + 1) / 2 * b.width, y = b.top + (1 - v.y) / 2 * b.height; const inside = v.z < 1 && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight; const at = inside ? document.elementFromPoint(x, y) : null; return { x: Math.round(x), y: Math.round(y), inside, open: at === c, under: at && at !== c ? (at.closest('section, aside, nav, header, .glass') || at).getAttribute('aria-label') || at.className : null }; })()`);

  await t.test('“look at the world” tucks the panels away and brings them back, remembered per screen, by key and touch', 'S1', async (c) => {
    const bad = [];
    const tiny={width:320,height:568,mobile:true};
    for (const [route, vp] of [['#/hold', PHONE_SIDE], ['#/skirmish/' + ctx.sky.foe.pid, PHONE_SIDE], ['#/bestiary', PHONE_UP], ['#/atlas', TABLET], ['#/skirmish/'+ctx.sky.foe.pid,tiny]]) {
      await openGame(page, ctx.app.url, route, { sworn: true, playerId: ctx.sky.me.pid, viewport: vp });
      await awake(page); await sleep(1200);
      const state = () => page.eval(`(() => { const b = document.querySelector('.world-btn'); const shown = (s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length > 0); const r = b && b.getBoundingClientRect(); const u = document.querySelector('.btn.unleash'), ur = u && u.getBoundingClientRect();
        return { has: !!b, name: b && b.getAttribute('aria-label'), pressed: b && b.getAttribute('aria-pressed'), on: document.body.classList.contains('world-view'), panels: shown('.hud .cols > *'), btnOn: !!r && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, h: r ? Math.round(r.height) : 0, focusable: !!b && b.tabIndex >= 0, strike: !!ur && ur.width > 0 && ur.top >= 0 && ur.bottom <= innerHeight }; })()`);
      const s0 = await state();
      if (!s0.has || !s0.name || s0.pressed !== 'false' || !s0.focusable) { bad.push(`${route}: no named, focusable toggle (${JSON.stringify(s0)})`); continue; }
      if (!s0.panels) bad.push(`${route}: the panels were hidden before the toggle`);
      if (vp.mobile && s0.h < 36) bad.push(`${route}: the toggle is ${s0.h}px tall, under a finger's 36`);
      await page.clickSel('.world-btn'); await sleep(900);
      const s1 = await state();
      if (!s1.on || s1.pressed !== 'true' || s1.panels) bad.push(`${route}: the toggle did not tuck the panels away (${JSON.stringify(s1)})`);
      if (!s1.btnOn) bad.push(`${route}: the way back is not on screen in the world view`);
      const fits=await page.eval(`const label=document.querySelector('.world-btn .t');
        const b=label.closest('button'), r=b.getBoundingClientRect(), t=label.getBoundingClientRect();
        return t.width>0 && t.left>=r.left && t.right<=r.right && r.right<=innerWidth && r.left>=0 && b.getAttribute('aria-label')===label.textContent;`);
      if (!fits) bad.push(`${route}: the return label is clipped or unnamed`);
      if (vp===tiny) await page.screenshot(c.evidencePath('return-to-panels.png'));
      if (route.startsWith('#/skirmish') && !s1.strike) bad.push(`${route}: the strike button vanished with the panels: a fight could not go on`);
      if (vp === PHONE_SIDE && route === '#/hold') { const share = await openShare(); if (share < 0.8) bad.push(`${route}: the world view leaves only ${Math.round(share * 100)}% of the screen to the sky`); await page.screenshot(c.evidencePath('hold-world-view-844.png')); }
      // remembered: leave the screen and come back
      await go(page, '#/grimoire'); await go(page, route);
      await page.waitFor(`!!document.querySelector('.world-btn')`, { what: 'the toggle to return with the screen', timeout: 60000 }); await sleep(800);
      const s2 = await state();
      if (!s2.on || s2.pressed !== 'true') bad.push(`${route}: the world view was not remembered on coming back`);
      // Escape brings the panels back
      await page.eval(`document.querySelector('.world-btn').focus()`);
      await page.key('Escape', { code: 'Escape' }); await sleep(700);
      const s3 = await state();
      if (s3.on || s3.pressed !== 'false' || !s3.panels) bad.push(`${route}: Escape did not bring the panels back (${JSON.stringify(s3)})`);
    }
    expect.eq(bad.length, 0, 'world view failures', bad);
    expect.noErrors(page.errors(ALLOW), 'console');
  });

  await t.test('a phone held sideways (844×390): one slim bar, and a useful share of the sky open on the Hold and the Skirmish', 'S1', async (c) => {
    const bad = [], seen = [];
    for (const [name, route] of [['hold', '#/hold'], ['skirmish', '#/skirmish/' + ctx.sky.foe.pid]]) {
      await openGame(page, ctx.app.url, route, { sworn: true, playerId: ctx.sky.me.pid, viewport: PHONE_SIDE });
      await awake(page); await sleep(2000);
      const share = await openShare();
      const bar = await page.eval(`(() => { const r = document.querySelector('.topbar').getBoundingClientRect(); const m = document.querySelector('.nav-menu'); return { h: Math.round(r.height), menu: !!m && m.getClientRects().length > 0 }; })()`);
      seen.push(`${name}: ${Math.round(share * 100)}% open sky, bar ${bar.h}px`);
      if (share < 0.35) bad.push(`${name}: only ${Math.round(share * 100)}% of the screen shows the sky`);
      if (bar.h > 64) bad.push(`${name}: the top bar is ${bar.h}px of 390`);
      if (!bar.menu) bad.push(`${name}: the roads have no menu`);
      if (name === 'skirmish') {
        const u = await page.eval(`(() => { const r = document.querySelector('.btn.unleash').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`);
        if (u.bottom > PHONE_SIDE.height) bad.push(`skirmish: the big button is below the fold (${u.top}–${u.bottom})`);
      }
      await page.screenshot(c.evidencePath(`${name}-844x390.png`));
    }
    // the roads menu opens, lists every road, and closes on Escape
    await page.clickSel('.nav-menu'); await sleep(300);
    const roads = await page.eval(`[...document.querySelectorAll('.topbar .nav a')].filter((a) => a.getClientRects().length > 0).map((a) => a.textContent)`);
    if (roads.length < 6) bad.push(`the roads menu shows ${roads.length} roads`);
    await page.key('Escape', { code: 'Escape' }); await sleep(200);
    if (await page.eval(`document.querySelector('.topbar').classList.contains('nav-open')`)) bad.push('Escape did not fold the roads menu');
    ctx.report.note('sideways phone: ' + seen.join(' · '));
    expect.eq(bad.length, 0, 'sideways phone layout', bad);
    expect.noErrors(page.errors(ALLOW), 'console');
  });

  await t.test('choosing a flying beast frames it where the warden can see it (phone upright, sideways, tablet), and follows it', 'S1', async (c) => {
    const me = ctx.sky.me, flyers = [[me.beasts[5].Struct.id, 'Shade Owl'], [me.beasts[3].Struct.id, 'Moth Galleon']];
    const bad = [];
    for (const [dev, vp] of [['390×844', PHONE_UP], ['844×390', PHONE_SIDE], ['1180×820', TABLET]]) {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: me.pid, viewport: vp });
      await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(1500);
      for (const [id, name] of flyers) {
        await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(id)}]').click(); window.scrollTo(0, 0); document.querySelector('.hud').scrollTop = 0;`);
        // the eye eases in over a second or two of frames (far longer under software rendering): wait for it to arrive
        await sleep(1500);
        await page.waitFor(`(() => { const k = document.querySelector('#app .stage canvas').__wyrmCtl.census(); return k.selected === ${JSON.stringify(id)} && k.settled; })()`, { what: `the camera to settle on the ${name}`, timeout: 120000 });
        const a = await onScreen(id);
        await sleep(3000);
        const b = await onScreen(id);
        for (const [when, p] of [['once settled', a], ['three seconds on', b]]) if (!p || !p.inside || !p.open) bad.push(`${dev}: the ${name} ${when} is ${!p ? 'nowhere' : !p.inside ? `off screen (${p.x}, ${p.y})` : `under ${p.under} (${p.x}, ${p.y})`}`);
        if (vp === TABLET) await page.screenshot(c.evidencePath(`${name.replace(' ', '-')}-${dev}.png`));
      }
    }
    expect.eq(bad.length, 0, 'flyers framed out of sight', bad);
    expect.noErrors(page.errors(ALLOW), 'console');
  });

  await t.test('touch: a drag on the panels scrolls them, never the camera; on an upright phone a swipe on the sky scrolls the page', 'S1', async () => {
    const bad = [];
    // a WebDriver touch drag never pans a page natively in Firefox (not even a plain long one): there only the
    // camera half of this check can be judged
    const pans = page.kind !== 'firefox';
    if (!pans) ctx.report.note('touch: Firefox cannot pan a page from a synthetic touch drag; only "the camera stays put" was checked');
    const strayed = () => page.eval(`document.querySelector('#app .stage canvas').__wyrmCtl.census().strayed`);
    const swipe = (x, y, dy) => page.send('Input.synthesizeScrollGesture', { x, y, xDistance: 0, yDistance: -dy, gestureSourceType: 'touch', speed: 900 }).then(() => sleep(800));
    // sideways: the panels' column, on a panel and on the gap between two of them
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: PHONE_SIDE });
    await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(1500);
    for (const [where, probe] of [['a panel', `(() => { const r = document.querySelector('.roster-panel h2').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; })()`], ['the gutter beside the panels', `({ x: innerWidth - 4, y: 250 })`]]) {
      await page.eval(`document.querySelector('.hud').scrollTop = 0`); await sleep(300);
      const p = await page.eval(probe), top0 = await page.eval(`document.querySelector('.hud').scrollTop`);
      await swipe(p.x, Math.min(p.y, 360), 160);
      const top1 = await page.eval(`document.querySelector('.hud').scrollTop`);
      if (pans && top1 < top0 + 40) bad.push(`844×390: a drag on ${where} did not scroll the panels (${top0} → ${top1})`);
      if (await strayed()) bad.push(`844×390: a drag on ${where} turned the camera`);
    }
    // upright: a vertical swipe on the window onto the sky scrolls the page rather than tipping the camera
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: PHONE_UP });
    await awake(page); await sleep(1500);
    const w = await page.eval(`(() => { const r = document.querySelector('.isle-window').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.7 }; })()`);
    await swipe(w.x, w.y, 200);
    const y = await page.eval(`window.scrollY || document.scrollingElement.scrollTop`);
    if (pans && y < 40) bad.push(`390×844: a swipe up on the sky did not scroll the page (scrollY ${y})`);
    if (await strayed()) bad.push('390×844: a swipe up on the sky tipped the camera');
    // and a sideways drag on the sky still turns the isle
    await page.eval(`window.scrollTo(0, 0)`); await sleep(400);
    const w2 = await page.eval(`(() => { const r = document.querySelector('.isle-window').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await page.send('Input.synthesizeScrollGesture', { x: w2.x + 80, y: w2.y, xDistance: -160, yDistance: 0, gestureSourceType: 'touch', speed: 900 }); await sleep(800);
    if (!(await strayed())) bad.push('390×844: a sideways drag on the sky no longer turns the isle');
    expect.eq(bad.length, 0, 'drags that went to the wrong place', bad);
  });

  await t.test('the Elder Wyrm card’s realm buttons are fully on screen and touchable at 1280×800 and 1180×820', 'S1', async (c) => {
    const bad = [];
    for (const vp of [{ width: 1280, height: 800 }, TABLET]) {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: vp });
      await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(1200);
      await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(ctx.sky.me.beasts[0].Struct.id)}]').click()`); await sleep(1200);
      const r = await page.eval(`(() => { const g = document.querySelector('[aria-label="Soar to a realm"]'); if (!g) return null; return [...g.querySelectorAll('button')].map((b) => { const q = b.getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return { t: b.textContent, top: Math.round(q.top), bottom: Math.round(q.bottom), on: q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth, hit: !!at && b.contains(at) }; }); })()`);
      if (!r) { bad.push(`${vp.width}×${vp.height}: no realm buttons on the Wyrm's card`); continue; }
      for (const b of r) if (!b.on || !b.hit) bad.push(`${vp.width}×${vp.height}: ${b.t} is ${!b.on ? 'off screen' : 'covered'} (${b.top}–${b.bottom})`);
      await page.screenshot(c.evidencePath(`wyrm-card-${vp.width}x${vp.height}.png`));
    }
    expect.eq(bad.length, 0, 'realm buttons out of reach', bad);
  });
  await t.test('the battle camera follows a phone scroll without dragging the champions behind the controls', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/skirmish/'+ctx.sky.foe.pid,
      {sworn:true, playerId:ctx.sky.me.pid, viewport:{width:390,height:844,mobile:true}});
    await awake(page);
    await page.waitFor("document.querySelector('.stage canvas')?.__wyrmCtl?.census().units.length >= 10");
    await sleep(900);
    const slip=await page.eval(`
      const w=document.querySelector('.isle-window'), st=window.__wyrmStage;
      const next=()=>new Promise(r=>requestAnimationFrame(r));
      const start=w.getBoundingClientRect().top;
      const errors=[];
      for (const edge of ['start','center','start']) {
        w.scrollIntoView({block:edge,behavior:'instant'});
        // Allow one composited frame for the scroll to reach WebGL.
        await next(); await next();
        const b=w.getBoundingClientRect(), actual=innerHeight/2-(st.camera.view?.enabled ? st.camera.view.offsetY : 0);
        errors.push(Math.abs((b.top+b.bottom)/2-actual));
      }
      return {moved:start-w.getBoundingClientRect().top,errors};`);
    expect.gte(slip.moved,100,'the page really scrolled',slip);
    expect.lte(Math.max(...slip.errors),2,'sky centred on the visible opening in CSS pixels',slip);
  });
  await page.close();
}
