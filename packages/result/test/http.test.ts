import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { ErrorBody, toErrorBody } from "../src/http.ts";
import { defineFailures, type Failures } from "../src/index.ts";

const HttpFailures: Failures<{
  rate_limited: { retryAfterSeconds: number };
  invalid_body: { field?: string; detail: string };
  login_rate_limited: { retryAfterMs: number };
  odd_types: { retryAfterSeconds: string; field: number };
}> = defineFailures({
  rate_limited: z.object({ retryAfterSeconds: z.number() }),
  invalid_body: z.object({ field: z.string().exactOptional(), detail: z.string() }),
  login_rate_limited: z.object({ retryAfterMs: z.number() }),
  odd_types: z.object({ retryAfterSeconds: z.string(), field: z.number() }),
});

describe("toErrorBody", () => {
  it("maps kind to error, lifts retryAfterSeconds and takes requestId from the options", () => {
    const failure = HttpFailures.make("rate_limited", "slow", { retryAfterSeconds: 2.2 });
    const body = toErrorBody(failure, { requestId: "r1" });
    expect(body).toEqual({
      error: "rate_limited",
      message: "slow",
      requestId: "r1",
      retryAfterSeconds: 3,
    });
    expect(ErrorBody.parse(body)).toEqual(body);
    expectTypeOf(body).toEqualTypeOf<ErrorBody>();
  });

  it("lifts field and drops every other payload field and the cause", () => {
    const failure = HttpFailures.make(
      "invalid_body",
      "bad",
      { field: "name", detail: "internal" },
      "c",
    );
    const body = toErrorBody(failure);
    expect(body).toEqual({ error: "invalid_body", message: "bad", field: "name" });
    expect(Object.keys(body)).not.toContain("detail");
  });

  it("lifts nothing of the wrong name or type", () => {
    const ms = HttpFailures.make("login_rate_limited", "slow", { retryAfterMs: 1500 });
    expect(toErrorBody(ms)).toEqual({ error: "login_rate_limited", message: "slow" });
    const odd = HttpFailures.make("odd_types", "odd", { retryAfterSeconds: "3", field: 4 });
    expect(toErrorBody(odd)).toEqual({ error: "odd_types", message: "odd" });
  });
});

describe("ErrorBody", () => {
  it("strips unknown keys and rejects wrong types", () => {
    expect(ErrorBody.parse({ error: "x", cause: "leak" })).toEqual({ error: "x" });
    expect(ErrorBody.safeParse({ error: "x", retryAfterSeconds: -1 }).success).toBe(false);
    expect(ErrorBody.safeParse({ error: "x", message: undefined }).success).toBe(false);
    expect(ErrorBody.safeParse({ error: "" }).success).toBe(false);
  });
});
