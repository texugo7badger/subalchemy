/**
 * Stremio addon manifest.
 *
 * Identity and protocol facts are fixed (addon id, resources, types,
 * idPrefixes). Only the public base URL and the "configured" flag vary per
 * request. `stremioAddonsConfig` is copied verbatim from the reference
 * manifest — the signature is bound to the issuer and must not be edited.
 */

import {
  ADDON_ID,
  APP_NAME,
  STREMIO_ADDONS_CONFIG,
  VERSION,
} from '../config/constants';

export interface ManifestConfigField {
  key: string;
  type: 'text' | 'password' | 'number' | 'boolean' | 'select';
  title: string;
  description?: string;
  default?: string;
  required?: boolean;
  options?: string[];
}

export interface AddonManifest {
  id: string;
  version: string;
  name: string;
  description: string;
  logo: string;
  background: string;
  resources: string[];
  types: string[];
  idPrefixes: string[];
  catalogs: unknown[];
  behaviorHints: {
    configurable: boolean;
    configurationRequired: boolean;
  };
  config: ManifestConfigField[];
  stremioAddonsConfig: {
    issuer: string;
    signature: string;
  };
}

/** Manifest config surface rendered by Stremio's configuration screen. */
export const MANIFEST_CONFIG_FIELDS: ManifestConfigField[] = [
  {
    key: 'languages',
    type: 'text',
    title: 'Languages',
    description: 'Comma-separated, e.g. pt-br,en,es (max 3 used per request).',
    default: 'pt-br,en',
    required: true,
  },
  {
    key: 'osApiKey',
    type: 'password',
    title: 'OpenSubtitles API key',
    description: 'Optional. Without it, desktop mode uses the read-only legacy path.',
    required: false,
  },
  {
    key: 'subdlApiKey',
    type: 'password',
    title: 'SubDL API key',
    required: false,
  },
  {
    key: 'subsourceApiKey',
    type: 'password',
    title: 'SubSource API key',
    required: false,
  },
  {
    key: 'wyzieApiKey',
    type: 'password',
    title: 'Wyzie Subs API key',
    required: false,
  },
];

const DESCRIPTION = [
  'SubAlchemy aggregates subtitles from five providers (OpenSubtitles, AnimeTosho, SubDL, SubSource, Wyzie),',
  'converts VTT/ASS/SSA/ZIP/XZ/GZ to clean SRT on the fly and serves TV-safe files to Stremio.',
  '',
  'Legendas em pt-BR e mais idiomas, convertidas automaticamente para SRT — roda no seu PC ou VPS.',
].join(' ');

export interface BuildManifestOptions {
  /** Absolute origin, no trailing slash (already resolved). */
  baseUrl: string;
  /** True when a valid config segment was supplied. */
  configured: boolean;
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

export function buildManifest({ baseUrl, configured }: BuildManifestOptions): AddonManifest {
  const base = trimBase(baseUrl);
  return {
    id: ADDON_ID,
    version: VERSION,
    name: APP_NAME,
    description: DESCRIPTION,
    logo: `${base}/assets/logo.svg`,
    background: `${base}/assets/background.svg`,
    resources: ['subtitles'],
    types: ['movie', 'series'],
    idPrefixes: ['tt', 'kitsu'],
    catalogs: [],
    behaviorHints: {
      configurable: true,
      configurationRequired: !configured,
    },
    config: MANIFEST_CONFIG_FIELDS.map((field) => ({ ...field })),
    stremioAddonsConfig: {
      issuer: STREMIO_ADDONS_CONFIG.issuer,
      signature: STREMIO_ADDONS_CONFIG.signature,
    },
  };
}

export interface BaseUrlInput {
  /** BASE_URL from the environment, if set. */
  envBaseUrl?: string;
  /** The incoming request URL (origin fallback). */
  requestUrl: string;
  forwardedProto?: string;
  forwardedHost?: string;
  forwardedPort?: string;
}

function firstToken(value: string | undefined): string | undefined {
  const token = value?.split(',')[0]?.trim();
  return token ? token : undefined;
}

function isHttpProto(value: string | undefined): value is 'http' | 'https' {
  return value === 'http' || value === 'https';
}

/** Host header allow-list: no scheme, no path, no credentials. */
function isSafeHost(host: string): boolean {
  if (host.length === 0 || host.length > 255) return false;
  if (!/^[A-Za-z0-9.\-[\]:]+$/.test(host)) return false;
  return !host.includes('..') && !host.includes('@') && !host.includes('/');
}

/**
 * Public origin precedence:
 *   1. explicit BASE_URL (VPS/Docker);
 *   2. trusted proxy headers (x-forwarded-proto + x-forwarded-host);
 *   3. the request URL origin.
 */
export function resolveBaseUrl(input: BaseUrlInput): string {
  const fromEnv = input.envBaseUrl?.trim();
  if (fromEnv) {
    const normalized = trimBase(fromEnv);
    if (/^https?:\/\/[^/\s]+$/i.test(normalized)) return normalized;
  }

  const proto = firstToken(input.forwardedProto)?.toLowerCase();
  const host = firstToken(input.forwardedHost);
  if (isHttpProto(proto) && host && isSafeHost(host)) {
    const port = firstToken(input.forwardedPort);
    const hasPort = /:\d{1,5}$/.test(host);
    const suffix =
      !hasPort && port && /^\d{2,5}$/.test(port) &&
      !((proto === 'http' && port === '80') || (proto === 'https' && port === '443'))
        ? `:${port}`
        : '';
    return trimBase(`${proto}://${host}${suffix}`);
  }

  try {
    return trimBase(new URL(input.requestUrl).origin);
  } catch {
    return 'http://localhost:7777';
  }
}
