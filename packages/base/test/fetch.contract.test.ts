import type { Server } from "node:http";
import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { afterAll, beforeAll } from "vitest";
import { fakeFetch } from "../src/testing/fetch.ts";
import { describeFetchConformance, type FetchSubject } from "../src/testing.ts";
import { httpServer, stop } from "./support/servers.ts";

let server: Server | undefined;
let subject: ((fetch: FetchSubject["fetch"]) => FetchSubject) | undefined;
beforeAll(async () => {
  ({ server, subject } = await httpServer());
});
afterAll(async () => {
  if (server !== undefined) await stop(server);
});

describeFetchConformance(
  () => {
    if (subject === undefined) throw new Error("server not started");
    return subject(globalThis.fetch);
  },
  vitestApi,
  { label: "platform fetch, local server" },
);

describeFetchConformance(
  () => {
    const fake = fakeFetch({ onUnhandled: "network-error" });
    const origin = "http://fake.test";
    return {
      fetch: fake.fetch,
      origin,
      unreachable: "http://unreachable.test/",
      route: (method, path, handler) => fake.on(method, path, handler),
    };
  },
  vitestApi,
  { label: "fakeFetch" },
);
