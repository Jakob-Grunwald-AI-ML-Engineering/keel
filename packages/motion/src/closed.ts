// A value outside a closed set (which only an untyped caller can pass, a bug) throws InvariantError
// before any table is read. A non-finite number the kernel would carry forward throws it the same way.

import { InvariantError } from "@keel-kit/result/invariant";

/** The value, when it is one of the set; InvariantError naming what was expected otherwise. */
export function known<const T extends string>(set: readonly T[], value: T, what: string): T {
  if (!set.includes(value)) {
    throw new InvariantError(
      `unknown ${what} ${JSON.stringify(value)}; expected one of ${set.join(", ")}`,
    );
  }
  return value;
}

/**
 * The number, when it is finite; InvariantError naming it otherwise. Guards the inputs a kernel would
 * otherwise carry forward into later state or effects (NaN in a swipe row's offset, a spring's
 * target, a velocity sample), where it would surface far from its cause.
 */
export function finite(value: number, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    const shown = typeof value === "number" ? String(value) : JSON.stringify(value);
    throw new InvariantError(`${what} must be a finite number, got ${shown}`);
  }
  return value;
}
