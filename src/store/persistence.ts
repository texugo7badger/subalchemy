/**
 * Durable file primitives for user data.
 *
 * Every write goes through tmp-file + rename inside the same directory so a
 * crash or power loss never leaves a half-written config. Files are created
 * with mode 0600 and directories 0700 (best effort on Windows, where POSIX
 * modes are advisory).
 */

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';

const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  try {
    chmodSync(dir, DIR_MODE);
  } catch {
    // Windows / exotic filesystems: ignore.
  }
}

/** Read a UTF-8 file, returning null when it does not exist. */
export function readFileIfExists(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** Atomic write: same-directory temp file, fsync-free rename, mode 0600. */
export function atomicWriteFile(path: string, data: string, mode: number = FILE_MODE): void {
  ensurePrivateDir(dirname(path));
  const temp = join(
    dirname(path),
    `.${randomBytes(8).toString('hex')}.${process.pid}.tmp`,
  );
  try {
    writeFileSync(temp, data, { encoding: 'utf8', mode });
    try {
      chmodSync(temp, mode);
    } catch {
      // best effort
    }
    try {
      renameSync(temp, path);
    } catch {
      // Windows cannot always rename over an existing file.
      rmSync(path, { force: true });
      renameSync(temp, path);
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

export interface DebouncedWriter {
  /** Queue (or replace) the write for `key`. */
  schedule(key: string, write: () => void): void;
  /** Run every pending write immediately. */
  flush(): void;
  /** Drop a pending write without running it. */
  cancel(key: string): void;
  readonly pending: number;
}

/** Small per-key debouncer used for on-disk config persistence. */
export function createDebouncer(delayMs = 250): DebouncedWriter {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const jobs = new Map<string, () => void>();

  const run = (key: string): void => {
    const job = jobs.get(key);
    jobs.delete(key);
    timers.delete(key);
    if (job) job();
  };

  return {
    schedule(key, write) {
      const existing = timers.get(key);
      if (existing) clearTimeout(existing);
      jobs.set(key, write);
      const timer = setTimeout(() => run(key), delayMs);
      const maybeUnref = timer as unknown as { unref?: () => void };
      maybeUnref.unref?.();
      timers.set(key, timer);
    },
    flush() {
      for (const key of [...timers.keys()]) {
        const timer = timers.get(key);
        if (timer) clearTimeout(timer);
        run(key);
      }
    },
    cancel(key) {
      const timer = timers.get(key);
      if (timer) clearTimeout(timer);
      timers.delete(key);
      jobs.delete(key);
    },
    get pending() {
      return timers.size;
    },
  };
}
