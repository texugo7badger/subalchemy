/** SubAlchemy subtitle conversion pipeline (v0.1.0). */
import { detectFormat } from './detect';
import { decodeSubtitle } from './encoding';
import { convertAssToSrt } from './ass';
import { convertVttToSrt } from './vtt';
import { extractSubtitleEntry } from './zip';
import { removeAds } from './ads';
import { maybeRetime } from './retime';
import { cuesToSrt, parseSrtCues, validateCues, validateSrt, type SrtCue } from './validate';
import { decompressXz } from './xz';
import { gunzipSync } from 'fflate';
import { isBlockedAddress, isBlockedHostname } from '../security/ssrf';
import dns from 'node:dns';
import type { ConversionMeta, SubtitleCandidate, SubtitleFormat } from '../types';

export interface SubtitleInput extends Pick<SubtitleCandidate, 'url'> {
  format?: SubtitleFormat;
  fileName?: string;
}

export interface ConvertOptions {
  expectedDurationMs?: number;
  expectedRuntimeMs?: number;
  maxBytes?: number;
  timeoutMs?: number;
  removeAds?: boolean;
  format?: SubtitleFormat;
  fileName?: string;
  onWarn?: (message: string) => void;
}

export interface ConvertResult {
  srt: string;
  meta: ConversionMeta;
}
export type { ConversionMeta };

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
const DEFAULT_TIMEOUT_MS = 10_000;

// SSRF guard: refuse loopback / private / link-local / metadata / multicast
// hosts before any byte is fetched. Hostname literals are checked directly;
// DNS names are resolved once and the resolved address is also checked.
function hostnameIsBlocked(hostname: string): boolean {
  if (isBlockedHostname(hostname)) return true;
  if (/^[0-9.]+$/.test(hostname) || hostname.includes(':')) return isBlockedAddress(hostname);
  return false;
}

async function urlIsBlocked(target: string): Promise<boolean> {
  let host: string;
  try {
    host = new URL(target).hostname;
  } catch {
    return true;
  }
  if (hostnameIsBlocked(host)) return true;
  try {
    const { address } = await dns.promises.lookup(host, { all: false });
    if (isBlockedAddress(address)) return true;
  } catch {
    // Unresolved hostname: let the fetch attempt fail on its own.
  }
  return false;
}

export function convertBuffer(
  bytes: Uint8Array,
  sub: SubtitleInput,
  opts: ConvertOptions = {},
): ConvertResult | null {
  const warn = opts.onWarn ?? ((): void => undefined);
  const warnings: string[] = [];
  if (!bytes || bytes.length === 0) {
    warn('empty-bytes');
    return null;
  }

  let working = bytes;
  let detected = detectFormat(working, { fileName: sub.fileName, format: sub.format });
  let kind = detected.kind;
  let converted = false;

  if (kind === 'gz') {
    try {
      working = gunzipSync(working);
      converted = true;
      kind = detectFormat(working).kind;
    } catch {
      warn('gz-decode-failed');
      return null;
    }
  } else if (kind === 'xz') {
    try {
      working = decompressXz(working);
      converted = true;
      kind = detectFormat(working).kind;
    } catch {
      warn('xz-decode-failed');
      return null;
    }
  } else if (kind === 'zip') {
    const entry = extractSubtitleEntry(working);
    if (!entry) {
      warn('zip-no-subtitle');
      return null;
    }
    working = entry.data;
    converted = true;
    kind = detectFormat(working, entry.name).kind;
  }

  const decoded = decodeSubtitle(working);
  const text = decoded.text;

  let srt: string | null = null;
  if (kind === 'ass' || kind === 'ssa') {
    srt = convertAssToSrt(text);
    converted = true;
  } else if (kind === 'vtt') {
    srt = convertVttToSrt(text);
    converted = true;
  } else if (kind === 'srt') {
    srt = text;
  } else {
    srt = convertVttToSrt(text) ?? convertAssToSrt(text) ?? (validateSrt(text).valid ? text : null);
  }

  if (!srt) {
    warn('no-conversion');
    return null;
  }

  let cues: SrtCue[] = parseSrtCues(srt);

  if (opts.removeAds) {
    const cleaned = removeAds(srt);
    if (cleaned !== srt) warnings.push('ads-removed');
    cues = parseSrtCues(cleaned);
  }

  if (opts.expectedDurationMs && opts.expectedDurationMs > 0) {
    const rt = maybeRetime(cues, opts.expectedDurationMs);
    if (rt.retimed && rt.cues) {
      cues = rt.cues;
      warnings.push(`retimed:ratio=${(rt.ratio ?? 1).toFixed(4)}`);
    }
  }

  const finalSrt = cuesToSrt(cues);
  if (!finalSrt) {
    warn('empty-result');
    return null;
  }

  const validation = validateCues(cues);
  if (!validation.valid) {
    // Spec gate: never serve a structurally invalid subtitle.
    warn(`invalid:${validation.reason ?? 'unknown'}`);
    return null;
  }
  const meta: ConversionMeta = {
    sourceFormat: kind,
    encoding: decoded.encoding,
    converted,
    cueCount: cues.length,
    firstCueMs: validation.firstTimestampMs,
    durationMs: validation.durationMs,
    warnings,
  };

  return { srt: finalSrt, meta };
}

export interface ConvertToSrtOptions {
  format?: SubtitleFormat;
  fileName?: string;
  expectedRuntimeMs?: number;
  expectedDurationMs?: number;
  maxBytes?: number;
  timeoutMs?: number;
  removeAds?: boolean;
  onWarn?: (message: string) => void;
}

export async function convertToSrt(
  source: SubtitleCandidate,
  opts: ConvertToSrtOptions = {},
): Promise<ConvertResult | null> {
  const url = source.url;
  if (!url) return null;
  const warn = opts.onWarn ?? ((): void => undefined);
  if (await urlIsBlocked(url)) {
    warn('ssrf-blocked');
    return null;
  }
  const timeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let bytes: Uint8Array;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': BROWSER_UA },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    bytes = new Uint8Array(buf);
  } catch {
    return null;
  }
  if (opts.maxBytes && bytes.length > opts.maxBytes) return null;
  return convertBuffer(
    bytes,
    { url, format: opts.format ?? source.format, fileName: opts.fileName ?? source.fileName },
    {
      expectedDurationMs: opts.expectedRuntimeMs ?? opts.expectedDurationMs,
      removeAds: opts.removeAds ?? true,
      onWarn: opts.onWarn,
    },
  );
}

export { detectFormat, detectKind, isContainerKind } from './detect';
export { bufferToUtf8, decodeBuffer, decodeSubtitle } from './encoding';
export { convertVttToSrt, parseVtt } from './vtt';
export { assToSrt, convertAssToSrt, parseAss, parseAssCues } from './ass';
export type { AssOptions } from './ass';
export { extractBestSubtitle, extractFromZip, extractSubtitleEntry, extractSubtitleFromZip, ZipBombError } from './zip';
export type { ZipEntry, ZipEntryPick } from './zip';
export { removeAds } from './ads';
export { maybeRetime, retimeCues, retimeSrt } from './retime';
export { buildSrt, cuesToSrt, formatCues, formatTimestamp, parseSrt, parseSrtCues, validateCues, validateSrt } from './validate';
export type { SrtCue, Cue, ValidationResult } from './validate';
