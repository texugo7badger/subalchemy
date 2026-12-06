#!/usr/bin/env bun
/**
 * SubAlchemy entrypoint.
 *
 * Foreground local server only: no tray, no service, no daemon. The same
 * binary serves the addon to Stremio/TV over LAN on desktop and runs as a
 * plain container process on a VPS (mode=server).
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { ADDON_ID, APP_NAME, VERSION } from './config/constants';
import { loadEnv, type EnvOverrides } from './config/env';
import { createLogger } from './logging/logger';
import { createApp } from './server';
import type { AppEnv, AppMeta, RuntimeMode } from './types';

interface CliOptions {
  help: boolean;
  version: boolean;
  port?: number;
  host?: string;
  lan: boolean;
  localOnly: boolean;
  noOpen: boolean;
  server: boolean;
  dataDir?: string;
}

const GOLD = '\x1b[38;2;240;180;41m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';

function usage(): string {
  return [
    `${APP_NAME} ${VERSION} — servidor local de legendas para Stremio`,
    '',
    'Uso: subalchemy [opções]',
    '',
    'Opções:',
    '  --port <n>        Porta HTTP (padrão: 7777, com fallback 7777–7787)',
    '  --host <addr>     Endereço de escuta (padrão: 0.0.0.0)',
    '  --lan             Anuncia as URLs da rede local (padrão)',
    '  --local-only      Escuta apenas em 127.0.0.1 (sem acesso pela TV)',
    '  --no-open         Não abre o navegador automaticamente',
    '  --server          Modo servidor (VPS/Docker): sem navegador, OS legado off',
    '  --data-dir <dir>  Diretório de dados (config, lock, cache)',
    '  --version         Mostra a versão e sai',
    '  --help            Mostra esta ajuda e sai',
    '',
    'Variáveis: PORT, HOST, BASE_URL, DATA_DIR, LOG_LEVEL, ENCRYPTION_KEY,',
    'OS_API_KEY, OS_PROXY_URL, SUBDL_API_KEY, SUBSOURCE_API_KEY, WYZIE_API_KEY.',
  ].join('\n');
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = { help: false, version: false, lan: false, localOnly: false, noOpen: false, server: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--version':
      case '-v':
        opts.version = true;
        break;
      case '--lan':
        opts.lan = true;
        break;
      case '--local-only':
        opts.localOnly = true;
        break;
      case '--no-open':
        opts.noOpen = true;
        break;
      case '--server':
        opts.server = true;
        break;
      case '--port': {
        const raw = argv[++i];
        const parsed = Number(raw);
        if (!raw || !Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
          throw new Error(`Porta inválida: ${raw ?? '(vazio)'}`);
        }
        opts.port = parsed;
        break;
      }
      case '--host': {
        const raw = argv[++i];
        if (!raw) throw new Error('--host exige um endereço');
        opts.host = raw;
        break;
      }
      case '--data-dir': {
        const raw = argv[++i];
        if (!raw) throw new Error('--data-dir exige um caminho');
        opts.dataDir = raw;
        break;
      }
      default:
        throw new Error(`Opção desconhecida: ${arg}`);
    }
  }

  if (opts.lan && opts.localOnly) throw new Error('Use --lan ou --local-only, não ambos.');
  return opts;
}

interface LockState {
  path: string;
  pid: number;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function acquireLock(dataDir: string): LockState {
  mkdirSync(dataDir, { recursive: true });
  const lockPath = join(dataDir, 'subalchemy.lock');
  if (existsSync(lockPath)) {
    try {
      const previous = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid?: number };
      if (typeof previous.pid === 'number' && previous.pid !== process.pid && isAlive(previous.pid)) {
        throw new Error(
          `Já existe uma instância do ${APP_NAME} rodando (PID ${previous.pid}). Feche-a antes de iniciar outra.`,
        );
      }
    } catch (error) {
      if (error instanceof SyntaxError) {
        // Corrupt/stale lock — safe to replace.
      } else {
        throw error;
      }
    }
    unlinkSync(lockPath);
  }
  const state: LockState = { path: lockPath, pid: process.pid };
  writeFileSync(lockPath, JSON.stringify({ pid: state.pid, startedAt: new Date().toISOString() }, null, 2));
  return state;
}

function releaseLock(lock: LockState | undefined): void {
  if (!lock) return;
  try {
    if (existsSync(lock.path)) unlinkSync(lock.path);
  } catch {
    // Best effort: a stale lock is detected and replaced on next boot.
  }
}

function collectLanUrls(port: number): string[] {
  const urls: string[] = [];
  const interfaces = networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      urls.push(`http://${entry.address}:${port}`);
    }
  }
  return urls;
}

function openBrowser(url: string): void {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    Bun.spawn([command, ...args], { stdout: 'ignore', stderr: 'ignore' }).unref();
  } catch {
    // Headless host or missing opener — the banner URL is enough.
  }
}

function printBanner(env: AppEnv & { runtimeLabel: string }, port: number, lanUrls: string[]): void {
  const localUrl = env.host === '127.0.0.1' || env.host === 'localhost'
    ? `http://localhost:${port}`
    : `http://localhost:${port}`;
  const lines = [
    '',
    `${GOLD}  ⬡ ${APP_NAME} ${VERSION}${RESET} ${DIM}· modo ${env.mode} · ${env.runtimeLabel}${RESET}`,
    `${GOLD}  ─────────────────────────────────────────────${RESET}`,
    `  Local      ${localUrl}`,
  ];
  if (env.host !== '127.0.0.1' && env.host !== 'localhost' && lanUrls.length > 0) {
    for (const url of lanUrls) lines.push(`  Rede       ${url}`);
  } else if (env.host !== '127.0.0.1' && env.host !== 'localhost') {
    lines.push(`  Rede       ${DIM}(nenhuma interface LAN detectada)${RESET}`);
  } else {
    lines.push(`  Rede       ${DIM}(desativada: --local-only)${RESET}`);
  }
  lines.push(`  Configurar ${localUrl}/configure`);
  lines.push(`  Addon ID   ${ADDON_ID}`);
  lines.push(`${DIM}  Ctrl+C encerra o servidor.${RESET}`, '');
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  let cli: CliOptions;
  try {
    cli = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n\n${usage()}\n`);
    process.exit(1);
  }

  if (cli.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (cli.version) {
    process.stdout.write(`${APP_NAME} ${VERSION}\n`);
    return;
  }

  const overrides: EnvOverrides = {
    lan: !cli.localOnly,
    openBrowser: !cli.noOpen,
  };
  if (cli.server) overrides.mode = 'server';
  if (cli.port !== undefined) overrides.port = cli.port;
  if (cli.host !== undefined) overrides.host = cli.host;
  if (cli.localOnly) overrides.host = '127.0.0.1';
  if (cli.dataDir !== undefined) overrides.dataDir = cli.dataDir;

  const baseEnv = loadEnv(overrides);
  const env: AppEnv & { runtimeLabel: string } = {
    ...baseEnv,
    openBrowser: baseEnv.openBrowser && baseEnv.mode === 'desktop',
    runtimeLabel: '',
  };

  const logger = createLogger(env.logLevel);
  const mode: RuntimeMode = env.mode;

  let lock: LockState | undefined;
  try {
    lock = acquireLock(env.dataDir);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exit(1);
  }
  process.on('exit', () => releaseLock(lock));

  const meta: AppMeta = {
    startedAt: Date.now(),
    runtime: import.meta.dir.includes('$bunfs') ? 'binary' : 'bun',
  };
  env.runtimeLabel = meta.runtime;

  const { app, services } = createApp(env, meta, logger);
  const requested = env.port;
  const candidates = [requested, ...Array.from({ length: 11 }, (_, index) => 7777 + index)]
    .filter((port, index, list) => port >= 1 && port <= 65535 && list.indexOf(port) === index);

  let server: ReturnType<typeof Bun.serve> | undefined;
  let boundPort = 0;
  for (const candidate of candidates) {
    try {
      server = Bun.serve({
        port: candidate,
        hostname: env.host,
        fetch: app.fetch,
        error: (error) => {
          logger.error('serve_error', { error: error instanceof Error ? error.message : String(error) });
          return new Response(JSON.stringify({ error: 'internal_error', message: 'Erro interno.' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        },
      });
      boundPort = server.port ?? candidate;
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' || code === 'EACCES') continue;
      logger.error('bind_failed', { port: candidate, error: (error as Error).message });
      releaseLock(lock);
      process.exit(1);
    }
  }

  if (!server || boundPort === 0) {
    process.stderr.write(`Não foi possível escutar nas portas ${candidates[0]}–7787.\n`);
    releaseLock(lock);
    process.exit(1);
  }

  if (boundPort !== requested) {
    logger.warn('port_fallback', { requested, bound: boundPort });
  }

  // Record the real port for the next boot's stale-lock diagnostics.
  writeFileSync(
    lock.path,
    JSON.stringify({ pid: process.pid, port: boundPort, mode, startedAt: new Date().toISOString() }, null, 2),
  );

  const lanUrls = env.lan ? collectLanUrls(boundPort) : [];
  printBanner(env, boundPort, lanUrls);

  const localUrl = `http://localhost:${boundPort}`;
  if (env.openBrowser) openBrowser(localUrl);

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    logger.info('shutdown', { signal });
    try {
      // Persist any config still inside the 250 ms debounce window.
      services.configs.flush();
    } catch {
      // Shutdown must not crash on a failed write.
    }
    try {
      server.stop();
    } catch {
      // Already closed.
    }
    releaseLock(lock);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  process.stderr.write(`${APP_NAME}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
