/**
 * Foreground desktop/server runtime.
 *
 * The process IS the server: no tray, no service, no daemon, no background
 * anything. Desktop mode binds 0.0.0.0 so a TV on the LAN works out of the
 * box; `--local-only` binds loopback only; port falls back through
 * 7777..7787; a PID lock keeps a single instance; Ctrl+C stops cleanly.
 * Binding to a LAN with no private address (public network) warns once.
 */

import { ADDON_ID, APP_NAME, VERSION } from '../config/constants';
import { loadEnv, type EnvOverrides } from '../config/env';
import { createLogger } from '../logging/logger';
import { providerBootState } from '../providers';
import { createApp } from '../hono-app';
import type { AppEnv, AppMeta, RuntimeMode } from '../types';
import { disable as disableAutostart, enable as enableAutostart, status as autostartStatus } from './autostart';
import {
  attachBackgroundLogging,
  isBackgroundChild,
  removePidRecord,
  runBackgroundCommand,
  writePidRecord,
} from './background';
import { resolveLan } from './lan';
import { openBrowser } from './openBrowser';
import { acquireLock, releaseLock, writeLock, type Lock } from './singleInstance';
import { startTray, type TrayHandle } from './tray';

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
  autostart: boolean;
  noAutostart: boolean;
  autostartStatus: boolean;
  installPath?: string;
  background: boolean;
  foreground: boolean;
  tray: boolean;
  noTray: boolean;
  open: boolean;
  stop: boolean;
  status: boolean;
}

const GOLD = '\x1b[38;2;240;180;41m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';

const PORT_DEFAULT = 7777;
const PORT_FLOOR = 7777;
const PORT_CEILING = 7787;

export function usage(): string {
  return [
    `${APP_NAME} ${VERSION} — servidor local de legendas para Stremio`,
    '',
    'Uso: subalchemy [opções]',
    '',
    'Opções:',
    `  --port <n>        Porta HTTP (padrão: ${PORT_DEFAULT}, com fallback ${PORT_FLOOR}–${PORT_CEILING})`,
    '  --host <addr>     Endereço de escuta (padrão: 0.0.0.0)',
    '  --lan             Anuncia as URLs da rede local (padrão)',
    '  --local-only      Escuta apenas em 127.0.0.1 (sem acesso pela TV)',
    '  --no-open         Não abre o navegador automaticamente',
    '  --server          Modo servidor (VPS/Docker): sem navegador, OS legado off',
    '  --data-dir <dir>  Diretório de dados (config, lock, cache)',
    '  --background      Inicia escondido em segundo plano e imprime {pid,port,url,log}',
    '  --foreground      Roda no terminal atual (padrão, compatível com versões antigas)',
    '  --tray            Mostra o ícone na bandeja do sistema enquanto roda',
    '  --no-tray         Nunca mostra ícone na bandeja',
    '  --open            Abre /configure no navegador (inicia em background se preciso)',
    '  --status          Estado da instância em JSON (saída 0 rodando, 3 parado)',
    '  --stop            Encerra a instância registrada no PID file e imprime JSON',
    '  --autostart       Ativa iniciar com o PC (opt-in, desligado por padrão) e sai',
    '  --no-autostart    Desativa iniciar com o PC e sai',
    '  --autostart-status  Mostra o estado do autostart em JSON e sai',
    '  --install-path <caminho>  Binário instalado (para autostart fora do pacote)',
    '  --version         Mostra a versão e sai',
    '  --help            Mostra esta ajuda e sai',
    '',
    'Variáveis: PORT, HOST, BASE_URL, DATA_DIR, LOG_LEVEL, ENCRYPTION_KEY,',
    'OS_API_KEY, OS_PROXY_URL, SUBDL_API_KEY, SUBSOURCE_API_KEY, WYZIE_API_KEY.',
  ].join('\n');
}

