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
import { safeFetch } from '../security/ssrf';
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
      warnings.push('retimed');
    }
  }

  const finalSrt = cuesToSrt(cues);
  if (!finalSrt) {
    warn('empty-result');
    return null;
  }

  const validation = validateCues(cues);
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
  const timeout = opts.timeoutMs ?? 15_000;
  let bytes: Uint8Array;
  try {
    const downloaded = await safeFetch(url, {
      timeoutMs: timeout,
      maxBytes: opts.maxBytes ?? 25 * 1024 * 1024,
      headers: { 'User-Agent': BROWSER_UA },
    });
    bytes = downloaded.bytes;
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
