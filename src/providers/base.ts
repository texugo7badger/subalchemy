// Shared provider contracts and HTTP helpers (NEW architecture).
// Canonical language codes are ISO 639-2/B (pob, ptg, por, eng, ...).
// All network access goes through `request()` which enforces an AbortSignal
// timeout and retries once on 429/5xx with 250-750ms jitter. A provider's
// search() MUST never throw: failures degrade to an empty result list.

import type { SearchQuery, SubtitleCandidate } from '../types';

export type SubtitleFormat = 'srt' | 'vtt' | 'ass' | 'ssa' | 'zip' | 'xz' | 'gz' | 'unknown';

export interface SearchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Optional undici ProxyAgent target; applied per-request when set. */
  proxyUrl?: string;
}

/** Alias kept for call-sites/tests that named the options type this way. */
export type ProviderSearchOptions = SearchOptions;

export interface ProviderSearchResult {
  subtitles: SubtitleCandidate[];
  /** Present only when the provider failed (network/parse). Drives CB. */
  error?: string;
}

export interface ProviderHealth {
  id?: string;
  name: string;
  ok: boolean;
  latencyMs?: number;
  error?: string;
  /** Last failure reason; surfaced by the manager's circuit breaker. */
  lastError?: string;
  checkedAt?: string;
  enabled?: boolean;
  failures?: number;
  breaker?: 'closed' | 'open' | 'half-open';
  lastSuccessAt?: number;
}

export interface Provider {
  readonly name: string;
  readonly enabled: boolean;
  search(query: SearchQuery, opts?: SearchOptions): Promise<ProviderSearchResult>;
  health(): ProviderHealth;
}

export const DEFAULT_TIMEOUT_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function applyProxy(init: RequestInit, proxyUrl?: string): Promise<RequestInit> {
  if (!proxyUrl) return init;
  try {
    const undici = (await import('undici')) as { ProxyAgent: new (u: string) => unknown };
    return { ...init, dispatcher: new undici.ProxyAgent(proxyUrl) } as RequestInit;
  } catch {
    return init;
  }
}

export async function request(url: string, init: RequestInit, opts: SearchOptions = {}): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const parent = opts.signal;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onParentAbort = () => controller.abort((parent as unknown as { reason?: unknown })?.reason);
  if (parent) {
    if (parent.aborted) controller.abort((parent as unknown as { reason?: unknown })?.reason);
    else parent.addEventListener('abort', onParentAbort, { once: true });
  }
  const doFetch = async () => fetch(url, await applyProxy({ ...init, signal: controller.signal }, opts.proxyUrl));
  try {
    let res = await doFetch();
    if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
      await sleep(250 + Math.floor(Math.random() * 500));
      res = await doFetch();
    }
    return res;
  } finally {
    clearTimeout(timer);
    if (parent) parent.removeEventListener('abort', onParentAbort);
  }
}

/** Serializing throttle so we never exceed a provider's rate limit. */
export function createThrottle(minMs: number): () => Promise<void> {
  let last = 0;
  return async () => {
    const now = Date.now();
    const elapsed = now - last;
    if (elapsed < minMs) await sleep(minMs - elapsed);
    last = Date.now();
  };
}

export function formatOf(fileName?: string): SubtitleFormat {
  const ext = (fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'srt':
    case 'vtt':
    case 'ass':
    case 'ssa':
    case 'zip':
    case 'xz':
    case 'gz':
      return ext;
    default:
      return 'unknown';
  }
}

export function sanitizeError(err: unknown): string {
  // Redact first: Bun/Node fetch failures may embed the full request URL
  // (query string included) in the message — api keys must never be logged.
  if (err instanceof Error) return redactUrl(err.message);
  if (typeof err === 'string') return redactUrl(err);
  return 'unknown error';
}

/**
 * Redacts URLs and obvious secrets from a log/warning string so API keys,
 * tokens and cookies never leak into logs or health rows.
 */
export function redactUrl(text: string): string {
  return String(text)
    .replace(/https?:\/\/[^\s'"]+/g, (u) => {
      try {
        const p = new URL(u);
        return `${p.protocol}//${p.host}/…`;
      } catch {
        return '<url>';
      }
    })
    .replace(/api[_-]?key[=:]\s*\S+/gi, 'api_key=<redacted>')
    .replace(/[?&]api_key=[^&\s'"]+/gi, '?api_key=<redacted>');
}
