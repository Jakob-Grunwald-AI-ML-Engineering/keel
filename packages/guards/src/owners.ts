// Owner rules: a fact with one canonical owner, spelled again elsewhere, is a copy. ownerRule is the generic
// pattern rule; ambientRule is the mechanism behind the ban on ambient reads of time, randomness, timers,
// fetch and the environment outside system implementations and `./node` entries.
import type { Node } from "@babel/types";
import { InvariantError } from "@keel-kit/result";
import type { Hit, Rule } from "./engine.ts";
import { blankComments, childNodes, extensionOf, lineOfNode, parseSource } from "./parse.ts";

/** Path prefixes: "src/" covers a directory, a full path covers one file. */
const under = (path: string, prefixes: readonly string[]): boolean =>
  prefixes.some((p) => path === p || (p.endsWith("/") && path.startsWith(p)));

const snippetAt = (lines: readonly string[], line: number): string =>
  (lines[line - 1] ?? "").trim().slice(0, 120);

/** The closed reasons an owner-rule ledger row may give, unless the rule names its own. */
export const OWNER_REASONS = ["migration"] as const;

export interface OwnerRuleOptions {
  readonly id: string;
  /** Matched against the comment-blanked text; needs the `g` flag. */
  readonly pattern: RegExp;
  /** Path prefixes the rule watches. */
  readonly scope: readonly string[];
  /** Path prefixes never scanned: the owner, which may spell the fact. */
  readonly allow: readonly string[];
  /** The module every other site imports. */
  readonly owner: string;
  /** One line: what to do instead. */
  readonly hint: string;
  /** The issue that drains the rule's ledger rows. */
  readonly issue?: string;
  /** Default ".ts" and ".tsx". */
  readonly extensions?: readonly string[];
  /** Default OWNER_REASONS. */
  readonly reasons?: readonly string[];
}

/** A text pattern for a fact with one owner. Comments are blanked first, so prose may name the pattern. */
export function ownerRule(o: OwnerRuleOptions): Rule {
  if (!o.pattern.global)
    throw new InvariantError(`ownerRule ${o.id}: the pattern needs the g flag`);
  if (o.scope.length === 0) throw new InvariantError(`ownerRule ${o.id}: the scope is empty`);
  const issue = o.issue === undefined ? "" : ` Drained by ${o.issue}.`;
  return {
    id: o.id,
    extensions: o.extensions ?? [".ts", ".tsx"],
    reasons: o.reasons ?? OWNER_REASONS,
    hint: `${o.hint} Owner: ${o.owner}.${issue}`,
    scan(file) {
      if (!under(file.path, o.scope) || under(file.path, o.allow)) return [];
      const code = blankComments(file.text, extensionOf(file.path), file.path);
      const lines = file.text.split("\n");
      const hits: Hit[] = [];
      for (const match of code.matchAll(o.pattern)) {
        const line = code.slice(0, match.index).split("\n").length;
        hits.push({ line, snippet: snippetAt(lines, line) });
      }
      return hits;
    },
  };
}

/** The ambient rule's id: the key of its plant. */
export const AMBIENT_RULE_ID = "ambient";

const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(["globalThis", "window", "global", "self"]);
/** Ambient member reads, as "<what the object stands for>.<property>". */
const AMBIENT_MEMBERS: ReadonlySet<string> = new Set([
  "Date.now",
  "Math.random",
  "process.env",
  "timers.setTimeout",
]);
/** Ambient values a bare name stands for, read in any way: called, passed, stored or defaulted to. */
const AMBIENT_NAMES: ReadonlySet<string> = new Set(["fetch", "setTimeout", "process.env"]);
const PROCESS_MODULES: ReadonlySet<string> = new Set(["process", "node:process"]);
const TIMER_MODULES: ReadonlySet<string> = new Set([
  "timers",
  "node:timers",
  "timers/promises",
  "node:timers/promises",
]);
const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ObjectMethod",
  "ClassMethod",
  "ClassPrivateMethod",
]);

/** What a binding stands for: a plain local, or an import of an ambient module or value. */
type Meaning = "local" | "process" | "process.env" | "setTimeout" | "timers";

interface Scope {
  readonly parent: Scope | undefined;
  readonly names: Map<string, Meaning>;
}

const childScope = (parent: Scope): Scope => ({ parent, names: new Map() });

/**
 * The global a name reads where it is used: the name itself when no enclosing scope binds it, the ambient value
 * an import stands for, or undefined for a local binding.
 */
function globalOf(scope: Scope, name: string): string | undefined {
  for (let s: Scope | undefined = scope; s !== undefined; s = s.parent) {
    const meaning = s.names.get(name);
    if (meaning !== undefined) return meaning === "local" ? undefined : meaning;
  }
  return name;
}

