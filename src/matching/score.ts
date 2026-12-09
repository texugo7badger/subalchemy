/**
 * Sync + quality scoring for subtitle candidates.
 *
 * Ported from the reference handler's `syncScore` / `shouldHardReject` with
 * the same dominance rule: the episode match contributes +5000 (exact),
 * 0 (neutral) or -10000 (wrong episode) so a wrong-episode subtitle can
 * never outrank a correct one, no matter how good its offset or duration.
 * Everything else is a tiebreaker with explicit reasons for logs.
 */

import {
  detectEpisode,
  type EpisodeDetection,
  type EpisodeMatchScore,
} from './episode';

/** Symptomatic of status codes; kept internal to the matcher. */
export interface ValidationLike {
  cuesCount?: number;
  cueCount?: number;
  firstTimestampMs?: number;
  firstCueMs?: number;
  durationMs?: number;
}

/** Normalized validation facts the scorer actually consumes. */
export interface CandidateValidation {
  cuesCount: number;
  firstTimestampMs: number;
  durationMs: number;
}

/**
 * A provider hit as seen by the matcher. Both the reference field names
 * (`source`, `releaseName`) and the local `SubtitleCandidate` names
 * (`provider`, `release`, `fileName`) are accepted so later hops can pass
 * either shape without an adapter.
 */
export interface MatchCandidate {
  provider?: string;
  source?: string;
  id?: string;
  language?: string;
  url?: string;
  title?: string;
  release?: string;
  releaseName?: string;
  fileName?: string;
  format?: string;
  hearingImpaired?: boolean;
  /** Set by the retime stage; earns the +2 behavior-preserving bonus. */
  retimed?: boolean;
  /** Pre-computed provider ranking, used only when validation is absent. */
  score?: number;
  validation?: ValidationLike;
  /** ConversionMeta is structurally compatible with ValidationLike. */
  meta?: ValidationLike;
  [key: string]: unknown;
}

/** Media facts used to judge one candidate. */
export interface MatchContext {
  title?: string;
  year?: number;
  season?: number | null;
  episode?: number | null;
  /** Expected runtime in seconds (Cinemeta `runtime * 60`). */
  runtimeSec?: number | null;
  type?: 'movie' | 'series';
  /** Optional target release name; unlocks resolution/source/group overlap. */
  release?: string;
  resolution?: string;
  source?: string;
  group?: string;
}

/** Component weights, exposed for logs/tests under stable names. */
export interface ScoreParts {
  /** Episode-match contribution: +5000 exact, 0 neutral, -10000 wrong. */
  episode: number;
  offset: number;
  duration: number;
  provider: number;
  /** SDH/HI penalty (negative). */
  impairment: number;
  /** Release-tag overlap bonus (0..8). */
  tags: number;
  retime: number;
  episodeMatch: EpisodeMatchScore;
}

export interface ScoreBreakdown {
  /** Final score (alias of `total`, the name logs read). */
  score: number;
  total: number;
  /** Flat weights (reference-compatible names). */
  episodeBonus: number;
  offset: number;
  duration: number;
  provider: number;
  sdh: number;
  release: number;
  retime: number;
  episodeMatch: EpisodeMatchScore;
  reasons: string[];
  detection: EpisodeDetection;
  /** Nested view of the same weights. */
  breakdown: ScoreParts;
}

export interface Rejection {
  reject: boolean;
  reason: string | null;
}

export const EPISODE_EXACT_BONUS = 5000;
export const EPISODE_WRONG_PENALTY = -10000;
export const HARD_REJECT_OFFSET_MS = 180_000;
export const DURATION_MIN_RATIO = 0.45;
export const DURATION_MAX_RATIO = 1.3;
export const MIN_EPISODE_CUES = 5;
export const MIN_SUBTITLE_DURATION_MS = 60_000;

/** Canonical provider id (`provider` wins, then `source`). */
export function candidateProvider(candidate: MatchCandidate): string {
  const raw = candidate.provider ?? candidate.source ?? 'unknown';
  return String(raw).toLowerCase();
}

/** Best single release name for display and tag extraction. */
export function candidateReleaseName(candidate: MatchCandidate): string {
  return (
    candidate.releaseName ??
    candidate.release ??
    candidate.title ??
    candidate.fileName ??
    ''
  );
}

/** Every identifying string, for marker detection. */
export function candidateHaystack(candidate: MatchCandidate): string {
  const parts = [candidate.releaseName, candidate.release, candidate.title, candidate.fileName];
  return parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join(' ');
}

