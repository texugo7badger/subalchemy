/**
 * Provider barrel + wiring.
 *
 * Re-exports the manager, the five subtitle source classes (plus their
 * spec-casing aliases) and everything consumers need from the provider
 * contract (`./base`), then builds them from the resolved runtime
 * environment:
 *
 *   - opensubtitles: key OR legacy fallback (env OS_ALLOW_LEGACY);
 *   - animetosho: keyless HTML source, on by default (ANIMETOSHO_DISABLE=1
 *     is the explicit opt-out);
 *   - subdl / subsource / wyzie: enabled only when their key is set —
 *     an unconfigured key costs zero requests (the manager still reports
 *     them as a health row, never calls them).
 *
 * Keys travel as header/query values only; never logged, never echoed.
 */

import type { AppEnv } from '../types';
import { AnimeToshoProvider } from './animetosho';
import type { Provider } from './base';
import { ProviderManager } from './manager';
import { OpenSubtitlesProvider } from './opensubtitles';
import { SubDlProvider } from './subdl';
import { SubSourceProvider } from './subsource';
import { WyzieProvider } from './wyzie';

// Shared contract: Provider, SearchOptions, ProviderSearchResult, request,
// createThrottle, formatOf, sanitizeError, ... — whatever ./base exports,
// consumers get.
export * from './base';

// Manager + helpers.
export { ProviderManager, cacheKey, dedupe } from './manager';
export type { SearchAllResult, ProviderManagerOpts } from './manager';

// The five sources (classes only — config types churn with each source's
// internals; consumers needing them import straight from the source module).
export { OpenSubtitlesProvider } from './opensubtitles';
export { AnimeToshoProvider } from './animetosho';
export { SubDlProvider } from './subdl';
export { SubSourceProvider } from './subsource';
export { WyzieProvider } from './wyzie';

// Spec-casing aliases so both `SubDlProvider` and `SubDLProvider` (likewise
// `SubSourceProvider` / `SubsourceProvider`) resolve from this barrel.
export { SubDlProvider as SubDLProvider } from './subdl';
export { SubSourceProvider as SubsourceProvider } from './subsource';

/**
 * The five providers in fan-out order (official API first). Disabled
 * providers stay in the list — the manager reports them as health rows but
 * never calls them.
 */
export function createDefaultProviders(env: AppEnv): Provider[] {
  return [
    new OpenSubtitlesProvider({
      apiKey: env.osApiKey,
      allowLegacy: env.osAllowLegacy === 1,
      proxyUrl: env.osProxyUrl,
    }),
    new AnimeToshoProvider(),
    new SubDlProvider({ apiKey: env.subdlApiKey }),
    new SubSourceProvider({ apiKey: env.subsourceApiKey }),
    new WyzieProvider({ apiKey: env.wyzieApiKey }),
  ];
}

export interface ProviderBootState {
  /** Provider names that will actually be called this boot, in fan-out order. */
  enabled: string[];
  /** True when the keyless OpenSubtitles legacy index is the only live source. */
  keylessOnly: boolean;
}

/**
 * Boot visibility facts, computed once at startup (never per request): which
 * providers are enabled, and whether the only reason anything is alive is the
 * keyless public legacy index.
 */
export function providerBootState(env: AppEnv): ProviderBootState {
  const enabled = createDefaultProviders(env)
    .filter((provider) => provider.enabled)
    .map((provider) => provider.name);
  const keylessOnly =
    enabled.length === 1 && enabled[0] === 'opensubtitles' && !env.osApiKey && env.osAllowLegacy === 1;
  return { enabled, keylessOnly };
}

/** Manager wired from AppEnv: provider + global deadlines from config. */
export function createProviderManager(env: AppEnv): ProviderManager {
  return new ProviderManager(createDefaultProviders(env), {
    providerDeadlineMs: env.providerDeadlineMs,
    globalDeadlineMs: env.requestDeadlineMs,
  });
}
