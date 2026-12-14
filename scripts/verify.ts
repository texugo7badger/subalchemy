/**
 * Deterministic verification without touching the network or the disk:
 * instantiate the app in-process and assert the HTTP contract foundation.
 */

import { loadEnv } from '../src/config/env';
import { ADDON_ID, VERSION } from '../src/config/constants';
import { createApp } from '../src/hono-app';

const env = { ...loadEnv({ mode: 'server', port: 7777 }), logLevel: 'silent' as const };
const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' });

const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

async function check(name: string, fn: () => Promise<boolean>, detail: string): Promise<void> {
  try {
    checks.push({ name, ok: await fn(), detail });
  } catch (error) {
    checks.push({ name, ok: false, detail: `${detail} — ${(error as Error).message}` });
  }
}

await check('healthz 200 + contract', async () => {
  const res = await app.fetch(new Request('http://localhost/healthz'));
  const body = (await res.json()) as Record<string, unknown>;
  return res.status === 200 && body.ok === true && body.version === VERSION && Array.isArray(body.providers);
}, 'GET /healthz');

await check('version endpoint', async () => {
  const res = await app.fetch(new Request('http://localhost/api/version'));
  const body = (await res.json()) as Record<string, unknown>;
  return res.status === 200 && body.addonId === ADDON_ID;
}, 'GET /api/version');

await check('json 404', async () => {
  const res = await app.fetch(new Request('http://localhost/nao-existe'));
  const body = (await res.json()) as Record<string, unknown>;
  return res.status === 404 && body.error === 'not_found';
}, 'GET /nao-existe');

await check('request id header', async () => {
  const res = await app.fetch(new Request('http://localhost/healthz'));
  return typeof res.headers.get('x-request-id') === 'string';
}, 'X-Request-Id');

await check('security headers', async () => {
  const res = await app.fetch(new Request('http://localhost/healthz'));
  return res.headers.get('x-content-type-options') === 'nosniff' && res.headers.get('referrer-policy') === 'no-referrer';
}, 'nosniff + no-referrer');

for (const result of checks) {
  process.stdout.write(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name} (${result.detail})\n`);
}
const failed = checks.filter((result) => !result.ok).length;
process.stdout.write(`${checks.length - failed}/${checks.length} checks passed\n`);
process.exit(failed === 0 ? 0 : 1);
