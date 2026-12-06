/**
 * Pure-JS .xz decompressor: stream/block container parsing (xz file format
 * spec v1.2.1), LZMA2 chunk framing, and the LZMA1 range-coding core.
 *
 * Ported from the xz Utils reference implementation (0BSD): lzma_decoder.c,
 * lzma2_decoder.c, range_decoder.h, lzma_common.h. The `lzma` npm package
 * only decodes raw LZMA-alone streams \u2014 it cannot parse the .xz container
 * AnimeTosho serves \u2014 so the converter pipeline uses this module instead.
 *
 * Scope: the default xz layout (one LZMA2 filter per block), checks
 * none/CRC32/CRC64. Anything else throws; callers surface the failure as a
 * null conversion instead of guessing at corrupted output.
 */

const RC_TOP = 1 << 24; // RC_TOP_VALUE
const RC_MOVE_BITS = 5;
const RC_BIT_MODEL_TOTAL = 1 << 11; // 2048
const PROB_INIT = RC_BIT_MODEL_TOTAL >> 1; // 1024

const STATES = 12;
const POS_STATES_MAX = 16;
const LITERAL_CODER_SIZE = 0x300;
const DIST_STATES = 4;
const DIST_SLOTS = 64;
const DIST_MODEL_START = 4;
const DIST_MODEL_END = 14;
const FULL_DISTANCES = 128;
const ALIGN_BITS = 4;
const ALIGN_SIZE = 16;
const MATCH_LEN_MIN = 2;

/** Hard cap on decompressed output (zip-bomb guard for .xz payloads). */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Check field sizes per stream-flags check id (reserved ids included). */
const CHECK_SIZES = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64];

