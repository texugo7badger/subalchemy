/**
 * System status surface: process identity, resource footprint, autostart,
 * TV request diagnostics and the subtitle self-test.
 *
 * Mounted at:
 *  - GET  /api/system/status     process facts + last TV/subtitle request
 *  - GET  /api/system/requests   bounded request ring buffer snapshot
 *  - GET/POST /api/system/selftest  run the real provider resolver once
 *  - POST /api/system/autostart  opt-in start-with-PC
 *
 * Local, no auth (same trust boundary as /api/config/save). Payloads never
 * carry env values, provider keys, cookies or the hostname.
 *
 * Autostart is opt-in and default OFF. The write path lives in
 * src/runtime/autostart.ts and only ever touches SubAlchemy's own entry.
 *
 * Process-name reality per OS (applied in src/desktop-entry.ts via runtime/processName):
 *  - Linux:   `process.title` plus prctl(PR_SET_NAME) -> /proc/<pid>/comm,
 *             ps, top and pgrep show `subalchemy`.
 *  - Windows: the image name is the executable file name; installers MUST
 *             ship the binary as `subalchemy.exe`.
 *  - macOS:   the process name follows the .app bundle / LaunchAgent label.
 */

import { arch as osArch, platform as osPlatform, release as osRelease, type as osType } from 'node:os';
import { basename, join } from 'node:path';
import type { Context } from 'hono';
import type { AppHono, RouteDeps } from '../route-hub';
import { PROCESS_NAME, VERSION } from '../config/constants';
import { resolveAllowLegacy } from '../config/userConfig';
import { convertToSrt } from '../converters';
import { capRequestedLanguages, getLanguageName, stremioLang } from '../matching/languages';
import { getCinemetaMeta } from '../meta/cinemeta';
import { getKitsuTitle } from '../meta/kitsu';
import { createDefaultProviders, createProviderManager } from '../providers';
import { isValidUid } from '../store/userConfigStore';
import type { SubtitleStore } from '../store/subtitleStore';
import {
  requestLog as defaultRequestLog,
  resolveClientIp,
  type RequestLog,
} from '../runtime/requestLog';
import { readCookie, UID_COOKIE, type ApiServices } from './api';
import { stripJsonSuffix } from './http';
import { parseMediaId } from './subtitles';
import type { AppEnv, AppMeta, MediaType, SearchQuery, SubtitleCandidate, UserConfig } from '../types';
import {
  disable,
  enable,
  getAutostartStatus,
  type AutostartResult,
} from '../runtime/autostart';
import { getTrayStatus, type TrayStatus } from '../runtime/tray';
import { isBackgroundChild, logDir, removePidRecord } from '../runtime/background';
import {
  applyUpdate,
  checkForUpdate,
  downloadUpdate,
  getUpdateStatus,
  startAutoUpdate,
} from '../runtime/updater';
import { createLogger } from '../logging/logger';

const logger = createLogger('warn', { ns: 'routes/system' });

/** Canonical process identity; applied by src/runtime/processName.ts. */
export { PROCESS_NAME };

const BYTES_PER_MB = 1_048_576;
const SELFTEST_ID_MAX = 200;
const SELFTEST_SAMPLE_MAX = 5;
const SELFTEST_LABEL_MAX = 120;
const UPDATE_INSTALL_WINDOW_MS = 60_000;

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
  /** True when this process is the detached background child (--background). */
  background: boolean;
  /** Folder holding subalchemy.log — surfaced so the UI can open/copy it. */
  logDir: string;
  localOnly: boolean;
  baseUrl: string;
  dataDir: string;
  binaryPath: string;
  isInstalledBinary: boolean;
  autostart: AutostartStatus;
  /** Live tray state: supported/running/reason, set by runtime/tray.ts. */
  tray: TrayStatus;
  /** How many subtitle providers are enabled this boot (0 = dead addon). */
  enabledCount: number;
}

/** Input handed to the (default or injected) self-test resolver. */
export interface SelfTestInput {
  type: MediaType;
  id: string;
  /** Cookie-bound config, already normalized by the store; null when unset. */
  config: UserConfig | null;
  /** When true the resolver may convert + store one subtitle. */
  store: boolean;
}

