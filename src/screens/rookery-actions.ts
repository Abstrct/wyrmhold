import { h, confirmBox } from '../core/dom';
import { glyph } from '../ui/glyphs';
import { musterRaid, sameRaid } from '../game/muster';
import { manaText, readWatcher } from '../game/watch';
import { type Flight, type Bundle, type Room, BirdError } from '../guild/rookery';
import { ANSWERS, ASK, PING, RALLY, isId, clean, rallyFrame, type BeaconNotice, type Letter, type RallyNotice } from '../guild/rookery-frames';

const problem = (text: string): never => { throw new BirdError(text); };
export const control = (label: string, onclick: () => void, style = '') => h('button', { class: 'btn ' + style, type: 'button', onclick }, label);
export const note = (text: string) => h('p', { class: 'rook-note' }, text);
export const link = (href: string, label: string, rune = '', style = '') => h('a', { href, class: 'btn ' + style }, rune && glyph(rune, 18), label);
export const eyebrow = (label: string) => h('span', { class: 'rook-eyebrow' }, label);
// Keep letters and names as written, apart from the outside world's name.
export const prose = (text: string) => text.replace(/\bstructs\b/gi, 'the realm');

export interface Conversation {
  session: Flight; room: Room; latest: () => Bundle; live: () => boolean;
  submit: (task: () => Promise<unknown>) => void;
}
const publicWarning = 'Anyone can read this hall, including rivals.';
function reviewCall(c: Conversation, title: string, lines: string[], send: string) {
  const audience = c.latest().signalAudience;
  if (!audience) return problem('Reopen the hall to confirm who can read this.');
  const open = audience === 'public';
  return confirmBox(title, [open ? publicWarning : 'Only invited wardens can enter this hall.', ...lines],
    open ? 'Send publicly' : send, 'player', { literal: true, safeFirst: open });
}

async function lantern(player: string, guild: string) {
  const w = await readWatcher(player);
  if (w.id !== player || w.guildId !== guild || !w.shrine || !isId(w.shrineId, 4) || w.shrine.closing)
    return problem('No open shrine feeds this hold. Check Lantern Watch.');
  if (w.short === null || w.short > 1_000_000_000_000_000n) return problem('Lantern Watch cannot confirm your shortage.');
  return { shortage: w.short, shrine: w.shrineId };
}
export async function answered(c: Conversation, beacon: BeaconNotice) {
  const check = async () => {
    const result = await lantern(beacon.player, c.session.host.guild);
    if (result.shortage !== 0n || result.shrine !== beacon.station || !beacon.short_mw)
      problem('The watch cannot confirm that the same shrine now covers this hold.');
  };
  await check();
  const body = 'This lantern burns bright again.';
  if (!c.live() || !await reviewCall(c, 'Lower this beacon?', [body, 'This closes the call from ' + beacon.player + ' at shrine ' + beacon.station + '.'], 'Lower beacon')) return;
  await check();
  if (c.live()) await c.session.post(c.room, c.latest(), body, {
    [ASK]: { v: 1, kind: 'done', ask: beacon.eventId, player: beacon.player },
  });
}

export function answers(c: Conversation, letter: Letter, call: RallyNotice) {
  const row = h('div', { class: 'rook-actions' });
  row.append(link('/muster/' + call.planet, 'Check raid', 'skirmish'));
  if (!c.latest().rallies.some(r => r.eventId === call.eventId)) return row;
  for (const [i, label] of ['Ride', 'Defend', 'Contribute', 'Pass'].entries()) {
    if (i === 0 && !call.asks.includes('raid') || i === 2 && !call.asks.includes('contribute')) continue;
    const key = ANSWERS[i];
    const count = letter.reactions.get(key);
    const pledged = !!count?.has(c.session.player);
    const b = control(label + (count?.size ? ' · ' + count.size : ''), () => c.submit(async () => {
      if (!pledged) {
        if (!await reviewCall(c, 'Answer the muster?', ['Your reply to the call at ' + call.planet + ' will be “' + label + '”. Your warband stays put and no work starts.'], 'Send answer')) return;
        const raid = await musterRaid(call.planet);
        if (!raid || !sameRaid(raid, call)) return problem('The raiders have moved. Check the Muster Bell.');
        const fresh = await c.session.read(c.room, call.eventId);
        const active = fresh.rallies.find(r => r.eventId === call.eventId);
        if (!active || i === 0 && active.claimedBy) return problem('This call has changed. Check the muster again.');
      }
      if (c.live()) await c.session.react(c.room, c.latest(), letter, key);
    }));
    b.setAttribute('aria-pressed', String(pledged));
    b.disabled = !pledged && (i === 0 && !!call.claimedBy || ANSWERS.some(k => letter.reactions.get(k)?.has(c.session.player)));
    row.append(b);
  }
  return row;
}

/** A link can prepare a draft only. Re-check the live situation after the
 * player reads and confirms the terms. All actions here are messages. */
