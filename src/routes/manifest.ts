/**
 * Manifest routes.
 *
 * GET /manifest.json                  — unconfigured / direct install
 * GET /:config/manifest.json          — configured install (encrypted or legacy)
 *
 * Both resolve the public origin from BASE_URL or trusted proxy headers so
 * logo/background and subtitle URLs point at the address the TV can reach.
 */

import type { Context } from 'hono';
import type { AppHono, RouteDeps } from '../route-hub';
import { decodeConfig } from '../config/configCodec';
import { buildManifest } from '../stremio/manifest';
import { applyCors, preflight, requestBaseUrl } from './http';

function sendManifest(c: Context, deps: RouteDeps, configRaw?: string): Response {
  applyCors(c);
  const config =
    configRaw === undefined
      ? null
      : decodeConfig(configRaw, deps.env.encryptionKey);
  const manifest = buildManifest({
    baseUrl: requestBaseUrl(c, deps.env.baseUrl, deps.env.trustProxy === 1),
    configured: config !== null,
  });
  c.header('Cache-Control', 'public, max-age=60');
  return c.json(manifest);
}

export function registerManifestRoutes(app: AppHono, deps: RouteDeps): void {
  app.get('/manifest.json', (c) => sendManifest(c, deps));
  app.get('/:config/manifest.json', (c) => sendManifest(c, deps, c.req.param('config')));
  app.options('/manifest.json', preflight);
  app.options('/:config/manifest.json', preflight);
}