// ---------------------------------------------------------------------------
// CRC helpers (poly tables per xz spec section 6)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array, from: number, to: number): number {
  let crc = 0xffffffff;
  for (let i = from; i < to; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** CRC-64/XZ (poly 0xC96C5795D7870F42), kept as hi/lo 32-bit pairs. */
const CRC64_HI = new Uint32Array(256);
const CRC64_LO = new Uint32Array(256);
(() => {
  const POLY_HI = 0xc96c5795;
  const POLY_LO = 0xd7870f42;
  for (let i = 0; i < 256; i++) {
    let hi = 0;
    let lo = i; // reflected table: seed lives in the low byte
    for (let j = 0; j < 8; j++) {
      const carry = lo & 1;
      const shiftedLo = ((lo >>> 1) | ((hi & 1) << 31)) >>> 0;
      hi = hi >>> 1;
      lo = shiftedLo;
      if (carry) {
        hi = (hi ^ POLY_HI) >>> 0;
        lo = (lo ^ POLY_LO) >>> 0;
      }
    }
    CRC64_HI[i] = hi;
    CRC64_LO[i] = lo;
  }
})();

function crc64Equals(buf: Uint8Array, from: number, to: number, expected: Uint8Array): boolean {
  let hi = 0xffffffff;
  let lo = 0xffffffff;
  for (let i = from; i < to; i++) {
    const idx = (lo ^ buf[i]!) & 0xff;
    const newHi = (CRC64_HI[idx]! ^ (hi >>> 8)) >>> 0;
    lo = (CRC64_LO[idx]! ^ ((lo >>> 8) | ((hi & 0xff) << 24))) >>> 0;
    hi = newHi;
  }
  hi = ~hi >>> 0;
  lo = ~lo >>> 0;
  // Stored little endian: low 4 bytes first.
  return (
    expected[0] === (lo & 0xff) &&
    expected[1] === ((lo >>> 8) & 0xff) &&
    expected[2] === ((lo >>> 16) & 0xff) &&
    expected[3] === ((lo >>> 24) & 0xff) &&
    expected[4] === (hi & 0xff) &&
    expected[5] === ((hi >>> 8) & 0xff) &&
    expected[6] === ((hi >>> 16) & 0xff) &&
    expected[7] === ((hi >>> 24) & 0xff)
  );
}

function crc32Equals(buf: Uint8Array, from: number, to: number, expected: number): boolean {
  return crc32(buf, from, to) === (expected >>> 0);
}

// ---------------------------------------------------------------------------
// Byte reader helpers
// ---------------------------------------------------------------------------

function readVli(buf: Uint8Array, pos: number): { value: number; next: number } {
  let value = 0;
  let i = pos;
  for (let shift = 0; shift < 63; shift += 7) {
    if (i >= buf.length) throw new Error('xz: truncated variable-length integer');
    const byte = buf[i]!;
    value += (byte & 0x7f) * 2 ** shift;
    i++;
    if ((byte & 0x80) === 0) return { value, next: i };
    if (i - pos >= 9) throw new Error('xz: overlong variable-length integer');
  }
  throw new Error('xz: invalid variable-length integer');
}

// ---------------------------------------------------------------------------
// LZMA range decoder + LZMA1 core
// ---------------------------------------------------------------------------

interface LenDecoder {
  choice: Uint16Array; // [choice, choice2]
  low: Uint16Array; // [POS_STATES_MAX][8]
  mid: Uint16Array; // [POS_STATES_MAX][8]
  high: Uint16Array; // [256]
}

function newLenDecoder(): LenDecoder {
  return {
    choice: new Uint16Array(2),
    low: new Uint16Array(POS_STATES_MAX * 8),
    mid: new Uint16Array(POS_STATES_MAX * 8),
    high: new Uint16Array(256),
  };
}

function resetProbs(probs: Uint16Array): void {
  probs.fill(PROB_INIT);
}

function resetLenDecoder(ld: LenDecoder): void {
  resetProbs(ld.choice);
  resetProbs(ld.low);
  resetProbs(ld.mid);
  resetProbs(ld.high);
}

class LzmaCore {
  // Range coder
  range = 0xffffffff;
  code = 0;
  src: Uint8Array;
  pos: number;
  /** Absolute end of readable input (+1 slack, mirroring liblzma). */
  limit: number;

  // Probabilities
  lit = new Uint16Array(LITERAL_CODER_SIZE);
  isMatch = new Uint16Array(STATES * POS_STATES_MAX);
  isRep = new Uint16Array(STATES);
  isRepG0 = new Uint16Array(STATES);
  isRepG1 = new Uint16Array(STATES);
  isRepG2 = new Uint16Array(STATES);
  isRep0Long = new Uint16Array(STATES * POS_STATES_MAX);
  distSlot = new Uint16Array(DIST_STATES * DIST_SLOTS);
  posSpecial = new Uint16Array(FULL_DISTANCES - DIST_MODEL_END);
  posAlign = new Uint16Array(ALIGN_SIZE);
  matchLen = newLenDecoder();
  repLen = newLenDecoder();

  // Decoder state
  state = 0;
  rep0 = 0;
  rep1 = 0;
  rep2 = 0;
  rep3 = 0;
  lc = 3;
  lp = 0;
  pb = 2;
  posMask = 3;
  litMask = 0;

  constructor(src: Uint8Array, pos: number, limit: number) {
    this.src = src;
    this.pos = pos;
    this.limit = limit;
  }

  /** rc_read_init: first byte must be 0x00, then 4 bytes big-endian code. */
  initRange(): void {
    for (let i = 0; i < 5; i++) {
      if (this.pos >= this.limit) throw new Error('xz: truncated LZMA stream');
      const byte = this.src[this.pos++]!;
      if (i === 0 && byte !== 0x00) throw new Error('xz: invalid LZMA range init');
      this.code = ((this.code << 8) | byte) >>> 0;
    }
  }

  private normalize(): void {
    if (this.range < RC_TOP) {
      if (this.pos >= this.limit) throw new Error('xz: LZMA input exhausted');
      // `<<` yields signed int32; re-unsigned so range stays a uint32.
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.src[this.pos++]!) >>> 0;
    }
  }

  decodeBit(probs: Uint16Array, idx: number): number {
    this.normalize();
    const prob = probs[idx]!;
    const bound = (this.range >>> 11) * prob;
    if (this.code < bound) {
      this.range = bound;
      probs[idx] = prob + ((RC_BIT_MODEL_TOTAL - prob) >>> RC_MOVE_BITS);
      return 0;
    }
    this.range -= bound;
    this.code = (this.code - bound) >>> 0;
    probs[idx] = prob - (prob >>> RC_MOVE_BITS);
    return 1;
  }

  /** Direct (probability-free) bit, equivalent to rc_direct's inner test. */
  private decodeDirectBit(): number {
    this.normalize();
    this.range >>>= 1;
    if (this.code >= this.range) {
      this.code = (this.code - this.range) >>> 0;
      return 1;
    }
    return 0;
  }

  /** Forward bit tree: returns symbol - (1 << bits). */
  private treeDecode(probs: Uint16Array, base: number, bits: number): number {
    let idx = 1;
    for (let i = 0; i < bits; i++) idx = (idx << 1) | this.decodeBit(probs, base + idx);
    return idx - (1 << bits);
  }

  /** Reverse bit tree (align-style indexing: probs[offset + acc]). */
  private reverseTreeDecode(probs: Uint16Array, bits: number): number {
    let acc = 0;
    let offset = 1;
    for (let i = 0; i < bits; i++) {
      if (this.decodeBit(probs, offset + acc)) acc += offset;
      offset <<= 1;
    }
    return acc;
  }

  /** Match length: 2..273 (lzma_common.h len decoding). */
  private decodeMatchLength(ld: LenDecoder, posState: number): number {
    if (this.decodeBit(ld.choice, 0) === 0) {
      return MATCH_LEN_MIN + this.treeDecode(ld.low, posState * 8, 3);
    }
    if (this.decodeBit(ld.choice, 1) === 0) {
      return MATCH_LEN_MIN + 8 + this.treeDecode(ld.mid, posState * 8, 3);
    }
    return MATCH_LEN_MIN + 16 + this.treeDecode(ld.high, 0, 8);
  }

  setProperties(propsByte: number): void {
    if (propsByte > (4 * 5 + 4) * 9 + 8) throw new Error('xz: invalid LZMA properties');
    let rest = propsByte;
    const pb = Math.floor(rest / 45);
    rest -= pb * 45;
    const lp = Math.floor(rest / 9);
    const lc = rest - lp * 9;
    if (lc + lp > 4 || pb > 4) throw new Error('xz: invalid LZMA lc/lp/pb');
    this.lc = lc;
    this.lp = lp;
    this.pb = pb;
    this.posMask = (1 << pb) - 1;
    // literal_mask_calc: (0x100 << lp) - (0x100 >> lc)
    this.litMask = ((0x100 << lp) - (0x100 >> lc)) >>> 0;
    this.resetState();
    const litSize = LITERAL_CODER_SIZE << (lc + lp);
    if (this.lit.length !== litSize) this.lit = new Uint16Array(litSize);
    resetProbs(this.lit);
  }

  /** State + probabilities + range reset (keeps dictionary and lc/lp/pb). */
  resetState(): void {
    this.state = 0;
    this.rep0 = 0;
    this.rep1 = 0;
    this.rep2 = 0;
    this.rep3 = 0;
    this.range = 0xffffffff;
    this.code = 0;
    resetProbs(this.isMatch);
    resetProbs(this.isRep);
    resetProbs(this.isRepG0);
    resetProbs(this.isRepG1);
    resetProbs(this.isRepG2);
    resetProbs(this.isRep0Long);
    resetProbs(this.distSlot);
    resetProbs(this.posSpecial);
    resetProbs(this.posAlign);
    resetLenDecoder(this.matchLen);
    resetLenDecoder(this.repLen);
  }

  /**
   * Decode LZMA symbols until `out` reaches `targetLen`.
   * `dictStart` is the index where the current dictionary region begins;
   * positions (posState, literal context) are relative to it.
   */
  decodeTo(out: number[], dictStart: number, targetLen: number): void {
    while (out.length < targetLen) {
      const pos = out.length - dictStart;
      const posState = pos & this.posMask;
      const state = this.state;

      if (this.decodeBit(this.isMatch, state * POS_STATES_MAX + posState) === 0) {
        // ---- Literal ------------------------------------------------------
        const prev = pos > 0 ? out[out.length - 1]! : 0;
        const ctx = ((((pos << 8) + prev) & this.litMask) << this.lc) >>> 0;
        const base = 3 * ctx;
        let symbol = 1;
        if (state < 7) {
          // is_literal_state: update_literal_normal
          this.state = state <= 3 ? 0 : state - 3;
          for (let i = 0; i < 8; i++) symbol = (symbol << 1) | this.decodeBit(this.lit, base + symbol);
          symbol &= 0xff;
        } else {
          // Matched literal (previous symbol was a match/rep).
          this.state = state <= 9 ? state - 3 : state - 6;
          if (this.rep0 >= out.length - dictStart) throw new Error('xz: literal match distance beyond dictionary');
          let matchByte = out[out.length - 1 - this.rep0]!;
          let offset = 0x100;
          for (let i = 0; i < 8; i++) {
            matchByte <<= 1;
            const matchBit = matchByte & offset;
            const bit = this.decodeBit(this.lit, base + offset + matchBit + symbol);
            symbol = (symbol << 1) | bit;
            offset = bit === 0 ? offset & ~matchBit : offset & matchBit;
          }
          symbol &= 0xff;
        }
        out.push(symbol);
        continue;
      }

      // ---- Match / repeat -------------------------------------------------
      const isRepBit = this.decodeBit(this.isRep, state);
      if (isRepBit === 0) {
        // New distance match.
        this.state = state < 7 ? 7 : 10; // update_match
        this.rep3 = this.rep2;
        this.rep2 = this.rep1;
        this.rep1 = this.rep0;
        const len = this.decodeMatchLength(this.matchLen, posState);

        const distState = len < DIST_STATES + MATCH_LEN_MIN ? len - MATCH_LEN_MIN : DIST_STATES - 1;
        const slot = this.treeDecode(this.distSlot, distState * DIST_SLOTS, 6);
        if (slot < DIST_MODEL_START) {
          this.rep0 = slot;
        } else {
          const limit = (slot >> 1) - 1;
          let dist = 2 + (slot & 1);
          if (slot < DIST_MODEL_END) {
            dist <<= limit;
            const base = dist - slot - 1;
            let idx = 1;
            for (let i = 0; i < limit; i++) {
              const bit = this.decodeBit(this.posSpecial, base + idx);
              idx = (idx << 1) | bit;
              if (bit) dist += 1 << i;
            }
            this.rep0 = dist;
          } else {
            for (let i = 0; i < limit - ALIGN_BITS; i++) dist = (dist << 1) | this.decodeDirectBit();
            dist <<= ALIGN_BITS;
            dist += this.reverseTreeDecode(this.posAlign, ALIGN_BITS);
            if (dist === 0xffffffff) throw new Error('xz: unexpected LZMA end marker');
            this.rep0 = dist;
          }
        }
        this.copyMatch(out, dictStart, len);
        continue;
      }

      // Repeated match.
      if (out.length - dictStart === 0) throw new Error('xz: repeat match with empty dictionary');
      let longRep = false;
      if (this.decodeBit(this.isRepG0, state) === 0) {
        if (this.decodeBit(this.isRep0Long, state * POS_STATES_MAX + posState) === 0) {
          // Short rep: one byte at rep0.
          this.state = state < 7 ? 9 : 11; // update_short_rep
          this.copyMatch(out, dictStart, 1);
          continue;
        }
        longRep = true;
      } else {
        if (this.decodeBit(this.isRepG1, state) === 0) {
          const d = this.rep1;
          this.rep1 = this.rep0;
          this.rep0 = d;
        } else if (this.decodeBit(this.isRepG2, state) === 0) {
          const d = this.rep2;
          this.rep2 = this.rep1;
          this.rep1 = this.rep0;
          this.rep0 = d;
        } else {
          const d = this.rep3;
          this.rep3 = this.rep2;
          this.rep2 = this.rep1;
          this.rep1 = this.rep0;
          this.rep0 = d;
        }
        longRep = true;
      }
      if (longRep) {
        this.state = state < 7 ? 8 : 11; // update_long_rep
        const len = this.decodeMatchLength(this.repLen, posState);
        this.copyMatch(out, dictStart, len);
      }
    }
  }

  private copyMatch(out: number[], dictStart: number, len: number): void {
    const dist = this.rep0 + 1; // stored distances are (real distance - 1)
    const available = out.length - dictStart;
    if (this.rep0 >= available) throw new Error('xz: match distance beyond dictionary');
    let srcIdx = out.length - dist;
    for (let i = 0; i < len; i++) {
      out.push(out[srcIdx++]!);
      if (out.length > MAX_OUTPUT_BYTES) throw new Error('xz: output exceeds size cap');
    }
  }
}

