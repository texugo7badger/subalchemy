/**
 * Kitsu metadata lookup: canonical anime title for a Kitsu id.
 *
 * Two surfaces over one shared cache:
 *  - `getKitsuTitle(kitsuId)` — primary;
 *  - `createKitsuClient()` — factory form for callers/tests, delegating to the
 *    free function (same argument order).
 *
 * Failure-tolerant layer: every failure resolves to null and never throws.
 * Successful lookups are cached in memory for 10 minutes keyed by the
 * stripped id; failures are NOT cached, so transient errors retry.
 */

import { createLogger } from '../logging/logger';
import { request } from '../providers/base';

const BASE_URL = 'https://kitsu.io/api/edge/anime';
const TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 10 * 60_000;

const logger = createLogger('info', { provider: 'kitsu' });

export interface KitsuClient {
  getTitle(kitsuId: string): Promise<string | null>;
  clearCache(): void;
}

/** Successful title resolutions only — failures are never cached. */
const cache = new Map<string, { at: number; value: string }>();

interface KitsuResponse {
  data?: { attributes?: { canonicalTitle?: unknown } };
}

/** Strips a leading `kitsu:` / `kitsu-` prefix (Stremio catalog style). */
function stripPrefix(id: string): string {
  return id.trim().replace(/^kitsu[:-]/i, '').trim();
}

/** Canonical title for a Kitsu id, or null on any failure (never throws). */
export async function getKitsuTitle(kitsuId: string): Promise<string | null> {
  const id = stripPrefix(kitsuId);
  // Kitsu anime ids are numeric; anything else is a failure, not a request.
  if (!/^\d+$/.test(id)) return null;

  const cached = cache.get(id);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  try {
    const res = await request(
      `${BASE_URL}/${encodeURIComponent(id)}`,
      // Kitsu is a JSON:API server: plain 'application/json' gets 406.
      { headers: { Accept: 'application/vnd.api+json' } },
      { timeoutMs: TIMEOUT_MS },
    );
    if (!res.ok) {
      logger.warn('kitsu request failed', { kitsuId: id, status: res.status });
      return null;
    }
    const body = (await res.json()) as KitsuResponse | null;
    const title = body?.data?.attributes?.canonicalTitle;
    if (typeof title !== 'string' || title.length === 0) {
      logger.warn('kitsu response missing canonicalTitle', { kitsuId: id });
      return null;
    }
    cache.set(id, { at: Date.now(), value: title });
    return title;
  } catch (err) {
    logger.warn('kitsu lookup failed', {
      kitsuId: id,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** Factory form of the same lookup, sharing the module-level cache. */
export function createKitsuClient(): KitsuClient {
  return {
    getTitle: (kitsuId) => getKitsuTitle(kitsuId),
    clearCache: clearKitsuCache,
  };
}

/** Drops all cached Kitsu titles. */
export function clearKitsuCache(): void {
  cache.clear();
}
