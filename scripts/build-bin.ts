/**
 * Cross-compile standalone binaries with `bun build --compile`.
 * Usage: bun run build:bin [target ...]
 *
 * Default matrix covers desktop (win/mac/linux) and Linux servers.
 * ARM64 macOS requires an Apple Silicon host for a runnable binary, but Bun
 * still emits a correctly-targeted artifact elsewhere.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_TARGETS = [
  'bun-linux-x64',
  'bun-linux-arm64',
  'bun-darwin-x64',
  'bun-darwin-arm64',
  'bun-windows-x64',
] as const;

const ROOT = join(import.meta.dir, '..');
const OUT_DIR = join(ROOT, 'bin');

function binaryName(target: string): string {
  const base = `subalchemy-${target.replace(/^bun-/, '')}`;
  return target.includes('windows') ? `${base}.exe` : base;
}

function main(): void {
  const targets = process.argv.slice(2).length > 0 ? process.argv.slice(2) : [...DEFAULT_TARGETS];
  mkdirSync(OUT_DIR, { recursive: true });

  for (const target of targets) {
    const outfile = join(OUT_DIR, binaryName(target));
    process.stdout.write(`building ${target} -> ${outfile}\n`);
    const result = Bun.spawnSync({
      cmd: [
        process.execPath,
        'build',
        '--compile',
        `--target=${target}`,
        '--minify',
        join(ROOT, 'src', 'desktop-entry.ts'),
        `--outfile=${outfile}`,
      ],
      stdout: 'inherit',
      stderr: 'inherit',
      cwd: ROOT,
    });
    if (result.exitCode !== 0) {
      process.stderr.write(`failed: ${target} (exit ${result.exitCode})\n`);
      process.exit(result.exitCode ?? 1);
    }
  }

  process.stdout.write(`done: ${targets.length} binaries in bin/\n`);
}

main();
