/** Encoding detection + decoding to UTF-8 text (v0.1.0). */
import { detect as chardetDetect } from 'chardet';
import { decode as iconvDecode } from 'iconv-lite';

export interface DecodeResult {
  text: string;
  encoding: string;
  confidence?: number;
}

const ENCODING_MAP: Record<string, string> = {
  'UTF-8': 'utf-8',
  ASCII: 'utf-8',
  'ISO-8859-1': 'iso-8859-1',
  'ISO-8859-2': 'iso-8859-2',
  'ISO-8859-15': 'iso-8859-15',
  'windows-1250': 'windows-1250',
  'windows-1251': 'windows-1251',
  'windows-1252': 'windows-1252',
  Big5: 'big5',
  GB2312: 'gb2312',
  GBK: 'gbk',
  'GB18030': 'gb18030',
  'EUC-KR': 'euc-kr',
  'EUC-JP': 'euc-jp',
  Shift_JIS: 'shift-jis',
  'KOI8-R': 'koi8-r',
};

function mapEncoding(name: string | null): string {
  if (!name) return 'windows-1252';
  return ENCODING_MAP[name] ?? name.toLowerCase();
}

function usesCp1252Range(buf: Uint8Array): boolean {
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i++) {
    const b = buf[i] ?? 0;
    if (b >= 0x80 && b <= 0x9f) return true;
  }
  return false;
}

function finalize(text: string, encoding: string, confidence: number): DecodeResult {
  const cleaned = text
    .replace(/\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  return { text: cleaned, encoding, confidence };
}

export function decodeSubtitle(buf: Uint8Array): DecodeResult {
  if (!buf || buf.length === 0) return { text: '', encoding: 'utf-8', confidence: 1 };
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return finalize(new TextDecoder('utf-8').decode(buf.subarray(3)), 'utf-8', 1);
  if (buf[0] === 0xff && buf[1] === 0xfe) return finalize(iconvDecode(buf.subarray(2), 'utf-16le'), 'utf-16le', 1);
  if (buf[0] === 0xfe && buf[1] === 0xff) return finalize(iconvDecode(buf.subarray(2), 'utf-16be'), 'utf-16be', 1);

  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return finalize(utf8, 'utf-8', 0.95);
  } catch {
    // not strict UTF-8
  }

  const detected = chardetDetect(buf);
  let enc = detected ? mapEncoding(detected) : 'windows-1252';
  if (enc === 'iso-8859-1' && usesCp1252Range(buf)) enc = 'windows-1252';

  let text = iconvDecode(buf, enc);
  if (!text && enc !== 'windows-1252') text = iconvDecode(buf, 'windows-1252');
  if (!text) text = iconvDecode(buf, 'iso-8859-1');
  return finalize(text, enc, 0.7);
}

export function bufferToUtf8(buf: Uint8Array): string {
  return decodeSubtitle(buf).text;
}
export const decodeBuffer = decodeSubtitle;
