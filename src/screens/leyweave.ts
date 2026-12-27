/* The Leyweave: where alpha becomes mana. Every coven's wellspring, the ley shrine your hold drinks
 * from, and your own tithes — all read live. Tithing and unbinding seal real rites. */
import { h, clear, toast, confirmBox, keepFocus, holdFocus } from '../core/dom';
import K from '../world/wyrmkit.js';
import { mountScene, type Ctx, type Screen } from './types';
import { topbar } from '../ui/frame';
import { alphaField } from '../ui/alpha';
import { exactAlpha } from '../core/alpha';
import { chroniclePanel } from '../ui/chants';
import { lcd, big, type Grid, type RawInfusion, type RawReactor } from '../chain/lcd';
import { guilds, type GuildEntry } from '../guild/directory';
import { guildList } from '../guild/api';
import { empire, type PlayerState } from '../game/empire';
import { enlisting } from '../game/enlist';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { act } from '../game/actions';
import { covenColor, covenName, fmtAlpha, fmtMana, speak } from '../lore';

interface Well { r: RawReactor; grid: Grid; commission: number }

interface Weave { rs: RawReactor[]; grids: Grid[]; inf: RawInfusion[] | null; sub: Grid | null }
type GridRow = { object_id: string; attribute_type: string; val: string };

/** The whole weave from the coven's Guild API: every wellspring and its grid in four reads (the
 * ledger node needs one per wellspring), and only this warden's tithes (the node can only list
 * every tithe on the ledger): those at their vault and any made from the soulstone's address
 * before the vaults came. Null when the API can't answer. */
async function weaveFromGuild(p: PlayerState | null): Promise<Weave | null> {
  const grid = (attr: keyof Grid) => guildList<GridRow>(`grid/attribute-type/${attr}/object-type/reactor`);
  const [rows, fuel, capacity, power, inf, sub] = await Promise.all([
    guildList<{ id: string; validator: string; guild_id: string; default_commission: string; owner: string }>('reactor/all'),
    grid('fuel'), grid('capacity'), grid('power'),
    p ? guildList<{ destination_type: string; destination_id: string; fuel_p: string; power_p: string; commission: string; player_id: string; owner_id?: string; address: string; ratio_p: string; defusing_p: string }>(`infusion/list/player/${encodeURIComponent(p.playerId)}`) : Promise.resolve([]),
    p?.substationId ? guildList<GridRow>(`grid/object/${encodeURIComponent(p.substationId)}`) : Promise.resolve([]),
  ]);
  if (!rows || !fuel || !capacity || !power || !inf || !sub) return null;
  const byReactor = new Map<string, Grid>();
  for (const [attr, list] of [['fuel', fuel], ['capacity', capacity], ['power', power]] as const) {
    for (const g of list) { const x = byReactor.get(g.object_id) ?? {}; x[attr] = String(g.val); byReactor.set(g.object_id, x); }
  }
  const shrine: Grid = {};
  for (const g of sub) (shrine as Record<string, string>)[g.attribute_type] = String(g.val);
  return {
    rs: rows.map((r) => ({ id: r.id, validator: r.validator, guildId: r.guild_id, defaultCommission: String(r.default_commission ?? '0'), owner: r.owner })),
    grids: rows.map((r) => byReactor.get(r.id) ?? {}),
    inf: inf.map((i) => ({ destinationType: i.destination_type, destinationId: i.destination_id, fuel: String(i.fuel_p ?? '0'), power: String(i.power_p ?? '0'),
      commission: String(i.commission ?? '0'), playerId: i.player_id, ownerId: i.owner_id ?? '', address: i.address, ratio: String(i.ratio_p ?? '0'), defusing: String(i.defusing_p ?? '0') })),
    sub: p?.substationId ? shrine : null,
  };
}

