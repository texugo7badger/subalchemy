/**
 * Opt-in start-with-PC integration.
 *
 * Default OFF. Nothing is written to disk or to the registry unless the user
 * calls enable() (CLI `--autostart` or POST /api/system/autostart). Every
 * helper is idempotent and only ever touches SubAlchemy's own entry:
 *
 *  - Linux:  ~/.config/autostart/subalchemy.desktop (XDG_CONFIG_HOME aware)
 *  - Windows: HKCU\Software\Microsoft\Windows\CurrentVersion\Run → "SubAlchemy"
 *             (HKCU, never HKLM — no admin rights, no machine-wide change)
 *  - macOS:  ~/Library/LaunchAgents/com.texugo7badger.subalchemy.plist
 *             plus a best-effort `launchctl bootstrap gui/$UID`
 *
 * The binary must be the installed image, not the bun interpreter. Running
 * `bun src/desktop-entry.ts` or `bun test` resolves process.execPath to bun itself;
 * registering that would boot "bun ..." at login and break on the next
 * dependency change. In that case every entry point returns
 * `{ supported: false, reason: 'dev-mode' }` so the UI can explain it.
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { PROCESS_NAME } from '../config/constants';

export interface AutostartResult {
  supported: boolean;
  enabled: boolean;
  path: string | null;
  reason?: string;
}

export type AutostartPlatform = 'linux' | 'win32' | 'darwin';

/** Registry value name — the only value this module ever creates or deletes. */
export const AUTOSTART_VALUE_NAME = 'SubAlchemy';
/** HKCU Run key (per-user, no admin). */
export const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
/** LaunchAgent label / plist file stem. */
export const DARWIN_LABEL = 'com.texugo7badger.subalchemy';
/** Boot arguments: hidden background process with tray, never a browser. */
export const AUTOSTART_ARGS = ['--background', '--tray', '--no-open'] as const;

export interface FileForOptions {
  /** Absolute path to the installed binary. Defaults to process.execPath. */
  binaryPath?: string;
  /** Optional icon path; written to the Linux desktop entry only when present. */
  iconPath?: string;
  /** Override HOME (tests). Defaults to $HOME then os.homedir(). */
  home?: string;
  /** Override XDG_CONFIG_HOME (tests). Defaults to $XDG_CONFIG_HOME. */
  configHome?: string;
}

export interface AutostartFile {
  path: string;
  content: string;
}

/** bun, bun.exe, /home/x/.bun/bin/bun, C:\bun\bun.exe — but not "subalchemy". */
export function isBunInterpreter(execPath: string): boolean {
  const name = execPath.split(/[\\/]/).pop() ?? execPath;
  return /^bun(\.exe)?$/i.test(name);
}

function homeFor(options: FileForOptions): string {
  const home = options.home ?? process.env.HOME ?? homedir();
  return home.length > 0 ? home : homedir();
}

function linuxAutostartDir(options: FileForOptions): string {
  const xdg = options.configHome ?? process.env.XDG_CONFIG_HOME;
  const base = xdg && xdg.trim().length > 0 ? xdg.trim() : join(homeFor(options), '.config');
  return join(base, 'autostart');
}

export function linuxEntryPath(options: FileForOptions = {}): string {
  return join(linuxAutostartDir(options), `${PROCESS_NAME}.desktop`);
}

export function darwinPlistPath(options: FileForOptions = {}): string {
  return join(homeFor(options), 'Library', 'LaunchAgents', `${DARWIN_LABEL}.plist`);
}

export function windowsValuePath(): string {
  return `${RUN_KEY}\\${AUTOSTART_VALUE_NAME}`;
}

function windowsQuote(path: string): string {
  return `"${path}"`;
}

function windowsValueData(binaryPath: string): string {
  return `${windowsQuote(binaryPath)} ${AUTOSTART_ARGS.join(' ')}`;
}

/** [Desktop Entry] body for XDG autostart. Deterministic; golden-tested. */
export function linuxDesktopEntry(binaryPath: string, iconPath?: string): string {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=SubAlchemy',
    'Comment=Local subtitle server for Stremio',
    `Exec=${binaryPath} ${AUTOSTART_ARGS.join(' ')}`,
  ];
  if (iconPath) lines.push(`Icon=${iconPath}`);
  lines.push('Terminal=false', 'X-GNOME-Autostart-enabled=true', 'NoDisplay=true');
  return `${lines.join('\n')}\n`;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** LaunchAgent plist. RunAtLoad true, KeepAlive false; deterministic. */
