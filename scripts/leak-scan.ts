#!/usr/bin/env node
// Leak scan for the keel repository: tracked paths and contents, commit messages in a range, and pull-request
// metadata. Dependency-free (node: built-ins, erasable syntax only), so it runs with plain `node` before any
// install. The guards package's leak rule (`./leak`) absorbs it and keeps this contract.
//
// Usage: node scripts/leak-scan.ts [options]   (see --help)
//   --root <dir>               repository to scan (default: the current directory)
//   --rev <commit>             scan the tree of this commit instead of the working tree
//   --range <a..b>             also scan the commit messages in this revision range
//   --since-remotes <commit>   also scan the messages of commits reachable from <commit> and on no remote
//   --terms-optional    run the public generic rules only when KEEL_LEAK_TERMS is absent (fork PRs)
//   --min-terms <n>            fewest terms the value must hold (default 1)
//   --min-files <n>            fewest tracked files the scan must see (default 1)
// Environment:
//   KEEL_LEAK_TERMS            one base64 line: "keel-leak-terms/1", then "b|v|t <term>" lines, then "end <n>"
//   GITHUB_EVENT_NAME, GITHUB_EVENT_PATH
//                              pull_request: range base.sha..head.sha plus the title, body and head branch;
//                              merge_group: range base_sha..head_sha. An explicit range flag wins.
// Exit codes: 0 clean, 1 hit, 2 misconfigured or the scan itself failed.
// Output: "<location>:<line> <rule-class>" per finding. Never the term, the matched text or the line.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const LEAK_TERMS_ENV = "KEEL_LEAK_TERMS";
export const TERMS_HEADER = "keel-leak-terms/1";
export const MIN_TERM_LENGTH = 4;
export const DEFAULT_MIN_TERMS = 1;
export const EXIT: { readonly clean: 0; readonly hit: 1; readonly misconfigured: 2 } = {
  clean: 0,
  hit: 1,
  misconfigured: 2,
};

export type TermRule = "brand" | "vocabulary" | "token";
export type GenericRule = "home-path" | "email" | "private-key" | "credential";
export type RuleClass = TermRule | GenericRule | "nul";

export interface LeakTerms {
  readonly brand: readonly string[];
  readonly vocabulary: readonly string[];
  readonly token: readonly string[];
}

export interface Finding {
  readonly where: string;
  readonly line: number;
  readonly rule: RuleClass;
}

export type TermsFailure =
  | "absent"
  | "not-base64"
  | "not-utf8"
  | "header"
  | "count"
  | "bad-line"
  | "short-term"
  | "below-minimum";

export type LoadResult =
  | { readonly ok: true; readonly terms: LeakTerms | undefined }
  | { readonly ok: false; readonly code: TermsFailure };

export interface LoadOptions {
  readonly required: boolean;
  readonly minTerms: number;
  readonly minTermLength: number;
}

const TERM_LINE = /^([bvt]) (.+)$/;
const END_LINE = /^end (\d+)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

// Brand terms are lowercased and matched as substrings; vocabulary and token terms are normalised.
export function loadLeakTerms(raw: string | undefined, options: LoadOptions): LoadResult {
  if (raw === undefined || raw.trim() === "") {
    return options.required ? { ok: false, code: "absent" } : { ok: true, terms: undefined };
  }
  const compact = raw.replace(/\s+/g, "");
  if (!BASE64.test(compact) || compact.length % 4 !== 0) return { ok: false, code: "not-base64" };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(compact, "base64"));
  } catch {
    return { ok: false, code: "not-utf8" };
  }
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines[0] !== TERMS_HEADER) return { ok: false, code: "header" };
  const end = END_LINE.exec(lines.at(-1) ?? "");
  const body = lines.slice(1, -1);
  if (end === null || lines.length < 2 || Number(end[1]) !== body.length)
    return { ok: false, code: "count" };
  const brand: string[] = [];
  const vocabulary: string[] = [];
  const token: string[] = [];
  for (const line of body) {
    const match = TERM_LINE.exec(line);
    const kind = match?.[1];
    const value = match?.[2];
    if (kind === undefined || value === undefined) return { ok: false, code: "bad-line" };
    const term = kind === "b" ? value.toLowerCase() : normalize(value).trim();
    if (term === "") return { ok: false, code: "bad-line" };
    if (kind !== "t" && term.length < options.minTermLength)
      return { ok: false, code: "short-term" };
    (kind === "b" ? brand : kind === "v" ? vocabulary : token).push(term);
  }
  if (brand.length + vocabulary.length + token.length < options.minTerms) {
    return { ok: false, code: "below-minimum" };
  }
  return { ok: true, terms: { brand, vocabulary, token } };
}

