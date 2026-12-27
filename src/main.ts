/* Wyrmhodl boots: the ledger's pulse (live), the soulstone (wallet), the empire it commands,
 * the chant engine (pow) and the rite queue (txq) — and
 * then the realm's screens, routed by path (core/nav.ts). */
import './styles.css';
import { live } from './chain/live';
import { followGrass } from './guild/directory';
import { wallet } from './wallet/wallet';
import { empire } from './game/empire';
import { pow } from './pow/pow';
import { txq } from './wallet/queue';
import { resumeEnlist } from './game/enlist';
import { dismissReceipts, h, toast } from './core/dom';
import { listenForSound } from './core/audio';
import { retell, retellError } from './lore';
import { openOath } from './ui/oath';
import { mountGuide } from './ui/guide';
import { guardTheVeil } from './ui/veilguard';
import { watchOmens } from './ui/omens';
import { watchFrames } from './ui/smooth';
import { chantSung } from './ui/chants';
import { takeClaim } from './core/claims';
import { canRetry } from './game/actions';
import { refreshCatalogue } from './data/catalogue';
import { go, here, mark, onRoute, startNav } from './core/nav';
import { pageTitle } from './pages';
import type { Screen, Ctx } from './screens/types';

const MAKERS: Record<string, () => Promise<(ctx: Ctx) => Screen>> = {
  '': () => import('./screens/gate').then((m) => m.gate),
  coven: () => import('./screens/watch').then((m) => m.watch),
  rookery: () => import('./screens/rookery').then((m) => m.rookery),
  muster: () => import('./screens/muster').then((m) => m.muster),
  eyrie: () => import('./screens/eyrie').then((m) => m.eyrie),
  oaths: () => import('./screens/oaths').then((m) => m.oaths),
  pacts: () => import('./screens/pacts').then((m) => m.pacts),
  brood: () => import('./screens/brood').then((m) => m.borrowedBrood),
  hearth: () => import('./screens/hearth').then((m) => m.hearth),
  hold: () => import('./screens/hold').then((m) => m.hold),
  bestiary: () => import('./screens/bestiary').then((m) => m.bestiary),
  atlas: () => import('./screens/atlas').then((m) => m.atlas),
  skirmish: () => import('./screens/skirmish').then((m) => m.skirmish),
  grimoire: () => import('./screens/codex').then((m) => m.codex),
  codex: () => import('./screens/codex').then((m) => m.codex),
  leyweave: () => import('./screens/leyweave').then((m) => m.leyweave),
};

const app = document.getElementById('app')!;
const bootStep = document.getElementById('boot-step')!;
let current: Screen | null = null;
let routing = 0;

/** The screen a route names. An address the sky does not know settles on the Gate; the Codex is the
 * Grimoire's old name, and /prologue is the Gate with the tale told again. */
function parse(): { name: string; param?: string; path: string } {
  const [name = '', ...parts] = here().slice(1).split('/');
  const param = name === 'rookery' ? parts.join('/') : parts[0];
  if (name === 'prologue') { mark('/'); return { name: '', param: 'prologue', path: '/' }; }
  if (name === 'codex') mark(param ? `/grimoire/${param}` : '/grimoire');
  if (!Object.hasOwn(MAKERS, name)) { if (name) mark('/'); return { name: '', path: '/' }; }
  const known = name === 'codex' ? 'grimoire' : name;
  return { name, param: param || undefined, path: '/' + known };
}

/** A dropped connection or an older open tab can leave a page script
 * unavailable. A fresh document can fetch the current set of assets.
 * Never reload automatically or repeat an action on the player's behalf. */
function missingPage(atGate: boolean): Screen {
  const heading = h('h1', { class: 'display', tabindex: '-1' }, 'The way is clouded');
  const reload = h('button', { type: 'button', class: 'btn gold', onclick: () => location.reload() }, 'Reload this page');
  const el = h('main', { class: 'lost-road' },
    h('section', { class: 'glass' },
      h('img', { src: import.meta.env.BASE_URL + 'img/crest.svg', width: 62, height: 62, alt: '' }),
      heading,
      h('p', null, 'Part of the game didn’t reach you. Check your connection and reload to try again.'),
      reload,
      atGate ? null : h('a', { href: '/' }, 'Return to the Gate')));
  return { el, enter() { heading.focus(); }, leave() {} };
}

async function route() {
  const my = ++routing;
  dismissReceipts();
  const r = parse();
  const make = await MAKERS[r.name]().catch((error) => {
    if (my === routing) console.warn('Unable to load the requested screen', error);
    return null;
  });
  if (my !== routing) return;
  current?.leave();
  app.textContent = '';
  document.body.dataset.route = make ? r.name || 'gate' : 'unavailable';
  const ctx: Ctx = { route: r.path, param: r.param, go: (p) => go(p), oath: openOath };
  current = make ? make(ctx) : missingPage(!r.name);
  app.append(current.el);
  current.enter?.();
  // a page the sky builds keeps the title it was found by in search; a warden's own hold names itself
  document.title = pageTitle(here()) || (current.title ? `${current.title} · Wyrmhodl` : pageTitle('/')!);
}

