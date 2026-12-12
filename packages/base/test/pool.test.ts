import { isInvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import { type PoolUse, ResourcePool } from "../src/pool.ts";
import { fakeClock } from "../src/testing/clock.ts";

class Res {
  closed = false;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

class BrokenRes extends Res {
  override async close(): Promise<void> {
    throw new Error("close failed");
  }
}

function setup(): {
  clock: ReturnType<typeof fakeClock>;
  pool: ResourcePool<Res>;
  minted: Res[];
  use: (key: string, group?: string, more?: Partial<PoolUse<Res>>) => PoolUse<Res>;
} {
  const clock = fakeClock();
  const pool = new ResourcePool<Res>({ clock, idleMs: 1_000 });
  const minted: Res[] = [];
  const use = (key: string, group = key, more: Partial<PoolUse<Res>> = {}): PoolUse<Res> => ({
    key,
    group,
    mint: async () => {
      const r = new Res(key);
      minted.push(r);
      return r;
    },
    ...more,
  });
  return { clock, pool, minted, use };
}

const name = (r: Res): Promise<string> => Promise.resolve(r.name);

/** Everything an error carries outward: its text, its cause and its JSON form. */
function exposed(e: unknown): string {
  const cause: unknown = e instanceof Error ? e.cause : undefined;
  return [
    String(e),
    e instanceof Error ? (e.stack ?? "") : "",
    String(cause),
    JSON.stringify(e),
  ].join("\n");
}
const fail = (): Promise<never> => Promise.reject(new Error("body failed"));

/** A body that holds until released, and tells when it has started. */
function held(onStart: () => void = () => {}): {
  body: () => Promise<void>;
  started: Promise<void>;
  release: () => void;
} {
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  return {
    body: async () => {
      onStart();
      started.resolve();
      await gate.promise;
    },
    started: started.promise,
    release: () => gate.resolve(),
  };
}

describe("ResourcePool", () => {
  it("reuses the warm resource for a key and keeps other groups warm", async () => {
    const { pool, minted, use } = setup();
    await pool.use(use("a"), name);
    await pool.use(use("a"), name);
    await pool.use(use("b"), name);
    expect(minted.map((r) => r.name)).toEqual(["a", "b"]);
    expect(pool.warmKeys).toEqual(["a", "b"]);
  });

  it("closes the previous occupant of a group before minting a newcomer", async () => {
    const { pool, minted, use } = setup();
    await pool.use(use("a", "g"), name);
    await pool.use(use("b", "g"), name);
    expect(minted[0]?.closed).toBe(true);
    expect(pool.warmKeys).toEqual(["b"]);
  });

  it("serializes calls within a group", async () => {
    const { pool, use } = setup();
    const log: string[] = [];
    const h = held(() => log.push("first start"));
    const first = pool.use(use("a", "g"), async () => {
      await h.body();
      log.push("first end");
    });
    const second = pool.use(use("a", "g"), async () => {
      log.push("second");
    });
    await h.started;
    expect(log).toEqual(["first start"]);
    h.release();
    await Promise.all([first, second]);
    expect(log).toEqual(["first start", "first end", "second"]);
  });

  it("closes idle resources on closeIdle, measured from the end of the last use", async () => {
    const { clock, pool, minted, use } = setup();
    await pool.use(use("a"), async () => {
      await clock.advance(900);
    });
    await clock.advance(500);
    await pool.closeIdle();
    expect(pool.warmKeys).toEqual(["a"]);
    await clock.advance(500);
    await pool.closeIdle();
    expect(pool.warmKeys).toEqual([]);
    expect(minted[0]?.closed).toBe(true);
  });

  it("never hands out an idle or stale resource", async () => {
    const { clock, pool, minted, use } = setup();
    await pool.use(use("a"), name);
    await clock.advance(1_000);
    await pool.use(use("a"), name);
    await pool.use(use("a", "a", { isStale: () => true }), name);
    expect(minted.map((r) => r.closed)).toEqual([true, true, false]);
  });

  it("closes the resource when the body fails, unless the error is kept", async () => {
    const { pool, minted, use } = setup();
    await expect(pool.use(use("a", "a", { keepOnError: () => true }), fail)).rejects.toThrow();
    expect(minted[0]?.closed).toBe(false);
    await expect(pool.use(use("a"), fail)).rejects.toThrow("body failed");
    expect(minted[0]?.closed).toBe(true);
    expect(await pool.use(use("a"), name)).toBe("a");
  });

  it("stores nothing when the mint fails", async () => {
    const { pool, use } = setup();
    const broken = use("a", "a", {
      mint: async () => {
        throw new Error("mint failed");
      },
    });
    await expect(pool.use(broken, name)).rejects.toThrow("mint failed");
    expect(pool.warmKeys).toEqual([]);
  });

  it("exclusive closes the group's resource and holds the group", async () => {
    const { pool, minted, use } = setup();
    await pool.use(use("a", "g"), name);
    const log: string[] = [];
    const holding = pool.exclusive("g", async () => {
      log.push("exclusive");
    });
    const after = pool.use(use("b", "g"), async () => {
      log.push("use");
    });
    await Promise.all([holding, after]);
    expect(log).toEqual(["exclusive", "use"]);
    expect(minted[0]?.closed).toBe(true);
  });

  it("closeAll waits for the running call, closes everything and refuses new work", async () => {
    const { pool, minted, use } = setup();
    const key = "pool-key-7f3q";
    const h = held();
    const running = pool.use(use(key), h.body);
    await h.started;
    const closing = pool.closeAll();
    expect(minted[0]?.closed).toBe(false);
    h.release();
    await Promise.all([running, closing]);
    expect(minted[0]?.closed).toBe(true);
    const refused = await pool.use(use(key), name).catch((e: unknown) => e);
    expect(isInvariantError(refused)).toBe(true);
    expect(exposed(refused)).not.toContain(key);
    const refusedExclusive = await pool.exclusive(key, async () => {}).catch((e: unknown) => e);
    expect(isInvariantError(refusedExclusive)).toBe(true);
  });

  it("closeAll lets a call queued before it run, then closes what it used", async () => {
    const { pool, minted, use } = setup();
    const h = held();
    const running = pool.use(use("a", "g"), h.body);
    const queued = pool.use(use("b", "g"), name);
    await h.started;
    const closing = pool.closeAll();
    h.release();
    await running;
    expect(await queued).toBe("b");
    await closing;
    expect(minted.map((r) => [r.name, r.closed])).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(pool.warmKeys).toEqual([]);
  });

  it("treats one key used under two groups as a bug, and keeps the key out of the error", async () => {
    const { pool, minted, use } = setup();
    const key = "pool-key-7f3q";
    await pool.use(use(key, "A"), name);
    const refused = await pool.use(use(key, "B"), name).catch((e: unknown) => e);
    expect(isInvariantError(refused)).toBe(true);
    expect(exposed(refused)).not.toContain(key);
    // The resource stays with its own group, open and warm.
    expect(minted.map((r) => r.closed)).toEqual([false]);
    expect(await pool.use(use(key, "A"), name)).toBe(key);
    expect(minted).toHaveLength(1);
  });

  it("refuses one key under two groups even when both first uses start together", async () => {
    const clock = fakeClock();
    const pool = new ResourcePool<Res>({ clock, idleMs: 1_000 });
    const minted: Res[] = [];
    const slowUse = (group: string): PoolUse<Res> => ({
      key: "k",
      group,
      mint: async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const r = new Res(group);
        minted.push(r);
        return r;
      },
    });
    const outcomes = await Promise.allSettled([
      pool.use(slowUse("A"), name),
      pool.use(slowUse("B"), name),
    ]);
    const refused = outcomes.flatMap((o) => (o.status === "rejected" ? [o.reason] : []));
    expect(refused).toHaveLength(1);
    expect(isInvariantError(refused[0])).toBe(true);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    await pool.closeAll();
    expect(minted.map((r) => r.closed)).toEqual(minted.map(() => true));
  });

  it("lets another group take a key once its last holder has let it go", async () => {
    const { clock, pool, minted, use } = setup();
    await pool.use(use("k", "A"), name);
    await clock.advance(1_000);
    await pool.closeIdle();
    expect(await pool.use(use("k", "B"), name)).toBe("k");
    expect(minted.map((r) => r.closed)).toEqual([true, false]);
  });

  it("survives a resource whose close fails", async () => {
    const { pool, use } = setup();
    const r = use("a", "g", {
      mint: async () => new BrokenRes("x"),
    });
    await pool.use(r, name);
    await pool.use(use("b", "g"), name);
    expect(pool.warmKeys).toEqual(["b"]);
  });
});
