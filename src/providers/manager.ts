/**
 * ProviderManager — parallel fan-out with per-provider and global deadlines,
 * per-provider circuit breaker, TTL cache and in-flight dedupe.
 *
 * Contract (never violated):
 *  - `searchAll` NEVER throws: a rejecting provider becomes a health row plus
 *    one breaker failure (a provider-reported `error` and a deadline miss
 *    count the same way); an open breaker is skipped with a `circuit-open`
 *    row; a global-deadline miss returns whatever was collected (partial
 *    results are fine) and is NOT cached;
 *  - every provider gets an explicit AbortSignal composed from
 *    `AbortSignal.timeout(providerDeadlineMs)` and the global signal, and its
 *    promise is raced against that signal — one hung provider cannot stall
 *    the wave;
 *  - health rows are built with `makeHealth`, one per REGISTERED provider per
 *    call (including skipped/open/disabled), carrying latency from the last
 *    completed run; `lastError` is a short sanitized message — any URL is
 *    run through `redactUrl` and then stripped of its query string, so no
 *    key ever reaches a health row.
 *
 * Cache: instance-level Map keyed
 * `${imdbId}|${kitsuId}|${season}|${episode}|${sorted capped langs}` —
 * 10 min when non-empty, 5 min when empty; only complete waves are cached
 * (never truncated/failed runs) and the payload is the DEDUPED result.
 * In-flight: a second identical `searchAll` while one is pending shares the
 * same promise.
 * Breaker: 5 consecutive failures -> open 60_000 ms -> half-open probe
 * (exactly one in flight); success resets the count.
 */

import { capRequestedLanguages } from '../matching/languages';
import type { ProviderHealth, SearchQuery, SubtitleCandidate } from '../types';
import type { Provider } from './base';

export interface SearchAllResult {
  subtitles: SubtitleCandidate[];
  providerHealth: ProviderHealth[];
}

export interface ProviderManagerOpts {
  /** Per-provider budget in ms (env PROVIDER_DEADLINE_MS, default 10_000). */
  providerDeadlineMs?: number;
  /** Whole-wave budget in ms (env REQUEST_DEADLINE_MS, default 15_000). */
  globalDeadlineMs?: number;
  /** Accepted in the object-call form: `new ProviderManager({ providers, deadlineMs })`. */
  providers?: Provider[];
  /** Alias for `providerDeadlineMs` (used by callers that speak a single `deadlineMs`). */
  deadlineMs?: number;
}

const DEFAULT_PROVIDER_DEADLINE_MS = 10_000;
const DEFAULT_GLOBAL_DEADLINE_MS = 15_000;
const POSITIVE_TTL_MS = 10 * 60_000;
const NEGATIVE_TTL_MS = 5 * 60_000;
const BREAKER_THRESHOLD = 5;
const BREAKER_OPEN_MS = 60_000;
const MAX_ERROR_LEN = 160;

/** Env fallback for a deadline option (strictly positive integer). */
function envMs(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : fallback;
}

/** Builds a ProviderHealth row without ever carrying raw secrets. */
function makeHealth(
  name: string,
  ok: boolean,
  latencyMs?: number,
  lastError?: string,
): ProviderHealth {
  const health: ProviderHealth = {
    id: name,
    name,
    ok,
    checkedAt: new Date().toISOString(),
  };
  if (latencyMs !== undefined) health.latencyMs = latencyMs;
  if (lastError !== undefined) health.lastError = lastError;
  return health;
}

/** Reason a disabled provider is skipped, preferring its own health note. */
function disabledReason(provider: Provider): string {
  try {
    return provider.health().lastError ?? 'disabled';
  } catch {
    return 'disabled';
  }
}

/** Query params that must never appear verbatim in a message. */
const SECRET_QS =
  /([?&](?:api_key|apikey|api-key|token|key|secret|password|auth)=)[^&]*/gi;

/** Strips secret query values from a URL before it is surfaced. */
function redactUrl(url: string): string {
  return url.replace(SECRET_QS, '$1***');
}

/**
 * Cache key: `${imdbId}|${kitsuId}|${season}|${episode}|${sorted langs}` with
 * languages run through `capRequestedLanguages` first (order-independent).
 */
