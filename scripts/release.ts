/**
 * SubAlchemy release pipeline.
 *
 * Usage:
 *   bun run release                            embed + typecheck + build-desktop + manifests + att archives
 *   bun run release -- --skip-build            manifests + att archives from the current dist/
 *   bun run release -- --dry-run --skip-build  manifests only (no build, no archives)
 *   bun run release -- --version 0.1.1         bump VERSION, package.json and the CHANGELOG heading
 *
 * Outputs:
 *   release/update-manifest.json             stable-channel update manifest (sha256 per artifact)
 *   dist/att/subalchemy-<version>.tar.gz     binaries + manifest + checksums + README + .env.production.example
 *   dist/att/subalchemy-<version>.zip        same contents, zip container
 *
 * Never prints secrets: .env.production.example is copied verbatim and is a
 * template with empty values by construction.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync, zipSync, type Zippable } from 'fflate';

const ROOT = join(import.meta.dir, '..');
const DIST = join(ROOT, 'dist');
const ATT_DIR = join(DIST, 'att');
const RELEASE_DIR = join(ROOT, 'release');

const ADDON_ID = 'org.subalchemy.addon';
const MANIFEST_URL = 'https://subalchemy.7badger.com/manifest.json';
const CHANNEL = 'stable';
const DOCKER_IMAGE = 'ghcr.io/texugo7badger/subalchemy';

interface Target {
  file: string;
  os: string;
  arch: string;
}

/** The five shipped bun build --compile targets (see scripts/build-desktop.ts). */
const TARGETS: readonly Target[] = [
  { file: 'subalchemy-linux-x64', os: 'linux', arch: 'x64' },
  { file: 'subalchemy-linux-arm64', os: 'linux', arch: 'arm64' },
  { file: 'subalchemy-darwin-x64', os: 'darwin', arch: 'x64' },
  { file: 'subalchemy-darwin-arm64', os: 'darwin', arch: 'arm64' },
  { file: 'subalchemy-windows-x64.exe', os: 'windows', arch: 'x64' },
];

interface Artifact {
  os: string;
  arch: string;
  file: string;
  sha256: string;
  bytes: number;
}

interface UpdateManifest {
  version: string;
  releasedAt: string;
  channel: string;
  addonId: string;
  manifestUrl: string;
  artifacts: Artifact[];
  docker: { image: string; tag: string };
  notes: string;
}

interface Options {
  skipBuild: boolean;
  dryRun: boolean;
  bumpTo: string | undefined;
}

function parseArgs(argv: readonly string[]): Options {
  const opts: Options = { skipBuild: false, dryRun: false, bumpTo: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined || arg === '--') continue;
    if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--version') {
      const value = argv[i + 1];
      if (value === undefined) {
        process.stderr.write('✗ --version needs a value (e.g. --version 0.1.1)\n');
        process.exit(2);
      }
      opts.bumpTo = value;
      i++;
    } else if (arg.startsWith('--version=')) {
      opts.bumpTo = arg.slice('--version='.length);
    } else {
      process.stderr.write(`✗ unknown argument: ${arg}\n`);
      process.exit(2);
    }
  }
  return opts;
}

function readVersion(): string {
  const file = join(ROOT, 'VERSION');
  if (existsSync(file)) {
    const value = readFileSync(file, 'utf8').trim();
    if (/^\d+\.\d+\.\d+/.test(value)) return value;
    process.stderr.write(`✗ VERSION is malformed: ${value}\n`);
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version?: string };
  if (pkg.version !== undefined) return pkg.version;
  process.stderr.write('✗ no VERSION file and no package.json version\n');
  process.exit(1);
}

