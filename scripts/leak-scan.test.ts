// Tests for the leak scan. Synthetic terms only. Generic-rule offenders are assembled at runtime so that this
// file itself scans clean.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  eventInputs,
  type LeakTerms,
  loadLeakTerms,
  parseArgs,
  runScan,
  scanBytes,
  scanLine,
  scanText,
  selfCheck,
} from "./leak-scan.ts";

const SCANNER = fileURLToPath(new URL("./leak-scan.ts", import.meta.url));
const SYNTHETIC = ["b quuxcorp", "b frobnitz-labs", "v zorblax", "v wibble bot", "t qx"];
const OPTIONS = { required: true, minTerms: 3, minTermLength: 4 };

const encode = (lines: readonly string[], header = "keel-leak-terms/1"): string =>
  Buffer.from([header, ...lines, `end ${lines.length}`].join("\n")).toString("base64");

const terms = (): LeakTerms => {
  const loaded = loadLeakTerms(encode(SYNTHETIC), OPTIONS);
  assert.ok(loaded.ok && loaded.terms !== undefined);
  return loaded.terms;
};

const code = (raw: string | undefined): string => {
  const loaded = loadLeakTerms(raw, OPTIONS);
  return loaded.ok ? "ok" : loaded.code;
};

// Offenders for the generic rules, built so that the source text never contains one.
const HOME = ["", "Users", "plantuser", "x"].join("/");
const EMAIL = ["someone", "somewhere.test"].join("@");
const KEY = ["-----BEGIN", "OPENSSH", "PRIVATE", "KEY-----"].join(" ");
const TOKEN = ["npm", "b".repeat(36)].join("_");
/** Filler of a given length, so token-shaped test data is assembled at run time. */
const fill = (n: number, alphabet = "aB3dE5gH7k"): string =>
  Array.from({ length: n }, (_, i) => alphabet.charAt(i % alphabet.length)).join("");
const upper = (n: number): string => fill(n, "AB3DE5GH7K");

await test("the envelope loads brand, vocabulary and token terms", () => {
  assert.deepEqual(terms(), {
    brand: ["quuxcorp", "frobnitz-labs"],
    vocabulary: ["zorblax", "wibble bot"],
    token: ["qx"],
  });
});

await test("each fail-closed reason is reported by code only", () => {
  assert.equal(code(undefined), "absent");
  assert.equal(code("   "), "absent");
  assert.equal(code("not base64!"), "not-base64");
  assert.equal(code(Buffer.from([0xff, 0xfe, 0xfd]).toString("base64")), "not-utf8");
  assert.equal(code(encode(SYNTHETIC, "keel-leak-terms/0")), "header");
  const full = encode(SYNTHETIC);
  assert.equal(
    code(
      Buffer.from(
        Buffer.from(full, "base64")
          .toString()
          .replace(/end \d+$/, "end 9"),
      ).toString("base64"),
    ),
    "count",
  );
  assert.equal(code(encode(["x quuxcorp", "v zorblax", "v wibble"])), "bad-line");
  assert.equal(code(encode(["b qux", "v zorblax", "v wibble"])), "short-term");
  assert.equal(code(encode(["b quuxcorp"])), "below-minimum");
  assert.deepEqual(loadLeakTerms(undefined, { ...OPTIONS, required: false }), {
    ok: true,
    terms: undefined,
  });
  // A malformed value fails closed even when the terms are optional.
  assert.equal(loadLeakTerms("not base64!", { ...OPTIONS, required: false }).ok, false);
});

await test("brand is a case-insensitive substring and never exempt", () => {
  assert.deepEqual(scanLine("const x = 'MyQuuxCorpApi'", terms()), ["brand"]);
  assert.deepEqual(scanLine("quuxcorp // leak-ok: quoting", terms()), ["brand"]);
});

