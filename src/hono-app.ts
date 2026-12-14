/**
 * Hono application factory.
 *
 * Wires cross-cutting middleware (request id, security headers, body limit,
 * request-log ring buffer), mounts the route hub and owns the JSON 404 / error
 * envelope. Handlers never see stack traces: the error boundary logs them and
 * returns a stable shape.
 *
 * The request log records AFTER the response is produced, so a /api/system
 * snapshot taken inside a handler never includes itself. It never throws and
 * never stores bodies or keys — see src/runtime/requestLog.ts.
 */

import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { registerRoutes, type AppHono, type RouteDeps } from './route-hub';
import { createLogger, requestLogger, type Logger } from './logging/logger';
import { createApiServices } from './routes/api';
import type { SelfTestResolver } from './routes/system';
import { applySecurityHeaders, isHttpsRequest, UI_CSP } from './security/headers';
import { evaluateInbound } from './security/inbound';
import { TokenBucketLimiter, classifyRateLimit, clientIp } from './security/rateLimit';
import { newRequestId } from './util/ids';
import { compressResponse } from './util/compress';
import { createRequestLog, resolveClientIp, type RequestLog } from './runtime/requestLog';
import type { AppEnv, AppMeta } from './types';

const BODY_LIMIT_BYTES = 16 * 1024;

export interface AppOptions {
  /** Inject a ring buffer (tests/workers); defaults to a fresh one per app. */
  requestLog?: RequestLog;
  /** Test seam for /api/system/selftest; defaults to the real resolver. */
  selfTestResolver?: SelfTestResolver;
}

export interface AppHandle {
  app: AppHono;
  logger: Logger;
  /** Owned so graceful shutdown can flush pending debounced config writes. */
  services: ReturnType<typeof createApiServices>;
  /** The diagnostics ring buffer this app records into. */
  requestLog: RequestLog;
}

/** Bun socket address, when the runtime exposes requestIP; else undefined. */
function socketAddress(c: Context): string | undefined {
  try {
    const env = c.env as
      | { requestIP?: (request: Request) => { address?: string } | null }
      | undefined;
    return env?.requestIP?.(c.req.raw)?.address;
  } catch {
    return undefined;
  }
}

/**
 * Client address for diagnostics. Proxy headers are trusted only when the
 * deployment edge is trusted (Vercel / SA_TRUST_PROXY=1); direct LAN clients
 * otherwise use their socket address (or "unknown"). No reverse DNS.
 */
function clientAddress(c: Context, trustProxy: boolean): string {
  const socket = socketAddress(c);
  if (!trustProxy) return socket ?? 'unknown';
  return resolveClientIp(
    c.req.header('x-forwarded-for'),
    c.req.header('x-real-ip'),
    socket,
  );
}

function limiterKey(c: Context, trustProxy: boolean): string {
  if (trustProxy) return clientIp(c.req.header('x-forwarded-for'), c.req.header('x-real-ip'));
  return socketAddress(c) ?? 'unknown';
}

export function createApp(
  env: AppEnv,
  meta: AppMeta = { startedAt: Date.now(), runtime: 'bun' },
  logger: Logger = createLogger(env.logLevel),
  options: AppOptions = {},
): AppHandle {
  const app: AppHono = new Hono();
  const trustProxy = env.trustProxy === 1;
  const limiter = new TokenBucketLimiter();
  const requestLog = options.requestLog ?? createRequestLog();
  const deps: RouteDeps = {
    env,
    meta,
    logger,
    requestLog,
    ...(options.selfTestResolver ? { selfTestResolver: options.selfTestResolver } : {}),
  };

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

    const https = isHttpsRequest(
      c.req.url,
      trustProxy ? c.req.header('x-forwarded-proto') : undefined,
    );
    applySecurityHeaders(c, { https });

    const target = (() => {
      try {
        return new URL(c.req.url);
      } catch {
        return null;
      }
    })();
    const pathname = target?.pathname ?? '/';
    const logPath = `${pathname}${target?.search ?? ''}`;
    const started = performance.now();
    const record = (status: number): void =>
      requestLog.record({
        ip: clientAddress(c, trustProxy),
        userAgent: c.req.header('user-agent'),
        method: c.req.method,
        path: logPath,
        status,
        durationMs: performance.now() - started,
      });

    const inbound = evaluateInbound({
      method: c.req.method,
      // Fetch's Request hides Host from headers in app.request()/tests; the
      // URL authority is built from it by real HTTP servers, so fall back to it.
      hostHeader: c.req.header('host') ?? target?.host,
      originHeader: c.req.header('origin'),
      secFetchSite: c.req.header('sec-fetch-site'),
      pathname,
      env,
    });
    if (!inbound.ok) {
      record(inbound.status);
      return c.json({ error: inbound.error, message: inbound.message }, inbound.status);
    }

    const decision = limiter.consume(classifyRateLimit(pathname), limiterKey(c, trustProxy));
    if (!decision.ok) {
      c.header('Retry-After', String(decision.retryAfterSec));
      record(429);
      return c.json(
        { error: 'rate_limited', message: 'Muitas requisições. Tente novamente em instantes.' },
        429,
      );
    }

    await next();

    if (c.res.headers.get('content-type')?.includes('text/html')) {
      c.header('Content-Security-Policy', UI_CSP);
    }
    record(c.res.status);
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
  registerRoutes(app, deps, services);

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

  return { app, logger, services, requestLog };
}
