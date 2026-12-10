/**
 * AnimeTosho title-first search + client-side episode gate.
 *
 * Fixture: real `https://animetosho.net/search?q=Psyren&disp=attachments`
 * page, trimmed to 8 episode-07 rows (each carrying a Portuguese attachment)
 * and 2 episode-06 rows. Wrappers (`home_list_entry`) and labels are real.
 * No network: `globalThis.fetch` is replaced per test.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  AnimeToshoProvider,
  episodeFromRelease,
  parsePage,
} from '../src/providers/animetosho';
import type { SearchQuery } from '../src/types';

const FIXTURE = readFileSync(
  new URL('./fixtures/animetosho-psyren.html', import.meta.url),
  'utf8',
);

const originalFetch = globalThis.fetch;
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mock(handler: Handler): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

function query(partial: Partial<SearchQuery> = {}): SearchQuery {
  return { type: 'series', title: 'Psyren', episode: 7, languages: ['pob'], ...partial };
}

/** Only the ep06 rows of the fixture, for simulating a title-only miss. */
const EP6_ONLY = FIXTURE.split(/(?=<div class="home_list_entry)/)
  .filter((chunk) => chunk.includes('home_list_entry') && /S01E06/.test(chunk))
  .join('\n');

beforeEach(() => {
  delete process.env.ANIMETOSHO_DISABLE;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('episodeFromRelease', () => {
  test('reads SxxExx and fansub " - NN" markers', () => {
    expect(episodeFromRelease('PSYREN - 07')).toBe(7);
    expect(episodeFromRelease('PSYREN S01E06')).toBe(6);
    expect(episodeFromRelease('[Erai-raws] Psyren - 07 [1080p CR WEBRip HEVC AAC][MultiSub]')).toBe(7);
    expect(episodeFromRelease('[SubsPlease] PSYREN - 07 (720p) [6646DE44].mkv')).toBe(7);
    expect(episodeFromRelease('PSYREN S01E07 SUBFRENCH')).toBe(7);
    expect(episodeFromRelease('PSYREN S01E07 Melzez Door')).toBe(7);
    expect(episodeFromRelease('[Onalrie] Psyren - S01E07 [1080p WEBRip AV1]')).toBe(7);
  });

  test('reads Ep/Episode and refuses non-episode numbers', () => {
    expect(episodeFromRelease('Some Show Episode 12')).toBe(12);
    expect(episodeFromRelease('Some Show Ep. 3')).toBe(3);
    expect(episodeFromRelease('naruto 12v2')).toBeNull();
    expect(episodeFromRelease('PSYREN - 1080p')).toBeNull();
    expect(episodeFromRelease('Movie Title (2024)')).toBeNull();
    expect(episodeFromRelease('')).toBeNull();
  });
});

describe('Psyren fixture: title-first parse + episode gate', () => {
  const subs = parsePage(FIXTURE, 1);

  test('the fixture carries both episode 7 and episode 6 rows', () => {
    expect(subs.length).toBeGreaterThan(0);
    expect(subs.every((s) => s.url.startsWith('https://animetosho.net/download/'))).toBe(true);
    expect(subs.some((s) => episodeFromRelease(s.release ?? '') === 7)).toBe(true);
    expect(subs.some((s) => episodeFromRelease(s.release ?? '') === 6)).toBe(true);
  });

  test('every Portuguese/Brazilian attachment maps to pob (never ptg)', () => {
    const portuguese = subs.filter((s) => s.language === 'pob');
    expect(portuguese.length).toBeGreaterThanOrEqual(8);
    expect(portuguese.every((s) => s.language === 'pob')).toBe(true);
    expect(subs.every((s) => s.language !== 'ptg')).toBe(true);
  });

  test('episode-7 search keeps only ep7 and drops ep6', async () => {
    mock(() => new Response(FIXTURE, { status: 200 }));
    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles.length).toBeGreaterThan(0);
    expect(result.subtitles.every((s) => episodeFromRelease(s.release ?? '') === 7)).toBe(true);
    expect(result.subtitles.some((s) => /S01E06/i.test(s.release ?? ''))).toBe(false);

    const ep7Portuguese = result.subtitles.filter((s) => s.language === 'pob');
    expect(ep7Portuguese.length).toBeGreaterThanOrEqual(8);
    expect(ep7Portuguese.every((s) => !/S01E06/i.test(s.release ?? ''))).toBe(true);
    // Real labels: "Portuguese (Brazilian) / Português (Brasil)", "Portuguese[BR]".
    expect(result.subtitles.find((s) => s.id === 'animetosho-3862104')?.language).toBe('pob');
    expect(result.subtitles.find((s) => s.id === 'animetosho-3862075')?.language).toBe('pob');
  });

  test('an episode-7 Portuguese candidate is ASS', async () => {
    mock(() => new Response(FIXTURE, { status: 200 }));
    const result = await new AnimeToshoProvider().search(query());
    const ass = result.subtitles.find((s) => s.language === 'pob' && s.format === 'ass');
    expect(ass).toBeDefined();
    expect(ass?.id).toBe('animetosho-3862104');
    expect(ass?.url).toContain('/download/710464/subs/file/3862104');
  });

  test('episode-6 search returns ep6 only', async () => {
    mock(() => new Response(FIXTURE, { status: 200 }));
    const result = await new AnimeToshoProvider().search(query({ episode: 6 }));
    expect(result.subtitles.length).toBeGreaterThan(0);
    expect(result.subtitles.every((s) => episodeFromRelease(s.release ?? '') === 6)).toBe(true);
    expect(result.subtitles.some((s) => /S01E07/i.test(s.release ?? ''))).toBe(false);
  });

  test('no episode requested (movie / season pack) does not filter', async () => {
    mock(() => new Response(FIXTURE, { status: 200 }));
    const result = await new AnimeToshoProvider().search(query({ type: 'movie', episode: undefined }));
    expect(result.subtitles.some((s) => episodeFromRelease(s.release ?? '') === 7)).toBe(true);
    expect(result.subtitles.some((s) => episodeFromRelease(s.release ?? '') === 6)).toBe(true);
  });
});

describe('title-first query strategy', () => {
  test('first request is q=Psyren; no supplement when ep7 is already present', async () => {
    const queries: string[] = [];
    mock((url) => {
      queries.push(new URL(url).searchParams.get('q') ?? '');
      return new Response(FIXTURE, { status: 200 });
    });
    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles.length).toBeGreaterThan(0);
    expect(queries[0]).toBe('Psyren');
    expect(queries.every((q) => q === 'Psyren')).toBe(true);
  });

  test('supplement pass runs and unions when title-only lacks the episode', async () => {
    const queries: string[] = [];
    mock((url) => {
      const q = new URL(url).searchParams.get('q') ?? '';
      queries.push(q);
      return new Response(q === 'Psyren 7' ? FIXTURE : EP6_ONLY, { status: 200 });
    });
    const result = await new AnimeToshoProvider().search(query());
    expect(queries[0]).toBe('Psyren');
    expect(queries).toContain('Psyren 7');
    expect(result.subtitles.length).toBeGreaterThan(0);
    expect(result.subtitles.every((s) => episodeFromRelease(s.release ?? '') === 7)).toBe(true);
  });
});

describe('bounds and totality', () => {
  test('caps the union at 200 candidates', async () => {
    const anchors = Array.from(
      { length: 250 },
      (_, i) => `<a href="/download/1/subs/file/${1000 + i}">English [eng, SRT]</a>`,
    ).join(' ');
    const html = `<div class="home_list_entry"><div class="link"><a href="/view/1">Movie</a></div>${anchors}</div>`;
    mock(() => new Response(html, { status: 200 }));
    const result = await new AnimeToshoProvider().search(
      query({ type: 'movie', title: 'Movie', episode: undefined, languages: ['eng'] }),
    );
    expect(result.subtitles).toHaveLength(200);
  });

  test('empty exact-episode set returns [] instead of guessing', async () => {
    mock(() => new Response(EP6_ONLY, { status: 200 }));
    const result = await new AnimeToshoProvider().search(query({ episode: 7 }));
    expect(result.subtitles).toEqual([]);
  });
});
