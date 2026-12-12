// The one parser (@babel/parser), comment blanking, and the failures of a scan that could not read or parse a
// file. A rule that cannot parse its file returns no hits; the engine sees the failure and marks the report
// transient, so a parse error never reads as a clean verdict.
import { type ParseResult, type ParserOptions, parse } from "@babel/parser";
import type { Node } from "@babel/types";
import {
  defineFailures,
  err,
  type FailureOf,
  type Failures,
  ok,
  type Result,
} from "@keel-kit/result";
import { z } from "zod";

/** A file to scan. `path` is repo-relative with forward slashes. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

export const GuardFailures: Failures<{
  parse: { path: string; line: number };
  unreadable: { path: string };
}> = defineFailures({
  parse: z.object({ path: z.string(), line: z.number() }),
  unreadable: z.object({ path: z.string() }),
});
export type GuardFailure = FailureOf<typeof GuardFailures>;

/** A parsed module: the Babel `File` node with its comments. */
export type BabelFile = ParseResult;

/**
 * Extensions the parser reads, with the plugins each needs. Decorators are read in either position around
 * `export`; a parameter decorator is a recovered error, so the file still parses.
 */
const SCRIPT_EXTENSIONS: ReadonlyMap<string, readonly ("typescript" | "jsx" | "decorators")[]> =
  new Map([
    [".ts", ["typescript", "decorators"]],
    [".mts", ["typescript", "decorators"]],
    [".cts", ["typescript", "decorators"]],
    [".tsx", ["typescript", "jsx", "decorators"]],
    [".js", ["jsx", "decorators"]],
    [".mjs", ["jsx", "decorators"]],
    [".cjs", ["jsx", "decorators"]],
    [".jsx", ["jsx", "decorators"]],
  ]);

/** The extensions `parseSource` reads. */
export const SCRIPT_EXTENSION_LIST: readonly string[] = [...SCRIPT_EXTENSIONS.keys()];

/** The extension of a path, lowercased, with its dot; "" when there is none. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

// Failures noted while the engine runs a rule. Scans are synchronous, so one collector at a time is enough.
let collector: GuardFailure[] | undefined;

/** Runs `fn` and returns its value with every parse failure noted while it ran. Engine-internal. */
export function collectFailures<T>(fn: () => T): {
  readonly value: T;
  readonly failures: GuardFailure[];
} {
  const outer = collector;
  const failures: GuardFailure[] = [];
  collector = failures;
  try {
    return { value: fn(), failures };
  } finally {
    collector = outer;
  }
}

function note(failure: GuardFailure): void {
  collector?.push(failure);
}

const cache = new WeakMap<SourceFile, Result<BabelFile, GuardFailure>>();

function babelOptions(extension: string): ParserOptions {
  return {
    sourceType: "module",
    plugins: [...(SCRIPT_EXTENSIONS.get(extension) ?? ["typescript", "decorators"])],
    errorRecovery: true,
  };
}

function lineOf(error: unknown): number {
  if (typeof error !== "object" || error === null) return 0;
  const loc: unknown = Reflect.get(error, "loc");
  if (typeof loc !== "object" || loc === null) return 0;
  const line: unknown = Reflect.get(loc, "line");
  return typeof line === "number" ? line : 0;
}

/**
 * Parses a script or module with error recovery. A file the parser gives up on is a `parse` failure; inside a
 * rule run by the engine the failure also marks the report transient. Results are cached per file object.
 */
export function parseSource(file: SourceFile): Result<BabelFile, GuardFailure> {
  return parseAs(file, extensionOf(file.path));
}

/** parseSource with the parser plugins of `extension`, whatever the path ends in. */
function parseAs(file: SourceFile, extension: string): Result<BabelFile, GuardFailure> {
  const cached = cache.get(file);
  if (cached !== undefined) {
    if (!cached.ok) note(cached.error);
    return cached;
  }
  let result: Result<BabelFile, GuardFailure>;
  try {
    result = ok(parse(file.text, babelOptions(extension)));
  } catch (error) {
    // The parser's message quotes no source text; it is still left out so that no scanned text travels.
    result = err(
      GuardFailures.make("parse", `cannot parse ${file.path}`, {
        path: file.path,
        line: lineOf(error),
      }),
    );
  }
  cache.set(file, result);
  if (!result.ok) note(result.error);
  return result;
}

const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/**
 * The text with every comment replaced by spaces; line and column positions are kept. Scripts are read by the
 * parser, so strings, templates and regular expressions are told apart from comments; CSS loses its block
 * comments. Other files are returned unchanged. A script that does not parse is returned unchanged, and its
 * parse failure names `path` (default: a placeholder name with the extension).
 */
export function blankComments(text: string, extension: string, path?: string): string {
  const ext = extension.startsWith(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  if (ext === ".css" || ext === ".scss") return text.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (!SCRIPT_EXTENSIONS.has(ext)) return text;
  const parsed = parseAs({ path: path ?? `blank${ext}`, text }, ext);
  if (!parsed.ok) return text;
  let out = "";
  let at = 0;
  for (const comment of parsed.value.comments ?? []) {
    const start = comment.start ?? at;
    const end = comment.end ?? start;
    out += text.slice(at, start) + blank(text.slice(start, end));
    at = end;
  }
  return out + text.slice(at);
}

/** A Babel node, recognised by shape. */
export function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "type") === "string" &&
    !Array.isArray(value)
  );
}

const SKIP_KEYS: ReadonlySet<string> = new Set([
  "loc",
  "start",
  "end",
  "extra",
  "leadingComments",
  "trailingComments",
  "innerComments",
  "range",
  "comments",
  "tokens",
  "errors",
]);

/** The child nodes of a node, in source order of their keys. */
export function childNodes(node: Node): Node[] {
  const out: Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key)) continue;
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) out.push(item);
    } else if (isNode(value)) out.push(value);
  }
  return out;
}

/** Visits a node and every node below it, depth first. */
export function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of childNodes(node)) walk(child, visit);
}

/** The 1-based line a node starts on. */
export function lineOfNode(node: Node): number {
  return node.loc?.start.line ?? 0;
}
