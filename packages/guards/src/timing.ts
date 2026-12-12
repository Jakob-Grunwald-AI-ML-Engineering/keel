// Timing rules for tests: fixed sleeps and wall-clock bounds. A test that sleeps N ms and then asserts passes on
// a quiet machine and flakes under load; one that asserts `Date.now() - t0 < X` is the same bet from the other
// side. Both rules read only test files (TIMING_TEST_PATHS) unless a config gives them other `paths`. The scan
// reads the syntax tree, not the text: a delay sits lines below its `new Promise`, and a helper hides it behind a
// name.
import type { Function as BabelFunction, Node } from "@babel/types";
import type { Hit, Rule } from "./engine.ts";
import {
  childNodes,
  lineOfNode,
  parseSource,
  SCRIPT_EXTENSION_LIST,
  type SourceFile,
  walk,
} from "./parse.ts";

/** The closed reasons a timing ledger row may give. */
export const TIMING_REASONS = ["behaviour-under-test", "fixture-latency", "poll-interval"] as const;
export type TimingReason = (typeof TIMING_REASONS)[number];

/** Where the timing rules look by default: test folders and test files. */
export const TIMING_TEST_PATHS: readonly string[] = [
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/*.test.*",
  "**/*.spec.*",
];

/** Test-runner calls whose function argument may take a `done` callback. */
const TEST_CALLS: readonly string[] = [
  "it",
  "test",
  "beforeEach",
  "afterEach",
  "beforeAll",
  "afterAll",
  "before",
  "after",
];

/** `it(...)`, or a member form such as `test.only(...)`: the callee's root is a test-runner name. */
function isTestCall(callee: Node): boolean {
  let n = callee;
  while (n.type === "MemberExpression") n = n.object;
  return isIdent(n, TEST_CALLS);
}

/** Peels parentheses, TypeScript wrappers and await, so `await (x as T)` reads as `x`. */
function unwrap(node: Node): Node {
  let n = node;
  for (;;) {
    if (
      n.type === "ParenthesizedExpression" ||
      n.type === "TSAsExpression" ||
      n.type === "TSNonNullExpression" ||
      n.type === "TSSatisfiesExpression" ||
      n.type === "TSTypeAssertion"
    ) {
      n = n.expression;
    } else if (n.type === "AwaitExpression") {
      n = n.argument;
    } else return n;
  }
}

function isIdent(node: Node | null | undefined, names: Iterable<string>): boolean {
  if (node?.type !== "Identifier") return false;
  for (const name of names) if (name === node.name) return true;
  return false;
}

const propertyName = (node: Node): string | undefined =>
  node.type === "Identifier" ? node.name : node.type === "StringLiteral" ? node.value : undefined;

interface FileFacts {
  /** File-wide consts by name, first declaration wins (not lexical scope). */
  readonly consts: Map<string, Node>;
  /** Local names bound to `setTimeout` of timers/promises. */
  readonly timerFns: Set<string>;
  /** Local names bound to a namespace import of timers/promises. */
  readonly timerNs: Set<string>;
}

function collectFacts(ast: Node): FileFacts {
  const facts: FileFacts = { consts: new Map(), timerFns: new Set(), timerNs: new Set() };
  walk(ast, (n) => {
    if (n.type === "ImportDeclaration" && /^(node:)?timers\/promises$/.test(n.source.value)) {
      for (const s of n.specifiers) {
        if (s.type === "ImportNamespaceSpecifier") facts.timerNs.add(s.local.name);
        else if (s.type === "ImportSpecifier" && propertyName(s.imported) === "setTimeout")
          facts.timerFns.add(s.local.name);
      }
    }
    if (n.type === "VariableDeclaration" && n.kind === "const") {
      for (const d of n.declarations) {
        if (d.id.type === "Identifier" && d.init && !facts.consts.has(d.id.name))
          facts.consts.set(d.id.name, d.init);
      }
    }
  });
  return facts;
}