/* The herald: rites that land or fail, told once, wherever the warden is. */
txq.onSettled((j) => {
  // The Atlas follows the accepted flight on the island card. Let it
  // finish the journey before showing the arrival.
  if (j.source==='eyrie' && document.querySelector('.ey-ticket')) return;
  if ((j.source === 'oaths' || j.source === 'pacts') && document.body.dataset.route === j.source) return;
  if (j.source === 'atlas' && j.status === 'success' && document.body.dataset.route === 'atlas') return;
  // In battle the move button, flight and live war bar already announce
  // the journey. Once the warden leaves, the herald takes over again.
  if (j.source === 'skirmish' && j.status === 'success' && document.body.dataset.route === 'skirmish') return;
  // The Oath waits for the actual island to appear. An accepted search
  // can precede that reading by a few bells.
  if (j.status === 'success' && j.msgs.some((m) => m.typeUrl.endsWith('MsgPlanetExplore')) && takeClaim(j.id)) return;
  // a chant sung to its end is told once, in plain words: a beast wakes, a sheaf is delved or brewed
  if (j.source === 'pow' && j.status === 'success') { chantSung(j); return; }
  if (j.status === 'success' && j.spend) {
    const what = retell(j.label).replace(/^Tithe /,'Tithed ').replace(/^Feed /,'Fed ')
      .replace(/^Send /,'Sent ').replace(/^Unbind /,'Started unbinding ');
    toast(what + '.', 'receipt', 3600);
    return;
  }
  // a drawn circle is only the start: say what comes next, not "done"
  if (j.status === 'success' && j.msgs.some((m) => /StructBuildInitiate/.test(m.typeUrl))) {
    const beast = retell(j.label).replace(/^.*circle · /i, '').replace(/^The /, '') || 'beast';
    toast(`The circle is drawn for the ${beast}. Its summoning chant is being sung; watch it under Incantations.`, 'player', 5000);
  } else if (j.status === 'success' && document.body.dataset.route === 'skirmish' && j.msgs.some((m) => /StructAttack$/.test(m.typeUrl))) return;   // the fray tells it, blow by blow
  else if (j.status === 'success') toast(retell(j.label) + ' — done.', 'player', 2600);
  else if (j.status === 'failed' && takeClaim(j.id)) return;
  // a refused plunder chant is kept and spoken again by the chant engine; "Again" would only repeat it
  else if (j.status === 'failed' && j.source === 'pow' && j.msgs.some((m) => /PlanetRaidComplete$/.test(m.typeUrl))) return;
  // "Again" only while the refusal is fresh and the rite still makes sense (see canRetry)
  else if (j.status === 'failed') toast(retell(j.label).replace(/ · chant of \d+$/, '') + ' failed: ' + retellError(j.error || 'the ledger refused'), 'enemy', 7000, canRetry(j) ? { label: 'Again', run: () => { if (canRetry(j)) txq.retry(j.id); } } : undefined);
});

/* Escape closes the topmost dialog, the way a warden expects. A dialog with its own "Not now" or close
 * button is closed through it (so a question answers "no"); the Oath, which listens for itself, is left alone. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const veils = document.querySelectorAll('.veil');
  const veil = veils[veils.length - 1] as HTMLElement | undefined;
  if (!veil || veil.querySelector('#oath-title')) return;
  // the safe answer, wherever it sits: a confirm may make it the bright button and the rite the quiet one
  const btn = veil.querySelector<HTMLElement>('[data-dismiss]') || veil.querySelector<HTMLElement>('button[aria-label="Close"], .btn.ghost');
  if (btn) btn.click(); else veil.remove();
});

async function boot() {
  startNav();   // an old #/ link becomes its path before anything reads the route
  // the page ships a gold theme-color for link cards (Discord's embed stripe); the browser's own chrome is night
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b0e1a');
  guardTheVeil();
  bootStep.textContent = 'Reaching the ledger…';
  live.start();
  // the ledger's current numbers over the shipped catalogue (an upgrade can retune them), now and twice an hour
  const retune = () => { void refreshCatalogue().then((n) => { if (n) pow.discover(); }, () => { /* the shipped numbers stand until the next try */ }); };
  retune(); setInterval(retune, 30 * 60_000);
  followGrass();
  watchOmens();
  bootStep.textContent = 'Unsealing your soulstone…';
  await Promise.race([wallet.restore(), new Promise((r) => setTimeout(r, 5000))])
    .catch((e) => toast((e as Error).message, 'enemy', 9000, { label: 'Soulstone', run: openOath }));
  wallet.onChange(resumeEnlist); resumeEnlist();
  void empire; void pow;
  if (wallet.state === 'locked' && txq.active.length) toast(`${txq.active.length} rite(s) wait for your soulstone`, 'warn', 6000, { label: 'Unseal', run: openOath });
  onRoute(() => { void route(); });
  await route();
  mountGuide();
  watchFrames();
  const b = document.getElementById('boot');
  b?.classList.add('gone');
  setTimeout(() => b?.remove(), 900);
  listenForSound();
}

void boot();
