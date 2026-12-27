import './rookery.css';
import { h, confirmBox, keepFocus } from '../core/dom';
import { type Bundle, type Flight, type Room, onBirds, flight, connect, disconnect, relayEnabled, birdError } from '../guild/rookery';
import { HEART, isEvent, isId, askText, clean, type Letter } from '../guild/rookery-frames';
import { RELAY_BASE } from '../guild/relay';
import { wallet } from '../wallet/wallet';
import { glyph } from '../ui/glyphs';
import { portrait } from '../ui/portrait';
import { icon } from '../ui/frame';
import { covenHall } from './coven';
import { answered, answers, control, draft, eyebrow, link, note, prose, type Conversation } from './rookery-actions';
import type { Ctx, Screen } from './types';

const owl = 'M4 9 2 2l6 3q4-2 8 0l6-3-2 7M5 12Q4 18 12 22q8-4 7-10M10 10a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0m11 0a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0M6.5 10v.4m11-.4v.4M10 11l2 3 2-3-2-2zM9.5 16l2.5 1.5 2.5-1.5';
const field = (label: string) => h('div', { class: 'rook-status', role: 'status' }, label);
const excerpt = (msg: Letter, limit: number) => prose(msg.body.slice(0, limit)) + (msg.body.length > limit ? '…' : '');
const quote = (msg: Letter) => h('blockquote', null, h('b', null, prose(msg.name)), ' · ', excerpt(msg, 140));

