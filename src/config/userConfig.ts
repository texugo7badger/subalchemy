/**
 * User-config normalization shared by the HTTP API, the cookie restore path
 * and the encoded-config codec.
 *
 * `allowLegacy` is tri-state on the wire:
 *   - `true`      -> the user explicitly enabled the legacy REST path;
 *   - `false`     -> the user explicitly disabled it (VPS / API-only);
 *   - `undefined` -> no opinion; resolve from the shape of the install.
 *
 * A keyless local install (desktop mode, no OpenSubtitles API key) defaults
 * the legacy path ON: the official API cannot answer without a key, and a
 * default TV install must still return at least one subtitle.
 *
 * This module is the single source of truth — ProviderPool, the configure page
 * and the config encoder must all call `resolveAllowLegacy` instead of
 * re-deriving the default. One function, one behavior.
 */

import type { RuntimeMode, UserConfig } from '../types';

export interface AllowLegacyContext {
  /** `desktop` = local install; `server` = VPS / API-only deployment. */
  mode: RuntimeMode;
  /** True when an OpenSubtitles API key is present in config or env. */
  hasApiKey?: boolean;
  /**
   * The resolved `OS_ALLOW_LEGACY` env flag. When provided it is honored for
   * the no-explicit-choice case, so an operator override keeps working.
   */
  envAllowLegacy?: boolean;
}

/**
 * Effective `allowLegacy` flag.
 *
 * Explicit choices always win. Otherwise the resolved env flag is honored;
 * without one, keyless local/desktop installs fall back to legacy while
 * `server` mode stays API-only.
 */
export function resolveAllowLegacy(
  config: Pick<UserConfig, 'allowLegacy' | 'osApiKey'> | null | undefined,
  ctx: AllowLegacyContext,
): boolean {
  if (config?.allowLegacy === false) return false;
  if (config?.allowLegacy === true) return true;
  if (ctx.envAllowLegacy !== undefined) return ctx.envAllowLegacy;
  const hasKey = ctx.hasApiKey === true || Boolean(config?.osApiKey);
  if (hasKey) return false;
  return ctx.mode !== 'server';
}

/**
 * Normalize a config before it is encoded or persisted, so every surface
 * (encoded segment, cookie store, restore) carries the same explicit boolean.
 */
export function normalizeUserConfig(
  config: UserConfig,
  ctx: AllowLegacyContext,
): UserConfig {
  return { ...config, allowLegacy: resolveAllowLegacy(config, ctx) };
}