/** Normalize either `validation` or a ConversionMeta-shaped `meta`. */
export function resolveValidation(candidate: MatchCandidate): CandidateValidation | null {
  const raw = candidate.validation ?? candidate.meta;
  if (!raw) return null;
  const cuesCount = raw.cuesCount ?? raw.cueCount;
  const firstTimestampMs = raw.firstTimestampMs ?? raw.firstCueMs;
  const durationMs = raw.durationMs;
  if (
    typeof cuesCount !== 'number' ||
    typeof firstTimestampMs !== 'number' ||
    typeof durationMs !== 'number' ||
    !Number.isFinite(cuesCount) ||
    !Number.isFinite(firstTimestampMs) ||
    !Number.isFinite(durationMs)
  ) {
    return null;
  }
  return { cuesCount, firstTimestampMs, durationMs };
}

function normalizedTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

const TITLE_STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'with']);

/**
 * Stopwords ignored by the legacy title-identity gate. Wider than
 * `TITLE_STOPWORDS` on purpose: OpenSubtitles rows arrive in many languages,
 * and a request title must be compared against them without the articles
 * doing the matching.
 */
const TITLE_GATE_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on',
  'der', 'die', 'das', 'el', 'la', 'los', 'las',
  'de', 'da', 'do', 'du', 'le', 'les', 'un', 'une',
]);

/** Provenance tag that marks a row as coming from the legacy title search. */
const LEGACY_TITLE_FALLBACK_SOURCE = 'legacy-title-fallback';

/**
 * Fold a title or release name into comparable identity tokens: lowercase,
 * strip diacritics (NFD + combining marks), split on any non-alphanumeric,
 * drop stopwords, tokens shorter than 2 chars and pure numbers.
 */
export function titleIdentityTokens(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (token) =>
        token.length >= 2 && !TITLE_GATE_STOPWORDS.has(token) && !/^\d+$/.test(token),
    );
}

/**
 * Title-identity gate, scoped to the legacy title fallback only.
 *
 * That search matches the *episode number* more than the show, so it returns
 * other series' subtitles for the same SxxEyy. Reject when the request title
 * shares no significant token with the row. Skipped when the request title
 * yields no significant token (never over-reject) and never applied to
 * IMDb-linked rows, whose SxxEyy match is trustworthy.
 */
function isTitleMismatch(candidate: MatchCandidate, title: string | undefined): boolean {
  if (candidate.source !== LEGACY_TITLE_FALLBACK_SOURCE) return false;
  if (typeof title !== 'string' || title.trim().length === 0) return false;
  const wanted = titleIdentityTokens(title);
  if (wanted.length === 0) return false;
  const have = new Set(titleIdentityTokens(candidateHaystack(candidate)));
  return !wanted.some((token) => have.has(token));
}

const RESOLUTION_RE = /\b(2160p|1440p|1080p|720p|480p|4k)\b/i;
const SOURCE_RE = /\b(blu-?ray|bdrip|brrip|remux|web-?dl|web-?rip|web|hdtv|dvdrip|dvd)\b/i;

function normalizeResolution(value: string | undefined): string | null {
  if (!value) return null;
  const m = value.match(RESOLUTION_RE);
  if (!m?.[1]) return null;
  const r = m[1].toLowerCase();
  return r === '4k' ? '2160p' : r;
}

function normalizeSource(value: string | undefined): string | null {
  if (!value) return null;
  const m = value.match(SOURCE_RE);
  if (!m?.[1]) return null;
  return m[1].toLowerCase().replace(/-/g, '');
}

/** Last scene-style `-GROUP` token, ignoring resolutions and markers. */
function extractGroup(value: string | undefined): string | null {
  if (!value) return null;
  let out: string | null = null;
  for (const m of value.matchAll(/-([a-z0-9]{2,})/gi)) {
    const token = (m[1] ?? '').toLowerCase();
    if (!token || /^\d/.test(token)) continue;
    if (/^(e|ep)\d+$/.test(token)) continue;
    out = token;
  }
  return out;
}

interface TagOverlap {
  bonus: number;
  hits: string[];
}

/**
 * Release-tag agreement: title, year, resolution, source and group.
 * Weights sum to 8 so the bonus is capped exactly at +8.
 */
