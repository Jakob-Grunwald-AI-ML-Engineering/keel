import {
  defineFailures,
  err,
  type FailureOf,
  type Failures,
  invariant,
  ok,
  type Result,
} from "@keel-kit/result";
import { z } from "zod";

// ---- Failures -------------------------------------------------------------------------------

const field = z.object({ field: z.number().exactOptional() });

/** Why an expression or a zone was refused. `field` is the 0-based field index, when one is at fault. */
export const CronFailures: Failures<{
  field_count: { field?: number };
  syntax: { field?: number };
  out_of_range: { field?: number };
  bad_step: { field?: number };
  unsupported: { field?: number };
  bad_zone: { field?: number };
}> = defineFailures({
  field_count: field,
  syntax: field,
  out_of_range: field,
  bad_step: field,
  unsupported: field,
  bad_zone: field,
});
export type CronFailure = FailureOf<typeof CronFailures>;

// ---- Parse ----------------------------------------------------------------------------------

/**
 * A parsed expression. `fields` are minute, hour, day of month, month and day of week; day of week
 * counts 0-6 from Sunday (7 is read as 0). A day field is restricted when it is anything but `*`.
 */
export interface CronSpec {
  readonly source: string;
  readonly fields: readonly [
    ReadonlySet<number>,
    ReadonlySet<number>,
    ReadonlySet<number>,
    ReadonlySet<number>,
    ReadonlySet<number>,
  ];
  readonly domRestricted: boolean;
  readonly dowRestricted: boolean;
}

const FIELD_NAMES = ["minute", "hour", "day of month", "month", "day of week"] as const;
const BOUNDS: readonly (readonly [number, number])[] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];
const ITEM = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/;
// The dialect features this reader names and refuses as `unsupported`: month and day names (alone, in
// ranges or with steps), `L`, `LW`, `nL`, `nW`, `n#m` and `?`. Any other unreadable item is `syntax`.
const NAME = "(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|SUN|MON|TUE|WED|THU|FRI|SAT)";
const ATOM = `(?:${NAME}|\\d+)`;
const NAMED = new RegExp(`^(?:\\*|${ATOM}(?:-${ATOM})?)(?:/\\d+)?$`, "i");
const DIALECT_FORMS = /^(?:L|LW|\d+[LW]|\d+#\d+|\?)$/i;

function isDialect(item: string): boolean {
  return DIALECT_FORMS.test(item) || (NAMED.test(item) && /[A-Za-z]/.test(item));
}

function parseField(text: string, index: number): Result<Set<number>, CronFailure> {
  const [min, max] = BOUNDS[index] ?? [0, 0];
  const name = FIELD_NAMES[index] ?? "field";
  const values = new Set<number>();
  for (const item of text.split(",")) {
    const m = ITEM.exec(item);
    if (m === null) {
      const slash = item.indexOf("/");
      if (slash >= 0 && ITEM.test(item.slice(0, slash)) && !/^\d+$/.test(item.slice(slash + 1))) {
        return err(
          CronFailures.make("bad_step", `${name}: "${item}" needs a whole-number step`, {
            field: index,
          }),
        );
      }
      if (isDialect(item)) {
        return err(
          CronFailures.make("unsupported", `${name}: "${item}" uses unsupported syntax`, {
            field: index,
          }),
        );
      }
      return err(CronFailures.make("syntax", `${name}: cannot read "${item}"`, { field: index }));
    }
    const step = m[4] === undefined ? 1 : Number(m[4]);
    if (step < 1) {
      return err(
        CronFailures.make("bad_step", `${name}: the step must be at least 1`, { field: index }),
      );
    }
    const from = m[2] === undefined ? min : Number(m[2]);
    // `5/10` means from 5 to the end of the field, as in the common dialects.
    const to =
      m[3] !== undefined ? Number(m[3]) : m[2] === undefined || m[4] !== undefined ? max : from;
    if (from < min || from > max || to < min || to > max) {
      return err(
        CronFailures.make("out_of_range", `${name}: "${item}" is outside ${min}-${max}`, {
          field: index,
        }),
      );
    }
    if (from > to) {
      return err(
        CronFailures.make("unsupported", `${name}: "${item}" is a range that wraps around`, {
          field: index,
        }),
      );
    }
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return ok(values);
}

/** Reads a five-field expression: `*`, numbers, `a-b`, steps and comma lists. Nothing else. */
export function parseCron(expr: string): Result<CronSpec, CronFailure> {
  const trimmed = expr.trim();
  if (trimmed.startsWith("@")) {
    return err(CronFailures.make("unsupported", `"${trimmed}": @ shortcuts are not supported`));
  }
  const parts = trimmed === "" ? [] : trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return err(CronFailures.make("field_count", `expected 5 fields, found ${parts.length}`));
  }
  const sets: Set<number>[] = [];
  for (const [index, part] of parts.entries()) {
    const parsed = parseField(part, index);
    if (!parsed.ok) return parsed;
    sets.push(parsed.value);
  }
  const [minute, hour, dom, month, dow] = sets;
  invariant(
    minute !== undefined &&
      hour !== undefined &&
      dom !== undefined &&
      month !== undefined &&
      dow !== undefined,
    "five fields parsed",
  );
  if (dow.delete(7)) dow.add(0);
  return ok({
    source: expr,
    fields: [minute, hour, dom, month, dow],
    domRestricted: parts[2] !== "*",
    dowRestricted: parts[4] !== "*",
  });
}

// ---- Zones ----------------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How far nextAfter looks: a yearly slot on Feb 29 still lands within 8 years. */
const HORIZON_DAYS = 366 * 8;
// Every zone's offset lies within -12h..+14h, so these instants fall before and after a wall day.
const BEFORE_DAY = 15 * HOUR;
const AFTER_DAY = 13 * HOUR;
/**
 * The supported times: the Date range (±8.64e15 ms) less enough room for the work done past an
 * input, which reaches up to the 8-year horizon plus a day and the probes around a wall day.
 */
const TIME_LIMIT = 8.64e15 - (HORIZON_DAYS + 3) * DAY;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat | undefined {
  const cached = formatters.get(zone);
  if (cached !== undefined) return cached;
  // A fixed offset such as "+01:00" is not a zone: it has no daylight-saving rules.
  if (/^[+\-−]/.test(zone)) return undefined;
  try {
    const made = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      era: "short",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(zone, made);
    return made;
  } catch {
    return undefined;
  }
}

/** True when `zone` names an IANA time zone this runtime knows. Fixed offsets are refused. */
export function isTimeZone(zone: string): boolean {
  return formatter(zone) !== undefined;
}

function zoneFormatter(zone: string): Intl.DateTimeFormat {
  const f = formatter(zone);
  invariant(f !== undefined, `unknown time zone ${JSON.stringify(zone)}; check it with isTimeZone`);
  return f;
}

/** The wall clock at instant t, as epoch ms of the same fields read in UTC. */
function wallOf(f: Intl.DateTimeFormat, t: number): number {
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(t)) p[part.type] = part.value;
  const year = Number(p["year"]);
  const fullYear = p["era"] === "BC" || p["era"] === "B" ? 1 - year : year;
  const wall = new Date(0);
  wall.setUTCFullYear(fullYear, Number(p["month"]) - 1, Number(p["day"]));
  wall.setUTCHours(Number(p["hour"]), Number(p["minute"]), Number(p["second"]), 0);
  return wall.getTime() + (((t % 1000) + 1000) % 1000);
}

