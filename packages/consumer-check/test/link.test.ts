import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkConsumer } from "../src/index.ts";
import { keelLink, keelUnlink, LINK_STATE_FILE, repositoryRoot } from "../src/link.ts";
import { cleanRepo, json, type Manager, S, writeRepo } from "./repos.ts";

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function keelCheckout(): string {
  const keel = writeRepo({
    "package.json": json({ name: "keel-workspace", private: true }),
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/result/package.json": json({ name: `${S}/result` }),
    "packages/base/package.json": json({ name: `${S}/base` }),
  });
  disposers.push(keel.dispose);
  return keel.root;
}

/** A consumer with result installed the way the manager installs it: a symlink into the store, or a directory. */
function consumer(manager: Manager): string {
  const repo = writeRepo({
    ...cleanRepo(manager),
    "node_modules/.store/result/index.js": "export const installed = true;\n",
  });
  disposers.push(repo.dispose);
  const entry = join(repo.root, "node_modules", S, "result");
  mkdirSync(join(repo.root, "node_modules", S), { recursive: true });
  if (manager === "pnpm") {
    symlinkSync("../.store/result", entry, "dir");
  } else {
    mkdirSync(entry);
    writeFileSync(join(entry, "index.js"), "export const installed = true;\n");
  }
  return repo.root;
}

const findings = async (root: string): Promise<string[]> => {
  const result = await checkConsumer(root);
  return result.ok ? result.value.map((f) => f.check) : [result.error.kind];
};

describe("keelLink and keelUnlink", () => {
  for (const manager of ["pnpm", "npm"] as const) {
    it(`links and restores a ${manager} install`, async () => {
      const keel = keelCheckout();
      const root = consumer(manager);
      const entry = join(root, "node_modules", S, "result");

      const linked = keelLink(root, keel, ["result"]);
      expect(linked.ok).toBe(true);
      expect(readlinkSync(entry)).toBe(join(keel, "packages/result"));
      expect(await findings(root)).toEqual(["link-state"]);

      expect(keelUnlink(root)).toEqual({
        ok: true,
        value: { restored: [`node_modules/${S}/result`], untouched: [], skipped: [] },
      });
      if (manager === "pnpm") expect(readlinkSync(entry)).toBe("../.store/result");
      else expect(readFileSync(join(entry, "index.js"), "utf8")).toContain("installed");
      expect(lstatSync(join(root, "node_modules")).isDirectory()).toBe(true);
      expect(await findings(root)).toEqual([]);
    });
  }

  it("changes nothing for a package keel does not have or that is not installed", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const unknown = keelLink(root, keel, ["result", "nope"]);
    expect(unknown.ok ? undefined : unknown.error.kind).toBe("unknown_package");
    const missing = keelLink(root, keel, ["base"]);
    expect(missing.ok ? undefined : missing.error.kind).toBe("not_installed");
    expect(readlinkSync(join(root, "node_modules", S, "result"))).toBe("../.store/result");
    expect(() => lstatSync(join(root, LINK_STATE_FILE))).toThrow();
  });

  it("refuses a second link and an unlink with nothing linked", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const none = keelUnlink(root);
    expect(none.ok ? undefined : none.error.kind).toBe("not_linked");
    expect(keelLink(root, keel, ["result"]).ok).toBe(true);
    const again = keelLink(root, keel, ["result"]);
    expect(again.ok ? undefined : again.error.kind).toBe("already_linked");
  });

  it("names the same package twice (short and full) without failing half-way", () => {
    const keel = keelCheckout();
    const root = consumer("npm");
    const linked = keelLink(root, keel, ["result", `${S}/result`]);
    expect(linked.ok ? linked.value.links.map((l) => l.path) : linked.error.kind).toEqual([
      `node_modules/${S}/result`,
    ]);
  });

  it("undoes a link that stopped after moving the original aside", () => {
    const keel = keelCheckout();
    const root = consumer("npm");
    const entry = join(root, "node_modules", S, "result");
    expect(keelLink(root, keel, ["result"]).ok).toBe(true);
    // As if the process died between the move and the symlink: the entry is gone, the stash stays.
    unlinkSync(entry);

    expect(keelUnlink(root)).toEqual({
      ok: true,
      value: { restored: [`node_modules/${S}/result`], untouched: [], skipped: [] },
    });
    expect(readFileSync(join(entry, "index.js"), "utf8")).toContain("installed");
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(false);
  });

  it("recreates a pnpm store link that a stopped link removed", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const entry = join(root, "node_modules", S, "result");
    expect(keelLink(root, keel, ["result"]).ok).toBe(true);
    unlinkSync(entry);

    expect(keelUnlink(root).ok).toBe(true);
    expect(readlinkSync(entry)).toBe("../.store/result");
  });

  it("leaves an entry an install replaced, and drops the stale stash", () => {
    const keel = keelCheckout();
    const root = consumer("npm");
    const entry = join(root, "node_modules", S, "result");
    expect(keelLink(root, keel, ["result"]).ok).toBe(true);
    unlinkSync(entry);
    mkdirSync(entry);
    writeFileSync(join(entry, "index.js"), "export const reinstalled = true;\n");

    expect(keelUnlink(root)).toEqual({
      ok: true,
      value: { restored: [], untouched: [], skipped: [`node_modules/${S}/result`] },
    });
    expect(readFileSync(join(entry, "index.js"), "utf8")).toContain("reinstalled");
    expect(existsSync(join(root, "node_modules/.keel-link"))).toBe(false);
  });
});

