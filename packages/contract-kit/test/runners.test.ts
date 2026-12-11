// Runs the sample contract in test/fixtures through both bindings, each fixture in its own
// process, and checks exit codes and the decisive output. The fixtures are outside the
// workspace's test globs because some of them fail on purpose.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const pkg = fileURLToPath(new URL("..", import.meta.url));

interface Run {
  readonly code: number | null;
  readonly out: string;
}

function childEnv(): NodeJS.ProcessEnv {
  // A nested Vitest must not see the outer run's worker variables.
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  for (const key of Object.keys(env)) if (key.startsWith("VITEST")) delete env[key];
  delete env["FORCE_COLOR"];
  return env;
}

function spawn(command: string, args: readonly string[]): Run {
  const result = spawnSync(command, args, { cwd: pkg, encoding: "utf8", env: childEnv() });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const underVitest = (fixture: string): Run =>
  spawn(`${pkg}node_modules/.bin/vitest`, [
    "run",
    "--reporter=verbose",
    "--config",
    "test/fixtures/vitest.config.ts",
    `test/fixtures/${fixture}.vitest.ts`,
  ]);

const underNodeTest = (fixture: string): Run =>
  spawn(process.execPath, [
    "--conditions=keel-source",
    "--test",
    "--test-reporter=spec",
    `test/fixtures/${fixture}.node.ts`,
  ]);

// Each test starts a runner process. A timeout of 0 leaves the test without a deadline.
describe("the sample contract under both runners", () => {
  it("passes, skips with the reason, makes once per case and cleans up in reverse", () => {
    const v = underVitest("pass");
    expect(v.code, v.out).toBe(0);
    expect(v.out).toContain("skipped one [skipped: sample skip]");
    expect(v.out).toContain("Tests  4 passed | 1 skipped (5)");
    const n = underNodeTest("pass");
    expect(n.code, n.out).toBe(0);
    expect(n.out).toContain("skipped one");
    expect(n.out).toContain("# sample skip");
    expect(n.out).toMatch(/✔ after: make once per run case/);
    expect(n.out).toContain("ℹ fail 0");
  }, 0);

  it("fails a throwing case, reports the label of a failing equal and aborts on timeout", () => {
    const v = underVitest("fail");
    expect(v.code, v.out).toBe(1);
    expect(v.out).toContain("boom in case");
    expect(v.out).toContain("LABEL-counter-value: expected { n: 1 } to strictly equal { n: 99 }");
    expect(v.out).toContain("Test timed out in 300ms");
    expect(v.out).toMatch(/✓ .*after: cleanups ran for the throwing and the timed-out case/);
    expect(v.out).toContain("Tests  3 failed | 1 passed (4)");
    const n = underNodeTest("fail");
    expect(n.code, n.out).toBe(1);
    expect(n.out).toContain("boom in case");
    expect(n.out).toContain("LABEL-counter-value: Expected values to be strictly deep-equal");
    expect(n.out).toContain("test timed out after 300ms");
    expect(n.out).toMatch(/✔ after: cleanups ran for the throwing and the timed-out case/);
  }, 0);

  it("fails the file on a skip of an unknown case", () => {
    const message = 'contract "counter": skip names unknown case "no such case"';
    const v = underVitest("unknown-skip");
    expect(v.code, v.out).toBe(1);
    expect(v.out).toContain(`ContractDefinitionError: ${message}`);
    const n = underNodeTest("unknown-skip");
    expect(n.code, n.out).toBe(1);
    expect(n.out).toContain(`ContractDefinitionError: ${message}`);
  }, 0);

  it("fails the file on a skip with a blank reason", () => {
    const message = 'contract "counter": skip of "skipped one" needs a reason';
    const v = underVitest("blank-reason");
    expect(v.code, v.out).toBe(1);
    expect(v.out).toContain(`ContractDefinitionError: ${message}`);
    const n = underNodeTest("blank-reason");
    expect(n.code, n.out).toBe(1);
    expect(n.out).toContain(`ContractDefinitionError: ${message}`);
  }, 0);
});