// Lowercase, split camelCase, collapse every non-alphanumeric run to one space, and pad with spaces so that
// every token starts after a space and ends before one.
export function normalize(text: string): string {
  return ` ${text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")} `;
}

// A comment carrying "leak-ok: <reason>" exempts vocabulary, token, home-path and email findings on its line;
// never brand, private-key, credential or nul, because no comment makes a pasted secret safe to publish. The
// marker counts right after a comment opener (//, #, /* or <!--) that sits outside every quoted string,
// template and regex literal on the line; `#` opens a comment only at the start of the line or after a space,
// and `//` right after a colon is a URL. The words inside a string or a literal exempt nothing. guards' leak
// rule holds the same matcher; this script stays dependency-free so it runs before any install.
const LEAK_OK = /(?:\/\/|#|\/\*|<!--)\s*leak-ok:\s*\S/;
const COMMENT_OPENERS = ["<!--", "//", "/*", "#"] as const;
const COMMENT_CLOSERS: Readonly<Record<string, string>> = { "/*": "*/", "<!--": "-->" };
// The character before a "/" that starts a regex literal rather than a division ("" at the start of the line).
const BEFORE_REGEX = /^$|^[(,=:[!&|?{};+\-*%<>~^]$/;

function lastNonSpace(line: string, before: number): string {
  for (let i = before - 1; i >= 0; i--) if (!/\s/.test(line.charAt(i))) return line.charAt(i);
  return "";
}

/** The index that closes a quoted span or regex literal opened at `start`; -1 when the line never closes it. */
function literalEnd(line: string, start: number): number {
  const quote = line.charAt(start);
  let inClass = false;
  for (let i = start + 1; i < line.length; i++) {
    const c = line.charAt(i);
    if (c === "\\") i++;
    else if (quote === "/" && c === "[") inClass = true;
    else if (quote === "/" && c === "]") inClass = false;
    else if (c === quote && !inClass) return i;
  }
  return -1;
}

function opensComment(line: string, i: number, opener: string): boolean {
  if (opener === "#") return i === 0 || /\s/.test(line.charAt(i - 1));
  if (opener === "//") return line.charAt(i - 1) !== ":";
  return true;
}

/** True when a comment on the line carries the leak-ok marker with a reason. */
function hasLeakOk(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    const opener = COMMENT_OPENERS.find((o) => line.startsWith(o, i));
    if (opener !== undefined && opensComment(line, i, opener)) {
      const closer = COMMENT_CLOSERS[opener];
      const end = closer === undefined ? -1 : line.indexOf(closer, i + opener.length);
      if (LEAK_OK.test(line.slice(i, end === -1 ? undefined : end))) return true;
      if (end === -1) return false;
      i = end + (closer?.length ?? 0) - 1;
      continue;
    }
    const c = line.charAt(i);
    // A quote or slash the line never closes is plain text, such as the apostrophe in "don't".
    if (
      c === '"' ||
      c === "'" ||
      c === "`" ||
      (c === "/" && BEFORE_REGEX.test(lastNonSpace(line, i)))
    ) {
      const end = literalEnd(line, i);
      if (end !== -1) i = end;
    }
  }
  return false;
}

// The public generic rules. Allowed: home-path placeholders (<name>, $HOME, ${...}, ~, and generic account names
// that make up the whole account segment, so an account named "user.name" is not a placeholder) and the reserved
// example domains, GitHub's no-reply domain and SSH remotes.
const HOME_PLACEHOLDERS =
  "<|\\$|\\{|~|(?:runner|user|username|you|me|name|example|shared|Shared|someone|foo)(?![A-Za-z0-9._-])";
// The credential rule: well-known token shapes with a fixed prefix and a fixed or minimum length, anchored so the
// token is not part of a longer word. No letter, digit or underscore may stand right before the prefix; a hyphen
// may. After the token, a shape whose body has no hyphen ("closed") ends at a hyphen as at a word boundary; a shape
// whose body may hold hyphens ("open") must not be followed by one. guards' leak rule holds the same list.
type CredentialBody = "closed" | "open";
const CREDENTIAL_END: Readonly<Record<CredentialBody, string>> = {
  closed: "(?![A-Za-z0-9_])",
  open: "(?![A-Za-z0-9_-])",
};
const CREDENTIAL_SHAPES: ReadonlyArray<readonly [string, CredentialBody]> = [
  ["gh[pousr]_[A-Za-z0-9]{36}", "closed"], // GitHub classic and app tokens
  ["github_pat_[A-Za-z0-9_]{60,}", "closed"], // GitHub fine-grained tokens
  ["glpat-[A-Za-z0-9_-]{20,}", "open"], // GitLab personal access tokens
  ["npm_[A-Za-z0-9]{36}", "closed"], // npm access tokens
  ["(?:AKIA|ASIA)[0-9A-Z]{16}", "closed"], // AWS access key ids
  ["xox[abpr]-[A-Za-z0-9-]{10,}", "open"], // Slack tokens
  ["(?:sk|rk)_live_[A-Za-z0-9]{24,}", "closed"], // Stripe live secret and restricted keys
  ["AIza[0-9A-Za-z_-]{35}", "open"], // Google API keys
  ["sk-ant-[a-z]+[0-9]{2}-[A-Za-z0-9_-]{80,}", "open"], // Anthropic API and admin keys
  ["sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}", "open"], // OpenAI project, service-account and admin keys
];
// The generic rules a leak-ok comment may exempt, and those it never exempts.
const EXEMPTABLE: ReadonlyArray<readonly [GenericRule, RegExp]> = [
  [
    "home-path",
    new RegExp(
      String.raw`(?:/Users/|/home/|\b[A-Za-z]:\\Users\\)(?!${HOME_PLACEHOLDERS})[A-Za-z0-9._-]+`,
    ),
  ],
  [
    "email",
    /(?<![A-Za-z0-9._%+-])(?!git@)[A-Za-z0-9._%+-]+@(?!(?:[A-Za-z0-9-]+\.)*example\.(?:com|org|net)\b|users\.noreply\.github\.com\b)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/,
  ],
];
const NEVER_EXEMPT: ReadonlyArray<readonly [GenericRule, RegExp]> = [
  ["private-key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  [
    "credential",
    new RegExp(
      `(?<![A-Za-z0-9_])(?:${CREDENTIAL_SHAPES.map(([shape, body]) => `${shape}${CREDENTIAL_END[body]}`).join("|")})`,
    ),
  ],
];

// Subresource-integrity values are random base64. Substring and camelCase token matches inside them give
// false hits on short terms, so they are blanked before matching.
const SRI = /\bsha(?:1|256|384|512)-[A-Za-z0-9+/]+={0,2}/g;

export function scanLine(input: string, terms: LeakTerms | undefined): RuleClass[] {
  const line = input.replace(SRI, "sri");
  const found: RuleClass[] = [];
  const exempt = hasLeakOk(line);
  if (terms !== undefined) {
    const lower = line.toLowerCase();
    if (terms.brand.some((term) => lower.includes(term))) found.push("brand");
    if (!exempt) {
      const normalized = normalize(line);
      if (terms.vocabulary.some((term) => normalized.includes(` ${term}`)))
        found.push("vocabulary");
      if (terms.token.some((term) => normalized.includes(` ${term} `))) found.push("token");
    }
  }
  if (!exempt) {
    for (const [rule, pattern] of EXEMPTABLE) if (pattern.test(line)) found.push(rule);
  }
  for (const [rule, pattern] of NEVER_EXEMPT) if (pattern.test(line)) found.push(rule);
  return found;
}

export function scanText(where: string, text: string, terms: LeakTerms | undefined): Finding[] {
  const findings: Finding[] = [];
  text.split("\n").forEach((line, index) => {
    if (line.includes("\0")) findings.push({ where, line: index + 1, rule: "nul" });
    for (const rule of scanLine(line.replaceAll("\0", " "), terms))
      findings.push({ where, line: index + 1, rule });
  });
  return findings;
}

// A file is binary only when it is invalid UTF-8, or holds more than NUL_FLOOR NULs and more than 1 percent
// NULs. The absolute floor keeps a stray NUL in a small text file from turning it binary. Binary files are
// still searched for brand terms in their raw bytes (latin1, and UTF-16LE from an even and an odd offset, so a
// wide string is found wherever it starts), reported as line 0.
export const NUL_FLOOR = 16;

export function isBinary(bytes: Uint8Array): boolean {
  let nuls = 0;
  for (const byte of bytes) if (byte === 0) nuls++;
  if (nuls > NUL_FLOOR && nuls > bytes.length / 100) return true;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return false;
  } catch {
    return true;
  }
}

export function scanBytes(where: string, bytes: Buffer, terms: LeakTerms | undefined): Finding[] {
  if (!isBinary(bytes)) return scanText(where, bytes.toString("utf8"), terms);
  if (terms === undefined) return [];
  const raws = [
    bytes.toString("latin1").toLowerCase(),
    bytes.toString("utf16le").toLowerCase(),
    bytes.subarray(1).toString("utf16le").toLowerCase(),
  ];
  return terms.brand.some((term) => raws.some((raw) => raw.includes(term)))
    ? [{ where, line: 0, rule: "brand" }]
    : [];
}

// Anti-vacuity: every loaded term and every generic rule must catch an in-memory plant on every run. Plants
// built from loaded terms stay in memory and are never printed; only the failing rule class is returned.
export function selfCheck(terms: LeakTerms | undefined): RuleClass[] {
  const failed = new Set<RuleClass>();
  const expect = (rule: RuleClass, line: string): void => {
    if (!scanLine(line, terms).includes(rule)) failed.add(rule);
  };
  if (terms !== undefined) {
    for (const term of terms.brand) expect("brand", `x${term}x`);
    for (const term of terms.vocabulary) expect("vocabulary", `a ${term}s b`);
    for (const term of terms.token) expect("token", `a-${term}/b`);
  }
  expect("home-path", ["see ", "Users", "plantuser", "x"].join("/"));
  expect("email", ["plant", "plant.invalid"].join("@"));
  expect("private-key", ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" "));
  expect("credential", ["ghp", "a".repeat(36)].join("_"));
  const nul = scanText("plant", "a\0b", terms);
  if (!nul.some((finding) => finding.rule === "nul")) failed.add("nul");
  return [...failed];
}

