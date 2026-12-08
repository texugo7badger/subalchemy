/**
 * Tray runtime contract.
 *
 * Pure checks (helper names, embed map, GNOME/appindicator reasoning, menu)
 * run everywhere. The extraction test proves the embedded helper lands at
 * DATA_DIR/traybin with 0755 and that a corrupt cache is replaced. The
 * fallback test proves startTray answers with a reason instead of throwing.
 * The integration test only starts a real native tray when DISPLAY or
 * WAYLAND_DISPLAY exists, and records either `running` or a reason — a CI
 * with no GUI must stay green.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EMBEDDED_TRAY_HELPERS,
  EMBEDDED_TRAY_ICONS,
} from '../src/generated/tray';
import {
  buildTrayMenu,
  clipboardCommands,
  ensureTrayHelper,
  getTrayStatus,
  gnomeAppindicatorReason,
  hasDisplay,
  resetTrayStatus,
  startTray,
  trayHelperFile,
  tvManifestUrl,
  TRAY_MENU,
  TRAY_SEPARATOR,
  TrayUnavailable,
} from '../src/runtime/tray';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'subalchemy-tray-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('helper resolution (pure)', () => {
  test('maps each supported platform to the systray2 file name', () => {
    expect(trayHelperFile('linux')).toBe('tray_linux_release');
    expect(trayHelperFile('darwin')).toBe('tray_darwin_release');
    expect(trayHelperFile('win32')).toBe('tray_windows_release.exe');
    expect(trayHelperFile('freebsd')).toBeNull();
  });

  test('embed map carries exactly three platform entries with real bytes', () => {
    expect(Object.keys(EMBEDDED_TRAY_HELPERS).sort()).toEqual(['darwin', 'linux', 'win32']);
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const entry = EMBEDDED_TRAY_HELPERS[platform];
      expect(entry.name).toBe(trayHelperFile(platform)!);
      expect(entry.base64.length).toBeGreaterThan(0);
      expect(entry.size).toBeGreaterThan(0);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(EMBEDDED_TRAY_ICONS.png.size).toBeGreaterThan(0);
    expect(EMBEDDED_TRAY_ICONS.ico.size).toBeGreaterThan(0);
  });
});

describe('helper extraction', () => {
  test('writes the embedded helper to DATA_DIR/traybin with 0755 and verifies it', async () => {
    const dataDir = tempDir();
    const resolution = await ensureTrayHelper({
      dataDir,
      platform: 'linux',
      execPath: join(dataDir, 'missing', 'subalchemy'),
    });
    const file = trayHelperFile('linux')!;
    expect(resolution.path).toBe(join(dataDir, 'traybin', file));
    expect(resolution.source).toBe('embedded');
    expect(existsSync(resolution.path)).toBe(true);
    expect(statSync(resolution.path).size).toBe(EMBEDDED_TRAY_HELPERS.linux.size);
    if (process.platform !== 'win32') {
      expect(statSync(resolution.path).mode & 0o777).toBe(0o755);
    }

    // A truncated cache must be replaced, not trusted.
    writeFileSync(resolution.path, 'broken');
    const repaired = await ensureTrayHelper({ dataDir, platform: 'linux', execPath: join(dataDir, 'nope') });
    expect(repaired.source).toBe('embedded');
    expect(readFileSync(repaired.path).byteLength).toBe(EMBEDDED_TRAY_HELPERS.linux.size);
  });

  test('a missing helper raises TrayUnavailable instead of crashing', async () => {
    const empty = {
      linux: { name: 'tray_linux_release', base64: '', sha256: '', size: 0 },
      darwin: { name: 'tray_darwin_release', base64: '', sha256: '', size: 0 },
      win32: { name: 'tray_windows_release.exe', base64: '', sha256: '', size: 0 },
    };
    await expect(
      ensureTrayHelper({ dataDir: tempDir(), platform: 'linux', execPath: '/nonexistent/subalchemy', embedded: empty }),
    ).rejects.toBeInstanceOf(TrayUnavailable);
  });
});

describe('fallback never throws', () => {
  test('headless host returns a reason and keeps supported sane', async () => {
    resetTrayStatus();
    const handle = await startTray({
      port: 7777,
      dataDir: tempDir(),
      onQuit: () => undefined,
      platform: 'linux',
      env: {},
      execPath: '/nonexistent/subalchemy',
    });
    expect(handle.status.running).toBe(false);
    expect(handle.status.reason).toBe('headless');
    expect(getTrayStatus().reason).toBe('headless');
    handle.stop();
  });

  test('missing embedded helper returns missing-helper without throwing', async () => {
    resetTrayStatus();
    const empty = {
      linux: { name: 'tray_linux_release', base64: '', sha256: '', size: 0 },
      darwin: { name: 'tray_darwin_release', base64: '', sha256: '', size: 0 },
      win32: { name: 'tray_windows_release.exe', base64: '', sha256: '', size: 0 },
    };
    const handle = await startTray({
      port: 7777,
      dataDir: tempDir(),
      onQuit: () => undefined,
      platform: 'linux',
      env: { DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'KDE' },
      execPath: '/nonexistent/subalchemy',
      embedded: empty,
      loader: async () => {
        throw new Error('must not load');
      },
    });
    expect(handle.status.running).toBe(false);
    expect(handle.status.reason).toBe('missing-helper');
    handle.stop();
  });
});

describe('GNOME appindicator detection (pure)', () => {
  test('GNOME without the extension is named; with it, null', () => {
    expect(gnomeAppindicatorReason('ubuntu:GNOME', [])).toBe('gnome-appindicator-missing');
    expect(gnomeAppindicatorReason('ubuntu:GNOME', ['ubuntu-appindicators@ubuntu.com'])).toBeNull();
    expect(gnomeAppindicatorReason('KDE', [])).toBeNull();
    expect(gnomeAppindicatorReason(undefined, [])).toBeNull();
  });

  test('display and clipboard probe tables are platform-shaped', () => {
    expect(hasDisplay('linux', {})).toBe(false);
    expect(hasDisplay('linux', { WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
    expect(hasDisplay('win32', {})).toBe(true);
    expect(clipboardCommands('darwin')[0]).toEqual(['pbcopy']);
    expect(clipboardCommands('linux').map((cmd) => cmd[0])).toContain('wl-copy');
  });
});

describe('menu and TV address', () => {
  test('menu order, titles and autostart check state are stable', () => {
    const menu = buildTrayMenu('/tmp/icon.png', { enabled: true, supported: true }, undefined, 'linux');
    expect(menu.items.map((item) => item.title)).toEqual([
      TRAY_MENU.open,
      TRAY_MENU.copyTv,
      'Verificar atualizações',
      TRAY_MENU.autostart,
      TRAY_MENU.status,
      TRAY_SEPARATOR,
      TRAY_MENU.quit,
    ]);
    expect(menu.items[3]?.checked).toBe(true);
    // Updated for icon-only Linux: the label moved out of `title`.
    expect(menu.title).toBe('');
  });

  test('menu title is icon-only on Linux and native on Windows/macOS', () => {
    const icon = '/tmp/icon.png';
    const autostart = { enabled: true, supported: true };
    const linux = buildTrayMenu(icon, autostart, undefined, 'linux');
    expect(linux.title).toBe('');
    expect(linux.tooltip).toBe('SubAlchemy — servidor de legendas');

    for (const platform of ['win32', 'darwin'] as const) {
      const menu = buildTrayMenu(icon, autostart, undefined, platform);
      expect(menu.title).toBe('SubAlchemy');
      expect(menu.tooltip).toBe('SubAlchemy — servidor de legendas');
    }
  });

  test('update item title still reflects availability per platform', () => {
    for (const platform of ['linux', 'win32'] as const) {
      const menu = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: true }, { available: true, latest: '9.9.9' }, platform);
      expect(menu.items[2]?.title).toBe('Atualização disponível: v9.9.9');
      expect(menu.items[3]?.checked).toBe(false);
    }
  });

  test('TV address is a manifest URL', () => {
    const url = tvManifestUrl(7777);
    expect(url.startsWith('http://')).toBe(true);
    expect(url.endsWith('/manifest.json')).toBe(true);
  });
});

const GUI = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);

describe('integration (GUI only)', () => {
  test(
    'starts or records a reason, then stops cleanly',
    async () => {
      if (!GUI) {
        // CI contract: no visible GUI required.
        expect(GUI).toBe(false);
        return;
      }
      resetTrayStatus();
      const infos: string[] = [];
      const handle = await startTray({
        port: 7777,
        dataDir: tempDir(),
        onQuit: () => undefined,
        info: (message) => infos.push(message),
        warn: (message) => infos.push(message),
        readyTimeoutMs: 5_000,
      });
      expect(handle.status.running || typeof handle.status.reason === 'string').toBe(true);
      expect(handle.status.platform).toBe(process.platform);
      handle.stop();
      expect(getTrayStatus().running).toBe(false);
    },
    20_000,
  );
});