/** The number a literal, const or simple arithmetic resolves to; undefined when unreadable. */
function evalNum(node: Node, facts: FileFacts, depth = 0): number | undefined {
  if (depth > 8) return undefined;
  const n = unwrap(node);
  switch (n.type) {
    case "NumericLiteral":
      return n.value;
    case "UnaryExpression": {
      const v = evalNum(n.argument, facts, depth + 1);
      if (v === undefined) return undefined;
      return n.operator === "-" ? -v : n.operator === "+" ? v : undefined;
    }
    case "BinaryExpression": {
      if (n.left.type === "PrivateName") return undefined;
      const a = evalNum(n.left, facts, depth + 1);
      const b = evalNum(n.right, facts, depth + 1);
      if (a === undefined || b === undefined) return undefined;
      switch (n.operator) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        default:
          return undefined;
      }
    }
    case "Identifier": {
      const init = facts.consts.get(n.name);
      return init === undefined ? undefined : evalNum(init, facts, depth + 1);
    }
    default:
      return undefined;
  }
}

/** Waits unless N resolves to 0 or less; an unreadable N counts as a wait. */
const waits = (n: Node, facts: FileFacts): boolean => {
  const v = evalNum(n, facts);
  return v === undefined || v > 0;
};

interface RawSite {
  readonly call: Node;
  /** The delay expression; null when omitted (a yield). */
  readonly delay: Node | null;
}

/** Is `cb` a resolve parameter, or a function whose body calls one? */
function resolvesPromise(cb: Node, resolveNames: readonly string[]): boolean {
  if (isIdent(cb, resolveNames)) return true;
  if (cb.type !== "ArrowFunctionExpression" && cb.type !== "FunctionExpression") return false;
  const calls = (e: Node): boolean => {
    const u = unwrap(e);
    return u.type === "CallExpression" && isIdent(u.callee, resolveNames);
  };
  if (cb.body.type !== "BlockStatement") return calls(cb.body);
  return cb.body.body.some((s) => s.type === "ExpressionStatement" && calls(s.expression));
}

/**
 * Every raw sleep under `root`, tracking the resolve parameters of enclosing Promise executors and the parameters
 * of functions passed to a test-runner call (a `done` callback ends the test as a resolve ends a Promise).
 */
function rawSites(root: Node, facts: FileFacts): RawSite[] {
  const sites: RawSite[] = [];
  const visit = (n: Node, resolveNames: readonly string[]): void => {
    if (n.type === "CallExpression" && isTestCall(n.callee)) {
      for (const c of childNodes(n)) {
        const isBody =
          (c.type === "ArrowFunctionExpression" || c.type === "FunctionExpression") &&
          n.arguments.includes(c);
        const added = isBody
          ? c.params.flatMap((p) => (p.type === "Identifier" ? [p.name] : []))
          : [];
        visit(c, [...resolveNames, ...added]);
      }
      return;
    }
    if (n.type === "NewExpression" && isIdent(n.callee, ["Promise"])) {
      const executor = n.arguments[0];
      if (executor?.type === "ArrowFunctionExpression" || executor?.type === "FunctionExpression") {
        const added = executor.params.flatMap((p) => (p.type === "Identifier" ? [p.name] : []));
        for (const c of childNodes(n))
          visit(c, c === executor ? [...resolveNames, ...added] : resolveNames);
        return;
      }
    }
    if (n.type === "CallExpression") {
      const callee = n.callee;
      const args = n.arguments;
      const callbackTimer =
        (isIdent(callee, ["setTimeout"]) && !facts.timerFns.has("setTimeout")) ||
        (callee.type === "MemberExpression" &&
          isIdent(callee.object, ["globalThis", "window", "global"]) &&
          isIdent(callee.property, ["setTimeout"]));
      const first = args[0];
      if (callbackTimer && first !== undefined && resolvesPromise(first, resolveNames)) {
        sites.push({ call: n, delay: args[1] ?? null });
      } else if (
        isIdent(callee, facts.timerFns) ||
        (callee.type === "MemberExpression" &&
          isIdent(callee.object, facts.timerNs) &&
          isIdent(callee.property, ["setTimeout"]))
      ) {
        sites.push({ call: n, delay: first ?? null });
      } else if (
        callee.type === "MemberExpression" &&
        isIdent(callee.property, ["waitForTimeout"])
      ) {
        // A browser-automation sleep: `page.waitForTimeout(N)`.
        sites.push({ call: n, delay: first ?? null });
      }
    }
    for (const c of childNodes(n)) visit(c, resolveNames);
  };
  visit(root, []);
  return sites;
}