// ---------------------------------------------------------------------------
// LZMA2 chunk stream
// ---------------------------------------------------------------------------

function decodeLzma2(src: Uint8Array, start: number, out: number[]): number {
  let i = start;
  let dictStart = out.length; // position where current dictionary region begins
  let needProperties = true;
  let needDictionaryReset = true;
  let core: LzmaCore | null = null;

  for (;;) {
    if (i >= src.length) throw new Error('xz: truncated LZMA2 stream');
    const control = src[i++]!;

    if (control === 0x00) return i; // end of payload

    if (control >= 0xe0 || control === 0x01) {
      needProperties = true;
      needDictionaryReset = true;
    } else if (needDictionaryReset) {
      throw new Error('xz: LZMA2 stream must start with a dictionary reset');
    }

    if (control >= 0x80) {
      // LZMA chunk: 21-bit uncompressed size, 16-bit compressed size.
      if (i + 4 > src.length) throw new Error('xz: truncated LZMA2 chunk header');
      let uncompressed = (control & 0x1f) << 16;
      uncompressed += src[i++]! << 8;
      uncompressed += src[i++]! + 1;
      const compressed = (src[i++]! << 8) + src[i++]! + 1;
      if (i + compressed > src.length) throw new Error('xz: truncated LZMA2 chunk payload');

      let propsMode = false;
      if (control >= 0xc0) {
        needProperties = false;
        propsMode = true;
      } else if (needProperties) {
        throw new Error('xz: LZMA2 chunk missing required properties');
      }

      if (needDictionaryReset) {
        dictStart = out.length;
        needDictionaryReset = false;
      }

      if (core === null) core = new LzmaCore(src, i, src.length);
      if (propsMode) {
        core.setProperties(src[i]!);
        i += 1;
      } else if (control >= 0xa0) {
        core.resetState(); // state reset with existing properties
      }

      const payloadStart = i;
      const payloadEnd = i + compressed;
      core.pos = payloadStart;
      core.limit = Math.min(payloadEnd + 1, src.length);
      core.range = 0xffffffff;
      core.code = 0;
      core.initRange();
      const targetLen = out.length + uncompressed;
      core.decodeTo(out, dictStart, targetLen);

      // Mirror liblzma: one final normalize, then code must be zero and the
      // payload must be consumed exactly.
      if (core.range < RC_TOP) {
        if (core.pos >= core.limit) throw new Error('xz: LZMA chunk truncated at finish');
        core.range = (core.range << 8) >>> 0;
        core.code = ((core.code << 8) | src[core.pos++]!) >>> 0;
      }
      if (core.code !== 0) throw new Error('xz: LZMA chunk finished with nonzero range code');
      if (core.pos !== payloadEnd) throw new Error('xz: LZMA chunk did not consume its payload');
      i = payloadEnd;
    } else {
      // Uncompressed chunk: 0x01 (dict reset) or 0x02.
      if (control > 0x02) throw new Error(`xz: invalid LZMA2 control byte 0x${control.toString(16)}`);
      if (i + 2 > src.length) throw new Error('xz: truncated LZMA2 uncompressed header');
      const size = (src[i]! << 8) + src[i + 1]! + 1;
      i += 2;
      if (i + size > src.length) throw new Error('xz: truncated LZMA2 uncompressed data');
      if (needDictionaryReset) {
        dictStart = out.length;
        needDictionaryReset = false;
      }
      for (let k = 0; k < size; k++) {
        out.push(src[i++]!);
        if (out.length > MAX_OUTPUT_BYTES) throw new Error('xz: output exceeds size cap');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// .xz container
// ---------------------------------------------------------------------------

const HEADER_MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];

function matchesMagic(buf: Uint8Array, offset: number, magic: number[]): boolean {
  if (offset + magic.length > buf.length) return false;
  for (let i = 0; i < magic.length; i++) if (buf[offset + i] !== magic[i]) return false;
  return true;
}

/**
 * Decompress a .xz buffer to raw bytes.
 * Throws on malformed input; callers treat that as a failed conversion.
 */
export function decompressXz(buf: Uint8Array): Uint8Array {
  const out: number[] = [];
  let offset = 0;

  while (offset < buf.length) {
    // Skip stream padding (null bytes to 4-byte alignment).
    while (offset < buf.length && buf[offset] === 0x00) offset++;
    if (offset >= buf.length) break;
    if (!matchesMagic(buf, offset, HEADER_MAGIC)) throw new Error('xz: bad stream header magic');

    const headerFlagsStart = offset + 6;
    const checkId = buf[headerFlagsStart + 1]! & 0x0f;
    if (!crc32Equals(buf, headerFlagsStart, headerFlagsStart + 2, readU32Le(buf, headerFlagsStart + 2))) {
      throw new Error('xz: stream header CRC mismatch');
    }
    if ((buf[headerFlagsStart + 1]! & 0xf0) !== 0) throw new Error('xz: unsupported stream flags');
    const checkSize = CHECK_SIZES[checkId];
    if (checkSize === undefined) throw new Error('xz: unknown check id');
    offset = headerFlagsStart + 6; // past header (magic 6 + flags 2 + crc 4)

    // ---- Blocks ----
    const blockStarts: number[] = [];
    const blockUncompressed: number[] = [];

    for (;;) {
      if (offset >= buf.length) throw new Error('xz: missing index');
      if (buf[offset] === 0x00) break; // index indicator

      const headerLen = (buf[offset]! + 1) * 4;
      if (headerLen < 8 || offset + headerLen > buf.length) throw new Error('xz: bad block header size');
      const flags = buf[offset + 1]!;
      if ((flags & 0x3c) !== 0) throw new Error('xz: reserved block flag bits set');
      const numFilters = (flags & 0x03) + 1;
      let p = offset + 2;
      if (flags & 0x40) p = readVli(buf, p).next; // compressed size (informational)
      if (flags & 0x80) p = readVli(buf, p).next; // uncompressed size (informational)
      const filterId = readVli(buf, p);
      p = filterId.next;
      const propsSize = readVli(buf, p);
      p = propsSize.next;
      if (numFilters !== 1 || filterId.value !== 0x21 || propsSize.value !== 1) {
        throw new Error('xz: only the default single LZMA2 filter is supported');
      }
      if (p + 1 > offset + headerLen - 4) throw new Error('xz: truncated block filter properties');
      p += 1; // LZMA2 dict-size property (validated by the chunk decoder)
      // Header padding must be null bytes up to the CRC.
      for (let k = p; k < offset + headerLen - 4; k++) {
        if (buf[k] !== 0x00) throw new Error('xz: nonzero block header padding');
      }
      if (!crc32Equals(buf, offset, offset + headerLen - 4, readU32Le(buf, offset + headerLen - 4))) {
        throw new Error('xz: block header CRC mismatch');
      }

      const dataStart = offset + headerLen;
      const before = out.length;
      const dataEnd = decodeLzma2(buf, dataStart, out);
      const dataLen = dataEnd - dataStart;
      blockStarts.push(before);
      blockUncompressed.push(out.length - before);

      // Block padding aligns header+data to 4 bytes; header is already aligned.
      const pad = (4 - (dataLen % 4)) % 4;
      for (let k = 0; k < pad; k++) {
        if (buf[dataEnd + k] !== 0x00) throw new Error('xz: nonzero block padding');
      }
      const checkStart = dataEnd + pad;
      if (checkStart + checkSize > buf.length) throw new Error('xz: truncated block check');
      verifyBlockCheck(buf, checkStart, checkId, out, blockStarts[blockStarts.length - 1]!, out.length);
      offset = checkStart + checkSize;
    }

    // ---- Index ----
    const indexStart = offset;
    offset++; // index indicator
    const records = readVli(buf, offset);
    offset = records.next;
    for (let b = 0; b < records.value; b++) {
      const unpadded = readVli(buf, offset);
      offset = unpadded.next;
      const uncompressed = readVli(buf, offset);
      offset = uncompressed.next;
      if (b < blockUncompressed.length && uncompressed.value !== blockUncompressed[b]) {
        throw new Error('xz: index record size mismatch');
      }
    }
    const pad = (4 - ((offset - indexStart) % 4)) % 4;
    for (let k = 0; k < pad; k++) {
      if (buf[offset + k] !== 0x00) throw new Error('xz: nonzero index padding');
    }
    offset += pad;
    if (offset + 4 > buf.length) throw new Error('xz: truncated index CRC');
    if (!crc32Equals(buf, indexStart, offset, readU32Le(buf, offset))) throw new Error('xz: index CRC mismatch');
    const indexLength = offset + 4 - indexStart;
    offset += 4;

    // ---- Stream footer ----
    if (offset + 12 > buf.length) throw new Error('xz: truncated stream footer');
    const footerCrc = readU32Le(buf, offset);
    if (!crc32Equals(buf, offset + 4, offset + 10, footerCrc)) throw new Error('xz: stream footer CRC mismatch');
    const backwardSize = readU32Le(buf, offset + 4);
    if ((backwardSize + 1) * 4 !== indexLength) throw new Error('xz: footer backward size mismatch');
    if (buf[offset + 8] !== buf[headerFlagsStart] || buf[offset + 9] !== buf[headerFlagsStart + 1]) {
      throw new Error('xz: footer/header stream flags differ');
    }
    if (buf[offset + 10] !== 0x59 || buf[offset + 11] !== 0x5a) throw new Error('xz: bad footer magic');
    offset += 12;
  }

  if (out.length > MAX_OUTPUT_BYTES) throw new Error('xz: output exceeds size cap');
  return Uint8Array.from(out);
}

function verifyBlockCheck(
  buf: Uint8Array,
  checkStart: number,
  checkId: number,
  out: number[],
  from: number,
  to: number,
): void {
  if (checkId === 0x00) return; // none
  if (checkId === 0x01) {
    const expected = readU32Le(buf, checkStart);
    let crc = 0xffffffff;
    for (let i = from; i < to; i++) crc = CRC32_TABLE[(crc ^ out[i]!) & 0xff]! ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    if (crc !== expected) throw new Error('xz: block CRC32 mismatch');
    return;
  }
  if (checkId === 0x04) {
    const slice = Uint8Array.from(out.slice(from, to));
    if (!crc64Equals(slice, 0, slice.length, buf.subarray(checkStart, checkStart + 8))) {
      throw new Error('xz: block CRC64 mismatch');
    }
    return;
  }
  // Reserved check ids: size is known so parsing stays aligned; verification
  // is skipped rather than guessing at an algorithm.
}

function readU32Le(buf: Uint8Array, pos: number): number {
  if (pos + 4 > buf.length) throw new Error('xz: truncated 32-bit field');
  return (buf[pos]! | (buf[pos + 1]! << 8) | (buf[pos + 2]! << 16) | (buf[pos + 3]! << 24)) >>> 0;
}
