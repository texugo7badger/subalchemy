/**
 * System tray runtime — the icon that keeps SubAlchemy alive without a
 * terminal, plus the status the HTTP surface reports back.
 *
 * Design:
 *  - The tray helper (systray2 native binary) is embedded as base64 by
 *    scripts/embed-tray.ts. At boot we materialise it into
 *    DATA_DIR/traybin/<name> with mode 0755 and verify size + sha256 before
 *    handing it to systray2. An installer-shipped traybin/ next to the
 *    executable wins as the byte source; otherwise the embedded copy is used.
 *  - systray2 resolves its helper relative to the process CWD (`./traybin`),
 *    so the directory is entered only for the duration of `ready()` and
 *    restored immediately afterwards.
 *  - The menu is real and localized from the persisted UI choice
 *    (runtime/uiLang.ts, pt-BR default): open configure, toggle autostart,
 *    quit. Routing is by menu slot, so a language change cannot break clicks.
 *    Nothing here logs keys or URLs with credentials.
 *  - Failure is never fatal. Every early exit returns a TrayHandle whose
 *    `status` carries `{ supported, running, reason }`; the server keeps
 *    serving Stremio/TV while no icon exists. We log exactly one warning.
 *  - GNOME: Ubuntu's appindicator bridge is required. If
 *    XDG_CURRENT_DESKTOP contains GNOME and no appindicator extension is
 *    present, the reason is `gnome-appindicator-missing` and the operator is
 *    told to install/enable ubuntu-appindicators (or the AppIndicator
 *    extension) — the process still runs.
 *
 * State lives here (`getTrayStatus`/`setTrayStatus`) and is read by
 * routes/system.ts, so there is no import cycle: tray -> autostart/lan/
 * openBrowser, routes -> tray.
 */

import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { status as autostartStatus, disable as disableAutostart, enable as enableAutostart } from './autostart';
import {
  EMBEDDED_TRAY_HELPERS,
  EMBEDDED_TRAY_ICONS,
  type EmbeddedTrayHelper,
} from '../generated/tray';
import { openBrowser } from './openBrowser';
import { onUiLocaleChange, readUiLocale, type UiLocale } from './uiLang';

/* ------------------------------------------------------------------ state */

export type TrayRuntimePlatform = 'linux' | 'darwin' | 'win32';

/** The three answers the UI needs; reason is null only while healthy. */
export interface TrayStatus {
  /** Tray is possible on this platform/desktop (display + helper + indicator). */
  supported: boolean;
  /** systray2 reported ready and the icon is live. */
  running: boolean;
  /** short machine token: headless, missing-helper, gnome-appindicator-missing... */
  reason: string | null;
  platform: string;
  /** Extracted helper path, surfaced for diagnostics only. */
  helper: string | null;
  /** Where the helper bytes came from: installer | cache | embedded. */
  source?: string;
}

let trayStatus: TrayStatus = {
  supported: false,
  running: false,
  reason: 'not-started',
  platform: process.platform,
  helper: null,
};

export function getTrayStatus(): TrayStatus {
  return { ...trayStatus };
}

export function setTrayStatus(next: Partial<TrayStatus>): TrayStatus {
  trayStatus = { ...trayStatus, ...next };
  return getTrayStatus();
}

/** Test/CLI seam: forget a previous run without touching a live tray. */
export function resetTrayStatus(): TrayStatus {
  return setTrayStatus({ supported: false, running: false, reason: 'not-started', helper: null, source: undefined });
}

/* --------------------------------------------------------------- helpers */

/** Exact file name systray2 2.1.4 expects inside traybin/. */
export function trayHelperFile(platform: string): string | null {
  switch (platform) {
    case 'linux':
      return 'tray_linux_release';
    case 'darwin':
      return 'tray_darwin_release';
    case 'win32':
      return 'tray_windows_release.exe';
    default:
      return null;
  }
}

export function trayBinDir(dataDir: string): string {
  return join(dataDir, 'traybin');
}

type Platform = 'linux' | 'darwin' | 'win32';
type HelperMap = Record<Platform, EmbeddedTrayHelper>;
type IconMap = { png: { base64: string; sha256: string; size: number }; ico: { base64: string; sha256: string; size: number } };

interface EmbedInput {
  embedded?: HelperMap;
  icons?: IconMap;
}