export interface SelfTestProviderRow {
  id: string;
  ok: boolean;
  count: number;
  ms: number;
}

export interface SelfTestSample {
  lang: string;
  name: string;
}

export interface SelfTestOutcome {
  ok: boolean;
  ms: number;
  count: number;
  languages: string[];
  providers: SelfTestProviderRow[];
  sample: SelfTestSample[];
  /** Stored SRT id when ?store=1 and conversion succeeded. */
  stored?: string | null;
  error?: string;
}

/** Test seam: the real default resolver is `runDefaultSelfTest`. */
export type SelfTestResolver = (input: SelfTestInput) => Promise<SelfTestOutcome>;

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
  const enabledCount = createDefaultProviders(env).filter((provider) => provider.enabled).length;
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
    background: isBackgroundChild(),
    logDir: logDir(env.dataDir),
    localOnly: isLoopbackHost(env.host),
    baseUrl: baseUrlFor(env),
    dataDir: env.dataDir,
    binaryPath: process.execPath,
    isInstalledBinary: isInstalledBinary(meta),
    autostart: getAutostartStatus(env),
    tray: getTrayStatus(),
    enabledCount,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Control chars out, whitespace collapsed, length capped; no URLs are used. */
function safeLabel(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const clean = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return fallback;
  return clean.length > SELFTEST_LABEL_MAX ? `${clean.slice(0, SELFTEST_LABEL_MAX - 3)}...` : clean;
}

/** Redact anything that looks like a credential before surfacing an error. */
function selfTestError(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const cleaned = raw
    .replace(/([?&](?:api_key|apikey|api-key|token|key|secret|password|auth)=)[^&\s]*/gi, '$1***')
    .split('\n')[0]
    ?.trim();
  if (!cleaned) return 'selftest_failed';
  return cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
}

/** Build the same query shape the /subtitles route builds. */
function buildQuery(
  parsed: NonNullable<ReturnType<typeof parseMediaId>>,
  type: MediaType,
  languages: string[],
  title: string | undefined,
  year: number | undefined,
): SearchQuery {
  const query: SearchQuery = { type, languages };
  if (parsed.imdbId) query.imdbId = parsed.imdbId;
  if (parsed.kitsuId) query.kitsuId = parsed.kitsuId;
  if (parsed.season !== undefined) query.season = parsed.season;
  if (parsed.episode !== undefined) query.episode = parsed.episode;
  if (title) query.title = title;
  if (year !== undefined) query.year = year;
  return query;
}

/** Per-provider candidate counts for the diagnostics table. */
function countByProvider(subtitles: SubtitleCandidate[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const sub of subtitles) {
    counts.set(sub.provider, (counts.get(sub.provider) ?? 0) + 1);
  }
  return counts;
}

/**
 * The real resolver behind /api/system/selftest: same parser, same meta
 * lookup, same bounded provider fan-out as /subtitles, but reports timings
 * and per-provider counts instead of Stremio rows. Never throws.
 */
