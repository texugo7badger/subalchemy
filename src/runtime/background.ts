/**
 * Background lifecycle: launcher, PID file, status/stop, log redirection.
 *
 * ONE surface. There are no compatibility aliases and no second tray
 * implementation here — tray lives in runtime/tray.ts.
 *
 *   argv        childArgs() · planSpawn() · spawnBackground() · runBackgroundCommand()
 *   pid file    pidPath() · readPidRecord() · writePidRecord() · removePidRecord()
 *   liveness    isProcessAlive()
 *   reporting   statusBackground() · stopBackground()
 *   child side  isBackgroundChild() · attachBackgroundLogging() · logDir() · logPath()
 *
 * Model: the foreground process owns the port. `--background` is a short-lived
 * parent that re-execs this same entrypoint detached, waits (bounded) for the
 * child to answer /healthz, prints one JSON line, then exits. The child writes
 * DATA_DIR/subalchemy.pid, appends stdout/stderr to DATA_DIR/logs/subalchemy.log
 * and is marked by SUBALCHEMY_BACKGROUND=1 in its environment — never by a flag.
 *
 * Safety rules:
 *  - Only a PID read from our own PID file is ever signalled.
 *  - A dead owner or corrupt JSON deletes the record on read.
 *  - POSIX signals the process group (the child is a setsid leader, pgid=pid);
 *    Windows uses `taskkill /T`.
 *  - Logging never throws, and no environment value (key, token) is written.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { VERSION } from '../config/constants';
import { openBrowser } from './openBrowser';

export const BACKGROUND_ENV = 'SUBALCHEMY_BACKGROUND';
export const BACKGROUND_LOG_ENV = 'SUBALCHEMY_BG_LOG';
export const BACKGROUND_PORT_ENV = 'SUBALCHEMY_BG_PORT';

const LOG_MAX_BYTES = 5 * 1024 * 1024;
const LOG_KEEP = 2;
const READY_TIMEOUT_MS = 15_000;
const DEFAULT_STOP_TIMEOUT_MS = 8_000;

export interface PidRecord {
  pid: number;
  port: number;
  startedAt: string;
  version: string;
  tray?: boolean;
}

export interface ChildArgsInput {
  dataDir: string;
  port: number;
  host?: string;
  /** Draw the tray icon in the child. Defaults to true. */
  tray?: boolean;
  /** Server mode (VPS/Docker): never draws a tray. */
  server?: boolean;
}

export interface SpawnPlan {
  command: string[];
  env: Record<string, string | undefined>;
}

export interface SpawnOptions extends ChildArgsInput {
  execPath?: string;
}

export interface SpawnResult {
  pid: number;
  port: number;
  url: string;
  log: string;
}

/** Exactly the eight keys the CLI prints — `toEqual` locks the shape. */
export interface BackgroundStatus {
  running: boolean;
  pid: number | null;
  port: number | null;
  url: string | null;
  version: string;
  uptimeSec: number;
  tray: boolean;
  healthz: boolean;
}

export interface StopResult {
  stopped: boolean;
  pid: number | null;
  port: number | null;
  /** True when SIGTERM timed out and SIGKILL was required. */
  forced: boolean;
  reason?: string;
}

export interface BackgroundCommandEnv {
  dataDir: string;
  port: number;
  host: string;
  mode: string;
}

export interface BackgroundCommandOptions {
  background: boolean;
  foreground: boolean;
  tray: boolean;
  noTray: boolean;
  open: boolean;
  stop: boolean;
  status: boolean;
  noOpen: boolean;
  localOnly: boolean;
  env: BackgroundCommandEnv;
}

/* ------------------------------------------------------------------ paths */

export function pidPath(dataDir: string): string {
  return join(dataDir, 'subalchemy.pid');
}

export function logDir(dataDir: string): string {
  return join(dataDir, 'logs');
}

export function logPath(dataDir: string): string {
  return join(logDir(dataDir), 'subalchemy.log');
}

/* -------------------------------------------------------------- liveness */

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/* -------------------------------------------------------------- pid file */

/** Read the record; a dead owner or corrupt JSON is deleted and reported null. */
export function readPidRecord(dataDir: string): PidRecord | null {
  const file = pidPath(dataDir);
  if (!existsSync(file)) return null;

  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PidRecord>;
    if (typeof parsed.pid !== 'number' || typeof parsed.port !== 'number' || !isProcessAlive(parsed.pid)) {
      removePidRecord(dataDir);
      return null;
    }
    return {
      pid: parsed.pid,
      port: parsed.port,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : new Date().toISOString(),
      version: typeof parsed.version === 'string' ? parsed.version : VERSION,
      tray: parsed.tray === true,
    };
  } catch {
    removePidRecord(dataDir);
    return null;
  }
}

