// The leak rule: names that must never be published (brand terms), words that reveal what a project is about
// (vocabulary), short whole tokens, and the generic leaks (home paths, emails, private keys, credentials). The
// terms come from the caller, never from this package. A hit reports its location and rule class, never the
// matched text.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  defineFailures,
  err,
  type FailureOf,
  type Failures,
  InvariantError,
  ok,
  type Result,
} from "@keel-kit/result";
import { z } from "zod";
import { type GuardReport, type Hit, type Rule, scanEntries } from "./engine.ts";
import {
  brandInBytes,
  GENERIC_PLANTS,
  type LeakTerms,
  normalize,
  scanLine,
  selfCheck,
} from "./leak-match.ts";
import { type GuardFailure, GuardFailures } from "./parse.ts";

export type { LeakTerms } from "./leak-match.ts";

/** The environment variable that carries the terms: one base64 line. */
export const LEAK_TERMS_ENV = "KEEL_LEAK_TERMS";
/** First line of the decoded value. */
const TERMS_HEADER = "keel-leak-terms/1";
/** Shortest brand or vocabulary term; only token terms may be shorter. */
const MIN_TERM_LENGTH = 4;
/** The leak rule's id: the key of its plant. */
export const LEAK_RULE_ID = "leak";

const SOURCES = ["env", "file", "vocabularyFile"] as const;
export type TermSource = (typeof SOURCES)[number];
const source = z.enum(SOURCES);

export const LeakTermFailures: Failures<{
  absent: {};
  unreadable: { source: TermSource };
  not_base64: { source: TermSource };
  not_utf8: { source: TermSource };
  header: { source: TermSource };
  count: { source: TermSource };
  bad_line: { source: TermSource; line: number };
  short_term: { source: TermSource; line: number };
  below_minimum: { found: number; required: number };
  self_check: { classes: string[] };
}> = defineFailures({
  absent: z.object({}),
  unreadable: z.object({ source }),
  not_base64: z.object({ source }),
  not_utf8: z.object({ source }),
  header: z.object({ source }),
  count: z.object({ source }),
  bad_line: z.object({ source, line: z.number() }),
  short_term: z.object({ source, line: z.number() }),
  below_minimum: z.object({ found: z.number(), required: z.number() }),
  self_check: z.object({ classes: z.array(z.string()) }),
});
export type LeakTermFailure = FailureOf<typeof LeakTermFailures>;

const TERM_LINE = /^([bvt]) (.+)$/;
const END_LINE = /^end (\d+)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

interface Collected {
  brand: string[];
  vocabulary: string[];
  token: string[];
}

/** Parses term lines into `into`; `allowBrand` is false for the committed vocabulary file. */
function parseTermLines(
  lines: readonly { readonly text: string; readonly line: number }[],
  from: TermSource,
  allowBrand: boolean,
  into: Collected,
): LeakTermFailure | undefined {
  for (const { text, line } of lines) {
    const match = TERM_LINE.exec(text);
    const kind = match?.[1];
    const value = match?.[2];
    if (kind === undefined || value === undefined || (kind === "b" && !allowBrand))
      return LeakTermFailures.make("bad_line", `term line ${line} of ${from} is malformed`, {
        source: from,
        line,
      });
    const term = kind === "b" ? value.toLowerCase().trim() : normalize(value).trim();
    if (term === "")
      return LeakTermFailures.make("bad_line", `term line ${line} of ${from} is empty`, {
        source: from,
        line,
      });
    if (kind !== "t" && term.length < MIN_TERM_LENGTH)
      return LeakTermFailures.make("short_term", `term line ${line} of ${from} is too short`, {
        source: from,
        line,
      });
    (kind === "b" ? into.brand : kind === "v" ? into.vocabulary : into.token).push(term);
  }
  return undefined;
}

/**
 * The decoded envelope: header, term lines, `end <n>`, where n counts the non-blank lines between the header and
 * the end line. The envelope has no comment lines. A malformed line is reported before a count mismatch, so the
 * failure points at the line.
 */
