/* node qa/brood-logic.mjs (Node 24). Every hand, every outcome. No
 * browser, network, session or running ledger is needed. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { makeRules } from './arena.mjs';
import { addWarden, AMBIT_FLAG, newWorld, typeOf } from './lib/world.mjs';

// Resolve the game's extensionless TypeScript imports as the bundler does.
const hook = registerHooks({
  resolve(id, ctx, next) { return next(id.startsWith('.') && !extname(id) ? id + '.ts' : id, ctx); },
});
const { BROODS, brood } = await import('../src/game/brood.ts');
const { readBlow } = await import('../src/game/war.ts');
const { typeOf: liveType } = await import('../src/data/catalogue.ts');
hook.deregister();

// Cross-check each result against the independent in-memory arena rules.
// Only the roster and chosen weapon go in. The arena chooses the blocker,
// rolls the damage, orders the replies, resolves deaths and emits the shot.
function checkStrike(before, move, after) {
  const w = newWorld(), ids = new Map();
  function muster(roster, away) {
    const team = addWarden(w, {
      fleetAt: away?.planetId, fleetStatus: away ? 'away' : 'onStation',
      beasts: roster.map(s => [s.typeId, s.status, { ambit: s.ambit, health: s.health }]),
    });
    ids.set(roster[0].locationId, team.pid);
    roster.forEach((s, i) => ids.set(s.id, team.beasts[i].Struct.id));
    roster.forEach((s, i) => { team.beasts[i].structDefenders = s.defenders.map(id => ids.get(id)); });
    return team;
  }
  const foe = muster(before.theirs);
  muster(before.ours, foe);
  const result = makeRules({ w }).attack(ids.get(move.a.id), [ids.get(move.t.id)], move.f.arm.system);
  assert(!result.error, result.error);
  const expected = readBlow(result.events[0].data, after.last.key, typeOf);
  const actual = JSON.parse(JSON.stringify(after.last, (_, value) => ids.get(value) ?? value));
  assert.deepEqual(actual, JSON.parse(JSON.stringify(expected)), after.last.key);
  for (const s of [...after.ours, ...after.theirs]) {
    const row = w.structs.get(ids.get(s.id));
    assert.equal(s.health, Number(row.structAttributes.health));
    assert.equal(s.status, Number(row.structAttributes.status));
    assert.deepEqual(s.defenders.map(id => ids.get(id)), row.structDefenders);
  }
}

let blows = 0, endings = 0;
const scores = new Set();
for (const challenge of BROODS) {
  const { id, limit } = challenge, opening = brood(id);
  assert.equal(opening.last, null);
  assert.deepEqual(opening.path, []);
  for (const s of [...opening.ours, ...opening.theirs]) {
    assert.ok(typeOf(s.typeId).possibleAmbit & AMBIT_FLAG[s.ambit]);
    assert.ok(s.health > 0 && s.health <= typeOf(s.typeId).maxHealth);
  }
  const results = new Set();
  function visit(state) {
    assert.deepEqual(state, brood(id, state.path), 'a replay must match every beat');
    assert.ok(state.path.length <= limit);
    if (state.status !== 'play') {
      endings++;
      assert.equal(state.choices.length, 0);
      assert.equal(state.status === 'won', state.theirs[0].destroyed && !state.ours[0].destroyed);
      const wounded = state.ours.some((s, i) => s.health < opening.ours[i].health);
      const fallen = state.ours.some(s => s.destroyed);
      assert.equal(state.stars, state.status === 'lost' ? 0 : fallen ? 1 : wounded ? 2 : 3);
      results.add(state.stars);
      scores.add(state.stars);
      assert.deepEqual(brood(id, [...state.path, 0]), opening, 'reject blows after the ending');
      return;
    }
    assert.ok(state.choices.length >= 2 && state.choices.length <= 3);
    assert.equal(new Set(state.choices.map(c => c.label)).size, state.choices.length);
    state.choices.forEach((move, index) => {
      assert.equal(move.f.land, 1);
      assert.equal(move.f.dmg.min, move.f.dmg.max);
      const path = [...state.path, index], next = brood(id, path);
      assert.deepEqual(next.path, path);
      checkStrike(state, move, next);
      blows++;
      visit(next);
    });
  }
  visit(opening);
  assert.ok(results.has(0) && results.has(3), id + ' needs both risk and a perfect route');
  for (const bad of [[-1], [0, 30], [0, 1.5], ['0'], new Array(50), null, '0']) {
    assert.deepEqual(brood(id, bad), opening);
  }
}
assert.deepEqual([...scores].sort(), [0, 1, 2, 3]);
for (const [id, path] of [['siren', [2, 1, 0]], ['stone', [1, 0, 0]], ['gale', [0, 1, 0]]]) {
  assert.equal(brood(id, path).stars, 3, id + ' perfect replay');
}
assert.equal(brood('siren', [0, 0]).status, 'lost');
assert.equal(brood('gale', [1, 1]).stars, 1);
assert.deepEqual(brood('unknown', [2]), brood());
assert.deepEqual(brood('siren', [0]).last.shots[0].counters, [{ by: 'theirs-12', type: 12, dmg: 2 }]);
assert.equal(brood('siren', [0]).last.shots[0].back, 2);
assert.equal(brood('stone', [1]).last.shots[0].cracked, true);
assert.equal(brood('gale', [2]).last.shots[0].blockerType, 7);
assert.equal(brood('gale', [2]).last.shots[0].counters[0].type, 13);
const siren = liveType(12), damage = siren.counterAttackSameAmbit;
try {
  siren.counterAttackSameAmbit++;
  assert.equal(brood('siren', [0]).last.shots[0].counters[0].dmg, damage, 'replays survive a catalogue refresh');
} finally {
  siren.counterAttackSameAmbit = damage;
}
console.log(`Borrowed Brood · ${BROODS.length} battles · ${blows} blows checked · ${endings} endings · stars ${[...scores].sort().join(', ')}`);