/** The same from the ledger node. */
async function weaveFromLedger(p: PlayerState | null): Promise<Weave> {
  const [rs, inf, sub] = await Promise.all([
    lcd.list<RawReactor>('reactor', 'Reactor'),
    p ? lcd.list<RawInfusion>('infusion', 'Infusion').catch(() => null) : Promise.resolve([] as RawInfusion[]),
    p?.substationId ? lcd.entity<{ gridAttributes?: Grid }>('substation', p.substationId).then((r) => r.gridAttributes || {}).catch(() => null) : Promise.resolve(null),
  ]);
  const grids = await Promise.all(rs.map((r) => lcd.entity<{ gridAttributes?: Grid }>('reactor', r.id).then((x) => x.gridAttributes || {}).catch(() => ({} as Grid))));
  return { rs, grids, inf, sub };
}

/** A warden's tithes, one per wellspring. Since ledger v0.22.0 a warden can have two at one
 * wellspring: the one their vault holds, and one made from their soulstone's address before the
 * vaults came. The owner is `ownerId`, or the legacy `playerId` when that is empty. */
function yours(inf: RawInfusion[], playerId: string): RawInfusion[] {
  const by = new Map<string, RawInfusion>();
  for (const i of inf) {
    if (i.destinationType !== 'reactor' || (i.ownerId || i.playerId) !== playerId) continue;
    const had = by.get(i.destinationId);
    by.set(i.destinationId, had ? { ...had, fuel: String(big(had.fuel) + big(i.fuel)), power: String(big(had.power) + big(i.power)) } : i);
  }
  return [...by.values()];
}

