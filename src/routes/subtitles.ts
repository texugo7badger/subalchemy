/**
 * Stremio subtitles resource.
 *
 * Flow: parse the Stremio id -> fetch meta (Cinemeta/Kitsu) -> normalize the
 * requested languages (max 3) -> fan out to the provider manager -> convert
 * candidates to clean SRT (cap 30 attempts per language, bounded by an
 * overall deadline) -> hard-reject + rank + pick the best per language ->
 * persist and emit Stremio `{ id, url, lang, name }` rows.
 *
 * Never throws to the client: a failed wave degrades to an empty list.
 * Logs carry decisions and counts only — never URLs, keys or cookies.
 */

import type { Context } from 'hono';
import type { AppHono, RouteDeps } from '../route-hub';
import { configFingerprint, decodeConfig } from '../config/configCodec';
import { APP_NAME } from '../config/constants';
import { resolveAllowLegacy } from '../config/userConfig';
import { convertToSrt, type ConvertResult } from '../converters';
import { applySelect, languageMatches } from '../matching';
import { capRequestedLanguages, iso6391, stremioLang } from '../matching/languages';
import type { SelectionRejection, SelectedSubtitle } from '../matching/select';
import type { MatchCandidate } from '../matching/score';
import { finalizeServed, type ServingVariant } from '../matching/serving';
import { getCinemetaMeta } from '../meta/cinemeta';
import { getKitsuTitle } from '../meta/kitsu';
import { createProviderManager, redactUrl } from '../providers';
import type { ProviderManager } from '../providers/manager';
import type { SubtitleStore } from '../store/subtitleStore';
import type {
  AppEnv,
  ConversionMeta,
  MediaType,
  SearchQuery,
  SubtitleCandidate,
  SubtitleFormat,
  UserConfig,
} from '../types';
import { applyCors, jsonError, preflight, requestBaseUrl, stripJsonSuffix } from './http';

const MAX_PER_LANGUAGE = 30;
const CONVERT_CONCURRENCY = 10;
const CONVERT_TIMEOUT_MS = 8_000;
const CONVERT_BUDGET_MS = 12_000;
const POOL_LIMIT = 8;

export interface SubtitleServices {
  store: SubtitleStore;
  managers: ProviderPool;
}

/** One manager per credential fingerprint, so breakers/caches survive
 *  requests without creating a manager per call and without retaining keys. */
export class ProviderPool {
  private readonly managers = new Map<string, ProviderManager>();

  constructor(
    private readonly env: AppEnv,
    private readonly limit: number = POOL_LIMIT,
  ) {}

  get(config: UserConfig | null): ProviderManager {
    const fingerprint = configFingerprint(config);
    const existing = this.managers.get(fingerprint);
    if (existing) {
      this.managers.delete(fingerprint);
      this.managers.set(fingerprint, existing);
      return existing;
    }

    const merged: AppEnv = { ...this.env };
    if (config?.osApiKey) merged.osApiKey = config.osApiKey;
    if (config?.subdlApiKey) merged.subdlApiKey = config.subdlApiKey;
    if (config?.subsourceApiKey) merged.subsourceApiKey = config.subsourceApiKey;
    if (config?.wyzieApiKey) merged.wyzieApiKey = config.wyzieApiKey;
    merged.osAllowLegacy = resolveAllowLegacy(config, {
      mode: merged.mode,
      hasApiKey: Boolean(merged.osApiKey),
      envAllowLegacy: merged.osAllowLegacy === 1,
    })
      ? 1
      : 0;

    const manager = createProviderManager(merged);
    this.managers.set(fingerprint, manager);
    while (this.managers.size > this.limit) {
      const oldest = this.managers.keys().next();
      if (oldest.done) break;
      this.managers.delete(oldest.value);
    }
    return manager;
  }
}

export interface ParsedMediaId {
  imdbId?: string;
  kitsuId?: string;
  season?: number;
  episode?: number;
}

interface ExtraHints {
  release?: string;
}

