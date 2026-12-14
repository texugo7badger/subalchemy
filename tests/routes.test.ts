/**
 * Route regression suite — Hono app.request, no network.
 *
 * Exercises the Stremio protocol surface, the TV-safe SRT proxy, CORS
 * preflight, the per-IP rate limiter and the SSRF gate that protects every
 * outbound subtitle download.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import type { AppEnv } from '../src/types';
import type { RouteDeps } from '../src/route-hub';
import { VERSION } from '../src/config/constants';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import { encodeConfig } from '../src/config/configCodec';
import { SubtitleStore } from '../src/store/subtitleStore';
import { registerProxyRoutes } from '../src/routes/proxy';
import { assertSafeUrl, SsrfError } from '../src/security/ssrf';

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-routes-'));
const logger = createLogger('silent');
const base = loadEnv({ mode: 'server', port: 7777, dataDir, trustProxy: 1 });
const env: AppEnv = { ...base, logLevel: 'silent', encryptionKey: 'routes-test-key' };
const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' }, logger);

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('health and manifest', () => {
  test('GET /healthz', async () => {
    const res = await app.request('/healthz');
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.name).toBe('SubAlchemy');
    expect(body.version).toBe(VERSION);
    expect(body.providers).toEqual([]);
  });

  test('GET /manifest.json is unconfigured but installable', async () => {
    const res = await app.request('/manifest.json');
    const body = (await res.json()) as {
      id: string;
      resources: string[];
      types: string[];
      idPrefixes: string[];
      logo: string;
      behaviorHints: { configurationRequired: boolean; configurable: boolean };
    };
    expect(res.status).toBe(200);
    expect(body.id).toBe('org.subalchemy.addon');
    expect(body.resources).toEqual(['subtitles']);
    expect(body.types).toEqual(['movie', 'series']);
    expect(body.idPrefixes).toEqual(['tt', 'kitsu']);
    expect(body.logo).toBe('http://localhost/assets/logo.svg');
    expect(body.behaviorHints.configurationRequired).toBe(true);
    expect(body.behaviorHints.configurable).toBe(true);
  });

  test('GET /:config/manifest.json marks a valid config as configured', async () => {
    const encoded = encodeConfig({ languages: ['pob', 'eng'] }, env.encryptionKey);
    const res = await app.request(`/${encoded}/manifest.json`);
    const body = (await res.json()) as { behaviorHints: { configurationRequired: boolean } };
    expect(res.status).toBe(200);
    expect(body.behaviorHints.configurationRequired).toBe(false);
  });

  test('legacy base64url config also clears configurationRequired', async () => {
    const legacy = Buffer.from(JSON.stringify({ languages: ['pob'] }), 'utf8').toString('base64url');
    const res = await app.request(`/${legacy}/manifest.json`);
    const body = (await res.json()) as { behaviorHints: { configurationRequired: boolean } };
    expect(body.behaviorHints.configurationRequired).toBe(false);
  });

  test('an invalid config segment stays unconfigured instead of 500ing', async () => {
    const res = await app.request('/not-a-config/manifest.json');
    const body = (await res.json()) as { behaviorHints: { configurationRequired: boolean } };
    expect(res.status).toBe(200);
    expect(body.behaviorHints.configurationRequired).toBe(true);
  });
});

describe('CORS preflight', () => {
  test('OPTIONS /manifest.json returns 204 with wildcard CORS', async () => {
    const res = await app.request('/manifest.json', { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('OPTIONS');
    expect(res.headers.get('access-control-max-age')).toBe('86400');
  });
});

describe('SRT proxy', () => {
  const store = new SubtitleStore();
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nOlá, TV.\n';
  const entry = store.put({
    provider: 'opensubtitles',
    language: 'pob',
    languageName: 'Portuguese (Brazil)',
    candidateId: 'c1',
    release: 'Show.S01E08',
    srt,
    score: 5000,
    quality: 'EXACT',
  });
  const proxy = new Hono<{ Variables: { requestId: string } }>();
  registerProxyRoutes(proxy, { env, meta: { startedAt: 0, runtime: 'bun' }, logger } as RouteDeps, { store });
  const url = `/srt/${entry.id}.srt`;

  test('unknown id is a JSON 404, never a 500', async () => {
    const res = await app.request('/srt/s_does_not_exist.srt');
    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('not_found');
  });

  test('serves TV-safe headers and an ETag', async () => {
    const res = await proxy.request(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/x-subrip; charset=utf-8');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-disposition')).toContain('attachment;');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('etag')).toBe(entry.etag);
    expect(await res.text()).toContain('Olá, TV.');
  });

  test('If-None-Match returns 304', async () => {
    const res = await proxy.request(url, { headers: { 'If-None-Match': entry.etag } });
    expect(res.status).toBe(304);
    expect(res.headers.get('etag')).toBe(entry.etag);
  });

  test('HEAD returns headers with no body', async () => {
    const res = await proxy.request(url, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(entry.identity.length));
    expect(await res.text()).toBe('');
  });

  test('gzip is served when accepted', async () => {
    const res = await proxy.request(url, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('etag')).toBe(entry.etagGzip);
  });

  test('single byte range returns 206 with Content-Range', async () => {
    const res = await proxy.request(url, { headers: { Range: 'bytes=0-3' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-3/${entry.identity.length}`);
    expect(res.headers.get('content-length')).toBe('4');
  });

  test('invalid range returns 416', async () => {
    const res = await proxy.request(url, { headers: { Range: 'bytes=99999-' } });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe(`bytes */${entry.identity.length}`);
  });
});

describe('rate limiting', () => {
  test('the 91st subtitle request for one IP is a 429', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.9' };
    for (let i = 0; i < 90; i += 1) {
      const res = await app.request('/srt/missing.srt', { headers });
      expect(res.status).toBe(404);
    }
    const blocked = await app.request('/srt/missing.srt', { headers });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = (await blocked.json()) as Record<string, unknown>;
    expect(body.error).toBe('rate_limited');
  });
});

describe('SSRF guard', () => {
  test('blocks loopback and the cloud metadata endpoint', async () => {
    for (const target of [
      'http://127.0.0.1/sub.srt',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/sub.srt',
      'http://10.0.0.5/internal.srt',
    ]) {
      const error = await assertSafeUrl(target).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SsrfError);
      expect((error as SsrfError).code).toBe('blocked_address');
    }
  });

  test('allows a public literal IP without a DNS lookup', async () => {
    const url = await assertSafeUrl('https://1.1.1.1/sub.srt');
    expect(url.hostname).toBe('1.1.1.1');
  });

  test('rejects non-http protocols and embedded credentials', async () => {
    expect(((await assertSafeUrl('ftp://example.com/x').catch((e) => e)) as SsrfError).code).toBe('bad_protocol');
    expect(((await assertSafeUrl('https://user:pass@example.com/x').catch((e) => e)) as SsrfError).code).toBe('bad_host');
  });
});
