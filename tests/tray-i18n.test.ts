/**
 * Tray localization contract.
 *
 * The tray must speak the UI language the browser persisted (pt-BR default,
 * English explicit). These tests lock: pt-BR/en labels + tooltips, menu order
 * and separator, slot-based click routing that survives a locale change, and
 * the `ui-lang.json` round-trip under `dataDir`.
 */

import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildTrayMenu,
  localizeTrayMenu,
  traySlotForTitle,
  TRAY_SEPARATOR,
  TRAY_SLOTS,
} from '../src/runtime/tray';
import {
  DEFAULT_UI_LOCALE,
  onUiLocaleChange,
  readUiLocale,
  setUiLocale,
  uiLangPath,
  writeUiLocale,
} from '../src/runtime/uiLang';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'subalchemy-uilang-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('tray menu localization', () => {
  test('pt-BR is the product default and carries the exact three labels', () => {
    const menu = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: true }, 'linux', 'pt-BR');
    expect(menu.items.map((item) => item.title)).toEqual([
      'Abrir SubAlchemy',
      'Iniciar com o PC',
      TRAY_SEPARATOR,
      'Sair',
    ]);
    expect(menu.items[TRAY_SLOTS.open]?.tooltip).toBe('Abrir a configuração do SubAlchemy');
    expect(menu.items[TRAY_SLOTS.autostart]?.tooltip).toBe('Ligar ou desligar o início com o PC');
    expect(menu.items[TRAY_SLOTS.quit]?.tooltip).toBe('Sair do SubAlchemy');
    expect(menu.items[TRAY_SLOTS.autostart]?.checked).toBe(false);
  });

  test('English keeps the current labels and tooltips', () => {
    const menu = buildTrayMenu('/tmp/icon.png', { enabled: true, supported: true }, 'win32', 'en');
    expect(menu.items.map((item) => item.title)).toEqual([
      'Open SubAlchemy',
      'Start with PC',
      TRAY_SEPARATOR,
      'Quit',
    ]);
    expect(menu.items[TRAY_SLOTS.open]?.tooltip).toBe('Open the SubAlchemy configuration');
    expect(menu.items[TRAY_SLOTS.autostart]?.tooltip).toBe('Turn autostart with the PC on or off');
    expect(menu.items[TRAY_SLOTS.quit]?.tooltip).toBe('Quit SubAlchemy');
    expect(menu.items[TRAY_SLOTS.autostart]?.checked).toBe(true);
  });

  test('order, separator and checked state hold in both locales', () => {
    for (const locale of ['pt-BR', 'en'] as const) {
      const menu = buildTrayMenu('/tmp/icon.png', { enabled: true, supported: true }, 'linux', locale);
      expect(menu.items).toHaveLength(4);
      expect(menu.items[TRAY_SLOTS.separator]?.title).toBe(TRAY_SEPARATOR);
      expect(menu.items[TRAY_SLOTS.separator]?.enabled).toBe(false);
      expect(menu.items[TRAY_SLOTS.autostart]?.checked).toBe(true);
      // Icon-only Linux title + fixed product tagline, unchanged by locale.
      expect(menu.title).toBe('');
      expect(menu.tooltip).toBe('SubAlchemy — servidor de legendas');
    }
  });

  test('an unsupported autostart reason is localized too', () => {
    const pt = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: false, reason: 'dev-mode' }, 'linux', 'pt-BR');
    expect(pt.items[TRAY_SLOTS.autostart]?.tooltip).toBe('Iniciar com o PC: indisponível em builds de desenvolvimento');
    const en = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: false, reason: 'dev-mode' }, 'linux', 'en');
    expect(en.items[TRAY_SLOTS.autostart]?.tooltip).toBe('Start with PC: unavailable in development builds');
  });
});

