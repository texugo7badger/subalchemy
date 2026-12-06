/**
 * SubSource provider — replicates the reference flow exactly:
 *   1. GET /movies/search?searchType=imdb&imdb=…[&season=…]
 *      (text-search fallback via query.title when there is no imdbId)
 *   2. GET /subtitles?movieId=…&limit=100&sort=popular
 *   3. map entries: releaseInfo joined with ' ', subtitleId, language, ZIP url
 *   4. client-side episode filter — SubSource returns EVERY episode of a series
 *
 * Auth: `X-API-Key` header on the JSON endpoints; `api_key` query param on the
 * download endpoint, because the converter fetches that ZIP headerless. The key
 * therefore lives in the candidate URL — and may only ever be logged through
 * `redactUrl`.
 *
 * Preamble contract: base `request()` (timeout + one jittered retry on
 * 429/5xx), ONE shared throttle (60 req/min → 1.1s), lazy key resolution,
 * `ProviderError` for transport failures only.
 */

import { createLogger } from '../logging/logger';
import { normalizeLanguage } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate } from '../types';
import {
  createThrottle,
  redactUrl,
  request,
  sanitizeError,
  type Provider,
  type ProviderHealth,
  type ProviderSearchResult,
  type SearchOptions,
} from './base';

const API_BASE = 'https://api.subsource.net/api/v1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
/** SubSource: 60 req/min per key — one shared throttle spaces every request. */
const THROTTLE_MS = 1_100;
const TIMEOUT_MS = 8_000;

const log = createLogger('info', { provider: 'subsource' });

/**
 * Transport-level failure (preamble contract). The manager converts it into a
 * health row plus one circuit-breaker failure and never lets it escape.
 * Thrown only by the fetch layer — never for HTTP statuses or parse errors.
 */
export class ProviderError extends Error {
  readonly provider: string;
  constructor(provider: string, message: string) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
  }
}

export interface SubSourceOptions {
  apiKey?: string;
  /** Test hook: override the shared 1.1s throttle (default 1100ms). */
  throttleMs?: number;
}

interface SubSourceEntry {
  subtitleId?: number | string;
  language?: string;
  releaseInfo?: string[] | string;
  releaseType?: string;
}

interface MovieSearchBody {
  success?: boolean;
  data?: Array<{ movieId?: number; title?: string }>;
}

interface SubtitleListBody {
  success?: boolean;
  data?: SubSourceEntry[];
}

export class SubsourceProvider implements Provider {
  readonly name = 'subsource';
  readonly enabled: boolean;
  private readonly apiKey?: string;
  /** One shared throttle: the movie search and the subtitle list share it. */
  private readonly throttle: () => Promise<void>;

  constructor(opts: SubSourceOptions = {}) {
    // Lazy key: resolved here (constructor), never at module load. `??` keeps
    // an explicitly empty key empty instead of silently falling back to env.
    this.apiKey = opts.apiKey ?? process.env.SUBSOURCE_API_KEY;
    this.enabled = Boolean(this.apiKey);
    this.throttle = createThrottle(opts.throttleMs ?? THROTTLE_MS);
  }

  health(): ProviderHealth {
    return {
      id: this.name,
      name: this.name,
      ok: this.enabled,
      checkedAt: new Date().toISOString(),
    };
  }

  async search(query: SearchQuery, opts: SearchOptions = {}): Promise<ProviderSearchResult> {
    const apiKey = this.apiKey;
    if (!this.enabled || !apiKey) return { subtitles: [] };
    if (!query.imdbId && !query.title) return { subtitles: [] };

    const movieId = await this.resolveMovieId(query, apiKey, opts);
    if (movieId == null) return { subtitles: [] };

    // No language filter here — the matcher filters after aggregation.
    // sort=popular + limit 100 keeps this to a single throttled page.
    const listUrl = `${API_BASE}/subtitles?movieId=${movieId}&limit=100&sort=popular`;
    const res = await this.get(listUrl, apiKey, opts);
    if (res.status !== 200) {
      log.warn('subtitle list rejected', { status: res.status, url: redactUrl(listUrl) });
      return { subtitles: [] };
    }

    const body = await this.parseJson<SubtitleListBody>(res);
    if (!body?.success || !Array.isArray(body.data)) return { subtitles: [] };

    let subs = body.data.map((entry) => this.mapEntry(entry, apiKey));
    if (query.season != null && query.episode != null) {
      subs = filterByEpisode(subs, query.season, query.episode);
    }
    return { subtitles: subs };
  }

