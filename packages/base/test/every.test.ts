import { describe, expect, it } from "vitest";
import { every } from "../src/index.ts";
import { fakeClock } from "../src/testing/clock.ts";

describe("every", () => {
  it("ticks on its cadence and stops on cancel", async () => {
    const clock = fakeClock();
    const at: number[] = [];
    const cancel = every(clock, 10, () => {
      at.push(clock.now());
    });
    await clock.advance(35);
    cancel();
    await clock.advance(50);
    expect(at).toEqual([10, 20, 30]);
    expect(clock.pending()).toBe(0);
  });

  it("skips a tick that falls due while the previous one still runs", async () => {
    const clock = fakeClock();
    const gate = Promise.withResolvers<void>();
    const starts: number[] = [];
    every(clock, 10, async () => {
      starts.push(clock.now());
      if (starts.length === 1) {
        await gate.promise;
      }
    });
    await clock.advance(30);
    expect(starts).toEqual([10]);
    gate.resolve();
    await clock.advance(10);
    expect(starts).toEqual([10, 40]);
  });

  it("runs at once with immediate, and stops on abort", async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    let ticks = 0;
    every(
      clock,
      10,
      () => {
        ticks += 1;
      },
      { immediate: true, signal: controller.signal },
    );
    expect(ticks).toBe(1);
    controller.abort();
    await clock.advance(100);
    expect(ticks).toBe(1);
  });

  it("hands a rejection to onError and keeps ticking", async () => {
    const clock = fakeClock();
    const errors: unknown[] = [];
    let n = 0;
    every(
      clock,
      10,
      async () => {
        n += 1;
        if (n === 1) throw new Error("tick failed");
      },
      { onError: (e) => errors.push(e) },
    );
    await clock.advance(20);
    expect(errors).toHaveLength(1);
    expect(n).toBe(2);
  });
});
