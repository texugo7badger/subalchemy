/**
 * OpenSubtitles provider.
 *
 * PRIMARY: official API v1 (api.opensubtitles.com/api/v1) authenticated with
 * an Api-Key header. Entries that carry no file_url get their link resolved
 * through POST /download (cached 5 minutes, at most 8 resolutions per search).
 * LEGACY: rest.opensubtitles.org with the public VLSub header, used only when
 * there is no key OR the official API answers 401/403, and allowLegacy is on.
 * Sources without an IMDb id (Kitsu) are searched by title through the same
 * legacy base (`/search/query-<slug>` / `/search/episode-<n>/query-<slug>`),
 * because the official API has no keyless title endpoint.
 * No hardcoded proxy: the optional cfg.proxyUrl / OS_PROXY_URL travels through
 * request(); legacy calls never use a proxy. One shared 1 req / 1.1s throttle
 * gates every upstream call. search() never throws.
 */

import { USER_AGENT } from '../config/constants';
import { createLogger } from '../logging/logger';
import { iso6391Basic, isSameLanguage, normalizeLanguage } from '../matching/languages';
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

/**
 * Legacy title-search slug: lowercase, accents stripped, every run of
 * non-alphanumeric characters collapsed to a single hyphen. Never percent-
 * encoded — rest.opensubtitles.org 302-redirects `%20` instead of searching.
 */
export function slugifyTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Map a legacy `ISO639` value onto the variant the user requested, so a `pob`
 * request returns `pob` (not bare `pt`). Legacy reports Brazilian Portuguese
 * as any of `pob`, `pt-br`, `pt` or `por`; all of those resolve to the
 * requested variant via the shared language matcher.
 */
export function mapLegacyLanguage(iso: string | undefined, requested: readonly string[] = []): string {
  // The legacy index reports Brazilian Portuguese as bare `pb` (VLSub code),
  // which the shared matcher does not alias. Canonicalise it here — provider
  // local, no change to the matching module — so the row is usable and the
  // fallback trigger can see that a requested `pob` is already satisfied.
  const source = typeof iso === 'string' && iso.toLowerCase() === 'pb' ? 'pob' : iso;
  const canonical = normalizeLanguage(source);
  if (!canonical) return 'eng';
  for (const code of requested) {
    if (isSameLanguage(canonical, code)) return normalizeLanguage(code) ?? code;
  }
  return canonical;
}

/**
 * Legacy REST path for a query. IMDb ids keep the historical imdbid paths;
 * sources without an IMDb id (Kitsu) use the title query instead. The
 * `/sublanguageid-<lang>` segment is emitted only for a single language.
 * Returns null when the query carries neither an IMDb id nor a usable title.
 */
export function buildLegacyPath(query: SearchQuery): string | null {
  const single = query.languages.length === 1 ? normalizeLanguage(query.languages[0]) : null;

  if (query.imdbId) {
    const numeric = query.imdbId.replace(/^tt/, '');
    const path =
      query.season != null && query.episode != null
        ? `/search/episode-${query.episode}/imdbid-${numeric}/season-${query.season}`
        : `/search/imdbid-${numeric}`;
    return single ? `${path}/sublanguageid-${single}` : path;
  }

  if (query.title) {
    const slug = slugifyTitle(query.title);
    if (!slug) return null;
    const path =
      query.episode != null
        ? `/search/episode-${query.episode}/query-${slug}`
        : `/search/query-${slug}`;
    return single ? `${path}/sublanguageid-${single}` : path;
  }

  return null;
}

/**
 * Legacy title-search path used as a FALLBACK when the IMDb path finds
 * nothing usable. Newer series often have no episode-linked IMDb rows in the
 * legacy index, while the title query returns everything. The season segment
 * is emitted only when both season and episode are known (that is the shape
 * the API accepts); otherwise the plain `query-<slug>` path is used. No
 * `sublanguageid` segment: the fallback wants the full language spread so the
 * matcher can pick the requested variant. Returns null without a usable title.
 */
export function buildLegacyTitlePath(query: SearchQuery): string | null {
  if (typeof query.title !== 'string') return null;
  const slug = slugifyTitle(query.title);
  if (!slug) return null;
  if (query.season != null && query.episode != null) {
    return `/search/episode-${query.episode}/query-${slug}/season-${query.season}`;
  }
  return `/search/query-${slug}`;
}

/** Stable merge key: IDSubtitleFile first, then the entry id, then position. */
function legacyDedupeKey(entry: LegacyEntry, index: number): string {
  if (!entry || typeof entry !== 'object') return `row:${index}`;
  const fileId = entry.IDSubtitleFile;
  if (fileId != null && String(fileId).length > 0) return `file:${fileId}`;
  const id = entry.IDSubtitle;
  if (id != null && String(id).length > 0) return `sub:${id}`;
  return `row:${index}`;
}

