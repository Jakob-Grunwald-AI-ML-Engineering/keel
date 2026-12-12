import type { Server } from "node:http";
import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { afterAll, beforeAll } from "vitest";
import { systemWebSocket } from "../src/index.ts";
import { webSocketHub } from "../src/testing/web-socket.ts";
import { describeWebSocketConformance, type WebSocketPeer } from "../src/testing.ts";
import { type Queue, refusedPort, stop, webSocketServer } from "./support/servers.ts";

let server: Server | undefined;
let url = "";
let peers: Queue<WebSocketPeer> | undefined;
let refusedUrl = "";
beforeAll(async () => {
  ({ server, url, peers } = await webSocketServer());
  refusedUrl = `ws://127.0.0.1:${await refusedPort()}/`;
});
afterAll(async () => {
  if (server !== undefined) await stop(server);
});

describeWebSocketConformance(
  () => {
    if (peers === undefined) throw new Error("server not started");
    peers.clear();
    const queue = peers;
    return { connect: systemWebSocket, url, refusedUrl, next: () => queue.next() };
  },
  vitestApi,
  { label: "systemWebSocket, local server" },
);

describeWebSocketConformance(
  () => {
    const hub = webSocketHub();
    const refused = "ws://refused.test/";
    return {
      connect: (u, protocols) => {
        const socket = hub.connect(u, protocols);
        if (u === refused) void socket.fail();
        return socket;
      },
      url: "ws://server.test/",
      refusedUrl: refused,
      async next() {
        const socket = await hub.next();
        let read = 0;
        return {
          open: () => socket.open(),
          received: async () => {
            const data = socket.sent[read++];
            if (typeof data !== "string") throw new Error("expected a text message");
            return data;
          },
          send: (text) => socket.message(text),
          close: (code, reason) => socket.serverClose(code, reason),
        };
      },
    };
  },
  vitestApi,
  { label: "webSocketHub" },
);
