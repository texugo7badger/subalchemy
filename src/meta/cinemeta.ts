/**
 * Cinemeta (Stremio) metadata lookup: title, runtime and year for an IMDb id.
 *
 * Two surfaces over one shared cache:
 *  - `getCinemetaMeta(imdbId, type)` / `getCinemetaTitle(imdbId, type)` — primary;
 *  - `createCinemetaClient()` — factory form for callers/tests, adapting the
 *    argument order to `getMeta(type, imdbId)`.
 *
 * Failure-tolerant layer: every failure resolves to null and is never thrown
 * to the caller. Successful lookups are cached in memory for 10 minutes;
 * failures are NOT cached, so a transient error retries on the next call.
 */

import { createLogger } from '../logging/logger';
import { request } from '../providers/base';

const BASE_URL = 'https://v3-cinemeta.strem.io/meta';
const TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 10 * 60_000;

const logger = createLogger('info', { provider: 'cinemeta' });

/** Resolved Cinemeta facts; null fields were absent or invalid upstream. */
export interface CinemetaResult {
  name: string | null;
  runtimeMin: number | null;
  year: number | null;
}

export interface CinemetaClient {
  getMeta(type: 'movie' | 'series', imdbId: string): Promise<CinemetaResult | null>;
  getTitle(type: 'movie' | 'series', imdbId: string): Promise<string | null>;
  clearCache(): void;
}

/** Successful resolutions only — failures are never cached. */
const cache = new Map<string, { at: number; value: CinemetaResult }>();

interface CinemetaMetaPayload {
  name?: unknown;
  runtime?: unknown;
  year?: unknown;
}

/**
 * Parses Cinemeta runtime strings into whole minutes.
 * Handles '1h 48min', '1h 48m', '108 min' and plain numbers; invalid input
 * (or a non-positive result) yields null.
 */
function parseRuntime(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  // Plain number: '108'.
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

/** Numeric year when finite; '2011' is accepted, '2011-2015' is not. */
function parseYear(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** Resolves title/runtime/year, or null on any failure (never throws). */
export async function getCinemetaMeta(
  imdbId: string,
  type: 'movie' | 'series',
): Promise<CinemetaResult | null> {
  // Cinemeta only serves IMDb ids; anything else is a failure, not a request.
  if (!/^tt\d+$/.test(imdbId)) return null;

  const key = `${type}:${imdbId}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  try {
    const res = await request(
      `${BASE_URL}/${type}/${encodeURIComponent(imdbId)}.json`,
      { headers: { Accept: 'application/json' } },
      { timeoutMs: TIMEOUT_MS },
    );
    if (!res.ok) {
      logger.warn('cinemeta request failed', { imdbId, type, status: res.status });
      return null;
    }
    const body = (await res.json()) as { meta?: CinemetaMetaPayload } | null;
    const meta = body?.meta;
    if (meta === null || meta === undefined || typeof meta !== 'object') {
      logger.warn('cinemeta response missing meta', { imdbId, type });
      return null;
    }
    const value: CinemetaResult = {
      name: typeof meta.name === 'string' && meta.name.length > 0 ? meta.name : null,
      runtimeMin: parseRuntime(meta.runtime),
      year: parseYear(meta.year),
    };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    logger.warn('cinemeta lookup failed', {
      imdbId,
      type,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** Thin wrapper: resolved title only, or null. */
export async function getCinemetaTitle(
  imdbId: string,
  type: 'movie' | 'series',
): Promise<string | null> {
  const meta = await getCinemetaMeta(imdbId, type);
  return meta?.name ?? null;
}

/**
 * Factory form of the same lookups, sharing the module-level cache.
 * Note the argument order: the client methods take `type` first.
 */
export function createCinemetaClient(): CinemetaClient {
  return {
    getMeta: (type, imdbId) => getCinemetaMeta(imdbId, type),
    getTitle: (type, imdbId) => getCinemetaTitle(imdbId, type),
    clearCache: clearCinemetaCache,
  };
}

/** Drops all cached Cinemeta resolutions. */
export function clearCinemetaCache(): void {
  cache.clear();
}
