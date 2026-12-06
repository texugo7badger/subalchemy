/**
 * Converter regression suite — real fixtures, no network.
 *
 * Every fixture under tests/fixtures/ is a real, small file. Assertions cover
 * the conversion contract the addon promises to Stremio: VTT/ASS/SSA/ZIP/GZ/XZ
 * become clean SRT, latin-1 accents survive, ads and SDH-only blocks are
 * removed without touching dialogue, and retiming never fires out of bounds.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  convertBuffer,
  convertVttToSrt,
  convertAssToSrt,
  decodeSubtitle,
  detectFormat,
  extractFromZip,
  extractSubtitleEntry,
  isContainerKind,
  maybeRetime,
  parseAss,
  parseSrtCues,
  parseVtt,
  cuesToSrt,
  removeAds,
  retimeSrt,
  type SrtCue,
} from '../src/converters';
import { zipSync } from 'fflate';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(import.meta.dir, 'fixtures', name)));
const fixtureText = (name: string): string => readFileSync(join(import.meta.dir, 'fixtures', name), 'utf8');

const input = { url: 'https://fixture.test/sample' } as const;

describe('VTT -> SRT', () => {
  test('skips NOTE/STYLE/REGION, strips voice/class/formatting tags, decodes entities', () => {
    const cues = parseVtt(fixtureText('sample.vtt'));
    expect(cues).toHaveLength(3);
    expect(cues[0]!.text).toBe('Olá, mundo & bem-vindos.');
    expect(cues[1]!.text).toBe('Segunda linha em itálico.');
    expect(cues[2]!.text).toBe('Timestamp inline removido');
    expect(cues[0]!.startMs).toBe(1000);
    expect(cues[0]!.endMs).toBe(3500);
  });

  test('normalized output matches the committed snapshot exactly', () => {
    const srt = convertVttToSrt(fixtureText('sample.vtt'));
    expect(srt).toBe(fixtureText('sample.vtt.expected.srt'));
  });

  test('detects WEBVTT from bytes and converts through the pipeline', () => {
    expect(detectFormat(fixture('sample.vtt')).kind).toBe('vtt');
    const result = convertBuffer(fixture('sample.vtt'), input);
    expect(result).not.toBeNull();
    expect(result!.meta.sourceFormat).toBe('vtt');
    expect(result!.meta.converted).toBe(true);
    expect(result!.meta.cueCount).toBe(3);
    expect(result!.srt).toContain('Olá, mundo & bem-vindos.');
  });
});

describe('ASS / SSA -> SRT', () => {
  test('strips override blocks and drawing commands, keeps dialogue and line breaks', () => {
    const srt = convertAssToSrt(fixtureText('sample.ass'));
    expect(srt).not.toBeNull();
    const cues = parseSrtCues(srt!);
    expect(cues).toHaveLength(3);
    expect(cues[0]!.text).toBe('Primeira linha');
    expect(cues[1]!.text).toBe('Desenho removido');
    expect(cues[2]!.text).toBe('Linha um\nLinha dois');
  });

  test('detects and converts ASS through convertBuffer', () => {
    expect(detectFormat(fixture('sample.ass')).kind).toBe('ass');
    const result = convertBuffer(fixture('sample.ass'), input);
    expect(result!.meta.sourceFormat).toBe('ass');
    expect(result!.meta.cueCount).toBe(3);
    expect(result!.srt).not.toContain('{\\i1}');
  });

  test('converts a legacy SSA events table', () => {
    const ssa = [
      '[Script Info]',
      'ScriptType: v4.00',
      '',
      '[Events]',
      'Format: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: Marked=0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Legenda SSA',
    ].join('\n');
    const srt = convertAssToSrt(ssa);
    expect(srt).toContain('Legenda SSA');
    const cues = parseSrtCues(srt!);
    expect(cues[0]!.startMs).toBe(1000);
    expect(cues[0]!.endMs).toBe(2500);
  });

  test('parseAss uses the dependency-free fallback parser', () => {
    const cues = parseAss(fixtureText('sample.ass'));
    expect(cues).toHaveLength(3);
    expect(cues[1]!.text).toBe('Desenho removido');

    const formatted = parseAss(fixtureText('sample.ass'), { keepFormatting: true });
    expect(formatted).toHaveLength(3);
    expect(formatted[0]!.text).toContain('Primeira linha');
  });

  test('malformed ASS returns null instead of throwing', () => {
    expect(convertAssToSrt(undefined as unknown as string)).toBeNull();
    expect(convertAssToSrt('this is not a subtitle file')).toBeNull();
  });
});

describe('format detection hints', () => {
  test('magic bytes win over a misleading extension', () => {
    expect(detectFormat(fixture('sample.srt'), { fileName: 'wrong.ass' }).kind).toBe('srt');
  });

  test('falls back to format and file-name hints for markerless text', () => {
    const plain = new TextEncoder().encode('plain text without markers');
    expect(detectFormat(plain, { format: 'ass' }).kind).toBe('ass');
    expect(detectFormat(plain, { fileName: 'movie.vtt' }).kind).toBe('vtt');
    expect(detectFormat(plain, 'movie.ssa').kind).toBe('ssa');
    expect(detectFormat(plain).kind).toBe('unknown');
    expect(detectFormat(new Uint8Array(2)).kind).toBe('unknown');
  });

  test('container classification', () => {
    expect(isContainerKind('zip')).toBe(true);
    expect(isContainerKind('gz')).toBe(true);
    expect(isContainerKind('xz')).toBe(true);
    expect(isContainerKind('srt')).toBe(false);
  });
});

describe('SRT passthrough and encoding', () => {
  test('valid SRT passes through with cue facts preserved', () => {
    const result = convertBuffer(fixture('sample.srt'), input);
    expect(result).not.toBeNull();
    expect(result!.meta.sourceFormat).toBe('srt');
    expect(result!.meta.cueCount).toBe(5);
    expect(result!.meta.firstCueMs).toBe(1000);
    expect(result!.srt).toContain('Olá, esta é a primeira fala.');
  });

  test('latin-1 accents decode without mojibake', () => {
    const decoded = decodeSubtitle(fixture('sample-latin1.srt'));
    expect(decoded.text).toContain('Coração');
    expect(decoded.text).toContain('ação');
    expect(decoded.text).not.toContain('Ã§');

    const result = convertBuffer(fixture('sample-latin1.srt'), input);
    expect(result!.srt).toContain('Coração, ação, não e avó.');
    expect(result!.srt).toContain('Água, café e pão.');
  });
});

describe('container formats', () => {
  test('ZIP prefers .srt over .ass within the archive', () => {
    const entry = extractSubtitleEntry(fixture('sample.zip'));
    expect(entry).not.toBeNull();
    expect(entry!.name.endsWith('.srt')).toBe(true);

    const result = convertBuffer(fixture('sample.zip'), input);
    expect(result).not.toBeNull();
    expect(result!.meta.cueCount).toBe(5);
    expect(result!.meta.converted).toBe(true);
  });

  test('extractFromZip reports the picked entry kind', () => {
    const entry = extractFromZip(fixture('sample.zip'));
    expect(entry!.kind).toBe('srt');
    expect(entry!.bytes.length).toBeGreaterThan(0);
  });

  test('a ZIP without a subtitle resolves to null', () => {
    const archive = zipSync({ 'readme.txt': new TextEncoder().encode('nothing here') });
    expect(extractSubtitleEntry(archive)).toBeNull();
  });

  test('GZ decompresses and converts the inner VTT', () => {
    expect(detectFormat(fixture('sample.gz')).kind).toBe('gz');
    const result = convertBuffer(fixture('sample.gz'), input);
    expect(result).not.toBeNull();
    expect(result!.meta.sourceFormat).toBe('vtt');
    expect(result!.meta.cueCount).toBe(3);
    expect(result!.srt).toContain('Segunda linha em itálico.');
  });

  test('XZ decompresses and passes the inner SRT through', () => {
    expect(detectFormat(fixture('sample.xz')).kind).toBe('xz');
    const result = convertBuffer(fixture('sample.xz'), input);
    expect(result).not.toBeNull();
    expect(result!.meta.sourceFormat).toBe('srt');
    expect(result!.meta.cueCount).toBe(5);
  });

  test('empty input returns null with a warning instead of throwing', () => {
    const warnings: string[] = [];
    expect(convertBuffer(new Uint8Array(0), input, { onWarn: (m) => warnings.push(m) })).toBeNull();
    expect(warnings).toContain('empty-bytes');
  });
});

describe('ad and SDH removal', () => {
  test('drops ad/watermark cues but preserves every dialogue cue', () => {
    const cleaned = removeAds(fixtureText('sample.srt'));
    expect(cleaned).not.toContain('VIP member');
    expect(cleaned).not.toContain('Legendas por SubAlchemy');
    // Hop contract (engine): "Keep hearing-impaired tags" — SDH survives.
    expect(cleaned).toContain('[risos]');
    expect(cleaned).toContain('Olá, esta é a primeira fala.');
    expect(cleaned).toContain('A segunda fala tem acentuação: coração, ação, não.');
    expect(parseSrtCues(cleaned)).toHaveLength(3);
  });

  test('convertBuffer reports the ads-removed warning', () => {
    const result = convertBuffer(fixture('sample.srt'), input, { removeAds: true });
    expect(result!.meta.warnings).toContain('ads-removed');
    expect(result!.srt).not.toContain('VIP member');
  });
});

describe('retiming', () => {
  const cues: SrtCue[] = Array.from({ length: 12 }, (_, i) => ({
    startMs: i * 8000,
    endMs: i * 8000 + 2000,
    text: `Fala ${i + 1}`,
  }));

  test('scales every cue when the ratio is inside 0.94-1.06 and off by >=2%', () => {
    const span = cues[cues.length - 1]!.endMs - cues[0]!.startMs; // 90_000 ms
    const out = maybeRetime(cues, span * 1.04);
    expect(out.retimed).toBe(true);
    expect(out.ratio).toBeCloseTo(1.04, 5);
    expect(out.cues![0]!.startMs).toBe(0);
    expect(out.cues![out.cues!.length - 1]!.endMs).toBe(Math.round(span * 1.04));
  });

  test('never fires with fewer than 10 cues or outside the ratio window', () => {
    expect(maybeRetime(cues.slice(0, 9), 90_000 * 1.05).retimed).toBe(false);
    expect(maybeRetime(cues, 90_000 * 1.5).retimed).toBe(false);
    expect(maybeRetime(cues, 0).retimed).toBe(false);
  });

  test('retimeSrt returns the original text when no retime applies', () => {
    const srt = cuesToSrt(cues);
    const out = retimeSrt(srt, { expectedDurationMs: 90_000 * 3 });
    expect(out.retimed).toBe(false);
    expect(out.srt).toBe(srt);
  });
});