async function runDefaultSelfTest(
  input: SelfTestInput,
  env: AppEnv,
  store?: SubtitleStore,
): Promise<SelfTestOutcome> {
  const started = performance.now();
  const empty = (error: string): SelfTestOutcome => ({
    ok: false,
    ms: Math.round(performance.now() - started),
    count: 0,
    languages: [],
    providers: [],
    sample: [],
    error,
  });

  try {
    const rawId = stripJsonSuffix(input.id.trim());
    const parsed = parseMediaId(input.type, rawId);
    if (!parsed) return empty('invalid_id');

    const config = input.config;
    const requested = capRequestedLanguages(config?.languages, 3);
    // English rides along as a fallback pool, exactly like the addon route.
    const candidateLanguages =
      requested.includes('eng') || requested.length >= 3 ? requested : [...requested, 'eng'];

    let title: string | undefined;
    let year: number | undefined;
    let runtimeSec: number | null = null;
    if (parsed.imdbId) {
      const meta = await getCinemetaMeta(parsed.imdbId, input.type);
      if (meta) {
        title = meta.name ?? undefined;
        year = meta.year ?? undefined;
        runtimeSec = meta.runtimeMin ? meta.runtimeMin * 60 : null;
      }
    } else if (parsed.kitsuId) {
      title = (await getKitsuTitle(parsed.kitsuId)) ?? undefined;
    }

    // Selftest is a keyless diagnostic: resolve the legacy path as a desktop
    // install would (default ON when no key), while explicit config wins.
    const allowLegacy = resolveAllowLegacy(config, {
      mode: 'desktop',
      hasApiKey: Boolean(config?.osApiKey ?? env.osApiKey),
      envAllowLegacy: env.osAllowLegacy === 1 ? true : undefined,
    });
    const merged: AppEnv = { ...env, osAllowLegacy: allowLegacy ? 1 : 0 };
    if (config?.osApiKey) merged.osApiKey = config.osApiKey;
    if (config?.subdlApiKey) merged.subdlApiKey = config.subdlApiKey;
    if (config?.subsourceApiKey) merged.subsourceApiKey = config.subsourceApiKey;
    if (config?.wyzieApiKey) merged.wyzieApiKey = config.wyzieApiKey;

    const manager = createProviderManager(merged);
    const found = await manager.searchAll(
      buildQuery(parsed, input.type, candidateLanguages, title, year),
    );

    const counts = countByProvider(found.subtitles);
    const providers: SelfTestProviderRow[] = found.providerHealth.map((row) => ({
      id: row.id,
      ok: Boolean(row.ok),
      count: counts.get(row.id) ?? 0,
      ms: row.latencyMs ?? 0,
    }));

    const sample: SelfTestSample[] = found.subtitles
      .slice(0, SELFTEST_SAMPLE_MAX)
      .map((sub) => ({
        lang: stremioLang(sub.language),
        name: safeLabel(sub.title ?? sub.release ?? sub.fileName, sub.provider),
      }));

    let stored: string | null = null;
    if (input.store && store && found.subtitles.length > 0) {
      // Store at most one converted subtitle per language (three languages max).
      const bestByLanguage = new Map<string, SubtitleCandidate>();
      for (const sub of found.subtitles) {
        if (!bestByLanguage.has(sub.language)) bestByLanguage.set(sub.language, sub);
      }
      for (const sub of [...bestByLanguage.values()].slice(0, 3)) {
        const converted = await convertToSrt(sub, {
          timeoutMs: 6_000,
          maxBytes: env.maxSubBytes,
          expectedRuntimeMs: runtimeSec ? runtimeSec * 1_000 : undefined,
        });
        if (!converted) continue;
        const entry = store.put({
          provider: sub.provider,
          language: sub.language,
          languageName: getLanguageName(sub.language),
          candidateId: sub.id,
          release: sub.release,
          srt: converted.srt,
          score: sub.score ?? 0,
          quality: 'selftest',
          cueCount: converted.meta.cueCount,
          durationMs: converted.meta.durationMs,
          firstCueMs: converted.meta.firstCueMs,
          sourceFormat: converted.meta.sourceFormat,
        });
        stored = entry.id;
        break;
      }
    }

    return {
      ok: found.subtitles.length > 0,
      ms: Math.round(performance.now() - started),
      count: found.subtitles.length,
      languages: candidateLanguages,
      providers,
      sample,
      stored,
    };
  } catch (error) {
    return { ...empty(selfTestError(error)) };
  }
}

interface SelfTestRequest {
  type: MediaType;
  id: string;
  store: boolean;
}

/** Parse GET query or POST JSON; null means 400. */
async function readSelfTestRequest(c: Context): Promise<SelfTestRequest | null> {
  let type: unknown = c.req.query('type');
  let id: unknown = c.req.query('id');
  const storeRaw = c.req.query('store');
  let store = storeRaw === '1' || storeRaw === 'true';

  if (c.req.method === 'POST') {
    const body = await c.req.json<unknown>().catch(() => null);
    if (isRecord(body)) {
      if (typeof body.type === 'string') type = body.type;
      if (typeof body.id === 'string') id = body.id;
      if (typeof body.store === 'boolean') store = body.store;
      else if (body.store === '1' || body.store === 'true') store = true;
    }
  }

  if (type !== 'movie' && type !== 'series') return null;
  const cleanId = typeof id === 'string' ? id.trim().slice(0, SELFTEST_ID_MAX) : '';
  if (!cleanId) return null;
  return { type, id: cleanId, store };
}

