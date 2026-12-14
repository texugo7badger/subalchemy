/**
 * server.ts — Vercel Bun preset entrypoint (v0.1.10).
 *
 * Vercel's Bun runtime (Beta) detects one `Bun.serve()` call at module load
 * when `bunVersion` is set and a `server.ts` exists at the project root. The
 * whole Stremio addon (manifest, configure, subtitles) is routed here.
 *
 * The VPS/Caddy path is gone; this is the public server:
 *   https://subalchemy.7badger.com
 *
 * Runtime knobs come from Vercel environment variables:
 *   SUBALCHEMY_MODE=server
 *   BASE_URL=https://subalchemy.7badger.com
 *   DATA_DIR=/tmp/subalchemy        (Vercel functions are read-only except /tmp)
 *   provider keys (optional; the legacy index works keyless)
 *
 * License: MIT.
 */
import { mkdirSync } from 'node:fs';
import { Hono } from 'hono';
import { loadEnv } from './src/config/env';
import { createApp } from './src/hono-app';

const dataDir = process.env.DATA_DIR || '/tmp/subalchemy';
try { mkdirSync(dataDir, { recursive: true }); } catch { /* /tmp is writable */ }

const env = loadEnv({
  mode: 'server',
  port: Number(process.env.PORT) || 10000,
  host: '0.0.0.0',
  dataDir,
  baseUrl: process.env.BASE_URL,
});

const { app } = createApp(env, { startedAt: Date.now(), runtime: 'bun' });
const honoApp = app as unknown as Hono;

// Vercel's Hono preset wraps the default export. No Bun.serve() here: the
// serverless runtime owns the listener, and a long-lived server is neither
// needed nor supported in the function wrapper.
export default honoApp;
