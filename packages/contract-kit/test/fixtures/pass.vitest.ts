import assert from "node:assert/strict";
import { runContract } from "@keel-kit/contract-kit";
import { vitestApi as api } from "@keel-kit/contract-kit/vitest";
import { it as check } from "vitest";
import { counterContract, log, makeCounter, makes, signals } from "./sample-contract.ts";

runContract(counterContract, makeCounter, api, {
  label: "vitest",
  skip: [{ case: "skipped one", reason: "sample skip" }],
});

check("after: make once per run case, cleanups reversed, signal aborted after the case", () => {
  assert.equal(makes(), 3);
  assert.deepEqual(log, ["cleanup 3 of 3", "cleanup 2 of 3", "cleanup 1 of 3"]);
  assert.equal(signals[0]?.abortedDuring, false);
  assert.equal(signals[0]?.signal.aborted, true);
});
