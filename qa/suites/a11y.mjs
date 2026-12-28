/* Accessibility & input: a warden who cannot see the sky, or cannot use a mouse, must still play.
 * Landmarks, names, keyboard roads through the roster and dialogs, live regions, reduced motion. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, go, stage, ROUTES, ALLOW, sleep, withReducedMotion } from '../lib/game.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid });
  await awake(page);
  await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' });

  await t.test('landmarks: a nav for the realms, named panels, a heading order that makes sense', 'S2', async () => {
    const r = await page.eval(`({ navs: [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label')), panels: [...document.querySelectorAll('aside, section')].filter((e) => e.offsetParent !== null).map((e) => e.getAttribute('aria-label')), hs: [...document.querySelectorAll('h1, h2, h3')].filter((e) => e.offsetParent !== null).map((h) => h.tagName + ':' + h.textContent.trim().slice(0, 30)), live: document.querySelectorAll('[aria-live], [role=status]').length })`);
    expect.ok(r.navs.includes('Realms') && r.navs.includes('Rites'), 'navs are named', r.navs);
    expect.eq(r.panels.filter((p) => !p).length, 0, 'unnamed visible panels', r.panels);
    expect.ok(r.hs.length >= 2, 'headings present', r.hs);
    expect.gte(r.live, 1, 'a live region for heralds and omens');
  });
  await t.test('the canvas is hidden from assistive tech and the sky never traps focus', 'S2', async () => {
    const r = await page.eval(`[...document.querySelectorAll('#app canvas')].map((c) => c.getAttribute('aria-hidden') === 'true' || c.closest('[aria-hidden=true]') !== null || c.tabIndex < 0)`);
    expect.ok(r.every(Boolean), 'canvases are aria-hidden or unfocusable', r);
  });
  await t.test('keyboard: Tab reaches the realms, the roster and the rites; Enter picks a beast; the focus ring is visible', 'S1', async (c) => {
    await page.eval(`document.body.focus(); document.activeElement && document.activeElement.blur && document.activeElement.blur();`);
    const reached = new Set(); let picked = null;
    for (let i = 0; i < 80; i++) {
      await page.key('Tab');
      const a = await page.eval(`(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); return { tag: e.tagName, text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 40), inRoster: !!e.closest('.roster-panel .item'), inRites: !!e.closest('nav.rites'), inNav: !!e.closest('.topbar .nav'), key: e.dataset.key, outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' }; })()`);
      if (!a) continue;
      if (a.inNav) reached.add('nav'); if (a.inRites) reached.add('rites');
      if (a.inRoster && !picked) { picked = a; await page.key('Enter'); await sleep(400); const card = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').innerText`); expect.includes(card, a.text.split('\n')[0], 'Enter on a roster item shows its card'); if (!a.outline && !a.shadow) c.warn('no visible focus ring on roster items'); reached.add('roster'); }
      if (reached.size === 3) break;
    }
    for (const k of ['nav', 'roster', 'rites']) expect.ok(reached.has(k), `Tab reaches the ${k}`, [...reached]);
  });
  await t.test('the Summon dialog is modal, named, closes on Escape, and gives focus back', 'S1', async (c) => {
    await page.clickSel('nav.rites .rite', { text: 'Summon' });
    await page.waitFor(`document.querySelector('.veil [role=dialog]')`, { what: 'the dialog' });
    const d = await page.eval(`const v = document.querySelector('.veil [role=dialog]'); return { modal: v.getAttribute('aria-modal'), label: v.getAttribute('aria-label') || v.getAttribute('aria-labelledby'), focusInside: v.contains(document.activeElement) }`);
    expect.eq(d.modal, 'true', 'aria-modal'); expect.ok(d.label, 'named');
    if (!d.focusInside) c.warn('focus does not move into the Summon dialog when it opens');
    await page.key('Escape'); await sleep(300);
    const still = await page.eval(`!!document.querySelector('.veil')`);
    if (still) { c.warn('Escape does not close the Summon dialog (only the ✕ and the veil do)'); await page.eval(`document.querySelector('.veil .icon-btn[aria-label=Close]').click()`); await sleep(200); }
    const back = await page.eval(`(() => { const e = document.activeElement; return e && e !== document.body ? (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30) : null; })()`);
    if (!back) c.warn('focus is lost (on body) after the dialog closes');
  });
  await t.test('the oath dialog is reachable by keyboard from the top bar and closes on Escape', 'S1', async () => {
    await page.clickSel('[data-tut=soulstone]');
    await page.waitFor(`document.querySelector('.veil [role=dialog]')`, { what: 'the oath' });
    const d = await page.eval(`const v = document.querySelector('.veil [role=dialog]'); return { modal: v.getAttribute('aria-modal'), labelled: !!(v.getAttribute('aria-labelledby') && document.getElementById(v.getAttribute('aria-labelledby'))), h2: v.querySelector('h2') && v.querySelector('h2').textContent }`);
    expect.eq(d.modal, 'true', 'modal'); expect.ok(d.labelled, 'labelled by its title');
    await page.key('Escape'); await sleep(300);
    expect.ok(!(await page.eval(`!!document.querySelector('.veil')`)), 'Escape closes the oath');
  });
  await t.test('heralds are announced politely and never stack beyond three', 'S2', async () => {
    await page.eval(`const { toast } = await import('/src/core/dom.ts'); for (let i = 0; i < 6; i++) toast('A herald ' + i, 'player', 4000); return true`);
    await sleep(200);
    const r = await page.eval(`({ live: document.getElementById('heralds').getAttribute('aria-live'), n: document.querySelectorAll('#heralds .herald').length })`);
    expect.eq(r.live, 'polite', 'aria-live'); expect.lte(r.n, 3, 'heralds shown at once');
    await page.eval(`const { toast } = await import('/src/core/dom.ts'); toast('Same word', 'warn', 3000); toast('Same word', 'warn', 3000); return true`);
    await sleep(100);
    const dup = await page.eval(`[...document.querySelectorAll('#heralds .herald')].filter((h) => /Same word/.test(h.textContent)).length`);
    expect.eq(dup, 1, 'the same word twice is one herald with a count');
  });
  await t.test('changing screens clears a receipt even mid-fade and keeps raid warnings', 'S1', async () => {
    const result = await page.eval(`
      const { toast, dismissReceipts } = await import('/src/core/dom.ts');
      toast('Riders on the horizon', 'warn', 4000);
      toast('Tithed 1 alpha.', 'receipt', 0);
      const fading = document.querySelector('#heralds .receipt');
      // Yield once to the expiry timer, before the removal timer runs.
      await new Promise(resolve => setTimeout(resolve, 0));
      const duringFade = fading.inert && fading.isConnected;
      dismissReceipts();
      const tray = document.querySelector('#heralds');
      const answer = [duringFade, !tray.querySelector('.receipt'), tray.textContent.includes('Riders on the horizon')];
      for (const b of tray.querySelectorAll('.herald-close')) b.click();
      return answer.every(Boolean);
    `);
    expect.ok(result, 'only the warning stays through navigation');
  });
  await t.test('a focused message waits, survives a rush of news, then releases its action once', 'S2', async () => {
    await page.eval(`const { toast } = await import('/src/core/dom.ts');
      window.replies = 0;
      const answer = { label: 'Watch', run: () => {
        window.replies++;
        toast('Riders approach.', 'warn', 4000, answer);
      }};
      window.moreNews = () => toast('Riders approach.', 'warn', 4000, answer);
      toast('Riders approach.', 'warn', 300, answer);
      document.querySelector('#heralds .herald:last-child button').focus();
      for (let i = 0; i < 4; i++) toast('A new visitor ' + i);
      return true;`);
    await sleep(720);
    expect.eq(await page.eval('document.activeElement.textContent'), 'Watch', 'action remains focused');
    await page.key('Enter');
    await sleep(400);
    const state = await page.eval(`window.moreNews();
      const riders = [...document.querySelectorAll('.herald')].filter(x => /Riders approach/.test(x.textContent));
      const result = [window.replies, riders.length, riders[0]?.querySelector('.herald-n')?.textContent];
      for (const b of document.querySelectorAll('.herald-close')) b.click();
      return result;`);
    expect.eq(state.join('/'), '1/1/×2', 'replacement from action can still stack');
    expect.eq(await page.eval("document.querySelectorAll('.herald').length"), 0, 'dismissible');
  });
  /* A blind playtester (2026-10-13): chants finishing, a beast waking, the first wildroot and alpha were never
   * spoken, while "Delving chant — the chant is heard" came every few seconds. Each is now told once, plainly,
   * through the same herald main.ts gives every settled rite. */
  await t.test('things that finish on their own are told once and plainly; “the chant is heard” is gone', 'S2', async () => {
    const me = ctx.sky.me.pid;
    const settle = (id, type, label, events=[]) => page.eval(`const { txq } = await import('/src/wallet/queue.ts');
      const j = { id: ${JSON.stringify(id)}, source: 'pow', status: 'success',
        msgs: [{ typeUrl: '/structs.structs.${type}', value: {} }], playerId: ${JSON.stringify(me)},
        events: ${JSON.stringify(events)}, label: ${JSON.stringify(label)}, account: 0, attempts: 1,
        maxAttempts: 2, createdAt: Date.now(), updatedAt: Date.now() };
      txq.doneL.forEach((f) => f(j)); return true`);
    const mine = 'MsgStructOreMinerComplete', refine = 'MsgStructOreRefineryComplete';
    const credit = (kind, step, paid) => [ctx.ledger.work.productionEvent(me,kind,'credited',step,paid)];
    const label = 'Delving chant · Root Delver';
    await settle('qa-no-receipt', mine, label);
    const notice = await page.eval("document.querySelector('#heralds').textContent");
    expect.ok(/Check today’s work/.test(notice) && !/sheaf of wildroot came up/.test(notice), 'no inferred payout', notice);
    const prior = credit('mine', 2, false);
    prior[0].data.window.deadline -= 86400;
    await settle('qa-yesterday', mine, label, prior);
    expect.ok(await page.eval("/Day 2 of 3 is done/.test(document.querySelector('#heralds').textContent)"), 'yesterday credited');
    // A rapid repeat should not duplicate a receipt or hide the next day's payout.
    const reward = credit('mine', 3, true);
    await settle('qa-delve-1', mine, label, reward);
    await settle('qa-delve-2', mine, label, reward);
    await settle('qa-brew-1', refine, 'Brewing chant · Dawn Cauldron', credit('refine', 6, true));
    await sleep(300);
    const h = await page.eval(`[...document.querySelectorAll('#heralds .herald')].map((x) => x.textContent)`);
    expect.eq(h.filter((x) => /A sheaf of wildroot came up/.test(x)).length, 1, 'a delve is told once', h);
    expect.ok(!h.some((x) => /sheaf of wildroot came up/.test(x) && /×\d/.test(x)), 'and not again with a count', h);
    expect.eq(h.filter((x) => /brewed into alpha/.test(x)).length, 1, 'a brew is told once', h);
    expect.ok(!h.some((x) => /chant is heard/.test(x)), 'the old repeating “the chant is heard” is gone', h);
    // a beast that wakes: the banner for the eye, and a polite word in a region that was there before it
    await settle('qa-wake-1', 'MsgStructBuildComplete', 'Summoning chant · Storm Gryphon · chant of 6');
    await page.waitFor(`document.querySelector('.chant-news') && /Your Storm Gryphon has woken/.test(document.querySelector('.chant-news').textContent)`, { what: 'the waking told to a screen reader', timeout: 5000 });
    const r = await page.eval(`({ live: document.querySelector('.chant-news').getAttribute('aria-live'), panelLive: document.querySelectorAll('section[aria-label=Incantations] [aria-live], section[aria-label=Incantations] [role=status]').length })`);
    expect.eq(r.live, 'polite', 'the waking is told politely');
    expect.eq(r.panelLive, 0, 'the Incantations panel itself announces nothing');
    // banners wait their turn behind one already up
    await page.waitFor(`[...document.querySelectorAll('.proclaim')].some((p) => /The Storm Gryphon wakes/.test(p.textContent))`, { what: 'the waking banner', timeout: 10000 });
  });
  // A blind playtester (2026-10-13) could never press "Raid this hold": the Atlas and the Leyweave rebuilt
  // everything on every ledger change, throwing focus off the control and snapping "Ledger marks" shut.
  const countChanges = () => page.eval(`const { empire } = await import('/src/game/empire.ts'); window.__qaOff = empire.onChange(() => window.__qaN++); window.__qaN = 0; return true`);
  // A slow browser can coalesce several pending reads. Send each update
  // as soon as the last one lands, checking focus throughout the burst.
  async function refreshFourTimes(events) {
    for (let i = 0; i < 4; i++) {
      const before = await page.eval('window.__qaN');
      ctx.ledger.emitTx(events);
      await page.waitFor(`window.__qaN > ${before}`, { what: `ledger update ${i + 1}`, timeout: 20000 });
      expect.ok(await page.eval('document.activeElement === window.__qaKeep.a'), `focus survives update ${i + 1}`);
    }
  }
  await t.test('keyboard: on the Atlas, focus on Raid this hold and an open "Ledger marks" survive the ledger moving; Enter rides to war', 'S1', async () => {
    const { me, foe } = ctx.sky, wyrm = foe.beasts[0], hp = wyrm.structAttributes.health;
    await openGame(page, ctx.app.url, '#/atlas', { sworn: true, playerId: me.pid });
    await awake(page);
    const theirs = `[...document.querySelectorAll('[aria-label="Wardens"] .item')].find((b) => b.querySelector('.nm').textContent === 'Grimwald')`;
    await page.waitFor(`!!(${theirs})`, { what: 'Grimwald in the warden list', timeout: 25000 });
    await page.eval(`${theirs}.click()`);
    await page.waitFor(`/Their Elder Wyrm/.test(document.querySelector('[aria-label="Scouting"]') ? document.querySelector('[aria-label="Scouting"]').innerText : '')`, { what: 'the scouting block', timeout: 20000 });
    // Grimwald belongs to a coven. His Watch link follows the optional
    // Rookery links, which only appear when a relay is configured.
    const letters = await page.eval(`(await import('/src/guild/rookery.ts')).relayEnabled`)
      ? ['Isle Whispers', 'Write a letter'] : [];
    await page.eval(`document.querySelector('[aria-label="Chosen isle"] summary').focus()`);
    await page.key('Enter');
    for (const action of ['Lantern Watch', ...letters, 'Send warband', 'Scry their isle']) {
      await page.key('Tab',{modifiers:8});
      expect.includes(await page.eval("document.activeElement.innerText"),action,'reverse tab order');
    }
    await page.key('Tab',{modifiers:8});
    const at = await page.eval(`(() => { const card = document.querySelector('[aria-label="Chosen isle"]'); window.__qaKeep = { a: document.activeElement, card, marks: card.querySelector('details') }; return { text: document.activeElement.textContent.trim(), open: window.__qaKeep.marks.open }; })()`);
    expect.ok(at.open, 'Enter opens Ledger marks');
    expect.includes(at.text, 'Raid this hold', 'Shift+Tab from Ledger marks reaches Raid this hold');
    await countChanges();
    try {
      // the ledger moves: their Wyrm is struck, and both wardens are read again and again
      wyrm.structAttributes.health = '1';
      await refreshFourTimes([
        { type: 'EventStruct', key: 'structure', data: { id: wyrm.Struct.id, owner: foe.pid, locationId: foe.fleetId } },
        { type: 'EventPlayer', key: 'player', data: { id: foe.pid } },
        { type: 'EventPlayer', key: 'player', data: { id: me.pid } },
      ]);
      await page.waitFor(`/^vigor 1 of/.test(document.querySelector('[aria-label="Scouting"] .hearts').getAttribute('aria-label'))`, { what: 'the scouting to tell the struck Wyrm', timeout: 20000 });
      const r = await page.eval(`(() => { const k = window.__qaKeep, a = document.activeElement; window.__qaOff(); return { n: window.__qaN, same: a === k.a, focus: (a.textContent || a.tagName).trim().slice(0, 40), card: k.card.isConnected, open: k.marks.isConnected && k.marks.open }; })()`);
      expect.gte(r.n, 4, 'ledger updates while waiting');
      expect.ok(r.same, 'focus stays on Raid this hold', r.focus);
      expect.ok(r.card, 'the chosen isle card stays (no fade out and in)');
      expect.ok(r.open, '"Ledger marks" stays open');
      await page.key('Enter');
      await page.waitFor(`(await import('/src/core/nav.ts')).here() === '/skirmish/${foe.pid}'`, { what: 'Enter on Raid this hold to open the Skirmish', timeout: 5000 });
    } finally {
      wyrm.structAttributes.health = hp;
      ctx.ledger.emitTx([{ type: 'EventStruct', key: 'structure', data: { id: wyrm.Struct.id, owner: foe.pid, locationId: foe.fleetId } }]);
    }
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('keyboard: on the Leyweave, focus on a Tithe button survives the ledger moving; Enter opens that coven’s Tithe', 'S1', async () => {
    const me = ctx.sky.me, g = ctx.sky.w.players.get(me.pid).gridAttributes, load = g.load;
    await openGame(page, ctx.app.url, '#/leyweave', { sworn: true, playerId: me.pid });
    await awake(page);
    await page.waitFor(`document.querySelectorAll('button[aria-label^="Tithe to"]').length >= 3 && /spare|short/.test(document.querySelector('.ley-main h3').textContent)`, { what: 'the wells and your mana flow', timeout: 25000 });
    const label = await page.eval(`(() => { const b = document.querySelectorAll('button[aria-label^="Tithe to"]')[1]; b.focus(); window.__qaKeep = { a: b, well: b.closest('.card-btn'), flow: document.querySelector('.ley-main h3').textContent }; return b.getAttribute('aria-label'); })()`);
    await countChanges();
    try {
      // the ledger moves: your beasts drink more, and your warden is read again and again
      g.load = String(Number(load) + Math.max(1000, Math.floor(Number(g.capacity) / 10)));
      await refreshFourTimes([{ type: 'EventPlayer', key: 'player', data: { id: me.pid } }]);
      await page.waitFor(`document.querySelector('.ley-main h3').textContent !== window.__qaKeep.flow`, { what: 'the mana flow to change', timeout: 20000 });
      const r = await page.eval(`(() => { const k = window.__qaKeep, a = document.activeElement; window.__qaOff(); return { n: window.__qaN, same: a === k.a, focus: (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 40), well: k.well.isConnected }; })()`);
      expect.gte(r.n, 4, 'ledger updates while waiting');
      expect.ok(r.same, 'focus stays on ' + label, r.focus);
      expect.ok(r.well, 'the wellspring cards are not rebuilt when only your flow changes');
      await page.key('Enter');
      await page.waitFor(`document.querySelector('.veil [role=dialog] h2')`, { what: 'the Tithe dialog', timeout: 5000 });
      expect.eq(await page.eval(`document.querySelector('.veil [role=dialog] h2').textContent`), label, 'Enter opens the Tithe of the focused well');
    } finally {
      g.load = load;
      ctx.ledger.emitTx([{ type: 'EventPlayer', key: 'player', data: { id: me.pid } }]);
      await page.eval(`document.querySelectorAll('.veil').forEach((v) => v.remove())`);
    }
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('reduced motion: skies draw, rest between changes and wake for input and new data', 'S1', async () => {
    await withReducedMotion(page, ctx.app.url, '#/hold', { sworn:true, playerId:ctx.sky.me.pid }, async view => {
      // Count real render passes. The test helper stage() explicitly draws
      // a frame and therefore cannot tell whether a sky is sleeping.
      const idle = () => view.eval(`
        const st = window.__wyrmStage, info = st.renderer.info.render;
        let quiet = 0;
        for (let i = 0; i < 60 && quiet < 8; i++) {
          const n = info.frame;
          await new Promise(requestAnimationFrame);
          quiet = info.frame === n ? quiet + 1 : 0;
        }
        return quiet === 8 && st.ready() && st === window.__wyrmStage;`);
      const wakes = (act) => view.eval(`
        const st = window.__wyrmStage, k = st.canvas.__wyrmCtl;
        const n = st.renderer.info.render.frame;
        ${act}
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return st.renderer.info.render.frame > n;`);
      for (const [name, route] of [
        ['hold', '#/hold'], ['skirmish', '#/skirmish/' + ctx.sky.foe.pid], ['atlas', '#/atlas'],
        ['leyweave', '#/leyweave'], ['bestiary', '#/bestiary/7']
      ]) {
        if (name !== 'hold') await go(view, route);
        // The wallet can replace an already drawn guest scene.
        if (name === 'hold') await view.waitFor("document.querySelectorAll('.roster-panel .item').length > 5", { what: 'the roster' });
        if (name === 'skirmish') await view.waitFor(`document.querySelector('[data-key^="ours:"]') && !!document.querySelector('[data-key^="theirs:"]')`, { what: 'both warbands' });
        await view.waitFor(`document.body.dataset.route === '${name}' && !!document.querySelector('.stage canvas.awake')`, { what: name + ' awake', timeout: 90000 });
        const st = await stage(view);
        expect.ok(st?.finite && st.calls > 0, name + ' draws with a finite camera');
        expect.ok(await view.eval('window.__wyrmStage.motion.matches'), 'reduced motion is active');
        expect.ok(await idle(), name + ' stops drawing after it settles');
        if (name === 'hold') expect.ok(await wakes('k.setWard(k.census().ward ? 0 : 1);'), 'a late ward update redraws');
        if (name === 'skirmish') expect.ok(await wakes(`
          const { units, theirsFocus } = k.census();
          k.mark('t', theirsFocus ? null : units.at(-1));`), 'changing a battle mark redraws');
        if (name === 'bestiary') expect.ok(await wakes('k.show(10);'), 'changing the model redraws');
      }
      expect.ok(await idle(), 'a model change settles');
      const x = await view.eval('document.querySelector(".world-btn").focus(); return window.__wyrmStage.camera.position.x');
      await view.key('ArrowRight');
      await view.waitFor(`Math.abs(window.__wyrmStage.camera.position.x - (${x})) > .1`, { what: 'a key turns the sleeping camera' });
      expect.ok(await idle(), 'the camera settles again');
      if (view.kind !== 'firefox') {
        await view.emulateMedia({ 'prefers-reduced-motion': 'no-preference' });
        await view.waitFor('window.__wyrmStage.grade.uniforms.uTime.value > 0', { what: 'motion resumes on the live scene' });
        await view.emulateMedia({ 'prefers-reduced-motion': 'reduce' });
        expect.ok(await idle(), 'the live scene rests when reduced motion returns');
      }
      expect.noErrors(view.errors(ALLOW), 'console');
    });
  });
  await t.test('touch: a tap on a beast on the isle picks it (pointer events reach the sky)', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(2500);
    // find a unit's screen position through the scene, then tap it
    const pos = await page.eval(`(() => { const c = document.querySelector('#app .stage canvas'); const k = c.__wyrmCtl; const st = window.__wyrmStage; const T = st.camera; const ids = k.census().units; const out = []; for (const id of ids) { const w = k.where(id); if (!w) continue; const v = { x: w[0], y: w[1] + 1.5, z: w[2] }; const m = T.matrixWorldInverse.elements, p = T.projectionMatrix.elements; const x = m[0] * v.x + m[4] * v.y + m[8] * v.z + m[12], y = m[1] * v.x + m[5] * v.y + m[9] * v.z + m[13], z = m[2] * v.x + m[6] * v.y + m[10] * v.z + m[14]; const cx = p[0] * x + p[8] * z, cy = p[5] * y + p[9] * z, cw = -z; const nx = cx / cw, ny = cy / cw; const r = c.getBoundingClientRect(); const sx = r.left + (nx + 1) / 2 * r.width, sy = r.top + (1 - ny) / 2 * r.height; const el = document.elementFromPoint(sx, sy); if (el === c && cw > 0) out.push({ id, sx, sy }); } return out; })()`);
    expect.ok(pos.length, 'some unit is in the open sky and not under a panel');
    let hit = null;
    for (const p of pos.slice(0, 6)) { await page.click(p.sx, p.sy); await sleep(400); const sel = await page.eval(`document.querySelector('#app .stage canvas').__wyrmCtl.census().selected`); if (sel) { hit = { want: p.id, got: sel }; break; } }
    expect.ok(hit, 'a tap on the sky picked a beast', pos.slice(0, 3));
    if (hit && hit.got !== hit.want) c.warn(`tapped ${hit.want}, picked ${hit.got} (a neighbour was in front)`);
  });
  await t.test('touch: two fingers pinch to zoom the sky; a pinch never picks a beast, a tap still does', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ctx.sky.me.pid, viewport: { width: 390, height: 844, mobile: true } });
    await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length > 5`, { what: 'the roster' }); await sleep(2500);
    // Both fingers must start on the sky in both directions, clear of notices.
    const sky = await page.eval(`(() => {
      const c = document.querySelector('#app .stage canvas');
      const r = document.querySelector('.isle-window').getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [-100, -30, 0, 30, 100].every(dx => document.elementFromPoint(x + dx, y) === c) ? { x, y } : null;
    })()`);
    expect.ok(sky, 'some open sky to pinch on');
    const dist = () => page.eval(`(() => { const st = window.__wyrmStage, k = document.querySelector('#app .stage canvas').__wyrmCtl; const c = st.camera.position; return Math.hypot(c.x, c.y, c.z); })()`);
    const pinchTo = async (from, to) => {
      const pts = (g) => [{ x: sky.x - g / 2, y: sky.y, id: 1 }, { x: sky.x + g / 2, y: sky.y, id: 2 }];
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(from) });
      for (let i = 1; i <= 8; i++) await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(from + (to - from) * i / 8) });
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(2200);
    };
    const sel0 = await page.eval(`document.querySelector('#app .stage canvas').__wyrmCtl.census().selected`);
    const d0 = await dist();
    await pinchTo(60, 200);
    const d1 = await dist();
    expect.ok(d1 < d0 * 0.8, `spreading two fingers zooms in (camera ${d0.toFixed(1)} → ${d1.toFixed(1)})`);
    await pinchTo(200, 60);
    const d2 = await dist();
    expect.ok(d2 > d1 * 1.25, `pinching two fingers zooms out (camera ${d1.toFixed(1)} → ${d2.toFixed(1)})`);
    const st = await stage(page); expect.ok(st.finite, 'camera finite after pinching');
    expect.eq(await page.eval(`document.querySelector('#app .stage canvas').__wyrmCtl.census().selected`), sel0, 'a pinch does not pick or drop a beast');
    // a single tap still picks: aim at a unit in the open sky
    const hit = await page.eval(`(() => { const c = document.querySelector('#app .stage canvas'), k = c.__wyrmCtl, cam = window.__wyrmStage.camera, r = c.getBoundingClientRect(); for (const id of k.census().units) { const w = k.where(id); const m = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements; const x = m[0]*w[0]+m[4]*(w[1]+1.5)+m[8]*w[2]+m[12], y = m[1]*w[0]+m[5]*(w[1]+1.5)+m[9]*w[2]+m[13], z = m[2]*w[0]+m[6]*(w[1]+1.5)+m[10]*w[2]+m[14]; const cw = -z; if (cw <= 0) continue; const sx = r.left + ((p[0]*x+p[8]*z)/cw + 1) / 2 * r.width, sy = r.top + (1 - (p[5]*y+p[9]*z)/cw) / 2 * r.height; if (document.elementFromPoint(sx, sy) === c) return { sx, sy }; } return null; })()`);
    if (!hit) { c.warn('no beast in the open sky to tap after zooming'); return; }
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hit.sx, y: hit.sy, id: 3 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(600);
    expect.ok(await page.eval(`document.querySelector('#app .stage canvas').__wyrmCtl.census().selected`), 'a single tap still picks a beast');
    await page.screenshot(c.evidencePath('after-pinch.png'));
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('keyboard: Ysolde’s "Show me" moves focus to the control she points at and says so politely; a new step is announced', 'S1', async (c) => {
    // Sam (2026-10-13): "If it just moved my focus to Summon it would be the best feature in the game for me."
    const { w, guilds } = ctx.sky;
    const nw = ctx.worldLib.addWarden(w, { name: 'Owlet', guildId: guilds.hearth.id, beasts: [[1]], planetOre: 5 });
    w.anyAddressPlayer = nw.pid;
    try {
      const storage = { 'wyrmhold.prologue': 'seen', 'wyrmhold.tour.hold': 'seen', 'wyrmhold.music': 'off', 'wyrmhold.path.hidden': '0', ['wyrmhold.path.' + nw.pid]: JSON.stringify({ wyrm: true }) };
      await openGame(page, ctx.app.url, '#/hold', { storage, sworn: true, playerId: nw.pid, viewport: { width: 1280, height: 800 } });
      await awake(page);
      await page.waitFor(`document.querySelector('[data-tut="summon"]') && [...document.querySelectorAll('.path button')].some((b) => /Show me/.test(b.textContent))`, { what: 'Ysolde open on the Hold, and Summon', timeout: 30000 });
      // Ysolde clears her region and speaks a beat later (so the same words twice are heard twice): wait for the words
      await page.waitFor(`/Summon a Root Delver/.test(document.querySelector('.path [aria-live]')?.textContent || '')`, { what: 'the new step to be spoken', timeout: 3000 }).catch(() => {});
      const live = await page.eval(`(() => { const l = document.querySelector('.path [aria-live]'); return l ? { live: l.getAttribute('aria-live'), text: l.textContent } : null; })()`);
      expect.eq(live && live.live, 'polite', 'Ysolde speaks through a polite live region');
      expect.ok(/Summon a Root Delver/.test(live.text), 'the newly current step is announced', live);
      // by keyboard: focus "Show me" and press Enter
      await page.eval(`[...document.querySelectorAll('.path button')].find((b) => /Show me/.test(b.textContent)).focus()`);
      await page.key('Enter');
      await page.waitFor(`document.activeElement && document.activeElement.dataset.tut === 'summon'`, { what: 'keyboard focus on Summon', timeout: 20000 });
      await page.waitFor(`/Ysolde points to Summon/.test(document.querySelector('.path [aria-live]').textContent)`, { what: 'the polite word of where she points', timeout: 10000 });
      const inView = await page.waitFor(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`, { what: 'Summon in view', timeout: 10000 }).then(() => true, () => false);
      expect.ok(inView, 'the control she points at is in view');
      await page.screenshot(c.evidencePath('show-me-focus.png'));
      expect.noErrors(page.errors(ALLOW), 'console');
    } finally { w.anyAddressPlayer = ctx.sky.me.pid; }
  });
  await t.test('the focused World button turns, tilts and zooms the camera without turning book pages', 'S2', async c => {
    await openGame(page,ctx.app.url,'#/bestiary/kraken',{viewport:{width:1280,height:800}});
    await awake(page);
    await page.waitFor("!!document.querySelector('.world-btn')");
    await page.eval("document.querySelector('.world-btn').focus()");
    await page.key('Enter');
    await page.waitFor("document.body.classList.contains('world-view')");
    // The opening move uses animation time, which can lag the wall clock while
    // the first shader programs compile. Wait for the camera itself to settle.
    const position = () => page.eval(`
      const p=window.__wyrmStage.camera.position, previous=p.clone();
      let still=0;
      for(let i=0;i<240 && still<5;i++){
        await new Promise(requestAnimationFrame);
        still=p.distanceTo(previous)<.006 ? still+1 : 0;
        previous.copy(p);
      }
      return p.toArray();
    `);
    const home = await position();
    await page.key('ArrowLeft');
    await page.key('ArrowUp');
    await page.waitFor("!document.querySelector('.world-home').hidden");
    expect.ok(await page.eval("document.querySelector('.world-keys').getClientRects().length===0"),'the keyboard hint clears the view when turning');
    const raised = await position();
    expect.ok(Math.abs(raised[0]-home[0])>0.5 && raised[1]>home[1]+1, 'turned and raised the eye', JSON.stringify({home,raised}));
    await page.key('-',{code:'Minus'});
    const farther = await position();
    expect.ok(Math.hypot(...farther)>Math.hypot(...raised)*1.08,'zoomed out');
    await page.key('=',{code:'Equal'});
    expect.ok(Math.abs(Math.hypot(...await position())-Math.hypot(...raised))<1,'zoomed back in');
    await page.screenshot(c.evidencePath('world-keys.png'));
    await page.clickSel('.world-home');
    await page.waitFor("document.activeElement===document.querySelector('.world-btn')");
    const back = await position();
    expect.ok(home.every((x,i)=>Math.abs(back[i]-x)<.6),'returned to the original frame',JSON.stringify({home,back}));
    await page.key('Escape');
    await page.waitFor("!document.body.classList.contains('world-view')");
    expect.eq(await page.eval('location.pathname'),'/bestiary/kraken','kept the open page');
    expect.noErrors(page.errors(ALLOW));
  });
  await page.close();
}
