import { afterEach, describe, expect, it } from "vitest";
import { expandWorkspaces } from "../src/repo.ts";
import { type Files, json, writeRepo } from "./repos.ts";

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

const pkg = json({ name: "p" });

function expand(files: Files, patterns: readonly string[]): string[] {
  const repo = writeRepo(files);
  disposers.push(repo.dispose);
  const dirs = expandWorkspaces(repo.root, patterns);
  if (!dirs.ok) throw new Error(`unexpected failure: ${dirs.error.message}`);
  return dirs.value;
}

// Workspace patterns follow the package manager's glob rules, segment by segment over directories that hold a
// package.json; they are not the file globs of guards.
describe("workspace patterns", () => {
  const files: Files = {
    "packages/a/package.json": pkg,
    "packages/ab/package.json": pkg,
    "packages/b/package.json": pkg,
    "packages/c-x/package.json": pkg,
    "packages/a/nested/deep/package.json": pkg,
    "packages/.hidden/package.json": pkg,
    "packages/node_modules/m/package.json": pkg,
    "packages/no-manifest/readme.txt": "x",
  };

  it("expands * and ** and skips dot folders and node_modules", () => {
    expect(expand(files, ["packages/*"])).toEqual([
      "packages/a",
      "packages/ab",
      "packages/b",
      "packages/c-x",
    ]);
    expect(expand(files, ["packages/**"])).toEqual([
      "packages/a",
      "packages/a/nested/deep",
      "packages/ab",
      "packages/b",
      "packages/c-x",
    ]);
    expect(expand(files, ["packages/*-x"])).toEqual(["packages/c-x"]);
  });

  it("reads ? as one character and [..] as a class", () => {
    expect(expand(files, ["packages/?"])).toEqual(["packages/a", "packages/b"]);
    expect(expand(files, ["packages/[ab]"])).toEqual(["packages/a", "packages/b"]);
    expect(expand(files, ["packages/{a,c-x}"])).toEqual(["packages/a", "packages/c-x"]);
  });

  // Case-insensitive file systems cannot hold "ab" beside "Ab", so the differently cased names sit in their own
  // folders. Matching is case-sensitive on every platform, as pnpm's is.
  it("matches names case-sensitively on every platform", () => {
    const cased: Files = {
      "lower/ab/package.json": pkg,
      "lower/c-x/package.json": pkg,
      "upper/Ab/package.json": pkg,
      "upper/A/package.json": pkg,
    };
    expect(expand(cased, ["lower/A*"])).toEqual([]);
    expect(expand(cased, ["lower/*-X"])).toEqual([]);
    expect(expand(cased, ["upper/a*"])).toEqual([]);
    expect(expand(cased, ["upper/?"])).toEqual(["upper/A"]);
    expect(expand(cased, ["upper/[a]"])).toEqual([]);
    expect(expand(cased, ["*/a*"])).toEqual(["lower/ab"]);
    expect(expand(cased, ["*/A*"])).toEqual(["upper/A", "upper/Ab"]);
    expect(expand(cased, ["*/{ab,A}"])).toEqual(["lower/ab", "upper/A"]);
  });

  it("reads [!..] as a negated class and leaves unclosed syntax literal", () => {
    expect(expand(files, ["packages/[!a]"])).toEqual(["packages/b"]);
    expect(expand(files, ["packages/{a}"])).toEqual([]);
    expect(expand(files, ["packages/[a"])).toEqual([]);
  });

  it("takes a plain path literally and drops ! patterns", () => {
    expect(expand(files, ["packages/a"])).toEqual(["packages/a"]);
    expect(expand(files, ["packages/*", "!packages/a*"])).toEqual(["packages/b", "packages/c-x"]);
  });
});
