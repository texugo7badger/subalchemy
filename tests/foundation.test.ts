import { describe, expect, test } from 'bun:test';
import { ADDON_ID, VERSION } from '../src/config/constants';
import { defaultDataDir, loadEnv } from '../src/config/env';
import { base64urlDecode, base64urlEncode, sha256, shortHash } from '../src/util/ids';
import { createApp } from '../src/hono-app';

function makeApp() {
  const env = { ...loadEnv({ mode: 'server', port: 7777 }), logLevel: 'silent' as const };
  return createApp(env, { startedAt: Date.now(), runtime: 'bun' }).app;
}

describe('env', () => {
  test('defaults are TV-safe', () => {
    const saved = { port: process.env.PORT, host: process.env.HOST };
    delete process.env.PORT;
    delete process.env.HOST;
    try {
      const env = loadEnv({ mode: 'server' });
      expect(env.port).toBe(7777);
      expect(env.host).toBe('0.0.0.0');
      expect(env.logLevel).toBe('info');
      expect(env.providerDeadlineMs).toBe(10_000);
      expect(env.requestDeadlineMs).toBe(15_000);
      expect(env.rateLimitPerMin).toBe(90);
      expect(env.maxSubBytes).toBe(26_214_400);
      // The keyless legacy index is the only keyless provider, so server mode
      // defaults it ON; OS_ALLOW_LEGACY=0 is the explicit opt-out.
      expect(env.osAllowLegacy).toBe(1);
    } finally {
      if (saved.port !== undefined) process.env.PORT = saved.port;
      if (saved.host !== undefined) process.env.HOST = saved.host;
    }
  });

  test('OS_ALLOW_LEGACY=0 still opts a server out of the legacy index', () => {
    const saved = process.env.OS_ALLOW_LEGACY;
    process.env.OS_ALLOW_LEGACY = '0';
    try {
      expect(loadEnv({ mode: 'server' }).osAllowLegacy).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.OS_ALLOW_LEGACY;
      else process.env.OS_ALLOW_LEGACY = saved;
    }
  });

  test('desktop allows legacy OpenSubtitles by default', () => {
    expect(loadEnv({ mode: 'desktop' }).osAllowLegacy).toBe(1);
  });

  test('cli overrides win and base url is trimmed', () => {
    const env = loadEnv({ port: 4317, host: '127.0.0.1', baseUrl: 'https://x.test///' });
    expect(env.port).toBe(4317);
    expect(env.host).toBe('127.0.0.1');
    expect(env.baseUrl).toBe('https://x.test');
  });

  test('data dir is platform-specific and absolute', () => {
    expect(defaultDataDir().startsWith('/')).toBe(true);
  });
});

describe('ids', () => {
  test('sha256 is stable', () => {
    expect(sha256('subalchemy')).toHaveLength(64);
    expect(shortHash('subalchemy')).toHaveLength(12);
  });

  test('base64url round-trips without padding', () => {
    const encoded = base64urlEncode('pob:ptg:eng');
    expect(encoded).not.toContain('=');
    expect(base64urlDecode(encoded).toString('utf8')).toBe('pob:ptg:eng');
  });
});

describe('http contract', () => {
  test('GET /healthz', async () => {
    const res = await makeApp().fetch(new Request('http://localhost/healthz'));
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.name).toBe('SubAlchemy');
    expect(body.version).toBe(VERSION);
    expect(body.mode).toBe('server');
    expect(body.providers).toEqual([]);
  });

  test('GET /api/version', async () => {
    const res = await makeApp().fetch(new Request('http://localhost/api/version'));
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.addonId).toBe(ADDON_ID);
    expect(body.runtime).toBe('bun');
  });

  test('unknown routes are JSON 404', async () => {
    const res = await makeApp().fetch(new Request('http://localhost/nada'));
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(((await res.json()) as Record<string, unknown>).error).toBe('not_found');
  });

  test('body larger than 16 KB is rejected', async () => {
    const res = await makeApp().fetch(
      new Request('http://localhost/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost' },
        body: 'x'.repeat(17 * 1024),
      }),
    );
    expect(res.status).toBe(413);
  });
});