export function registerSystemRoutes(
  app: AppHono,
  deps: RouteDeps,
  services?: ApiServices,
  stremio?: { store: SubtitleStore },
): void {
  const { env, meta } = deps;
  // Desktop-only diagnostics and controls (status internals, request log,
  // selftest, autostart, updater, open-logs, shutdown) are never exposed on
  // the public server/VPS lane. /healthz and /api/version stay as the public
  // facts (SEC-04).
  if (env.mode === 'server') {
    app.all('/api/system/*', (c) =>
      c.json({ error: 'not_found', message: 'Recurso não encontrado.' }, 404),
    );
    return;
  }
  const log: RequestLog = deps.requestLog ?? defaultRequestLog;
  const resolver: SelfTestResolver =
    deps.selfTestResolver ??
    ((input: SelfTestInput) => runDefaultSelfTest(input, env, stremio?.store));
  /** One selftest per client address at a time — protects the providers. */
  const inFlight = new Set<string>();
  let updateInstallInFlight = false;
  let lastInstallAttempt = 0;

  const updateCheck = (force = false) => checkForUpdate({
    currentVersion: VERSION,
    platform: process.platform,
    arch: process.arch,
    force,
  });

  // Only installed desktop images self-schedule. Tests and source runs remain
  // offline unless they explicitly call an update endpoint.
  if (meta.runtime === 'binary' && env.mode === 'desktop') {
    startAutoUpdate({
      currentVersion: VERSION,
      platform: process.platform,
      arch: process.arch,
      dataDir: env.dataDir,
      mode: env.mode,
      port: env.port,
    });
  }

  app.get('/api/system/update', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await updateCheck());
  });

  app.post('/api/system/update/check', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await updateCheck(true));
  });

  app.get('/api/system/update/status', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(getUpdateStatus());
  });

  app.post('/api/system/update/install', async (c) => {
    c.header('Cache-Control', 'no-store');
    const body = (await c.req.json().catch(() => null)) as { version?: unknown; confirm?: unknown } | null;
    if (!body || body.confirm !== true || typeof body.version !== 'string' || !body.version.trim()) {
      return c.json({ ok: false, error: 'confirmation_required', restarting: false, path: null }, 400);
    }
    if (env.mode === 'server') {
      return c.json({
        ok: false,
        mode: 'server',
        note: 'use docker compose pull',
        restarting: false,
        path: null,
      }, 409);
    }
    // Never let a source/test run replace the Bun executable itself.
    if (!isInstalledBinary(meta)) {
      return c.json({
        ok: false,
        error: 'installed_binary_required',
        restarting: false,
        path: null,
      }, 409);
    }

    const now = Date.now();
    if (updateInstallInFlight || now - lastInstallAttempt < UPDATE_INSTALL_WINDOW_MS) {
      c.header('Retry-After', '60');
      return c.json({ ok: false, error: 'install_rate_limited', restarting: false, path: null }, 429);
    }
    updateInstallInFlight = true;
    lastInstallAttempt = now;

    try {
      const checked = await updateCheck(true);
      if (!checked.available || !checked.asset) {
        return c.json({
          ok: false,
          error: checked.error ?? 'update_not_available',
          latest: checked.latest,
          restarting: false,
          path: null,
        }, checked.error ? 502 : 409);
      }
      if (body.version.trim() !== checked.latest) {
        return c.json({ ok: false, error: 'version_mismatch', restarting: false, path: null }, 409);
      }

      const downloaded = await downloadUpdate(checked.asset, join(env.dataDir, 'updates'));
      const applied = await applyUpdate(downloaded.path, {
        version: checked.latest,
        dataDir: env.dataDir,
        mode: env.mode,
        platform: process.platform,
        currentPath: process.execPath,
        pid: process.pid,
        port: env.port,
      });
      if (!applied.ok) {
        return c.json({
          ok: false,
          mode: applied.mode,
          error: applied.error ?? 'apply_failed',
          restarting: false,
          path: null,
        }, 500);
      }
      if (applied.restarting) {
        const timer = setTimeout(() => process.exit(0), 300);
        timer.unref();
      }
      return c.json({
        ok: true,
        mode: applied.mode,
        restarting: applied.restarting,
        path: applied.path,
        ...(applied.note ? { note: applied.note } : {}),
      });
    } catch {
      // Network errors can contain signed CDN URLs; log only a stable code.
      logger.warn('update install failed', { error: 'update_install_failed' });
      return c.json({ ok: false, error: 'update_install_failed', restarting: false, path: null }, 500);
    } finally {
      updateInstallInFlight = false;
    }
  });

  app.get('/api/system/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    const status = await systemStatus(env, meta);
    // The TV question is answered here too: "did it ever call /subtitles?".
    return c.json({ ...status, lastTv: log.lastTv(), lastSubtitle: log.lastSubtitle() });
  });

  app.get('/api/system/requests', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(log.snapshot());
  });

  const selfTest = async (c: Context): Promise<Response> => {
    const request = await readSelfTestRequest(c);
    if (!request) {
      return c.json(
        {
          ok: false,
          error: 'invalid_request',
          message: 'Informe type=movie|series e id=<id>.',
        },
        400,
      );
    }

    const ip =
      deps.env.trustProxy === 1
        ? resolveClientIp(c.req.header('x-forwarded-for'), c.req.header('x-real-ip'))
        : 'local';
    if (inFlight.has(ip)) {
      return c.json(
        {
          ok: false,
          error: 'in_flight',
          message: 'Já existe um autoteste em execução para este IP.',
        },
        429,
      );
    }

    inFlight.add(ip);
    try {
      const uid = readCookie(c.req.header('cookie'), UID_COOKIE);
      const config = services && isValidUid(uid) ? services.configs.get(uid) : null;
      const outcome = await resolver({ ...request, config });
      c.header('Cache-Control', 'no-store');
      return c.json(outcome);
    } catch {
      // The resolver is contractually total; this is belt-and-braces.
      return c.json({
        ok: false,
        ms: 0,
        count: 0,
        languages: [],
        providers: [],
        sample: [],
        error: 'selftest_failed',
      });
    } finally {
      inFlight.delete(ip);
    }
  };

  app.get('/api/system/selftest', selfTest);
  app.post('/api/system/selftest', selfTest);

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

  /**
   * Reveal the log folder in the OS file manager. Local-only convenience:
   * it opens DATA_DIR/logs (never a URL, never a shell string — argv only).
   * Failure returns ok:false and the UI falls back to copying the path.
   */
  app.post('/api/system/open-logs', (c) => {
    const dir = logDir(env.dataDir);
    const argv =
      process.platform === 'darwin'
        ? ['open', dir]
        : process.platform === 'win32'
          ? ['explorer', dir]
          : ['xdg-open', dir];
    try {
      const proc = Bun.spawn(argv, { stdout: 'ignore', stderr: 'ignore' });
      void proc.exited.then((code) => {
        if (code !== 0) logger.warn('open-logs failed', { code });
      });
      c.header('Cache-Control', 'no-store');
      return c.json({ ok: true, path: dir });
    } catch {
      c.header('Cache-Control', 'no-store');
      return c.json({ ok: false, path: dir });
    }
  });

  /**
   * Graceful stop from the UI ("Parar servidor"). Contract: the response is
   * fully written FIRST, the process exits only afterwards — the browser
   * always receives { ok: true } and then shows "servidor encerrado".
   * The PID file is removed so a later --status / --stop never targets a
   * dead pid. No keys, no env, no paths in the payload.
   */
  app.post('/api/system/shutdown', (c) => {
    c.header('Cache-Control', 'no-store');
    const dataDirectory = env.dataDir;
    const selfPid = process.pid;
    setTimeout(() => {
      try {
        removePidRecord(dataDirectory, selfPid);
      } catch {
        // The exit itself is the contract; pid cleanup is best effort.
      }
      process.exit(0);
    }, 300);
    return c.json({ ok: true, message: 'shutdown scheduled' });
  });
}
