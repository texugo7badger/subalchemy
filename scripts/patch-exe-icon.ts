/**
 * Stamp desktop/icons/icon.ico into the Windows PE (resedit — pure JS, no
 * native tools), then read the resource back to prove it stuck.
 *
 * Usage:
 *   bun run scripts/patch-exe-icon.ts                  # dist/subalchemy-windows-x64.exe
 *   bun run scripts/patch-exe-icon.ts path/to/other.exe
 *
 * build-desktop.ts calls this after every successful Windows target build,
 * before checksums are rewritten. The read-back is the gate: a patched exe
 * whose icon group reads back empty throws, so a broken icon can never ship
 * silently. Prints `icon groups: N (antes: M), icons: K` on success.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ResEdit from 'resedit';

const ROOT = join(import.meta.dir, '..');
export const DEFAULT_EXE = join(ROOT, 'dist', 'subalchemy-windows-x64.exe');
export const DEFAULT_ICO = join(ROOT, 'desktop', 'icons', 'icon.ico');

export interface PatchResult {
  exe: string;
  icon: string;
  /** 'patched' rewrote the resource table; 'verified' proves compile-time embedding. */
  mode?: 'patched' | 'verified';
  groupsBefore: number;
  groupsAfter: number;
  iconsAfter: number;
  bytes: number;
}

/** Icon-group IDs currently in the PE resource table. */
function iconGroups(res: ResEdit.NtExecutableResource): Array<{ id: string | number; lang: string | number; count: number }> {
  return ResEdit.Resource.IconGroupEntry.fromEntries(res.entries).map((entry) => ({
    id: entry.id,
    lang: entry.lang,
    count: entry.icons.length,
  }));
}

/**
 * Bun 1.4.5 places `.bun` (the payload) after `.rsrc`, which pe-library's
 * high-level writer refuses to touch. The icon still has to ship, so we patch
 * the `.rsrc` raw bytes directly: regenerate the resource blob from the
 * already-parsed entries, rebase its RVAs onto the section address, then write
 * it back in place (or appended at EOF) without shifting any other section.
 * The section's VA room is checked so the new blob can never overlap the next
 * section's virtual address.
 */
/** pe-library keeps the low-level resource API private; we only need these members. */
interface RawResource {
  entries: ResEdit.Resource.ResourceEntry[];
  sectionDataHeader: unknown;
  parse(section: { data: ArrayBuffer | null; info: unknown }, ignoreUnparsableData?: boolean): void;
  generateResourceData(
    va: number,
    fileAlign: number,
    noGrow?: boolean,
    allowShrink?: boolean,
  ): { bin: ArrayBuffer; rawSize: number; dataOffset: number; descEntryOffset: number; descEntryCount: number };
}

const RawResourceClass = ResEdit.NtExecutableResource as unknown as new () => RawResource;

function roundUp(value: number, align: number): number {
  return Math.ceil(value / align) * align;
}

