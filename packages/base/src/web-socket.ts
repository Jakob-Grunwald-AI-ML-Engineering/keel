// The system implementation of the web-socket seam: the platform WebSocket, with the end of a failed
// connection made the same on every supported runtime.
import { Listeners } from "./listeners.ts";
import {
  type SocketCloseEvent,
  type WebSocketEvents,
  type WebSocketFactory,
  type WebSocketLike,
  WS_STATE,
} from "./seams.ts";

const FORWARDED = ["open", "message", "error", "close"] as const;

/**
 * Wraps a platform socket so that a connection that fails always ends as the platform standard has it:
 * readyState CLOSED from the error on, one error, then one close with code 1006 and wasClean false, then
 * nothing; send and close after the error are discarded. Node 22 fires error for a refused connection
 * while still CONNECTING and never closes it; there the close is dispatched one macrotask after the
 * error. A runtime that closes on its own is passed through unchanged, and a late native close is
 * dropped.
 */
export function closingAfterError(native: WebSocketLike): WebSocketLike {
  const listeners = new Listeners();
  let errored = false;
  let closed = false;
  const finish = (event: unknown): void => {
    if (closed) return;
    closed = true;
    listeners.emit("close", event);
  };
  for (const type of FORWARDED) {
    native.addEventListener(type, (event: unknown) => {
      if (closed) return;
      if (type === "close") {
        finish(event);
        return;
      }
      if (type === "error") {
        if (errored) return;
        errored = true;
        listeners.emit("error", event);
        setTimeout(() => {
          const synthetic: SocketCloseEvent & { readonly type: "close" } = {
            type: "close",
            code: 1006,
            reason: "",
            wasClean: false,
          };
          finish(synthetic);
        }, 0);
        return;
      }
      listeners.emit(type, event);
    });
  }
  return {
    get url() {
      return native.url;
    },
    get readyState() {
      return closed || errored ? WS_STATE.closed : native.readyState;
    },
    send(data) {
      // The platform discards data sent once closed, without an error.
      if (closed || errored) return;
      native.send(data);
    },
    close(code, reason) {
      if (closed || errored) return;
      native.close(code, reason);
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
  };
}

/**
 * The platform WebSocket as a WebSocketFactory. On every supported runtime a connection that fails
 * before it opens (refused, unresolvable, rejected handshake) reports error with readyState CLOSED, then
 * close with 1006 and wasClean false, and closes at most once. A connection dropped after it opened may
 * close without a preceding error on Node 22.
 */
export const systemWebSocket: WebSocketFactory = (url, protocols) =>
  closingAfterError(
    new WebSocket(url, typeof protocols === "string" ? protocols : protocols?.slice()),
  );
