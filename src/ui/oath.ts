/* The Oath: binding a soulstone (the wallet), keeping its soul-words, swearing to a coven (guild
 * signup through the guild's signer) and seeking an isle (MsgPlanetExplore) — and, once sworn, the
 * soulstone itself: its address, its soul-words, and forgetting it. Keys never leave this tab. */
import './oath.css';
import { h, clear, confirmBox, toast, keepFocus, holdFocus } from '../core/dom';
import { ROUTE_EVENT, go, here } from '../core/nav';
import { wallet } from '../wallet/wallet';
import { enlist, enlisting, retryEnlist } from '../game/enlist';
import { explore } from '../game/onboard';
import { guilds, guildsNow, DEFAULT_GUILD, type GuildEntry } from '../guild/directory';
import { covenColor, covenName, speak } from '../lore';
import { portrait } from './portrait';
import { icon, ICON, sigil } from './frame';
import { empire } from '../game/empire';
import { txq } from '../wallet/queue';
import { claimJob, releaseClaim } from '../core/claims';

let open: HTMLElement | null = null;

const STEPS = ['Soulstone', 'Soul-words', 'Coven', 'Isle'];
const FIRST = ['Ash', 'Bran', 'Cael', 'Dun', 'Eir', 'Fen', 'Gal', 'Hal', 'Isen', 'Kes', 'Lor', 'Mor', 'Nym', 'Oss', 'Ryn', 'Sel', 'Tor', 'Vael', 'Wyn', 'Yr'];
const LAST = ['wen', 'noc', 'ric', 'dra', 'mir', 'eth', 'is', 'an', 'ora', 'ith', 'yn', 'os', 'ael', 'ek'];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const short = (t: string) => (t.length > 96 ? t.slice(0, 93).replace(/\s+\S*$/, '') + '…' : t);
/** A coven by the name it publishes, when the directory has been read. */
const covenOf = (id: string) => covenName(id, guildsNow()?.find((g) => g.id === id)?.meta?.name);

