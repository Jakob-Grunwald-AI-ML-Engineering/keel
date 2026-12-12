// The network seams. The platform's own fetch, WebSocket and EventSource satisfy these types, in
// browsers, React Native and Node; systemWebSocket is the system implementation of the WebSocket seam,
// and base/testing holds the contract-checked fakes.

/** The shape of the platform fetch. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** WebSocket readyState values. */
export const WS_STATE: {
  readonly connecting: 0;
  readonly open: 1;
  readonly closing: 2;
  readonly closed: 3;
} = {
  connecting: 0,
  open: 1,
  closing: 2,
  closed: 3,
};

/** What a WebSocket listener may read of a message event: data is a string for text frames. */
export interface SocketMessageEvent {
  readonly data: unknown;
}
/** What a WebSocket listener may read of a close event. */
export interface SocketCloseEvent {
  readonly code: number;
  readonly reason: string;
  readonly wasClean: boolean;
}
export interface WebSocketEvents {
  open: unknown;
  message: SocketMessageEvent;
  error: unknown;
  close: SocketCloseEvent;
}

/** The part of a WebSocket keel uses. readyState takes the WS_STATE values. */
export interface WebSocketLike {
  readonly url: string;
  readonly readyState: number;
  /** Throws an InvalidStateError while connecting, as the platform does. */
  send(data: string | ArrayBuffer | Uint8Array<ArrayBuffer>): void;
  close(code?: number, reason?: string): void;
  addEventListener<K extends keyof WebSocketEvents>(
    type: K,
    listener: (event: WebSocketEvents[K]) => void,
  ): void;
  removeEventListener<K extends keyof WebSocketEvents>(
    type: K,
    listener: (event: WebSocketEvents[K]) => void,
  ): void;
}
export type WebSocketFactory = (
  url: string,
  protocols?: string | readonly string[],
) => WebSocketLike;

/** What an EventSource listener may read of a message or named event. */
export interface SourceMessageEvent {
  readonly data: string;
  readonly lastEventId: string;
}

/** The part of an EventSource keel uses. readyState is 0 connecting, 1 open, 2 closed. */
export interface EventSourceLike {
  readonly url: string;
  readonly readyState: number;
  close(): void;
  /** "open" and "error" carry nothing keel reads; every other type is a message or named event. */
  addEventListener(type: string, listener: (event: SourceMessageEvent) => void): void;
  removeEventListener(type: string, listener: (event: SourceMessageEvent) => void): void;
}
export type EventSourceFactory = (
  url: string,
  init?: { readonly withCredentials?: boolean },
) => EventSourceLike;
