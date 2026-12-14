/**
 * Autostart regression suite — Hono app.request + real filesystem, no network.
 *
 * Locks the opt-in contract:
 *  - default OFF: status() never writes, only reads;
 *  - dev-mode refusal: a bun interpreter is never registered;
 *  - Linux: enable/status/disable round-trip inside a temp HOME;
 *  - Windows: exact reg.exe argv and value data (golden, never executed);
 *  - macOS: exact LaunchAgent plist content (golden, never executed);
 *  - API: POST /api/system/autostart returns 409 + reason when unsupported;
 *  - CLI: pure argv parsing, no spawn.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from '../src/config/env';
import { createLogger } from '../src/logging/logger';
import {
  AUTOSTART_VALUE_NAME,
  RUN_KEY,
  darwinPlistPath,
  disable,
  enable,
  fileFor,
  isBunInterpreter,
  linuxDesktopEntry,
  linuxEntryPath,
  status,
  windowsRegArgs,
  windowsRegCommand,
} from '../src/runtime/autostart';
import { parseArgs, usage } from '../src/runtime/desktop';
import { createApp } from '../src/hono-app';

/** An installed image, never the interpreter. */
const INSTALLED = '/opt/subalchemy/subalchemy';
const isLinux = process.platform === 'linux';

const tempHome = mkdtempSync(join(tmpdir(), 'subalchemy-autostart-'));
const originalHome = process.env.HOME;
const originalXdg = process.env.XDG_CONFIG_HOME;

beforeAll(() => {
  process.env.HOME = tempHome;
  delete process.env.XDG_CONFIG_HOME;
});

afterAll(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  if (originalXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = originalXdg;
  rmSync(tempHome, { recursive: true, force: true });
});

describe('path resolution (pure)', () => {
  test('linux honours HOME and XDG_CONFIG_HOME', () => {
    expect(linuxEntryPath({ home: '/home/ana' })).toBe('/home/ana/.config/autostart/subalchemy.desktop');
    expect(linuxEntryPath({ home: '/home/ana', configHome: '/tmp/xdg' })).toBe('/tmp/xdg/autostart/subalchemy.desktop');
  });

  test('darwin plist lives under ~/Library/LaunchAgents', () => {
    expect(darwinPlistPath({ home: '/Users/ana' })).toBe(
      '/Users/ana/Library/LaunchAgents/com.texugo7badger.subalchemy.plist',
    );
  });

  test('isBunInterpreter only matches the runtime, not the app', () => {
    expect(isBunInterpreter('/home/u/.bun/bin/bun')).toBe(true);
    expect(isBunInterpreter('C:\\Users\\u\\.bun\\bin\\bun.exe')).toBe(true);
    expect(isBunInterpreter('/opt/subalchemy/subalchemy')).toBe(false);
    expect(isBunInterpreter('C:\\SubAlchemy\\subalchemy.exe')).toBe(false);
  });
});

describe('linux desktop entry (golden)', () => {
  test('default entry: no Icon line unless provided', () => {
    expect(linuxDesktopEntry(INSTALLED)).toBe(
      [
        '[Desktop Entry]',
        'Type=Application',
        'Name=SubAlchemy',
        'Comment=Local subtitle server for Stremio',
        'Exec=/opt/subalchemy/subalchemy --background --tray --no-open',
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        'NoDisplay=true',
        '',
      ].join('\n'),
    );
  });

  test('includes the icon when one is installed', () => {
    const icon = '/opt/subalchemy/subalchemy.png';
    const content = linuxDesktopEntry(INSTALLED, icon);
    expect(content).toContain(`Icon=${icon}`);
    expect(fileFor('linux', { binaryPath: INSTALLED, iconPath: icon }).content).toBe(content);
  });
});

