/**
 * Language switcher contract: every option carries an explicit `?lang=`
 * target so the switch can never bounce back to the active locale. The
 * redirect contract (serveEnPage) honors ?lang once and re-sets the cookie;
 * here we prove the switcher emits the URLs that contract needs.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { langSwitcher, renderLanding } from '../src/ui/landing';
import { DEFAULT_LOCALE } from '../src/ui/i18n';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import type { AppEnv } from '../src/types';

/** App harness for the HTTP locale routes — no network, temp data dir. */
const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-ui-lang-'));
const logger = createLogger('silent');
const base = loadEnv({ mode: 'server', port: 7779, dataDir });
const env: AppEnv = { ...base, logLevel: 'silent', encryptionKey: 'ui-lang-test-key' };
const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' }, logger);

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('langSwitcher hrefs', () => {
  test('PT link from the EN configure page carries ?lang=pt-BR (escape hatch)', () => {
    const nav = langSwitcher('en', '/configure');
    expect(nav).toContain('/configure?lang=pt-BR');
    expect(nav).toContain('/en/configure?lang=en');
    // no self-link that merely 302s back to the same locale
    expect(nav).not.toContain('href="/configure"');
  });

  test('PT link from the EN landing page targets the pt-BR root explicitly', () => {
    const nav = langSwitcher('en', '/');
    expect(nav).toContain('/?lang=pt-BR');
    expect(nav).not.toContain('href="/"');
  });

  test('links from the pt-BR landing page carry explicit ?lang= both ways', () => {
    const nav = langSwitcher(DEFAULT_LOCALE, '/');
    expect(nav).toContain('/?lang=pt-BR');
    expect(nav).toContain('/en?lang=en');
    expect(nav).not.toContain('href="/en"');
  });

  test('structure unchanged: a.lang-opt inside nav.lang-switch with hreflang + aria-current', () => {
    const nav = langSwitcher('en', '/configure');
    expect(nav).toContain('nav class="lang-switch"');
    expect(nav.match(/<a class="lang-opt/g)?.length).toBe(2);
    expect(nav).toContain('hreflang="pt-BR"');
    expect(nav).toContain('hreflang="en"');
    expect(nav).toContain('aria-current="true"');
  });
});

describe('rendered pages', () => {
  test('EN landing ships the pt-BR escape href, not the bouncing bare path', () => {
    const html = renderLanding('en');
    expect(html).toContain('href="/?lang=pt-BR"');
    expect(html).toContain('href="/en?lang=en"');
  });

  test('EN configure ships /configure?lang=pt-BR for the PT option', async () => {
    const res = await app.request('/en/configure');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/configure?lang=pt-BR"');
    expect(html).toContain('href="/en/configure?lang=en"');
  });
});

describe('redirect contract (honored-once ?lang=)', () => {
  test('GET /en/configure?lang=pt-BR sets the cookie and 302s to the PT page', async () => {
    const res = await app.request('/en/configure?lang=pt-BR', { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/configure');
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('sa_lang=pt-BR');
  });

  test('a cookie sa_lang=en landing on /configure still 302s to /en/configure — so the PT link must ride the query, not the bare path', async () => {
    const res = await app.request('/configure', {
      redirect: 'manual',
      headers: { cookie: 'sa_lang=en' },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/en/configure');
    // ...and the PT href on that page skips the 302 entirely:
    const enPage = await (await app.request('/en/configure')).text();
    expect(enPage).toContain('href="/configure?lang=pt-BR"');
  });
});
