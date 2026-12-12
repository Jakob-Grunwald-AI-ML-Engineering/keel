// A pool of warm, expensive resources (a browser, a database connection, a language server). Neutral and
// timer-free: the caller calls closeIdle on its own cadence (for example with every) and closeAll on
// shutdown.
import { InvariantError, invariant } from "@keel-kit/result";
import type { Clock } from "./clock.ts";
import { createKeyedLane } from "./lane.ts";

export interface PoolResource {
  close(): Promise<void>;
}

export interface PoolUse<R> {
  /** Identifies one warm resource and belongs to one group. Kept out of every error message. */
  readonly key: string;
  /**
   * Resources in one group are mutually exclusive: at most one is warm, and calls are serialized across
   * the group. A newcomer closes the previous occupant before it is minted.
   */
  readonly group: string;
  readonly mint: () => Promise<R>;
  /** A warm resource that fails this is closed and minted anew before use. */
  readonly isStale?: (resource: R) => boolean;
  /** A body error that passes this leaves the resource warm; any other closes it. */
  readonly keepOnError?: (error: unknown) => boolean;
}

export interface ResourcePoolOptions {
  readonly clock: Pick<Clock, "now">;
  /** A resource unused this long is closed by the next closeIdle and never handed out again. */
  readonly idleMs: number;
}

interface Entry<R> {
  readonly key: string;
  readonly group: string;
  readonly resource: R;
  /** End of the last use, or the mint: idleness is measured from here. */
  lastUsed: number;
}

export class ResourcePool<R extends PoolResource> {
  readonly #clock: Pick<Clock, "now">;
  readonly #idleMs: number;
  readonly #entries = new Map<string, Entry<R>>();
  /** Serializes each group. */
  readonly #lane = createKeyedLane();
  /** Every group ever used, so closeAll also waits for a call that is still minting. */
  readonly #groups = new Set<string>();
  /**
   * The group each key belongs to while a call holds it, claimed when use is called so two groups can
   * never race to their first mint of one key. A warm entry holds its key too, through its own group.
   */
  readonly #claims = new Map<string, { readonly group: string; calls: number }>();
  #closed = false;

  constructor(o: ResourcePoolOptions) {
    invariant(Number.isFinite(o.idleMs) && o.idleMs > 0, "pool idleMs must be positive and finite");
    this.#clock = o.clock;
    this.#idleMs = o.idleMs;
  }

  /** The keys of the warm resources, for tests and diagnostics. */
  get warmKeys(): readonly string[] {
    return [...this.#entries.keys()];
  }

  /**
   * Runs body against the warm resource for key, minting one when there is none, an idle one or a stale
   * one. Calls in one group never overlap. A failed mint stores nothing; a failed body closes the
   * resource unless keepOnError keeps it. Errors from mint and body reach the caller unchanged. A call
   * made before closeAll still runs, and its resource is then closed; calling use after closeAll, or
   * using one key under two groups, is a bug.
   */
  use<T>(request: PoolUse<R>, body: (resource: R) => Promise<T>): Promise<T> {
    if (this.#closed) return closedPool();
    const { key, group } = request;
    const holder = this.#claims.get(key)?.group ?? this.#entries.get(key)?.group;
    if (holder !== undefined && holder !== group) {
      return Promise.reject(new InvariantError("a pool key is used under two groups"));
    }
    const claim = this.#claims.get(key) ?? { group, calls: 0 };
    claim.calls += 1;
    this.#claims.set(key, claim);
    return this.#serialized(group, () => this.#run(request, body)).finally(() => {
      claim.calls -= 1;
      if (claim.calls === 0) this.#claims.delete(key);
    });
  }

  /** Holds a group for a one-shot body that needs it to itself: the group's warm resource is closed first. */
  exclusive<T>(group: string, body: () => Promise<T>): Promise<T> {
    if (this.#closed) return closedPool();
    return this.#serialized(group, async () => {
      await this.#dropGroup(group);
      return body();
    });
  }

  /** Closes every resource idle for at least idleMs. Safe on any cadence. */
  async closeIdle(): Promise<void> {
    for (const entry of Array.from(this.#entries.values())) {
      await this.#serialized(entry.group, async () => {
        // Checked again in the chain: a call may have used it while this waited its turn.
        if (this.#entries.get(entry.key) !== entry) return;
        if (this.#clock.now() - entry.lastUsed < this.#idleMs) return;
        await this.#drop(entry);
      });
    }
  }

  /** Closes the group's warm resources once its running call has finished. */
  closeGroup(group: string): Promise<void> {
    return this.#serialized(group, () => this.#dropGroup(group));
  }

  /** Shutdown: waits for running and already queued calls, closes everything and refuses further use. */
  async closeAll(): Promise<void> {
    this.#closed = true;
    for (const group of Array.from(this.#groups)) await this.closeGroup(group);
  }

  async #run<T>(request: PoolUse<R>, body: (resource: R) => Promise<T>): Promise<T> {
    let entry = this.#entries.get(request.key);
    if (entry !== undefined && this.#unusable(entry, request)) {
      await this.#drop(entry);
      entry = undefined;
    }
    if (entry === undefined) {
      await this.#dropGroup(request.group);
      const resource = await request.mint();
      entry = { key: request.key, group: request.group, resource, lastUsed: this.#clock.now() };
      this.#entries.set(request.key, entry);
    }
    try {
      return await body(entry.resource);
    } catch (error) {
      if (request.keepOnError?.(error) !== true) await this.#drop(entry);
      throw error;
    } finally {
      entry.lastUsed = this.#clock.now();
    }
  }

  #unusable(entry: Entry<R>, request: PoolUse<R>): boolean {
    if (this.#clock.now() - entry.lastUsed >= this.#idleMs) return true;
    return request.isStale?.(entry.resource) === true;
  }

  async #dropGroup(group: string): Promise<void> {
    for (const entry of Array.from(this.#entries.values())) {
      if (entry.group === group) await this.#drop(entry);
    }
  }

  async #drop(entry: Entry<R>): Promise<void> {
    // Removed before closing: a close that fails must not leave a half-dead entry to hand out again.
    if (this.#entries.get(entry.key) === entry) this.#entries.delete(entry.key);
    try {
      await entry.resource.close();
    } catch {
      // A failed close is the resource's problem; the pool has already let it go. base logs nothing.
    }
  }

  #serialized<T>(group: string, work: () => Promise<T>): Promise<T> {
    this.#groups.add(group);
    return this.#lane.run(group, work);
  }
}

function closedPool(): Promise<never> {
  return Promise.reject(new InvariantError("the resource pool is closed"));
}
