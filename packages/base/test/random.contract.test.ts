import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { systemIds, systemRandom } from "../src/index.ts";
import { sequentialIds } from "../src/testing/ids.ts";
import { seededRandom } from "../src/testing/random.ts";
import { describeIdsConformance, describeRandomConformance } from "../src/testing.ts";

describeRandomConformance(() => systemRandom, vitestApi, { label: "system random" });
describeRandomConformance(() => seededRandom(42), vitestApi, { label: "seeded random" });
describeIdsConformance(() => systemIds, vitestApi, { label: "system ids" });
describeIdsConformance(() => sequentialIds(), vitestApi, { label: "sequential ids" });
