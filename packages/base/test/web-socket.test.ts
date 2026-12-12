import { describe, expect, it } from "vitest";
import { Listeners } from "../src/listeners.ts";
import { type SocketCloseEvent, type WebSocketLike, WS_STATE } from "../src/seams.ts";
import { closingAfterError } from "../src/web-socket.ts";

/** A native socket the test drives by hand; it never closes on its own. */
function nativeSocket(): WebSocketLike & {
  state: number;
  fire(type: "error" | "close", event?: unknown): void;
} {
  const listeners = new Listeners();
  return {
    url: "ws://native.test/",
    state: WS_STATE.connecting,
    get readyState() {
      return this.state;
    },
    send() {},
    close() {},
    addEventListener: (type, listener) => listeners.add(type, listener),
    removeEventListener: (type, listener) => listeners.remove(type, listener),
    fire: (type, event = { type }) => listeners.emit(type, event),
  };
}

const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const closeOf = (e: SocketCloseEvent): unknown => [e.code, e.reason, e.wasClean];

describe("systemWebSocket's closing after an error", () => {
  it("closes with 1006 after an error that the native socket never follows with close", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    const seen: unknown[] = [];
    ws.addEventListener("error", () => seen.push("error"));
    ws.addEventListener("close", (e) => seen.push(closeOf(e)));
    native.fire("error");
    await macrotask();
    expect(seen).toStrictEqual(["error", [1006, "", false]]);
    expect(ws.readyState).toBe(WS_STATE.closed);
  });

  it("reports CLOSED and discards send and close from the error on, while the native socket still connects", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    native.send = () => {
      throw new DOMException("still connecting", "InvalidStateError");
    };
    native.close = () => {
      throw new DOMException("still connecting", "InvalidStateError");
    };
    const inError: unknown[] = [];
    ws.addEventListener("error", () => {
      inError.push(ws.readyState);
      ws.send("x");
      ws.close();
      inError.push("no throw");
    });
    native.fire("error");
    expect(inError).toStrictEqual([WS_STATE.closed, "no throw"]);
    expect(ws.readyState).toBe(WS_STATE.closed);
    expect(native.readyState).toBe(WS_STATE.connecting);
    await macrotask();
    expect(ws.readyState).toBe(WS_STATE.closed);
  });

  it("forwards a late native close at most once, and nothing after the close", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    const seen: unknown[] = [];
    ws.addEventListener("error", () => seen.push("error"));
    ws.addEventListener("close", (e) => seen.push(closeOf(e)));
    native.fire("error");
    await macrotask();
    native.fire("error");
    native.fire("close", { code: 1006, reason: "late", wasClean: false });
    expect(seen).toStrictEqual(["error", [1006, "", false]]);
  });

  it("passes a native close that follows the error straight through, once", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    const seen: unknown[] = [];
    ws.addEventListener("close", (e) => seen.push(closeOf(e)));
    native.state = WS_STATE.closed;
    native.fire("error");
    native.fire("close", { code: 1006, reason: "native", wasClean: false });
    await macrotask();
    expect(seen).toStrictEqual([[1006, "native", false]]);
  });

  it("delivers the close to listeners added before and after the error", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    const seen: string[] = [];
    ws.addEventListener("close", () => seen.push("before"));
    ws.addEventListener("error", () => {
      ws.addEventListener("close", () => seen.push("in the error listener"));
    });
    native.fire("error");
    ws.addEventListener("close", () => seen.push("after"));
    await macrotask();
    expect(seen).toStrictEqual(["before", "in the error listener", "after"]);
  });

  it("discards send and close once closed, as the platform does", async () => {
    const native = nativeSocket();
    const ws = closingAfterError(native);
    native.send = () => {
      throw new DOMException("still connecting", "InvalidStateError");
    };
    native.fire("error");
    await macrotask();
    expect(() => ws.send("x")).not.toThrow();
    expect(() => ws.close()).not.toThrow();
  });
});
