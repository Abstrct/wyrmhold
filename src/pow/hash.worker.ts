/* One hashing thread. Searches nonces for one challenge at a time and reports each proof that beats the
 * best the engine holds (a lower score), plus a hash count a few times a second. */
import { Hasher, nonceText } from './sha';

type In = { type: 'start'; taskId: string; challenge: string; hi: number; lo: number } | { type: 'floor'; taskId: string; hi: number; lo: number } | { type: 'stop' };

let taskId = '';
let token = 0;
// the score to beat, as two words
let tHi = 0, tLo = 0;
const BATCH = 40_000;

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  // another thread, or the GPU, found a better one: nothing above it is worth a word
  if (m.type === 'floor') { if (m.taskId === taskId && (m.hi < tHi || (m.hi === tHi && m.lo < tLo))) { tHi = m.hi; tLo = m.lo; } return; }
  token++;
  if (m.type === 'stop') { taskId = ''; return; }
  taskId = m.taskId; tHi = m.hi; tLo = m.lo;
  void run(token, new Hasher(m.challenge));
};

async function run(my: number, h: Hasher) {
  // a random high word per thread and per start: no two ever walk the same nonces
  const nHi = crypto.getRandomValues(new Uint32Array(1))[0];
  let nLo = 0, count = 0, lastReport = performance.now();
  while (my === token) {
    let left = BATCH;
    while (left > 0) {
      const n = h.scan(nHi, nLo, left, tHi, tLo);
      if (n > 0) { tHi = h.hi; tLo = h.lo; post({ type: 'found', taskId, nonce: nonceText(nHi, nLo + n - 1) }); }
      nLo += Math.abs(n); left -= Math.abs(n);
    }
    count += BATCH;
    if (nLo > 0xffffffff - BATCH) { void run(my, h); return; }   // the low word is spent: a new high one
    const now = performance.now();
    if (now - lastReport > 250) {
      post({ type: 'progress', taskId, hashes: count, ms: now - lastReport });
      count = 0;
      lastReport = now;
      await yieldNow();
    }
  }
}
