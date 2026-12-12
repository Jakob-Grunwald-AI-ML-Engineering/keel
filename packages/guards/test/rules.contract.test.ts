// Every built-in rule catches its offender and passes its clean twin, through the helpers consumers use.
import { isInvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import { nulByteRule, type Rule } from "../src/index.ts";
import { leakRule } from "../src/leak.ts";
import { ambientRule } from "../src/owners.ts";
import { type BuiltInRuleId, expectCaught, guardFixtures } from "../src/testing.ts";
import { fixedSleepRule, wallClockBoundRule } from "../src/timing.ts";

const RULES: Readonly<Record<BuiltInRuleId, Rule>> = {
  "nul-byte": nulByteRule,
  leak: leakRule({ brand: ["quuxcorp"], vocabulary: ["zorblax"], token: ["qx"] }),
  "fixed-sleep": fixedSleepRule,
  "wall-clock-bound": wallClockBoundRule,
  ambient: ambientRule({ allow: [] }),
};

describe("built-in rules against guardFixtures", () => {
  const ids: readonly BuiltInRuleId[] = [
    "nul-byte",
    "leak",
    "fixed-sleep",
    "wall-clock-bound",
    "ambient",
  ];
  for (const id of ids) {
    const rule = RULES[id];
    const pair = guardFixtures[id];
    it(`${id} catches its offender and passes its clean file`, () => {
      expect(rule.id).toBe(id);
      expect(expectCaught(rule, pair.offender).length).toBeGreaterThan(0);
      expect(rule.scan(pair.clean)).toEqual([]);
    });
  }
});

describe("expectCaught", () => {
  it("fails a rule that misses its plant, does not read its file type or is scoped away from it", () => {
    const blind: Rule = { id: "blind", extensions: [".ts"], scan: () => [] };
    const scoped: Rule = { ...blind, scan: () => [{ line: 1, snippet: "x" }], paths: ["test/**"] };
    for (const [rule, plant] of [
      [blind, { path: "p.ts", text: "x" }],
      [blind, { path: "p.css", text: "x" }],
      [scoped, { path: "src/p.ts", text: "x" }],
    ] as const) {
      let thrown: unknown;
      try {
        expectCaught(rule, plant);
      } catch (error) {
        thrown = error;
      }
      expect(isInvariantError(thrown)).toBe(true);
    }
  });
});
