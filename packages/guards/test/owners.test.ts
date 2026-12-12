import { isInvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import { ambientRule, ownerRule } from "../src/owners.ts";

const rule = ownerRule({
  id: "native-confirm",
  pattern: /\bwindow\.(?:confirm|prompt)\(/g,
  scope: ["web/src/"],
  allow: ["web/src/ui/ask.ts"],
  owner: "web/src/ui/ask.ts",
  hint: "Ask through the dialog primitive.",
  issue: "#7",
});
const lines = (path: string, text: string): number[] =>
  rule.scan({ path, text }).map((h) => h.line);

describe("ownerRule", () => {
  it("flags a copy in scope and leaves the owner, out-of-scope files and comments alone", () => {
    expect(lines("web/src/a.ts", "ok();\nwindow.confirm('sure?');")).toEqual([2]);
    expect(lines("web/src/ui/ask.ts", "window.confirm('owner');")).toEqual([]);
    expect(lines("server/src/x.ts", "window.confirm('out of scope');")).toEqual([]);
    expect(lines("web/src/b.ts", "// window.confirm('prose')\n/* window.prompt('x') */")).toEqual(
      [],
    );
    expect(rule.hint).toBe(
      "Ask through the dialog primitive. Owner: web/src/ui/ask.ts. Drained by #7.",
    );
    expect(rule.reasons).toEqual(["migration"]);
  });

  it("refuses a pattern without the g flag", () => {
    let thrown: unknown;
    try {
      ownerRule({ id: "x", pattern: /x/, scope: ["a/"], allow: [], owner: "o", hint: "h" });
    } catch (error) {
      thrown = error;
    }
    expect(isInvariantError(thrown)).toBe(true);
  });
});

describe("ambientRule", () => {
  const ambient = ambientRule({ allow: ["src/node.ts", "src/system/"] });
  const hits = (text: string, path = "src/a.ts"): number[] =>
    ambient.scan({ path, text }).map((h) => h.line);

  it("flags ambient reads of time, randomness, timers, fetch and the environment", () => {
    expect(
      hits("Date.now();\nMath.random();\nprocess.env.X;\nsetTimeout(f, 1);\nawait fetch(u);"),
    ).toEqual([1, 2, 3, 4, 5]);
    expect(hits("globalThis.fetch(u);\nglobalThis.process.env.X;")).toEqual([1, 2]);
  });

  it("allows system implementations, injected seams, local bindings, strings and comments", () => {
    expect(hits("Date.now();", "src/node.ts")).toEqual([]);
    expect(hits("Date.now();", "src/system/clock.ts")).toEqual([]);
    expect(hits("deps.clock.now();\ndeps.fetch(u);")).toEqual([]);
    expect(hits("export function get(fetch: F) { return fetch(u); }")).toEqual([]);
    expect(hits("const s = 'Date.now()'; // Math.random()")).toEqual([]);
    expect(hits("type Deps = { fetch: typeof fetch; timer: typeof setTimeout };")).toEqual([]);
    expect(hits("if (typeof fetch === 'function') ok();")).toEqual([]);
  });

  it("resolves a local binding by scope: a parameter hides the global only inside its function", () => {
    expect(hits("function a(fetch) { return fetch(1); }\nfetch('u');")).toEqual([2]);
    expect(hits("function a({ fetch }) { return fetch(1); }\nfetch('https://x');")).toEqual([2]);
    expect(hits("function g(Date) { return Date.now(); }\nDate.now();")).toEqual([2]);
    expect(hits("function a(setTimeout) {}\nsetTimeout(() => {}, 5);")).toEqual([2]);
    expect(hits("{ const fetch = f; fetch(1); }\nfetch(2);")).toEqual([2]);
    expect(hits("const run = (o) => { const fetch = o.fetch; return fetch(u); };")).toEqual([]);
  });

  it("follows imports of node:process and node:timers under any name", () => {
    expect(hits('import process from "node:process";\nprocess.env.HOME;')).toEqual([2]);
    expect(hits('import * as proc from "process";\nproc.env.HOME;')).toEqual([2]);
    expect(hits('import { env } from "node:process";\nenv.HOME;')).toEqual([2]);
    expect(hits('import { setTimeout as later } from "node:timers";\nlater(f, 5);')).toEqual([2]);
    expect(hits('import * as timers from "node:timers";\ntimers.setTimeout(f, 5);')).toEqual([2]);
    expect(hits('import { argv } from "node:process";\nargv.at(1);')).toEqual([]);
    expect(hits('import { env } from "./config.ts";\nenv.HOME;')).toEqual([]);
  });

  it("flags a global read as a value, a default, or by destructuring", () => {
    expect(hits("const f = o.fetch ?? fetch;")).toEqual([1]);
    expect(hits("const t = setTimeout;")).toEqual([1]);
    expect(hits("const deps = { fetch };")).toEqual([1]);
    expect(hits("const { env } = process;")).toEqual([1]);
    expect(hits("const { now } = Date;\nconst { random: r } = Math;")).toEqual([1, 2]);
    expect(hits("const { fetch: f } = globalThis;")).toEqual([1]);
    expect(hits("const now = Date.now;")).toEqual([1]);
  });

  it("scans namespace bodies, enum initializers and decorator arguments", () => {
    expect(hits('namespace N { export const x = Date.now(); fetch("u"); }')).toEqual([1, 1]);
    expect(hits("export namespace Q {\n  setTimeout(f, 1);\n}")).toEqual([2]);
    expect(hits("namespace A.B { Math.random(); }")).toEqual([1]);
    expect(hits("enum E {\n  A = 1,\n  B = Math.random(),\n}")).toEqual([3]);
    expect(hits("@dec(Date.now()) class C {}")).toEqual([1]);
    expect(hits("class C {\n  @dec(process.env.X) m() {}\n  @dec(fetch) p = 1;\n}")).toEqual([
      2, 3,
    ]);
    expect(hits("export @dec(Date.now()) class C {}")).toEqual([1]);
    expect(hits("class C {\n  constructor(@inject(fetch) private x: X) {}\n}")).toEqual([2]);
    expect(hits("namespace N { const fetch = f; fetch(1); }\nfetch(2);")).toEqual([2]);
    expect(hits("namespace N { var fetch = f; }\nfetch(2);")).toEqual([2]);
    expect(hits('declare module "x";\ndeclare namespace D { const t: typeof fetch; }')).toEqual([]);
  });
});
