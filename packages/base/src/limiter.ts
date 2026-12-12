import {
  defineFailures,
  err,
  type FailureOf,
  type Failures,
  invariant,
  ok,
  type Result,
} from "@keel-kit/result";
import { z } from "zod";

export const LimiterFailures: Failures<{ busy: { queued: number }; aborted: {} }> = defineFailures({
  busy: z.object({ queued: z.number() }),
  aborted: z.object({}),
});
export type LimiterFailure = FailureOf<typeof LimiterFailures>;

/** Bounds how much work runs at once. Waiting work starts in FIFO order. */
export interface Limiter {
  /**
   * Runs fn once a place is free. `busy` when the queue is full; `aborted` when signal aborts before fn
   * starts, which frees its place in the queue. Once started, fn receives the signal and owns the abort;
   * its rejection reaches the caller unchanged.
   */
  run<T>(
    fn: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<Result<T, LimiterFailure>>;
  readonly running: number;
  readonly queued: number;
}

export interface LimiterOptions {
  /** How many runs may be in progress at once; a whole number >= 1. */
  readonly concurrency: number;
  /** How many runs may wait; beyond it run returns `busy`. Default: no bound. */
  readonly maxQueue?: number;
}

interface Waiter {
  start(): void;
}

const aborted = (): Result<never, LimiterFailure> =>
  err(LimiterFailures.make("aborted", "aborted before the work started"));

export function createLimiter(o: LimiterOptions): Limiter {
  invariant(
    Number.isSafeInteger(o.concurrency) && o.concurrency >= 1,
    "limiter concurrency is a whole number >= 1",
  );
  const maxQueue = o.maxQueue ?? Number.POSITIVE_INFINITY;
  invariant(
    maxQueue === Number.POSITIVE_INFINITY || (Number.isSafeInteger(maxQueue) && maxQueue >= 0),
    "limiter maxQueue is a whole number >= 0",
  );
  let running = 0;
  const queue: Waiter[] = [];
  // A finished run hands its place straight to the next waiter, so no new caller can slip in between.
  const release = (): void => {
    const next = queue.shift();
    if (next === undefined) running -= 1;
    else next.start();
  };
  const execute = async <T>(
    fn: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<Result<T, LimiterFailure>> => {
    try {
      return ok(await fn(signal));
    } finally {
      release();
    }
  };
  return {
    async run(fn, signal) {
      if (signal?.aborted === true) return aborted();
      const own = signal ?? new AbortController().signal;
      if (running < o.concurrency && queue.length === 0) {
        running += 1;
        return execute(fn, own);
      }
      if (queue.length >= maxQueue) {
        return err(
          LimiterFailures.make("busy", "the limiter's queue is full", { queued: queue.length }),
        );
      }
      const started = await new Promise<boolean>((resolve) => {
        const waiter: Waiter = {
          start() {
            signal?.removeEventListener("abort", onAbort);
            resolve(true);
          },
        };
        const onAbort = (): void => {
          const at = queue.indexOf(waiter);
          if (at >= 0) queue.splice(at, 1);
          resolve(false);
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        queue.push(waiter);
      });
      return started ? execute(fn, own) : aborted();
    },
    get running() {
      return running;
    },
    get queued() {
      return queue.length;
    },
  };
}