function parseEnvelope(
  text: string,
  from: TermSource,
  into: Collected,
): LeakTermFailure | undefined {
  const lines = text
    .split("\n")
    .map((t, i) => ({ text: t.trim(), line: i + 1 }))
    .filter((l) => l.text !== "");
  if (lines[0]?.text !== TERMS_HEADER)
    return LeakTermFailures.make("header", `${from}: the first line is not ${TERMS_HEADER}`, {
      source: from,
    });
  const end = lines.length < 2 ? null : END_LINE.exec(lines.at(-1)?.text ?? "");
  if (end === null)
    return LeakTermFailures.make("count", `${from}: the last line is not end <n>`, {
      source: from,
    });
  const body = lines.slice(1, -1);
  const failure = parseTermLines(body, from, true, into);
  if (failure !== undefined) return failure;
  if (Number(end[1]) !== body.length)
    return LeakTermFailures.make(
      "count",
      `${from}: the end line says ${end[1]}, but ${body.length} non-blank line(s) stand between the header and the end line`,
      { source: from },
    );
  return undefined;
}

/** True when nothing is at the path; any other stat failure leaves the read to report it. */
function isMissing(path: string): boolean {
  try {
    statSync(path);
    return false;
  } catch (error) {
    return Reflect.get(Object(error), "code") === "ENOENT";
  }
}

function readText(path: string, from: TermSource): string | LeakTermFailure {
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(path);
  } catch {
    return LeakTermFailures.make("unreadable", `${from}: cannot read the file`, { source: from });
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return LeakTermFailures.make("not_utf8", `${from}: not UTF-8`, { source: from });
  }
}

/**
 * Loads terms from the environment value (base64 envelope), an untracked file (the envelope as plain text), and a
 * committed vocabulary file (`v <term>` and `t <token>` lines, `#` comments; brand lines are refused there). The
 * sources are merged. The untracked `file` is optional: when nothing is at its path it counts as not given, so a
 * config can name a local file for developers and still use the environment value in CI. A source that is there
 * but unreadable or malformed fails closed, even when terms are optional; a missing `vocabularyFile` is
 * `unreadable`. With neither the environment value nor the file, the load fails `absent` only when `required`.
 * Every loaded term must catch its own in-memory plant, or the load fails with `self_check`. A relative path is
 * read from the current directory.
 */
export function loadLeakTerms(
  from: {
    readonly env?: string | undefined;
    readonly file?: string | undefined;
    readonly vocabularyFile?: string | undefined;
  },
  o: { readonly required: boolean; readonly minBrandTerms: number },
): Result<LeakTerms, LeakTermFailure> {
  const into: Collected = { brand: [], vocabulary: [], token: [] };
  let present = false;
  if (from.env !== undefined && from.env.trim() !== "") {
    present = true;
    const compact = from.env.replace(/\s+/g, "");
    if (!BASE64.test(compact) || compact.length % 4 !== 0)
      return err(
        LeakTermFailures.make("not_base64", "env: not one base64 line", { source: "env" }),
      );
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(atob(compact), (c) => c.charCodeAt(0)),
      );
    } catch {
      return err(LeakTermFailures.make("not_utf8", "env: not UTF-8", { source: "env" }));
    }
    const failure = parseEnvelope(text, "env", into);
    if (failure !== undefined) return err(failure);
  }
  if (from.file !== undefined && !isMissing(from.file)) {
    present = true;
    const text = readText(from.file, "file");
    if (typeof text !== "string") return err(text);
    const failure = parseEnvelope(text, "file", into);
    if (failure !== undefined) return err(failure);
  }
  if (from.vocabularyFile !== undefined) {
    const text = readText(from.vocabularyFile, "vocabularyFile");
    if (typeof text !== "string") return err(text);
    const lines = text
      .split("\n")
      .map((t, i) => ({ text: t.trim(), line: i + 1 }))
      .filter((l) => l.text !== "" && !l.text.startsWith("#"));
    const failure = parseTermLines(lines, "vocabularyFile", false, into);
    if (failure !== undefined) return err(failure);
  }
  if (!present && o.required)
    return err(
      LeakTermFailures.make(
        "absent",
        `no leak terms given; set ${LEAK_TERMS_ENV} or create the terms file`,
      ),
    );
  if (present && into.brand.length < o.minBrandTerms) {
    return err(
      LeakTermFailures.make(
        "below_minimum",
        `${into.brand.length} brand term(s), expected at least ${o.minBrandTerms}`,
        {
          found: into.brand.length,
          required: o.minBrandTerms,
        },
      ),
    );
  }
  const terms: LeakTerms = {
    brand: [...new Set(into.brand)],
    vocabulary: [...new Set(into.vocabulary)],
    token: [...new Set(into.token)],
  };
  const failed = selfCheck(terms);
  if (failed.length > 0)
    return err(
      LeakTermFailures.make(
        "self_check",
        `rule classes missed their plants: ${failed.join(", ")}`,
        { classes: failed },
      ),
    );
  return ok(terms);
}

