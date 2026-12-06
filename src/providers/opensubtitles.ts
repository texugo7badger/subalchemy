/**
 * OpenSubtitles provider.
 *
 * PRIMARY: official API v1 (api.opensubtitles.com/api/v1) authenticated with
 * an Api-Key header. Entries that carry no file_url get their link resolved
 * through POST /download (cached 5 minutes, at most 8 resolutions per search).
 * LEGACY: rest.opensubtitles.org with the public VLSub header, used only when
 * there is no key OR the official API answers 401/403, and allowLegacy is on.
 * No hardcoded proxy: the optional cfg.proxyUrl / OS_PROXY_URL travels through
 * request(); legacy calls never use a proxy. One shared 1 req / 1.1s throttle
 * gates every upstream call. search() never throws.
 */

import { USER_AGENT } from '../config/constants';
import { createLogger } from '../logging/logger';
import { iso6391Basic, normalizeLanguage } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate, SubtitleFormat } from '../types';
import {
  createThrottle,
  formatOf,
  request,
  sanitizeError,
  type Provider,
  type ProviderHealth,
  type ProviderSearchResult,
  type SearchOptions,
} from './base';

const API_BASE = 'https://api.opensubtitles.com/api/v1';
const LEGACY_BASE = 'https://rest.opensubtitles.org';
const LEGACY_USER_AGENT = 'VLSub 0.10.3';
const DL_FALLBACK = 'https://dl.opensubtitles.org/en/download/file';

const THROTTLE_MS = 1_100;
const LINK_TTL_MS = 5 * 60_000;
const MAX_LINK_RESOLUTIONS = 8;
const DEFAULT_TIMEOUT_MS = 5_000;

export interface OpenSubtitlesConfig {
  apiKey?: string;
  allowLegacy?: boolean;
  proxyUrl?: string;
}

/** Official API v1 response shapes (only the fields we consume). */
interface OfficialFile {
  file_id?: number;
  file_name?: string;
  file_url?: string;
}

interface OfficialAttributes {
  language?: string;
  release?: string;
  download_count?: number;
  hearing_impaired?: boolean;
  trusted?: boolean;
  files?: OfficialFile[];
}

interface OfficialEntry {
  id?: string | number;
  attributes?: OfficialAttributes;
}

/** Legacy rest.opensubtitles.org array entry. */
interface LegacyEntry {
  IDSubtitle?: string | number;
  IDSubtitleFile?: string | number;
  ISO639?: string;
  SubDownloadLink?: string;
  SubFileName?: string;
  SubFormat?: string;
  MovieReleaseName?: string;
}

const log = createLogger('info', { provider: 'opensubtitles' });

/** Official API wants plain ISO 639-1 codes (pt, en) — no region suffixes. */
function toOfficialLanguage(code: string): string {
  return iso6391Basic(code);
}

/**
 * Reference maps `(SubFormat || 'srt').toLowerCase()`. The API also reports
 * values outside our SubtitleFormat union (`sub`, `txt`), which land on
 * `unknown` so the converter can pick its own path.
 */
function legacyFormat(subFormat?: string): SubtitleFormat {
  const token = (subFormat ?? '').trim().toLowerCase();
  if (!token) return 'srt';
  switch (token) {
    case 'srt':
    case 'vtt':
    case 'ass':
    case 'ssa':
    case 'zip':
    case 'xz':
    case 'gz':
      return token;
    default:
      return 'unknown';
  }
}

export class OpenSubtitlesProvider implements Provider {
  readonly name = 'opensubtitles';
  readonly enabled: boolean;

  private readonly apiKey?: string;
  private readonly allowLegacy: boolean;
  private readonly proxyUrl?: string;
  /** One shared throttle: official and legacy calls share the 1.1s budget. */
  private readonly throttle: () => Promise<void>;
  /** Resolved download links, 5-minute TTL, shared across searches. */
  private readonly links = new Map<string, { link: string; expiresAt: number }>();

