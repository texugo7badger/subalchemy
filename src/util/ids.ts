/**
 * Deterministic id helpers. Rooted in node:crypto so compiled binaries and
 * bun both resolve the same implementation.
 */

import { createHash, randomUUID } from 'node:crypto';

/** Full hex SHA-256 digest. */
export function sha256(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Short, URL-friendly digest slice (default 12 hex chars). */
export function shortHash(input: string | Uint8Array, length = 12): string {
  const safeLength = Math.min(Math.max(length, 4), 64);
  return sha256(input).slice(0, safeLength);
}

/** RFC 4648 base64url without padding. */
export function base64urlEncode(input: string | Uint8Array): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return buf.toString('base64url');
}

/** Decode base64url (padding optional). Throws on malformed input. */
export function base64urlDecode(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

/** Random request id; UUIDv4 keeps downstream tracing compatible. */
export function newRequestId(): string {
  return randomUUID();
}
