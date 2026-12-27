import './watch.css';
import { h, confirmBox, keepFocus } from '../core/dom';
import { mark } from '../core/nav';
import { lcd } from '../chain/lcd';
import { guilds, DEFAULT_GUILD } from '../guild/directory';
import { onBirds, openBeacons, relayEnabled } from '../guild/rookery';
import { wallet } from '../wallet/wallet';
import { speak, covenName } from '../lore';
import { portrait } from '../ui/portrait';
import { glyph } from '../ui/glyphs';
import { covenHall } from './coven';
import { musterRaid } from '../game/muster';
import type { Ctx, Screen } from './types';
import {
  blocked, manaNeeded, manaText as mana, memberCount, nearby, parseMana, playerId, projectShare, readOffer, readRoster, readWatcher, sealAid,
  type Offer, type Plan, type Rite, type Watcher, type WatchName,
} from '../game/watch';

const muted = (text: string) => h('p', { class: 'lw-note' }, text);
const hint = (text: string) => h('span', { class: 'lw-kicker' }, text);
const action = (text: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, text);
const value = (n: bigint | null) => n === null ? '—' : mana(n);
const sigil = (id: string) => '#' + id.slice(2);
const stat = (label: string, n: string, cls = '') => h('div', { class: 'lw-stat ' + cls }, h('dt', null, label), h('dd', null, n));
const status = (w: Watcher) => w.short === null ? 'Uncertain' : w.short ? mana(w.short) + ' short' : 'Burning bright';
const tint = (w: Watcher) => w.short === null ? 'mist' : w.short ? 'low' : 'lit';
const names: Record<Rite, string> = { reserve: 'Reserve mana', connect: 'Bind leyline', increase: 'Strengthen leyline', release: 'Release mana' };

function terms(plan: Plan, target: Watcher, offer: Offer) {
  const { rite, amount, threadId } = plan;
  const n = mana(amount), d = offer.donor;
  const line = offer.threads.find(t => t.id === threadId);
  const details = ['Your hold · ' + d.name + ' · ' + sigil(d.id)];
  if (rite === 'release') return [...details, 'Dissolve your unbound leyline ' + sigil(line!.id) + ' and return ' + n + ' mana to your hold. This line has no shrine.'];
  const shrine = target.shrine!;
  if (rite === 'reserve') details.push('First of two rites. This creates a new, unbound leyline and immediately adds ' + n + ' mana to your ongoing draw. The shrine receives nothing yet. Return here to bind or release this line separately.');
  if (rite === 'increase') details.push('Increase the ongoing draw of leyline ' + sigil(line!.id) + ' from ' + mana(line!.power) + ' to ' + mana(line!.power + amount) + ' mana.');
  if (rite === 'connect') details.push('Bind your unbound leyline ' + sigil(line!.id) + ' to this shrine. It already draws ' + n + ' mana. Your draw stays the same.');
  if (rite !== 'reserve') details.push('The draw continues until the leyline ends. Lantern Watch can only release unbound lines.');
  if (rite !== 'connect') details.push('Your safe reserve falls from ' + mana(offer.spare) + ' to ' + mana(offer.spare - amount) + ' mana before any change in your share.');
  details.push('Shrine ' + sigil(shrine.id) + ' · ' + target.name + ' · ' + sigil(target.id) + '. Once bound, each of ' + shrine.connections + ' connected holds would receive ' + mana(projectShare(shrine, amount)!) + ' mana, up from ' + mana(shrine.share) + '.');
  return details;
}

/** A forecast is open to everyone. The source and any available lines load
 * only when their owner asks. No plan silently chains a second rite. */
