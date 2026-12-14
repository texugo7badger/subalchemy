/**
 * System status regression suite — Hono app.request, no network.
 *
 * Two contracts are locked here:
 *  1. GET /api/system/status is a stable, secret-free snapshot of the process
 *     (identity, port, RSS, autostart state) that the PC install can show.
 *  2. GET /healthz keeps its historical fields (ok/name/version/uptime/mode/
 *     providers) and additionally reports rssMb + uptimeSec.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VERSION } from '../src/config/constants';
import { loadEnv } from '../src/config/env';
import { createLogger } from '../src/logging/logger';
import { setProcessName } from '../src/runtime/processName';
import { PROCESS_NAME, isInstalledBinary, isLoopbackHost } from '../src/routes/system';
import { createApp } from '../src/hono-app';
import type { AppEnv } from '../src/types';

interface AutostartBody {
  supported: boolean;
  enabled: boolean;
  path: string | null;
  reason?: string;
}

interface StatusBody {
  version: string;
  platform: string;
  arch: string;
  os: string;
  processName: string;
  pid: number;
  uptimeSec: number;
  rssMb: number;
  heapMb: number;
  port: number;
  host: string;
  mode: string;
  localOnly: boolean;
  baseUrl: string;
  dataDir: string;
  binaryPath: string;
  isInstalledBinary: boolean;
  autostart: AutostartBody;
  enabledCount: number;
}

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-system-'));
const logger = createLogger('silent');

/** Deliberately planted to prove the route never echoes credentials. */
const SECRETS = [
  'sk-live-UNITTEST-subdl',
  'sk-live-UNITTEST-subsource',
  'sk-live-UNITTEST-wyzie',
  'sk-live-UNITTEST-opensubtitles',
  'unit-test-encryption-key',
];

const baseEnv = loadEnv({ mode: 'desktop', port: 7777, dataDir, lan: true, openBrowser: false });
const lanEnv: AppEnv = {
  ...baseEnv,
  host: '0.0.0.0',
  mode: 'desktop',
  logLevel: 'silent',
  encryptionKey: SECRETS[4],
  subdlApiKey: SECRETS[0],
  subsourceApiKey: SECRETS[1],
  wyzieApiKey: SECRETS[2],
  osApiKey: SECRETS[3],
};
const { app } = createApp(lanEnv, { startedAt: Date.now(), runtime: 'bun' }, logger);

const loopbackEnv: AppEnv = { ...lanEnv, host: '127.0.0.1', lan: false, baseUrl: 'https://sub.example.com' };
const loopbackApp = createApp(loopbackEnv, { startedAt: Date.now(), runtime: 'bun' }, logger).app;

