import { runContract } from "@keel-kit/contract-kit";
import { vitestApi as api } from "@keel-kit/contract-kit/vitest";
import { counterContract, makeCounter } from "./sample-contract.ts";

runContract(counterContract, makeCounter, api, { skip: [{ case: "skipped one", reason: "  " }] });