function forecast(w: Watcher, self: string, ctx: Ctx, valid: () => boolean, refresh: (receipt: string) => void, reopen: boolean) {
  const root = h('div', { class: 'lw-forecast' });
  const s = w.shrine;
  if (s) root.append(h('div', { class: 'lw-shrine' }, portrait(21, 48),
    h('div', null, hint('Shared shrine · ' + sigil(s.id)), h('h3', null, s.name || 'Ley shrine')),
    h('div', { class: 'lw-count' }, glyph('home', 18), s.connections.toLocaleString('en-US') + (s.connections === 1n ? ' hold' : ' holds'))));
  const ready = s && !s.closing && s.connections > 0n && projectShare(s, 0n) === s.share && w.own !== null;
  const need = w.own !== null && w.draw > w.own ? w.draw - w.own : 0n;
  const goal = ready ? manaNeeded(s, need) : null;
  const field = h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: 21, class: 'lw-amount', 'aria-label': 'Mana to add', placeholder: '0' });
  field.value = goal ? mana(goal, false) : '';
  const controls = h('div', { class: 'lw-input' }, h('label', null, 'Add mana', field));
  if (goal) controls.append(action('Cover gap', () => { field.value = mana(goal, false); update(); }));
  const summary = h('div', { class: 'lw-projection', 'aria-live': 'polite' });
  const chamber = h('div', { class: 'lw-source' });
  if (ready) {
    const split = h('details', { class: 'lw-proof' }, h('summary', null, 'How the shrine divides mana'),
      muted('Of ' + mana(s.capacity) + ' incoming mana, ' + mana(s.capacity * 9n / 10n) + ' remains after a tenth is lost. The shrine draws ' + mana(s.load) + ' and divides the rest among ' + s.connections + ' holds. ' + (s.cap ? 'Each share is capped at ' + mana(s.cap) + '.' : 'There is no cap.')));
    root.append(split, controls, summary);
  } else {
    root.append(muted(!w.shrineId ? 'No shrine feeds this hold. A tithe at a wellspring can raise its own mana.' :
      s?.closing ? 'This shrine is closing. It gives no mana.' : 'The shrine split or the hold’s supply is unconfirmed. Refresh for a new reading.'));
  }
  // An unbound line can still be released if the shrine closed in the meantime.
  if (ready || (self && wallet.unlocked)) root.append(chamber);
  field.addEventListener('input', update);
  let offer: Offer | undefined, busy = false;
  const note = h('p', { class: 'lw-note', role: 'status' });
  const choices = h('div', { class: 'lw-actions' });
  const review = async (plan: Plan) => {
    if (busy || !offer || !valid() || blocked(w, offer, plan)) return;
    busy = true;
    const label = names[plan.rite];
    try {
      const yes = await confirmBox(label + '?', terms(plan, w, offer), label, 'player', { safeFirst: true, literal: true });
      if (!yes || !valid()) return;
      choices.inert = controls.inert = true;
      note.textContent = 'Checking both holds and the leyline again…';
      const job = await sealAid(plan, offer, w, label + ' · ' + mana(plan.amount) + ' mana', valid);
      if (!valid()) return;
      const result = plan.rite === 'reserve' ? 'Mana reserved. Bind or release the new line below.' :
        plan.rite === 'release' ? 'The line is gone. Its mana returns to your hold.' : 'The shrine has received your aid.';
      refresh(result + ' · ' + mana(plan.amount) + ' mana' + (job.height ? ' · Block ' + job.height : ''));
    } catch (e) {
      if (valid()) {
        note.textContent = speak(e instanceof Error ? e.message : 'The rite could not be confirmed. Read the watch again.');
        choices.inert = controls.inert = false;
      }
    } finally { busy = false; }
  };

  function update() {
    const amount = field.value.trim() === '' ? 0n : parseMana(field.value);
    const after = !ready || amount === null ? null : projectShare(s!, amount);
    const gap = after !== null && need > after ? need - after : 0n;
    field.setAttribute('aria-invalid', String(after === null));
    if (after === null) summary.replaceChildren(muted('Use a positive amount with up to three decimal places.'));
    else {
      const next = projectShare(s!, amount!, 1n);
      summary.replaceChildren(h('dl', { class: 'lw-pairs' },
        stat('Share per hold', after === s!.share ? mana(after) : mana(s!.share) + ' → ' + mana(after), after > s!.share ? 'lit' : ''),
        stat('If one more joins', value(next))));
      if (gap || w.short) summary.append(muted(goal === null ? 'The shrine cannot cover this whole gap. A personal tithe may help.' :
        gap ? mana(gap) + ' mana would still be missing.' :
        w.id === self ? 'Another warden could cover your gap. A new leyline of your own would raise your draw.' : 'This would cover the hold’s gap.'));
    }
    if (!offer) return;
    const source = offer;
    keepFocus(choices, () => {
      choices.replaceChildren();
      const linked = source.threads.filter(t => t.destination);
      const loose = source.threads.filter(t => !t.destination);
      for (const t of loose) {
        const connect: Plan = { rite: 'connect', threadId: t.id, amount: t.power };
        const release: Plan = { ...connect, rite: 'release' };
        const refusal = blocked(w, source, connect);
        const bind = action('Bind leyline', () => void review(connect), 'gold lw-bind');
        bind.disabled = !!refusal;
        const unbind = action('Release mana', () => void review(release), 'lw-release');
        unbind.disabled = !!blocked(w, source, release);
        choices.append(h('div', { class: 'lw-loose' }, hint('Unbound · ' + sigil(t.id)),
          muted(mana(t.power) + ' mana already drawn. ' + (refusal || 'Binding raises each share to ' + mana(projectShare(s!, t.power)!) + '.')),
          h('div', { class: 'lw-flex' }, bind, unbind)));
      }
      if (!ready) {
        if (!loose.length) choices.append(muted('You have no unbound leylines to release.'));
        return;
      }
      if (loose.length && !linked.length) return;
      for (const t of linked.length ? linked : [undefined]) {
        const plan: Plan = { rite: t ? 'increase' : 'reserve', amount: amount ?? 0n, threadId: t?.id };
        const refusal = blocked(w, source, plan);
        const button = action(names[plan.rite], () => void review(plan), 'gold lw-pledge');
        button.disabled = !!refusal;
        choices.append(muted((t ? 'Line ' + sigil(t.id) + ' draws ' + mana(t.power) + '. ' : '') + (refusal || (t
          ? 'Your ongoing draw rises by ' + mana(plan.amount) + ' mana.'
          : 'Two rites. Reserve ' + mana(plan.amount) + ' mana now, then bind it separately. The draw begins immediately.'))), button);
      }
    });
  }
  function start() {
    const open = action(ready ? 'Check my leylines' : 'Check unbound leylines', () => void inspect(), 'lw-check');
    if (!wallet.unlocked || !wallet.active?.playerId) chamber.replaceChildren(action(wallet.active && !wallet.unlocked ? 'Unlock to offer aid' : 'Take the Oath', () => ctx.oath(), 'gold'));
    else if (!self) chamber.replaceChildren(muted('Aid is open to wardens of this coven.'));
    else chamber.replaceChildren(open);
  }
  async function inspect() {
    chamber.replaceChildren(muted('Reading your spare mana and leylines…'));
    try {
      offer = await readOffer(w, AbortSignal.timeout(18000));
      if (!valid()) return;
      const d = offer.donor;
      chamber.replaceChildren(h('div', { class: 'lw-flex' }, hint('Your hold · ' + sigil(d.id)),
        d.short === null ? muted('Supply uncertain') : h('strong', null, mana(offer.spare) + ' safe to spare')),
      choices, note);
      update();
    } catch {
      start();
      chamber.prepend(muted('Aid needs a verified oath in this coven and a full reading of your leylines.'));
    }
  }
  update();
  start();
  if (reopen) void inspect();
  return root;
}