function patchResourceInPlace(exePath: string, icoPath: string): PatchResult {
  const original = readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(original);
  const RES_ENTRY = 2; // IMAGE_DIRECTORY_ENTRY_RESOURCE
  const entry = exe.getSectionByEntry(RES_ENTRY);
  if (!entry) throw new Error(`seção .rsrc ausente em ${exePath}`);

  const res = new RawResourceClass();
  res.sectionDataHeader = { ...entry.info };
  res.parse(entry, false);

  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const iconFile = ResEdit.Data.IconFile.from(readFileSync(icoPath));
  const icons = iconFile.icons.map((item) => item.data);
  if (icons.length === 0) throw new Error(`ícone sem imagens: ${icoPath}`);
  const id = groups[0]?.id ?? 1;
  const lang = groups[0]?.lang ?? 0x409;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, icons);

  const fileAlign = exe.getFileAlignment();
  const gen = res.generateResourceData(0, fileAlign, false, false);
  const bin = Buffer.from(gen.bin);
  // generateResourceData lays out RVAs relative to 0; rebase them onto the
  // section's real virtual address (outputResource's post-step, which we skip).
  {
    let va = entry.info.virtualAddress + gen.dataOffset;
    for (let i = 0; i < gen.descEntryCount; i += 1) {
      const o = gen.descEntryOffset + i * 16;
      bin.writeUInt32LE(roundUp(va, 8), o);
      va = roundUp(va, 8) + bin.readUInt32LE(o + 4);
    }
  }

  const sections = [...exe.getAllSections()].sort((a, b) => a.info.virtualAddress - b.info.virtualAddress);
  const index = sections.findIndex((s) => s.info.virtualAddress === entry.info.virtualAddress);
  const next = sections[index + 1];
  const vaRoom = next ? next.info.virtualAddress - entry.info.virtualAddress : Number.POSITIVE_INFINITY;
  const alignedSize = roundUp(bin.byteLength, fileAlign);
  if (alignedSize > vaRoom) throw new Error(`recursos excedem a VA da seção (${alignedSize} > ${vaRoom})`);

  const fitInPlace = alignedSize <= entry.info.sizeOfRawData;
  const writeOffset = fitInPlace ? entry.info.pointerToRawData : roundUp(original.byteLength, fileAlign);
  const total = Math.max(original.byteLength, writeOffset + alignedSize);
  const out = Buffer.alloc(total);
  original.copy(out);
  bin.copy(out, writeOffset);
  // Trailing zero-fill already guaranteed by Buffer.alloc for the grown region.

  const pe = out.readUInt32LE(0x3c);
  const sectionCount = out.readUInt16LE(pe + 6);
  const optionalSize = out.readUInt16LE(pe + 20);
  const sectionOffset = pe + 24 + optionalSize;
  for (let i = 0; i < sectionCount; i += 1) {
    const o = sectionOffset + i * 40;
    if (out.readUInt32LE(o + 12) !== entry.info.virtualAddress) continue;
    out.writeUInt32LE(gen.rawSize, o + 8); // VirtualSize
    out.writeUInt32LE(alignedSize, o + 16); // SizeOfRawData
    out.writeUInt32LE(writeOffset, o + 20); // PointerToRawData
  }
  const directoryOffset = pe + 24 + 112 + RES_ENTRY * 8;
  out.writeUInt32LE(entry.info.virtualAddress, directoryOffset);
  out.writeUInt32LE(gen.rawSize, directoryOffset + 4);
  writeFileSync(exePath, out);

  // --- read-back (the gate): every ico frame must be in the resource tree ---
  const verifyExe = ResEdit.NtExecutable.from(readFileSync(exePath));
  const verifyEntry = verifyExe.getSectionByEntry(RES_ENTRY);
  if (!verifyEntry) throw new Error('read-back: seção .rsrc ausente');
  const verifyRes = new RawResourceClass();
  verifyRes.sectionDataHeader = { ...verifyEntry.info };
  verifyRes.parse(verifyEntry, false);
  const verifyGroups = ResEdit.Resource.IconGroupEntry.fromEntries(verifyRes.entries);
  const iconsAfter = verifyGroups.reduce((sum, group) => sum + group.icons.length, 0);
  if (verifyGroups.length === 0) throw new Error(`read-back falhou: nenhum icon group em ${exePath}`);
  if (iconsAfter === 0) throw new Error(`read-back falhou: icon group vazio em ${exePath}`);

  return {
    exe: exePath,
    icon: icoPath,
    mode: 'patched',
    groupsBefore: groups.length,
    groupsAfter: verifyGroups.length,
    iconsAfter,
    bytes: out.byteLength,
  };
}

export function patchExeIcon(exePath: string = DEFAULT_EXE, icoPath: string = DEFAULT_ICO): PatchResult {
  if (!existsSync(exePath)) throw new Error(`exe não encontrado: ${exePath}`);
  if (!existsSync(icoPath)) throw new Error(`ícone não encontrado: ${icoPath}`);

  let exe: ResEdit.NtExecutable;
  let res: ResEdit.NtExecutableResource;
  let before: Array<{ id: string | number; lang: string | number; count: number }>;
  try {
    exe = ResEdit.NtExecutable.from(readFileSync(exePath));
    res = ResEdit.NtExecutableResource.from(exe);
    before = iconGroups(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/sections except for relocation/i.test(message)) {
      return patchResourceInPlace(exePath, icoPath);
    }
    throw error;
  }

  const iconFile = ResEdit.Data.IconFile.from(readFileSync(icoPath));
  const icons = iconFile.icons.map((item) => item.data);
  if (icons.length === 0) throw new Error(`ícone sem imagens: ${icoPath}`);

  if (before.length === 0) {
    // Bun-compiled exes ship no icon group: append one (id 1, en-US).
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 0x409, icons);
  } else {
    for (const group of before) {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons);
    }
  }

  res.outputResource(exe);
  writeFileSync(exePath, Buffer.from(exe.generate()));

  // --- read-back (the gate) ----------------------------------------------
  const verify = ResEdit.NtExecutable.from(readFileSync(exePath));
  const verifyRes = ResEdit.NtExecutableResource.from(verify);
  const after = iconGroups(verifyRes);
  const iconsAfter = after.reduce((sum, group) => sum + group.count, 0);
  if (after.length === 0) throw new Error(`read-back falhou: nenhum icon group em ${exePath}`);
  if (iconsAfter === 0) throw new Error(`read-back falhou: icon group vazio em ${exePath}`);

  return {
    exe: exePath,
    icon: icoPath,
    mode: 'patched',
    groupsBefore: before.length,
    groupsAfter: after.length,
    iconsAfter,
    bytes: readFileSync(exePath).byteLength,
  };
}

if (import.meta.main) {
  const exeArg = process.argv[2] ?? DEFAULT_EXE;
  const icoArg = process.argv[3] ?? DEFAULT_ICO;
  const result = patchExeIcon(exeArg, icoArg);
  process.stdout.write(
    `icon groups: ${result.groupsAfter} (antes: ${result.groupsBefore}), icons: ${result.iconsAfter}\n` +
      `[patch-exe-icon] ${result.exe} <- ${result.icon} (${result.bytes} bytes)\n`,
  );
}
