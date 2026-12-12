import { describe, expect, it, vi } from "vitest";
import { sleep, systemClock, withTimeout } from "../src/index.ts";
import { fakeClock } from "../src/testing/clock.ts";

describe("sleep", () => {
  it("resolves ok after ms, aborted on abort", async () => {
    const clock = fakeClock();
    let slept: unknown;
    void sleep(50, { clock }).then((r) => {
      slept = r;
    });
    await clock.advance(49);
    expect(slept).toBeUndefined();
    await clock.advance(1);
    expect(slept).toEqual({ ok: true, value: undefined });

    const controller = new AbortController();
    const pending = sleep(50, { clock, signal: controller.signal });
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { kind: "aborted" } });
    expect(clock.pending()).toBe(0);
  });
});

describe("withTimeout", () => {
  it("returns the value when the work wins", async () => {
    const clock = fakeClock();
    expect(await withTimeout(Promise.resolve(7), 100, { clock })).toEqual({ ok: true, value: 7 });
    expect(clock.pending()).toBe(0);
  });

  it("ends only the wait on timeout; the work keeps running", async () => {
    const clock = fakeClock();
    const work = Promise.withResolvers<string>();
    let settled: unknown;
    void withTimeout(work.promise, 100, { clock }).then((r) => {
      settled = r;
    });
    await clock.advance(99);
    expect(settled).toBeUndefined();
    await clock.advance(1);
    // The wait has ended although the work has not.
    expect(settled).toMatchObject({ ok: false, error: { kind: "timeout", ms: 100 } });
    work.resolve("late");
    await clock.advance(0);
    expect(settled).toMatchObject({ ok: false, error: { kind: "timeout" } });
  });

  it("on the system clock, a wait past the platform timer limit does not time out early", async () => {
    vi.useFakeTimers();
    try {
      let settled: unknown;
      void withTimeout(new Promise(() => {}), 2 ** 31, { clock: systemClock() }).then((r) => {
        settled = r;
      });
      await vi.advanceTimersByTimeAsync(2 ** 31 - 1);
      expect(settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toMatchObject({ ok: false, error: { kind: "timeout" } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("an infinite wait never times out", async () => {
    const clock = fakeClock();
    let settled: unknown;
    void withTimeout(new Promise(() => {}), Number.POSITIVE_INFINITY, { clock }).then((r) => {
      settled = r;
    });
    await clock.advance(10 ** 12);
    expect(settled).toBeUndefined();
  });

  it("returns aborted on abort and passes a rejection through", async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const result = withTimeout(new Promise(() => {}), 100, { clock, signal: controller.signal });
    controller.abort();
    expect(await result).toMatchObject({ ok: false, error: { kind: "aborted" } });
    await expect(withTimeout(Promise.reject(new Error("no")), 100, { clock })).rejects.toThrow(
      "no",
    );
  });
});
