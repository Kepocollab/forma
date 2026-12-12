/**
 * Minimal pure-TypeScript RFC 1951 raw DEFLATE inflater (stored, fixed Huffman, dynamic Huffman)
 * so export privacy checks decode `#forma=d.<base64url>` payloads synchronously in browser & Node.
 */

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface HuffmanTable {
  counts: Int32Array;
  symbols: Int32Array;
  maxBits: number;
}

function buildHuffman(lengths: readonly number[]): HuffmanTable {
  const counts = new Int32Array(16);
  let maxBits = 0;
  for (const len of lengths) {
    if (len > 0 && len < 16) {
      counts[len] = (counts[len] ?? 0) + 1;
      if (len > maxBits) maxBits = len;
    }
  }
  const offsets = new Int32Array(16);
  let total = 0;
  for (let b = 1; b <= 15; b += 1) {
    offsets[b] = total;
    total += counts[b] ?? 0;
  }
  const symbols = new Int32Array(total);
  for (let i = 0; i < lengths.length; i += 1) {
    const len = lengths[i] ?? 0;
    if (len > 0 && len < 16) {
      const pos = offsets[len] ?? 0;
      symbols[pos] = i;
      offsets[len] = pos + 1;
    }
  }
  return { counts, symbols, maxBits };
}

class BitReader {
  private bitPos = 0;
  private readonly data: Uint8Array;
  constructor(data: Uint8Array) { this.data = data; }

  readBits(n: number): number {
    let out = 0;
    for (let i = 0; i < n; i += 1) {
      const byteIdx = this.bitPos >> 3;
      if (byteIdx >= this.data.length) return -1;
      const bit = ((this.data[byteIdx] ?? 0) >> (this.bitPos & 7)) & 1;
      out |= bit << i;
      this.bitPos += 1;
    }
    return out;
  }

  alignByte(): void {
    const rem = this.bitPos & 7;
    if (rem !== 0) this.bitPos += 8 - rem;
  }

  readByte(): number {
    const idx = this.bitPos >> 3;
    if (idx >= this.data.length) return -1;
    this.bitPos += 8;
    return this.data[idx] ?? 0;
  }

  decode(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= table.maxBits; len += 1) {
      const bit = this.readBits(1);
      if (bit < 0) return -1;
      code = (code << 1) | bit;
      const count = table.counts[len] ?? 0;
      if (code - count < first) return table.symbols[index + (code - first)] ?? -1;
      index += count;
      first = (first + count) << 1;
    }
    return -1;
  }
}

const FIXED_LIT = buildHuffman(Array.from({ length: 288 }, (_, i) => (i <= 143 ? 8 : i <= 255 ? 9 : i <= 279 ? 7 : 8)));
const FIXED_DIST = buildHuffman(Array.from({ length: 32 }, () => 5));

/** Inflates raw RFC 1951 DEFLATE bytes synchronously (capped at maxBytes). Returns null on corrupt input. */
export function inflateRawBytes(input: Uint8Array, maxBytes = 65_536): Uint8Array | null {
  const reader = new BitReader(input);
  const out: number[] = [];

  for (;;) {
    const bfinal = reader.readBits(1);
    const btype = reader.readBits(2);
    if (bfinal < 0 || btype < 0 || btype === 3) return null;

    if (btype === 0) {
      reader.alignByte();
      const lo = reader.readByte();
      const hi = reader.readByte();
      const nlo = reader.readByte();
      const nhi = reader.readByte();
      if (lo < 0 || hi < 0 || nlo < 0 || nhi < 0) return null;
      const len = lo | (hi << 8);
      const nlen = nlo | (nhi << 8);
      if (((len ^ nlen) & 0xffff) !== 0xffff) return null;
      for (let i = 0; i < len; i += 1) {
        const b = reader.readByte();
        if (b < 0 || out.length >= maxBytes) return null;
        out.push(b);
      }
    } else {
      let litTable = FIXED_LIT;
      let distTable = FIXED_DIST;
      if (btype === 2) {
        const hlit = reader.readBits(5) + 257;
        const hdist = reader.readBits(5) + 1;
        const hclen = reader.readBits(4) + 4;
        const clLens = new Array<number>(19).fill(0);
        for (let i = 0; i < hclen; i += 1) {
          const val = reader.readBits(3);
          const pos = CL_ORDER[i];
          if (val < 0 || pos === undefined) return null;
          clLens[pos] = val;
        }
        const clTable = buildHuffman(clLens);
        const total = hlit + hdist;
        const lengths: number[] = [];
        while (lengths.length < total) {
          const sym = reader.decode(clTable);
          if (sym < 0) return null;
          if (sym < 16) {
            lengths.push(sym);
          } else if (sym === 16) {
            const rep = reader.readBits(2) + 3;
            const prev = lengths[lengths.length - 1];
            if (prev === undefined) return null;
            for (let r = 0; r < rep; r += 1) lengths.push(prev);
          } else if (sym === 17) {
            const rep = reader.readBits(3) + 3;
            for (let r = 0; r < rep; r += 1) lengths.push(0);
          } else {
            const rep = reader.readBits(7) + 11;
            for (let r = 0; r < rep; r += 1) lengths.push(0);
          }
        }
        litTable = buildHuffman(lengths.slice(0, hlit));
        distTable = buildHuffman(lengths.slice(hlit, total));
      }

      for (;;) {
        const sym = reader.decode(litTable);
        if (sym < 0) return null;
        if (sym < 256) {
          if (out.length >= maxBytes) return null;
          out.push(sym);
        } else if (sym === 256) {
          break;
        } else {
          const li = sym - 257;
          const baseLen = LEN_BASE[li];
          const extraLen = LEN_EXTRA[li];
          if (baseLen === undefined || extraLen === undefined) return null;
          const addLen = extraLen > 0 ? reader.readBits(extraLen) : 0;
          if (addLen < 0) return null;
          const dSym = reader.decode(distTable);
          const baseDist = DIST_BASE[dSym];
          const extraDist = DIST_EXTRA[dSym];
          if (dSym < 0 || baseDist === undefined || extraDist === undefined) return null;
          const addDist = extraDist > 0 ? reader.readBits(extraDist) : 0;
          if (addDist < 0) return null;
          const dist = baseDist + addDist;
          const copyLen = baseLen + addLen;
          if (dist <= 0 || dist > out.length || out.length + copyLen > maxBytes) return null;
          for (let i = 0; i < copyLen; i += 1) out.push(out[out.length - dist] ?? 0);
        }
      }
    }
    if (bfinal === 1) break;
  }

  return new Uint8Array(out);
}