function helperBytes(platform: Platform, input: EmbedInput): EmbeddedTrayHelper {
  const map = input.embedded ?? (EMBEDDED_TRAY_HELPERS as unknown as HelperMap);
  return map[platform];
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function matches(bytes: Buffer, expected?: EmbeddedTrayHelper): boolean {
  if (bytes.byteLength === 0) return false;
  if (!expected || expected.size === 0 || !expected.sha256) return true;
  return bytes.byteLength === expected.size && sha256(bytes) === expected.sha256;
}

function writeAtomic(path: string, bytes: Buffer, mode: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, bytes, { mode });
  try {
    renameSync(tmp, path);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // Best effort; the caller reports the failure.
    }
    throw error;
  }
  try {
    chmodSync(path, mode);
  } catch {
    // Windows ignores POSIX modes; the .exe still runs.
  }
}

export interface HelperResolution {
  path: string;
  source: 'installer' | 'cache' | 'embedded';
  size: number;
  sha256: string;
}

/**
 * Materialise the platform helper in DATA_DIR/traybin and prove its bytes.
 * Order: installer traybin/ next to the executable -> existing verified cache
 * -> embedded base64. Throws a TrayUnavailable when every source is absent.
 */
export async function ensureTrayHelper(opts: {
  dataDir: string;
  platform: string;
  execPath?: string;
  embedded?: HelperMap;
}): Promise<HelperResolution> {
  const name = trayHelperFile(opts.platform);
  if (!name || opts.platform === 'other') throw new TrayUnavailable('unsupported-platform');
  const platform = opts.platform as Platform;
  const input: EmbedInput = { embedded: opts.embedded };
  const expected = helperBytes(platform, input);
  const target = join(trayBinDir(opts.dataDir), name);

  const installer = join(dirname(opts.execPath ?? process.execPath), 'traybin', name);
  if (existsSync(installer)) {
    const bytes = readFileSync(installer);
    // With an embedded checksum, the installer copy must match it. Without
    // one (packager-supplied embed map), a non-empty file is the contract.
    const usable = expected && expected.size > 0 ? matches(bytes, expected) : bytes.byteLength > 0;
    if (usable) {
      if (installer !== target) writeAtomic(target, bytes, 0o755);
      return { path: target, source: 'installer', size: bytes.byteLength, sha256: sha256(bytes) };
    }
  }

  if (existsSync(target)) {
    const bytes = readFileSync(target);
    if (matches(bytes, expected)) {
      try {
        chmodSync(target, 0o755);
      } catch {
        // See writeAtomic.
      }
      return { path: target, source: 'cache', size: bytes.byteLength, sha256: sha256(bytes) };
    }
  }

  if (!expected || expected.size === 0 || !expected.base64) throw new TrayUnavailable('missing-helper');
  const bytes = Buffer.from(expected.base64, 'base64');
  if (!matches(bytes, expected)) throw new TrayUnavailable('helper-corrupt');
  writeAtomic(target, bytes, 0o755);

  // Read back: a filesystem that silently truncated the helper must not be
  // handed to systray2.
  const written = readFileSync(target);
  if (!matches(written, expected)) throw new TrayUnavailable('helper-write-failed');
  return { path: target, source: 'embedded', size: written.byteLength, sha256: sha256(written) };
}

/* ------------------------------------------------------------------ icons */

const PNG_NAME = 'icon-32.png';
const ICO_NAME = 'subalchemy.ico';

/** Icon candidates per platform: desktop assets, install dir, data dir. */
export function trayIconCandidates(platform: string, dataDir: string, execPath = process.execPath): string[] {
  const installDir = dirname(execPath);
  const base = join(import.meta.dir, '..', '..', 'desktop', 'icons');
  if (platform === 'win32') {
    return [join(base, 'icon.ico'), join(installDir, ICO_NAME), join(installDir, 'icon.ico'), join(dataDir, ICO_NAME)];
  }
  return [join(base, PNG_NAME), join(installDir, PNG_NAME), join(installDir, 'icon.png'), join(dataDir, PNG_NAME)];
}