/** Merge IMDb-path rows first, then title-path rows, dropping repeated files. */
function dedupeLegacyEntries(entries: readonly LegacyEntry[]): LegacyEntry[] {
  const seen = new Set<string>();
  const out: LegacyEntry[] = [];
  entries.forEach((entry, index) => {
    const key = legacyDedupeKey(entry, index);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  });
  return out;
}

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
      const hasImdb = typeof query.imdbId === 'string' && query.imdbId.length > 0;
      const hasTitle = typeof query.title === 'string' && query.title.trim().length > 0;
      if (!hasImdb && !hasTitle) return { subtitles: [] };
      // The official API only searches by IMDb id; title-only queries (Kitsu)
      // always take the legacy path below.
      if (this.apiKey && hasImdb) {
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
   * Legacy REST fallback. The IMDb path (`buildLegacyPath`) is tried first and
   * stays exactly as before — it is correct for movies. When it yields no
   * usable candidates, or none in a requested language, a title-scoped query
   * (`buildLegacyTitlePath`) runs second and the two sets are merged. This is
   * what recovers newer series (and pt-BR rows) that the IMDb index misses.
   * The second request spends only the caller's remaining budget and honours
   * the caller signal; a failed fallback never discards IMDb results.
   * Never proxied — regional blocking is accepted as-is.
   */
  private async searchLegacy(query: SearchQuery, opts: SearchOptions): Promise<SubtitleCandidate[]> {
    const primaryPath = buildLegacyPath(query);
    if (!primaryPath) return [];

    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;

    const primaryEntries = await this.fetchLegacy(primaryPath, opts);
    if (primaryEntries === null) return [];
    const primaryCandidates = this.toLegacyCandidates(
      primaryEntries,
      query.languages,
      'legacy-imdb',
    );

    const titlePath = buildLegacyTitlePath(query);
    const needsFallback =
      primaryCandidates.length === 0 ||
      !primaryCandidates.some((candidate) =>
        query.languages.some((language) => isSameLanguage(candidate.language, language)),
      );
    const canFallback =
      needsFallback &&
      titlePath !== null &&
      titlePath !== primaryPath &&
      opts.signal?.aborted !== true;

    let fallbackEntries: LegacyEntry[] | null = null;
    let queryCount = 0;
    let fallbackRan = false;

    if (canFallback && titlePath !== null) {
      try {
        const fetched = await this.fetchLegacy(titlePath, opts, deadline);
        if (fetched !== null) {
          fallbackEntries = fetched;
          fallbackRan = true;
          queryCount = this.toLegacyCandidates(
            fetched,
            query.languages,
            'legacy-title-fallback',
          ).length;
        } else {
          log.warn('legacy title fallback skipped', { reason: 'budget' });
        }
      } catch (err) {
        // A broken fallback must never turn useful IMDb rows into an empty list.
        log.warn('legacy title fallback failed', { error: sanitizeError(err) });
      }
    }

    // Merge by file id with primary rows first (unchanged), then tag each
    // surviving row with the path that produced it. `dedupeLegacyEntries`
    // keeps the first occurrence, so object identity tells us the origin.
    let out = primaryCandidates;
    if (fallbackRan && fallbackEntries !== null) {
      const primarySet = new Set<LegacyEntry>(primaryEntries);
      const merged = dedupeLegacyEntries([...primaryEntries, ...fallbackEntries]);
      out = [
        ...this.toLegacyCandidates(
          merged.filter((entry) => primarySet.has(entry)),
          query.languages,
          'legacy-imdb',
        ),
        ...this.toLegacyCandidates(
          merged.filter((entry) => !primarySet.has(entry)),
          query.languages,
          'legacy-title-fallback',
        ),
      ];
    }
    const path = fallbackRan && query.imdbId ? 'imdb+query' : query.imdbId ? 'imdb' : 'query';
    log.info('legacy search complete', {
      path,
      primaryCount: primaryCandidates.length,
      queryCount,
      count: out.length,
    });
    return out;
  }

  /**
   * One legacy GET. Returns null on transport failure, non-2xx or a non-array
   * body so the caller can distinguish "nothing there" from "did not run".
   * When `deadline` is set (fallback call) the request gets only the remaining
   * budget, never a fresh full timeout.
   */
  private async fetchLegacy(
    path: string,
    opts: SearchOptions,
    deadline?: number,
  ): Promise<LegacyEntry[] | null> {
    await this.throttle();
    let timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (deadline != null) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      timeoutMs = remaining;
    }
    const res = await request(
      `${LEGACY_BASE}${path}`,
      {
        headers: {
          'X-User-Agent': LEGACY_USER_AGENT,
          Accept: 'application/json',
        },
      },
      { signal: opts.signal, timeoutMs },
    );
    if (!res.ok) {
      log.warn('legacy API request failed', { status: res.status, path });
      return null;
    }
    const body: unknown = await res.json();
    if (!Array.isArray(body)) return null;
    return body as LegacyEntry[];
  }

  /** Map legacy rows onto the exact candidate shape the scorer consumes. */
  private toLegacyCandidates(
    entries: readonly LegacyEntry[],
    languages: readonly string[],
    source?: 'legacy-imdb' | 'legacy-title-fallback',
  ): SubtitleCandidate[] {
    const out: SubtitleCandidate[] = [];
    for (const entry of entries) {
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
        language: mapLegacyLanguage(entry.ISO639, languages),
        fileName: entry.SubFileName,
        format: legacyFormat(entry.SubFormat),
        release: entry.MovieReleaseName,
        ...(source ? { source } : {}),
      });
    }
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