/** Installs pnpm-style store links for the packages in the workspace package apps/web. */
function installInWeb(root: string, names: readonly string[]): string {
  const modules = join(root, "apps/web/node_modules", S);
  mkdirSync(modules, { recursive: true });
  for (const name of names)
    symlinkSync(`../../../../node_modules/.store/${name}`, join(modules, name), "dir");
  return modules;
}

describe("an interrupted link", () => {
  // The case needs a folder the process may not write to; root writes everywhere.
  it.skipIf(process.getuid?.() === 0)(
    "says why and what to do, and the unlink tells untouched entries from replaced ones",
    () => {
      const keel = keelCheckout();
      const root = consumer("pnpm");
      const web = installInWeb(root, ["result", "base"]);
      chmodSync(web, 0o555);
      disposers.unshift(() => chmodSync(web, 0o755));

      const linked = keelLink(root, keel, ["result", "base"]);
      expect(linked.ok ? undefined : linked.error).toMatchObject({
        kind: "io",
        path: `apps/web/node_modules/${S}/result`,
        message: expect.stringMatching(/EACCES.*run keel-unlink to undo the partial link$/),
      });
      chmodSync(web, 0o755);

      expect(keelUnlink(root)).toEqual({
        ok: true,
        value: {
          restored: [`node_modules/${S}/result`],
          untouched: [`apps/web/node_modules/${S}/base`, `apps/web/node_modules/${S}/result`],
          skipped: [],
        },
      });
      expect(readlinkSync(join(root, "node_modules", S, "result"))).toBe("../.store/result");
      expect(readlinkSync(join(web, "base"))).toBe("../../../../node_modules/.store/base");
    },
  );
});

describe("the repository root", () => {
  it("is the workspace root for a workspace package, and the link helpers refuse to act there", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const web = join(root, "apps/web");
    expect(repositoryRoot(web)).toBe(root);
    expect(repositoryRoot(join(web, "src/deep"))).toBe(root);
    expect(repositoryRoot(root)).toBe(root);

    const linked = keelLink(web, keel, ["result"]);
    expect(linked.ok ? undefined : linked.error).toMatchObject({
      kind: "not_repository_root",
      root,
    });
    const unlinked = keelUnlink(web);
    expect(unlinked.ok ? undefined : unlinked.error.kind).toBe("not_repository_root");
    expect(existsSync(join(web, LINK_STATE_FILE))).toBe(false);
    expect(readlinkSync(join(root, "node_modules", S, "result"))).toBe("../.store/result");
  });

  it("finds and undoes a link state a link from inside a workspace package left there", async () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const modules = installInWeb(root, []);
    const entry = join(modules, "result");
    symlinkSync(join(keel, "packages/result"), entry, "dir");
    const stray = join(root, "apps/web", LINK_STATE_FILE);
    mkdirSync(join(root, "apps/web/.keel"));
    writeFileSync(
      stray,
      JSON.stringify({
        keelDir: keel,
        links: [
          {
            package: `${S}/result`,
            path: `node_modules/${S}/result`,
            linkedTo: join(keel, "packages/result"),
            restore: { kind: "symlink", target: "../../../../node_modules/.store/result" },
          },
        ],
      }),
    );
    const check = await checkConsumer(root);
    expect(check.ok ? check.value.map((f) => `${f.check} ${f.where}`) : check.error.kind).toEqual([
      `link-state apps/web/${LINK_STATE_FILE}`,
    ]);
    const again = keelLink(root, keel, ["result"]);
    expect(again.ok ? undefined : again.error.kind).toBe("already_linked");

    expect(keelUnlink(root)).toEqual({
      ok: true,
      value: { restored: [`apps/web/node_modules/${S}/result`], untouched: [], skipped: [] },
    });
    expect(readlinkSync(entry)).toBe("../../../../node_modules/.store/result");
    expect(existsSync(stray)).toBe(false);
  });
});

