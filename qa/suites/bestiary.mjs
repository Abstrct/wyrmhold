/* Bestiary: every rune on the dais shows its beast, its sheet says true numbers from the catalogue,
 * the deep link holds, and "Watch it summoned" harms nothing. */
import { expect } from '../lib/report.mjs';
import { openGame, swear, awake, stage, lookAtStage, ALLOW, QUIET, sleep, withReducedMotion } from '../lib/game.mjs';
import { TYPES } from '../lib/world.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  await t.test('the index lists all 22 kinds in their realm groups, and "yours ×N" for what you hold', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/bestiary/1', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page);
    await page.waitFor(`document.querySelectorAll('[aria-label="Bestiary index"] .item').length >= 22`, { what: 'the index' });
    const r = await page.eval(`({ groups: [...document.querySelectorAll('[aria-label="Bestiary index"] h2')].map((h) => h.textContent.trim()), items: [...document.querySelectorAll('[aria-label="Bestiary index"] .item')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()) })`);
    expect.eq(r.items.length, 22, 'kinds listed');
    for (const g of ['The Bound', 'Starfall', 'Skies', 'Wilds', 'Deeps', 'Hallows']) expect.ok(r.groups.includes(g), 'group ' + g, r.groups);
    expect.ok(r.items.some((i) => /yours ×\d/.test(i)), 'what you hold is marked', r.items.slice(0, 5));
    expect.ok(!r.items.some((i) => /#\d|\b\d+-\d+\b/.test(i)), 'no ids in the index');
  });
  await t.test('the Elder’s gaze can be inspected and the orbit restored', 'S1', async (c) => {
    const pressed = `document.querySelector('.folio-gaze').getAttribute('aria-pressed')`;
    const distance = `(() => {
      const st=window.__wyrmStage, head=st.studio.getObjectByName('Wyrm · head');
      return head.getWorldPosition(st.camera.position.clone()).distanceTo(st.camera.position);
    })()`;
    // The opening camera advances about a quarter of the way on its own.
    const whole = await page.eval(distance);
    await page.clickSel('.folio-gaze');
    await page.waitFor(pressed + " === 'true'", { what: 'watching the Elder' });
    await page.waitFor(distance + ' < ' + whole*.5, { what: 'the head fills the frame' });
    expect.ok((await stage(page)).finite, 'portrait lens remains finite');
    await page.screenshot(c.evidencePath('elder-gaze.png'));
    await page.clickSel('.folio-gaze');
    await page.waitFor(pressed + " === 'false'", { what: 'whole Wyrm' });
    await page.waitFor(distance + ' > ' + whole*.68, { what: 'normal orbit restored' });
    expect.noErrors(page.errors(ALLOW),'portrait');
  });
  await t.test('every rune shows its beast: sheet named, numbers from the catalogue, sky lit, camera finite', 'S0', async (c) => {
    const dark = [], wrong = [];
    for (const ty of TYPES) {
      await page.eval(`[...document.querySelectorAll('[aria-label="Bestiary index"] .item')].find((b) => b.querySelector('.nm').textContent === ${JSON.stringify(ty.type)}).click()`);
      await sleep(650);
      const r = await page.eval(`({ h1: document.querySelector('[aria-label="Beast lore"] h1').textContent, text: document.querySelector('[aria-label="Beast lore"]').innerText, path: location.pathname, title: document.title })`);
      if (r.h1 !== ty.type) wrong.push(`${ty.id}: ${r.h1}`);
      if (!r.text.includes(`${ty.maxHealth} hearts`)) wrong.push(`${ty.type}: hearts ${ty.maxHealth} not shown`);
      // the address names the beast (/bestiary/stone-troll), and so does the tab
      const slug = ty.type.toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (r.path !== `/bestiary/${slug}`) wrong.push(`${ty.type}: address ${r.path}`);
      if (!r.title.startsWith(ty.type + ' — ')) wrong.push(`${ty.type}: tab ${r.title}`);
      if (ty.category === 'fleet' && !/Strikes into/i.test(r.text)) wrong.push(`${ty.type}: no reach`);
      if (ty.category === 'planet' && /Strikes into/i.test(r.text)) wrong.push(`${ty.type}: a hallow with reach`);
      const st = await stage(page); if (!st.finite) wrong.push(`${ty.type}: camera NaN`);
      const seen = await lookAtStage(page); if (seen.mean < 12) dark.push(`${ty.type}: mean ${seen.mean.toFixed(1)}`);
      if (ty.id === 10 || ty.id === 1 || ty.id === 22) await page.screenshot(c.evidencePath(`type-${ty.id}.png`));
    }
    expect.eq(wrong.length, 0, 'sheets that lie', wrong);
    expect.eq(dark.length, 0, 'runes that leave the sky black', dark);
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('"Watch it summoned" plays and the dais stays finite', 'S1', async () => {
    await page.clickSel('[aria-label="Beast lore"] button', { text: 'Watch it summoned' });
    await sleep(1500);
    const st = await stage(page); expect.ok(st.finite, 'camera finite after the summoning', st);
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('a deep link to a rune opens on it; a bad rune falls back to the Elder Wyrm', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/bestiary/13');
    await awake(page);
    expect.eq(await page.eval(`document.querySelector('[aria-label="Beast lore"] h1').textContent`), 'Drowned Wight', 'deep link');
    await openGame(page, ctx.app.url, '#/bestiary/banana');
    await awake(page);
    expect.eq(await page.eval(`document.querySelector('[aria-label="Beast lore"] h1').textContent`), 'Elder Wyrm', 'fallback');
    expect.noErrors(page.errors(ALLOW), 'console');
  });
  await t.test('a stranger (no oath) is sent to the oath, a warden to their Hold', 'S2', async () => {
    const stranger = await page.eval(`[...document.querySelectorAll('[aria-label="Beast lore"] .btn')].map((b) => b.textContent)`);
    expect.ok(stranger.some((s) => /Swear the oath first/.test(s)), 'the stranger’s button', stranger);
    await openGame(page, ctx.app.url, '#/bestiary/14', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page);
    await page.waitFor(`[...document.querySelectorAll('[aria-label="Beast lore"] .btn')].some((b) => /Hold/.test(b.textContent))`, { what: 'the warden’s button' });
    const warden = await page.eval(`document.querySelector('[aria-label="Beast lore"]').innerText`);
    expect.ok(/You hold 1\./.test(warden), 'says how many you hold', warden.slice(-200));
  });
  await t.test('visiting the Hold selects a bound hallow or previews the chosen summoning without sealing a rite', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/bestiary/root-delver', { sworn: true, playerId: ctx.sky.me.pid });
    await awake(page);
    const before = ctx.ledger.broadcasts || 0;
    await page.clickSel('.folio-destination a');
    await page.waitFor(`document.querySelector('.hold-card h3')?.textContent === 'Root Delver'`, { what: 'the owned Delver' });
    await awake(page);
    await page.clickSel('.hold-card a', { text: 'Bestiary' });
    await page.waitFor(`document.querySelector('.folio-index .item.on .nm')?.textContent === 'Root Delver'`, { what: 'the same page on return' });
    await awake(page);
    await page.clickSel('.folio-index .item', { text: 'Ghoul Archer' });
    await page.clickSel('.folio-destination a');
    await page.waitFor(`document.querySelector('.hold-summon .card-btn')`, { what: 'the summoning preview' });
    await awake(page);
    expect.same(await page.eval(`[...document.querySelectorAll('.hold-summon .card-btn b')].map(b => b.textContent)`), ['Ghoul Archer'], 'only the chosen kind');
    await page.key('Escape');
    expect.eq(await page.eval(`sessionStorage.getItem('wyrmhold.preview')`), null, 'the next Hold visit is unaffected');
    expect.eq(ctx.ledger.broadcasts || 0, before, 'nothing was sealed');
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('turning pages wraps both ways and keeps the keyboard on the selected rune', 'S1', async () => {
    await openGame(page, ctx.app.url, '#/bestiary/elder-wyrm');
    await awake(page);
    await page.eval(`document.querySelector('.folio-index .item.on').focus()`);
    await page.key('ArrowLeft');
    expect.eq(await page.eval(`location.pathname`), '/bestiary/worldroot', 'first wraps to last');
    expect.ok(await page.eval(`document.activeElement.matches('.folio-index .item.on')`), 'active row keeps focus');
    await page.clickSel('.folio-next');
    expect.eq(await page.eval(`location.pathname`), '/bestiary/elder-wyrm', 'last wraps to first');
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('the Gate shows free practice before the oath and a readable account after it', 'S2', async (c) => {
    await openGame(page, ctx.app.url, '#/', { viewport: { width: 320, height: 568, mobile: true } });
    await page.eval('await document.fonts.ready');
    await page.waitFor(`!document.getElementById('boot') && !document.querySelector('.gate-lockup').getAnimations().some(a=>a.playState==='running')`);
    const trial = await page.eval(`const a=document.querySelector('.gate-options a'), r=a.getBoundingClientRect();
      return { words:a.innerText, left:r.left, right:r.right, height:a.offsetHeight, width:innerWidth };`);
    expect.includes(trial.words, 'Free practice', 'guest invitation');
    expect.ok(trial.left >= 0 && trial.right <= trial.width && trial.height >= 44, 'the whole invitation fits', trial);
    await page.setViewport(844, 390, { mobile: true });
    await swear(page, ctx.sky.me.pid);
    await page.waitFor(`document.querySelector('.gate .stone-label')?.textContent === 'Testwarden'`);
    await page.eval('await document.fonts.ready');
    const returning = await page.eval(`const label=document.querySelector('.gate .stone-label');
      return { width:label.clientWidth, needed:label.scrollWidth, practice:document.querySelector('.gate-options a').innerText };`);
    expect.ok(returning.width > 0 && returning.needed <= returning.width + 1, 'account name fits in landscape', returning);
    expect.ok(!returning.practice.includes('Free practice'), 'a sworn player keeps the trial without the guest prompt');
    await page.screenshot(c.evidencePath('gate-return.png'));
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('on a phone, the Wyrm follows the trial window when the resource meters arrive', 'S2', async () => {
    await openGame(page, ctx.app.url, '#/bestiary/trial', { viewport: { width: 390, height: 844, mobile: true } });
    await awake(page);
    // Let the lens settle first. Signing into the fixture adds a row to the
    // header without changing the viewport, and used to hide the upper wing.
    const framed = `(() => {
      const view = window.__wyrmStage?.camera.view;
      const gap = document.querySelector('.isle-window').getBoundingClientRect();
      if (!view?.enabled || !gap.height) return false;
      const center = view.fullHeight / 2 - view.offsetY;
      return Math.abs(center - (gap.top + gap.height * .59)) < 3;
    })()`;
    await page.waitFor(framed, { what: 'Wyrm over the circle' });
    const top = await page.eval("document.querySelector('.isle-window').getBoundingClientRect().top");
    await swear(page, ctx.sky.me.pid);
    await page.waitFor(`document.querySelector('.isle-window').getBoundingClientRect().top > ${top} + 20`, { what: 'resource meters' });
    await page.waitFor(framed, { what: 'Wyrm below the meters' });
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('a short phone keeps the trial, verdict and score in view when turned', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/bestiary/trial', { viewport: { width: 320, height: 480, mobile: true } });
    await awake(page);
    await page.eval('await document.fonts.ready');
    // clickSel scrolls its target into view and would hide a lost scroll position.
    const visible = selector => page.waitFor(`(() => {
      const el = document.querySelector('${selector}');
      if (!el) return false;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth &&
        el.contains(document.elementFromPoint(x, y)) && { x, y };
    })()`, { what: selector + ' fully in view' });
    const press = async selector => {
      const { x, y } = await visible(selector);
      await page.click(x, y);
    };
    const turn = async (width, height) => {
      await page.setViewport(width, height, { mobile: true });
      // Give media query changes a chance to update the scroll position.
      await page.eval('for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);');
    };
    await visible('.trial-answer');
    await turn(760, 290);
    await visible('.trial-answer');
    await page.waitFor(`(() => {
      const view = window.__wyrmStage?.camera.view;
      const panel = document.querySelector('.folio-sheet').getBoundingClientRect();
      return view?.enabled && Math.abs(view.fullWidth / 2 - view.offsetX - panel.left / 2) < 4;
    })()`, { what: 'the dais beside the trial' });
    await page.screenshot(c.evidencePath('trial-landscape.png'));
    await press('.trial-hint');
    await visible('.trial-realm');
    await visible('.trial-answer:last-child');
    await press('.trial-answer');
    await visible('.trial-next');
    await turn(320, 480);
    await visible('.trial-verdict');
    await press('.trial-next');
    await visible('.trial-count');
    // iOS 18.6 can leave a newly unhidden button below the bottom toolbar
    // even after scrollIntoView. Exercise the correction on this round only.
    await turn(402, 678);
    await page.eval("document.querySelector('.trial-next').scrollIntoView = () => {}");
    await press('.trial-answer');
    await visible('.trial-next');
    await press('.trial-next');
    await turn(667, 295);
    await visible('.trial-question');
    expect.includes(await page.eval(`document.querySelector('.trial-count').textContent`), 'Mark 3 of 5', 'same round');
    for (let i = 2; i < 5; i++) {
      await page.clickSel('.trial-answer');
      await press('.trial-next');
    }
    await visible('.trial-result');
    await turn(760, 290);
    await visible('.trial-result');
    await visible('.trial-enter');
    await visible('.trial-replay .btn');
    await page.screenshot(c.evidencePath('score-landscape.png'));
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('on a phone, the trial opens even with panels tucked away, scores five marks once and sends no rite', 'S1', async (c) => {
    const before = ctx.ledger.broadcasts || 0;
    await openGame(page, ctx.app.url, '#/bestiary/trial', { viewport: { width: 390, height: 844, mobile: true },
      storage: { ...QUIET, 'wyrmhold.world.bestiary': '1' } });
    await awake(page);
    const seen = new Set();
    let score = 0;
    for (let i = 0; i < 5; i++) {
      const r = await page.eval(`({
        name: document.querySelector('.folio-challenge h1').innerText,
        realm: document.querySelector('.trial-realm').innerText,
        names: [...document.querySelectorAll('.trial-answer')].map(b => b.querySelector('span:last-of-type').firstChild.textContent),
        visible: [...document.querySelectorAll('.trial-answer')].every(b => b.offsetWidth > 0 && b.offsetHeight >= 44)
      })`);
      expect.eq(new Set(r.names).size, 3, 'three different beasts');
      expect.ok(r.visible, 'answers have usable touch targets');
      seen.add(r.name);
      // The opening mark always asks about reach. Derive the answer from the
      // fixture's own catalogue without calling any client combat helpers.
      let pick = 0;
      if (!i) {
        const bit = { Starfall: 16, Skies: 8, Wilds: 4, Deeps: 2 }[r.realm.trim()];
        const hits = r.names.map(name => TYPES.find(t => t.type === name)).map(t => !!((t.primaryWeaponAmbits | t.secondaryWeaponAmbits) & bit));
        expect.eq(hits.filter(Boolean).length, 1, 'only one choice can reach the mark', r);
        pick = hits.indexOf(true);
        await page.waitFor(`getComputedStyle(document.querySelector('.stage canvas')).opacity === '1'`, { what: 'the dais to fade in' });
        await page.screenshot(c.evidencePath('trial-phone.png'));
        await page.clickSel('.trial-hint');
        expect.includes(await page.eval(`document.querySelectorAll('.trial-answer small')[${pick}].textContent`), r.realm.trim(), 'hint includes the target realm');
      }
      await page.clickSel('.trial-answer', { index: pick });
      const result = await page.eval(`({
        right: document.querySelectorAll('.trial-answer.right').length,
        locked: document.querySelectorAll('.trial-answer:disabled').length,
        correct: document.querySelectorAll('.trial-answer')[${pick}].classList.contains('right'),
        note: document.querySelector('.trial-verdict').innerText
      })`);
      expect.eq(result.right, 1, 'one right answer');
      expect.eq(result.locked, 3, 'no second guess');
      expect.ok(result.note && (i || result.correct), 'the answer matches the catalogue and is explained', result);
      if (result.correct) score++;
      await page.clickSel('.trial-next');
    }
    expect.eq(seen.size, 5, 'five distinct marks');
    expect.includes(await page.eval(`document.querySelector('.trial-result').innerText`), score + ' of 5', 'final score');
    await page.clickSel('.trial-enter', { text: 'Swear the oath' });
    await page.waitFor(`!!document.querySelector('.veil #oath-title')`, { what: 'a guest can start the oath from their score' });
    await page.key('Escape');
    expect.includes(await page.eval(`document.querySelector('.trial-result').innerText`), score + ' of 5', 'closing the oath preserves the score');
    await page.clickSel('.folio-challenge .btn', { text: 'Play again' });
    expect.includes(await page.eval(`document.querySelector('.trial-count').innerText`), '0 correct', 'replay begins at zero');
    // Deliberately miss the first mark of the rematch. The retry should keep
    // the exact prompts and realms and retire each one we get right.
    const redo = [];
    const readMark = () => page.eval(`({
      name: document.querySelector('.folio-challenge h1').innerText,
      realm: document.querySelector('.trial-realm').innerText.trim(),
      prompt: document.querySelector('.trial-question').innerText,
      options: [...document.querySelectorAll('.trial-answer')].map(b=>b.querySelector('span:last-of-type').firstChild.textContent).sort()
    })`);
    for (let i=0;i<5;i++) {
      const mark = await readMark();
      await page.clickSel('.trial-hint');
      const entries = await page.eval(`[...document.querySelectorAll('.trial-answer small')].map(el=>el.textContent)`);
      const index = i ? 0 : entries.findIndex(t => !t.includes(mark.realm));
      await page.clickSel('.trial-answer', {index});
      const win = await page.eval(`document.querySelector('.trial-answer.right span:last-of-type').firstChild.textContent`);
      if (await page.eval(`!!document.querySelector('.trial-answer.wrong')`)) {
        redo.push({mark, win});
        const note = await page.eval(`document.querySelector('.trial-verdict').textContent`);
        expect.includes(note,win,'feedback names the winning striker');
        expect.includes(note,await page.eval(`document.querySelector('.trial-answer.wrong span:last-of-type').firstChild.textContent`),'feedback explains the mistake');
      }
      await page.clickSel('.trial-next');
    }
    expect.ok(redo.length >= 1,'at least one missed mark');
    expect.eq(await page.eval(`document.querySelectorAll('.trial-recap .miss').length`),redo.length,'scorecard count');
    await sleep(1500); // let the last summoning settle for the scorecard portrait
    await page.screenshot(c.evidencePath('scorecard.png'));
    await page.clickSel('.trial-retry');
    for (const {mark,win} of redo) {
      expect.same(await readMark(),mark,'retry preserves the original challenge');
      await page.clickSel('.trial-answer',{text:win});
      await page.clickSel('.trial-next');
    }
    expect.includes(await page.eval(`document.querySelector('.trial-result').innerText`),redo.length+' of '+redo.length,'mastered the missed marks');
    expect.eq(await page.eval(`document.querySelectorAll('.trial-retry').length`),0,'nothing left to retry');
    expect.eq(ctx.ledger.broadcasts || 0, before, 'practice sent no rite');
    await swear(page, ctx.sky.me.pid);
    expect.ok(await page.eval(`document.querySelector('.trial-enter').innerText.includes('Enter your Hold') && document.querySelector('.trial-enter').pathname === '/hold/'`),
      'the scorecard switches to the Hold when the guest becomes a warden');
    await page.key('Escape');
    expect.eq(await page.eval(`location.pathname`), '/bestiary/elder-wyrm', 'back to the open page');
    expect.noErrors(page.errors(ALLOW));
  });
  await t.test('with reduced motion on a phone the Elder and Gryphon open with raised wings clear of their faces and the trial card', 'S2', async (c) => {
    await withReducedMotion(page, ctx.app.url, '#/bestiary/trial', {
      viewport: { width: 320, height: 568, mobile: true }
    }, async page => {
      await awake(page);
      async function check(rig, label) {
        // Inspect what is actually drawn, after the window and the lens move.
        const r = await page.eval(`
          for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
          const { studio, canvas, camera } = window.__wyrmStage;
          const screen = canvas.getBoundingClientRect();
          const gap = document.querySelector('.isle-window').getBoundingClientRect();
          const v = camera.position.clone();
          function bounds(part) {
            const root = studio.getObjectByName('${rig} · ' + part);
            let left = Infinity, top = Infinity, bottom = -Infinity;
            root.traverseVisible(m => {
              if (!m.isMesh) return;
              const p = m.geometry.attributes.position;
              for (let i = 0; i < p.count; i++) {
                v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(camera);
                const y = screen.top + (1 - v.y) * screen.height / 2;
                left = Math.min(left, (1 + v.x) * screen.width / 2);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
              }
            });
            return { left, top, bottom };
          }
          const head = bounds('head'), near = bounds('left wing'), far = bounds('right wing');
          return {
            nose: far.left - head.left, lift: head.top - Math.max(near.top, far.top),
            above: Math.min(near.top, far.top) - gap.top, below: gap.bottom - Math.max(near.bottom, far.bottom)
          };
        `);
        expect.ok(r.nose > 4 && r.lift > 4, label + ' has a clear flight profile', r);
        expect.ok(r.above > 0 && r.below > 0, label + ' wings fit the window', r);
        await page.screenshot(c.evidencePath(label + '.png'));
      }
      await check('Wyrm', 'elder-trial');
      await page.clickSel('.trial-exit');
      await page.eval("const s = document.querySelector('.folio-jump select'); s.value = '7'; s.dispatchEvent(new Event('change'));");
      await check('Bird', 'gryphon-book');
      await page.clickSel('.folio-trial');
      await page.waitFor("!!document.querySelector('.trial-exit')", { what: 'Gryphon trial' });
      await check('Bird', 'gryphon-trial');
      expect.noErrors(page.errors(ALLOW));
    });
  });
  await page.close();
}