function balance(w: Watcher) {
  const total = w.own !== null && w.share !== null ? w.own + w.share : null;
  const pct = total === null || !w.draw ? 0 : Math.min(100, Number(w.draw * 1000n / (total || 1n)) / 10);
  return h('div', { class: 'lw-balance ' + tint(w) },
    h('div', { class: 'lw-flex' }, h('span', null, glyph('mana'), ' Mana draw'), h('strong', null, mana(w.draw) + ' / ' + value(total))),
    h('div', { class: 'lw-bar', 'aria-hidden': 'true' }, h('div', { style: { width: pct + '%' } })),
    h('dl', { class: 'lw-pairs' }, stat('Own mana', value(w.own)), stat('Shrine share', value(w.share)),
      stat(w.short ? 'Missing' : 'Remaining', total === null ? '—' : mana(w.short || total - w.draw), tint(w))));
}

export function watch(ctx: Ctx): Screen {
  const { el, content, dispose } = covenHall(ctx);
  content.classList.add('lw');
  let dead = false, version = 0, focus = 0, rows = 0, selected = '', guild = '', self = '', owner = '';
  let roster: WatchName[] | null = null, page = 0, delay = 0, destination = ctx.param || '';
  let abort = new AbortController();
  const size = 6;
  const covens = h('select', { 'aria-label': 'Coven', onchange: () => ctx.go('/coven/' + covens.value) });
  const refresh = action('Refresh', () => void start(selected || guild), 'lw-refresh');
  const ledger = h('div', { class: 'lw-list' });
  const details = h('section', { class: 'lw-card lw-details', tabindex: -1, 'aria-label': 'Selected hold' });
  const count = h('span', { class: 'lw-total' });
  const notice = h('div', { role: 'status', class: 'lw-notice' });
  const beacons = h('div', { class: 'lw-beacons' });
  const roll = h('div', { class: 'lw-roll' });
  const search = h('input', { type: 'search', 'aria-label': 'Search the roster', placeholder: 'Name or warden sigil', maxLength: 100 });
  const sample = action('Return to watch', () => { roster = null; page = 0; search.value = ''; rollButtons(); void fill(); });
  const full = action('Search full roster', () => void expand(), 'lw-expand');
  const prev = action('Previous', () => { page--; void fill(); });
  const next = action('Next', () => { page++; void fill(); });
  const position = h('span');
  const pager = h('div', { class: 'lw-pager' }, prev, position, next);
  const left = h('section', { class: 'lw-card lw-roster', tabindex: -1 },
    h('div', { class: 'lw-flex' }, h('h2', null, 'Coven roll'), count), roll, ledger, pager);
  const jump = action('Choose hold ↓', () => { left.focus({ preventScroll: true }); left.scrollIntoView({ block: 'start' }); }, 'lw-jump');
  content.append(h('header', { class: 'lw-title' },
    h('div', { class: 'lw-medallion' }, portrait(16, 84)),
    h('div', { class: 'lw-intro' }, h('h1', null, 'Lantern Watch'), h('p', null, 'When one flame gutters, lend the shrine a little light.')),
    h('div', { class: 'lw-tools' }, covens, refresh, jump)), notice, beacons,
    h('div', { class: 'lw-grid' }, left, details));
  search.oninput = () => {
    rows++;
    clearTimeout(delay);
    page = 0;
    delay = window.setTimeout(() => void fill(), 240);
  };

  function rollButtons() {
    full.disabled = false;
    full.textContent = 'Search full roster';
    roll.replaceChildren(...(roster ? [search, sample] : [muted('A handful of holds from the Atlas and the watch.'), full]));
    pager.hidden = !roster;
  }
  async function expand() {
    const stamp = version;
    full.disabled = true;
    full.textContent = 'Gathering names…';
    const signal = abort.signal;
    const request = new AbortController();
    const stop = () => request.abort();
    signal.addEventListener('abort', stop, { once: true });
    const timeout = window.setTimeout(stop, 45_000);
    try {
      const names = await readRoster(guild, request.signal);
      if (dead || version !== stamp) return;
      roster = names;
      count.textContent = names.length.toLocaleString('en-US') + ' wardens';
      page = 0;
      rollButtons();
      search.focus({ preventScroll: true });
      void fill();
    } catch {
      if (!signal.aborted) notice.textContent = 'The roster did not arrive. You can still read the watch.';
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
      if (stamp === version) {
        full.textContent = 'Search full roster';
        full.disabled = false;
      }
    }
  }

  function beaconsNow() {
    const calls = openBeacons();
    beacons.replaceChildren();
    if (!self || !calls.length) return;
    beacons.append(hint('Beacons in the Rookery'), ...calls.slice(0, 4).map(b =>
      h('a', { class: 'btn', href: '/coven/' + b.player }, glyph('raid', 16), 'Warden ' + sigil(b.player))));
  }

  async function fill() {
    const current = ++rows;
    const request = selected;
    ledger.setAttribute('aria-busy', 'true');
    const query = search.value.trim().toLowerCase();
    const names = roster?.filter(w => !query || w.id.includes(query) || sigil(w.id) === query || w.name.toLowerCase().includes(query));
    const ids = names ? names.slice(page * size, page * size + size).map(w => w.id)
      : await nearby(guild, [request, self, ...openBeacons().slice(0, 2).map(b => b.player), owner]);
    if (dead || current !== rows) return;
    if (names) {
      prev.disabled = page === 0;
      next.disabled = (page + 1) * size >= names.length;
      pager.hidden = names.length <= size;
      position.textContent = (page + 1) + ' / ' + Math.ceil(names.length / size).toLocaleString('en-US');
    }
    const pool = new Map();
    const observations = await Promise.all(ids.map(async id => {
      const w = await readWatcher(id, pool).catch(() => null);
      return w && w.guildId === guild ? w : null;
    }));
    if (dead || current !== rows) return;
    const list = observations.filter((w): w is Watcher => !!w);
    if (!roster) list.sort((a, b) => Number(!!b.short) - Number(!!a.short));
    if (!selected && list.length) {
      const initial = list.find(w => w.id === self) ?? list[0];
      view(initial);
    }
    const buttons = list.map(w => h('button', {
      class: 'lw-row ' + tint(w), type: 'button', 'data-warden': w.id, 'aria-pressed': String(w.id === selected),
      onclick: () => { destination = w.id; mark('/coven/' + w.id); void select(w.id); },
    },
    h('span', { class: 'lw-fire', 'aria-hidden': 'true' }, glyph('raid', 20)),
    h('span', { class: 'lw-name' }, h('strong', null, w.name), h('small', null, sigil(w.id) + (w.id === self ? ' · You' : w.id === owner ? ' · Keeper' : ''))),
    h('span', { class: 'lw-state' }, w.short === 0n ? 'Steady' : status(w))));
    keepFocus(ledger, () => ledger.replaceChildren(...buttons));
    if (list.length !== ids.length) ledger.append(muted('Some sigils could not be verified in this coven.'));
    if (!ids.length) ledger.append(muted(roster ? 'No matching wardens.' : 'No holds in this part of the Atlas. Try the full roster.'));
    if (!selected) details.replaceChildren(h('h2', null, 'Choose a hold'), muted('Read a warden’s lantern to see their mana and their shrine.'));
    ledger.removeAttribute('aria-busy');
  }

  function view(w: Watcher, reopen = false) {
    selected = w.id;
    const stamp = ++focus;
    const valid = () => !dead && stamp === focus;
    const beacon = openBeacons().find(b => b.player === w.id && b.station === w.shrineId);
    const links = h('div', { class: 'lw-links' });
    if (relayEnabled && w.id === self && w.short && w.shrine && !w.shrine.closing && !beacon) links.append(h('a', { class: 'btn', href: '/rookery/beacon' }, glyph('raid', 18), 'Light a beacon'));
    if (beacon) links.append(h('a', { class: 'btn', href: '/rookery/event-' + beacon.eventId }, 'Read beacon'));
    if (w.planetId) links.append(h('a', { href: '/hold/' + w.id }, 'Visit hold'));
    links.append(h('a', { href: '/leyweave' }, 'Leyweave'));
    if (self) {
      links.append(h('a', { href: '/oaths/' + w.id }, 'Oath Book'));
      if (w.planetId) void musterRaid(w.planetId).then(raid => {
        if (valid() && raid?.member === w.id) links.prepend(h('a', { class: 'btn nag', href: '/muster/' + raid.planet }, glyph('ward', 18), 'Raid · Muster Bell'));
      }).catch(() => {});
    }
    if (relayEnabled && w.id !== self) links.append(h('a', { href: '/rookery/' + w.id }, 'Send a letter'));
    const title = h('div', { class: 'lw-heading ' + tint(w) },
      h('div', null, hint((self === w.id ? 'Your hold' : 'Warden') + ' ' + sigil(w.id) + (w.rank ? ' · Rank ' + speak(String(w.rank)) : '')), h('h2', null, w.name)),
      h('span', { class: 'lw-badge' }, glyph('raid', 18), status(w)));
    details.dataset.light = tint(w);
    details.replaceChildren(title, balance(w),
      forecast(w, self, ctx, valid, receipt => { notice.textContent = receipt; void select(w.id, true); void fill(); }, reopen), links);
  }
  async function select(id: string, reopen = false, jumpToHold = true) {
    const stamp = ++focus;
    selected = id;
    ledger.querySelectorAll<HTMLElement>('.lw-row').forEach(row => row.setAttribute('aria-pressed', String(row.dataset.warden === id)));
    if (!reopen) notice.textContent = '';
    details.setAttribute('aria-busy', 'true');
    details.inert = true;
    const w = await readWatcher(id).catch(() => null);
    if (dead || stamp !== focus) return;
    details.removeAttribute('aria-busy');
    details.inert = false;
    if (w && w.guildId === guild) view(w, reopen);
    else details.replaceChildren(muted('This hold could not be verified in this coven.'), action('Try again', () => void select(id)));
    if (jumpToHold && !reopen && (jump.offsetWidth || details.getBoundingClientRect().top < 0)) {
      details.focus({ preventScroll: true });
      details.scrollIntoView({ block: 'start' });
    }
  }

  async function start(param = '') {
    const stamp = ++version;
    rows++; focus++; clearTimeout(delay); abort.abort(); abort = new AbortController();
    refresh.disabled = true;
    const requested = playerId(param) ? param : '';
    self = wallet.active?.playerId || '';
    roster = null; selected = ''; count.textContent = ''; search.value = ''; notice.textContent = '';
    roll.replaceChildren(); pager.hidden = true; beacons.replaceChildren();
    details.inert = false;
    details.removeAttribute('aria-busy');
    details.replaceChildren(muted('Reading shrine and hold…'));
    ledger.replaceChildren(muted('Lighting the watch…'));
    try {
      const [directory, who, me] = await Promise.all([
        guilds().catch(() => []),
        requested ? lcd.player(requested).catch(() => null) : null,
        self ? lcd.player(self).catch(() => null) : null,
      ]);
      if (dead || stamp !== version) return;
      if (requested && who?.Player?.id !== requested) throw new Error();
      const selectedGuild = requested ? who?.Player.guildId : me?.Player.guildId;
      guild = /^0-\d+$/.test(param) ? param : selectedGuild || directory.find(g => g.id === DEFAULT_GUILD)?.id || directory[0]?.id || DEFAULT_GUILD;
      if (!/^0-\d+$/.test(guild)) throw new Error();
      const entry = directory.find(g => g.id === guild);
      covens.replaceChildren(...directory.map(g => h('option', { value: g.id, selected: guild === g.id }, speak(covenName(g.id)))));
      if (!entry) covens.append(h('option', { value: guild, selected: true }, covenName(guild)));
      if (me?.Player.guildId !== guild || me.Player.id !== self) self = '';
      owner = entry?.chain?.owner || '';
      selected = requested || self;
      if (selected) void select(selected, false, false);
      rollButtons();
      beaconsNow();
      void memberCount(guild, abort.signal).then(n => {
        if (stamp === version && !dead && n !== null && !roster) count.textContent = n.toLocaleString('en-US') + ' wardens';
      }).catch(() => {});
      await fill();
    } catch {
      if (dead || stamp !== version) return;
      ledger.replaceChildren(muted('This sigil could not be read. Try the watch again.'), h('a', { class: 'btn', href: '/coven' }, 'Home coven'));
      details.replaceChildren(muted('No ledger reading is available.'));
    } finally { if (stamp === version) refresh.disabled = false; }
  }

  const off = wallet.onChange(() => void start(destination));
  const birds = onBirds(beaconsNow);
  void start(destination);
  return { el, title: 'Lantern Watch', leave() { dead = true; clearTimeout(delay); abort.abort(); birds(); off(); dispose(); } };
}
