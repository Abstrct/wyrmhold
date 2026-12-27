import './eyrie.css';
import { h, holdFocus, keepFocus } from '../core/dom';
import { mark } from '../core/nav';
import { live } from '../chain/live';
import { typeOf } from '../data/catalogue';
import { empire } from '../game/empire';
import { guildsNow } from '../guild/directory';
import { clean } from '../guild/rookery-frames';
import { closed, current, makeOrder, marketBlock, markets, marks, message, placeName, places, purse, quote,
  QUOTE_MS, refusal, tradeBlock, type Eyrie, type Order, type Quote, type Seal, type Side } from '../game/eyrie';
import { beastName, bellsAsTime, COVEN_NAMES, fmtMana, homeOf, lore, REALM_COLOR, REALM_NAME, REALMS, secondsAsTime, slugOf, speak, type Realm } from '../lore';
import { pow } from '../pow/pow';
import { splitScore } from '../pow/sha';
import { proofOf, scoreOf } from '../pow/work';
import { glyph } from '../ui/glyphs';
import { portrait } from '../ui/portrait';
import { txq } from '../wallet/queue';
import { chainId } from '../wallet/tx';
import { wallet } from '../wallet/wallet';
import { covenHall } from './coven';
import type { Ctx, Screen } from './types';

const kinds = Array.from({ length: 12 }, (_, i) => i + 2);
const number = (n: bigint | number) => n.toLocaleString('en-US');
const realmOf = (id: number) => homeOf(id) as Realm;
const coin = (n: bigint) => marks(n) + (n === 1_000_000n ? ' mark' : ' marks');
const caption = (s: string) => h('span', { class: 'ey-caption' }, s);
const note = (s: string, warn = false) => h('p', { class: warn ? 'ey-warning' : 'ey-note' }, s);
const button = (label: string, run: () => void, cls = '') =>
  h('button', { type: 'button', class: 'btn ' + cls, onclick: run }, label);
const line = (name: string, value: string) => h('div', { class: 'ey-line' }, h('span', null, name), h('b', null, value));
const activeMarkets = (e: Eyrie) => !closed(e) && e.offers.some(o => o.sells || o.takes);
const serial = (id: string) => '#' + id.split('-')[1];
function marketName(e: Eyrie) {
  const entry = guildsNow()?.find(g => g.id === e.guild);
  const name = speak(clean(entry?.meta?.name || entry?.chain.name, 48)).replace(/\s+/g, ' ');
  return (name || COVEN_NAMES[e.guild] || 'Coven') + ' ' + serial(e.guild);
}

function signerBlock(player: string) {
  if (!wallet.unlocked) return 'Unseal your soulstone to trade.';
  if (!txq.signerHere) return 'Trade in the tab holding your unsealed soulstone.';
  if (txq.paused) return 'Resume your rites to trade.';
  if (txq.active.some(job => job.playerId === player && job.source === 'eyrie')) return 'Your last exchange is still before the keeper.';
  return '';
}
function ourWarden(o: Order) {
  const p = empire.commander, a = wallet.active;
  if (!wallet.unlocked || !txq.signerHere || !p || p.restored || p.account !== o.account || p.address !== o.address ||
    p.playerId !== o.player || a?.address !== o.address || a.index !== o.account || a.playerId !== o.player)
    throw new Error('The warden changed. Review your exchange again.');
  return p;
}
async function check(o: Order, previous?: Quote) {
  const chain = await chainId();
  const q = await quote(o, ourWarden(o), chain, live.height, previous?.work);
  ourWarden(o);
  if (!current(q, live.height)) throw new Error('The offer has expired.');
  return q;
}

