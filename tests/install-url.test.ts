/**
 * POST /api/install-url contract tests — Hono app.request, no network.
 *
 * The regression guard for the local-install bug: Stremio upgrades
 * stremio:// to HTTPS, so a plain-HTTP desktop origin must return copyable
 * HTTP manifest URLs and no deep link. Only a real public HTTPS origin may
 * emit stremio://. The QR must never point at localhost when a LAN URL exists.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { AppHono } from '../src/route-hub';
import type { AppEnv } from '../src/types';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-install-url-'));
const baseEnv = loadEnv({ mode: 'desktop', port: 7777, dataDir });

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

interface InstallPayload {
  url: string;
  desktopUrl: string;
  lanUrl: string | null;
  lanUrls: string[];
  qrUrl: string;
  qrSvg?: string;
  installUrl: string | null;
  mode: 'https-deeplink' | 'http-copy';
  reason: 'public-https' | 'local-http' | 'local-only';
}

const CONFIG = { languages: ['pob', 'eng'], subdlApiKey: 'test-key' };

function makeApp(overrides: Partial<AppEnv> = {}): AppHono {
  const env: AppEnv = {
    ...baseEnv,
    logLevel: 'silent',
    encryptionKey: 'install-url-test-key',
    ...overrides,
  };
  return createApp(env, { startedAt: 0, runtime: 'bun' }, createLogger('silent')).app;
}

async function postInstall(
  app: AppHono,
  url = 'http://127.0.0.1:7777/api/install-url',
  headers: Record<string, string> = {},
): Promise<{ res: Response; body: InstallPayload }> {
  const res = await app.request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: new URL(url).origin, ...headers },
    body: JSON.stringify(CONFIG),
  });
  return { res, body: (await res.json()) as InstallPayload };
}

describe('POST /api/install-url', () => {
  test('plain HTTP on 127.0.0.1 is copy-first, never a stremio:// deep link', async () => {
    const { res, body } = await postInstall(makeApp({ host: '0.0.0.0' }));
    expect(res.status).toBe(200);
    expect(body.installUrl).toBeNull();
    expect(body.mode).toBe('http-copy');
    expect(body.desktopUrl.startsWith('http://127.0.0.1')).toBe(true);
    expect(body.desktopUrl.endsWith('/manifest.json')).toBe(true);
    expect(body.url.startsWith('http://')).toBe(true);
  });

  test('a real public HTTPS origin keeps the stremio:// deep link', async () => {
    const { res, body } = await postInstall(makeApp({ trustProxy: 1 }), 'http://127.0.0.1:7777/api/install-url', {
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'subalchemy.example.com',
    });
    expect(res.status).toBe(200);
    expect(body.mode).toBe('https-deeplink');
    expect(body.reason).toBe('public-https');
    expect(body.installUrl?.startsWith('stremio://subalchemy.example.com/')).toBe(true);
    expect(body.url.startsWith('https://subalchemy.example.com/')).toBe(true);
  });

  test('a loopback-bound server reports no LAN surface', async () => {
    const { res, body } = await postInstall(makeApp({ host: '127.0.0.1' }));
    expect(res.status).toBe(200);
    expect(body.lanUrl).toBeNull();
    expect(body.lanUrls).toEqual([]);
    expect(body.mode).toBe('http-copy');
    expect(body.reason).toBe('local-only');
    expect(body.qrUrl).toBe(body.desktopUrl);
  });

  test('the QR encodes qrUrl (LAN when available), never localhost', async () => {
    const { body } = await postInstall(makeApp({ host: '0.0.0.0' }));
    expect(typeof body.qrUrl).toBe('string');
    expect(body.qrUrl).not.toContain('localhost');
    if (body.lanUrl !== null) {
      expect(body.qrUrl).toBe(body.lanUrl);
      expect(body.lanUrls).toContain(body.lanUrl);
    } else {
      expect(body.qrUrl).toBe(body.desktopUrl);
    }

    expect(typeof body.qrSvg).toBe('string');
    // Deterministic proof: the SVG is exactly the encoding of qrUrl.
    const expected = await QRCode.toString(body.qrUrl, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'L',
      color: { dark: '#0B0E1E', light: '#FFFFFF' },
    });
    expect(body.qrSvg).toBe(expected);
  });

  test('the response body never contains https://localhost', async () => {
    const plain = await postInstall(makeApp({ host: '0.0.0.0' }));
    expect(JSON.stringify(plain.body)).not.toContain('https://localhost');

    const hostile = await postInstall(makeApp({ host: '0.0.0.0', trustProxy: 1 }), undefined, {
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'localhost',
      'x-forwarded-port': '7777',
    });
    expect(hostile.body.installUrl).toBeNull();
    expect(JSON.stringify(hostile.body)).not.toContain('https://localhost');
  });
});