export function releaseTagOverlap(release: string, ctx: MatchContext): TagOverlap {
  if (!release) return { bonus: 0, hits: [] };
  const hits: string[] = [];
  let bonus = 0;
  const releaseTokens = new Set(normalizedTokens(release));

  if (ctx.title) {
    const titleTokens = normalizedTokens(ctx.title).filter(
      (t) => t.length >= 3 && !TITLE_STOPWORDS.has(t) && !/^\d+$/.test(t),
    );
    if (titleTokens.length > 0) {
      const matched = titleTokens.filter((t) => releaseTokens.has(t)).length;
      if (matched > 0) {
        bonus += (matched / titleTokens.length) * 3;
        hits.push('title');
      }
    }
  }

  if (typeof ctx.year === 'number') {
    const years = release.match(/\b(?:19|20)\d{2}\b/g) ?? [];
    if (years.some((y) => Number(y) === ctx.year)) {
      bonus += 1.5;
      hits.push('year');
    }
  }

  const wantedResolution = normalizeResolution(ctx.resolution) ?? normalizeResolution(ctx.release);
  const releaseResolution = normalizeResolution(release);
  if (wantedResolution && releaseResolution && wantedResolution === releaseResolution) {
    bonus += 1.5;
    hits.push('resolution');
  }

  const wantedSource = normalizeSource(ctx.source) ?? normalizeSource(ctx.release);
  const releaseSource = normalizeSource(release);
  if (wantedSource && releaseSource && wantedSource === releaseSource) {
    bonus += 1;
    hits.push('source');
  }

  const wantedGroup = (ctx.group ? ctx.group.toLowerCase() : extractGroup(ctx.release)) ?? null;
  const releaseGroup = extractGroup(release);
  if (wantedGroup && releaseGroup && wantedGroup === releaseGroup) {
    bonus += 1;
    hits.push('group');
  }

  return { bonus: Math.min(8, Number(bonus.toFixed(2))), hits };
}

/** Full score with a per-component breakdown. Pure; safe to log. */
export function scoreCandidate(
  candidate: MatchCandidate,
  ctx: MatchContext,
  validation: CandidateValidation | null = resolveValidation(candidate),
): ScoreBreakdown {
  const detection = detectEpisode(
    candidateHaystack(candidate),
    ctx.season ?? null,
    ctx.episode ?? null,
  );
  const episodeMatch = detection.score;
  const episodeBonus =
    episodeMatch === 2 ? EPISODE_EXACT_BONUS : episodeMatch === 0 ? EPISODE_WRONG_PENALTY : 0;

  const reasons: string[] = [`episode:${episodeMatch === 2 ? 'exact' : episodeMatch === 1 ? 'neutral' : 'wrong'}(${episodeBonus})`];

  let offset = 0;
  if (validation) {
    const offsetSec = validation.firstTimestampMs / 1000;
    const raw = Math.max(-50, (60 - Math.abs(offsetSec)) / 60);
    offset = raw * 30;
    reasons.push(`offset:${offset.toFixed(2)}(first=${Math.round(offsetSec)}s)`);
  } else {
    reasons.push('offset:unscored(no validation)');
  }

  let duration = 0;
  const expected = ctx.runtimeSec ?? null;
  if (validation && typeof expected === 'number' && expected > 0) {
    const ratio = validation.durationMs / 1000 / expected;
    if (ratio > DURATION_MAX_RATIO) {
      duration = -0.5 * 20;
      reasons.push(`duration:${duration.toFixed(2)}(ratio=${ratio.toFixed(2)} > ${DURATION_MAX_RATIO}, batch?)`);
    } else if (ratio < DURATION_MIN_RATIO) {
      duration = -0.3 * 20;
      reasons.push(`duration:${duration.toFixed(2)}(ratio=${ratio.toFixed(2)} < ${DURATION_MIN_RATIO}, short)`);
    } else {
      const value = Math.max(0, 1 - Math.abs(1 - ratio));
      duration = value * 20;
      reasons.push(`duration:${duration.toFixed(2)}(ratio=${ratio.toFixed(2)})`);
    }
  } else {
    reasons.push(validation ? 'duration:unscored(no runtime)' : 'duration:unscored(no validation)');
  }

  const providerId = candidateProvider(candidate);
  const provider = providerId.startsWith('opensubtitles')
    ? 0.3
    : providerId.startsWith('animetosho')
      ? 0.2
      : providerId.startsWith('subdl')
        ? 0.1
        : 0;
  if (provider !== 0) reasons.push(`provider:${provider.toFixed(2)}(${providerId})`);

  const lowerHaystack = candidateHaystack(candidate).toLowerCase();
  let sdh = 0;
  if (/\bsdh\b/.test(lowerHaystack) || lowerHaystack.includes('[sdh]')) {
    sdh = -0.3;
    reasons.push('sdh:-0.30');
  } else if (/\bhi\b/.test(lowerHaystack)) {
    sdh = -0.2;
    reasons.push('hi:-0.20');
  } else if (candidate.hearingImpaired === true) {
    sdh = -0.3;
    reasons.push('sdh:-0.30(flag)');
  }

  const overlap = releaseTagOverlap(candidateReleaseName(candidate), ctx);
  if (overlap.bonus > 0) {
    reasons.push(`release:+${overlap.bonus.toFixed(2)}(${overlap.hits.join(',')})`);
  }

  const retime = candidate.retimed === true ? 2 : 0;
  if (retime !== 0) reasons.push('retime:+2.00');

  const total =
    episodeBonus + offset + duration + provider + sdh + overlap.bonus + retime;

  return {
    score: total,
    total,
    episodeBonus,
    offset,
    duration,
    provider,
    sdh,
    release: overlap.bonus,
    retime,
    episodeMatch,
    reasons,
    detection,
    breakdown: {
      episode: episodeBonus,
      offset,
      duration,
      provider,
      impairment: sdh,
      tags: overlap.bonus,
      retime,
      episodeMatch,
    },
  };
}

