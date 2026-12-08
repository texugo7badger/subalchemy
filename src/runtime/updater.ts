/**
 * Safe auto-update core: check → download (sha256) → apply (swap + rollback).
 *
 * Trust rules enforced here, not by the caller:
 *  - the manifest and every asset URL must be HTTPS; a redirect to a
 *    non-HTTPS hop aborts the download (manual redirect handling);
 *  - the downloaded bytes must hash to the sha256 published in the manifest,
 *    otherwise the `.part` file is deleted and nothing is installed;
 *  - downloads stream to `<file>.part` and are renamed atomically, so a
 *    half-written binary is never mistaken for a valid one;
 *  - versions are compared as semver: a downgrade is never offered and
 *    prereleases are ignored;
 *  - mode=server (VPS) never runs the local updater — `docker compose pull`
 *    owns that deployment (see docs/DEPLOY.md).
 *
 * checkForUpdate never throws: a network/parse failure comes back as
 * `{ available:false, error }` so the UI can show "sem resposta" instead of
 * an unhandled rejection.
 *
 * applyUpdate only *writes* the swap script and spawns it detached; the
 * running process must exit on its own (the /api/system/update/install
 * route schedules process.exit(0) after the response is flushed).
 */

import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeSync,
  writeFileSync,
} from 'node:fs';
import { arch as osArch, platform as osPlatform } from 'node:os';
import { basename, join } from 'node:path';
import { USER_AGENT, VERSION } from '../config/constants';

/** Published manifest, resolved from `releases/latest` so it never 404s. */
export const DEFAULT_MANIFEST_URL =
  'https://github.com/texugo7badger/subalchemy/releases/latest/download/update-manifest.json';
/** Files always resolve through the same stable, redirecting URL. */
const RELEASE_DOWNLOAD_BASE =
  'https://github.com/texugo7badger/subalchemy/releases/latest/download';
const RELEASE_TAG_BASE = 'https://github.com/texugo7badger/subalchemy/releases/tag';

const MANIFEST_TIMEOUT_MS = 8_000;
const MANIFEST_CACHE_TTL_MS = 3_600_000; // 1h in-memory cache
const DOWNLOAD_TIMEOUT_MS = 600_000; // 250 MB on a slow link must still finish
const MAX_REDIRECTS = 5;
/** 250 MB ceiling — a larger payload is treated as hostile, not slow. */
export const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024;
const CHECK_INTERVAL_MS = 86_400_000; // 24h
const CHECK_JITTER_MS = 3_600_000; // …±1h so clients never sync up
const STARTUP_JITTER_MS = 25_000; // 5–30s after boot

/* ------------------------------------------------------------------ types */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface UpdateAsset {
  file: string;
  sha256: string;
  bytes: number;
  url: string;
}

export interface UpdateCheckResult {
  available: boolean;
  current: string;
  latest: string | null;
  asset: UpdateAsset | null;
  notesUrl: string | null;
  checkedAt: string;
  error?: string;
}

export interface CheckForUpdateOptions {
  /** Defaults to UPDATE_MANIFEST_URL, then DEFAULT_MANIFEST_URL. */
  manifestUrl?: string;
  currentVersion: string;
  platform?: string;
  arch?: string;
  fetchImpl?: FetchLike;
  /** POST /api/system/update/check: bypass the 1h cache and If-None-Match. */
  force?: boolean;
  /** Test seam for the cache TTL. */
  now?: () => number;
}

export interface DownloadOptions {
  fetchImpl?: FetchLike;
  /** Test seam; defaults to MAX_DOWNLOAD_BYTES (250 MB). */
  maxBytes?: number;
  timeoutMs?: number;
}

export interface DownloadResult {
  path: string;
  bytes: number;
}

export interface ApplyScriptInput {
  version: string;
  /** The running image (process.execPath by default). */
  current: string;
  /** The verified download. */
  next: string;
  port: number;
  pid: number;
}

export interface ApplyOptions {
  mode?: string;
  dataDir: string;
  version: string;
  currentPath?: string;
  port?: number;
  pid?: number;
  /** Defaults to process.platform; tests pass 'win32' to golden-check. */
  platform?: string;
  /** Tests pass false: write the script, never spawn it. */
  spawn?: boolean;
}

