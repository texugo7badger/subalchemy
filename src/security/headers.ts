/**
 * Security headers for the UI and the JSON/API surface.
 *
 * CSP is applied only to HTML documents: a JSON response does not need it,
 * and the addon's SRT endpoints must stay consumable by TV players.
 * HSTS is emitted only when the request is already https (directly or via a
 * trusted proxy) so local LAN HTTP keeps working.
 */

import type { Context } from 'hono';

/** Strict CSP for the configuration UI. No inline scripts, no remote origins. */
export const UI_CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const BASE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const HSTS = 'max-age=31536000; includeSubDomains';

export interface HeaderOptions {
  readonly https?: boolean;
  readonly html?: boolean;
}

/** Build the header set for one response. */
export function securityHeaders(options: HeaderOptions = {}): Record<string, string> {
  const headers: Record<string, string> = { ...BASE_HEADERS };
  if (options.https) headers['Strict-Transport-Security'] = HSTS;
  if (options.html) headers['Content-Security-Policy'] = UI_CSP;
  return headers;
}

/** Apply base headers to a Hono context before the response is produced. */
export function applySecurityHeaders(c: Context, options: HeaderOptions = {}): void {
  for (const [key, value] of Object.entries(securityHeaders(options))) c.header(key, value);
}

/** True when the request reached us over TLS (directly or via proxy). */
export function isHttpsRequest(url: string, forwardedProto?: string): boolean {
  if (forwardedProto?.split(',')[0]?.trim().toLowerCase() === 'https') return true;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}
