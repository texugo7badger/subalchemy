/**
 * API surface: health, version, provider snapshot, key probe and the
 * cookie-bound encrypted config store.
 *
 * Security invariants:
 *  - /healthz and /api/version expose no secrets;
 *  - provider API keys arrive in a POST body only (never query/logs);
 *  - `sa_uid` is the sole identity, HttpOnly + SameSite=Lax + Secure on TLS;
 *  - restore only returns a config to the cookie that saved it;
 *  - every outbound probe goes through the SSRF guard.
 */

import type { Context } from 'hono';
import type { RouteDeps, AppHono } from '../route-hub';
import { ADDON_ID, APP_NAME, USER_AGENT, VERSION } from '../config/constants';
import { sanitizeConfig } from '../config/configCodec';
import { createDefaultProviders } from '../providers';
import { safeFetch } from '../security/ssrf';
import { UserConfigStore, isValidUid, newUid } from '../store/userConfigStore';
import { sampleProcess } from './system';
import type { AppEnv, UserConfig } from '../types';

export const UID_COOKIE = 'sa_uid';
const UID_MAX_AGE_SEC = 365 * 24 * 60 * 60;
const MAX_KEY_LENGTH = 2_048;
const PROBE_TIMEOUT_MS = 8_000;
const PROBE_MAX_BYTES = 256 * 1024;

export const TEST_PROVIDERS = ['subdl', 'subsource', 'wyzie', 'opensubtitles'] as const;
export type TestProvider = (typeof TEST_PROVIDERS)[number];

export interface ApiServices {
  readonly configs: UserConfigStore;
}

export function createApiServices(env: AppEnv): ApiServices {
  const configs = new UserConfigStore({
    dataDir: env.dataDir,
    encryptionKey: env.encryptionKey,
    ttlMs: env.configTtlMs,
    maxConfigs: env.configMaxFiles,
  });
  // Flush the debounced config write even on a fast SIGINT/exit.
  process.once('exit', () => configs.flush());
  return { configs };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse one cookie value without a dependency. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== name) continue;
    const value = part.slice(at + 1).trim();
    return value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
  }
  return undefined;
}

export function uidCookie(uid: string, secure: boolean): string {
  const attrs = [
    `${UID_COOKIE}=${uid}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${UID_MAX_AGE_SEC}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function isSecureRequest(c: Context, trustProxy: boolean): boolean {
  if (trustProxy) {
    const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    if (proto === 'https') return true;
  }
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function requestUid(c: Context): { uid: string; created: boolean } {
  const existing = readCookie(c.req.header('cookie'), UID_COOKIE);
  if (isValidUid(existing)) return { uid: existing, created: false };
  return { uid: newUid(), created: true };
}

function isTestProvider(value: string): value is TestProvider {
  return (TEST_PROVIDERS as readonly string[]).includes(value);
}

interface ProbeResult {
  readonly ok: boolean;
  readonly status: number;
  readonly latencyMs: number;
  readonly message: string;
}

async function probe(
  provider: TestProvider,
  apiKey: string,
): Promise<ProbeResult> {
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
  };
  let url: string;
  let init: { method?: 'GET' | 'POST'; headers: Record<string, string>; body?: string };

  switch (provider) {
    case 'subdl':
      url = `https://api.subdl.com/api/v1/subtitles?api_key=${encodeURIComponent(apiKey)}&film_name=matrix&languages=EN`;
      init = { headers };
      break;
    case 'subsource':
      url = 'https://api.subsource.net/api/v1/subtitles?movieName=matrix&language=english';
      init = { headers: { ...headers, 'X-API-Key': apiKey } };
      break;
    case 'wyzie':
      url = `https://sub.wyzie.io/search?id=tt0133093&key=${encodeURIComponent(apiKey)}`;
      init = { headers };
      break;
    case 'opensubtitles':
      url = 'https://api.opensubtitles.com/api/v1/infos/user';
      init = {
        method: 'POST',
        headers: { ...headers, 'Api-Key': apiKey, 'Content-Type': 'application/json' },
        body: '{}',
      };
      break;
  }

  const started = performance.now();
  try {
    const result = await safeFetch(url, {
      ...init,
      timeoutMs: PROBE_TIMEOUT_MS,
      maxBytes: PROBE_MAX_BYTES,
      acceptAnyStatus: true,
    });
    const latencyMs = Math.round(performance.now() - started);
    const ok = result.status >= 200 && result.status < 300;
    return {
      ok,
      status: result.status,
      latencyMs,
      message: ok
        ? 'Chave válida.'
        : result.status === 401 || result.status === 403
          ? 'Chave recusada pelo provedor.'
          : 'O provedor respondeu com erro.',
    };
  } catch {
    return {
      ok: false,
      status: 0,
      latencyMs: Math.round(performance.now() - started),
      message: 'Não foi possível contactar o provedor.',
    };
  }
}

