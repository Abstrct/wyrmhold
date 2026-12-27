#!/usr/bin/env node
/* The proving ground: Wyrmhodl's QA framework. Starts a mock ledger, the game, and headless Chrome,
 * then runs every suite (or the ones named) and writes a report.
 *
 *   node qa/run.mjs                  # everything
 *   node qa/run.mjs hold assets      # named suites
 *   node qa/run.mjs --list           # what there is
 *   node qa/run.mjs flows --grep tab # only the checks whose name matches (a case-blind pattern)
 *   options: --headed  --keep (leave servers up)  --out DIR  --app URL (an already running game, mock ledger still ours)
 *            --blockMs N (bells; default 1000)  --net (also compare the catalogue with the public ledger) */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { launchChrome } from './lib/cdp.mjs';
import { launchFirefox } from './lib/bidi.mjs';
import { Ledger } from './lib/ledger.mjs';
import * as worldLib from './lib/world.mjs';
const { standardSky } = worldLib;
import { startApp } from './lib/app.mjs';
import { Report } from './lib/report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SUITES = [
  ['assets', 'Art & assets', 'Every beast and hallow builds, measures, animates and compiles'],
  ['logic', 'Game logic', 'Catalogue, lore translator, realm mapping, formatting, action rules'],
  ['work', 'Proofs & daily work', 'Summoning, delving and brewing proved to the ledger’s rules; days kept and missed; ships sold away'],
  ['smoke', 'Smoke & stability', 'Every screen boots clean, draws a sky, throws nothing'],
  ['hold', 'The Hold', 'Roster ↔ isle parity, every beast selectable, card and rites, summoning'],
  ['raids', 'Raids on your hold', 'Who struck and what was taken, by name: the Chronicle, While you were away, the Defend alert'],
  ['brood', 'The Borrowed Brood', 'Three practice battles, replays and rotation without an oath'],
  ['hearth', 'Hearth Games', 'Nine daily games, host ownership, rotation and touch'],
  ['watch', 'Lantern Watch', 'Scout the coven and review mana aid'],
  ['rookery', 'The Rookery', 'Letters, beacons and Isle Whispers'],
  ['muster', 'Muster Bell', 'Join the watch and check the current raid'],
  ['eyrie', 'The Eyrie', 'Exchange beasts with a coven keeper'],
  ['oaths', 'Oath Book', 'Ranks, invitations and permissions'],
  ['pacts', 'Winter Pacts', 'Compare and review mana leases'],
  ['halls', 'Roads to the coven', 'Practice and every hall by desktop, tablet and phone'],
  ['bestiary', 'Bestiary', 'Every rune shows its beast and sheet'],
  ['skirmish', 'Skirmish', 'Both warbands drawn, reach and odds, the raid stepper'],
  ['atlas', 'Sky Atlas & Leyweave & Grimoire', 'Lists, search, cards, wells, sections'],
  ['chart', 'Atlas miniatures', 'A full chart, exact inventories, inspection, rebuilding and release'],
  ['flows', 'Player journeys', 'A fresh browser: prologue, oath, the Hold as its own, rites that queue'],
  ['path', 'The Warden’s Path', 'Guide, keyboard, motion and the final step'],
  ['clarity', 'Clarity & tongue', 'No ledger ids, no engine words, no undefined; names and glosses'],
  ['a11y', 'Accessibility & input', 'Names on controls, keyboard paths, dialogs, reduced motion'],
  ['responsive', 'Screens & devices', 'Desktop, laptop, tablet, phone portrait and landscape'],
  ['data', 'Data channels', 'The coven’s API through the relay, GRASS patching the sky, fallbacks to the node'],
  ['resilience', 'Resilience', 'Ledger down, slow, failing, unknown data, live feed drops'],
  ['perf', 'Performance & memory', 'Draw budgets, frame pacing, leaks across a long session'],
];

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? (args.splice(i, 1), true) : false; };
const opt = (n, d) => { const i = args.indexOf(n); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
if (flag('--list')) { for (const [n, p, d] of SUITES) console.log(`${n.padEnd(11)} ${p.padEnd(34)} ${d}`); process.exit(0); }
const headed = flag('--headed'), keep = flag('--keep'), net = flag('--net'), gpu = flag('--gpu');
const out = resolve(opt('--out', join(HERE, 'reports', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19))));
const appUrlOpt = opt('--app', null);
const blockMs = Number(opt('--blockMs', 1000));
const grep = opt('--grep', null);
// the browser under test: Chrome (the default, over CDP) or Firefox (over WebDriver BiDi)
const browserKind = opt('--browser', 'chrome');
const touch = flag('--touch');
const wanted = args.filter((a) => !a.startsWith('--'));
const unknown = wanted.filter((w) => !SUITES.some(([n]) => n === w));
if (unknown.length) { console.error('unknown suite(s): ' + unknown.join(', ')); process.exit(2); }
const chosen = SUITES.filter(([n]) => !wanted.length || wanted.includes(n));

