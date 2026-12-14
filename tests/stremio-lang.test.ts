/**
 * Stremio subtitle language contract.
 *
 * Stremio's subtitle-row `lang` is the `3` field of its bundled language table
 * (pob, eng, spa, ...), not BCP-47. These tests pin the mapping, prove the
 * addon emits Stremio codes, and prove provider query strings still use
 * ISO 639-1 (the upstream contract that must NOT change).
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import type { AppHono, RouteDeps } from '../src/route-hub';
import { encodeConfig } from '../src/config/configCodec';
import { SUPPORTED_LANGUAGES } from '../src/config/constants';
import { loadEnv } from '../src/config/env';
import { createLogger } from '../src/logging/logger';
import { capRequestedLanguages, iso6391, stremioLang } from '../src/matching/languages';
import { SubDLProvider } from '../src/providers/subdl';
import { WyzieProvider } from '../src/providers/wyzie';
import {
  registerSubtitleRoutes,
  type ProviderPool,
  type SubtitleServices,
} from '../src/routes/subtitles';
import { SubtitleStore } from '../src/store/subtitleStore';
import type { SubtitleCandidate } from '../src/types';

/** The `3` field of Stremio's bundled table, for every supported language. */
const STREMIO_CODES = new Set([
  'pob', 'por', 'eng', 'spa', 'fra', 'deu', 'ita', 'jpn', 'zho', 'zht',
  'rus', 'ara', 'hin', 'kor', 'srp', 'hrv', 'bos', 'slv', 'slk', 'bul',
  'ell', 'tur', 'pol', 'nld', 'heb', 'vie', 'msa', 'ron',
]);

describe('stremioLang mapping', () => {
  test('pt-BR stays pob', () => {
    expect(stremioLang('pob')).toBe('pob');
  });

  test('generic Portuguese stays por', () => {
    expect(stremioLang('por')).toBe('por');
  });

  test('European Portuguese ptg maps to Stremio por', () => {
    expect(stremioLang('ptg')).toBe('por');
  });

  test('English, French, Chinese pass through', () => {
    expect(stremioLang('eng')).toBe('eng');
    expect(stremioLang('fra')).toBe('fra');
    expect(stremioLang('zho')).toBe('zho');
  });

  test('every SUPPORTED_LANGUAGES code is a Stremio code', () => {
    for (const code of SUPPORTED_LANGUAGES) {
      expect(STREMIO_CODES.has(stremioLang(code))).toBe(true);
    }
  });

  test('iso6391 is preserved for providers and labels', () => {
    // Upstream providers keep BCP-47; only the Stremio row changed.
    expect(iso6391('pob')).toBe('pt-br');
    expect(iso6391('eng')).toBe('en');
    expect(stremioLang('pob')).not.toBe(iso6391('pob'));
  });
});

// --- Integration: the real subtitle handler must emit Stremio codes -------

// Last cue ends past MIN_SUBTITLE_DURATION_MS (90s) so it clears hard-reject.
const SRT = [
  '1',
  '00:00:01,000 --> 00:00:04,000',
  'Primeira linha',
  '',
  '2',
  '00:01:28,000 --> 00:01:30,000',
  'Segunda linha',
  '',
].join('\n');

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-stremio-lang-'));
const env = {
  ...loadEnv({ mode: 'server', port: 0, dataDir }),
  logLevel: 'silent' as const,
  encryptionKey: 'stremio-lang-test-key',
};

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function candidate(language: string): SubtitleCandidate {
  return {
    provider: 'opensubtitles',
    id: `cand-${language}`,
    language,
    url: `https://example.com/${language}.srt`,
    release: 'Interstellar 2014 1080p BluRay',
    format: 'srt',
    fileName: `${language}.srt`,
  };
}

function buildSubtitlesApp(): AppHono {
  const app = new Hono() as unknown as AppHono;
  const deps = {
    env,
    meta: { startedAt: Date.now(), runtime: 'bun' },
    logger: createLogger('silent'),
  } as RouteDeps;
  const found = {
    subtitles: [candidate('pob'), candidate('eng')],
    providerHealth: [{ id: 'opensubtitles', ok: true, latencyMs: 1 }],
  };
  const services: SubtitleServices = {
    store: new SubtitleStore(),
    managers: {
      get: () => ({ searchAll: async () => found }),
    } as unknown as ProviderPool,
  };
  registerSubtitleRoutes(app, deps, services);
  return app;
}

describe('configured request rows', () => {
  test('pob,eng request emits only pob/eng, never pt-br/pt or a hyphen', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('v3-cinemeta')) {
        return Response.json({ meta: { name: 'Interstellar', year: '2014' } });
      }
      return new Response(SRT, { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const app = buildSubtitlesApp();
      const segment = encodeConfig(
        { languages: capRequestedLanguages(['pt-br', 'en'], 3) },
        env.encryptionKey,
      );
      const res = await app.request(`/${segment}/subtitles/movie/tt9900001.json`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { subtitles: Array<{ lang: string }> };
      expect(body.subtitles.length).toBeGreaterThan(0);

      const langs = body.subtitles.map((row) => row.lang);
      for (const lang of langs) {
        expect(['pob', 'eng']).toContain(lang);
        expect(lang).not.toBe('pt-br');
        expect(lang).not.toBe('pt');
        expect(lang.includes('-')).toBe(false);
      }
      expect(langs).toContain('pob');
      expect(langs).toContain('eng');
    } finally {
      globalThis.fetch = original;
    }
  });
});

// --- Regression: upstream providers keep ISO 639-1 -------------------------

describe('provider query strings stay ISO 639-1', () => {
  test('wyzie sends language=pt-br,en', async () => {
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      urls.push(url);
      return Response.json([]);
    }) as unknown as typeof fetch;

    try {
      const provider = new WyzieProvider({ apiKey: 'test-key' });
      await provider.search({
        type: 'movie',
        imdbId: 'tt0816692',
        title: 'Interstellar',
        languages: ['pob', 'eng'],
      });
      expect(urls.length).toBe(1);
      expect(new URL(urls[0]!).searchParams.get('language')).toBe('pt-br,en');
    } finally {
      globalThis.fetch = original;
    }
  });

  test('subdl sends uppercase ISO 639-1 (PT-BR,EN)', async () => {
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      urls.push(url);
      return Response.json({ subtitles: [] });
    }) as unknown as typeof fetch;

    try {
      const provider = new SubDLProvider({ apiKey: 'test-key' });
      await provider.search({
        type: 'movie',
        imdbId: 'tt0816692',
        title: 'Interstellar',
        languages: ['pob', 'eng'],
      });
      expect(urls.length).toBe(1);
      expect(new URL(urls[0]!).searchParams.get('languages')).toBe('PT-BR,EN');
    } finally {
      globalThis.fetch = original;
    }
  });
});