function bodyObject(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.config)) return value.config;
  return value;
}

function cleanKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  if (key.length < 3 || key.length > MAX_KEY_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(key)) return null;
  return key;
}

export function registerApiRoutes(
  app: AppHono,
  deps: RouteDeps,
  services: ApiServices = createApiServices(deps.env),
): void {
  const { env, meta, logger } = deps;

  app.get('/healthz', (c) => {
    const sample = sampleProcess();
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      name: APP_NAME,
      version: VERSION,
      uptime: Math.floor((Date.now() - meta.startedAt) / 1000),
      // Process facts: the same sample /api/system/status reports, so a
      // monitor can watch memory without a second endpoint.
      uptimeSec: sample.uptimeSec,
      rssMb: sample.rssMb,
      mode: env.mode,
      // Kept for the public health contract: health is not a provider probe.
      providers: [],
    });
  });

  app.get('/api/version', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ name: APP_NAME, version: VERSION, addonId: ADDON_ID, runtime: meta.runtime });
  });

  app.get('/api/providers', (c) => {
    const providers = createDefaultProviders(env).map((provider) => {
      const health = provider.health();
      return {
        id: health.id ?? provider.name,
        name: provider.name,
        enabled: provider.enabled,
        ok: Boolean(health.ok),
      };
    });
    c.header('Cache-Control', 'no-store');
    return c.json({ providers, checkedAt: new Date().toISOString() });
  });

  app.post('/api/test-key', async (c) => {
    const raw = await c.req.json<unknown>().catch(() => null);
    const body = isRecord(raw) ? raw : {};
    const providerRaw = c.req.query('provider') ?? (typeof body.provider === 'string' ? body.provider : '');
    const provider = providerRaw.trim().toLowerCase();

    if (!isTestProvider(provider)) {
      return c.json(
        { ok: false, error: 'invalid_provider', message: 'Provedor inválido.' },
        400,
      );
    }

    const apiKey = cleanKey(body.apiKey ?? body.key);
    if (!apiKey) {
      return c.json(
        { ok: false, error: 'invalid_key', message: 'Chave ausente ou inválida.' },
        400,
      );
    }

    const result = await probe(provider, apiKey);
    logger.info('provider key test', {
      provider,
      ok: result.ok,
      status: result.status,
      latencyMs: result.latencyMs,
    });

    c.header('Cache-Control', 'no-store');
    return c.json({
      provider,
      ok: result.ok,
      status: result.status,
      latencyMs: result.latencyMs,
      message: result.message,
    });
  });

  app.post('/api/config/save', async (c) => {
    const raw = await c.req.json<unknown>().catch(() => null);
    const body = bodyObject(raw);
    if (!body) {
      return c.json(
        { ok: false, error: 'invalid_body', message: 'Corpo JSON inválido.' },
        400,
      );
    }

    const clean = sanitizeConfig(body);
    if (!clean) {
      return c.json(
        { ok: false, error: 'invalid_config', message: 'Configuração inválida.' },
        400,
      );
    }

    const { uid, created } = requestUid(c);
    const saved = services.configs.save(uid, clean);
    if (!saved) {
      return c.json(
        { ok: false, error: 'invalid_config', message: 'Configuração inválida.' },
        400,
      );
    }

    if (created) c.header('Set-Cookie', uidCookie(uid, isSecureRequest(c, env.trustProxy === 1)));
    c.header('Cache-Control', 'no-store');
    c.header('Vary', 'Cookie');

    logger.info('config saved', {
      languages: saved.languages.length,
      providersWithKey: countKeys(saved),
    });
    return c.json({ ok: true });
  });

  app.get('/api/config/restore', (c) => {
    const uid = readCookie(c.req.header('cookie'), UID_COOKIE);
    const config = uid && isValidUid(uid) ? services.configs.get(uid) : null;

    c.header('Cache-Control', 'no-store');
    c.header('Vary', 'Cookie');
    return c.json({ config });
  });
}

function countKeys(config: UserConfig): number {
  let count = 0;
  if (config.osApiKey) count += 1;
  if (config.subdlApiKey) count += 1;
  if (config.subsourceApiKey) count += 1;
  if (config.wyzieApiKey) count += 1;
  return count;
}
