/**
 * Bounded, in-memory request ring buffer for TV diagnostics.
 *
 * The TV troubleshooting problem is "did the device ever reach the server?".
 * The server log can answer it only if it survives long enough to be read from
 * the browser UI, so this module keeps the last N requests in a fixed-size
 * ring (default 100) with no dependency on disk or a logger.
 *
 * Privacy invariants (enforced at the single `record` boundary):
 *  - NO request bodies, cookies or headers other than `user-agent`;
 *  - NO API keys: paths are stored as-is but truncated to 200 chars, and the
 *    config segment is an opaque codec (never a plaintext key);
 *  - NO reverse DNS: the client address is whatever the proxy sent, else the
 *    socket address, else "unknown";
 *  - `record` NEVER throws: a diagnostics failure must never fail a request;
 *  - memory is bounded by construction: `capacity` slots, reused by cursor.
 */

const DEFAULT_CAPACITY = 100;
const USER_AGENT_MAX = 160;
const PATH_MAX = 200;
const IP_MAX = 64;
const METHOD_MAX = 12;

/** A device is treated as a TV when its UA matches a known platform token. */
const TV_UA = /tizen|smart-tv|android tv|stremio|apple ?tv|web0s|roku/i;

export interface RequestLogEntry {
  /** Unix epoch milliseconds. */
  ts: number;
  /** Client address from x-forwarded-for / x-real-ip / socket, else "unknown". */
  ip: string;
  /** Truncated to 160 chars. */
  userAgent: string;
  method: string;
  /** Pathname + query string, truncated to 200 chars. */
  path: string;
  status: number;
  durationMs: number;
  /** True when the UA looks like a TV/Stremio client. */
  isTv: boolean;
  /** True when the path hits the subtitles resource or the SRT proxy. */
  isSubtitle: boolean;
}

/** Raw input accepted by `record`; unknown fields are ignored. */
export interface RequestLogRecord {
  ip?: string;
  userAgent?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
}

export interface RequestLogSnapshot {
  /** Newest first. */
  recent: RequestLogEntry[];
  lastTv: RequestLogEntry | null;
  lastSubtitle: RequestLogEntry | null;
  count: number;
}

/** True for Tizen / webOS / Android TV / Stremio / Apple TV / Roku agents. */
export function isTvUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return TV_UA.test(userAgent);
}

/** True when a request path addresses the subtitles resource or the SRT proxy. */
export function isSubtitlePath(path: string | null | undefined): boolean {
  if (!path) return false;
  return path.includes('/subtitles/') || path.includes('/srt/');
}

/**
 * Resolve a client address without reverse DNS.
 * Trust order: first x-forwarded-for hop, x-real-ip, socket address, "unknown".
 */
export function resolveClientIp(
  forwardedFor?: string | null,
  realIp?: string | null,
  socketAddress?: string | null,
): string {
  const first = forwardedFor?.split(',')[0]?.trim();
  if (first) return first.slice(0, IP_MAX);
  const real = realIp?.trim();
  if (real) return real.slice(0, IP_MAX);
  const socket = socketAddress?.trim();
  if (socket) return socket.slice(0, IP_MAX);
  return 'unknown';
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function finiteInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
}

/**
 * Fixed-capacity ring buffer. `record` overwrites the oldest slot; `recent`
 * returns newest-first without mutating the buffer.
 */
export class RequestLog {
  private readonly entries: Array<RequestLogEntry | undefined>;
  private cursor = 0;
  private total = 0;

  constructor(readonly capacity: number = DEFAULT_CAPACITY) {
    this.entries = new Array<RequestLogEntry | undefined>(Math.max(1, capacity));
  }

  /** Number of entries currently retained (0..capacity). */
  get count(): number {
    return this.total;
  }

  record(input: RequestLogRecord): void {
    try {
      const userAgent = truncate(String(input.userAgent ?? ''), USER_AGENT_MAX);
      const path = truncate(String(input.path ?? '/'), PATH_MAX);
      const entry: RequestLogEntry = {
        ts: Date.now(),
        ip: truncate(String(input.ip ?? 'unknown'), IP_MAX),
        userAgent,
        method: truncate(String(input.method ?? 'GET'), METHOD_MAX),
        path,
        status: finiteInt(input.status, 0),
        durationMs: Math.max(0, finiteInt(input.durationMs, 0)),
        isTv: isTvUserAgent(userAgent),
        isSubtitle: isSubtitlePath(path),
      };
      this.entries[this.cursor] = entry;
      this.cursor = (this.cursor + 1) % this.entries.length;
      if (this.total < this.entries.length) this.total += 1;
    } catch {
      // Diagnostics are never allowed to break the request path.
    }
  }

  /** Newest-first copy; the caller may mutate it freely. */
  recent(): RequestLogEntry[] {
    const out: RequestLogEntry[] = [];
    const size = this.entries.length;
    for (let offset = 1; offset <= this.total; offset += 1) {
      const entry = this.entries[(this.cursor - offset + size) % size];
      if (entry !== undefined) out.push(entry);
    }
    return out;
  }

  lastTv(): RequestLogEntry | null {
    return this.recent().find((entry) => entry.isTv) ?? null;
  }

  lastSubtitle(): RequestLogEntry | null {
    return this.recent().find((entry) => entry.isSubtitle) ?? null;
  }

  clear(): void {
    this.entries.fill(undefined);
    this.cursor = 0;
    this.total = 0;
  }

  snapshot(): RequestLogSnapshot {
    return {
      recent: this.recent(),
      lastTv: this.lastTv(),
      lastSubtitle: this.lastSubtitle(),
      count: this.total,
    };
  }
}

/** Process-wide fallback for callers that do not inject their own buffer. */
export const requestLog = new RequestLog(DEFAULT_CAPACITY);

/** Factory so each app instance can own an isolated buffer (tests, workers). */
export function createRequestLog(capacity: number = DEFAULT_CAPACITY): RequestLog {
  return new RequestLog(capacity);
}
