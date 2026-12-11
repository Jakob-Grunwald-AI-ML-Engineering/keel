import assert from "node:assert/strict";
import { it as check } from "node:test";
import { runContract } from "@keel-kit/contract-kit";
import { nodeTestApi as api } from "@keel-kit/contract-kit/node-test";
import { counterContract, log, makeCounter, makes, signals } from "./sample-contract.ts";

runContract(counterContract, makeCounter, api, {
  label: "node",
  skip: [{ case: "skipped one", reason: "sample skip" }],
});

await check(
  "after: make once per run case, cleanups reversed, signal aborted after the case",
  () => {
    assert.equal(makes(), 3);
    assert.deepEqual(log, ["cleanup 3 of 3", "cleanup 2 of 3", "cleanup 1 of 3"]);
    assert.equal(signals[0]?.abortedDuring, false);
    assert.equal(signals[0]?.signal.aborted, true);
  },
);
