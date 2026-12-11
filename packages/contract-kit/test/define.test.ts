import { describe, expect, it } from "vitest";
import {
  type ContractCase,
  ContractDefinitionError,
  defineContract,
  runContract,
  type Skip,
  type TestApi,
} from "../src/index.ts";

const noop: ContractCase<unknown>["run"] = () => {};

/** A TestApi that only records what runContract registers. */
function recordingApi(): TestApi & { readonly registered: string[] } {
  const registered: string[] = [];
  return {
    runner: "vitest",
    registered,
    describe: (name, fn) => {
      registered.push(`describe ${name}`);
      fn();
    },
    it: (name) => registered.push(`it ${name}`),
    skip: (name, reason) => registered.push(`skip ${name}: ${reason}`),
    equal: () => {},
  };
}

const defineDuplicate = (): unknown =>
  defineContract("dup", [
    { name: "a", run: noop },
    { name: "a", run: noop },
  ]);

describe("defineContract", () => {
  it("rejects duplicate case names", () => {
    expect(defineDuplicate).toThrow(ContractDefinitionError);
    expect(defineDuplicate).toThrow('contract "dup": duplicate case name "a"');
  });

  it("rejects blank case names and a blank contract name", () => {
    expect(() => defineContract("c", [{ name: " ", run: noop }])).toThrow(
      'contract "c": a case needs a name',
    );
    expect(() => defineContract("", [])).toThrow("a contract needs a name");
  });

  it("copies the cases", () => {
    const cases = [{ name: "a", run: noop }];
    const contract = defineContract("c", cases);
    cases.push({ name: "b", run: noop });
    expect(contract.cases.map((c) => c.name)).toEqual(["a"]);
  });
});

const contract = defineContract("c", [
  { name: "a", run: noop },
  { name: "b", run: noop },
]);
const runWithSkip = (skip: Skip) => (): void =>
  runContract(contract, () => 0, recordingApi(), { skip: [skip] });

describe("runContract registration", () => {
  it("registers one test per case and a skip with its reason, without calling make", () => {
    const api = recordingApi();
    let made = 0;
    runContract(contract, () => ++made, api, {
      label: "fake",
      skip: [{ case: "b", reason: "not supported" }],
    });
    expect(api.registered).toEqual(["describe c (fake)", "it a", "skip b: not supported"]);
    expect(made).toBe(0);
  });

  it("rejects a skip of an unknown case and a skip without a reason", () => {
    expect(runWithSkip({ case: "z", reason: "r" })).toThrow(
      'skip names unknown case "z" (cases: a, b)',
    );
    expect(runWithSkip({ case: "a", reason: "\t" })).toThrow('skip of "a" needs a reason');
  });
});
