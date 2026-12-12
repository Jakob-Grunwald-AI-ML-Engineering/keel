import { isInvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import {
  type CronSpec,
  isTimeZone,
  latestSlot,
  nextAfter,
  parseCron,
  slotKey,
  slotsBetween,
} from "../src/index.ts";

function spec(expr: string): CronSpec {
  const parsed = parseCron(expr);
  if (!parsed.ok) throw new Error(`${expr}: ${parsed.error.message}`);
  return parsed.value;
}

const ms = (iso: string): number => Date.parse(iso);
const iso = (t: number | null): string | null => (t === null ? null : new Date(t).toISOString());
const next = (expr: string, after: string, zone = "UTC"): string | null =>
  iso(nextAfter(spec(expr), ms(after), zone));
const latest = (expr: string, now: string, lookbackMs: number, zone = "UTC"): string | null =>
  iso(latestSlot(spec(expr), ms(now), { lookbackMs, zone }));
const between = (expr: string, from: string, to: string, zone: string, limit = 100): string[] =>
  slotsBetween(spec(expr), ms(from), ms(to), { zone, limit }).map((t) => iso(t) ?? "");

const MIN = 60_000;

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("nextAfter", () => {
  // The cases of the first source copy, whose zone was a fixed offset of +60 minutes.
  it.each([
    ["*/5 * * * *", "UTC", 1795854000000, 1795854300000],
    ["0 9 * * *", "Etc/GMT-1", 1795854000000, 1795939200000],
    ["30 14 * * 1-5", "Etc/GMT-1", 1795854000000, 1796045400000],
    ["0 0 1 * 0", "Etc/GMT-1", 1795854000000, 1795906800000],
    ["15,45 8-18/2 * * *", "Etc/GMT-1", 1795854000000, 1795857300000],
    ["0 12 * * 7", "UTC", 1795854000000, 1795953600000],
  ] as const)("%s in %s", (expr, zone, after, want) => {
    expect(nextAfter(spec(expr), after, zone)).toBe(want);
  });

  it("is strictly after, and works from inside a minute", () => {
    expect(next("*/5 * * * *", "2026-11-05T10:15:00Z")).toBe("2026-11-05T10:20:00.000Z");
    expect(next("*/5 * * * *", "2026-11-05T10:14:59.999Z")).toBe("2026-11-05T10:15:00.000Z");
  });

  it("fires on either day when both day fields are restricted", () => {
    // 2026-11-01 is a Sunday: Friday the 6th, then Friday the 13th, then Friday the 20th.
    expect(next("0 0 13 * 5", "2026-11-01T00:00:00Z")).toBe("2026-11-06T00:00:00.000Z");
    expect(next("0 0 13 * 5", "2026-11-06T00:00:00Z")).toBe("2026-11-13T00:00:00.000Z");
    expect(next("0 0 13 * 5", "2026-11-13T00:00:00Z")).toBe("2026-11-20T00:00:00.000Z");
    // With one restricted, both must hold: Friday the 13th only.
    expect(next("0 0 13 * *", "2026-11-01T00:00:00Z")).toBe("2026-11-13T00:00:00.000Z");
    expect(next("0 0 * * 5", "2026-11-01T00:00:00Z")).toBe("2026-11-06T00:00:00.000Z");
  });

  it("finds Feb 29 and gives null past the 8-year horizon", () => {
    expect(next("0 12 29 2 *", "2026-01-01T00:00:00Z")).toBe("2028-02-29T12:00:00.000Z");
    expect(next("0 0 30 2 *", "2026-01-01T00:00:00Z")).toBeNull();
    expect(next("0 0 31 4 *", "2026-01-01T00:00:00Z")).toBeNull();
  });

  describe("across daylight saving in Europe/Berlin", () => {
    const zone = "Europe/Berlin";
    it("skips a wall minute that does not exist", () => {
      expect(next("30 2 * * *", "2026-03-28T12:00:00Z", zone)).toBe("2026-03-30T00:30:00.000Z");
    });
    it("fires an ambiguous minute once, at its first occurrence", () => {
      expect(next("30 2 * * *", "2026-10-24T12:00:00Z", zone)).toBe("2026-10-25T00:30:00.000Z");
      expect(next("30 2 * * *", "2026-10-25T00:30:00Z", zone)).toBe("2026-10-26T01:30:00.000Z");
      // From inside the repeated hour, the second occurrence is not a slot.
      expect(next("45 2 * * *", "2026-10-25T01:10:00Z", zone)).toBe("2026-10-26T01:45:00.000Z");
    });
  });

  describe("across daylight saving in America/New_York", () => {
    const zone = "America/New_York";
    it("skips a wall minute that does not exist", () => {
      expect(next("0 2 * * 0", "2026-03-07T12:00:00Z", zone)).toBe("2026-03-15T06:00:00.000Z");
    });
    it("fires an ambiguous minute once, at its first occurrence", () => {
      expect(next("30 1 * * *", "2026-10-31T12:00:00Z", zone)).toBe("2026-11-01T05:30:00.000Z");
      expect(next("30 1 * * *", "2026-11-01T05:30:00Z", zone)).toBe("2026-11-02T06:30:00.000Z");
    });
  });
});

describe("latestSlot", () => {
  // The cases of the second source copy, read in UTC with a two-minute lookback.
  it.each([
    ["*/5 * * * *", "2026-11-05T10:16:30Z", "2026-11-05T10:15:00.000Z"],
    ["*/5 * * * *", "2026-11-05T10:18:30Z", null],
    ["0 8 * * 1-5", "2026-11-09T08:00:10Z", "2026-11-09T08:00:00.000Z"],
    ["0 8 * * 1-5", "2026-11-08T08:00:10Z", null],
    ["0 0 * * 7", "2026-11-08T00:00:00Z", "2026-11-08T00:00:00.000Z"],
    ["0 0 13 * 7", "2026-11-13T00:00:00Z", "2026-11-13T00:00:00.000Z"],
  ] as const)("%s at %s", (expr, now, want) => {
    expect(latest(expr, now, 2 * MIN)).toBe(want);
  });

  it("includes both ends of the lookback", () => {
    expect(latest("*/5 * * * *", "2026-11-05T10:20:00Z", 0)).toBe("2026-11-05T10:20:00.000Z");
    const now = "2026-11-05T10:24:59.999Z";
    expect(latest("*/5 * * * *", now, 5 * MIN - 1)).toBe("2026-11-05T10:20:00.000Z");
    expect(latest("*/5 * * * *", now, 5 * MIN - 2)).toBeNull();
  });

  it("returns the newest slot over a long lookback", () => {
    expect(latest("0 12 29 2 *", "2027-06-01T00:00:00Z", 1300 * 24 * 60 * MIN)).toBe(
      "2024-02-29T12:00:00.000Z",
    );
  });

  it("gives up after the 8-year horizon when the spec never matches", () => {
    // Feb 31 never comes; a walk to the start of the range would take seconds.
    const started = performance.now();
    expect(latest("0 0 31 2 *", "2026-01-01T00:00:00Z", 1e300)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("finds the first occurrence from inside a repeated hour", () => {
    const zone = "Europe/Berlin";
    // 01:45Z is 02:45 the second time; 02:30's slot was 00:30Z, the first time.
    expect(latest("30 2 * * *", "2026-10-25T01:45:00Z", 120 * MIN, zone)).toBe(
      "2026-10-25T00:30:00.000Z",
    );
    expect(latest("30 2 * * *", "2026-10-25T01:45:00Z", 30 * MIN, zone)).toBeNull();
  });
});

describe("slotsBetween", () => {
  it("lists (from, to] across a gap and an overlap", () => {
    expect(
      between("*/30 * * * *", "2026-03-29T00:00:00Z", "2026-03-29T02:00:00Z", "Europe/Berlin"),
    ).toEqual([
      "2026-03-29T00:30:00.000Z",
      "2026-03-29T01:00:00.000Z",
      "2026-03-29T01:30:00.000Z",
      "2026-03-29T02:00:00.000Z",
    ]);
    expect(
      between("*/30 * * * *", "2026-10-25T00:00:00Z", "2026-10-25T02:00:00Z", "Europe/Berlin"),
    ).toEqual(["2026-10-25T00:30:00.000Z", "2026-10-25T02:00:00.000Z"]);
  });

  it("stops at the limit and returns nothing for an empty range", () => {
    expect(between("* * * * *", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", "UTC", 3)).toEqual([
      "2026-01-01T00:01:00.000Z",
      "2026-01-01T00:02:00.000Z",
      "2026-01-01T00:03:00.000Z",
    ]);
    expect(between("* * * * *", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", "UTC", 0)).toEqual(
      [],
    );
    expect(between("* * * * *", "2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z", "UTC")).toEqual([]);
  });
});

describe("zones and keys", () => {
  it("isTimeZone accepts IANA names and refuses offsets and junk", () => {
    for (const zone of ["UTC", "Europe/Berlin", "America/New_York", "Etc/GMT-1"])
      expect(isTimeZone(zone)).toBe(true);
    for (const zone of ["", "+01:00", "-05:00", "Mars/Olympus", "Europe/Nowhere"])
      expect(isTimeZone(zone)).toBe(false);
  });

  it("treats an unchecked zone or a non-finite time as a bug", () => {
    const s = spec("* * * * *");
    expect(isInvariantError(thrown(() => nextAfter(s, 0, "Mars/Olympus")))).toBe(true);
    expect(isInvariantError(thrown(() => nextAfter(s, Number.NaN, "UTC")))).toBe(true);
    expect(isInvariantError(thrown(() => latestSlot(s, 0, { lookbackMs: -1, zone: "UTC" })))).toBe(
      true,
    );
    expect(isInvariantError(thrown(() => slotsBetween(s, 0, 1, { zone: "UTC", limit: 1.5 })))).toBe(
      true,
    );
  });

  it("serves the whole supported range and treats a time beyond it as a bug", () => {
    // The documented limit: the Date range less 2,931 days.
    const limit = 8.64e15 - 2931 * 24 * 60 * MIN;
    const s = spec("* * * * *");
    expect(nextAfter(s, limit - 30_000, "UTC")).toBe(limit);
    expect(nextAfter(s, limit, "UTC")).toBeNull();
    expect(nextAfter(s, -limit, "UTC")).toBe(-limit + MIN);
    expect(latestSlot(s, -limit + 1000, { lookbackMs: 2 * MIN, zone: "UTC" })).toBe(-limit);
    expect(latestSlot(s, limit, { lookbackMs: 1e300, zone: "UTC" })).toBe(limit);
    expect(slotsBetween(s, limit - 2 * MIN, limit, { zone: "UTC", limit: 5 })).toEqual([
      limit - MIN,
      limit,
    ]);
    // Zones whose offsets at the ends of time are far from UTC and not whole minutes.
    for (const zone of ["Asia/Manila", "America/Sitka", "Pacific/Kiritimati"]) {
      for (const t of [-limit, -limit + 1000, limit - 30_000, limit]) {
        const following = nextAfter(s, t, zone);
        if (following !== null) expect(following).toBeLessThanOrEqual(limit);
        latestSlot(s, t, { lookbackMs: 1e300, zone });
        const from = Math.max(t - 2 * MIN, -limit);
        slotsBetween(s, from, t, { zone, limit: 5 });
        slotsBetween(spec("0 0 1 1 *"), from, t, { zone, limit: 5 });
      }
    }
    expect(slotKey("x", limit)).toBe(`x@${new Date(limit).toISOString()}`);
    for (const t of [limit + 1, -limit - 1, 8.64e15, 9e15, -8.64e15, 1e300]) {
      expect(isInvariantError(thrown(() => nextAfter(s, t, "UTC"))), String(t)).toBe(true);
      expect(isInvariantError(thrown(() => latestSlot(s, t, { lookbackMs: 0, zone: "UTC" })))).toBe(
        true,
      );
      expect(isInvariantError(thrown(() => slotsBetween(s, 0, t, { zone: "UTC", limit: 1 })))).toBe(
        true,
      );
      expect(isInvariantError(thrown(() => slotKey("x", t)))).toBe(true);
    }
  });

  it("slotKey joins the name and the UTC instant", () => {
    expect(slotKey("digest", ms("2026-11-05T10:15:00Z"))).toBe("digest@2026-11-05T10:15:00.000Z");
  });
});