/** A planted offender for the leak rule: a generic leak, caught with any terms. */
export function leakPlant(): { readonly path: string; readonly text: string } {
  return { path: "plant/leak.md", text: `${GENERIC_PLANTS.email}\n` };
}

/** The leak rule, carrying its terms so tarball and commit scans can reuse them. */
export interface LeakRule extends Rule {
  readonly terms: LeakTerms;
  readonly exempt: readonly string[];
}

// A second copy lives in consumer-check's repository reader. RegExp.escape replaces both once the engines floor
// reaches Node 24; a dependency edge for one line would cost more than the copy.
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The leak rule over every text file and the raw bytes of binary files. Paths are scanned too; a path that
 * matches is withheld (`path#N`). `exempt` takes the publisher fields (scope, author, repository), the only
 * strings exempt from term matching. A term below `minTermLength` that is not a token is a bug.
 */
export function leakRule(
  terms: LeakTerms,
  o?: { readonly minTermLength?: number; readonly exempt?: readonly string[] },
): LeakRule {
  const min = o?.minTermLength ?? MIN_TERM_LENGTH;
  for (const term of [...terms.brand, ...terms.vocabulary]) {
    if (term.length < min)
      throw new InvariantError("leakRule: a brand or vocabulary term is below the minimum length");
  }
  const exemptStrings = (o?.exempt ?? []).filter((s) => s.trim() !== "");
  const exempt =
    exemptStrings.length === 0
      ? undefined
      : new RegExp(exemptStrings.map(escapeRegExp).join("|"), "gi");
  return {
    id: LEAK_RULE_ID,
    terms,
    exempt: exemptStrings,
    extensions: ["*"],
    hint: "Remove what matched: pass names and words in at run time, write paths and addresses as placeholders, and keep keys and tokens in a secret store.",
    scan(file) {
      const hits: Hit[] = [];
      for (const cls of scanLine(file.path, terms, exempt))
        hits.push({ line: 0, snippet: cls, withholdPath: true });
      file.text.split("\n").forEach((line, index) => {
        for (const cls of scanLine(line.replaceAll("\0", " "), terms, exempt))
          hits.push({ line: index + 1, snippet: cls, withholdLine: true });
      });
      return hits;
    },
    scanBinary(path, bytes) {
      const hits: Hit[] = [];
      for (const cls of scanLine(path, terms, exempt))
        hits.push({ line: 0, snippet: cls, withholdPath: true });
      if (brandInBytes(bytes, terms)) hits.push({ line: 0, snippet: "brand" });
      return hits;
    },
  };
}

const failedReport = (failure: GuardFailure): GuardReport => ({
  scanned: 0,
  findings: [],
  violations: [`scan failed: ${failure.kind} ${failure.path}`],
  transient: true,
});

