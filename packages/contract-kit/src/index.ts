// Platform-neutral root: no Node module, no test runner, no timer and no process global. The
// runner comes in as a TestApi; the bindings live in ./vitest and ./node-test.

/** What a case receives besides its subject. */
export interface CaseContext {
  /** Aborted when the runner times the case out, and always once the case has ended. */
  readonly signal: AbortSignal;
  /** Registers a cleanup. Cleanups run after the case in reverse order, each awaited, also when the case throws. */
  onCleanup(fn: () => void | Promise<void>): void;
  /** The runner's deep equality. A failure reports the label. */
  equal(actual: unknown, expected: unknown, label?: string): void;
}

export interface ContractCase<S> {
  readonly name: string;
  run(subject: S, ctx: CaseContext): void | Promise<void>;
}

export interface Contract<S> {
  readonly name: string;
  readonly cases: readonly ContractCase<S>[];
}

/**
 * A contract or a run of it is defined wrongly: a duplicate or blank case name, a skip of an
 * unknown case, a skip without a reason. Thrown while the suite is collected, so the test file
 * fails.
 */
export class ContractDefinitionError extends Error {
  override readonly name = "ContractDefinitionError" as const;
}

/** Rejects blank and duplicate case names. */
export function defineContract<S>(name: string, cases: readonly ContractCase<S>[]): Contract<S> {
  if (name.trim() === "") throw new ContractDefinitionError("a contract needs a name");
  const seen = new Set<string>();
  for (const c of cases) {
    if (c.name.trim() === "") {
      throw new ContractDefinitionError(`contract "${name}": a case needs a name`);
    }
    if (seen.has(c.name)) {
      throw new ContractDefinitionError(`contract "${name}": duplicate case name "${c.name}"`);
    }
    seen.add(c.name);
  }
  return { name, cases: [...cases] };
}

/** One test runner, as the caller passes it in. */
export interface TestApi {
  readonly runner: "vitest" | "node-test";
  describe(name: string, fn: () => void): unknown;
  /** fn receives the runner's per-test signal, which the runner aborts on its own timeout. */
  it(name: string, fn: (signal: AbortSignal) => Promise<void>, timeoutMs?: number): unknown;
  /** Reports a test as skipped with its reason. */
  skip(name: string, reason: string): unknown;
  equal(actual: unknown, expected: unknown, label?: string): void;
}

/** For suites that need a browser, a device or a real engine and run under Vitest only. */
export type VitestApi = TestApi & { readonly runner: "vitest" };

export interface Skip {
  readonly case: string;
  readonly reason: string;
}

export interface RunOptions {
  /** Appended to the suite title, for example the implementation under test. */
  readonly label?: string;
  readonly skip?: readonly Skip[];
  /** Passed to the runner as the per-case timeout. */
  readonly timeoutMs?: number;
}

/**
 * Registers one suite with one test per case. `make` is called once per case that runs, never
 * for a skipped one. An unknown skip name, or a skip with a blank reason, throws a
 * ContractDefinitionError while the suite is collected.
 */
export function runContract<S>(
  contract: Contract<S>,
  make: () => S | Promise<S>,
  api: TestApi,
  options?: RunOptions,
): void {
  const names = new Set(contract.cases.map((c) => c.name));
  const skips = new Map<string, string>();
  for (const s of options?.skip ?? []) {
    if (!names.has(s.case)) {
      throw new ContractDefinitionError(
        `contract "${contract.name}": skip names unknown case "${s.case}" (cases: ${[...names].join(", ")})`,
      );
    }
    if (s.reason.trim() === "") {
      throw new ContractDefinitionError(
        `contract "${contract.name}": skip of "${s.case}" needs a reason`,
      );
    }
    skips.set(s.case, s.reason);
  }
  const title =
    options?.label === undefined ? contract.name : `${contract.name} (${options.label})`;
  api.describe(title, () => {
    for (const c of contract.cases) {
      const reason = skips.get(c.name);
      if (reason === undefined) {
        api.it(c.name, (signal) => runCase(c, make, api, signal), options?.timeoutMs);
      } else {
        api.skip(c.name, reason);
      }
    }
  });
}

async function runCase<S>(
  c: ContractCase<S>,
  make: () => S | Promise<S>,
  api: TestApi,
  runnerSignal: AbortSignal,
): Promise<void> {
  const controller = new AbortController();
  const forward = (): void => controller.abort(runnerSignal.reason);
  if (runnerSignal.aborted) forward();
  else runnerSignal.addEventListener("abort", forward, { once: true });
  const cleanups: (() => void | Promise<void>)[] = [];
  const ctx: CaseContext = {
    signal: controller.signal,
    onCleanup: (fn) => {
      cleanups.push(fn);
    },
    equal: (actual, expected, label) => api.equal(actual, expected, label),
  };
  let failure: { readonly error: unknown } | undefined;
  try {
    await c.run(await make(), ctx);
  } catch (error) {
    failure = { error };
  } finally {
    runnerSignal.removeEventListener("abort", forward);
    controller.abort();
  }
  const cleanupErrors: unknown[] = [];
  for (const fn of cleanups.toReversed()) {
    try {
      await fn();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  if (failure !== undefined) throw failure.error;
  if (cleanupErrors.length === 1) throw cleanupErrors[0];
  if (cleanupErrors.length > 1) {
    throw new AggregateError(
      cleanupErrors,
      `case "${c.name}": ${cleanupErrors.length} cleanups failed`,
    );
  }
}
