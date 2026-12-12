// The logger contract. Every Logger implementation, real or fake, passes these cases; the fake lives in
// ./testing/logger.

import {
  type Contract,
  defineContract,
  type RunOptions,
  runContract,
  type TestApi,
} from "@keel-kit/contract-kit";
import { LEVELS, type Logger } from "./index.ts";
import { createRedactor, type Redactor } from "./redact.ts";
import type { LogLine } from "./testing/logger.ts";

export type { LogLine } from "./testing/logger.ts";

/** One implementation under test: the logger and the lines it has written, parsed. */
export interface LoggerSubject {
  readonly logger: Logger;
  lines(): ReadonlyArray<LogLine>;
}

/** Builds a fresh subject; when `redact` is given the implementation must use it. */
export type LoggerFactory = (o: { redact?: Redactor }) => LoggerSubject;

const SECRET = "contract-exact-secret-0123456789";

/** Picks the named keys of a line, so extra keys an adapter adds (time, service) do not matter. */
function pick(line: unknown, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof line !== "object" || line === null) return out;
  const entries = new Map<string, unknown>(Object.entries(line));
  for (const k of keys) if (entries.has(k)) out[k] = entries.get(k);
  return out;
}

/** An object with one plain field and one enumerable getter that throws. */
function withThrowingGetter(): Record<string, unknown> {
  return Object.defineProperty({ ok: 1 }, "bad", {
    enumerable: true,
    get() {
      throw new Error("getter");
    },
  });
}

