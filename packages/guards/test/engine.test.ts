import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  blankComments,
  type GuardConfig,
  type LedgerRow,
  nulByteRule,
  parseSource,
  type Rule,
  runGuard,
  scanSources,
} from "../src/index.ts";
import { leakRule } from "../src/leak.ts";
import { ambientRule, ownerRule } from "../src/owners.ts";
import { guardFixtures } from "../src/testing.ts";
import { fixedSleepRule, wallClockBoundRule } from "../src/timing.ts";

const TERMS = { brand: ["quuxcorp"], vocabulary: ["zorblax"], token: [] };
const SLEEP = "await new Promise((r) => setTimeout(r, 5));\n";
const row: LedgerRow = {
  path: "a.test.ts",
  rule: "fixed-sleep",
  count: 1,
  reason: "fixture-latency",
};
const files = (entries: Record<string, string>): Map<string, string> =>
  new Map(Object.entries(entries));

const scan = (
  text: string | undefined,
  ledger: readonly LedgerRow[],
  rules: readonly Rule[] = [fixedSleepRule],
) =>
  scanSources({ files: files(text === undefined ? {} : { "a.test.ts": text }), rules, ledger })
    .violations;

describe("the shrink-only ledger", () => {
  it("passes a file at exactly its row", () => {
    expect(scan(SLEEP, [row])).toEqual([]);
  });

  it("fails a new hit, naming the rule's hint", () => {
    const [violation, ...rest] = scan(SLEEP, []);
    expect(rest).toEqual([]);
    expect(violation).toContain("a.test.ts [fixed-sleep]: 1 hit(s), ledger allows 0.");
    expect(violation).toContain("fake timers");
  });

  it("fails a row above the tree's count: the ledger only shrinks", () => {
    expect(scan(SLEEP, [{ ...row, count: 2 }])).toEqual([
      "ledger: a.test.ts [fixed-sleep] says 2 but the tree has 1; the ledger only shrinks, so lower the row to 1",
    ]);
    expect(scan("", [row])).toEqual([expect.stringContaining("lower the row to 0 (delete it)")]);
  });

  it("fails a zero row, a duplicate, an unknown rule, a foreign reason and a row for an unledgerable rule", () => {
    expect(scan("", [{ ...row, count: 0 }])).toEqual([
      "ledger: a.test.ts [fixed-sleep] has count 0; delete the row",
    ]);
    expect(scan(SLEEP, [row, row])).toEqual(["ledger: a.test.ts [fixed-sleep] is a duplicate row"]);
    expect(scan("", [{ ...row, rule: "nope" }])).toContainEqual(
      expect.stringContaining("names an unknown rule"),
    );
    expect(scan(SLEEP, [{ ...row, reason: "flaky" }])).toContainEqual(
      expect.stringContaining('reason "flaky"'),
    );
    expect(scan("x\0\n", [{ ...row, rule: "nul-byte" }])).toContainEqual(
      expect.stringContaining("the rule allows no ledger rows"),
    );
  });

  it("fails a due date that is not a calendar date, which would otherwise never expire", () => {
    expect(scan(SLEEP, [{ ...row, due: "2026-1-5" }])).toEqual([
      'ledger: a.test.ts [fixed-sleep] has due "2026-1-5", not a date written YYYY-MM-DD',
    ]);
    expect(scan(SLEEP, [{ ...row, due: "2026-02-30" }])).toHaveLength(1);
    expect(
      scanSources({
        files: files({ "a.test.ts": SLEEP }),
        rules: [fixedSleepRule],
        ledger: [row],
        today: "someday",
      }).violations,
    ).toEqual(['config: today "someday" is not a date written YYYY-MM-DD']);
  });

  it("fails a row past its due date in an in-memory scan when today is given", () => {
    const due = { ...row, due: "2026-01-01", issue: "#1" };
    const report = (today?: string) =>
      scanSources({
        files: files({ "a.test.ts": SLEEP }),
        rules: [fixedSleepRule],
        ledger: [due],
        ...(today === undefined ? {} : { today }),
      }).violations;
    expect(report("2026-06-01")).toEqual([
      "ledger: a.test.ts [fixed-sleep] was due 2026-01-01; drain it (#1)",
    ]);
    expect(report()).toEqual([]);
  });

  it("checks shrinking only for the paths scanSources saw", () => {
    expect(
      scanSources({ files: files({ "b.ts": "ok" }), rules: [fixedSleepRule], ledger: [row] })
        .violations,
    ).toEqual([]);
    expect(
      scanSources({
        files: files({ "a.test.ts": SLEEP, "b.ts": "" }),
        rules: [fixedSleepRule],
        changed: ["b.ts"],
      }).violations,
    ).toEqual([]);
  });
});