const nameOf = (node: Node): string | undefined =>
  node.type === "Identifier" ? node.name : node.type === "StringLiteral" ? node.value : undefined;

function patternNames(p: Node, out: string[] = []): string[] {
  if (p.type === "Identifier") out.push(p.name);
  else if (p.type === "AssignmentPattern") patternNames(p.left, out);
  else if (p.type === "RestElement") patternNames(p.argument, out);
  else if (p.type === "TSParameterProperty") patternNames(p.parameter, out);
  else if (p.type === "ObjectPattern") {
    for (const prop of p.properties)
      patternNames(prop.type === "RestElement" ? prop : prop.value, out);
  } else if (p.type === "ArrayPattern") {
    for (const el of p.elements) if (el !== null) patternNames(el, out);
  }
  return out;
}

function declarePattern(scope: Scope, p: Node): void {
  for (const name of patternNames(p)) scope.names.set(name, "local");
}

/** Imports of node:process and node:timers keep their ambient meaning under any local name. */
function declareImport(scope: Scope, d: Node): void {
  if (d.type !== "ImportDeclaration") return;
  const from = d.source.value;
  for (const s of d.specifiers) {
    let meaning: Meaning = "local";
    const imported = s.type === "ImportSpecifier" ? nameOf(s.imported) : undefined;
    if (PROCESS_MODULES.has(from)) {
      if (s.type !== "ImportSpecifier" || imported === "default") meaning = "process";
      else if (imported === "env") meaning = "process.env";
    } else if (TIMER_MODULES.has(from)) {
      if (s.type !== "ImportSpecifier" || imported === "default") meaning = "timers";
      else if (imported === "setTimeout") meaning = "setTimeout";
    }
    scope.names.set(s.local.name, meaning);
  }
}

/** The block-scoped declarations (let, const, class, function, import) of a statement list. */
function declareLexical(scope: Scope, statements: readonly Node[]): void {
  for (const statement of statements) {
    const d =
      statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
        ? statement.declaration
        : statement;
    if (d === null || d === undefined) continue;
    if (d.type === "VariableDeclaration" && d.kind !== "var") {
      for (const declarator of d.declarations) declarePattern(scope, declarator.id);
    } else if (
      (d.type === "FunctionDeclaration" ||
        d.type === "ClassDeclaration" ||
        d.type === "TSDeclareFunction") &&
      d.id
    ) {
      scope.names.set(d.id.name, "local");
    } else if (d.type === "TSImportEqualsDeclaration" || d.type === "TSEnumDeclaration") {
      scope.names.set(d.id.name, "local");
    } else if (d.type === "TSModuleDeclaration" && d.id.type === "Identifier") {
      scope.names.set(d.id.name, "local");
    } else if (d.type === "ImportDeclaration") declareImport(scope, d);
  }
}

/** The `var` declarations below a node, without entering nested functions or namespaces. */
function declareVars(scope: Scope, node: Node): void {
  for (const c of childNodes(node)) {
    if (FUNCTIONS.has(c.type) || c.type === "TSModuleDeclaration") continue;
    if (c.type === "VariableDeclaration" && c.kind === "var") {
      for (const declarator of c.declarations) declarePattern(scope, declarator.id);
    }
    declareVars(scope, c);
  }
}

/** The value a parenthesis or TypeScript wrapper holds; undefined for any other node. */
function wrapped(n: Node): Node | undefined {
  switch (n.type) {
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "TSTypeAssertion":
    case "TSInstantiationExpression":
    case "TSExportAssignment":
      return n.expression;
    default:
      return undefined;
  }
}

const unwrapValue = (node: Node): Node => {
  let n = node;
  for (let inner = wrapped(n); inner !== undefined; inner = wrapped(n)) n = inner;
  return n;
};

/** Reads ambient values, resolving every name through the scopes that enclose it. */
class AmbientScan {
  readonly found: Node[] = [];

  /** What an object expression stands for: a global's name, an import's meaning, or `globalThis.<name>`. */
  private objectOf(node: Node, scope: Scope): string | undefined {
    const n = unwrapValue(node);
    if (n.type === "Identifier") return globalOf(scope, n.name);
    if (
      (n.type === "MemberExpression" || n.type === "OptionalMemberExpression") &&
      !n.computed &&
      n.object.type === "Identifier"
    ) {
      const base = globalOf(scope, n.object.name);
      if (base !== undefined && GLOBAL_OBJECTS.has(base)) return nameOf(n.property);
    }
    return undefined;
  }