  /** Resolve a SubSource movieId: IMDb id preferred, text by title as fallback. */
  private async resolveMovieId(
    query: SearchQuery,
    apiKey: string,
    opts: SearchOptions,
  ): Promise<number | null> {
    const url = query.imdbId
      ? `${API_BASE}/movies/search?searchType=imdb&imdb=${encodeURIComponent(query.imdbId)}`
      : `${API_BASE}/movies/search?searchType=text&q=${encodeURIComponent(query.title as string)}`;
    // Season applies to both search types (series resolve to the season page).
    const seasonUrl =
      query.season != null ? `${url}&season=${encodeURIComponent(String(query.season))}` : url;

    const res = await this.get(seasonUrl, apiKey, opts);
    if (res.status !== 200) {
      log.warn('movie search rejected', { status: res.status, url: redactUrl(seasonUrl) });
      return null;
    }

    const body = await this.parseJson<MovieSearchBody>(res);
    if (!body?.success || !Array.isArray(body.data) || body.data.length === 0) return null;

    const movieId = body.data[0]?.movieId;
    if (movieId == null) {
      log.warn('movie search entry without movieId');
      return null;
    }
    return movieId;
  }

  /**
   * One throttled GET with the reference headers. Transport failures become
   * `ProviderError`; HTTP statuses are returned untouched for the caller.
   */
  private async get(url: string, apiKey: string, opts: SearchOptions): Promise<Response> {
    await this.throttle();
    try {
      return await request(
        url,
        {
          headers: {
            'X-API-Key': apiKey,
            'User-Agent': UA,
            Accept: 'application/json',
          },
        },
        { timeoutMs: TIMEOUT_MS, signal: opts.signal },
      );
    } catch (err) {
      const message = sanitizeError(err);
      log.warn('transport failure', { error: message });
      throw new ProviderError(this.name, message);
    }
  }

  /** Body parse failures degrade to null (→ empty), never throw. */
  private async parseJson<T>(res: Response): Promise<T | null> {
    try {
      return (await res.json()) as T;
    } catch (err) {
      log.warn('unparseable payload', { error: sanitizeError(err) });
      return null;
    }
  }

  private mapEntry(entry: SubSourceEntry, apiKey: string): SubtitleCandidate {
    // releaseInfo is an array like ["BluRay","1080p"] (or a plain string).
    const releaseInfo = Array.isArray(entry.releaseInfo)
      ? entry.releaseInfo.join(' ')
      : entry.releaseInfo || '';
    const release = releaseInfo || entry.releaseType || `subsource-${entry.subtitleId}`;

    // Self-contained download URL: the converter fetches the ZIP with the key
    // as a query param (no custom-header path on that endpoint). The key stays
    // in the URL by design — it may only ever reach a log through redactUrl.
    const url = `${API_BASE}/subtitles/${entry.subtitleId}/download?api_key=${encodeURIComponent(
      apiKey,
    )}`;
    log.debug('download url', { url: redactUrl(url) });

    return {
      provider: this.name,
      id: `subsource-${entry.subtitleId}`,
      url,
      language: normalizeLanguage(entry.language) ?? 'eng',
      release,
      fileName: `subsource-${entry.subtitleId}.zip`,
      format: 'zip',
    };
  }
}

/**
 * Reference episode filter. SubSource's /movies/search returns the series, so
 * the subtitle list holds EVERY episode — prefer exact S01E02 / 1x02 / "ep. 2"
 * / " - 2" matches, then marker-less rows (season batch / movie), then
 * wrong-episode rows as the last resort so the matcher can reject them.
 */
export function filterByEpisode(
  subs: SubtitleCandidate[],
  season: number,
  episode: number,
): SubtitleCandidate[] {
  const eStr = String(episode);
  const eStrPadded = eStr.padStart(2, '0');
  const exactPatterns = [
    new RegExp(`s0?${season}\\s*e0?${episode}\\b`, 'i'),
    new RegExp(`\\b${season}x0?${episode}\\b`, 'i'),
    new RegExp(`\\bep\\.?\\s*0?${episode}\\b`, 'i'),
    new RegExp(`\\bepisode\\s*0?${episode}\\b`, 'i'),
    new RegExp(`\\s-\\s${eStr}\\b`, 'i'),
    new RegExp(`\\s-\\s${eStrPadded}\\b`, 'i'),
  ];
  const hasAnyMarker =
    /\bs\d{1,2}\s*e\d{1,3}\b|\b\d+x\d{1,3}\b|\bep\.?\s*\d{1,3}\b|\s-\s\d{1,3}\b/i;

  const matchesExact = (sub: SubtitleCandidate): boolean =>
    exactPatterns.some((re) => re.test(sub.release ?? ''));

  const exactMatch = subs.filter(matchesExact);
  if (exactMatch.length > 0) return exactMatch;

  const noMarker = subs.filter((sub) => !hasAnyMarker.test(sub.release ?? ''));
  if (noMarker.length > 0) return noMarker;

  return subs.filter(
    (sub) => hasAnyMarker.test(sub.release ?? '') && !matchesExact(sub),
  );
}

// Spec casing (`SubsourceProvider`) and call-site casing (`SubSourceProvider`) both resolve.
export { SubsourceProvider as SubSourceProvider };