describe("scanSources", () => {
  it("gives two findings for a file with a stray NUL and a brand word", () => {
    const report = scanSources({
      files: files({ "src/a.ts": "ok\n\0 the quuxcorp client\n" }),
      rules: [leakRule(TERMS)],
    });
    // The line matched a leak term, so the NUL finding on it shows no snippet.
    expect(report.findings.map((f) => `${f.line}:${f.rule}:${f.snippet}`)).toEqual([
      "2:nul-byte:(line withheld)",
      "2:leak:brand",
    ]);
    expect(report.transient).toBe(false);
  });

  it("reports transient when a file cannot be parsed, never a clean verdict", () => {
    const report = scanSources({
      files: files({ "a.test.ts": "const = = ;\n<<<" }),
      rules: [fixedSleepRule],
    });
    expect(report.transient).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.violations).toEqual(["scan failed: parse a.test.ts:1"]);
  });

  it("never prints another rule's snippet for a line that matched a leak term", () => {
    const text = [
      "export const t = Date.now(); // quuxcorp",
      "await new Promise((r) => setTimeout(r, 5)); // QuuxCorp",
      "export const u = Date.now();",
    ].join("\n");
    const report = scanSources({
      files: files({ "src/a.test.ts": text }),
      rules: [leakRule(TERMS), ambientRule({ allow: [] }), fixedSleepRule],
    });
    const printed = report.findings.map((f) => `${f.path}:${f.line} ${f.rule} ${f.snippet}`);
    expect(printed.join("\n").toLowerCase()).not.toContain("quuxcorp");
    expect(printed).toContain("src/a.test.ts:1 leak brand");
    expect(printed).toContain("src/a.test.ts:2 leak brand");
    expect(printed).toContain("src/a.test.ts:1 ambient (line withheld)");
    expect(printed).toContain("src/a.test.ts:2 fixed-sleep (line withheld)");
    // A line without a leak keeps its snippet.
    expect(printed).toContain("src/a.test.ts:3 ambient export const u = Date.now();");
  });

  it("names the scanned file when an owner rule cannot parse it", () => {
    const owner = ownerRule({
      id: "native-confirm",
      pattern: /\bwindow\.confirm\(/g,
      scope: ["src/"],
      allow: [],
      owner: "src/ask.ts",
      hint: "Ask through the dialog primitive.",
    });
    const report = scanSources({
      files: files({ "src/real-name.ts": "const = = ;\n<<< window.confirm(1)" }),
      rules: [owner],
    });
    expect(report.transient).toBe(true);
    expect(report.violations).toContain("scan failed: parse src/real-name.ts:1");
  });

  it("withholds a path that itself matches a leak term", () => {
    const report = scanSources({
      files: files({ "a/x.ts": "ok", "fixtures/quuxcorp/data.test.ts": SLEEP }),
      rules: [leakRule(TERMS), fixedSleepRule],
    });
    expect(report.findings.map((f) => `${f.path} ${f.rule}`)).toEqual([
      "path#2 leak",
      "path#2 fixed-sleep",
    ]);
    expect(report.violations.join("\n")).not.toContain("quuxcorp");
  });
});

describe("blankComments and parseSource", () => {
  it("blanks comments and keeps strings, regular expressions and line numbers", () => {
    const text = 'const a = "// kept"; // gone\n/* gone\n gone */ const r = /\\/\\*kept/;\n';
    const out = blankComments(text, ".ts");
    expect(out.split("\n")).toHaveLength(text.split("\n").length);
    expect(out).toContain('"// kept"');
    expect(out).toContain("/\\/\\*kept/");
    expect(out).not.toContain("gone");
    expect(blankComments("a { /* x */ color: red }", ".css")).toBe("a {         color: red }");
    expect(blankComments("# not a comment here", ".md")).toBe("# not a comment here");
  });

  it("returns a parse failure as a value", () => {
    const result = parseSource({ path: "x.ts", text: "<<<" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ kind: "parse", path: "x.ts" });
  });
});