export function writePidRecord(dataDir: string, record: PidRecord): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(pidPath(dataDir), `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * Remove the record. With a pid, only when it belongs to that pid — a stale
 * shutdown must never delete a newer instance's file.
 */
export function removePidRecord(dataDir: string, pid?: number): void {
  try {
    const file = pidPath(dataDir);
    if (!existsSync(file)) return;
    if (typeof pid === 'number') {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PidRecord>;
        if (typeof parsed.pid === 'number' && parsed.pid !== pid) return;
      } catch {
        // Corrupt record: removing it is the repair.
      }
    }
    unlinkSync(file);
  } catch {
    // Best effort: the next read re-detects a stale file.
  }
}

/* --------------------------------------------------------------- logging */

/** Shift `name` → `name.1` → `name.2`, keeping the newest `keep` files. */
function rotateLogFile(file: string, maxBytes = LOG_MAX_BYTES, keep = LOG_KEEP): void {
  try {
    if (!existsSync(file) || statSync(file).size < maxBytes) return;
    for (let index = keep - 1; index >= 1; index -= 1) {
      const from = `${file}.${index}`;
      const to = `${file}.${index + 1}`;
      if (!existsSync(from)) continue;
      try {
        if (existsSync(to)) unlinkSync(to);
        renameSync(from, to);
      } catch {
        // A held handle must not stop the server.
      }
    }
    const first = `${file}.1`;
    try {
      if (existsSync(first)) unlinkSync(first);
      renameSync(file, first);
    } catch {
      // Same.
    }
  } catch {
    // Rotation is never allowed to crash the server.
  }
}

/**
 * Child-side: redirect stdout/stderr into DATA_DIR/logs/subalchemy.log and
 * write one boot marker so `--status` and the operator can find the run.
 * Rotation is re-checked per write (5 MB, keep 2). Never throws.
 */
export function attachBackgroundLogging(dataDir: string): string {
  const file = logPath(dataDir);
  mkdirSync(logDir(dataDir), { recursive: true });
  rotateLogFile(file);
  if (!existsSync(file)) writeFileSync(file, '');

  const port = process.env[BACKGROUND_PORT_ENV];
  const boot = `${new Date().toISOString()} background boot pid=${process.pid}${port ? ` port=${port}` : ''}\n`;
  try {
    appendFileSync(file, boot);
  } catch {
    // A read-only data dir must not prevent the server from starting.
  }

  let size = existsSync(file) ? statSync(file).size : 0;

  const write = (chunk: unknown): boolean => {
    try {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8');
      const bytes = Buffer.byteLength(text);
      if (size + bytes > LOG_MAX_BYTES) {
        rotateLogFile(file, LOG_MAX_BYTES, LOG_KEEP);
        size = existsSync(file) ? statSync(file).size : 0;
      }
      appendFileSync(file, text);
      size += bytes;
    } catch {
      // Logging must never take the server down.
    }
    return true;
  };

  process.stdout.write = write as unknown as typeof process.stdout.write;
  process.stderr.write = write as unknown as typeof process.stderr.write;
  return file;
}

/** True only in the detached child. Set by planSpawn, never by an argv flag. */
export function isBackgroundChild(): boolean {
  return process.env[BACKGROUND_ENV] === '1';
}

/* ------------------------------------------------------------------ spawn */

/**
 * Arguments that re-run the same entrypoint. A compiled binary needs none;
 * a source run needs the script path Bun put in argv[1].
 */
function entryArgs(): string[] {
  const execBase = process.execPath.toLowerCase().split(/[\\/]/).pop() ?? '';
  const compiled = import.meta.dir.includes('$bunfs') || execBase.startsWith('subalchemy');
  if (compiled) return [];
  const script = process.argv[1];
  return script ? [script] : [];
}

/** Deterministic child argv. `--tray` is last so the spawn plan is inspectable. */
export function childArgs(input: ChildArgsInput): string[] {
  const args = [
    '--foreground',
    '--no-open',
    '--port',
    String(input.port),
    '--host',
    input.host ?? '127.0.0.1',
    '--data-dir',
    input.dataDir,
  ];
  if (!input.server) args.push(input.tray === false ? '--no-tray' : '--tray');
  return args;
}

/** Full spawn plan: executable, argv and the child environment marker. */
export function planSpawn(input: ChildArgsInput): SpawnPlan {
  const execPath = process.execPath;
  return {
    command: [execPath, ...entryArgs(), ...childArgs(input)],
    env: {
      ...process.env,
      [BACKGROUND_ENV]: '1',
      [BACKGROUND_LOG_ENV]: logPath(input.dataDir),
      [BACKGROUND_PORT_ENV]: String(input.port),
    },
  };
}

function windowsStartProcessHidden(execPath: string, args: string[]): number {
  // Fallback when Bun.spawn cannot detach on this Windows build. The installer
  // adds a .vbs launcher on top for the guaranteed no-console-flash case.
  const quoted = [execPath, ...args].map((part) => `'${part.replace(/'/g, "''")}'`).join(',');
  const script = `Start-Process -FilePath ${quoted.split(',')[0]} -ArgumentList ${quoted.split(',').slice(1).join(',') || '@()'} -WindowStyle Hidden`;
  const result = Bun.spawnSync(['powershell', '-NoProfile', '-Command', script], {
    stdout: 'ignore',
    stderr: 'ignore',
  });
  if (result.exitCode !== 0) throw new Error('PowerShell Start-Process failed');
  return 0; // Unknown PID here; the child writes its own row to the PID file.
}

