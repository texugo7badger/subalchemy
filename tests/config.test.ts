/**
 * Config codec regression suite.
 *
 * The addon config travels in a URL path segment. It must round-trip under
 * AES-256-GCM, accept every legacy encoding the reference ever emitted
 * (standard base64, base64url, URL-encoded JSON), and resolve malformed or
 * tampered input to null — never throw, never 500.
 */

import { describe, expect, test } from 'bun:test';
import {
  configFingerprint,
  decodeConfig,
  decodeConfigDetailed,
  encodeConfig,
  sanitizeConfig,
} from '../src/config/configCodec';
import type { UserConfig } from '../src/types';

const KEY = 'unit-test-encryption-key';
const config: UserConfig = {
  languages: ['pob', 'eng', 'spa'],
  subdlApiKey: 'sk-subdl-secret',
  wyzieApiKey: 'sk-wyzie-secret',
};

const json = (value: unknown): string => JSON.stringify(value);

describe('v1 AES-256-GCM', () => {
  test('round-trips the sanitized config and hides the plaintext', () => {
    const encoded = encodeConfig(config, KEY);
    expect(encoded.startsWith('v1.')).toBe(true);
    expect(encoded).not.toContain('sk-subdl-secret');
    expect(encoded.split('.')).toHaveLength(3);

    const decoded = decodeConfig(encoded, KEY);
    expect(decoded).toEqual(config);
  });

  test('the same config encrypts differently every time (random IV)', () => {
    expect(encodeConfig(config, KEY)).not.toBe(encodeConfig(config, KEY));
  });

  test('wrong key, missing key and tampered payload all resolve to null', () => {
    const encoded = encodeConfig(config, KEY);
    const parts = encoded.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${(parts[2] ?? '').slice(0, -2)}AA`;

    expect(decodeConfig(encoded, 'other-key')).toBeNull();
    expect(decodeConfig(encoded)).toBeNull();
    expect(decodeConfig(tampered, KEY)).toBeNull();
  });

  test('detail reports the encrypted source', () => {
    const detail = decodeConfigDetailed(encodeConfig(config, KEY), KEY);
    expect(detail.source).toBe('v1');
    expect(detail.encrypted).toBe(true);
    expect(detail.config?.languages).toEqual(['pob', 'eng', 'spa']);
  });
});

describe('legacy wire formats', () => {
  test('standard base64 JSON decodes', () => {
    const raw = Buffer.from(json(config), 'utf8').toString('base64');
    expect(decodeConfig(raw)).toEqual(config);
  });

  test('base64url JSON decodes', () => {
    const raw = Buffer.from(json(config), 'utf8').toString('base64url');
    expect(raw).not.toContain('=');
    expect(decodeConfig(raw)).toEqual(config);
  });

  test('URL-encoded JSON decodes', () => {
    const raw = encodeURIComponent(json(config));
    const detail = decodeConfigDetailed(raw);
    expect(detail.source).toBe('json');
    expect(detail.encrypted).toBe(false);
    expect(detail.config).toEqual(config);
  });

  test('direct JSON and URL-encoded base64 both decode', () => {
    expect(decodeConfig(json(config))).toEqual(config);
    const b64 = Buffer.from(json(config), 'utf8').toString('base64url');
    expect(decodeConfig(encodeURIComponent(b64))).toEqual(config);
  });
});

describe('malformed input never throws', () => {
  const bad: Array<string | null | undefined> = [
    '',
    '   ',
    'not base64 at all !!!',
    'v1',
    'v1.only-two-parts',
    'v1.aaaa.bbbb',
    '%%%',
    '{"languages": "pob"',
    'x'.repeat(20_000),
    '#'.repeat(64),
    '////',
  ];

  for (const raw of bad) {
    test(`returns null for ${JSON.stringify(raw?.slice(0, 24))}`, () => {
      expect(() => decodeConfig(raw)).not.toThrow();
      expect(() => decodeConfig(raw, KEY)).not.toThrow();
      expect(decodeConfig(raw, KEY)).toBeNull();
    });
  }

  test('empty detail source is "empty"; garbage is "invalid"', () => {
    expect(decodeConfigDetailed('').source).toBe('empty');
    expect(decodeConfigDetailed('!!!').source).toBe('invalid');
  });
});

describe('sanitizeConfig', () => {
  test('coerces languages, drops unknown fields and caps the list', () => {
    const out = sanitizeConfig({
      languages: 'pob, ENG, pt-br, en, en, ' + Array.from({ length: 40 }, (_, i) => `l${i}`).join(','),
      nonsense: 'drop me',
      subdlApiKey: '  sk-trimmed  ',
    });
    expect(out).not.toBeNull();
    expect(out!.languages[0]).toBe('pob');
    expect(out!.languages[1]).toBe('eng');
    expect(out!.languages.length).toBeLessThanOrEqual(24);
    expect(out!.subdlApiKey).toBe('sk-trimmed');
    expect(Object.prototype.hasOwnProperty.call(out, 'nonsense')).toBe(false);
  });

  test('defaults languages and rejects non-objects and control-char keys', () => {
    expect(sanitizeConfig({})!.languages).toEqual(['en', 'pt-br']);
    expect(sanitizeConfig(null)).toBeNull();
    expect(sanitizeConfig('pob')).toBeNull();
    expect(sanitizeConfig({ osApiKey: 'bad\u0000key' })!.osApiKey).toBeUndefined();
  });
});

describe('configFingerprint', () => {
  test('is stable, credential-sensitive and never exposes the key', () => {
    const a = configFingerprint(config);
    const b = configFingerprint({ ...config });
    const c = configFingerprint({ ...config, subdlApiKey: 'different' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toContain('sk-subdl-secret');
    expect(configFingerprint(null)).toBe(configFingerprint(null));
  });
});
