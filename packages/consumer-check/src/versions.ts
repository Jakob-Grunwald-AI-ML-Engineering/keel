// The subset of npm's version and range syntax that Node pins and `engines` use: exact versions,
// partial versions, x-ranges, ^, ~, comparators, hyphen ranges and `||`. Prereleases are ignored.

type Triple = readonly [number, number, number];

const EXACT = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.+-]*)?$/;

/** An exact x.y.z version, with an optional leading v; undefined for anything else. */
export function exactVersion(text: string): Triple | undefined {
  const m = EXACT.exec(text.trim());
  return m === null ? undefined : [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isExactVersion(text: string): boolean {
  return exactVersion(text) !== undefined;
}

function compare(a: Triple, b: Triple): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** [lower inclusive, upper exclusive]; undefined bound means open. */
interface Interval {
  readonly min?: Triple;
  readonly max?: Triple;
}

const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:[-+][0-9A-Za-z.+-]*)?$/;

/** A partial version: the given numbers, and how many of them were given (0 for "*"). */
function partial(text: string): { v: Triple; given: number } | undefined {
  if (text === "" || text === "*" || text === "x" || text === "X")
    return { v: [0, 0, 0], given: 0 };
  const m = PARTIAL.exec(text);
  if (m === null) return undefined;
  const parts = [m[1], m[2], m[3]];
  let given = 0;
  for (const p of parts) {
    if (p === undefined || !/^\d+$/.test(p)) break;
    given++;
  }
  const n = (i: number): number => (i < given ? Number(parts[i]) : 0);
  return { v: [n(0), n(1), n(2)], given };
}

/** The first version above every version that matches the partial. */
function bump(v: Triple, given: number): Triple | undefined {
  if (given === 0) return undefined;
  if (given === 1) return [v[0] + 1, 0, 0];
  if (given === 2) return [v[0], v[1] + 1, 0];
  return [v[0], v[1], v[2] + 1];
}

function comparator(text: string): Interval | undefined {
  const m = /^(\^|~>?|>=|<=|>|<|=)?\s*(.*)$/.exec(text);
  if (m === null) return undefined;
  const op = m[1] ?? "";
  const p = partial(m[2] ?? "");
  if (p === undefined) return undefined;
  const { v, given } = p;
  const upper = bump(v, given);
  switch (op) {
    case "":
    case "=":
      return given === 0 ? {} : upper === undefined ? { min: v } : { min: v, max: upper };
    case ">=":
      return { min: v };
    case ">":
      return given === 0 ? { max: [0, 0, 0] } : upper === undefined ? {} : { min: upper };
    case "<":
      return given === 0 ? { max: [0, 0, 0] } : { max: v };
    case "<=":
      return upper === undefined ? {} : { max: upper };
    case "^": {
      if (given === 0) return {};
      const max: Triple =
        v[0] > 0 || given === 1
          ? [v[0] + 1, 0, 0]
          : v[1] > 0 || given === 2
            ? [0, v[1] + 1, 0]
            : [0, 0, v[2] + 1];
      return { min: v, max };
    }
    default: {
      // ~ and ~>
      if (given === 0) return {};
      const max: Triple = given === 1 ? [v[0] + 1, 0, 0] : [v[0], v[1] + 1, 0];
      return { min: v, max };
    }
  }
}

function inside(v: Triple, i: Interval): boolean {
  return (
    (i.min === undefined || compare(v, i.min) >= 0) &&
    (i.max === undefined || compare(v, i.max) < 0)
  );
}

/**
 * Whether an exact version satisfies a range. undefined when the range cannot be read, so a
 * caller reports it instead of passing it.
 */
export function satisfies(version: string, range: string): boolean | undefined {
  const v = exactVersion(version);
  if (v === undefined) return undefined;
  let any = false;
  for (const set of range.split("||")) {
    const trimmed = set.trim();
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(trimmed);
    let intervals: (Interval | undefined)[];
    if (hyphen !== null) {
      const hi = partial(hyphen[2] ?? "");
      const hiBound = hi === undefined ? undefined : bump(hi.v, hi.given);
      intervals = [
        comparator(`>=${hyphen[1] ?? ""}`),
        hi === undefined ? undefined : hiBound === undefined ? {} : { max: hiBound },
      ];
    } else {
      // "> = 22" is not a comparator; join an operator to the version that follows it.
      const tokens = trimmed.replace(/(\^|~>?|>=|<=|>|<|=)\s+/g, "$1").split(/\s+/);
      intervals = tokens.map(comparator);
    }
    if (intervals.some((i) => i === undefined)) return undefined;
    if (intervals.every((i) => i !== undefined && inside(v, i))) any = true;
  }
  return any;
}