export interface ApplyResult {
  mode: 'server' | 'posix' | 'windows';
  ok: boolean;
  /** Path of the written swap script (absent for mode=server). */
  script?: string;
  note?: string;
  spawned?: boolean;
  /** true = the swap script will restart the server (posix/windows). */
  restarting?: boolean;
  /** Path of the verified downloaded image. */
  path?: string;
  /** Error message when ok=false. */
  error?: string;
}

export interface UpdateStatus {
  lastCheck: string | null;
  available: boolean;
  latest: string | null;
  current: string;
  autoCheck: boolean;
  autoInstall: boolean;
  lastError: string | null;
  mode: string;
}

/* ------------------------------------------------------------- semver ---- */

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** x.y.z only; anything else throws (checkForUpdate catches and reports). */
export function parseSemver(value: string): ParsedVersion {
  const match = SEMVER_RE.exec(value.trim());
  if (!match) throw new Error(`invalid_semver:${value}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

export function isPrerelease(value: string): boolean {
  try {
    return parseSemver(value).prerelease !== null;
  } catch {
    return true; // unparseable counts as "not a stable release"
  }
}

/** -1 / 0 / 1. A prerelease is lower than its release (semver 2.0.0 §11). */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease === pb.prerelease) return 0;
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  return pa.prerelease < pb.prerelease ? -1 : 1;
}

/* --------------------------------------------------------- manifest ------ */

interface CacheEntry {
  etag: string;
  body: string;
  at: number;
}

/** URL → {etag, body, at}; one entry per manifest, 1h TTL. */
const manifestCache = new Map<string, CacheEntry>();

function resolveManifestUrl(explicit?: string): string {
  const fromEnv = process.env.UPDATE_MANIFEST_URL?.trim();
  if (explicit && explicit.trim().length > 0) return explicit.trim();
  if (fromEnv && fromEnv.length > 0) return fromEnv;
  return DEFAULT_MANIFEST_URL;
}

async function fetchManifest(
  url: string,
  fetchImpl: FetchLike,
  force: boolean,
  now: () => number,
): Promise<string> {
  if (!url.startsWith('https://')) throw new Error('insecure_manifest_url');
  const cached = manifestCache.get(url);
  if (!force && cached && now() - cached.at < MANIFEST_CACHE_TTL_MS) return cached.body;

  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
  };
  if (!force && cached?.etag) headers['If-None-Match'] = cached.etag;

  const res = await fetchImpl(url, {
    headers,
    signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS),
  });

  if (res.status === 304) {
    if (cached) {
      cached.at = now(); // revalidated: another hour of cache
      return cached.body;
    }
    throw new Error('manifest_not_modified_uncached');
  }
  if (!res.ok) throw new Error(`manifest_http_${res.status}`);

  const body = await res.text();
  manifestCache.set(url, { etag: res.headers.get('etag') ?? '', body, at: now() });
  return body;
}

/* --------------------------------------------------------- manifest math - */

const SAFE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

function isSafeFileName(file: string): boolean {
  return (
    file.length > 0 &&
    file.length <= 200 &&
    file !== '.' &&
    file !== '..' &&
    !file.includes('/') &&
    !file.includes('\\') &&
    SAFE_FILE_RE.test(file)
  );
}

export function normalizeOs(platform: string): string {
  const value = platform.toLowerCase();
  if (value === 'win32' || value === 'windows' || value.startsWith('win')) return 'windows';
  if (value === 'darwin' || value === 'macos' || value === 'mac') return 'darwin';
  if (value === 'linux') return 'linux';
  return value;
}

export function normalizeArch(arch: string): string {
  const value = arch.toLowerCase();
  if (value === 'x64' || value === 'x86_64' || value === 'amd64') return 'x64';
  if (value === 'arm64' || value === 'aarch64') return 'arm64';
  return value;
}

/** os/arch → the published file; null when this platform has no artifact. */
function pickAsset(artifacts: unknown, platform: string, arch: string): UpdateAsset | null {
  if (!Array.isArray(artifacts)) return null;
  const wantOs = normalizeOs(platform);
  const wantArch = normalizeArch(arch);

  for (const raw of artifacts) {
    if (typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    if (normalizeOs(String(entry.os ?? '')) !== wantOs) continue;
    if (normalizeArch(String(entry.arch ?? '')) !== wantArch) continue;

    const file = typeof entry.file === 'string' ? basename(entry.file.trim()) : '';
    const sha256 = typeof entry.sha256 === 'string' ? entry.sha256.trim().toLowerCase() : '';
    if (!isSafeFileName(file)) continue;
    if (!SHA256_RE.test(sha256)) continue;

    const bytes =
      typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) && entry.bytes >= 0
        ? Math.trunc(entry.bytes)
        : 0;
    return { file, sha256, bytes, url: `${RELEASE_DOWNLOAD_BASE}/${file}` };
  }
  return null;
}

function notesUrlFor(manifest: Record<string, unknown>, latest: string | null): string | null {
  const declared = typeof manifest.notesUrl === 'string' ? manifest.notesUrl.trim() : '';
  if (declared.startsWith('https://')) return declared;
  if (latest) return `${RELEASE_TAG_BASE}/v${latest}`;
  return null;
}

function failure(current: string, checkedAt: string, error: string): UpdateCheckResult {
  return {
    available: false,
    current,
    latest: null,
    asset: null,
    notesUrl: null,
    checkedAt,
    error,
  };
}

function messageOf(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const cleaned = raw.split('\n')[0]?.trim() ?? 'unknown';
  return cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
}

/**
 * Check the manifest for a newer stable build. Never throws.
 * HTTPS-only, 8s timeout, ETag/If-None-Match, 1h in-memory cache, no
 * downgrades, no prereleases.
 */
export async function checkForUpdate(options: CheckForUpdateOptions): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const current = options.currentVersion;
  const url = resolveManifestUrl(options.manifestUrl);
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;

  let body: string;
  try {
    body = await fetchManifest(url, fetchImpl, options.force === true, now);
  } catch (error) {
    return failure(current, checkedAt, messageOf(error));
  }

  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return failure(current, checkedAt, 'manifest_shape_invalid');
    }
    const manifest = parsed as Record<string, unknown>;

    const latest = typeof manifest.version === 'string' ? manifest.version.trim() : '';
    if (!SEMVER_RE.test(latest)) return failure(current, checkedAt, 'manifest_version_invalid');

    const channel = typeof manifest.channel === 'string' ? manifest.channel : 'stable';
    if (channel !== 'stable') {
      return { available: false, current, latest, asset: null, notesUrl: notesUrlFor(manifest, latest), checkedAt };
    }

    const platform = options.platform ?? osPlatform();
    const arch = options.arch ?? osArch();
    const asset = pickAsset(manifest.artifacts, platform, arch);
    if (!asset) {
      return {
        available: false,
        current,
        latest,
        asset: null,
        notesUrl: notesUrlFor(manifest, latest),
        checkedAt,
        error: 'unsupported_platform',
      };
    }

    // Stable + newer + a matching artifact = installable. Equal or older
    // versions report available:false with no error — that is the happy path.
    const newer = compareSemver(latest, current) > 0;
    const stable = !isPrerelease(latest);
    const available = newer && stable;
    return {
      available,
      current,
      latest,
      asset: available ? asset : null,
      notesUrl: notesUrlFor(manifest, latest),
      checkedAt,
    };
  } catch (error) {
    return failure(current, checkedAt, messageOf(error));
  }
}

/* ------------------------------------------------------------ download ---- */

/**
 * Stream the asset into destDir/<file>.part, verify sha256, rename
 * atomically. Throws on: non-HTTPS URL, unsafe name, HTTP error, size over
 * `maxBytes`, or a checksum mismatch (the .part file is always removed).
 */
export async function downloadUpdate(
  asset: UpdateAsset,
  destDir: string,
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  if (!asset.url.startsWith('https://')) throw new Error('insecure_asset_url');
  const file = basename(asset.file);
  if (!isSafeFileName(file)) throw new Error('unsafe_asset_name');
  if (!SHA256_RE.test(asset.sha256 ?? '')) throw new Error('invalid_sha256');

  const maxBytes = options.maxBytes ?? MAX_DOWNLOAD_BYTES;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));

  mkdirSync(destDir, { recursive: true });
  const finalPath = join(destDir, file);
  const partPath = `${finalPath}.part`;

  // Manual redirects: every hop must stay HTTPS (GitHub resolves through
  // objects.githubusercontent.com, which is HTTPS).
  let url = asset.url;
  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!url.startsWith('https://')) throw new Error('insecure_asset_url');
    res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS),
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('redirect_missing_location');
      url = new URL(location, url).toString();
      continue;
    }
    break;
  }
  if (!res) throw new Error('download_no_response');
  if (!res.ok) throw new Error(`download_http_${res.status}`);

  const declared = Number(res.headers.get('content-length') ?? 'NaN');
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('download_too_large');

  const hash = createHash('sha256');
  let bytes = 0;
  let fd: number | null = null;
  try {
    fd = openSync(partPath, 'w');
    const body = res.body;
    if (body) {
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        bytes += value.byteLength;
        if (bytes > maxBytes) throw new Error('download_too_large');
        hash.update(value);
        writeSync(fd, value);
      }
    } else {
      const buffer = new Uint8Array(await res.arrayBuffer());
      bytes = buffer.byteLength;
      if (bytes > maxBytes) throw new Error('download_too_large');
      hash.update(buffer);
      writeSync(fd, buffer);
    }
    closeSync(fd);
    fd = null;

    const actual = hash.digest('hex');
    if (actual !== asset.sha256.toLowerCase()) throw new Error('sha256_mismatch');

    renameSync(partPath, finalPath); // atomic within the same directory
    return { path: finalPath, bytes };
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Best effort: the unlink below is what matters.
      }
    }
    try {
      if (existsSync(partPath)) unlinkSync(partPath);
    } catch {
      // A leftover .part is retried/overwritten on the next attempt.
    }
    throw error;
  }
}

/* --------------------------------------------------------------- apply ---- */

function shq(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function psq(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function safeVersion(version: string): string {
  const cleaned = version.replace(/[^0-9A-Za-z._-]/g, '_').slice(0, 40);
  return cleaned.length > 0 ? cleaned : 'unknown';
}

/**
 * POSIX swap script (golden-tested in tests/updater.test.ts):
 * wait for the PID → mv current current.old → cp new current → chmod 755 →
 * start '<current> --background --tray --no-open' → poll /healthz → rollback.
 */
export function buildPosixScript(input: ApplyScriptInput): string {
  const pid = Number.isInteger(input.pid) && input.pid > 0 ? String(input.pid) : '';
  return `#!/bin/sh
# SubAlchemy auto-update v${safeVersion(input.version)} — generated, safe to delete.
# Waits for the running instance to exit, swaps the image, restarts hidden
# and rolls back when the new image never answers /healthz.
set -eu

CURRENT=${shq(input.current)}
NEW=${shq(input.next)}
PORT=${shq(String(input.port))}
PID=${shq(pid)}

# 1) wait for the running instance (max 20s: 40 x 0.5s)
if [ -n "$PID" ]; then
  waited=0
  while kill -0 "$PID" 2>/dev/null; do
    waited=$((waited + 1))
    if [ "$waited" -ge 40 ]; then break; fi
    sleep 0.5
  done
fi

# 2) swap: keep the previous image for rollback
rm -f "$CURRENT.old"
mv -f "$CURRENT" "$CURRENT.old"
cp -f "$NEW" "$CURRENT"
chmod 755 "$CURRENT"

# 3) restart hidden and wait for /healthz
"$CURRENT" --background --tray --no-open >/dev/null 2>&1 || true
probe() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 2 "$1" >/dev/null 2>&1
    return $?
  fi
  if command -v wget >/dev/null 2>&1; then
    wget -q -T 2 -O /dev/null "$1" >/dev/null 2>&1
    return $?
  fi
  return 0
}
ok=0
i=0
while [ "$i" -lt 60 ]; do
  if probe "http://127.0.0.1:$PORT/healthz"; then
    ok=1
    break
  fi
  i=$((i + 1))
  sleep 1
done

# 4) rollback when the new image never answered
if [ "$ok" -ne 1 ]; then
  mv -f "$CURRENT" "$CURRENT.failed" 2>/dev/null || true
  mv -f "$CURRENT.old" "$CURRENT" 2>/dev/null || true
  chmod 755 "$CURRENT" 2>/dev/null || true
  "$CURRENT" --background --tray --no-open >/dev/null 2>&1 || true
fi

rm -f "$NEW"
exit 0
`;
}

/** Windows swap script: Wait-Process → move /Y → start --background --tray. */
export function buildWindowsScript(input: ApplyScriptInput): string {
  const pid = Number.isInteger(input.pid) && input.pid > 0 ? String(input.pid) : '0';
  return `# SubAlchemy auto-update v${safeVersion(input.version)} — generated, safe to delete.
# The running exe cannot replace itself: wait for the exit, then swap.
$ErrorActionPreference = 'SilentlyContinue'
$current = ${psq(input.current)}
$new = ${psq(input.next)}
$port = ${shq(String(input.port))}
$procId = ${pid}

# 1) wait for the running instance (max 20s)
if ($procId -gt 0) { Wait-Process -Id $procId -Timeout 20 -ErrorAction SilentlyContinue }

# 2) swap: keep the previous image for rollback
if (Test-Path "$current.old") { Remove-Item "$current.old" -Force }
Move-Item -Path $current -Destination "$current.old" -Force
Copy-Item -Path $new -Destination $current -Force

# 3) restart hidden and wait for /healthz
Start-Process -FilePath $current -ArgumentList '--background','--tray','--no-open' -WindowStyle Hidden
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$port/healthz" -UseBasicParsing -TimeoutSec 2
    if ($resp.StatusCode -eq 200) { $ok = $true; break }
  } catch {}
  Start-Sleep -Seconds 1
}

