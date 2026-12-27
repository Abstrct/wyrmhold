/* Proofs and daily work (ledger v0.24.0), played to the end against a judge written from the chain's own
 * rules (lib/work.mjs): a summoning proved and woken, a Delver's three days, a Cauldron's six, a day
 * missed, raiders overhead, a proof spoken too soon, and a beast sold away without a wreck. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, visibleText, ALLOW, sleep } from '../lib/game.mjs';

export default async function (t, ctx) {
  const L = ctx.ledger, w = ctx.sky.w, { addWarden, ST } = ctx.worldLib, J = L.work;
  const page = await ctx.newPage();
  const was = { ...J.daily };
  // turning the day here puts every Delver and Cauldron in the sky to sleep: they are woken again at the end
  const rigs = [...w.structs.values()].filter((s) => s.Struct.type === '14' || s.Struct.type === '15').map((s) => [s, { ...s.structAttributes }]);
  // light enough that a thread finds it in a blink
  J.daily.work = 2 ** 18; J.finishes = true;
  const me = addWarden(w, { name: 'Daykeeper', guildId: ctx.sky.guilds.hearth.id, beasts: [[1], [9]], hallows: [[14, ST.offline], [15, ST.offline]], ore: 0, planetOre: 5, lastAction: 100 });
  const delver = me.hallows[0].Struct.id, cauldron = me.hallows[1].Struct.id, P = w.players.get(me.pid), isle = w.planets.get(me.planetId);
  const said = (type, id) => J.judged.filter((x) => x.type === type && (!id || x.id === id));
  const card = () => page.eval(`document.querySelector('[aria-label="Chosen beast"]').innerText.replace(/\\s+/g, ' ')`);
  const omens = () => page.eval(`[...document.querySelectorAll('[role=status]')].map((x) => x.innerText).join(' | ')`);
  const roster = (id) => page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(id)}]')?.innerText.replace(/\\s+/g, ' ') || ''`);
  const until = async (f, what, ms = 40000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what + ' · judged: ' + JSON.stringify(J.judged.slice(-4))); await sleep(200); } };
  const daily = (expr) => `(async () => { const p = (await import('/src/game/empire.ts')).empire.commander, d = p?.daily; return !!d && (${expr}); })()`;
  const herald = (message) => page.waitFor(`document.getElementById('heralds')?.innerText.includes(${JSON.stringify(message)})`, { what: message, timeout: 10000 });
  // The fixture changes the world on submission. The two receipts can
  // arrive much later, even after the Hold already says "Done for today".
  // Only advance the clock once both orders and a fresh reading agree.
  const confirmed = (kind, count) => {
    const id = kind === 'mine' ? delver : cauldron;
    const finish = kind === 'mine' ? 'MsgStructOreMinerComplete' : 'MsgStructOreRefineryComplete';
    return page.waitFor(`(async () => {
      const p = (await import('/src/game/empire.ts')).empire.commander;
      const day = p?.daily?.${kind};
      if (!day?.doneToday || day.job || p.structs.get('${id}')?.online !== false) return false;
      const { txq } = await import('/src/wallet/queue.ts');
      return ['MsgStructActivate', '${finish}'].every(verb => {
        const sent = txq.jobs.filter(j => j.playerId === p.playerId && j.msgs.some(m => m.typeUrl.endsWith(verb) && m.value.structId === '${id}'));
        return sent.length === ${count} && sent.every(j => j.status === 'success' && j.updatedAt <= p.readAt);
      });
    })()`, { what: `${kind} step ${count} credited and both receipts confirmed`, timeout: 20000 });
  };
  const turnDay = (n = 1) => { J.daily.day += n; J.daily.deadline = Math.floor(Date.now() / 1000) + 86_400; };
  const reread = () => page.eval(`(await import('/src/game/empire.ts')).empire.refresh(${JSON.stringify(me.pid)})`);

  w.anyAddressPlayer = me.pid;
  try {
    await t.test('a sleeping Delver asks to be woken; its chant is sung, proved and credited, and it rests until the day turns', 'S0', async (c) => {
      await openGame(page, ctx.app.url, '#/hold', { sworn: true, playerId: me.pid });
      await awake(page);
      await page.waitFor(`/Your Root Delver sleeps\\. Wake it each day: 3 days running/.test(document.body.innerText)`, { what: 'the notice to wake the Delver', timeout: 30000 });
      expect.ok(/Waits to be woken/.test(await roster(delver)), 'the roster says it waits', await roster(delver));
      await page.clickSel('button[data-tut="delve"]');
      await until(() => said('MsgStructOreMinerComplete', delver).length, 'the day’s proof');
      expect.same(said('MsgStructActivate', delver).map((x) => x.ok), [true], 'woken once');
      expect.same(said('MsgStructOreMinerComplete', delver).map((x) => x.ok), [true], 'the first proof sent is the one the ledger takes', J.judged);
      await confirmed('mine', 1);
      expect.ok(await page.eval(daily('d.mine.kept === 1')), 'day one kept');
      await herald('Day 1 of 3 is done. Wake your Root Delver again once the day turns at');
      await page.eval(`document.querySelector('.roster-panel .item[data-key=${JSON.stringify(delver)}]').click()`); await sleep(400);
      const text = await card();
      expect.ok(/Done for today/.test(text) && /Day 1 of 3 is done/.test(text) && !/Awaken/.test(text), 'its card says so, and offers no waking the ledger would refuse', text);
      expect.eq(P.gridAttributes.ore, '0', 'no wildroot yet');
      await page.screenshot(c.evidencePath('delver-day-one.png'));
      expect.noErrors(page.errors(ALLOW), 'console');
    });

    await t.test('three days kept lift one sheaf; the chain’s clock turns the day, not this device’s', 'S0', async () => {
      for (const day of [2, 3]) {
        turnDay(); await reread();
        const wake = '.hold-omens button[data-tut="delve"]:enabled';
        await page.waitFor(`/day ${day} of 3/.test(document.querySelector('${wake}')?.parentElement.innerText || '')`, { what: `the enabled notice for day ${day}`, timeout: 20000 });
        await page.clickSel(wake);
        await until(() => said('MsgStructOreMinerComplete', delver).filter((x) => x.ok).length >= day, `day ${day}’s proof`);
        await confirmed('mine', day);
        expect.ok(await page.eval(daily(`d.mine.kept === ${day % 3}`)), `progress after day ${day}`);
        await herald(day === 2 ? 'Day 2 of 3 is done.' : 'A sheaf of wildroot came up.');
      }
      expect.eq(P.gridAttributes.ore, '1', 'a sheaf came up on the third day');
      expect.ok(said('MsgStructOreMinerComplete').every((x) => x.ok), 'no proof was refused', J.judged);
      await page.waitFor(daily(`p.ore === 1 && d.mine.doneToday && d.mine.kept === 0`), { what: 'the run done', timeout: 20000 });
      await page.waitFor(`/wake your Dawn Cauldron to brew: day 1 of 6/i.test(document.body.innerText)`, { what: 'the Cauldron’s turn', timeout: 15000 });
    });

    await t.test('raiders overhead: the day’s chant waits unspoken, says why, and lands once they are gone', 'S1', async () => {
      const foe = ctx.sky.foe, f = w.fleets.get(foe.fleetId), home = { status: f.status, locationId: f.locationId, locationType: f.locationType };
      ctx.worldLib.raid(w, foe.pid, me.pid);
      await reread();
      try {
        await page.eval(`(async () => { const { act } = await import('/src/game/actions.ts'); const p = (await import('/src/game/empire.ts')).empire.commander; act.activate(p, p.structs.get(${JSON.stringify(cauldron)})); return true; })()`);
        await page.waitFor(`/Brewing chant · Dawn Cauldron[\\s\\S]*waits: raiders hang over your isle/.test(document.querySelector('section[aria-label=Incantations]').innerText)`, { what: 'the chant to say why it waits', timeout: 30000 });
        await sleep(2500);
        expect.eq(said('MsgStructOreRefineryComplete').length, 0, 'nothing was sent to be refused');
      } finally { Object.assign(f, home); Object.assign(isle.Planet, { locationListStart: '', locationListCount: '0' }); isle.planetAttributes.blockStartRaid = '0'; }
      await reread();
      await until(() => said('MsgStructOreRefineryComplete', cauldron).length, 'the brew once they left');
      expect.same(said('MsgStructOreRefineryComplete').map((x) => x.ok), [true], 'the same chant lands');
      await confirmed('refine', 1);
    });

    await t.test('a missed day sends the run back to its first; six kept days brew one alpha into the vault', 'S1', async () => {
      const wakeIt = () => page.eval(`(async () => { const { act, verbsFor } = await import('/src/game/actions.ts'); const p = (await import('/src/game/empire.ts')).empire.commander, s = p.structs.get(${JSON.stringify(cauldron)}); const can = verbsFor(p, s).some((v) => v.id === 'on'); if (can) act.activate(p, s); return can; })()`);
      turnDay(2); await reread();
      await page.waitFor(daily(`!d.refine.doneToday && d.refine.kept === 0 && d.refine.next === 1`), { what: 'the run back at day one', timeout: 15000 });
      const alpha = Number(P.playerInventory.rocks.amount), done = () => said('MsgStructOreRefineryComplete', cauldron).filter((x) => x.ok).length, from = done();
      for (let d = 1; d <= 6; d++) {
        expect.ok(await wakeIt(), `day ${d}: it may be woken`);
        await until(() => done() === from + d, `day ${d} of the brew`);
        await confirmed('refine', from + d);
        expect.ok(!(await wakeIt()), `day ${d}: not twice in a day`);
        if (d < 6) { turnDay(); await reread(); await page.waitFor(daily(`!d.refine.doneToday && d.refine.next === ${d + 1}`), { what: `day ${d + 1} open`, timeout: 15000 }); }
      }
      expect.eq(Number(P.playerInventory.rocks.amount) - alpha, 1_000_000, 'one alpha, on the sixth day');
      expect.eq(P.gridAttributes.ore, '0', 'the sheaf is spent');
      await herald('A sheaf of wildroot was brewed into alpha.');
    });

    await t.test('when the day turns by the ledger’s clock, a rig still awake is read again as asleep, with no event to say so', 'S1', async () => {
      P.gridAttributes.ore = '1'; J.daily.work = 2 ** 44; turnDay();
      await reread(); await page.waitFor(daily(`p.ore === 1 && !d.refine.doneToday`), { what: 'a new sheaf and a new day', timeout: 15000 });
      await page.eval(`(async () => { const { act } = await import('/src/game/actions.ts'); const p = (await import('/src/game/empire.ts')).empire.commander; act.activate(p, p.structs.get(${JSON.stringify(cauldron)})); return true; })()`);
      await page.waitFor(daily(`!!d.refine.job && p.structs.get(${JSON.stringify(cauldron)}).online`), { what: 'the Cauldron awake', timeout: 20000 });
      // the ledger's day ends in three seconds; nothing is struck on the feed but bells
      J.daily.deadline = Math.floor(Date.now() / 1000) + 3; await reread();
      setTimeout(() => turnDay(), 3000);
      await page.waitFor(daily(`!d.refine.job && !p.structs.get(${JSON.stringify(cauldron)}).online`), { what: 'the lapsed Cauldron read as asleep', timeout: 20000 });
      J.daily.work = 2 ** 18;
    });

    await t.test('a summoning is proved once it opens, never before; a beast sold to a depot leaves at once, and is not mourned as fallen', 'S0', async () => {
      const { addStruct } = ctx.worldLib;
      // a Stone Troll (range 220) begun long enough ago to open in a few bells
      const fleet = w.fleets.get(me.fleetId), slot = fleet.land.findIndex((x) => !x) < 0 ? fleet.land.length : fleet.land.findIndex((x) => !x);
      const s = addStruct(w, { typeId: 9, owner: me.pid, locationType: 'fleet', locationId: me.fleetId, ambit: 'land', slot, status: ST.building });
      const opensAt = J.opens(J.build(s.Struct.id)) - Number(s.structAttributes.blockStartBuild);
      s.structAttributes.blockStartBuild = String(w.height - opensAt + 8);
      fleet.land[slot] = s.Struct.id;
      const opens = J.opens(J.build(s.Struct.id));
      await reread();
      await until(() => said('MsgStructBuildComplete', s.Struct.id).some((x) => x.ok), 'the summoning to be proved', 120000);
      const tries = said('MsgStructBuildComplete', s.Struct.id);
      expect.ok(w.height >= opens - 1, 'not before it opened', `opens ${opens}, now ${w.height}`);
      expect.ok(!tries.some((x) => /not_open|proof_rejected/.test(x.why || '')), 'and never spoken too soon', tries);
      await page.waitFor(`(async () => (await import('/src/game/empire.ts')).empire.commander.structs.get(${JSON.stringify(s.Struct.id)})?.online)()`, { what: 'the Troll awake', timeout: 20000 });
      // sold to a depot: 256 on its status, then nothing. It leaves the hold at once, and is mourned by no one
      const id = s.Struct.id;
      w.structs.delete(id); fleet.land[slot] = '';
      L.emitTx([{ type: 'EventStructAttribute', key: 'structAttributeRecord', data: { attributeId: `1-${id}`, value: '256' } }, { type: 'EventStructAttribute', key: 'structAttributeRecord', data: { attributeId: `1-${id}`, value: '0' } }, { type: 'EventFleetDepotShipOut', key: 'eventFleetDepotShipOutDetail', data: { playerId: me.pid, structId: id, fleetId: me.fleetId, terminalStatus: '256' } }]);
      await page.waitFor(`!document.querySelector('.roster-panel .item[data-key=${JSON.stringify(id)}]')`, { what: 'the sold Troll to leave the roster', timeout: 10000 });
      const text = await visibleText(page);
      expect.ok(!/Troll (has )?(fell|fallen)|Your Stone Troll fell/.test(text), 'a sale is no fall', text.match(/.{40}Troll.{40}/)?.[0]);
      expect.noErrors(page.errors(ALLOW), 'console');
    });

    await t.test('a raid that opens mid-fight, when their Wyrm falls, is chanted for at once and proved', 'S0', async () => {
      const foe = ctx.sky.foe, isleF = w.planets.get(foe.planetId), f = w.fleets.get(me.fleetId), wyrm = foe.beasts[0], up = { ...wyrm.structAttributes }, ward = isleF.planetAttributes.planetaryShield;
      Object.assign(f, { status: 'away', locationType: 'planet', locationId: foe.planetId });
      Object.assign(isleF.Planet, { locationListStart: f.id, locationListCount: '1' }); isleF.planetAttributes.planetaryShield = '25';
      const raids = `(async () => (await import('/src/pow/pow.ts')).pow.active.filter((x) => x.kind === 'raid').length)()`;
      try {
        await reread(); await sleep(800);
        expect.eq(await page.eval(raids), 0, 'while their Wyrm stands there is no work to do');
        Object.assign(wyrm.structAttributes, { status: String(ST.fallen), isDestroyed: true, isOnline: false, health: '0' });
        const at = w.height;
        // only what the ledger says of it: the raid's clock, and EventWork (two attributes: its action, its job)
        L.emitTx(J.openRaid(isleF));
        await page.waitFor(raids, { what: 'the plunder chant to begin', timeout: 6000 });
        expect.ok(w.height - at < 8, 'on the word of the feed, not on a later whole read', w.height - at);
        await until(() => said('MsgPlanetRaidComplete', f.id).length, 'the plunder to be proved', 60000);
        expect.same(said('MsgPlanetRaidComplete', f.id).map((x) => x.ok), [true], 'the first proof is taken', J.judged.slice(-3));
      } finally {
        Object.assign(wyrm.structAttributes, up); isleF.planetAttributes.planetaryShield = ward; isleF.planetAttributes.blockStartRaid = '0';
        Object.assign(isleF.Planet, { locationListStart: '', locationListCount: '0' }); Object.assign(f, { status: 'onStation', locationId: me.planetId });
      }
    });
  } finally {
    Object.assign(J.daily, was); J.finishes = false; w.anyAddressPlayer = ctx.sky.me.pid; await page.close();
    // the other suites count the wardens of the sky: this one leaves as it came
    ctx.worldLib.removeWarden(w, me.pid);
    for (const [s, a] of rigs) Object.assign(s.structAttributes, a);
    J.slots.clear();
  }
}
