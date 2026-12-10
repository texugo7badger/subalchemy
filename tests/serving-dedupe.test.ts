/**
 * Serving-stage dedupe + deterministic ordering.
 *
 * The user's Stremio variant list showed the same English row twice. These
 * tests pin the contract of `finalizeServed`:
 *   - same Stremio language + same release/name -> one row (first wins)
 *   - a `(Forced)` / `(CC)` / `SDH` variant loses to the full release
 *   - two genuinely different releases never collapse
 *   - the same source URL is always the same file
 *   - order is language priority first, then score, stable across requests
 */

import { describe, expect, test } from 'bun:test';
import {
  dedupeServed,
  finalizeServed,
  isVariantLabel,
  languagePriority,
  normalizeServingLabel,
  servingIdentity,
  sortServed,
  type ServingVariant,
} from '../src/matching/serving';

interface TaggedRow extends ServingVariant {
  tag: string;
}

function row(overrides: Partial<TaggedRow> & Pick<TaggedRow, 'tag' | 'name' | 'url'>): TaggedRow {
  return { language: 'eng', ...overrides };
}

const FULL_NAME = 'SubAlchemy [EN] · EXACT';

describe('normalizeServingLabel', () => {
  test('is case-insensitive and collapses whitespace and separators', () => {
    expect(normalizeServingLabel('  SubAlchemy   [EN] · EXACT ')).toBe(
      normalizeServingLabel('subalchemy [en] · exact'),
    );
    expect(normalizeServingLabel('Show.S01E01_1080p-WEB-DL')).toBe(
      normalizeServingLabel('show s01e01 1080p web dl'),
    );
  });

  test('folds variant markers into the full release identity', () => {
    expect(normalizeServingLabel('Show S01E01 1080p (Forced)')).toBe(
      normalizeServingLabel('Show S01E01 1080p'),
    );
    expect(normalizeServingLabel('Show S01E01 1080p [CC]')).toBe(
      normalizeServingLabel('Show S01E01 1080p'),
    );
    expect(normalizeServingLabel('Show S01E01 1080p SDH')).toBe(
      normalizeServingLabel('Show S01E01 1080p'),
    );
  });

  test('recognizes variant-only labels', () => {
    expect(isVariantLabel('Show S01E01 1080p (Forced)')).toBe(true);
    expect(isVariantLabel('Show S01E01 1080p [SDH]')).toBe(true);
    expect(isVariantLabel('Show S01E01 1080p HEARING IMPAIRED')).toBe(true);
    expect(isVariantLabel('Show S01E01 1080p')).toBe(false);
  });
});

describe('servingIdentity', () => {
  test('uses the Stremio language code, so ptg and por share a row', () => {
    const label = 'Show S01E01 1080p';
    const ptg = row({ tag: 'ptg', language: 'ptg', name: label, url: 'https://x/1.srt' });
    const por = row({ tag: 'por', language: 'por', name: label, url: 'https://x/2.srt' });
    expect(servingIdentity(ptg)).toBe(servingIdentity(por));
  });

  test('release wins over the display name when both exist', () => {
    const a = row({ tag: 'a', name: FULL_NAME, release: 'Show S01E01 1080p', url: 'https://x/a' });
    const b = row({ tag: 'b', name: FULL_NAME, release: 'Show S01E01 2160p', url: 'https://x/b' });
    expect(servingIdentity(a)).not.toBe(servingIdentity(b));
  });
});

describe('dedupeServed', () => {
  test('collapses identical language + name, keeping the first occurrence', () => {
    const first = row({ tag: 'first', name: FULL_NAME, url: 'https://x/first.srt' });
    const second = row({
      tag: 'second',
      name: 'subalchemy [en]   ·  exact',
      url: 'https://x/second.srt',
    });

    const out = dedupeServed([first, second]);
    expect(out).toHaveLength(1);
    expect(out[0]?.tag).toBe('first');
  });

  test('keeps two rows with different releases even when the display name is identical', () => {
    const a = row({
      tag: 'release-a',
      name: FULL_NAME,
      release: 'Show S01E01 1080p WEB-DL-GROUP1',
      url: 'https://x/a.srt',
    });
    const b = row({
      tag: 'release-b',
      name: FULL_NAME,
      release: 'Show S01E01 2160p BluRay-GROUP2',
      url: 'https://x/b.srt',
    });

    const out = dedupeServed([a, b]);
    expect(out).toHaveLength(2);
    expect(out.map((entry) => entry.tag)).toEqual(['release-a', 'release-b']);
  });

  test('prefers the full release over an earlier `(Forced)` variant', () => {
    const forced = row({
      tag: 'forced',
      name: FULL_NAME,
      release: 'Show S01E01 1080p (Forced)',
      url: 'https://x/forced.srt',
    });
    const full = row({
      tag: 'full',
      name: FULL_NAME,
      release: 'Show S01E01 1080p',
      url: 'https://x/full.srt',
    });

    const out = dedupeServed([forced, full]);
    expect(out).toHaveLength(1);
    expect(out[0]?.tag).toBe('full');
  });

  test('keeps the full release when it arrives first', () => {
    const full = row({
      tag: 'full',
      name: FULL_NAME,
      release: 'Show S01E01 1080p',
      url: 'https://x/full.srt',
    });
    const forced = row({
      tag: 'forced',
      name: FULL_NAME,
      release: 'Show S01E01 1080p (Forced)',
      url: 'https://x/forced.srt',
    });

    const out = dedupeServed([full, forced]);
    expect(out).toHaveLength(1);
    expect(out[0]?.tag).toBe('full');
  });

  test('collapses the same source URL even when names differ', () => {
    const a = row({
      tag: 'a',
      language: 'eng',
      name: FULL_NAME,
      release: 'Show S01E01 1080p',
      url: 'https://x/same.srt',
    });
    const b = row({
      tag: 'b',
      language: 'pob',
      name: 'SubAlchemy [PT] · EXACT',
      release: 'Outro release',
      url: 'https://x/same.srt',
    });

    const out = dedupeServed([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0]?.tag).toBe('a');
  });

  test('does not mutate the input array', () => {
    const rows = [
      row({ tag: 'a', name: FULL_NAME, url: 'https://x/a.srt' }),
      row({ tag: 'b', name: FULL_NAME, url: 'https://x/b.srt' }),
    ];
    dedupeServed(rows);
    expect(rows).toHaveLength(2);
  });
});

