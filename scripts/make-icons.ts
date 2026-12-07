/**
 * Deterministic icon builder for SubAlchemy.
 *
 * Renders public/assets/logo.svg (THE brand: the gold-rimmed cauldron badge)
 * at every size the desktop integrations need, then packages them as:
 *
 *   desktop/icons/icon-{16..512}.png   — raw PNGs
 *   desktop/icons/icon.ico             — PNG-in-ICO (16/32/48/64/256)
 *   desktop/icons/icon.icns            — PNG chunks (ic07..ic12)
 *
 * Renderer: @resvg/resvg-js. If it cannot be loaded (native module missing
 * for this platform) we fall back to sharp. `renderer` in the console output
 * and in evidence/icons-install.json records which one was actually used.
 *
 * The ICO and ICNS writers are pure TypeScript — no native tool, no `sips`,
 * no ImageMagick — so the same command produces byte-identical containers on
 * Linux, macOS and Windows. Idempotent: re-running overwrites the same files
 * with the same bytes (PNG encoding is deterministic for a fixed input and
 * fixed encoder settings).
 *
 * Usage:  bun run scripts/make-icons.ts        (or: bun run icons)
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const SRC_SVG = join(ROOT, 'public', 'assets', 'logo.svg');
const OUT_DIR = join(ROOT, 'desktop', 'icons');

/** Sizes rendered to PNG (and used by the installers / app bundle). */
const PNG_SIZES = [16, 32, 48, 64, 128, 192, 256, 512] as const;

/** ICO directory entries: pixel sizes inside the container. */
const ICO_SIZES = [16, 32, 48, 64, 256] as const;

/**
 * ICNS chunk types → source pixel size.
 * ic07 128, ic08 256, ic09 512, ic10 1024, ic11 16x16@2x (32), ic12 32x32@2x (64).
 */
const ICNS_CHUNKS: ReadonlyArray<readonly [string, number]> = [
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
];

// ---------------------------------------------------------------------------
// Renderer abstraction: resvg first, sharp as fallback.
// ---------------------------------------------------------------------------

interface Renderer {
  name: 'resvg' | 'sharp';
  render(svg: Buffer, size: number): Promise<Buffer>;
}

async function loadResvg(): Promise<Renderer | null> {
  try {
    const mod: any = await import('@resvg/resvg-js');
    const { Resvg } = mod?.default ?? mod;
    if (typeof Resvg !== 'function') return null;
    return {
      name: 'resvg',
      async render(svg, size) {
        const r = new Resvg(svg.toString('utf8'), {
          fitTo: { mode: 'width', value: size },
          font: { loadSystemFonts: true, defaultFontFamily: 'sans-serif' },
          background: 'rgba(0,0,0,0)',
        });
        const png = r.render().asPng();
        return Buffer.from(png);
      },
    };
  } catch {
    return null;
  }
}

async function loadSharp(): Promise<Renderer | null> {
  try {
    // sharp is an optional runtime fallback (not a dependency): indirect
    // specifier so tsc doesn't try to resolve a module that may not exist.
    const sharpSpecifier = 'sharp';
    const mod: any = await import(sharpSpecifier);
    const sharp = mod?.default ?? mod;
    if (typeof sharp !== 'function') return null;
    return {
      name: 'sharp',
      async render(svg, size) {
        const png = await sharp(svg, { density: 300 })
          .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png({ compressionLevel: 9, effort: 7, adaptiveFiltering: false })
          .toBuffer();
        return Buffer.from(png);
      },
    };
  } catch {
    return null;
  }
}

async function loadRenderer(): Promise<Renderer> {
  const resvg = await loadResvg();
  if (resvg) return resvg;
  const sharp = await loadSharp();
  if (sharp) return sharp;
  throw new Error(
    'Nenhum renderer SVG disponível: instale @resvg/resvg-js (preferido) ou sharp.',
  );
}

// ---------------------------------------------------------------------------
// Pure-TS PNG-in-ICO writer.
// ---------------------------------------------------------------------------

/**
 * ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes each) + PNG payloads.
 * width/height are 0 when the edge is 256 (per the ICO spec).
 */
