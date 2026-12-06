/** WebVTT -> SRT. Skips NOTE/STYLE/REGION, strips voice/class/formatting tags
 *  and inline cue timestamps, decodes entities, drops empty cues. */
import { cuesToSrt, type SrtCue } from './validate';

const TIMING_RE = /^((?:\d{1,}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,}:)?\d{2}:\d{2}[.,]\d{3})/;
const TS_RE = /^(?:(\d{1,}):)?(\d{2}):(\d{2})[.,](\d{3})$/;
const BLOCK_HEADER_RE = /^(NOTE|STYLE|REGION)(?:\s|$)/;
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

function parseVttTimestamp(ts: string): number | null {
  const m = TS_RE.exec(ts.trim());
  if (!m || m[2] === undefined || m[3] === undefined || m[4] === undefined) return null;
  const hours = Number(m[1] ?? '0');
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const millis = Number(m[4]);
  if (![hours, minutes, seconds, millis].every(Number.isFinite)) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function cleanCueText(raw: string): string {
  let t = raw;
  t = t.replace(/<\d{1,2}:(?:\d{2}:)?\d{2}[.,]\d{3}>/g, '');
  t = t.replace(/<\/?v[^>]*>/gi, '');
  t = t.replace(/<\/?c[^>]*>/gi, '');
  t = t.replace(/<\/?lang[^>]*>/gi, '');
  t = t.replace(/<\/?(?:i|b|u|s|ruby|rt|font)\b[^>]*>/gi, '');
  t = t.replace(/<[a-zA-Z][^>]*>/g, '');
  t = decodeEntities(t);
  return t.split('\n').map((l) => l.trim()).filter((l) => l !== '').join('\n');
}

export function parseVtt(content: string): SrtCue[] {
  if (!content) return [];
  const lines = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: SrtCue[] = [];
  let i = 0;

  if ((lines[0] ?? '').trimStart().startsWith('WEBVTT')) {
    i = 1;
    while (i < lines.length && (lines[i] ?? '').trim() !== '') i++;
  }

  while (i < lines.length) {
    const block: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() !== '') {
      block.push(lines[i] ?? '');
      i++;
    }
    while (i < lines.length && (lines[i] ?? '').trim() === '') i++;
    if (block.length === 0) continue;

    const first = (block[0] ?? '').trim();
    if (BLOCK_HEADER_RE.test(first)) continue;

    let timingIdx = -1;
    for (let k = 0; k < block.length; k++) {
      if (TIMING_RE.test(block[k] ?? '')) { timingIdx = k; break; }
    }
    if (timingIdx === -1) continue;

    const m = TIMING_RE.exec(block[timingIdx] ?? '');
    if (!m || m[1] === undefined || m[2] === undefined) continue;
    const start = parseVttTimestamp(m[1]);
    const end = parseVttTimestamp(m[2]);
    if (start === null || end === null || start < 0 || end <= start) continue;

    const text = cleanCueText(block.slice(timingIdx + 1).join('\n'));
    if (text === '') continue;
    cues.push({ startMs: start, endMs: end, text });
  }
  return cues;
}

export function convertVttToSrt(content: string): string | null {
  const cues = parseVtt(content);
  return cues.length > 0 ? cuesToSrt(cues) : null;
}