/** Spawn the detached foreground child. The parent returns immediately. */
export function spawnBackground(options: SpawnOptions): SpawnResult {
  const plan = planSpawn(options);
  const log = logPath(options.dataDir);
  mkdirSync(logDir(options.dataDir), { recursive: true });
  rotateLogFile(log);
  if (!existsSync(log)) writeFileSync(log, '');

  const result = (pid: number): SpawnResult => ({
    pid,
    port: options.port,
    url: `http://127.0.0.1:${options.port}`,
    log,
  });

  const exe = plan.command[0];
  if (!exe) throw new Error('empty_command');
  if (process.platform === 'win32') {
    try {
      const proc = Bun.spawn(plan.command, {
        env: plan.env,
        stdio: ['ignore', 'ignore', 'ignore'],
        windowsHide: true,
      });
      proc.unref();
      return result(proc.pid);
    } catch {
      return result(windowsStartProcessHidden(exe, plan.command.slice(1)));
    }
  }

  // POSIX: setsid makes the child a session leader, so pgid === pid and a
  // later SIGTERM to -pid reaps the whole group after the shell leaves.
  const setsid = Bun.which('setsid');
  const command = setsid ? [setsid, ...plan.command] : plan.command;
  const proc = Bun.spawn(command, { env: plan.env, stdio: ['ignore', 'ignore', 'ignore'] });
  proc.unref();
  return result(proc.pid);
}

/* -------------------------------------------------------------- reporting */

/** Probe /healthz on loopback only. Null when the port is closed. */
export async function probeHealth(
  port: number,
  timeoutMs = 1200,
): Promise<{ ok: boolean; uptimeSec: number } | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, uptimeSec: 0 };
    const body = (await res.json()) as { ok?: boolean; uptimeSec?: number };
    return {
      ok: body.ok === true,
      uptimeSec: typeof body.uptimeSec === 'number' ? body.uptimeSec : 0,
    };
  } catch {
    return null;
  }
}

/** PID file + /healthz. Exit 0 when running, 3 when not (see runBackgroundCommand). */
export async function statusBackground(dataDir: string): Promise<BackgroundStatus> {
  const record = readPidRecord(dataDir);
  if (!record) {
    return {
      running: false,
      pid: null,
      port: null,
      url: null,
      version: VERSION,
      uptimeSec: 0,
      tray: false,
      healthz: false,
    };
  }

  const health = await probeHealth(record.port);
  const healthz = health?.ok === true;
  const started = Date.parse(record.startedAt);
  const fallbackUptime = Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : 0;

  return {
    running: healthz && isProcessAlive(record.pid),
    pid: record.pid,
    port: record.port,
    url: `http://127.0.0.1:${record.port}`,
    version: record.version,
    uptimeSec: healthz ? (health?.uptimeSec ?? 0) : fallbackUptime,
    tray: record.tray === true,
    healthz,
  };
}

/* ------------------------------------------------------------------- stop */

