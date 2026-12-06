/**
 * SubDL provider — official JSON API at api.subdl.com.
 *
 * Preamble contract:
 *  - every request goes through base `request()` (AbortSignal timeout + one
 *    jittered retry on 429/5xx — the shared fetch-with-retry helper);
 *  - the API key is resolved lazily in the constructor, never at import time;
 *  - URLs are run through `redactUrl` before they can reach a log line;
 *  - `ProviderError` is thrown for transport failures ONLY: HTTP error
 *    statuses and malformed payloads degrade to an empty result.
 *
 * Download URLs often arrive relative — they are normalized onto
 * https://dl.subdl.com and any `api_key` query param is stripped, because the
 * download host answers 404/403 when the key travels along.
 */

import { createLogger } from '../logging/logger';
import { iso6391, normalizeLanguage } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate, SubtitleFormat } from '../types';
import {
  redactUrl,
  request,
  sanitizeError,
  type Provider,
  type ProviderHealth,
  type ProviderSearchResult,
  type SearchOptions,
} from './base';

const API_URL = 'https://api.subdl.com/api/v1/subtitles';
const DOWNLOAD_ORIGIN = 'https://dl.subdl.com';
const SUBS_PER_PAGE = '30';
const TIMEOUT_MS = 8_000;
/** Reference header: SubDL is picky about non-browser clients. */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0';

const log = createLogger('info', { provider: 'subdl' });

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

export interface SubDlOptions {
  apiKey?: string;
}

/** Fields consumed from `body.subtitles[]` (reference mapping). */
interface SubDlEntry {
  subtitleId?: string | number;
  url?: string;
  language?: string;
  release_name?: string;
}

export class SubDLProvider implements Provider {
  readonly name = 'subdl';
  readonly enabled: boolean;
  private readonly apiKey?: string;

  constructor(opts: SubDlOptions = {}) {
    // Lazy key: resolved here (constructor), never at module load. `??` keeps
    // an explicitly empty key empty instead of silently falling back to env.
    this.apiKey = opts.apiKey ?? process.env.SUBDL_API_KEY;
    this.enabled = Boolean(this.apiKey);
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
    if (!this.enabled || !apiKey || !query.imdbId) return { subtitles: [] };

    const params = new URLSearchParams();
    params.set('api_key', apiKey);
    params.set('imdb_id', query.imdbId);
    // SubDL documents `type` as movie|tv; the reference maps series → tv.
    params.set('type', query.type === 'series' ? 'tv' : 'movie');
    params.set('subs_per_page', SUBS_PER_PAGE);
    if (query.type === 'series') {
      if (query.season != null) params.set('season_number', String(query.season));
      if (query.episode != null) params.set('episode_number', String(query.episode));
    }
    if (query.languages.length > 0) {
      // Comma-separated UPPERCASE ISO 639-1 — SubDL documents `EN,FR`.
      params.set(
        'languages',
        query.languages.map((code) => iso6391(code).toUpperCase()).join(','),
      );
    }

    const url = `${API_URL}?${params.toString()}`;

    let res: Response;
    try {
      res = await request(
        url,
        { headers: { 'User-Agent': UA, Accept: 'application/json' } },
        { timeoutMs: TIMEOUT_MS, signal: opts.signal },
      );
    } catch (err) {
      // Transport failure only — HTTP statuses never reach this branch.
      const message = sanitizeError(err);
      log.warn('transport failure', { error: message });
      throw new ProviderError(this.name, message);
    }

    if (!res.ok) {
      // Status + host only: the query string carries the API key.
      log.warn('non-2xx response', { status: res.status, url: redactUrl(url) });
      return { subtitles: [] };
    }

    let body: { subtitles?: unknown };
    try {
      body = (await res.json()) as { subtitles?: unknown };
    } catch (err) {
      log.warn('unparseable payload', { error: sanitizeError(err) });
      return { subtitles: [] };
    }
    if (!Array.isArray(body.subtitles)) return { subtitles: [] };

    return { subtitles: (body.subtitles as SubDlEntry[]).map((entry) => this.mapEntry(entry)) };
  }

  /** Maps one `subtitles[]` row onto a candidate, normalizing its URL. */
  private mapEntry(entry: SubDlEntry): SubtitleCandidate {
    const url = normalizeDownloadUrl(entry.url);
    const format = formatFromRelease(entry.release_name);
    return {
      provider: this.name,
      id: `subdl-${entry.subtitleId ?? shortFragment(url)}`,
      url,
      language: normalizeLanguage(entry.language) ?? 'eng',
      release: entry.release_name || 'Unknown',
      fileName: entry.release_name || `unknown.${format}`,
      format,
    };
  }
}

/**
 * Prefix relative URLs onto the download host (absolute `http…` stays as-is),
 * then drop `api_key` — dl.subdl.com 404/403s when it travels along.
 */
function normalizeDownloadUrl(raw: string | undefined): string {
  if (!raw) return '';
  const absolute = raw.startsWith('http')
    ? raw
    : `${DOWNLOAD_ORIGIN}${raw.startsWith('/') ? '' : '/'}${raw}`;
  try {
    const parsed = new URL(absolute);
    parsed.searchParams.delete('api_key');
    return parsed.toString();
  } catch {
    return absolute;
  }
}

/**
 * Reference format rule: a known extension wins; `sub` (MicroDVD) needs
 * conversion and is not part of the SubtitleFormat union → `unknown`; and
 * everything else — including a missing extension — reads as `srt`.
 */
function formatFromRelease(releaseName?: string): SubtitleFormat {
  const ext = (releaseName ?? '').split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'srt' || ext === 'ass' || ext === 'ssa' || ext === 'vtt' || ext === 'zip') {
    return ext;
  }
  if (ext === 'sub') return 'unknown';
  return 'srt';
}

/** Last path segment when the API omits `subtitleId` (keeps ids unique). */
function shortFragment(url: string): string {
  try {
    const segments = new URL(url).pathname.split('/').filter(Boolean);
    return segments[segments.length - 1] ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

// Spec casing (`SubDLProvider`) and call-site casing (`SubDlProvider`) both resolve.
export { SubDLProvider as SubDlProvider };