/** A ring of sparks thrown off the sigil when the oath is sworn. */
function sparks() {
  const burst = h('div', { class: 'path-burst sworn-burst', 'aria-hidden': 'true' });
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2, d = 80 + Math.random() * 110;
    burst.append(h('i', { style: { '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d * 0.7}px`, animationDelay: `${120 + Math.random() * 220}ms` } as unknown as Record<string, string> }));
  }
  return burst;
}

/** Why a name won't do, or '' when it will. */
function nameProblem(n: string) {
  if (!n) return 'empty';
  if (/[^A-Za-z0-9_-]/.test(n)) return 'Use A–Z, a–z, 0–9, - or _. Leave out accents.';
  if (n.length < 3) return 'At least 3 characters';
  if (n.length > 20) return 'At most 20 characters';
  return '';
}

/** `start: 'words'` opens straight onto the soul-words (the top bar's reminder). */
export function openOath(start?: unknown) {
  if (open) return;
  const body = h('div');
  const veil = h('div', { class: 'veil', onclick: (e: Event) => { if (e.target === veil) close(); } },
    h('section', { class: 'scroll soulstone', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'oath-title' }, body));
  open = veil;
  document.body.append(veil);
  let offs: (() => unknown)[] = [];
  function close() {
    if (open !== veil) return;
    open = null;
    offs.forEach((f) => f());
    if (seekClaim) releaseClaim(seekClaim);
    veil.remove();
    window.removeEventListener(ROUTE_EVENT, close);
  }

  let mode: 'choose' | 'speak' | 'keep' | 'coven' | 'words' | 'pass' = start === 'words' ? 'words' : 'choose';
  let passNext: 'keep' | 'words' | 'choose' | 'speak' | 'coven' | 'pass' = 'words';
  let name = '';
  let coven = '';
  let covens: GuildEntry[] | null = null;
  let loadingCovens = false;
  let browsingCovens = false;
  let revealed = '';
  let revealing = false;
  let busy = false;
  let sworeHere = false;
  let checkingIsle = false;
  let sparked = false;
  let detailsOpen = false;
  let passTyped = ''; // survives the ledger repainting the dialog mid-typing
  let swearErr = '', speakErr = '', passErr = '';
  let ticked = false;
  let spoken = '';
  let seekClaim = '';   // the isle rite, whose failure this dialog tells while it is open

  const head = (eyebrow: string, title: string) => h('div', { class: 'row between oath-head' },
    h('div', null, h('p', { class: 'eyebrow' }, eyebrow), h('h2', { id: 'oath-title', tabindex: '-1' }, title)),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon(ICON.close)));

  /** Where this step sits on the road: 0 soulstone, 1 soul-words, 2 coven, 3 isle. */
  const road = (at: number, running = false) => h('ol', { class: 'stepper oath-steps', 'aria-label': 'Steps of the oath' },
    ...STEPS.map((t, i) => h('li', { class: i < at ? 'done' : i === at ? (running ? 'run' : 'now') : '', 'aria-label': t, 'aria-current': i === at ? 'step' : null },
      h('span', { class: 'n' }, i < at ? '✓' : String(i + 1)), h('span', { class: 't' }, t))));

  async function reveal(next: typeof mode, passphrase?: string) {
    if (revealing) return;
    // a passphrase-sealed soulstone asks for it before it speaks its words
    if (!wallet.deviceSealed && passphrase == null) { passNext = next; mode = 'pass'; passErr = ''; queueMicrotask(paint); return; }
    revealing = true;
    try { revealed = await wallet.revealPhrase(passphrase ?? ''); mode = next; passErr = ''; }
    catch (e) { if (mode === 'pass') passErr = speak((e as Error).message); else toast((e as Error).message, 'enemy'); }
    revealing = false; paint();
  }

  /** The twenty-four words, a copy button, and a promise the warden must make before moving on. */
  function wordsPanel(doneLabel: string, onDone: () => void, later?: () => void) {
    const kept = h('input', { type: 'checkbox', id: 'kept', checked: ticked }) as HTMLInputElement;
    const go = h('button', { type: 'button', class: 'btn gold', disabled: !ticked, onclick: () => { ticked = false; wallet.markBackedUp(); onDone(); } }, doneLabel, icon(ICON.arrow, 16)) as HTMLButtonElement;
    kept.onchange = () => { ticked = kept.checked; go.disabled = !ticked; };
    const words = revealed.split(' ');
    return [
      h('p', { style: { marginTop: '14px' } }, `These ${words.length} soul-words are the only way back to your warden if this browser forgets you. Write them down in order, on paper, somewhere safe.`),
      h('div', { class: 'words', 'data-raw': '' }, ...words.map((w, i) => h('span', null, h('i', null, String(i + 1)), w))),
      h('p', { class: 'warn-line' }, icon(ICON.warn, 15), 'Anyone who reads these can take everything. Wyrmhodl will never ask for them.'),
      h('div', { class: 'row', style: { marginTop: '10px', gap: '8px' } },
        h('button', { type: 'button', class: 'btn small', onclick: () => {
          navigator.clipboard?.writeText(revealed).then(() => toast('Copied. Paste them somewhere private, then copy something else over them.', 'player', 5000), () => toast('This browser would not copy. Write them by hand.', 'warn'));
        } }, 'Copy the words')),
      h('label', { class: 'check', for: 'kept' }, kept, h('span', null, 'I have written them down somewhere safe')),
      h('div', { class: 'row between', style: { marginTop: '14px' } },
        later ? h('button', { type: 'button', class: 'btn ghost small', onclick: later }, 'Remind me later') : h('span'),
        go),
    ];
  }

  async function loadCovens(fresh = false) {
    if (loadingCovens || (covens && !fresh)) return;
    loadingCovens = true;
    covens = null;
    if (fresh) paint();
    // The directory also lists covens with no reachable signup service. Keep
    // their names in the world, but don't invite a new warden to swear to one.
    const directory = await guilds({ fresh }).catch(() => []);
    covens = directory.filter((g) => g.services?.guild_api)
      .sort((a, b) => Number(b.id === DEFAULT_GUILD) - Number(a.id === DEFAULT_GUILD));
    coven = covens[0]?.id || '';
    loadingCovens = false;
    paint();
  }

  function covenPicker(onPick: () => void) {
    loadCovens();
    if (!covens) return h('p', { class: 'italic' }, 'Reading the covens from the ledger…');
    if (!covens.length) return h('div', { class: 'stack' },
      h('p', { class: 'muted', role: 'status' }, 'No coven can take your oath right now. Your name will stay here while you try again.'),
      h('button', { type: 'button', class: 'btn small', onclick: () => void loadCovens(true) }, 'Check again'));
    // Keep short lists visible. A large directory should cost a tap to browse,
    // without making everyone scroll through it to reach the terms of the oath.
    const summary = h('summary', { 'data-key': 'coven-picker', 'aria-describedby': 'oath-coven-label' });
    const list = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': 'Covens' });
    const directory = covens.length > 3
      ? h('details', { class: 'oath-directory', open: browsingCovens }, summary, list) : null;
    function finishPicking() {
      if (!directory) return;
      directory.open = browsingCovens = false;
      summary.focus({ preventScroll: true });
      summary.scrollIntoView({ block: 'nearest' });
    }
    function select(id: string) {
      coven = id;
      draw();
      onPick();
    }
    const gem = (id: string) => h('span', { class: 'gem', style: { background: covenColor(id), boxShadow: `0 0 12px ${covenColor(id)}` } });
    const choices = covens.map((g) => {
      const nm = covenName(g.id, g.meta?.name);
      return h('button', { type: 'button', role: 'radio', 'data-key': g.id, class: 'choice', onclick: () => { select(g.id); finishPicking(); } },
        h('span', { class: 'row' }, gem(g.id),
          // each coven's own words about itself, when it has published some
          // shown only when it reads true as written: the word-swapper would garble a coven's own sentence
          h('span', null, nm, g.meta?.description && speak(g.meta.description) === g.meta.description ? h('small', null, short(g.meta.description)) : '')),
        g.id === DEFAULT_GUILD ? h('span', { class: 'rec' }, 'Good for a first oath') : null);
    });
    list.append(...choices);
    const draw = () => {
      for (const b of choices) {
        const selected = coven === b.dataset.key;
        b.classList.toggle('on', selected);
        b.setAttribute('aria-checked', String(selected));
        b.tabIndex = selected ? 0 : -1;
      }
      const current = covens?.find(g => g.id === coven);
      if (directory && current) {
        summary.replaceChildren(gem(current.id),
          h('span', null, covenName(current.id, current.meta?.name),
            current.id === DEFAULT_GUILD ? h('small', null, 'Good for a first oath') : null),
          h('span', { class: 'coven-change' }, h('span', null, 'Change'), h('span', null, 'Done'), icon('M6 9l6 6 6-6', 16)));
      }
    };
    list.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      const index = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1
        : (choices.indexOf(e.target as HTMLButtonElement) + step + choices.length) % choices.length;
      select(choices[index].dataset.key!);
      choices[index].focus();
    });
    directory?.addEventListener('toggle', () => {
      if (!directory.isConnected || browsingCovens === directory.open) return;
      browsingCovens = directory.open;
      if (browsingCovens) {
        summary.scrollIntoView({ block: 'start' });
        choices.find(b => b.tabIndex === 0)?.focus();
      }
    });
    directory?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && directory.open) {
        e.preventDefault();
        e.stopPropagation();
        finishPicking();
      }
    });
    draw();
    return directory || list;
  }

  async function swear() {
    const g = covens?.find((c) => c.id === coven);
    if (!g || nameProblem(name)) return;
    busy = true; swearErr = ''; paint();
    try { await enlist(name, g.id, covenName(g.id, g.meta?.name)); sworeHere = true; }
    catch (e) { swearErr = speak((e as Error).message); }
    busy = false; paint();
  }

  // The ledger can repaint this at any moment: keep the caret where the warden left it.
  let title = '';
  function paint() {
    if (!veil.isConnected) return;
    const was = document.activeElement;
    const at = was instanceof HTMLInputElement || was instanceof HTMLTextAreaElement ? was : null;
    const keep = at && body.contains(at) && at.id ? { id: at.id, s: at.selectionStart, e: at.selectionEnd } : null;
    // the ledger redraws this dialog every few bells: a focused button ("Enter your Hold") keeps its focus,
    // or a keyboard press lands on nothing (a screen-reader player found it dead)
    keepFocus(body, draw);
    const heading = body.querySelector<HTMLElement>('#oath-title');
    const next = heading?.textContent || '';
    if (title && next !== title) {
      // "Next" is at the foot of the previous scroll. Start the new step
      // at the top, with the cursor in its field when there is one.
      body.parentElement!.scrollTop = 0;
      (body.querySelector<HTMLElement>('input:not([type=checkbox]), textarea, button.choice') || heading)?.focus({ preventScroll: true });
    }
    title = next;
    const back = keep && document.getElementById(keep.id);
    if (back instanceof HTMLInputElement || back instanceof HTMLTextAreaElement) { back.focus({ preventScroll: true }); try { back.setSelectionRange(keep!.s, keep!.e); } catch { /* not a text field */ } }
  }

  function draw() {
    clear(body);
    const a = wallet.active;
    const job = enlisting.current;

    if (mode === 'words' && revealed && wallet.unlocked) {
      body.append(head('Your soulstone', 'Keep your soul-words'),
        ...(wallet.backedUp
          ? [h('div', { class: 'words', 'data-raw': '' }, ...revealed.split(' ').map((w, i) => h('span', null, h('i', null, String(i + 1)), w))),
            h('div', { class: 'row end', style: { marginTop: '16px' } }, h('button', { type: 'button', class: 'btn', onclick: () => { revealed = ''; mode = 'choose'; paint(); } }, 'Hide the soul-words'))]
          : wordsPanel('Done', () => { revealed = ''; mode = 'choose'; paint(); toast('Soul-words kept. Your warden is safe.', 'player'); })));
      return;
    }
    if (mode === 'pass' && wallet.unlocked) {
      const pass = h('input', { type: 'password', id: 'pass-words', autocomplete: 'current-password', value: passTyped, oninput: (e: Event) => { passTyped = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
      body.append(head('Your soulstone', 'Speak your passphrase'),
        h('p', null, 'Your soul-words are sealed under your passphrase. Speak it to see them.'),
        h('div', { class: 'field' }, h('label', { for: 'pass-words' }, 'Passphrase'), pass),
        passErr ? h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, passErr)) : '',
        h('div', { class: 'row between', style: { marginTop: '16px' } },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => { mode = 'choose'; passErr = ''; passTyped = ''; paint(); } }, 'Back'),
          h('button', { type: 'button', class: 'btn gold', onclick: () => { const v = pass.value; passTyped = ''; void reveal(passNext, v); } }, 'Show the words')));
      return;
    }
    if (mode === 'words' && !revealed && wallet.unlocked) { void reveal('words'); body.append(head('Your soulstone', 'Keep your soul-words'), h('p', { class: 'italic' }, 'Reading the words…')); return; }

    // Sworn in this very dialog: a finish line, not a ledger entry.
    if (sworeHere && (a?.playerId || job?.status === 'done')) {
      enlisting.reported();
      const guildName = job?.guildName || covenOf(coven);
      // The scribe writing the warden in is not the isle: that is a rite of its own, a few bells later.
      if (!empire.commander?.planetId) {
        const seek = txq.jobs.filter((j) => a?.playerId && j.playerId === a.playerId && j.msgs.some((m) => /MsgPlanetExplore$/.test(m.typeUrl))).pop();
        const readFailed = job?.status === 'failed' && job.playerId === a?.playerId;
        const failed = readFailed ? job : seek?.status === 'failed' ? seek : null;
        if (seek && !failed) claimJob(seekClaim = seek.id);
        body.append(head('The Oath is sworn', readFailed ? 'Check for your isle' : failed ? 'No isle yet' : 'Seeking your isle…'),
          road(3, !failed),
          h('p', null, `${job?.name || name}, ${guildName} has written you into the ledger. ` + (failed ? '' : 'Now the sky is finding you a fresh isle, where your Elder Wyrm will stir. This takes a few moments.')),
          failed ? h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, speak(failed.error || 'the ledger refused'))) : '',
          h('div', { class: 'row end', style: { marginTop: '12px' } }, failed
            ? h('button', { type: 'button', class: 'btn gold', disabled: checkingIsle, onclick: async () => {
              if (!a?.playerId || checkingIsle) return;
              if (readFailed) { retryEnlist(); return; }
              checkingIsle = true;
              paint();
              try {
                const sent = await explore(a.index, a.playerId, () => veil.isConnected && wallet.active?.playerId === a.playerId);
                if (!sent) void empire.refresh(a.playerId);
              } catch (e) { toast((e as Error).message, 'warn'); }
              finally { checkingIsle = false; if (veil.isConnected) paint(); }
            } }, checkingIsle ? 'Checking your isle…' : readFailed ? 'Check for an isle again' : 'Seek an isle again')
            : h('button', { type: 'button', class: 'btn ghost small', onclick: close }, 'Look around while it finishes')));
        return;
      }
      body.append(head('The Oath is sworn', 'Your isle awaits'),
        road(4),
        h('div', { class: 'sworn' }, sigil(64)),
        h('p', { style: { textAlign: 'center' } }, `${job?.name || name}, ${guildName} has written you into the ledger. Your Elder Wyrm stirs on a fresh isle, waiting for you.`),
        h('button', { type: 'button', class: 'btn gold block', style: { marginTop: '16px', minHeight: '52px' }, onclick: () => {
          // the Hold plays the hatching for a warden who arrives straight from their oath
          try { sessionStorage.setItem('wyrmhold.hatch', '1'); } catch { /* no ceremony then */ }
          close();
          // already on the Hold: the hash will not change, so ask the router to build it afresh
          go('/hold', { again: true });
        } }, 'Enter your Hold', icon(ICON.arrow, 18)),
        !wallet.backedUp ? h('p', { class: 'warn-line', style: { marginTop: '14px' } }, icon(ICON.warn, 15), 'You have not kept your soul-words yet. ',
          h('button', { type: 'button', class: 'linkish', onclick: () => void reveal('words') }, 'Keep them now')) : '');
      // the sparks fly once, from the dialog itself, so the ledger repainting the panel cannot cut them short
      if (!sparked) {
        sparked = true;
        requestAnimationFrame(() => {
          const sg = body.querySelector('.sworn svg'), sec = body.parentElement;
          if (!sg || !sec) return;
          const a2 = sg.getBoundingClientRect(), b2 = sec.getBoundingClientRect(), burst = sparks();
          sec.style.position = 'relative';
          Object.assign(burst.style, { left: `${a2.left - b2.left + a2.width / 2}px`, top: `${a2.top - b2.top + sec.scrollTop + a2.height / 2}px` });
          sec.append(burst);
          setTimeout(() => burst.remove(), 2000);
        });
      }
      return;
    }

    if (job && job.status !== 'done' && !(a?.playerId)) {
      enlisting.reported();
      body.append(head('The oath is being sworn', job.status === 'failed' ? 'The oath faltered' : `Welcome, ${job.name}`),
        road(3, job.status !== 'failed'),
        h('p', null, `${job.guildName} is writing you into the ledger and finding you an isle. This takes about a minute, and it carries on if you close this.`),
        h('ol', { class: 'stack', style: { paddingLeft: '20px', color: 'var(--ink-2)' } }, ...job.steps.map((s) => h('li', null, speak(s)))),
        job.status === 'failed'
          ? h('div', { class: 'stack' }, h('p', { style: { color: 'var(--ember-ink)' } }, speak(job.error || '')), h('button', { type: 'button', class: 'btn gold', onclick: () => retryEnlist() }, 'Try the oath again'))
          : h('div', { class: 'row end', style: { marginTop: '12px' } }, h('button', { type: 'button', class: 'btn ghost small', onclick: close }, 'Look around while it finishes')));
      return;
    }

    if (wallet.state === 'locked') {
      const pass = h('input', { type: 'password', id: 'pass', autocomplete: 'current-password', value: passTyped, oninput: (e: Event) => { passTyped = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
      body.append(head('Your soulstone is sealed', 'Speak the passphrase'),
        h('div', { class: 'field' }, h('label', { for: 'pass' }, 'Passphrase'), pass),
        h('div', { class: 'row end', style: { marginTop: '16px' } }, h('button', { type: 'button', class: 'btn gold', onclick: async () => {
          try { await wallet.unlock(pass.value); passTyped = ''; } catch (e) { toast((e as Error).message, 'enemy'); }
        } }, 'Unseal')));
      return;
    }

    if (wallet.unlocked && a?.playerId) {
      loadCovens(); // for the coven's published name
      body.append(head('Your soulstone', a.label && a.label !== 'Commander' ? a.label : 'Warden'),
        h('dl', { class: 'facts' },
          h('div', null, h('dt', null, 'Coven'), h('dd', null, covenOf(empire.commander?.guildId || ''))),
          h('div', null, h('dt', null, 'Soul-words'), h('dd', { style: { color: wallet.backedUp ? 'var(--verdigris)' : 'var(--ember-ink)' } }, wallet.backedUp ? 'Kept safe' : 'Not kept yet'))),
        h('div', { class: 'row', style: { marginTop: '18px' } },
          h('button', { type: 'button', class: wallet.backedUp ? 'btn' : 'btn gold', onclick: () => void reveal('words') }, wallet.backedUp ? 'Show my soul-words' : 'Keep my soul-words'),
          here() === '/hold' ? null : h('a', { class: 'btn ghost', href: '/hold', onclick: close }, 'Go to my Hold')),
        h('details', { class: 'more', open: detailsOpen, ontoggle: (e: Event) => { detailsOpen = (e.target as HTMLDetailsElement).open; } }, h('summary', null, 'Details and more'),
          h('dl', { class: 'facts' },
            h('div', null, h('dt', null, 'Warden mark'), h('dd', { class: 'mono' }, a.playerId)),
            h('div', null, h('dt', null, 'Isle mark'), h('dd', { class: 'mono' }, empire.commander?.planetId || 'none yet')),
            h('div', { style: { gridColumn: '1/-1' } }, h('dt', null, 'Soulstone mark'), h('dd', { class: 'mono', style: { fontSize: '13px' } }, '…' + a.address.slice(-12)))),
          h('button', { type: 'button', class: 'btn ghost small', style: { marginTop: '14px', color: 'var(--ember-ink)' }, onclick: async () => {
            // the most dangerous button in the game: a young player once pressed it to "start fresh". The safe choice is
            // the bright one, and the words say what is lost, plainly
            const kept = wallet.backedUp;
            const text = kept
              ? ['Your warden, its isle and its beasts leave this browser. They come back only if you speak your soul-words again.', 'This does not start a new game for them: it only lets them go from here.']
              : ['You have not kept your soul-words. Forget this soulstone and your warden, its isle and its beasts are lost for good: no one can bring them back.', 'Keep your soul-words first, if you may ever want them again.'];
            if (await confirmBox('Forget this soulstone?', text, kept ? 'Forget it' : 'Forget it and lose my warden', 'enemy', { safeFirst: true, stay: 'Keep my warden' })) { wallet.forget(); close(); }
          } }, 'Forget this soulstone')));
      return;
    }

    // Bound but unsworn: a soulstone whose words were never shown goes there first.
    if (wallet.unlocked && !a?.playerId) {
      if (mode === 'choose') mode = !wallet.backedUp && wallet.deviceSealed ? 'keep' : 'coven';
      else if (mode === 'speak') mode = 'coven';
    }

    if (mode === 'choose') {
      body.append(h('div', { class: 'oath-road' }, head('The Oath', 'Bind your soulstone'), road(0)),
        h('div', { class: 'stone-intro' }, portrait('soulstone', 68), h('p', null, 'Your soulstone seals your rites and stays in this browser. Keep its secret words to bring your warden to another device.')),
        h('div', { class: 'stack oath-start' },
          h('button', { type: 'button', class: 'choice', disabled: busy, onclick: async () => {
            busy = true; paint();
            try { if (wallet.state === 'empty') await wallet.createInstant(); revealed = await wallet.revealPhrase(''); mode = 'keep'; }
            catch (e) { toast((e as Error).message, 'enemy', 6000); }
            busy = false; paint();
          } },
            h('span', null, busy ? 'Forging…' : 'I’m new. Let me forge a soulstone', h('small', null, 'Start a new warden on this device'))),
          h('button', { type: 'button', class: 'choice', onclick: () => { mode = 'speak'; paint(); } },
            h('span', null, 'Return to my warden', h('small', null, 'Speak my soul-words to restore a soulstone')))));
      return;
    }

    if (mode === 'speak') {
      const words = h('textarea', { id: 'words', autocomplete: 'off', placeholder: 'twelve or twenty-four words, in order', value: spoken, oninput: (e: Event) => { spoken = (e.target as HTMLTextAreaElement).value; } }) as HTMLTextAreaElement;
      // h() skips false props: switch off spellcheck (which may send text off-device) and autocorrect by hand
      words.spellcheck = false; words.setAttribute('spellcheck', 'false'); words.setAttribute('autocapitalize', 'off'); words.setAttribute('autocorrect', 'off');
      body.append(head('The Oath', 'Speak your soul-words'),
        road(0),
        h('p', null, 'Speak the words in order and your warden wakes exactly as you left them: the same isle, the same beasts, the same alpha.'),
        h('div', { class: 'field' }, h('label', { for: 'words' }, 'Soul-words'), words),
        speakErr ? h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, speakErr)) : '',
        h('div', { class: 'row between', style: { marginTop: '16px' } },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => { mode = 'choose'; speakErr = ''; paint(); } }, 'Back'),
          h('button', { type: 'button', class: 'btn gold', disabled: busy, onclick: async () => {
            busy = true; paint();
            try { await wallet.createInstant(words.value); spoken = ''; speakErr = ''; wallet.markBackedUp(); await wallet.resolvePlayers(); toast('Your soulstone wakes.', 'player'); mode = 'coven'; }
            catch (e) { speakErr = speak((e as Error).message); }
            busy = false; paint();
          } }, busy ? 'Listening…' : 'Bind it')));
      return;
    }

    if (mode === 'keep') {
      if (!revealed) { void reveal('keep'); body.append(head('The Oath', 'Keep your soul-words'), road(1), h('p', { class: 'italic' }, 'Reading the words…')); return; }
      body.append(head('The Oath', 'Keep your soul-words'), road(1),
        ...wordsPanel('Next: choose a coven', () => { revealed = ''; mode = 'coven'; paint(); }, () => { revealed = ''; mode = 'coven'; paint(); }));
      return;
    }

    // coven (soulstone bound, no warden yet)
    const rule = h('p', { class: 'rule', id: 'name-rule', role: 'status' });
    const sworn = h('button', { type: 'button', class: 'btn gold block oath-submit', onclick: swear });
    const check = () => {
      const why = nameProblem(name);
      rule.className = 'rule' + (why && why !== 'empty' ? ' bad' : !why ? ' ok' : '');
      nameIn.setAttribute('aria-invalid', String(!!why && why !== 'empty'));
      const hint = why === 'empty' ? '3–20 characters. Spaces become _' : why || '✓ A fine name';
      if (rule.textContent !== hint) rule.textContent = hint;
      sworn.disabled = busy || !coven || !!why;
      sworn.textContent = busy ? 'Swearing…' : !coven ? 'Choose a coven' : why ? 'Name your warden' : 'Swear the oath and seek my isle';
    };
    const nameIn = h('input', { id: 'warden-name', value: name, maxLength: 20, autocomplete: 'nickname', placeholder: 'e.g. Ashwen', 'aria-describedby': 'name-rule', oninput: (e: Event) => {
      const el = e.target as HTMLInputElement;
      const fixed = el.value.replace(/\s/g, '_');
      if (fixed !== el.value) { const at = el.selectionStart; el.value = fixed; el.setSelectionRange(at, at); }
      name = fixed; check();
    } }) as HTMLInputElement;
    const roll = h('button', { type: 'button', class: 'btn small', title: 'Suggest a name', onclick: () => { name = pick(FIRST) + pick(LAST); nameIn.value = name; check(); } }, 'Suggest one');
    body.append(h('div', { class: 'oath-road' }, head('The Oath', 'Name your warden'), road(2)),
      h('div', { class: 'oath-enlist' },
        h('div', { class: 'field' }, h('label', { for: 'warden-name' }, 'Your warden’s name'), h('div', { class: 'row oath-name' }, nameIn, roll), rule),
        h('div', { class: 'oath-coven' },
          h('p', { class: 'label', id: 'oath-coven-label' }, 'Choose a coven', covens && covens.length > 3 ? ' · ' + covens.length + ' open' : ''),
          h('p', { class: 'muted' }, 'Your coven shares mana for your first rites.'),
          covenPicker(check))),
      // the time it takes, said once and plainly before the oath (players learned it too late, 2026-10-13)
      h('p', { class: 'muted oath-time' },
        'Beasts take minutes to an hour or so to summon, even while Wyrmhodl is closed. Wildroot takes days. Wake your Delver and Cauldron once a day for a few minutes of chanting each. Brew your wildroot before raiders steal it. While open, Wyrmhodl chants with this device’s spare strength, which can warm a phone.'),
      sworn,
      // a refusal is told under the button that asked
      swearErr ? h('p', { class: 'inline-err', role: 'alert' }, icon(ICON.warn, 15), h('span', null, swearErr)) : '');
    check();
  }
  // empire.onChange calls back at once: wire listeners only after the state above exists.
  offs = [wallet.onChange(() => paint()), enlisting.onChange(() => paint()), empire.onChange(() => {
    // This step has no live empire data. Keep the native keyboard and expanded list in place.
    if (!body.querySelector('#warden-name')) paint();
  }), txq.onChange(() => { if (sworeHere) paint(); })];
  // A second confirmation, such as Forget, owns Escape while it is open.
  holdFocus(veil, body.querySelector('input:not([type=checkbox]), textarea, button.choice, .btn.gold'), close);
  window.addEventListener(ROUTE_EVENT, close);
}