mkdirSync(out, { recursive: true });
// a stray error in the rig itself is noted in the report, never allowed to end the run unreported
const strays = [];
process.on('unhandledRejection', (e) => { strays.push(String(e && e.stack || e).slice(0, 400)); console.error('  rig   unhandled: ' + String(e && e.message || e)); });
const report = new Report(out);
// Record a fatal startup error without suppressing Node's exit. The mock ledger's
// open listeners and clock would otherwise keep a broken job alive until timeout.
process.once('uncaughtExceptionMonitor', (error) => {
  report.add({ suite: 'runner', pillar: 'QA runner', name: 'Uncaught error', severity: 'S0', status: 'fail',
    message: String(error?.message || error), details: [error?.stack || ''], ms: Date.now() - report.started });
  report.write({ suites: chosen.map(([name]) => name) });
});
const ledger = new Ledger(null);
await ledger.start({ blockMs });
const app = appUrlOpt ? { url: appUrlOpt.replace(/\/?$/, '/'), stop: async () => {} } : await startApp({ lcdUrl: ledger.lcdUrl, wsUrl: ledger.wsUrl });
const browser = browserKind === 'webkit' ? await (await import('./lib/webkit.mjs')).launchWebKit({headed,mobile:touch}) : browserKind === 'firefox' ? await launchFirefox({ headed }) : await launchChrome({ headed, gpu });
browser.kind ||= browserKind;
console.log(`proving ground · ledger ${ledger.lcdUrl} · game ${app.url} · ${browser.version} · report ${out}`);

let failedToLoad = 0;
for (const [name, pillar] of chosen) {
  // Tests within one suite can share a journey. Across suites the clock
  // must start fresh: ageing a summon can broadcast a proof on sign-in,
  // and a previous raid makes the Chronicle look up a foe's profile.
  const sky = standardSky(ledger.lcdUrl);
  sky.w.anyAddressPlayer = sky.me.pid;
  ledger.reset(sky.w);
  const ctx = { browser, app, ledger, sky, report, out, net, worldLib, async newPage(o) { const page = await browser.newPage(o); page.touchInput = touch; return page; } };
  const suite = report.suite(name, pillar);
  if (grep) { const re = new RegExp(grep, 'i'), all = suite.test.bind(suite); suite.test = (n, sev, fn) => (re.test(n) ? all(n, sev, fn) : Promise.resolve('skip')); }
  try { const mod = await import(join(HERE, 'suites', name + '.mjs')); await mod.default(suite, ctx); }
  catch (e) { failedToLoad++; report.add({ suite: name, pillar, name: '(suite)', severity: 'S0', status: 'fail', message: 'the suite itself failed: ' + e.message, details: [e.stack], ms: 0 }); }
  if (app.alive && !app.alive()) { report.note('the game server died during ' + name + ': ' + app.logs().slice(-600).replace(/\n/g, ' | ')); break; }
}
if (app.logs && /error|Error/.test(app.logs())) report.note('game server log: ' + app.logs().split('\n').filter((l) => /error/i.test(l)).slice(-5).join(' | '));
if (strays.length) report.note(`the rig itself hit ${strays.length} stray error(s): ` + strays.slice(0, 3).join(' | '));
const s = report.write({ app: app.url, chrome: browser.version, ledger: ledger.lcdUrl, suites: chosen.map(([n]) => n) });
console.log(`\n${s.pass} passed · ${s.fail} failed (${s.blocking} blocking) · ${s.warn} with findings · ${s.skip} skipped · ${(s.ms / 1000).toFixed(0)}s\nreport: ${out}/report.md`);
if (!keep) { await browser.close(); await app.stop(); await ledger.stop(); }
else console.log(`kept running: game ${app.url} ledger ${ledger.lcdUrl}`);
process.exit(s.blocking || failedToLoad ? 1 : 0);