/** The regular-file entries of a tar archive. Handles ustar prefixes, pax `path` records and GNU long names. */
function tarEntries(tar: Uint8Array): { path: string; bytes: Uint8Array }[] | undefined {
  const entries: { path: string; bytes: Uint8Array }[] = [];
  const text = (from: number, length: number): string => {
    const slice = tar.subarray(from, from + length);
    const nul = slice.indexOf(0);
    return new TextDecoder().decode(nul < 0 ? slice : slice.subarray(0, nul));
  };
  let offset = 0;
  let nextPath: string | undefined;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const size = Number.parseInt(text(offset + 124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0) return undefined;
    const type = String.fromCharCode(header[156] ?? 0);
    const prefix = text(offset + 345, 155);
    const name = text(offset, 100);
    const body = tar.subarray(offset + 512, offset + 512 + size);
    if (body.length < size) return undefined;
    if (type === "x") {
      const pax = new TextDecoder().decode(body);
      const match = /\d+ path=([^\n]*)\n/.exec(pax);
      if (match?.[1] !== undefined) nextPath = match[1];
    } else if (type === "L") {
      nextPath = new TextDecoder().decode(body).replace(/\0.*$/s, "");
    } else {
      if (type === "0" || type === "\0") {
        entries.push({
          path: nextPath ?? (prefix === "" ? name : `${prefix}/${name}`),
          bytes: body,
        });
      }
      nextPath = undefined;
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

/** Scans a packed `.tgz` with the leak rule: every entry's path and contents. Findings read `<tgz>:<entry>`. */
export function scanTarball(
  tgz: string,
  terms: LeakTerms,
  o?: { readonly exempt?: readonly string[] },
): GuardReport {
  const name = basename(tgz);
  let entries: { path: string; bytes: Uint8Array }[] | undefined;
  try {
    entries = tarEntries(gunzipSync(readFileSync(tgz)));
  } catch {
    entries = undefined;
  }
  if (entries === undefined)
    return failedReport(GuardFailures.make("unreadable", `cannot read ${name}`, { path: name }));
  return scanEntries(
    entries.map((e) => ({ path: `${name}:${e.path}`, bytes: e.bytes })),
    [leakRule(terms, o?.exempt === undefined ? undefined : { exempt: o.exempt })],
  );
}

/**
 * Scans the commit messages of a revision range (`a..b`). Findings read `commit <short sha>`. `env` is the
 * environment git runs with, minus the terms variable; without it git inherits the process environment, so a
 * caller that holds the terms there removes them first (the bin does).
 */
export function scanCommitMessages(
  root: string,
  range: string,
  terms: LeakTerms,
  o?: {
    readonly exempt?: readonly string[];
    readonly env?: Readonly<Record<string, string | undefined>>;
  },
): GuardReport {
  if (range.startsWith("-"))
    return failedReport(
      GuardFailures.make("unreadable", "the range is not a revision range", { path: "commits" }),
    );
  let log: string;
  try {
    const env =
      o?.env === undefined
        ? undefined
        : Object.fromEntries(Object.entries(o.env).filter(([name]) => name !== LEAK_TERMS_ENV));
    log = execFileSync("git", ["-C", root, "log", "--format=%h%x00%B%x01", range, "--"], {
      encoding: "utf8",
      maxBuffer: 1 << 30,
      ...(env === undefined ? {} : { env }),
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return failedReport(
      GuardFailures.make("unreadable", "cannot read the commit messages", { path: "commits" }),
    );
  }
  const messages: { path: string; bytes: Uint8Array }[] = [];
  for (const record of log.split("\x01")) {
    const [sha, message] = record.replace(/^\n/, "").split("\0");
    if (sha !== undefined && sha !== "" && message !== undefined)
      messages.push({ path: `commit ${sha}`, bytes: new TextEncoder().encode(message) });
  }
  const rule = leakRule(terms, o?.exempt === undefined ? undefined : { exempt: o.exempt });
  // A commit label is not a path: the path pass of the rule would scan the short sha, which is harmless.
  return scanEntries(messages, [rule]);
}
