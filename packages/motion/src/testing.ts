// Contracts for the kernel's seams. Every FrameScheduler and every Haptics, real or fake, passes the
// same cases.

import {
  type Contract,
  defineContract,
  type RunOptions,
  runContract,
  type TestApi,
} from "@keel-kit/contract-kit";
import { type FrameScheduler, HAPTIC_KINDS, type Haptics } from "./seams.ts";

/** A scheduler under test, and a way to let at least one of its frames pass. */
export interface FrameSchedulerSubject {
  readonly scheduler: FrameScheduler;
  /** Resolves once at least one frame has run: a real scheduler waits for it, a fake advances. */
  nextFrame(): Promise<void>;
}

/** The subject for a scheduler whose frames come on their own (rAF, a native frame callback). */
export function liveFrames(scheduler: FrameScheduler): FrameSchedulerSubject {
  return {
    scheduler,
    nextFrame: () =>
      new Promise<void>((resolve) => {
        scheduler.request(() => resolve());
      }),
  };
}

const monotonic = (xs: readonly number[]): boolean =>
  xs.every((x, i) => i === 0 || x >= (xs[i - 1] ?? x));

export const frameSchedulerContract: Contract<FrameSchedulerSubject> =
  defineContract<FrameSchedulerSubject>("frame-scheduler", [
    {
      name: "a request fires once, on a later frame",
      async run(subject, ctx) {
        const { scheduler } = subject;
        let calls = 0;
        scheduler.request(() => {
          calls += 1;
        });
        ctx.equal(calls, 0, "fired synchronously");
        await subject.nextFrame();
        await subject.nextFrame();
        ctx.equal(calls, 1, "calls after two frames");
      },
    },
    {
      name: "a request cancelled before its frame never fires",
      async run(subject, ctx) {
        const { scheduler } = subject;
        let fired = false;
        const cancel = scheduler.request(() => {
          fired = true;
        });
        cancel();
        await subject.nextFrame();
        await subject.nextFrame();
        ctx.equal(fired, false, "fired after cancel");
      },
    },
    {
      name: "a request cancelled by an earlier callback of the same frame never fires",
      async run(subject, ctx) {
        const { scheduler } = subject;
        const cancels: (() => void)[] = [];
        let fired = false;
        scheduler.request(() => {
          for (const cancel of cancels) cancel();
        });
        cancels.push(
          scheduler.request(() => {
            fired = true;
          }),
        );
        await subject.nextFrame();
        await subject.nextFrame();
        ctx.equal(fired, false, "fired after a cancel in the same frame");
      },
    },
    {
      name: "cancelling after the frame is harmless",
      async run(subject, ctx) {
        const { scheduler } = subject;
        let calls = 0;
        const cancel = scheduler.request(() => {
          calls += 1;
        });
        await subject.nextFrame();
        cancel();
        cancel();
        ctx.equal(calls, 1, "calls");
      },
    },
    {
      name: "frame timestamps and now never go backwards",
      async run(subject, ctx) {
        const { scheduler } = subject;
        const stamps: number[] = [];
        const nows: number[] = [scheduler.now()];
        for (let i = 0; i < 3; i += 1) {
          scheduler.request((t) => {
            stamps.push(t);
          });
          await subject.nextFrame();
          nows.push(scheduler.now());
        }
        ctx.equal(stamps.length, 3, "frames seen");
        ctx.equal(monotonic(stamps), true, `frame timestamps ${stamps.join(", ")}`);
        ctx.equal(monotonic(nows), true, `now ${nows.join(", ")}`);
      },
    },
  ]);

export const hapticsContract: Contract<Haptics> = defineContract<Haptics>("haptics", [
  {
    name: "play never throws, for every kind",
    run(haptics, ctx) {
      const thrown: string[] = [];
      for (const kind of HAPTIC_KINDS) {
        try {
          haptics.play(kind);
        } catch {
          thrown.push(kind);
        }
      }
      ctx.equal(thrown, [], "kinds that threw");
    },
  },
  {
    name: "play returns nothing",
    run(haptics, ctx) {
      ctx.equal(haptics.play("selection"), undefined, "return value");
    },
  },
]);

export const describeFrameSchedulerConformance = (
  make: () => FrameSchedulerSubject | Promise<FrameSchedulerSubject>,
  api: TestApi,
  o?: RunOptions,
): void => runContract(frameSchedulerContract, make, api, o);

export const describeHapticsConformance = (
  make: () => Haptics | Promise<Haptics>,
  api: TestApi,
  o?: RunOptions,
): void => runContract(hapticsContract, make, api, o);
