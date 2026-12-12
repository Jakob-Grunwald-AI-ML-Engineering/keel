import { type Random, systemRandom } from "./random.ts";

/** Ids, injected: each call returns a new, unique, non-empty string. */
export interface IdSource {
  next(): string;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

/** A version 4 UUID from 16 random bytes. */
export function uuidV4(random: Random): string {
  const b = random.bytes(16);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(b, (byte) => HEX[byte] ?? "00");
  return `${h.slice(0, 4).join("")}-${h.slice(4, 6).join("")}-${h.slice(6, 8).join("")}-${h.slice(8, 10).join("")}-${h.slice(10).join("")}`;
}

/** UUID v4 ids from systemRandom, so no caller builds its own IdSource from crypto. */
export const systemIds: IdSource = { next: () => uuidV4(systemRandom) };