export function resolveTrayIcon(opts: {
  platform: string;
  dataDir: string;
  execPath?: string;
  icons?: IconMap;
}): string | null {
  for (const candidate of trayIconCandidates(opts.platform, opts.dataDir, opts.execPath)) {
    try {
      if (existsSync(candidate) && statSync(candidate).size > 0) return candidate;
    } catch {
      // Next candidate.
    }
  }
  const icons = opts.icons ?? (EMBEDDED_TRAY_ICONS as unknown as IconMap);
  const key = opts.platform === 'win32' ? 'ico' : 'png';
  const embedded = icons?.[key];
  if (!embedded || embedded.size === 0 || !embedded.base64) return null;
  const bytes = Buffer.from(embedded.base64, 'base64');
  if (bytes.byteLength === 0) return null;
  const target = join(opts.dataDir, opts.platform === 'win32' ? ICO_NAME : PNG_NAME);
  try {
    writeAtomic(target, bytes, 0o644);
    return target;
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------- desktop */

export function hasDisplay(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  if (platform === 'win32') return true;
  if (platform !== 'linux' && platform !== 'darwin') return false;
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}

const APPINDICATOR = /appindicator|app-indicator/i;

/**
 * Pure core: GNOME without an appindicator extension cannot show a tray icon.
 * Returns the reason token or null when the desktop can host the icon.
 */
export function gnomeAppindicatorReason(desktop: string | undefined, extensions: string[]): string | null {
  const value = (desktop ?? '').toUpperCase();
  if (!value.includes('GNOME')) return null;
  return extensions.some((name) => APPINDICATOR.test(name)) ? null : 'gnome-appindicator-missing';
}

function extensionDirs(env: NodeJS.ProcessEnv): string[] {
  const dirs: string[] = [];
  const dataHome = env.XDG_DATA_HOME?.trim();
  const dataDirs = (env.XDG_DATA_DIRS ?? '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const roots = [dataHome, ...dataDirs].filter((value): value is string => Boolean(value));
  for (const root of roots) dirs.push(join(root, 'gnome-shell', 'extensions'));
  dirs.push(join(env.HOME ?? homedir(), '.local', 'share', 'gnome-shell', 'extensions'));
  return dirs;
}

/** Names of installed appindicator extensions (enabled state needs the shell). */
export function listAppindicatorExtensions(env: NodeJS.ProcessEnv = process.env, dirs = extensionDirs(env)): string[] {
  const found: string[] = [];
  for (const dir of dirs) {
    try {
      for (const entry of readdirSync(dir)) {
        if (APPINDICATOR.test(entry)) found.push(entry);
      }
    } catch {
      // Missing directory: not an error.
    }
  }
  return found;
}

/**
 * Detect the GNOME/appindicator trap. SUBALCHEMY_APPINDICATOR=0|1 overrides
 * the filesystem probe for packagers and tests.
 */
export function detectGnomeReason(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  extensions?: string[],
): string | null {
  if (platform !== 'linux') return null;
  const desktop = env.XDG_CURRENT_DESKTOP ?? env.XDG_SESSION_DESKTOP;
  if (!desktop || !desktop.toUpperCase().includes('GNOME')) return null;
  if (env.SUBALCHEMY_APPINDICATOR === '1') return null;
  if (env.SUBALCHEMY_APPINDICATOR === '0') return 'gnome-appindicator-missing';
  return gnomeAppindicatorReason(desktop, extensions ?? listAppindicatorExtensions(env));
}

/* ------------------------------------------------------------------- menu */

const AUTOSTART_REASONS: Record<UiLocale, Record<string, string>> = {
  'pt-BR': {
    'dev-mode': 'indisponível em builds de desenvolvimento',
    'unknown-platform': 'plataforma não suportada',
    'write-failed': 'falha ao gravar a entrada de início automático',
  },
  en: {
    'dev-mode': 'unavailable in development builds',
    'unknown-platform': 'platform not supported',
    'write-failed': 'failed to write the autostart entry',
  },
};

/**
 * Readable label for an autostart refusal reason, in the given locale.
 * Defaults to English for callers that predate the localization hop.
 */
export function autostartReasonLabel(reason?: string, locale: UiLocale = 'en'): string {
  if (!reason) return locale === 'pt-BR' ? 'indisponível' : 'unavailable';
  return AUTOSTART_REASONS[locale][reason] ?? reason;
}

/**
 * Localized tray copy. The tray follows the UI choice persisted in
 * `ui-lang.json` (pt-BR default); English remains the full second language.
 * Only three actions survive: open configure, toggle autostart, quit.
 */
export interface TrayLabels {
  open: string;
  autostart: string;
  quit: string;
  openTip: string;
  autostartTip: string;
  autostartRefusedTip: (reason: string) => string;
  quitTip: string;
}

export function trayLabels(locale: UiLocale): TrayLabels {
  if (locale === 'en') {
    return {
      open: 'Open SubAlchemy',
      autostart: 'Start with PC',
      quit: 'Quit',
      openTip: 'Open the SubAlchemy configuration',
      autostartTip: 'Turn autostart with the PC on or off',
      autostartRefusedTip: (reason) => `Start with PC: ${reason}`,
      quitTip: 'Quit SubAlchemy',
    };
  }
  return {
    open: 'Abrir SubAlchemy',
    autostart: 'Iniciar com o PC',
    quit: 'Sair',
    openTip: 'Abrir a configuração do SubAlchemy',
    autostartTip: 'Ligar ou desligar o início com o PC',
    autostartRefusedTip: (reason) => `Iniciar com o PC: ${reason}`,
    quitTip: 'Sair do SubAlchemy',
  };
}

/** English constants kept for compatibility; localized copy comes from trayLabels(). */
export const TRAY_MENU = {
  open: 'Open SubAlchemy',
  autostart: 'Start with PC',
  quit: 'Quit',
} as const;

export const TRAY_SEPARATOR = '<SEPARATOR>';

/** Fixed menu slots: a language change can never reorder or alias them. */
export const TRAY_SLOTS = { open: 0, autostart: 1, separator: 2, quit: 3 } as const;

export type TraySlot = 'open' | 'autostart' | 'quit';

/**
 * Click routing by menu slot, never by a specific literal. systray2 reports
 * `action.item.title`; after a locale change the title is the translated one,
 * so the current menu is the source of truth for title -> action.
 */
export function traySlotForTitle(items: readonly TrayItemShape[], title: string): TraySlot | null {
  const index = items.findIndex((item) => item.title === title);
  if (index === TRAY_SLOTS.open) return 'open';
  if (index === TRAY_SLOTS.autostart) return 'autostart';
  if (index === TRAY_SLOTS.quit) return 'quit';
  return null;
}

export interface TrayItemShape {
  title: string;
  tooltip: string;
  enabled?: boolean;
  checked?: boolean;
  /** Set by systray2 at construction; preserved on update-item actions. */
  __id?: number;
}

export function trayAutostartTooltip(
  locale: UiLocale,
  autostart: { supported: boolean; reason?: string },
): string {
  const labels = trayLabels(locale);
  return autostart.supported
    ? labels.autostartTip
    : labels.autostartRefusedTip(autostartReasonLabel(autostart.reason, locale));
}

/**
 * Re-label an existing menu in place (used at build time and on a live locale
 * change). Order, separator, enabled flags and `checked` are preserved.
 */
export function localizeTrayMenu(
  menu: TrayMenuShape,
  locale: UiLocale,
  autostart: { enabled: boolean; supported: boolean; reason?: string },
): void {
  const labels = trayLabels(locale);
  const open = menu.items[TRAY_SLOTS.open];
  if (open) {
    open.title = labels.open;
    open.tooltip = labels.openTip;
  }
  const autostartItem = menu.items[TRAY_SLOTS.autostart];
  if (autostartItem) {
    autostartItem.title = labels.autostart;
    autostartItem.tooltip = trayAutostartTooltip(locale, autostart);
    autostartItem.checked = autostart.enabled;
  }
  const quit = menu.items[TRAY_SLOTS.quit];
  if (quit) {
    quit.title = labels.quit;
    quit.tooltip = labels.quitTip;
  }
}

export interface TrayMenuShape {
  icon: string;
  title: string;
  tooltip: string;
  items: TrayItemShape[];
}

/**
 * Deterministic menu; exported so tests lock titles/order and the check state.
 *
 * The separator is a divider, not an option: it carries `enabled: false` and
 * keeps Quit visually separated from the two actions above it.
 *
 * `platform` is injectable so the icon-only rule is testable off-host. On Linux
 * systray2's `Menu.title` becomes the GNOME AppIndicator label rendered as text
 * beside the icon, so it is empty (icon only); on Windows/macOS the same field
 * is the native hover text, so it keeps the product name.
 */
export function buildTrayMenu(
  icon: string,
  autostart: { enabled: boolean; supported: boolean; reason?: string },
  platform: string = process.platform,
  locale: UiLocale = 'en',
): TrayMenuShape {
  const labels = trayLabels(locale);
  return {
    icon,
    title: platform === 'linux' ? '' : 'SubAlchemy',
    // The product tagline is already pt-BR in every locale by design.
    tooltip: 'SubAlchemy — servidor de legendas',
    items: [
      { title: labels.open, tooltip: labels.openTip, enabled: true },
      {
        title: labels.autostart,
        tooltip: trayAutostartTooltip(locale, autostart),
        enabled: true,
        checked: autostart.enabled,
      },
      { title: TRAY_SEPARATOR, tooltip: '', enabled: false },
      { title: labels.quit, tooltip: labels.quitTip, enabled: true },
    ],
  };
}

/* ------------------------------------------------------------------- URLs */

export function localBase(port: number): string {
  return `http://127.0.0.1:${port}`;
}

export function configureUrl(port: number): string {
  return `${localBase(port)}/configure`;
}

/* ------------------------------------------------------------------ start */

export class TrayUnavailable extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.name = 'TrayUnavailable';
    this.reason = reason;
  }
}

/** Structural view of systray2; keeps the native package out of the type graph. */
interface NativeTray {
  ready(): Promise<void>;
  onClick(listener: (action: { item?: { title?: string } }) => void): unknown;
  sendAction(action: unknown): Promise<unknown> | unknown;
  kill(exitNode?: boolean): Promise<void> | void;
}

type NativeCtor = new (config: unknown) => NativeTray;

export interface TrayOptions {
  port: number;
  dataDir: string;
  /** Graceful close: called by "Quit" after the icon is torn down. */
  onQuit: () => void;
  info?: (message: string) => void;
  warn?: (message: string) => void;
  /** Test seams. */
  platform?: string;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  embedded?: HelperMap;
  icons?: IconMap;
  loader?: () => Promise<unknown>;
  readyTimeoutMs?: number;
}

export interface TrayHandle {
  status: TrayStatus;
  stop(): void;
}

const DEFAULT_READY_TIMEOUT_MS = 5_000;

function loadSystray(): Promise<unknown> {
  // Literal specifier: systray2 is a real dependency, bundled at build time.
  return import('systray2');
}

async function defaultCtor(loader: () => Promise<unknown>): Promise<NativeCtor> {
  const module = (await loader()) as { default?: unknown; SystemTray?: unknown };
  let candidate = module.default ?? module.SystemTray;
  // `bun build --compile` wraps the CJS systray2 module one level deeper than
  // `bun run` does: at runtime `default` is `{ default: SysTray }` instead of
  // `SysTray`. Unwrap the nested namespace so the constructor is found in both
  // the dev and compiled shapes (otherwise the tray dies with `bad-module`).
  if (candidate && typeof candidate !== 'function' && typeof (candidate as { default?: unknown }).default === 'function') {
    candidate = (candidate as { default: unknown }).default;
  }
  if (typeof candidate !== 'function') throw new TrayUnavailable('bad-module');
  return candidate as NativeCtor;
}

/**
 * Start the tray or explain why not. NEVER throws and NEVER takes the server
 * down: the returned handle always carries a status.
 */
export async function startTray(options: TrayOptions): Promise<TrayHandle> {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const note = (message: string): void => options.info?.(message);
  const warn = (message: string): void => options.warn?.(message);

  const unavailable = (reason: string, supported = false): TrayHandle => {
    setTrayStatus({ supported, running: false, reason, platform, helper: getTrayStatus().helper });
    warn(`tray_unavailable ${reason}`);
    return { status: getTrayStatus(), stop: () => undefined };
  };

  const helperName = trayHelperFile(platform);
  if (!helperName) return unavailable('unsupported-platform');

  if (!hasDisplay(platform, env)) return unavailable('headless', true);

  const gnome = detectGnomeReason(platform, env);
  if (gnome) {
    note('tray_hint gnome: instale/habilite a extensão ubuntu-appindicators (AppIndicator) para ver o ícone');
    return unavailable(gnome, false);
  }

  let resolution: HelperResolution;
  try {
    resolution = await ensureTrayHelper({
      dataDir: options.dataDir,
      platform,
      execPath: options.execPath,
      embedded: options.embedded,
    });
  } catch (error) {
    return unavailable(error instanceof TrayUnavailable ? error.reason : 'helper-failed');
  }
  setTrayStatus({ helper: resolution.path, source: resolution.source, platform });

  const icon = resolveTrayIcon({
    platform,
    dataDir: options.dataDir,
    execPath: options.execPath,
    icons: options.icons,
  });
  if (!icon) return unavailable('icon-missing', true);

  let Ctor: NativeCtor;
  try {
    Ctor = await defaultCtor(options.loader ?? loadSystray);
  } catch (error) {
    return unavailable(error instanceof TrayUnavailable ? error.reason : 'module-missing');
  }

  const autostart = autostartStatus(options.execPath);
  // Persisted UI choice (pt-BR default); the tray must speak the app's language.
  let locale: UiLocale = readUiLocale(options.dataDir);
  const menu = buildTrayMenu(icon, autostart, platform, locale);
  let tray: NativeTray;
  let unsubscribeLocale: (() => void) | null = null;

  // systray2 resolves ./traybin relative to CWD; enter DATA_DIR for ready()
  // only, then restore. A failure to chdir simply surfaces as missing-helper.
  const previousCwd = (() => {
    try {
      return process.cwd();
    } catch {
      return null;
    }
  })();
  let moved = false;
  try {
    process.chdir(options.dataDir);
    moved = true;
  } catch {
    moved = false;
  }

  try {
    tray = new Ctor({ menu, debug: false, copyDir: false });

    let quitting = false;
    const quit = async (): Promise<void> => {
      if (quitting) return;
      quitting = true;
      unsubscribeLocale?.();
      unsubscribeLocale = null;
      try {
        await tray.kill(false);
      } catch {
        // Icon teardown is best effort.
      }
      setTrayStatus({ running: false, reason: 'quit' });
      try {
        options.onQuit();
      } catch {
        // The close path is the caller's contract.
      }
      // Requirement: the process must not linger with a dead icon.
      setTimeout(() => process.exit(0), 150);
    };

    const toggleAutostart = async (): Promise<void> => {
      const current = autostartStatus(options.execPath);
      const next = current.enabled ? disableAutostart(options.execPath) : enableAutostart(options.execPath);
      // Slot lookup, not a title literal: a locale change cannot break this.
      const item = menu.items[TRAY_SLOTS.autostart];
      if (item) {
        item.checked = next.enabled;
        item.tooltip = trayAutostartTooltip(locale, next);
        try {
          await tray.sendAction({ type: 'update-item', item });
        } catch {
          // A failed menu refresh is cosmetic; state is already on disk.
        }
      }
    };

    tray.onClick((action) => {
      const title = action?.item?.title ?? '';
      const slot = traySlotForTitle(menu.items, title);
      void (async () => {
        try {
          if (slot === 'open') openBrowser(configureUrl(options.port));
          else if (slot === 'autostart') await toggleAutostart();
          else if (slot === 'quit') await quit();
        } catch (error) {
          note(`tray_click_failed ${title} ${(error as Error).message}`);
        }
      })();
    });

    const timeout = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
    await Promise.race([
      tray.ready(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new TrayUnavailable('ready-timeout')), timeout),
      ),
    ]);

    if (moved && previousCwd) process.chdir(previousCwd);
    setTrayStatus({ supported: true, running: true, reason: null, platform, helper: resolution.path, source: resolution.source });
    note(`tray_ready ${resolution.source} ${resolution.size}B`);

    // Live locale changes re-label the three items in place. Best effort: a
    // failed refresh is cosmetic and must never crash or exit the process.
    unsubscribeLocale = onUiLocaleChange((next, dir) => {
      if (dir !== options.dataDir || next === locale) return;
      locale = next;
      localizeTrayMenu(menu, locale, autostartStatus(options.execPath));
      void (async () => {
        for (const slot of ['open', 'autostart', 'quit'] as const) {
          const item = menu.items[TRAY_SLOTS[slot]];
          if (!item) continue;
          try {
            await tray.sendAction({ type: 'update-item', item });
          } catch {
            // Cosmetic refresh failed; the menu keeps its previous labels.
          }
        }
      })();
    });

    return {
      status: getTrayStatus(),
      stop: () => {
        unsubscribeLocale?.();
        unsubscribeLocale = null;
        setTrayStatus({ running: false, reason: 'stopped' });
        try {
          const pending = tray.kill(false);
          if (pending && typeof (pending as Promise<void>).catch === 'function') {
            void (pending as Promise<void>).catch(() => undefined);
          }
        } catch {
          // Best effort.
        }
      },
    };
  } catch (error) {
    unsubscribeLocale?.();
    unsubscribeLocale = null;
    if (moved && previousCwd) {
      try {
        process.chdir(previousCwd);
      } catch {
        // CWD restore is best effort.
      }
    }
    const reason = error instanceof TrayUnavailable ? error.reason : 'start-failed';
    return unavailable(reason, true);
  }
}
