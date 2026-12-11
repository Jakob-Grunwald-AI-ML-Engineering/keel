import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkWorkspace, type Finding } from "./check-workspace.ts";

const made: string[] = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

type Files = Record<string, unknown>;

const cleanPackage = (name: string, extra: Record<string, unknown> = {}): Files => ({
  [`packages/${name}/package.json`]: {
    name: `@fixture/${name}`,
    version: "0.0.0",
    type: "module",
    exports: {
      ".": {
        "keel-source": "./src/index.ts",
        types: "./dist/index.d.ts",
        default: "./dist/index.js",
      },
      "./sub": {
        "keel-source": "./src/sub.ts",
        types: "./dist/sub.d.ts",
        default: "./dist/sub.js",
      },
    },
    publishConfig: {
      exports: {
        ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
        "./sub": { types: "./dist/sub.d.ts", default: "./dist/sub.js" },
      },
    },
    ...extra,
  },
  [`packages/${name}/tsconfig.json`]: { compilerOptions: { customConditions: ["keel-source"] } },
  [`packages/${name}/src/index.ts`]: "export const one = 1;\n",
});

function workspace(files: Files, fixed: string[][] = []): string {
  const root = mkdtempSync(join(tmpdir(), "check-workspace-"));
  made.push(root);
  const all: Files = {
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/dev-config/keel.json": { scope: "@fixture" },
    "packages/dev-config/package.json": {
      name: "@fixture/dev-config",
      exports: { "./keel.json": "./keel.json" },
    },
    ".changeset/config.json": { fixed },
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return root;
}

const rules = (findings: readonly Finding[]): string[] =>
  findings.map((f) => `${f.rule} ${f.where}`);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function edit(files: Files, path: string, change: (json: Record<string, unknown>) => void): Files {
  const copy = structuredClone(files);
  const json = copy[path];
  assert.ok(isRecord(json));
  change(json);
  return copy;
}

await test("a clean workspace has no findings", () => {
  const root = workspace(
    { ...cleanPackage("a"), ...cleanPackage("b", { keel: { fixedGroup: "core" } }) },
    [["@fixture/b"]],
  );
  assert.deepEqual(checkWorkspace(root), []);
});

await test("an empty workspace fails instead of passing vacuously", () => {
  const root = mkdtempSync(join(tmpdir(), "check-workspace-"));
  made.push(root);
  mkdirSync(join(root, "packages/dev-config"), { recursive: true });
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  writeFileSync(join(root, "packages/dev-config/keel.json"), '{ "scope": "@fixture" }');
  mkdirSync(join(root, ".changeset"));
  writeFileSync(join(root, ".changeset/config.json"), '{ "fixed": [] }');
  assert.deepEqual(rules(checkWorkspace(root)), ["workspace pnpm-workspace.yaml"]);
});

await test("a subpath missing from publishConfig.exports is reported", () => {
  const files = edit(cleanPackage("a"), "packages/a/package.json", (pkg) => {
    pkg["publishConfig"] = {
      exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } },
    };
  });
  const findings = checkWorkspace(workspace(files));
  assert.deepEqual(rules(findings), ["publish-exports packages/a/package.json"]);
  assert.match(findings[0]?.message ?? "", /differs at \.\/sub/);
});

await test("source exports without publishConfig.exports are reported", () => {
  const files = edit(cleanPackage("a"), "packages/a/package.json", (pkg) => {
    delete pkg["publishConfig"];
  });
  assert.deepEqual(rules(checkWorkspace(workspace(files))), [
    "publish-exports packages/a/package.json",
  ]);
});

await test("keel-source after types is reported", () => {
  const files = edit(cleanPackage("a"), "packages/a/package.json", (pkg) => {
    pkg["exports"] = {
      ".": {
        types: "./dist/index.d.ts",
        "keel-source": "./src/index.ts",
        default: "./dist/index.js",
      },
      "./sub": {
        "keel-source": "./src/sub.ts",
        types: "./dist/sub.d.ts",
        default: "./dist/sub.js",
      },
    };
  });
  assert.deepEqual(rules(checkWorkspace(workspace(files))), [
    "condition-order packages/a/package.json",
  ]);
});

await test("a package tsconfig without the keel-source condition is reported", () => {
  const files = edit(cleanPackage("a"), "packages/a/tsconfig.json", (tsconfig) => {
    tsconfig["compilerOptions"] = {};
  });
  assert.deepEqual(rules(checkWorkspace(workspace(files))), [
    "tsconfig-condition packages/a/tsconfig.json",
  ]);
});

await test("a package name outside the configured scope is reported", () => {
  const files = edit(cleanPackage("a"), "packages/a/package.json", (pkg) => {
    pkg["name"] = "@elsewhere/a";
  });
  assert.deepEqual(rules(checkWorkspace(workspace(files))), ["scope packages/a/package.json"]);
});

await test("fixed groups that differ from keel.fixedGroup are reported", () => {
  const files = { ...cleanPackage("a", { keel: { fixedGroup: "core" } }), ...cleanPackage("b") };
  assert.deepEqual(rules(checkWorkspace(workspace(files, []))), [
    "fixed-groups .changeset/config.json",
  ]);
  assert.deepEqual(rules(checkWorkspace(workspace(files, [["@fixture/a", "@fixture/b"]]))), [
    "fixed-groups .changeset/config.json",
  ]);
  assert.deepEqual(checkWorkspace(workspace(files, [["@fixture/a"]])), []);
});
