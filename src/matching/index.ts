/**
 * Matching orchestrator.
 *
 * `applySelect(parsed, requestedLangs, candidates)` is the entry point later
 * hops call after conversion + validation. It normalizes the request context
 * (season/episode/runtime) and delegates to `selectBest`, which hard-rejects
 * wrong-episode and out-of-sync candidates, scores the survivors, and returns
 * the best result per requested language (max 3).
 *
 * Pure: no I/O, no logging. Reasons travel with the result so the caller can
 * log them without re-deriving anything.
 */

import { selectBest, type SelectionResult } from './select';
import type { MatchCandidate, MatchContext } from './score';

export * from './episode';
export * from './score';
export * from './select';

/** Media request as accepted by the orchestrator. */
export interface ParsedMedia extends MatchContext {
  /** Cinemeta often exposes minutes; accept it and convert to seconds. */
  runtimeMinutes?: number | null;
}

function toIndex(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function toRuntimeSec(parsed: ParsedMedia): number | null {
  if (
    typeof parsed.runtimeSec === 'number' &&
    Number.isFinite(parsed.runtimeSec) &&
    parsed.runtimeSec > 0
  ) {
    return parsed.runtimeSec;
  }
  if (
    typeof parsed.runtimeMinutes === 'number' &&
    Number.isFinite(parsed.runtimeMinutes) &&
    parsed.runtimeMinutes > 0
  ) {
    return parsed.runtimeMinutes * 60;
  }
  return null;
}

/** Normalize loose request fields into the strict matching context. */
export function normalizeContext(parsed: ParsedMedia): MatchContext {
  const season = toIndex(parsed.season);
  const episode = toIndex(parsed.episode);
  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : undefined,
    year: typeof parsed.year === 'number' && Number.isFinite(parsed.year) ? parsed.year : undefined,
    season,
    episode,
    runtimeSec: toRuntimeSec(parsed),
    type: parsed.type ?? (season != null && episode != null ? 'series' : 'movie'),
    release: parsed.release,
    resolution: parsed.resolution,
    source: parsed.source,
    group: parsed.group,
  };
}

/**
 * Pure selection entry point.
 *
 * @param parsed         normalized Stremio metadata (season/episode/runtime...)
 * @param requestedLangs user language priority, normalized inside (max 3)
 * @param candidates     converted candidates carrying validation/meta facts
 */
export function applySelect(
  parsed: ParsedMedia,
  requestedLangs: string[],
  candidates: MatchCandidate[],
): SelectionResult {
  const ctx = normalizeContext(parsed);
  return selectBest(candidates, requestedLangs, ctx);
}

/** Alias used by call-sites that read better as a noun. */
export const select = applySelect;