export function cacheKey(query: SearchQuery): string {
  const langs = [...capRequestedLanguages(query.languages)].sort().join(',');
  return [
    query.imdbId ?? '',
    query.kitsuId ?? '',
    query.season ?? '',
    query.episode ?? '',
    langs,
  ].join('|');
}

/**
 * Dedupe by `provider|language|format|release|url` (`provider` is the
 * candidate's source), keeping the first occurrence — providers repeat
 * identical rows across pages and mirrors.
 */
export function dedupe(subtitles: SubtitleCandidate[]): SubtitleCandidate[] {
  const seen = new Set<string>();
  const out: SubtitleCandidate[] = [];
  for (const sub of subtitles) {
    const key = [
      sub.provider ?? '',
      sub.language ?? '',
      sub.format ?? '',
      sub.release ?? '',
      sub.url ?? '',
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sub);
  }
  return out;
}

function nameOf(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'name' in err) {
    return String((err as { name: unknown }).name);
  }
  return '';
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

/**
 * Short, sanitized failure text: whitespace-collapsed, any URL run through
 * `redactUrl` and then stripped of query/fragment entirely (a health row
 * never carries a URL with query params), length-capped. Never rethrown.
 */
function sanitizeMessage(err: unknown): string {
  let msg = messageOf(err).replace(/\s+/g, ' ').trim();
  if (!msg) msg = 'provider failed';
  msg = msg.replace(/https?:\/\/[^\s]+/g, (raw) => {
    const safe = redactUrl(raw);
    const cut = safe.search(/[?#]/);
    return cut === -1 ? safe : safe.slice(0, cut);
  });
  if (msg.length > MAX_ERROR_LEN) msg = `${msg.slice(0, MAX_ERROR_LEN - 3)}...`;
  return msg;
}

/** Failure text for a settled-too-late or rejected provider search. */
function describeFailure(
  err: unknown,
  globalSignal: AbortSignal,
  providerDeadlineMs: number,
): string {
  const name = nameOf(err);
  if (name === 'AbortError' || name === 'TimeoutError') {
    return globalSignal.aborted
      ? 'global deadline exceeded'
      : `deadline exceeded (${providerDeadlineMs}ms)`;
  }
  return sanitizeMessage(err);
}

/** Resolves (never rejects) when `signal` aborts — used to stop the wave. */
function onAbortResolve(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

/**
 * Races `promise` against `signal`: an abort wins over a late settle, and
 * the loser's listener is detached so nothing outlives the wave.
 */
function raceSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const onAbort = (): void =>
      settle(() => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')));
    function settle(finish: () => void): void {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', onAbort);
      finish();
    }
    if (signal.aborted) {
      settle(() => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')));
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => settle(() => resolve(value)),
      (error) => settle(() => reject(error)),
    );
  });
}

/** Per-provider breaker + last-run telemetry, keyed by provider name. */
interface ProviderState {
  failures: number;
  openedAt: number | null;
  /** Half-open probe slot: at most one probe in flight per provider. */
  probing: boolean;
  ok: boolean;
  latencyMs?: number;
  lastError?: string;
}

interface CacheEntry {
  result: SearchAllResult;
  expiresAt: number;
}

/** Bookkeeping for one fan-out wave, used to build this call's health rows. */
interface Wave {
  /** Providers the wave actually invoked. */
  started: Set<string>;
  /** Providers whose search settled (success or failure) this wave. */
  completed: Set<string>;
  /** Providers skipped because their breaker was open / probing. */
  skipped: Set<string>;
}

export class ProviderManager {
  private readonly providers = new Map<string, Provider>();
  private readonly states = new Map<string, ProviderState>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<SearchAllResult>>();
  private readonly providerDeadlineMs: number;
  private readonly globalDeadlineMs: number;

  constructor(providersOrOpts: Provider[] | ProviderManagerOpts = [], opts: ProviderManagerOpts = {}) {
    const isArray = Array.isArray(providersOrOpts);
    const providers: Provider[] = isArray ? providersOrOpts : (providersOrOpts.providers ?? []);
    const o: ProviderManagerOpts = isArray ? opts : providersOrOpts;
    const providerDeadline = o.deadlineMs ?? o.providerDeadlineMs;
    this.providerDeadlineMs =
      providerDeadline ?? envMs('PROVIDER_DEADLINE_MS', DEFAULT_PROVIDER_DEADLINE_MS);
    this.globalDeadlineMs =
      o.globalDeadlineMs ?? envMs('REQUEST_DEADLINE_MS', DEFAULT_GLOBAL_DEADLINE_MS);
    for (const provider of providers) this.register(provider);
  }

  register(provider: Provider): void {
    this.providers.set(provider.name, provider);
    if (!this.states.has(provider.name)) {
      this.states.set(provider.name, { failures: 0, openedAt: null, probing: false, ok: false });
    }
  }

  get(name: string): Provider | undefined {
    return this.providers.get(name);
  }

  /** Registered providers in registration order. */
  list(): Provider[] {
    return [...this.providers.values()];
  }

  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Search every enabled provider in parallel. NEVER throws: rejections,
   * deadline misses and open breakers all surface as health rows.
   */
  async searchAll(query: SearchQuery): Promise<SearchAllResult> {
    try {
      const key = cacheKey(query);
      const cached = this.cache.get(key);
      if (cached !== undefined && cached.expiresAt > Date.now()) return cached.result;

      const pending = this.inflight.get(key);
      if (pending !== undefined) return pending;

      const run = this.run(query)
        .then(({ result, complete }) => {
          // Cache only complete waves: deduped payload, TTL by emptiness.
          // Truncated (global-deadline) runs are never cached.
          if (complete) {
            const ttl = result.subtitles.length > 0 ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS;
            this.cache.set(key, { result, expiresAt: Date.now() + ttl });
          }
          return result;
        })
        .catch(() => this.emptyResult())
        .finally(() => {
          this.inflight.delete(key);
        });
      this.inflight.set(key, run);
      return await run;
    } catch {
      return this.emptyResult();
    }
  }

  /** One full fan-out. Resolves at the latest when the global deadline fires. */
  private async run(
    query: SearchQuery,
  ): Promise<{ result: SearchAllResult; complete: boolean }> {
    // Composed once per searchAll; every provider signal includes it.
    const globalSignal = AbortSignal.timeout(this.globalDeadlineMs);
    const languages = capRequestedLanguages(query.languages);
    // Providers see the capped language set whether they read it off the
    // query or off the search options.
    const cappedQuery: SearchQuery = { ...query, languages };
    const collected: SubtitleCandidate[] = [];
    const wave: Wave = { started: new Set(), completed: new Set(), skipped: new Set() };

    const tasks = [...this.providers.values()].map((provider) =>
      this.runOne(provider, cappedQuery, languages, globalSignal, wave, collected),
    );

    // allSettled semantics: one rejection never affects the others; the
    // global deadline stops the wait and keeps whatever has been collected.
    const settled = Promise.allSettled(tasks);
    const complete = await Promise.race([
      settled.then(() => true),
      onAbortResolve(globalSignal).then(() => false),
    ]);

    const subtitles = dedupe(collected);
    return { result: { subtitles, providerHealth: this.healthRows(wave) }, complete };
  }

  /** Runs one enabled provider; records success/failure, never rethrows. */
  private async runOne(
    provider: Provider,
    query: SearchQuery,
    languages: string[],
    globalSignal: AbortSignal,
    wave: Wave,
    collected: SubtitleCandidate[],
  ): Promise<void> {
    if (!provider.enabled) return;
    if (!this.claimProbe(provider.name, wave)) return;

    wave.started.add(provider.name);
    const signal = AbortSignal.any([
      AbortSignal.timeout(this.providerDeadlineMs),
      globalSignal,
    ]);
    // Built as a variable (not an inline literal) so the capped `languages`
    // travel with the signal/timeout regardless of the options type shape.
    const opts = {
      signal,
      timeoutMs: this.providerDeadlineMs,
      languages,
    };
    const began = Date.now();
    try {
      const outcome = await raceSignal(provider.search(query, opts), signal);
      const latencyMs = Date.now() - began;
      if (!outcome) {
        this.recordFailure(provider.name, 'no response', latencyMs);
        wave.completed.add(provider.name);
        return;
      }
      // A provider-reported error is a failure for the breaker, exactly like
      // a throw; whatever subtitles did arrive are still collected.
      const reported = outcome.error;
      if (typeof reported === 'string' && reported.length > 0) {
        this.recordFailure(provider.name, sanitizeMessage(reported), latencyMs);
      } else {
        this.recordSuccess(provider.name, latencyMs);
      }
      wave.completed.add(provider.name);
      for (const sub of outcome.subtitles ?? []) {
        collected.push(sub.provider ? sub : { ...sub, provider: provider.name });
      }
    } catch (err) {
      // Deadline miss = one breaker failure; so does any throw.
      const latencyMs = Date.now() - began;
      this.recordFailure(
        provider.name,
        describeFailure(err, globalSignal, this.providerDeadlineMs),
        latencyMs,
      );
      wave.completed.add(provider.name);
    }
  }

  /**
   * Breaker gate: closed -> run; open (within 60 s) -> skip; expired window
   * -> half-open, allow exactly one probe (concurrent waves skip until the
   * probe settles).
   */
  private claimProbe(name: string, wave: Wave): boolean {
    const state = this.stateOf(name);
    if (state.openedAt === null) return true;
    const now = Date.now();
    if (now - state.openedAt < BREAKER_OPEN_MS || state.probing) {
      wave.skipped.add(name);
      return false;
    }
    state.probing = true;
    return true;
  }

  private recordSuccess(name: string, latencyMs: number): void {
    const state = this.stateOf(name);
    state.failures = 0;
    state.openedAt = null;
    state.probing = false;
    state.ok = true;
    state.latencyMs = latencyMs;
    state.lastError = undefined;
  }

  private recordFailure(name: string, message: string, latencyMs: number): void {
    const state = this.stateOf(name);
    state.failures += 1;
    state.probing = false;
    state.ok = false;
    state.latencyMs = latencyMs;
    state.lastError = message;
    if (state.failures >= BREAKER_THRESHOLD) state.openedAt = Date.now();
  }

  private stateOf(name: string): ProviderState {
    let state = this.states.get(name);
    if (state === undefined) {
      state = { failures: 0, openedAt: null, probing: false, ok: false };
      this.states.set(name, state);
    }
    return state;
  }

  /**
   * One row per REGISTERED provider (including skipped/open/disabled ones),
   * built via makeHealth, latency from the last completed run, sanitized
   * lastError only.
   */
  private healthRows(wave: Wave): ProviderHealth[] {
    const now = Date.now();
    const rows: ProviderHealth[] = [];
    for (const provider of this.providers.values()) {
      const state = this.stateOf(provider.name);
      const open = state.openedAt !== null && now - state.openedAt < BREAKER_OPEN_MS;
      if (open || wave.skipped.has(provider.name)) {
        rows.push(makeHealth(provider.name, false, state.latencyMs, 'circuit-open'));
      } else if (wave.completed.has(provider.name)) {
        rows.push(
          state.ok
            ? makeHealth(provider.name, true, state.latencyMs)
            : makeHealth(provider.name, false, state.latencyMs, state.lastError ?? 'failed'),
        );
      } else if (wave.started.has(provider.name)) {
        rows.push(makeHealth(provider.name, false, state.latencyMs, 'global-deadline'));
      } else if (!provider.enabled) {
        rows.push(makeHealth(provider.name, false, state.latencyMs, disabledReason(provider)));
      } else {
        rows.push(
          makeHealth(provider.name, false, state.latencyMs, state.lastError ?? 'skipped'),
        );
      }
    }
    return rows;
  }

  private emptyResult(): SearchAllResult {
    const wave: Wave = { started: new Set(), completed: new Set(), skipped: new Set() };
    return { subtitles: [], providerHealth: this.healthRows(wave) };
  }
}

/** Factory mirroring the constructor, for DI-free wiring. */
export function createProviderManager(
  providers: Provider[],
  opts?: ProviderManagerOpts,
): ProviderManager {
  return new ProviderManager(providers, opts);
}