function git(root: string, args: readonly string[], input?: Buffer): Buffer {
  const env = { ...process.env };
  delete env[LEAK_TERMS_ENV]; // child processes never see the terms
  // git's stderr can echo paths and revisions, so it is discarded.
  return execFileSync("git", ["-C", root, ...args], {
    maxBuffer: 1 << 30,
    env,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
    ...(input === undefined ? {} : { input }),
  });
}

interface Entry {
  readonly mode: string;
  readonly path: string;
  readonly oid: string;
}

// "<mode> <oid> <stage>\t<path>" from ls-files -s, or "<mode> <type> <oid>\t<path>" from ls-tree.
function parseEntries(listing: Buffer, oidField: number): Entry[] {
  const entries: Entry[] = [];
  for (const record of listing.toString("utf8").split("\0")) {
    if (record === "") continue;
    const tab = record.indexOf("\t");
    const fields = record.slice(0, tab).split(" ");
    entries.push({
      mode: fields[0] ?? "",
      oid: fields[oidField] ?? "",
      path: record.slice(tab + 1),
    });
  }
  return entries;
}

// Reads blobs in one `git cat-file --batch` call: "<oid> blob <size>\n<bytes>\n" per object.
function readBlobs(root: string, oids: readonly string[]): Map<string, Buffer> {
  const blobs = new Map<string, Buffer>();
  if (oids.length === 0) return blobs;
  const out = git(root, ["cat-file", "--batch"], Buffer.from(`${oids.join("\n")}\n`));
  let offset = 0;
  for (const oid of oids) {
    const newline = out.indexOf(10, offset);
    if (newline < 0) throw new Error("cat-file output ended early");
    const size = Number(out.subarray(offset, newline).toString("latin1").split(" ")[2]);
    if (!Number.isInteger(size)) throw new Error("cat-file header unreadable");
    blobs.set(oid, out.subarray(newline + 1, newline + 1 + size));
    offset = newline + 1 + size + 1;
  }
  return blobs;
}

