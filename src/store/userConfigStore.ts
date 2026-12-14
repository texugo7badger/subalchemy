/**
 * Per-cookie user configuration store.
 *
 * The only identity is the `sa_uid` cookie (32 random bytes, base64url,
 * server-generated). On disk the config lives at
 * `DATA_DIR/configs/<sha256(uid)>.json`, mode 0600, written atomically and
 * debounced. The whole document is encrypted with AES-256-GCM using a key
 * derived from ENCRYPTION_KEY when present, otherwise from a generated
 * `DATA_DIR/.master-key` (0600).
 *
 * Keys are only ever returned to the request that carries the matching
 * cookie. Nothing here logs; callers must never pass the config to a logger.
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeConfig } from '../config/configCodec';
import type { UserConfig } from '../types';
import {
  atomicWriteFile,
  createDebouncer,
  ensurePrivateDir,
  readFileIfExists,
  type DebouncedWriter,
} from './persistence';

const UID_RE = /^[A-Za-z0-9_-]{43}$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SAVE_DEBOUNCE_MS = 250;
const MASTER_FILE = '.master-key';
/** SA-3 bounds: configs expire after 90 days and the store keeps at most 2000 files. */
const DEFAULT_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_CONFIGS = 2000;
const PRUNE_INTERVAL_MS = 60_000;

interface Envelope {
  v: 1;
  alg: 'AES-256-GCM';
  iv: string;
  tag: string;
  data: string;
}

/** Server-generated identity: 32 bytes, URL-safe, 43 chars. */
export function newUid(): string {
  return randomBytes(32).toString('base64url');
}

export function isValidUid(uid: string | undefined | null): uid is string {
  return typeof uid === 'string' && UID_RE.test(uid);
}

/** Filesystem name is a hash, so a hostile uid can never traverse paths. */
export function configFileName(uid: string): string {
  return `${createHash('sha256').update(uid, 'utf8').digest('hex')}.json`;
}

function resolveMasterSecret(dataDir: string, provided?: string): { secret: string; source: 'env' | 'file' } {
  const explicit = provided?.trim();
  if (explicit) return { secret: explicit, source: 'env' };

  ensurePrivateDir(dataDir);
  const path = join(dataDir, MASTER_FILE);
  const existing = readFileIfExists(path)?.trim();
  if (existing) return { secret: existing, source: 'file' };

  const generated = randomBytes(32).toString('base64url');
  atomicWriteFile(path, generated, 0o600);
  return { secret: generated, source: 'file' };
}

export interface UserConfigStoreOptions {
  readonly dataDir: string;
  /** ENCRYPTION_KEY from env; when absent a local master key is generated. */
  readonly encryptionKey?: string;
  readonly debounceMs?: number;
  /** Max age of a config file before GC removes it (default 90 days). */
  readonly ttlMs?: number;
  /** Max number of config files kept; oldest by mtime are evicted first. */
  readonly maxConfigs?: number;
  readonly now?: () => number;
}

export class UserConfigStore {
  readonly dataDir: string;
  readonly configDir: string;
  readonly keySource: 'env' | 'file';
  private readonly key: Buffer;
  private readonly cache = new Map<string, UserConfig | null>();
  private readonly writer: DebouncedWriter;
  private readonly ttlMs: number;
  private readonly maxConfigs: number;
  private readonly now: () => number;
  private lastPrune = 0;

  constructor(options: UserConfigStoreOptions) {
    this.dataDir = options.dataDir;
    this.configDir = join(options.dataDir, 'configs');
    ensurePrivateDir(options.dataDir);
    ensurePrivateDir(this.configDir);

    const master = resolveMasterSecret(options.dataDir, options.encryptionKey);
    this.keySource = master.source;
    this.key = createHash('sha256').update(master.secret, 'utf8').digest();
    this.writer = createDebouncer(options.debounceMs ?? SAVE_DEBOUNCE_MS);
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxConfigs = options.maxConfigs ?? DEFAULT_MAX_CONFIGS;
    this.now = options.now ?? Date.now;
    this.prune(true);
  }

