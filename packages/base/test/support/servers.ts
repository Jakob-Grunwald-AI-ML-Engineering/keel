// Local servers behind the real fetch, WebSocket and EventSource in the contract tests. Minimal on
// purpose: HTTP/1.1 from node:http, and just enough of RFC 6455 for unfragmented text frames.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { buffer as readAll } from "node:stream/consumers";
import type { EventSourcePeer, FetchSubject, WebSocketPeer } from "../../src/testing.ts";

/** Hands out items in arrival order, waiting for the next one when none is left. */
export class Queue<T> {
  readonly #items: T[] = [];
  readonly #waiting: ((item: T) => void)[] = [];
  push(item: T): void {
    const waiter = this.#waiting.shift();
    if (waiter === undefined) this.#items.push(item);
    else waiter(item);
  }
  next(): Promise<T> {
    const item = this.#items.shift();
    return item === undefined
      ? new Promise((resolve) => this.#waiting.push(resolve))
      : Promise.resolve(item);
  }
  clear(): void {
    this.#items.length = 0;
    this.#waiting.length = 0;
  }
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("not listening on a port");
  return address.port;
}

export async function stop(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

/** A port that was just free: connecting to it is refused. */
export async function refusedPort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await stop(server);
  return port;
}

type Handler = (request: Request) => Response | Promise<Response>;

/** An HTTP server whose routes the fetch contract sets per case. */
export async function httpServer(): Promise<{
  server: Server;
  subject: (fetch: FetchSubject["fetch"]) => FetchSubject;
}> {
  const routes = new Map<string, Handler>();
  const server = createServer((req, res) => {
    void answer(routes, origin, req, res);
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  const unreachable = `http://127.0.0.1:${await refusedPort()}/`;
  return {
    server,
    subject: (fetch) => {
      routes.clear();
      return {
        fetch,
        origin,
        unreachable,
        route: (method, path, handler) => routes.set(`${method} ${path}`, handler),
      };
    },
  };
}

async function answer(
  routes: ReadonlyMap<string, Handler>,
  origin: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const data = await readAll(req);
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", origin);
  const handler = routes.get(`${method} ${url.pathname}`);
  if (handler === undefined) {
    res.writeHead(404).end();
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value);
  }
  const body = method === "GET" || method === "HEAD" ? undefined : data;
  const response = await handler(
    new Request(url, { method, headers, ...(body === undefined ? {} : { body }) }),
  );
  if (res.destroyed) return;
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body === null) {
    res.end();
    return;
  }
  // Streamed chunk by chunk, so a body that stays open reaches the client as far as it has been written.
  const reader = response.body.getReader();
  res.on("close", () => {
    reader.cancel().catch(() => {});
  });
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done || res.destroyed) break;
    res.write(value);
  }
  res.end();
}

// ---- WebSocket ------------------------------------------------------------------------------

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function frame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let head: Buffer;
  if (len < 126) {
    head = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65_536) {
    head = Buffer.alloc(4);
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  head[0] = 0x80 | opcode;
  return Buffer.concat([head, payload]);
}

function closePayload(code: number, reason: string): Buffer {
  const out = Buffer.alloc(2);
  out.writeUInt16BE(code, 0);
  return Buffer.concat([out, Buffer.from(reason)]);
}

/** One accepted socket: parses client frames, echoes a client close, answers pings. */
function wsPeer(socket: Socket): WebSocketPeer {
  const received = new Queue<string>();
  let buffer = Buffer.alloc(0);
  let closing = false;
  socket.on("error", () => {});
  socket.on("data", (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      if (buffer.length < 2) return;
      const opcode = (buffer[0] ?? 0) & 0x0f;
      let len = (buffer[1] ?? 0) & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        at = 10;
      }
      if (buffer.length < at + 4 + len) return;
      const mask = buffer.subarray(at, at + 4);
      const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
      buffer = buffer.subarray(at + 4 + len);
      if (opcode === 0x1) received.push(payload.toString("utf8"));
      else if (opcode === 0x9) socket.write(frame(0xa, payload));
      else if (opcode === 0x8) {
        if (!closing) socket.write(frame(0x8, payload));
        closing = true;
        socket.end();
      }
    }
  });
  return {
    open: async () => {},
    received: () => received.next(),
    send: async (text) => {
      socket.write(frame(0x1, Buffer.from(text)));
    },
    close: async (code, reason) => {
      closing = true;
      socket.write(frame(0x8, closePayload(code, reason)));
    },
  };
}

/** A WebSocket server at `/`; each accepted connection becomes a peer. */
export async function webSocketServer(): Promise<{
  server: Server;
  url: string;
  peers: Queue<WebSocketPeer>;
}> {
  const peers = new Queue<WebSocketPeer>();
  const server = createServer((_req, res) => res.writeHead(426).end());
  server.on("upgrade", (req: IncomingMessage, socket: Socket) => {
    const key = req.headers["sec-websocket-key"] ?? "";
    const accept = createHash("sha1").update(`${key}${GUID}`).digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    peers.push(wsPeer(socket));
  });
  const url = `ws://127.0.0.1:${await listen(server)}/`;
  return { server, url, peers };
}

// ---- Server-sent events ---------------------------------------------------------------------

/** An event-stream server at `/events`; each connection becomes a peer that answers once opened. */
export async function eventStreamServer(): Promise<{
  server: Server;
  url: string;
  peers: Queue<EventSourcePeer>;
}> {
  const peers = new Queue<EventSourcePeer>();
  const server = createServer((_req, res) => {
    peers.push({
      open: async () => {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(": open\n\n");
      },
      send: async ({ type, data, id }) => {
        let text = "";
        if (type !== undefined) text += `event: ${type}\n`;
        if (id !== undefined) text += `id: ${id}\n`;
        res.write(`${text}data: ${data}\n\n`);
      },
      drop: async () => {
        res.end();
      },
    });
  });
  const url = `http://127.0.0.1:${await listen(server)}/events`;
  return { server, url, peers };
}
