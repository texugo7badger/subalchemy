/** SRT parsing, canonical building, and validation. */
const CR = '\r';
const LF = '\n';

export interface SrtCue {
  startMs: number;
  endMs: number;
  text: string;
}
export interface Cue extends SrtCue {
  index: number;
}
export interface ValidationResult {
  valid: boolean;
  reason: string | null;
  cuesCount: number;
  firstTimestampMs: number;
  durationMs: number;
  lastTimestampMs: number;
  overlapCount: number;
  overlap: boolean;
}

export function parseTimestamp(ts: string): number {
  const s = ts.trim().replace(',', '.');
  const m = s.match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!m) return 0;
  const h = m[1] ? parseInt(m[1], 10) : 0;
  const mm = m[2] ? parseInt(m[2], 10) : 0;
  const sec = m[3] ? parseInt(m[3], 10) : 0;
  let ms = m[4] ? parseInt(m[4], 10) : 0;
  if (m[4] && m[4].length === 2) ms *= 10;
  return (h * 3600 + mm * 60 + sec) * 1000 + ms;
}

export function msToTimestamp(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3600000);
  const mm = Math.floor((total % 3600000) / 60000);
  const sec = Math.floor((total % 60000) / 1000);
  const msc = total % 1000;
  const pad = (n: number, l: number) => String(n).padStart(l, '0');
  return `${pad(h, 2)}:${pad(mm, 2)}:${pad(sec, 2)},${pad(msc, 3)}`;
}

export function formatTimestamp(ms: number): string {
  return msToTimestamp(ms);
}

export function parseSrtCues(srt: string): Cue[] {
  const normalized = srt.split(CR + LF).join(LF).split(CR).join(LF);
  const blocks = normalized.split(new RegExp(LF + '\\s*' + LF));
  const cues: Cue[] = [];
  let idx = 1;
  for (const block of blocks) {
    const lines = block.split(LF);
    const tcLine = lines.find((l) => l.includes('-->'));
    if (!tcLine) continue;
    const m = tcLine.match(/(\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3}/);
    if (!m) continue;
    const parts = tcLine.split('-->');
    const startRaw = parts[0] ?? '';
    const endRaw = parts[1] ?? '';
    const text = lines.slice(lines.indexOf(tcLine) + 1).join(LF).replace(/^\n+|\n+$/g, '');
    cues.push({
      index: idx++,
      startMs: parseTimestamp(startRaw),
      endMs: parseTimestamp(endRaw),
      text,
    });
  }
  return cues;
}

export const parseSrt = parseSrtCues;

export function buildSrt(cues: SrtCue[]): string {
  const kept = cues.filter((c) => c.text.trim().length > 0);
  const parts: string[] = [];
  kept.forEach((c, i) => {
    const text = c.text.split(CR + LF).join(LF).split(CR).join(LF).replace(/^\n+|\n+$/g, '');
    parts.push(`${i + 1}${LF}${msToTimestamp(c.startMs)} --> ${msToTimestamp(c.endMs)}${LF}${text}`);
  });
  return parts.length ? parts.join(LF + LF) + LF : '';
}

export const cuesToSrt = buildSrt;
export const formatCues = buildSrt;

function summarize(reason: string | null, valid: boolean, cues: SrtCue[], overlapCount: number): ValidationResult {
  return {
    valid,
    reason,
    cuesCount: cues.length,
    firstTimestampMs: cues.length ? cues[0]!.startMs : 0,
    durationMs: cues.length ? cues[cues.length - 1]!.endMs - cues[0]!.startMs : 0,
    lastTimestampMs: cues.length ? cues[cues.length - 1]!.endMs : 0,
    overlapCount,
    overlap: overlapCount > 0,
  };
}

export function validateCues(cues: SrtCue[]): ValidationResult {
  if (cues.length < 1) return summarize('no-cues', false, cues, 0);
  let monotonic = true;
  let overlapCount = 0;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (c.startMs < 0) return summarize('negative-start', false, cues, overlapCount);
    if (c.endMs <= c.startMs) return summarize('end-not-after-start', false, cues, overlapCount);
    if (i > 0) {
      const prev = cues[i - 1]!;
      if (c.startMs < prev.startMs) monotonic = false;
      if (prev.endMs - c.startMs > 2000) overlapCount++;
    }
  }
  if (!monotonic) return summarize('non-monotonic', false, cues, overlapCount);
  const durationMs = cues[cues.length - 1]!.endMs - cues[0]!.startMs;
  if (durationMs <= 0) return summarize('zero-duration', false, cues, overlapCount);
  return summarize(null, true, cues, overlapCount);
}

export function validateSrt(srt: string): ValidationResult {
  return validateCues(parseSrtCues(srt));
}
