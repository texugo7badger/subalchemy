/**
 * Single-instance lock with stale-lock recovery.
 *
 * The lock is a small JSON file in the data dir carrying the owning PID.
 * A second instance refuses to start while that PID is alive; a lock whose
 * PID is gone (crash, kill -9, reboot) or whose contents are corrupt is
 * replaced silently. One process, one lock — no daemon, no socket activation.
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_NAME } from '../config/constants';

export interface LockState {
  path: string;
  pid: number;
}
export type Lock = LockState;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function acquireLock(dataDir: string): LockState {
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
        // Corrupt lock — stale by definition, safe to replace.
      } else {
        throw error;
      }
    }
    // Owner PID is gone (or never valid): stale-lock recovery.
    unlinkSync(lockPath);
  }

  const state: LockState = { path: lockPath, pid: process.pid };
  writeLockFile(state, {});
  return state;
}

/** Rewrites the lock with runtime metadata (bound port, mode) after boot. */
export function writeLockFile(lock: LockState, extra: Record<string, unknown>): void {
  const payload = { pid: lock.pid, startedAt: new Date().toISOString(), ...extra };
  writeFileSync(lock.path, JSON.stringify(payload, null, 2));
}

/** Alias used by some call sites / regenerator variants. */
export function writeLock(lock: LockState, extra: Record<string, unknown>): void {
  writeLockFile(lock, extra);
}

export function releaseLock(lock: LockState | undefined): void {
  if (!lock) return;
  try {
    if (existsSync(lock.path)) unlinkSync(lock.path);
  } catch {
    // Best effort: a stale lock is detected and replaced on next boot.
  }
}
