#!/usr/bin/env bun
/**
 * make-icons.ts — build the SubAlchemy desktop icon set from the brand mark.
 *
 * Source of truth: public/assets/logo.svg — the gold-rimmed cauldron badge.
 * This is THE brand; no second logo is ever invented here.
 *
 * Outputs (all under desktop/icons/):
 *   icon-{16,32,48,64,128,192,256,512}.png
 *   icon.ico   PNG-in-ICO container — 16/32/48/64/256, pure-TS writer
 *   icon.icns  PNG chunks — ic07/ic08/ic09/ic10/ic11/ic12, pure-TS writer
 *
 * Renderer: @resvg/resvg-js when it loads; sharp is the recorded fallback.
 * Neither the ICO nor the ICNS writer uses a native tool — both are pure TS.
 *
 * Deterministic and idempotent: the same SVG yields byte-identical outputs,
 * and re-running leaves already-correct files untouched (mtime preserved).
 *
 * Usage:  bun run scripts/make-icons.ts        (or: bun run icons)
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const SRC_SVG = join(ROOT, 'public', 'assets', 'logo.svg');
const OUT_DIR = join(ROOT, 'desktop', 'icons');

/** Committed PNG sizes. */
const SIZES = [16, 32, 48, 64, 128, 192, 256, 512] as const;

/** Sizes written into icon.ico (PNG payloads). */
const ICO_SIZES = [16, 32, 48, 64, 256] as const;

/**
 * icon.icns chunk map. ic11/ic12 are the Retina pairs: 16x16@2x renders at
 * 32px and 32x32@2x renders at 64px — the type name is the logical size.
 * ic10 (1024) is rendered in memory only; it is not a committed PNG.
 */
const ICNS_CHUNKS: ReadonlyArray<{ type: string; px: number }> = [
  { type: 'ic11', px: 32 },
  { type: 'ic12', px: 64 },
  { type: 'ic07', px: 128 },
  { type: 'ic08', px: 256 },
  { type: 'ic09', px: 512 },
  { type: 'ic10', px: 1024 },
];

type Renderer = {
  name: string;
  render: (svg: string, px: number) => Promise<Buffer>;
};

/** Prefer resvg (pure WASM/native-free raster of SVG); fall back to sharp. */
async function loadRenderer(): Promise<Renderer> {
  try {
    const mod = await import('@resvg/resvg-js');
    const { Resvg } = mod as unknown as {
      Resvg: new (
        svg: string,
        opts: { fitTo: { mode: 'width'; value: number } },
      ) => { render: () => { asPng: () => Uint8Array } };
    };
    return {
      name: '@resvg/resvg-js',
      render: async (svg, px) => {
        const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: px } });
        return Buffer.from(resvg.render().asPng());
      },
    };
  } catch (resvgErr) {
    try {
      // sharp is an OPTIONAL fallback, not a dependency. A variable specifier
      // keeps TypeScript from resolving a package that is intentionally absent
      // and keeps cross-compilation free of a second native renderer.
      const specifier = ['sh', 'arp'].join('');
      const mod = (await import(specifier)) as { default?: unknown };
      const sharp = mod.default as (
        input: Buffer,
      ) => {
        resize: (w: number, h: number) => { png: () => { toBuffer: () => Promise<Buffer> } };
      };
      return {
        name: 'sharp',
        render: async (svg, px) =>
          sharp(Buffer.from(svg)).resize(px, px).png().toBuffer(),
      };
    } catch (sharpErr) {
      throw new Error(
        'neither @resvg/resvg-js nor sharp could be loaded — ' +
          `resvg: ${String(resvgErr)}; sharp: ${String(sharpErr)}`,
      );
    }
  }
}

/**
 * PNG-in-ICO container. ICONDIR (6 bytes) + N × ICONDIRENTRY (16 bytes) +
 * concatenated PNG payloads. Width/height bytes are 0 for 256 per spec.
 * Pure TS — no native tool, no external CLI.
 */
