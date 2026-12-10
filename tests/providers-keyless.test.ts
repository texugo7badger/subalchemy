/**
 * Keyless provider path. No real network: globalThis.fetch is replaced per
 * test with a tiny router. Covers the OpenSubtitles legacy title search used
 * by Kitsu (no IMDb id), slug generation, episode paths, language mapping, the
 * allowLegacy default and the degraded AnimeTosho default.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { loadEnv } from '../src/config/env';
import {
  createDefaultProviders,
  providerBootState,
} from '../src/providers';
import { resolveAllowLegacy } from '../src/config/userConfig';
import {
  AnimeToshoProvider,
  ANIMETOSHO_DISABLED_REASON,
} from '../src/providers/animetosho';
import {
  OpenSubtitlesProvider,
  buildLegacyPath,
  mapLegacyLanguage,
  slugifyTitle,
} from '../src/providers/opensubtitles';
import type { SearchQuery } from '../src/types';

const originalFetch = globalThis.fetch;
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mock(handler: Handler): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const legacyEntry = {
  IDSubtitle: '123',
  IDSubtitleFile: '456',
  ISO639: 'pt-br',
  SubDownloadLink: 'https://dl.opensubtitles.org/en/download/sub/456',
  SubFileName: 'naruto.srt',
  SubFormat: 'srt',
  MovieReleaseName: 'Naruto Shippuden',
};

function query(partial: Partial<SearchQuery> = {}): SearchQuery {
  return { type: 'series', languages: ['eng'], title: 'Naruto Shippuden', episode: 1, ...partial };
}

beforeEach(() => {
  // Pin the keyless path regardless of the developer's shell.
  delete process.env.OS_API_KEY;
  delete process.env.OS_ALLOW_LEGACY;
  delete process.env.ANIMETOSHO_DISABLE;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('slug generation', () => {
  test('lowercases, strips accents and collapses non-alphanumerics', () => {
    expect(slugifyTitle('Naruto Shippuden')).toBe('naruto-shippuden');
    expect(slugifyTitle('  Naruto: Shippuden (2007) ')).toBe('naruto-shippuden-2007');
    expect(slugifyTitle('Amélie & Co.')).toBe('amelie-co');
    expect(slugifyTitle('   ')).toBe('');
  });
});

describe('legacy path building', () => {
  test('single-language title path uses hyphens, never %20', () => {
    const path = buildLegacyPath({ type: 'series', title: 'Naruto Shippuden', languages: ['eng'] });
    expect(path).toBe('/search/query-naruto-shippuden/sublanguageid-eng');
    expect(path).not.toContain('%20');
  });

  test('multi-language title path omits sublanguageid', () => {
    const path = buildLegacyPath({
      type: 'movie',
      title: 'Naruto Shippuden',
      languages: ['eng', 'pob'],
    });
    expect(path).toBe('/search/query-naruto-shippuden');
  });

  test('episode title path leads with episode', () => {
    const path = buildLegacyPath({
      type: 'series',
      title: 'Naruto Shippuden',
      episode: 52,
      languages: ['pob'],
    });
    expect(path).toBe('/search/episode-52/query-naruto-shippuden/sublanguageid-pob');
  });

  test('IMDb queries keep the imdbid path', () => {
    const path = buildLegacyPath({
      type: 'series',
      imdbId: 'tt0944947',
      season: 1,
      episode: 1,
      languages: ['eng'],
    });
    expect(path).toBe('/search/episode-1/imdbid-0944947/season-1/sublanguageid-eng');
  });

  test('no id and no title yields no path', () => {
    expect(buildLegacyPath({ type: 'movie', languages: ['eng'] })).toBeNull();
  });
});

describe('legacy language mapping', () => {
  test('Brazilian variants map to the requested pob variant', () => {
    for (const iso of ['pob', 'pt-br', 'pt', 'por']) {
      expect(mapLegacyLanguage(iso, ['pob'])).toBe('pob');
    }
  });

  test('English stays eng', () => {
    expect(mapLegacyLanguage('en', ['eng'])).toBe('eng');
    expect(mapLegacyLanguage('eng', ['eng'])).toBe('eng');
  });

  test('unknown defaults to eng', () => {
    expect(mapLegacyLanguage(undefined, ['pob'])).toBe('eng');
  });
});

describe('OpenSubtitles keyless title search', () => {
  test('hits the legacy title URL for a Kitsu-style query (no IMDb)', async () => {
    const seen: string[] = [];
    mock((url) => {
      seen.push(url);
      return json([legacyEntry]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    const { subtitles } = await provider.search({
      type: 'series',
      kitsuId: '1555',
      title: 'Naruto Shippuden',
      season: 1,
      episode: 1,
      languages: ['pob'],
    });

    expect(seen[0]).toBe(
      'https://rest.opensubtitles.org/search/episode-1/query-naruto-shippuden/sublanguageid-pob',
    );
    expect(subtitles).toHaveLength(1);
    expect(subtitles[0]?.language).toBe('pob');
  });

  test('sends the VLSub user-agent on the title path', async () => {
    let header = '';
    mock((_url, init) => {
      header = (init?.headers as Record<string, string>)['X-User-Agent'] ?? '';
      return json([]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: true, throttleMs: 0 });
    await provider.search(query({ episode: undefined }));

    expect(header).toBe('VLSub 0.10.3');
  });

  test('legacy disabled and no key returns nothing without a request', async () => {
    let calls = 0;
    mock(() => {
      calls += 1;
      return json([]);
    });

    const provider = new OpenSubtitlesProvider({ allowLegacy: false, throttleMs: 0 });
    const { subtitles } = await provider.search(query());

    expect(subtitles).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe('allowLegacy default', () => {
  test('keyless desktop defaults ON', () => {
    expect(resolveAllowLegacy({}, { mode: 'desktop' })).toBe(true);
  });

  test('explicit false keeps working (VPS / API-only)', () => {
    expect(resolveAllowLegacy({ allowLegacy: false }, { mode: 'desktop' })).toBe(false);
    expect(resolveAllowLegacy({ allowLegacy: false }, { mode: 'server' })).toBe(false);
  });

  test('explicit true works on a server', () => {
    expect(resolveAllowLegacy({ allowLegacy: true }, { mode: 'server' })).toBe(true);
  });

  test('server with no explicit choice stays API-only', () => {
    expect(resolveAllowLegacy(null, { mode: 'server' })).toBe(false);
  });

  test('env override is honored when the config is silent', () => {
    expect(resolveAllowLegacy(null, { mode: 'server', envAllowLegacy: true })).toBe(true);
  });

  test('an API key disables the keyless default', () => {
    expect(resolveAllowLegacy({ osApiKey: 'key' }, { mode: 'desktop' })).toBe(false);
  });
});

describe('AnimeTosho enablement', () => {
  test('enabled by default, healthy, no error row', () => {
    const provider = new AnimeToshoProvider();
    expect(provider.enabled).toBe(true);
    const health = provider.health();
    expect(health.ok).toBe(true);
    expect(health.lastError).toBeUndefined();
  });

  test('ANIMETOSHO_DISABLE=1 opts out with a health reason', () => {
    process.env.ANIMETOSHO_DISABLE = '1';
    const provider = new AnimeToshoProvider();
    expect(provider.enabled).toBe(false);
    expect(provider.health().lastError).toBe(ANIMETOSHO_DISABLED_REASON);
    delete process.env.ANIMETOSHO_DISABLE;
  });

  test('disabled search makes no request', async () => {
    process.env.ANIMETOSHO_DISABLE = '1';
    let calls = 0;
    mock(() => {
      calls += 1;
      return json([]);
    });

    const provider = new AnimeToshoProvider();
    const result = await provider.search(query());

    expect(result.subtitles).toEqual([]);
    expect(calls).toBe(0);
    delete process.env.ANIMETOSHO_DISABLE;
  });
});

/**
 * Server-mode keyless default. The public OpenSubtitles legacy index is the
 * only provider that works with no key, so a keyless server must keep it ON;
 * OS_ALLOW_LEGACY=0 stays the explicit opt-out. process.env is restored after
 * every case so nothing leaks into the suites above.
 */
