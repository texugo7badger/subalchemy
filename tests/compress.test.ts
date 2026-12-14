/**
 * Response-gzip regression suite — no network, Hono `app.request`.
 *
 * The release gate asserts `gzip enabled on /manifest.json when
 * Accept-Encoding: gzip`. These tests pin the contract at three levels:
 * Accept-Encoding parsing, the pure `compressResponse` transformer, and the
 * full app chain (so middleware ordering cannot silently drop it).
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'fflate';
import type { AppEnv } from '../src/types';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import {
  MIN_GZIP_BYTES,
  acceptsGzip,
  compressResponse,
  isCompressibleType,
} from '../src/util/compress';
import { VERSION } from '../src/config/constants';

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-compress-'));
const logger = createLogger('silent');
const base = loadEnv({ mode: 'server', port: 7777, dataDir });
const env: AppEnv = { ...base, logLevel: 'silent', encryptionKey: 'compress-test-key' };
const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' }, logger);

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

async function gunzippedJson(res: Response): Promise<Record<string, unknown>> {
  const bytes = new Uint8Array(await res.arrayBuffer());
  return JSON.parse(new TextDecoder().decode(gunzipSync(bytes))) as Record<string, unknown>;
}

describe('acceptsGzip', () => {
  test('absent header means no gzip', () => {
    expect(acceptsGzip(undefined)).toBe(false);
    expect(acceptsGzip('')).toBe(false);
  });

  test('gzip offered with default q is accepted', () => {
    expect(acceptsGzip('gzip')).toBe(true);
    expect(acceptsGzip('br, gzip')).toBe(true);
    expect(acceptsGzip('gzip;q=0.8')).toBe(true);
  });

  test('gzip explicitly disabled is refused', () => {
    expect(acceptsGzip('gzip;q=0')).toBe(false);
    expect(acceptsGzip('identity')).toBe(false);
    expect(acceptsGzip('br')).toBe(false);
  });
});

describe('isCompressibleType', () => {
  test('text, JSON, JS and SVG are compressible', () => {
    expect(isCompressibleType('application/json')).toBe(true);
    expect(isCompressibleType('application/json; charset=utf-8')).toBe(true);
    expect(isCompressibleType('text/html; charset=UTF-8')).toBe(true);
    expect(isCompressibleType('text/plain')).toBe(true);
    expect(isCompressibleType('image/svg+xml')).toBe(true);
  });

  test('binary and unknown types are not', () => {
    expect(isCompressibleType('font/woff2')).toBe(false);
    expect(isCompressibleType('image/png')).toBe(false);
    expect(isCompressibleType('application/octet-stream')).toBe(false);
    expect(isCompressibleType(null)).toBe(false);
  });
});

describe('compressResponse', () => {
  const json = JSON.stringify({ pad: 'x'.repeat(600) });

  test('gzips a compressible body the client accepts', async () => {
    const original = new Response(json, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const out = await compressResponse(original, {
      acceptEncoding: 'gzip',
      method: 'GET',
    });
    expect(out.headers.get('content-encoding')).toBe('gzip');
    expect(out.headers.get('vary')?.toLowerCase()).toContain('accept-encoding');
    expect(Number(out.headers.get('content-length'))).toBeLessThan(json.length);
    expect((await gunzippedJson(out)).pad).toBe('x'.repeat(600));
  });

  test('leaves the body untouched without Accept-Encoding', async () => {
    const original = new Response(json, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const out = await compressResponse(original, {
      acceptEncoding: undefined,
      method: 'GET',
    });
    expect(out.headers.get('content-encoding')).toBeNull();
    expect(out.headers.get('vary')?.toLowerCase()).toContain('accept-encoding');
    expect(await out.text()).toBe(json);
  });

  test('never double-wraps an already encoded body', async () => {
    const original = new Response(json, {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
    });
    const out = await compressResponse(original, {
      acceptEncoding: 'gzip',
      method: 'GET',
    });
    expect(out.headers.get('content-encoding')).toBe('gzip');
    expect(await out.text()).toBe(json);
  });

  test('skips bodies below the size floor', async () => {
    const tiny = JSON.stringify({ ok: true });
    expect(tiny.length).toBeLessThan(MIN_GZIP_BYTES);
    const original = new Response(tiny, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const out = await compressResponse(original, {
      acceptEncoding: 'gzip',
      method: 'GET',
    });
    expect(out.headers.get('content-encoding')).toBeNull();
    expect(await out.text()).toBe(tiny);
  });

  test('HEAD gets the encoded headers without a body', async () => {
    const original = new Response(json, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const out = await compressResponse(original, {
      acceptEncoding: 'gzip',
      method: 'HEAD',
    });
    expect(out.headers.get('content-encoding')).toBe('gzip');
    expect(out.body).toBeNull();
    expect(Number(out.headers.get('content-length'))).toBeGreaterThan(0);
  });
});

describe('app chain', () => {
  test('GET /manifest.json is gzipped when the client accepts it', async () => {
    const res = await app.request('/manifest.json', {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('vary')?.toLowerCase()).toContain('accept-encoding');
    const body = await gunzippedJson(res);
    expect(body.id).toBe('org.subalchemy.addon');
    expect(body.version).toBe(VERSION);
  });

  test('GET /manifest.json stays plain JSON without the header', async () => {
    const res = await app.request('/manifest.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe('org.subalchemy.addon');
  });

  test('gzip;q=0 disables compression but still varies on it', async () => {
    const res = await app.request('/manifest.json', {
      headers: { 'Accept-Encoding': 'gzip;q=0' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('vary')?.toLowerCase()).toContain('accept-encoding');
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe('org.subalchemy.addon');
  });

  test('GET / is gzipped and still valid HTML', async () => {
    const res = await app.request('/', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const bytes = new Uint8Array(await res.arrayBuffer());
    const html = new TextDecoder().decode(gunzipSync(bytes));
    expect(html).toContain('<html lang="pt-BR"');
    expect(html).toContain('SubAlchemy');
    // Middleware ordering guard: the body swap must not drop inner headers.
    expect(res.headers.get('content-security-policy')).toBeTruthy();
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  test('CORS preflight is untouched by compression', async () => {
    const res = await app.request('/manifest.json', {
      method: 'OPTIONS',
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('JSON 404 keeps its envelope for gzip clients', async () => {
    const res = await app.request('/definitely-not-a-route', {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('not_found');
  });
});