interface Converted {
  source: SubtitleCandidate;
  srt: string;
  meta: ConversionMeta;
}

interface AddonSubtitle {
  id: string;
  url: string;
  lang: string;
  name: string;
}

const IMDB_RE = /^(tt\d{5,10})(?::(\d{1,4}):(\d{1,4}))?$/i;
// Stremio's Kitsu ids arrive in four shapes:
//   kitsu:<id>                 seasonless series/movie (title-only search)
//   kitsu:<id>:<episode>       seasonless series, episode implies season 1
//   kitsu:<id>:<season>:<ep>   explicit season/episode
//   kitsu-<id>                 legacy dash form, same as the bare form
// The id is always numeric; anything else fails the regex (never throws).
const KITSU_RE = /^kitsu(?:[-:](\d{1,10}))(?::(\d{1,4}))?(?::(\d{1,4}))?$/i;

function toIndex(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= 9_999 ? value : undefined;
}

/** Exported for tests: parse a Stremio id into IMDb/Kitsu + season/episode. */
export function parseMediaId(type: MediaType, id: string): ParsedMediaId | null {
  const imdb = IMDB_RE.exec(id);
  if (imdb) {
    const base = imdb[1];
    if (!base) return null;
    const parsed: ParsedMediaId = { imdbId: base.toLowerCase() };
    if (type === 'series') {
      const season = toIndex(imdb[2]);
      const episode = toIndex(imdb[3]);
      if (season !== undefined) parsed.season = season;
      if (episode !== undefined) parsed.episode = episode;
    }
    return parsed;
  }

  const kitsu = KITSU_RE.exec(id);
  if (kitsu) {
    const base = kitsu[1];
    if (!base) return null;
    const parsed: ParsedMediaId = { kitsuId: base };
    if (type === 'series') {
      const first = toIndex(kitsu[2]);
      const second = toIndex(kitsu[3]);
      if (first !== undefined && second !== undefined) {
        // kitsu:<id>:<season>:<episode>
        parsed.season = first;
        parsed.episode = second;
      } else if (first !== undefined) {
        // kitsu:<id>:<episode> — seasonless anime catalog.
        parsed.season = 1;
        parsed.episode = first;
      }
      // No trailing numbers: a seasonless series. Leave both undefined so the
      // provider layer searches by title instead of inventing episode 1.
    }
    return parsed;
  }

  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseExtra(raw: string | undefined): ExtraHints {
  if (!raw) return {};
  const params = new URLSearchParams(stripJsonSuffix(raw));
  const filename = params.get('filename') ?? params.get('name');
  if (!filename) return {};
  const base = safeDecode(filename).split('/').pop() ?? filename;
  const release = base.replace(/\.(?:mkv|mp4|avi|mov|m4v|webm|ts)$/i, '').trim();
  return release ? { release } : {};
}

function candidatePriority(sub: SubtitleCandidate): number {
  let score = 0;
  if (sub.trusted) score += 2_000_000;
  score += Math.min(sub.downloads ?? 0, 1_000_000);
  if (sub.format && sub.format !== 'unknown') score += 10_000;
  if (sub.url.startsWith('https://')) score += 1_000;
  return score;
}

/**
 * Order candidates once, then walk the requested languages in priority order,
 * keeping at most 30 attempts per language and never reusing a candidate.
 */
function orderCandidates(
  candidates: SubtitleCandidate[],
  requested: string[],
): SubtitleCandidate[] {
  const sorted = [...candidates].sort((a, b) => candidatePriority(b) - candidatePriority(a));
  const out: SubtitleCandidate[] = [];
  const seen = new Set<SubtitleCandidate>();
  for (const language of requested) {
    let count = 0;
    for (const candidate of sorted) {
      if (count >= MAX_PER_LANGUAGE) break;
      if (seen.has(candidate)) continue;
      if (!languageMatches(candidate.language, language)) continue;
      seen.add(candidate);
      out.push(candidate);
      count += 1;
    }
  }
  return out;
}

/**
 * Bucket hard rejections for the one-line resolver log. Reasons are emitted by
 * `shouldHardReject` with stable prefixes; anything unknown lands in `other`
 * so a new gate is visible in the log instead of silently uncounted.
 */
export function rejectReasonBuckets(
  rejected: readonly SelectionRejection[],
): Record<'titleMismatch' | 'episode' | 'duration' | 'offset' | 'cues' | 'other', number> {
  const buckets = { titleMismatch: 0, episode: 0, duration: 0, offset: 0, cues: 0, other: 0 };
  for (const row of rejected) {
    const reason = row.reason;
    if (reason.startsWith('title mismatch')) buckets.titleMismatch += 1;
    else if (reason.startsWith('episode mismatch')) buckets.episode += 1;
    else if (reason.startsWith('first cue')) buckets.offset += 1;
    else if (reason.startsWith('duration ratio')) buckets.duration += 1;
    else if (reason.includes('cue(s) <')) buckets.cues += 1;
    else if (/duration </.test(reason)) buckets.duration += 1;
    else buckets.other += 1;
  }
  return buckets;
}

interface ConvertManyOptions {
  deadline: number;
  expectedDurationMs?: number;
  maxBytes: number;
  timeoutMs: number;
  concurrency?: number;
}

/**
 * Superset of the converter option shapes across engine iterations. Passing
 * a typed variable (not an object literal) keeps this call site assignable
 * whether the converter exposes timeoutMs/expectedDurationMs or
 * expectedRuntimeMs/format/fileName.
 */
interface ConversionOptionsLike {
  timeoutMs?: number;
  maxBytes?: number;
  expectedDurationMs?: number;
  expectedRuntimeMs?: number;
  format?: SubtitleFormat;
  fileName?: string;
}

async function convertMany(
  list: SubtitleCandidate[],
  opts: ConvertManyOptions,
): Promise<Converted[]> {
  const workers = Math.min(opts.concurrency ?? CONVERT_CONCURRENCY, list.length);
  if (workers <= 0) return [];
  const out: Converted[] = [];
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      if (Date.now() >= opts.deadline) return;
      const index = cursor;
      cursor += 1;
      if (index >= list.length) return;
      const source = list[index];
      if (!source) return;
      const conversionOptions: ConversionOptionsLike = {
        timeoutMs: Math.max(1_500, Math.min(opts.timeoutMs, opts.deadline - Date.now())),
        maxBytes: opts.maxBytes,
        format: source.format,
        fileName: source.fileName,
      };
      if (opts.expectedDurationMs !== undefined) {
        conversionOptions.expectedDurationMs = opts.expectedDurationMs;
        conversionOptions.expectedRuntimeMs = opts.expectedDurationMs;
      }
      const result: ConvertResult | null = await convertToSrt(source, conversionOptions);
      if (result) out.push({ source, srt: result.srt, meta: result.meta });
    }
  };

  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

