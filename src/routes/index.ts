/**
 * Stremio protocol route group.
 *
 * Owns the in-memory services that outlive a request: the subtitle store
 * (200 entries / 64 MB / 12 h) and the per-config provider-manager pool.
 * Mounted by `registerRoutes` in app.ts before the root and static handlers.
 */

import type { AppHono, RouteDeps } from '../route-hub';
import { SubtitleStore } from '../store/subtitleStore';
import type { AppEnv } from '../types';
import { registerManifestRoutes } from './manifest';
import { registerProxyRoutes } from './proxy';
import { ProviderPool, registerSubtitleRoutes } from './subtitles';

export interface StremioServices {
  store: SubtitleStore;
  managers: ProviderPool;
}

export function createStremioServices(env: AppEnv): StremioServices {
  return {
    store: new SubtitleStore({
      maxEntries: 200,
      maxBytes: 64 * 1024 * 1024,
      ttlMs: 12 * 60 * 60_000,
    }),
    managers: new ProviderPool(env),
  };
}

export function registerStremioRoutes(app: AppHono, deps: RouteDeps): StremioServices {
  const services = createStremioServices(deps.env);
  registerManifestRoutes(app, deps);
  registerSubtitleRoutes(app, deps, services);
  registerProxyRoutes(app, deps, { store: services.store });
  return services;
}
