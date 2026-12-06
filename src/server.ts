/**
 * Hono application factory.
 *
 * Wires cross-cutting middleware (request id, security headers, body limit),
 * mounts the route hub and owns the JSON 404 / error envelope. Handlers never
 * see stack traces: the error boundary logs them and returns a stable shape.
 */

import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { registerRoutes, type AppHono } from './app';
import { createLogger, requestLogger, type Logger } from './logging/logger';
import { createApiServices } from './routes/api';
import { applySecurityHeaders, isHttpsRequest, UI_CSP } from './security/headers';
import { TokenBucketLimiter, classifyRateLimit, clientIp } from './security/rateLimit';
import { newRequestId } from './util/ids';
import { compressResponse } from './util/compress';
import type { AppEnv, AppMeta } from './types';

const BODY_LIMIT_BYTES = 16 * 1024;

export interface AppHandle {
  app: AppHono;
  logger: Logger;
  /** Owned so graceful shutdown can flush pending debounced config writes. */
  services: ReturnType<typeof createApiServices>;
}

export function createApp(
  env: AppEnv,
  meta: AppMeta = { startedAt: Date.now(), runtime: 'bun' },
  logger: Logger = createLogger(env.logLevel),
): AppHandle {
  const app: AppHono = new Hono();
  const limiter = new TokenBucketLimiter();

  // Outermost by design: compression runs on the way out, after every other
  // middleware (request id, security headers, CSP, CORS) has stamped the
  // response, so those headers survive the body swap.
  app.use('*', async (c, next) => {
    await next();
    c.res = await compressResponse(c.res, {
      acceptEncoding: c.req.header('accept-encoding'),
      method: c.req.method,
    });
  });

  app.use('*', async (c, next) => {
    const incoming = c.req.header('x-request-id');
    const requestId = incoming && /^[A-Za-z0-9._-]{1,64}$/.test(incoming) ? incoming : newRequestId();
    c.set('requestId', requestId);
    c.header('X-Request-Id', requestId);

    const https = isHttpsRequest(c.req.url, c.req.header('x-forwarded-proto'));
    applySecurityHeaders(c, { https });

    const pathname = (() => {
      try {
        return new URL(c.req.url).pathname;
      } catch {
        return '/';
      }
    })();
    const decision = limiter.consume(
      classifyRateLimit(pathname),
      clientIp(c.req.header('x-forwarded-for'), c.req.header('x-real-ip')),
    );
    if (!decision.ok) {
      c.header('Retry-After', String(decision.retryAfterSec));
      return c.json(
        { error: 'rate_limited', message: 'Muitas requisições. Tente novamente em instantes.' },
        429,
      );
    }

    const started = performance.now();
    await next();

    if (c.res.headers.get('content-type')?.includes('text/html')) {
      c.header('Content-Security-Policy', UI_CSP);
    }
    requestLogger(logger, requestId).info('request', {
      method: c.req.method,
      path: pathname,
      status: c.res.status,
      durationMs: Math.round(performance.now() - started),
    });
  });

  app.use(
    '*',
    bodyLimit({
      maxSize: BODY_LIMIT_BYTES,
      onError: (c) =>
        c.json(
          { error: 'payload_too_large', message: 'Corpo da requisição excede 16 KB.' },
          413,
        ),
    }),
  );

  const services = createApiServices(env);
  registerRoutes(app, { env, meta, logger }, services);

  app.notFound((c) =>
    c.json({ error: 'not_found', message: 'Recurso não encontrado.' }, 404),
  );

  app.onError((error, c) => {
    requestLogger(logger, c.get('requestId') ?? 'unknown').error('unhandled_error', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return c.json(
      { error: 'internal_error', message: 'Erro interno. Tente novamente.' },
      500,
    );
  });

  return { app, logger, services };
}