export function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    help: false,
    version: false,
    lan: false,
    localOnly: false,
    noOpen: false,
    server: false,
    autostart: false,
    noAutostart: false,
    autostartStatus: false,
    background: false,
    foreground: false,
    tray: false,
    noTray: false,
    open: false,
    stop: false,
    status: false,
  };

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
      case '--autostart':
        opts.autostart = true;
        break;
      case '--no-autostart':
        opts.noAutostart = true;
        break;
      case '--autostart-status':
        opts.autostartStatus = true;
        break;
      case '--background':
        opts.background = true;
        break;
      case '--foreground':
        opts.foreground = true;
        break;
      case '--tray':
        opts.tray = true;
        break;
      case '--no-tray':
        opts.noTray = true;
        break;
      case '--open':
        opts.open = true;
        break;
      case '--stop':
        opts.stop = true;
        break;
      case '--status':
        opts.status = true;
        break;
      case '--install-path': {
        const raw = argv[++i];
        if (!raw) throw new Error('--install-path exige um caminho');
        opts.installPath = raw;
        break;
      }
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
  const autostartModes = [opts.autostart, opts.noAutostart, opts.autostartStatus].filter(Boolean).length;
  if (autostartModes > 1) {
    throw new Error('Use apenas um de --autostart, --no-autostart, --autostart-status.');
  }
  if (opts.tray && opts.noTray) throw new Error('Use --tray ou --no-tray, não ambos.');
  if (opts.background && opts.foreground) {
    throw new Error('Use --background ou --foreground, não ambos.');
  }
  return opts;
}

/** Requested port first, then the 7777..7787 fallback window (deduped). */
export function portCandidates(requested: number): number[] {
  const candidates = [requested];
  for (let port = PORT_FLOOR; port <= PORT_CEILING; port += 1) candidates.push(port);
  return candidates.filter((port, index, list) => port >= 1 && port <= 65535 && list.indexOf(port) === index);
}

