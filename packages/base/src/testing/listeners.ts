// Shared by the socket fakes: asynchronous delivery, as the platform delivers events, and arrivals.

/** Runs step after the current synchronous code, like a platform event; resolves once it has run. */
export function later(step: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    queueMicrotask(() => {
      try {
        step();
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  });
}

/** Hands out created instances in order, waiting for the next one when none is left. */
export class Arrivals<T> {
  readonly all: T[] = [];
  #taken = 0;
  readonly #waiting: ((item: T) => void)[] = [];

  push(item: T): void {
    this.all.push(item);
    const waiter = this.#waiting.shift();
    if (waiter !== undefined) {
      this.#taken += 1;
      waiter(item);
    }
  }

  next(): Promise<T> {
    const item = this.all[this.#taken];
    if (item !== undefined) {
      this.#taken += 1;
      return Promise.resolve(item);
    }
    return new Promise((resolve) => this.#waiting.push(resolve));
  }
}