export function leyweave(ctx: Ctx): Screen {
  const canvas = h('canvas');
  const bar = topbar('/leyweave', ctx.oath, { meters: true });
  const mine = h('div', { class: 'ley-summary' });
  const wellsBox = h('div', { class: 'grid-cards well-cards' });
  const findWell = h('button', { type: 'button', class: 'linkish', hidden: true, onclick: () => {
    const target = wellsBox.querySelector<HTMLElement>('[data-tut="tithe"]');
    target?.focus({ preventScroll: true });
    target?.closest('.card-btn')?.scrollIntoView({ block: 'center' });
  } }, 'Find your wellspring ↓');
  const chron = chroniclePanel((j) => /Reactor|GeneratorInfuse/.test(j.msgs.map((m) => m.typeUrl).join()), 10);
  const el = h('div', { class: 'screen scrolls ley-page', style: { background: '#0a0b1e' } },
    h('section', { class: 'ley-sky' },
      h('div', { class: 'stage' }, canvas),
      h('div', { class: 'hud', style: { height: 'auto' } }, bar.el)),
    h('p', { class: 'ley-story' }, 'A wellspring turns your tithe into mana. It flows through the shrine to every hold in your coven. ', h('a',{href:'/coven'},'See who needs help'), ' · ', h('a',{href:'/pacts'},'Winter Pacts')),
    h('main', { class: 'ley-main' },
      h('div', { class: 'row between ley-head' }, h('h2', { class: 'display' }, 'Your leyweave'), findWell),
      mine,
      h('div', { class: 'row between wells-head' },
        h('h2', { class: 'display' }, 'The wellsprings'),
        h('span', { class: 'muted', style: { fontSize: '14px' } }, 'Every coven keeps one. A wellspring keeps a little of each tithe as its due.')),
      wellsBox,
      h('div', { style: { marginTop: '24px', maxWidth: '640px' } }, chron.el)));

  const scene = mountScene(canvas, (c) => K.leyweave(c, {}));
  let wells: Well[] = [];
  let tithes: RawInfusion[] = [];
  let shrine: Grid | null = null;
  let covens = new Map<string, GuildEntry>();
  let loaded = false;
  let failed = false;
  let tithesKnown = false;
  let readingFor: string | undefined;

  const name = (gid: string) => covenName(gid, covens.get(gid)?.meta?.name);

  let left = false, retry = 0, gen = 0;
  async function readWeave() {
    clearTimeout(retry);
    const g = ++gen;
    const p = empire.commander;
    try {
      const [{ rs, grids, inf, sub }, gs] = await Promise.all([
        weaveFromGuild(p).then((w) => w ?? weaveFromLedger(p)),
        guilds().catch(() => [] as GuildEntry[]),
      ]);
      if (left || g !== gen) return;
      covens = new Map(gs.map((c) => [c.id, c]));
      wells = rs.map((r, i) => ({ r, grid: grids[i], commission: Number(r.defaultCommission || 0) })).sort((a, b) => Number(big(b.grid.fuel) - big(a.grid.fuel)));
      tithes = p && inf ? yours(inf, p.playerId) : [];
      tithesKnown = !!inf;
      shrine = sub;
      failed = false;
      if (!inf || (p?.substationId && !sub)) retry = window.setTimeout(readWeave, 8000);
    } catch {
      if (left || g !== gen) return;
      failed = true;
      retry = window.setTimeout(readWeave, 8000);
    }
    loaded = true;
    paint();
  }

  async function again() {
    const focused = wellsBox.contains(document.activeElement);
    loaded = false;
    paint();
    await readWeave();
    if (focused && !left && document.activeElement === document.body) {
      wellsBox.querySelector('button')?.focus({ preventScroll: true });
    }
  }

  // A bound soulstone can be ready many seconds before the hold is read.
  // Use the same message and action for the summary and a premature Tithe.
  let waitingFor: string | undefined, slow = false, slowCheck = 0;
  function waitFor(id?: string) {
    clearTimeout(slowCheck);
    waitingFor = id;
    slow = false;
    if (id) slowCheck = window.setTimeout(() => { slow = true; paint(); }, 15000);
  }
  function retryHold() {
    const id = wallet.active?.playerId;
    if (left || !id || empire.commander) return;
    waitFor(id);
    paint();
    void empire.refresh(id);
  }
  function beforeHold() {
    if (wallet.active?.playerId) return slow
      ? { text: 'Your hold hasn’t answered yet.', action: { label: 'Try again', run: retryHold } }
      : { text: 'Reading your hold to check your mana and tithes…' };
    if (enlisting.running) return { text: 'Waiting for your coven to welcome you…' };
    if (wallet.state === 'locked') return { text: 'Your soulstone is sealed.', action: { label: 'Unseal', run: ctx.oath } };
    return { text: 'Join a coven to draw mana from its shrine.', action: { label: 'Swear the oath', run: ctx.oath } };
  }

  function guard(): boolean {
    if (!empire.commander) {
      const { text, action } = beforeHold();
      toast(text, 'warn', 5000, action);
      return false;
    }
    if (!wallet.unlocked) { toast('Your soulstone is sealed.', 'warn', 5000, { label: 'Unseal', run: ctx.oath }); return false; }
    return true;
  }

  function titheDialog(w: Well, unbind = false) {
    const p = empire.commander;
    if (!guard() || !p) return;
    const available = () => {
      const now = empire.commander;
      if (now?.playerId !== p.playerId) return 0n;
      return unbind ? big(tithes.find(t => t.destinationId === w.r.id)?.fuel) : now.alpha;
    };
    const max = available();
    // Nothing to give yet: say how to get some, instead of offering an empty rite.
    if (!unbind && max <= 0n) {
      const none = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === none) none.remove(); } }, h('section', { class: 'scroll', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tithe' },
        h('h2', null, `Tithe to ${name(w.r.guildId)}`),
        h('p', null, 'You hold no alpha yet. Alpha comes from wildroot: a Root Delver digs it up, and a Dawn Cauldron brews it into alpha. Both must be woken each day; come back once your Cauldron has brewed some.'),
        h('div', { class: 'row end', style: { marginTop: '16px' } },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => none.remove() }, 'Close'),
          h('a', { class: 'btn gold', href: '/hold', onclick: () => none.remove() }, 'Go to my Hold'))));
      document.body.append(none);
      holdFocus(none);
      return;
    }
    const actButton = h('button', { type: 'button', class: unbind ? 'btn ember' : 'btn gold' }, unbind ? 'Unbind' : 'Tithe');
    const { field, input, read, stock } = alphaField('tithe-amt', 'Alpha', actButton, available,
      (u, balance) => {
        // Mana is a forecast only. The alpha cost and balance stay exact.
        const flow = Number(u) * (1 - w.commission);
        const cost = unbind ? `Unbind ${exactAlpha(u)} α.` : `Tithe ${exactAlpha(u)} α.`;
        if (!Number.isFinite(flow) || flow < 0) return cost + ' The change in mana is unknown.';
        const change = flow > 0 && flow < 1000 ? 'less than 1' : 'about ' + fmtMana(flow);
        return unbind
          ? `${cost} ${exactAlpha(balance - u)} α stays here. Mana flow falls by ${change}.`
          : `${cost} Gain ${change} mana flow after the wellspring takes ${(w.commission * 100).toFixed(0)}%.`;
      });
    const veil = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === veil) veil.remove(); } }, h('section', { class: 'scroll', role: 'dialog', 'aria-modal': 'true', 'aria-label': unbind ? 'Unbind' : 'Tithe' },
      h('h2', null, unbind ? `Unbind from ${name(w.r.guildId)}` : `Tithe to ${name(w.r.guildId)}`),
      h('p', null, unbind ? 'You have tithed ' : 'You hold ', stock, unbind
        ? ' α here. Your mana flow falls at once. The alpha takes many days to return.'
        : ' α. A tithe stays yours and gives mana while it rests in the wellspring. You can unbind it later.'),
      field, h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => veil.remove() }, 'Not now'), actButton)));
    actButton.onclick = async () => {
      const u = read();
      if (!u || !veil.isConnected) return;
      if (unbind && !(await confirmBox('Unbind this tithe?',
        `${exactAlpha(u)} α takes many days to return. Mana falls at once. Beasts left short of mana will slumber.`,
        `Unbind ${exactAlpha(u)} α`))) return;
      if (!veil.isConnected || left || empire.commander?.playerId !== p.playerId || read() !== u) return;
      veil.remove();
      try {
        const label = `${unbind ? 'Unbind' : 'Tithe'} ${exactAlpha(u)} alpha ${unbind ? 'from' : 'to'} the wellspring of ${name(w.r.guildId)}`;
        const job = unbind ? act.unbind(p, w.r.validator, u, label) : act.tithe(p, w.r.validator, u, label);
        // the moment the tithe lands, read the wellsprings again so "Your tithes" says so
        // (a failed tithe can be tried again from its toast under the same id, so keep listening until it lands)
        const off = txq.onSettled((j) => {
          if (j.id !== job.id || j.status === 'failed') return;
          off();
          if (j.status !== 'success' || left) return;
          if (!unbind) scene.get()?.tithe();
          setTimeout(() => { if (!left) void readWeave(); }, 1200);
        });
        offs.push(off);
      } catch (e) { toast(speak((e as Error).message), 'enemy'); }
    };
    document.body.append(veil);
    holdFocus(veil, input, empire.onChange(read));
    input.select();
  }

  function card(title: string, eyebrow: string, color: string, body: (Node | string)[]) {
    return h('section', { class: 'glass panel', style: { padding: '18px' } },
      h('p', { class: 'eyebrow', style: { color } }, eyebrow), h('h3', { class: 'display' + (/^[\d.<]/.test(title) ? ' num' : ''), style: { fontSize: '26px', marginTop: '6px' } }, title), ...body);
  }

  // the page rebuilds as the ledger moves (every read of your warden): each part repaints only when
  // what it says has changed, and keyboard focus survives it
  const sigs: Record<string, string> = {};
  /** One section repaints only when what it says has changed. */
  const changed = (k: string, sig: string) => { if (sigs[k] === sig) return false; sigs[k] = sig; return true; };

  function paint() { if (!left) keepFocus(el, paintNow); }
  function paintNow() {
    const p = empire.commander;
    // The public list can arrive first. Read the warden's own tithes when
    // their hold arrives (even without a shrine) or they change soulstones.
    const key = p ? p.playerId + '/' + p.substationId : '';
    if (key !== readingFor) {
      readingFor = key;
      tithes = []; tithesKnown = false; shrine = null;
      void readWeave();
    }
    const waiting = p ? undefined : wallet.active?.playerId;
    if (waiting !== waitingFor) waitFor(waiting);
    paintMine(p);
    paintWells();
  }

  function notice(text: string, action?: { label: string; run: () => void }) {
    // A status can wrap its action below the text, unlike the name
    // and gem that normally share a wellspring's first row.
    return h('div', { class: 'glass panel row between', style: { flexWrap: 'wrap' } },
      h('span', { role: 'status' }, text),
      action && h('button', { type: 'button', class: action.run === ctx.oath ? 'btn gold' : 'btn ghost', onclick: action.run }, action.label));
  }

  function paintMine(p: PlayerState | null) {
    if (!p) {
      const { text, action } = beforeHold();
      if (changed('mine', text)) mine.replaceChildren(notice(text, action));
      return;
    }
    const cap = p.capacity + p.connectionCapacity, load = p.load + p.structsLoad;
    const tithed = tithes.reduce((a, t) => a + big(t.fuel), 0n);
    const ctl = scene.get();
    if (ctl) ctl.setRate(cap > 0n ? 0.4 + Math.min(2.6, Number(load * 100n / cap) / 40) : 0.2);
    if (!changed('mine', JSON.stringify([String(cap), String(load), p.online, !!p.substationId, shrine && [shrine.connectionCount, shrine.connectionCapacity], tithesKnown, String(tithed), tithes.length]))) return;
    clear(mine);
    const margin = cap >= load ? cap - load : load - cap;
    const balance = margin > 0n && margin < 1000n ? '<1' : fmtMana(margin);
    const pct = cap > 0n && cap > load ? Number((cap - load) * 10000n / cap) / 100 : 0;
    const percent = pct < 1 && cap > load ? '<1%' : pct > 99 && load > 0n ? '>99%' : Math.round(pct) + '%';
    const sharing = p.substationId && shrine?.connectionCount;
    const shrineTitle = sharing ? sharing + (sharing === '1' ? ' hold' : ' holds') : p.substationId ? 'Your coven’s shrine' : 'No shrine';
    mine.append(
      card(balance + (cap >= load ? ' spare' : ' short'), 'Mana flow', p.online ? 'var(--sky)' : 'var(--ember-ink)', [
        h('div', { class: 'ley-meter', role: 'meter', 'aria-label': 'Spare mana', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-valuetext': percent + ' free' },
          h('span', { class: 'bar' }, h('i', { style: { width: pct + '%', background: 'var(--sky)' } })),
          h('span', null, percent + ' free')),
        h('p', { class: 'muted', style: { margin: '6px 0 0' } }, p.online
          ? `Your beasts draw ${fmtMana(load)} of ${fmtMana(cap)} mana. The rest can feed new summonings.`
          : `Your beasts need ${fmtMana(load)} mana. They slumber until your leylines can supply it.`)]),
      card(shrineTitle, 'Ley shrine', 'var(--verdigris)', [h('p', { class: 'muted', style: { margin: '8px 0 0' } },
        !p.substationId ? 'Your hold drinks from no shrine.' : shrine?.connectionCapacity
          ? `Your coven’s shrine grants each hold up to ${fmtMana(big(shrine.connectionCapacity))} mana.`
          : 'Your hold drinks from this shrine. Reading its flow…')]),
      tithesKnown
        ? card(`${fmtAlpha(tithed)} α`, 'Your tithes', 'var(--gold)', [h('p', { class: 'muted', style: { margin: '8px 0 0' } }, tithes.length ? `Resting in ${tithes.length} wellspring${tithes.length === 1 ? '' : 's'}.` : 'You have tithed nothing yet.')])
        : card('Reading…', 'Your tithes', 'var(--gold)', []),
    );
  }

  function paintWells() {
    const me = empire.commander;
    const ourWell = me ? covens.get(me.guildId)?.chain?.primaryReactorId : undefined;
    const state = !loaded ? 'listening' : wells.length ? 'wells' : failed ? 'silent' : 'empty';
    // your warden is read again every few bells; the wells only change when the wellsprings or your tithes do
    const pending = new Map<string, string>();
    for (const j of txq.active) {
      const s = j.spend;
      if (j.playerId === me?.playerId && (s?.kind === 'tithe' || s?.kind === 'unbind')) pending.set(s.validator, s.kind);
    }
    const sig = JSON.stringify([state, !!me, ourWell, [...pending], wells.map((w) => [w.r.id, w.r.guildId, w.r.validator, name(w.r.guildId), String(big(w.grid.fuel)), w.commission, String(big(w.grid.capacity) || big(w.grid.power)), String(big(tithes.find((t) => t.destinationId === w.r.id)?.fuel))])]);
    if (!changed('wells', sig)) return;
    clear(wellsBox);
    const home = wells.find(w => w.r.id === ourWell);
    findWell.hidden = !home || state !== 'wells';
    if (state === 'listening') { wellsBox.append(notice('Listening to the wellsprings…')); return; }
    if (state === 'silent') { wellsBox.append(notice('The wellsprings are not answering just now.', { label: 'Try again', run: again })); return; }
    if (state === 'empty') { wellsBox.append(notice('No wellsprings are listed yet.', { label: 'Refresh', run: again })); return; }
    // Keep the coven's well first in both the visual and keyboard order.
    const ordered = home ? [home, ...wells.filter(w => w !== home)] : wells;
    for (const w of ordered) {
      const color = covenColor(w.r.guildId);
      const mineHere = tithes.find((t) => t.destinationId === w.r.id);
      const ours = ourWell === w.r.id;
      const waiting = pending.get(w.r.validator);
      wellsBox.append(h('div', { class: 'card-btn', style: { cursor: 'default', borderColor: ours ? 'rgba(232,200,114,.6)' : undefined } },
        h('span', { class: 'row between' }, h('b', null, name(w.r.guildId)), h('span', { class: 'gem', style: { background: color, boxShadow: `0 0 10px ${color}` } })),
        ours ? h('span', { style: { fontSize: '12.5px', color: 'var(--gold)' } }, 'Your coven’s wellspring') : '',
        h('span', { class: 'row between mono', style: { fontSize: '13px', color: 'var(--ink-2)' } },
          h('span', null, `${fmtAlpha(big(w.grid.fuel))} α resting`), h('span', null, `${(w.commission * 100).toFixed(0)}% due`)),
        h('span', { class: 'mono', style: { fontSize: '13px', color: 'var(--sky)' } }, `${fmtMana(big(w.grid.capacity) || big(w.grid.power))} mana poured`),
        mineHere ? h('span', { style: { fontSize: '13px', color: 'var(--gold)' } }, `Your tithe: ${fmtAlpha(big(mineHere.fuel))} α`) : '',
        waiting ? h('span', { class: 'row well-actions', role: 'status' },
          waiting === 'tithe' ? 'Tithe awaiting confirmation…' : 'Unbinding awaiting confirmation…') :
        h('span', { class: 'row well-actions' },
          h('button', { type: 'button', class: 'btn small gold', 'data-key': 'tithe:' + w.r.id, 'data-tut': ours || (!me && w === wells[0]) ? 'tithe' : null, 'aria-label': `Tithe to ${name(w.r.guildId)}`, onclick: () => titheDialog(w) }, 'Tithe'),
          mineHere ? h('button', { type: 'button', class: 'btn small ghost', 'data-key': 'unbind:' + w.r.id, 'aria-label': `Unbind your tithe from ${name(w.r.guildId)}`, onclick: () => titheDialog(w, true) }, 'Unbind') : '')));
    }
  }

  // empire.onChange also paints the initial state.
  const offs = [empire.onChange(paint), wallet.onChange(paint), enlisting.onChange(paint),
    txq.onChange(() => { if (!left) keepFocus(wellsBox, paintWells); })];
  return { el, title: 'Leyweave', leave: () => { left = true; clearTimeout(retry); clearTimeout(slowCheck); offs.forEach((f) => f()); scene.dispose(); bar.dispose(); chron.dispose(); document.querySelectorAll('.veil').forEach((v) => v.remove()); } };
}
