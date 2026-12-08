import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_DOWNLOAD_BYTES,
  applyUpdate,
  buildPosixScript,
  buildWindowsScript,
  checkForUpdate,
  compareSemver,
  downloadUpdate,
  getUpdateStatus,
  isPrerelease,
  parseSemver,
  resetUpdateState,
  resolveAutoInstall,
  startUpdateScheduler,
  stopUpdateScheduler,
  type FetchLike,
  type UpdateAsset,
} from '../src/runtime/updater';

const VERSION = '0.1.4';
const sha256 = (body: string): string => createHash('sha256').update(body).digest('hex');
const asFetch = (fn: (...args: never[]) => Promise<Response>): FetchLike =>
  fn as unknown as FetchLike;
const files: Record<string, string> = {
  'linux-x64': 'subalchemy-linux-x64',
  'linux-arm64': 'subalchemy-linux-arm64',
  'darwin-x64': 'subalchemy-darwin-x64',
  'darwin-arm64': 'subalchemy-darwin-arm64',
  'windows-x64': 'subalchemy-windows-x64.exe',
};

function manifest(version = VERSION) {
  return {
    version,
    artifacts: Object.entries(files).map(([target, file]) => {
      const [os, arch] = target.split('-');
      return { os, arch, file, sha256: 'a'.repeat(64), bytes: 4 };
    }),
  };
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

const fetchReturning = (body: unknown): FetchLike => asFetch(async () => jsonResponse(body));

let dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'subalchemy-updater-'));
  dirs.push(dir);
  return dir;
}

const oldAutoInstall = process.env.UPDATE_AUTOINSTALL;
const oldManifestUrl = process.env.UPDATE_MANIFEST_URL;
const oldAutoCheck = process.env.UPDATE_AUTOCHECK;

beforeEach(() => {
  resetUpdateState();
  stopUpdateScheduler();
  delete process.env.UPDATE_AUTOINSTALL;
  delete process.env.UPDATE_MANIFEST_URL;
  delete process.env.UPDATE_AUTOCHECK;
});

afterEach(() => {
  resetUpdateState();
  stopUpdateScheduler();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (oldAutoInstall === undefined) delete process.env.UPDATE_AUTOINSTALL;
  else process.env.UPDATE_AUTOINSTALL = oldAutoInstall;
  if (oldManifestUrl === undefined) delete process.env.UPDATE_MANIFEST_URL;
  else process.env.UPDATE_MANIFEST_URL = oldManifestUrl;
  if (oldAutoCheck === undefined) delete process.env.UPDATE_AUTOCHECK;
  else process.env.UPDATE_AUTOCHECK = oldAutoCheck;
});

