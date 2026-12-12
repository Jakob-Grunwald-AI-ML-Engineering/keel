/** Per-key strict order: runs for one key never overlap and start in call order. Keys never wait on each other. */
export interface KeyedLane {
  /** Runs fn after every earlier run for key has settled, whatever its outcome; returns fn's own outcome. */
  run<T>(key: string, fn: () => Promise<T>): Promise<T>;
  /** Resolves once key has no queued or running work; at once for an idle key. Never rejects. */
  idle(key: string): Promise<void>;
  /** The number of keys with queued or running work. Idle keys are dropped. */
  readonly size: number;
}

/**
 * Creates a KeyedLane. The chain hangs on a settled tail, so a failure never wedges the lane and a
 * rejection reaches only its own caller.
 */
export function createKeyedLane(): KeyedLane {
  const tails = new Map<string, Promise<void>>();
  return {
    run<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const tail = tails.get(key) ?? Promise.resolve();
      const result = tail.then(fn);
      const settled = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, settled);
      // Dropped once this run is the last in its lane; the identity check keeps a later run's tail.
      void settled.then(() => {
        if (tails.get(key) === settled) tails.delete(key);
      });
      return result;
    },
    async idle(key) {
      for (let tail = tails.get(key); tail !== undefined; tail = tails.get(key)) await tail;
    },
    get size() {
      return tails.size;
    },
  };
}
