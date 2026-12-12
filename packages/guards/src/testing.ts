// Conformance helpers: an offender and a clean file per built-in rule, and expectCaught, which holds any rule
// (custom ones included) to its planted offender the same way the engine does.
import { InvariantError } from "@keel-kit/result";
import { type Hit, NUL_BYTE_RULE_ID, type Rule, ruleApplies } from "./engine.ts";
import { LEAK_RULE_ID, leakPlant } from "./leak.ts";
import { AMBIENT_RULE_ID } from "./owners.ts";
import type { SourceFile } from "./parse.ts";

export interface FixturePair {
  readonly offender: SourceFile;
  readonly clean: SourceFile;
}

export type BuiltInRuleId = "nul-byte" | "leak" | "fixed-sleep" | "wall-clock-bound" | "ambient";

/**
 * One offender and one clean file per built-in rule. The leak offender is a generic leak, caught with any terms
 * (no term ever appears here); the ambient pair assumes `ambientRule({ allow: [] })`.
 */
export const guardFixtures: Readonly<Record<BuiltInRuleId, FixturePair>> = {
  [NUL_BYTE_RULE_ID]: {
    offender: { path: "fixture/nul.ts", text: "const a = 1;\nconst b = 'x\0y';\n" },
    clean: { path: "fixture/nul.ts", text: "const a = 1;\nconst b = 'x\\0y';\n" },
  },
  [LEAK_RULE_ID]: {
    offender: leakPlant(),
    clean: {
      path: "fixture/leak.md",
      text: "Write to someone@example.com from /home/runner/work.\n",
    },
  },
  "fixed-sleep": {
    offender: {
      path: "fixture/sleep.test.ts",
      text: "const tick = () => new Promise((r) => setTimeout(r, 20));\nawait tick();\n",
    },
    clean: {
      path: "fixture/sleep.test.ts",
      text: "vi.useFakeTimers();\nawait vi.advanceTimersByTimeAsync(500);\nawait new Promise((r) => setTimeout(r, 0));\n",
    },
  },
  "wall-clock-bound": {
    offender: {
      path: "fixture/bound.test.ts",
      text: "const t0 = Date.now();\nawait work();\nexpect(Date.now() - t0).toBeLessThan(100);\n",
    },
    clean: {
      path: "fixture/bound.test.ts",
      text: "const t0 = clock.now();\nawait work();\nexpect(events).toEqual(['start', 'done']);\n",
    },
  },
  [AMBIENT_RULE_ID]: {
    offender: {
      path: "fixture/ambient.ts",
      text: "export const stamp = (): number => Date.now();\n",
    },
    clean: {
      path: "fixture/ambient.ts",
      text: "export const stamp = (clock: { now(): number }): number => clock.now();\n",
    },
  },
};

/**
 * Scans `plant` with `rule` and returns the hits. A rule that does not read the plant (its file type, or a path
 * outside the rule's `paths`), or finds nothing in it, is a bug in the rule: InvariantError.
 */
export function expectCaught(rule: Rule, plant: SourceFile): readonly Hit[] {
  if (!ruleApplies(rule, plant.path))
    throw new InvariantError(
      `rule ${rule.id} does not read ${plant.path}: its extensions or paths miss the plant`,
    );
  const hits = rule.scan(plant);
  if (hits.length === 0)
    throw new InvariantError(`rule ${rule.id} did not catch its planted offender ${plant.path}`);
  return hits;
}