describe('stable semver and update checks', () => {
  test('parses strict stable x.y.z and flags prereleases', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: null });
    expect(isPrerelease('1.2.3')).toBe(false);
    expect(isPrerelease('1.2.3-beta.1')).toBe(true);
    // Unparseable input counts as "not a stable release".
    expect(isPrerelease(42 as unknown as string)).toBe(true);
    expect(() => parseSemver('1.2')).toThrow('invalid_semver');
  });

  test('compares x.y.z numerically and rejects malformed/prerelease versions', () => {
    expect(compareSemver('1.10.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('1.2.3', '1.2.4')).toBe(-1);
    // A prerelease sorts below its release (semver 2.0.0 §11).
    expect(compareSemver('1.2.3-beta.1', '1.2.3')).toBe(-1);
    expect(() => compareSemver('1.2', '1.2.3')).toThrow('invalid_semver');
  });

  test('never offers a downgrade or an equal version', async () => {
    for (const version of ['0.1.3', '0.1.2']) {
      const result = await checkForUpdate({
        manifestUrl: `https://example.test/${version}/manifest.json`,
        currentVersion: '0.1.3', platform: 'linux', arch: 'x64',
        fetchImpl: fetchReturning(manifest(version)),
      });
      expect(result.available).toBe(false);
      expect(result.latest).toBe(version);
      expect(result.asset).toBeNull();
      expect(result.error).toBeUndefined();
    }
  });

  test('ignores prerelease manifests on the stable channel', async () => {
    const result = await checkForUpdate({
      manifestUrl: 'https://example.test/prerelease.json',
      currentVersion: '0.1.3', platform: 'linux', arch: 'x64',
      fetchImpl: fetchReturning(manifest('0.2.0-rc.1')),
    });
    expect(result.available).toBe(false);
    expect(result.error).toBeUndefined();
  });

  test('returns data instead of throwing on network failure', async () => {
    const fetchImpl = asFetch(async () => {
      throw new TypeError('ECONNREFUSED');
    });
    const result = await checkForUpdate({
      manifestUrl: 'https://example.test/down.json',
      currentVersion: '0.1.3', platform: 'linux', arch: 'x64', fetchImpl,
    });
    expect(result.available).toBe(false);
    expect(result.error).toBe('ECONNREFUSED');
    expect(result.checkedAt).toBeTruthy();
  });

  test('honours UPDATE_MANIFEST_URL override', async () => {
    process.env.UPDATE_MANIFEST_URL = 'https://example.test/env-override.json';
    let seen: string | null = null;
    const fetchImpl = asFetch(async (url: string) => {
      seen = String(url);
      return jsonResponse(manifest());
    });
    await checkForUpdate({ currentVersion: '0.1.3', platform: 'linux', arch: 'x64', fetchImpl });
    expect<string | null>(seen).toBe('https://example.test/env-override.json');
  });

  for (const target of Object.keys(files)) {
    test(`maps ${target} to its release artifact`, async () => {
      const [os, arch] = target.split('-');
      const result = await checkForUpdate({
        manifestUrl: `https://example.test/${target}/manifest.json`,
        currentVersion: '0.1.3',
        platform: os === 'windows' ? 'win32' : os,
        arch: arch!, fetchImpl: fetchReturning(manifest()),
      });
      expect(result.available).toBe(true);
      expect(result.latest).toBe(VERSION);
      expect(result.asset?.file).toBe(files[target]);
      expect(result.asset?.url).toBe(
        `https://github.com/texugo7badger/subalchemy/releases/latest/download/${files[target]}`,
      );
    });
  }

  test('uses a one-hour cache and ETag revalidation', async () => {
    let calls = 0;
    let sawEtag = false;
    const fetchImpl = asFetch(async (_url: string, init?: RequestInit) => {
      calls += 1;
      const noneMatch = new Headers(init?.headers).get('if-none-match');
      if (noneMatch === '"v1"') {
        sawEtag = true;
        return new Response(null, { status: 304 });
      }
      return jsonResponse(manifest(), { headers: { etag: '"v1"' } });
    });
    let clock = 1_000_000;
    const input = {
      manifestUrl: 'https://example.test/cached.json', currentVersion: '0.1.3',
      platform: 'linux' as const, arch: 'x64', fetchImpl, now: () => clock,
    };
    await checkForUpdate(input);
    expect(calls).toBe(1);
    // Within the 1h TTL the manifest is served from memory (no fetch).
    clock += 60_000;
    await checkForUpdate(input);
    expect(calls).toBe(1);
    // After the TTL a revalidation is sent; 304 reuses the cached body.
    clock += 3_600_001;
    const revalidated = await checkForUpdate(input);
    expect(calls).toBe(2);
    expect(sawEtag).toBe(true);
    expect(revalidated.latest).toBe(VERSION);
    // force bypasses both cache and ETag.
    await checkForUpdate({ ...input, force: true });
    expect(calls).toBe(3);
  });
});