  /** True when reading `property` of what `target` stands for is an ambient read. */
  private ambientRead(target: string, property: string): boolean {
    return (
      AMBIENT_MEMBERS.has(`${target}.${property}`) ||
      (GLOBAL_OBJECTS.has(target) && AMBIENT_NAMES.has(property))
    );
  }

  /** `const { now } = Date`, `({ env } = process)`: a destructured ambient member. */
  private destructure(pattern: Node, init: Node | null | undefined, scope: Scope): void {
    if (pattern.type !== "ObjectPattern" || init === null || init === undefined) return;
    const target = this.objectOf(init, scope);
    if (target === undefined) return;
    for (const prop of pattern.properties) {
      if (prop.type !== "ObjectProperty") continue;
      const key = prop.computed
        ? prop.key.type === "StringLiteral"
          ? prop.key.value
          : undefined
        : nameOf(prop.key);
      if (key !== undefined && this.ambientRead(target, key)) this.found.push(prop);
    }
  }

  pattern(p: Node, scope: Scope): void {
    this.decorators(p, scope);
    if (p.type === "Identifier") return;
    if (p.type === "AssignmentPattern") {
      this.pattern(p.left, scope);
      this.visit(p.right, scope);
    } else if (p.type === "RestElement") this.pattern(p.argument, scope);
    else if (p.type === "TSParameterProperty") this.pattern(p.parameter, scope);
    else if (p.type === "ObjectPattern") {
      for (const prop of p.properties) {
        if (prop.type === "RestElement") this.pattern(prop.argument, scope);
        else {
          if (prop.computed) this.visit(prop.key, scope);
          this.pattern(prop.value, scope);
        }
      }
    } else if (p.type === "ArrayPattern") {
      for (const el of p.elements) if (el !== null) this.pattern(el, scope);
    } else this.visit(p, scope);
  }

  /** Decorator arguments run where the decorated class or member is defined. */
  private decorators(n: Node, scope: Scope): void {
    if (!("decorators" in n) || !n.decorators) return;
    for (const d of n.decorators) this.visit(d.expression, scope);
  }

  private fn(n: Node, scope: Scope): void {
    this.decorators(n, scope);
    if (
      (n.type === "ObjectMethod" || n.type === "ClassMethod" || n.type === "ClassPrivateMethod") &&
      n.computed
    )
      this.visit(n.key, scope);
    if (
      n.type !== "FunctionDeclaration" &&
      n.type !== "FunctionExpression" &&
      n.type !== "ArrowFunctionExpression" &&
      n.type !== "ObjectMethod" &&
      n.type !== "ClassMethod" &&
      n.type !== "ClassPrivateMethod"
    )
      return;
    const inner = childScope(scope);
    if (n.type === "FunctionExpression" && n.id) inner.names.set(n.id.name, "local");
    for (const p of n.params) declarePattern(inner, p);
    declareVars(inner, n.body);
    for (const p of n.params) this.pattern(p, inner);
    if (n.body.type === "BlockStatement") {
      declareLexical(inner, n.body.body);
      for (const statement of n.body.body) this.visit(statement, inner);
    } else this.visit(n.body, inner);
  }

  private children(n: Node, scope: Scope): void {
    for (const c of childNodes(n)) this.visit(c, scope);
  }

