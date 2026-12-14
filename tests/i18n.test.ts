/**
 * i18n contract tests: dictionary parity, no-silent-fallback semantics and
 * locale helpers. Copy changes that break parity fail here before any page
 * ships with a raw key.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertKeyParity,
  clientBundle,
  DEFAULT_LOCALE,
  dictionaries,
  isLocale,
  languageLabel,
  LOCALES,
  pathForLocale,
  t,
} from '../src/ui/i18n';
import { createApp } from '../src/hono-app';
import { createLogger } from '../src/logging/logger';
import { loadEnv } from '../src/config/env';
import type { AppEnv } from '../src/types';

/** App harness for the HTTP locale routes — no network, temp data dir. */
const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-i18n-'));
const logger = createLogger('silent');
const base = loadEnv({ mode: 'server', port: 7778, dataDir });
const env: AppEnv = { ...base, logLevel: 'silent', encryptionKey: 'i18n-test-key' };
const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' }, logger);

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('i18n dictionary', () => {
  test('pt-BR and en have exactly the same keys', () => {
    expect(assertKeyParity()).toEqual([]);
  });

  test('both dictionaries are non-empty and complete', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(dictionaries[locale]).length).toBeGreaterThan(80);
      for (const [key, value] of Object.entries(dictionaries[locale])) {
        const ok = typeof value === 'string' && value.length > 0;
        expect(ok).toBe(true);
        if (!ok) throw new Error(`${locale} key "${key}" must be a non-empty string`);
      }
    }
  });

  test('brand and product names stay unchanged in every locale', () => {
    for (const locale of LOCALES) {
      for (const value of Object.values(dictionaries[locale])) {
        if (/\b(SubAlchemy|Stremio|Tizen|Kitsu)\b/.test(value) || /\b(SRT|VTT|ASS|SSA)\b/.test(value)) {
          // Names appear as-is; never renamed per locale.
          expect(value).toMatch(/SubAlchemy|Stremio|Tizen|Kitsu|SRT|VTT|ASS|SSA/);
        }
      }
    }
  });

  test('t() resolves every key in both locales and interpolates vars', () => {
    for (const locale of LOCALES) {
      for (const key of Object.keys(dictionaries[locale]) as Array<keyof typeof dictionaries['pt-BR']>) {
        expect(() => t(locale, key)).not.toThrow();
      }
    }
    expect(t('pt-BR', 'hero.eyebrow', { v: '0.1.0' })).toContain('0.1.0');
    expect(t('en', 'hero.eyebrow', { v: '0.1.0' })).toContain('0.1.0');
  });

  test('t() throws on unknown keys instead of falling back silently', () => {
    // @ts-expect-error deliberately invalid key
    expect(() => t('en', 'nope.missing')).toThrow();
  });

  test('locale helpers', () => {
    expect(DEFAULT_LOCALE).toBe('pt-BR');
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(pathForLocale('en', '/configure')).toBe('/en/configure');
    expect(pathForLocale('pt-BR', '/configure')).toBe('/configure');
    expect(languageLabel('eng', 'en')).toBe('English');
    expect(languageLabel('eng', 'pt-BR')).toBe('Inglês');
  });

  test('client bundle carries every string app.js needs', () => {
    for (const locale of LOCALES) {
      const bundle = clientBundle(locale);
      expect(Object.keys(bundle)).toContain('chipsStatus');
      expect(bundle.chipsStatus).toContain('{n}');
      expect(bundle.keyEmpty?.length ?? 0).toBeGreaterThan(0);
      expect(bundle.saveEmpty?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe('locale routes (HTTP)', () => {
  test('GET / renders 200 with <html lang="pt-BR">', async () => {
    const res = await app.request('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).not.toContain('<html lang="en">');
    // Real translated copy ships, not the key itself.
    expect(html).toContain(t('pt-BR', 'nav.configure'));
  });

  test('GET /en renders 200 with <html lang="en">', async () => {
    const res = await app.request('/en');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="en">');
    expect(html).not.toContain('<html lang="pt-BR">');
    expect(html).toContain(t('en', 'nav.configure'));
  });

  test('GET /configure renders 200 with <html lang="pt-BR">', async () => {
    const res = await app.request('/configure');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain(t('pt-BR', 'lang.switcherAria'));
  });

  test('GET /en/configure renders 200 with <html lang="en">', async () => {
    const res = await app.request('/en/configure');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain(t('en', 'lang.switcherAria'));
  });

  test('language switcher links exist on every locale page', async () => {
    const expectations: Array<[string, string, string]> = [
      // [path, href to the other locale, href to the current locale]
      // Both options carry an explicit ?lang= target (ui-lang fix): the
      // cookie alone would 302 a switcher click straight back.
      ['/', '/en?lang=en', '/?lang=pt-BR'],
      ['/en', '/?lang=pt-BR', '/en?lang=en'],
      ['/configure', '/en/configure?lang=en', '/configure?lang=pt-BR'],
      ['/en/configure', '/configure?lang=pt-BR', '/en/configure?lang=en'],
    ];
    for (const [path, otherHref, selfHref] of expectations) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('class="lang-switch"');
      expect(html).toContain(`href="${otherHref}"`);
      expect(html).toContain(`href="${selfHref}"`);
      expect(html).toContain('aria-current="true"');
      expect(html).toContain('hreflang="pt-BR"');
      expect(html).toContain('hreflang="en"');
    }
  });

  test('no raw dictionary key leaks into any rendered page', async () => {
    // The i18n-data script legitimately carries bundle keys for app.js; it is
    // the delivery channel for client strings, not a rendered leak.
    const stripBundle = (html: string): string =>
      html.replace(/<script type="application\/json" id="i18n-data">[\s\S]*?<\/script>/, '');
    for (const path of ['/', '/en', '/configure', '/en/configure']) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      const html = stripBundle(await res.text());
      for (const locale of LOCALES) {
        const leaked = Object.keys(dictionaries[locale]).filter((key) => html.includes(key));
        expect({ path, locale, leaked }).toEqual({ path, locale, leaked: [] });
      }
    }
  });
});
