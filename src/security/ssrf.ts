/**
 * SSRF guard for every outbound subtitle download (and key probes).
 *
 * Contract:
 *  - http/https only;
 *  - hostname resolved before each request and every answer checked against
 *    loopback, RFC1918, CGNAT, link-local, multicast, documentation and
 *    IPv6 equivalents (::1, fc00::/7, fe80::/10, ff00::/8, NAT64, 6to4,
 *    IPv4-mapped) plus the 169.254.169.254 metadata endpoint;
 *  - redirects are followed manually, at most 5, each hop re-validated;
 *  - streamed body capped at 25 MB, whole request capped at 15 s.
 *
 * Residual risk: DNS rebinding (resolve-then-connect TOCTOU) is not fully
 * eliminated by a userspace resolver check. See docs/security.md.
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type SsrfCode =
  | 'invalid_url'
  | 'bad_protocol'
  | 'bad_host'
  | 'blocked_host'
  | 'resolve_failed'
  | 'blocked_address'
  | 'too_many_redirects'
  | 'too_large'
  | 'timeout'
  | 'http_error'
  | 'network_error';

export class SsrfError extends Error {
  readonly code: SsrfCode;

  constructor(code: SsrfCode, message: string) {
    super(message);
    this.name = 'SsrfError';
    this.code = code;
  }
}

export const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_REDIRECTS = 5;

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const BLOCKED_NAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

/** Parse dotted-quad IPv4, rejecting shorthand and out-of-range octets. */
function parseIpv4(value: string): number[] | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    out.push(octet);
  }
  return out;
}

/** Public IPv4 ranges only. Anything reserved or special is blocked. */
function isBlockedIpv4(parts: readonly number[]): boolean {
  const [a, b, c] = parts;
  if (a === undefined || b === undefined || c === undefined) return true;
  if (a === 0 || a === 10 || a === 127) return true; // this-net, RFC1918, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true; // link-local + metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast (224/4) + reserved (240/4)
  return false;
}

/** Expand an IPv6 literal to eight 16-bit groups, or null. */
function parseIpv6(value: string): number[] | null {
  let text = value.trim().toLowerCase();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);

  // Embedded IPv4 tail (::ffff:192.168.0.1) → two hex groups.
  const lastColon = text.lastIndexOf(':');
  if (lastColon >= 0) {
    const tail = text.slice(lastColon + 1);
    if (tail.includes('.')) {
      const v4 = parseIpv4(tail);
      if (!v4) return null;
      const [a, b, c, d] = v4;
      if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
      text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    }
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 0 : missing !== 0) return null;

  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (groups.length !== 8) return null;

  const out: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out.push(Number.parseInt(group, 16));
  }
  return out;
}

function v4FromWords(hi: number, lo: number): number[] {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isBlockedIpv6(groups: readonly number[]): boolean {
  // Destructuring is positional: skip groups 2-4 so g5/g6/g7 map to their
  // actual indices. (A plain [g0,g1,g5,g6,g7] would bind g5=groups[2].)
  const [g0, g1, , , , g5, g6, g7] = groups;
  if (g0 === undefined || g1 === undefined || g5 === undefined || g6 === undefined || g7 === undefined) {
    return true;
  }
  if (groups.every((group) => group === 0)) return true; // ::
  if (groups.slice(0, 7).every((group) => group === 0) && g7 === 1) return true; // ::1
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentation
  // IPv4-mapped ::ffff:a.b.c.d
  if (groups.slice(0, 5).every((group) => group === 0) && g5 === 0xffff) {
    return isBlockedIpv4(v4FromWords(g6, g7));
  }
  // NAT64 64:ff9b::/96
  if (g0 === 0x0064 && g1 === 0xff9b && groups.slice(2, 6).every((group) => group === 0)) {
    return isBlockedIpv4(v4FromWords(g6, g7));
  }
  // 6to4 2002::/16 embeds the IPv4 address in groups 1-2.
  if (g0 === 0x2002) return isBlockedIpv4(v4FromWords(g1, groups[2] ?? 0));
  return false;
}

/** True when a literal IP must never be contacted. Exported for tests. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const parts = parseIpv4(address);
    return parts ? isBlockedIpv4(parts) : true;
  }
  if (family === 6) {
    const groups = parseIpv6(address);
    return groups ? isBlockedIpv6(groups) : true;
  }
  return true;
}

/** Names that resolve to the host itself or cloud metadata services. */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.length === 0) return true;
  if (BLOCKED_NAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.internal')) {
    return true;
  }
  return false;
}

