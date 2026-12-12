// Total records over a closed set, built without type assertions. Internal.
import { InvariantError } from "@keel-kit/result/invariant";

function isTotal<K extends PropertyKey, V>(
  keys: readonly K[],
  o: Partial<Record<K, V>>,
): o is Record<K, V> {
  return keys.every((k) => o[k] !== undefined);
}

/** `{ [k]: f(k) }` for every key of a closed set. */
export function recordOf<K extends PropertyKey, V>(
  keys: readonly K[],
  f: (k: K) => V,
): Record<K, V> {
  const out: Partial<Record<K, V>> = {};
  for (const k of keys) out[k] = f(k);
  if (!isTotal(keys, out)) throw new InvariantError("a record value is undefined");
  return out;
}

/** Whether `s` is one of `set`'s members. */
export function isMember<T extends string>(set: readonly T[], s: string): s is T {
  return set.some((m) => m === s);
}
