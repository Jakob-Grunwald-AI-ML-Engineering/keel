import { type Contract, defineContract } from "@keel-kit/contract-kit";
import type { Clock } from "../clock.ts";

/** A clock under test, with a way to let time pass on it. */
export interface ClockSubject {
  readonly clock: Clock;
  /**
   * Lets at least ms pass on the clock and runs every timer that fell due on the way. A fake advances;
   * the system clock waits on its own timer, scheduled after the case's timers.
   */
  readonly pass: (ms: number) => Promise<void>;
}

export const clockContract: Contract<ClockSubject> = defineContract<ClockSubject>("clock", [
  {
    name: "now is a finite number that never goes backwards",
    run({ clock }, ctx) {
      const first = clock.now();
      const second = clock.now();
      ctx.equal(Number.isFinite(first), true, "finite");
      ctx.equal(second >= first, true, "second reading");
    },
  },
  {
    name: "a timer never fires synchronously, even at 0 ms",
    async run({ clock, pass }, ctx) {
      let fired = 0;
      clock.setTimeout(() => {
        fired += 1;
      }, 0);
      ctx.equal(fired, 0, "right after scheduling");
      await pass(0);
      ctx.equal(fired, 1, "after time passed");
    },
  },
  {
    name: "a timer fires once, not before its delay",
    async run({ clock, pass }, ctx) {
      const start = clock.now();
      const firedAt: number[] = [];
      clock.setTimeout(() => firedAt.push(clock.now()), 20);
      await pass(30);
      await pass(30);
      ctx.equal(firedAt.length, 1, "calls");
      // Platform timers round to whole milliseconds, so allow one below the delay.
      ctx.equal((firedAt[0] ?? start) - start >= 19, true, "elapsed at the call");
    },
  },
  {
    name: "cancel prevents the call, and cancelling twice is harmless",
    async run({ clock, pass }, ctx) {
      let fired = 0;
      const cancel = clock.setTimeout(() => {
        fired += 1;
      }, 5);
      cancel();
      cancel();
      await pass(10);
      ctx.equal(fired, 0, "calls");
    },
  },
  {
    name: "timers fire in due order, not in scheduling order",
    async run({ clock, pass }, ctx) {
      const order: string[] = [];
      clock.setTimeout(() => order.push("late"), 30);
      clock.setTimeout(() => order.push("early"), 10);
      await pass(40);
      ctx.equal(order, ["early", "late"], "order");
    },
  },
  {
    name: "a negative delay counts as zero",
    async run({ clock, pass }, ctx) {
      let fired = 0;
      clock.setTimeout(() => {
        fired += 1;
      }, -50);
      await pass(0);
      ctx.equal(fired, 1, "calls");
    },
  },
  {
    name: "a delay beyond the platform timer limit does not fire early",
    async run({ clock, pass }, ctx) {
      let fired = 0;
      // One past the longest delay the platform timers honour, 2^31 - 1 ms.
      const cancel = clock.setTimeout(() => {
        fired += 1;
      }, 2 ** 31);
      ctx.onCleanup(cancel);
      await pass(5);
      ctx.equal(fired, 0, "calls");
    },
  },
  {
    name: "an infinite delay never fires",
    async run({ clock, pass }, ctx) {
      let fired = 0;
      const cancel = clock.setTimeout(() => {
        fired += 1;
      }, Number.POSITIVE_INFINITY);
      ctx.onCleanup(cancel);
      await pass(5);
      ctx.equal(fired, 0, "calls");
    },
  },
]);
