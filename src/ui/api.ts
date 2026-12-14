/**
 * UI routes: landing + /configure in pt-BR, /en + /en/configure in English,
 * and the install-link endpoint the configure page needs (local-aware manifest
 * URLs + QR). The config store and key probe live in routes/api.ts — this
 * module never touches secrets.
 *
 * Install policy: Stremio upgrades `stremio://` to HTTPS, so a plain-HTTP
 * desktop server must never emit a deep link. HTTP origins return copyable
 * manifest URLs (desktop + LAN) and a QR; only a real HTTPS public origin
 * produces a `stremio://` link.
 *
 * Locale policy: default is pt-BR; English is explicit. ?lang=en|pt-BR is
 * honored once (renders + sets the sa_lang cookie). The sa_lang cookie then
 * redirects the default paths (/ and /configure) to the chosen locale.
 * Accept-Language is never used for auto-redirects.
 */

import { Context } from 'hono';
import QRCode from 'qrcode';
import type { AppHono, RouteDeps } from '../route-hub';
import { requestBaseUrl } from '../routes/http';
import { isHttpsRequest } from '../security/headers';
import { SECURITY_TXT } from '../security/inbound';
import { encodeConfig } from '../config/configCodec';
import { normalizeUserConfig, resolveAllowLegacy } from '../config/userConfig';
import { lanUrls } from '../runtime/lan';
import { renderLanding } from './landing';
import { renderConfigure } from './configure';
import { isLocale, LANG_COOKIE, type Locale, DEFAULT_LOCALE } from './i18n';
import { setUiLocale } from '../runtime/uiLang';

/** Loopback hostnames: a TV can never reach them, and HTTPS there is invalid. */
function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  return host === 'localhost' || host === '::1' || /^127\./.test(host) || host.endsWith('.localhost');
}

/** True when the server is bound only to loopback (no LAN surface exists). */
function isLocalOnlyHost(host: string): boolean {
  const trimmed = host.trim().toLowerCase();
  if (trimmed === '') return false;
  return isLoopbackHost(trimmed.replace(/^\[/, '').replace(/\]$/, ''));
}

function asUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Base URL for links; `https://localhost` is downgraded (Stremio would reject it). */
function httpSafeBaseUrl(raw: string): string {
  const parsed = asUrl(raw);
  if (!parsed) return 'http://127.0.0.1:7777';
  if (parsed.protocol === 'https:' && isLoopbackHost(parsed.hostname)) {
    return `http://${parsed.host}`;
  }
  return `${parsed.protocol}//${parsed.host}`;
}

/** Port from the resolved base URL first, then the runtime env fallback. */
function resolveInstallPort(baseUrl: string, fallback: number): number {
  const parsed = asUrl(baseUrl);
  if (parsed?.port) {
    const port = Number(parsed.port);
    if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
  }
  return fallback;
}

function manifestUrlFor(origin: string, segment: string): string {
  return `${origin.replace(/\/+$/, '')}/${segment}/manifest.json`;
}

function jsonErrorUi(c: Context, status: 400, message: string): Response {
  return c.json({ error: 'bad_request', message }, status);
}

