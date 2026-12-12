import type { FrameScheduler } from "../seams.ts";

export interface FakeScheduler extends FrameScheduler {
  /**
   * Moves time on by ms, firing a frame each time it passes a frame boundary. Frames sit on a grid
   * every frameMs (16 by default) from the start, and time left over from one call counts toward
   * the next, so ten calls of advance(8) fire five frames. A changed frameMs times the next frame
   * from the last one fired (or from now, if that has already passed). A frame runs the callbacks
   * requested before it began; one requested inside a frame waits for the next, and one cancelled
   * by an earlier callback of the same frame does not run.
   */
  advance(ms: number, frameMs?: number): void;
}

/** A frame scheduler on a hand-moved clock, starting at now (0 by default). */
export function fakeScheduler(o?: { readonly now?: number }): FakeScheduler {
  let now = o?.now ?? 0;
  let queue = new Map<number, (tMs: number) => void>();
  let running = new Map<number, (tMs: number) => void>();
  let nextId = 0;
  let step: number | undefined;
  let lastFrame: number | undefined;
  let nextFrameAt = now;
  return {
    now: () => now,
    request(cb) {
      const id = nextId++;
      queue.set(id, cb);
      return () => {
        queue.delete(id);
        running.delete(id);
      };
    },
    advance(ms, frameMs = 16) {
      const end = now + Math.max(0, ms);
      const nextStep = frameMs > 0 ? frameMs : 16;
      if (nextStep !== step) {
        step = nextStep;
        const timed = (lastFrame ?? now) + step;
        nextFrameAt = timed > now ? timed : now + step;
      }
      while (nextFrameAt <= end) {
        now = nextFrameAt;
        lastFrame = now;
        nextFrameAt += step;
        running = queue;
        queue = new Map();
        // A Map skips entries deleted before iteration reaches them: a cancel inside this frame
        // removes a later callback of the same frame.
        for (const cb of running.values()) cb(now);
        running = new Map();
      }
      now = end;
    },
  };
}