# 4) rollback when the new image never answered
if (-not $ok) {
  if (Test-Path $current) { Move-Item -Path $current -Destination "$current.failed" -Force }
  if (Test-Path "$current.old") { Move-Item -Path "$current.old" -Destination $current -Force }
  Start-Process -FilePath $current -ArgumentList '--background','--tray','--no-open' -WindowStyle Hidden
}

Remove-Item -Path $new -Force -ErrorAction SilentlyContinue
exit 0
`;
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const target = timer as unknown as { unref?: () => void };
  if (typeof target.unref === 'function') target.unref();
}

/**
 * Write the swap script under DATA_DIR/updates and spawn it detached
 * (setsid on POSIX, powershell -File on Windows). The script waits for this
 * process to exit before touching the binary, so the HTTP response can
 * flush first. mode=server never runs: returns the docker note instead.
 */
export async function applyUpdate(downloadedPath: string, options: ApplyOptions): Promise<ApplyResult> {
  if (options.mode === 'server') {
    return { mode: 'server', ok: false, restarting: false, note: 'use docker compose pull' };
  }

  const platform = options.platform ?? process.platform;
  const windows = normalizeOs(platform) === 'windows';
  const version = safeVersion(options.version);
  const scriptDir = join(options.dataDir, 'updates');
  const scriptPath = join(scriptDir, `apply-${version}.${windows ? 'ps1' : 'sh'}`);
  const input: ApplyScriptInput = {
    version: options.version,
    current: options.currentPath ?? process.execPath,
    next: downloadedPath,
    port: options.port ?? 7777,
    pid: options.pid ?? process.pid,
  };

  try {
    mkdirSync(scriptDir, { recursive: true });
    writeFileSync(scriptPath, windows ? buildWindowsScript(input) : buildPosixScript(input), {
      mode: 0o755,
    });
    chmodSync(scriptPath, 0o755); // mode only applies on create
  } catch (error) {
    return {
      mode: windows ? 'windows' : 'posix',
      ok: false,
      restarting: false,
      note: messageOf(error),
      error: messageOf(error),
    };
  }

  if (options.spawn === false) {
    return {
      mode: windows ? 'windows' : 'posix',
      ok: true,
      script: scriptPath,
      spawned: false,
      restarting: true,
      path: downloadedPath,
    };
  }

  try {
    if (windows) {
      const proc = Bun.spawn(
        ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true },
      );
      proc.unref();
    } else {
      // setsid: the script becomes a session leader, so it survives our exit.
      const setsid = Bun.which('setsid');
      const argv = setsid ? [setsid, 'sh', scriptPath] : ['sh', scriptPath];
      const proc = Bun.spawn(argv, { stdio: ['ignore', 'ignore', 'ignore'] });
      proc.unref();
    }
    return {
      mode: windows ? 'windows' : 'posix',
      ok: true,
      script: scriptPath,
      spawned: true,
      restarting: true,
      path: downloadedPath,
    };
  } catch (error) {
    return {
      mode: windows ? 'windows' : 'posix',
      ok: false,
      restarting: false,
      script: scriptPath,
      note: messageOf(error),
      error: messageOf(error),
    };
  }
}

/* ------------------------------------------------------ status / schedule */

/** Last check seen by this process; shared by the routes and the scheduler. */
let lastCheck: UpdateCheckResult | null = null;
let lastError: string | null = null;

export function recordCheck(result: UpdateCheckResult): void {
  lastCheck = result;
  lastError = result.error ?? null;
}

/** Test seam: forget the recorded check. */
export function resetUpdateState(): void {
  lastCheck = null;
  lastError = null;
}

/** UPDATE_AUTOINSTALL=1 (default OFF — one-click consent otherwise). */
export function resolveAutoInstall(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.UPDATE_AUTOINSTALL ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

/** UPDATE_AUTOCHECK=0 disables the schedule; mode=server never checks. */
export function resolveAutoCheck(mode: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (mode === 'server') return false;
  const raw = (env.UPDATE_AUTOCHECK ?? '').trim().toLowerCase();
  return raw !== '0' && raw !== 'false';
}

export function getUpdateStatus(mode = 'desktop'): UpdateStatus {
  return {
    lastCheck: lastCheck?.checkedAt ?? null,
    available: lastCheck?.available ?? false,
    latest: lastCheck?.available ? lastCheck.latest : lastCheck?.latest ?? null,
    current: VERSION,
    autoCheck: resolveAutoCheck(mode),
    autoInstall: resolveAutoInstall(),
    lastError,
    mode,
  };
}

export interface UpdateSchedulerOptions {
  dataDir: string;
  mode?: string;
  port?: number;
  fetchImpl?: FetchLike;
  /** Test seams: 0 = check immediately, no interval. */
  initialDelayMs?: number;
  intervalMs?: number;
}

let schedulerStarted = false;
let initialTimer: ReturnType<typeof setTimeout> | null = null;
let intervalTimer: ReturnType<typeof setTimeout> | null = null;

async function runScheduledCheck(options: UpdateSchedulerOptions): Promise<void> {
  const mode = options.mode ?? 'desktop';
  if (mode === 'server') return; // VPS: docker compose pull owns updates
  const result = await checkForUpdate({
    currentVersion: VERSION,
    platform: osPlatform(),
    arch: osArch(),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
  recordCheck(result);

  // Auto-install is opt-in (UPDATE_AUTOINSTALL=1) and only for real builds.
  if (!result.available || !result.asset || !resolveAutoInstall()) return;
  try {
    const destDir = join(options.dataDir, 'updates');
    const downloaded = await downloadUpdate(result.asset, destDir, {
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    await applyUpdate(downloaded.path, {
      mode,
      dataDir: options.dataDir,
      version: result.latest ?? VERSION,
      ...(options.port !== undefined ? { port: options.port } : {}),
    });
  } catch (error) {
    lastError = messageOf(error);
  }
}

/**
 * Auto-check on start (5–30s jitter) and every 24h ±1h thereafter. Timers
 * are unref'd: they never keep the process alive. mode=server is a no-op.
 * Returns false when a scheduler is already running.
 */
export function startUpdateScheduler(options: UpdateSchedulerOptions): boolean {
  if (schedulerStarted) return false;
  if ((options.mode ?? 'desktop') === 'server') return false;
  schedulerStarted = true;

  const random = (max: number): number => Math.floor(Math.random() * max);
  const initial = options.initialDelayMs ?? 5_000 + random(STARTUP_JITTER_MS);
  const interval = options.intervalMs ?? CHECK_INTERVAL_MS + random(CHECK_JITTER_MS);

  initialTimer = setTimeout(() => {
    void runScheduledCheck(options);
    intervalTimer = setInterval(() => void runScheduledCheck(options), interval);
    unrefTimer(intervalTimer);
  }, initial);
  unrefTimer(initialTimer);
  return true;
}

export function stopUpdateScheduler(): void {
  if (initialTimer !== null) clearTimeout(initialTimer);
  if (intervalTimer !== null) clearTimeout(intervalTimer);
  initialTimer = null;
  intervalTimer = null;
  schedulerStarted = false;
}

/** True while a scheduled/manual check is on the wire (used by tests). */
export function isSchedulerRunning(): boolean {
  return schedulerStarted;
}

/* --------------------------------------------------- startAutoUpdate ------ */

export interface StartAutoUpdateOptions {
  currentVersion?: string;
  platform?: string;
  arch?: string;
  dataDir: string;
  mode?: string;
  port?: number;
}

/**
 * Thin wrapper over startUpdateScheduler for the route/boot layer. The
 * currentVersion/platform/arch fields are accepted for call-site symmetry
 * (checkForUpdate always uses VERSION and the running OS itself); the
 * scheduling logic lives only in startUpdateScheduler.
 */
export function startAutoUpdate(options: StartAutoUpdateOptions): boolean {
  return startUpdateScheduler({
    dataDir: options.dataDir,
    ...(options.mode !== undefined ? { mode: options.mode } : {}),
    ...(options.port !== undefined ? { port: options.port } : {}),
  });
}