export const loggerContract: Contract<LoggerFactory> = defineContract<LoggerFactory>("logger", [
  {
    name: "each level writes a line with its level and event",
    run(factory, ctx) {
      const s = factory({});
      // The subject must write debug lines; a level filter is the adapter's own concern.
      for (const level of LEVELS) s.logger[level](`event.${level}`);
      ctx.equal(
        s.lines().map((l) => pick(l, ["level", "event"])),
        LEVELS.map((level) => ({ level, event: `event.${level}` })),
      );
    },
  },
  {
    name: "fields pass through unchanged",
    run(factory, ctx) {
      const s = factory({});
      const fields = {
        text: "plain words",
        count: 3,
        ratio: 0.5,
        flag: false,
        nothing: null,
        list: [1, "two", { three: 3 }],
        nested: { a: { b: "c" } },
      };
      s.logger.info("fields", fields);
      ctx.equal(pick(s.lines()[0], Object.keys(fields)), fields);
    },
  },
  {
    name: "child bindings merge into every line without changing the parent",
    run(factory, ctx) {
      const s = factory({});
      const bindings = { requestId: "r1" };
      const child = s.logger.child(bindings);
      const grandchild = child.child({ step: "two" });
      child.info("child", { extra: 1 });
      grandchild.info("grandchild", { requestId: "r2" });
      s.logger.info("parent");
      const [a, b, c] = s.lines();
      ctx.equal(pick(a, ["requestId", "extra"]), { requestId: "r1", extra: 1 }, "child line");
      ctx.equal(pick(b, ["requestId", "step"]), { requestId: "r2", step: "two" }, "call wins");
      ctx.equal(pick(c, ["requestId", "step", "extra"]), {}, "parent line");
      ctx.equal(bindings, { requestId: "r1" }, "bindings object untouched");
    },
  },
  {
    name: "an error under err is written as type and message",
    run(factory, ctx) {
      const s = factory({});
      const err = new TypeError("bad input");
      s.logger.error("failed", { err });
      ctx.equal(pick(s.lines()[0]?.["err"], ["type", "message"]), {
        type: "TypeError",
        message: "bad input",
      });
    },
  },
  {
    name: "an error's cause is written under err.cause, redacted",
    run(factory, ctx) {
      const s = factory({ redact: createRedactor({ exact: () => [SECRET] }) });
      const cause = new TypeError(`connect refused ${SECRET}`);
      s.logger.error("failed", { err: new Error("fetch failed", { cause }) });
      const err = s.lines()[0]?.["err"];
      ctx.equal(
        pick(typeof err === "object" && err !== null ? Reflect.get(err, "cause") : undefined, [
          "type",
          "message",
        ]),
        { type: "TypeError", message: "connect refused [redacted]" },
      );
    },
  },
  {
    name: "values JSON would lose are written in one defined form",
    run(factory, ctx) {
      const s = factory({});
      s.logger.info("values", {
        big: 2n ** 64n + 1n,
        nan: Number.NaN,
        gone: undefined,
        list: [undefined],
        map: new Map([["k", "v"]]),
        set: new Set(["a"]),
        headers: new Headers({ accept: "text/plain", authorization: "Basic abc" }),
      });
      ctx.equal(pick(s.lines()[0], ["big", "nan", "gone", "list", "map", "set", "headers"]), {
        big: "18446744073709551617",
        nan: "NaN",
        list: [null],
        map: { k: "v" },
        set: ["a"],
        headers: { accept: "text/plain", authorization: "[redacted]" },
      });
    },
  },
  {
    name: "a field or binding with a reserved name never changes the line's own",
    run(factory, ctx) {
      const s = factory({});
      s.logger
        .child({ level: "warn", service: "bound" })
        .error("real", { level: "debug", event: "fake", time: "t", commit: "c" });
      const line = s.lines()[0];
      ctx.equal(pick(line, ["level", "event"]), { level: "error", event: "real" }, "line's own");
      ctx.equal(
        pick(line, ["field.level", "field.event", "field.time", "field.commit", "field.service"]),
        {
          "field.level": "debug",
          "field.event": "fake",
          "field.time": "t",
          "field.commit": "c",
          "field.service": "bound",
        },
        "caller's values kept under field.<name>",
      );
    },
  },
  {
    name: "anything thrown under err is written as type and message",
    run(factory, ctx) {
      const s = factory({});
      s.logger.error("failed", { err: "plain words" });
      ctx.equal(pick(s.lines()[0]?.["err"], ["type", "message"]), {
        type: "string",
        message: "plain words",
      });
    },
  },
  {
    name: "a field, binding or err whose read throws never makes a log call throw",
    run(factory, ctx) {
      const s = factory({});
      const err = Object.defineProperty(new Error("broken stack"), "stack", {
        get() {
          throw new Error("stack");
        },
      });
      const hostile = new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error("proto");
          },
        },
      );
      const calls: Array<[string, () => void]> = [
        ["call fields", () => s.logger.info("fields", withThrowingGetter())],
        ["child bindings", () => s.logger.child(withThrowingGetter()).info("bound")],
        ["err with throwing stack", () => s.logger.error("failed", { err })],
        ["err as hostile proxy", () => s.logger.error("failed", { err: hostile })],
      ];
      for (const [label, call] of calls) {
        let threw = false;
        try {
          call();
        } catch {
          threw = true;
        }
        ctx.equal(threw, false, label);
      }
      const lines = s.lines();
      ctx.equal(lines.length, calls.length, "one line per call");
      ctx.equal(pick(lines[0], ["ok", "bad"]), { ok: 1, bad: "[unreadable]" }, "fields line");
      ctx.equal(pick(lines[1], ["ok", "bad"]), { ok: 1, bad: "[unreadable]" }, "bound line");
      ctx.equal(
        pick(lines[2]?.["err"], ["type", "message", "stack"]),
        { type: "Error", message: "broken stack" },
        "err line keeps type and message",
      );
    },
  },
  {
    name: "a logger built with a Redactor never emits an exact secret",
    run(factory, ctx) {
      const s = factory({ redact: createRedactor({ exact: () => [SECRET] }) });
      const child = s.logger.child({ bound: `b ${SECRET}` });
      child.warn(`event ${SECRET}`, {
        field: SECRET,
        nested: { deep: [`x${SECRET}y`], [SECRET]: "key" },
        [SECRET]: 1,
        err: Object.assign(new Error(`failed with ${SECRET}`), {
          name: `E${SECRET}`,
          code: SECRET,
        }),
      });
      ctx.equal(s.lines().length, 1, "one line");
      ctx.equal(JSON.stringify(s.lines()).includes(SECRET), false, "secret absent");
    },
  },
]);

/** Runs loggerContract against an implementation. */
export const describeLoggerConformance = (
  make: () => LoggerFactory | Promise<LoggerFactory>,
  api: TestApi,
  o?: RunOptions,
): void => runContract(loggerContract, make, api, o);