export type CommitSelection =
  | { readonly kind: "range"; readonly range: string }
  | { readonly kind: "since-remotes"; readonly rev: string };

export interface RunOptions {
  readonly root: string;
  readonly terms: LeakTerms | undefined;
  readonly rev?: string;
  readonly commits?: CommitSelection;
  readonly meta?: Readonly<Record<string, string>>;
}

export interface RunReport {
  readonly scanned: number;
  readonly findings: readonly Finding[];
  readonly withheld: number;
}

export function runScan(options: RunOptions): RunReport {
  const { root, terms } = options;
  const fromTree = options.rev !== undefined;
  const entries = fromTree
    ? parseEntries(git(root, ["ls-tree", "-r", "-z", "--full-tree", options.rev ?? "", "--"]), 2)
    : parseEntries(git(root, ["ls-files", "-s", "-z"]), 1).filter(
        // ls-files -s lists one row per stage during a conflict; keep the first.
        (entry, index, all) => index === 0 || all[index - 1]?.path !== entry.path,
      );
  const blobs = fromTree
    ? readBlobs(
        root,
        entries.filter((entry) => entry.mode !== "160000").map((entry) => entry.oid),
      )
    : undefined;
  const findings: Finding[] = [];
  let withheld = 0;
  entries.forEach((entry, index) => {
    const pathHits = scanLine(entry.path, terms);
    // A path that itself matches is never printed: it is reported by its 1-based position in the listing.
    const label = pathHits.length > 0 ? `path#${index + 1}` : entry.path;
    if (pathHits.length > 0) withheld++;
    for (const rule of pathHits) findings.push({ where: label, line: 0, rule });
    if (entry.mode === "160000") return; // submodule
    findings.push(
      ...scanBytes(label, blobs?.get(entry.oid) ?? readWorkingCopy(root, entry), terms),
    );
  });
  if (options.commits !== undefined) {
    const selection =
      options.commits.kind === "range"
        ? [options.commits.range]
        : [options.commits.rev, "--not", "--remotes"];
    const log = git(root, ["log", "--format=%h%x00%B%x01", ...selection, "--"]).toString("utf8");
    for (const record of log.split("\x01")) {
      const [sha, message] = record.replace(/^\n/, "").split("\0");
      if (sha !== undefined && sha !== "" && message !== undefined) {
        findings.push(...scanText(`commit ${sha}`, message, terms));
      }
    }
  }
  for (const [where, text] of Object.entries(options.meta ?? {}))
    findings.push(...scanText(where, text, terms));
  return { scanned: entries.length, findings, withheld };
}

