import { describe, expect, it } from "vitest";
import { type Rule, scanSources } from "../src/index.ts";
import { fixedSleepRule, TIMING_TEST_PATHS, wallClockBoundRule } from "../src/timing.ts";

const lines = (text: string, rule = fixedSleepRule): number[] =>
  rule.scan({ path: "fixture.test.ts", text }).map((h) => h.line);

describe("fixed-sleep", () => {
  it("flags setTimeout(resolve, N) in a Promise executor, under any parameter name or wrapper", () => {
    expect(lines("await new Promise((resolve) => setTimeout(resolve, 50));")).toEqual([1]);
    expect(lines("await new Promise(function (done, fail) { setTimeout(done, 5); });")).toEqual([
      1,
    ]);
    expect(lines("await new Promise((r) => setTimeout(() => r(), 30));")).toEqual([1]);
    expect(lines("await new Promise((r) => setTimeout(function () { r(); }, 30));")).toEqual([1]);
  });

  it("resolves numeric separators, file consts and simple arithmetic, and counts an unreadable N as a wait", () => {
    expect(lines("await new Promise((r) => setTimeout(r, 1_000));")).toEqual([1]);
    expect(lines("const T = 20;\nawait new Promise((r) => setTimeout(r, T * 2 + 1));")).toEqual([
      2,
    ]);
    expect(lines("await new Promise((r) => setTimeout(r, opts.delay));")).toEqual([1]);
  });

  it("does not flag a yield, a non-resolve callback or fake timers", () => {
    expect(lines("await new Promise((r) => setTimeout(r, 0));")).toEqual([]);
    expect(lines("await new Promise((r) => setTimeout(r));")).toEqual([]);
    expect(lines("const Z = 5 - 5;\nawait new Promise((r) => setTimeout(r, Z));")).toEqual([]);
    expect(lines("setTimeout(() => { flag = true; }, 50);")).toEqual([]);
    expect(lines("new Promise((resolve) => { setTimeout(() => other(), 50); });")).toEqual([]);
    expect(lines("vi.useFakeTimers();\nawait vi.advanceTimersByTimeAsync(500);")).toEqual([]);
  });

  it("flags timers/promises setTimeout under any alias or namespace", () => {
    expect(
      lines('import { setTimeout as delay } from "node:timers/promises";\nawait delay(25);'),
    ).toEqual([2]);
    expect(lines('import * as tp from "node:timers/promises";\nawait tp.setTimeout(25);')).toEqual([
      2,
    ]);
  });

  it("counts a sleep helper at each call site with the call's N, and an uncalled fixed helper once", () => {
    const helper = "const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));\n";
    expect(lines(`${helper}await sleep(10);\nawait sleep(0);\nawait sleep(20);`)).toEqual([2, 4]);
    expect(lines("const tick = () => new Promise((r) => setTimeout(r, 20));")).toEqual([1]);
    expect(
      lines(
        "async function run() {\n  prepare();\n  await new Promise((r) => setTimeout(r, 9));\n}",
      ),
    ).toEqual([3]);
  });
});

describe("fixed-sleep, the test-runner idioms", () => {
  it("flags a timer that calls a test's done callback, under any name or wrapper", () => {
    expect(lines('test("b", (done) => {\n  setTimeout(done, 1500);\n});')).toEqual([2]);
    expect(lines('it("b", function (finish) { setTimeout(() => finish(), 20); });')).toEqual([1]);
    expect(lines('it.only("b", (t, done) => { setTimeout(done, 20); });')).toEqual([1]);
    expect(lines("beforeEach((done) => { setTimeout(done, 20); });")).toEqual([1]);
    expect(lines('test("b", (done) => { setTimeout(done, 0); });')).toEqual([]);
    expect(lines('test("b", (done) => { setTimeout(() => other(), 20); done(); });')).toEqual([]);
    expect(lines("run((done) => { setTimeout(done, 20); });")).toEqual([]);
  });

  it("flags a framework sleep verb such as waitForTimeout, and leaves a zero wait alone", () => {
    expect(
      lines('test("c", async ({ page }) => {\n  await page.waitForTimeout(2000);\n});'),
    ).toEqual([2]);
    expect(lines("const T = 50;\nawait frame.waitForTimeout(T);")).toEqual([2]);
    expect(lines("await page.waitForTimeout(0);")).toEqual([]);
    expect(lines("await page.waitForSelector('#done');")).toEqual([]);
  });
});

describe("where the timing rules apply", () => {
  const SLEEP = "export const wait = () => new Promise((r) => setTimeout(r, 1000));\n";
  const scanned = (rule: Rule, paths: readonly string[]): string[] =>
    scanSources({ files: new Map(paths.map((p) => [p, SLEEP])), rules: [rule] }).findings.map(
      (f) => f.path,
    );

  it("reads test files only by default", () => {
    expect(fixedSleepRule.paths).toEqual(TIMING_TEST_PATHS);
    expect(wallClockBoundRule.paths).toEqual(TIMING_TEST_PATHS);
    expect(
      scanned(fixedSleepRule, [
        "src/poll.ts",
        "test/poll.ts",
        "pkg/test/helpers/wait.ts",
        "src/poll.test.ts",
        "src/poll.spec.tsx",
        "src/__tests__/poll.ts",
        "tests/poll.ts",
      ]),
    ).toEqual([
      "pkg/test/helpers/wait.ts",
      "src/__tests__/poll.ts",
      "src/poll.spec.tsx",
      "src/poll.test.ts",
      "test/poll.ts",
      "tests/poll.ts",
    ]);
  });

  it("takes another scope by path", () => {
    const everywhere: Rule = { ...fixedSleepRule, paths: ["**/*"] };
    expect(scanned(everywhere, ["src/poll.ts", "test/poll.ts"])).toEqual([
      "src/poll.ts",
      "test/poll.ts",
    ]);
    const e2e: Rule = { ...fixedSleepRule, paths: ["e2e/**"] };
    expect(scanned(e2e, ["e2e/flow.ts", "test/poll.ts"])).toEqual(["e2e/flow.ts"]);
  });
});

