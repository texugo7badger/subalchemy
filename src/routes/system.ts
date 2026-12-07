/**
 * System status surface: process identity, resource footprint, autostart.
 *
 * Mounted at GET /api/system/status and POST /api/system/autostart — local,
 * no auth (same trust boundary as /api/config/save). The payload exists so the
 * user can *see* what the app is: one process named `subalchemy`, its PID, its
 * port, the few megabytes of RSS it costs, and whether it starts with the PC.
 * It never carries env values, provider keys, cookies or the hostname.
 *
 * Autostart is opt-in and default OFF. The write path lives in
 * src/runtime/autostart.ts and only ever touches SubAlchemy's own entry.
 *
 * Process-name reality per OS (applied in src/index.ts via runtime/processName):
 *  - Linux:   `process.title` plus prctl(PR_SET_NAME) -> /proc/<pid>/comm,
 *             ps, top and pgrep show `subalchemy`.
 *  - Windows: the image name is the executable file name; installers MUST
 *             ship the binary as `subalchemy.exe` (the process cannot rename
 *             itself at runtime).
 *  - macOS:   the process name follows the .app bundle / LaunchAgent label
 *             (`subalchemy`), not the inner Mach-O.
 */

import { arch as osArch, platform as osPlatform, release as osRelease, type as osType } from 'node:os';
import { basename } from 'node:path';
import type { AppHono, RouteDeps } from '../app';
import { PROCESS_NAME, VERSION } from '../config/constants';
import type { AppEnv, AppMeta } from '../types';
import {
  disable,
  enable,
  getAutostartStatus,
  type AutostartResult,
} from '../runtime/autostart';

/** Canonical process identity; applied by src/runtime/processName.ts. */
export { PROCESS_NAME };

const BYTES_PER_MB = 1_048_576;

/** Wire shape is owned by runtime/autostart.ts; kept exported for callers. */
export type AutostartStatus = AutostartResult;

export interface SystemStatus {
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
  autostart: AutostartStatus;
}

function roundMb(bytes: number): number {
  return Math.round((bytes / BYTES_PER_MB) * 10) / 10;
}

/**
 * One consistent sample shared by /healthz and /api/system/status.
 * RSS is the number the user cares about ("almost no RAM") — floor it never,
 * measure it: it comes from process.memoryUsage() at call time.
 */
export function sampleProcess(): { rssMb: number; heapMb: number; uptimeSec: number } {
  const memory = process.memoryUsage();
  return {
    rssMb: roundMb(memory.rss),
    heapMb: roundMb(memory.heapUsed),
    uptimeSec: Math.floor(process.uptime()),
  };
}

/** Loopback-only bind — the host a TV or Stremio on another device cannot reach. */
export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === '127.0.0.1' || value === '::1' || value === '[::1]' || value === 'localhost';
}

export function baseUrlFor(env: AppEnv): string {
  return env.baseUrl ?? `http://localhost:${env.port}`;
}

/**
 * True only when the running image is the shipped app, not the bun runtime.
 * A compiled binary is named `subalchemy` (or renamed by an installer); the
 * dev/test path is `/…/.bun/bin/bun`.
 */
export function isInstalledBinary(meta: AppMeta): boolean {
  const exe = basename(process.execPath).replace(/\.exe$/i, '').toLowerCase();
  if (exe === PROCESS_NAME) return true;
  return meta.runtime === 'binary' && exe !== 'bun';
}

export async function systemStatus(env: AppEnv, meta: AppMeta): Promise<SystemStatus> {
  const sample = sampleProcess();
  return {
    version: VERSION,
    platform: osPlatform(),
    arch: osArch(),
    os: `${osType()} ${osRelease()}`.trim(),
    processName: PROCESS_NAME,
    pid: process.pid,
    uptimeSec: sample.uptimeSec,
    rssMb: sample.rssMb,
    heapMb: sample.heapMb,
    port: env.port,
    host: env.host,
    mode: env.mode,
    localOnly: isLoopbackHost(env.host),
    baseUrl: baseUrlFor(env),
    dataDir: env.dataDir,
    binaryPath: process.execPath,
    isInstalledBinary: isInstalledBinary(meta),
    autostart: getAutostartStatus(env),
  };
}

export function registerSystemRoutes(app: AppHono, deps: RouteDeps): void {
  const { env, meta } = deps;

  app.get('/api/system/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await systemStatus(env, meta));
  });

  /**
   * Enable/disable start-with-PC. Opt-in: this is the only write path.
   * 400 malformed body · 409 unsupported (dev-mode / unknown platform) ·
   * 500 write failed (e.g. read-only home) — never a silent success.
   */
  app.post('/api/system/autostart', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { enabled?: unknown } | null;
    if (!body || typeof body.enabled !== 'boolean') {
      return c.json(
        { error: 'invalid_body', message: 'Expected {"enabled": true|false}.', path: null, supported: false, enabled: false },
        400,
      );
    }

    let result: AutostartResult;
    try {
      result = body.enabled ? enable() : disable();
    } catch {
      return c.json(
        { error: 'autostart_failed', supported: true, enabled: false, path: null, reason: 'write-failed' },
        500,
      );
    }

    if (!result.supported) {
      return c.json({ error: 'unsupported', ...result }, 409);
    }
    if (result.reason === 'write-failed') {
      return c.json({ error: 'autostart_failed', ...result }, 500);
    }
    c.header('Cache-Control', 'no-store');
    return c.json(result);
  });
}
