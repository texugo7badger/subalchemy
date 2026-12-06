/** ASS / SSA -> SRT conversion (v0.1.0). */
import { parse as subsrtParse } from 'subsrt-ts';
import { buildSrt, parseSrtCues, type SrtCue } from './validate';

export interface AssOptions {
  keepFormatting?: boolean;
}

// ASS drawing blocks: {\p1}...{\p0} (subsrt may strip the braces, so we read
// node.content and strip the raw {\p<digits>}..{\p0}). Built via RegExp because
// literal /\p/ triggers Unicode-property parsing under tsx.
const ASS_DRAWING_RE = new RegExp('\\{\\\\\\p\\d+\\}[\\s\\S]*?\\{\\\\\\p0\\}', 'g');

export function convertAssToSrt(ass: string, opts: AssOptions = {}): string | null {
  if (!ass || typeof ass !== 'string') return null;
  try {
    const parsed = subsrtParse(ass) as Array<{
      type?: string;
      start?: number;
      end?: number;
      text?: string;
      content?: string;
    }>;
    const caps: SrtCue[] = [];
    for (const node of parsed) {
      if (node && node.type === 'caption' && typeof node.start === 'number') {
        const raw = node.content ?? node.text ?? '';
        const text = cleanAssText(raw, opts.keepFormatting);
        if (text.trim()) caps.push({ startMs: node.start, endMs: node.end ?? node.start, text });
      }
    }
    if (caps.length) return buildSrt(caps);
  } catch {
    // fall back to custom parser
  }
  return customAssToSrt(ass, opts);
}

export const assToSrt = convertAssToSrt;

export function parseAss(content: string, opts: AssOptions = {}): SrtCue[] {
  const srt = customAssToSrt(content, opts);
  return srt ? parseSrtCues(srt) : [];
}
export const parseAssCues = parseSrtCues;

function cleanAssText(raw: string, keepFormatting?: boolean): string {
  let s = raw;
  if (keepFormatting) {
    s = s.replace(/\\i1/g, '<i>').replace(/\\i0/g, '</i>').replace(/\\b1/g, '<b>').replace(/\\b0/g, '</b>');
  }
  s = s.replace(ASS_DRAWING_RE, '');
  s = s.replace(/\{[^}]*\}/g, '');
  s = s.replace(/\\N/g, '\n').replace(/\\n/g, '\n').replace(/\\h/g, ' ');
  return s.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).join('\n').trim();
}

function parseAssTime(t: string): number | null {
  t = t.trim();
  if (!t) return null;
  const parts = t.split(':');
  let h = 0; let m = 0; let s = 0;
  if (parts.length === 3) {
    h = +parts[0]!; m = +parts[1]!; s = parseFloat(parts[2]!);
  } else if (parts.length === 2) {
    m = +parts[0]!; s = parseFloat(parts[1]!);
  } else {
    s = parseFloat(parts[0]!);
  }
  if (Number.isNaN(h) || Number.isNaN(m) || Number.isNaN(s)) return null;
  return Math.round((h * 3600 + m * 60 + s) * 1000);
}

function splitFields(body: string, count: number): string[] {
  if (count <= 0) return [body];
  const parts = body.split(',');
  const out: string[] = [];
  for (let i = 0; i < count - 1; i++) out.push(parts[i] ?? '');
  out.push(parts.slice(count - 1).join(','));
  return out;
}

function customAssToSrt(ass: string, opts: AssOptions): string | null {
  const lines = ass.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let inEvents = false;
  let formatFields: string[] = [];
  let textIdx = -1;
  const caps: SrtCue[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (/^\[Events\]/i.test(t)) { inEvents = true; continue; }
    if (/^\[/i.test(t)) { inEvents = false; continue; }
    if (!inEvents) continue;

    if (/^Format:/i.test(t)) {
      formatFields = t.replace(/^Format:/i, '').split(',').map((f) => f.trim());
      textIdx = formatFields.indexOf('Text');
      continue;
    }

    if (/^Dialogue:/i.test(t)) {
      const body = t.slice(t.indexOf(':') + 1);
      const fields = splitFields(body, formatFields.length);
      const start = parseAssTime(fields[1] ?? '');
      const end = parseAssTime(fields[2] ?? '');
      if (start === null || end === null) continue;
      const textRaw = textIdx >= 0 ? fields.slice(textIdx).join(',') : body;
      const text = cleanAssText(textRaw, opts.keepFormatting);
      if (text.trim()) caps.push({ startMs: start, endMs: end, text });
    }
  }

  if (!caps.length) return null;
  return buildSrt(caps);
}
