// The fake WebSocket: the client end behaves like the platform's, the test plays the server.
import { InvariantError, invariant } from "@keel-kit/result";
import { Listeners } from "../listeners.ts";
import {
  type SocketCloseEvent,
  type WebSocketEvents,
  type WebSocketLike,
  WS_STATE,
} from "../seams.ts";
import { Arrivals, later } from "./listeners.ts";

export type SocketData = string | ArrayBuffer | Uint8Array<ArrayBuffer>;

/**
 * One fake socket. The server-side methods deliver their events asynchronously, as the platform does,
 * and resolve once the listeners have run.
 */
export interface FakeWebSocket extends WebSocketLike {
  readonly protocols: readonly string[];
  /** What the client sent while open, in order. */
  readonly sent: readonly SocketData[];
  /** The server accepts: readyState 1, then "open". Only from connecting. */
  open(): Promise<void>;
  /** The server sends a message. Dropped once the socket is closing or closed. */
  message(data: SocketData): Promise<void>;
  /** The server closes cleanly: readyState 3, then "close" with code (default 1005) and reason. */
  serverClose(code?: number, reason?: string): Promise<void>;
  /** The connection fails or drops: readyState 3, then "error" and "close" with code 1006. */
  fail(): Promise<void>;
}

export interface WebSocketHub {
  /** Pass this where a WebSocketFactory is injected. */
  readonly connect: (url: string, protocols?: string | readonly string[]) => FakeWebSocket;
  /** Every socket created, in order. */
  readonly sockets: readonly FakeWebSocket[];
  readonly last: FakeWebSocket | undefined;
  /** The next socket not yet handed out, waiting for one to be created. */
  next(): Promise<FakeWebSocket>;
}

function checkCloseCode(code: number | undefined): void {
  if (
    code === undefined ||
    code === 1000 ||
    (Number.isInteger(code) && code >= 3000 && code <= 4999)
  )
    return;
  throw new DOMException(
    `close code ${code} is neither 1000 nor in 3000-4999`,
    "InvalidAccessError",
  );
}

function createSocket(url: string, protocols: readonly string[]): FakeWebSocket {
  const listeners = new Listeners();
  const sent: SocketData[] = [];
  let state: number = WS_STATE.connecting;
  const closed = (event: SocketCloseEvent, error: boolean): void => {
    state = WS_STATE.closed;
    if (error) listeners.emit("error", { type: "error" });
    listeners.emit("close", { type: "close", ...event });
  };
  return {
    url: new URL(url).href,
    protocols,
    get readyState() {
      return state;
    },
    get sent() {
      return [...sent];
    },
    send(data) {
      if (state === WS_STATE.connecting) {
        throw new DOMException("the socket is still connecting", "InvalidStateError");
      }
      // The platform discards data sent while closing or closed, without an error.
      if (state === WS_STATE.open) sent.push(data);
    },
    close(code, reason) {
      checkCloseCode(code);
      if (state === WS_STATE.closing || state === WS_STATE.closed) return;
      const failing = state === WS_STATE.connecting;
      state = WS_STATE.closing;
      void later(() => {
        if (state !== WS_STATE.closing) return;
        if (failing) closed({ code: 1006, reason: "", wasClean: false }, true);
        else closed({ code: code ?? 1005, reason: reason ?? "", wasClean: true }, false);
      });
    },
    addEventListener<K extends keyof WebSocketEvents>(
      type: K,
      listener: (event: WebSocketEvents[K]) => void,
    ) {
      listeners.add(type, listener);
    },
    removeEventListener<K extends keyof WebSocketEvents>(
      type: K,
      listener: (event: WebSocketEvents[K]) => void,
    ) {
      listeners.remove(type, listener);
    },
    open() {
      invariant(state === WS_STATE.connecting, "fake socket: open() needs a connecting socket");
      return later(() => {
        if (state !== WS_STATE.connecting) return;
        state = WS_STATE.open;
        listeners.emit("open", { type: "open" });
      });
    },
    message(data) {
      if (state === WS_STATE.connecting) {
        throw new InvariantError("fake socket: message() before open()");
      }
      return later(() => {
        if (state === WS_STATE.open) listeners.emit("message", { type: "message", data });
      });
    },
    serverClose(code, reason) {
      return later(() => {
        if (state === WS_STATE.closed) return;
        closed({ code: code ?? 1005, reason: reason ?? "", wasClean: true }, false);
      });
    },
    fail() {
      return later(() => {
        if (state === WS_STATE.closed) return;
        closed({ code: 1006, reason: "", wasClean: false }, true);
      });
    },
  };
}

/** A hub of fake sockets. All state is per hub, never static, so tests never leak into each other. */
export function webSocketHub(): WebSocketHub {
  const arrivals = new Arrivals<FakeWebSocket>();
  return {
    connect: (url, protocols) => {
      const list =
        protocols === undefined ? [] : typeof protocols === "string" ? [protocols] : [...protocols];
      const socket = createSocket(url, list);
      arrivals.push(socket);
      return socket;
    },
    get sockets() {
      return [...arrivals.all];
    },
    get last() {
      return arrivals.all.at(-1);
    },
    next: () => arrivals.next(),
  };
}
