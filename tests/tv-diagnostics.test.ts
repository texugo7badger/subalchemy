/**
 * TV diagnostics regression suite — Hono app.request, no network.
 *
 * Locks the contract that answers "did the TV reach the server?":
 *  1. a TV user-agent + LAN address is retained as `lastTv`;
 *  2. a /subtitles/ request is retained as `lastSubtitle`;
 *  3. /api/system/selftest runs the injected resolver and reports ms/count;
 *  4. neither the request log nor the selftest leaks provider keys;
 *  5. one selftest per IP is enforced while a run is in flight.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from '../src/config/env';
import { createLogger } from '../src/logging/logger';
import { createApp } from '../src/hono-app';
import type { AppEnv, AppMeta } from '../src/types';

interface RequestEntry {
  ts: number;
  ip: string;
  userAgent: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  isTv: boolean;
  isSubtitle: boolean;
}

interface RequestsBody {
  recent: RequestEntry[];
  lastTv: RequestEntry | null;
  lastSubtitle: RequestEntry | null;
  count: number;
}

interface SelfTestBody {
  ok: boolean;
  ms: number;
  count: number;
  languages: string[];
  providers: Array<{ id: string; ok: boolean; count: number; ms: number }>;
  sample: Array<{ lang: string; name: string }>;
  error?: string;
}

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-tv-diag-'));
const logger = createLogger('silent');
const meta: AppMeta = { startedAt: Date.now(), runtime: 'bun' };

/** Planted to prove neither surface echoes credentials. */
const SECRET = 'sk-live-UNITTEST-tvdiag-opensubtitles';

const baseEnv = loadEnv({ mode: 'desktop', port: 7777, dataDir, lan: true, openBrowser: false, trustProxy: 1 });
const env: AppEnv = {
  ...baseEnv,
  host: '0.0.0.0',
  logLevel: 'silent',
  encryptionKey: 'tv-diag-encryption-key',
  osApiKey: SECRET,
};

const mockOutcome: SelfTestBody = {
  ok: true,
  ms: 37,
  count: 2,
  languages: ['pob', 'eng'],
  providers: [{ id: 'opensubtitles', ok: true, count: 2, ms: 31 }],
  sample: [{ lang: 'pt-br', name: 'Naruto Shippuden' }],
};

let resolverCalls = 0;
const { app } = createApp(env, meta, logger, {
  selfTestResolver: async () => {
    resolverCalls += 1;
    return { ...mockOutcome };
  },
});

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('request ring buffer', () => {
  test('a Tizen request from a LAN IP is recorded as lastTv', async () => {
    const hit = await app.request('/manifest.json', {
      headers: {
        'user-agent': 'Tizen 9.0 (SMART-TV; Linux; Tizen 9.0)',
        'x-forwarded-for': '192.168.1.50',
      },
    });
    expect(hit.status).toBe(200);

    const res = await app.request('/api/system/requests');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const body = (await res.json()) as RequestsBody;
    expect(body.count).toBeGreaterThan(0);
    expect(Array.isArray(body.recent)).toBe(true);
    expect(body.lastTv).not.toBeNull();
    expect(body.lastTv?.isTv).toBe(true);
    expect(body.lastTv?.ip).toBe('192.168.1.50');
    expect(body.lastTv?.userAgent).toContain('Tizen');
    expect(body.lastTv?.path).toBe('/manifest.json');
  });

  test('a /subtitles/ request is recorded as lastSubtitle', async () => {
    // Invalid id short-circuits before any provider call; the path still logs.
    const hit = await app.request('/subtitles/movie/not-a-valid-id', {
      headers: { 'user-agent': 'Tizen 9.0' },
    });
    expect(hit.status).toBe(200);

    const res = await app.request('/api/system/requests');
    const body = (await res.json()) as RequestsBody;
    expect(body.lastSubtitle).not.toBeNull();
    expect(body.lastSubtitle?.isSubtitle).toBe(true);
    expect(body.lastSubtitle?.path.startsWith('/subtitles/')).toBe(true);
  });

  test('the log never contains provider keys or cookies', async () => {
    const res = await app.request('/api/system/requests');
    const raw = await res.text();
    expect(raw).not.toContain(SECRET);
    for (const forbidden of ['apiKey', 'API_KEY', 'encryptionKey', 'cookie']) {
      expect(raw).not.toContain(forbidden);
    }
    const body = JSON.parse(raw) as RequestsBody;
    for (const entry of body.recent) {
      expect(Object.keys(entry).sort()).toEqual(
        ['durationMs', 'ip', 'isSubtitle', 'isTv', 'method', 'path', 'status', 'ts', 'userAgent'].sort(),
      );
    }
  });
});

describe('GET /api/system/selftest', () => {
  test('runs the injected resolver and returns count/ms/providers', async () => {
    const before = resolverCalls;
    const res = await app.request('/api/system/selftest?type=movie&id=tt0133093');
    expect(res.status).toBe(200);

    const body = (await res.json()) as SelfTestBody;
    expect(resolverCalls).toBe(before + 1);
    expect(body.ok).toBe(true);
    expect(body.ms).toBe(37);
    expect(body.count).toBe(2);
    expect(body.providers).toHaveLength(1);
    expect(body.providers[0]?.id).toBe('opensubtitles');
    expect(body.providers[0]?.count).toBe(2);
    expect(body.sample[0]?.lang).toBe('pt-br');
  });

  test('accepts a POST body for series ids (Kitsu shape)', async () => {
    const before = resolverCalls;
    const res = await app.request('/api/system/selftest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: JSON.stringify({ type: 'series', id: 'kitsu:1555:1' }),
    });
    expect(res.status).toBe(200);
    expect(resolverCalls).toBe(before + 1);
    const body = (await res.json()) as SelfTestBody;
    expect(body.ok).toBe(true);
  });

  test('rejects an unsupported media type with 400', async () => {
    const res = await app.request('/api/system/selftest?type=music&id=whatever');
    expect(res.status).toBe(400);
    const body = (await res.json()) as SelfTestBody;
    expect(body.ok).toBe(false);
    expect(body.error).toBe('invalid_request');
  });

  test('never leaks a provider key', async () => {
    const res = await app.request('/api/system/selftest?type=movie&id=tt0133093');
    const raw = await res.text();
    expect(raw).not.toContain(SECRET);
  });
});

describe('one selftest per IP', () => {
  test('a concurrent second request from the same IP is 429', async () => {
    let release!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const slow = createApp(env, meta, logger, {
      selfTestResolver: async () => {
        markStarted();
        await gate;
        return { ...mockOutcome };
      },
    });

    const first = slow.app.request('/api/system/selftest?type=movie&id=tt0133093', {
      headers: { 'x-forwarded-for': '10.0.0.9' },
    });
    await started;

    const second = await slow.app.request('/api/system/selftest?type=movie&id=tt0133093', {
      headers: { 'x-forwarded-for': '10.0.0.9' },
    });
    expect(second.status).toBe(429);
    const body = (await second.json()) as SelfTestBody;
    expect(body.error).toBe('in_flight');

    release();
    expect((await first).status).toBe(200);
  });
});
