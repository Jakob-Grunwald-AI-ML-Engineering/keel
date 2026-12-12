# @keel-kit/cron

## Purpose

Pure five-field cron, always read in an explicit IANA time zone. It parses an expression into typed sets or a
typed failure, and computes the next run, the latest slot within a lookback, the slots in a range, and the key
of one slot. Times are epoch milliseconds. It uses only `Intl`, runs on any platform, logs nothing and fires
nothing: the caller's own ticker loop decides when to ask (see [A ticker loop](#a-ticker-loop)).

## Install

```sh
pnpm add @keel-kit/cron @keel-kit/result zod
```

Pin exact versions in applications; inside keel, `@keel-kit/result` and `zod` are caret peers. Available once
keel's packages are published. Node 22.18 or newer, or any runtime with full `Intl` time-zone data.

| Entry | Platform | Imports |
|---|---|---|
| `@keel-kit/cron` | neutral | `@keel-kit/result`, `zod` (peers) |

## API

```ts
const CronFailures: Failures<{ field_count: { field?: number }; syntax: { field?: number };
  out_of_range: { field?: number }; bad_step: { field?: number }; unsupported: { field?: number };
  bad_zone: { field?: number } }>;                               // field: 0-based index of the field at fault
type CronFailure = FailureOf<typeof CronFailures>;
interface CronSpec {
  readonly source: string;                                       // the expression as given
  readonly fields: readonly [ReadonlySet<number>, ReadonlySet<number>, ReadonlySet<number>,
    ReadonlySet<number>, ReadonlySet<number>];                   // minute, hour, day of month, month, day of week
  readonly domRestricted: boolean;                               // the field is not a bare *
  readonly dowRestricted: boolean;
}
function parseCron(expr: string): Result<CronSpec, CronFailure>;
function isTimeZone(zone: string): boolean;
function nextAfter(spec: CronSpec, afterMs: number, zone: string): number | null;
function latestSlot(spec: CronSpec, nowMs: number, o: { lookbackMs: number; zone: string }): number | null;
function slotsBetween(spec: CronSpec, fromMs: number, toMs: number, o: { zone: string; limit: number }): number[];
function slotKey(name: string, slotMs: number): string;
```

### Syntax

Each field takes `*`, a number, a range `a-b`, a step `*/n`, `a-b/n` or `a/n`, and comma lists of those.
`a/n` runs from `a` to the end of the field. Day of week counts 0-6 from Sunday, and 7 is Sunday too.

| Field | Values |
|---|---|
| minute | 0-59 |
| hour | 0-23 |
| day of month | 1-31 |
| month | 1-12 |
| day of week | 0-7 |

What is refused, and as which kind:

- `field_count`: not exactly five fields, an empty expression included. Seconds are not supported.
- `syntax`: an item that cannot be read, such as `1-*`, an empty list item, or a token that is not a plain
  decimal number (`0x1`, `1e1`, `+5`, `1.5`, `x`).
- `out_of_range`: a value outside the field's bounds.
- `bad_step`: a step of 0 or one that is not a whole number.
- `unsupported`: only these named features: `@` shortcuts, three-letter month and day names (`JAN`, `mon-fri`),
  `L`, `LW`, `nL`, `nW`, `n#m`, `?`, and ranges that wrap around (`22-2`).
- `bad_zone`: never returned by this package. A caller that validates a stored zone with `isTimeZone` makes it
  with `CronFailures.make("bad_zone", message)`, so a bad zone and a bad expression share one failure set.

A day of month that a month lacks (`30 2`) is not refused; it never fires, and `nextAfter` returns null.

### Days

When both day fields are restricted, a day matching either one fires, as in standard cron. When only one is
restricted, that one decides. A field counts as unrestricted only when it is a bare `*`; `*/1` restricts it.

### Zones and daylight saving

Every computation takes the zone; there is no default and no machine zone. `isTimeZone` accepts the IANA names
the runtime knows and refuses fixed offsets such as `+01:00`, which have no daylight-saving rules. Passing a
zone that `isTimeZone` refuses to the slot functions is a bug and throws `InvariantError`.

- A wall-clock minute that does not exist (the hour skipped in spring) is skipped.
- A wall-clock minute that occurs twice (the hour repeated in autumn) fires once, at its first occurrence.

### Slots

- `nextAfter(spec, afterMs, zone)`: the first slot strictly after `afterMs`, or null when none falls within 8
  years, which is enough for a slot on Feb 29, or within the supported range.
