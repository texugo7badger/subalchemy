/**
 * Final serving-stage identity + ordering.
 *
 * The selection layer picks one candidate per language, but the list Stremio
 * receives must still be safe to emit verbatim: two rows that a user cannot
 * tell apart (same Stremio language + same release identity) are a duplicate
 * bug, and the order must not depend on provider completion order.
 *
 * Identity is the pair a user actually sees:
 *   - the Stremio `lang` code, and
 *   - the normalized release/name (case-insensitive, collapsed whitespace),
 * or the source URL when two rows point at the same file.
 *
 * Variant markers (`(Forced)`, `(CC)`, `SDH`, `Hearing Impaired`) are folded
 * away for identity, so a forced/CC/SDH row collides with the full release and
 * loses to it. Everything else is preserved: two genuinely different releases
 * never collapse.
 *
 * Pure: no I/O, no logging. Ordering is stable and total.
 */

import { isSameLanguage, normalizeLanguage, stremioLang } from './languages';

/** One row as it will be served (or as close to it as the caller has). */
export interface ServingVariant {
  /** Canonical ISO 639-2/B code used internally (`eng`, `pob`, `ptg`...). */
  language: string;
  /** Display name shown by Stremio. */
  name: string;
  /** Source download URL; identical URLs are the same file. */
  url: string;
  /** Release identity when it differs from the display name. */
  release?: string;
  /** Ranking score; higher wins inside the same language bucket. */
  score?: number;
}

/** Matches a variant-only marker as a standalone token or bracket group. */
const VARIANT_MARKER_RE =
  /\((?:forced|cc|sdh|hi)\)|\[(?:forced|cc|sdh|hi)\]|\b(?:forced|cc|sdh|hearing[\s-]?impaired)\b/i;

const VARIANT_MARKER_GLOBAL_RE =
  /\((?:forced|cc|sdh|hi)\)|\[(?:forced|cc|sdh|hi)\]|\b(?:forced|cc|sdh|hearing[\s-]?impaired)\b/gi;

/** True when the label only differs from the full release by a variant tag. */
export function isVariantLabel(label: string): boolean {
  return VARIANT_MARKER_RE.test(label);
}

/** The label that identifies a row to a user: release first, name fallback. */
export function servingLabel(row: Pick<ServingVariant, 'name' | 'release'>): string {
  const release = typeof row.release === 'string' ? row.release.trim() : '';
  if (release) return release;
  return typeof row.name === 'string' ? row.name.trim() : '';
}

/**
 * Fold a release/name into a comparable identity: lowercase, strip diacritics
 * and variant markers, turn separators into single spaces, collapse runs.
 * `(Forced)` / `[CC]` / `SDH` therefore collide with the plain release.
 */
export function normalizeServingLabel(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(VARIANT_MARKER_GLOBAL_RE, ' ')
    .replace(/[._\-–—/\\]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable identity for one row: Stremio language + normalized release/name. */
export function servingIdentity(row: ServingVariant): string {
  const canonical = normalizeLanguage(row.language) ?? row.language;
  const label = normalizeServingLabel(servingLabel(row));
  return `${stremioLang(canonical)}|${label}`;
}

/**
 * Collapse rows that share a source URL or a language+release identity.
 * Keeps the first occurrence, except that a full release replaces an earlier
 * forced/CC/SDH variant occupying the same identity slot.
 */
export function dedupeServed<T extends ServingVariant>(rows: readonly T[]): T[] {
  const out: T[] = [];
  const byIdentity = new Map<string, number>();
  const byUrl = new Map<string, number>();

  for (const row of rows) {
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    const label = normalizeServingLabel(servingLabel(row));
    const identity = label ? servingIdentity(row) : '';

    const existingIndex =
      (url && byUrl.has(url) ? byUrl.get(url) : undefined) ??
      (identity && byIdentity.has(identity) ? byIdentity.get(identity) : undefined);

    if (existingIndex === undefined) {
      const index = out.length;
      out.push(row);
      if (url) byUrl.set(url, index);
      if (identity) byIdentity.set(identity, index);
      continue;
    }

    const existing = out[existingIndex];
    if (!existing) continue;
    const existingIsVariant = isVariantLabel(servingLabel(existing));
    const incomingIsVariant = isVariantLabel(servingLabel(row));
    if (existingIsVariant && !incomingIsVariant) {
      // Prefer the full release but keep the slot (first-occurrence order).
      out[existingIndex] = row;
      const oldUrl = typeof existing.url === 'string' ? existing.url.trim() : '';
      if (oldUrl && byUrl.get(oldUrl) === existingIndex) byUrl.delete(oldUrl);
      if (url) byUrl.set(url, existingIndex);
    }
  }

  return out;
}

/**
 * Priority of a row's language in the user's requested list. `ptg` and `por`
 * share the Stremio `por` row, so a request for either ranks both.
 * Returns `requested.length` for languages the user did not ask for.
 */
export function languagePriority(language: string, requested: readonly string[]): number {
  for (let index = 0; index < requested.length; index += 1) {
    const want = requested[index];
    if (want !== undefined && isSameLanguage(language, want)) return index;
  }
  const code = stremioLang(normalizeLanguage(language) ?? language);
  for (let index = 0; index < requested.length; index += 1) {
    const want = requested[index];
    if (want === undefined) continue;
    if (stremioLang(normalizeLanguage(want) ?? want) === code) return index;
  }
  return requested.length;
}

/** Total, stable order: requested-language priority, then score desc. */
export function sortServed<T extends ServingVariant>(
  rows: readonly T[],
  requested: readonly string[],
): T[] {
  return [...rows].sort((a, b) => {
    const priorityA = languagePriority(a.language, requested);
    const priorityB = languagePriority(b.language, requested);
    if (priorityA !== priorityB) return priorityA - priorityB;

    const scoreA = a.score ?? 0;
    const scoreB = b.score ?? 0;
    if (scoreA !== scoreB) return scoreB - scoreA;

    // Deterministic tiebreak so identical scores never depend on fetch order.
    const keyA = `${servingLabel(a)}\u0000${a.url}`;
    const keyB = `${servingLabel(b)}\u0000${b.url}`;
    if (keyA === keyB) return 0;
    return keyA < keyB ? -1 : 1;
  });
}

/** Dedupe then order; the exact list that should reach Stremio. */
export function finalizeServed<T extends ServingVariant>(
  rows: readonly T[],
  requested: readonly string[],
): T[] {
  return sortServed(dedupeServed(rows), requested);
}
