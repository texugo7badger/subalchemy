/**
 * Shared HTTP helpers for the Stremio protocol surface.
 *
 * The addon is public read-only data: CORS is `*` on manifests, subtitle
 * lists and SRT files so browser-based players on the LAN can fetch them.
 */

import type { Context } from 'hono';
import { resolveBaseUrl } from '../stremio/manifest';

/** Absolute public origin for manifest/SRT links. Forwarded headers only count behind a trusted edge. */
export function requestBaseUrl(c: Context, envBaseUrl?: string, trustProxy = false): string {
  return resolveBaseUrl({
    envBaseUrl,
    requestUrl: c.req.url,
    forwardedProto: trustProxy ? c.req.header('x-forwarded-proto') : undefined,
    forwardedHost: trustProxy ? c.req.header('x-forwarded-host') : undefined,
    forwardedPort: trustProxy ? c.req.header('x-forwarded-port') : undefined,
  });
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers':
    'Accept, Accept-Encoding, Content-Type, If-None-Match, If-Modified-Since, Range',
  'Access-Control-Expose-Headers':
    'Accept-Ranges, Content-Disposition, Content-Encoding, Content-Length, Content-Range, ETag',
  'Access-Control-Max-Age': '86400',
};

export function applyCors(c: Context): void {
  for (const [key, value] of Object.entries(CORS_HEADERS)) c.header(key, value);
}

/** 204 preflight response. */
export function preflight(c: Context): Response {
  applyCors(c);
  return c.body(null, 204);
}

export function jsonError(
  c: Context,
  status: 400 | 403 | 404 | 405 | 416 | 500,
  code: string,
  message: string,
): Response {
  applyCors(c);
  return c.json({ error: code, message }, status);
}

export function stripJsonSuffix(value: string): string {
  return value.endsWith('.json') ? value.slice(0, -'.json'.length) : value;
}
