#!/usr/bin/env bun
/**
 * SubAlchemy entrypoint.
 *
 * Foreground local server only: no tray, no service, no daemon. All runtime
 * behavior (bind, port fallback, single-instance lock, banner, browser) lives
 * in src/runtime/desktop.ts — this file is just the wire.
 *
 * The same binary serves the addon to Stremio/TV over LAN on desktop and runs
 * as a plain container process on a VPS (mode=server).
 */

import { APP_NAME } from './config/constants';
import { runCli } from './runtime/desktop';

runCli(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(`${APP_NAME}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
