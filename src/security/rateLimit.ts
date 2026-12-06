/**
 * In-memory token-bucket rate limiting, keyed by client IP + route class.
 *
 * Budgets (tokens per minute, bucket capacity = budget):
 *  - subtitles 90/min  (/subtitles/*, /srt/*)
 *  - static   300/min  (UI, manifest, assets)
 *  - test-key  30/min  (/api/test-key)
 *  - config    30/min  (/api/config/*)
 *
 * Buckets refill continuously; old ones are pruned so a long-running server
 * does not accumulate one map entry per IP forever. This is per-process
 * state: a multi-replica VPS deployment needs a shared limiter instead.
 */

export type RateLimitClass = 'subtitles' | 'static' | 'test-key' | 'config';

export const RATE_LIMITS: Record<RateLimitClass, number> = {
  subtitles: 90,
  static: 300,
  'test-key': 30,
  config: 30,
};

export interface RateLimitDecision {
  readonly ok: boolean;
  readonly remaining: number;
  /** Seconds until one token is available; 0 when allowed. */
  readonly retryAfterSec: number;
}

interface Bucket {
  tokens: number;
  /** Timestamp of the last refill. */
  updatedAt: number;
  /** Last time this bucket was touched, used for pruning. */
  lastSeen: number;
}

const WINDOW_MS = 60_000;
const BUCKET_TTL_MS = 10 * 60_000;
const PRUNE_INTERVAL_MS = 60_000;
/** Hard cap so spoofed X-Forwarded-For cannot grow the map without bound. */
const MAX_BUCKETS = 50_000;

/** Map a request path to its budget class. */
export function classifyRateLimit(pathname: string): RateLimitClass {
  if (pathname === '/api/test-key') return 'test-key';
  if (pathname.startsWith('/api/config/')) return 'config';
  if (pathname.startsWith('/subtitles/') || pathname.startsWith('/srt/')) return 'subtitles';
  return 'static';
}

/**
 * Client IP for the limiter. X-Forwarded-For is only trustworthy behind a
 * proxy that overwrites it (documented in docs/security.md); direct LAN
 * clients can spoof it, so the limiter is best-effort anti-DoS, not auth.
 */
export function clientIp(forwardedFor?: string, realIp?: string): string {
  const first = forwardedFor?.split(',')[0]?.trim();
  if (first) return first.slice(0, 64);
  if (realIp?.trim()) return realIp.trim().slice(0, 64);
  return 'unknown';
}

export interface LimiterOptions {
  readonly now?: () => number;
  readonly limits?: Record<RateLimitClass, number>;
}

export class TokenBucketLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;
  private readonly limits: Record<RateLimitClass, number>;
  private lastPrune = 0;

  constructor(options: LimiterOptions = {}) {
    this.now = options.now ?? Date.now;
    this.limits = options.limits ?? RATE_LIMITS;
  }

  consume(kind: RateLimitClass, ip: string): RateLimitDecision {
    const capacity = this.limits[kind] ?? RATE_LIMITS.static;
    const key = `${kind}:${ip}`;
    const now = this.now();
    let bucket = this.buckets.get(key);

    if (!bucket) {
      bucket = { tokens: capacity, updatedAt: now, lastSeen: now };
      this.buckets.set(key, bucket);
      if (this.buckets.size > MAX_BUCKETS) this.evictOldest();
    }

    const elapsed = Math.max(0, now - bucket.updatedAt);
    bucket.tokens = Math.min(capacity, bucket.tokens + (elapsed * capacity) / WINDOW_MS);
    bucket.updatedAt = now;
    bucket.lastSeen = now;
    this.prune(now);

    if (bucket.tokens < 1) {
      const missing = 1 - bucket.tokens;
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((missing * WINDOW_MS) / capacity)),
      };
    }

    bucket.tokens -= 1;
    return { ok: true, remaining: Math.floor(bucket.tokens), retryAfterSec: 0 };
  }

  private evictOldest(): void {
    let oldestKey: string | null = null;
    let oldestSeen = Number.POSITIVE_INFINITY;
    for (const [key, bucket] of this.buckets) {
      if (bucket.lastSeen < oldestSeen) {
        oldestSeen = bucket.lastSeen;
        oldestKey = key;
      }
    }
    if (oldestKey !== null) this.buckets.delete(oldestKey);
  }

  /** Visible for tests and long-idle cleanup. */
  prune(now = this.now()): void {
    if (now - this.lastPrune < PRUNE_INTERVAL_MS) return;
    this.lastPrune = now;
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.lastSeen > BUCKET_TTL_MS) this.buckets.delete(key);
    }
  }

  get size(): number {
    return this.buckets.size;
  }
}
