/**
 * Inbound Host/Origin guard (SA-1, v0.1.11).
 *
 * The SSRF guard protects outbound fetches; this closes the inbound half.
 * A desktop server binds 0.0.0.0 so the TV can reach it, which also exposes
 * it to drive-by browser requests and DNS rebinding from pages the user
 * visits. Browsers cannot forge the Host header of a rebinding request, so an
 * allowlist of local/LAN names + the configured public host stops it; a
 * foreign Origin is rejected on /api/* and mutating /api/* calls must carry a
 * same-origin Origin header. Stremio never calls /api/*, so the TV flow is
 * untouched. `SA_HOST_GUARD=0` is the explicit debugging escape hatch.
 */

import { hostname as osHostname } from 'node:os';
import type { AppEnv } from '../types';

export interface ParsedHost {
  /** Lowercase hostname without brackets or trailing dot; IPv6 loses brackets. */
  hostname: string;
  /** Explicit port from the Host header, when present. */
  port?: string;
}

/** Parse an HTTP Host header (optionally with port). Returns null when malformed. */
export function parseHostHeader(raw: string | undefined | null): ParsedHost | null {
  if (!raw) return null;
  let value = raw.trim().toLowerCase();
  if (!value || /[\s/@\\?#]/.test(value)) return null;

  let port: string | undefined;
  let hostname: string;
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end < 0) return null;
    hostname = value.slice(1, end);
    const rest = value.slice(end + 1);
    if (rest) {
      if (!/^:\d{1,5}$/.test(rest)) return null;
      port = rest.slice(1);
    }
  } else {
    const first = value.indexOf(':');
    if (first !== -1) {
      if (value.indexOf(':', first + 1) !== -1) return null; // unbracketed IPv6
      port = value.slice(first + 1);
      if (!/^\d{1,5}$/.test(port)) return null;
      value = value.slice(0, first);
    }
    hostname = value;
  }
  hostname = hostname.replace(/\.+$/, '');
  if (!hostname) return null;
  if (port !== undefined) {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
  }
  return port === undefined ? { hostname } : { hostname, port };
}

/** Normalize a single hostname (SA_ALLOWED_HOSTS / Vercel env style). */
export function normalizeHostname(raw: string | undefined | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (trimmed.includes('://')) {
    try {
      return parseHostHeader(new URL(trimmed).host)?.hostname ?? null;
    } catch {
      return null;
    }
  }
  return parseHostHeader(trimmed)?.hostname ?? null;
}

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some((o) => o > 255)) return false;
  const [a, b] = octets as [number, number, number, number];
  return (
    a === 127 || // loopback
    a === 10 || // RFC1918
    (a === 172 && b >= 16 && b <= 31) || // RFC1918
    (a === 192 && b === 168) || // RFC1918
    (a === 169 && b === 254) || // link-local
    (a === 100 && b >= 64 && b <= 127) // CGNAT / Tailscale
  );
}

function isPrivateIpv6(host: string): boolean {
  if (host === '::1') return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true; // ULA fc00::/7
  if (/^fe[89ab][0-9a-f]?:/.test(host)) return true; // link-local fe80::/10
  return false;
}

/** True for loopback/LAN literals and local-only names (never public DNS names). */
export function isLocalHostname(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  return isPrivateIpv4(host) || isPrivateIpv6(host);
}

function configuredHosts(env: AppEnv): Set<string> {
  const allowed = new Set<string>();
  if (env.baseUrl) {
    try {
      const host = normalizeHostname(new URL(env.baseUrl).host);
      if (host) allowed.add(host);
    } catch {
      // invalid BASE_URL simply yields nothing
    }
  }
  for (const raw of env.allowedHosts ?? []) {
    const host = normalizeHostname(raw);
    if (host) allowed.add(host);
  }
  return allowed;
}

/** Host allowlist: local/LAN always, plus BASE_URL / SA_ALLOWED_HOSTS / Vercel hosts. */
export function isHostAllowed(hostHeader: string | undefined | null, env: AppEnv): boolean {
  const parsed = parseHostHeader(hostHeader);
  if (!parsed) return false;
  const name = parsed.hostname;
  if (isLocalHostname(name)) return true;
  if (env.mode === 'desktop') {
    if (name.endsWith('.local')) return true;
    const own = osHostname().toLowerCase();
    if (name === own || name === `${own}.local`) return true;
  }
  return configuredHosts(env).has(name);
}

/** True when the Origin/Referer header addresses exactly the request Host. */
export function originMatchesHost(origin: string | undefined, hostHeader: string): boolean {
  if (!origin) return false;
  const parsedHost = parseHostHeader(hostHeader);
  if (!parsedHost) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const originHostname = parseHostHeader(url.host)?.hostname;
  if (!originHostname || originHostname !== parsedHost.hostname) return false;
  const originPort = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (parsedHost.port !== undefined) return parsedHost.port === originPort;
  return originPort === '80' || originPort === '443';
}

export type InboundRejection = {
  readonly ok: false;
  readonly status: 403 | 421;
  readonly error: 'misdirected_request' | 'forbidden_origin';
  readonly message: string;
};

export type InboundDecision = { readonly ok: true } | InboundRejection;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Evaluate one request against the inbound guard. */
export function evaluateInbound(input: {
  method: string;
  hostHeader: string | undefined;
  originHeader: string | undefined;
  secFetchSite: string | undefined;
  pathname: string;
  env: AppEnv;
}): InboundDecision {
  if (input.env.hostGuard === 0) return { ok: true };

  const host = input.hostHeader;
  if (!isHostAllowed(host, input.env) || !host) {
    return {
      ok: false,
      status: 421,
      error: 'misdirected_request',
      message: 'Host não permitido. Use localhost, o IP da LAN ou o domínio público configurado.',
    };
  }

  const isApi = input.pathname === '/api' || input.pathname.startsWith('/api/');
  if (!isApi) return { ok: true };

  if (input.secFetchSite?.trim().toLowerCase() === 'cross-site') {
    return {
      ok: false,
      status: 403,
      error: 'forbidden_origin',
      message: 'Requisição cross-site recusada.',
    };
  }

  const origin = input.originHeader;
  if (origin !== undefined) {
    if (!originMatchesHost(origin, host)) {
      return {
        ok: false,
        status: 403,
        error: 'forbidden_origin',
        message: 'Origem não permitida.',
      };
    }
    return { ok: true };
  }

  // Absent Origin: same-origin browser GET omits it; state-changing /api/*
  // requests (curl/scripts included) must prove same-origin explicitly.
  if (!SAFE_METHODS.has(input.method.toUpperCase())) {
    return {
      ok: false,
      status: 403,
      error: 'forbidden_origin',
      message: 'Cabeçalho Origin ausente em requisição que altera estado.',
    };
  }
  return { ok: true };
}

/** Expires value mirrored from the apex security.txt. */
export const SECURITY_TXT = [
  'Contact: mailto:contato@7badger.com',
  'Expires: 2027-12-06T00:00:00.000Z',
  'Preferred-Languages: pt-BR, en',
  'Canonical: https://subalchemy.7badger.com/.well-known/security.txt',
  '',
].join('\n');
