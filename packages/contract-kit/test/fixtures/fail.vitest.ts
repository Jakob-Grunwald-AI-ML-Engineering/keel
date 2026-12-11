import assert from "node:assert/strict";
import { runContract } from "@keel-kit/contract-kit";
import { vitestApi as api } from "@keel-kit/contract-kit/vitest";
import { it as check } from "vitest";
import { failingContract, log, makeCounter, signals } from "./sample-contract.ts";

runContract(failingContract, makeCounter, api, { timeoutMs: 300 }); // behaviour-under-test: the runner's timeout aborts the case

check("after: cleanups ran for the throwing and the timed-out case", async () => {
  // The runner reports a timeout without waiting for the case; one turn lets its cleanups finish.
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(log.slice(0, 2), ["throw-case cleanup B", "throw-case cleanup A"]);
  assert.equal(signals[0]?.abortedDuring, false);
  assert.equal(signals[0]?.signal.aborted, true);
  assert.deepEqual(log.slice(2), ["timeout-case saw abort", "timeout-case cleanup"]);
});
