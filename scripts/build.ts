/**
 * Full release pipeline: typecheck → tests → embed → compile matrix.
 *
 * Usage:
 *   bun run scripts/build.ts                       # all 5 targets
 *   bun run scripts/build.ts bun-linux-x64         # specific target(s)
 *
 * Each stage stops the pipeline on failure; target-level skip/report policy
 * lives in build-desktop.ts.
 */

import { join } from 'node:path';
import { ALL_TARGETS, buildTargets } from './build-desktop';

const ROOT = join(import.meta.dir, '..');

function stage(label: string, cmd: string[]): void {
  process.stdout.write(`[build] ${label}\n`);
  const result = Bun.spawnSync({
    cmd: [process.execPath, ...cmd],
    cwd: ROOT,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) {
    process.stderr.write(`[build] ${label} FAILED (exit ${result.exitCode ?? 1})\n`);
    process.exit(result.exitCode ?? 1);
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const explicit = args.length > 0;
  const targets = explicit ? args : [...ALL_TARGETS];

  stage('typecheck', ['run', 'typecheck']);
  stage('test', ['test']);

  const { built, failed } = buildTargets(targets);

  if (failed.length > 0) {
    process.stderr.write(`[build] skipped ${failed.length}/${targets.length} target(s)\n`);
    for (const entry of failed) {
      process.stderr.write(`  - ${entry.target} (exit ${entry.exitCode})\n`);
    }
  }
  process.stdout.write(`[build] done: ${built.length}/${targets.length} binaries in dist/\n`);

  if (failed.length > 0 && (explicit || built.length === 0)) process.exit(1);
}

if (import.meta.main) main();
