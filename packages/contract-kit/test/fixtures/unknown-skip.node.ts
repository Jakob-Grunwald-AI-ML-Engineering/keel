import { runContract } from "@keel-kit/contract-kit";
import { nodeTestApi as api } from "@keel-kit/contract-kit/node-test";
import { counterContract, makeCounter } from "./sample-contract.ts";

runContract(counterContract, makeCounter, api, { skip: [{ case: "no such case", reason: "x" }] });
