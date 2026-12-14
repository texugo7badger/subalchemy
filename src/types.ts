/**
 * Shared domain types for SubAlchemy.
 *
 * Identifiers and comments stay in English; user-facing copy lives in the UI
 * layer (pt-BR). Keep this file dependency-free so every layer can import it.
 */

export type RuntimeMode = 'desktop' | 'server';

export type SubtitleFormat = 'srt' | 'vtt' | 'ass' | 'ssa' | 'zip' | 'xz' | 'gz' | 'unknown';

export type MediaType = 'movie' | 'series';

/** Normalized request coming from a Stremio subtitles resource handler. */
export interface SearchQuery {
  /** IMDb id, e.g. `tt0944947`. */
  imdbId?: string;
  /** TMDB id when the request carries one. */
  tmdbId?: string;
  /** Kitsu id for anime catalogs. */
  kitsuId?: string;
  type: MediaType;
  season?: number;
  episode?: number;
  /** Release/year hints used by the matcher. */
  title?: string;
  year?: number;
  /** Canonical ISO 639-2/B codes requested by the user (`pob`, `ptg`, `eng`...). */
  languages: string[];
}

/** A raw subtitle hit as returned by a provider, before conversion. */
export interface SubtitleCandidate {
  provider: string;
  /** Provider-local identifier (file id, hash, download token). */
  id: string;
  /** Canonical language code, e.g. `pob`. */
  language: string;
  /** Direct download URL (https only). */
  url: string;
  title?: string;
  release?: string;
  format?: SubtitleFormat;
  /** Matching score computed by the ranking layer (0–100). */
  score?: number;
  downloads?: number;
  hearingImpaired?: boolean;
  trusted?: boolean;
  /** Provider-reported file name, used for episode matching. */
  fileName?: string;
  /**
   * Provenance tag for providers that mix several upstream paths (e.g.
   * `legacy-imdb` vs `legacy-title-fallback`). Carried through to the matcher
   * so path-specific guards can run without changing provider identity.
   */
  source?: string;
}

/** How a candidate was normalized into clean SRT. */
export interface ConversionMeta {
  sourceFormat: SubtitleFormat;
  /** Detected source encoding, e.g. `utf-8`, `windows-1252`. */
  encoding: string;
  converted: boolean;
  cueCount: number;
  firstCueMs: number;
  durationMs: number;
  /** Non-fatal notes (ad lines stripped, overlapping cues fixed...). */
  warnings: string[];
}

/** A converted, TV-safe subtitle entry exposed through the addon. */
export interface SubtitleResult {
  /** Stable id derived from provider + language + candidate id. */
  id: string;
  language: string;
  languageName: string;
  provider: string;
  /** Absolute or root-relative URL Stremio/players can fetch. */
  url: string;
  mimeType: string;
  /** Final ranking score (0–100). */
  score: number;
  meta?: ConversionMeta;
}

/** User-supplied configuration (API keys + preferences). Never logged raw. */
export interface UserConfig {
  languages: string[];
  subdlApiKey?: string;
  subsourceApiKey?: string;
  wyzieApiKey?: string;
  osApiKey?: string;
  allowLegacy?: boolean;
}

/** Live status for one subtitle provider. */
export interface ProviderHealth {
  id: string;
  name: string;
  ok: boolean;
  latencyMs?: number;
  lastError?: string;
  checkedAt?: string;
  /** Whether the adapter is configured/registered (missing key = false). */
  enabled?: boolean;
  /** Circuit-breaker extras maintained by the provider manager. */
  failures?: number;
  breaker?: 'closed' | 'open' | 'half-open';
  lastSuccessAt?: number;
}

/** Fully resolved runtime environment. Built once at boot by config/env.ts. */
export interface AppEnv {
  mode: RuntimeMode;
  port: number;
  host: string;
  /** Public base URL without trailing slash, when deployed behind a proxy. */
  baseUrl?: string;
  dataDir: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  providerDeadlineMs: number;
  requestDeadlineMs: number;
  rateLimitPerMin: number;
  maxSubBytes: number;
  /** 1 = allow legacy OpenSubtitles REST on desktop, 0 = API-only. */
  osAllowLegacy: 0 | 1;
  encryptionKey?: string;
  osApiKey?: string;
  osProxyUrl?: string;
  subdlApiKey?: string;
  subsourceApiKey?: string;
  wyzieApiKey?: string;
  /** Whether the CLI should open the browser after boot. */
  openBrowser: boolean;
  /** Advertise LAN URLs in the banner. */
  lan: boolean;
  /** 1 = trust X-Forwarded-* only behind Vercel or SA_TRUST_PROXY=1. */
  trustProxy: 0 | 1;
  /** 1 = inbound Host/Origin guard on; SA_HOST_GUARD=0 is the escape hatch. */
  hostGuard: 0 | 1;
  /** Extra allowed Host names (SA_ALLOWED_HOSTS + Vercel deployment hosts). */
  allowedHosts: string[];
  /** Config store TTL and total file cap (SA-3). */
  configTtlMs: number;
  configMaxFiles: number;
}

/** Extra boot facts the HTTP layer needs but that are not env-derived. */
export interface AppMeta {
  startedAt: number;
  /** `bun` in source mode, `binary` when compiled. */
  runtime: 'bun' | 'binary';
}
