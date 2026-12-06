/**
 * UI routes: landing + /configure in pt-BR, /en + /en/configure in English,
 * and the install-link endpoint the configure page needs (encrypted stremio://
 * URL + LAN-only QR). The config store and key probe live in routes/api.ts —
 * this module never touches secrets.
 *
 * Locale policy: default is pt-BR; English is explicit. ?lang=en|pt-BR is
 * honored once (renders + sets the sa_lang cookie). The sa_lang cookie then
 * redirects the default paths (/ and /configure) to the chosen locale.
 * Accept-Language is never used for auto-redirects.
 */

import { Context } from 'hono';
import QRCode from 'qrcode';
import type { AppHono, RouteDeps } from '../app';
import { requestBaseUrl } from '../routes/http';
import { encodeConfig } from '../config/configCodec';
import { renderLanding } from './landing';
import { renderConfigure } from './configure';
import { isLocale, LANG_COOKIE, type Locale, DEFAULT_LOCALE } from './i18n';

/** Private-network / localhost detection — QR only ever leaves over LAN. */
function isLanOrigin(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    if (host === 'localhost' || host.endsWith('.local')) return true;
    const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!v4) return false;
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  } catch {
    return false;
  }
}

function jsonErrorUi(c: Context, status: 400, message: string): Response {
  return c.json({ error: 'bad_request', message }, status);
}

/** Cookie for the explicit UI choice: 1 year, SameSite=Lax, readable to JS. */
function langCookie(locale: Locale): string {
  return `${LANG_COOKIE}=${locale}; Max-Age=31536000; Path=/; SameSite=Lax`;
}

function withLangCookie(c: Context, locale: Locale): void {
  c.header('Set-Cookie', langCookie(locale));
}

/**
 * Resolve the render locale for a request:
 * 1. ?lang=en|pt-BR — honored once (cookie is set by the caller);
 * 2. sa_lang cookie — persisted explicit choice;
 * 3. pt-BR default. Never Accept-Language.
 */
function resolveLocale(c: Context): { locale: Locale; fromQuery: boolean } {
  const query = c.req.query('lang');
  if (isLocale(query)) return { locale: query, fromQuery: true };
  const cookie = c.req.raw.headers.get('cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === LANG_COOKIE && isLocale(rest.join('='))) {
      return { locale: rest.join('=') as Locale, fromQuery: false };
    }
  }
  return { locale: DEFAULT_LOCALE, fromQuery: false };
}

/** Persistent-locale redirect: only the un-prefixed default paths move. */
function redirectForCookie(c: Context, locale: Locale, page: '/' | '/configure'): Response | null {
  const target = locale === 'en' ? (page === '/' ? '/en' : '/en/configure') : page;
  const here = new URL(c.req.url).pathname;
  if (target === here) return null;
  return c.redirect(target, 302);
}

function render(c: Context, locale: Locale, baseUrl: string, page: '/' | '/configure'): Response {
  const html = page === '/' ? renderLanding(locale, baseUrl) : renderConfigure(locale, baseUrl);
  return c.html(html);
}

export function registerUiRoutes(app: AppHono, deps: RouteDeps): void {
  const { env } = deps;

  const servePage = (page: '/' | '/configure') =>
    async (c: Context): Promise<Response> => {
      const baseUrl = requestBaseUrl(c, env.baseUrl);
      const { locale, fromQuery } = resolveLocale(c);
      if (fromQuery) {
        // ?lang honored once: set the cookie, land on the canonical path.
        withLangCookie(c, locale);
        const target = locale === 'en' ? (page === '/' ? '/en' : '/en/configure') : page;
        const here = new URL(c.req.url).pathname;
        if (target !== here) return c.redirect(target, 302);
        return render(c, locale, baseUrl, page);
      }
      if (locale !== DEFAULT_LOCALE) {
        const moved = redirectForCookie(c, locale, page);
        if (moved) return moved;
      }
      return render(c, locale, baseUrl, page);
    };

  const serveEnPage = (page: '/' | '/configure') =>
    async (c: Context): Promise<Response> => {
      const baseUrl = requestBaseUrl(c, env.baseUrl);
      // /en paths are explicit English; a ?lang=pt-BR opt-out redirects back.
      if (c.req.query('lang') === 'pt-BR') {
        withLangCookie(c, 'pt-BR');
        return c.redirect(page, 302);
      }
      withLangCookie(c, 'en');
      return render(c, 'en', baseUrl, page);
    };

  app.get('/', servePage('/'));
  app.get('/configure', servePage('/configure'));
  app.get('/en', serveEnPage('/'));
  app.get('/en/configure', serveEnPage('/configure'));

  app.post('/api/install-url', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonErrorUi(c, 400, 'corpo JSON inválido');
    }
    const rec = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (!Array.isArray(rec.languages) || rec.languages.length === 0) {
      return jsonErrorUi(c, 400, 'escolha pelo menos um idioma');
    }
    const config = {
      languages: rec.languages.filter((l): l is string => typeof l === 'string'),
      subdlApiKey: typeof rec.subdlApiKey === 'string' ? rec.subdlApiKey : undefined,
      subsourceApiKey: typeof rec.subsourceApiKey === 'string' ? rec.subsourceApiKey : undefined,
      wyzieApiKey: typeof rec.wyzieApiKey === 'string' ? rec.wyzieApiKey : undefined,
      osApiKey: typeof rec.osApiKey === 'string' ? rec.osApiKey : undefined,
      allowLegacy: rec.allowLegacy === true,
    };
    const segment = encodeConfig(config, env.encryptionKey);
    const baseUrl = requestBaseUrl(c, env.baseUrl);
    const manifestUrl = `${baseUrl}/${segment}/manifest.json`;
    const installUrl = `stremio://${new URL(manifestUrl).host}/${segment}/manifest.json`;
    let qrSvg: string | undefined;
    if (isLanOrigin(baseUrl)) {
      try {
        qrSvg = await QRCode.toString(manifestUrl, {
          type: 'svg',
          margin: 1,
          errorCorrectionLevel: 'L',
          color: { dark: '#0B0E1E', light: '#FFFFFF' },
        });
      } catch {
        qrSvg = undefined; // QR is decorative for this flow; URL + deep link remain.
      }
    }
    return c.json({ url: manifestUrl, installUrl, qrSvg });
  });
}
