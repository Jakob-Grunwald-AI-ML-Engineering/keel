// Reads the parts of a repository the checks look at. Nothing here judges; a file that exists but
// cannot be read or parsed is a failure, because no check could give a verdict on it.
// keel-unlink runs on workspaceDirs, so this module loads without @keel-kit/result and zod: their
// types only, and failures built as ConsumerCheckFailures.make builds them (see plain-result.ts).

import { type Dirent, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "@keel-kit/result";
import { type Document, parseAllDocuments, parseDocument } from "yaml";
import type { ConsumerCheckFailure } from "./failures.ts";
import { err, ok } from "./plain-result.ts";

/**
 * A parsed JSON or YAML object whose members are not checked yet: each check narrows what it reads. Not base's
 * JsonObject, which promises JSON values all the way down; YAML gives values JSON has not (`.inf`), and nothing
 * here validates a whole document.
 */
export interface ParsedObject {
  readonly [key: string]: unknown;
}

export function isObject(value: unknown): value is ParsedObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface TextFile {
  /** Repository-relative, with "/". */
  readonly path: string;
  readonly text: string;
}

export interface Manifest {
  /** "package.json" for the root, "apps/web/package.json" for a workspace package. */
  readonly path: string;
  /** "" for the root. */
  readonly dir: string;
  readonly json: ParsedObject;
}

export interface Workflow extends TextFile {
  readonly doc: ParsedObject;
}

export type Lockfile =
  /** pnpm 11 writes a stream of documents (its own toolchain first, then the project): one per entry. */
  | { readonly kind: "pnpm"; readonly path: string; readonly docs: readonly ParsedObject[] }
  | { readonly kind: "npm"; readonly path: string; readonly doc: ParsedObject };

export interface Repo {
  readonly root: string;
  readonly manager: "pnpm" | "npm";
  /** The root manifest first, then the workspace packages. */
  readonly manifests: readonly Manifest[];
  readonly pnpmWorkspace: ParsedObject | undefined;
  readonly lockfile: Lockfile | undefined;
  readonly workflows: readonly Workflow[];
  /** Workflows plus local composite actions: every file whose `uses:` lines are pins. */
  readonly actionFiles: readonly TextFile[];
  readonly dockerfiles: readonly TextFile[];
  /** The parsed pnpm-workspace.yaml with its comments, which the pnpm settings check reads. */
  readonly pnpmWorkspaceDoc: Document | undefined;
  /** The text of a repository-relative file, undefined when it does not exist, a failure when it cannot be read. */
  text(path: string): Read<string | undefined>;
}

/**
 * Directories never searched: dependencies, build output and dot-folders (worktrees, caches). This finds a consumer's
 * own config files and workspace packages; guards' walker lists every file of a tree for its rules instead.
 */
function skipDir(name: string): boolean {
  return name === "node_modules" || name === "dist" || name.startsWith(".");
}

/** The entries of a directory: none when nothing is there, a failure when it exists but cannot be listed. */
function listDir(root: string, rel: string): Read<Dirent[]> {
  try {
    return ok(readdirSync(join(root, rel), { withFileTypes: true }));
  } catch (e) {
    return isAbsent(e) ? ok([]) : unreadable(rel === "" ? "." : rel, message(e));
  }
}

function subdirs(root: string, rel: string): Read<string[]> {
  const entries = listDir(root, rel);
  if (!entries.ok) return entries;
  return ok(
    entries.value
      .filter((e) => e.isDirectory() && !skipDir(e.name))
      .map((e) => (rel === "" ? e.name : `${rel}/${e.name}`))
      .toSorted(),
  );
}

/** A segment with glob syntax (`*`, `?`, `[..]`, `{a,b}`); any other segment names one directory literally. */
const GLOB_SYNTAX = /[*?[{]/;

// A second copy lives in guards' leak rule. RegExp.escape replaces both once the engines floor reaches Node 24; a
// dependency edge for one line would cost more than the copy.
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The index of the bracket that closes the one opening at `start`, -1 when it is not closed. */
function closingBrace(glob: string, start: number): number {
  let depth = 0;
  for (let i = start; i < glob.length; i++) {
    if (glob[i] === "\\") i++;
    else if (glob[i] === "{") depth++;
    else if (glob[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** The alternatives of a brace body, split at its top-level commas. */
function alternatives(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\") i++;
    else if (body[i] === "{") depth++;
    else if (body[i] === "}") depth--;
    else if (body[i] === "," && depth === 0) {
      parts.push(body.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(body.slice(from));
  return parts;
}

/**
 * The RegExp source of one glob segment: `*` any run, `?` one character, `[ab]`, `[a-z]` and `[!ab]` classes,
 * `{a,b}` alternatives (nested too), a backslash escapes the next character; an unclosed bracket or a brace without a comma
 * is literal.
 */
function segmentSource(glob: string): string {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob.charAt(i);
    if (c === "*") out += ".*";
    else if (c === "?") out += ".";
    else if (c === "\\" && i + 1 < glob.length) out += escapeRegExp(glob.charAt(++i));
    else if (c === "[") {
      const negate = glob[i + 1] === "!" || glob[i + 1] === "^";
      const first = i + (negate ? 2 : 1);
      const close = glob.indexOf("]", first + 1);
      if (close === -1) {
        out += "\\[";
        continue;
      }
      const body = glob.slice(first, close).replace(/[\\\]^[]/g, "\\$&");
      out += `[${negate ? "^" : ""}${body}]`;
      i = close;
    } else if (c === "{") {
      const close = closingBrace(glob, i);
      const parts = close === -1 ? [] : alternatives(glob.slice(i + 1, close));
      if (parts.length < 2) {
        out += "\\{";
        continue;
      }
      out += `(?:${parts.map(segmentSource).join("|")})`;
      i = close;
    } else out += escapeRegExp(c);
  }
  return out;
}

/**
 * Matches one directory name against one glob segment, case-sensitively on every platform as pnpm does. Node's
 * `path.matchesGlob` ignores case on macOS and Windows, so the same pattern would pick other packages there than on
 * Linux.
 */
function matchesSegment(name: string, segment: string): boolean {
  return new RegExp(`^${segmentSource(segment)}$`).test(name);
}

/** What is at a path: nothing, a directory or something else; a failure when the path cannot be inspected. */
function kindAt(root: string, rel: string): Read<"none" | "dir" | "other"> {
  try {
    return ok(lstatSync(join(root, rel)).isDirectory() ? "dir" : "other");
  } catch (e) {
    return isAbsent(e) ? ok("none") : unreadable(rel, message(e));
  }
}

/**
 * Expands one workspace pattern (`dir/*`, `dir/**`, `a/*-x`, `a/?`, plain paths) to directories holding a
 * package.json. This is the package manager's workspace rule, not a file glob: it walks directories one segment at
 * a time and matches each name case-sensitively (matchesSegment), as pnpm does. Like pnpm, a wildcard never
 * enters dot folders or node_modules; it also skips `dist` (skipDir). guards' matcher and walker answer a different
 * question (which files of a whole tree a rule reads, dotfiles included, failures thrown), so they are not shared.
 */
function expandWorkspaceGlob(root: string, pattern: string): Read<string[]> {
  const segments = pattern
    .replace(/^\.\//, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter((s) => s !== "" && s !== ".");
  const found = new Set<string>();
  const walk = (rel: string, i: number): Read<void> => {
    const segment = segments[i];
    if (segment === undefined) {
      if (rel === "") return ok(undefined);
      const manifest = kindAt(root, `${rel}/package.json`);
      if (!manifest.ok) return manifest;
      if (manifest.value !== "none") found.add(rel);
      return ok(undefined);
    }
    if (segment === "**") {
      const here = walk(rel, i + 1);
      if (!here.ok) return here;
      const subs = subdirs(root, rel);
      if (!subs.ok) return subs;
      for (const sub of subs.value) {
        const deeper = walk(sub, i);
        if (!deeper.ok) return deeper;
      }
      return ok(undefined);
    }
    if (GLOB_SYNTAX.test(segment)) {
      const subs = subdirs(root, rel);
      if (!subs.ok) return subs;
      for (const sub of subs.value) {
        if (!matchesSegment(sub.slice(sub.lastIndexOf("/") + 1), segment)) continue;
        const next = walk(sub, i + 1);
        if (!next.ok) return next;
      }
      return ok(undefined);
    }
    const next = rel === "" ? segment : `${rel}/${segment}`;
    const kind = kindAt(root, next);
    if (!kind.ok) return kind;
    return kind.value === "dir" ? walk(next, i + 1) : ok(undefined);
  };
  const walked = walk("", 0);
  return walked.ok ? ok([...found]) : walked;
}

/** Workspace package directories from a list of globs; `!` patterns exclude. */
export function expandWorkspaces(root: string, patterns: readonly string[]): Read<string[]> {
  const included = new Set<string>();
  const excluded = new Set<string>();
  for (const pattern of patterns) {
    const target = pattern.startsWith("!") ? excluded : included;
    const dirs = expandWorkspaceGlob(root, pattern.replace(/^!/, ""));
    if (!dirs.ok) return dirs;
    for (const dir of dirs.value) target.add(dir);
  }
  return ok([...included].filter((d) => !excluded.has(d)).toSorted());
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export type Read<T> = Result<T, ConsumerCheckFailure>;

export function unreadable(path: string, reason: string): Read<never> {
  return err({ kind: "unreadable", message: `cannot read ${path}`, path, reason });
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Absent means nothing at the path; any other error (permissions, a directory, I/O) is a failure,
 * for a directory listing as for a file read: treating it as absent passes what was never read.
 */
const ABSENT = new Set(["ENOENT", "ENOTDIR"]);

function isAbsent(e: unknown): boolean {
  const code = isObject(e) ? e["code"] : undefined;
  return typeof code === "string" && ABSENT.has(code);
}

export function readText(root: string, path: string): Read<string | undefined> {
  try {
    return ok(readFileSync(join(root, path), "utf8"));
  } catch (e) {
    return isAbsent(e) ? ok(undefined) : unreadable(path, message(e));
  }
}

function parseJson(path: string, text: string): Read<ParsedObject> {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? ok(value) : unreadable(path, "not a JSON object");
  } catch (e) {
    return unreadable(path, message(e));
  }
}

/** A YAML file as a document and as plain data. Conversion can fail too: yaml refuses an alias bomb there. */
export function parseYaml(
  path: string,
  text: string,
): Read<{ doc: Document; value: ParsedObject }> {
  try {
    const doc = parseDocument(text);
    const first = doc.errors[0];
    if (first !== undefined) return unreadable(path, first.message);
    const value: unknown = doc.toJS();
    return ok({ doc, value: isObject(value) ? value : {} });
  } catch (e) {
    return unreadable(path, message(e));
  }
}

/** Every document of a multi-document YAML stream, as plain data. */
function parseYamlStream(path: string, text: string): Read<ParsedObject[]> {
  try {
    const out: ParsedObject[] = [];
    for (const doc of parseAllDocuments(text)) {
      const first = doc.errors[0];
      if (first !== undefined) return unreadable(path, first.message);
      const value: unknown = doc.toJS();
      out.push(isObject(value) ? value : {});
    }
    return ok(out);
  } catch (e) {
    return unreadable(path, message(e));
  }
}

function readJsonFile(root: string, path: string): Read<ParsedObject | undefined> {
  const text = readText(root, path);
  if (!text.ok) return text;
  return text.value === undefined ? ok(undefined) : parseJson(path, text.value);
}

function readYamlFile(
  root: string,
  path: string,
): Read<{ doc: Document; value: ParsedObject } | undefined> {
  const text = readText(root, path);
  if (!text.ok) return text;
  return text.value === undefined ? ok(undefined) : parseYaml(path, text.value);
}

/** The repository-relative package directories of a workspace root: pnpm-workspace.yaml or the npm `workspaces` field. */
export function workspaceDirs(root: string): Read<string[]> {
  const rootManifest = readJsonFile(root, "package.json");
  if (!rootManifest.ok) return rootManifest;
  if (rootManifest.value === undefined) {
    return err({
      kind: "missing_manifest",
      message: "no package.json at the root",
      path: "package.json",
    });
  }
  const workspace = readYamlFile(root, "pnpm-workspace.yaml");
  if (!workspace.ok) return workspace;
  let patterns: string[];
  if (workspace.value !== undefined) {
    patterns = stringList(workspace.value.value["packages"]);
  } else {
    const field = rootManifest.value["workspaces"];
    patterns = stringList(isObject(field) ? field["packages"] : field);
  }
  const dirs = expandWorkspaces(root, patterns);
  return dirs.ok ? ok(["", ...dirs.value]) : dirs;
}

function findFiles(root: string, rel: string, match: (name: string) => boolean): Read<string[]> {
  const entries = listDir(root, rel);
  if (!entries.ok) return entries;
  const out: string[] = [];
  for (const e of entries.value.toSorted((a, b) => a.name.localeCompare(b.name))) {
    const path = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory() && !skipDir(e.name)) {
      const inner = findFiles(root, path, match);
      if (!inner.ok) return inner;
      out.push(...inner.value);
    } else if (e.isFile() && match(e.name)) out.push(path);
  }
  return ok(out);
}

const isYaml = (name: string): boolean => name.endsWith(".yml") || name.endsWith(".yaml");
const isDockerfile = (name: string): boolean =>
  name === "Dockerfile" || name.startsWith("Dockerfile.") || name.endsWith(".Dockerfile");

/** Reads every file found; the first directory or file that exists but cannot be read stops the load. */
function readAll(root: string, paths: Read<readonly string[]>): Read<TextFile[]> {
  if (!paths.ok) return paths;
  const out: TextFile[] = [];
  for (const path of paths.value) {
    const text = readText(root, path);
    if (!text.ok) return text;
    // A file that vanished between listing and reading is not part of the repository.
    if (text.value !== undefined) out.push({ path, text: text.value });
  }
  return ok(out);
}

export function loadRepo(root: string): Read<Repo> {
  const dirs = workspaceDirs(root);
  if (!dirs.ok) return dirs;

  const manifests: Manifest[] = [];
  for (const dir of dirs.value) {
    const path = dir === "" ? "package.json" : `${dir}/package.json`;
    const json = readJsonFile(root, path);
    if (!json.ok) return json;
    if (json.value !== undefined) manifests.push({ path, dir, json: json.value });
  }

  const workspace = readYamlFile(root, "pnpm-workspace.yaml");
  if (!workspace.ok) return workspace;

  let lockfile: Lockfile | undefined;
  const pnpmLockText = readText(root, "pnpm-lock.yaml");
  if (!pnpmLockText.ok) return pnpmLockText;
  if (pnpmLockText.value !== undefined) {
    const docs = parseYamlStream("pnpm-lock.yaml", pnpmLockText.value);
    if (!docs.ok) return docs;
    lockfile = { kind: "pnpm", path: "pnpm-lock.yaml", docs: docs.value };
  } else {
    const npmLock = readJsonFile(root, "package-lock.json");
    if (!npmLock.ok) return npmLock;
    if (npmLock.value !== undefined) {
      lockfile = { kind: "npm", path: "package-lock.json", doc: npmLock.value };
    }
  }

  const workflowFiles = readAll(root, findFiles(root, ".github/workflows", isYaml));
  if (!workflowFiles.ok) return workflowFiles;
  const workflows: Workflow[] = [];
  for (const file of workflowFiles.value) {
    const parsed = parseYaml(file.path, file.text);
    if (!parsed.ok) return parsed;
    workflows.push({ ...file, doc: parsed.value.value });
  }
  const actions = readAll(
    root,
    findFiles(root, ".github/actions", (n) => n === "action.yml" || n === "action.yaml"),
  );
  if (!actions.ok) return actions;
  const dockerfiles = readAll(root, findFiles(root, "", isDockerfile));
  if (!dockerfiles.ok) return dockerfiles;

  return ok({
    root,
    manager: workspace.value !== undefined || pnpmLockText.value !== undefined ? "pnpm" : "npm",
    manifests,
    pnpmWorkspace: workspace.value?.value,
    pnpmWorkspaceDoc: workspace.value?.doc,
    lockfile,
    workflows,
    actionFiles: [...workflows.map(({ path, text }) => ({ path, text })), ...actions.value],
    dockerfiles: dockerfiles.value,
    text: (path: string) => readText(root, path),
  });
}
