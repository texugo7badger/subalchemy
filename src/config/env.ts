/**
 * Runtime environment resolution.
 *
 * Priority: explicit overrides (CLI) > process.env > platform defaults.
 * Everything is resolved once at boot; handlers read the frozen AppEnv.
 */

import { homedir, platform as osPlatform } from 'node:os';
import { join } from 'node:path';
import type { AppEnv, RuntimeMode } from '../types';
import { DEFAULT_CONFIG_LANGUAGES } from './constants';

type Platform = 'linux' | 'darwin' | 'win32' | 'other';

export function detectPlatform(): Platform {
  const p = osPlatform();
  if (p === 'linux' || p === 'darwin' || p === 'win32') return p;
  return 'other';
}

/** XDG_DATA_HOME/subalchemy · ~/Library/Application Support/SubAlchemy · %LOCALAPPDATA%/SubAlchemy */
export function defaultDataDir(): string {
  const p = detectPlatform();
  if (p === 'darwin') return join(homedir(), 'Library', 'Application Support', 'SubAlchemy');
  if (p === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
    return join(localAppData, 'SubAlchemy');
  }
  const xdg = process.env.XDG_DATA_HOME;
  const base = xdg && xdg.trim().length > 0 ? xdg : join(homedir(), '.local', 'share');
  return join(base, 'subalchemy');
}

function num(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

function str(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function bool01(raw: string | undefined, fallback: 0 | 1): 0 | 1 {
  if (raw === undefined) return fallback;
  return raw === '0' || raw.toLowerCase() === 'false' ? 0 : 1;
}

function list(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function logLevel(raw: string | undefined): AppEnv['logLevel'] {
  switch (raw) {
    case 'debug':
    case 'info':
    case 'warn':
    case 'error':
    case 'silent':
      return raw;
    default:
      return 'info';
  }
}

export interface EnvOverrides {
  mode?: RuntimeMode;
  port?: number;
  host?: string;
  dataDir?: string;
  lan?: boolean;
  openBrowser?: boolean;
  baseUrl?: string;
  trustProxy?: 0 | 1;
  hostGuard?: 0 | 1;
}

export function loadEnv(overrides: EnvOverrides = {}): AppEnv {
  const env = process.env;
  const mode: RuntimeMode =
    overrides.mode ?? (env.SUBALCHEMY_MODE === 'server' ? 'server' : 'desktop');

  const baseUrlRaw = overrides.baseUrl ?? str(env.BASE_URL);
  const baseUrl = baseUrlRaw ? baseUrlRaw.replace(/\/+$/, '') : undefined;

  // Trust X-Forwarded-* only behind a known edge: Vercel sets VERCEL=1; a
  // self-hosted Traefik/VPS sets SA_TRUST_PROXY=1. SA_TRUST_PROXY=0 wins.
  const explicitTrust = env.SA_TRUST_PROXY?.trim().toLowerCase();
  const trustProxy: 0 | 1 =
    overrides.trustProxy ??
    (explicitTrust === '1' || explicitTrust === 'true'
      ? 1
      : explicitTrust === '0' || explicitTrust === 'false'
        ? 0
        : env.VERCEL === '1'
          ? 1
          : 0);

  // Vercel exposes the deployment hostnames without a scheme; allow them so
  // preview/deployment URLs keep working behind the Host allowlist.
  const vercelHosts = [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));
  const allowedHosts = [...new Set([...list(env.SA_ALLOWED_HOSTS), ...vercelHosts])];

  return {
    mode,
    port: overrides.port ?? num(env.PORT, 7777),
    host: overrides.host ?? str(env.HOST) ?? '0.0.0.0',
    baseUrl,
    dataDir: overrides.dataDir ?? str(env.DATA_DIR) ?? defaultDataDir(),
    logLevel: logLevel(env.LOG_LEVEL),
    providerDeadlineMs: num(env.PROVIDER_DEADLINE_MS, 10_000),
    requestDeadlineMs: num(env.REQUEST_DEADLINE_MS, 15_000),
    rateLimitPerMin: num(env.RATE_LIMIT_PER_MIN, 90),
    maxSubBytes: num(env.MAX_SUB_BYTES, 26_214_400),
    // The public OpenSubtitles legacy index is the only keyless provider, so a
    // keyless server is otherwise dead (zero enabled providers, empty subtitle
    // bodies). Default it ON in both modes; OS_ALLOW_LEGACY=0 stays the
    // explicit opt-out for API-only VPS installs.
    osAllowLegacy: bool01(env.OS_ALLOW_LEGACY, 1),
    encryptionKey: str(env.ENCRYPTION_KEY),
    osApiKey: str(env.OS_API_KEY),
    osProxyUrl: str(env.OS_PROXY_URL),
    subdlApiKey: str(env.SUBDL_API_KEY),
    subsourceApiKey: str(env.SUBSOURCE_API_KEY),
    wyzieApiKey: str(env.WYZIE_API_KEY),
    openBrowser: overrides.openBrowser ?? true,
    lan: overrides.lan ?? true,
    trustProxy,
    hostGuard: overrides.hostGuard ?? bool01(env.SA_HOST_GUARD, 1),
    allowedHosts,
    configTtlMs: num(env.CONFIG_TTL_DAYS, 90) * 24 * 60 * 60 * 1000,
    configMaxFiles: num(env.CONFIG_MAX_FILES, 2000),
  };
}

/** Stremio's default config languages, exposed for the manifest hop. */
export const DEFAULT_LANGUAGE_INPUT = DEFAULT_CONFIG_LANGUAGES;
