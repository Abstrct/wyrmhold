import assert from 'node:assert/strict';
import { ANSWERS, ASK, RALLY, PING, LADDER, DAY, clean, isId, isEvent, readTimeline, rallyFrame } from '../src/guild/rookery-frames.ts';

const now = 1730000000000;
const a = '@1-1:coven.example', b = '@1-2:coven.example', c = '@1-4:other.example';
const actors = new Map([
  [a, { name: 'Ada', id: '1-1', rank: 1, member: true }],
  [b, { name: 'Ben', id: '1-2', rank: 7, member: true }],
  [c, { name: 'Cora', id: '1-4', rank: 1, member: false }],
]);
const read = (events, lobby = true) => readTimeline(events, actors, '1-1', lobby, now);
const event = (sender, content, event_id = '$a', type = 'm.room.message', dt = -100) => ({
  sender, content: { msgtype: 'm.text', body: 'Hello', ...content }, event_id, type, origin_server_ts: now + dt,
});
const raid = { planet: '2-1', member: '1-2', attacker: '1-5', fleet: '9-7', home: '2-10', unknown: 'hidden' };
const frame = rallyFrame(raid, ['raid', 'watch'], 'Make haste.');
const rally = event(a, { [RALLY]: frame });
const answer = event(b, { 'm.relates_to': { rel_type: 'm.annotation', event_id: '$a', key: ANSWERS[0] } }, '$b', 'm.reaction', -2);
const rank = { v: 1, rally: 7, set_ladder: 1, direct: 2, publish: 5 };
const ask = { v: 1, kind: 'ask', player: '1-2', station: '4-2', need_mw: 20, short_mw: 15 };
const done = { v: 1, kind: 'done', player: '1-2', ask: '$a' };
const open = event(b, { [ASK]: ask });
const close = event(a, { [ASK]: done }, '$b', 'm.room.message', -5);

assert.equal(isId('2-1/../../route',2), false);
assert.equal(isId('1-1',2), false);
assert.equal(isEvent('$a?x=y'), false);
assert.equal(clean('   ab\u202ec'), 'abc');
assert.ok(!JSON.stringify(frame).includes('hidden'));
assert.equal(read([answer, rally]).rallies[0].claimedBy, '1-2');
assert.equal(read([answer, rally], false).rallies.length, 0);
assert.equal(read([rally, { ...answer, sender: c }]).rallies[0].claimedBy, undefined);
for (const sender of [b, c, '@1-1:forged.example']) assert.equal(read([{...rally, sender}]).rallies.length,0);
for (const sender of [b, c, '@1-1:forged.example']) assert.equal(read([event(sender, rank, '$rank', LADDER)]).maxRank,5);
assert.equal(read([event(a, rank, '$rank', LADDER), { ...rally, sender: b }]).rallies.length,1);
for (const bad of [{home:''}, {v:2}, {note:'a'.repeat(281)}, {asks:['execute']}, {raid:{...frame.raid,planet:'1-1'}}])
  assert.equal(read([event(a,{[RALLY]:{...frame,...bad}})]).rallies.length,0);
assert.equal(read([event(a, { [RALLY]: rallyFrame({ ...raid, home: '' }, ['watch'], '') })]).rallies.length,1);
assert.equal(read([rally,answer, { type:'m.room.redaction', redacts:'$b' }]).rallies[0].claimedBy,undefined);
assert.equal(read([rally, { type:'m.room.redaction', content:{redacts:'$a'} }]).rallies.length,0);
assert.equal(read([open]).beacons[0].short_mw,15);
assert.equal(read([open], false).beacons.length,0);
assert.equal(read([close, open]).beacons.length,0);
assert.equal(read([open, { ...close, sender: c }]).beacons.length,1);
assert.equal(read([open, { ...open, event_id:'$new' }, close]).beacons[0].eventId,'$new');
for (const bad of [{player:'1-1'}, {station:'0-1'}, {v:0}, {need_mw:-1}, {short_mw:1.2}, {need_mw:Infinity}])
  assert.equal(read([event(b, { [ASK]: { ...ask, ...bad } })]).beacons.length,0);
for (const e of [{ ...open, sender:a }, { ...open, origin_server_ts:now-DAY }, { ...open, unsigned:{redacted_because:{}} }])
  assert.equal(read([e]).beacons.length,0);
assert.equal(read([event(c,{[PING]:{v:1,kind:'target',subject:{kind:'planet',id:'2-49'}}})]).messages.get('$a').target,'2-49');
console.log('Rookery compatibility, identity, consent boundaries, expiry and redactions verified.');
