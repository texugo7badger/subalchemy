/**
 * Wyzie provider — GET https://sub.wyzie.io/search.
 *
 * The API key travels BOTH ways on purpose: as the `x-api-key` header (task
 * contract) AND as the `key` query param (the reference documents that the
 * server ignores the header) — belt and suspenders.
 *
 * Preamble contract:
 *  - every request goes through base `request()` (AbortSignal timeout + one
 *    jittered retry on 429/5xx — the shared fetch-with-retry helper);
 *  - the API key is resolved lazily in the constructor, never at import time;
 *  - URLs are run through `redactUrl` before they can reach a log line;
 *  - `ProviderError` is thrown for transport failures ONLY: 401/403 (bad key),
 *    429 (daily quota) and malformed payloads degrade to an empty result.
 */

import { createLogger } from '../logging/logger';
import { iso6391, normalizeLanguage } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate } from '../types';
import {
  formatOf,
  redactUrl,
  request,
  sanitizeError,
  type Provider,
  type ProviderHealth,
  type ProviderSearchResult,
  type SearchOptions,
} from './base';

const API_URL = 'https://sub.wyzie.io/search';
/** Reference header: Wyzie is picky about non-browser clients. */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
const TIMEOUT_MS = 8_000;

const log = createLogger('info', { provider: 'wyzie' });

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

export interface WyzieOptions {
  apiKey?: string;
}

/** Fields consumed from the response array (reference mapping). */
interface WyzieEntry {
  url?: string;
  id?: string | number;
  lang?: string;
  language?: string;
  locale?: string;
  format?: string;
  file?: string;
  filename?: string;
  name?: string;
  release?: string;
}

export class WyzieProvider implements Provider {
  readonly name = 'wyzie';
  readonly enabled: boolean;
  private readonly apiKey?: string;

  constructor(opts: WyzieOptions = {}) {
    // Lazy key: resolved here (constructor), never at module load. `??` keeps
    // an explicitly empty key empty instead of silently falling back to env.
    this.apiKey = opts.apiKey ?? process.env.WYZIE_API_KEY;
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
    if (!this.enabled || !apiKey) return { subtitles: [] };
    if (!query.imdbId && !query.title) return { subtitles: [] };

    const params = new URLSearchParams();
    // `id` accepts IMDB (tt…) or TMDB ids; the title is the text-search fallback.
    params.set('id', query.imdbId ?? query.title ?? '');
    // Belt and suspenders: the server documents `key`, the header is the belt.
    params.set('key', apiKey);
    if (query.season != null) params.set('season', String(query.season));
    if (query.episode != null) params.set('episode', String(query.episode));
    if (query.languages.length > 0) {
      params.set('language', query.languages.map((code) => iso6391(code)).join(','));
    }
    // URLSearchParams percent-encodes the comma; Wyzie wants a literal list
    // (`language=pt-br,en`), so put it back before the request goes out.
    const url = `${API_URL}?${params.toString().replace(/%2C/gi, ',')}`;

    let res: Response;
    try {
      res = await request(
        url,
        {
          headers: {
            'x-api-key': apiKey,
            'User-Agent': UA,
            Accept: 'application/json',
          },
        },
        { timeoutMs: TIMEOUT_MS, signal: opts.signal },
      );
    } catch (err) {
      // Transport failure only — HTTP statuses never reach this branch.
      const message = sanitizeError(err);
      log.warn('transport failure', { error: message });
      throw new ProviderError(this.name, message);
    }

    // 401/403 = bad key, 429 = daily quota (already retried once by request()).
    if (!res.ok) {
      log.warn('request rejected', { status: res.status, url: redactUrl(url) });
      return { subtitles: [] };
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch (err) {
      log.warn('unparseable payload', { error: sanitizeError(err) });
      return { subtitles: [] };
    }
    if (!Array.isArray(body)) return { subtitles: [] };

    return { subtitles: (body as WyzieEntry[]).map((entry) => this.mapEntry(entry)) };
  }

  /** Maps one response row onto a candidate (reference field names). */
  private mapEntry(entry: WyzieEntry): SubtitleCandidate {
    const url = entry.url ?? '';
    // Wyzie labels are display names ("Portuguese (Brazil)") — normalize them.
    const language = normalizeLanguage(entry.lang || entry.language || entry.locale) ?? 'eng';
    const format = formatOf(entry.format || entry.file || entry.filename || 'vtt');
    return {
      provider: this.name,
      id: `wyzie-${encodeURIComponent(url || String(entry.id ?? ''))}`,
      url,
      language,
      release: entry.release || entry.name || '',
      fileName: entry.file || entry.filename || entry.name || `unknown.${format}`,
      format,
    };
  }
}