/** --version: bump VERSION, package.json and insert the CHANGELOG heading. */
function bumpVersion(next: string): void {
  if (!/^\d+\.\d+\.\d+$/.test(next)) {
    process.stderr.write(`✗ version must be semver x.y.z, got: ${next}\n`);
    process.exit(2);
  }
  writeFileSync(join(ROOT, 'VERSION'), `${next}\n`, 'utf8');

  const pkgPath = join(ROOT, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  pkg.version = next;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  const changelogPath = join(ROOT, 'CHANGELOG.md');
  if (existsSync(changelogPath)) {
    const lines = readFileSync(changelogPath, 'utf8').split('\n');
    const hasHeading = lines.some((line) => line.startsWith(`## [${next}]`));
    if (!hasHeading) {
      const firstEntry = lines.findIndex((line) => line.startsWith('## ['));
      const heading = `## [${next}] - Unreleased`;
      if (firstEntry === -1) lines.push('', heading, '');
      else lines.splice(firstEntry, 0, heading, '');
      writeFileSync(changelogPath, lines.join('\n'), 'utf8');
    }
  }
  process.stdout.write(`✓ bumped to ${next} (VERSION, package.json, CHANGELOG.md)\n`);
}

function run(label: string, cmd: string[]): void {
  process.stdout.write(`▸ ${label}\n`);
  const result = Bun.spawnSync({ cmd, cwd: ROOT, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) {
    process.stderr.write(`✗ ${label} failed (exit ${result.exitCode ?? 'signal'})\n`);
    process.exit(result.exitCode ?? 1);
  }
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** sha256 for every target binary present in dist/. */
function collectArtifacts(): { artifacts: Artifact[]; missing: string[] } {
  const artifacts: Artifact[] = [];
  const missing: string[] = [];
  for (const target of TARGETS) {
    const path = join(DIST, target.file);
    if (!existsSync(path)) {
      missing.push(target.file);
      continue;
    }
    const data = readFileSync(path);
    artifacts.push({
      os: target.os,
      arch: target.arch,
      file: target.file,
      sha256: sha256(data),
      bytes: data.byteLength,
    });
  }
  return { artifacts, missing };
}

function writeUpdateManifest(version: string, artifacts: Artifact[], missing: string[]): string {
  const notes =
    `v${version}: subtitle title-path recovery — when the IMDb path returns ` +
    'nothing, OpenSubtitles now queries by title/episode and merges results ' +
    'without duplicates (measured 0 -> 75 candidates) — and the tray menu is ' +
    'English with three items (Open SubAlchemy / Start with PC / Quit). ' +
    (missing.length > 0 ? `Pending binaries: ${missing.join(', ')}. ` : '') +
    'Bilingual notes: release/RELEASE_NOTES.md';

  const manifest: UpdateManifest = {
    version,
    releasedAt: new Date().toISOString(),
    channel: CHANNEL,
    addonId: ADDON_ID,
    manifestUrl: MANIFEST_URL,
    artifacts,
    docker: { image: DOCKER_IMAGE, tag: `v${version}` },
    notes,
  };
  mkdirSync(RELEASE_DIR, { recursive: true });
  const path = join(RELEASE_DIR, 'update-manifest.json');
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return path;
}

/** Minimal ustar writer — no external archiver, compile-safe, pure JS. */
function tarHeader(name: string, size: number, mtime: number): Uint8Array {
  const header = new Uint8Array(512);
  const encoder = new TextEncoder();
  const put = (value: string, offset: number, length: number): void => {
    const bytes = encoder.encode(value);
    header.set(bytes.subarray(0, length), offset);
  };
  const oct = (value: number, length: number): string =>
    `${value.toString(8).padStart(length - 1, '0')}\0`;

  put(name, 0, 100);
  put('0000644\0', 100, 8); // mode
  put('0000000\0', 108, 8); // uid
  put('0000000\0', 116, 8); // gid
  put(oct(size, 12), 124, 12);
  put(oct(mtime, 12), 136, 12);
  put('        ', 148, 8); // checksum placeholder (spaces)
  put('0', 156, 1); // regular file
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  let sum = 0;
  for (const byte of header) sum += byte;
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  return header;
}

function buildTar(entries: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const mtime = Math.floor(Date.now() / 1000);
  for (const entry of entries) {
    chunks.push(tarHeader(entry.name, entry.data.byteLength, mtime), entry.data);
    const pad = (512 - (entry.data.byteLength % 512)) % 512;
    if (pad > 0) chunks.push(new Uint8Array(pad));
  }
  chunks.push(new Uint8Array(1024)); // end-of-archive: two zero blocks
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** dist/att/subalchemy-<version>.{tar.gz,zip} — binaries + manifest + docs. */
function packageArchives(version: string, artifacts: readonly Artifact[]): void {
  const prefix = `subalchemy-${version}`;
  const files: { name: string; data: Uint8Array }[] = [];
  for (const artifact of artifacts) {
    files.push({ name: `${prefix}/${artifact.file}`, data: readFileSync(join(DIST, artifact.file)) });
  }
  const extras = [
    join(RELEASE_DIR, 'update-manifest.json'),
    join(DIST, 'checksums.txt'),
    join(ROOT, 'README.md'),
    join(ROOT, '.env.production.example'),
  ];
  for (const path of extras) {
    if (existsSync(path)) files.push({ name: `${prefix}/${basename(path)}`, data: readFileSync(path) });
  }

  mkdirSync(ATT_DIR, { recursive: true });
  const tarPath = join(ATT_DIR, `subalchemy-${version}.tar.gz`);
  writeFileSync(tarPath, gzipSync(buildTar(files)));

  const zippable: Zippable = {};
  for (const file of files) zippable[file.name] = file.data;
  const zipPath = join(ATT_DIR, `subalchemy-${version}.zip`);
  writeFileSync(zipPath, zipSync(zippable, { level: 0 }));

  process.stdout.write(`✓ archives: dist/att/subalchemy-${version}.tar.gz, .zip (${files.length} files)\n`);
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.bumpTo !== undefined) {
    bumpVersion(opts.bumpTo);
    return;
  }

  const version = readVersion();
  process.stdout.write(`▸ SubAlchemy release ${version} (${CHANNEL})\n`);

  const skipBuild = opts.skipBuild || opts.dryRun;
  if (skipBuild) {
    process.stdout.write(`▸ build skipped (${opts.dryRun ? 'dry-run' : '--skip-build'})\n`);
  } else {
    run('embed', [process.execPath, join(ROOT, 'scripts', 'embed-assets.ts')]);
    run('typecheck', [process.execPath, 'run', 'typecheck']);
    run('build-desktop', [process.execPath, join(ROOT, 'scripts', 'build-desktop.ts')]);
  }

  const { artifacts, missing } = collectArtifacts();
  const manifestPath = writeUpdateManifest(version, artifacts, missing);
  process.stdout.write(
    `✓ manifest: ${manifestPath.slice(ROOT.length + 1)} (${artifacts.length}/${TARGETS.length} artifacts)\n`,
  );
  if (missing.length > 0) process.stdout.write(`  missing: ${missing.join(', ')}\n`);

  if (opts.dryRun) {
    process.stdout.write('✓ dry-run: manifests only, archives not built\n');
    return;
  }
  if (artifacts.length === 0) {
    process.stderr.write('✗ no binaries in dist/ — run without --skip-build first\n');
    process.exit(1);
  }
  packageArchives(version, artifacts);
  process.stdout.write(`✓ release ${version} ready\n`);
}

main();
