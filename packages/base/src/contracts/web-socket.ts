import { type CaseContext, type Contract, defineContract } from "@keel-kit/contract-kit";
import {
  type WebSocketEvents,
  type WebSocketFactory,
  type WebSocketLike,
  WS_STATE,
} from "../seams.ts";

/** The server's end of one accepted connection. */
export interface WebSocketPeer {
  /** Completes the opening handshake. A real server has already done so: then it is a no-op. */
  open(): Promise<void>;
  /** The next text message the client sent, in order. */
  received(): Promise<string>;
  send(text: string): Promise<void>;
  close(code: number, reason: string): Promise<void>;
}

/** A WebSocket factory under test and the server behind it. */
export interface WebSocketSubject {
  readonly connect: WebSocketFactory;
  /** A URL the server accepts. */
  readonly url: string;
  /** A URL whose connection is refused. */
  readonly refusedUrl: string;
  /** The server end of the next connection to url, in order of arrival. */
  next(): Promise<WebSocketPeer>;
}

/** Resolves with the next event of type; register it before the action that causes it. */
function once<K extends keyof WebSocketEvents>(
  ws: WebSocketLike,
  type: K,
): Promise<WebSocketEvents[K]> {
  return new Promise((resolve) => {
    const listener = (event: WebSocketEvents[K]): void => {
      ws.removeEventListener(type, listener);
      resolve(event);
    };
    ws.addEventListener(type, listener);
  });
}

async function opened(
  s: WebSocketSubject,
  ctx: CaseContext,
): Promise<{
  ws: WebSocketLike;
  peer: WebSocketPeer;
}> {
  const ws = s.connect(s.url);
  ctx.onCleanup(() => ws.close());
  const open = once(ws, "open");
  const peer = await s.next();
  await peer.open();
  await open;
  return { ws, peer };
}

function closeFields(e: { code: number; reason: string; wasClean: boolean }): unknown {
  return { code: e.code, reason: e.reason, wasClean: e.wasClean };
}

export const webSocketContract: Contract<WebSocketSubject> = defineContract<WebSocketSubject>(
  "web-socket",
  [
    {
      name: "starts connecting, then opens",
      async run(s, ctx) {
        const ws = s.connect(s.url);
        ctx.onCleanup(() => ws.close());
        ctx.equal(ws.readyState, WS_STATE.connecting, "at creation");
        const open = once(ws, "open");
        const peer = await s.next();
        await peer.open();
        await open;
        ctx.equal(ws.readyState, WS_STATE.open, "after open");
      },
    },
    {
      name: "send while connecting throws an InvalidStateError",
      async run(s, ctx) {
        const ws = s.connect(s.url);
        ctx.onCleanup(() => ws.close());
        let name: unknown;
        try {
          ws.send("early");
        } catch (e) {
          name = typeof e === "object" && e !== null ? Reflect.get(e, "name") : undefined;
        }
        ctx.equal(name, "InvalidStateError", "error name");
        await s.next();
      },
    },
    {
      name: "delivers text messages both ways, in order",
      async run(s, ctx) {
        const { ws, peer } = await opened(s, ctx);
        ws.send("one");
        ws.send("two");
        ctx.equal([await peer.received(), await peer.received()], ["one", "two"], "to the server");
        const message = once(ws, "message");
        await peer.send("three");
        ctx.equal((await message).data, "three", "to the client");
      },
    },
    {
      name: "removed listeners are not called",
      async run(s, ctx) {
        const { ws, peer } = await opened(s, ctx);
        let removedCalls = 0;
        const removed = (): void => {
          removedCalls += 1;
        };
        ws.addEventListener("message", removed);
        ws.removeEventListener("message", removed);
        const message = once(ws, "message");
        await peer.send("x");
        await message;
        ctx.equal(removedCalls, 0, "calls");
      },
    },
    {
      name: "close() moves to closing at once and reports the close later",
      async run(s, ctx) {
        const { ws } = await opened(s, ctx);
        let early = false;
        const closed = once(ws, "close");
        ws.addEventListener("close", () => {
          early = true;
        });
        ws.close(1000, "bye");
        ctx.equal(ws.readyState, WS_STATE.closing, "right after close()");
        ctx.equal(early, false, "no close event inside close()");
        const event = await closed;
        ctx.equal([event.code, event.wasClean], [1000, true], "close event");
        ctx.equal(ws.readyState, WS_STATE.closed, "at the close event");
      },
    },
    {
      name: "a server close reaches the client with its code and reason",
      async run(s, ctx) {
        const { ws, peer } = await opened(s, ctx);
        const closed = once(ws, "close");
        await peer.close(4000, "done");
        ctx.equal(
          closeFields(await closed),
          { code: 4000, reason: "done", wasClean: true },
          "close event",
        );
        ctx.equal(ws.readyState, WS_STATE.closed, "after the close event");
      },
    },
    {
      name: "a refused connection reports error, then close with 1006",
      async run(s, ctx) {
        const ws = s.connect(s.refusedUrl);
        ctx.onCleanup(() => ws.close());
        const order: string[] = [];
        let stateAtError: number | undefined;
        ws.addEventListener("error", () => {
          order.push("error");
          stateAtError = ws.readyState;
        });
        const closed = once(ws, "close");
        ws.addEventListener("close", () => order.push("close"));
        const event = await closed;
        ctx.equal(order, ["error", "close"], "event order");
        ctx.equal([event.code, event.wasClean], [1006, false], "close event");
        ctx.equal(stateAtError, WS_STATE.closed, "readyState in the error listener");
        ctx.equal(ws.readyState, WS_STATE.closed, "readyState");
      },
    },
  ],
);
