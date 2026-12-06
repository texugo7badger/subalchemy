/** ZIP extraction with zip-bomb guards (v0.1.0). Selection: .srt > .ass/.ssa >
 *  .vtt, then largest within tier. Guards enforced inside the fflate filter
 *  (BEFORE decompression): max 200 entries, max 64 MB uncompressed (total +
 *  per entry), max 100:1. Violations throw ZipBombError. */
import { unzipSync, type UnzipFileInfo } from 'fflate';

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
  kind: string;
}
export interface ZipEntryPick {
  name: string;
  data: Uint8Array;
}
export class ZipBombError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipBombError';
  }
}

const ZIP_MAX_ENTRIES = 200;
const ZIP_MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;
const ZIP_MAX_RATIO = 100;

const TIER_BY_EXT: Record<string, number> = {
  '.srt': 3, '.ass': 2, '.ssa': 2, '.vtt': 1,
};

function tierOf(name: string): number {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return 0;
  return TIER_BY_EXT[lower.slice(dot)] ?? 0;
}
function kindOf(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.ass')) return 'ass';
  if (lower.endsWith('.ssa')) return 'ssa';
  if (lower.endsWith('.vtt')) return 'vtt';
  return 'unknown';
}
function pickBest(extracted: Record<string, Uint8Array>): ZipEntryPick | null {
  const candidates: { name: string; size: number }[] = [];
  for (const name of Object.keys(extracted)) {
    if (tierOf(name) > 0) candidates.push({ name, size: extracted[name]!.length });
  }
  if (candidates.length === 0) return null;
  let best = candidates[0]!;
  for (const c of candidates) {
    const ct = tierOf(c.name);
    const bt = tierOf(best.name);
    if (ct > bt || (ct === bt && c.size > best.size)) best = c;
  }
  const data = extracted[best.name];
  if (!data) return null;
  return { name: best.name, data };
}

export function extractSubtitleEntry(buf: Uint8Array): ZipEntryPick | null {
  let entriesSeen = 0;
  let totalUncompressed = 0;
  const extracted = unzipSync(buf, {
    filter(file: UnzipFileInfo) {
      entriesSeen++;
      if (entriesSeen > ZIP_MAX_ENTRIES) throw new ZipBombError(`zip has more than ${ZIP_MAX_ENTRIES} entries`);
      if (file.name.endsWith('/')) return false;
      if (file.name.startsWith('__MACOSX/') || /(^|\/)\._/.test(file.name)) return false;
      totalUncompressed += file.originalSize;
      if (file.originalSize > ZIP_MAX_UNCOMPRESSED_BYTES) throw new ZipBombError(`entry ${file.name} exceeds 64MB uncompressed`);
      if (totalUncompressed > ZIP_MAX_UNCOMPRESSED_BYTES) throw new ZipBombError('zip exceeds 64MB total uncompressed');
      if (file.size > 0 && file.originalSize / file.size > ZIP_MAX_RATIO) throw new ZipBombError(`entry ${file.name} compression ratio above ${ZIP_MAX_RATIO}:1`);
      return tierOf(file.name) > 0;
    },
  });
  return pickBest(extracted);
}

export const extractBestSubtitle = extractSubtitleEntry;
export const extractSubtitleFromZip = extractFromZip;

export function extractFromZip(buf: Uint8Array): ZipEntry | null {
  const pick = extractSubtitleEntry(buf);
  if (!pick) return null;
  return { name: pick.name, bytes: pick.data, kind: kindOf(pick.name) };
}
