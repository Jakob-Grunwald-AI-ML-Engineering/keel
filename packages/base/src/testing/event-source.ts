// The fake EventSource: the client end behaves like the platform's, the test plays the server.
import { InvariantError, invariant } from "@keel-kit/result";
import type { Json } from "../index.ts";
import { Listeners } from "../listeners.ts";
import type { EventSourceLike, SourceMessageEvent } from "../seams.ts";
import { Arrivals, later } from "./listeners.ts";

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

/**
 * One fake source. The server-side methods deliver their events asynchronously, as the platform does,
 * and resolve once the listeners have run.
 */
export interface FakeEventSource extends EventSourceLike {
  readonly withCredentials: boolean;
  /** The stream starts: readyState 1, then "open". From connecting only. */
  open(): Promise<void>;
  /**
   * The server sends an event of type ("message" for unnamed ones). A string is sent as is, anything else
   * as JSON. id, when given, becomes the lastEventId of this and later events. Dropped unless open.
   */
  emit(type: string, data: string | Json, id?: string): Promise<void>;
  /**
   * The stream breaks, then "error". By default the source reconnects (readyState 0); fatal is the answer
   * that ends it for good (readyState 2), such as a non-200 status.
   */
  fail(fatal?: boolean): Promise<void>;
}

export interface EventSourceHub {
  /** Pass this where an EventSourceFactory is injected. */
  readonly connect: (url: string, init?: { readonly withCredentials?: boolean }) => FakeEventSource;
  /** Every source created, in order. */
  readonly sources: readonly FakeEventSource[];
  readonly last: FakeEventSource | undefined;
  /** The next source not yet handed out, waiting for one to be created. */
  next(): Promise<FakeEventSource>;
}

function createSource(url: string, withCredentials: boolean): FakeEventSource {
  const listeners = new Listeners();
  let state = CONNECTING;
  let lastEventId = "";
  return {
    url: new URL(url).href,
    withCredentials,
    get readyState() {
      return state;
    },
    close() {
      state = CLOSED;
    },
    addEventListener(type, listener) {
      listeners.add(type, listener);
    },
    removeEventListener(type, listener) {
      listeners.remove(type, listener);
    },
    open() {
      invariant(state === CONNECTING, "fake event source: open() needs a connecting source");
      return later(() => {
        if (state !== CONNECTING) return;
        state = OPEN;
        listeners.emit("open", { type: "open" });
      });
    },
    emit(type, data, id) {
      if (state === CONNECTING) throw new InvariantError("fake event source: emit() before open()");
      const text = typeof data === "string" ? data : JSON.stringify(data);
      return later(() => {
        if (state !== OPEN) return;
        if (id !== undefined) lastEventId = id;
        const event: SourceMessageEvent & { readonly type: string } = {
          type,
          data: text,
          lastEventId,
        };
        listeners.emit(type, event);
      });
    },
    fail(fatal = false) {
      return later(() => {
        if (state === CLOSED) return;
        state = fatal ? CLOSED : CONNECTING;
        listeners.emit("error", { type: "error" });
      });
    },
  };
}

/** A hub of fake sources; with autoOpen each opens right after it is created. State is per hub. */
export function eventSourceHub(o?: { readonly autoOpen?: boolean }): EventSourceHub {
  const arrivals = new Arrivals<FakeEventSource>();
  return {
    connect: (url, init) => {
      const source = createSource(url, init?.withCredentials === true);
      arrivals.push(source);
      if (o?.autoOpen === true) void source.open();
      return source;
    },
    get sources() {
      return [...arrivals.all];
    },
    get last() {
      return arrivals.all.at(-1);
    },
    next: () => arrivals.next(),
  };
}
