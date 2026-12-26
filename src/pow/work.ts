/* What a proof of work is, as the ledger judges it since v0.24.0 (x/structs/types/timed_work.go and
 * production_work.go). Pure arithmetic: no state, no network.
 *
 *   challenge  32 bytes: SHA-256 of a version string, the chain, who and what the work is for, when it
 *              opened and that block's header hash. A changed challenge is new work.
 *   proof      SHA-256(challenge ‖ nonce as 8 big-endian bytes), sent as hex, with the nonce in decimal.
 *   score      the digest's first 8 bytes as an unsigned number. It passes when score ≤ ⌊(2^64−1)/work⌋,
 *              so lower is better, and `work` is how many tries a proof takes on average.
 *
 * Summonings and raids are timed: `bits` leading zero bits are needed, falling as the work ages
 * (work = 2^bits), and nothing passes until they are down to OPENING_BITS. Delving and brewing are
 * daily: the same fixed work every day (the ledger names it), until the day turns. */
import { sha256 } from '@noble/hashes/sha2.js';

export const MAX_SCORE = 2n ** 64n - 1n;
/** A timed proof is refused while it would need more bits than this. */
export const OPENING_BITS = 31;
/** Bits a timed proof needs once it is as old as its range, and ever after. */
export const FLOOR_BITS = 4;

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** The ledger's JSON gives bytes as base64. */
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/* ── Challenges ─────────────────────────────────────────────────────────── */

/** When timed work opened, and that block's header hash (base64, as the ledger's JSON has it). */
export interface Opening { startHeight: string; header: string }

const enc = new TextEncoder();
/** A string as its two-byte length and its bytes. */
const lp = (s: string) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const u64 = (v: bigint | number | string) => { const out = new Uint8Array(8); new DataView(out.buffer).setBigUint64(0, BigInt(v)); return out; };

/** Null when the opening isn't whole: such work cannot be proved, only read again. */
function timed(domain: string, ids: string[], type: number, o: Opening | null | undefined): string | null {
  if (!o?.header || !/^\d+$/.test(o.startHeight) || BigInt(o.startHeight) <= 0n || ids.some((x) => !x)) return null;
  const header = fromB64(o.header);
  if (header.length !== 32) return null;
  return toHex(sha256(Uint8Array.from([...enc.encode(domain), ...ids.flatMap(lp), ...(type ? u64(type) : []), ...u64(o.startHeight), ...header])));
}
export const buildChallenge = (chain: string, owner: string, structId: string, typeId: number, o?: Opening | null) => timed('structs/build/v1', [chain, owner, structId], typeId, o);
export const raidChallenge = (chain: string, fleetId: string, planetId: string, o?: Opening | null) => timed('structs/raid/v1', [chain, fleetId, planetId], 0, o);

/* ── Timed targets ──────────────────────────────────────────────────────── */

const bitsMemo = new Map<string, number>();
/** Leading zero bits a timed proof needs at `age` blocks: 256 less the largest k with range^k ≤ age^252. */
export function timedBits(age: number, range: number): number {
  if (!(age >= 2) || !(range >= 2)) return 256;
  if (age >= range) return FLOOR_BITS;
  const key = age + ':' + range;
  let b = bitsMemo.get(key);
  if (b === undefined) {
    const a = BigInt(age) ** 252n, r = BigInt(range);
    let lo = 0, hi = 252;
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (r ** BigInt(mid) <= a) lo = mid; else hi = mid; }
    b = 256 - lo;
    if (bitsMemo.size > 4096) bitsMemo.clear();
    bitsMemo.set(key, b);
  }
  return b;
}

/** The first age at which a timed proof needs no more than `bits` (Infinity when it never will). */
export function ageForBits(bits: number, range: number): number {
  if (!(range >= 2) || bits < FLOOR_BITS) return Infinity;
  // the closed form lands within a block or so; the exact rule settles it
  let age = Math.max(2, Math.min(range, Math.ceil(Math.pow(range, (256 - bits) / 252))));
  while (age > 2 && timedBits(age - 1, range) <= bits) age--;
  while (age < range && timedBits(age, range) > bits) age++;
  return age;
}

/** What a displayed ward is worth to a raid's chant: 0 when no plunder can open under it. */
export function raidRange(ward: number): number {
  if (!(ward >= 25)) return 0;
  const band = Math.min(ward - 25, 200);
  return ward - band + Math.floor((band * 75) / 100);
}

/* ── Scores ─────────────────────────────────────────────────────────────── */

/** The highest score that passes for `bits` of timed work; 0 while the gate is shut. */
export const limitForBits = (bits: number) => (bits > OPENING_BITS ? 0n : MAX_SCORE >> BigInt(bits));
/** Leading zero bits of a score. */
export function bitsOf(score: bigint): number { return score <= 0n ? 64 : 64 - score.toString(2).length; }
export const scoreOf = (hash: string) => BigInt('0x' + hash.slice(0, 16));
/** The digest a nonce gives, as the ledger will recompute it. */
export function proofOf(challenge: string, nonce: string): string {
  const msg = new Uint8Array(40);
  for (let i = 0; i < 32; i++) msg[i] = parseInt(challenge.slice(i * 2, i * 2 + 2), 16);
  msg.set(u64(nonce), 32);
  return toHex(sha256(msg));
}
