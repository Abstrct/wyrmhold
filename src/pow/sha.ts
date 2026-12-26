/* The hashing kernel for one proof of work: SHA-256(challenge ‖ nonce), a 32-byte challenge and an
 * 8-byte big-endian nonce (work.ts says what passes). The message is always 40 bytes, so it is one
 * block, and its first eight rounds read only the challenge: they are run once and kept.
 * The nonce is held as two 32-bit words. Checked against @noble/hashes in the proving ground. */

export const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
export const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];


export class Hasher {
  private w = new Int32Array(64);
  private mid = new Int32Array(8);
  /** The digest's first two words for the last hit `scan` stopped at. */
  hi = 0; lo = 0;

  /** `challenge` as 64 hex characters. */
  constructor(challenge: string) {
    const w = this.w;
    for (let i = 0; i < 8; i++) w[i] = parseInt(challenge.slice(i * 8, i * 8 + 8), 16) | 0;
    w[10] = 0x80000000 | 0;   // the padding's one bit, then the length in bits
    w[15] = 320;
    let [a, b, c, d, e, f, g, h] = IV;
    for (let i = 0; i < 8; i++) {
      const t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    this.mid.set([a, b, c, d, e, f, g, h]);
  }

  /** Try nonces (nHi, nLo), (nHi, nLo+1)… up to `count` of them (nLo never wraps: the caller sees to it).
   * Stops at the first whose score is under (tHi, tLo), leaves the score in `hi`/`lo`, and returns how
   * many it tried, that one included; returns -count when none was. */
  scan(nHi: number, nLo: number, count: number, tHi: number, tLo: number): number {
    const w = this.w, m = this.mid, IV0 = IV[0], IV1 = IV[1];
    const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7];
    w[8] = nHi | 0;
    for (let n = 0; n < count; n++) {
      w[9] = (nLo + n) | 0;
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        w[i] = (w[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
      }
      let a = m0, b = m1, c = m2, d = m3, e = m4, f = m5, g = m6, h = m7;
      for (let i = 8; i < 64; i++) {
        const t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + (g ^ (e & (f ^ g))) + K[i] + w[i]) | 0;
        const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) | (c & (a | b)))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      const hi = (a + IV0) >>> 0;
      if (hi > tHi) continue;
      const lo = (b + IV1) >>> 0;
      if (hi === tHi && lo >= tLo) continue;
      this.hi = hi; this.lo = lo;
      return n + 1;
    }
    return -count;
  }
}

/** A score as the two words the kernels compare, and back. */
export const splitScore = (s: bigint): [number, number] => [Number(s >> 32n), Number(s & 0xffffffffn)];
export const joinScore = (hi: number, lo: number) => (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
/** Two nonce words as the decimal the ledger wants. */
export const nonceText = (hi: number, lo: number) => joinScore(hi, lo).toString();