function serve(env: AppEnv, fetch: (request: Request) => Response | Promise<Response>): { server: ReturnType<typeof Bun.serve>; port: number } {
  const candidates = portCandidates(env.port);
  for (const candidate of candidates) {
    try {
      const server = Bun.serve({
        port: candidate,
        hostname: env.host,
        fetch,
        error: (error) => {
          process.stderr.write(`serve_error: ${error instanceof Error ? error.message : String(error)}\n`);
          return new Response(
            JSON.stringify({ error: 'internal_error', message: 'Erro interno.' }),
            { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
          );
        },
      });
      return { server, port: server.port ?? candidate };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' || code === 'EACCES') continue;
      throw new Error(`Falha ao escutar em ${env.host}:${candidate}: ${(error as Error).message}`);
    }
  }
  throw new Error(`Não foi possível escutar nas portas ${candidates[0]}–${PORT_CEILING} (todas ocupadas).`);
}

export function printBanner(env: AppEnv, port: number, runtimeLabel: string): void {
  const localUrl = `http://localhost:${port}`;
  const loopback = env.host === '127.0.0.1' || env.host === 'localhost';
  const lan = env.lan && !loopback ? resolveLan(port) : undefined;

  const lines = [
    '',
    `${GOLD}  ⬡ ${APP_NAME} ${VERSION}${RESET} ${DIM}· modo ${env.mode} · ${runtimeLabel}${RESET}`,
    `${GOLD}  ─────────────────────────────────────────────${RESET}`,
    `  Local      ${localUrl}`,
  ];

  if (lan) {
    if (lan.urls.length > 0) {
      for (const url of lan.urls) lines.push(`  Rede       ${url}`);
    } else {
      lines.push('  Rede       (nenhuma interface LAN detectada)');
    }
  } else if (loopback || !env.lan) {
    lines.push('  Rede       (desativada: --local-only)');
  } else {
    lines.push('  Rede       (nenhuma interface LAN detectada)');
  }

  lines.push(`  Configurar ${localUrl}/configure`);
  lines.push(`  Addon ID   ${ADDON_ID}`);
  lines.push(`${DIM}  Ctrl+C encerra o servidor.${RESET}`, '');
  process.stdout.write(`${lines.join('\n')}\n`);
}

let publicNetworkWarned = false;

/** Warn once when a non-loopback bind sits on a network with no private address. */
export function warnPublicNetworkOnce(env: AppEnv, port: number): void {
  if (publicNetworkWarned || !env.lan) return;
  if (env.host === '127.0.0.1' || env.host === 'localhost') return;
  if (!resolveLan(port).publicNetwork) return;
  publicNetworkWarned = true;
  process.stderr.write(
    `  ⚠  Rede pública detectada: qualquer host roteável poderá acessar o SubAlchemy. ` +
      `Use --local-only ou restrinja a porta ${port} no firewall se não for intencional.\n`,
  );
}

export async function runCli(argv: string[]): Promise<void> {
  let cli: CliOptions;
  try {
    cli = parseArgs(argv);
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

  // Start-with-PC commands run without binding a port or touching the lock.
  // Contract: print JSON and exit 0. A dev-mode refusal is visible in the
  // payload (supported:false, reason:dev-mode) plus a hint on stderr.
  if (cli.autostart || cli.noAutostart || cli.autostartStatus) {
    const result = cli.autostart
      ? enableAutostart(cli.installPath)
      : cli.noAutostart
        ? disableAutostart(cli.installPath)
        : autostartStatus(cli.installPath);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.supported) {
      process.stderr.write(
        `Autostart indisponível (${result.reason ?? 'desconhecido'}). ` +
          'Execute o binário instalado ou passe --install-path <binário>.\n',
      );
    }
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
  const env: AppEnv = {
    ...baseEnv,
    openBrowser: baseEnv.openBrowser && baseEnv.mode === 'desktop',
  };

  // A detached child has no terminal: send banner/log output to the rotating
  // file before anything writes. The parent never sets BACKGROUND_ENV.
  if (isBackgroundChild()) attachBackgroundLogging(env.dataDir);

  // Launcher/inspection commands run without binding, without the lock.
  if (cli.background || cli.status || cli.stop || cli.open) {
    const code = await runBackgroundCommand({
      background: cli.background,
      foreground: cli.foreground,
      tray: cli.tray,
      noTray: cli.noTray,
      open: cli.open,
      stop: cli.stop,
      status: cli.status,
      noOpen: cli.noOpen,
      localOnly: cli.localOnly,
      env,
    });
    process.exit(code);
  }

  const logger = createLogger(env.logLevel);
  const mode: RuntimeMode = env.mode;

  let lock: Lock | undefined;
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

  const { app, services } = createApp(env, meta, logger);

  // Boot visibility: exactly one line, never per request. Without this a
  // keyless server with the legacy index off looks healthy while answering
  // every /subtitles call with the empty body.
  const bootProviders = providerBootState(env);
  if (bootProviders.enabled.length === 0) {
    logger.warn('providers_disabled', {
      remedy:
        'set OS_API_KEY / SUBDL_API_KEY / SUBSOURCE_API_KEY / WYZIE_API_KEY, or OS_ALLOW_LEGACY=1',
    });
  } else if (bootProviders.keylessOnly) {
    logger.info('keyless_mode', {
      providers: bootProviders.enabled.join(','),
      note: 'no API key configured — keyless public legacy index only',
    });
  }

  let server: ReturnType<typeof Bun.serve>;
  let boundPort: number;
  try {
    ({ server, port: boundPort } = serve(env, app.fetch));
  } catch (error) {
    logger.error('bind_failed', { host: env.host, error: (error as Error).message });
    releaseLock(lock);
    throw error;
  }

  if (boundPort !== env.port) {
    logger.warn('port_fallback', { requested: env.port, bound: boundPort });
  }

  // Record the real port for stale-lock diagnostics on the next boot.
  writeLock(lock, { port: boundPort, mode });

  // PID file is written before the tray: `--status` must work even when the
  // tray helper is missing or slow. The tray bit is refreshed once it is up.
  writePidRecord(env.dataDir, {
    pid: process.pid,
    port: boundPort,
    startedAt: new Date(meta.startedAt).toISOString(),
    version: VERSION,
    tray: false,
  });

  printBanner(env, boundPort, meta.runtime);
  warnPublicNetworkOnce(env, boundPort);

  // One shutdown path for Ctrl+C, SIGTERM and the tray "Sair" item: close the
  // HTTP server, flush config, drop the icon, clear the PID file and lock.
  let tray: TrayHandle | null = null;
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
      tray?.stop();
    } catch {
      // Tray teardown is best effort.
    }
    try {
      server.stop();
    } catch {
      // Already closed.
    }
    removePidRecord(env.dataDir, process.pid);
    releaseLock(lock);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  if (cli.tray && !cli.noTray && env.mode === 'desktop') {
    // Never fatal: a missing helper / headless host / GNOME without
    // appindicator degrades to a logged reason and the server keeps serving.
    tray = await startTray({
      port: boundPort,
      dataDir: env.dataDir,
      info: (message) => logger.info('tray', { message }),
      warn: (message) => logger.warn('tray', { message }),
      onQuit: () => shutdown('tray'),
    });
    if (tray.status.running) {
      writePidRecord(env.dataDir, {
        pid: process.pid,
        port: boundPort,
        startedAt: new Date(meta.startedAt).toISOString(),
        version: VERSION,
        tray: true,
      });
    }
  }

  if (env.openBrowser) openBrowser(`http://localhost:${boundPort}/configure`);
}
