/**
 * Security regression suite — redaction and cookie-bound config restore.
 *
 * Two invariants are non-negotiable for this addon:
 *   1. no API key, token, cookie or authorization header survives a log line;
 *   2. an encrypted config is only ever returned to the cookie that saved it.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import { REDACTION_RULES, redact, redactError } from '../src/security/redact';
import {
  assertSafeUrl,
  isBlockedAddress,
  isBlockedHostname,
  safeFetch,
  SsrfError,
  type SsrfCode,
} from '../src/security/ssrf';
import { newUid } from '../src/store/userConfigStore';
import type { UserConfig } from '../src/types';

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;
type FetchCall = { url: string; init?: RequestInit };

/** Swap global fetch for the duration of one test, then restore it. */
async function withFetch(handler: FetchHandler, run: (calls: FetchCall[]) => Promise<void>): Promise<void> {
  const original = globalThis.fetch;
  const calls: FetchCall[] = [];
  const mockFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(init ? { url, init } : { url });
    return handler(url, init);
  };
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

describe('redact — log lines', () => {
  test('removes query-string keys, tokens and URL userinfo', () => {
    const out = redact(
      'GET https://api.example.com/v1/download?api_key=sk_live_123&token=abc123&lang=pt from https://user:pass@cdn.example.com/x',
    );
    expect(out).not.toContain('sk_live_123');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('user:pass');
    expect(out).toContain('api_key=[redacted]');
    expect(out).toContain('lang=pt');
    expect(out).toContain('https://[redacted]@cdn.example.com');
  });

  test('removes cookies, authorization headers and bearer tokens', () => {
    const out = redact(
      'Cookie: sa_uid=SUPERSECRETCOOKIE; theme=dark\nAuthorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    );
    expect(out).not.toContain('SUPERSECRETCOOKIE');
    expect(out).not.toContain('eyJhbGciOi');
    expect(out).toContain('Cookie: [redacted]');
    expect(out).toContain('Authorization: [redacted]');
  });

  test('removes JSON secrets but keeps non-secret fields', () => {
    const out = redact('{"apiKey":"sk_json_secret","languages":["pob"],"password":"hunter2"}');
    expect(out).not.toContain('sk_json_secret');
    expect(out).not.toContain('hunter2');
    expect(out).toContain('"languages":["pob"]');
  });

  test('removes free-text key=value and key: value secrets', () => {
    const out = redact('provider failed api_key=sk_kv_999 status=500 secret: "shh-value"');
    expect(out).not.toContain('sk_kv_999');
    expect(out).not.toContain('shh-value');
    expect(out).toContain('status=500');
  });

  test('is idempotent and every declared rule is exercised', () => {
    const once = redact('token=abc&api_key=def Bearer xyz');
    expect(redact(once)).toBe(once);
    expect(REDACTION_RULES.map((rule) => rule.name).sort()).toEqual(
      [
        'authorization-header',
        'bearer-token',
        'cookie-header',
        'json-secret',
        'kv-secret',
        'query-secret',
        'url-userinfo',
      ].sort(),
    );
  });

  test('redactError never throws and caps the text at 240 chars', () => {
    const out = redactError(new Error(`api_key=sk_${'x'.repeat(500)}`));
    expect(out.length).toBeLessThanOrEqual(240);
    expect(out).not.toContain('sk_xxx');
    expect(redactError('token=abc')).not.toContain('abc');
    expect(redactError({ weird: true })).toBe('unknown error');
  });
});

describe('config restore is cookie-bound', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-security-'));
  const env = {
    ...loadEnv({ mode: 'server', port: 7777, dataDir }),
    logLevel: 'silent' as const,
    encryptionKey: 'security-test-key',
  };
  const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' }, createLogger('silent'));

  afterAll(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  const save = (cookie: string | null, body: unknown) =>
    app.request('/api/config/save', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });

  const restore = (cookie?: string) =>
    app.request('/api/config/restore', {
      headers: cookie ? { cookie } : {},
    });

  test('save never echoes the key and restore returns it to the same cookie only', async () => {
    const uidA = newUid();
    const uidB = newUid();
    const secret = 'sk-restore-secret-AAA';

    const saved = await save(`sa_uid=${uidA}`, { languages: ['pob'], subdlApiKey: secret });
    expect(saved.status).toBe(200);
    expect(await saved.text()).not.toContain(secret);

    const mine = (await (await restore(`sa_uid=${uidA}`)).json()) as { config: UserConfig | null };
    expect(mine.config?.subdlApiKey).toBe(secret);

    const other = (await (await restore(`sa_uid=${uidB}`)).json()) as { config: UserConfig | null };
    expect(other.config).toBeNull();

    const anonymous = (await (await restore()).json()) as { config: UserConfig | null };
    expect(anonymous.config).toBeNull();
  });

  test('a first save mints an HttpOnly cookie that can restore the config', async () => {
    const secret = 'sk-minted-cookie-BBB';
    const saved = await save(null, { languages: ['pt-br', 'eng'], wyzieApiKey: secret });
    const setCookie = saved.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('sa_uid=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const uid = /sa_uid=([A-Za-z0-9_-]{43})/.exec(setCookie)?.[1];
    expect(uid).toBeTruthy();

    const restored = (await (await restore(`sa_uid=${uid}`)).json()) as { config: UserConfig | null };
    expect(restored.config?.wyzieApiKey).toBe(secret);
    expect(restored.config?.languages).toEqual(['pt-br', 'eng']);
  });

  test('a malformed uid cookie cannot read any config', async () => {
    const res = await restore('sa_uid=../../etc/passwd');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { config: UserConfig | null };
    expect(body.config).toBeNull();
  });
});

describe('SSRF classifiers and guarded fetch', () => {
  test('rejects malformed, obfuscated and local URLs before any network call', async () => {
    const cases: Array<[string, SsrfCode]> = [
      ['not a url', 'invalid_url'],
      ['http://2130706433/sub.srt', 'blocked_address'],
      ['http://0x7f000001/sub.srt', 'blocked_address'],
      ['http://169.254.169.254/latest/meta-data', 'blocked_address'],
      ['http://localhost/sub.srt', 'blocked_host'],
      ['https://user:pass@1.1.1.1/sub.srt', 'bad_host'],
      ['ftp://1.1.1.1/sub.srt', 'bad_protocol'],
    ];
    for (const [target, code] of cases) {
      const error = (await assertSafeUrl(target).catch((e: unknown) => e)) as SsrfError;
      expect(error).toBeInstanceOf(SsrfError);
      expect(error.code).toBe(code);
    }
  });

  test('address classifier covers IPv4/IPv6 special ranges', () => {
    for (const ip of ['999.1.1.1', 'not-an-ip', '2001:db8::1', '2002:7f00:1::', '::']) {
      expect(isBlockedAddress(ip)).toBe(true);
    }
    expect(isBlockedAddress('1.1.1.1')).toBe(false);
    expect(isBlockedAddress('::ffff:1.1.1.1')).toBe(false);
    expect(isBlockedHostname('')).toBe(true);
    expect(isBlockedHostname('api.example.internal')).toBe(true);
    expect(isBlockedHostname('api.subdl.com')).toBe(false);
  });

  test('safeFetch follows a redirect and buffers the body', async () => {
    await withFetch(
      (url) =>
        url.endsWith('/start')
          ? new Response(null, { status: 302, headers: { location: 'https://1.1.1.1/final' } })
          : new Response('conteudo', { status: 200 }),
      async (calls) => {
        const result = await safeFetch('https://1.1.1.1/start');
        expect(result.status).toBe(200);
        expect(new TextDecoder().decode(result.bytes)).toBe('conteudo');
        expect(calls).toHaveLength(2);
      },
    );
  });

  test('a 303 redirect switches POST to GET and drops the body', async () => {
    await withFetch(
      (url) =>
        url.endsWith('/post')
          ? new Response(null, { status: 303, headers: { location: '/get' } })
          : new Response('ok', { status: 200 }),
      async (calls) => {
        await safeFetch('https://1.1.1.1/post', { method: 'POST', body: '{}' });
        expect(calls[0]!.init?.method).toBe('POST');
        expect(calls[1]!.init?.method).toBe('GET');
        expect(calls[1]!.init?.body).toBeUndefined();
      },
    );
  });

  test('redirect without a location and too many hops are http_error / too_many_redirects', async () => {
    await withFetch(
      () => new Response(null, { status: 302 }),
      async () => {
        const error = (await safeFetch('https://1.1.1.1/x').catch((e) => e)) as SsrfError;
        expect(error.code).toBe('http_error');
      },
    );

    await withFetch(
      () => new Response(null, { status: 307, headers: { location: '/loop' } }),
      async () => {
        const error = (await safeFetch('https://1.1.1.1/loop', { maxRedirects: 1 }).catch((e) => e)) as SsrfError;
        expect(error.code).toBe('too_many_redirects');
      },
    );
  });

  test('maps upstream errors and honors acceptAnyStatus', async () => {
    await withFetch(
      () => new Response('nope', { status: 500 }),
      async () => {
        const error = (await safeFetch('https://1.1.1.1/x').catch((e) => e)) as SsrfError;
        expect(error.code).toBe('http_error');

        const tolerated = await safeFetch('https://1.1.1.1/x', { acceptAnyStatus: true });
        expect(tolerated.status).toBe(500);
      },
    );
  });

  test('rejects a declared oversized body and an empty body resolves to zero bytes', async () => {
    await withFetch(
      (_url, init) =>
        init?.method === 'HEAD'
          ? new Response(null, { status: 204 })
          : new Response('0123456789', { status: 200, headers: { 'content-length': '999' } }),
      async () => {
        const error = (await safeFetch('https://1.1.1.1/big', { maxBytes: 10 }).catch((e) => e)) as SsrfError;
        expect(error.code).toBe('too_large');

        const empty = await safeFetch('https://1.1.1.1/empty', {
          method: 'HEAD',
          acceptAnyStatus: true,
        });
        expect(empty.bytes.length).toBe(0);
      },
    );
  });

  test('timeout and an already-aborted parent signal resolve to timeout', async () => {
    const hang: FetchHandler = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) reject(new Error('aborted'));
        else init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });

    await withFetch(hang, async () => {
      const error = (await safeFetch('https://1.1.1.1/slow', { timeoutMs: 10 }).catch((e) => e)) as SsrfError;
      expect(error.code).toBe('timeout');
    });

    const controller = new AbortController();
    controller.abort(new Error('stop'));
    await withFetch(hang, async () => {
      const error = (await safeFetch('https://1.1.1.1/slow', { signal: controller.signal }).catch((e) => e)) as SsrfError;
      expect(error.code).toBe('timeout');
    });
  });

  test('invalid maxBytes is rejected before fetching', async () => {
    const error = (await safeFetch('https://1.1.1.1/x', { maxBytes: 0 }).catch((e) => e)) as SsrfError;
    expect(error).toBeInstanceOf(SsrfError);
    expect(error.code).toBe('too_large');
  });
});
