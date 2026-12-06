/**
 * LAN address discovery: enumerate IPv4 interfaces, prefer the RFC1918
 * ranges a home TV can actually reach (192.168/10./172.16-31), and expose
 * the best URL plus every candidate for the startup banner.
 */

import { networkInterfaces } from 'node:os';

export interface LanSummary {
  /** Best LAN URL (private ranges first); undefined when no usable IPv4 exists. */
  best?: string;
  /** All non-internal IPv4 URLs, private ranges first, then the rest. */
  urls: string[];
  /** True when interfaces exist but none carries a private address. */
  publicNetwork: boolean;
}

/** Lower rank wins: 192.168 > 10. > 172.16-31 > anything else. */
function rank(address: string): number {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  const second = address.match(/^172\.(\d{1,3})\./);
  if (second) {
    const octet = Number(second[1]);
    if (octet >= 16 && octet <= 31) return 2;
  }
  return 3;
}

function isPrivate(address: string): boolean {
  return rank(address) <= 2;
}

export function resolveLan(port: number): LanSummary {
  const addresses: Array<{ address: string; rank: number }> = [];

  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      // Link-local (169.254/16) is never a valid route for a TV on the LAN.
      if (entry.address.startsWith('169.254.')) continue;
      addresses.push({ address: entry.address, rank: rank(entry.address) });
    }
  }

  addresses.sort((a, b) => a.rank - b.rank || a.address.localeCompare(b.address));
  const urls = addresses.map((entry) => `http://${entry.address}:${port}`);
  const best = urls.length > 0 ? urls[0] : undefined;

  return {
    ...(best !== undefined ? { best } : {}),
    urls,
    publicNetwork: addresses.length > 0 && addresses.every((entry) => !isPrivate(entry.address)),
  };
}

/**
 * Every non-internal IPv4 URL for the bound port (desktop runtime consumers).
 * Backed by the same enumeration rules as resolveLan so the two never drift.
 */
export function collectLanCandidates(port: number): string[] {
  return resolveLan(port).urls;
}

/** True when the host has at least one routable (non-internal) IPv4 interface. */
export function hasPublicInterface(): boolean {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return true;
    }
  }
  return false;
}

/** Banner helper: LAN URLs for the bound port, private ranges first. */
export function lanUrls(port: number): string[] {
  return resolveLan(port).urls;
}

/** True when every routable IPv4 on this host sits outside the private ranges. */
export function onPublicNetwork(): boolean {
  const addresses: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  return addresses.length > 0 && addresses.every((address) => !isPrivate(address));
}
