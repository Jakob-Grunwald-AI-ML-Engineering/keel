// A sample contract for the runner fixtures. Each fixture file runs in its own process, so the
// module state below belongs to one run.
import { type Contract, defineContract } from "@keel-kit/contract-kit";

export interface Counter {
  readonly id: number;
  inc(): number;
}

export const log: string[] = [];
export const signals: { readonly signal: AbortSignal; readonly abortedDuring: boolean }[] = [];
let made = 0;
export const makes = (): number => made;
export const makeCounter = async (): Promise<Counter> => {
  made += 1;
  const id = made;
  let n = 0;
  return { id, inc: () => ++n };
};

/** Every case passes against makeCounter; "skipped one" must be skipped. */
export const counterContract: Contract<Counter> = defineContract<Counter>("counter", [
  {
    name: "increments",
    run(c, ctx) {
      ctx.equal([c.inc(), c.inc()], [1, 2], "two increments");
    },
  },
  {
    name: "fresh subject per case",
    run(c, ctx) {
      ctx.equal(c.inc(), 1, "fresh counter");
    },
  },
  {
    name: "cleanup order",
    async run(c, ctx) {
      for (const i of [1, 2, 3]) {
        ctx.onCleanup(async () => {
          await Promise.resolve();
          log.push(`cleanup ${i} of ${c.id}`);
        });
      }
      signals.push({ signal: ctx.signal, abortedDuring: ctx.signal.aborted });
    },
  },
  {
    name: "skipped one",
    run() {
      throw new Error("a skipped case must not run");
    },
  },
]);

/** Every case fails on purpose. */
export const failingContract: Contract<Counter> = defineContract<Counter>("failing", [
  {
    name: "throws after cleanups",
    run(_c, ctx) {
      ctx.onCleanup(() => {
        log.push("throw-case cleanup A");
      });
      ctx.onCleanup(async () => {
        await Promise.resolve();
        log.push("throw-case cleanup B");
      });
      signals.push({ signal: ctx.signal, abortedDuring: ctx.signal.aborted });
      throw new Error("boom in case");
    },
  },
  {
    name: "bad equal",
    run(c, ctx) {
      ctx.equal({ n: c.inc() }, { n: 99 }, "LABEL-counter-value");
    },
  },
  {
    name: "times out",
    run(_c, ctx) {
      ctx.onCleanup(() => {
        log.push("timeout-case cleanup");
      });
      // Settles only when the signal aborts, so passing proves the runner's timeout aborted it.
      // A real hung case waits on I/O that holds the event loop open. A bare promise does not, and
      // node:test on Node 22 does not hold the loop for its own timeout, so it would cancel the
      // case instead of timing it out. The idle interval stands in for that I/O; it bounds nothing.
      return new Promise<void>((resolve) => {
        const holdLoop = setInterval(() => {}, 60_000);
        ctx.signal.addEventListener("abort", () => {
          clearInterval(holdLoop);
          log.push("timeout-case saw abort");
          resolve();
        });
      });
    },
  },
]);
