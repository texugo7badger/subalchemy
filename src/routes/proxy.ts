/**
 * Tizen/Android-TV-safe SRT proxy.
 *
 * GET/HEAD/OPTIONS /srt/:id.srt
 *  - immutable caching, ETag (identity + gzip variants) with 304;
 *  - gzip when the client accepts it (served from a store-time pre-compression);
 *  - single-range 206 with Content-Range, invalid ranges get 416;
 *  - Chromecast/Tizen friendly headers: nosniff, explicit SRT MIME,
 *    Content-Disposition, CORS `*`.
 *
 * Unknown or expired ids return JSON 404 — never a 500.
 */

import type { Context } from 'hono';
import type { AppHono, RouteDeps } from '../app';
import type { StoredSubtitle, SubtitleStore } from '../store/subtitleStore';
import { CORS_HEADERS, jsonError, preflight } from './http';

const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const CONTENT_TYPE = 'application/x-subrip; charset=utf-8';
const FILE_RE = /^([A-Za-z0-9_-]+)\.srt$/;

export interface ProxyServices {
  store: SubtitleStore;
}

interface ByteRange {
  start: number;
  end: number;
}

function acceptsGzip(header: string | undefined): boolean {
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

function etagMatches(header: string | undefined, etags: string[]): boolean {
  if (!header) return false;
  for (const raw of header.split(',')) {
    const token = raw.trim().replace(/^W\//, '');
    if (token === '*') return true;
    if (etags.includes(token)) return true;
  }
  return false;
}

/** Single range only; anything else is an invalid range (416). */
function parseRange(header: string | undefined, size: number): ByteRange | null | 'invalid' {
  if (!header) return null;
  if (size <= 0) return 'invalid';
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (startRaw === '' && endRaw === '') return 'invalid';

  if (startRaw === '') {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 0 || start >= size) return 'invalid';
  let end = size - 1;
  if (endRaw !== '') {
    const parsed = Number(endRaw);
    if (!Number.isInteger(parsed) || parsed < start) return 'invalid';
    end = Math.min(parsed, size - 1);
  }
  return { start, end };
}

function disposition(entry: StoredSubtitle, id: string): string {
  const language = entry.language.replace(/[^A-Za-z0-9-]/g, '') || 'sub';
  return `attachment; filename="subalchemy-${language}-${id}.srt"`;
}

function responseHeaders(entry: StoredSubtitle, id: string): Record<string, string> {
  return {
    ...CORS_HEADERS,
    'Content-Type': CONTENT_TYPE,
    'Cache-Control': CACHE_CONTROL,
    'Content-Disposition': disposition(entry, id),
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    Vary: 'Accept-Encoding',
  };
}

function serveSrt(c: Context, store: SubtitleStore): Response {
  const file = c.req.param('file') ?? '';
  const match = FILE_RE.exec(file);
  const id = match?.[1];
  if (!id) return jsonError(c, 404, 'not_found', 'Legenda não encontrada ou expirada.');

  const entry = store.get(id);
  if (!entry) return jsonError(c, 404, 'not_found', 'Legenda não encontrada ou expirada.');

  const total = entry.identity.length;
  const isHead = c.req.method.toUpperCase() === 'HEAD';
  const gzip = acceptsGzip(c.req.header('accept-encoding'));
  const headers = responseHeaders(entry, id);

  if (etagMatches(c.req.header('if-none-match'), [entry.etag, entry.etagGzip])) {
    headers.ETag = gzip ? entry.etagGzip : entry.etag;
    headers['Content-Length'] = String(gzip ? entry.gzip.length : total);
    return new Response(null, { status: 304, headers });
  }

  const range = parseRange(c.req.header('range'), total);
  if (range === 'invalid') {
    headers['Content-Range'] = `bytes */${total}`;
    return new Response(null, { status: 416, headers });
  }

  if (range) {
    const length = range.end - range.start + 1;
    headers.ETag = entry.etag;
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${total}`;
    headers['Content-Length'] = String(length);
    const body = isHead ? null : entry.identity.subarray(range.start, range.end + 1);
    return new Response(body, { status: 206, headers });
  }

  if (gzip) {
    headers.ETag = entry.etagGzip;
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = String(entry.gzip.length);
    return new Response(isHead ? null : entry.gzip, { status: 200, headers });
  }

  headers.ETag = entry.etag;
  headers['Content-Length'] = String(total);
  return new Response(isHead ? null : entry.identity, { status: 200, headers });
}

export function registerProxyRoutes(
  app: AppHono,
  _deps: RouteDeps,
  services: ProxyServices,
): void {
  app.on(['GET', 'HEAD'], '/srt/:file', (c) => serveSrt(c, services.store));
  app.options('/srt/:file', preflight);
}
