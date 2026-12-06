/**
 * TTL + byte-bounded LRU.
 *
 * Insertion order is recency order: `get` deletes and re-inserts the entry so
 * the oldest untouched key is always first. `set` prunes expired rows first,
 * then evicts the oldest until both the entry cap and the byte cap hold.
 *
 * Pure in-memory; no I/O. A value larger than `maxBytes` is accepted by
 * `set` but immediately refused (returns false) so a single huge subtitle
 * cannot poison the store.
 */

export interface LruOptions<V> {
  /** Hard entry cap (default 200). */
  maxEntries?: number;
  /** Hard byte cap across all entries (default 64 MB). */
  maxBytes?: number;
  /** Entry lifetime (default 12 h). */
  ttlMs?: number;
  /** Byte accounting for one value (default 1 byte per entry). */
  sizeOf?: (value: V) => number;
  /** Injectable clock for tests (default Date.now). */
  now?: () => number;
}

export interface LruStats {
  entries: number;
  bytes: number;
  maxEntries: number;
  maxBytes: number;
  ttlMs: number;
}

interface Entry<V> {
  value: V;
  bytes: number;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 200;
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const DEFAULT_TTL_MS = 12 * 60 * 60_000;

export class LruCache<K, V> {
  private readonly map = new Map<K, Entry<V>>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly ttlMs: number;
  private readonly sizeOf: (value: V) => number;
  private readonly clock: () => number;
  private bytes = 0;

  constructor(options: LruOptions<V> = {}) {
    this.maxEntries = Math.max(1, Math.trunc(options.maxEntries ?? DEFAULT_MAX_ENTRIES));
    this.maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? DEFAULT_MAX_BYTES));
    this.ttlMs = Math.max(1, Math.trunc(options.ttlMs ?? DEFAULT_TTL_MS));
    this.sizeOf = options.sizeOf ?? (() => 1);
    this.clock = options.now ?? Date.now;
  }

  /** Live value, or undefined when missing/expired. Touches recency. */
  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.clock()) {
      this.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /** Live value without touching recency (diagnostics only). */
  peek(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.clock()) {
      this.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key: K): boolean {
    return this.peek(key) !== undefined;
  }

  /**
   * Store one value. Returns false when the single value exceeds `maxBytes`
   * (it is not stored, existing entries are untouched).
   */
  set(key: K, value: V): boolean {
    const bytes = Math.max(0, Math.trunc(this.sizeOf(value)));
    if (bytes > this.maxBytes) return false;
    this.delete(key);
    this.prune();
    while (
      this.map.size > 0 &&
      (this.map.size >= this.maxEntries || this.bytes + bytes > this.maxBytes)
    ) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.delete(oldest.value);
    }
    this.map.set(key, { value, bytes, expiresAt: this.clock() + this.ttlMs });
    this.bytes += bytes;
    return true;
  }

  delete(key: K): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.map.delete(key);
    this.bytes = Math.max(0, this.bytes - entry.bytes);
    return true;
  }

  clear(): void {
    this.map.clear();
    this.bytes = 0;
  }

  /** Drop every expired entry. */
  prune(): void {
    const now = this.clock();
    for (const [key, entry] of this.map) {
      if (entry.expiresAt <= now) this.delete(key);
    }
  }

  get size(): number {
    return this.map.size;
  }

  keys(): K[] {
    return [...this.map.keys()];
  }

  stats(): LruStats {
    return {
      entries: this.map.size,
      bytes: this.bytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      ttlMs: this.ttlMs,
    };
  }
}