async function getStatus(): Promise<{ res: Response; body: StatusBody; raw: string }> {
  const res = await app.request('/api/system/status');
  const raw = await res.text();
  return { res, body: JSON.parse(raw) as StatusBody, raw };
}

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/system/status', () => {
  test('answers 200 JSON with no-store and no auth', async () => {
    const { res } = await getStatus();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('reports the canonical process identity', async () => {
    const { body } = await getStatus();
    expect(body.processName).toBe('subalchemy');
    expect(body.processName).toBe(PROCESS_NAME);
    expect(body.pid).toBe(process.pid);
    expect(body.version).toBe(VERSION);
    expect(body.platform).toBe(process.platform);
    expect(body.arch).toBe(process.arch);
    expect(body.os.length).toBeGreaterThan(0);
    expect(body.binaryPath).toBe(process.execPath);
  });

  test('measures a real, non-zero RSS below any sane ceiling', async () => {
    const { body } = await getStatus();
    expect(typeof body.rssMb).toBe('number');
    expect(body.rssMb).toBeGreaterThan(0);
    expect(body.rssMb).toBeLessThan(4096);
    expect(body.heapMb).toBeGreaterThanOrEqual(0);
    expect(body.uptimeSec).toBeGreaterThanOrEqual(0);
    // One decimal, as promised by the contract.
    expect(Math.round(body.rssMb * 10)).toBe(body.rssMb * 10);
  });

  test('reports bind facts and a LAN base URL', async () => {
    const { body } = await getStatus();
    expect(body.port).toBe(7777);
    expect(body.host).toBe('0.0.0.0');
    expect(body.mode).toBe('desktop');
    expect(body.localOnly).toBe(false);
    expect(body.baseUrl).toBe('http://localhost:7777');
    expect(body.dataDir).toBe(dataDir);
  });

  test('honours BASE_URL and loopback binds', async () => {
    const res = await loopbackApp.request('/api/system/status');
    const body = (await res.json()) as StatusBody;
    expect(res.status).toBe(200);
    expect(body.localOnly).toBe(true);
    expect(body.baseUrl).toBe('https://sub.example.com');
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
  });

  test('reports how many providers are enabled this boot', async () => {
    const { body } = await getStatus();
    expect(Number.isInteger(body.enabledCount)).toBe(true);
    // This probe env sets OpenSubtitles + SubDL + SubSource + Wyzie keys.
    expect(body.enabledCount).toBeGreaterThanOrEqual(4);
  });

  test('autostart reports the real dev-mode state (bun test runs the interpreter)', async () => {
    const { body } = await getStatus();
    expect(body.autostart).toBeDefined();
    expect(body.autostart.supported).toBe(false);
    expect(body.autostart.enabled).toBe(false);
    expect(body.autostart.path).toBeNull();
    expect(body.autostart.reason).toBe('dev-mode');
  });

  test('isInstalledBinary is false under the bun interpreter', async () => {
    const { body } = await getStatus();
    expect(body.isInstalledBinary).toBe(false);
    // A compiled image is only "installed" when it is not the bun runtime.
    expect(isInstalledBinary({ startedAt: 0, runtime: 'binary' })).toBe(
      !/^bun(\.exe)?$/i.test(process.execPath.split(/[\\/]/).pop() ?? ''),
    );
  });

  test('never leaks keys, cookies or env values', async () => {
    const { raw } = await getStatus();
    for (const secret of SECRETS) expect(raw).not.toContain(secret);
    for (const forbidden of ['apiKey', 'API_KEY', 'encryptionKey', 'cookie', 'Cookie', 'safeFetch']) {
      expect(raw).not.toContain(forbidden);
    }
    // dataDir is a path, not a credential; keep it explicit.
    expect(raw).toContain(JSON.stringify(dataDir).slice(1, -1));
  });
});

describe('process identity', () => {
  test('applies the OS-visible process name on this platform', async () => {
    const applied = await setProcessName();
    if (process.platform === 'linux') {
      // process.title alone does not move /proc comm under Bun; prctl must.
      expect(applied).toBe(true);
      expect(readFileSync('/proc/self/comm', 'utf8').trim()).toBe(PROCESS_NAME);
    } else {
      expect(typeof applied).toBe('boolean');
    }
  });
});

describe('GET /healthz keeps its contract and gains process facts', () => {
  test('historical fields are unchanged', async () => {
    const res = await app.request('/healthz');
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.name).toBe('SubAlchemy');
    expect(body.version).toBe(VERSION);
    expect(body.providers).toEqual([]);
    expect(body.mode).toBe('desktop');
    expect(typeof body.uptime).toBe('number');
  });

  test('adds rssMb and uptimeSec without secrets', async () => {
    const res = await app.request('/healthz');
    const raw = await res.text();
    const body = JSON.parse(raw) as Record<string, unknown>;
    expect(typeof body.rssMb).toBe('number');
    expect(body.rssMb as number).toBeGreaterThan(0);
    expect(typeof body.uptimeSec).toBe('number');
    expect(body.uptimeSec as number).toBeGreaterThanOrEqual(0);
    for (const secret of SECRETS) expect(raw).not.toContain(secret);
  });
});