function offsetAt(f: Intl.DateTimeFormat, t: number): number {
  return wallOf(f, t) - t;
}

/**
 * Turns one wall day's matching minutes into instants. A minute that does not exist is skipped, an
 * ambiguous one maps to its first occurrence, so the result rises with the wall clock.
 */
function dayInstants(f: Intl.DateTimeFormat, day: number, walls: readonly number[]): number[] {
  const before = offsetAt(f, day - BEFORE_DAY);
  const after = offsetAt(f, day + DAY + AFTER_DAY);
  if (before === after) return walls.map((w) => w - before);
  // One transition in the window: find its instant, then each side has a fixed offset.
  let lo = day - BEFORE_DAY;
  let hi = day + DAY + AFTER_DAY;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (offsetAt(f, mid) === before) lo = mid;
    else hi = mid;
  }
  const out: number[] = [];
  for (const w of walls) {
    // w - before exists if it falls before the change, w - after if at or past it; take the first.
    if (w - before < hi) out.push(w - before);
    else if (w - after >= hi) out.push(w - after);
  }
  return out;
}

// ---- Matching -------------------------------------------------------------------------------

interface Plan {
  readonly spec: CronSpec;
  readonly times: readonly number[]; // minute-of-day offsets in ms, ascending
}

function planOf(spec: CronSpec): Plan {
  const [minutes, hours] = spec.fields;
  const times: number[] = [];
  for (const h of [...hours].toSorted((a, b) => a - b)) {
    for (const m of [...minutes].toSorted((a, b) => a - b)) times.push(h * HOUR + m * MINUTE);
  }
  return { spec, times };
}