// Working-tree bytes of a tracked file; a symlink is scanned as its target text, a file missing from the
// working tree is read from the index.
function readWorkingCopy(root: string, entry: Entry): Buffer {
  const absolute = join(root, entry.path);
  try {
    return lstatSync(absolute).isSymbolicLink()
      ? Buffer.from(readlinkSync(absolute))
      : readFileSync(absolute);
  } catch {
    return git(root, ["cat-file", "blob", entry.oid]);
  }
}

export interface EventInputs {
  readonly range?: string;
  readonly meta: Readonly<Record<string, string>>;
}

const SHA = /^[0-9a-f]{40,64}$/;

function field(value: unknown, ...keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (typeof current !== "object" || current === null) return undefined;
    const next: unknown = Reflect.get(current, key);
    current = next;
  }
  return current;
}

function commitSha(value: unknown): string {
  if (typeof value !== "string" || !SHA.test(value))
    throw new Error("event payload has no usable commit");
  return value;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

// Inputs from the Actions event payload. A merge group carries no title, body or branch: its range holds the
// queue commit, whose message carries the squash title. Throws on an unusable payload.
export function eventInputs(eventName: string | undefined, payload: unknown): EventInputs {
  if (eventName === "pull_request" || eventName === "pull_request_target") {
    const pr = field(payload, "pull_request");
    return {
      range: `${commitSha(field(pr, "base", "sha"))}..${commitSha(field(pr, "head", "sha"))}`,
      meta: {
        "pr-title": stringField(field(pr, "title")),
        "pr-body": stringField(field(pr, "body")),
        "pr-branch": stringField(field(pr, "head", "ref")),
      },
    };
  }
  if (eventName === "merge_group") {
    const group = field(payload, "merge_group");
    return {
      range: `${commitSha(field(group, "base_sha"))}..${commitSha(field(group, "head_sha"))}`,
      meta: {},
    };
  }
  return { meta: {} };
}

export const HELP: string = `leak-scan: scan this repository for leak terms and generic leaks.

Usage: node scripts/leak-scan.ts [options]

Options:
  --root <dir>              repository to scan (default: the current directory)
  --rev <commit>            scan the tree of <commit> instead of the working tree
  --range <a..b>            also scan the commit messages in this revision range
  --since-remotes <commit>  also scan the messages of commits reachable from <commit> and on no remote
                            (a pre-push hook pushing a new branch)
  --terms-optional   if ${LEAK_TERMS_ENV} is absent, run the public generic rules only and say so
                            (pull requests from forks, which receive no secrets)
  --min-terms <n>           fewest terms the value must hold (default ${DEFAULT_MIN_TERMS})
  --min-files <n>           fewest tracked files the scan must see (default 1)
  --help                    print this text

Environment:
  ${LEAK_TERMS_ENV}           one base64 line of UTF-8 text: "${TERMS_HEADER}", then one term per line as
                            "b <brand>" (case-insensitive substring, never exempt), "v <vocabulary>" (token
                            prefix after normalisation) or "t <token>" (whole token, the only class allowed
                            under ${MIN_TERM_LENGTH} characters), then "end <n>" with the number of terms
  GITHUB_EVENT_NAME         pull_request: scans base.sha..head.sha and the title, body and head branch
  GITHUB_EVENT_PATH         merge_group: scans base_sha..head_sha. --range or --since-remotes wins.

Generic rules, always on: home-path (/Users/<name>, /home/<name>, C:\\Users\\<name>; placeholders such as
<name>, $HOME and runner are allowed), email (example.com/.org/.net, users.noreply.github.com and git@ SSH
remotes are allowed), private-key, credential (GitHub, GitLab, npm, AWS access key id, Slack, Stripe live,
Google API, Anthropic and OpenAI key shapes). A line with a comment "// leak-ok: <reason>" (also #, /* or <!--)
outside any string, template or regex literal is exempt from vocabulary, token, home-path and email; never from
brand, private-key, credential or nul. The words in a string exempt nothing, and "#" counts only at the start
of a line or after a space.

Output: "<location>:<line> <rule-class>" per finding, never the matched text. A path that itself matches is
shown as path#N, its 1-based position in \`git ls-files\` (with --rev: \`git ls-tree -r --name-only <rev>\`);
find it with \`git ls-files | sed -n Np\`. Line 0 is the path itself or a binary file.

Exit codes: 0 clean, 1 hit, 2 misconfigured or the scan itself failed.
`;

interface Args {
  readonly root: string;
  readonly rev: string | undefined;
  readonly commits: CommitSelection | undefined;
  readonly optional: boolean;
  readonly minTerms: number;
  readonly minFiles: number;
  readonly help: boolean;
}

const VALUE_FLAGS = new Set([
  "--root",
  "--rev",
  "--range",
  "--since-remotes",
  "--min-terms",
  "--min-files",
]);
const BOOLEAN_FLAGS = new Set(["--terms-optional", "--help", "-h"]);

// Returns a short reason instead of throwing, so no argument value reaches an error message.
export function parseArgs(argv: readonly string[]): Args | { readonly error: string } {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--") continue; // pnpm forwards a literal "--"
    if (BOOLEAN_FLAGS.has(arg)) {
      flags.add(arg);
    } else if (VALUE_FLAGS.has(arg)) {
      const value = argv[++i];
      if (value === undefined || value.startsWith("-")) return { error: `${arg} needs a value` };
      values.set(arg, value);
    } else {
      return { error: "unknown argument (see --help)" };
    }
  }
  const count = (name: string, fallback: number): number | undefined => {
    const raw = values.get(name);
    if (raw === undefined) return fallback;
    return /^\d+$/.test(raw) ? Number(raw) : undefined;
  };
  const minTerms = count("--min-terms", DEFAULT_MIN_TERMS);
  const minFiles = count("--min-files", 1);
  if (minTerms === undefined || minFiles === undefined)
    return { error: "counts must be whole numbers" };
  const range = values.get("--range");
  const sinceRemotes = values.get("--since-remotes");
  if (range !== undefined && sinceRemotes !== undefined) {
    return { error: "--range and --since-remotes exclude each other" };
  }
  const commits: CommitSelection | undefined =
    range !== undefined
      ? { kind: "range", range }
      : sinceRemotes !== undefined
        ? { kind: "since-remotes", rev: sinceRemotes }
        : undefined;
  return {
    root: values.get("--root") ?? process.cwd(),
    rev: values.get("--rev"),
    commits,
    optional: flags.has("--terms-optional"),
    minTerms,
    minFiles,
    help: flags.has("--help") || flags.has("-h"),
  };
}

