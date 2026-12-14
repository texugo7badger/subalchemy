/**
 * Kitsu id flow — parser + handler.
 *
 * Stremio sends Kitsu ids in four shapes; the parser must accept all of them
 * and the handler must resolve the canonical title, attach episode/season
 * when present, and still reach the provider layer for seasonless series.
 * No network: getKitsuTitle's fetch is stubbed and the provider manager is a
 * recording stub.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import type { RouteDeps } from '../src/route-hub';
import { loadEnv } from '../src/config/env';
import { createLogger } from '../src/logging/logger';
import { clearKitsuCache } from '../src/meta/kitsu';
import type { SearchAllResult } from '../src/providers/manager';
import {
  parseMediaId,
  registerSubtitleRoutes,
  type SubtitleServices,
} from '../src/routes/subtitles';
import { SubtitleStore } from '../src/store/subtitleStore';
import type { AppEnv, SearchQuery } from '../src/types';

const originalFetch = globalThis.fetch;
const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-kitsu-'));
const env: AppEnv = {
  ...loadEnv({ mode: 'server', port: 7777, dataDir }),
  logLevel: 'silent',
  encryptionKey: 'kitsu-test-key',
};
const deps: RouteDeps = {
  env,
  meta: { startedAt: 0, runtime: 'bun' },
  logger: createLogger('silent'),
};

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  clearKitsuCache();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Kitsu JSON:API stub; only the anime id used by these tests answers. */
function stubKitsu(title: string | null): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/api/edge/anime/1555')) {
      return new Response(JSON.stringify({ data: { attributes: { canonicalTitle: title } } }), {
        status: 200,
        headers: { 'content-type': 'application/vnd.api+json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 404 });
  }) as typeof fetch;
}

/** Hono app with a recording manager stub — no providers, no downloads. */
function harness(): { app: Hono<{ Variables: { requestId: string } }>; queries: SearchQuery[] } {
  const queries: SearchQuery[] = [];
  const manager = {
    searchAll: async (query: SearchQuery): Promise<SearchAllResult> => {
      queries.push(query);
      return { subtitles: [], providerHealth: [] };
    },
  };
  const services = {
    store: new SubtitleStore(),
    managers: { get: () => manager },
  } as unknown as SubtitleServices;
  const app = new Hono<{ Variables: { requestId: string } }>();
  registerSubtitleRoutes(app, deps, services);
  return { app, queries };
}

describe('parseMediaId — Kitsu shapes', () => {
  test('kitsu:<id> is a seasonless id (no invented episode)', () => {
    expect(parseMediaId('series', 'kitsu:1555')).toEqual({ kitsuId: '1555' });
    expect(parseMediaId('movie', 'kitsu:1555')).toEqual({ kitsuId: '1555' });
  });

  test('kitsu:<id>:<episode> implies season 1', () => {
    expect(parseMediaId('series', 'kitsu:1555:1')).toEqual({
      kitsuId: '1555',
      season: 1,
      episode: 1,
    });
    expect(parseMediaId('series', 'kitsu:1555:52')).toEqual({
      kitsuId: '1555',
      season: 1,
      episode: 52,
    });
  });

  test('kitsu:<id>:<season>:<episode> keeps both numbers', () => {
    expect(parseMediaId('series', 'kitsu:1555:2:7')).toEqual({
      kitsuId: '1555',
      season: 2,
      episode: 7,
    });
  });

  test('legacy dash form parses like the colon form', () => {
    expect(parseMediaId('series', 'kitsu-1555')).toEqual({ kitsuId: '1555' });
    expect(parseMediaId('series', 'kitsu-1555:1')).toEqual({
      kitsuId: '1555',
      season: 1,
      episode: 1,
    });
  });

  test('non-numeric and malformed ids are rejected without throwing', () => {
    for (const bad of ['kitsu:', 'kitsu:abc', 'kitsu:12x', 'kitsu', 'kitsu-', 'kitsu:99999999999']) {
      expect(parseMediaId('series', bad)).toBeNull();
    }
  });

  test('IMDb parsing is untouched', () => {
    expect(parseMediaId('series', 'tt0944947:1:1')).toEqual({
      imdbId: 'tt0944947',
      season: 1,
      episode: 1,
    });
  });
});

describe('subtitles handler — Kitsu wiring', () => {
  test('kitsu:1555:1 resolves title + season/episode and queries once', async () => {
    stubKitsu('Naruto Shippuden');
    const { app, queries } = harness();

    const res = await app.request('/subtitles/series/kitsu:1555:1.json');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { subtitles: unknown[] };
    expect(body.subtitles).toEqual([]);

    expect(queries).toHaveLength(1);
    const query = queries[0] as SearchQuery;
    expect(query.title).toBe('Naruto Shippuden');
    expect(query.kitsuId).toBe('1555');
    expect(query.season).toBe(1);
    expect(query.episode).toBe(1);
    expect(query.imdbId).toBeUndefined();
  });

  test('seasonless kitsu:1555 still reaches providers (no early empty)', async () => {
    stubKitsu('Naruto Shippuden');
    const { app, queries } = harness();

    const res = await app.request('/subtitles/series/kitsu:1555.json');
    expect(res.status).toBe(200);

    expect(queries).toHaveLength(1);
    const query = queries[0] as SearchQuery;
    expect(query.title).toBe('Naruto Shippuden');
    expect(query.kitsuId).toBe('1555');
    expect(query.season).toBeUndefined();
    expect(query.episode).toBeUndefined();
  });

  test('explicit season/episode survive to the query', async () => {
    stubKitsu('Naruto Shippuden');
    const { app, queries } = harness();

    await app.request('/subtitles/series/kitsu:1555:2:7.json');
    const query = queries[0] as SearchQuery;
    expect(query.season).toBe(2);
    expect(query.episode).toBe(7);
  });

  test('dash form works end to end', async () => {
    stubKitsu('Naruto Shippuden');
    const { app, queries } = harness();

    await app.request('/subtitles/series/kitsu-1555.json');
    const query = queries[0] as SearchQuery;
    expect(query.kitsuId).toBe('1555');
    expect(query.title).toBe('Naruto Shippuden');
  });
});