function dayMatches(spec: CronSpec, day: number): boolean {
  const d = new Date(day);
  if (!spec.fields[3].has(d.getUTCMonth() + 1)) return false;
  const onDom = spec.fields[2].has(d.getUTCDate());
  const onDow = spec.fields[4].has(d.getUTCDay());
  // Cron's own rule: with both day fields restricted, either one may match.
  return spec.domRestricted && spec.dowRestricted ? onDom || onDow : onDom && onDow;
}

function slotsOfDay(f: Intl.DateTimeFormat, plan: Plan, day: number): number[] {
  if (!dayMatches(plan.spec, day)) return [];
  return dayInstants(
    f,
    day,
    plan.times.map((t) => day + t),
  );
}

/** Slots after `afterMs`, ascending, until the wall day `lastDay` has been read. */
function* forward(
  f: Intl.DateTimeFormat,
  plan: Plan,
  afterMs: number,
  lastDay: number,
): Generator<number> {
  // A wall minute before the wall clock at afterMs maps to an instant at or before afterMs.
  for (let day = Math.floor(wallOf(f, afterMs) / DAY) * DAY; day <= lastDay; day += DAY) {
    for (const slot of slotsOfDay(f, plan, day)) if (slot > afterMs) yield slot;
  }
}

function assertTime(value: number, name: string): void {
  invariant(
    Number.isFinite(value) && Math.abs(value) <= TIME_LIMIT,
    `${name} must be a finite epoch-ms number within ±${TIME_LIMIT}`,
  );
}

/**
 * The first slot strictly after `afterMs` in `zone`; null when none falls within 8 years or within
 * the supported range, so every slot returned is a valid input again.
 */
export function nextAfter(spec: CronSpec, afterMs: number, zone: string): number | null {
  assertTime(afterMs, "afterMs");
  const f = zoneFormatter(zone);
  const lastDay = Math.floor(wallOf(f, afterMs) / DAY) * DAY + HORIZON_DAYS * DAY;
  for (const slot of forward(f, planOf(spec), afterMs, lastDay)) {
    return slot <= TIME_LIMIT ? slot : null;
  }
  return null;
}

/**
 * The newest slot in `[nowMs - lookbackMs, nowMs]`, both ends included; null when there is none.
 * The window does not reach before the supported range, and a spec with no slot in the 8 years
 * before `nowMs` has none further back either.
 */
export function latestSlot(
  spec: CronSpec,
  nowMs: number,
  o: { lookbackMs: number; zone: string },
): number | null {
  assertTime(nowMs, "nowMs");
  invariant(o.lookbackMs >= 0 && Number.isFinite(o.lookbackMs), "lookbackMs must be >= 0");
  const f = zoneFormatter(o.zone);
  const plan = planOf(spec);
  // A lookback reaching before the supported range stops at its start.
  const low = Math.max(nowMs - o.lookbackMs, -TIME_LIMIT);
  // During a repeated hour a wall minute ahead of the clock may still map to an earlier instant,
  // so the walk starts a day ahead. A wall minute before the clock at `low` maps before `low`.
  // Any slot that exists recurs within the horizon, so the walk need not reach further back.
  const nowDay = Math.floor(wallOf(f, nowMs) / DAY) * DAY;
  const firstDay = Math.max(Math.floor(wallOf(f, low) / DAY) * DAY, nowDay - HORIZON_DAYS * DAY);
  for (let day = nowDay + DAY; day >= firstDay; day -= DAY) {
    const slots = slotsOfDay(f, plan, day);
    for (let i = slots.length - 1; i >= 0; i--) {
      const slot = slots[i] ?? Number.NaN;
      if (slot > nowMs) continue;
      return slot >= low ? slot : null;
    }
  }
  return null;
}

/** The slots in `(fromMs, toMs]`, ascending, at most `limit` of them. */
export function slotsBetween(
  spec: CronSpec,
  fromMs: number,
  toMs: number,
  o: { zone: string; limit: number },
): number[] {
  assertTime(fromMs, "fromMs");
  assertTime(toMs, "toMs");
  invariant(Number.isInteger(o.limit) && o.limit >= 0, "limit must be a whole number >= 0");
  const f = zoneFormatter(o.zone);
  const out: number[] = [];
  if (o.limit === 0 || toMs <= fromMs) return out;
  const lastDay = Math.floor(wallOf(f, toMs) / DAY) * DAY + DAY;
  for (const slot of forward(f, planOf(spec), fromMs, lastDay)) {
    if (slot > toMs) break;
    out.push(slot);
    if (out.length === o.limit) break;
  }
  return out;
}

/** The idempotency key of one slot: `<name>@<ISO-8601 UTC instant>`. */
export function slotKey(name: string, slotMs: number): string {
  assertTime(slotMs, "slotMs");
  return `${name}@${new Date(slotMs).toISOString()}`;
}