export function main(argv: readonly string[]): number {
  const raw = process.env[LEAK_TERMS_ENV];
  delete process.env[LEAK_TERMS_ENV]; // nothing spawned from here on inherits the terms
  const args = parseArgs(argv);
  if ("error" in args) {
    console.error(`leak-scan: ${args.error}`);
    return EXIT.misconfigured;
  }
  if (args.help) {
    console.log(HELP);
    return EXIT.clean;
  }
  const loaded = loadLeakTerms(raw, {
    required: !args.optional,
    minTerms: args.minTerms,
    minTermLength: MIN_TERM_LENGTH,
  });
  if (!loaded.ok) {
    console.error(`leak-scan: ${LEAK_TERMS_ENV} unusable: ${loaded.code}`);
    return EXIT.misconfigured;
  }
  const failed = selfCheck(loaded.terms);
  if (failed.length > 0) {
    console.error(`leak-scan: self-check failed for ${failed.join(", ")}`);
    return EXIT.misconfigured;
  }
  let event: EventInputs;
  try {
    const eventPath = process.env["GITHUB_EVENT_PATH"];
    const payload: unknown =
      eventPath === undefined ? undefined : JSON.parse(readFileSync(eventPath, "utf8"));
    event =
      eventPath === undefined
        ? { meta: {} }
        : eventInputs(process.env["GITHUB_EVENT_NAME"], payload);
  } catch {
    console.error("leak-scan: event payload unusable");
    return EXIT.misconfigured;
  }
  const commits: CommitSelection | undefined =
    args.commits ?? (event.range === undefined ? undefined : { kind: "range", range: event.range });
  let report: RunReport;
  try {
    report = runScan({
      root: args.root,
      terms: loaded.terms,
      meta: event.meta,
      ...(args.rev === undefined ? {} : { rev: args.rev }),
      ...(commits === undefined ? {} : { commits }),
    });
  } catch {
    console.error("leak-scan: the scan itself failed (git or read error)");
    return EXIT.misconfigured;
  }
  if (report.scanned < args.minFiles) {
    console.error(`leak-scan: only ${report.scanned} files, expected at least ${args.minFiles}`);
    return EXIT.misconfigured;
  }
  const rules =
    loaded.terms === undefined ? "generic only (leak terms not loaded)" : "generic and terms";
  const scope = `${report.scanned} files${commits === undefined ? "" : ", commit messages"}${
    Object.keys(event.meta).length > 0 ? ", pull-request metadata" : ""
  }; rules: ${rules}`;
  if (report.findings.length === 0) {
    console.log(`leak-scan: clean, ${scope}`);
    return EXIT.clean;
  }
  for (const finding of report.findings)
    console.log(`${finding.where}:${finding.line} ${finding.rule}`);
  const withheld = report.withheld > 0 ? `, ${report.withheld} path(s) withheld` : "";
  console.log(
    `leak-scan: ${report.findings.length} finding(s)${withheld}; text not shown; ${scope}`,
  );
  return EXIT.hit;
}

function invokedDirectly(): boolean {
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch {
    console.error("leak-scan: the scan itself failed");
    process.exitCode = EXIT.misconfigured;
  }
}
