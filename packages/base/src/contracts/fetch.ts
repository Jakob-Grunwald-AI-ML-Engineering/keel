import { type Contract, defineContract } from "@keel-kit/contract-kit";
import type { FetchLike } from "../seams.ts";

/** A fetch under test and the server behind it. */
export interface FetchSubject {
  readonly fetch: FetchLike;
  /** Where routes are served, for example `http://127.0.0.1:41234`. */
  readonly origin: string;
  /** Serves method and path under origin with handler. */
  route(
    method: string,
    path: string,
    handler: (request: Request) => Response | Promise<Response>,
  ): void;
  /** A URL nothing answers: the connection is refused. */
  readonly unreachable: string;
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return undefined;
}

function nameOf(e: unknown): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, "name") : undefined;
}

export const fetchContract: Contract<FetchSubject> = defineContract<FetchSubject>("fetch", [
  {
    name: "answers with the routed status, headers and body",
    async run(s, ctx) {
      s.route(
        "GET",
        "/hello",
        () => new Response("hi", { status: 201, headers: { "x-keel": "1" } }),
      );
      const res = await s.fetch(`${s.origin}/hello`);
      ctx.equal(res.status, 201, "status");
      ctx.equal(res.ok, true, "ok");
      ctx.equal(res.headers.get("x-keel"), "1", "header");
      ctx.equal(await res.text(), "hi", "body");
    },
  },
  {
    name: "passes method, headers and body to the server",
    async run(s, ctx) {
      s.route("POST", "/echo", async (req) =>
        Response.json({
          method: req.method,
          header: req.headers.get("x-keel"),
          body: await req.json(),
        }),
      );
      const res = await s.fetch(new URL("/echo", s.origin), {
        method: "POST",
        headers: { "x-keel": "2", "content-type": "application/json" },
        body: JSON.stringify({ a: 1 }),
      });
      ctx.equal(await res.json(), { method: "POST", header: "2", body: { a: 1 } }, "echo");
    },
  },
  {
    name: "an error status resolves; it never rejects",
    async run(s, ctx) {
      s.route("GET", "/down", () => new Response("no", { status: 503 }));
      const res = await s.fetch(`${s.origin}/down`);
      ctx.equal([res.status, res.ok], [503, false], "status");
    },
  },
  {
    name: "an already aborted signal rejects with an AbortError",
    async run(s, ctx) {
      let reached = false;
      s.route("GET", "/never", () => {
        reached = true;
        return new Response("late");
      });
      const controller = new AbortController();
      controller.abort();
      const e = await rejection(s.fetch(`${s.origin}/never`, { signal: controller.signal }));
      ctx.equal(nameOf(e), "AbortError", "error name");
      ctx.equal(reached, false, "the handler never ran");
    },
  },
  {
    name: "aborting a request in flight rejects with an AbortError",
    async run(s, ctx) {
      const held = Promise.withResolvers<void>();
      ctx.onCleanup(() => held.resolve());
      const arrival = Promise.withResolvers<void>();
      s.route("GET", "/slow", async () => {
        arrival.resolve();
        await held.promise;
        return new Response("late");
      });
      const controller = new AbortController();
      const pending = rejection(s.fetch(`${s.origin}/slow`, { signal: controller.signal }));
      await arrival.promise;
      controller.abort();
      ctx.equal(nameOf(await pending), "AbortError", "error name");
    },
  },
  {
    name: "an unreachable host rejects with a TypeError",
    async run(s, ctx) {
      const e = await rejection(s.fetch(s.unreachable));
      ctx.equal(e instanceof TypeError, true, "a TypeError");
    },
  },
  {
    name: "the response url is the request URL without its fragment",
    async run(s, ctx) {
      s.route("GET", "/where", () => new Response("here"));
      const res = await s.fetch(`${s.origin}/where?q=1#part`);
      const expected = new URL("/where?q=1", s.origin).href;
      ctx.equal(res.url, expected, "url");
      ctx.equal(res.clone().url, expected, "url of a clone");
    },
  },
  {
    name: "aborting after the response arrived errors its body with an AbortError",
    async run(s, ctx) {
      const held = Promise.withResolvers<void>();
      ctx.onCleanup(() => held.resolve());
      s.route(
        "GET",
        "/stream",
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("first"));
              },
              async pull(controller) {
                await held.promise;
                controller.close();
              },
            }),
          ),
      );
      const controller = new AbortController();
      const res = await s.fetch(`${s.origin}/stream`, { signal: controller.signal });
      const body = res.body;
      if (body === null) throw new Error("the response has no body");
      const reader = body.getReader();
      const first = await reader.read();
      ctx.equal(new TextDecoder().decode(first.value), "first", "first chunk");
      controller.abort();
      ctx.equal(nameOf(await rejection(reader.read())), "AbortError", "error name");
    },
  },
]);
