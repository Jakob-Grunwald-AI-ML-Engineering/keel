// The fake Random: a seeded, repeatable byte stream. Not cryptographic.
import { checkCount, type Random } from "../random.ts";

/** The same seed gives the same bytes, call for call. Each call returns an independent source. */
export function seededRandom(seed: number): Random {
  // mulberry32 over a 32-bit state.
  let state = Math.trunc(seed) >>> 0;
  const nextWord = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    bytes(n) {
      checkCount(n);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i += 4) {
        const word = nextWord();
        for (let j = 0; j < 4 && i + j < n; j++) out[i + j] = (word >>> (8 * j)) & 0xff;
      }
      return out;
    },
  };
}