/** Runs a bin from source, as Node strips its types. */
function runBin(
  name: string,
  args: readonly string[],
  cwd: string,
): { status: number | null; stdout: string; stderr: string } {
  const bin = join(import.meta.dirname, "../src/bin", `${name}.ts`);
  return spawnSync(process.execPath, ["--conditions=keel-source", bin, ...args], {
    cwd,
    encoding: "utf8",
  });
}

describe("the bins", () => {
  for (const flag of ["-h", "--help"]) {
    it(`keel-unlink ${flag} prints usage and leaves the link in place`, () => {
      const keel = keelCheckout();
      const root = consumer("pnpm");
      const entry = join(root, "node_modules", S, "result");
      expect(keelLink(root, keel, ["result"]).ok).toBe(true);

      const out = runBin("keel-unlink", [flag], root);
      expect([out.status, out.stdout]).toEqual([0, expect.stringContaining("usage: keel-unlink")]);
      expect(readlinkSync(entry)).toBe(join(keel, "packages/result"));
    });
  }

  it("keel-unlink refuses an argument it does not understand and changes nothing", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    expect(keelLink(root, keel, ["result"]).ok).toBe(true);

    for (const args of [["--force"], ["extra"]]) {
      const out = runBin("keel-unlink", args, root);
      expect([out.status, out.stderr]).toEqual([2, expect.stringContaining("usage: keel-unlink")]);
    }
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(true);
  });

  it("keel-check and keel-link answer --help with usage, and refuse an unknown flag", () => {
    const root = consumer("pnpm");
    for (const name of ["keel-check", "keel-link"]) {
      const help = runBin(name, ["--help"], root);
      expect([help.status, help.stdout]).toEqual([0, expect.stringContaining(`usage: ${name}`)]);
      const bad = runBin(name, ["--nope", "x", "y"], root);
      expect([bad.status, bad.stderr]).toEqual([2, expect.stringContaining(`usage: ${name}`)]);
    }
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(false);
  });

  it("names an unknown option in its own words", () => {
    const root = consumer("pnpm");
    const out = runBin("keel-check", ["--json"], root);
    expect([out.status, out.stderr]).toEqual([
      2,
      expect.stringContaining('keel-check: unknown option "--json"\n'),
    ]);
  });

  it("keel-link run from a workspace package links at the repository root", () => {
    const keel = keelCheckout();
    const root = consumer("pnpm");
    const out = runBin("keel-link", [keel, "result"], join(root, "apps/web"));
    expect(out.status).toBe(0);
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(true);
    expect(existsSync(join(root, "apps/web", LINK_STATE_FILE))).toBe(false);
    const undo = runBin("keel-unlink", [], join(root, "apps/web"));
    expect([undo.status, undo.stdout]).toEqual([0, expect.stringContaining("restored")]);
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(false);
  });

  it("keel-check exits 2 with a next step when the @keel-kit/result it runs on cannot load", () => {
    // As installed in a consumer: the bin resolves its peers from the consumer's node_modules,
    // where @keel-kit/result is a link to a folder that cannot load (a checkout that is not built).
    const root = consumer("pnpm");
    const tool = vendorTool(root);
    const outside = unbuiltCheckout();
    unlinkSync(join(root, "node_modules", S, "result"));
    const linked = join(outside, "packages/result");
    symlinkSync(linked, join(root, "node_modules", S, "result"), "dir");

    const out = runVendored(tool, "keel-check", [], root);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("keel-check: cannot load the packages it runs on");
    expect(out.stderr).toContain(`node_modules/${S}/result -> ${linked}`);
    expect(out.stderr).toContain("run keel-unlink if keel-link made a link");
    expect(out.stderr).not.toMatch(/^\s+at /m);

    // Run from a workspace package with the root as argument, it names the same link, from there.
    const inner = runVendored(tool, "keel-check", ["../.."], join(root, "apps/web"));
    expect(inner.status).toBe(2);
    expect(inner.stderr).toContain(`../../node_modules/${S}/result -> ${linked}`);
    const link = runVendored(tool, "keel-link", [outside, "result"], join(root, "apps/web"));
    expect(link.status).toBe(2);
    expect(link.stderr).toContain(`../../node_modules/${S}/result -> ${linked}`);
  });

  it("keel-unlink undoes an npm link of @keel-kit/result to a checkout that is not built", () => {
    // npm hoists the bins' peers to the root, so keel-link replaces the very @keel-kit/result the
    // bins load. keel-check then cannot run; keel-unlink and every --help still must.
    const root = consumer("npm");
    const tool = vendorTool(root);
    const entry = join(root, "node_modules", S, "result");
    rmSync(entry, { recursive: true });
    const pkgs = join(import.meta.dirname, "../..");
    mkdirSync(entry);
    cpSync(join(pkgs, "result/package.json"), join(entry, "package.json"));
    buildInto(join(pkgs, "result"), join(entry, "dist"));
    const outside = unbuiltCheckout();

    const link = runVendored(tool, "keel-link", [outside, "result"], root);
    expect([link.status, link.stderr]).toEqual([0, ""]);
    expect(readlinkSync(entry)).toBe(join(outside, "packages/result"));

    const check = runVendored(tool, "keel-check", [], root);
    expect([check.status, check.stderr]).toEqual([
      2,
      expect.stringContaining("run keel-unlink if keel-link made a link"),
    ]);
    for (const name of ["keel-check", "keel-link", "keel-unlink"]) {
      const help = runVendored(tool, name, ["--help"], root);
      expect([help.status, help.stdout]).toEqual([0, expect.stringContaining(`usage: ${name}`)]);
    }

    const undo = runVendored(tool, "keel-unlink", [], root);
    expect([undo.status, undo.stdout, undo.stderr]).toEqual([
      0,
      `restored node_modules/${S}/result\n`,
      "",
    ]);
    expect(lstatSync(entry).isDirectory()).toBe(true);
    expect(existsSync(join(root, LINK_STATE_FILE))).toBe(false);
    expect(runVendored(tool, "keel-check", [], root).status).not.toBe(2);
  });

  it("names the restore by hand when keel-unlink itself cannot load", () => {
    const root = consumer("npm");
    const tool = vendorTool(root);
    unlinkSync(join(root, "node_modules", "yaml"));
    const out = runVendored(tool, "keel-unlink", [], root);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("keel-unlink: cannot load the packages it runs on");
    expect(out.stderr).toContain(`Undo the link by hand at the repository root`);
    expect(out.stderr).not.toContain("run keel-unlink");
    expect(out.stderr).not.toMatch(/^\s+at /m);
  });
});

