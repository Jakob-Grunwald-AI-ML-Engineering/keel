// Every release commits one recorded wire file under fixtures/wire/. Each must still parse with the
// current schemas. The sample set below is frozen: it tests result's envelope, not any package's kinds.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ErrorBody } from "../src/http.ts";
import { defineFailures, type Failures, resultSchema } from "../src/index.ts";

const SampleFailures: Failures<{
  drift: { path: string; diff: string };
  aborted: {};
  rate_limited: { retryAfterSeconds?: number };
}> = defineFailures({
  drift: z.object({ path: z.string(), diff: z.string() }),
  aborted: z.object({}),
  rate_limited: z.object({ retryAfterSeconds: z.number().exactOptional() }),
});
const SampleResult = resultSchema(z.object({ written: z.boolean() }), SampleFailures.schema);
const Recording = z.strictObject({
  results: z.array(z.unknown()).min(1),
  errorBodies: z.array(z.unknown()).min(1),
});

const dir = new URL("./fixtures/wire/", import.meta.url);
const files = readdirSync(dir).filter((name) => name.endsWith(".json"));

describe("recorded wire from earlier releases", () => {
  it("exists, so the check cannot pass on an empty folder", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)("%s still parses", (file) => {
    const recording = Recording.parse(JSON.parse(readFileSync(new URL(file, dir), "utf8")));
    for (const result of recording.results) {
      expect(SampleResult.safeParse(result).error).toBeUndefined();
    }
    for (const body of recording.errorBodies) {
      expect(ErrorBody.safeParse(body).error).toBeUndefined();
    }
  });
});
