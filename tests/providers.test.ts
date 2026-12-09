/**
 * Provider + matching smoke tests. No real network: `globalThis.fetch` is
 * replaced per test with a router that fabricates each provider's payload.
 * Covers: response mapping, auth/legacy fallbacks, episode filtering,
 * language rules, manager dedupe/cache/breaker/deadline.
 */

import { afterEach, describe, expect, test } from 'bun:test';
import { loadEnv } from '../src/config/env';
import { createCinemetaClient } from '../src/meta/cinemeta';
import { createKitsuClient } from '../src/meta/kitsu';
import { capRequestedLanguages, getLanguageName, isSameLanguage, iso6391, iso6391Basic, normalizeLanguage, normalizeLang } from '../src/matching/languages';
import { AnimeToshoProvider } from '../src/providers/animetosho';
import type { Provider, ProviderSearchOptions, ProviderSearchResult } from '../src/providers/base';
import { createProviderManager } from '../src/providers/index';
import { ProviderManager, dedupe } from '../src/providers/manager';
import { OpenSubtitlesProvider, buildLegacyTitlePath, mapLegacyLanguage } from '../src/providers/opensubtitles';
import { SubDlProvider } from '../src/providers/subdl';
import { SubSourceProvider } from '../src/providers/subsource';
import { WyzieProvider } from '../src/providers/wyzie';
import type { SearchQuery, SubtitleCandidate } from '../src/types';

const originalFetch = globalThis.fetch;
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mock(handler: Handler): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function query(partial: Partial<SearchQuery> = {}): SearchQuery {
  return { type: 'series', imdbId: 'tt0944947', languages: ['pob'], season: 1, episode: 2, ...partial };
}

describe('languages', () => {
  test('normalizes variants to canonical codes', () => {
    expect(normalizeLanguage('pt-br')).toBe('pob');
    expect(normalizeLanguage('Portuguese (Brazil)')).toBe('pob');
    expect(normalizeLanguage('pt-pt')).toBe('ptg');
    expect(normalizeLanguage('pob')).toBe('pob');
    expect(normalizeLanguage('por')).toBe('por');
    expect(normalizeLanguage('fre')).toBe('fra');
    expect(normalizeLanguage('ger')).toBe('deu');
    expect(normalizeLanguage('chi')).toBe('zho');
    expect(normalizeLanguage('may')).toBe('msa');
    expect(normalizeLanguage('rum')).toBe('ron');
    expect(normalizeLanguage('slo')).toBe('slk'); // Slovak (2B), not Slovenian
    expect(normalizeLanguage('slovenian')).toBe('slv');
    expect(normalizeLanguage('')).toBeNull();
    expect(normalizeLang(undefined)).toBe('eng');
  });

  test('isSameLanguage keeps pob/ptg distinct, generic por is Brazilian-friendly', () => {
    expect(isSameLanguage('pob', 'pt-br')).toBe(true);
    expect(isSameLanguage('pob', 'ptg')).toBe(false);
    expect(isSameLanguage('por', 'pob')).toBe(true);
    expect(isSameLanguage('por', 'ptg')).toBe(false); // never European
    expect(isSameLanguage('zho', 'zht')).toBe(false);
    expect(isSameLanguage('eng', 'pob')).toBe(false);
    expect(isSameLanguage(null, 'eng')).toBe(false);
  });

  test('capRequestedLanguages caps at 3, dedupes, defaults to eng', () => {
    expect(capRequestedLanguages(['pt-br', 'pt', 'eng', 'fra', 'deu'])).toEqual(['pob', 'por', 'eng']);
    expect(capRequestedLanguages(['pt-br', 'pob', 'pt-br'])).toEqual(['pob']);
    expect(capRequestedLanguages([])).toEqual(['eng']);
    expect(capRequestedLanguages(['xx-unknown'])).toEqual(['xx-unknown']);
  });

  test('display names and ISO639-1 helpers', () => {
    expect(getLanguageName('pob')).toBe('Portuguese (Brazil)');
    expect(iso6391('pob')).toBe('pt-br');
    expect(iso6391Basic('pob')).toBe('pt'); // OpenSubtitles wants plain ISO639-1
    expect(iso6391('eng')).toBe('en');
  });
});

