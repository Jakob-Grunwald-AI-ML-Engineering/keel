import { runContract } from "@keel-kit/contract-kit";
import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { KERNEL, kernelContract } from "../src/fixtures.ts";

runContract(kernelContract, () => KERNEL, vitestApi, { label: "reference kernel" });
