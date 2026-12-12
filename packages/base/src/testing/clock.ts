// The fake Clock: time moves only when the test moves it.
import { invariant } from "@keel-kit/result";
import { type Cancel, type Clock, delayOf } from "../clock.ts";

export interface FakeClock extends Clock {
  /**
   * Moves time forward by ms, firing every timer that falls due on the way, in due order (ties in
   * scheduling order), with now() reading each timer's due time while it runs. After each timer, and at
   * the end, pending promise callbacks run to completion. A timer that throws rejects advance. Calls that
   * overlap run one after the other, so two advance(100) move time by 200. Infinity is a bug.
   */
  advance(ms: number): Promise<void>;
  /**
   * Sets now() without firing anything. Timers the jump made overdue fire once on the next advance, with
   * now() reading the jumped time; a running every() then keeps its cadence from there.
   */
  set(ms: number): void;
  /** The number of scheduled timers that have not fired or been cancelled. */
  pending(): number;
}

interface Timer {
  readonly due: number;
  readonly order: number;
  readonly fn: () => void;
}

let channel:
  | { readonly receive: MessagePort; readonly send: MessagePort; readonly waiting: (() => void)[] }
  | undefined;

/** Calls Node's ref or unref on a port when it has them; other platforms never hold a process open. */
function hold(port: MessagePort, on: boolean): void {
  const toggle: unknown = Reflect.get(port, on ? "ref" : "unref");
  if (typeof toggle === "function") Reflect.apply(toggle, port, []);
}

/**
 * Lets every queued promise callback run: the platform runs all of them before its next macrotask. The
 * yield is a message to the clock's own MessageChannel, not a timer, so it costs microseconds instead of
 * the millisecond a platform timer is clamped to. One channel serves every fake clock; its port holds a
 * Node process open only while a drain waits. Where MessageChannel is missing, setImmediate, then a
 * zero timer, yields instead.
 */
function drain(): Promise<void> {
  return new Promise((resolve) => {
    if (channel === undefined && typeof MessageChannel === "function") {
      const { port1, port2 } = new MessageChannel();
      const waiting: (() => void)[] = [];
      port1.addEventListener("message", () => {
        const next = waiting.shift();
        if (waiting.length === 0) hold(port1, false);
        next?.();
      });
      port1.start();
      hold(port1, false);
      channel = { receive: port1, send: port2, waiting };
    }
    if (channel !== undefined) {
      channel.waiting.push(resolve);
      hold(channel.receive, true);
      // A MessagePort takes a transfer list where a window takes a target origin.
      channel.send.postMessage(null, []);
      return;
    }
    const immediate: unknown = Reflect.get(globalThis, "setImmediate");
    if (typeof immediate === "function") Reflect.apply(immediate, globalThis, [resolve]);
    else setTimeout(resolve, 0);
  });
}

/** A fake clock starting at `now` (default 0). Each call returns an independent clock. */
export function fakeClock(o?: { readonly now?: number }): FakeClock {
  let now = o?.now ?? 0;
  let order = 0;
  const timers = new Set<Timer>();
  let queue: Promise<void> = Promise.resolve();
  const nextDue = (until: number): Timer | undefined => {
    let best: Timer | undefined;
    for (const t of timers) {
      if (t.due > until) continue;
      if (best === undefined || t.due < best.due || (t.due === best.due && t.order < best.order))
        best = t;
    }
    return best;
  };
  return {
    now: () => now,
    setTimeout(fn, ms): Cancel {
      const delay = delayOf(ms);
      if (delay === Number.POSITIVE_INFINITY) return () => {};
      const timer: Timer = { due: now + delay, order: order++, fn };
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    advance(ms) {
      invariant(delayOf(ms) !== Number.POSITIVE_INFINITY, "advance needs a finite ms");
      // Chained, so an overlapping call starts from the time the previous one reached.
      const run = queue.then(async () => {
        const target = now + delayOf(ms);
        await drain();
        for (let t = nextDue(target); t !== undefined; t = nextDue(target)) {
          timers.delete(t);
          now = Math.max(now, t.due);
          t.fn();
          await drain();
        }
        now = Math.max(now, target);
        await drain();
      });
      queue = run.catch(() => {});
      return run;
    },
    set(ms) {
      now = ms;
    },
    pending: () => timers.size,
  };
}
