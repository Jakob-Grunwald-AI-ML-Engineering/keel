import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toErrorBody } from "../src/http.ts";
import {
  attempt,
  defineFailures,
  type FailureOf,
  type Failures,
  InvariantError,
  invariant,
  isInvariantError,
  ok,
  resultSchema,
} from "../src/index.ts";

const LockFailures: Failures<{
  contended: { holder?: { pid: number } };
  unusable: { path: string; errno: "EACCES" | "EROFS" | "other"; tried: string[] };
  aborted: {};
}> = defineFailures({
  contended: z.object({ holder: z.object({ pid: z.number() }).exactOptional() }),
  unusable: z.object({
    path: z.string(),
    errno: z.enum(["EACCES", "EROFS", "other"]),
    tried: z.array(z.string()),
  }),
  aborted: z.object({}),
});
type LockFailure = FailureOf<typeof LockFailures>;

const secret = "cause-secret-detail";

describe("a cause never leaves memory", () => {
  const failure = LockFailures.make(
    "unusable",
    "lock dir unusable",
    { path: "/x", errno: "EACCES", tried: ["a", "b"] },
    new Error(secret),
  );

  it("is kept by make", () => {
    expect(failure.cause).toBeInstanceOf(Error);
  });

  it("is left out by toWire, the schema and toErrorBody", () => {
    const wire = LockFailures.toWire(failure);
    expect("cause" in wire).toBe(false);
    expect(JSON.stringify(wire)).not.toContain(secret);
    expect(LockFailures.schema.safeParse({ ...wire, cause: secret }).success).toBe(false);
    expect(JSON.stringify(LockFailures.schema.parse(wire))).not.toContain(secret);
    const body = toErrorBody(failure);
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(body).toEqual({ error: "unusable", message: "lock dir unusable" });
  });
});

describe("a payload survives a round trip", () => {
  it("through JSON and the wire schema, as a failure and inside a Result", () => {
    const failures: LockFailure[] = [
      LockFailures.make("contended", "busy", { holder: { pid: 42 } }),
      LockFailures.make("contended", "busy"),
      LockFailures.make("unusable", "no", { path: "/x", errno: "EROFS", tried: [] }),
      LockFailures.make("aborted", "stopped", {}, "why"),
    ];
    for (const failure of failures) {
      const wire = LockFailures.toWire(failure);
      expect(LockFailures.schema.parse(JSON.parse(JSON.stringify(wire)))).toEqual(wire);
      expect(LockFailures.is(failure)).toBe(true);
    }
    const LockResult = resultSchema(z.object({ token: z.string() }), LockFailures.schema);
    const values = [ok({ token: "t" }), { ok: false, error: LockFailures.toWire(failures[0]!) }];
    for (const value of values) {
      expect(LockResult.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    }
  });

  it("is checked by is() as a shape, and rejected when it does not match", () => {
    expect(LockFailures.is({ kind: "unusable", message: "m", path: "/x" })).toBe(false);
    expect(LockFailures.is({ kind: "other", message: "m" })).toBe(false);
    expect(LockFailures.is({ kind: "aborted", message: "m", cause: 1 })).toBe(true);
    expect(LockFailures.is(null)).toBe(false);
  });
});

describe("defineFailures", () => {
  it("throws an InvariantError for a reserved payload key or no kinds", () => {
    const bad: Record<string, z.ZodObject> = { x: z.object({ message: z.string() }) };
    expect(() => defineFailures(bad)).toThrow(/reserved payload key message/);
    expect(() => defineFailures({})).toThrow(InvariantError);
  });
});

const bug = async (): Promise<void> => invariant(false, "bug");
const mapperBug = (): never => {
  throw new TypeError("mapper bug");
};

describe("attempt", () => {
  const IoFailures: Failures<{ io: { code: string } }> = defineFailures({
    io: z.object({ code: z.string() }),
  });

  it("turns a thrown error into a failure", async () => {
    const r = await attempt(
      () => Promise.reject(Object.assign(new Error("x"), { code: "EIO" })),
      (thrown) =>
        IoFailures.make(
          "io",
          "io failed",
          { code: String(Reflect.get(Object(thrown), "code")) },
          thrown,
        ),
    );
    expect(!r.ok && r.error.code).toBe("EIO");
  });

  it("rethrows an InvariantError and rejects when toFailure throws", async () => {
    await expect(attempt(bug, () => IoFailures.make("io", "x", { code: "" }))).rejects.toSatisfy(
      isInvariantError,
    );
    await expect(attempt(() => Promise.reject(new Error("x")), mapperBug)).rejects.toBeInstanceOf(
      TypeError,
    );
  });
});