  /** Remove expired configs and enforce the total-file cap (oldest mtime first). */
  prune(force = false): { removed: number; remaining: number } {
    const now = this.now();
    if (!force && now - this.lastPrune < PRUNE_INTERVAL_MS) {
      return { removed: 0, remaining: -1 };
    }
    this.lastPrune = now;

    let entries: { file: string; mtimeMs: number }[] = [];
    try {
      for (const file of readdirSync(this.configDir)) {
        if (!file.endsWith('.json') || file.startsWith('.')) continue;
        try {
          entries.push({ file, mtimeMs: statSync(join(this.configDir, file)).mtimeMs });
        } catch {
          // File raced away between readdir and stat.
        }
      }
    } catch {
      return { removed: 0, remaining: 0 };
    }

    const uidByFile = new Map<string, string>();
    for (const uid of this.cache.keys()) uidByFile.set(configFileName(uid), uid);
    let removed = 0;
    const drop = (file: string): void => {
      try {
        unlinkSync(join(this.configDir, file));
        removed++;
        const uid = uidByFile.get(file);
        if (uid) this.cache.delete(uid);
      } catch {
        // Already gone or not removable; the next sweep retries.
      }
    };

    entries = entries.filter((entry) => {
      if (now - entry.mtimeMs > this.ttlMs) {
        drop(entry.file);
        return false;
      }
      return true;
    });

    if (entries.length > this.maxConfigs) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const overflow = entries.length - this.maxConfigs;
      for (const entry of entries.slice(0, overflow)) drop(entry.file);
      entries = entries.slice(overflow);
    }

    return { removed, remaining: entries.length };
  }

  pathFor(uid: string): string {
    return join(this.configDir, configFileName(uid));
  }

  /** Load (or return cached) config for one uid. Never throws. */
  get(uid: string): UserConfig | null {
    if (!isValidUid(uid)) return null;
    const cached = this.cache.get(uid);
    if (cached !== undefined) return cached;

    const config = this.readFromDisk(uid);
    this.cache.set(uid, config);
    return config;
  }

  /** Sanitize, cache and queue an atomic encrypted write. */
  save(uid: string, input: unknown): UserConfig | null {
    if (!isValidUid(uid)) return null;
    const clean = sanitizeConfig(input);
    if (!clean) return null;

    this.cache.set(uid, clean);
    this.writer.schedule(uid, () => this.writeToDisk(uid));
    this.prune();
    return clean;
  }

  /** Force pending writes to disk (tests and graceful shutdown). */
  flush(): void {
    this.writer.flush();
  }

  get pendingWrites(): number {
    return this.writer.pending;
  }

  /**
   * Sign a uid into a tamper-evident cookie token (`<uid>.<hmac>`). The HMAC
   * key is the same derived master key, so a token minted for one store
   * cannot be verified (or forged) by another. Returns null for an invalid
   * uid rather than signing garbage.
   */
  signUid(uid: string): string {
    const sig = createHmac('sha256', this.key).update(uid, 'utf8').digest('base64url');
    return `${uid}.${sig}`;
  }

  /**
   * Verify a token produced by `signUid`. Returns the embedded uid when the
   * signature is valid, otherwise null (tampered, wrong store, or malformed).
   */
  verifyUidToken(token: string): string | null {
    if (typeof token !== 'string') return null;
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return null;
    const uid = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    if (!isValidUid(uid)) return null;
    const expected = createHmac('sha256', this.key).update(uid, 'utf8').digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return uid;
  }

  private readFromDisk(uid: string): UserConfig | null {
    const raw = readFileIfExists(this.pathFor(uid));
    if (!raw) return null;
    try {
      const envelope = JSON.parse(raw) as Partial<Envelope>;
      if (
        envelope.v !== 1 ||
        envelope.alg !== 'AES-256-GCM' ||
        typeof envelope.iv !== 'string' ||
        typeof envelope.tag !== 'string' ||
        typeof envelope.data !== 'string'
      ) {
        return null;
      }
      const iv = Buffer.from(envelope.iv, 'base64');
      const tag = Buffer.from(envelope.tag, 'base64');
      if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) return null;

      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([
        decipher.update(Buffer.from(envelope.data, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      return sanitizeConfig(JSON.parse(plain));
    } catch {
      // Tampered/truncated/wrong-key file resolves to "unconfigured".
      return null;
    }
  }

  private writeToDisk(uid: string): void {
    const config = this.cache.get(uid);
    if (!config) return;
    try {
      atomicWriteFile(this.pathFor(uid), JSON.stringify(this.encrypt(JSON.stringify(config))), 0o600);
    } catch {
      // A failed persistence write must never take the request down.
    }
  }

  private encrypt(plain: string): Envelope {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return {
      v: 1,
      alg: 'AES-256-GCM',
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: ciphertext.toString('base64'),
    };
  }
}

/** True when a master key file already exists (used by diagnostics only). */
export function hasMasterKeyFile(dataDir: string): boolean {
  return existsSync(join(dataDir, MASTER_FILE));
}
