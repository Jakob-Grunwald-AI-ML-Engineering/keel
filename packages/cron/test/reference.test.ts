import { describe, expect, it } from "vitest";
import { type CronSpec, latestSlot, nextAfter, parseCron, slotsBetween } from "../src/index.ts";

function spec(expr: string): CronSpec {
  const parsed = parseCron(expr);
  if (!parsed.ok) throw new Error(`${expr}: ${parsed.error.message}`);
  return parsed.value;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/**
 * An independent reading of the DST rules: walk every UTC minute, read its wall clock through a
 * differently built formatter, and keep a matching wall minute only the first time it is seen.
 */
function referenceWall(zone: string): (t: number) => string {
  const f = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return (t) => f.format(t);
}

function referenceMatches(s: CronSpec, wall: string): boolean {
  const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+)$/.exec(wall);
  if (m === null) throw new Error(`unexpected wall ${wall}`);
  const [year, month, day, hour, minute] = [1, 2, 3, 4, 5].map((i) => Number(m[i]));
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined
  )
    throw new Error(`unexpected wall ${wall}`);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const [mins, hours, doms, months, dows] = s.fields;
  if (!mins.has(minute) || !hours.has(hour) || !months.has(month)) return false;
  const onDom = doms.has(day);
  const onDow = dows.has(weekday);
  return s.domRestricted && s.dowRestricted ? onDom || onDow : onDom && onDow;
}

/** The UTC minutes in [seedFrom, to] whose wall minute is seen for the first time, with that wall. */
function firstWalls(zone: string, seedFrom: number, to: number): [number, string][] {
  const wallOf = referenceWall(zone);
  // Local mean times carry seconds in their offsets, so wall minutes need not start on UTC minutes:
  // step to the first instant whose wall second is 0. Every offset in a span keeps that alignment.
  const seconds = new Intl.DateTimeFormat("en-US", { timeZone: zone, second: "numeric" });
  let start = seedFrom;
  while (Number(seconds.format(start)) !== 0) start += 1000;
  const seen = new Set<string>();
  const out: [number, string][] = [];
  for (let t = start; t <= to; t += MIN) {
    const wall = wallOf(t);
    if (!seen.has(wall)) out.push([t, wall]);
    seen.add(wall);
  }
  return out;
}

/** UTC midnights before each offset change in [from, to). */
function transitionDays(zone: string, from: number, to: number): number[] {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
  const offset = (t: number): string =>
    f.formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "";
  const days: number[] = [];
  for (let t = from; t < to; t += DAY) if (offset(t) !== offset(t + DAY)) days.push(t);
  return days;
}

/**
 * Each zone over a span, with the number of offset changes in it. Auckland, Kiritimati and Apia sit
 * 12-14 hours from UTC; Kiritimati and Apia skip a whole day; Sitka's clock went back across midnight.
 */
const SPANS = [
  { zone: "Europe/Berlin", from: Date.UTC(2026, 0, 1), to: Date.UTC(2034, 0, 1), changes: 16 },
  { zone: "America/New_York", from: Date.UTC(2026, 0, 1), to: Date.UTC(2034, 0, 1), changes: 16 },
  { zone: "Pacific/Auckland", from: Date.UTC(2026, 0, 1), to: Date.UTC(2034, 0, 1), changes: 16 },
  { zone: "Pacific/Kiritimati", from: Date.UTC(1994, 0, 1), to: Date.UTC(1996, 0, 1), changes: 1 },
  { zone: "Pacific/Apia", from: Date.UTC(2011, 0, 1), to: Date.UTC(2012, 0, 1), changes: 3 },
  { zone: "America/Sitka", from: Date.UTC(1867, 0, 1), to: Date.UTC(1868, 0, 1), changes: 1 },
] as const;

describe("the DST rules agree with an independent implementation", () => {
  const specs = [
    "* * * * *",
    "30 2 * * *",
    "0,30 1-3 * * *",
    "59 1 * * 0",
    "*/7 0-4 * * *",
    "0 12 * * *",
  ].map(spec);
  // One test per offset change: together they are the whole span, and none of them is long enough to
  // meet the runner's time limit on a slow machine.
  for (const { zone, from: spanFrom, to: spanTo, changes } of SPANS) {
    const days = transitionDays(zone, spanFrom, spanTo);
    it(`${zone} has ${changes} offset changes in its span`, () => {
      expect(days).toHaveLength(changes);
    });
    it.each(days.map((day) => [new Date(day).toISOString(), day] as const))(
      `${zone} near %s`,
      (_, day) => {
        const from = day - DAY / 2;
        const to = day + 2 * DAY;
        const walls = firstWalls(zone, day - 2 * DAY, to);
        for (const s of specs) {
          const want = walls
            .filter(([t, wall]) => t > from && referenceMatches(s, wall))
            .map(([t]) => t);
          const label = `${s.source} near ${new Date(day).toISOString()}`;
          expect(slotsBetween(s, from, to, { zone, limit: 10_000 }), label).toEqual(want);
          for (let t = from + 1; t < to; t += 97 * MIN) {
            const at = `${label} at ${new Date(t).toISOString()}`;
            const after = want.find((slot) => slot > t);
            if (after !== undefined) expect(nextAfter(s, t, zone), at).toBe(after);
            const before = want.findLast((slot) => slot <= t);
            expect(latestSlot(s, t, { lookbackMs: t - from - 1, zone }), at).toBe(before ?? null);
            expect(slotsBetween(s, from, t, { zone, limit: 10_000 }), at).toEqual(
              want.filter((slot) => slot <= t),
            );
          }
        }
      },
    );
  }
});

describe("property: the slot after the latest slot lies after now", () => {
  it("holds for seeded random schedules, times and zones", () => {
    let seed = 0x5eed;
    const random = (): number => {
      // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(xs: readonly T[]): T => {
      const x = xs[Math.floor(random() * xs.length)];
      if (x === undefined) throw new Error("empty choice");
      return x;
    };
    const fields = [
      ["*", "0", "*/15", "5/10", "30", "0,45"],
      ["*", "2", "1-3", "*/6", "9-17/4"],
      ["*", "1", "13", "29", "1-7"],
      ["*", "2", "3,10", "*/3"],
      ["*", "0", "1-5", "5", "7"],
    ] as const;
    const zones = [
      "UTC",
      "Europe/Berlin",
      "America/New_York",
      "Australia/Lord_Howe",
      "Asia/Kolkata",
    ];
    for (let i = 0; i < 300; i++) {
      const s = spec(fields.map((options) => pick(options)).join(" "));
      const zone = pick(zones);
      const now = Date.UTC(2026, 0, 1) + Math.floor(random() * 8 * 365 * DAY);
      const latest = latestSlot(s, now, { lookbackMs: 4 * 366 * DAY, zone });
      if (latest === null) continue;
      const label = `${s.source} in ${zone} at ${new Date(now).toISOString()}`;
      expect(latest, label).toBeLessThanOrEqual(now);
      const following = nextAfter(s, latest, zone);
      if (following !== null) expect(following, label).toBeGreaterThan(now);
      expect(nextAfter(s, now, zone), label).toBe(following);
    }
  });
});