function signalTerm(pid: number): void {
  if (process.platform === 'win32') {
    taskkill(pid, false);
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM'); // whole group (setsid child)
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}

function signalKill(pid: number): void {
  if (process.platform === 'win32') {
    taskkill(pid, true);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

function taskkill(pid: number, force: boolean): void {
  try {
    Bun.spawnSync(['taskkill', ...(force ? ['/F'] : []), '/PID', String(pid), '/T'], {
      stdout: 'ignore',
      stderr: 'ignore',
    });
  } catch {
    // No taskkill: the next status read reports it dead.
  }
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await Bun.sleep(100);
  }
  return !isProcessAlive(pid);
}

/** Graceful stop: SIGTERM the group, wait, SIGKILL if needed, drop the record. */
export async function stopBackground(
  dataDir: string,
  timeoutMs = DEFAULT_STOP_TIMEOUT_MS,
): Promise<StopResult> {
  const record = readPidRecord(dataDir);
  if (!record) {
    return { stopped: false, pid: null, port: null, forced: false, reason: 'not-running' };
  }

  const { pid, port } = record;
  signalTerm(pid);
  let exited = await waitForExit(pid, timeoutMs);
  let forced = false;
  if (!exited) {
    forced = true;
    signalKill(pid);
    exited = await waitForExit(pid, 2000);
  }
  removePidRecord(dataDir);

  return exited
    ? { stopped: true, pid, port, forced }
    : { stopped: false, pid, port, forced, reason: 'timeout' };
}

/* ------------------------------------------------------------------- CLI */

function writeJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** Poll the PID file + /healthz until the child is serving or the deadline hits. */
async function waitForReady(dataDir: string, pid: number, timeoutMs: number): Promise<PidRecord | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const record = readPidRecord(dataDir);
    if (record && (pid <= 0 || record.pid === pid)) {
      const health = await probeHealth(record.port, 800);
      if (health?.ok) return record;
    }
    await Bun.sleep(100);
  }
  return null;
}

async function openConfigure(
  dataDir: string,
  port: number,
  host: string,
  tray: boolean,
): Promise<{ opened: boolean; started: boolean; url: string }> {
  let current = await statusBackground(dataDir);
  let started = false;

  if (!current.running) {
    spawnBackground({ dataDir, port, host, tray });
    started = true;
    const record = await waitForReady(dataDir, 0, READY_TIMEOUT_MS);
    if (record) current = await statusBackground(dataDir);
  }

  const target = current.port ?? port;
  const url = `http://127.0.0.1:${target}/configure`;
  if (current.running) openBrowser(url);
  return { opened: current.running, started, url };
}

/**
 * Implement `--background`, `--status`, `--stop`, `--open` and return the exit
 * code. The caller owns `process.exit`.
 */
export async function runBackgroundCommand(options: BackgroundCommandOptions): Promise<number> {
  const { env } = options;
  const dataDir = env.dataDir;

  if (options.status) {
    const report = await statusBackground(dataDir);
    writeJson(report);
    return report.running ? 0 : 3;
  }

  if (options.stop) {
    const result = await stopBackground(dataDir, DEFAULT_STOP_TIMEOUT_MS);
    writeJson(result);
    return 0;
  }

  if (options.open) {
    const opened = await openConfigure(dataDir, env.port, env.host, !options.noTray);
    writeJson(opened);
    return opened.opened ? 0 : 1;
  }

  if (options.background) {
    const existing = await statusBackground(dataDir);
    if (existing.running) {
      writeJson({
        ok: true,
        reused: true,
        pid: existing.pid,
        port: existing.port,
        url: existing.url,
        log: logPath(dataDir),
      });
      return 0;
    }

    const server = env.mode === 'server';
    const spawned = spawnBackground({
      dataDir,
      port: env.port,
      host: env.host,
      tray: !options.noTray && !server,
      server,
    });

    const record = await waitForReady(dataDir, spawned.pid, READY_TIMEOUT_MS);
    if (!record) {
      // Park the half-started child instead of leaving an orphan on the port.
      if (readPidRecord(dataDir)) await stopBackground(dataDir, 1500);
      writeJson({
        ok: false,
        error: 'not-ready',
        pid: spawned.pid,
        port: spawned.port,
        url: spawned.url,
        log: spawned.log,
      });
      return 1;
    }

    writeJson({
      ok: true,
      pid: record.pid,
      port: record.port,
      url: `http://127.0.0.1:${record.port}`,
      log: spawned.log,
    });
    return 0;
  }

  return 0;
}
