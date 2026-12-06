/** Format detection from raw bytes (magic bytes + content markers + extension). */
export type SubtitleKind = 'xz' | 'gz' | 'zip' | 'ass' | 'ssa' | 'vtt' | 'srt' | 'unknown';
export type DetectedKind = SubtitleKind;

export interface DetectResult {
  kind: SubtitleKind;
  confidence: number;
}
export type DetectionResult = DetectResult;

export interface DetectHint {
  fileName?: string;
  format?: string;
}

const EXT_MAP: Record<string, SubtitleKind> = {
  xz: 'xz', gz: 'gz', zip: 'zip', ass: 'ass', ssa: 'ssa', vtt: 'vtt', srt: 'srt',
};

const SRT_RE = /^\s*\d+\s*\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/;
const CONTAINER_KINDS: SubtitleKind[] = ['xz', 'gz', 'zip'];

function headAsLatin1(buf: Uint8Array, n: number): string {
  const len = Math.min(buf.length, n);
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(buf[i]!);
  return s;
}

export function detectFormat(buf: Uint8Array, hint?: string | DetectHint): DetectResult {
  if (!buf || buf.length < 4) return { kind: 'unknown', confidence: 0 };
  if (buf[0] === 0xfd && buf[1] === 0x37 && buf[2] === 0x7a && buf[3] === 0x58) return { kind: 'xz', confidence: 1 };
  if (buf[0] === 0x1f && buf[1] === 0x8b) return { kind: 'gz', confidence: 1 };
  if (buf[0] === 0x50 && buf[1] === 0x4b) return { kind: 'zip', confidence: 0.95 };

  const head = headAsLatin1(buf, 512);
  if (head.includes('[Script Info]') || head.includes('[V4+ Styles]') || head.includes('[V4 Styles]') || head.includes('[Events]')) return { kind: 'ass', confidence: 0.9 };
  if (head.includes('WEBVTT')) return { kind: 'vtt', confidence: 0.85 };
  if (SRT_RE.test(head)) return { kind: 'srt', confidence: 0.8 };

  if (hint) {
    if (typeof hint === 'object') {
      if (hint.format && hint.format !== 'unknown' && EXT_MAP[hint.format]) return { kind: EXT_MAP[hint.format]!, confidence: 0.7 };
      const fn = hint.fileName;
      if (fn) {
        const ext = fn.toLowerCase().split(/[?#]/)[0]!.split('.').pop();
        if (ext && EXT_MAP[ext]) return { kind: EXT_MAP[ext]!, confidence: 0.6 };
      }
      return { kind: 'unknown', confidence: 0 };
    }
    const lower = hint.toLowerCase();
    const ext = lower.split(/[?#]/)[0]!.split('.').pop();
    if (ext && EXT_MAP[ext]) return { kind: EXT_MAP[ext]!, confidence: 0.6 };
  }
  return { kind: 'unknown', confidence: 0 };
}

export function isContainerKind(kind: SubtitleKind): boolean {
  return CONTAINER_KINDS.includes(kind);
}
export const detectKind = detectFormat;
