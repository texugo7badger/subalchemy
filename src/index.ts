#!/usr/bin/env bun
/**
 * SubAlchemy entrypoint.
 *
 * Two lives, one binary:
 *  - foreground (default): the process IS the server — bind, port fallback,
 *    single-instance lock, banner, browser — all in src/runtime/desktop.ts.
 *  - launcher (`--background`, `--status`, `--stop`, `--open`): a short-lived
 *    parent that re-execs this binary detached and hands the terminal back.
 *    The hidden child writes DATA_DIR/subalchemy.pid + logs, optionally shows
 *    a tray icon, and keeps serving Stremio/TV while no window exists.
 *
 * The same binary serves the addon to Stremio/TV over LAN on desktop and runs
 * as a plain container process on a VPS (mode=server).
 */

import { APP_NAME } from './config/constants';
import { runCli } from './runtime/desktop';
import { setProcessName } from './runtime/processName';

/**
 * Process identity — "subalchemy" in task managers, not "bun".
 *
 * Linux: process.title plus prctl(PR_SET_NAME) through runtime/processName, so
 *   ps, top, htop, pgrep and /proc/<pid>/comm all show `subalchemy` (10 chars,
 *   under the 15-char kernel comm limit). Measured: Bun 1.4.5 sets only the JS
 *   title, hence the kernel call.
 * Windows: an image cannot rename itself at runtime; the name comes from the
 *   installed file, so installers MUST ship it as `subalchemy.exe`.
 * macOS: the process name follows the .app bundle / LaunchAgent label
 *   (`subalchemy`), not the inner Mach-O path.
 *
 * This runs before the first await that starts the server (runCli binds later),
 * so no child process or Bun.serve call can inherit a "bun" identity.
 */
await setProcessName();

runCli(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(`${APP_NAME}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