/** Convert obfuscated single-number hosts (2130706433, 0x7f000001). */
function deobfuscateHost(hostname: string): string | null {
  if (/^\d+$/.test(hostname)) {
    const value = Number(hostname);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) return null;
    return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
  }
  if (/^0x[0-9a-f]+$/i.test(hostname)) {
    const value = Number.parseInt(hostname, 16);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) return null;
    return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
  }
  return null;
}

/**
 * Resolve and validate one URL. Throws SsrfError when the target is hostile.
 * Every resolved address must be public — a mixed DNS answer is rejected.
 */
export async function assertSafeUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SsrfError('invalid_url', 'URL inválida.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfError('bad_protocol', 'Apenas http/https são permitidos.');
  }
  if (url.username || url.password) {
    throw new SsrfError('bad_host', 'Credenciais embutidas na URL são proibidas.');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) throw new SsrfError('bad_host', 'Host ausente.');

  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new SsrfError('blocked_address', 'Endereço de destino bloqueado.');
    }
    return url;
  }

  if (isBlockedHostname(hostname)) {
    throw new SsrfError('blocked_host', 'Host de destino bloqueado.');
  }

  const obfuscated = deobfuscateHost(hostname);
  if (obfuscated) {
    if (isBlockedAddress(obfuscated)) {
      throw new SsrfError('blocked_address', 'Endereço de destino bloqueado.');
    }
    return url;
  }

  let answers: Array<{ address: string }>;
  try {
    answers = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SsrfError('resolve_failed', 'Não foi possível resolver o host.');
  }
  if (answers.length === 0) throw new SsrfError('resolve_failed', 'Host sem endereço.');
  for (const answer of answers) {
    if (isBlockedAddress(answer.address)) {
      throw new SsrfError('blocked_address', 'Host resolve para endereço bloqueado.');
    }
  }
  return url;
}

export interface SafeFetchOptions {
  readonly method?: 'GET' | 'POST' | 'HEAD';
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly signal?: AbortSignal;
  /** Return 4xx/5xx responses instead of throwing (used by key probes). */
  readonly acceptAnyStatus?: boolean;
}

export interface SafeFetchResult {
  readonly url: string;
  readonly status: number;
  readonly headers: Headers;
  readonly bytes: Uint8Array;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new SsrfError('too_large', 'Resposta excede o limite de tamanho.');
  }
  const body = response.body;
  if (!body) return new Uint8Array(0);

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new SsrfError('too_large', 'Resposta excede o limite de tamanho.');
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Guarded fetch used by subtitle downloads. Redirects are re-validated at
 * every hop; the returned body is already capped and buffered.
 */
export async function safeFetch(raw: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  if (maxBytes <= 0 || maxBytes > DEFAULT_MAX_BYTES) {
    throw new SsrfError('too_large', 'Limite de bytes inválido.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const parent = options.signal;
  const onAbort = (): void => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener('abort', onAbort, { once: true });
  }

  let current = raw;
  let method: 'GET' | 'POST' | 'HEAD' = options.method ?? 'GET';
  let body = options.body;

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const url = await assertSafeUrl(current);

      let response: Response;
      try {
        response = await fetch(url, {
          method,
          headers: options.headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : body,
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new SsrfError('timeout', 'Tempo limite excedido.');
        }
        throw new SsrfError('network_error', error instanceof Error ? error.message : 'Falha de rede.');
      }

      if (REDIRECT_STATUS.has(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new SsrfError('http_error', 'Redirecionamento sem destino.');
        if (hop === maxRedirects) {
          throw new SsrfError('too_many_redirects', 'Muitos redirecionamentos.');
        }
        current = new URL(location, url).toString();
        if (response.status === 303) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }

      if (!response.ok && !options.acceptAnyStatus) {
        throw new SsrfError('http_error', `Upstream respondeu ${response.status}.`);
      }

      const bytes = await readCapped(response, maxBytes);
      return { url: url.toString(), status: response.status, headers: response.headers, bytes };
    }
    throw new SsrfError('too_many_redirects', 'Muitos redirecionamentos.');
  } finally {
    clearTimeout(timer);
    if (parent) parent.removeEventListener('abort', onAbort);
  }
}
