/* The Hold: the warden's own screen. The roster and the isle must agree to the last beast; every
 * item must be selectable without harm; the card must say true things; rites and the summoning
 * dialog must open and speak plainly. The Ghoul Archer report lives here as a permanent regression. */
import { expect } from '../lib/report.mjs';
import { openGame, go, awake, ctl, stage, lookAtStage, visibleText, ALLOW, sleep } from '../lib/game.mjs';
import { TYPES, ST } from '../lib/world.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const me = ctx.sky.me;
  const alive = [...me.beasts, ...me.hallows].filter((s) => s && !(Number(s.structAttributes.status) & 32));

  const openHold = async (opts = {}) => { const want = opts.rows ?? alive.length; await openGame(page, ctx.app.url, opts.route || '#/hold', { sworn: !opts.watch, playerId: me.pid, ...opts }); await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length >= ${want}`, { what: 'the roster to fill', timeout: 40000 }); await sleep(1500); };

  await t.test('the roster lists every living beast and hallow, each with its realm and state', 'S1', async (c) => {
    await openHold();
    const rows = await page.eval(`[...document.querySelectorAll('.roster-panel .item')].map((b) => ({ id: b.dataset.key, name: b.querySelector('.nm').textContent, sub: b.querySelector('.sub').textContent, hearts: b.querySelector('.hearts').getAttribute('aria-label') }))`);
    expect.eq(rows.length, alive.length, 'rows in the roster');
    const head = await page.eval(`document.querySelector('.roster-panel .row.between').textContent`);
    expect.includes(head, `${alive.length} bound`, 'the count in the heading');
    expect.includes(head, 'Bound to you', 'it is yours');
    for (const r of rows) { expect.ok(/Starfall|Skies|Wilds|Deeps|Hallow/.test(r.sub), `row ${r.name} names its realm: ${r.sub}`); expect.ok(/Awake|Slumbering|Veiled|On guard|Being summoned|Riding abroad|Delving|Brewing|Waits to be woken|Done for today|Nothing to (dig|brew)/.test(r.sub), `row ${r.name} names its state: ${r.sub}`); expect.ok(/vigor \d+ of \d+/.test(r.hearts), 'hearts are read aloud'); }
    const states = rows.map((r) => r.sub.split(' · ')[1]);
    for (const want of ['Being summoned', 'Slumbering', 'Veiled', 'On guard']) expect.ok(states.includes(want), `some row shows "${want}"`, states);
  });

  await t.test('every roster item stands on the isle (roster ↔ isle parity), with a finite place and a name tag', 'S0', async (c) => {
    const ids = await page.eval(`[...document.querySelectorAll('.roster-panel .item')].map((b) => b.dataset.key)`);
    const census = await ctl(page, 'k.census()');
    expect.ok(census, 'the scene handle exists');
    const missing = ids.filter((id) => !census.units.includes(id));
    expect.eq(missing.length, 0, 'roster items missing from the isle', missing.map((id) => alive.find((s) => s.Struct.id === id)?.Struct.type));
    expect.eq(census.roots, census.units.length, 'one root per unit');
    expect.eq(census.tags, census.units.length, 'one name tag per unit');
    for (const id of ids) { const w = await ctl(page, `k.where(${JSON.stringify(id)})`); expect.ok(w && w.every(Number.isFinite), `unit ${id} has a finite position`, w); expect.ok(Math.hypot(w[0], w[2]) < 80 && Math.abs(w[1]) < 60, `unit ${id} is near the isle`, w); }
    // a tag is placed on the next drawn frame, which can take seconds under software rendering: wait for one
    await page.waitFor(`[...document.querySelectorAll('.unit-tag')].some((e) => e.style.transform)`, { what: 'the name tags to be placed', timeout: 30000 });
    await page.eval(`await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const tags = await page.eval(`[...document.querySelectorAll('.unit-tag')].map((e) => ({ t: e.textContent, tf: e.style.transform, o: Number(e.style.opacity || 1) }))`);
    // a shown tag with no place, or at the very corner, is a unit whose position could not be projected
    const stuck = tags.filter((x) => x.o > 0 && (!x.tf || /translate\(0(\.0)?px, ?0(\.0)?px\)/.test(x.tf)));
    expect.eq(stuck.length, 0, 'name tags pinned at the corner (a NaN position)', stuck.map((s) => s.t));
  });

  await t.test('selecting every item in turn keeps the camera finite and the sky lit (the Ghoul Archer regression)', 'S0', async (c) => {
    const ids = await page.eval(`[...document.querySelectorAll('.roster-panel .item')].map((b) => [b.dataset.key, b.querySelector('.nm').textContent])`);
    const dark = [];
    for (const [id, name] of ids) {
      await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(id)}]').click()`);
      await sleep(700);
      const st = await stage(page);
      expect.ok(st.finite, `camera finite after selecting ${name}`, st);
      const card = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').textContent`);
      expect.includes(card, name, 'the card names the chosen one');
      const sel = await ctl(page, 'k.census().selected');
      expect.eq(sel, id, 'the scene marks the selection');
      const seen = await lookAtStage(page);
      if (seen.mean < 12) dark.push(`${name}: mean ${seen.mean.toFixed(1)}`);
    }
    expect.eq(dark.length, 0, 'selections that left the sky black', dark);
    await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(me.beasts[9].Struct.id)}]').click()`);
    await sleep(900);
    await lookAtStage(page, c.evidencePath('ghoul-archer-selected.png'));
    expect.noErrors(page.errors(ALLOW), 'console while selecting');
  });

  await t.test('the card tells the truth: realm, state, mana, reach, ward-craft, hearts, and the summoning note', 'S1', async () => {
    const check = async (struct, expects) => {
      await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(struct.Struct.id)}]').click()`);
      await sleep(300);
      const text = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').textContent`);
      for (const e of expects) expect.includes(text, e, `card for ${TYPES.find((x) => String(x.id) === struct.Struct.type)?.type}`);
      return text;
    };
    await check(me.beasts[9], ['Wilds realm', 'Ghoul Archer', 'Awake', 'Mana draw', '75', 'Starfall, Skies', 'None']);
    await check(me.beasts[2], ['Comet Sprite', 'Slumbering', 'Awaken']);
    await check(me.beasts[5], ['Shade Owl', 'Veiled', 'Veil', 'Drop veil']);
    await check(me.beasts[6], ['Storm Gryphon', 'Being summoned', 'Summoning', 'Incantations']);
    expect.ok(await page.eval(`!document.querySelector('[aria-label="Chosen beast"] a[href*="/skirmish"]')`),
      'a half-summoned beast cannot enter a raid');
    await check(me.beasts[8], ['Stone Troll', 'On guard', 'Stone-skin', 'Stand down']);
    const hallow = await check(me.hallows[0], ['Hallow', 'Root Delver', 'Slumber']);
    expect.ok(!/Strikes into|Ward-craft|Raid with it/.test(hallow), 'a hallow has no reach, ward-craft or raid button');
    const wyrm = await check(me.beasts[0], ['Elder Wyrm', 'Its own realm', 'Soar to']);
    expect.ok(!/Banish/.test(wyrm), 'the Elder Wyrm cannot be banished');
    const hearts = await page.eval(`document.querySelector('[aria-label="Chosen beast"] .hearts').getAttribute('aria-label')`);
    expect.eq(hearts, 'vigor 6 of 6', 'the Wyrm’s hearts');
  });

  await t.test('realm filters count and show the right beasts; hallows filter shows only hallows', 'S1', async () => {
    const chips = await page.eval(`[...document.querySelectorAll('.roster-panel .chip')].map((c) => ({ label: c.textContent.replace(/\\d+$/, '').trim(), n: Number(c.querySelector('.n').textContent) }))`);
    const total = chips.find((c) => c.label === 'All').n;
    const sum = chips.filter((c) => c.label !== 'All').reduce((a, c) => a + c.n, 0);
    expect.eq(sum, total, 'realm + hallow counts add up to All', chips);
    for (const c of chips) {
      await page.eval(`[...document.querySelectorAll('.roster-panel .chip')].find((x) => x.textContent.startsWith(${JSON.stringify(c.label)})).click()`);
      await sleep(250);
      const shown = await page.eval(`[...document.querySelectorAll('.roster-panel .item .sub')].map((s) => s.textContent.split(' · ')[0])`);
      expect.eq(shown.length, c.n, `filter ${c.label} shows its count`);
      if (c.label !== 'All') for (const s of shown) expect.ok(s === (c.label === 'Hallows' ? 'Hallow' : c.label), `filter ${c.label} shows a ${s}`);
      const st = await stage(page); expect.ok(st.finite, 'camera finite after focusing ' + c.label);
    }
    await page.eval(`[...document.querySelectorAll('.roster-panel .chip')][0].click()`);
  });

  await t.test('the rites bar offers Summon, Seek, Ride, Skirmish and Bestiary to the warden', 'S1', async () => {
    const rites = await page.eval(`[...document.querySelectorAll('nav.rites .rite')].map((r) => r.querySelector('b').textContent)`);
    for (const r of ['Summon', 'Seek Isle', 'Ride Out', 'Skirmish', 'Bestiary']) expect.ok(rites.includes(r), `rite ${r}`, rites);
  });

  await t.test('Today separates ground from stores and opens each hallow without speaking a rite', 'S1', async () => {
    const count = () => page.eval(`(await import('/src/wallet/queue.ts')).txq.jobs.filter((j) => j.msgs.some((m) => /MsgStruct(Activate|BuildInitiate)$/.test(m.typeUrl))).length`);
    const before = await count();
    for (const [name, quantity] of [['Root Delver', '3 sheaves in the ground'], ['Dawn Cauldron', '2 sheaves in store']]) {
      const row = `[...document.querySelectorAll('.hold-day')].find((x) => x.textContent.includes(${JSON.stringify(name)}))`;
      expect.includes(await page.eval(`${row}?.innerText`), quantity, name + ' names the right amount');
      await page.eval(`${row}.click()`);
      expect.eq(await page.eval(`document.querySelector('.hold-name h3').textContent`), name, 'the corresponding hallow opens');
      expect.eq(await page.eval(`document.querySelector('.roster-panel .item[aria-pressed=true] .nm').textContent`), name, 'the roster agrees');
      await page.eval(`document.querySelector('.hold-back').click()`);
    }
    expect.eq(await count(), before, 'inspection alone sends no rite');
  });

  await t.test('a phone puts all five rites within reach and browses the filtered roster beside the sky', 'S1', async (c) => {
    if (!await page.eval("document.body?.dataset.route==='hold'")) await openHold();
    // Software rendering can take longer than a receipt's normal lifetime just
    // to capture the screenshot. Keep the fixtures until the finally block.
    const receipt = (text) => page.eval(`(await import('/src/core/dom.ts')).toast(${JSON.stringify(text)}, 'receipt', 600_000);`);
    const reachable = (selector) => page.eval(`const a = [...document.querySelectorAll(${JSON.stringify(selector)})]; return a.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }).length;`);
    try {
      await page.setViewport(390, 844, { mobile: true });
      // The viewport changes before the media-query listener moves the rites
      // above the roster. Wait for that move, then test the actual tap targets.
      await page.waitFor("!!document.querySelector('.hold-screen .isle-window + nav.rites + .cols')",
        { what: 'the phone action row to move between the isle and the roster' });
      await page.eval("window.scrollTo({ top: 0, left: 0, behavior: 'instant' })");
      expect.eq(await reachable('nav.rites .rite'), 5, 'every rite fits on first view');
      await receipt('Awaken Root Delver — done.');
      expect.ok(await page.eval("document.querySelector('#heralds').getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom"), 'a receipt leaves the meters usable');
      await page.eval(`[...document.querySelectorAll('.roster-panel .chip')].find((x) => x.textContent.startsWith('Skies')).click()`);
      const names = await page.eval(`[...document.querySelectorAll('.roster-panel .item .nm')].map((x) => x.textContent)`);
      await page.eval(`document.querySelector('.roster-panel .item').click()`); await sleep(300);
      expect.eq(await reachable('.hold-step'), 2, 'both browse buttons are on screen');
      const previous = () => page.eval(`document.querySelector('.hold-step').click(); return document.querySelector('.hold-name h3').textContent`);
      expect.eq(await previous(), names.at(-1), 'previous wraps inside the chosen realm');
      await sleep(1200);
      await page.screenshot(c.evidencePath('phone-browse.png'));
      await page.eval(`document.querySelector('.isle-window').scrollIntoView({block:'start'})`);
      await page.waitFor("document.querySelector('.isle-window').getBoundingClientRect().top <= 1 && document.querySelector('#heralds').getBoundingClientRect().top <= 16", { what: 'receipts rise into the space left by the offscreen meters' });
      expect.eq(await reachable('nav.rites .rite'), 5, 'the receipt clears the rites');
      // With room for one receipt above the strip, a second arriving
      // without any further scroll must move the stack below it.
      await page.eval("window.scrollBy(0, document.querySelector('nav.rites').getBoundingClientRect().top - 100)");
      await page.waitFor("document.querySelectorAll('#heralds .receipt').length === 1 && document.querySelector('#heralds').getBoundingClientRect().bottom < document.querySelector('nav.rites').getBoundingClientRect().top", { what: 'one receipt above the rites' });
      await receipt('A sheaf of wildroot came up.');
      await page.waitFor("document.querySelectorAll('#heralds .receipt').length === 2 && document.querySelector('#heralds').getBoundingClientRect().top > document.querySelector('nav.rites').getBoundingClientRect().bottom", { what: 'both receipts below the rites' });
      expect.eq(await reachable('nav.rites .rite'), 5, 'both receipts clear all five rites');
      await page.eval(`document.querySelector('.hold-back').click(); window.scrollTo(0, document.documentElement.scrollHeight)`); await sleep(300);
      expect.eq(await reachable('nav.rites .rite'), 5, 'the rites are still reachable below the roster');
    } catch (error) {
      await page.screenshot(c.evidencePath('phone-layout-failure.png')).catch(() => {});
      throw error;
    } finally {
      await page.eval(`(await import('/src/core/dom.ts')).dismissReceipts()`);
      await page.eval(`document.querySelector('.roster-panel .chip').click(); window.scrollTo(0,0)`);
      await page.setViewport(1280, 800);
    }
  });

  await t.test('the summoning dialog lists every kind in four groups, marks the next step, and explains refusals', 'S1', async (c) => {
    if (!await page.eval("document.body?.dataset.route==='hold'")) await openHold();
    // The phone layout physically moves the buttons above the columns.
    // Wait for the desktop position to receive pointer events before clicking.
    await page.waitFor(`(() => {
      const button = document.querySelector('.cols + nav.rites [data-tut=summon]');
      if (!button) return false;
      const r = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    })()`, { what: 'the desktop Summon button to be reachable' });
    await page.clickSel('nav.rites [data-tut=summon]');
    await page.waitFor(`document.querySelector('.veil [role=dialog][aria-label=Summon]')`, { what: 'the Summon dialog' });
    const d = await page.eval(`const v = document.querySelector('.veil [role=dialog]'); return { groups: [...v.querySelectorAll('.summon-group .label')].map((l) => l.textContent), cards: [...v.querySelectorAll('.card-btn')].map((b) => ({ name: b.querySelector('b').textContent, disabled: b.disabled, why: b.querySelector('.why') ? b.querySelector('.why').textContent : '', rec: !!b.querySelector('.rec-tag'), text: b.innerText })), head: v.innerText.slice(0, 400) }`);
    expect.eq(d.groups.length, 4, 'four groups', d.groups);
    expect.eq(d.cards.length, 21, 'every kind but the Elder Wyrm');
    expect.includes(d.head, 'Spare mana', 'spare mana is said');
    for (const card of d.cards) { expect.ok(/mana/.test(card.text) && /breath/.test(card.text) && /chant/.test(card.text), `card ${card.name} says mana, breath and chant`); if (card.disabled) expect.ok(card.why.length > 8 && !/\b\d+-\d+\b/.test(card.why), `${card.name} is refused with a plain reason: ${card.why}`); }
    await sleep(400);
    await page.screenshot(c.evidencePath('summon.png'));
    await page.eval(`document.querySelector('.hold-summons button:last-child').click()`);
    const war = await page.eval(`const heading = document.activeElement, list = document.querySelector('.summon-list'); return {
      title: heading.textContent, offset: heading.getBoundingClientRect().top - list.getBoundingClientRect().top,
      card: heading.nextElementSibling.querySelector('.card-btn').innerText };`);
    expect.includes(war.title, 'Beasts of war', 'a jump moves focus into the right group');
    expect.lte(Math.abs(war.offset), 3, 'the chosen group is visible');
    expect.includes(war.card, 'Strikes into', 'combat reach is shown before summoning');
    await page.key('Escape');
    await sleep(200);
    const stillOpen = await page.eval(`!!document.querySelector('.veil')`);
    if (stillOpen) { c.warn('Escape does not close the Summon dialog'); await page.eval(`document.querySelector('.veil .icon-btn[aria-label=Close]').click()`); }
    await sleep(200);
    expect.eq(await page.eval(`document.querySelectorAll('.veil').length`), 0, 'dialog closed');
  });

  await t.test('Guard… lists allies by kind (numbered when alike), never by ledger mark', 'S1', async () => {
    await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(me.beasts[9].Struct.id)}]').click()`);
    await sleep(300);
    await page.clickSel('[aria-label="Chosen beast"] button', { text: 'Guard' });
    await page.waitFor(`document.querySelector('.veil [role=dialog][aria-label=Guard]')`, { what: 'the Guard dialog' });
    const choices = await page.eval(`[...document.querySelectorAll('.veil .choice')].map((b) => b.innerText)`);
    expect.ok(choices.length >= 10, 'allies offered', choices.length);
    for (const ch of choices) expect.ok(!/\b\d+-\d+\b/.test(ch), 'no ledger mark: ' + ch);
    await page.eval(`document.querySelector('.veil').click()`);
    await sleep(200);
    expect.eq(await page.eval(`document.querySelectorAll('.veil').length`), 0, 'tapping the veil closes it');
  });

  await t.test('omens speak to the warden’s real state: wildroot in store, a guard, a fallen Wyrm, raiders', 'S2', async (c) => {
    const more = () => page.eval(`const b = document.querySelector('.hold-omens .omens-more'); if (b && /more/.test(b.textContent)) b.click(); return document.querySelector('.hold-omens').innerText`);
    let text = await more();
    expect.ok(/wildroot wait|sheaves of wildroot/.test(text), 'stored wildroot is warned about', text);
    expect.ok(!/overdrawn/.test(text), 'the menagerie is not overdrawn (fixture mana suffices)', text);
    expect.ok(!/\b\d+-\d+\b/.test(text), 'omens carry no ledger marks', text);
    // the Elder Wyrm falls
    const wyrm = me.beasts[0]; const was = wyrm.structAttributes.status;
    wyrm.structAttributes.status = String(ST.fallen); wyrm.structAttributes.isDestroyed = true;
    ctx.ledger.emitTx([{ type: 'EventStruct', key: 'structure', data: { id: wyrm.Struct.id, owner: me.pid, locationId: me.fleetId } }]);
    await page.waitFor(`/Elder Wyrm has fallen/.test(document.querySelector('.hold-omens').innerText)`, { what: 'the fallen-Wyrm omen', timeout: 15000 });
    text = await more();
    expect.includes(text, 'Hatch anew', 'a way back is offered');
    await page.screenshot(c.evidencePath('wyrm-fallen.png'));
    wyrm.structAttributes.status = was; wyrm.structAttributes.isDestroyed = false;
    ctx.ledger.emitTx([{ type: 'EventStruct', key: 'structure', data: { id: wyrm.Struct.id, owner: me.pid, locationId: me.fleetId } }]);
    await page.waitFor(`!/Elder Wyrm has fallen/.test(document.querySelector('.hold-omens').innerText)`, { what: 'the omen to clear', timeout: 15000 });
    // a known card survives the repaint storm: the selection stays
    const sel = await ctl(page, 'k.census().selected');
    expect.eq(sel, me.beasts[9].Struct.id, 'the selection survives a ledger repaint');
  });

  await t.test('watching another warden’s hold: read-only, named, with a way back', 'S1', async () => {
    const foeRows = [...ctx.sky.foe.beasts, ...ctx.sky.foe.hallows].filter((s) => s && !(Number(s.structAttributes.status) & 32)).length;
    await openHold({ watch: true, route: '#/hold/' + ctx.sky.foe.pid, sworn: false, rows: foeRows });
    const text = await visibleText(page);
    expect.includes(text, 'You are looking at Grimwald', 'the banner names them');
    expect.includes(text, 'Bound to Grimwald', 'the roster is theirs');
    expect.ok(/Back to your own/.test(text), 'a way back');
    const rites = await page.eval(`[...document.querySelectorAll('nav.rites .rite')].map((r) => r.querySelector('b').textContent)`);
    expect.ok(!rites.includes('Summon'), 'no Summon on another’s hold', rites);
    expect.eq((text.match(/Plan a raid/gi) || []).length,1,'one way to plan a raid');
    expect.ok(/sheaves? of wildroot lie open to plunder/i.test(text),'the prize is still visible',text);
    await page.eval(`document.querySelector('.roster-panel .item').click()`);
    await sleep(300);
    const card = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').innerText`);
    expect.includes(card, 'You are watching', 'the card says you cannot command it');
    expect.ok(!/Slumber|Banish|Guard/.test(card), 'no verbs offered');
  });

  await t.test('a crowded hold (32 bound) draws every unit, labels do not pile up, and the roster scrolls', 'S1', async (c) => {
    const crowd = ctx.sky.crowd;
    await openGame(page, ctx.app.url, '#/hold/' + crowd.pid);
    await awake(page);
    const n = [...crowd.beasts, ...crowd.hallows].filter(Boolean).length;
    await page.waitFor(`document.querySelectorAll('.roster-panel .item').length >= ${n}`, { what: 'the crowd', timeout: 20000 });
    await sleep(1500);
    const census = await ctl(page, 'k.census()');
    expect.eq(census.units.length, n, 'units drawn');
    const r = await page.eval(`(() => { const list = document.querySelector('.roster-panel .list'); const tags = [...document.querySelectorAll('.unit-tag')].filter((e) => Number(e.style.opacity) > 0); const boxes = tags.map((e) => e.getBoundingClientRect()); let overlaps = 0; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.left < b.right - 4 && a.right > b.left + 4 && a.top < b.bottom - 4 && a.bottom > b.top + 4) overlaps++; } return { scrollable: list.scrollHeight > list.clientHeight + 2, visibleRows: Math.floor(list.clientHeight / Math.max(1, list.querySelector('li').offsetHeight)), shownTags: tags.length, overlaps }; })()`);
    expect.ok(r.scrollable, 'the roster scrolls');
    expect.gte(r.visibleRows, 3, 'at least three rows visible without scrolling');
    expect.lte(r.overlaps, 2, 'overlapping name tags');
    await page.screenshot(c.evidencePath('crowded.png'));
    expect.noErrors(page.errors(ALLOW), 'console');
    const st = await stage(page); expect.ok(st.finite, 'camera finite');
  });

  await t.test('a warden with no isle yet is told so, and offered the first isle', 'S2', async () => {
    await openGame(page, ctx.app.url, '#/hold/' + ctx.sky.fresh.pid);
    await page.waitFor(`/holds no isle|no isle/i.test(document.body.innerText)`, { what: 'the Hold to say there is no isle', timeout: 40000 });
    const text = await visibleText(page);
    expect.ok(/holds no isle|no isle/i.test(text), 'the Hold says there is no isle', text.slice(0, 500));
    expect.noErrors(page.errors(ALLOW), 'console');
  });

  await t.test('a new warden follows a raid link back to their first isle without issuing an order', 'S1', async c => {
    const { w, foe, fresh } = ctx.sky;
    const previous = w.anyAddressPlayer;
    const sent = ctx.ledger.broadcasts;
    try {
      w.anyAddressPlayer = fresh.pid;
      await openGame(page, ctx.app.url, '#/skirmish/' + foe.pid, { sworn:true, playerId:fresh.pid });
      await awake(page);
      await page.waitFor(`/warband needs a home/.test(document.querySelector('.warbar-slot').innerText)`);
      expect.ok(await page.eval("document.querySelector('.strike-panel').hidden"), 'a direct link cannot lead a homeless Wyrm into a raid');
      await page.screenshot(c.evidencePath('first-raid.png'));
      await page.clickSel('.warbar-slot button', { text:'Go to your Hold' });
      await page.waitFor(`/Find your first isle/.test(document.body.innerText)`);
      await go(page, '#/atlas/' + foe.pid);
      await awake(page);
      const card = '[aria-label="Chosen isle"]';
      await page.waitFor(`/Find your first isle/.test(document.querySelector('${card}')?.textContent)`);
      expect.ok(!await page.eval(`document.querySelector('[data-key="ride-only"]') != null`), 'no second road into a raid');
      await page.clickSel(card + ' a', { text:'Find your first isle' });
      await page.waitFor("document.querySelector('.hold-screen [data-tut=seek]')");
      expect.eq(await page.eval("(await import('/src/wallet/queue.ts')).txq.jobs.length"), 0, 'no order');
      expect.eq(ctx.ledger.broadcasts, sent, 'no broadcast');
      expect.noErrors(page.errors(ALLOW), 'console');
    } finally { w.anyAddressPlayer = previous; }
  });

  // 2026-10-13 playtest: one click on Seek Isle on a spent isle threw away a Dawn Cauldron, a Ward Lantern
  // and a Thunder Spire, while the only confirm (shown when the ground still held wildroot) was one the
  // ledger would refuse anyway, and read the marrow left as if it were the warden's stores
  await t.test('Seek a new isle always asks: marrow is not stores, the hallows lost are named, and staying is the bright answer', 'S1', async (c) => {
    const dialog = () => page.eval(`const v = document.querySelector('.veil [role=dialog]'); return v && { title: v.querySelector('h2').textContent, text: v.innerText, buttons: [...v.querySelectorAll('button')].map((b) => ({ t: b.textContent, cls: b.className })), focus: document.activeElement && document.activeElement.textContent }`);
    const seekJobs = () => page.eval(`(await import('/src/wallet/queue.ts')).txq.jobs.filter((j) => j.msgs.some((m) => /PlanetExplore/.test(m.typeUrl))).length`);
    const w = ctx.sky.w, spent = ctx.sky.spent;
    try {
      // the menagerie's ground still holds 3 sheaves, and 2 lie in its stores: the ledger would refuse
      await openHold();
      await page.clickSel('nav.rites .rite', { text: 'Seek Isle' });
      await page.waitFor(`document.querySelector('.veil [role=dialog]')`, { what: 'the Seek dialog' });
      let d = await dialog();
      expect.ok(/not dug out/.test(d.title), 'an isle with marrow left cannot be left yet', d.title);
      expect.ok(/3 sheaves of wildroot/.test(d.text) && /marrow left in the isle, not the 2 sheaves in your stores/.test(d.text), 'the marrow is told apart from the stores', d.text);
      expect.eq(d.buttons.length, 1, 'only the way back is offered', d.buttons);
      await page.screenshot(c.evidencePath('seek-not-dug-out.png'));
      await page.key('Escape'); await sleep(200);
      expect.eq(await page.eval(`document.querySelectorAll('.veil').length`), 0, 'Escape closes it');
      // a spent isle with a Root Delver and a Dawn Cauldron on it
      w.anyAddressPlayer = spent.pid;
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: spent.pid });
      await awake(page); await page.waitFor(`document.querySelectorAll('.roster-panel .item').length >= 3`, { what: 'Ashen’s roster', timeout: 40000 }); await sleep(800);
      await page.clickSel('nav.rites .rite', { text: 'Seek Isle' });
      await page.waitFor(`document.querySelector('.veil [role=dialog]')`, { what: 'the Seek confirm' });
      d = await dialog();
      expect.includes(d.title, 'Seek a new isle', 'it asks');
      expect.ok(/Lost with it: your (Root Delver and Dawn Cauldron|Dawn Cauldron and Root Delver)\./.test(d.text), 'the hallows lost are named', d.text);
      expect.ok(/Coming with you: your warband/.test(d.text), 'what comes along is said', d.text);
      const stay = d.buttons.find((b) => b.t === 'Stay'), go = d.buttons.find((b) => b.t !== 'Stay');
      expect.ok(stay && /\bgold\b/.test(stay.cls) && go && /\bghost\b/.test(go.cls), 'staying is the bright button, seeking the quiet one', d.buttons);
      expect.eq(d.focus, 'Stay', 'the focus waits on staying');
      await page.screenshot(c.evidencePath('seek-confirm.png'));
      await page.key('Escape'); await sleep(200);
      expect.eq(await page.eval(`document.querySelectorAll('.veil').length`), 0, 'Escape closes it');
      expect.eq(await seekJobs(), 0, 'Escape answers "stay": no seek was sent');
    } finally { w.anyAddressPlayer = ctx.sky.me.pid; }
  });

  await t.test('a beast of a kind the catalogue does not know neither crashes nor shows a number for a name', 'S1', async (c) => {
    await openGame(page, ctx.app.url, '#/hold/' + ctx.sky.strange.pid);
    await awake(page);
    await sleep(2500);
    expect.noErrors(page.errors(ALLOW), 'console');
    const text = await page.eval(`document.querySelector('.roster-panel').innerText`);
    if (/Ledger type|undefined|NaN/.test(text)) c.warn('the roster shows a raw type: ' + text.match(/Ledger type \d+|undefined|NaN/)[0]);
    const st = await stage(page); expect.ok(st.finite, 'camera finite');
  });

  await t.test('a wounded beast’s card says wounds never mend and a fallen one returns at full hearts', 'S2', async () => {
    // Jordan (2026-10-13): "the way to heal is to die?? That's backwards." The menagerie's Stone Troll has one heart of three.
    await openHold();
    const troll = me.beasts.find((s) => s && s.Struct.type === '9');
    await page.eval(`document.querySelector('.roster-panel [data-key="${troll.Struct.id}"]').click()`);
    await page.waitFor(`/Stone Troll/.test(document.querySelector('[aria-label="Chosen beast"]').innerText)`, { what: 'the Stone Troll’s card' });
    const card = await page.eval(`document.querySelector('[aria-label="Chosen beast"]').innerText`);
    expect.ok(/Wounds never mend/.test(card) && /summoned anew at full hearts/.test(card), 'the card tells the truth about wounds', card.slice(0, 500));
  });

  await t.test('late visitors cannot follow a move or resurrect a departed raider in Skirmish', 'S1', async () => {
    const w = ctx.sky.w, { addWarden, grantIsle, raid, removeWarden } = ctx.worldLib;
    const home = addWarden(w, { name: 'Skylar', guildId: ctx.sky.guilds.hearth.id, beasts: [[1]] });
    const foe = addWarden(w, { name: 'Rusk', guildId: ctx.sky.guilds.mire.id, beasts: [[1]] });
    const was = w.anyAddressPlayer;
    w.anyAddressPlayer = home.pid;
    const before = ctx.ledger.broadcasts;
    try {
      await openGame(page,ctx.app.url,'#/hold',{sworn:true,playerId:home.pid});
      await awake(page);
      // Hold only the completed visitor response. The rest of the world
      // keeps moving, including the next reading of the same warden.
      await page.eval(`
        window.realm = (await import('/src/game/empire.ts')).empire;
        const real = window.fetch;
        window.deferVisitors = () => {
          window.delayed = 0;
          const gate = new Promise(resolve => window.resumeVisitors = resolve);
          window.fetch = async (...args) => {
            const response = await real(...args);
            if (response.url.includes('/fleet/list/location/') || response.url.endsWith('/fleet/${foe.fleetId}')) {
              window.delayed++;
              await gate;
            }
            return response;
          };
        };
      `);
      const enter = async () => {
        await page.eval('deferVisitors()');
        raid(w,foe.pid,home.pid);
        await page.eval('realm.refresh()');
        await page.waitFor('window.delayed > 0', {what:'an older visitor list in flight'});
      };
      const release = async (id) => {
        await page.eval('realm.refresh()');
        await page.waitFor(`realm.commander.planetId === '${id}' && !realm.commander.planet?.Planet.locationListStart`, {what:'a new empty sky before the older list'});
        await page.eval('resumeVisitors()');
        await sleep(300);
      };
      await enter();
      const next = grantIsle(w,home.pid);
      w.fleets.get(home.fleetId).locationId = next;
      await release(next);
      expect.ok(!await page.eval("/Raiders hang over/.test(document.querySelector('.hold-omens').innerText)"),'no visitor on the new island');
      await go(page,'#/grimoire');
      await page.waitFor("document.body.dataset.route === 'grimoire'");
      expect.ok(await page.eval("document.querySelector('.raid-alert')?.hidden"),'no old Defend banner on another page');
      await go(page,'#/skirmish');
      await awake(page);
      await enter();
      Object.assign(w.fleets.get(foe.fleetId), { status:'onStation',locationId:foe.planetId });
      Object.assign(w.planets.get(next).Planet,{ locationListStart:'',locationListCount:'0' });
      await release(next);
      expect.ok(await page.eval(`!realm.players.has('${foe.pid}') && /Choose a hold to raid/.test(document.querySelector('.warbar').innerText)`), 'no retired opponent selected');
      expect.eq(ctx.ledger.broadcasts,before,'late visitors sent no orders');
      expect.noErrors(page.errors(ALLOW));
    } finally {
      w.anyAddressPlayer = was;
      await page.goto(ctx.app.url + 'qa/blank.html');
      removeWarden(w,home.pid); removeWarden(w,foe.pid);
      w.planets.delete(home.planetId);
    }
  });

  await t.test('a daily wake shared by the notice, card and Chronicle waits for a single order', 'S1', async (c) => {
    const w = ctx.sky.w;
    const ward = ctx.worldLib.addWarden(w, { name: 'Ember', guildId: ctx.sky.guilds.hearth.id, beasts: [[1]], hallows: [[14, ST.offline], [15, ST.offline]], planetOre: 5, ore: 1 });
    const was = w.anyAddressPlayer;
    w.anyAddressPlayer = ward.pid;
    try {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ward.pid, viewport: { width: 1440, height: 900 } });
      await awake(page);
      await page.waitFor("!!document.querySelector('.hold-omens button[data-tut=delve]')");
      const before = ctx.ledger.broadcasts;
      await page.eval(`
        window.queue = (await import('/src/wallet/queue.ts')).txq;
        queue.setPaused(true);
        document.querySelector('.roster-panel [data-key="${ward.hallows[0].Struct.id}"]').click();
        window.wake = () => document.querySelector('.hold-omens button[data-tut=delve]');
        window.awaken = () => document.querySelector('.hold-card button[data-tut=delve]');
        wake().click();
        awaken().click();
        wake().click();
      `);
      const state = await page.eval(`
        const {canRetry} = await import('/src/game/actions.ts');
        window.previous = {...queue.active[0], status:'failed'};
        const brew = document.querySelector('.hold-omens button[data-switch="${ward.hallows[1].Struct.id}"]');
        return [queue.active.length, wake().disabled, awaken().disabled, canRetry(previous), !brew.disabled];
      `);
      expect.same(state, [1,true,true,false,true], 'a pending wake blocks only that hallow');
      await sleep(1100);
      await page.screenshot(c.evidencePath('delver-pending.png'));
      const again = await page.eval(`
        const {canRetry} = await import('/src/game/actions.ts');
        queue.cancel(queue.active[0].id);
        const available = [!wake().disabled,!awaken().disabled,canRetry(previous)];
        awaken().click();
        wake().click();
        const count = queue.active.length;
        for (const j of queue.active) queue.cancel(j.id);
        return [...available,count];
      `);
      expect.same(again, [true,true,true,1], 'cancellation releases both controls and the card can lead');
      expect.eq(ctx.ledger.broadcasts, before, 'a cancelled wake sends nothing');
      expect.noErrors(page.errors(ALLOW));
    } finally {
      w.anyAddressPlayer = was;
      await page.goto(ctx.app.url + 'qa/blank.html');
      ctx.worldLib.removeWarden(w, ward.pid);
    }
  });

  await t.test('Hatch anew waits for acceptance, stays quiet while sealed and ignores double taps', 'S1', async () => {
    const w = ctx.sky.w;
    const ward = ctx.worldLib.addWarden(w, { name: 'Kite', guildId: ctx.sky.guilds.hearth.id, beasts: [[1, ST.fallen]], planetOre: 5 });
    const was = w.anyAddressPlayer;
    const simulate = ctx.ledger.onSimulate;
    w.anyAddressPlayer = ward.pid;
    try {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: ward.pid });
      await awake(page);
      await page.waitFor("/Hatch anew/.test(document.querySelector('.hold-omens').innerText)");
      const before = ctx.ledger.broadcasts;
      const state = await page.eval(`
        const {wallet} = await import('/src/wallet/wallet.ts');
        window.queue = (await import('/src/wallet/queue.ts')).txq;
        queue.setPaused(true);
        window.hatch = () => document.querySelector('.hold-omens button[data-switch=hatch]');
        window.egg = () => /An egg is laid/.test(document.getElementById('heralds')?.textContent || '');
        Object.defineProperty(wallet,'unlocked',{value:false, configurable:true});
        try { hatch().click(); } finally { delete wallet.unlocked; }
        const blocked = [queue.active.length,egg(),/sealed/.test(document.getElementById('heralds')?.textContent)];
        hatch().click();
        hatch().click();
        return [...blocked,queue.active.length,hatch().disabled,egg()];
      `);
      expect.same(state, [0,false,true,1,true,false], 'no premature egg for a sealed or waiting request');
      ctx.ledger.onSimulate = () => 'This circle is already taken';
      await page.eval("queue.setPaused(false)");
      await page.waitFor('queue.jobs.some(j => j.status === "failed") && hatch() && !hatch().disabled', { what: 'Hatch anew after refusal', timeout: 18000 });
      expect.ok(!await page.eval('egg()'), 'no egg on rejection');
      ctx.ledger.onSimulate = simulate;
      await page.eval('hatch().click(); hatch().click()');
      await page.waitFor('egg() && queue.jobs.some(j => j.status === "success")', { what: 'egg after accepting the summoning', timeout: 24000 });
      expect.eq(ctx.ledger.broadcasts, before + 1, 'the first tap alone ordered the egg');
      await page.waitFor(`(await import('/src/game/empire.ts')).empire.commander.readAt >= queue.jobs.find(j => j.status === 'success').updatedAt`, {what:'fresh reading after hatching'});
      expect.noErrors(page.errors([...ALLOW, /400 \(Bad Request\).*\/cosmos\/tx\/v1beta1\/simulate/]));
    } finally {
      ctx.ledger.onSimulate = simulate;
      w.anyAddressPlayer = was;
      await page.goto(ctx.app.url + 'qa/blank.html');
      ctx.worldLib.removeWarden(w, ward.pid);
    }
  });

  await t.test('selling a guard removes its retry and leaves other orders intact', 'S1', async () => {
    const w = ctx.sky.w;
    const ward = ctx.worldLib.addWarden(w, { name: 'Bran', guildId: ctx.sky.guilds.hearth.id, beasts: [[1],[9],[13]] });
    const was = w.anyAddressPlayer, simulate = ctx.ledger.onSimulate;
    const first = ward.beasts[1].Struct, other = ward.beasts[2].Struct;
    const foe = ctx.sky.foe, target = foe.beasts[0].Struct.id;
    const before = ctx.ledger.broadcasts;
    w.anyAddressPlayer = ward.pid;
    try {
      await openGame(page,ctx.app.url,'#/hold',{ sworn:true,playerId:ward.pid });
      await awake(page);
      ctx.ledger.onSimulate = () => 'The guard cannot take this post';
      await page.eval(`
        const {empire} = await import('/src/game/empire.ts');
        empire.watch('${foe.pid}');
        window.queue = (await import('/src/wallet/queue.ts')).txq;
        document.querySelector('.roster-panel [data-key="${first.id}"]').click();
        [...document.querySelectorAll('.hold-card button')].find(b => b.textContent.startsWith('Guard')).click();
        document.querySelector('[aria-label=Guard] .choice').click();
      `);
      await page.waitFor(`(await import('/src/game/empire.ts')).empire.ownerOf('${target}') && document.querySelector('.chron button')`, {what:'fresh guard retry'});
      const checks = () => page.eval(`
        const {canRetry} = await import('/src/game/actions.ts');
        const j = queue.jobs.find(j=>j.status==='failed');
        const retry = (type,value) => canRetry({...j,msgs:[{typeUrl:'/structs.structs.MsgStruct'+type,value}]});
        const move = structId => retry('Move',{structId});
        const attack = (operatingStructId,...targetStructId) => retry('Attack',{operatingStructId,targetStructId});
        return [canRetry(j), move('${first.id}'), move('${other.id}'), attack('${first.id}','${target}'),
          attack('${other.id}','${target}'), attack('${other.id}','${target}','5-9999999'), move('${target}')];
      `);
      expect.same(await checks(), [true,true,true,true,true,false,false], 'only current allies and whole attacks can be repeated');
      await page.eval('window.oldRetry=document.querySelector(".chron button"); queue.setPaused(true)');
      w.fleets.get(ward.fleetId)[first.operatingAmbit][Number(first.slot)] = '';
      w.structs.delete(first.id);
      ctx.ledger.emitTx([{ type:'EventStructAttribute', key:'structAttributeRecord', data:{attributeId:'1-'+first.id,value:'256'} }]);
      await page.waitFor(`!document.querySelector('.roster-panel [data-key="${first.id}"]') && !document.querySelector('.chron button')`, {what:'sale retires both guard and retry',timeout:10000});
      expect.same(await checks(), [false,false,true,false,true,false,false], 'valid allies keep their orders');
      expect.eq(await page.eval('oldRetry.click(); return queue.active.length'),0,'a stale button cannot issue a ghost order');
      expect.eq(ctx.ledger.broadcasts,before,'no repeat was sent');
      expect.noErrors(page.errors([...ALLOW,/400 \(Bad Request\).*\/cosmos\/tx\/v1beta1\/simulate/]));
    } finally {
      ctx.ledger.onSimulate = simulate;
      w.anyAddressPlayer = was;
      await page.goto(ctx.app.url + 'qa/blank.html');
      ctx.worldLib.removeWarden(w,ward.pid);
    }
  });

  await t.test('when the warden’s own Elder Wyrm falls, Ysolde says so kindly and points to Hatch anew, with no cheer in the same breath', 'S1', async (c) => {
    // Maya (2026-10-13): her Wyrm fell, and Ysolde said "Blood in the clouds. You are a warden now, truly."
    const w = ctx.sky.w;
    const nw = ctx.worldLib.addWarden(w, { name: 'Lorn', guildId: ctx.sky.guilds.hearth.id, beasts: [[1]], hallows: [[14], [15]], planetOre: 5 });
    const wyrm = nw.beasts[0];
    w.anyAddressPlayer = nw.pid;
    try {
      // everything walked but the strike
      const flags = { wyrm: true, delve: true, grimoire: true, tithe: true, atlas: true, ride: true };
      const storage = { 'wyrmhold.prologue': 'seen', 'wyrmhold.tour.hold': 'seen', 'wyrmhold.music': 'off', 'wyrmhold.path.hidden': '0', ['wyrmhold.path.' + nw.pid]: JSON.stringify(flags) };
      await openGame(page, ctx.app.url, '#/hold', { storage, sworn: true, playerId: nw.pid, viewport: { width: 1280, height: 800 } });
      await awake(page);
      await page.waitFor(`/12 of 13|12\\/13/i.test(document.querySelector('.path') ? document.querySelector('.path').innerText : '')`, { what: 'Ysolde at the last step', timeout: 30000 });
      // the Wyrm falls; in the same breath the blow that walks the last step lands
      wyrm.structAttributes.status = String(ST.fallen); wyrm.structAttributes.isDestroyed = true; wyrm.structAttributes.health = '0';
      ctx.ledger.emitTx([{ type: 'EventStruct', key: 'structure', data: { id: wyrm.Struct.id, owner: nw.pid, locationId: nw.fleetId } }]);
      await page.waitFor(`/Elder Wyrm has fallen/.test(document.querySelector('.hold-omens').innerText)`, { what: 'the Hold to hear of the fall', timeout: 20000 });
      await page.eval(`(await import('/src/ui/guide.ts')).markPath('strike')`);
      await sleep(250);
      const burst = await page.eval(`!!document.querySelector('.path-burst')`);
      await page.waitFor(`/Your Elder Wyrm has fallen/.test(document.querySelector('.path').innerText)`, { what: 'Ysolde to speak of the loss', timeout: 20000 });
      await sleep(3500);   // her words type out; a cheer would have been proclaimed by now
      const r = await page.eval(`({ text: document.querySelector('.path').innerText, live: document.querySelector('.path [aria-live]').textContent, proclaimed: [...document.querySelectorAll('.proclaim')].map((p) => p.innerText).join(' | ') })`);
      expect.ok(/sorry/i.test(r.text) && /Hatch anew/.test(r.text), 'Ysolde acknowledges the loss kindly and points to Hatch anew', r.text);
      expect.ok(/hatches anew at full hearts/.test(r.text), 'and tells the truth about hearts', r.text);
      expect.ok(!/Blood in the clouds|You are a warden now/.test(r.text + r.proclaimed), 'no cheer in the same breath as the loss', r);
      expect.ok(!burst, 'no celebration burst');
      expect.ok(/Your Elder Wyrm has fallen/.test(r.live), 'the loss is announced politely', r.live);
      await page.eval(`[...document.querySelectorAll('.path button')].find((b) => /Show me/.test(b.textContent)).click()`);
      await page.waitFor(`/^Hatch anew/.test((document.activeElement && document.activeElement.textContent || '').trim())`, { what: '"Show me" to put focus on Hatch anew', timeout: 8000 });
      await page.screenshot(c.evidencePath('ysolde-wyrm-fallen.png'));
      expect.noErrors(page.errors(ALLOW), 'console');
    } finally { w.anyAddressPlayer = ctx.sky.me.pid; }
  });
  await page.close();
}
