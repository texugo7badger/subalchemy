/**
 * Final selection: hard-reject, score, then pick the best subtitle per
 * requested language.
 *
 * Rules (ported and tightened from the reference handler):
 *   - hard-reject wrong-episode / out-of-sync candidates first
 *   - group survivors by canonical language, keep the top 5 per group
 *   - choose the best candidate per requested language, in user priority order
 *   - never emit two results of the same language
 *   - fall back to English ONLY when no requested language yielded anything
 *   - return at most 3 results (one per language) with quality tags
 */

import {
  capRequestedLanguages,
  getLanguageName,
  isSameLanguage,
  normalizeLanguage,
} from './languages';
import {
  candidateProvider,
  resolveValidation,
  scoreCandidate,
  shouldHardReject,
  type MatchCandidate,
  type MatchContext,
  type ScoreBreakdown,
} from './score';

export interface RankedCandidate {
  candidate: MatchCandidate;
  result: ScoreBreakdown;
}

export type QualityTag = 'EXACT' | 'NEUTRAL' | 'WRONG';

export interface SelectedSubtitle {
  language: string;
  languageName: string;
  candidate: MatchCandidate;
  score: number;
  quality: QualityTag;
  cueCount?: number;
  durationSec?: number;
  firstCueSec?: number;
  source: string;
  fallback: boolean;
}

export interface SelectionRejection {
  candidate: MatchCandidate;
  reason: string;
}

export interface SelectionResult {
  results: SelectedSubtitle[];
  rejected: SelectionRejection[];
  requestedLanguages: string[];
}

export interface SelectOptions {
  /** Max candidates kept per canonical language (default 5). */
  maxPerLanguage?: number;
  /** Max results returned across languages (default 3). */
  maxResults?: number;
}

/**
 * Reference language rules:
 *   pob  <- pob | por        (generic Portuguese is Brazil-friendly)
 *   ptg  <- ptg only         (never European for a BR request)
 *   por  <- pob | ptg | por  (generic accepts every Portuguese variant)
 *   other<- exact canonical
 */
export function languageMatches(
  subLanguage: string | null | undefined,
  requestedLanguage: string,
): boolean {
  const sub = normalizeLanguage(subLanguage);
  if (!sub) return false;
  const req = normalizeLanguage(requestedLanguage) ?? requestedLanguage;
  if (req === 'pob') return sub === 'pob' || sub === 'por';
  if (req === 'ptg') return sub === 'ptg';
  if (req === 'por') return sub === 'pob' || sub === 'ptg' || sub === 'por';
  return sub === req;
}

function canonical(candidate: MatchCandidate): string {
  return normalizeLanguage(candidate.language) ?? 'eng';
}

/** Group by canonical language, sorted by score desc, trimmed per language. */
export function groupByLanguage(
  ranked: RankedCandidate[],
  maxPerLanguage = 5,
): Map<string, RankedCandidate[]> {
  const groups = new Map<string, RankedCandidate[]>();
  for (const entry of ranked) {
    const lang = canonical(entry.candidate);
    const list = groups.get(lang);
    if (list) list.push(entry);
    else groups.set(lang, [entry]);
  }
  for (const [lang, list] of groups) {
    list.sort((a, b) => b.result.total - a.result.total);
    groups.set(lang, list.slice(0, maxPerLanguage));
  }
  return groups;
}

function qualityOf(result: ScoreBreakdown): QualityTag {
  if (result.episodeMatch === 2) return 'EXACT';
  if (result.episodeMatch === 0) return 'WRONG';
  return 'NEUTRAL';
}

function toSelected(entry: RankedCandidate, fallback: boolean): SelectedSubtitle {
  const lang = canonical(entry.candidate);
  const stats = resolveValidation(entry.candidate);
  return {
    language: lang,
    languageName: getLanguageName(lang),
    candidate: entry.candidate,
    score: entry.result.total,
    quality: qualityOf(entry.result),
    cueCount: stats?.cuesCount,
    durationSec: stats ? Math.round(stats.durationMs / 1000) : undefined,
    firstCueSec: stats ? Math.round(stats.firstTimestampMs / 1000) : undefined,
    source: candidateProvider(entry.candidate),
    fallback,
  };
}

/** True when `lang` duplicates a language already chosen. */
function duplicatesChosen(lang: string, chosen: string[]): boolean {
  return chosen.some((existing) => isSameLanguage(existing, lang));
}

/**
 * Score + select. Returns chosen subtitles, hard-rejected ones with reasons,
 * and the normalized requested-language list.
 */
export function selectBest(
  candidates: MatchCandidate[],
  requestedLanguages: string[],
  context: MatchContext = {},
  options: SelectOptions = {},
): SelectionResult {
  const requested = capRequestedLanguages(requestedLanguages, 3);
  const maxPerLanguage = options.maxPerLanguage ?? 5;
  const maxResults = options.maxResults ?? 3;

  const ranked: RankedCandidate[] = [];
  const rejected: SelectionRejection[] = [];
  for (const candidate of candidates) {
    const gate = shouldHardReject(candidate, context);
    if (gate.reject) {
      rejected.push({ candidate, reason: gate.reason ?? 'hard-rejected' });
      continue;
    }
    ranked.push({ candidate, result: scoreCandidate(candidate, context) });
  }
  ranked.sort((a, b) => b.result.total - a.result.total);
  const groups = groupByLanguage(ranked, maxPerLanguage);

  const selected: SelectedSubtitle[] = [];
  const chosenLanguages: string[] = [];

  for (const request of requested) {
    if (selected.length >= maxResults) break;

    const pool: RankedCandidate[] = [];
    for (const [lang, group] of groups) {
      if (languageMatches(lang, request)) pool.push(...group);
    }
    if (pool.length === 0) continue;
    pool.sort((a, b) => b.result.total - a.result.total);

    const pick = pool.find((entry) => {
      const lang = canonical(entry.candidate);
      return !duplicatesChosen(lang, chosenLanguages);
    });
    if (!pick) continue;

    chosenLanguages.push(canonical(pick.candidate));
    selected.push(toSelected(pick, false));
  }

  // Fall back to English only when nothing was found for any requested
  // language. If English was itself requested, it was already handled above.
  if (selected.length === 0) {
    const english = groups.get('eng');
    const pick = english?.[0];
    if (pick) {
      chosenLanguages.push('eng');
      selected.push(toSelected(pick, true));
    }
  }

  return {
    results: selected.slice(0, maxResults),
    rejected,
    requestedLanguages: requested,
  };
}
