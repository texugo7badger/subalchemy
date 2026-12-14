/**
 * Background lifecycle regression suite — real processes, real socket.
 *
 * Proves the contract the user asked for: run hidden, ask for status, stop it,
 * and recover from a stale PID file. No mocks around the OS: the child is a
 * real `bun src/desktop-entry.ts` process spawned detached on port 4333 with a temp
 * data dir, then killed through the PID file exactly like `--stop` does.
 *
 * Windows-only branches (windowsHide, taskkill, PowerShell fallback) are not
 * exercised here; they are covered by the argv/plan unit tests and evidence.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  childArgs,
  isProcessAlive,
  logPath,
  pidPath,
  planSpawn,
  readPidRecord,
  statusBackground,
  stopBackground,
} from '../src/runtime/background';

const BUN = process.execPath;
const ENTRY = join(import.meta.dir, '..', 'src', 'desktop-entry.ts');
const PORT = 4333;
const HOST = '127.0.0.1';
const SECRET = 'sk-live-UNITTEST-background-never-log';

const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-bg-'));
const staleDir = mkdtempSync(join(tmpdir(), 'subalchemy-bg-stale-'));
const emptyDir = mkdtempSync(join(tmpdir(), 'subalchemy-bg-empty-'));

interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

async function runCli(args: string[], env: Record<string, string> = {}): Promise<CliRun> {
  const proc = Bun.spawn([BUN, ENTRY, ...args], {
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
    cwd: join(import.meta.dir, '..'),
  });

  const timeout = Bun.sleep(30_000).then(() => {
    try {
      proc.kill('SIGKILL');
    } catch {
      // Already gone.
    }
    throw new Error(`CLI hung: ${args.join(' ')}`);
  });

  const [stdout, stderr, code] = await Promise.race([
    Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]),
    timeout,
  ]);

  return { code: code as number, stdout: stdout as string, stderr: stderr as string };
}

function lastJson(run: CliRun): Record<string, unknown> {
  const line = run.stdout
    .split('\n')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('{'))
    .pop();
  if (!line) throw new Error(`no JSON on stdout. stderr=${run.stderr}`);
  return JSON.parse(line) as Record<string, unknown>;
}

async function portIsFree(port: number): Promise<boolean> {
  try {
    const probe = Bun.serve({ port, hostname: HOST, fetch: () => new Response('ok') });
    probe.stop();
    return true;
  } catch {
    return false;
  }
}

afterAll(async () => {
  try {
    await stopBackground(dataDir, 2_000);
  } catch {
    // Best effort cleanup.
  }
  const record = readPidRecord(dataDir);
  if (record && isProcessAlive(record.pid)) {
    try {
      process.kill(record.pid, 'SIGKILL');
    } catch {
      // Gone.
    }
  }
  for (const dir of [dataDir, staleDir, emptyDir]) rmSync(dir, { recursive: true, force: true });
});

describe('spawn contract (pure)', () => {
  test('child argv keeps the foreground/tray/no-open handshake', () => {
    const args = childArgs({ dataDir: '/tmp/x', port: 7777, host: '0.0.0.0', tray: true });
    expect(args.slice(0, 3)).toEqual(['--foreground', '--no-open', '--port']);
    expect(args).toContain('--tray');
    expect(args).toContain('--data-dir');
    expect(args).toContain('/tmp/x');
  });

  test('--no-tray and server mode never pass --tray', () => {
    expect(childArgs({ dataDir: '/tmp/x', port: 7777, host: '0.0.0.0', tray: false })).not.toContain('--tray');
    expect(
      childArgs({ dataDir: '/tmp/x', port: 7777, host: '0.0.0.0', tray: true, server: true }),
    ).not.toContain('--tray');
  });

  test('the parent marks the child through env, never through a flag', () => {
    const plan = planSpawn({ dataDir: '/tmp/x', port: 7777, host: '127.0.0.1', tray: true });
    expect(plan.env.SUBALCHEMY_BACKGROUND).toBe('1');
    expect(plan.command.length).toBeGreaterThan(1);
    expect(plan.command.at(-1)).toBe('--tray');
  });
});

describe('background lifecycle on a real port', () => {
  test('start hidden, serve /healthz, report status, stop and free the port', async () => {
    expect(existsSync(pidPath(dataDir))).toBe(false);

    const start = await runCli(
      [
        '--background',
        '--port',
        String(PORT),
        '--host',
        HOST,
        '--no-open',
        '--no-tray',
        '--data-dir',
        dataDir,
      ],
      { SUBDL_API_KEY: SECRET },
    );

    expect(start.code).toBe(0);
    const payload = lastJson(start);
    expect(payload.ok).toBe(true);
    expect(payload.port).toBe(PORT);
    expect(payload.url).toBe(`http://127.0.0.1:${PORT}`);
    expect(typeof payload.pid).toBe('number');
    expect(payload.reused).toBeUndefined();

    const pid = payload.pid as number;
    expect(isProcessAlive(pid)).toBe(true);
    expect(existsSync(pidPath(dataDir))).toBe(true);
    expect(existsSync(logPath(dataDir))).toBe(true);

    const record = readPidRecord(dataDir);
    expect(record).not.toBeNull();
    expect(record?.pid).toBe(pid);
    expect(record?.port).toBe(PORT);
    expect(typeof record?.startedAt).toBe('string');
    expect(record?.version).toMatch(/^\d+\.\d+\.\d+/);

    const health = await fetch(`http://127.0.0.1:${PORT}/healthz`);
    expect(health.status).toBe(200);
    const healthBody = (await health.json()) as { ok: boolean; name: string };
    expect(healthBody.ok).toBe(true);
    expect(healthBody.name).toBe('SubAlchemy');

    // The addon surface keeps working while the app is hidden.
    const manifest = await fetch(`http://127.0.0.1:${PORT}/manifest.json`);
    expect(manifest.status).toBe(200);

    // Secrets must never reach the log file.
    const log = readFileSync(logPath(dataDir), 'utf8');
    expect(log).toContain('background boot');
    expect(log).not.toContain(SECRET);

    const status = await runCli(['--status', '--data-dir', dataDir]);
    expect(status.code).toBe(0);
    const report = lastJson(status);
    expect(report.running).toBe(true);
    expect(report.healthz).toBe(true);
    expect(report.pid).toBe(pid);
    expect(report.port).toBe(PORT);
    expect(report.url).toBe(`http://127.0.0.1:${PORT}`);
    expect(typeof report.uptimeSec).toBe('number');
    expect(report.tray).toBe(false);

    const stop = await runCli(['--stop', '--data-dir', dataDir]);
    expect(stop.code).toBe(0);
    const stopPayload = lastJson(stop);
    expect(stopPayload.stopped).toBe(true);
    expect(stopPayload.pid).toBe(pid);
    expect(stopPayload.forced).toBe(false);

    expect(existsSync(pidPath(dataDir))).toBe(false);
    expect(isProcessAlive(pid)).toBe(false);

    let free = false;
    for (let attempt = 0; attempt < 30 && !free; attempt += 1) {
      free = await portIsFree(PORT);
      if (!free) await Bun.sleep(100);
    }
    expect(free).toBe(true);

    const afterStop = await runCli(['--status', '--data-dir', dataDir]);
    expect(afterStop.code).toBe(3);
    expect(lastJson(afterStop).running).toBe(false);
  }, 60_000);
});

describe('stale and absent PID files', () => {
  test('status exits 3 when nothing was ever started', async () => {
    const run = await runCli(['--status', '--data-dir', emptyDir]);
    expect(run.code).toBe(3);
    const report = lastJson(run);
    expect(report).toEqual({
      running: false,
      pid: null,
      port: null,
      url: null,
      version: expect.any(String),
      uptimeSec: 0,
      tray: false,
      healthz: false,
    });
  });

  test('a dead PID is removed on read and never reported as running', async () => {
    // Beyond Linux max_pid: kill() can only fail.
    const deadPid = 999_999_999;
    writeFileSync(
      pidPath(staleDir),
      JSON.stringify({
        pid: deadPid,
        port: 4334,
        startedAt: new Date().toISOString(),
        version: '0.1.3',
        tray: false,
      }),
    );

    const report = await statusBackground(staleDir);
    expect(report.running).toBe(false);
    expect(report.pid).toBeNull();
    expect(report.healthz).toBe(false);
    expect(existsSync(pidPath(staleDir))).toBe(false);

    const run = await runCli(['--status', '--data-dir', staleDir]);
    expect(run.code).toBe(3);
    expect(lastJson(run).running).toBe(false);
  });

  test('a corrupt PID file is treated as absent, not fatal', async () => {
    writeFileSync(pidPath(staleDir), '{not json');
    const run = await runCli(['--status', '--data-dir', staleDir]);
    expect(run.code).toBe(3);
    expect(lastJson(run).running).toBe(false);
    expect(existsSync(pidPath(staleDir))).toBe(false);
  });

  test('--stop with no PID file is a safe no-op', async () => {
    const run = await runCli(['--stop', '--data-dir', emptyDir]);
    expect(run.code).toBe(0);
    expect(lastJson(run)).toMatchObject({ stopped: false, pid: null });
  }, 20_000);
});
