// The fake IdSource: readable, predictable ids.
import type { IdSource } from "../ids.ts";

/** `<prefix>1`, `<prefix>2`, ... (default prefix "id-"). Each call returns an independent counter. */
export function sequentialIds(prefix = "id-"): IdSource {
  let n = 0;
  return {
    next: () => {
      n += 1;
      return `${prefix}${n}`;
    },
  };
}