/** Cookie for the explicit UI choice: 1 year, HttpOnly, SameSite=Lax, Secure on TLS. */
function langCookie(locale: Locale, secure: boolean): string {
  const attrs = [`${LANG_COOKIE}=${locale}`, 'Max-Age=31536000', 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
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

function render(
  c: Context,
  locale: Locale,
  baseUrl: string,
  page: '/' | '/configure',
  allowLegacyDefault: boolean,
): Response {
  const html =
    page === '/'
      ? renderLanding(locale, baseUrl)
      : renderConfigure(locale, baseUrl, allowLegacyDefault);
  return c.html(html);
}

export function registerUiRoutes(app: AppHono, deps: RouteDeps): void {
  const { env } = deps;
  // One resolved default mirrors ProviderPool: keyless desktop installs start
  // the advanced legacy toggle ON; explicit saved configs override on restore.
  const allowLegacyDefault = resolveAllowLegacy(null, {
    mode: env.mode,
    hasApiKey: Boolean(env.osApiKey),
    envAllowLegacy: env.osAllowLegacy === 1,
  });

  /**
   * Mirror an explicit choice into the process-readable store so the tray can
   * speak the same language. Best effort: a failed write must not break the
   * page render or the cookie.
   */
  const rememberLocale = (locale: Locale): void => {
    try {
      setUiLocale(env.dataDir, locale);
    } catch {
      // The tray falls back to pt-BR; the browser still has its cookie.
    }
  };

  const trustProxy = env.trustProxy === 1;
  const isSecure = (c: Context): boolean =>
    isHttpsRequest(c.req.url, trustProxy ? c.req.header('x-forwarded-proto') : undefined);
  const withLangCookie = (c: Context, locale: Locale): void => {
    c.header('Set-Cookie', langCookie(locale, isSecure(c)));
  };

  const servePage = (page: '/' | '/configure') =>
    async (c: Context): Promise<Response> => {
      const baseUrl = requestBaseUrl(c, env.baseUrl, trustProxy);
      const { locale, fromQuery } = resolveLocale(c);
      if (fromQuery) {
        // ?lang honored once: set the cookie, land on the canonical path.
        withLangCookie(c, locale);
        rememberLocale(locale);
        const target = locale === 'en' ? (page === '/' ? '/en' : '/en/configure') : page;
        const here = new URL(c.req.url).pathname;
        if (target !== here) return c.redirect(target, 302);
        return render(c, locale, baseUrl, page, allowLegacyDefault);
      }
      if (locale !== DEFAULT_LOCALE) {
        const moved = redirectForCookie(c, locale, page);
        if (moved) return moved;
      }
      return render(c, locale, baseUrl, page, allowLegacyDefault);
    };

  const serveEnPage = (page: '/' | '/configure') =>
    async (c: Context): Promise<Response> => {
      const baseUrl = requestBaseUrl(c, env.baseUrl, trustProxy);
      // /en paths are explicit English; a ?lang=pt-BR opt-out redirects back.
      if (c.req.query('lang') === 'pt-BR') {
        withLangCookie(c, 'pt-BR');
        rememberLocale('pt-BR');
        return c.redirect(page, 302);
      }
      withLangCookie(c, 'en');
      rememberLocale('en');
      return render(c, 'en', baseUrl, page, allowLegacyDefault);
    };

  app.get('/', servePage('/'));
  app.get('/configure', servePage('/configure'));
  app.get('/en', serveEnPage('/'));
  app.get('/en/configure', serveEnPage('/configure'));

  // RFC 9116 mirror; the apex copy is the canonical one. Served as a route so
  // it works in compiled binaries and serverless functions alike.
  app.get('/.well-known/security.txt', (c) =>
    c.text(SECURITY_TXT, 200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    }),
  );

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
    const config = normalizeUserConfig(
      {
        languages: rec.languages.filter((l): l is string => typeof l === 'string'),
        subdlApiKey: typeof rec.subdlApiKey === 'string' ? rec.subdlApiKey : undefined,
        subsourceApiKey: typeof rec.subsourceApiKey === 'string' ? rec.subsourceApiKey : undefined,
        wyzieApiKey: typeof rec.wyzieApiKey === 'string' ? rec.wyzieApiKey : undefined,
        osApiKey: typeof rec.osApiKey === 'string' ? rec.osApiKey : undefined,
        // Tri-state: omit the field when the page did not express an opinion,
        // so the resolver (not a stray `false`) decides the keyless default.
        allowLegacy: typeof rec.allowLegacy === 'boolean' ? rec.allowLegacy : undefined,
      },
      {
        mode: env.mode,
        hasApiKey: typeof rec.osApiKey === 'string' && rec.osApiKey.length > 0
          ? true
          : Boolean(env.osApiKey),
        envAllowLegacy: env.osAllowLegacy === 1,
      },
    );
    const segment = encodeConfig(config, env.encryptionKey);
    const baseUrl = requestBaseUrl(c, env.baseUrl, trustProxy);
    const base = asUrl(baseUrl);
    const port = resolveInstallPort(baseUrl, env.port);

    const url = manifestUrlFor(httpSafeBaseUrl(baseUrl), segment);
    const desktopUrl = manifestUrlFor(`http://127.0.0.1:${port}`, segment);

    // The manifest is only reachable over the LAN when the server is not bound
    // to loopback. lanUrls() already strips link-local and ranks private ranges.
    const candidates = isLocalOnlyHost(env.host)
      ? []
      : lanUrls(port).map((origin) => manifestUrlFor(origin, segment));
    const lanManifestUrls = [...new Set(candidates)];
    const lanUrl = lanManifestUrls[0] ?? null;

    // A TV cannot resolve the PC's loopback: prefer the LAN URL for the QR.
    const qrUrl = lanUrl ?? desktopUrl;

    // Stremio upgrades stremio:// to HTTPS, so only a real public HTTPS origin
    // may produce a deep link. Plain HTTP (desktop/LAN) stays copy-first.
    const publicHttps =
      base?.protocol === 'https:' && !isLoopbackHost(base.hostname);
    const installUrl = publicHttps
      ? `stremio://${base?.host ?? ''}/${segment}/manifest.json`
      : null;
    const mode = installUrl ? 'https-deeplink' : 'http-copy';
    const reason = installUrl ? 'public-https' : lanUrl ? 'local-http' : 'local-only';

    let qrSvg: string | undefined;
    try {
      qrSvg = await QRCode.toString(qrUrl, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'L',
        color: { dark: '#0B0E1E', light: '#FFFFFF' },
      });
    } catch {
      qrSvg = undefined; // QR is decorative: the copyable URLs remain.
    }

    return c.json({
      url,
      desktopUrl,
      lanUrl,
      lanUrls: lanManifestUrls,
      qrUrl,
      ...(qrSvg !== undefined ? { qrSvg } : {}),
      installUrl,
      mode,
      reason,
    });
  });
}
