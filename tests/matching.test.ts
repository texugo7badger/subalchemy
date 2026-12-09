/**
 * Matching smoke tests — episode detection, sync scoring, hard rejection,
 * selection. Crafted release names cover exact / wrong / neutral / batch /
 * resolution guards / fansub / label forms. No network.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applySelect,
  detectEpisode,
  episodeMatchScore,
  releaseTagOverlap,
  scoreCandidate,
  selectBest,
  shouldHardReject,
  type MatchCandidate,
} from '../src/matching/index';

function cand(partial: Partial<MatchCandidate>): MatchCandidate {
  return {
    provider: 'opensubtitles',
    id: 'x',
    language: 'eng',
    url: 'https://example.test/sub.srt',
    ...partial,
  };
}

const stats = (cuesCount: number, firstTimestampMs: number, durationMs: number) => ({
  cuesCount,
  firstTimestampMs,
  durationMs,
});

describe('episode detection', () => {
  const cases: Array<[string, string, 0 | 1 | 2]> = [
    ['Show.Name.S01E08.1080p.WEB-DL.x264-GROUP', 'exact S01E08', 2],
    ['Show.Name.S01E01.1080p.WEB-DL', 'wrong S01E01', 0],
    ['Show.Name.S01E01E02.1080p', 'batch without target', 0],
    ['Show.Name.S01E08E09.1080p', 'S01E08E09 target first', 2],
    ['Show.Name.S01E08-E09.720p', 'S01E08-E09 target first', 2],
    ['Show.Name.1x08.HDTV', '1x08', 2],
    ['Show.Name.S01.E08.WEBrip', 'S01.E08', 2],
    ['Movie.2023.1080p.BluRay.x264', '1080p false positive (neutral)', 1],
    ['Show.1280x720.x264', 'resolution/codec guard', 1],
    ['Show.2023.2160p.x265', 'year/codec guard', 1],
    ['Some.Anime - 08 [1080p]', 'fansub dash', 2],
    ['Show.Episode 8.1080p', 'Episode 8', 2],
    ['Show.EP08.1080p', 'EP08', 2],
    ['Show.Ep. 8.1080p', 'Ep. 8', 2],
  ];

  for (const [release, label, expected] of cases) {
    test(`${label}: ${release}`, () => {
      expect(episodeMatchScore(release, '', 1, 8)).toBe(expected);
    });
  }

  test('S01E08E09 target second returns 0 and keeps evidence', () => {
    const m = detectEpisode('Show.S01E08E09.1080p', 1, 9);
    expect(m.score).toBe(0);
    expect(m.evidence.join(',')).toContain('S01E08');
    expect(m.evidence.join(',')).toContain('S01E09');
  });

  test('no episode context is neutral', () => {
    expect(episodeMatchScore('Show.S01E08', '', null, null)).toBe(1);
  });
});

describe('sync scoring', () => {
  test('exact dominates neutral dominates wrong', () => {
    const exact = scoreCandidate(cand({ release: 'Show.S01E08.1080p' }), { season: 1, episode: 8 });
    const neutral = scoreCandidate(cand({ release: 'Show.1080p' }), { season: 1, episode: 8 });
    const wrong = scoreCandidate(cand({ release: 'Show.S01E01.1080p' }), { season: 1, episode: 8 });

    expect(exact.total).toBeGreaterThan(neutral.total);
    expect(neutral.total).toBeGreaterThan(wrong.total);
    expect(exact.episodeBonus).toBe(5000);
    expect(wrong.episodeBonus).toBe(-10000);
  });

  test('offset and duration apply when validation is present', () => {
    const r = scoreCandidate(
      cand({ release: 'Show.S01E08', validation: stats(400, 1000, 2_700_000) }),
      { season: 1, episode: 8, runtimeSec: 2700 },
    );
    expect(r.reasons.join(' ')).toContain('offset:');
    expect(r.reasons.join(' ')).toContain('duration:');
    expect(r.total).toBeGreaterThan(5000);
  });

  test('provider + SDH penalties are reflected', () => {
    const os = scoreCandidate(cand({ provider: 'opensubtitles', release: 'Show.S01E08.SDH' }), {
      season: 1,
      episode: 8,
    });
    expect(os.provider).toBe(0.3);
    expect(os.sdh).toBe(-0.3);
  });

  test('release tag overlap adds up to +8', () => {
    const r = releaseTagOverlap('The.Show.2020.1080p.WEB-DL.GROUP', {
      title: 'The Show',
      year: 2020,
      release: 'The.Show.2020.1080p.WEB-DL',
    });
    expect(r.bonus).toBeGreaterThan(0);
    expect(r.bonus).toBeLessThanOrEqual(8);
  });
});

describe('hard rejection', () => {
  test('wrong episode is hard-rejected (metadata-only)', () => {
    const r = shouldHardReject(cand({ release: 'Show.S01E01' }), { season: 1, episode: 8 });
    expect(r.reject).toBe(true);
  });

  test('first cue beyond 180s is hard-rejected', () => {
    const r = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(200, 200_000, 2_700_000) }),
      { season: 1, episode: 8, runtimeSec: 2700 },
    );
    expect(r.reject).toBe(true);
  });

  test('duration ratio outside 0.45-1.30 is hard-rejected', () => {
    const short = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(200, 0, 600_000) }),
      { season: 1, episode: 8, runtimeSec: 2700 },
    );
    const long = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(2000, 0, 4_500_000) }),
      { season: 1, episode: 8, runtimeSec: 2700 },
    );
    expect(short.reject).toBe(true);
    expect(long.reject).toBe(true);
  });

  test('too few cues for an episode is hard-rejected', () => {
    const few = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(3, 0, 1_500_000) }),
      { season: 1, episode: 8, runtimeSec: 2700 },
    );
    expect(few.reject).toBe(true);
  });
});

describe('selection', () => {
  test('best per requested language, priority order, no duplicate language', () => {
    const context = { season: 1, episode: 8 };
    const candidates = [
      cand({ id: 'pob1', language: 'pt-br', release: 'Show.S01E08', provider: 'opensubtitles' }),
      cand({ id: 'pob2', language: 'pob', release: 'Show.S01E01', provider: 'subdl' }),
      cand({ id: 'ptg1', language: 'pt-pt', release: 'Show.S01E08', provider: 'subdl' }),
      cand({ id: 'eng1', language: 'eng', release: 'Show.S01E08', provider: 'animetosho' }),
    ];
    const out = applySelect(context, ['pt-br', 'eng'], candidates);
    expect(out.results.length).toBe(2);
    expect(out.results[0]!.language).toBe('pob');
    expect(out.results[1]!.language).toBe('eng');
    const langs = out.results.map((r) => r.language);
    expect(new Set(langs).size).toBe(langs.length);
  });

  test('falls back to English only when nothing requested exists', () => {
    const context = { season: 1, episode: 8 };
    const candidates = [cand({ id: 'eng1', language: 'eng', release: 'Show.S01E08' })];
    const out = applySelect(context, ['pt-br'], candidates);
    expect(out.results.length).toBe(1);
    expect(out.results[0]!.language).toBe('eng');
    expect(out.results[0]!.fallback).toBe(true);
  });

  test('returns at most 3 results', () => {
    const context = { season: 1, episode: 8 };
    const candidates = [
      cand({ id: 'a', language: 'pob', release: 'Show.S01E08' }),
      cand({ id: 'b', language: 'eng', release: 'Show.S01E08' }),
      cand({ id: 'c', language: 'spa', release: 'Show.S01E08' }),
      cand({ id: 'd', language: 'fra', release: 'Show.S01E08' }),
    ];
    const out = applySelect(context, ['pob', 'eng', 'spa', 'fra'], candidates);
    expect(out.results.length).toBe(3);
  });

  test('selectBest groups by canonical and tags quality', () => {
    const context = { season: 1, episode: 8 };
    const candidates = [
      cand({ id: 'e1', language: 'eng', release: 'Show.S01E08' }),
      cand({ id: 'e2', language: 'eng', release: 'Show.S01E08' }),
    ];
    const out = selectBest(candidates, ['eng'], context);
    expect(out.results.length).toBe(1);
    expect(out.results[0]!.quality).toBe('EXACT');
    expect(out.results[0]!.language).toBe('eng');
  });

  test('wrong-episode candidates are reported as rejected', () => {
    const context = { season: 1, episode: 8 };
    const out = applySelect(context, ['eng'], [cand({ language: 'eng', release: 'Show.S01E01' })]);
    expect(out.results.length).toBe(0);
    expect(out.rejected.length).toBe(1);
  });

  test('does not fall back to English when a requested language exists', () => {
    const context = { season: 1, episode: 8 };
    const out = applySelect(context, ['pob'], [
      cand({ id: 'pob', language: 'pob', release: 'Show.S01E08' }),
      cand({ id: 'eng', language: 'eng', release: 'Show.S01E08' }),
    ]);
    expect(out.results.map((r) => r.language)).toEqual(['pob']);
    expect(out.results[0]!.fallback).toBe(false);
  });
});

describe('release-name fixture matrix', () => {
  type Case = { release: string; season: number; episode: number; expected: 0 | 1 | 2; label: string };
  const cases = JSON.parse(
    readFileSync(join(import.meta.dir, 'fixtures', 'release-names.json'), 'utf8'),
  ) as Case[];

  for (const item of cases) {
    test(item.label, () => {
      expect(episodeMatchScore(item.release, '', item.season, item.episode)).toBe(item.expected);
    });
  }
});

describe('hard rejection boundaries', () => {
  const ctx = { season: 1, episode: 8, runtimeSec: 3000 };

  test('duration ratio exactly 0.3 is rejected', () => {
    const r = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(200, 0, 900_000) }),
      ctx,
    );
    expect(r.reject).toBe(true);
    expect(r.reason).toContain('0.30');
  });

  test('first cue exactly at 180s is allowed, 200s is not', () => {
    const atLimit = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(200, 180_000, 2_700_000) }),
      { ...ctx, runtimeSec: 2700 },
    );
    const beyond = shouldHardReject(
      cand({ release: 'Show.S01E08', validation: stats(200, 200_000, 2_700_000) }),
      { ...ctx, runtimeSec: 2700 },
    );
    expect(atLimit.reject).toBe(false);
    expect(beyond.reject).toBe(true);
  });

  test('a movie request is never rejected for missing episode markers', () => {
    const r = shouldHardReject(
      cand({ release: 'Movie.2023.1080p', validation: stats(800, 0, 6_000_000) }),
      { type: 'movie', runtimeSec: 6000 },
    );
    expect(r.reject).toBe(false);
  });
});

describe('legacy title fallback identity guard', () => {
  // No validation on purpose: these cases must be decided by the title gate
  // and the existing episode gate, never by offset/duration/cue thresholds.
  const ctx = { title: 'The Vermilion Mask', season: 1, episode: 3 };

  test('(a) another show with a matching episode number is hard-rejected for title', () => {
    const r = shouldHardReject(
      cand({
        source: 'legacy-title-fallback',
        release: 'House.of.the.Dragon.S01E03.1080p.WEB-DL',
        fileName: 'House.of.the.Dragon.S01E03.1080p.WEB-DL.srt',
      }),
      ctx,
    );
    expect(r.reject).toBe(true);
    expect(r.reason).toContain('title mismatch');
    expect(r.reason).toContain('another show');
    // The gate runs before the episode check, so the reason must not blame SxxEyy.
    expect(r.reason).not.toContain('episode mismatch');
  });

  test('(b) a title-fallback row for the requested show passes the title gate', () => {
    const r = shouldHardReject(
      cand({
        source: 'legacy-title-fallback',
        release: 'The.Vermilion.Mask.S01E03.1080p.WEB',
      }),
      ctx,
    );
    expect(r.reject).toBe(false);
  });

  test('(c) an untagged candidate with zero title overlap is not touched', () => {
    const r = shouldHardReject(
      cand({ release: 'House.of.the.Dragon.S01E03.1080p.WEB-DL' }),
      ctx,
    );
    // Provenance is what scopes the guard: IMDb-linked rows keep today's behaviour.
    expect(r.reject).toBe(false);
  });

  test('(d) diacritics are folded before comparing titles', () => {
    const r = shouldHardReject(
      cand({ source: 'legacy-title-fallback', release: 'Acao.S01E01.1080p.WEB' }),
      { title: 'Ação', season: 1, episode: 1 },
    );
    expect(r.reject).toBe(false);
  });

  test('(e) a numeric-only title skips the guard instead of over-rejecting', () => {
    const r = shouldHardReject(
      cand({ source: 'legacy-title-fallback', release: 'House.of.the.Dragon.S01E03.1080p' }),
      { title: '86', season: 1, episode: 3 },
    );
    expect(r.reject).toBe(false);
  });

  test('(f) a request without a title skips the guard', () => {
    const r = shouldHardReject(
      cand({ source: 'legacy-title-fallback', release: 'House.of.the.Dragon.S01E03.1080p' }),
      { season: 1, episode: 3 },
    );
    expect(r.reject).toBe(false);
  });
});
