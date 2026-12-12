import { isInvariantError } from "@keel-kit/result";
import { describe, expect, it } from "vitest";
import { randomInt, randomToken, systemIds } from "../src/index.ts";
import { fakeClock } from "../src/testing/clock.ts";
import { eventSourceHub } from "../src/testing/event-source.ts";
import { fakeFetch } from "../src/testing/fetch.ts";
import { sequentialIds } from "../src/testing/ids.ts";
import { seededRandom } from "../src/testing/random.ts";
import { webSocketHub } from "../src/testing/web-socket.ts";

describe("random helpers", () => {
  it("randomToken is base64url of the requested bytes", () => {
    const token = randomToken(seededRandom(1));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(seededRandom(1), 3)).toHaveLength(4);
  });

  it("randomInt stays in range and covers it", () => {
    const random = seededRandom(5);
    const seen = new Set(Array.from({ length: 500 }, () => randomInt(random, 6)));
    expect([...seen].toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(randomInt(random, 1)).toBe(0);
  });

  it("systemIds are UUID v4", () => {
    expect(systemIds.next()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("fakes", () => {
  it("seededRandom repeats per seed and differs across seeds", () => {
    expect(seededRandom(9).bytes(10)).toEqual(seededRandom(9).bytes(10));
    expect(seededRandom(9).bytes(10)).not.toEqual(seededRandom(10).bytes(10));
  });

  it("sequentialIds count per instance", () => {
    const a = sequentialIds("job-");
    expect([a.next(), a.next(), sequentialIds().next()]).toEqual(["job-1", "job-2", "id-1"]);
  });

  it("fakeClock reads each timer's due time while it runs and drains promise chains", async () => {
    const clock = fakeClock({ now: 100 });
    const seen: number[] = [];
    clock.setTimeout(() => {
      void Promise.resolve()
        .then(() => Promise.resolve())
        .then(() => seen.push(clock.now()));
    }, 5);
    await clock.advance(20);
    expect(seen).toEqual([105]);
    expect(clock.now()).toBe(120);
    clock.set(0);
    expect(clock.now()).toBe(0);
  });

  it("fakeFetch rejects an unexpected request with an InvariantError and records requests", async () => {
    const fake = fakeFetch();
    fake.on("GET", "/a", () => new Response("a"));
    fake.on("GET", /\/a$/, () => new Response("later route wins"));
    expect(await (await fake.fetch("http://x.test/a")).text()).toBe("later route wins");
    const e = await fake.fetch("http://x.test/b").catch((thrown: unknown) => thrown);
    expect(isInvariantError(e)).toBe(true);
    expect(fake.requests.map((r) => r.url)).toEqual(["http://x.test/a", "http://x.test/b"]);
  });

  it("fakeFetch matches a URL by href and a full URL string the same way", async () => {
    const fake = fakeFetch();
    fake.on("GET", new URL("http://x.test/a?q=1"), () => new Response("by URL"));
    fake.on("GET", "http://x.test/b", () => new Response("by string"));
    expect(await (await fake.fetch("http://x.test/a?q=1")).text()).toBe("by URL");
    expect(await (await fake.fetch("http://x.test/b")).text()).toBe("by string");
    const other = await fake.fetch("http://x.test/a?q=2").catch((thrown: unknown) => thrown);
    expect(isInvariantError(other)).toBe(true);
  });

  it("fakeFetch refuses a string match that is neither a path nor a full URL when the route is added", () => {
    const fake = fakeFetch();
    let thrown: unknown;
    try {
      fake.on("GET", "v1/items", () => new Response(""));
    } catch (e) {
      thrown = e;
    }
    expect(isInvariantError(thrown)).toBe(true);
  });

  it("hubs keep their own sockets and sources", async () => {
    const one = webSocketHub();
    const two = webSocketHub();
    one.connect("ws://a.test/");
    expect([one.sockets.length, two.sockets.length]).toEqual([1, 0]);
    const sources = eventSourceHub({ autoOpen: true });
    const source = sources.connect("http://a.test/events");
    const got: string[] = [];
    source.addEventListener("ready", (e) => got.push(e.data));
    await Promise.resolve();
    await source.emit("ready", { n: 1 }, "1");
    expect(got).toEqual(['{"n":1}']);
    await source.fail(true);
    expect(source.readyState).toBe(2);
  });
});