function subtitleName(language: string, quality: string, fallback: boolean): string {
  const label = iso6391(language).toUpperCase();
  const tags = [quality];
  if (fallback) tags.push('fallback');
  return `${APP_NAME} [${label}] · ${tags.join(' · ')}`;
}

async function handleSubtitles(
  c: Context,
  deps: RouteDeps,
  services: SubtitleServices,
  configRaw: string | undefined,
  extraRaw: string | undefined,
): Promise<Response> {
  applyCors(c);
  c.header('Cache-Control', 'public, max-age=60');
  const empty = { subtitles: [] as AddonSubtitle[], cacheMaxAge: 60 };

  try {
    const typeRaw = c.req.param('type') ?? '';
    if (typeRaw !== 'movie' && typeRaw !== 'series') {
      return jsonError(c, 400, 'bad_request', 'Tipo de mídia inválido.');
    }
    const type: MediaType = typeRaw;
    const rawId = stripJsonSuffix(c.req.param('id') ?? '');
    const parsed = parseMediaId(type, rawId);
    if (!parsed) return c.json(empty);
    // IMDb series need a concrete episode. Kitsu series may legitimately be
    // seasonless (`kitsu:<id>`); the provider layer then searches by title,
    // which is the only keyless path OpenSubtitles offers for anime.
    const seriesNeedsEpisode =
      type === 'series' &&
      parsed.kitsuId === undefined &&
      (parsed.season === undefined || parsed.episode === undefined);
    if (seriesNeedsEpisode) {
      deps.logger.info('subtitles_missing_episode', { id: rawId, type });
      return c.json(empty);
    }

    const config = configRaw ? decodeConfig(configRaw, deps.env.encryptionKey) : null;
    const requested = capRequestedLanguages(config?.languages, 3);
    const extra = parseExtra(extraRaw);

    let title: string | undefined;
    let year: number | undefined;
    let runtimeSec: number | null = null;
    if (parsed.imdbId) {
      const meta = await getCinemetaMeta(parsed.imdbId, type);
      if (meta) {
        title = meta.name ?? undefined;
        year = meta.year ?? undefined;
        runtimeSec = meta.runtimeMin ? meta.runtimeMin * 60 : null;
      }
    } else if (parsed.kitsuId) {
      title = (await getKitsuTitle(parsed.kitsuId)) ?? undefined;
    }
    if (!title && extra.release) title = extra.release;

    const query: SearchQuery = { type, languages: requested };
    // Kitsu requests carry only kitsuId at this layer: IMDb-only providers
    // (SubDL) short-circuit on a missing imdbId instead of erroring, while
    // title-based providers (OpenSubtitles legacy, AnimeTosho, SubSource,
    // Wyzie) search the canonical title resolved above.
    if (parsed.imdbId) query.imdbId = parsed.imdbId;
    if (parsed.kitsuId) query.kitsuId = parsed.kitsuId;
    if (parsed.season !== undefined) query.season = parsed.season;
    if (parsed.episode !== undefined) query.episode = parsed.episode;
    if (title) query.title = title;
    if (year !== undefined) query.year = year;

    const manager = services.managers.get(config);
    // English rides along as a fallback candidate pool only; selectBest emits
    // it solely when no requested language produced a result. The manager caps
    // requests at 3 languages, so only append English when a slot is free.
    const candidateLanguages =
      requested.includes('eng') || requested.length >= 3 ? requested : [...requested, 'eng'];
    const found = await manager.searchAll({ ...query, languages: candidateLanguages });
    const ordered = orderCandidates(found.subtitles, candidateLanguages);

    const deadline =
      Date.now() + Math.max(2_000, Math.min(CONVERT_BUDGET_MS, deps.env.requestDeadlineMs - 1_000));
    const converted = await convertMany(ordered, {
      deadline,
      expectedDurationMs: runtimeSec ? runtimeSec * 1_000 : undefined,
      maxBytes: deps.env.maxSubBytes,
      timeoutMs: CONVERT_TIMEOUT_MS,
    });

    const match: MatchCandidate[] = [];
    const byCandidate = new Map<MatchCandidate, Converted>();
    for (const item of converted) {
      const candidate: MatchCandidate = {
        provider: item.source.provider,
        id: item.source.id,
        language: item.source.language,
        url: item.source.url,
        release: item.source.release,
        releaseName: item.source.release,
        fileName: item.source.fileName,
        source: item.source.source,
        format: item.meta.sourceFormat,
        hearingImpaired: item.source.hearingImpaired,
        retimed: item.meta.warnings.some((warning) => warning.startsWith('retimed:')),
        score: item.source.score,
        validation: item.meta,
      };
      match.push(candidate);
      byCandidate.set(candidate, item);
    }

    const selection = applySelect(
      {
        title,
        year,
        season: parsed.season,
        episode: parsed.episode,
        runtimeSec,
        type,
        release: extra.release,
      },
      requested,
      match,
    );

    const baseUrl = requestBaseUrl(c, deps.env.baseUrl, deps.env.trustProxy === 1);
    const subtitles: AddonSubtitle[] = [];

    // Collapse user-indistinguishable rows (same Stremio language + same
    // release, or same source URL) and fix the order before persisting, so
    // discarded duplicates never reach the store and repeated requests emit
    // the exact same list.
    interface ServedSelection extends ServingVariant {
      selected: SelectedSubtitle;
      converted: Converted;
    }
    const served: ServedSelection[] = [];
    for (const selected of selection.results) {
      const convertedItem = byCandidate.get(selected.candidate);
      if (!convertedItem) continue;
      const release =
        selected.candidate.release ??
        selected.candidate.releaseName ??
        selected.candidate.fileName ??
        undefined;
      served.push({
        language: selected.language,
        name: subtitleName(selected.language, selected.quality, selected.fallback),
        release,
        url: typeof selected.candidate.url === 'string' ? selected.candidate.url : '',
        score: selected.score,
        selected,
        converted: convertedItem,
      });
    }

    for (const row of finalizeServed(served, requested)) {
      const { selected, converted: convertedItem } = row;
      const candidateId =
        typeof selected.candidate.id === 'string' ? selected.candidate.id : undefined;
      const release =
        selected.candidate.release ?? selected.candidate.releaseName ?? undefined;
      const stored = services.store.put({
        provider: selected.source,
        language: selected.language,
        languageName: selected.languageName,
        candidateId,
        release,
        srt: convertedItem.srt,
        score: selected.score,
        quality: selected.quality,
        cueCount: selected.cueCount ?? convertedItem.meta.cueCount,
        durationMs: convertedItem.meta.durationMs,
        firstCueMs: convertedItem.meta.firstCueMs,
        sourceFormat: convertedItem.meta.sourceFormat,
      });
      const lang = stremioLang(selected.language);
      subtitles.push({
        id: stored.id,
        url: `${baseUrl}/srt/${stored.id}.srt`,
        lang,
        name: subtitleName(selected.language, selected.quality, selected.fallback),
      });
    }

    deps.logger.info('subtitles_resolved', {
      id: rawId,
      type,
      languages: requested.join(','),
      providers: found.providerHealth.filter((row) => row.ok).length,
      providerFailures: found.providerHealth
        .filter((row) => !row.ok)
        .map((row) => row.id)
        .join(','),
      candidates: found.subtitles.length,
      attempted: ordered.length,
      converted: converted.length,
      rejected: selection.rejected.length,
      rejectReasons: rejectReasonBuckets(selection.rejected),
      selected: subtitles.map((row) => `${row.lang}:${row.id}`).join(','),
    });

    return c.json({ subtitles, cacheMaxAge: 60 });
  } catch (error) {
    deps.logger.warn('subtitles_failed', {
      error: redactUrl(error instanceof Error ? error.message : String(error)),
    });
    return c.json(empty);
  }
}

export function registerSubtitleRoutes(
  app: AppHono,
  deps: RouteDeps,
  services: SubtitleServices,
): void {
  app.get('/subtitles/:type/:id', (c) => handleSubtitles(c, deps, services, undefined, undefined));
  app.get('/subtitles/:type/:id/:extra', (c) =>
    handleSubtitles(c, deps, services, undefined, c.req.param('extra')),
  );
  app.get('/:config/subtitles/:type/:id', (c) =>
    handleSubtitles(c, deps, services, c.req.param('config'), undefined),
  );
  app.get('/:config/subtitles/:type/:id/:extra', (c) =>
    handleSubtitles(c, deps, services, c.req.param('config'), c.req.param('extra')),
  );

  app.options('/subtitles/:type/:id', preflight);
  app.options('/subtitles/:type/:id/:extra', preflight);
  app.options('/:config/subtitles/:type/:id', preflight);
  app.options('/:config/subtitles/:type/:id/:extra', preflight);
}
