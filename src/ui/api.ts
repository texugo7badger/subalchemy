/**
 * UI routes: landing, /configure and the install-link endpoint the configure
 * page needs (encrypted stremio:// URL + LAN-only QR). The config store and
 * key probe live in routes/api.ts — this module never touches secrets.
 */

import { Context } from 'hono';
import QRCode from 'qrcode';
import type { AppHono, RouteDeps } from '../app';
import { requestBaseUrl } from '../routes/http';
import { encodeConfig } from '../config/configCodec';
import { renderLanding } from './landing';
import { renderConfigure } from './configure';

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

export function registerUiRoutes(app: AppHono, deps: RouteDeps): void {
  const { env } = deps;

  app.get('/', (c) => c.html(renderLanding()));
  app.get('/configure', (c) => c.html(renderConfigure()));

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
