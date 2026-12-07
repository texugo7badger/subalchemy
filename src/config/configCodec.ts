/**
 * Addon configuration codec.
 *
 * Wire format:
 *   - no ENCRYPTION_KEY: `base64url(JSON)` (legacy compatibility);
 *   - with ENCRYPTION_KEY: `v1.<base64url(iv|12B)>.<base64url(ciphertext|tag)>`,
 *     AES-256-GCM, key = sha256(key) (32 bytes), 12-byte random IV,
 *     16-byte auth tag appended to the ciphertext.
 *
 * Decoding accepts v1.*, legacy base64/base64url JSON, and URL-encoded JSON.
 * It NEVER throws: any malformed, truncated or tampered input resolves to
 * `null`, so a hostile path segment can only mean "unconfigured", never 500.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { UserConfig } from '../types';
import { sha256 } from '../util/ids';

const PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_RAW_LENGTH = 16_384;
const MAX_JSON_LENGTH = 8_192;
const MAX_LANGUAGES = 24;
const MAX_KEY_LENGTH = 2_048;
const DEFAULT_LANGUAGES = ['en', 'pt-br'];

export type ConfigSource = 'empty' | 'v1' | 'json' | 'base64' | 'invalid';

export interface ConfigDecodeResult {
  config: UserConfig | null;
  encrypted: boolean;
  source: ConfigSource;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeDecodeUri(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function toLanguageList(value: unknown): string[] {
  const tokens: string[] = [];
  if (typeof value === 'string') {
    tokens.push(...value.split(/[,;|\s]+/));
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string') tokens.push(item);
    }
  }
  const out: string[] = [];
  for (const token of tokens) {
    const cleaned = token.trim().toLowerCase().slice(0, 40);
    if (!cleaned) continue;
    if (out.includes(cleaned)) continue;
    out.push(cleaned);
    if (out.length >= MAX_LANGUAGES) break;
  }
  return out;
}

function toSecret(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_KEY_LENGTH) return undefined;
  // API keys never contain control characters; reject hostile payloads.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

/** Shape one decoded object into UserConfig; unknown keys are dropped. */
export function sanitizeConfig(input: unknown): UserConfig | null {
  if (!isRecord(input)) return null;
  const languages = toLanguageList(input.languages);
  const config: UserConfig = {
    languages: languages.length > 0 ? languages : [...DEFAULT_LANGUAGES],
  };
  const osApiKey = toSecret(input.osApiKey);
  const subdlApiKey = toSecret(input.subdlApiKey);
  const subsourceApiKey = toSecret(input.subsourceApiKey);
  const wyzieApiKey = toSecret(input.wyzieApiKey);
  if (osApiKey !== undefined) config.osApiKey = osApiKey;
  if (subdlApiKey !== undefined) config.subdlApiKey = subdlApiKey;
  if (subsourceApiKey !== undefined) config.subsourceApiKey = subsourceApiKey;
  if (wyzieApiKey !== undefined) config.wyzieApiKey = wyzieApiKey;
  if (typeof input.allowLegacy === 'boolean') config.allowLegacy = input.allowLegacy;
  return config;
}

function parseConfigJson(text: string): UserConfig | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || trimmed.length > MAX_JSON_LENGTH) return null;
  try {
    return sanitizeConfig(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

/** Derive the 32-byte AES key from the configured secret. */
function encryptionKeyBytes(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

/**
 * Encode a config segment. The object is sanitized first so callers cannot
 * accidentally persist unknown fields.
 */
export function encodeConfig(config: UserConfig, encryptionKey?: string): string {
  const safe = sanitizeConfig(config) ?? { languages: [...DEFAULT_LANGUAGES] };
  const json = JSON.stringify(safe);
  if (!encryptionKey) return Buffer.from(json, 'utf8').toString('base64url');

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', encryptionKeyBytes(encryptionKey), iv);
  const ciphertext = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    iv.toString('base64url'),
    Buffer.concat([ciphertext, tag]).toString('base64url'),
  ].join('.');
}

function decryptConfig(payload: string, encryptionKey: string): UserConfig | null {
  const parts = payload.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const ivPart = parts[1];
  const dataPart = parts[2];
  if (!ivPart || !dataPart) return null;

  const iv = Buffer.from(ivPart, 'base64url');
  const data = Buffer.from(dataPart, 'base64url');
  if (iv.length !== IV_BYTES || data.length <= TAG_BYTES) return null;

  const ciphertext = data.subarray(0, data.length - TAG_BYTES);
  const tag = data.subarray(data.length - TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', encryptionKeyBytes(encryptionKey), iv);
  decipher.setAuthTag(tag);
  const json = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return parseConfigJson(json);
}

function tryBase64(text: string): UserConfig | null {
  if (text.length < 2 || text.length > MAX_RAW_LENGTH) return null;
  if (!/^[A-Za-z0-9_+/=.-]+$/.test(text)) return null;
  const candidates = new Set<string>([text, safeDecodeUri(text)]);
  for (const candidate of candidates) {
    try {
      const decoded = Buffer.from(candidate, 'base64url').toString('utf8');
      const direct = parseConfigJson(decoded);
      if (direct) return direct;
      const urlDecoded = parseConfigJson(safeDecodeUri(decoded));
      if (urlDecoded) return urlDecoded;
    } catch {
      // Try the next representation.
    }
  }
  return null;
}

/**
 * Decode a segment with full diagnostics. Accepts every legacy shape and
 * resolves `{config:null}` instead of throwing on bad input.
 */
export function decodeConfigDetailed(
  raw: string | undefined | null,
  encryptionKey?: string,
): ConfigDecodeResult {
  const invalid: ConfigDecodeResult = { config: null, encrypted: false, source: 'invalid' };
  try {
    const text = (raw ?? '').trim();
    if (!text) return { config: null, encrypted: false, source: 'empty' };
    if (text.length > MAX_RAW_LENGTH) return invalid;

    if (text.startsWith(`${PREFIX}.`)) {
      if (!encryptionKey) return invalid;
      const config = decryptConfig(text, encryptionKey);
      return config
        ? { config, encrypted: true, source: 'v1' }
        : invalid;
    }

    const direct = parseConfigJson(text);
    if (direct) return { config: direct, encrypted: false, source: 'json' };

    const urlDecoded = safeDecodeUri(text);
    if (urlDecoded !== text) {
      const fromUrl = parseConfigJson(urlDecoded);
      if (fromUrl) return { config: fromUrl, encrypted: false, source: 'json' };
    }

    const config = tryBase64(text);
    return config
      ? { config, encrypted: false, source: 'base64' }
      : invalid;
  } catch {
    return invalid;
  }
}

/** Decode a config segment, or null when absent/invalid. Never throws. */
export function decodeConfig(
  raw: string | undefined | null,
  encryptionKey?: string,
): UserConfig | null {
  return decodeConfigDetailed(raw, encryptionKey).config;
}

/**
 * Stable fingerprint of the credential-bearing fields (never the raw keys).
 * Used to key per-config provider managers without leaking secrets.
 */
export function configFingerprint(config: UserConfig | null): string {
  const fields = [
    config?.osApiKey ?? '',
    config?.subdlApiKey ?? '',
    config?.subsourceApiKey ?? '',
    config?.wyzieApiKey ?? '',
    config?.allowLegacy === true ? '1' : config?.allowLegacy === false ? '0' : '2',
  ];
  return sha256(fields.join('\u0000')).slice(0, 24);
}