await test("vocabulary is a token prefix across case and separators", () => {
  assert.deepEqual(scanLine("zorblaxes here", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("theZorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("WibbleBot and wibble_bot", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("unzorblax", terms()), []);
});

await test("leak-ok with a reason exempts vocabulary and generic rules", () => {
  assert.deepEqual(scanLine("zorblax // leak-ok: neutral word in a test", terms()), []);
  assert.deepEqual(scanLine(`${EMAIL} <!-- leak-ok: published contact -->`, undefined), []);
  assert.deepEqual(scanLine("zorblax // leak-ok:", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("zorblax # leak-ok: shell comment", terms()), []);
  assert.deepEqual(scanLine("zorblax /* leak-ok: block comment */", terms()), []);
});

await test("leak-ok exempts nothing when it is not in a comment", () => {
  assert.deepEqual(scanLine('const s = "leak-ok: x zorblax";', terms()), ["vocabulary"]);
  assert.deepEqual(scanLine(`${EMAIL} leak-ok: published contact`, undefined), ["email"]);
});

await test("leak-ok inside a string, template or regex literal exempts nothing", () => {
  assert.deepEqual(scanLine('const s = "// leak-ok: r"; zorblax', terms()), ["vocabulary"]);
  assert.deepEqual(scanLine('const s = "#leak-ok: r"; zorblax', terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("const s = '# leak-ok: r'; zorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("const s = `# leak-ok: r`; zorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("const r = /#leak-ok: r/; zorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("const r = /[/]# leak-ok: r/; zorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine("x.#leak-ok: r zorblax", terms()), ["vocabulary"]);
  assert.deepEqual(scanLine(`see https://x.test/#leak-ok: r ${EMAIL}`, terms()), ["email"]);
});

await test("leak-ok counts after the literals on its line are closed", () => {
  assert.deepEqual(scanLine('const s = "a"; zorblax // leak-ok: after the string', terms()), []);
  assert.deepEqual(scanLine("it's zorblax # leak-ok: an apostrophe is not a quote", terms()), []);
  assert.deepEqual(
    scanLine("a = b / c; zorblax // leak-ok: a division is not a regex", terms()),
    [],
  );
  assert.deepEqual(scanLine("/* x */ zorblax /* leak-ok: second block */", terms()), []);
});

await test("leak-ok never silences a credential or a private key", () => {
  assert.deepEqual(scanLine(`const t = "${TOKEN}"; // leak-ok: fixture`, undefined), [
    "credential",
  ]);
  assert.deepEqual(scanLine(`${KEY} # leak-ok: fixture`, undefined), ["private-key"]);
  assert.deepEqual(scanLine(`${KEY} zorblax <!-- leak-ok: fixture -->`, terms()), ["private-key"]);
  assert.deepEqual(scanLine(`${HOME} // leak-ok: a documented path`, undefined), []);
});

await test("the credential rule detects each listed token shape and leaves near misses alone", () => {
  const shapes = [
    ["ghp", fill(36)].join("_"),
    ["gho", fill(36)].join("_"),
    ["ghs", fill(36)].join("_"),
    ["github", "pat", fill(82)].join("_"),
    ["glpat", fill(20)].join("-"),
    ["npm", fill(36)].join("_"),
    ["AKIA", upper(16)].join(""),
    ["ASIA", upper(16)].join(""),
    ["xoxb", "1234567890", fill(24)].join("-"),
    ["sk", "live", fill(24)].join("_"),
    ["rk", "live", fill(24)].join("_"),
    ["AIza", fill(35)].join(""),
    ["sk", "ant", "api03", `${fill(93)}AA`].join("-"),
    ["sk", "proj", fill(120)].join("-"),
    ["sk", "svcacct", fill(60)].join("-"),
  ];
  for (const shape of shapes) {
    assert.deepEqual(
      scanLine(`const t = "${shape}";`, undefined),
      ["credential"],
      shape.slice(0, 8),
    );
    assert.deepEqual(
      scanLine(`Authorization: Bearer ${shape}`, undefined),
      ["credential"],
      shape.slice(0, 8),
    );
  }
  for (const miss of [
    ["ghp", fill(20)].join("_"),
    ["sk", "test", fill(24)].join("_"),
    ["sk", fill(48)].join("-"),
    ["AIza", fill(34)].join(""),
    ["AIza", fill(36)].join(""),
    ["x", "ghp", fill(36)].join("_"),
    ["glpat", fill(12)].join("-"),
  ]) {
    assert.deepEqual(scanLine(miss, undefined), [], miss.slice(0, 8));
  }
});

await test("the credential rule detects a token next to a hyphen, as a word boundary would", () => {
  for (const line of [
    ["token", ["ghp", fill(36)].join("_")].join("-"),
    [["ghp", fill(36)].join("_"), "x"].join("-"),
    ["id", ["AKIA", upper(16)].join("")].join("-"),
    [["npm", fill(36)].join("_"), "1"].join("-"),
    ["key", ["AIza", fill(35)].join("")].join("-"),
    ["key", ["glpat", fill(20)].join("-")].join("-"),
  ]) {
    assert.deepEqual(scanLine(line, undefined), ["credential"], line.slice(0, 10));
  }
});

await test("token matches whole tokens only, below the minimum length", () => {
  assert.deepEqual(scanLine("a qx-b", terms()), ["token"]);
  assert.deepEqual(scanLine("qxy aqx", terms()), []);
});

await test("generic rules run without the secret and allow the documented placeholders", () => {
  assert.deepEqual(scanLine(HOME, undefined), ["home-path"]);
  assert.deepEqual(scanLine(EMAIL, undefined), ["email"]);
  assert.deepEqual(scanLine(KEY, undefined), ["private-key"]);
  assert.deepEqual(scanLine(TOKEN, undefined), ["credential"]);
  const placeholders = [
    "/Users/<name>/x",
    "/home/runner/work",
    "/Users/$USER/x",
    "a@example.com",
    "b@mail.example.org",
    "c@users.noreply.github.com",
    "git@github.com:owner/repo.git",
    "https://api.github.com/users/octocat",
    "pnpm add @scope/pkg@1.2.3",
  ];
  for (const line of placeholders) assert.deepEqual(scanLine(line, undefined), [], line);
  // The shared folder under the macOS users directory, built at run time.
  assert.deepEqual(scanLine(["", "Users", "Shared", "x"].join("/"), undefined), []);
});

await test("a home-path placeholder counts only as the whole account name", () => {
  for (const account of ["me-jdoe", "user.jdoe", "foo-bar", "runner2"]) {
    const line = ["", "home", account, "x"].join("/");
    assert.deepEqual(scanLine(line, undefined), ["home-path"], line);
  }
});

await test("a path that matches is withheld as path#N", () => {
  const repo = gitRepo();
  try {
    mkdirSync(join(repo, "a"));
    mkdirSync(join(repo, "fixtures", "frobnitz-labs"), { recursive: true });
    writeFileSync(join(repo, "a", "x.ts"), "ok\n");
    writeFileSync(join(repo, "fixtures", "frobnitz-labs", "data.json"), "{}\n");
    run(repo, "git", "add", "-A");
    const report = runScan({ root: repo, terms: terms() });
    assert.deepEqual(report.findings, [{ where: "path#2", line: 0, rule: "brand" }]);
    assert.equal(report.withheld, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(`${repo}-event.json`, { force: true });
  }
});

await test("a stray NUL gives a nul finding and does not hide a term in a small file", () => {
  const findings = scanBytes("a.ts", Buffer.from("ok\n\0 quuxcorp and zorblax\n"), terms());
  assert.deepEqual(
    findings.map((f) => `${f.line}:${f.rule}`),
    ["2:nul", "2:brand", "2:vocabulary"],
  );
});

await test("a file with many NULs is binary and still searched for brand terms in raw bytes", () => {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, ...Buffer.alloc(40)]);
  assert.deepEqual(
    scanBytes("x.png", Buffer.concat([header, Buffer.from("tEXtQUUXCORP")]), terms()),
    [{ where: "x.png", line: 0, rule: "brand" }],
  );
  assert.deepEqual(
    scanBytes("y.bin", Buffer.concat([header, Buffer.from("QuuxCorp", "utf16le")]), terms()),
    [{ where: "y.bin", line: 0, rule: "brand" }],
  );
  assert.deepEqual(scanBytes("z.png", header, terms()), []);
});

await test("a wide brand term in a binary file is found at an odd byte offset", () => {
  // An even-length binary header (invalid UTF-8, many NULs), then an odd pad before the wide string.
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, ...Buffer.alloc(40)]);
  for (const pad of [1, 7, 41]) {
    const bytes = Buffer.concat([header, Buffer.alloc(pad), Buffer.from("QuuxCorp", "utf16le")]);
    assert.deepEqual(
      scanBytes("x.bin", bytes, terms()),
      [{ where: "x.bin", line: 0, rule: "brand" }],
      `pad ${pad}`,
    );
  }
});

await test("lockfile integrity hashes are blanked, the same term outside a hash is caught", () => {
  const hash = `sha512-${"A".repeat(20)}QuuxCorp${"b".repeat(20)}zorblax/qx+==`;
  assert.deepEqual(scanLine(`    resolution: {integrity: ${hash}}`, terms()), []);
  assert.deepEqual(scanLine(`    resolution: {integrity: ${hash}, tarball: quuxcorp}`, terms()), [
    "brand",
  ]);
});

await test("findings never carry text", () => {
  for (const finding of scanText("p", `quuxcorp zorblax ${HOME}`, terms())) {
    assert.deepEqual(Object.keys(finding).toSorted(), ["line", "rule", "where"]);
  }
});

await test("self-check passes on synthetic terms and names a class whose plant is not caught", () => {
  assert.deepEqual(selfCheck(terms()), []);
  assert.deepEqual(selfCheck(undefined), []);
  // A vocabulary term that normalisation can never produce cannot match its own plant.
  assert.deepEqual(selfCheck({ brand: [], vocabulary: ["ab-cd"], token: [] }), ["vocabulary"]);
});

await test("pull_request and merge_group payloads give the range and the metadata", () => {
  const base = "a".repeat(40);
  const head = "b".repeat(40);
  const pr = {
    pull_request: {
      title: "T",
      body: null,
      head: { sha: head, ref: "feature/x" },
      base: { sha: base },
    },
  };
  assert.deepEqual(eventInputs("pull_request", pr), {
    range: `${base}..${head}`,
    meta: { "pr-title": "T", "pr-body": "", "pr-branch": "feature/x" },
  });
  assert.deepEqual(
    eventInputs("merge_group", { merge_group: { base_sha: base, head_sha: head } }),
    {
      range: `${base}..${head}`,
      meta: {},
    },
  );
  assert.deepEqual(eventInputs("push", {}), { meta: {} });
  assert.throws(() =>
    eventInputs("merge_group", { merge_group: { base_sha: "--all", head_sha: head } }),
  );
});

await test("arguments: pnpm's literal --, value flags, and rejections", () => {
  const args = parseArgs(["--", "--range", "a..b", "--min-terms", "3", "--terms-optional"]);
  assert.ok(!("error" in args));
  assert.deepEqual(args.commits, { kind: "range", range: "a..b" });
  assert.equal(args.minTerms, 3);
  assert.equal(args.optional, true);
  assert.ok("error" in parseArgs(["--range", "--all"]));
  assert.ok("error" in parseArgs(["--bogus"]));
  assert.ok("error" in parseArgs(["--range", "a..b", "--since-remotes", "HEAD"]));
  assert.ok("error" in parseArgs(["--min-files", "many"]));
});

// End to end on a temporary git repository, through the command line.

function run(cwd: string, command: string, ...args: string[]): string {
  return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function gitRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "leak-scan-"));
  run(repo, "git", "init", "-q", "-b", "main");
  run(repo, "git", "config", "user.email", "t@example.com");
  run(repo, "git", "config", "user.name", "t");
  run(repo, "git", "config", "commit.gpgsign", "false");
  return repo;
}

interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function scan(repo: string, env: Record<string, string | undefined>, ...args: string[]): Outcome {
  const merged: Record<string, string | undefined> = { ...process.env, ...env };
  for (const key of ["KEEL_LEAK_TERMS", "GITHUB_EVENT_NAME", "GITHUB_EVENT_PATH"]) {
    if (!(key in env)) delete merged[key];
  }
  const result = spawnSync(process.execPath, [SCANNER, "--root", repo, ...args], {
    env: merged,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

await test("end to end: clean, fail closed, hits, events, optional mode and --rev", () => {
  const repo = gitRepo();
  const secret = encode(SYNTHETIC);
  try {
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "a.ts"), "export const a = 1;\n");
    run(repo, "git", "add", "-A");
    run(repo, "git", "commit", "-qm", "Initial");
    const base = run(repo, "git", "rev-parse", "HEAD").trim();

    const clean = scan(
      repo,
      { KEEL_LEAK_TERMS: secret },
      "--min-terms",
      "3",
      "--range",
      `${base}..HEAD`,
    );
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(
      clean.stdout,
      /^leak-scan: clean, 1 files, commit messages; rules: generic and terms\n$/,
    );

    const absent = scan(repo, {});
    assert.equal(absent.status, 2);
    assert.equal(absent.stderr, "leak-scan: KEEL_LEAK_TERMS unusable: absent\n");
    assert.equal(scan(repo, { KEEL_LEAK_TERMS: secret }, "--min-terms", "99").status, 2); // below the asked minimum
    assert.equal(
      scan(repo, { KEEL_LEAK_TERMS: secret }, "--min-terms", "3", "--root", join(repo, "missing"))
        .status,
      2,
    );

    run(repo, "git", "checkout", "-qb", "feature");
    writeFileSync(join(repo, "src", "b.ts"), 'line one\nconst client = "QuuxCorp";\n');
    writeFileSync(join(repo, "src", "nul.ts"), "ok\n\0stray nul then zorblaxes\n");
    mkdirSync(join(repo, "fixtures", "frobnitz-labs"), { recursive: true });
    writeFileSync(join(repo, "fixtures", "frobnitz-labs", "data.json"), "harmless\n");
    writeFileSync(join(repo, "docs.md"), `path ${HOME}\n`);
    run(repo, "git", "add", "-A");
    run(repo, "git", "commit", "-qm", "Add wibble_bot support\n\nBody fine");
    const head = run(repo, "git", "rev-parse", "HEAD").trim();
    const short = run(repo, "git", "rev-parse", "--short", "HEAD").trim();

    const eventPath = `${repo}-event.json`;
    writeFileSync(
      eventPath,
      JSON.stringify({
        pull_request: {
          title: "Ship Zorblax helper",
          body: "ok\nmentions quuxcorp",
          head: { ref: "feature/qx-thing", sha: head },
          base: { sha: base },
        },
      }),
    );
    const pr = scan(
      repo,
      { KEEL_LEAK_TERMS: secret, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath },
      "--min-terms",
      "3",
    );
    assert.equal(pr.status, 1, pr.stderr);
    const prLines = pr.stdout.trimEnd().split("\n");
    assert.deepEqual(prLines.slice(0, -1), [
      "docs.md:1 home-path",
      "path#2:0 brand",
      "src/b.ts:2 brand",
      "src/nul.ts:2 nul",
      "src/nul.ts:2 vocabulary",
      `commit ${short}:1 vocabulary`,
      "pr-title:1 vocabulary",
      "pr-body:2 brand",
      "pr-branch:1 token",
    ]);
    assert.match(
      prLines.at(-1) ?? "",
      /^leak-scan: 9 finding\(s\), 1 path\(s\) withheld; text not shown;/,
    );
    for (const word of ["quuxcorp", "zorblax", "frobnitz", "wibble", "plantuser"]) {
      assert.ok(
        !(pr.stdout + pr.stderr).toLowerCase().includes(word),
        "output carries no scanned text",
      );
    }

    const fork = scan(
      repo,
      { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath },
      "--terms-optional",
    );
    assert.equal(fork.status, 1);
    assert.deepEqual(fork.stdout.trimEnd().split("\n").slice(0, -1), [
      "docs.md:1 home-path",
      "src/nul.ts:2 nul",
    ]);
    assert.match(fork.stdout, /rules: generic only \(leak terms not loaded\)/);

    writeFileSync(eventPath, JSON.stringify({ merge_group: { base_sha: base, head_sha: head } }));
    const group = scan(
      repo,
      { KEEL_LEAK_TERMS: secret, GITHUB_EVENT_NAME: "merge_group", GITHUB_EVENT_PATH: eventPath },
      "--min-terms",
      "3",
    );
    assert.equal(group.status, 1);
    assert.ok(group.stdout.includes(`commit ${short}:1 vocabulary`));
    assert.ok(!group.stdout.includes("pr-title"));

    writeFileSync(eventPath, "{ not json");
    const broken = scan(
      repo,
      { KEEL_LEAK_TERMS: secret, GITHUB_EVENT_NAME: "merge_group", GITHUB_EVENT_PATH: eventPath },
      "--min-terms",
      "3",
    );
    assert.equal(broken.status, 2);

    // --rev scans the committed tree, not the working tree: the base commit is clean.
    const rev = scan(repo, { KEEL_LEAK_TERMS: secret }, "--min-terms", "3", "--rev", base);
    assert.equal(rev.status, 0, rev.stdout);
    const revHead = scan(
      repo,
      { KEEL_LEAK_TERMS: secret },
      "--min-terms",
      "3",
      "--rev",
      head,
      "--since-remotes",
      head,
    );
    assert.equal(revHead.status, 1);
    assert.ok(revHead.stdout.includes("path#2:0 brand"));
    assert.ok(revHead.stdout.includes(`commit ${short}:1 vocabulary`));
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(`${repo}-event.json`, { force: true });
  }
});