export function rookery(ctx: Ctx): Screen {
  const { el, content, dispose } = covenHall(ctx);
  content.classList.add('rookery');
  const param = ctx.param || '';
  const address = isId(param, 1) || isId(param, 2) ? param : '';
  const focus = param.startsWith('event-') && isEvent(param.slice(6)) ? param.slice(6) : '';
  const intent = param === 'beacon' || /^(rally|scout)-2-[1-9]\d{0,19}$/.test(param) ? param : '';
  const headline = address.startsWith('2-') ? 'Isle Whispers' : address ? 'Direct letters' : 'The Rookery';
  const banner = h('div', { class: 'rook-banner' });
  const pane = h('div', { class: 'rook-pane' });
  content.append(banner, pane);
  let generation = 0, dead = false, active: Flight | null = null, timer = 0;
  let connecting = false;
  let identity = '';
  const valid = (turn: number) => !dead && generation === turn;

  function landing(error = '') {
    window.clearInterval(timer);
    generation++;
    active = null;
    const ready = wallet.unlocked && !!wallet.active?.playerId;
    const welcome = h('div', { class: 'rook-welcome' },
      h('div', { class: 'rook-crest' }, icon(owl, 57)),
      h('div', null, eyebrow('Letters by moonlight'), h('h1', null, headline),
        h('p', null, relayEnabled ? 'The owls know every isle. Give them a name and they’ll find the window.' : 'When the owls are roosting, Ysolde keeps watch over the sky.')));
    banner.replaceChildren(welcome);
    const info = h('section', { class: 'rook-intro' }, portrait('ysolde', 64));
    const intro = h('div', null);
    info.append(intro);
    if (!relayEnabled) {
      intro.append(h('h2', null, 'The owls are resting'), note('This edition has no sign-in relay. Letters and beacons are unavailable here. You can still check your coven’s lanterns.'), link('/coven', 'Lantern Watch', 'mana', 'gold'));
    } else if (!ready) {
      intro.append(h('h2', null, 'An owl needs your seal'), note('Open your soulstone and swear to a coven to read or send letters.'), control('Open the Oath', () => ctx.oath(), 'gold'));
    } else {
      const message = field(error);
      const login = control('Connect the owls', async () => {
        const turn = generation;
        login.disabled = connecting = true;
        message.textContent = 'Checking your seal…';
        try {
          const s = await connect();
          connecting = false;
          if (valid(turn)) await visit(s);
        } catch (e) {
          connecting = false;
          if (valid(turn)) { message.textContent = birdError(e); login.disabled = false; }
        }
      }, 'gold rook-connect');
      const origin = new URL(RELAY_BASE || '/', location.origin).host;
      intro.append(h('h2', null, 'Send your seal'),
        h('p', { class: 'rook-note' }, 'Connecting authorizes full chat access through ', h('strong', { 'data-raw': '' }, origin),
          '. This relay sees your login signature and session token. Only connect if you trust it.'),
        note('Letters stay on the servers without end-to-end encryption. Keep secrets and soul-words out of your letters.'), login, message);
    }
    const paths = h('nav', { class: 'rook-paths', 'aria-label': 'Find the owls' });
    for (const [route, rune, title, text] of [
      ['/atlas', 'atlas', relayEnabled ? 'Isle Whispers' : 'Sky Atlas', relayEnabled ? 'Open an isle to leave a public note.' : 'Explore isles and meet their wardens.'],
      ['/coven', 'mana', relayEnabled ? 'Distress beacon' : 'Lantern Watch', 'Find out who needs mana.'],
      ['/muster', 'skirmish', 'Muster Bell', 'Watch for raids on your coven’s isles.'],
    ]) paths.append(h('a', { href: route }, glyph(rune, 29), h('div', null, h('b', null, title), h('span', null, text)), '›'));
    pane.replaceChildren(h('div', { class: 'rook-grid' }, info, paths));
  }

  async function visit(s: Flight) {
    window.clearInterval(timer);
    const turn = ++generation;
    active = s;
    const status = field('Following the flight of the owls…');
    const roost = h('div', { class: 'rook-side' });
    const roomPane = h('section', { class: 'rook-room' }, status);
    // Automatic retelling changes ordinary words and numbers in player
    // names and letters. Keep this conversation literal and text-only.
    banner.replaceChildren(h('header', { class: 'rook-head', 'data-raw': '' }, icon(owl, 45), h('div', null,
      eyebrow(prose(s.host.name) + ' · ' + s.player), h('h1', null, headline)), control('Disconnect', disconnect, 'ghost rook-disconnect')));
    pane.replaceChildren(h('div', { class: 'rook-grid reading', 'data-raw': '' }, roomPane, roost));
    const roads = h('nav', { class: 'rook-paths', 'aria-label': 'Rookery' },
      param && link('/rookery', 'Coven letters', 'skies'), link('/rookery/beacon', 'Distress beacon', 'mana'),
      link('/muster', 'Muster Bell', 'skirmish'), link('/atlas', 'Find an isle', 'atlas'));
    roost.append(roads);
    try {
      if (param && !address && !intent && !focus) {
        status.textContent = 'This letter has no known address.';
        return;
      }
      const contacts = await s.inbox().catch(error => {
        if (isId(address, 1)) throw error;
        roost.append(note('Your direct letters are unavailable. Reopen this page to check again.'));
        return [];
      });
      if (!valid(turn)) return;
      const inbox = h('section', { class: 'rook-contacts' }, eyebrow('Direct letters'),
        ...contacts.map(p => link('/rookery/' + p.id, prose(p.name) + ' · ' + p.id, 'oath')),
        note('Choose a warden in the Atlas or a name in a conversation to write a letter.'));
      if (s.blocked.size) {
        const notice=field('');
        inbox.append(h('div',{class:'rook-blocks'},eyebrow('Blocked here'),
          ...[...s.blocked].map(id=>control('Unblock '+id,()=>{
            try { s.setBlock(id,false); void visit(s); }
            catch(error){notice.textContent=birdError(error);}
          },'ghost rook-unblock')),notice));
      }
      roost.append(inbox);
      const dest = await s.destination(address);
      const roomId = await s.find(dest);
      if (!valid(turn)) return;
      const direct = dest.kind === 'direct', isle = dest.kind === 'isle';
      if (isle) roads.prepend(link('/rookery/scout-' + dest.id, 'Share with hall', 'starfall'));
      const enter = async () => {
        try {
          join.disabled = true;
          status.textContent = 'Fetching letters…';
          const room = roomId && s.entered.has(roomId) ? { ...dest, room: roomId } : await s.open(dest, roomId);
          if (!valid(turn)) return;
          const bundle = await s.read(room, focus);
          if (valid(turn)) showRoom(s, room, bundle, roomPane, () => valid(turn) && flight() === s);
        } catch (e) {
          if (!valid(turn)) return;
          status.textContent = birdError(e);
          join.disabled = false;
        }
      };
      const join = control(direct ? roomId ? 'Open letters' : 'Invite warden' : isle ? roomId ? 'Join whispers' : 'Open isle room' : 'Join the hall', enter, 'gold rook-join');
      const audience = direct ? (roomId ? 'Opening accepts any pending invitation. ' : 'This sends an invitation. ') + 'Only the two of you are invited. Servers can read these letters and other people may be invited later.'
        : isle ? 'Anyone can read these whispers. Joining reveals your name.' + (!roomId ? ' Opening this room signs a creation request with your seal.' : '')
          : 'Joining reveals your name to the room. Check its audience before writing. Servers can read your letters.';
      status.textContent = '';
      roomPane.replaceChildren(h('div', { class: 'rook-entry' }, portrait(direct ? 'soulstone' : isle ? 17 : 16, 68),
        eyebrow(direct ? 'Direct letter' : isle ? 'Public room' : 'Coven hall'), h('h2', null, prose(dest.title) + ' · ' + dest.id),
        !roomId && dest.kind === 'coven' ? note('No shared room is listed for this coven.') : [note(audience), join], status));
      if (roomId && s.entered.has(roomId)) await enter();
    } catch (e) {
      if (!valid(turn)) return;
      status.textContent = birdError(e);
      roomPane.append(control('Try again', () => void visit(s)));
    }
  }

  function showRoom(session: Flight, room: Room, initial: Bundle, host: HTMLElement, live: () => boolean) {
    let bundle = initial, busy = false, loading = false, reply: Letter | undefined, seen = '', revision = 0;
    const status = field('');
    const audience = h('p', { class: 'rook-audience' });
    const timeline = h('div', { class: 'rook-scroll', role: 'region', 'aria-label': 'Recent letters', tabIndex: 0 });
    const top = h('div', { class: 'rook-pins' });
    const selection = h('div', { class: 'rook-selection' });
    const outbox = h('textarea', { rows: 2, maxLength: 1600, placeholder: 'Write a letter…', 'aria-label': 'Letter' });
    const send = control('Send', () => submit(async () => {
      const letter = clean(outbox.value, 1600);
      if (!letter) return;
      await session.post(room, bundle, letter, {}, reply);
      outbox.value = ''; reply = undefined; selection.replaceChildren();
    }), 'gold rook-send');
    function enabled() { send.disabled = busy || !clean(outbox.value); outbox.readOnly = busy; }
    outbox.oninput = enabled;
    outbox.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) send.click(); };
    enabled();
    const c: Conversation = { session, room, latest: () => bundle, submit, live };
    const extra = h('div', {});
    const reload = control('Refresh', () => void refresh(), 'ghost rook-refresh');
    host.replaceChildren(h('header', { class: 'rook-roomhead' }, h('div', null,
      h('h2', null, prose(room.title), ' · ', room.id), audience), reload),
      top, timeline, extra, selection, status, h('div', { class: 'rook-post' }, outbox, send));
    if (intent) void draft(c, intent).then(d => { if (live()) extra.append(d); }).catch(e => {
      if (live()) extra.append(h('div', { class: 'rook-draft' }, note(birdError(e)), link(intent === 'beacon' ? '/coven' : '/muster', 'Review')));
    });

    async function submit(task: () => Promise<unknown>) {
      if (busy || !live()) return;
      busy = true; revision++; enabled();
      status.textContent = 'Checking the seals…';
      try {
        await task();
        if (live()) await refresh(true);
      } catch (e) {
        if (live()) status.textContent = birdError(e);
      } finally {
        busy = false; enabled();
      }
    }
    async function refresh(after = false) {
      if (!after && (busy || loading) || !live()) return;
      const n = ++revision;
      loading = true; reload.disabled = true;
      try {
        const next = await session.read(room, focus);
        if (!live() || n !== revision) return;
        if (bundle.privateRoom !== next.privateRoom || bundle.signalAudience !== next.signalAudience) {
          window.clearInterval(timer);
          host.replaceChildren(note('The audience changed. Reopen this room before writing.'), control('Review room', () => void visit(session)));
          return;
        }
        bundle = next;
        status.textContent = '';
        paint(after);
      } catch (e) { if (live() && n === revision) status.textContent = 'Letters may be out of date. ' + birdError(e); }
      finally { loading = false; reload.disabled = false; }
    }
    function jump(id: string) {
      const target = Array.from(timeline.children).find(e => (e as HTMLElement).dataset.post === id) as HTMLElement | undefined;
      if (!target) { status.textContent = 'This letter is unavailable or was removed.'; return; }
      timeline.scrollTop += target.getBoundingClientRect().top - timeline.getBoundingClientRect().top;
      target.classList.add('lit');
    }
    function view(m: Letter) {
      const own = m.from === session.uid;
      const who = prose(m.name) + (m.author ? ' · ' + m.author : '');
      const author = m.author && !own ? h('a', { href: '/rookery/' + m.author, title: 'Write a direct letter' }, who) : h('b', null, who);
      const time = new Date(m.at);
      const actions = h('div', { class: 'rook-actions' });
      const hearts = m.reactions.get(HEART);
      const heart = control('♥' + (hearts?.size ? ' ' + hearts.size : ''), () => submit(() => session.react(room, bundle, m, HEART)), 'rook-heart');
      heart.setAttribute('aria-label', 'Heart'); heart.setAttribute('aria-pressed', String(!!hearts?.has(session.player)));
      actions.append(heart, control('Reply', () => {
        reply = m;
        selection.replaceChildren(quote(m), control('Cancel', () => { reply = undefined; selection.replaceChildren(); }, 'ghost'));
        outbox.focus();
      }));
      const pinned = bundle.pins.includes(m.id);
      if (bundle.canPin) actions.append(control(pinned ? 'Unpin' : 'Pin', () => submit(() => session.pin(room, bundle, m))));
      if (own) actions.append(control('Remove', () => submit(async () => {
        if (await confirmBox('Remove your letter?', [who, excerpt(m, 180), 'This asks the room to erase it. Copies may still exist.'], 'Remove', 'enemy', { literal: true }) && live()) await session.redact(room, m.id);
      })));
      else actions.append(control('Mute', () => { session.muted.add(m.from); paint(); }),
        control('Report', () => submit(async () => {
          if (await confirmBox('Report this letter?', [who, excerpt(m, 180), 'Flag this letter as abusive or unwanted for your server’s moderators.'], 'Report', 'enemy', { literal: true }) && live()) await session.report(room, m);
        })));
      if (!own && m.author) actions.append(control('Block', async ()=>{
        if (busy || !live() || !await confirmBox('Block this warden?', [who,
          'Hide their letters, calls and direct invitations for this warden on this browser. They can still read a shared room.',
          'You can undo this under Direct letters.'], 'Block here', 'enemy', {literal:true,safeFirst:true}) || !live()) return;
        try { session.setBlock(m.author,true); void visit(session); }
        catch(error){status.textContent=birdError(error);}
      },'rook-block'));
      const replyTo = m.reply ? bundle.messages.get(m.reply) : null;
      const b = m.beacon;
      const call = m.rally;
      const activeBeacon = b && bundle.beacons.some(x => x.eventId === b.eventId);
      return h('article', { class: 'rook-letter' + (own ? ' own' : '') + (call || b ? ' signal' : ''), 'data-post': m.id },
        h('div', { class: 'rook-by' }, pinned && glyph('starfall', 17, 'Pinned'), author, h('time', { dateTime: time.toISOString(), title: time.toLocaleString() }, time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
        replyTo && !session.muted.has(replyTo.from) && quote(replyTo),
        b && eyebrow(activeBeacon ? 'Distress beacon' : 'Past beacon'),
        call && eyebrow('Muster Bell · ' + call.planet),
        h('p', { dir: 'auto', 'data-raw': '' }, b ? 'Asks for ' + askText(b.need_mw) + ' mana at shrine ' + b.station + '.' :
          call ? prose(call.note) || 'Raid reported. Check the skies before riding.' : prose(m.body)),
        b && activeBeacon && h('div', { class: 'rook-actions' }, link('/coven/' + b.player, 'Check lantern', 'mana'),
          !!b.short_mw && control('Check for relief', () => submit(() => answered(c, b)))),
        call && answers(c, m, call), m.target && link('/rookery/' + m.target, 'Open isle whispers', 'atlas'), actions);
    }
    function paint(force = false) {
      const digest = JSON.stringify([[...bundle.messages], bundle.pins, bundle.beacons, bundle.canPin, [...session.muted]], (_, v) => v instanceof Map ? [...v] : v);
      if (seen === digest && !force) return;
      const first = !seen;
      seen = digest;
      const stick = first || timeline.scrollHeight - timeline.clientHeight - timeline.scrollTop < 65;
      const previous = timeline.scrollTop;
      const messages = [...bundle.messages.values()].filter(m => !session.muted.has(m.from));
      audience.textContent = (room.peer ? 'Two wardens' : room.kind === 'isle' || !bundle.privateRoom ? 'Public room' : 'Invite only') + ' · No end-to-end encryption';
      const pins = bundle.pins.slice(-5).map((id, i) => {
        const m = bundle.messages.get(id);
        const label = m && !session.muted.has(m.from) ? prose(m.name) + ' · ' + excerpt(m, 38) : 'Pin ' + (i + 1);
        return control('★ ' + label, () => {
          if (bundle.messages.has(id)) jump(id);
          else if (room.kind === 'coven') ctx.go('/rookery/event-' + id);
          else status.textContent = 'This pin is outside the recent letters.';
        });
      });
      if (session.muted.size) pins.push(control('Unmute all', () => { session.muted.clear(); paint(); }));
      keepFocus(top, () => top.replaceChildren(...pins));
      keepFocus(timeline, () => timeline.replaceChildren(...(messages.length ? messages.map(view) : [
        h('div', { class: 'rook-empty' }, glyph('skies', 38), h('h3', null, 'A quiet roost'), note('No recent letters to show.'))])));
      timeline.scrollTop = stick ? timeline.scrollHeight : previous;
      if (first && focus) jump(focus);
    }
    paint();
    timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 12000);
  }

  function start() {
    const key = [wallet.unlocked, wallet.active?.address, wallet.active?.playerId].join('/');
    if (key === identity) return;
    identity = key;
    const s = flight();
    if (s) void visit(s); else landing();
  }
  const stop = wallet.onChange(start);
  const stopBirds = onBirds(() => { if (active && !flight()) landing('Your chat session has ended.'); });
  start();
  // iOS can resize and pan the visual viewport independently of the page.
  // Keep the field and its send button above both the keyboard and raid alert.
  const viewport = window.visualViewport;
  let frame = 0;
  function reveal() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const target = document.activeElement;
      if (!(target instanceof HTMLTextAreaElement) || !content.contains(target) || viewport && Math.abs(viewport.scale - 1) > .01) return;
      const bottom = viewport ? viewport.height + viewport.offsetTop : innerHeight;
      const banner = document.querySelector<HTMLElement>('.raid-alert:not([hidden])');
      const limit = Math.min(bottom, banner?.getBoundingClientRect().top ?? bottom);
      const box = target.getBoundingClientRect();
      if (box.bottom > limit - 12 || box.top < (viewport?.offsetTop ?? 0) + 8)
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
  content.addEventListener('focusin', reveal);
  viewport?.addEventListener('resize', reveal);
  return { el, leave() {
    dead = true;
    if (connecting) disconnect();
    cancelAnimationFrame(frame); viewport?.removeEventListener('resize', reveal);
    window.clearInterval(timer); stop(); stopBirds(); dispose();
  } };
}