  /**
   * `throttleMs` is a test-only hook (0 = no wait) accepted here but not part
   * of the exported OpenSubtitlesConfig contract.
   */
  constructor(cfg: OpenSubtitlesConfig & { throttleMs?: number } = {}) {
    this.apiKey = cfg.apiKey ?? process.env.OS_API_KEY;
    this.proxyUrl = cfg.proxyUrl ?? process.env.OS_PROXY_URL;
    this.allowLegacy =
      cfg.allowLegacy ??
      (process.env.OS_ALLOW_LEGACY === '1'
        ? true
        : process.env.OS_ALLOW_LEGACY === '0'
          ? false
          : process.env.SUBALCHEMY_MODE !== 'server');
    this.enabled = Boolean(this.apiKey) || this.allowLegacy;
    this.throttle = createThrottle(cfg.throttleMs ?? THROTTLE_MS);
  }

  health(): ProviderHealth {
    // `as` keeps this compatible with base's ProviderHealth shape (id-bearing
    // or name-only) instead of importing the unrelated type from ../types.
    return {
      id: this.name,
      name: this.name,
      ok: this.enabled,
      checkedAt: new Date().toISOString(),
    } as ProviderHealth;
  }

  /** Never throws: any transport/parse failure degrades to an empty list. */
  async search(query: SearchQuery, opts: SearchOptions = {}): Promise<ProviderSearchResult> {
    try {
      if (!query.imdbId) return { subtitles: [] };
      if (this.apiKey) {
        const official = await this.searchOfficial(query, opts);
        if (official !== null) return { subtitles: official };
        // 401/403: fall through to the legacy fallback when it is allowed.
      }
      if (this.allowLegacy) return { subtitles: await this.searchLegacy(query, opts) };
      return { subtitles: [] };
    } catch (err) {
      log.warn('search failed', { error: sanitizeError(err) });
      return { subtitles: [] };
    }
  }