- `latestSlot(spec, nowMs, { lookbackMs, zone })`: the newest slot in `[nowMs - lookbackMs, nowMs]`, both ends
  included, or null. A tick that lands late still finds its slot; anything older than the lookback is dropped,
  not replayed. The window is exact to the millisecond and does not start at a whole minute. A lookback longer
  than 8 years searches only the last 8: any slot that exists recurs within them.
- `slotsBetween(spec, fromMs, toMs, { zone, limit })`: the slots in `(fromMs, toMs]`, ascending, at most
  `limit`.
- `slotKey(name, slotMs)`: `<name>@<ISO-8601 UTC instant>`, the key that makes firing a slot idempotent.

Times are supported within ±(8.64e15 ms − 2,931 days), the JavaScript Date range less room for the 8-year
search; every slot a function returns lies inside it. A time that is not finite or lies outside that range, a
negative lookback and a limit that is not a whole number are bugs and throw `InvariantError`. A lookback that
reaches before the range stops at its start.

```ts
const parsed = parseCron("0 9 * * 1-5");
if (!parsed.ok) return err(parsed.error);
const slot = latestSlot(parsed.value, now, { lookbackMs: 2 * 60_000, zone: "Europe/Berlin" });
if (slot !== null) await fire(slotKey("weekday-digest", slot));
```

### A ticker loop

cron takes no clock and fires nothing, so the caller polls. One way, with `every` and `systemClock` from
`@keel-kit/base` (a separate install): tick more often than the lookback, take the latest slot, and claim its
key once, for example with an insert that a unique key on `key` lets succeed only once.

```ts
import { every, systemClock } from "@keel-kit/base";
import { latestSlot, parseCron, slotKey } from "@keel-kit/cron";

const parsed = parseCron("0 9 * * 1-5");
if (!parsed.ok) throw new Error(parsed.error.message);
const spec = parsed.value;
const clock = systemClock();
const stop = every(
  clock,
  30_000,
  async () => {
    const slot = latestSlot(spec, clock.now(), { lookbackMs: 2 * 60_000, zone: "Europe/Berlin" });
    if (slot === null) return;
    if (await claim(slotKey("weekday-digest", slot))) await sendDigest(); // claim: true the first time only
  },
  { immediate: true },
);
```

A tick that lands up to the lookback late still finds its slot, and the claimed key keeps a second tick or a
second process from firing it again. Downtime longer than the lookback drops the slots it covered. In tests,
pass `fakeClock()` from `@keel-kit/base/testing/clock` instead of `systemClock()` and `advance` it.

## Seams

None: the package is pure and the zone is always passed in. It declares no seam, so it has no `./testing`
subpath.

## Testing

- `test/parse.test.ts`: steps, ranges, lists, `a/n`, Sunday as 7, the restricted flags, and every failure kind
  with its field index, and tokens that are not plain decimal numbers read as `syntax`, not `unsupported`.
- `test/slots.test.ts`: table cases for `nextAfter`, `latestSlot` and `slotsBetween`, including the cases both
  source implementations carried (read in UTC and in a fixed-offset IANA zone), either-day matching, Feb 29,
  the 8-year horizon, the lookback edges, and the skipped and repeated hours in Europe/Berlin and
  America/New_York.
- `test/slots.test.ts` also covers both ends of the supported range and the times beyond it.
- `test/reference.test.ts`: every offset change from 2026 to 2033 in Europe/Berlin, America/New_York and
  Pacific/Auckland, and the day-long jumps of Pacific/Kiritimati (1994), Pacific/Apia (2011) and America/Sitka
  (1867, a clock set back across midnight), compared with an independent minute-by-minute reading for
  `nextAfter`, `latestSlot` and `slotsBetween`; and a seeded property test that the slot after `latestSlot(t)`
  lies after `t` and equals `nextAfter(t)`.

## Lessons

- A fixed UTC offset is wrong for half the year in any zone with daylight saving. The zone is a name, resolved
  per instant through `Intl`.
- An expression the reader cannot honour gives no time rather than a wrong one: parse failures are typed, and a
  schedule that cannot fire returns null.
- A second copy of the parser drifts. One parser, one matcher, one slot key.
- Ticks land late. `latestSlot` with a lookback catches the slot a late tick would miss, and an idempotent key
  stops a slot from firing twice; the lookback bounds how much is replayed after downtime.
- The lookback window is `[now - lookback, now]` to the millisecond, not started at a whole minute. Flooring
  `now` to the minute quietly adds up to 59.999 s of tolerance; a caller that wants that slack widens the
  lookback instead.
- `5/10` means from 5 to the end of the field, as in the common dialects.
- Searching minute by minute is slow across years. The search walks wall-clock days, checks the day fields
  arithmetically, and reads the zone's offset only for matching days; only a day with an offset change needs
  more than two zone lookups.
