/** Spam / watermark removal while preserving dialogue (v0.1.0). */
import { parseSrtCues, cuesToSrt, type SrtCue } from './validate';

const AD_TOKENS = [
  'advertise your product',
  'become vip',
  'support us',
  'subtitles by',
  'sync by',
  'corrigido por',
  'legendas por',
  'download more',
  'opensubtitles',
  'subscene',
  'addic7ed',
  'yify',
  'osdb',
];

const SDH_TAG_RE = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|#[^#]*#/g;
const MUSIC_RE = /^[\uFEFF\s\u266A\u266B]*$/;

export function removeAds(content: string): string {
  if (!content || typeof content !== 'string') return content ?? '';
  const cues = parseSrtCues(content);
  if (cues.length === 0) return content;

  const kept: SrtCue[] = [];
  let prevText = '';
  for (const cue of cues) {
    let text = cue.text;
    text = stripTags(text);
    if (isAdCue(text)) continue;
    if (isSdhOnlyBlock(text)) continue;
    text = stripSpeakerAndSdh(text);
    text = fixMojibake(text);
    if (!text.trim()) continue;
    if (isPunctuationOnly(text)) continue;
    if (text === prevText) continue;
    prevText = text;
    kept.push({ startMs: cue.startMs, endMs: cue.endMs, text });
  }
  return cuesToSrt(kept);
}

function stripTags(s: string): string {
  return s
    .replace(/\{[^}]*\}/g, '')
    .replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, '')
    .replace(/<[a-zA-Z][^>]*>/g, '');
}

function isAdCue(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return true;
  if (/^[a-z0-9.-]+\.(com|net|org|io|tv|ru|to|info)$/.test(t)) return true;
  if (/(^|\s)www\./.test(t)) return true;
  if (/https?:\/\//.test(t)) return true;
  if (/\S+@\S+/.test(t)) return true;
  return AD_TOKENS.some((tok) => t.includes(tok));
}

function isSdhOnlyBlock(text: string): boolean {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return true;
  return lines.every((l) => {
    const stripped = l.replace(SDH_TAG_RE, '').trim();
    return stripped === '' || MUSIC_RE.test(stripped);
  });
}

function stripSpeakerAndSdh(line: string): string {
  let l = line;
  l = l.replace(/^\[[^\]]*\]\s+/, ' ');
  l = l.replace(/\[[^\]]*\]/g, ' ');
  l = l.replace(/\([^)]*\)/g, ' ');
  l = l.replace(/\{[^}]*\}/g, ' ');
  l = l.replace(/[\u266A\u266B]/g, '');
  return l.replace(/\s{2,}/g, ' ').trim();
}

function isPunctuationOnly(text: string): boolean {
  const t = stripTags(text).replace(/[\s\p{P}]+/gu, '');
  return t.length === 0;
}

function fixMojibake(text: string): string {
  const fixes: Array<[RegExp, string]> = [
    [/\u00C3\u00A7/g, '\u00E7'],
    [/\u00C3\u00A3/g, '\u00E3'],
    [/\u00C3\u00B5/g, '\u00F5'],
    [/\u00C3\u00A1/g, '\u00E1'],
    [/\u00C3\u00A9/g, '\u00E9'],
    [/\u00C3\u00AD/g, '\u00ED'],
    [/\u00C3\u00B3/g, '\u00F3'],
    [/\u00C3\u00BA/g, '\u00FA'],
    [/\u00C3\u00A0/g, '\u00E0'],
    [/\u00C3\u00A8/g, '\u00E8'],
    [/\u00C3\u00AC/g, '\u00EC'],
    [/\u00C3\u00B2/g, '\u00F2'],
    [/\u00C3\u00B9/g, '\u00F9'],
    [/\u00C3\u00A2/g, '\u00E2'],
    [/\u00C3\u00AA/g, '\u00EA'],
    [/\u00C3\u00AE/g, '\u00EE'],
    [/\u00C3\u00B4/g, '\u00F4'],
    [/\u00C3\u00BB/g, '\u00FB'],
    [/\u00C3\u00C9/g, '\u00C9'],
    [/\u00C3\u00D1/g, '\u00D1'],
    [/\u00C3\u00F1/g, '\u00F1'],
  ];
  let result = text;
  for (const [pattern, replacement] of fixes) result = result.replace(pattern, replacement);
  return result;
}