const KEYLESS_ENV_KEYS = [
  'OS_ALLOW_LEGACY',
  'OS_API_KEY',
  'SUBDL_API_KEY',
  'SUBSOURCE_API_KEY',
  'WYZIE_API_KEY',
  'ANIMETOSHO_DISABLE',
] as const;

function withCleanEnv<T>(fn: () => T): T {
  const saved = new Map<string, string | undefined>(
    KEYLESS_ENV_KEYS.map((key) => [key, process.env[key]]),
  );
  for (const key of KEYLESS_ENV_KEYS) delete process.env[key];
  try {
    return fn();
  } finally {
    for (const key of KEYLESS_ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function enabledNames(env: ReturnType<typeof loadEnv>): string[] {
  return createDefaultProviders(env)
    .filter((provider) => provider.enabled)
    .map((provider) => provider.name);
}

describe('env OS_ALLOW_LEGACY default (keyless server)', () => {
  test('clean server env defaults legacy ON and enables both keyless sources', () => {
    withCleanEnv(() => {
      const env = loadEnv({ mode: 'server' });
      expect(env.osAllowLegacy).toBe(1);
      expect(enabledNames(env)).toEqual(['opensubtitles', 'animetosho']);
      expect(providerBootState(env)).toEqual({
        enabled: ['opensubtitles', 'animetosho'],
        keylessOnly: false,
      });
    });
  });

  test('server with OS_ALLOW_LEGACY=0 still has the keyless animetosho source', () => {
    withCleanEnv(() => {
      process.env.OS_ALLOW_LEGACY = '0';
      const env = loadEnv({ mode: 'server' });
      expect(env.osAllowLegacy).toBe(0);
      expect(enabledNames(env)).toEqual(['animetosho']);
      expect(providerBootState(env)).toEqual({ enabled: ['animetosho'], keylessOnly: false });
    });
  });

  test('server with OS_ALLOW_LEGACY=0 and OS_API_KEY keeps opensubtitles enabled', () => {
    withCleanEnv(() => {
      process.env.OS_ALLOW_LEGACY = '0';
      process.env.OS_API_KEY = 'sk-unit-test';
      const env = loadEnv({ mode: 'server' });
      expect(env.osAllowLegacy).toBe(0);
      expect(enabledNames(env)).toEqual(['opensubtitles', 'animetosho']);
      expect(providerBootState(env).keylessOnly).toBe(false);
    });
  });

  test('desktop behaviour is unchanged: ON by default, explicit 0 opts out', () => {
    withCleanEnv(() => {
      expect(loadEnv({ mode: 'desktop' }).osAllowLegacy).toBe(1);
      expect(providerBootState(loadEnv({ mode: 'desktop' })).enabled).toEqual([
        'opensubtitles',
        'animetosho',
      ]);
      process.env.OS_ALLOW_LEGACY = '0';
      expect(loadEnv({ mode: 'desktop' }).osAllowLegacy).toBe(0);
    });
  });
});