/**
 * Hard rejection, checked before scoring/selection.
 *
 * Rejects: first cue beyond 180s, runtime ratio outside 0.45–1.30, wrong
 * episode, fewer than 5 cues for an episodic request, total duration < 60s.
 * A candidate without validation passes sync checks but is scored without
 * offset/duration credit (the conversion stage must always supply facts).
 */
export function shouldHardReject(
  candidate: MatchCandidate,
  ctx: MatchContext,
  validation: CandidateValidation | null = resolveValidation(candidate),
): Rejection {
  const season = ctx.season ?? null;
  const episode = ctx.episode ?? null;
  // Title identity first, so the logged reason names the real defect instead of
  // the (correct) episode number that the legacy title search happened to hit.
  if (isTitleMismatch(candidate, ctx.title)) {
    return {
      reject: true,
      reason: 'title mismatch — legacy fallback row belongs to another show',
    };
  }
  if (season != null && episode != null) {
    const detection = detectEpisode(candidateHaystack(candidate), season, episode);
    if (detection.score === 0) {
      return { reject: true, reason: `episode mismatch — ${detection.reason}` };
    }
  }

  if (!validation) return { reject: false, reason: null };

  if (validation.firstTimestampMs > HARD_REJECT_OFFSET_MS) {
    return {
      reject: true,
      reason: `first cue @ ${Math.round(validation.firstTimestampMs / 1000)}s (too far)`,
    };
  }

  const expected = ctx.runtimeSec ?? null;
  if (typeof expected === 'number' && expected > 0) {
    const ratio = validation.durationMs / 1000 / expected;
    if (ratio < DURATION_MIN_RATIO) {
      return { reject: true, reason: `duration ratio ${ratio.toFixed(2)} < ${DURATION_MIN_RATIO} (too short)` };
    }
    if (ratio > DURATION_MAX_RATIO) {
      return { reject: true, reason: `duration ratio ${ratio.toFixed(2)} > ${DURATION_MAX_RATIO} (batch?)` };
    }
  }

  if (season != null && episode != null) {
    if (validation.cuesCount < MIN_EPISODE_CUES) {
      return {
        reject: true,
        reason: `${validation.cuesCount} cue(s) < ${MIN_EPISODE_CUES} for episode S${season}E${episode}`,
      };
    }
  }

  if (validation.durationMs < MIN_SUBTITLE_DURATION_MS) {
    return {
      reject: true,
      reason: `${Math.round(validation.durationMs / 1000)}s duration < ${MIN_SUBTITLE_DURATION_MS / 1000}s`,
    };
  }

  return { reject: false, reason: null };
}

/**
 * Score helper with two call shapes:
 *   syncScore(candidate, context)
 *   syncScore(releaseName, fileName, validation, runtimeSec, season, episode)
 * The legacy six-argument form comes from the reference handler and is kept
 * for the evidence script and ported call-sites.
 */
export function syncScore(candidate: MatchCandidate, ctx: MatchContext): ScoreBreakdown;
export function syncScore(
  releaseName: string | null | undefined,
  fileName: string | null | undefined,
  validation: ValidationLike,
  expectedRuntimeSec: number | null,
  season: number | null,
  episode: number | null,
): ScoreBreakdown;
export function syncScore(
  first: MatchCandidate | string | null | undefined,
  second: MatchContext | string | null | undefined,
  validation?: ValidationLike,
  expectedRuntimeSec?: number | null,
  season?: number | null,
  episode?: number | null,
): ScoreBreakdown {
  if (typeof first === 'object' && first !== null) {
    const ctx = typeof second === 'object' && second !== null ? second : {};
    return scoreCandidate(first, ctx);
  }

  const candidate: MatchCandidate = {
    releaseName: first ?? '',
    fileName: typeof second === 'string' ? second : '',
    ...(validation ? { validation } : {}),
  };
  return scoreCandidate(candidate, {
    runtimeSec: expectedRuntimeSec ?? null,
    season: season ?? null,
    episode: episode ?? null,
  });
}