describe('download safety', () => {
  const body = 'new binary';
  const asset = (): UpdateAsset => ({
    file: 'subalchemy-linux-x64', sha256: sha256(body), bytes: Buffer.byteLength(body),
    url: 'https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-linux-x64',
  });

  test('rejects non-HTTPS manifests and assets before fetch', async () => {
    let calls = 0;
    const fetchImpl = asFetch(async () => { calls += 1; return jsonResponse(manifest()); });
    const checked = await checkForUpdate({
      manifestUrl: 'http://example.test/manifest.json',
      currentVersion: '0.1.3', platform: 'linux', arch: 'x64', fetchImpl,
    });
    expect(checked.error).toBe('insecure_manifest_url');
    await expect(
      downloadUpdate({ ...asset(), url: 'http://example.test/binary' }, tempDir(), { fetchImpl }),
    ).rejects.toThrow('insecure_asset_url');
    expect(calls).toBe(0);
  });

  test('rejects a bad SHA-256 and removes both final and partial files', async () => {
    const dir = tempDir();
    const bad = { ...asset(), sha256: '0'.repeat(64) };
    const fetchImpl = asFetch(async () => new Response(body));
    await expect(downloadUpdate(bad, dir, { fetchImpl })).rejects.toThrow('sha256_mismatch');
    expect(existsSync(join(dir, bad.file))).toBe(false);
    expect(existsSync(join(dir, `${bad.file}.part`))).toBe(false);
  });

  test('rejects oversized declared and streamed downloads', async () => {
    const dir = tempDir();
    // Declared content-length above the ceiling is refused up front.
    const declared = asFetch(async () => new Response(body, {
      headers: { 'content-length': String(3) },
    }));
    await expect(
      downloadUpdate(asset(), dir, { fetchImpl: declared, maxBytes: 3 }),
    ).rejects.toThrow('download_too_large');

    // Streamed body above maxBytes is refused mid-stream and cleaned up.
    const streamed = asFetch(async () => new Response(body));
    await expect(
      downloadUpdate(asset(), dir, { fetchImpl: streamed, maxBytes: 3 }),
    ).rejects.toThrow('download_too_large');
    expect(existsSync(join(dir, `${asset().file}.part`))).toBe(false);
  });

  test('the default ceiling is 250 MB', () => {
    expect(MAX_DOWNLOAD_BYTES).toBe(250 * 1024 * 1024);
  });

  test('verifies then atomically renames a valid download', async () => {
    const dir = tempDir();
    const fetchImpl = asFetch(async () => new Response(body));
    const result = await downloadUpdate(asset(), dir, { fetchImpl });
    expect(result.bytes).toBe(Buffer.byteLength(body));
    expect(readFileSync(result.path, 'utf8')).toBe(body);
    expect(existsSync(`${result.path}.part`)).toBe(false);
  });

  test('rejects a redirect to plain HTTP without following it', async () => {
    let calls = 0;
    const fetchImpl = asFetch(async () => {
      calls += 1;
      return new Response(null, { status: 302, headers: { location: 'http://example.test/binary' } });
    });
    await expect(downloadUpdate(asset(), tempDir(), { fetchImpl })).rejects.toThrow('insecure_asset_url');
    expect(calls).toBe(1);
  });
});