  visit(n: Node, scope: Scope): void {
    if (FUNCTIONS.has(n.type)) {
      this.fn(n, scope);
      return;
    }
    if (n.type === "TSModuleDeclaration") {
      // A namespace body runs once, as its own scope; `declare module "x";` has none.
      const block: Node | null | undefined = n.body;
      if (block?.type !== "TSModuleBlock") return;
      const inner = childScope(scope);
      declareVars(inner, block);
      declareLexical(inner, block.body);
      for (const statement of block.body) this.visit(statement, inner);
      return;
    }
    if (n.type === "TSEnumDeclaration") {
      for (const member of n.body.members)
        if (member.initializer) this.visit(member.initializer, scope);
      return;
    }
    if (n.type.startsWith("TS")) {
      // Every other TypeScript node is a type, which reads nothing, or a wrapper around a value.
      const inner = wrapped(n);
      if (inner !== undefined) this.visit(inner, scope);
      return;
    }
    switch (n.type) {
      case "Program":
        declareVars(scope, n);
        declareLexical(scope, n.body);
        this.children(n, scope);
        return;
      case "BlockStatement":
      case "StaticBlock": {
        const inner = childScope(scope);
        declareLexical(inner, n.body);
        for (const statement of n.body) this.visit(statement, inner);
        return;
      }
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement": {
        const inner = childScope(scope);
        const head = n.type === "ForStatement" ? n.init : n.left;
        if (head?.type === "VariableDeclaration" && head.kind !== "var")
          for (const declarator of head.declarations) declarePattern(inner, declarator.id);
        this.children(n, inner);
        return;
      }
      case "SwitchStatement": {
        this.visit(n.discriminant, scope);
        const inner = childScope(scope);
        declareLexical(
          inner,
          n.cases.flatMap((c) => c.consequent),
        );
        for (const c of n.cases) this.children(c, inner);
        return;
      }
      case "CatchClause": {
        const inner = childScope(scope);
        if (n.param) {
          declarePattern(inner, n.param);
          this.pattern(n.param, inner);
        }
        this.visit(n.body, inner);
        return;
      }
      case "ClassDeclaration":
      case "ClassExpression": {
        this.decorators(n, scope);
        const inner = childScope(scope);
        if (n.id) inner.names.set(n.id.name, "local");
        if (n.superClass) this.visit(n.superClass, scope);
        this.visit(n.body, inner);
        return;
      }
      case "ClassProperty":
      case "ClassPrivateProperty":
      case "ClassAccessorProperty":
        this.decorators(n, scope);
        if ("computed" in n && n.computed) this.visit(n.key, scope);
        if (n.value) this.visit(n.value, scope);
        return;
      case "ObjectProperty":
        if (n.computed) this.visit(n.key, scope);
        this.visit(n.value, scope);
        return;
      case "MemberExpression":
      case "OptionalMemberExpression": {
        const property = n.computed
          ? n.property.type === "StringLiteral"
            ? n.property.value
            : undefined
          : nameOf(n.property);
        const target = this.objectOf(n.object, scope);
        if (property !== undefined && target !== undefined && this.ambientRead(target, property)) {
          this.found.push(n);
          return;
        }
        this.visit(n.object, scope);
        if (n.computed) this.visit(n.property, scope);
        return;
      }
      case "Identifier": {
        const meaning = globalOf(scope, n.name);
        if (meaning !== undefined && AMBIENT_NAMES.has(meaning)) this.found.push(n);
        return;
      }
      case "VariableDeclarator":
        this.pattern(n.id, scope);
        this.destructure(n.id, n.init, scope);
        if (n.init) this.visit(n.init, scope);
        return;
      case "AssignmentExpression":
        if (n.left.type === "ObjectPattern" || n.left.type === "ArrayPattern") {
          this.pattern(n.left, scope);
          this.destructure(n.left, n.right, scope);
        } else if (n.left.type !== "Identifier") this.visit(n.left, scope);
        this.visit(n.right, scope);
        return;
      case "UnaryExpression":
        // `typeof fetch` asks whether the global exists; it reads no capability.
        if (n.operator === "typeof" && n.argument.type === "Identifier") return;
        this.visit(n.argument, scope);
        return;
      case "LabeledStatement":
        this.visit(n.body, scope);
        return;
      case "ExportNamedDeclaration":
      case "ExportDefaultDeclaration":
        if (n.declaration) this.visit(n.declaration, scope);
        return;
      case "BreakStatement":
      case "ContinueStatement":
      case "ImportDeclaration":
      case "ExportAllDeclaration":
      case "MetaProperty":
      case "PrivateName":
        return;
      default:
        this.children(n, scope);
    }
  }
}

/**
 * Flags reads of `Date.now`, `Math.random`, `process.env`, `setTimeout` and `fetch` outside the `allow` path
 * prefixes (system implementations and `./node` entries): member reads, also through `globalThis`, `window`,
 * `global` or `self`; the bare names called, passed, stored or used as a default; destructuring such as
 * `const { env } = process`; and the same values imported from `node:process` or `node:timers`. Names resolve
 * through the scopes that enclose each use, so a parameter or local called `fetch` hides the global only where
 * it is visible. Namespace bodies, enum initializers and decorator arguments are scanned like any other code;
 * types read nothing. Not ledgerable unless `reasons` are given.
 */
export function ambientRule(o: {
  readonly allow: readonly string[];
  readonly reasons?: readonly string[];
}): Rule {
  return {
    id: AMBIENT_RULE_ID,
    extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx"],
    ...(o.reasons === undefined ? {} : { reasons: o.reasons }),
    hint: "Take the seam through the deps object (Clock, Random, FetchLike, the env contract) instead.",
    scan(file) {
      if (under(file.path, o.allow)) return [];
      const parsed = parseSource(file);
      if (!parsed.ok) return [];
      const scan = new AmbientScan();
      scan.visit(parsed.value.program, { parent: undefined, names: new Map() });
      const lines = file.text.split("\n");
      return scan.found
        .map((node): Hit => {
          const line = lineOfNode(node);
          return { line, snippet: snippetAt(lines, line) };
        })
        .toSorted((a, b) => a.line - b.line);
    },
  };
}
