import { describe, expect, it } from "vitest";
import { type CronFailure, CronFailures, type CronSpec, parseCron } from "../src/index.ts";

function spec(expr: string): CronSpec {
  const parsed = parseCron(expr);
  if (!parsed.ok) throw new Error(`${expr}: ${parsed.error.message}`);
  return parsed.value;
}

function failure(expr: string): CronFailure {
  const parsed = parseCron(expr);
  if (parsed.ok) throw new Error(`${expr} parsed`);
  return parsed.error;
}

const sorted = (set: ReadonlySet<number>): number[] => [...set].toSorted((a, b) => a - b);

describe("parseCron reads the closed syntax", () => {
  it.each([
    ["*/15", 0, [0, 15, 30, 45]],
    ["5/20", 0, [5, 25, 45]],
    ["10-14", 1, [10, 11, 12, 13, 14]],
    ["8-18/4", 1, [8, 12, 16]],
    ["1,15,31", 2, [1, 15, 31]],
    ["1-3,10", 3, [1, 2, 3, 10]],
    ["5,7", 4, [0, 5]],
    ["0-7", 4, [0, 1, 2, 3, 4, 5, 6]],
    ["07", 0, [7]],
  ] as const)("%s in field %i", (text, index, values) => {
    const fields = ["0", "0", "1", "1", "*"];
    fields[index] = text;
    expect(sorted(spec(fields.join(" ")).fields[index])).toEqual(values);
  });

  it("keeps the source, accepts any whitespace and flags restricted day fields", () => {
    const s = spec("  0 9\t* *  1-5 ");
    expect(s.source).toBe("  0 9\t* *  1-5 ");
    expect(s.domRestricted).toBe(false);
    expect(s.dowRestricted).toBe(true);
    // Only a bare * leaves a day field unrestricted.
    expect(spec("0 0 */1 * *").domRestricted).toBe(true);
  });
});

describe("parseCron returns every failure kind", () => {
  it.each([
    ["", "field_count", undefined],
    ["* * * *", "field_count", undefined],
    ["0 * * * * *", "field_count", undefined],
    ["1-* * * * *", "syntax", 0],
    ["* * , * *", "syntax", 2],
    ["* * * * 1--2", "syntax", 4],
    // Not a plain decimal number: unreadable, not a named dialect feature.
    ["0x1 * * * *", "syntax", 0],
    ["1e1 * * * *", "syntax", 0],
    ["x * * * *", "syntax", 0],
    ["* * * * 1MON", "syntax", 4],
    ["* * * * 5#", "syntax", 4],
    ["61 * * * *", "out_of_range", 0],
    ["* 24 * * *", "out_of_range", 1],
    ["* * 0 * *", "out_of_range", 2],
    ["* * * 13 *", "out_of_range", 3],
    ["* * * * 8", "out_of_range", 4],
    ["*/0 * * * *", "bad_step", 0],
    ["* */x * * *", "bad_step", 1],
    ["* 1-5/ * * *", "bad_step", 1],
    ["@daily", "unsupported", undefined],
    ["0 0 * * MON", "unsupported", 4],
    ["0 0 * JAN *", "unsupported", 3],
    ["0 0 L * *", "unsupported", 2],
    ["0 0 15W * *", "unsupported", 2],
    ["0 0 * * 5#2", "unsupported", 4],
    ["0 0 ? * 1", "unsupported", 2],
    ["0 0 * * mon-fri", "unsupported", 4],
    ["0 0 * JAN-MAR/2 *", "unsupported", 3],
    ["0 0 LW * *", "unsupported", 2],
    ["0 0 * * 5L", "unsupported", 4],
    ["5-1 * * * *", "unsupported", 0],
  ] as const)("%j is %s", (expr, kind, field) => {
    const f = failure(expr);
    expect(f.kind).toBe(kind);
    expect(f.field).toBe(field);
    expect(CronFailures.is(f)).toBe(true);
    expect(CronFailures.schema.safeParse(CronFailures.toWire(f)).success).toBe(true);
  });

  it("covers the declared kinds, bad_zone being made by callers that check a zone", () => {
    expect(CronFailures.kinds).toEqual([
      "field_count",
      "syntax",
      "out_of_range",
      "bad_step",
      "unsupported",
      "bad_zone",
    ]);
    expect(CronFailures.make("bad_zone", "unknown zone").kind).toBe("bad_zone");
  });
});
