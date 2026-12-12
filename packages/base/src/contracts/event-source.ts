import { type CaseContext, type Contract, defineContract } from "@keel-kit/contract-kit";
import type { EventSourceFactory, EventSourceLike, SourceMessageEvent } from "../seams.ts";

/** The server's end of one event stream. */
export interface EventSourcePeer {
  /** Starts the stream: answers 200 with `text/event-stream`. */
  open(): Promise<void>;
  /** Sends one event; type undefined sends an unnamed ("message") event. */
  send(event: {
    readonly type?: string;
    readonly data: string;
    readonly id?: string;
  }): Promise<void>;
  /** Ends the stream from the server side; the client reconnects. */
  drop(): Promise<void>;
}

/** An EventSource factory under test and the server behind it. */
export interface EventSourceSubject {
  readonly connect: EventSourceFactory;
  readonly url: string;
  /** The server end of the next connection to url, in order of arrival. */
  next(): Promise<EventSourcePeer>;
}

function once(source: EventSourceLike, type: string): Promise<SourceMessageEvent> {
  return new Promise((resolve) => {
    const listener = (event: SourceMessageEvent): void => {
      source.removeEventListener(type, listener);
      resolve(event);
    };
    source.addEventListener(type, listener);
  });
}

async function opened(
  s: EventSourceSubject,
  ctx: CaseContext,
): Promise<{ source: EventSourceLike; peer: EventSourcePeer }> {
  const source = s.connect(s.url);
  ctx.onCleanup(() => source.close());
  const open = once(source, "open");
  const peer = await s.next();
  await peer.open();
  await open;
  return { source, peer };
}

export const eventSourceContract: Contract<EventSourceSubject> = defineContract<EventSourceSubject>(
  "event-source",
  [
    {
      name: "starts connecting, then opens",
      async run(s, ctx) {
        const source = s.connect(s.url);
        ctx.onCleanup(() => source.close());
        ctx.equal(source.readyState, 0, "at creation");
        const open = once(source, "open");
        const peer = await s.next();
        await peer.open();
        await open;
        ctx.equal(source.readyState, 1, "after open");
      },
    },
    {
      name: "delivers unnamed events to message listeners, keeping the last event id",
      async run(s, ctx) {
        const { source, peer } = await opened(s, ctx);
        const first = once(source, "message");
        await peer.send({ data: "a", id: "7" });
        const a = await first;
        const second = once(source, "message");
        await peer.send({ data: "b" });
        const b = await second;
        ctx.equal(
          [
            [a.data, a.lastEventId],
            [b.data, b.lastEventId],
          ],
          [
            ["a", "7"],
            ["b", "7"],
          ],
          "events",
        );
      },
    },
    {
      name: "delivers named events only to listeners of their type",
      async run(s, ctx) {
        const { source, peer } = await opened(s, ctx);
        const messages: string[] = [];
        source.addEventListener("message", (e) => messages.push(e.data));
        const tick = once(source, "tick");
        await peer.send({ type: "tick", data: "t" });
        ctx.equal((await tick).data, "t", "named event");
        const after = once(source, "message");
        await peer.send({ data: "m" });
        await after;
        ctx.equal(messages, ["m"], "message listener");
      },
    },
    {
      name: "close() closes at once",
      async run(s, ctx) {
        const { source } = await opened(s, ctx);
        source.close();
        ctx.equal(source.readyState, 2, "right after close()");
      },
    },
    {
      name: "a dropped stream reports an error and reconnects",
      async run(s, ctx) {
        const { source, peer } = await opened(s, ctx);
        const error = once(source, "error");
        await peer.drop();
        await error;
        ctx.equal(source.readyState, 0, "at the error event");
      },
    },
  ],
);
