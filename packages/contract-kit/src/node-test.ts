/// <reference types="node" />
// Node subpath: binds runContract to node:test and node:assert. The build program is neutral
// (types: []), so this file pulls in the Node types itself. The reference applies to the whole
// program, so the root stays free of Node through oxlint-neutral, not through tsc.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestApi } from "./index.ts";

export const nodeTestApi: TestApi & { readonly runner: "node-test" } = {
  runner: "node-test",
  describe: (name, fn) => describe(name, fn),
  it: (name, fn, timeoutMs) =>
    it(name, timeoutMs === undefined ? {} : { timeout: timeoutMs }, (t) => fn(t.signal)),
  skip: (name, reason) => it(name, { skip: reason }, () => {}),
  equal: (actual, expected, label) => {
    try {
      assert.deepStrictEqual(actual, expected);
    } catch (error) {
      // node:test reporters print error.stack, which was captured at construction, so the label
      // goes into the stack as well as the message. Passing it as assert's message would drop the diff.
      if (label !== undefined && error instanceof Error) {
        const original = error.message;
        error.message = `${label}: ${original}`;
        if (error.stack !== undefined) error.stack = error.stack.replace(original, error.message);
      }
      throw error;
    }
  },
};