describe('opensubtitles', () => {
  test('official v1: maps attributes and resolves download link', async () => {
    const seen: string[] = [];
    let downloads = 0;
    mock((url, init) => {
      seen.push(url);
      if (url.includes('/subtitles?')) {
        expect((init?.headers as Record<string, string>)['Api-Key']).toBe('secret');
        expect(url).toContain('imdb_id=tt0944947');
        expect(url).toContain('languages=');
        expect(url).toContain('season_number=1');
        expect(url).toContain('episode_number=2');
        expect(url).toContain('type=episode'); // official enum: movie|episode|all
        return json({
          data: [{
            id: '101',
            attributes: {
              language: 'pt-br', release: 'Game.of.Thrones.S01E02.1080p',
              download_count: 42, from_trusted: true, hearing_impaired: false,
              files: [{ file_id: 77, file_name: 'got.s01e02.srt' }],
            },
          }],
        });
      }
      if (url.includes('/download')) {
        downloads++;
        expect(init?.method).toBe('POST');
        expect(init?.body).toBe(JSON.stringify({ file_id: 77 }));
        return json({ link: 'https://dl.opensubtitles.org/get/77' });
      }
      return new Response('unexpected', { status: 500 });
    });

    const provider = new OpenSubtitlesProvider({ apiKey: 'secret', allowLegacy: false, throttleMs: 0 });
    expect(provider.enabled).toBe(true);
    const { subtitles } = await provider.search(query());
    expect(subtitles).toHaveLength(1);
    const sub = subtitles[0] as SubtitleCandidate;
    expect(sub.url).toBe('https://dl.opensubtitles.org/get/77');
    expect(sub.language).toBe('pob');
    expect(sub.release).toBe('Game.of.Thrones.S01E02.1080p');
    expect(sub.format).toBe('srt');
    expect(sub.downloads).toBe(42);
    expect(seen).toHaveLength(2);
    // Second search re-queries the API but reuses the 5-min link cache.
    await provider.search(query());
    expect(seen).toHaveLength(3);
    expect(downloads).toBe(1);
  });

  test('no key + allowLegacy: legacy REST with VLSub header', async () => {
    let hit = '';
    mock((url, init) => {
      hit = url;
      expect((init?.headers as Record<string, string>)['X-User-Agent']).toBe('VLSub 0.10.3');
      expect(url.startsWith('https://rest.opensubtitles.org/search/')).toBe(true);
      expect(url).toContain('imdbid-0944947');
      expect(url).toContain('episode-2');
      expect(url).toContain('sublanguageid-pob');
      return json([{
        IDSubtitle: '55', ISO639: 'pob', SubDownloadLink: 'https://dl.legacy/55',
        SubFileName: 'got.s01e02.srt', SubFormat: 'srt', MovieReleaseName: 'GoT.S01E02',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    expect(provider.enabled).toBe(true);
    const { subtitles } = await provider.search(query());
    expect(hit).toContain('rest.opensubtitles.org');
    expect(subtitles).toHaveLength(1);
    expect((subtitles[0] as SubtitleCandidate).language).toBe('pob');
    expect((subtitles[0] as SubtitleCandidate).url).toBe('https://dl.legacy/55');
  });

  test('401 on official falls back to legacy when allowed', async () => {
    let phase = 0;
    mock((url) => {
      if (url.includes('api.opensubtitles.com')) { phase = 1; return new Response('', { status: 401 }); }
      expect(phase).toBe(1);
      return json([{ IDSubtitle: '7', ISO639: 'eng', SubDownloadLink: 'https://dl/7', SubFormat: 'srt' }]);
    });
    const provider = new OpenSubtitlesProvider({ apiKey: 'bad', allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(query({ languages: ['eng'] }));
    expect(subtitles).toHaveLength(1);
  });

  test('401 without legacy allowed returns empty', async () => {
    mock(() => new Response('', { status: 401 }));
    const provider = new OpenSubtitlesProvider({ apiKey: 'bad', allowLegacy: false, throttleMs: 0 });
    const { subtitles } = await provider.search(query());
    expect(subtitles).toEqual([]);
  });
});

describe('opensubtitles legacy title fallback', () => {
  const titleQuery = (partial: Partial<SearchQuery> = {}): SearchQuery =>
    query({
      imdbId: 'tt41153966',
      title: 'The Vermilion Mask',
      season: 1,
      episode: 3,
      languages: ['pob'],
      ...partial,
    });

  test('buildLegacyTitlePath shapes for series, seasonless, movie, empty title', () => {
    expect(buildLegacyTitlePath(titleQuery())).toBe(
      '/search/episode-3/query-the-vermilion-mask/season-1',
    );
    expect(buildLegacyTitlePath(titleQuery({ season: undefined }))).toBe(
      '/search/query-the-vermilion-mask',
    );
    expect(
      buildLegacyTitlePath(titleQuery({ type: 'movie', season: undefined, episode: undefined })),
    ).toBe('/search/query-the-vermilion-mask');
    expect(buildLegacyTitlePath(titleQuery({ title: '   ' }))).toBeNull();
    expect(buildLegacyTitlePath(titleQuery({ title: undefined }))).toBeNull();
  });

  test('legacy pb maps to the requested pob variant', () => {
    expect(mapLegacyLanguage('pb', ['pob'])).toBe('pob');
    expect(mapLegacyLanguage('pb', ['eng'])).toBe('pob'); // still Brazilian
    expect(mapLegacyLanguage('pt', ['pob'])).toBe('pob'); // generic is Brazil-friendly
  });

  test('falls back to the title path when the IMDb path returns zero rows', async () => {
    const hits: string[] = [];
    mock((url) => {
      hits.push(url);
      if (url.includes('imdbid-')) return json([]);
      expect(url).toContain('/search/episode-3/query-the-vermilion-mask/season-1');
      return json([{
        IDSubtitle: '1', IDSubtitleFile: '9001', ISO639: 'pob',
        SubDownloadLink: 'https://dl/9001', SubFileName: 'vermilion.s01e03.srt',
        SubFormat: 'srt', MovieReleaseName: 'The.Vermilion.Mask.S01E03',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(titleQuery());
    expect(hits).toHaveLength(2);
    expect(hits[1]).toContain('query-the-vermilion-mask');
    expect(subtitles).toHaveLength(1);
    expect((subtitles[0] as SubtitleCandidate).language).toBe('pob');
  });

  test('does not fall back for a movie whose IMDb path already returned rows', async () => {
    const hits: string[] = [];
    mock((url) => {
      hits.push(url);
      return json([{
        IDSubtitle: '2', IDSubtitleFile: '7002', ISO639: 'pob',
        SubDownloadLink: 'https://dl/7002', SubFormat: 'srt',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(
      query({
        type: 'movie', imdbId: 'tt0816692', title: 'Interstellar',
        season: undefined, episode: undefined, languages: ['pob'],
      }),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('imdbid-0816692');
    expect(subtitles).toHaveLength(1);
  });

  test('falls back when IMDb rows exist but none match a requested language', async () => {
    const hits: string[] = [];
    mock((url) => {
      hits.push(url);
      if (url.includes('imdbid-')) {
        return json([{
          IDSubtitle: '3', IDSubtitleFile: '7003', ISO639: 'eng',
          SubDownloadLink: 'https://dl/7003', SubFormat: 'srt',
        }]);
      }
      return json([{
        IDSubtitle: '4', IDSubtitleFile: '7004', ISO639: 'pob',
        SubDownloadLink: 'https://dl/7004', SubFormat: 'srt',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(titleQuery());
    expect(hits).toHaveLength(2);
    expect(subtitles).toHaveLength(2);
    expect(subtitles.map((s) => (s as SubtitleCandidate).language).sort()).toEqual(['eng', 'pob']);
  });

  test('tags each row with the path that produced it', async () => {
    mock((url) => {
      if (url.includes('imdbid-')) {
        return json([{
          IDSubtitle: '11', IDSubtitleFile: '9011', ISO639: 'eng',
          SubDownloadLink: 'https://dl/9011', SubFormat: 'srt',
        }]);
      }
      return json([{
        IDSubtitle: '12', IDSubtitleFile: '9012', ISO639: 'pob',
        SubDownloadLink: 'https://dl/9012', SubFormat: 'srt',
        MovieReleaseName: 'House.of.the.Dragon.S01E03',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(titleQuery());
    const tags = new Map(subtitles.map((s) => [s.id, (s as SubtitleCandidate).source]));
    expect(tags.get('os-11')).toBe('legacy-imdb');
    expect(tags.get('os-12')).toBe('legacy-title-fallback');
  });

  test('dedupes by IDSubtitleFile when both paths return the same file', async () => {    const shared = {
      IDSubtitle: '55', IDSubtitleFile: '8123', ISO639: 'ptg',
      SubDownloadLink: 'https://dl/8123', SubFileName: 'same.srt',
      SubFormat: 'srt', MovieReleaseName: 'Same.Release',
    };
    mock((url) => {
      if (url.includes('imdbid-')) return json([shared]);
      return json([
        shared,
        { IDSubtitle: '56', IDSubtitleFile: '8124', ISO639: 'pob', SubDownloadLink: 'https://dl/8124', SubFormat: 'srt' },
      ]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(titleQuery());
    expect(subtitles).toHaveLength(2);
    expect(subtitles.filter((s) => (s as SubtitleCandidate).id === 'os-55')).toHaveLength(1);
  });

  test('merged fallback candidate keeps every field the scorer reads', async () => {
    mock((url) => {
      if (url.includes('imdbid-')) return json([]);
      return json([{
        IDSubtitle: '42', IDSubtitleFile: '5544', ISO639: 'por',
        SubDownloadLink: '', SubFileName: 'vermilion.s01e03.1080p.srt',
        SubFormat: 'srt', MovieReleaseName: 'The.Vermilion.Mask.S01E03.1080p',
      }]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search(titleQuery({ languages: ['pob'] }));
    expect(subtitles).toHaveLength(1);
    const sub = subtitles[0] as SubtitleCandidate;
    expect(sub.provider).toBe('opensubtitles');
    expect(sub.id).toBe('os-42');
    expect(sub.language).toBe('pob'); // generic `por` canonicalised to requested pob
    expect(sub.url).toBe('https://dl.opensubtitles.org/en/download/file/5544'); // DL fallback by id
    expect(sub.fileName).toBe('vermilion.s01e03.1080p.srt');
    expect(sub.format).toBe('srt');
    expect(sub.release).toBe('The.Vermilion.Mask.S01E03.1080p');
  });
});

describe('animetosho', () => {
  const html = `
    <div class="home_list_entry">
      <div class="link"><a href="/news/123">[Erai-raws] Wistoria - 05</a></div>
      <a href="/download/616712/subs/file/61736">Portuguese[BR] [por, ASS]</a>
      <a href="/download/616712/subs/file/61737">English [eng, SRT]</a>
    </div>
    <div class="home_list_entry">
      <div class="link"><a href="/news/124">[SubsPlease] Wistoria - 05</a></div>
      <a href="/download/616800/subs/file/61740">Portuguese [PT] [por, ASS]</a>
    </div>`;

  test('scrapes attachment rows without cheerio', async () => {
    const urls: string[] = [];
    mock((url) => {
      urls.push(url);
      expect(url).toContain('disp=attachments');
      expect(new URL(url).searchParams.get('q')).toBe('Wistoria 2'); // episode variant (episode=2)
      return new Response(html, { status: 200 });
    });

    process.env.ANIMETOSHO_ENABLE = '1';
    try {
      const provider = new AnimeToshoProvider();
      const { subtitles } = await provider.search(query({ imdbId: undefined, title: 'Wistoria', languages: ['pob'] }));
      expect(urls.length).toBeGreaterThanOrEqual(1);
      expect(subtitles).toHaveLength(3); // <10 on page 1 → single page

      const [br, eng, pt] = subtitles as SubtitleCandidate[];
      expect(br?.language).toBe('pob');
      expect(br?.format).toBe('ass');
      expect(br?.url).toBe('https://animetosho.org/download/616712/subs/file/61736');
      expect(br?.release).toBe('[Erai-raws] Wistoria - 05');
      expect(eng?.language).toBe('eng');
      expect(eng?.format).toBe('srt');
      expect(pt?.language).toBe('ptg'); // PT marker wins over generic
      expect(pt?.id).toBe('animetosho-61740');
    } finally {
      delete process.env.ANIMETOSHO_ENABLE;
    }
  });

  test('missing title returns empty without fetching', async () => {
    let called = false;
    mock(() => { called = true; return new Response(''); });
    const { subtitles } = await new AnimeToshoProvider().search(query({ title: undefined }));
    expect(subtitles).toEqual([]);
    expect(called).toBe(false);
  });
});

describe('subdl', () => {
  test('normalizes relative URLs, strips api_key, maps fields', async () => {
    let hit = '';
    mock((url) => {
      hit = url;
      return json({
        subtitles: [{
          subtitleId: 9,
          url: '/subtitle/123?api_key=leak&x=1',
          language: 'pt-br',
          release_name: 'Show.S01E02.1080p.WEB.srt',
          name: 'Show S01E02',
        }],
      });
    });

    const provider = new SubDlProvider({ apiKey: 'secret' });
    expect(provider.enabled).toBe(true);
    const { subtitles } = await provider.search(query());
    expect(hit).toContain('api_key=secret'); // sent on the API call...
    expect(hit).toContain('subs_per_page=30');
    expect(hit).toContain('season_number=1');
    const sub = subtitles[0] as SubtitleCandidate;
    expect(sub.url).toBe('https://dl.subdl.com/subtitle/123?x=1'); // ...never on download
    expect(sub.url).not.toContain('api_key');
    expect(sub.language).toBe('pob');
    expect(sub.format).toBe('srt');
    expect(sub.provider).toBe('subdl');
  });

  test('disabled without key', async () => {
    const provider = new SubDlProvider({ apiKey: undefined });
    // env may carry SUBDL_API_KEY in CI — force the disabled path explicitly.
    const disabled = new SubDlProvider({ apiKey: '' });
    expect(provider.name).toBe('subdl');
    expect(disabled.enabled).toBe(false);
    const { subtitles } = await disabled.search(query());
    expect(subtitles).toEqual([]);
  });
});

describe('subsource', () => {
  test('two-step resolve + episode filter + zip urls', async () => {
    const urls: string[] = [];
    mock((url, init) => {
      urls.push(url);
      expect((init?.headers as Record<string, string>)['X-API-Key']).toBe('secret');
      if (url.includes('/movies/search')) {
        expect(url).toContain('searchType=imdb');
        return json({ success: true, data: [{ movieId: 42, title: 'Show' }] });
      }
      if (url.includes('/subtitles?movieId=42')) {
        return json({
          success: true,
          data: [
            { subtitleId: 1, language: 'pt-br', releaseInfo: ['Show.S01E02.1080p', 'WEB'] },
            { subtitleId: 2, language: 'pt-br', releaseInfo: 'Show.S01E05.1080p' },
            { subtitleId: 3, language: 'eng', releaseInfo: 'Show complete season' },
          ],
        });
      }
      return new Response('unexpected', { status: 500 });
    });

    const provider = new SubSourceProvider({ apiKey: 'secret', throttleMs: 0 });
    const { subtitles } = await provider.search(query());
    expect(urls).toHaveLength(2);
    expect(subtitles).toHaveLength(1); // only S01E02 survives the exact filter
    const sub = subtitles[0] as SubtitleCandidate;
    expect(sub.url).toContain('/subtitles/1/download?api_key=secret');
    expect(sub.format).toBe('zip');
    expect(sub.language).toBe('pob');
    expect(sub.release).toBe('Show.S01E02.1080p WEB');
  });

  test('no exact episode: falls back to marker-less rows', async () => {
    mock((url) => {
      if (url.includes('/movies/search')) return json({ success: true, data: [{ movieId: 7 }] });
      return json({
        success: true,
        data: [
          { subtitleId: 9, language: 'eng', releaseInfo: 'Show.S01E05' },
          { subtitleId: 10, language: 'eng', releaseInfo: 'batch' },
        ],
      });
    });
    const provider = new SubSourceProvider({ apiKey: 'secret', throttleMs: 0 });
    const { subtitles } = await provider.search(query({ languages: ['eng'] }));
    expect(subtitles).toHaveLength(1);
    expect((subtitles[0] as SubtitleCandidate).id).toBe('subsource-10');
  });
});

describe('wyzie', () => {
  test('sends x-api-key + language param and maps display names', async () => {
    let hit = '';
    let headers: Record<string, string> = {};
    mock((url, init) => {
      hit = url;
      headers = (init?.headers ?? {}) as Record<string, string>;
      return json([{
        url: 'https://cdn.example/sub.vtt',
        language: 'Portuguese (Brazil)',
        format: 'ass',
        release: 'Show.S01E02.1080p',
      }]);
    });

    const provider = new WyzieProvider({ apiKey: 'secret' });
    const { subtitles } = await provider.search(query({ languages: ['pob', 'eng'] }));
    expect(hit).toContain('id=tt0944947');
    expect(hit).toContain('season=1');
    expect(hit).toContain('episode=2');
    expect(hit).toContain('language=pt-br,en');
    expect(headers['x-api-key']).toBe('secret');
    const sub = subtitles[0] as SubtitleCandidate;
    expect(sub.language).toBe('pob');
    expect(sub.format).toBe('ass');
    expect(sub.url).toBe('https://cdn.example/sub.vtt');
  });

  test('429 quota returns empty after exactly one base-layer retry', async () => {
    let calls = 0;
    mock(() => { calls++; return new Response('', { status: 429 }); });
    const { subtitles } = await new WyzieProvider({ apiKey: 'secret' }).search(query());
    expect(subtitles).toEqual([]);
    expect(calls).toBe(2); // initial + single jittered retry
  });
});

describe('meta', () => {
  test('cinemeta maps name/runtime/year and caches', async () => {
    let calls = 0;
    mock(() => {
      calls++;
      return json({ meta: { name: 'Game of Thrones', runtime: '1h 20min', year: 2011 } });
    });
    const client = createCinemetaClient();
    const meta = await client.getMeta('series', 'tt0944947');
    expect(meta).toEqual({ name: 'Game of Thrones', runtimeMin: 80, year: 2011 });
    expect(await client.getMeta('series', 'tt0944947')).toEqual(meta);
    expect(calls).toBe(1);
    expect(await client.getMeta('series', 'bad-id')).toBeNull();
  });

  test('cinemeta tolerates failure', async () => {
    mock(() => { throw new Error('network down'); });
    expect(await createCinemetaClient().getMeta('movie', 'tt0133093')).toBeNull();
  });

  test('kitsu strips prefix and returns canonical title', async () => {
    let hit = '';
    mock((url) => {
      hit = url;
      return json({ data: { attributes: { canonicalTitle: 'Sousou no Frieren', titles: { en: 'Frieren' } } } });
    });
    const client = createKitsuClient();
    expect(await client.getTitle('kitsu:42')).toBe('Sousou no Frieren');
    expect(hit).toBe('https://kitsu.io/api/edge/anime/42');
    expect(await client.getTitle('kitsu:abc')).toBeNull();
  });
});

describe('provider manager', () => {
  function fake(
    name: string,
    impl: (query: SearchQuery, opts?: ProviderSearchOptions) => Promise<ProviderSearchResult>,
  ): Provider & { calls: number } {
    const provider = {
      name,
      enabled: true,
      calls: 0,
      async search(q: SearchQuery, o?: ProviderSearchOptions) {
        provider.calls++;
        return impl(q, o);
      },
      health: () => ({ id: name, name, ok: true, checkedAt: new Date().toISOString() }),
    };
    return provider as Provider & { calls: number };
  }

  const cand = (over: Partial<SubtitleCandidate> = {}): SubtitleCandidate => ({
    provider: 'x', id: '1', language: 'pob', url: 'https://u/1', ...over,
  });

  test('never throws: failing provider yields empty + health', async () => {
    const bad = fake('bad', async () => { throw new Error('boom'); });
    const good = fake('good', async () => ({ subtitles: [cand({ provider: 'good' })] }));
    const manager = new ProviderManager({ providers: [bad, good], deadlineMs: 500 });

    const result = await manager.searchAll(query());
    expect(result.subtitles).toHaveLength(1);
    const health = Object.fromEntries(result.providerHealth.map((h) => [h.name, h]));
    expect(health.bad?.ok).toBe(false);
    expect(health.bad?.lastError).toBe('boom');
    expect(health.good?.ok).toBe(true);
  });

  test('dedupe across providers by source|language|format|release|url', async () => {
    const a = fake('a', async () => ({ subtitles: [cand({ provider: 'a', release: 'Rel.1080p' })] }));
    const b = fake('b', async () => ({ subtitles: [cand({ provider: 'b', release: 'rel.1080p' })] }));
    const manager = new ProviderManager({ providers: [a, b], deadlineMs: 500 });
    const result = await manager.searchAll(query());
    // Dedupe key includes `source`: identical rows from different providers
    // both survive (the matcher ranks them), exact self-dupes collapse.
    expect(result.subtitles).toHaveLength(2);
    expect(dedupe([cand({ release: 'A' }), cand({ release: 'A' }), cand({ url: 'https://u/2' })])).toHaveLength(2);
  });

  test('negative cache: empty results are not re-fetched for 5 min', async () => {
    const p = fake('p', async () => ({ subtitles: [] }));
    const manager = new ProviderManager({ providers: [p], deadlineMs: 500 });
    expect((await manager.searchAll(query())).subtitles).toEqual([]);
    expect((await manager.searchAll(query())).subtitles).toEqual([]);
    expect(p.calls).toBe(1);
    // Different episode → different key → new fan-out.
    await manager.searchAll(query({ episode: 3 }));
    expect(p.calls).toBe(2);
  });

  test('inflight collapse: concurrent identical searches share one fan-out', async () => {
    const p = fake('p', async () => {
      await new Promise((r) => setTimeout(r, 10));
      return { subtitles: [cand()] };
    });
    const manager = new ProviderManager({ providers: [p], deadlineMs: 500 });
    const [r1, r2] = await Promise.all([manager.searchAll(query()), manager.searchAll(query())]);
    expect(r1.subtitles).toHaveLength(1);
    expect(r2.subtitles).toHaveLength(1);
    expect(p.calls).toBe(1);
  });

  test('circuit breaker opens after 5 failures and skips the provider', async () => {
    const p = fake('p', async () => { throw new Error('down'); });
    const manager = new ProviderManager({ providers: [p], deadlineMs: 500 });
    for (let i = 0; i < 5; i++) {
      manager.clearCache();
      await manager.searchAll(query({ episode: i + 1 }));
    }
    expect(p.calls).toBe(5);

    manager.clearCache();
    const result = await manager.searchAll(query({ episode: 99 }));
    expect(p.calls).toBe(5); // open breaker → skipped
    const health = result.providerHealth.find((h) => h.name === 'p');
    expect(health?.ok).toBe(false);
    expect(health?.lastError).toContain('circuit-open');
  });

  test('per-provider deadline: hung provider resolves empty and never hangs', async () => {
    const hung = fake('hung', () => new Promise<ProviderSearchResult>(() => {}));
    const fast = fake('fast', async () => ({ subtitles: [cand({ provider: 'fast' })] }));
    const manager = new ProviderManager({ providers: [hung, fast], deadlineMs: 60 });

    const started = Date.now();
    const result = await manager.searchAll(query());
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result.subtitles).toHaveLength(1);
    const health = result.providerHealth.find((h) => h.name === 'hung');
    expect(health?.ok).toBe(false);
    expect(health?.lastError).toContain('deadline exceeded');
  });

  test('createProviderManager registers all five sources', () => {
    const manager = createProviderManager(loadEnv({ mode: 'desktop' }));
    expect(manager.list().map((p) => p.name)).toEqual(
      ['opensubtitles', 'animetosho', 'subdl', 'subsource', 'wyzie'],
    );
  });
});
