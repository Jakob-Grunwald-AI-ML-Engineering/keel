import { describe, expect, it } from "vitest";
import { createKeyedLane } from "../src/index.ts";

describe("createKeyedLane", () => {
  it("runs one key in strict order and other keys independently", async () => {
    const lane = createKeyedLane();
    const log: string[] = [];
    const gateA = Promise.withResolvers<void>();
    const a1 = lane.run("a", async () => {
      await gateA.promise;
      log.push("a1");
    });
    const a2 = lane.run("a", async () => {
      log.push("a2");
    });
    await lane.run("b", async () => {
      log.push("b1");
    });
    expect(log).toEqual(["b1"]);
    gateA.resolve();
    await Promise.all([a1, a2]);
    expect(log).toEqual(["b1", "a1", "a2"]);
  });

  it("a rejected run reaches only its caller and leaves the next unaffected", async () => {
    const lane = createKeyedLane();
    const failed = lane.run("k", async () => {
      throw new Error("boom");
    });
    const next = lane.run("k", async () => "fine");
    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("fine");
  });

  it("drops idle keys and idle() waits for the lane to drain", async () => {
    const lane = createKeyedLane();
    let done = false;
    void lane.run("k", async () => {
      await Promise.resolve();
      done = true;
    });
    expect(lane.size).toBe(1);
    await lane.idle("k");
    expect(done).toBe(true);
    expect(lane.size).toBe(0);
    await lane.idle("never-used");
  });
});