export function eyrie(ctx: Ctx): Screen {
  const { el, content, dispose } = covenHall(ctx);
  content.classList.add('eyrie');
  let dead = false, revision = 0, reading = false, refreshed = 0, problem = '';
  let side: Side = 'buy', filter: Realm | 'all' = 'all';
  let boards: Eyrie[] = [], guild = ctx.param || '', balance: bigint | null = null, bankKey = '';
  let selected: Eyrie | undefined, modal: HTMLElement | null = null;
  let onBalance: (() => void) | undefined;
  const hero = h('header', { class: 'ey-hero' },
    h('div', { class: 'ey-kicker' }, glyph('skies', 20), 'Coven exchange'),
    h('h1', { class: 'display' }, 'The Eyrie'),
    h('p', null, 'Buy a beast for your warband or sell one for coven marks.'));
  const board = h('section', { class: 'ey-board', 'aria-label': 'Beast exchange' });
  const status = h('div', { class: 'ey-state', role: 'status' });
  const cards = h('div', { class: 'ey-cards' });
  content.append(hero, board, status, cards);

  const old = () => Date.now() - refreshed > 60_000 || !!(selected && live.height > selected.height + 45);
  const key = () => [empire.commander?.playerId, empire.commander?.restored, selected?.denom].join('/');
  async function readBank() {
    const p = empire.commander, e = selected, v = revision;
    bankKey = key();
    balance = null;
    if (!p || !e || p.restored) return;
    const result = await purse(p.playerId, e.denom).catch(() => null);
    if (dead || revision !== v || e !== selected || empire.commander?.playerId !== p.playerId) return;
    balance = result;
    draw();
    onBalance?.();
  }
  async function refresh() {
    const v = ++revision;
    reading = true;
    problem = '';
    draw();
    try {
      const result = await markets();
      if (dead || v !== revision) return;
      boards = result;
      const home = empire.commander?.guildId;
      selected = boards.find(e => e.guild === guild) || boards.find(e => e.guild === home && activeMarkets(e))
        || boards.find(activeMarkets) || boards.find(e => e.guild === home) || boards[0];
      if (guild && selected?.guild !== guild) problem = 'The requested coven has no Eyrie. Choose a keeper below.';
      guild = selected?.guild || '';
      refreshed = Date.now();
      void readBank();
    } catch (err) {
      if (dead || v !== revision) return;
      selected = undefined;
      boards = [];
      problem = refusal(err);
    } finally {
      if (!dead && v === revision) { reading = false; draw(); }
    }
  }
  function choose(id: string) {
    revision++;
    guild = id;
    selected = boards.find(e => e.guild === id);
    problem = '';
    mark('/eyrie/' + id);
    void readBank();
    draw();
  }
  function draw() {
    if (dead) return;
    const e = selected;
    keepFocus(board, () => {
      const covens = h('select', { 'aria-label': 'Choose a coven', disabled: reading || !boards.length,
        onchange: () => choose(covens.value) },
        ...boards.map(b => h('option', { value: b.guild, selected: b.guild === guild },
          marketName(b) + (activeMarkets(b) ? '' : ' · resting'))));
      if (!e) covens.append(h('option', null, reading ? 'Reading the roosts…' : 'No keeper found'));
      const refreshBtn = button(reading ? 'Reading…' : 'Refresh', () => { void refresh(); }, 'ghost ey-refresh');
      refreshBtn.disabled = reading;
      const modes = h('div', { class: 'ey-modes', role: 'group', 'aria-label': 'Your trade' },
        ...(['buy', 'sell'] as const).map(s => h('button', { type: 'button', 'aria-pressed': String(side === s),
          'data-side': s, onclick: () => { side = s; draw(); } }, s === 'buy' ? 'Buy' : 'Sell')));
      const filters = h('div', { class: 'ey-filters', role: 'group', 'aria-label': 'Realm' },
        ...(['all', ...REALMS] as const).map(r => h('button', { type: 'button', 'aria-pressed': String(filter === r),
          style: { '--realm': r === 'all' ? 'var(--gold)' : REALM_COLOR[r] },
          onclick: () => { filter = r; draw(); } }, r !== 'all' && glyph(r, 18), r === 'all' ? 'All' : REALM_NAME[r])));
      const vault = h('div', { class: 'ey-vault' }, caption('Your vault'),
        h('b', null, !empire.commander ? 'Oath needed' : balance === null ? 'Unverified' : coin(balance)));
      board.replaceChildren(h('div', { class: 'ey-tools' }, covens, refreshBtn, vault, modes), filters);
    });
    status.replaceChildren();
    if (problem) status.append(note(problem, true));
    if (!e) {
      if (!problem) status.append(note(reading ? 'Calling the keepers…' : 'No Eyries have opened yet. Meet the beasts in the Bestiary.'));
    } else {
      const warning = old() ? 'Prices are old. Refresh to trade.' : closed(e) ||
        (!activeMarkets(e) ? 'No offers at this roost. Try another coven.' : e.closing ? 'This ley shrine is closing.' : '');
      status.append(h('span', { class: warning ? 'ey-alert' : '' }, warning ||
        (side === 'buy' ? 'Choose a beast to see where it can land.' : 'Choose a beast to see which of yours can leave.')),
      h('span', { class: 'ey-stats' }, glyph('mana', 18), fmtMana(e.draw) + ' / ' + fmtMana(e.supply) + ' mana',
        ' · Bell ' + number(e.height)));
    }
    keepFocus(cards, () => cards.replaceChildren(...kinds.filter(id => filter === 'all' || realmOf(id) === filter).map(id => {
      const l = e?.offers.find(x => x.typeId === id), realm = realmOf(id);
      const count = l && (side === 'buy' ? l.sells : l.takes);
      const rate = l && (side === 'buy' ? l.ask : l.bid);
      const ready = !!(e && l && !marketBlock(e, l, side) && !old());
      const text = !l ? 'Bestiary' : !ready ? (side === 'buy' ? 'Unavailable' : 'Not buying') :
        side === 'buy' ? number(count!) + ' available' : 'Seeks ' + number(count!);
      const art = portrait(id, 100);
      return h('button', { type: 'button', class: 'ey-card' + (ready ? '' : ' resting'), 'data-key': 'ey-' + id,
          style: { '--realm': REALM_COLOR[realm] }, onclick: () => {
            if (e && l) inspect(e, id);
            else ctx.go('/bestiary/' + slugOf(id));
          } },
        art, h('span', { class: 'ey-badge' }, glyph(realm, 16), text),
        h('span', { class: 'ey-cardfoot' }, h('b', null, beastName(id)),
          h('span', null, rate ? coin(rate) : l ? 'No price set' : REALM_NAME[realm])));
    })));
  }

  /** Inspection, then a keeper's quote, then an independent confirmation.
   * A chant never places an order on its own. Closing the veil stops it. */
  function inspect(e: Eyrie, id: number) {
    if (modal) return;
    const l = e.offers.find(x => x.typeId === id)!;
    const buy = side === 'buy', name = beastName(id), t = typeOf(id);
    const actor = empire.commander?.playerId, realm = realmOf(id);
    const box = h('div', { class: 'scroll ey-ticket', role: 'dialog', 'aria-modal': 'true', 'aria-label': name + ' exchange',
      style: { '--realm': REALM_COLOR[realm] } });
    const veil = h('div', { class: 'veil ey-veil' }, box);
    const alive = () => !dead && veil.isConnected;
    const close = () => veil.remove();
    const cancel = button('Back', close, 'ghost ey-close');
    const heading = h('div', { class: 'ey-ticket-top' }, portrait(id, 84),
      h('div', null, caption(marketName(e)), h('h2', null, name), h('span', null,
        REALM_NAME[realm] + ' · ' + t.maxHealth + ' hearts · ' + fmtMana(t.passiveDraw) + ' mana')));
    const body = h('div', { class: 'ey-body' });
    box.append(heading, body);
    modal = veil;
    document.body.append(veil);
    let clock = 0, worker: Worker | undefined;
    function clear() {
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', pause);
      onBalance = undefined;
      worker?.terminate();
      worker = undefined;
    }
    function pause() {
      if (document.hidden) { worker?.terminate(); worker = undefined; }
    }
    function show(...items: HTMLElement[]) {
      clear();
      if (!alive()) return;
      const initial = !body.firstChild;
      body.replaceChildren(...items);
      box.scrollTop = 0;
      if (!initial) body.querySelector<HTMLElement>('.ey-close')?.focus({ preventScroll: true });
    }
    const actions = (...buttons: HTMLElement[]) => h('div', { class: 'ey-actions' }, ...buttons);
    const reload = () => { close(); void refresh(); void empire.refresh(actor); };
    function failed(s: string) {
      show(note(s, true), actions(cancel, button('Refresh', reload, 'gold')));
    }
    function details() {
      const p = empire.commander, choices = places(p, id, side);
      const picker = h('select', { 'aria-label': buy ? 'Choose a perch' : 'Choose your beast' },
        ...choices.map((place, i) => h('option', { value: String(i) },
          placeName(place) + (place.id ? ' · ' + serial(place.id) + ' · ' + p!.structs.get(place.id)!.health + ' hearts' : ''))));
      const reason = h('p', { class: 'ey-warning', role: 'status' });
      const review = button('Review ' + (buy ? 'purchase' : 'sale'), () => {
        const now = empire.commander, place = choices[picker.selectedIndex];
        if (!now || !place || actor !== now.playerId || old() || reading) { failed('Refresh your warband and the price board.'); return; }
        const why = tradeBlock(now, e, l, side, place, balance) || signerBlock(now.playerId);
        if (why) { failed(why); return; }
        void reviewOrder(makeOrder(now, e, l, side, place));
      }, 'gold ey-review');
      function checkPlace() {
        const why = old() || reading ? 'Refresh the price board before trading.' :
          tradeBlock(p, e, l, side, choices[picker.selectedIndex], balance) || signerBlock(actor!) ||
          (!buy && !pow.settings.enabled ? 'Chants are asleep. Resume them before selling.' : '');
        review.disabled = !!why;
        reason.hidden = !why;
        reason.textContent = why;
      }
      picker.onchange = checkPlace;
      checkPlace();
      const facts = h('div', { class: 'ey-facts' },
        line('In the roost', number(l.stock)), line('Buy one', l.ask ? coin(l.ask) : 'No price set'),
        line('Sell one', l.bid ? coin(l.bid) : 'No offer'),
        line('Your vault', balance === null ? 'Unverified' : coin(balance)));
      const finish = !p || !wallet.unlocked ? button(!wallet.unlocked && wallet.state !== 'empty' ? 'Unseal' : 'Swear the Oath',
        () => { close(); ctx.oath(); }, 'gold') : old() || balance === null ? button('Refresh', reload, 'gold') : review;
      const cost=BigInt(t.passiveDraw)*4n;
      const free=e.supply-e.draw;
      const next=free<cost?'Another arrival would leave the roost short by '+fmtMana(cost-free)+' mana.':
        'After one more arrival, '+fmtMana(free-cost)+' mana would remain.';
      show(note(lore(id).tale), facts,
        note('The roost uses '+fmtMana(cost)+' mana to shelter each '+name+', four times the usual draw. '+next,free<cost),
        ...(choices.length ? [h('label', { class: 'field' }, caption(buy ? 'Place in your warband' : 'Release from your warband'), picker)] : []),
        reason, actions(cancel, finish), h('a', { class: 'ey-link', href: '/bestiary/' + slugOf(id) }, 'See in the Bestiary'));
      if (p && balance === null) onBalance = () => {
        if (alive() && actor === empire.commander?.playerId && balance !== null) details();
      };
    }
    async function reviewOrder(o: Order, before?: Quote, seal?: Seal) {
      show(note('The keeper is checking the price, perch and vault…'), actions(cancel));
      let q: Quote;
      try { q = await check(o, before); }
      catch (err) { if (alive()) failed(refusal(err)); return; }
      if (!alive()) return;
      const work = q.work;
      const facts = h('div', { class: 'ey-facts' },
        line('Warden', serial(o.player)), line('Warband', placeName(o)), ...(buy ? [] : [line('Beast', serial(o.id!))]),
        line(buy ? 'Pay at most' : 'Receive at least', coin(o.price)),
        line('Vault at this price', coin(q.balance + (buy ? -o.price : o.price))));
      const expiry = h('p', { class: 'ey-timer' });
      const title = h('h3', null, buy ? 'Review purchase' : seal ? 'Confirm sale' : 'Prepare a sale');
      const warning = note(buy ? 'One awake beast joins your warband. This purchase is final.'
        : 'This beast will leave your warband for good. All its guard bonds will break.', true);
      const proceed = button(buy ? 'Confirm purchase' : seal ? 'Confirm sale' : 'Start chant', () => {
        if (!alive() || !current(q, live.height)) { expired(); return; }
        if (work && !seal) sing(q);
        else void send(q, seal);
      }, 'gold ey-confirm');
      const extra = work && !seal ? [note('Keep this page open. A chant may take minutes. You’ll review the sale again before sealing it.')] : [];
      function expired() {
        show(note('That quote expired. Check the price again.', true), actions(cancel, button('Check price', () => {
          void reviewOrder(o, seal ? q : undefined, seal);
        }, 'gold')));
      }
      function tick() {
        if (!alive() || !current(q, live.height)) { expired(); return; }
        const seconds = Math.ceil((q.time + QUOTE_MS - Date.now()) / 1000), bells = Math.min(12, q.height + 12 - live.height);
        expiry.textContent = 'Quote valid for ' + Math.max(0, bells) + ' bells or ' + seconds + 's, whichever comes first.';
      }
      show(title, facts, warning, ...extra, expiry, actions(cancel, proceed));
      clock = window.setInterval(tick, 1000);
      tick();
    }

    function sing(q: Quote) {
      const work = q.work!, o = q.order;
      if (!pow.settings.enabled) { failed('Chants are asleep. Resume them before selling.'); return; }
      const progress = h('p', { class: 'ey-timer' });
      const beat = h('div', { class: 'ey-chant' }, glyph('summon', 54));
      const stop = button('Stop chant', close, 'ey-close');
      show(beat, h('h3', null, 'Singing the parting chant'), progress, note('No sale yet. Leave or stop the chant to keep your beast.'), actions(stop));
      let rate = 0, latest = q, checking = false;
      document.addEventListener('visibilitychange', pause);
      function tick() {
        try { ourWarden(o); } catch { failed('Your soulstone changed. The chant stopped.'); return; }
        if (!alive() || !pow.settings.enabled) { failed('The chant stopped. Your beast stays.'); return; }
        const left = work.expires - Math.max(live.height, latest.height);
        if (left < 2) { failed('This chant has expired. Your beast stays.'); return; }
        progress.textContent = (document.hidden ? 'Paused' : !rate ? 'Beginning…' :
          'Average time at this pace ' + secondsAsTime(work.work / rate)) + ' · Window ' + bellsAsTime(left);
        if (document.hidden) { pause(); return; }
        // A keeper can run out of marks or lower the bid during a long chant.
        // Stop early if the old sale can no longer be honoured.
        if (!checking && Date.now() - latest.time > 45_000) {
          checking = true;
          void check(o, q).then(next => { latest = next; }, err => {
            if (alive() && beat.isConnected) failed(refusal(err));
          }).finally(() => { checking = false; });
        }
        if (worker) return;
        try {
          const w = new Worker(new URL('../pow/hash.worker.ts', import.meta.url), { type: 'module' });
          worker = w;
          w.onerror = () => { if (worker === w) failed('The chant could not begin on this device.'); };
          w.onmessage = ev => {
            if (worker !== w || !alive() || ev.data.taskId !== o.id) return;
            const m = ev.data;
            if (m.type === 'progress') rate = m.hashes * 1000 / m.ms;
            if (m.type !== 'found' || typeof m.nonce !== 'string' || !/^\d{1,20}$/.test(m.nonce)) return;
            const proof = proofOf(work.challenge, m.nonce);
            if (scoreOf(proof) <= work.limit) void reviewOrder(o, q, { proof, nonce: m.nonce });
          };
          const [hi, lo] = splitScore(work.limit + 1n);
          w.postMessage({ type: 'start', taskId: o.id, challenge: work.challenge, hi, lo });
        } catch { failed('The chant could not begin on this device.'); }
      }
      clock = window.setInterval(tick, 1000);
      tick();
    }

    async function send(q: Quote, seal?: Seal) {
      const o = q.order;
      show(note('Waiting for the keeper to witness this exchange…'), actions(button('Close', close, 'ey-close')));
      try {
        ourWarden(o);
        if (signerBlock(o.player) || !current(q, live.height)) throw new Error('Expired');
        await txq.submit(message(q, seal), { account: o.account, playerId: o.player, source: 'eyrie',
          label: (buy ? 'Buy ' : 'Sell ') + name, maxAttempts: 1,
          beforeSign: async () => {
            if (!current(q, live.height)) throw new Error('The quote expired. Review this exchange again.');
            const fresh = await check(o, q);
            if (fresh.balance !== q.balance || !current(q, live.height))
              throw new Error('The vault or price changed. Review this exchange again.');
          } });
        if (alive()) show(h('h3', null, buy ? 'A new bond' : 'A parting gift'),
          note(buy ? name + ' joins your warband in ' + placeName(o) + '.' : name + ' has left. The marks are in your vault.'),
          actions(button('Done', close, 'ey-close'), h('a', { class: 'btn gold', href: '/hold' }, 'Visit the Hold')));
      } catch {
        if (alive()) failed('The exchange was not confirmed. Check your warband and vault before trying again.');
      } finally {
        void empire.refresh(o.player);
        if (!dead) void refresh();
      }
    }

    details();
    holdFocus(veil, cancel, () => { clear(); if (modal === veil) modal = null; });
  }

  const off = empire.onChange(() => {
    if (dead || !selected) return;
    if (bankKey !== key()) { void readBank(); draw(); }
  });
  const pulse = window.setInterval(() => {
    if (!dead && !document.hidden && !modal && !reading && selected && Date.now() - refreshed >= 40_000) void refresh();
  }, 5_000);
  void refresh();
  return { el, title: 'The Eyrie', leave() { dead = true; revision++; modal?.remove(); off(); clearInterval(pulse); dispose(); } };
}
