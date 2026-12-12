import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadFailureMessage, main, parseCliArgs } from "../src/cli.ts";

let scratch = "";
afterEach(() => {
  vi.restoreAllMocks();
  if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
  scratch = "";
});

/** A folder holding guard.config.ts with `body`; `leak` is the module URL of the package's leak entry. */
const configDir = (body: (leak: string) => string): string => {
  scratch = mkdtempSync(join(tmpdir(), "guards-cli-"));
  const leak = pathToFileURL(join(import.meta.dirname, "..", "src", "leak.ts")).href;
  writeFileSync(join(scratch, "guard.config.ts"), body(leak));
  return scratch;
};

const stderr = (): string[] => {
  const err: string[] = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => {
    err.push(line);
  });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  return err;
};

describe("keel-guard", () => {
  it("prints its usage and exits 0 on --help and -h", async () => {
    for (const flag of ["--help", "-h"]) {
      const out: string[] = [];
      vi.spyOn(console, "log").mockImplementation((line: string) => {
        out.push(line);
      });
      expect(await main([flag])).toBe(0);
      expect(out.join("\n")).toContain("usage: keel-guard [--config guard.config.ts]");
      vi.restoreAllMocks();
    }
  });

  it("refuses an unknown argument with exit 2 and the usage", async () => {
    const err: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => {
      err.push(line);
    });
    expect(await main(["--nope"])).toBe(2);
    expect(err.join("\n")).toContain("keel-guard: unknown argument\nusage: keel-guard");
    expect(parseCliArgs(["--", "--config", "g.ts"])).toEqual({ config: "g.ts" });
  });

  it("prints why the config failed to load: the config's own error", async () => {
    const dir = configDir(
      () => 'throw new Error("leak terms unusable: absent");\nexport default {};\n',
    );
    const err = stderr();
    expect(await main(["--config", join(dir, "guard.config.ts")])).toBe(2);
    expect(err.join("\n")).toContain(
      "keel-guard: the config failed to load: Error: leak terms unusable: absent",
    );
  });

  it("names the missing config file", async () => {
    scratch = mkdtempSync(join(tmpdir(), "guards-cli-"));
    const err = stderr();
    expect(await main(["--config", join(scratch, "guard.config.ts")])).toBe(2);
    expect(err.join("\n")).toMatch(/the config failed to load: .*ERR_MODULE_NOT_FOUND/);
  });

  it("adds the module-type hint when the config was read as CommonJS", () => {
    const message = loadFailureMessage(
      new SyntaxError("Cannot use import statement outside a module\n    at line 1"),
    );
    expect(message).toBe(
      'keel-guard: the config failed to load: SyntaxError: Cannot use import statement outside a module. The config and the local modules it imports load as ES modules: set "type": "module" in package.json, or name each of them .mts and pass --config guard.config.mts.',
    );
    // A .mts config that imports a local .ts module in a CommonJS package: Node reads that module as CommonJS.
    const imported = new SyntaxError(
      "The requested module './timing.ledger.ts' does not provide an export named 'TIMING_LEDGER'",
    );
    expect(loadFailureMessage(imported)).toContain('"type": "module"');
    const coded = Object.assign(new Error("Unknown file extension"), {
      code: "ERR_UNKNOWN_FILE_EXTENSION",
    });
    expect(loadFailureMessage(coded)).toContain("(ERR_UNKNOWN_FILE_EXTENSION)");
    expect(loadFailureMessage(coded)).toContain('"type": "module"');
    expect(loadFailureMessage("plain")).toBe("keel-guard: the config failed to load: plain");
  });

  it("says when the --tarballs directory is missing, apart from an empty one", async () => {
    const dir = configDir(
      (leak) => `import { leakPlant, leakRule } from ${JSON.stringify(leak)};
export default {
  root: ".",
  include: ["**/*"],
  files: "glob",
  rules: [leakRule({ brand: [], vocabulary: [], token: [] })],
  minFiles: 1,
  plants: { leak: leakPlant() },
};
`,
    );
    mkdirSync(join(dir, "empty"));
    const err = stderr();
    expect(
      await main(["--config", join(dir, "guard.config.ts"), "--tarballs", join(dir, "nope")]),
    ).toBe(2);
    expect(err.join("\n")).toContain("keel-guard: cannot read the --tarballs directory");
    expect(
      await main(["--config", join(dir, "guard.config.ts"), "--tarballs", join(dir, "empty")]),
    ).toBe(2);
    expect(err.join("\n")).toContain("keel-guard: no .tgz files to scan");
  });
});
