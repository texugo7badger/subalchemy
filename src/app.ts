/**
 * Route registration hub.
 *
 * Order matters: Stremio protocol routes, the config/API surface, the UI
 * (landing + /configure + install link), then the static passthrough as the
 * last GET net. CSP is applied by server middleware to HTML responses.
 */

import type { Hono } from 'hono';
import { normalize, join } from 'node:path';
import { MIME_TYPES } from './config/constants';
import { GENERATED_ASSETS } from './generated/assets';
import { createApiServices, registerApiRoutes, type ApiServices } from './routes/api';
import { registerStremioRoutes } from './routes/index';
import { registerUiRoutes } from './ui/api';
import type { Logger } from './logging/logger';
import type { AppEnv, AppMeta } from './types';

export type AppHono = Hono<{ Variables: { requestId: string } }>;

export interface RouteDeps {
  env: AppEnv;
  meta: AppMeta;
  logger: Logger;
}

/** public/ lives beside src/ in dev; absent in a compiled binary (embedded map wins). */
const PUBLIC_DIR = normalize(join(import.meta.dir, '..', 'public'));

function mimeFor(pathname: string): string {
  const dot = pathname.lastIndexOf('.');
  if (dot < 0) return 'application/octet-stream';
  return MIME_TYPES[pathname.slice(dot).toLowerCase()] ?? 'application/octet-stream';
}

function isHtml(pathname: string): boolean {
  return pathname.endsWith('.html') || pathname.endsWith('/');
}

function headersFor(pathname: string): Record<string, string> {
  return {
    'Content-Type': mimeFor(pathname),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': isHtml(pathname) ? 'no-cache' : 'public, max-age=3600',
  };
}

/**
 * Serve one asset: embedded map first (compiled binary), disk second (dev).
 * Returns null when the path escapes public/ or does not exist on disk.
 */
export async function serveAsset(pathname: string): Promise<Response | null> {
  const embedded = GENERATED_ASSETS[pathname];
  if (embedded) {
    const bytes = Buffer.from(embedded.base64, 'base64');
    return new Response(bytes, { headers: headersFor(pathname) });
  }

  const rel = pathname.replace(/^\/+/, '');
  const full = normalize(join(PUBLIC_DIR, rel));
  if (full !== PUBLIC_DIR && !full.startsWith(`${PUBLIC_DIR}/`)) return null;

  const file = Bun.file(full);
  if (!(await file.exists())) return null;
  return new Response(file, { headers: headersFor(pathname) });
}

export function registerRoutes(
  app: AppHono,
  deps: RouteDeps,
  services: ApiServices = createApiServices(deps.env),
): void {
  // Stremio protocol: manifest, subtitles resource and Tizen-safe SRT proxy.
  registerStremioRoutes(app, deps);

  // Config/API surface: health, version, providers, test-key, config store.
  registerApiRoutes(app, deps, services);

  // UI: landing (pt-BR), /configure and its install-link endpoint.
  registerUiRoutes(app, deps);

  // Static passthrough. Specific routes above win; this is the last GET net.
  app.get('*', async (c) => {
    const asset = await serveAsset(new URL(c.req.url).pathname);
    if (asset) return asset;
    return c.json({ error: 'not_found', message: 'Recurso não encontrado.' }, 404);
  });
}