interface Helper {
  /** Index of the parameter that carries N, or -1 when N is fixed in the body. */
  readonly paramIndex: number;
  readonly paramDefault: Node | null;
  readonly site: RawSite;
}

/** The single expression a helper's body reduces to, or null. */
function helperExpression(fn: BabelFunction): Node | null {
  if (fn.body.type !== "BlockStatement") return fn.body;
  const [only, ...rest] = fn.body.body;
  if (only === undefined || rest.length > 0) return null;
  if (only.type === "ReturnStatement") return only.argument ?? null;
  if (only.type === "ExpressionStatement") return only.expression;
  return null;
}

function collectHelpers(ast: Node, facts: FileFacts): Map<string, Helper> {
  const helpers = new Map<string, Helper>();
  const consider = (name: string, fn: BabelFunction): void => {
    const expression = helperExpression(fn);
    if (expression === null) return;
    const u = unwrap(expression);
    // The body must itself be the sleep: a Promise or a timers call.
    const sleepShape =
      (u.type === "NewExpression" && isIdent(u.callee, ["Promise"])) || u.type === "CallExpression";
    if (!sleepShape) return;
    const [site, ...more] = rawSites(u, facts);
    if (site === undefined || more.length > 0) return;
    let paramIndex = -1;
    let paramDefault: Node | null = null;
    const delay = site.delay === null ? null : unwrap(site.delay);
    if (delay?.type === "Identifier") {
      fn.params.forEach((p, i) => {
        const id = p.type === "AssignmentPattern" ? p.left : p;
        if (id.type === "Identifier" && id.name === delay.name) {
          paramIndex = i;
          paramDefault = p.type === "AssignmentPattern" ? p.right : null;
        }
      });
    }
    helpers.set(name, { paramIndex, paramDefault, site });
  };
  walk(ast, (n) => {
    if (n.type === "FunctionDeclaration" && n.id) consider(n.id.name, n);
    else if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.init) {
      const init = unwrap(n.init);
      if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression")
        consider(n.id.name, init);
    }
  });
  return helpers;
}

function isClockCall(n: Node): boolean {
  const u = unwrap(n);
  return (
    u.type === "CallExpression" &&
    u.callee.type === "MemberExpression" &&
    isIdent(u.callee.object, ["Date", "performance"]) &&
    isIdent(u.callee.property, ["now"])
  );
}

function clockDerivedConst(n: Node, facts: FileFacts): boolean {
  const u = unwrap(n);
  if (isClockCall(u)) return true;
  if (u.type !== "Identifier") return false;
  const init = facts.consts.get(u.name);
  return init !== undefined && isClockCall(init);
}

function isClockDelta(n: Node, facts: FileFacts, depth = 0): boolean {
  const u = unwrap(n);
  if (u.type === "Identifier" && depth === 0) {
    const init = facts.consts.get(u.name);
    return init !== undefined && isClockDelta(init, facts, 1);
  }
  if (u.type !== "BinaryExpression" || u.operator !== "-") return false;
  if (isClockCall(u.left) || isClockCall(u.right)) return true;
  return clockDerivedConst(u.left, facts) && clockDerivedConst(u.right, facts);
}

const BOUND_MATCHERS: ReadonlySet<string> = new Set([
  "toBeLessThan",
  "toBeLessThanOrEqual",
  "toBeGreaterThan",
  "toBeGreaterThanOrEqual",
]);

/** The `expect(x)` call at the root of `expect(x).not.toBeLessThan`. */
function expectRoot(n: Node): (Node & { type: "CallExpression" }) | null {
  let cur = n;
  while (cur.type === "MemberExpression") cur = cur.object;
  return cur.type === "CallExpression" && isIdent(cur.callee, ["expect"]) ? cur : null;
}