export async function draft(c: Conversation, intent: string) {
  const { session: s, room, latest } = c;
  const card = h('section', { class: 'rook-draft' });
  const audience = latest().signalAudience;
  if (!audience && !intent.startsWith('scout-')) {
    card.append(eyebrow('Unconfirmed hall'), note('The owls could not verify the hall’s address and audience. Beacons and calls to arms are unavailable here.'));
    return card;
  }
  if (intent === 'beacon') {
    const { shortage, shrine } = await lantern(s.player, s.host.guild);
    if (!shortage) {
      card.append(eyebrow('Lantern Watch'), note('Your hold has enough mana. A distress beacon needs a confirmed shortage.'), link('/coven', 'Review your lantern'));
      return card;
    }
    const body = 'My lantern is dim. I need ' + manaText(shortage) + ' more mana from shrine ' + shrine + '.';
    card.append(eyebrow('Distress beacon'), h('h3', null, body), note('The watch will show the latest call for up to a day. Aid is a separate choice.'));
    if (audience === 'public') card.append(note(publicWarning + ' Your shortage and shrine will be visible.'));
    card.append(control(audience === 'public' ? 'Review public beacon' : 'Light beacon', () => c.submit(async () => {
      if (!await reviewCall(c, 'Light a beacon?', [body, 'This shares your shortage and shrine with the hall.'], 'Send to hall')) return;
      const fresh = await lantern(s.player, s.host.guild);
      if (fresh.shrine !== shrine || fresh.shortage !== shortage) return problem('The watch has changed. Prepare a fresh beacon.');
      if (c.live()) await s.post(room, latest(), body, { [ASK]: { v: 1, kind: 'ask', player: s.player, station: shrine, need_mw: Number(shortage), short_mw: Number(shortage) } });
      card.remove();
    }), 'gold rook-beacon'));
  } else if (intent.startsWith('rally-')) {
    const raid = await musterRaid(intent.slice(6));
    if (!raid) return problem('There is no confirmed raid here. Check the Muster Bell.');
    const rank = Number(latest().member.guildRank);
    if (!(rank > 0 && rank <= latest().maxRank)) return problem('Your coven has reserved the bell for its captains.');
    const text = h('textarea', { rows: 2, maxLength: 280, placeholder: 'A note for your coven…', 'aria-label': 'Muster note' });
    const ride = h('input', { type: 'checkbox', disabled: !raid.home });
    const aid = h('input', { type: 'checkbox' });
    const subject = 'Raid on ' + raid.defenderName + ' · ' + raid.planet;
    card.append(eyebrow('Muster Bell'), h('h3', null, subject), note('Ask the hall to keep watch. Add calls for help if needed.'),
      h('div', { class: 'rook-actions' }, h('label', null, ride, raid.home ? 'Counter-raid' : 'No home to raid'), h('label', null, aid, 'Contribute work')),
      text);
    if (audience === 'public') card.append(note(publicWarning + ' This shares the raid, the raider’s home if known and your note.'));
    card.append(control(audience === 'public' ? 'Review public muster' : 'Ring the bell', () => c.submit(async () => {
      const asks = ['watch', ...(ride.checked && raid.home ? ['raid'] : []), ...(aid.checked ? ['contribute'] : [])];
      const line = clean(text.value, 280);
      const body = [subject, 'Keep watch' + (asks.includes('raid') ? ' · Counter-raid' : '') + (asks.includes('contribute') ? ' · Contribute work' : ''), line].filter(Boolean);
      const shared = 'Shares both wardens (' + raid.member + ', ' + raid.attacker + '), warband ' + raid.fleet +
        (raid.home ? ' and the raider’s home ' + raid.home : '') + '.';
      if (!await reviewCall(c, 'Call your coven?', [...body, shared], 'Ring the bell')) return;
      const check = await musterRaid(raid.planet);
      if (!check || !sameRaid(raid, check)) return problem('The raid changed. Check the Muster Bell again.');
      if (c.live()) await s.post(room, latest(), body.join('\n'), { [RALLY]: rallyFrame(raid, asks, line) });
      card.remove();
    }), 'gold rook-ring'));
  } else {
    const id = intent.slice(6);
    const isle = await s.destination(id);
    const body = 'Scout this isle · ' + prose(isle.title) + ' · ' + id;
    card.append(eyebrow('Scout’s mark'), h('h3', null, body), control('Share mark', () => c.submit(async () => {
      if (!await confirmBox('Share this isle?', [body, latest().privateRoom ? 'Your hall will see this mark.' : 'Anyone may read this hall.'], 'Send to hall', 'player', { literal: true })) return;
      if (c.live()) await s.post(room, latest(), body, { [PING]: { v: 1, kind: 'target', subject: { kind: 'planet', id }, refs: [], note: '' } });
      card.remove();
    }), 'gold'));
  }
  card.append(control('Dismiss', () => card.remove(), 'ghost'));
  return card;
}
