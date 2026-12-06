/**
 * In-flight promise dedupe.
 *
 * Two identical requests arriving while the first is still resolving share
 * one promise. The slot is released as soon as the promise settles, whether
 * it fulfilled or rejected, so a failure is not cached here (the LRU/TTL
 * layers above decide what failures are worth remembering).
 */

export class InflightMap<K, V> {
  private readonly pending = new Map<K, Promise<V>>();

  /** Run `factory` once per key; concurrent callers receive the same promise. */
  run(key: K, factory: () => Promise<V>): Promise<V> {
    const existing = this.pending.get(key);
    if (existing) return existing;

    let promise!: Promise<V>;
    promise = Promise.resolve()
      .then(factory)
      .finally(() => {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      });
    this.pending.set(key, promise);
    return promise;
  }

  has(key: K): boolean {
    return this.pending.has(key);
  }

  get size(): number {
    return this.pending.size;
  }

  keys(): K[] {
    return [...this.pending.keys()];
  }

  clear(): void {
    this.pending.clear();
  }
}

/** Functional form for one-off call sites. */
export function dedupe<K, V>(
  map: InflightMap<K, V>,
  key: K,
  factory: () => Promise<V>,
): Promise<V> {
  return map.run(key, factory);
}
