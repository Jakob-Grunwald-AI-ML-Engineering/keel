// Node subpath: binds runContract to Vitest. Vitest is an optional peer; only this file imports it.
import { describe, expect, it } from "vitest";
import type { VitestApi } from "./index.ts";

export const vitestApi: VitestApi = {
  runner: "vitest",
  describe: (name, fn) => describe(name, fn),
  it: (name, fn, timeoutMs) => it(name, ({ signal }) => fn(signal), timeoutMs),
  skip: (name, reason) => it.skip(`${name} [skipped: ${reason}]`),
  equal: (actual, expected, label) => expect(actual, label).toStrictEqual(expected),
};