describe("fixed-sleep, more cases", () => {
  // More cases: [source, flagged lines].
  const cases: readonly (readonly [string, readonly number[]])[] = [
    ["await new Promise((r) => setTimeout(() => { r(1); }, 30));", [1]],
    ["const T = 20;\nawait new Promise((r) => setTimeout(r, T));", [2]],
    ["const Z = 0;\nawait new Promise((r) => setTimeout(r, Z));", []],
    ["setTimeout(cb, 50);", []],
    ['import { setTimeout } from "timers/promises";\nawait setTimeout(25, "v");', [2]],
    ['import { setTimeout as d } from "node:timers/promises";\nawait d(0);', []],
    ['import { setTimeout as d } from "some-lib";\nawait d(25);', []],
    [
      "const tick = () => new Promise((r) => setTimeout(r, 20));\nawait tick();\nawait tick();",
      [2, 3],
    ],
    [
      "const sleep = (ms) => new Promise((r) => setTimeout(r, ms));\nawait sleep(10);\nawait sleep(0);\nawait sleep(T);\nfunction other() { return sleep(5); }",
      [2, 4, 5],
    ],
    [
      "function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }\nasync function nap() { await new Promise((r) => setTimeout(r, 7)); }\nawait sleep(1);\nawait nap();",
      [3, 4],
    ],
    ["const sleep = (ms) => new Promise((r) => setTimeout(r, ms));", []],
    ["const y = () => new Promise((r) => setTimeout(r, 0));\nawait y();", []],
    ["const y = () => new Promise((r) => setTimeout(r));\nawait y();", []],
    ["const y = () => new Promise((r) => setTimeout(r));", []],
    ["const s = (ms = 20) => new Promise((r) => setTimeout(r, ms));\nawait s();", [2]],
    ["const s = (ms = 0) => new Promise((r) => setTimeout(r, ms));\nawait s();", []],
    ["await new Promise((r) => globalThis.setTimeout(r, 50));", [1]],
    ["await new Promise((r) => window.setTimeout(r, 50));", [1]],
    [
      "async function boot() {\n  start();\n  await new Promise((r) => setTimeout(r, 40));\n  finish();\n}\nawait boot();",
      [3],
    ],
  ];
  it.each(cases)("%s", (text, expected) => {
    expect(lines(text)).toEqual(expected);
  });
});

const bound = (text: string): number[] => lines(text, wallClockBoundRule);

describe("wall-clock-bound", () => {
  it("flags an expect on a clock delta bounded by a number", () => {
    expect(bound("const t0 = Date.now();\nexpect(Date.now() - t0).toBeLessThan(100);")).toEqual([
      2,
    ]);
    expect(
      bound(
        "const t0 = performance.now();\nconst t1 = performance.now();\nexpect(t1 - t0).not.toBeGreaterThan(5);",
      ),
    ).toEqual([3]);
    expect(
      bound(
        "const t0 = Date.now();\nconst dt = Date.now() - t0;\nexpect(dt).toBeLessThanOrEqual(5);",
      ),
    ).toEqual([3]);
  });

  it("leaves injected clocks and other matchers alone", () => {
    expect(bound("const t0 = clock.now();\nexpect(clock.now() - t0).toBeLessThan(100);")).toEqual(
      [],
    );
    expect(bound("const t0 = Date.now();\nexpect(Date.now() - t0).toBeDefined();")).toEqual([]);
  });

  // More cases: [source, flagged lines].
  const cases: readonly (readonly [string, readonly number[]])[] = [
    ["expect(start - performance.now()).toBeGreaterThan(1);", [1]],
    ["expect(Date.now() - a).toBeLessThanOrEqual(1);", [1]],
    ["expect(Date.now() - a).toBeGreaterThanOrEqual(1);", [1]],
    ["expect(Date.now() - a).not.toBeLessThan(1);", [1]],
    ["expect(row.at).toBeGreaterThan(Date.now());", []],
    ["const now = Date.now();\nexpect(now).toBeGreaterThan(0);", []],
    ["expect(Date.now() - t0).toBe(5);", []],
    ["expect(a - b).toBeLessThan(5);", []],
    ["const b = performance.now();\nexpect(b - x).toBeLessThan(5);", []],
    ["expect(Date.now() + x).toBeLessThan(5);", []],
    ["expect(outcome.elapsedMs).toBeLessThan(100);", []],
  ];
  it.each(cases)("%s", (text, expected) => {
    expect(bound(text)).toEqual(expected);
  });
});
