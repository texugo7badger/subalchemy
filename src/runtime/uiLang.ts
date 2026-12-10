/**
 * Process-readable UI-language store — the bridge between the browser's
 * explicit locale choice and the tray runtime.
 *
 * The browser persists its choice in the `sa_lang` cookie, which is
 * per-browser and invisible to the server process. The tray needs the same
 * answer, so `/` and `/en` write `ui-lang.json` under `env.dataDir` whenever a
 * locale is explicitly chosen (query or the English routes). Never inferred
 * from Accept-Language; default is pt-BR.
 *
 * The file is tiny (`{ "locale": "pt-BR" | "en" }`), written atomically, and
 * every read path is defensive: a missing/corrupt/unwritable store degrades to
 * the default instead of taking the tray or the HTTP surface down.
 *
 * Listeners let a live tray re-label itself when the language changes. This
 * module knows nothing about the tray (no import cycle): tray -> uiLang only.
 */

import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type UiLocale = 'pt-BR' | 'en';

export const DEFAULT_UI_LOCALE: UiLocale = 'pt-BR';

/** File name inside `env.dataDir`; exported so tests/evidence can point at it. */
export const UI_LANG_FILE = 'ui-lang.json';

export function isUiLocale(value: unknown): value is UiLocale {
  return value === 'pt-BR' || value === 'en';
}

export function uiLangPath(dataDir: string): string {
  return join(dataDir, UI_LANG_FILE);
}

/**
 * Persisted locale, or the pt-BR default. A missing file, unreadable file,
 * invalid JSON or unknown locale all resolve to the default — never throw.
 */
export function readUiLocale(dataDir: string): UiLocale {
  try {
    const raw = readFileSync(uiLangPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      const locale = (parsed as { locale?: unknown }).locale;
      if (isUiLocale(locale)) return locale;
    }
  } catch {
    // Missing/corrupt store: default locale.
  }
  return DEFAULT_UI_LOCALE;
}

function writeAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  try {
    renameSync(tmp, path);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // The caller reports the failure.
    }
    throw error;
  }
}

/**
 * Best-effort write. Returns false for an invalid locale or an I/O failure;
 * the caller (HTTP route) must keep serving either way.
 */
export function writeUiLocale(dataDir: string, locale: UiLocale): boolean {
  if (!isUiLocale(locale)) return false;
  try {
    writeAtomic(uiLangPath(dataDir), `${JSON.stringify({ locale })}\n`);
    return true;
  } catch {
    return false;
  }
}

export type UiLocaleListener = (locale: UiLocale, dataDir: string) => void;

const listeners = new Set<UiLocaleListener>();

/** Subscribe to real locale changes; returns the unsubscribe function. */
export function onUiLocaleChange(listener: UiLocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Persist an explicit choice and notify listeners when the effective value
 * changed. Idempotent: re-selecting the current locale is a no-op for the tray.
 * Returns false when the locale is invalid or the write failed.
 */
export function setUiLocale(dataDir: string, locale: UiLocale): boolean {
  if (!isUiLocale(locale)) return false;
  const previous = readUiLocale(dataDir);
  if (!writeUiLocale(dataDir, locale)) return false;
  if (previous === locale) return true;
  for (const listener of [...listeners]) {
    try {
      listener(locale, dataDir);
    } catch {
      // A broken listener must never break the HTTP write path.
    }
  }
  return true;
}
