/**
 * Security contract tests: redaction regex, token buckets, SSRF classifiers
 * and encrypted config persistence. These are deliberately offline — no
 * provider network calls.
 */

import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redact } from '../src/security/redact';
import { TokenBucketLimiter, classifyRateLimit } from '../src/security/rateLimit';
import { isBlockedAddress, isBlockedHostname } from '../src/security/ssrf';
import { UserConfigStore, isValidUid, newUid } from '../src/store/userConfigStore';
import { convertToSrt } from '../src/converters';

describe('redact', () => {
  it('scrubs URL query secrets and keeps the parameter name', () => {
    const out = redact('GET https://api.example.com/v1?api_key=sk_live_123&lang=pt');
    expect(out).not.toContain('sk_live_123');
    expect(out).toContain('api_key=[redacted]');
    expect(out).toContain('lang=pt');
  });

  it('scrubs cookies, authorization and bearer tokens', () => {
    const out = redact(
      'Cookie: sa_uid=abc123; token=xyz\nAuthorization: Bearer eyJhbGciOi.payload.sig',
    );
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('eyJhbGciOi');
    expect(out).toContain('[redacted]');
  });

  it('scrubs JSON bodies and key=value pairs', () => {
    const out = redact('{"apiKey":"sk_json_secret","languages":["pob"]} token=abc123');
    expect(out).not.toContain('sk_json_secret');
    expect(out).not.toContain('abc123');
    expect(out).toContain('languages');
  });

  it('scrubs URL userinfo', () => {
    const out = redact('fetch https://user:pass@example.com/sub.srt failed');
    expect(out).not.toContain('user:pass');
    expect(out).toContain('https://[redacted]@example.com');
  });

  it('is idempotent', () => {
    const once = redact('api_key=abc123&token=def');
    expect(redact(once)).toBe(once);
  });
});

describe('rate limit', () => {
  it('allows the budget then returns Retry-After', () => {
    let now = 1_000;
    const limiter = new TokenBucketLimiter({
      now: () => now,
      limits: { subtitles: 2, static: 300, 'test-key': 30, config: 30 },
    });
    expect(limiter.consume('subtitles', '1.2.3.4').ok).toBe(true);
    expect(limiter.consume('subtitles', '1.2.3.4').ok).toBe(true);
    const denied = limiter.consume('subtitles', '1.2.3.4');
    expect(denied.ok).toBe(false);
    expect(denied.retryAfterSec).toBeGreaterThan(0);
    now += 60_000;
    expect(limiter.consume('subtitles', '1.2.3.4').ok).toBe(true);
  });

  it('isolates buckets by IP and class', () => {
    const limiter = new TokenBucketLimiter({ limits: { subtitles: 1, static: 1, 'test-key': 1, config: 1 } });
    expect(limiter.consume('subtitles', 'a').ok).toBe(true);
    expect(limiter.consume('subtitles', 'a').ok).toBe(false);
    expect(limiter.consume('subtitles', 'b').ok).toBe(true);
    expect(limiter.consume('static', 'a').ok).toBe(true);
  });

  it('classifies paths', () => {
    expect(classifyRateLimit('/api/test-key')).toBe('test-key');
    expect(classifyRateLimit('/api/config/save')).toBe('config');
    expect(classifyRateLimit('/subtitles/movie/tt1')).toBe('subtitles');
    expect(classifyRateLimit('/srt/abc.srt')).toBe('subtitles');
    expect(classifyRateLimit('/manifest.json')).toBe('static');
  });
});

describe('ssrf classifiers', () => {
  it('blocks loopback, private, link-local, metadata and multicast', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.4',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '224.0.0.1',
      '0.0.0.0',
      '::1',
      'fc00::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '64:ff9b::7f00:1',
    ]) {
      expect(isBlockedAddress(ip)).toBe(true);
    }
  });

  it('allows public literals', () => {
    expect(isBlockedAddress('1.1.1.1')).toBe(false);
    expect(isBlockedAddress('2606:4700:4700::1111')).toBe(false);
  });

  it('blocks localhost and metadata hostnames', () => {
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('foo.localhost')).toBe(true);
    expect(isBlockedHostname('metadata.google.internal')).toBe(true);
    expect(isBlockedHostname('api.subdl.com')).toBe(false);
  });
});

describe('user config store', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('stores encrypted config atomically and restores it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subalchemy-sec-'));
    dirs.push(dir);
    const store = new UserConfigStore({ dataDir: dir, encryptionKey: 'test-encryption-key' });
    const uid = newUid();
    expect(isValidUid(uid)).toBe(true);

    const saved = store.save(uid, {
      languages: ['pob', 'eng'],
      subdlApiKey: 'sk_subdl_super_secret',
    });
    expect(saved?.languages).toEqual(['pob', 'eng']);

    // Memory read is immediate; disk write is debounced.
    expect(store.get(uid)?.subdlApiKey).toBe('sk_subdl_super_secret');
    store.flush();

    const path = store.pathFor(uid);
    const raw = readFileSync(path, 'utf8');
    expect(raw).not.toContain('sk_subdl_super_secret');
    expect(raw).toContain('AES-256-GCM');
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }

    // A fresh instance (same master key) decrypts the same config.
    const reloaded = new UserConfigStore({ dataDir: dir, encryptionKey: 'test-encryption-key' });
    expect(reloaded.get(uid)?.subdlApiKey).toBe('sk_subdl_super_secret');
  });

  it('generates a 0600 master key when ENCRYPTION_KEY is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subalchemy-key-'));
    dirs.push(dir);
    const store = new UserConfigStore({ dataDir: dir });
    expect(store.keySource).toBe('file');
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, '.master-key')).mode & 0o777).toBe(0o600);
    }
  });

  it('rejects an invalid uid instead of traversing the filesystem', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subalchemy-uid-'));
    dirs.push(dir);
    const store = new UserConfigStore({ dataDir: dir, encryptionKey: 'k' });
    expect(store.save('../../etc/passwd', { languages: ['pob'] })).toBeNull();
    expect(store.get('../../etc/passwd')).toBeNull();
  });

  it('signs the uid cookie and rejects tampering (no fixation)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subalchemy-sign-'));
    dirs.push(dir);
    const store = new UserConfigStore({ dataDir: dir, encryptionKey: 'signing-key' });
    const uid = newUid();
    const token = store.signUid(uid);
    expect(store.verifyUidToken(token)).toBe(uid);
    expect(store.verifyUidToken(`${token}x`)).toBeNull();
    expect(store.verifyUidToken(token.replace(uid, newUid()))).toBeNull();
    expect(store.verifyUidToken('attacker-chosen')).toBeNull();
  });
});

describe('subtitle download SSRF guard', () => {
  it('blocks a loopback download even when the origin would serve a valid SRT', async () => {
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () =>
        new Response('1\n00:00:01,000 --> 00:00:02,000\nHello\n', {
          headers: { 'Content-Type': 'text/plain' },
        }),
    });
    try {
      const result = await convertToSrt({
        provider: 'test',
        id: 'loopback',
        language: 'eng',
        url: `http://127.0.0.1:${server.port}/sub.srt`,
      });
      // Raw fetch would have returned a converted SRT; the guard must refuse.
      expect(result).toBeNull();
    } finally {
      server.stop(true);
    }
  });
});
