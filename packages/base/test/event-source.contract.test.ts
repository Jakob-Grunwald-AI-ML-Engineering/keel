import type { Server } from "node:http";
import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { afterAll, beforeAll } from "vitest";
import type { EventSourceFactory } from "../src/index.ts";
import { eventSourceHub } from "../src/testing/event-source.ts";
import { describeEventSourceConformance, type EventSourcePeer } from "../src/testing.ts";
import { eventStreamServer, type Queue, stop } from "./support/servers.ts";

// Node ships EventSource only behind --experimental-eventsource, which the root Vitest config passes to
// the contract project. A runtime without it fails here rather than skipping the real run.
if (typeof EventSource !== "function") {
  throw new Error(
    "the contract project needs the platform EventSource (--experimental-eventsource)",
  );
}
const platform: EventSourceFactory = (u, init) => new EventSource(u, init);

let server: Server | undefined;
let url = "";
let peers: Queue<EventSourcePeer> | undefined;
beforeAll(async () => {
  ({ server, url, peers } = await eventStreamServer());
});
afterAll(async () => {
  if (server !== undefined) await stop(server);
});

describeEventSourceConformance(
  () => {
    if (peers === undefined) throw new Error("server not started");
    peers.clear();
    const queue = peers;
    return { connect: platform, url, next: () => queue.next() };
  },
  vitestApi,
  { label: "platform EventSource, local server" },
);

describeEventSourceConformance(
  () => {
    const hub = eventSourceHub();
    return {
      connect: hub.connect,
      url: "http://server.test/events",
      async next() {
        const source = await hub.next();
        return {
          open: () => source.open(),
          send: ({ type, data, id }) => source.emit(type ?? "message", data, id),
          drop: () => source.fail(),
        };
      },
    };
  },
  vitestApi,
  { label: "eventSourceHub" },
);
