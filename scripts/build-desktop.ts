/**
 * Cross-compile single-file binaries with `bun build --compile --minify`.
 *
 * Usage:
 *   bun run scripts/build-desktop.ts                  # full 5-target matrix
 *   bun run scripts/build-desktop.ts bun-linux-x64   # specific target(s)
 *
 * Runs embed-assets first (the binary must carry its own UI), skips a failing
 * target with a clear report instead of aborting the wave, and rewrites
 * dist/checksums.txt (sha256sum -c compatible) for the binaries that built.
 * Explicitly requested targets fail the run on any error; the default matrix
 * fails only when nothing built.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { embedAssets } from './embed-assets';

const ROOT = join(import.meta.dir, '..');
export const OUT_DIR = join(ROOT, 'dist');
const ENTRY = join(ROOT, 'src', 'index.ts');

export const ALL_TARGETS = [
  'bun-linux-x64',
  'bun-linux-arm64',
  'bun-darwin-x64',
  'bun-darwin-arm64',
  'bun-windows-x64',
] as const;

export function binaryName(target: string): string {
  const base = `subalchemy-${target.replace(/^bun-/, '')}`;
  return target.includes('windows') ? `${base}.exe` : base;
}

export interface BuildReport {
  built: string[];
  failed: Array<{ target: string; exitCode: number }>;
}

export function buildTargets(targets: readonly string[]): BuildReport {
  embedAssets();
  mkdirSync(OUT_DIR, { recursive: true });

  const built: string[] = [];
  const failed: Array<{ target: string; exitCode: number }> = [];

  for (const target of targets) {
    const name = binaryName(target);
    process.stdout.write(`[build-desktop] ${target} -> dist/${name}\n`);
    const result = Bun.spawnSync({
      cmd: [
        process.execPath,
        'build',
        '--compile',
        `--target=${target}`,
        '--minify',
        ENTRY,
        `--outfile=${join(OUT_DIR, name)}`,
      ],
      cwd: ROOT,
      stdout: 'inherit',
      stderr: 'inherit',
    });
    if (result.exitCode === 0) {
      built.push(name);
    } else {
      // Skip this target, keep the wave going — reported at the end.
      failed.push({ target, exitCode: result.exitCode ?? 1 });
    }
  }

  writeChecksums(built);
  return { built, failed };
}

export function writeChecksums(names: string[]): string {
  const lines = [...names]
    .sort()
    .map((name) => {
      const digest = createHash('sha256').update(readFileSync(join(OUT_DIR, name))).digest('hex');
      return `${digest}  ${name}`;
    });
  const out = join(OUT_DIR, 'checksums.txt');
  writeFileSync(out, lines.length > 0 ? `${lines.join('\n')}\n` : '', 'utf8');
  return out;
}

function main(): void {
  const args = process.argv.slice(2);
  const explicit = args.length > 0;
  const targets = explicit ? args : [...ALL_TARGETS];

  const { built, failed } = buildTargets(targets);

  if (failed.length > 0) {
    process.stderr.write(`[build-desktop] skipped ${failed.length}/${targets.length} target(s):\n`);
    for (const entry of failed) {
      process.stderr.write(`  - ${entry.target} (exit ${entry.exitCode})\n`);
    }
  }
  process.stdout.write(`[build-desktop] built ${built.length}/${targets.length} -> dist/\n`);
  process.stdout.write('[build-desktop] checksums -> dist/checksums.txt\n');

  if (failed.length > 0 && (explicit || built.length === 0)) process.exit(1);
}

if (import.meta.main) main();