describe('windows Run value (golden)', () => {
  const winBin = 'C:\\Program Files\\SubAlchemy\\subalchemy.exe';

  test('fileFor returns the registry value path and quoted value data', () => {
    const file = fileFor('win32', { binaryPath: winBin });
    expect(file.path).toBe(`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\${AUTOSTART_VALUE_NAME}`);
    expect(file.content).toBe('"C:\\Program Files\\SubAlchemy\\subalchemy.exe" --background --tray --no-open');
  });

  test('add argv touches only the SubAlchemy value under HKCU', () => {
    expect(windowsRegArgs('add', winBin)).toEqual([
      'add',
      RUN_KEY,
      '/v',
      'SubAlchemy',
      '/t',
      'REG_SZ',
      '/d',
      '"C:\\Program Files\\SubAlchemy\\subalchemy.exe" --background --tray --no-open',
      '/f',
    ]);
    expect(RUN_KEY.startsWith('HKCU\\')).toBe(true);
  });

  test('delete and query argv name exactly one value', () => {
    expect(windowsRegArgs('delete')).toEqual(['delete', RUN_KEY, '/v', 'SubAlchemy', '/f']);
    expect(windowsRegArgs('query')).toEqual(['query', RUN_KEY, '/v', 'SubAlchemy']);
  });

  test('reg command string is stable (no spaces in path)', () => {
    expect(windowsRegCommand('C:\\SubAlchemy\\subalchemy.exe')).toBe(
      'reg.exe add HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run /v SubAlchemy /t REG_SZ ' +
        '/d "C:\\SubAlchemy\\subalchemy.exe" --background --tray --no-open /f',
    );
  });
});

describe('darwin LaunchAgent (golden)', () => {
  const macBin = '/Applications/SubAlchemy.app/Contents/MacOS/subalchemy';

  test('plist content is exact', () => {
    const file = fileFor('darwin', { binaryPath: macBin, home: '/Users/ana' });
    expect(file.path).toBe('/Users/ana/Library/LaunchAgents/com.texugo7badger.subalchemy.plist');
    expect(file.content).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
        '<plist version="1.0">',
        '<dict>',
        '  <key>Label</key>',
        '  <string>com.texugo7badger.subalchemy</string>',
        '  <key>ProgramArguments</key>',
        '  <array>',
        '    <string>/Applications/SubAlchemy.app/Contents/MacOS/subalchemy</string>',
        '    <string>--background</string>',
        '    <string>--tray</string>',
        '    <string>--no-open</string>',
        '  </array>',
        '  <key>RunAtLoad</key>',
        '  <true/>',
        '  <key>KeepAlive</key>',
        '  <false/>',
        '</dict>',
        '</plist>',
        '',
      ].join('\n'),
    );
  });

  test('escapes XML-hostile characters in the path', () => {
    const file = fileFor('darwin', { binaryPath: '/tmp/a&b<c>/subalchemy', home: '/Users/ana' });
    expect(file.content).toContain('<string>/tmp/a&amp;b&lt;c&gt;/subalchemy</string>');
  });
});

describe('dev-mode refusal', () => {
  test('a bun interpreter is never registered', () => {
    for (const bun of ['/home/u/.bun/bin/bun', '/usr/local/bin/bun', 'C:\\bun\\bun.exe']) {
      expect(enable(bun)).toEqual({ supported: false, enabled: false, path: null, reason: 'dev-mode' });
      expect(status(bun)).toEqual({ supported: false, enabled: false, path: null, reason: 'dev-mode' });
      expect(disable(bun)).toEqual({ supported: false, enabled: false, path: null, reason: 'dev-mode' });
    }
  });

  test('process.execPath under bun test reports dev-mode', () => {
    if (!isBunInterpreter(process.execPath)) return;
    const result = status();
    expect(result.supported).toBe(false);
    expect(result.enabled).toBe(false);
    expect(result.reason).toBe('dev-mode');
  });
});

describe('linux integration (temp HOME)', () => {
  test('enable creates the entry, status sees it, disable removes it', () => {
    if (!isLinux) return;
    const entry = linuxEntryPath();
    expect(entry.startsWith(tempHome)).toBe(true);
    rmSync(entry, { force: true });

    const before = status(INSTALLED);
    expect(before).toEqual({ supported: true, enabled: false, path: entry });

    const enabled = enable(INSTALLED);
    expect(enabled).toEqual({ supported: true, enabled: true, path: entry });
    expect(existsSync(entry)).toBe(true);

    const content = readFileSync(entry, 'utf8');
    expect(content).toBe(linuxDesktopEntry(INSTALLED));
    expect(content).toContain('Exec=/opt/subalchemy/subalchemy --background --tray --no-open');
    expect(content).toContain('NoDisplay=true');
    expect(content).toContain('X-GNOME-Autostart-enabled=true');
    expect(content).not.toContain('Icon=');

    // Idempotent: a second enable must not duplicate or corrupt anything.
    expect(enable(INSTALLED).enabled).toBe(true);
    expect(readFileSync(entry, 'utf8')).toBe(content);

    expect(status(INSTALLED).enabled).toBe(true);

    const disabled = disable(INSTALLED);
    expect(disabled).toEqual({ supported: true, enabled: false, path: entry });
    expect(existsSync(entry)).toBe(false);

    // Idempotent: disabling when absent is still a clean "off".
    expect(disable(INSTALLED).enabled).toBe(false);
  });

  test('enable picks up an icon sitting beside the binary', () => {
    if (!isLinux) return;
    const binDir = join(tempHome, 'bin');
    const binary = join(binDir, 'subalchemy');
    const icon = join(binDir, 'subalchemy.png');
    rmSync(linuxEntryPath(), { force: true });
    // Fake installed layout: only the icon needs to exist for resolution.
    mkdirSync(binDir, { recursive: true });
    writeFileSync(icon, 'not-a-real-png');
    writeFileSync(binary, '');
    try {
      const result = enable(binary);
      expect(result.enabled).toBe(true);
      expect(readFileSync(result.path as string, 'utf8')).toContain(`Icon=${icon}`);
    } finally {
      disable(binary);
      rmSync(icon, { force: true });
      rmSync(binary, { force: true });
    }
  });
});

