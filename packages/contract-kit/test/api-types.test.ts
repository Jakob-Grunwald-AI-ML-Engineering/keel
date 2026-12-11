// Type-level checks of the public API. tsc checks them in the typecheck; Vitest runs the file.
import { expectTypeOf, it } from "vitest";
import {
  type CaseContext,
  type Contract,
  defineContract,
  type RunOptions,
  runContract,
  type TestApi,
  type VitestApi,
} from "../src/index.ts";
import { nodeTestApi } from "../src/node-test.ts";
import { vitestApi } from "../src/vitest.ts";

interface Page {
  readonly url: string;
}
declare const pageContract: Contract<Page>;
const make = (): Page => ({ url: "" });

// The two wrapper shapes a seam owner exports: any runner, or Vitest only.
const describeAnyConformance = (m: () => Page, api: TestApi, o?: RunOptions): void =>
  runContract(pageContract, m, api, o);
const describeVitestOnlyConformance = (m: () => Page, api: VitestApi, o?: RunOptions): void =>
  runContract(pageContract, m, api, o);

it("accepts both bindings where TestApi is asked for, and only vitestApi where VitestApi is", () => {
  expectTypeOf(describeAnyConformance).toBeCallableWith(make, nodeTestApi);
  expectTypeOf(describeAnyConformance).toBeCallableWith(make, vitestApi);
  expectTypeOf(describeVitestOnlyConformance).toBeCallableWith(make, vitestApi);
  // @ts-expect-error a Vitest-only suite rejects the node:test binding
  expectTypeOf(describeVitestOnlyConformance).toBeCallableWith(make, nodeTestApi);
});

it("types a case's subject and context from the contract", () => {
  const contract = defineContract<Page>("page", [
    {
      name: "has a url",
      run(subject, ctx) {
        expectTypeOf(subject).toEqualTypeOf<Page>();
        expectTypeOf(ctx).toEqualTypeOf<CaseContext>();
        expectTypeOf(ctx.signal).toEqualTypeOf<AbortSignal>();
      },
    },
  ]);
  expectTypeOf(contract).toEqualTypeOf<Contract<Page>>();
  // @ts-expect-error make must produce the contract's subject
  expectTypeOf(runContract<Page>).toBeCallableWith(contract, () => 1, vitestApi);
  const missingReason = { skip: [{ case: "has a url" }] };
  // @ts-expect-error a skip needs a reason
  expectTypeOf(runContract<Page>).toBeCallableWith(contract, make, vitestApi, missingReason);
  expectTypeOf<TestApi["it"]>()
    .parameter(1)
    .toEqualTypeOf<(signal: AbortSignal) => Promise<void>>();
});