describe("runGuard", () => {
  let repo = "";
  afterEach(() => {
    if (repo !== "") rmSync(repo, { recursive: true, force: true });
    repo = "";
  });

  const setup = (): string => {
    repo = mkdtempSync(join(tmpdir(), "guards-"));
    const git = (...args: string[]): string =>
      execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    git("init", "-q");
    mkdirSync(join(repo, "src"));
    mkdirSync(join(repo, "test"));
    writeFileSync(join(repo, "src", "a.ts"), "export const a = 1;\n");
    writeFileSync(join(repo, "test", "a.test.ts"), SLEEP);
    writeFileSync(
      join(repo, "test", "b.test.ts"),
      "const t0 = Date.now();\nexpect(Date.now() - t0).toBeLessThan(9);\n",
    );
    writeFileSync(join(repo, "test", "ignored.test.ts"), SLEEP);
    writeFileSync(join(repo, ".gitignore"), "test/ignored.test.ts\n");
    // Many NULs: binary, so the text rules skip it, while the leak rule still reads its raw bytes.
    writeFileSync(
      join(repo, "src", "blob.bin"),
      Buffer.concat([Buffer.alloc(64), Buffer.from("QUUXCORP")]),
    );
    git("add", "-A");
    return repo;
  };

  const config = (over: Partial<GuardConfig> = {}): GuardConfig => ({
    root: repo,
    include: ["**/*"],
    files: "git",
    rules: [fixedSleepRule, wallClockBoundRule, leakRule(TERMS)],
    ledger: [
      { path: "test/a.test.ts", rule: "fixed-sleep", count: 1, reason: "fixture-latency" },
      {
        path: "test/b.test.ts",
        rule: "wall-clock-bound",
        count: 1,
        reason: "behaviour-under-test",
      },
    ],
    minFiles: 4,
    plants: {
      "fixed-sleep": guardFixtures["fixed-sleep"].offender,
      "wall-clock-bound": guardFixtures["wall-clock-bound"].offender,
      leak: guardFixtures.leak.offender,
    },
    ...over,
  });

  it("scans tracked and untracked files, skips ignored ones, and reads binary files raw", () => {
    setup();
    const report = runGuard(config());
    expect(report.scanned).toBe(5);
    expect(report.transient).toBe(false);
    expect(report.violations).toEqual([
      `src/blob.bin [leak]: 1 hit(s), ledger allows 0. ${leakRule(TERMS).hint} Never add a ledger row for new code.`,
    ]);
  });

  it("glob mode sees the file system, ignored files included", () => {
    setup();
    const report = runGuard(
      config({
        files: "glob",
        include: ["test/**/*.ts"],
        rules: [fixedSleepRule],
        plants: { "fixed-sleep": guardFixtures["fixed-sleep"].offender },
        ledger: [],
        minFiles: 3,
      }),
    );
    expect(report.scanned).toBe(3);
    expect(report.violations).toHaveLength(2);
  });

  it("cannot pass vacuously: a file floor, a plant per rule, and a plant that is caught", () => {
    setup();
    const tooFew = runGuard(config({ include: ["nothing/**"] }));
    expect(tooFew.violations).toContainEqual(expect.stringContaining("expected at least 4"));
    const noPlant = runGuard(config({ plants: {} }));
    expect(noPlant.violations).toContainEqual("plant: rule fixed-sleep has no planted offender");
    const blind: Rule = { id: "blind", extensions: [".ts"], scan: () => [] };
    const missed = runGuard(
      config({ rules: [blind], plants: { blind: { path: "p.ts", text: "x" } }, ledger: [] }),
    );
    expect(missed.violations).toContainEqual(
      "plant: rule blind did not catch its planted offender",
    );
    expect(missed.violations).not.toContainEqual(expect.stringContaining(nulByteRule.id));
  });

  it("holds a rule scoped by path to a plant inside its scope", () => {
    setup();
    const outside = { path: "plant/sleep.ts", text: guardFixtures["fixed-sleep"].offender.text };
    const report = runGuard(
      config({
        rules: [fixedSleepRule],
        plants: { "fixed-sleep": outside },
        ledger: [
          { path: "test/a.test.ts", rule: "fixed-sleep", count: 1, reason: "fixture-latency" },
        ],
      }),
    );
    expect(report.violations).toContainEqual(
      "plant: rule fixed-sleep does not read its plant's path",
    );
  });

  it("fails a ledger row past its due date when today is given", () => {
    setup();
    const ledger: LedgerRow[] = [
      {
        path: "test/a.test.ts",
        rule: "fixed-sleep",
        count: 1,
        reason: "fixture-latency",
        due: "2026-01-01",
        issue: "#1",
      },
      {
        path: "test/b.test.ts",
        rule: "wall-clock-bound",
        count: 1,
        reason: "behaviour-under-test",
      },
    ];
    expect(runGuard(config({ ledger, today: "2026-06-01" })).violations).toContainEqual(
      "ledger: test/a.test.ts [fixed-sleep] was due 2026-01-01; drain it (#1)",
    );
  });

  it("reports every NUL of a source file that so many NULs or invalid UTF-8 make binary", () => {
    setup();
    writeFileSync(
      join(repo, "src", "heavy.ts"),
      Buffer.concat([Buffer.from("const a = 1;\n"), Buffer.alloc(20)]),
    );
    writeFileSync(join(repo, "src", "badutf.ts"), Buffer.from([0x61, 0x00, 0x0a, 0xff, 0xfe]));
    const report = runGuard(config({ minFiles: 1 }));
    const nul = report.findings
      .filter((f) => f.rule === "nul-byte")
      .map((f) => `${f.path}:${f.line}`);
    expect(nul).toEqual(["src/badutf.ts:1", "src/heavy.ts:2"]);
    expect(report.transient).toBe(false);
  });

  it("withholds the path of a file it cannot read, and stays transient", () => {
    setup();
    mkdirSync(join(repo, "quuxcorp"));
    writeFileSync(join(repo, "quuxcorp", "open.txt"), "fine\n");
    writeFileSync(join(repo, "quuxcorp", "secret.txt"), "fine\n");
    chmodSync(join(repo, "quuxcorp", "secret.txt"), 0o000);
    try {
      const report = runGuard(config({ files: "glob", ledger: [], minFiles: 1 }));
      expect(report.transient).toBe(true);
      expect(report.violations).toContainEqual(
        expect.stringMatching(/^scan failed: unreadable path#\d+$/),
      );
      expect(report.violations.join("\n").toLowerCase()).not.toContain("quuxcorp");
    } finally {
      chmodSync(join(repo, "quuxcorp", "secret.txt"), 0o644);
    }
  });

  it("numbers a withheld path by its line in git's listing, and scans a symlink as its target", () => {
    setup();
    const git = (...args: string[]): string =>
      execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    // "aa/link.md" is a symlink and "ab/skip.md" is excluded; both are listed before the leaky path.
    mkdirSync(join(repo, "aa"));
    mkdirSync(join(repo, "ab"));
    symlinkSync(["", "elsewhere", "quuxcorp-notes"].join("/"), join(repo, "aa", "link.md"));
    writeFileSync(join(repo, "ab", "skip.md"), "x\n");
    writeFileSync(join(repo, "ac-quuxcorp.md"), "x\n");
    git("add", "-A");
    const listing = git("ls-files", "-co", "--exclude-standard").split("\n");
    const report = runGuard(config({ exclude: ["ab/**"], ledger: [], minFiles: 1 }));
    const position = listing.indexOf("ac-quuxcorp.md") + 1;
    expect(position).toBeGreaterThan(0);
    expect(report.findings).toContainEqual({
      path: `path#${position}`,
      line: 0,
      rule: "leak",
      snippet: "brand",
    });
    expect(report.findings.filter((f) => f.path === "aa/link.md").map((f) => f.snippet)).toEqual([
      "brand",
    ]);
    const walked = runGuard(config({ files: "glob", include: ["aa/**"], ledger: [], minFiles: 1 }));
    expect(walked.scanned).toBe(1);
    expect(walked.findings.filter((f) => f.path === "aa/link.md").map((f) => f.snippet)).toEqual([
      "brand",
    ]);
  });

  it("in glob mode, numbers a withheld path by its position among the files scanned", () => {
    setup();
    mkdirSync(join(repo, "quuxcorp"));
    writeFileSync(join(repo, "quuxcorp", "a.md"), "x\n");
    writeFileSync(join(repo, "quuxcorp", "b.md"), "x\n");
    const report = runGuard(
      config({ files: "glob", include: ["quuxcorp/**"], ledger: [], minFiles: 1 }),
    );
    expect(report.scanned).toBe(2);
    expect([...new Set(report.findings.map((f) => f.path))]).toEqual(["path#1", "path#2"]);
  });

  it("applies exclude, binaryExtensions and dotfile globs", () => {
    setup();
    mkdirSync(join(repo, "a"));
    writeFileSync(join(repo, "a", ".env"), "x\n");
    writeFileSync(join(repo, "src", "pic.png"), "zorblax quuxcorp\n");
    const only = (include: string[], exclude: string[] = []) =>
      runGuard(
        config({ files: "glob", include, exclude, rules: [], plants: {}, ledger: [], minFiles: 0 }),
      ).scanned;
    expect(only(["**/*.env"])).toBe(1);
    expect(only(["**/*"], ["src/**", "test/**", "a/**"])).toBe(1); // .gitignore
    expect(only(["test/**"], ["test/a.test.ts"])).toBe(2);
    const report = runGuard(
      config({ binaryExtensions: [".PNG"], ledger: [], minFiles: 1, include: ["src/pic.png"] }),
    );
    // Read raw as binary: the vocabulary class (text only) is skipped, the brand bytes are still found.
    expect(report.findings.map((f) => `${f.path}:${f.line} ${f.snippet}`)).toEqual([
      "src/pic.png:0 brand",
    ]);
  });

  it("reports a rule id that is an object-prototype key as a missing plant, without throwing", () => {
    setup();
    const proto: Rule = { id: "toString", extensions: [".ts"], scan: () => [] };
    expect(runGuard(config({ rules: [proto], plants: {}, ledger: [] })).violations).toContainEqual(
      "plant: rule toString has no planted offender",
    );
  });

  it("is transient when the file list cannot be read", () => {
    setup();
    const report = runGuard(config({ root: join(repo, "missing") }));
    expect(report.transient).toBe(true);
  });
});