describe('POST /api/system/autostart', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'subalchemy-autostart-api-'));
  const env = loadEnv({ mode: 'desktop', port: 7777, dataDir, lan: false, openBrowser: false });
  const { app } = createApp(
    { ...env, host: '127.0.0.1', logLevel: 'silent' },
    { startedAt: Date.now(), runtime: 'bun' },
    createLogger('silent'),
  );

  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

  async function post(body: string): Promise<{ res: Response; json: Record<string, unknown> }> {
    const res = await app.request('/api/system/autostart', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body,
    });
    return { res, json: (await res.json()) as Record<string, unknown> };
  }

  test('409 + reason when the runtime is bun (dev-mode)', async () => {
    const { res, json } = await post(JSON.stringify({ enabled: true }));
    expect(res.status).toBe(409);
    expect(json.error).toBe('unsupported');
    expect(json.supported).toBe(false);
    expect(json.reason).toBe('dev-mode');
  });

  test('disable is refused the same way', async () => {
    const { res, json } = await post(JSON.stringify({ enabled: false }));
    expect(res.status).toBe(409);
    expect(json.reason).toBe('dev-mode');
  });

  test('400 on a malformed body, without writing anything', async () => {
    for (const body of ['{}', 'not-json', JSON.stringify({ enabled: 'yes' })]) {
      const { res, json } = await post(body);
      expect(res.status).toBe(400);
      expect(json.error).toBe('invalid_body');
    }
  });

  test('GET /api/system/status exposes the real autostart field', async () => {
    const res = await app.request('/api/system/status');
    const body = (await res.json()) as { autostart: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(body.autostart.supported).toBe(false);
    expect(body.autostart.reason).toBe('dev-mode');
    expect(body.autostart.path).toBeNull();
  });
});

describe('CLI argv parsing (pure, no spawn)', () => {
  test('autostart flags are parsed', () => {
    expect(parseArgs(['--autostart'])).toMatchObject({ autostart: true, noAutostart: false, autostartStatus: false });
    expect(parseArgs(['--no-autostart'])).toMatchObject({ autostart: false, noAutostart: true });
    expect(parseArgs(['--autostart-status'])).toMatchObject({ autostart: false, autostartStatus: true });
  });

  test('--install-path is captured', () => {
    expect(parseArgs(['--autostart', '--install-path', '/opt/subalchemy/subalchemy']).installPath).toBe(
      '/opt/subalchemy/subalchemy',
    );
  });

  test('existing flags keep working', () => {
    expect(parseArgs([])).toMatchObject({ help: false, version: false, lan: false, localOnly: false, server: false });
    expect(parseArgs(['--local-only', '--no-open', '--port', '8080'])).toMatchObject({
      localOnly: true,
      noOpen: true,
      port: 8080,
    });
  });

  test('mutually exclusive modes and missing values are rejected', () => {
    expect(() => parseArgs(['--autostart', '--no-autostart'])).toThrow();
    expect(() => parseArgs(['--autostart', '--autostart-status'])).toThrow();
    expect(() => parseArgs(['--install-path'])).toThrow();
    expect(() => parseArgs(['--lan', '--local-only'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow();
  });

  test('--help lists the autostart flags', () => {
    const text = usage();
    expect(text).toContain('--autostart');
    expect(text).toContain('--no-autostart');
    expect(text).toContain('--autostart-status');
    expect(text).toContain('--install-path');
  });
});
