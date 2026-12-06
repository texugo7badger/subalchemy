/** Linear timestamp retiming (v0.1.0). Fires ONLY when ALL hold: >= 10 cues,
 *  expected duration > 0, ratio in [0.94, 1.06], |1 - ratio| >= 0.02. */
import { buildSrt, parseSrtCues, type SrtCue } from './validate';

const MIN_RATIO = 0.94;
const MAX_RATIO = 1.06;
const MIN_DELTA_FROM_1 = 0.02;
const MIN_CUES = 10;

export interface RetimeOptions {
  expectedDurationMs: number;
}
export interface RetimeResult {
  retimed: boolean;
  srt: string;
  ratio: number;
}
export interface RetimeCueResult {
  retimed: boolean;
  cues?: SrtCue[];
  ratio?: number;
}

export function maybeRetime(cues: SrtCue[], expectedDurationMs: number): RetimeCueResult {
  if (!expectedDurationMs || expectedDurationMs <= 0) return { retimed: false, cues, ratio: 1 };
  if (cues.length < MIN_CUES) return { retimed: false, cues, ratio: 1 };
  const first = cues[0]!;
  const last = cues[cues.length - 1]!;
  const duration = last.endMs - first.startMs;
  if (duration <= 0) return { retimed: false, cues, ratio: 1 };
  const ratio = expectedDurationMs / duration;
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) return { retimed: false, cues, ratio: 1 };
  if (Math.abs(1 - ratio) < MIN_DELTA_FROM_1) return { retimed: false, cues, ratio: 1 };
  const scaled: SrtCue[] = cues.map((c) => {
    const start = Math.round(c.startMs * ratio);
    const end = Math.max(start + 1, Math.round(c.endMs * ratio));
    return { startMs: start, endMs: end, text: c.text };
  });
  return { retimed: true, cues: scaled, ratio };
}

export function retimeCues(cues: SrtCue[], opts: RetimeOptions): RetimeCueResult {
  return maybeRetime(cues, opts.expectedDurationMs);
}

export function retimeSrt(srt: string, opts: RetimeOptions): RetimeResult {
  const cues = parseSrtCues(srt);
  const rt = maybeRetime(cues, opts.expectedDurationMs);
  return { retimed: rt.retimed, srt: buildSrt(rt.cues ?? cues), ratio: rt.ratio ?? 1 };
}
