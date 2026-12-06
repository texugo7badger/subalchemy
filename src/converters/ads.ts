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

function isPunctuationOnly(text: string): boolean {
  const t = stripTags(text).replace(/[\s\p{P}]+/gu, '');
  return t.length === 0;
}

function fixMojibake(text: string): string {
  const fixes: Array<[RegExp, string]> = [
    [/Ã§/g, 'ç'],
    [/Ã£/g, 'ã'],
    [/Ãµ/g, 'õ'],
    [/Ã¡/g, 'á'],
    [/Ã©/g, 'é'],
    [/Ã­/g, 'í'],
    [/Ã³/g, 'ó'],
    [/Ãº/g, 'ú'],
    [/Ã /g, 'à'],
    [/Ã¨/g, 'è'],
    [/Ã¬/g, 'ì'],
    [/Ã²/g, 'ò'],
    [/Ã¹/g, 'ù'],
    [/Ã¢/g, 'â'],
    [/Ãª/g, 'ê'],
    [/Ã®/g, 'î'],
    [/Ã´/g, 'ô'],
    [/Ã»/g, 'û'],
    [/Ã/g, 'É'],
    [/Ã/g, 'Ñ'],
    [/Ã±/g, 'ñ'],
  ];
  let result = text;
  for (const [pattern, replacement] of fixes) result = result.replace(pattern, replacement);
  return result;
}