describe('sortServed', () => {
  test('orders by requested language priority, then score descending', () => {
    const engLow = row({
      tag: 'eng-low',
      language: 'eng',
      name: FULL_NAME,
      release: 'Show S01E01 720p',
      url: 'https://x/eng-low.srt',
      score: 10,
    });
    const pob = row({
      tag: 'pob',
      language: 'pob',
      name: 'SubAlchemy [PT] · EXACT',
      release: 'Show S01E01 1080p',
      url: 'https://x/pob.srt',
      score: 50,
    });
    const engHigh = row({
      tag: 'eng-high',
      language: 'eng',
      name: FULL_NAME,
      release: 'Show S01E01 1080p',
      url: 'https://x/eng-high.srt',
      score: 90,
    });

    const out = sortServed([engLow, pob, engHigh], ['pob', 'eng']);
    expect(out.map((entry) => entry.tag)).toEqual(['pob', 'eng-high', 'eng-low']);
  });

  test('ranks ptg inside a por request because Stremio shows both as por', () => {
    const eng = row({ tag: 'eng', language: 'eng', name: FULL_NAME, url: 'https://x/eng.srt' });
    const ptg = row({
      tag: 'ptg',
      language: 'ptg',
      name: 'SubAlchemy [PT] · EXACT',
      release: 'Show S01E01 1080p PT-PT',
      url: 'https://x/ptg.srt',
    });

    expect(languagePriority('ptg', ['por'])).toBe(0);
    expect(sortServed([eng, ptg], ['por', 'eng']).map((entry) => entry.tag)).toEqual([
      'ptg',
      'eng',
    ]);
  });
});

describe('finalizeServed', () => {
  test('dedupes and orders in one pass', () => {
    const duplicate = row({
      tag: 'duplicate',
      language: 'eng',
      name: FULL_NAME,
      url: 'https://x/duplicate.srt',
      score: 1,
    });
    const pob = row({
      tag: 'pob',
      language: 'pob',
      name: 'SubAlchemy [PT] · EXACT',
      release: 'Show S01E01 1080p',
      url: 'https://x/pob.srt',
      score: 20,
    });
    const eng = row({
      tag: 'eng',
      language: 'eng',
      name: FULL_NAME,
      url: 'https://x/eng.srt',
      score: 99,
    });

    const out = finalizeServed([duplicate, pob, eng], ['pob', 'eng']);
    expect(out.map((entry) => entry.tag)).toEqual(['pob', 'duplicate']);
  });

  test('is deterministic across input permutations', () => {
    const rows = [
      row({
        tag: 'a',
        language: 'eng',
        name: FULL_NAME,
        release: 'Show S01E01 1080p WEB-DL',
        url: 'https://x/a.srt',
        score: 40,
      }),
      row({
        tag: 'b',
        language: 'eng',
        name: FULL_NAME,
        release: 'Show S01E01 1080p BluRay',
        url: 'https://x/b.srt',
        score: 40,
      }),
      row({
        tag: 'c',
        language: 'pob',
        name: 'SubAlchemy [PT] · EXACT',
        release: 'Show S01E01 1080p',
        url: 'https://x/c.srt',
        score: 5,
      }),
    ];

    const forward = finalizeServed(rows, ['pob', 'eng']).map((entry) => entry.tag);
    const backward = finalizeServed([...rows].reverse(), ['pob', 'eng']).map(
      (entry) => entry.tag,
    );
    expect(forward).toEqual(['c', 'b', 'a']);
    expect(backward).toEqual(forward);
  });
});