export function darwinPlist(binaryPath: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${DARWIN_LABEL}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${xmlEscape(binaryPath)}</string>`,
    ...AUTOSTART_ARGS.map((arg) => `    <string>${arg}</string>`),
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <false/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/**
 * The payload for a platform: the path we would own and its exact content.
 * Windows has no file — `path` is the registry value path and `content` is the
 * value data. Exported for golden tests.
 */
export function fileFor(platform: AutostartPlatform, options: FileForOptions = {}): AutostartFile {
  const binaryPath = options.binaryPath ?? process.execPath;
  if (platform === 'linux') {
    return {
      path: linuxEntryPath(options),
      content: linuxDesktopEntry(binaryPath, options.iconPath),
    };
  }
  if (platform === 'darwin') {
    return { path: darwinPlistPath(options), content: darwinPlist(binaryPath) };
  }
  return { path: windowsValuePath(), content: windowsValueData(binaryPath) };
}

export type WindowsRegKind = 'add' | 'delete' | 'query';

/**
 * Exact argv for reg.exe — array form is what we execute, so tests can lock
 * the command without quoting ambiguity. Only value "SubAlchemy" is touched.
 */
export function windowsRegArgs(kind: WindowsRegKind, binaryPath = process.execPath): string[] {
  if (kind === 'add') {
    return [
      'add', RUN_KEY,
      '/v', AUTOSTART_VALUE_NAME,
      '/t', 'REG_SZ',
      '/d', windowsValueData(binaryPath),
      '/f',
    ];
  }
  if (kind === 'delete') {
    return ['delete', RUN_KEY, '/v', AUTOSTART_VALUE_NAME, '/f'];
  }
  return ['query', RUN_KEY, '/v', AUTOSTART_VALUE_NAME];
}

/** Human-readable command line for logs/evidence (argv joined by spaces). */
export function windowsRegCommand(binaryPath: string): string {
  return ['reg.exe', ...windowsRegArgs('add', binaryPath)].join(' ');
}

function devMode(): AutostartResult {
  return { supported: false, enabled: false, path: null, reason: 'dev-mode' };
}

function unknownPlatform(): AutostartResult {
  return { supported: false, enabled: false, path: null, reason: 'unknown-platform' };
}

function resolveIcon(binaryPath: string, iconPath?: string): string | undefined {
  if (iconPath && existsSync(iconPath)) return iconPath;
  const dir = dirname(binaryPath);
  for (const candidate of ['subalchemy.png', 'icon.png', 'subalchemy.svg']) {
    const full = join(dir, candidate);
    if (existsSync(full)) return full;
  }
  return undefined;
}

function run(command: string[]): number {
  try {
    const result = Bun.spawnSync(command, { stdout: 'ignore', stderr: 'ignore' });
    return result.exitCode ?? 1;
  } catch {
    return 1;
  }
}

function uid(): number {
  return typeof process.getuid === 'function' ? process.getuid() : 501;
}

/**
 * Read current state without writing anything.
 * Never claims supported on a dev server: the UI needs the honest reason.
 */
export function status(installPath?: string): AutostartResult {
  const binaryPath = installPath ?? process.execPath;
  if (isBunInterpreter(binaryPath)) return devMode();

  const platform = process.platform;
  if (platform === 'linux') {
    const path = linuxEntryPath();
    return { supported: true, enabled: existsSync(path), path };
  }
  if (platform === 'win32') {
    const path = windowsValuePath();
    const code = run(['reg.exe', ...windowsRegArgs('query', binaryPath)]);
    return { supported: true, enabled: code === 0, path };
  }
  if (platform === 'darwin') {
    const path = darwinPlistPath();
    return { supported: true, enabled: existsSync(path), path };
  }
  return unknownPlatform();
}

/**
 * Opt in. Idempotent: re-running rewrites our own entry with the current path.
 * Returns the state *after* the write, so callers never guess.
 */
export function enable(installPath?: string, options: { iconPath?: string } = {}): AutostartResult {
  const binaryPath = installPath ?? process.execPath;
  if (isBunInterpreter(binaryPath)) return devMode();

  const platform = process.platform;
  try {
    if (platform === 'linux') {
      const file = fileFor('linux', {
        binaryPath,
        iconPath: resolveIcon(binaryPath, options.iconPath),
      });
      mkdirSync(dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.content, { encoding: 'utf8', mode: 0o644 });
      return status(installPath);
    }
    if (platform === 'win32') {
      const code = run(['reg.exe', ...windowsRegArgs('add', binaryPath)]);
      if (code !== 0) {
        return { supported: true, enabled: false, path: windowsValuePath(), reason: 'write-failed' };
      }
      return status(installPath);
    }
    if (platform === 'darwin') {
      const file = fileFor('darwin', { binaryPath });
      mkdirSync(dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.content, { encoding: 'utf8', mode: 0o644 });
      // Best effort — the plist is the source of truth for login items.
      run(['launchctl', 'bootstrap', `gui/${uid()}`, file.path]);
      return status(installPath);
    }
  } catch {
    return { supported: true, enabled: false, path: null, reason: 'write-failed' };
  }
  return unknownPlatform();
}

/**
 * Opt out. Removes only our own entry; never another app's autostart line.
 * Returns the state *after* the removal.
 */
export function disable(installPath?: string): AutostartResult {
  const binaryPath = installPath ?? process.execPath;
  if (isBunInterpreter(binaryPath)) return devMode();

  const platform = process.platform;
  try {
    if (platform === 'linux') {
      rmSync(linuxEntryPath(), { force: true });
      return status(installPath);
    }
    if (platform === 'win32') {
      run(['reg.exe', ...windowsRegArgs('delete', binaryPath)]);
      return status(installPath);
    }
    if (platform === 'darwin') {
      const path = darwinPlistPath();
      run(['launchctl', 'bootout', `gui/${uid()}`, path]);
      rmSync(path, { force: true });
      return status(installPath);
    }
  } catch {
    return { supported: true, enabled: false, path: null, reason: 'write-failed' };
  }
  return unknownPlatform();
}

/**
 * Route adapter used by GET /api/system/status. The env is accepted for
 * symmetry with other probes but carries no autostart override today.
 */
export function getAutostartStatus(_env?: unknown): AutostartResult {
  return status();
}