function writeIco(entries: ReadonlyArray<{ size: number; png: Buffer }>): Buffer {
  const count = entries.length;
  const dirBytes = 6 + 16 * count;

  let offset = dirBytes;
  const dirs: Buffer[] = [];
  const payloads: Buffer[] = [];

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    const dim = entry.size >= 256 ? 0 : entry.size;
    dir.writeUInt8(dim, 0); // bWidth
    dir.writeUInt8(dim, 1); // bHeight
    dir.writeUInt8(0, 2); // bColorCount (0 = truecolor)
    dir.writeUInt8(0, 3); // bReserved
    dir.writeUInt16LE(1, 4); // wPlanes
    dir.writeUInt16LE(32, 6); // wBitCount
    dir.writeUInt32LE(entry.png.length, 8); // dwBytesInRes
    dir.writeUInt32LE(offset, 12); // dwImageOffset
    dirs.push(dir);
    payloads.push(entry.png);
    offset += entry.png.length;
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(count, 4);

  return Buffer.concat([header, ...dirs, ...payloads]);
}

/**
 * ICNS container: 'icns' + total length, then per-chunk type + length + PNG.
 * Pure TS — no iconutil, no native tool.
 */
function writeIcns(entries: ReadonlyArray<{ type: string; png: Buffer }>): Buffer {
  const chunks = entries.map((entry) => {
    const head = Buffer.alloc(8);
    head.write(entry.type, 0, 'ascii');
    head.writeUInt32LE(8 + entry.png.length, 4);
    return Buffer.concat([head, entry.png]);
  });

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'ascii');
  header.writeUInt32LE(8 + body.length, 4);

  return Buffer.concat([header, body]);
}

/** Write only when bytes differ — keeps re-runs idempotent. */
function put(path: string, data: Buffer, written: string[]): void {
  if (existsSync(path)) {
    const current = readFileSync(path);
    if (current.length === data.length && current.equals(data)) return;
  }
  writeFileSync(path, data);
  written.push(`${path.replace(`${ROOT}/`, '')} (${data.length} B)`);
}

async function main(): Promise<void> {
  if (!existsSync(SRC_SVG)) {
    throw new Error(`brand SVG not found: ${SRC_SVG}`);
  }
  mkdirSync(OUT_DIR, { recursive: true });

  const svg = readFileSync(SRC_SVG, 'utf8');
  const renderer = await loadRenderer();

  // Render the union of committed PNG sizes and ICNS chunk sizes once each.
  const needed = new Set<number>([...SIZES, ...ICNS_CHUNKS.map((c) => c.px)]);
  const cache = new Map<number, Buffer>();
  for (const px of [...needed].sort((a, b) => a - b)) {
    cache.set(px, await renderer.render(svg, px));
  }

  const written: string[] = [];

  for (const size of SIZES) {
    const png = cache.get(size);
    if (!png || png.length === 0) throw new Error(`empty render at ${size}px`);
    put(join(OUT_DIR, `icon-${size}.png`), png, written);
  }

  const ico = writeIco(
    ICO_SIZES.map((size) => {
      const png = cache.get(size);
      if (!png) throw new Error(`missing ${size}px render for icon.ico`);
      return { size, png };
    }),
  );
  if (ico.length <= 6 + 16 * ICO_SIZES.length) throw new Error('icon.ico has no payloads');
  put(join(OUT_DIR, 'icon.ico'), ico, written);

  const icns = writeIcns(
    ICNS_CHUNKS.map(({ type, px }) => {
      const png = cache.get(px);
      if (!png) throw new Error(`missing ${px}px render for icon.icns`);
      return { type, png };
    }),
  );
  if (icns.length <= 8) throw new Error('icon.icns has no chunks');
  put(join(OUT_DIR, 'icon.icns'), icns, written);

  process.stdout.write(
    `renderer: ${renderer.name}\n` +
      `sizes: ${SIZES.join(', ')}\n` +
      `ico: ${ICO_SIZES.join('/')} (${ico.length} B)\n` +
      `icns: ${ICNS_CHUNKS.map((c) => c.type).join('/')} (${icns.length} B)\n` +
      (written.length === 0 ? 'all outputs already current\n' : written.join('\n') + '\n'),
  );
}

await main();
