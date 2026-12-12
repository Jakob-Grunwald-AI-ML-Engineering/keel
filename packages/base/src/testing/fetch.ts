// The fake fetch: routes answered by handlers, behaving like the platform fetch towards the caller.
import { InvariantError, invariant } from "@keel-kit/result";
import type { FetchLike } from "../seams.ts";

/** Answers one request. It may return a streaming body, for example recorded server-sent events. */
export type FetchHandler = (request: Request) => Response | Promise<Response>;

/**
 * A path ("/v1/items", compared with the pathname), a full URL as a string or a URL (compared with href),
 * a RegExp over href, or a test. Any other string is a bug, refused by on().
 */
export type FetchMatch = string | URL | RegExp | ((url: URL) => boolean);

export interface FakeFetch {
  readonly fetch: FetchLike;
  /** Adds a route; a later route wins over an earlier one that also matches. method "*" matches any. */
  on(method: string, match: FetchMatch, handler: FetchHandler): void;
  /** Every request seen, in order, routed or not. */
  readonly requests: readonly Request[];
}

export interface FakeFetchOptions {
  /**
   * A request no route matches: "throw" (default) rejects with an InvariantError, because the test did
   * not expect it; "network-error" rejects with a TypeError, as the platform does for an unreachable host.
   */
  readonly onUnhandled?: "throw" | "network-error";
}

interface Route {
  readonly method: string;
  readonly matches: (url: URL) => boolean;
  readonly handler: FetchHandler;
}

/** The route's matcher, built once when the route is added. */
function matcherOf(match: FetchMatch): (url: URL) => boolean {
  if (typeof match === "function") return match;
  if (match instanceof RegExp) return (url) => match.test(url.href);
  if (match instanceof URL) {
    const href = match.href;
    return (url) => url.href === href;
  }
  if (match.startsWith("/")) return (url) => url.pathname === match;
  invariant(
    URL.canParse(match),
    "fakeFetch: a string match is a path starting with / or a full URL",
  );
  const href = new URL(match).href;
  return (url) => url.href === href;
}

/** The platform's response URL: the request URL without its fragment. */
function responseUrl(request: Request): string {
  const url = new URL(request.url);
  url.hash = "";
  return url.href;
}

/**
 * The handler's response as the platform hands it out: `url` is the request URL, and an abort after
 * the response arrived errors its body stream.
 */
function delivered(response: Response, url: string, signal: AbortSignal): Response {
  let out = response;
  const body = response.body;
  if (body !== null) {
    const reader = body.getReader();
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const onAbort = (): void => {
      streamController?.error(abortReason(signal));
      reader.cancel(abortReason(signal)).catch(() => {});
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            signal.removeEventListener("abort", onAbort);
            controller.close();
          } else controller.enqueue(value);
        } catch (e) {
          signal.removeEventListener("abort", onAbort);
          controller.error(e);
        }
      },
      cancel(reason) {
        signal.removeEventListener("abort", onAbort);
        return reader.cancel(reason);
      },
    });
    out = new Response(stream, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  return withUrl(out, url);
}

/** Gives a response the platform's `url`, which its clones carry too. */
function withUrl(response: Response, url: string): Response {
  Object.defineProperty(response, "url", { value: url, enumerable: true });
  Object.defineProperty(response, "clone", {
    value: (): Response => withUrl(Response.prototype.clone.call(response), url),
  });
  return response;
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("This operation was aborted", "AbortError");
}

/** A fake fetch with its own routes and request log; nothing is shared between calls. */
export function fakeFetch(o?: FakeFetchOptions): FakeFetch {
  const routes: Route[] = [];
  const requests: Request[] = [];
  const fetch: FetchLike = async (input, init) => {
    // Building the Request applies the platform's own rules: an absolute URL, a valid method and body.
    const request = new Request(input, init);
    requests.push(request);
    const signal = request.signal;
    if (signal.aborted) throw abortReason(signal);
    const url = new URL(request.url);
    const route = routes.findLast(
      (r) => (r.method === "*" || r.method === request.method) && r.matches(url),
    );
    if (route === undefined) {
      if (o?.onUnhandled === "network-error") throw new TypeError("fetch failed");
      throw new InvariantError(
        `fakeFetch: no route for ${request.method} ${url.origin}${url.pathname}`,
      );
    }
    return new Promise<Response>((resolve, reject) => {
      const onAbort = (): void => reject(abortReason(signal));
      signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve()
        .then(() => route.handler(request.clone()))
        .then((response) => resolve(delivered(response, responseUrl(request), signal)), reject)
        .finally(() => signal.removeEventListener("abort", onAbort));
    });
  };
  return {
    fetch,
    on(method, match, handler) {
      const matches = matcherOf(match);
      routes.push({ method: method === "*" ? "*" : method.toUpperCase(), matches, handler });
    },
    get requests() {
      return [...requests];
    },
  };
}