describe('click routing survives a locale change', () => {
  test('resolves by slot, not by a fixed literal', () => {
    const menu = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: true }, 'linux', 'pt-BR');
    expect(traySlotForTitle(menu.items, 'Abrir SubAlchemy')).toBe('open');
    expect(traySlotForTitle(menu.items, 'Iniciar com o PC')).toBe('autostart');
    expect(traySlotForTitle(menu.items, 'Sair')).toBe('quit');
    expect(traySlotForTitle(menu.items, TRAY_SEPARATOR)).toBeNull();

    // Language switches while the tray is live (same menu object re-labelled).
    localizeTrayMenu(menu, 'en', { enabled: true, supported: true });
    expect(traySlotForTitle(menu.items, 'Open SubAlchemy')).toBe('open');
    expect(traySlotForTitle(menu.items, 'Start with PC')).toBe('autostart');
    expect(traySlotForTitle(menu.items, 'Quit')).toBe('quit');
    // The stale pt-BR titles no longer resolve to an action.
    expect(traySlotForTitle(menu.items, 'Abrir SubAlchemy')).toBeNull();
    expect(traySlotForTitle(menu.items, 'Sair')).toBeNull();
  });

  test('autostart lookup after a locale change still hits slot 1', () => {
    const menu = buildTrayMenu('/tmp/icon.png', { enabled: false, supported: true }, 'linux', 'pt-BR');
    localizeTrayMenu(menu, 'en', { enabled: true, supported: true });
    const item = menu.items[TRAY_SLOTS.autostart];
    expect(item?.title).toBe('Start with PC');
    expect(item?.checked).toBe(true);
    expect(traySlotForTitle(menu.items, item?.title ?? '')).toBe('autostart');

    localizeTrayMenu(menu, 'pt-BR', { enabled: false, supported: true });
    expect(menu.items[TRAY_SLOTS.autostart]?.title).toBe('Iniciar com o PC');
    expect(menu.items[TRAY_SLOTS.autostart]?.checked).toBe(false);
  });
});

describe('ui-lang.json store', () => {
  test('defaults to pt-BR when absent', () => {
    expect(DEFAULT_UI_LOCALE).toBe('pt-BR');
    expect(readUiLocale(tempDir())).toBe('pt-BR');
  });

  test('round-trips { locale } and defaults on corrupt content', () => {
    const dir = tempDir();
    expect(writeUiLocale(dir, 'en')).toBe(true);
    expect(JSON.parse(readFileSync(uiLangPath(dir), 'utf8'))).toEqual({ locale: 'en' });
    expect(readUiLocale(dir)).toBe('en');

    writeFileSync(uiLangPath(dir), 'not json');
    expect(readUiLocale(dir)).toBe('pt-BR');

    writeFileSync(uiLangPath(dir), JSON.stringify({ locale: 'xx' }));
    expect(readUiLocale(dir)).toBe('pt-BR');
  });

  test('setUiLocale notifies listeners only on a real change', () => {
    const dir = tempDir();
    const seen: Array<[string, string]> = [];
    const off = onUiLocaleChange((locale, dataDir) => seen.push([locale, dataDir]));
    try {
      expect(setUiLocale(dir, 'en')).toBe(true);
      expect(readUiLocale(dir)).toBe('en');
      // Re-selecting the same locale is not a tray-visible change.
      expect(setUiLocale(dir, 'en')).toBe(true);
      expect(seen).toEqual([['en', dir]]);
      expect(setUiLocale(dir, 'pt-BR')).toBe(true);
      expect(seen).toEqual([['en', dir], ['pt-BR', dir]]);
    } finally {
      off();
    }
  });

  test('an unwritable data dir fails soft', () => {
    const dir = tempDir();
    const notADir = join(dir, 'blocker');
    writeFileSync(notADir, 'x');
    expect(writeUiLocale(notADir, 'en')).toBe(false);
    expect(setUiLocale(notADir, 'en')).toBe(false);
    expect(readUiLocale(notADir)).toBe('pt-BR');
  });
});
