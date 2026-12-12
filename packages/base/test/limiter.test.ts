import { describe, expect, it } from "vitest";
import { createLimiter } from "../src/index.ts";

describe("createLimiter", () => {
  it("never runs more than concurrency at once, in FIFO order", async () => {
    const limiter = createLimiter({ concurrency: 2 });
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    const runs = Array.from({ length: 6 }, (_, i) =>
      limiter.run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        order.push(i);
        await Promise.resolve();
        active -= 1;
        return i;
      }),
    );
    const results = await Promise.all(runs);
    expect(peak).toBe(2);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(results.map((r) => r.ok && r.value)).toEqual([0, 1, 2, 3, 4, 5]);
    expect([limiter.running, limiter.queued]).toEqual([0, 0]);
  });

  it("returns busy beyond maxQueue", async () => {
    const limiter = createLimiter({ concurrency: 1, maxQueue: 1 });
    const g = Promise.withResolvers<void>();
    const first = limiter.run(() => g.promise);
    const second = limiter.run(async () => "queued");
    const third = await limiter.run(async () => "refused");
    expect(third).toMatchObject({ ok: false, error: { kind: "busy", queued: 1 } });
    g.resolve();
    expect((await first).ok).toBe(true);
    expect(await second).toEqual({ ok: true, value: "queued" });
  });

  it("an abort while queued frees the place and returns aborted", async () => {
    const limiter = createLimiter({ concurrency: 1, maxQueue: 1 });
    const g = Promise.withResolvers<void>();
    const first = limiter.run(() => g.promise);
    const controller = new AbortController();
    const waiting = limiter.run(async () => "never", controller.signal);
    expect(limiter.queued).toBe(1);
    controller.abort();
    expect(await waiting).toMatchObject({ ok: false, error: { kind: "aborted" } });
    expect(limiter.queued).toBe(0);
    const next = limiter.run(async () => "next");
    g.resolve();
    await first;
    expect(await next).toEqual({ ok: true, value: "next" });
  });

  it("a rejection reaches the caller and frees the place", async () => {
    const limiter = createLimiter({ concurrency: 1 });
    await expect(
      limiter.run(async () => {
        throw new Error("work failed");
      }),
    ).rejects.toThrow("work failed");
    expect(await limiter.run(async () => 1)).toEqual({ ok: true, value: 1 });
  });
});
