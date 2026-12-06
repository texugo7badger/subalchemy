/**
 * Kitsu metadata — canonical anime title. Standalone module, NOT a Provider.
 *
 * Spec surface:
 *  - `fetchKitsu(id, opts?)` → title or null: strips a leading `kitsu:`
 *    prefix, GETs https://kitsu.io/api/edge/anime/<id> (JSON:API body) via
 *    base's retrying fetch (spec: `fetchWithRetry` imported from
 *    '../providers/base' — base exports that contract as `request`), then
 *    returns `canonicalTitle ?? titles.en ?? titles.en_jp ?? null`;
 *  - 10-minute module-level cache: Map, bounded at 200 entries;
 *  - `clearKitsuCache()` for tests.
 *
 * Failure contract: non-200, bad JSON, abort, timeout and non-numeric ids
 * all resolve to null — fetchKitsu never throws and never logs a body.
 *
 * Compatibility surface kept for existing callers:
 *  - `getKitsuTitle(id)` (routes layer);
 *  - `createKitsuClient()` → { getTitle, clearCache } (tests).
 */

import { createLogger } from '../logging/logger';
import { request } from '../providers/base';

const BASE_URL = 'https://kitsu.io/api/edge/anime';
const TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 10 * 60_000;
/** Hard cap on cached titles; the oldest insertion is evicted first. */
const CACHE_MAX = 200;
/** Kitsu is a JSON:API server — plain application/json gets 406. */
const ACCEPT = 'application/vnd.api+json';

const log = createLogger('info', { provider: 'kitsu' });

export interface KitsuFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface KitsuAttributes {
  canonicalTitle?: unknown;
  titles?: Record<string, unknown> | null;
}

interface CacheEntry {
  at: number;
  value: string;
}

/** Successful lookups only — failures are never cached, so they retry. */
const cache = new Map<string, CacheEntry>();

/** Drops every cached title (tests). */
export function clearKitsuCache(): void {
  cache.clear();
}

function cacheSet(key: string, value: string): void {
  if (!cache.has(key) && cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
}

/**
 * Canonical title for a Kitsu anime id, or null on any failure.
 * Never throws; never logs the response body.
 */
export async function fetchKitsu(
  id: string,
  opts: KitsuFetchOptions = {},
): Promise<string | null> {
  // Stremio catalog ids arrive as "kitsu:42"; the API path wants bare digits.
  const bare = id.trim().replace(/^kitsu:/i, '').trim();
  // Kitsu anime ids are numeric; anything else is a failure, not a request.
  if (!/^\d+$/.test(bare)) return null;

  const cached = cache.get(bare);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  try {
    const res = await request(
      `${BASE_URL}/${encodeURIComponent(bare)}`,
      { headers: { Accept: ACCEPT } },
      { timeoutMs: opts.timeoutMs ?? TIMEOUT_MS, signal: opts.signal },
    );
    if (!res.ok) {
      log.warn('kitsu request failed', { kitsuId: bare, status: res.status });
      return null;
    }
    const body = (await res.json()) as { data?: { attributes?: KitsuAttributes } } | null;
    const attrs = body?.data?.attributes;
    const title = attrs?.canonicalTitle ?? attrs?.titles?.en ?? attrs?.titles?.en_jp ?? null;
    if (typeof title !== 'string' || title.length === 0) {
      log.warn('kitsu response missing title', { kitsuId: bare });
      return null;
    }
    cacheSet(bare, title);
    return title;
  } catch (err) {
    // Never log the body: only the error's class name is safe here.
    log.warn('kitsu lookup failed', {
      kitsuId: bare,
      error: err instanceof Error ? err.name : 'unknown',
    });
    return null;
  }
}

/** Compatibility: routes layer calls getKitsuTitle(kitsuId). */
export function getKitsuTitle(kitsuId: string): Promise<string | null> {
  return fetchKitsu(kitsuId);
}

export interface KitsuClient {
  getTitle(id: string): Promise<string | null>;
  clearCache(): void;
}

/** Factory form (tests/legacy callers) sharing the module-level cache. */
export function createKitsuClient(): KitsuClient {
  return {
    getTitle: (id) => fetchKitsu(id),
    clearCache: clearKitsuCache,
  };
}
