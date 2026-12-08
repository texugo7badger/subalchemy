/**
 * Loopback URL helpers shared by the runtime, the tray and the API surface.
 *
 * Kept in its own module so tray.ts can build menu targets without importing
 * background.ts (which re-exports the tray), avoiding a circular import.
 */

export function localUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

export function configureUrl(port: number): string {
  return `${localUrl(port)}/configure`;
}

/** Stremio install/manifest URL for a LAN base (no trailing slash). */
export function manifestUrl(base: string): string {
  return `${base.replace(/\/+$/, '')}/manifest.json`;
}