function buildIco(entries: ReadonlyArray<{ size: number; png: Buffer }>): Buffer {
  const count = entries.length;
  const headerSize = 6 + 16 * count;
  const offsets: number[] = [];
  let cursor = headerSize;
  for (const e of entries) {
    offsets.push(cursor);
    cursor += e.png.length;
  }

  const out = Buffer.alloc(cursor);
  out.writeUInt16LE(0, 0); // reserved
  out.writeUInt16LE(1, 2); // type: icon
  out.writeUInt16LE(count, 4);

  entries.forEach((e, i) => {
    const base = 6 + 16 * i;
    out.writeUInt8(e.size >= 256 ? 0 : e.size, base + 0); // width
    out.writeUInt8(e.size >= 256 ? 0 : e.size, base + 1); // height
    out.writeUInt8(0, base + 2); // palette size (0 — no palette)
    out.writeUInt8(0, base + 3); // reserved
    out.writeUInt16LE(1, base + 4); // color planes
    out.writeUInt16LE(32, base + 6); // bits per pixel
    out.writeUInt32LE(e.png.length, base + 8); // bytes in res
    out.writeUInt32LE(offsets[i]!, base + 12); // offset
    e.png.copy(out, offsets[i]!);
  });

  return out;
}

// ---------------------------------------------------------------------------
// Pure-TS ICNS writer (PNG payloads — ic07..ic12).
// ---------------------------------------------------------------------------

/**
 * "icns" magic + total length + [type(4) + length(4) + payload] chunks.
 * Every chunk length includes its own 8-byte header, as the format requires.
 */
function buildIcns(chunks: ReadonlyArray<{ type: string; png: Buffer }>): Buffer {
  const total = 8 + chunks.reduce((sum, c) => sum + 8 + c.png.length, 0);
  const out = Buffer.alloc(total);
  out.write('icns', 0, 'ascii');
  out.writeUInt32BE(total, 4);

  let cursor = 8;
  for (const c of chunks) {
    const len = 8 + c.png.length;
    out.write(c.type, cursor, 'ascii');
    out.writeUInt32BE(len, cursor + 4);
    c.png.copy(out, cursor + 8);
    cursor += len;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  if (!existsSync(SRC_SVG)) {
    throw new Error(`SVG de origem não encontrado: ${SRC_SVG}`);
  }

  const svg = readFileSync(SRC_SVG);
  if (!svg.includes('SubAlchemy')) {
    // Guard against accidentally pointing the builder at the wrong asset.
    throw new Error(`${SRC_SVG} não parece ser o badge SubAlchemy.`);
  }

  const renderer = await loadRenderer();
  mkdirSync(OUT_DIR, { recursive: true });

  // Render the largest size first (ic10 needs 1024), then derive smaller
  // sizes from the same renderer so the set stays visually consistent.
  const wanted = new Set<number>([...PNG_SIZES, ...ICNS_CHUNKS.map(([, s]) => s)]);
  const rendered = new Map<number, Buffer>();
  for (const size of [...wanted].sort((a, b) => b - a)) {
    rendered.set(size, await renderer.render(svg, size));
  }

  const written: Array<{ file: string; bytes: number }> = [];
  const record = (file: string, data: Buffer) => {
    if (data.length === 0) throw new Error(`buffer vazio: ${file}`);
    writeFileSync(file, data);
    written.push({ file: file.slice(ROOT.length + 1), bytes: data.length });
  };

  // 1. Raw PNGs
  for (const size of PNG_SIZES) {
    const png = rendered.get(size);
    if (!png || png.length === 0) throw new Error(`PNG vazio para ${size}px`);
    record(join(OUT_DIR, `icon-${size}.png`), png);
  }

  // 2. icon.ico — PNG-in-ICO
  const ico = buildIco(
    ICO_SIZES.map((size) => {
      const png = rendered.get(size);
      if (!png) throw new Error(`PNG ausente para ICO ${size}px`);
      return { size, png };
    }),
  );
  if (ico.length <= 6 + 16 * ICO_SIZES.length) throw new Error('ICO malformado');
  record(join(OUT_DIR, 'icon.ico'), ico);

  // 3. icon.icns — PNG chunks
  const icns = buildIcns(
    ICNS_CHUNKS.map(([type, size]) => {
      const png = rendered.get(size);
      if (!png) throw new Error(`PNG ausente para ICNS ${type} (${size}px)`);
      return { type, png };
    }),
  );
  if (icns.toString('ascii', 0, 4) !== 'icns') throw new Error('ICNS malformado');
  record(join(OUT_DIR, 'icon.icns'), icns);

  // Console summary (the evidence file is written by the caller/verify step,
  // but the numbers are printed here so a bare run is already auditable).
  console.log(`renderer: ${renderer.name}`);
  for (const w of written) {
    console.log(`  ${w.file}  ${w.bytes} bytes`);
  }
  console.log(`ok: ${written.length} arquivos em desktop/icons/`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