/** A keel checkout whose result package is not built: its export target does not exist. */
/**
 * An installed package is compiled JavaScript: Node does not strip types below node_modules. The test
 * compiles the package itself, so it does not depend on a `dist` an earlier build left behind.
 */
function buildInto(pkg: string, outDir: string): void {
  const tsc = join(import.meta.dirname, "../node_modules/.bin/tsc");
  const built = spawnSync(tsc, ["-p", join(pkg, "tsconfig.build.json"), "--outDir", outDir], {
    encoding: "utf8",
  });
  expect([built.status, built.stdout, built.stderr]).toEqual([0, "", ""]);
}

function unbuiltCheckout(): string {
  const keel = writeRepo({
    "package.json": json({ name: "keel-workspace", private: true }),
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/result/package.json": json({
      name: `${S}/result`,
      type: "module",
      exports: "./dist/index.js",
    }),
  });
  disposers.push(keel.dispose);
  return keel.root;
}

/**
 * Installs consumer-check's source into a consumer, as a package manager would install the package:
 * its bins then resolve @keel-kit/result, zod and yaml from the consumer's node_modules.
 */
function vendorTool(root: string): string {
  const pkg = join(import.meta.dirname, "..");
  const tool = join(root, "vendor/consumer-check");
  cpSync(join(pkg, "src"), join(tool, "src"), { recursive: true });
  cpSync(join(pkg, "package.json"), join(tool, "package.json"));
  for (const dep of ["zod", "yaml"]) {
    symlinkSync(
      realpathSync(join(pkg, "node_modules", dep)),
      join(root, "node_modules", dep),
      "dir",
    );
  }
  return tool;
}

function runVendored(
  tool: string,
  name: string,
  args: readonly string[],
  cwd: string,
): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, [join(tool, `src/bin/${name}.ts`), ...args], {
    cwd,
    encoding: "utf8",
  });
}