type TimingRuleId = "fixed-sleep" | "wall-clock-bound";

interface TimingHit {
  readonly rule: TimingRuleId;
  readonly node: Node;
}

/**
 * Both timing scans over one file. A file-local function whose whole body is one sleep is counted at each call
 * site, with the call's N; an uncalled helper with a fixed N is counted once at its definition. A larger
 * function that merely contains a sleep is not a helper: its sleep is counted where it stands.
 */
function scanTiming(file: SourceFile): readonly TimingHit[] {
  const parsed = parseSource(file);
  if (!parsed.ok) return [];
  const ast: Node = parsed.value.program;
  const found: TimingHit[] = [];
  const facts = collectFacts(ast);
  const helpers = collectHelpers(ast, facts);
  const owned = new Set<Node>([...helpers.values()].map((h) => h.site.call));

  for (const s of rawSites(ast, facts)) {
    if (owned.has(s.call)) continue;
    if (s.delay !== null && waits(s.delay, facts))
      found.push({ rule: "fixed-sleep", node: s.call });
  }

  const called = new Set<string>();
  walk(ast, (n) => {
    if (n.type !== "CallExpression" || n.callee.type !== "Identifier" || owned.has(n)) return;
    const name = n.callee.name;
    const h = helpers.get(name);
    if (h === undefined) return;
    called.add(name);
    if (h.paramIndex < 0) {
      if (h.site.delay !== null && waits(h.site.delay, facts))
        found.push({ rule: "fixed-sleep", node: n });
      return;
    }
    const arg = n.arguments[h.paramIndex] ?? h.paramDefault;
    if (arg !== null && waits(arg, facts)) found.push({ rule: "fixed-sleep", node: n });
  });
  for (const [name, h] of helpers) {
    if (called.has(name) || h.paramIndex >= 0 || h.site.delay === null) continue;
    if ((evalNum(h.site.delay, facts) ?? 0) > 0)
      found.push({ rule: "fixed-sleep", node: h.site.call });
  }

  walk(ast, (n) => {
    if (n.type !== "CallExpression" || n.callee.type !== "MemberExpression") return;
    const matcher = propertyName(n.callee.property);
    if (matcher === undefined || !BOUND_MATCHERS.has(matcher)) return;
    const root = expectRoot(n.callee.object);
    const arg = root?.arguments[0];
    if (arg !== undefined && arg.type !== "SpreadElement" && isClockDelta(arg, facts))
      found.push({ rule: "wall-clock-bound", node: n });
  });
  return found;
}

function timingRule(id: TimingRuleId, hint: string): Rule {
  return {
    id,
    extensions: SCRIPT_EXTENSION_LIST,
    paths: TIMING_TEST_PATHS,
    reasons: TIMING_REASONS,
    hint,
    scan(file) {
      const lines = file.text.split("\n");
      return scanTiming(file)
        .filter((hit) => hit.rule === id)
        .map((hit): Hit => {
          const line = lineOfNode(hit.node);
          return { line, snippet: (lines[line - 1] ?? "").trim().slice(0, 120) };
        })
        .toSorted((a, b) => a.line - b.line);
    },
  };
}

/**
 * A real-time wait of N > 0 ms: `setTimeout` that resolves an enclosing `new Promise` or calls a test's `done`
 * callback, `setTimeout` from timers/promises, `<x>.waitForTimeout(N)`, and a file-local helper whose whole body
 * is one of these, counted at each call site. N = 0 is a yield. `setInterval` and other timer callbacks are not
 * sleeps. Reads TIMING_TEST_PATHS unless given other `paths`.
 */
export const fixedSleepRule: Rule = timingRule(
  "fixed-sleep",
  "Wait on the asserted state (an awaited event, a poll on the state) or use fake timers.",
);

/**
 * `expect(<clock delta>)` bounded by a number: `Date.now()` or `performance.now()` minus a start. Reads
 * TIMING_TEST_PATHS unless given other `paths`.
 */
export const wallClockBoundRule: Rule = timingRule(
  "wall-clock-bound",
  "Assert on an injected clock, or on the order of events, never on elapsed real time.",
);
