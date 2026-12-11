import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixture = (path: string): string =>
  fileURLToPath(new URL(`fixtures/${path}`, import.meta.url));

interface Run {
  readonly code: number | null;
  readonly out: string;
}

function run(bin: string, args: readonly string[]): Run {
  const result = spawnSync(`${root}node_modules/.bin/${bin}`, args, {
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const tsc = (project: string): Run => run("tsc", ["-p", fixture(project), "--pretty", "false"]);
const oxlint = (preset: string, files: readonly string[]): Run =>
  run("oxlint", [
    "-c",
    `${root}${preset}`,
    "--disable-nested-config",
    "--format",
    "unix",
    ...files.map(fixture),
  ]);

describe("dev-config presets", () => {
  it("rejects an enum under erasableSyntaxOnly", () => {
    const result = tsc("enum/tsconfig.json");
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("TS1294");
  });

  it("rejects an extensionless relative import under node-app but not under app", () => {
    const nodeApp = tsc("ext/tsconfig.node-app.json");
    expect(nodeApp.code).not.toBe(0);
    expect(nodeApp.out).toContain("TS2835");
    expect(tsc("ext/tsconfig.app.json")).toEqual({ code: 0, out: "" });
  });

  it("bans node:fs and document under oxlint-neutral and passes neutral code", () => {
    const banned = oxlint("oxlint-neutral.json", ["neutral/node-fs.ts", "neutral/document.ts"]);
    expect(banned.code).toBe(1);
    expect(banned.out).toContain("no-nodejs-modules");
    expect(banned.out).toContain("no-restricted-globals");
    expect(oxlint("oxlint-neutral.json", ["neutral/clean.ts"]).code).toBe(0);
  });

  it("reports a floating promise across a keel-source import, so type-aware lint is on", () => {
    // The import resolves only through the keel-source condition; tsc proves it resolves.
    expect(tsc("floating/tsconfig.json")).toEqual({ code: 0, out: "" });
    const result = oxlint("oxlint.json", ["floating/src/use.ts", "floating/src/load.ts"]);
    expect(result.code).toBe(1);
    expect(result.out).toContain("no-floating-promises");
    expect(result.out).toContain("use.ts");
  });
});
