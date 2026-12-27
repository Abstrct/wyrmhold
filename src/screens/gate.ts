/* The Gate: the title vista, the invitation, and the wardens abroad (real players, live). */
import { h } from '../core/dom';
import './gate.css';
import { glyph } from '../ui/glyphs';
import { live } from '../chain/live';
import { mountScene, type Ctx, type Screen } from './types';
import { topbar, icon } from '../ui/frame';
import { wallet } from '../wallet/wallet';
import { wardens, wardenName, playerName } from '../realm';
import { empire } from '../game/empire';
import { playPrologue } from '../ui/prologue';
import { sheaves } from '../lore';
import { awayReady, onAway } from '../game/away';
import { warbandKnown, wyrmOf } from '../game/war';
import { awayLine } from '../ui/harm';
import { enlisting } from '../game/enlist';

export function gate(ctx: Ctx): Screen {
  const bar = topbar(ctx.route, ctx.oath);
  const roster = h('div', { class: 'visitors' }, 'Listening for wardens…');
  const dot = h('span');
  const count = h('span', { class: 'visitor-count', title: 'Recent wardens with isles' });
  const offLive = live.onState((state) => {
    dot.className = 'link-dot ' + state;
    dot.setAttribute('role', 'img');
    dot.title = state === 'live' ? 'The sky is awake' : state === 'down' ? 'The sky is silent' : 'Reaching the sky…';
    dot.setAttribute('aria-label', dot.title);
  });

  // Until a warden is sworn, the gate's one call is the oath; after, it is home.
  const sworn = () => !!wallet.active?.playerId || wallet.state === 'locked';
  const enter = h('a', { class: 'oath-call', href: '/hold', 'data-tut': 'begin',
    onclick: (e: Event) => { if (!sworn()) { e.preventDefault(); ctx.oath(); } } });
  // a returning warden is greeted by name, with the one thing worth knowing before going in
  const welcome = h('p', { class: 'gate-welcome', 'aria-live': 'polite' });
  let said = '';
  const greet = () => {
    const p = empire.commander;
    // a warden sworn in this very visit is new here, not back
    const fresh = enlisting.current?.index === p?.account && (enlisting.current?.status === 'done' || enlisting.running);
    const head = p && sworn() ? `${fresh ? 'Welcome' : 'Welcome back'}, ${playerName(p)}.` : '';
    // A raid report already describes the Wyrm. Don't greet a returning
    // warden with a routine all-clear alongside news of a loss.
    const news = head ? awayLine(p!.playerId) : '';
    let rest = '';
    if (head && p && !news && !p.restored && awayReady(p.playerId)) {
      // The warden, warband and command beast arrive separately. A gap in
      // that reading is no reason to tell the warden to hatch another Wyrm.
      if (p.planetId === '') rest = ' Seek your isle at your Hold.';
      else if (p.fleet && p.planet?.Planet.id === p.planetId && p.planet.Planet.owner === p.playerId && warbandKnown(p)) {
        const wyrm = wyrmOf(p);
        if (p.fleet.status === 'away') rest = ' Your warband rides abroad.';
        else if (p.fleet.commandStruct === '' || wyrm?.destroyed) rest = ' Hatch an Elder Wyrm at your Hold.';
        else if (wyrm) rest = !wyrm.built ? ' Your Elder Wyrm is being summoned.'
          : wyrm.online ? ' Your Elder Wyrm keeps watch.' : ' Your Elder Wyrm slumbers.';
      }
      if (p.ore > 0) rest += ` ${sheaves(p.ore).replace(' ', '\u00a0')} of wildroot ${p.ore === 1 ? 'waits' : 'wait'} in your stores.`;
    }
    // touch the page only when the words change, so a screen reader hears it once
    if (head + rest + news === said) return;
    said = head + rest + news;
    welcome.textContent = '';
    if (head) welcome.append(h('b', null, head), rest);
    if (news) welcome.append(' ', h('span', { class: 'gate-news' }, news));
  };
  const practice = h('small', null, 'Free practice');
  const label = () => {
    enter.replaceChildren(h('span', null, sworn() ? 'Enter your Hold' : wallet.unlocked ? 'Finish the oath' : 'Swear the oath'));
    practice.hidden = sworn();
    greet();
  };
  label();
  const offWallet = wallet.onChange(label);
  const offEmpire = empire.onChange(greet);
  const offAway = onAway(greet);

  // Only the optional tale needs a 3D sky. The title can appear before a single shader compiles.
  let tale: ReturnType<typeof playPrologue> | null = null;
  function tell() {
    if (tale) return;
    const canvas = h('canvas', { 'aria-hidden': 'true' });
    const stage = h('div', { class: 'stage tale-sky' }, canvas);
    el.prepend(stage);
    let rain = false;
    let scene: ReturnType<typeof mountScene<{ rain(on: boolean): void; dispose(): void }>> | null = null;
    tale = playPrologue({
      rain: (on) => { rain = on; scene?.get()?.rain(on); },
      onOath: () => { if (sworn()) ctx.go('/hold'); else ctx.oath(); },
      sworn: sworn(),
      onClose: () => { scene?.dispose(); stage.remove(); tale = null; },
    });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void import('../world/wyrmkit.js').then(({ default: K }) => {
        if (stage.isConnected) scene = mountScene(canvas, (c) => K.gate(c, {}), (k) => k.rain(rain));
      }).catch(() => { /* the painted sky carries the tale on a slow connection */ });
    }
  }
  const sparks = h('div', { class: 'cinders', 'aria-hidden': 'true' });
  for (let i = 0; i < 30; i++) {
    sparks.append(h('i', { style: { left: (i * 37 % 100) + '%', top: (i * 29 % 87 + 12) + '%',
      animationDelay: -i * 1.31 + 's', animationDuration: (7 + i % 7) + 's' } }));
  }
  const atlas = h('a', { class: 'visit-atlas', href: '/atlas', title: 'Visit the Sky Atlas' },
    icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16.5 7.5l-3 6-6 3 3-6Z', 19), 'Sky Atlas');
  const el = h('div', { class: 'screen gate' },
    h('div', { class: 'gate-art', 'aria-hidden': 'true' },
      h('img', { src: import.meta.env.BASE_URL + 'img/awakening.webp', alt: '', fetchPriority: 'high' }), sparks),
    bar.el,
    h('main', { class: 'gate-main' },
      h('div', { class: 'gate-lockup' },
        h('div', { class: 'gate-crown', 'aria-hidden': 'true' }),
        h('h1', { class: 'wordmark' }, 'Wyrmhodl'),
        h('div', { class: 'gate-rule', 'aria-hidden': 'true' }, h('i')),
        h('p', { class: 'gate-motto' }, 'Bind beasts. Brew alpha. Hold the sky.'),
        welcome,
        enter,
        h('div', { class: 'gate-options' },
          h('button', { class: 'play-tale', type: 'button', onclick: tell }, icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 8l6 4-6 4Z', 21), 'Prologue'),
          h('a', { href: '/bestiary/trial', title: 'Practice in the Bestiary. No oath needed.' },
            glyph('bestiary', 21), h('span', null, 'Warden’s Trial', practice)),
          h('a', { href: '/brood', class: 'gate-brood', title: 'The Borrowed Brood · A practice battle with Ysolde' },
            glyph('skirmish', 23), h('span', null, 'Play a battle', h('small', null, 'No oath')))))),
    h('footer', { class: 'gate-foot' },
      h('div', { class: 'visitors-heading' }, dot, 'Wardens abroad', count), roster, atlas));

  // A named hold is a link to a real isle. The list is browsable by swipe, wheel or keyboard.
  const read = () => wardens().then((list) => {
    if (!list.length) { roster.textContent = 'No isles in sight.'; return; }
    count.textContent = String(list.length);
    roster.replaceChildren(...list.slice(0, 40).map((w) =>
      h('a', { href: `/hold/${w.id}`, title: `Visit ${wardenName(w)}’s isle` }, wardenName(w))));
  }).catch(() => {
    roster.replaceChildren('No word from the isles. ', h('button', { type: 'button', onclick: () => { roster.textContent = 'Listening…'; void read(); } }, 'Try again'));
  });
  void read();
  return { el, title: '', enter: () => { if (ctx.param === 'prologue') tell(); },
    leave: () => { tale?.close(); bar.dispose(); offWallet(); offEmpire(); offAway(); offLive(); } };
}