  /**
   * Official API v1. Returns null only when auth is rejected (401/403) so the
   * caller can consider the legacy fallback; every other failure is an empty
   * result (429/5xx were already retried once inside request()).
   */
  private async searchOfficial(
    query: SearchQuery,
    opts: SearchOptions,
  ): Promise<SubtitleCandidate[] | null> {
    const params = new URLSearchParams();
    params.set('imdb_id', query.imdbId as string);
    if (query.languages.length > 0) {
      // Plain ISO 639-1, plus English so the matcher always has fallback
      // candidates when no requested language exists (quality-bar rule).
      const langs = [...new Set([...query.languages.map(toOfficialLanguage), 'en'])];
      params.set('languages', langs.join(','));
    }
    if (query.type === 'series') {
      if (query.season != null) params.set('season_number', String(query.season));
      if (query.episode != null) params.set('episode_number', String(query.episode));
    }
    // Official enum is movie|episode|all (upstream docs): `series` would 400
    // the request, and a 400 does NOT trigger the legacy fallback (only
    // 401/403 do) — the provider would silently return nothing for shows.
    params.set('type', query.type === 'series' ? 'episode' : 'movie');

    await this.throttle();
    const res = await request(
      `${API_BASE}/subtitles?${params.toString()}`,
      { headers: this.officialHeaders() },
      {
        proxyUrl: this.proxyUrl,
        signal: opts.signal,
        timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
    );

    if (res.status === 401 || res.status === 403) {
      log.warn('official API rejected credentials', { status: res.status });
      return null;
    }
    if (res.status === 429) {
      log.warn('official API rate limited', { status: res.status });
      return [];
    }
    if (res.status >= 500) {
      log.warn('official API server error', { status: res.status });
      return [];
    }
    if (!res.ok) {
      log.warn('official API request failed', { status: res.status });
      return [];
    }

    const body = (await res.json()) as { data?: OfficialEntry[] };
    const entries = Array.isArray(body.data) ? body.data : [];

    const out: SubtitleCandidate[] = [];
    let resolutions = 0;
    for (const entry of entries) {
      const attrs = entry.attributes;
      const file = attrs?.files?.[0];
      if (!attrs || !file) continue;

      let url = file.file_url ?? '';
      // Resolve missing links through POST /download, capped per search and
      // skipped entirely once the caller's deadline signal has fired.
      if (
        !url &&
        file.file_id != null &&
        resolutions < MAX_LINK_RESOLUTIONS &&
        opts.signal?.aborted !== true
      ) {
        resolutions += 1;
        url = (await this.resolveDownload(file.file_id, opts)) ?? '';
      }
      // Without a fetchable URL Stremio cannot use the candidate at all.
      if (!url) continue;

      out.push({
        provider: this.name,
        id: `os-${entry.id ?? file.file_id ?? 'unknown'}`,
        language: attrs.language === 'pb' ? 'pob' : (normalizeLanguage(attrs.language) ?? 'eng'),
        url,
        release: attrs.release,
        fileName: file.file_name,
        format: formatOf(file.file_name) as SubtitleFormat,
        downloads: attrs.download_count,
        hearingImpaired: attrs.hearing_impaired,
        trusted: attrs.trusted,
      });
    }
    log.info('official search complete', { count: out.length });
    return out;
  }

  /** POST /download {file_id} -> {link}; cached for 5 minutes per file id. */
  private async resolveDownload(fileId: number, opts: SearchOptions): Promise<string | null> {
    const key = String(fileId);
    const cached = this.links.get(key);
    if (cached) {
      if (cached.expiresAt > Date.now()) return cached.link;
      this.links.delete(key);
    }

    await this.throttle();
    const res = await request(
      `${API_BASE}/download`,
      {
        method: 'POST',
        headers: {
          ...this.officialHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ file_id: fileId }),
      },
      {
        proxyUrl: this.proxyUrl,
        signal: opts.signal,
        timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
    );
    if (!res.ok) {
      log.warn('download link resolution failed', { status: res.status, fileId });
      return null;
    }
    const body = (await res.json()) as { link?: string };
    if (!body.link) return null;
    this.links.set(key, { link: body.link, expiresAt: Date.now() + LINK_TTL_MS });
    return body.link;
  }

  /**
   * Legacy REST fallback. Path building replicates the reference: episode
   * searches carry /episode-<ep>/imdbid-<n>/season-<s>, and the
   * /sublanguageid-<canonical> segment appears only for a single requested
   * language. Never proxied — regional blocking is accepted as-is.
   */
  private async searchLegacy(query: SearchQuery, opts: SearchOptions): Promise<SubtitleCandidate[]> {
    const numeric = (query.imdbId as string).replace(/^tt/, '');
    let path: string;
    if (query.season != null && query.episode != null) {
      path = `/search/episode-${query.episode}/imdbid-${numeric}/season-${query.season}`;
    } else {
      path = `/search/imdbid-${numeric}`;
    }
    if (query.languages.length === 1) {
      const single = normalizeLanguage(query.languages[0]);
      if (single) path += `/sublanguageid-${single}`;
    }

    await this.throttle();
    const res = await request(
      `${LEGACY_BASE}${path}`,
      {
        headers: {
          'X-User-Agent': LEGACY_USER_AGENT,
          Accept: 'application/json',
        },
      },
      { signal: opts.signal, timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS },
    );
    if (!res.ok) {
      log.warn('legacy API request failed', { status: res.status });
      return [];
    }
    const body: unknown = await res.json();
    if (!Array.isArray(body)) return [];

    const out: SubtitleCandidate[] = [];
    for (const entry of body as LegacyEntry[]) {
      if (!entry || typeof entry !== 'object') continue;
      const fileId = entry.IDSubtitleFile;
      // Reference uses `||`: an empty SubDownloadLink still hits the fallback.
      const url =
        entry.SubDownloadLink ||
        (fileId != null ? `${DL_FALLBACK}/${fileId}` : undefined);
      if (!url) continue;
      out.push({
        provider: this.name,
        id: `os-${entry.IDSubtitle ?? fileId ?? 'unknown'}`,
        url,
        language: normalizeLanguage(entry.ISO639) ?? 'eng',
        fileName: entry.SubFileName,
        format: legacyFormat(entry.SubFormat),
        release: entry.MovieReleaseName,
      });
    }
    log.info('legacy search complete', { count: out.length });
    return out;
  }

  private officialHeaders(): Record<string, string> {
    return {
      'Api-Key': this.apiKey as string,
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    };
  }
}
