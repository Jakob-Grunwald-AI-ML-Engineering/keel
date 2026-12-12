// Listener sets that deliver as the platform does: shared by systemWebSocket and the socket fakes.

export class Listeners {
  readonly #byType = new Map<string, Set<(event: never) => void>>();

  add(type: string, listener: (event: never) => void): void {
    let set = this.#byType.get(type);
    if (set === undefined) {
      set = new Set();
      this.#byType.set(type, set);
    }
    set.add(listener);
  }

  remove(type: string, listener: (event: never) => void): void {
    this.#byType.get(type)?.delete(listener);
  }

  /** Calls every listener of type; one that throws is reported as uncaught and the others still run. */
  emit(type: string, event: unknown): void {
    for (const listener of Array.from(this.#byType.get(type) ?? [])) {
      try {
        Reflect.apply(listener, undefined, [event]);
      } catch (e) {
        queueMicrotask(() => {
          throw e;
        });
      }
    }
  }
}
