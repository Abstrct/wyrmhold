import type { Action, Game, Hearth, Run } from './game.ts';

// The same dawn, even on opposite sides of the sea. Bump this whenever
// a change to a rule, input or random draw would invalidate old echoes.
const edition = 1;
export const dawn = () => new Date().toISOString().slice(0,10);
export function seed(slug: string, day: string) {
  let state = 2166136261;
  for (const ch of [edition, slug, day].join('/')) state = Math.imul(state ^ ch.charCodeAt(0), 16777619);
  return () => {
    let n = state = (state + 0x6d2b79f5) | 0;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

type Move = [number, Action['kind'], number, number, string];
export type Tape = Move[];
const limit = 8500;

export function session(game: Game, slug: string, day: string, art: Omit<Hearth,'random'>, echo?: Tape) {
  const run: Run = game.create({ ...art, random:seed(slug,day) });
  const moves: Tape = [];
  let frame = 0, next = 0;
  let pending: Action | undefined;
  function flush() {
    if (!pending) return;
    const {kind,x,y,key} = pending;
    if (moves.length <= limit) moves.push([frame,kind,x,y,key]);
    run.input(pending);
    pending = undefined;
  }
  return {
    run,
    input(a: Action) {
      if (echo) return;
      // Quantise before the first run too. All pointers share one board.
      const { kind, key } = a, x = Math.round(a.x), y = Math.round(a.y);
      // Retain just the last aim point each tick, on both the original
      // run and replay. Never discard a tap, lift or change of grip.
      if (kind!=='move') flush();
      pending = {kind,x,y,key};
      if (kind!=='move') flush();
    },
    step() {
      flush();
      if (echo) while (echo[next]?.[0] === frame) {
        const [,kind,x,y,key] = echo[next++];
        run.input({kind,x,y,key});
      }
      run.step();
      frame++;
    },
    tape: () => moves.length <= limit ? moves : undefined,
  };
}

interface Mark { score: number; stars: number }
interface RecordBook { best: number; today?: Mark; attempts: number; day: string }
const validNumber = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
const key = (warden: string, slug: string) => ['wyrmhold.hearth',edition,warden,slug].join('.');
function read(name: string) {
  try { return JSON.parse(localStorage.getItem(name) || 'null'); } catch { return null; }
}
export function record(warden: string, slug: string, day: string): RecordBook {
  const saved = warden && read(key(warden,slug));
  const today = saved?.day === day && validNumber(saved.today?.score) && validNumber(saved.today.stars) &&
    saved.today.stars <= 3 && validNumber(saved.attempts);
  return { day, best:validNumber(saved?.best) ? saved.best : 0, attempts:today ? saved.attempts : 0,
    today:today ? saved.today : undefined };
}
export function save(warden: string, slug: string, day: string, {score,stars}: Mark, tape?: Tape) {
  const book = record(warden,slug,day);
  // A finish after midnight belongs to its original day. Never overwrite
  // a newer day's result set in another tab.
  const name = key(warden,slug);
  const won = !book.today || score > book.today.score || (score === book.today.score && stars > book.today.stars);
  book.attempts++;
  if (won) book.today = {score,stars};
  book.best = Math.max(book.best,score);
  let stored = false, kept = false;
  try {
    const newer = read(name);
    if (newer?.day > day) {
      if (validNumber(newer.best) && score > newer.best) localStorage.setItem(name,JSON.stringify({...newer,best:score}));
    } else {
      if (won) localStorage.removeItem(name+'.echo');
      localStorage.setItem(name,JSON.stringify(book));
      stored = true;
      if (won && tape) {
        localStorage.setItem(name+'.echo',JSON.stringify({day,score,tape}));
        kept = true;
      }
    }
  } catch { /* Play works even in private browsing or with a full vault. */ }
  return { book, won, stored, kept };
}
export function recall(warden: string, slug: string, book: RecordBook, game: Game): Tape | undefined {
  const echo = read(key(warden,slug)+'.echo');
  if (!book.today || echo?.day !== book.day || echo.score !== book.today.score) return;
  const tape = echo.tape;
  if (!Array.isArray(tape) || tape.length > limit) return;
  let last = 0;
  for (const a of tape) {
    if (!Array.isArray(a) || a.length !== 5) return;
    const [t,kind,x,y,k] = a;
    if (!validNumber(t) || t < last || !validNumber(x) || x > 600 || !validNumber(y) || y > 600) return;
    if (kind === 'press' || kind === 'release') {
      if (!game.controls.some(c => c.id === k)) return;
    } else if (!['down','move','up','cancel'].includes(kind) || k !== '') return;
    last = t;
  }
  return tape;
}