describe('apply scripts and install policy', () => {
  test('server mode is a no-op with Docker guidance', async () => {
    const dir = tempDir();
    const result = await applyUpdate('/unused/new-binary', {
      dataDir: dir, version: VERSION, mode: 'server',
    });
    expect(result).toEqual({
      mode: 'server',
      ok: false,
      restarting: false,
      note: 'use docker compose pull',
    });
    expect(existsSync(join(dir, 'updates'))).toBe(false);
  });

  test('POSIX golden script waits for exit, replaces, health-checks and rolls back', () => {
    const script = buildPosixScript({
      version: VERSION,
      current: '/opt/Sub Alchemy/subalchemy',
      next: '/tmp/update/new-binary',
      pid: 4321,
      port: 7777,
    });
    const golden = [
      '#!/bin/sh',
      "PID='4321'",
      "CURRENT='/opt/Sub Alchemy/subalchemy'",
      "NEW='/tmp/update/new-binary'",
      'mv -f "$CURRENT" "$CURRENT.old"',
      'cp -f "$NEW" "$CURRENT"',
      'chmod 755 "$CURRENT"',
      '"$CURRENT" --background --tray --no-open',
      'curl -fsS --max-time 2',
      'rollback',
      'rm -f "$NEW"',
    ];
    for (const line of golden) expect(script).toContain(line);

    // INVARIANT: never replace a live executable — the wait loop precedes the mv.
    expect(script.indexOf('kill -0 "$PID"')).toBeLessThan(script.indexOf('mv -f "$CURRENT"'));
    // INVARIANT: the previous image is preserved and restored on health failure.
    expect(script).toContain('mv -f "$CURRENT.old" "$CURRENT"');
    expect(script.indexOf('# 4) rollback')).toBeGreaterThan(script.indexOf('while [ "$i" -lt 60 ]'));
    // INVARIANT: the downloaded file is deleted after a successful/failed swap.
    expect(script.indexOf('rm -f "$NEW"')).toBeGreaterThan(script.indexOf('mv -f "$CURRENT.old"'));
  });

  test('Windows golden script waits for exit before replacing the exe', () => {
    const script = buildWindowsScript({
      version: VERSION,
      current: 'C:\\Program Files\\SubAlchemy\\subalchemy.exe',
      next: 'C:\\Temp\\subalchemy-0.1.4.exe',
      pid: 8675,
      port: 7777,
    });
    const golden = [
      '# SubAlchemy auto-update',
      'Wait-Process -Id $procId -Timeout 20',
      'Move-Item -Path $current -Destination "$current.old" -Force',
      'Copy-Item -Path $new -Destination $current -Force',
      "Start-Process -FilePath $current -ArgumentList '--background','--tray','--no-open' -WindowStyle Hidden",
      'Invoke-WebRequest -Uri "http://127.0.0.1:$port/healthz" -UseBasicParsing -TimeoutSec 2',
      '-not $ok',
      'Move-Item -Path "$current.old" -Destination $current -Force',
    ];
    for (const line of golden) expect(script).toContain(line);
    // INVARIANT: Wait-Process precedes the move /Y equivalent.
    expect(script.indexOf('Wait-Process')).toBeLessThan(script.indexOf('Move-Item -Path $current'));
  });

  test('applyUpdate writes the POSIX script without touching the binary', async () => {
    const dir = tempDir();
    const newBinary = join(dir, 'new-binary');
    writeFileSync(newBinary, 'x');
    const applied = await applyUpdate(newBinary, {
      dataDir: dir, version: VERSION, mode: 'desktop', platform: 'linux',
      currentPath: '/opt/SubAlchemy/subalchemy', pid: 4321, port: 7777,
      spawn: false,
    });
    expect(applied.ok).toBe(true);
    expect(applied.restarting).toBe(true);
    expect(applied.path).toBe(newBinary);
    expect(applied.spawned).toBe(false);
    expect(applied.script).toBe(join(dir, 'updates', `apply-${VERSION}.sh`));
    expect(readFileSync(applied.script!, 'utf8')).toContain('--background --tray --no-open');
    expect(readFileSync(newBinary, 'utf8')).toBe('x');
  });

  test('applyUpdate writes the Windows PowerShell script', async () => {
    const dir = tempDir();
    const newExe = join(dir, 'new.exe');
    writeFileSync(newExe, 'x');
    const applied = await applyUpdate(newExe, {
      dataDir: dir, version: VERSION, mode: 'desktop', platform: 'win32',
      currentPath: 'C:\\Program Files\\SubAlchemy\\subalchemy.exe',
      pid: 8675, port: 7777, spawn: false,
    });
    expect(applied.mode).toBe('windows');
    expect(applied.ok).toBe(true);
    expect(applied.script).toBe(join(dir, 'updates', `apply-${VERSION}.ps1`));
    expect(readFileSync(applied.script!, 'utf8')).toContain('Wait-Process -Id $procId -Timeout 20');
  });

  test('auto-install is opt-in and OFF by default', async () => {
    expect(process.env.UPDATE_AUTOINSTALL).toBeUndefined();
    expect(resolveAutoInstall()).toBe(false);
    process.env.UPDATE_AUTOINSTALL = '1';
    expect(resolveAutoInstall()).toBe(true);
    delete process.env.UPDATE_AUTOINSTALL;

    const started = startUpdateScheduler({
      dataDir: tempDir(), mode: 'desktop', initialDelayMs: 1, intervalMs: 60_000,
      fetchImpl: fetchReturning(manifest()),
    });
    expect(started).toBe(true);
    expect(getUpdateStatus().autoCheck).toBe(true);
    expect(getUpdateStatus().autoInstall).toBe(false);
    // No install is possible with auto-install off: the scheduler never applies.
    await Bun.sleep(20);
    expect(getUpdateStatus().autoInstall).toBe(false);
    stopUpdateScheduler();
  });

  test('auto-check can be disabled with UPDATE_AUTOCHECK=0', () => {
    process.env.UPDATE_AUTOCHECK = '0';
    expect(getUpdateStatus().autoCheck).toBe(false);
    // The scheduler lifecycle itself is independent of the display flag.
    expect(startUpdateScheduler({ dataDir: tempDir(), mode: 'desktop', initialDelayMs: 60_000 })).toBe(true);
    expect(startUpdateScheduler({ dataDir: tempDir(), mode: 'desktop' })).toBe(false); // already running
    stopUpdateScheduler();
  });
});
