#!/usr/bin/env bun
/**
 * Vercel function dependency fix-up.
 *
 * The experimental Bun/Hono build mode bundles our source but leaves some npm
 * imports external (hono, fflate, subsrt-ts). Vercel's tracer only ships a few
 * of them, so the function crashes at import time with `ResolveMessage:
 * Cannot find package 'hono'` before a single request reaches the app.
 *
 * This script scans the generated function for bare imports, resolves each
 * package from the project's node_modules and copies it into
 * `.vercel/output/functions/<fn>/node_modules/`, then proves the function can
 * boot from an isolated directory (no parent node_modules to rescue it).
 *
 * Run after `vercel build`, before `vercel deploy --prebuilt`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const DECLARED = Object.keys(
  JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies ?? {},
);
const FUNCTIONS_DIR = join(ROOT, '.vercel', 'output', 'functions');
const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(mjs|js|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Bare specifiers like `hono`, `hono/body-limit`, `@scope/pkg/sub`. */
function packagesIn(dir: string): Set<string> {
  const found = new Set<string>();
  const importRe = /(?:from\s*|import\s*\(\s*)["']([^"']+)["']/g;
  for (const file of walk(dir)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(importRe)) {
      const spec = match[1]!;
      if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('#')) continue;
      if (BUILTINS.has(spec)) continue;
      // Only real package specifiers: no spaces, quotes or prose fragments
      // that happen to follow `from "` inside log/example strings.
      if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/[\w./-]+)?$/i.test(spec)) continue;
      const parts = spec.split('/');
      found.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!);
    }
    // Dynamic requires (e.g. the CJS shim's createRequire("chardet")) never
    // appear in an import statement. Match declared runtime dependencies as
    // quoted strings anywhere in the file.
    for (const dep of DECLARED) {
      if (
        text.includes(`"${dep}"`) ||
        text.includes(`'${dep}'`) ||
        text.includes(`"${dep}/`) ||
        text.includes(`'${dep}/`)
      ) {
        found.add(dep);
      }
    }
  }
  return found;
}

function copyPackage(
  pkg: string,
  destNodeModules: string,
  seen: Set<string>,
  required: boolean,
): boolean {
  if (seen.has(pkg)) return true;
  seen.add(pkg);

  const source = join(ROOT, 'node_modules', pkg);
  const manifest = join(source, 'package.json');
  if (!existsSync(manifest)) {
    // Undeclared names are often prose fragments or optional peer references;
    // the isolated boot probe is the real gate. A missing declared runtime
    // dependency is always an error.
    if (required) console.error(`  ! ${pkg}: declared dependency is not installed`);
    else console.warn(`  ~ ${pkg}: not installed (optional/undeclared)`);
    return !required;
  }

  const dest = join(destNodeModules, pkg);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(source, dest, { recursive: true, dereference: true });

  const data = JSON.parse(readFileSync(manifest, 'utf8')) as {
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  let ok = true;
  for (const dep of Object.keys(data.dependencies ?? {})) {
    if (!copyPackage(dep, destNodeModules, seen, true)) ok = false;
  }
  for (const dep of Object.keys(data.optionalDependencies ?? {})) {
    copyPackage(dep, destNodeModules, seen, false);
  }
  for (const dep of Object.keys(data.peerDependencies ?? {})) {
    if ((data.peerDependencies ?? {})[dep]?.includes('optional')) continue;
    copyPackage(dep, destNodeModules, seen, false);
  }
  console.log(`  + ${pkg}`);
  return ok;
}

if (!existsSync(FUNCTIONS_DIR)) {
  console.error('No .vercel/output/functions — run `vercel build` first.');
  process.exit(1);
}

const functions = readdirSync(FUNCTIONS_DIR).filter((name) =>
  existsSync(join(FUNCTIONS_DIR, name, '.vc-config.json')),
);
if (functions.length === 0) {
  console.error('No function directories found.');
  process.exit(1);
}

let failed = false;
for (const fn of functions) {
  const fnDir = join(FUNCTIONS_DIR, fn);
  const nodeModules = join(fnDir, 'node_modules');
  mkdirSync(nodeModules, { recursive: true });

  const required = packagesIn(fnDir);
  console.log(`${fn}: ${required.size} external package(s)`);
  const seen = new Set<string>();
  for (const pkg of [...required].sort()) {
    if (!copyPackage(pkg, nodeModules, seen, DECLARED.includes(pkg))) failed = true;
  }

  // Boot proof from an isolated copy: parent directories must not provide any
  // node_modules escape hatch, or the deploy would pass locally and fail on
  // Vercel (the exact bug this script exists to prevent).
  const sandbox = mkdtempSync(join(tmpdir(), 'vercel-fn-'));
  try {
    cpSync(fnDir, sandbox, { recursive: true, dereference: true });
    const entry = JSON.parse(readFileSync(join(sandbox, '.vc-config.json'), 'utf8')).handler as string;
    const probe = join(sandbox, '__boot_probe.mjs');
    const paths = ['/healthz', '/manifest.json', '/configure'];
    await Bun.write(
      probe,
      [
        `const mod = await import(${JSON.stringify(join(sandbox, entry))});`,
        `const handler = mod.default;`,
        `if (!handler || typeof handler.fetch !== 'function') throw new Error('default export has no fetch()');`,
        `for (const path of ${JSON.stringify(paths)}) {`,
        `  const res = await handler.fetch(new Request('http://localhost' + path));`,
        `  const body = await res.text();`,
        `  if (res.status !== 200) throw new Error('GET ' + path + ' -> ' + res.status + ' ' + body.slice(0, 300));`,
        `  console.log('boot ok: ' + path + ' -> ' + res.status + ' ' + body.slice(0, 80).replace(/\s+/g, ' '));`,
        `}`,
      ].join('\n'),
    );
    const proc = Bun.spawnSync([process.execPath, probe], {
      cwd: sandbox,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', DATA_DIR: join(sandbox, 'data') },
    });
    const out = proc.stdout.toString().trim();
    const err = proc.stderr.toString().trim();
    if (proc.exitCode !== 0) {
      console.error(`  ! isolated boot failed (exit ${proc.exitCode})`);
      if (out) console.error(out);
      if (err) console.error(err);
      failed = true;
    } else {
      console.log(`  ✓ ${out || 'isolated boot ok'}`);
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log('Function dependencies are complete.');
