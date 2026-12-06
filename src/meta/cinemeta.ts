/**
 * Cinemeta (Stremio) metadata — standalone module, NOT a Provider.
 *
 * Spec surface:
 *  - `TitleMeta` — resolved facts; `runtimeMin`/`year` are omitted when absent;
 *  - `fetchCinemeta(type, id, opts?)` → `TitleMeta | null` via base's retrying
 *    fetch (spec: `fetchWithRetry` imported from '../providers/base' — base
 *    exports that contract as `request`: explicit timeout + one retry on
 *    429/5xx);
 *  - 10-minute module-level cache: Map, bounded at 200 entries, key `type:id`;
 *  - `clearCinemetaCache()` for tests.
 *
 * Failure contract: non-200, bad JSON, abort and timeout all resolve to null —
 * fetchCinemeta never throws and never logs a response body.
 *
 * Compatibility surface kept for existing callers:
 *  - `getCinemetaMeta(imdbId, type)` / `getCinemetaTitle(imdbId, type)`;
 *  - `createCinemetaClient()` → { getMeta, getTitle, clearCache }.
 */

import { createLogger } from '../logging/logger';
import { request } from '../providers/base';

const BASE_URL = 'https://v3-cinemeta.strem.io/meta';
const TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 10 * 60_000;
/** Hard cap on cached lookups; the oldest insertion is evicted first. */
const CACHE_MAX = 200;

const log = createLogger('info', { provider: 'cinemeta' });

/** Resolved Cinemeta facts; optional fields are omitted when absent. */
export interface TitleMeta {
  name: string;
  year?: number;
  runtimeMin?: number;
}

export interface CinemetaFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface CinemetaMetaPayload {
  name?: unknown;
  year?: unknown;
  runtime?: unknown;
}

interface CacheEntry {
  at: number;
  value: TitleMeta;
}

/** Successful lookups only — failures are never cached, so they retry. */
const cache = new Map<string, CacheEntry>();

/** Drops every cached lookup (tests). */
export function clearCinemetaCache(): void {
  cache.clear();
}

function cacheSet(key: string, value: TitleMeta): void {
  if (!cache.has(key) && cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
}

/**
 * Parses Cinemeta `runtime` into whole minutes.
 * Accepts a number (148), a plain numeric string ("148") and duration
 * strings ("148 min", "1h 20min", "108 min"). Invalid or non-positive
 * input yields null so the caller can omit `runtimeMin`.
 */
export function parseRuntime(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  // Plain number: "148".
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const value = Number(text);
    return value > 0 ? Math.round(value) : null;
  }
  const hoursMatch = /(\d+)\s*h/i.exec(text);
  const minutesMatch = /(\d+)\s*m(?:in)?/i.exec(text);
  if (!hoursMatch && !minutesMatch) return null;
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const minutes = minutesMatch ? Number(minutesMatch[1]) : 0;
  const total = hours * 60 + minutes;
  return total > 0 ? total : null;
}

/** Numeric year when finite; "2011" is accepted, "2011-2015" is not. */
function parseYear(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * Resolves title/year/runtime for a Cinemeta id, or null on any failure.
 * Never throws; never logs the response body.
 */
export async function fetchCinemeta(
  type: 'movie' | 'series',
  id: string,
  opts: CinemetaFetchOptions = {},
): Promise<TitleMeta | null> {
  // Cinemeta only serves IMDb ids; anything else is a failure, not a request.
  if (!/^tt\d+$/.test(id)) return null;

  const key = `${type}:${id}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  try {
    const res = await request(
      `${BASE_URL}/${type}/${encodeURIComponent(id)}.json`,
      { headers: { Accept: 'application/json' } },
      { timeoutMs: opts.timeoutMs ?? TIMEOUT_MS, signal: opts.signal },
    );
    if (!res.ok) {
      log.warn('cinemeta request failed', { imdbId: id, type, status: res.status });
      return null;
    }
    const body = (await res.json()) as { meta?: CinemetaMetaPayload } | null;
    const meta = body?.meta;
    if (!meta || typeof meta !== 'object') {
      log.warn('cinemeta response missing meta', { imdbId: id, type });
      return null;
    }
    const name = typeof meta.name === 'string' && meta.name.length > 0 ? meta.name : null;
    if (name === null) {
      log.warn('cinemeta response missing name', { imdbId: id, type });
      return null;
    }

    const value: TitleMeta = { name };
    const year = parseYear(meta.year);
    if (year !== null) value.year = year;
    const runtimeMin = parseRuntime(meta.runtime);
    if (runtimeMin !== null) value.runtimeMin = runtimeMin;

    cacheSet(key, value);
    return value;
  } catch (err) {
    // Never log the body: only the error's class name is safe here.
    log.warn('cinemeta lookup failed', {
      imdbId: id,
      type,
      error: err instanceof Error ? err.name : 'unknown',
    });
    return null;
  }
}

/** Compatibility: (imdbId, type) argument order used by the routes layer. */
export async function getCinemetaMeta(
  imdbId: string,
  type: 'movie' | 'series',
): Promise<TitleMeta | null> {
  return fetchCinemeta(type, imdbId);
}

/** Compatibility: resolved title only, or null. */
export async function getCinemetaTitle(
  imdbId: string,
  type: 'movie' | 'series',
): Promise<string | null> {
  return (await fetchCinemeta(type, imdbId))?.name ?? null;
}

export interface CinemetaClient {
  getMeta(type: 'movie' | 'series', id: string): Promise<TitleMeta | null>;
  getTitle(type: 'movie' | 'series', id: string): Promise<string | null>;
  clearCache(): void;
}

/** Factory form (tests/legacy callers) sharing the module-level cache. */
export function createCinemetaClient(): CinemetaClient {
  return {
    getMeta: (type, id) => fetchCinemeta(type, id),
    getTitle: async (type, id) => (await fetchCinemeta(type, id))?.name ?? null,
    clearCache: clearCinemetaCache,
  };
}
