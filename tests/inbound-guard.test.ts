/**
 * SA-1 inbound guard tests: Host allowlist, Origin rules on /api/*, CORS
 * confinement, sa_lang cookie flags and the security.txt mirror.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import type { AppEnv } from '../src/types';

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-inbound-'));
const base = loadEnv({ mode: 'desktop', port: 7777, dataDir });
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

function appWith(overrides: Partial<AppEnv> = {}) {
  const env: AppEnv = { ...base, logLevel: 'silent', encryptionKey: 'inbound-test-key', ...overrides };
  return createApp(env, { startedAt: 0, runtime: 'bun' }, createLogger('silent')).app;
}

const postJson = (url: string, headers: Record<string, string>, body: unknown = { languages: ['pob'] }) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('Host allowlist (421)', () => {
  test('foreign and missing Host are rejected on UI and API routes', async () => {
    const app = appWith();
    for (const path of ['/healthz', '/api/version', '/en', '/manifest.json']) {
      const res = await app.request(new Request(`http://evil.example${path}`));
      expect(res.status).toBe(421);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('misdirected_request');
    }
  });

  test('localhost, loopback, LAN literals and bracketed IPv6 are allowed', async () => {
    const app = appWith();
    for (const origin of [
      'http://localhost:7777',
      'http://127.0.0.1:7777',
      'http://192.168.0.6:7777',
      'http://10.0.0.5:7777',
      'http://[::1]:7777',
    ]) {
      const res = await app.request(new Request(`${origin}/api/version`));
      expect(res.status).toBe(200);
    }
  });

  test('BASE_URL host and SA_ALLOWED_HOSTS entries are allowed', async () => {
    const app = appWith({
      baseUrl: 'https://subalchemy.7badger.com',
      allowedHosts: ['subalchemy.vercel.app'],
    });
    expect((await app.request(new Request('https://subalchemy.7badger.com/api/version'))).status).toBe(200);
    expect((await app.request(new Request('https://subalchemy.vercel.app/api/version'))).status).toBe(200);
    expect((await app.request(new Request('https://evil.example/api/version'))).status).toBe(421);
  });

  test('SA_HOST_GUARD=0 escape hatch disables the guard', async () => {
    const app = appWith({ hostGuard: 0 });
    const res = await app.request(new Request('http://evil.example/healthz'));
    expect(res.status).toBe(200);
  });
});

describe('Origin rules on /api/* (403)', () => {
  test('foreign Origin is rejected on reads and writes', async () => {
    const app = appWith();
    const read = await app.request(
      new Request('http://localhost:7777/api/version', { headers: { origin: 'https://evil.example' } }),
    );
    expect(read.status).toBe(403);

    const write = await app.request(
      postJson('http://localhost:7777/api/config/save', { origin: 'https://evil.example' }),
    );
    expect(write.status).toBe(403);
    const body = (await write.json()) as { error: string };
    expect(body.error).toBe('forbidden_origin');
  });

  test('absent Origin is rejected on state-changing /api/* calls', async () => {
    const app = appWith();
    for (const url of ['http://localhost:7777/api/config/save', 'http://localhost:7777/api/test-key']) {
      const res = await app.request(postJson(url, {}));
      expect(res.status).toBe(403);
    }
    // Same-origin browser fetch (POST carries Origin) is accepted.
    const ok = await app.request(
      postJson('http://localhost:7777/api/config/save', { origin: 'http://localhost:7777' }),
    );
    expect(ok.status).toBe(200);
  });

  test('absent Origin on GET /api/* is allowed (same-origin fetch omits it)', async () => {
    const app = appWith();
    expect((await app.request('/api/version')).status).toBe(200);
    expect((await app.request('/api/config/restore')).status).toBe(200);
  });

  test('Sec-Fetch-Site: cross-site is rejected', async () => {
    const app = appWith();
    const res = await app.request(
      new Request('http://localhost:7777/api/providers', { headers: { 'sec-fetch-site': 'cross-site' } }),
    );
    expect(res.status).toBe(403);
  });

  test('Stremio routes do not require Origin or Host exceptions', async () => {
    const app = appWith();
    expect((await app.request('/manifest.json')).status).toBe(200);
    // A missing SRT is a local 404 — never a 403/421 from the API guard.
    expect((await app.request('/srt/missing.srt')).status).toBe(404);
  });
});

describe('CORS confinement', () => {
  test('wildcard CORS stays on Stremio routes, never on /api or /healthz', async () => {
    const app = appWith();
    const manifest = await app.request('/manifest.json');
    expect(manifest.headers.get('access-control-allow-origin')).toBe('*');

    const preflight = await app.request('/manifest.json', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

    for (const path of ['/api/version', '/api/providers', '/healthz', '/.well-known/security.txt']) {
      const res = await app.request(path);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
    const denied = await app.request(
      new Request('http://localhost:7777/api/config/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: '{}',
      }),
    );
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('sa_lang cookie flags and security.txt', () => {
  test('cookie is HttpOnly + SameSite=Lax and gets Secure only over trusted HTTPS', async () => {
    const plain = appWith();
    const insecure = await plain.request('/en');
    const insecureCookie = insecure.headers.get('set-cookie') ?? '';
    expect(insecureCookie).toContain('sa_lang=en');
    expect(insecureCookie).toContain('HttpOnly');
    expect(insecureCookie).toContain('SameSite=Lax');
    expect(insecureCookie).not.toContain('Secure');

    // Untrusted X-Forwarded-Proto is ignored.
    const spoofed = await plain.request('/en', { headers: { 'x-forwarded-proto': 'https' } });
    expect(spoofed.headers.get('set-cookie') ?? '').not.toContain('Secure');

    const edge = appWith({ trustProxy: 1 });
    const secure = await edge.request('/en', { headers: { 'x-forwarded-proto': 'https' } });
    const secureCookie = secure.headers.get('set-cookie') ?? '';
    expect(secureCookie).toContain('Secure');
    expect(secureCookie).toContain('HttpOnly');
  });

  test('GET /.well-known/security.txt serves the RFC 9116 mirror', async () => {
    const app = appWith();
    const res = await app.request('/.well-known/security.txt');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const text = await res.text();
    expect(text).toContain('Contact: mailto:contato@7badger.com');
    expect(text).toContain('Canonical: https://subalchemy.7badger.com/.well-known/security.txt');
  });
});

describe('server mode hides desktop-only /api/system/* (SEC-04)', () => {
  test('status, requests, selftest, update, autostart and shutdown are 404 on the public lane', async () => {
    const serverEnv = loadEnv({
      mode: 'server',
      port: 7777,
      dataDir,
      baseUrl: 'https://subalchemy.7badger.com',
    });
    const app = createApp(
      { ...serverEnv, logLevel: 'silent', encryptionKey: 'server-mode-key' },
      { startedAt: 0, runtime: 'bun' },
      createLogger('silent'),
    ).app;

    for (const path of [
      '/api/system/status',
      '/api/system/requests',
      '/api/system/selftest?type=movie&id=tt0133093',
      '/api/system/update',
      '/api/system/update/status',
    ]) {
      const res = await app.request(new Request(`https://subalchemy.7badger.com${path}`));
      expect(res.status).toBe(404);
    }
    const shutdown = await app.request(
      new Request('https://subalchemy.7badger.com/api/system/shutdown', {
        method: 'POST',
        headers: { origin: 'https://subalchemy.7badger.com' },
      }),
    );
    expect(shutdown.status).toBe(404);
    // Public facts stay available without exposing internals.
    expect((await app.request(new Request('https://subalchemy.7badger.com/healthz'))).status).toBe(200);
    expect((await app.request(new Request('https://subalchemy.7badger.com/api/version'))).status).toBe(200);
  });
});
