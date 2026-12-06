/**
 * Response compression for the addon surface.
 *
 * Stremio, Tizen and Android-TV clients pull /manifest.json, the UI and the
 * subtitle list over the LAN — gzip cuts those payloads several-fold without
 * touching the protocol shape. The subtitle proxy (/srt/…) ships store-time
 * gzip and stamps Content-Encoding itself, so this module never re-wraps a
 * body that is already encoded (and never re-wraps a ranged response).
 *
 * Pure-JS fflate only (static import — safe for `bun build --compile`).
 */

import { gzipSync } from 'fflate';

/** Below this the gzip envelope costs more bytes than it saves. */
export const MIN_GZIP_BYTES = 256;

/** text/*, JSON (incl. +json), JavaScript, XML and SVG are worth wrapping. */
const COMPRESSIBLE =
  /^(?:text\/[a-z0-9.+-]+|application\/(?:json|javascript|xml|[a-z0-9.+-]*\+json)|image\/svg\+xml)(?:\s*;|$)/i;

/**
 * Parse Accept-Encoding: true when `gzip` is offered with q > 0.
 * `gzip;q=0` and a plain `identity`/`br` header both refuse.
 */
export function acceptsGzip(header: string | undefined): boolean {
  if (!header) return false;
  for (const part of header.split(',')) {
    const [encoding, ...params] = part.trim().split(';');
    if (encoding?.toLowerCase() !== 'gzip') continue;
    const q = params.find((param) => param.trim().startsWith('q='));
    if (!q) return true;
    const value = Number(q.split('=')[1]);
    return !Number.isFinite(value) || value > 0;
  }
  return false;
}

export function isCompressibleType(contentType: string | null): boolean {
  if (!contentType) return false;
  return COMPRESSIBLE.test(contentType.trim());
}

/** Merge a token into Vary, idempotently and case-insensitively. */
function withVary(existing: string | null, token: string): string {
  const parts = (existing ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => part.toLowerCase() === token.toLowerCase())) {
    return parts.join(', ');
  }
  return [...parts, token].join(', ');
}

export interface CompressOptions {
  /** Raw Accept-Encoding request header. */
  acceptEncoding: string | undefined;
  /** GET/HEAD/… — HEAD keeps the encoded headers but carries no body. */
  method: string;
}

/**
 * Return `res` gzip-encoded when the client asked for it and the body is
 * worth wrapping; otherwise return it unchanged. Compressible types always
 * gain `Vary: Accept-Encoding` so a cache can never hand a gzip body to a
 * client that did not ask for one.
 */
export async function compressResponse(
  res: Response,
  opts: CompressOptions,
): Promise<Response> {
  const headers = new Headers(res.headers);
  const status = res.status;
  const statusText = res.statusText;
  /** Rebuild carrying `headers` — every exit path must keep the Vary stamp. */
  const rebuild = (body: ConstructorParameters<typeof Response>[0]): Response =>
    new Response(body, { status, statusText, headers });

  const compressible = isCompressibleType(headers.get('content-type'));
  if (compressible) headers.set('Vary', withVary(headers.get('vary'), 'Accept-Encoding'));

  // Pass-through: never re-wrap an already encoded or ranged body, never
  // touch a bodiless reply, and never compress below the size floor.
  const passThrough = (): Response =>
    headers.get('vary') === res.headers.get('vary') ? res : rebuild(res.body);

  if (!compressible) return passThrough();
  if (headers.get('content-encoding')) return passThrough(); // SRT proxy gzips itself
  if (headers.get('content-range')) return passThrough(); // partial replies keep ranges
  if (status === 204 || status === 304) return passThrough();
  if (!res.body) return passThrough();
  if (!acceptsGzip(opts.acceptEncoding)) return passThrough();

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength < MIN_GZIP_BYTES) {
    return rebuild(opts.method === 'HEAD' ? null : bytes);
  }

  const gz = gzipSync(bytes, { level: 6 });
  headers.set('Content-Encoding', 'gzip');
  headers.set('Content-Length', String(gz.byteLength));
  return rebuild(opts.method === 'HEAD' ? null : gz);
}
