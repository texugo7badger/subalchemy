/**
 * In-memory subtitle store.
 *
 * Converted SRTs are written once (identity bytes + gzip pre-compressed) and
 * served many times by `/srt/:id.srt`. The LRU bounds the store at 200
 * entries / 64 MB with a 12 h TTL; ids are content-addressed so an immutable
 * Cache-Control header can never serve stale bytes for a reused id.
 */

import { gzipSync } from 'fflate';
import { LruCache } from '../cache/lru';
import { sha256, shortHash } from '../util/ids';

export interface SubtitleStoreOptions {
  maxEntries?: number;
  maxBytes?: number;
  ttlMs?: number;
  now?: () => number;
}

export interface StoreSubtitleInput {
  provider: string;
  language: string;
  languageName: string;
  /** Provider-local candidate id (stable across calls when available). */
  candidateId?: string | undefined;
  release?: string | undefined;
  srt: string;
  score: number;
  quality: string;
  cueCount?: number | undefined;
  durationMs?: number | undefined;
  firstCueMs?: number | undefined;
  sourceFormat?: string | undefined;
}

export interface StoredSubtitle {
  id: string;
  etag: string;
  etagGzip: string;
  srt: string;
  /** UTF-8 identity bytes. */
  identity: Uint8Array;
  /** Pre-compressed representation. */
  gzip: Uint8Array;
  language: string;
  languageName: string;
  provider: string;
  score: number;
  quality: string;
  cueCount: number;
  durationMs: number;
  firstCueMs: number;
  sourceFormat: string;
  storedAt: number;
  /** identity + gzip + object overhead, for the LRU byte cap. */
  size: number;
}

const DEFAULT_MAX_ENTRIES = 200;
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const DEFAULT_TTL_MS = 12 * 60 * 60_000;
const OVERHEAD_BYTES = 256;

function normalizeSrt(srt: string): string {
  const body = srt.replace(/\r\n?/g, '\n').trim();
  return body.length > 0 ? `${body}\n` : '';
}

/** Stable, path-safe id for a stored subtitle. */
export function subtitleId(input: StoreSubtitleInput, digest: string): string {
  const key = [
    input.provider,
    input.language,
    input.candidateId ?? '',
    input.release ?? '',
    digest.slice(0, 16),
  ].join('|');
  return `s_${shortHash(key, 18)}`;
}

export class SubtitleStore {
  private readonly cache: LruCache<string, StoredSubtitle>;

  constructor(options: SubtitleStoreOptions = {}) {
    this.cache = new LruCache<string, StoredSubtitle>({
      maxEntries: options.maxEntries ?? DEFAULT_MAX_ENTRIES,
      maxBytes: options.maxBytes ?? DEFAULT_MAX_BYTES,
      ttlMs: options.ttlMs ?? DEFAULT_TTL_MS,
      sizeOf: (entry) => entry.size,
      ...(options.now ? { now: options.now } : {}),
    });
  }

  put(input: StoreSubtitleInput): StoredSubtitle {
    const srt = normalizeSrt(input.srt);
    const identity = new TextEncoder().encode(srt);
    const gzip = gzipSync(identity);
    const digest = sha256(identity);
    const id = subtitleId(input, digest);
    const entry: StoredSubtitle = {
      id,
      etag: `"${digest.slice(0, 32)}"`,
      etagGzip: `"${digest.slice(0, 32)}-gz"`,
      srt,
      identity,
      gzip,
      language: input.language,
      languageName: input.languageName,
      provider: input.provider,
      score: Math.round(input.score),
      quality: input.quality,
      cueCount: input.cueCount ?? 0,
      durationMs: input.durationMs ?? 0,
      firstCueMs: input.firstCueMs ?? 0,
      sourceFormat: input.sourceFormat ?? 'srt',
      storedAt: Date.now(),
      size: identity.length + gzip.length + OVERHEAD_BYTES,
    };
    this.cache.set(id, entry);
    return entry;
  }

  get(id: string): StoredSubtitle | undefined {
    return this.cache.get(id);
  }

  has(id: string): boolean {
    return this.cache.has(id);
  }

  delete(id: string): boolean {
    return this.cache.delete(id);
  }

  clear(): void {
    this.cache.clear();
  }

  stats(): { entries: number; bytes: number } {
    const stats = this.cache.stats();
    return { entries: stats.entries, bytes: stats.bytes };
  }
}
