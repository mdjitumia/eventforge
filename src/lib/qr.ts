/**
 * Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, EC Level M, Versions 1-10).
 * Generates crisp vector SVG strings and Data URLs completely offline in the browser.
 */

// Version 1..10 specs for Error Correction Level M:
// [totalCodewords, ecPerBlock, numBlocksGroup1, dataPerBlockGroup1, numBlocksGroup2, dataPerBlockGroup2]
const VERSION_M: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 0, 0, 0, 0, 0], // placeholder for 0-index
  [26, 10, 1, 16, 0, 0],     // V1  (21x21, max 14 bytes)
  [44, 16, 1, 28, 0, 0],     // V2  (25x25, max 26 bytes)
  [70, 26, 1, 44, 0, 0],     // V3  (29x29, max 42 bytes)
  [100, 18, 2, 32, 0, 0],    // V4  (33x33, max 62 bytes)
  [134, 24, 2, 43, 0, 0],    // V5  (37x37, max 84 bytes)
  [172, 16, 4, 27, 0, 0],    // V6  (41x41, max 106 bytes)
  [196, 18, 4, 31, 0, 0],    // V7  (45x45, max 122 bytes)
  [242, 22, 2, 38, 2, 39],   // V8  (49x49, max 152 bytes)
  [292, 22, 3, 36, 2, 37],   // V9  (53x53, max 180 bytes)
  [346, 26, 4, 43, 1, 44],   // V10 (57x57, max 213 bytes)
];

const ALIGNMENT: ReadonlyArray<readonly number[]> = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) arithmetic (primitive poly 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) res[j] ^= gfMul(gen[j + 1], factor);
  }
  return res;
}

function pushBits(bits: number[], val: number, len: number) {
  for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
}

function encodeCodewords(bytes: Uint8Array): { version: number; codewords: Uint8Array } {
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = VERSION_M[v];
    const dataCap = b1 * d1 + b2 * d2;
    const countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 <= dataCap * 8) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error("QR payload too long.");

  const [, ecLen, b1, d1, b2, d2] = VERSION_M[version];
  const dataCap = b1 * d1 + b2 * d2;
  const countBits = version <= 9 ? 8 : 16;

  const bits: number[] = [];
  pushBits(bits, 0b0100, 4); // Byte mode
  pushBits(bits, bytes.length, countBits);
  for (let i = 0; i < bytes.length; i++) pushBits(bits, bytes[i], 8);

  const totalBits = dataCap * 8;
  const termLen = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(dataCap);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    dataBytes[byteIdx++] = b;
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (byteIdx < dataCap) dataBytes[byteIdx++] = pads[p++ & 1];

  // Split into blocks and compute RS ECC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataBytes.subarray(offset, offset + d1);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen));
    offset += d1;
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataBytes.subarray(offset, offset + d2);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen));
    offset += d2;
  }

  // Interleave data and EC codewords
  const out: number[] = [];
  const maxD = Math.max(d1, d2);
  for (let i = 0; i < maxD; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < ecLen; i++) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }

  return { version, codewords: new Uint8Array(out) };
}

function formatBits(mask: number): number {
  // EC Level M = 00
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCond(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: number[][], size: number): number {
  let score = 0;
  // Rule 1: adjacent runs >= 5
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === grid[r][c - 1]) run++;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === grid[r - 1][c]) run++;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 4: dark ratio
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (grid[r][c]) dark++;
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const { version, codewords } = encodeCodewords(bytes);
  const size = version * 4 + 17;

  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
  const base = Array.from({ length: size }, () => new Array<number>(size).fill(0));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r, c, inOuter && (onBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const centers = ALIGNMENT[version];
  for (const r0 of centers) {
    for (const c0 of centers) {
      if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === size - 7) || (r0 === size - 7 && c0 === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(r0 + dr, c0 + dc, dist !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format areas
  setFn(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFn(8, i, false);
    if (!isFunc[i][8]) setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFn(8, size - 1 - i, false);
    if (i < 7) setFn(size - 1 - i, 8, false);
  }

  // Version information (versions >= 7)
  if (version >= 7) {
    const vb = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vb >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFn(a, b, bit);
      setFn(b, a, bit);
    }
  }

  // Place data bits in upward/downward zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((size - 1 - right) >> 1) % 2 === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          const bit = bitIdx < totalBits ? (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1 : 0;
          base[r][c] = bit;
          bitIdx++;
        }
      }
    }
  }

  // Evaluate all 8 masks and pick the lowest penalty
  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = base;

  for (let m = 0; m < 8; m++) {
    const grid = base.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCond(m, r, c)) grid[r][c] ^= 1;
      }
    }
    // Write format info
    const fb = formatBits(m);
    for (let i = 0; i <= 5; i++) grid[8][i] = (fb >>> (14 - i)) & 1;
    grid[8][7] = (fb >>> 8) & 1;
    grid[8][8] = (fb >>> 7) & 1;
    grid[7][8] = (fb >>> 6) & 1;
    for (let i = 9; i < 15; i++) grid[14 - i][8] = (fb >>> (14 - i)) & 1;

    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = (fb >>> i) & 1;
    for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = (fb >>> (14 - i)) & 1;

    const sc = penaltyScore(grid, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = m;
      bestGrid = grid;
    }
  }

  void bestMask;
  return bestGrid.map((row) => row.map((v) => v === 1));
}

export function qrToSvg(text: string, margin = 4): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const total = n + margin * 2;
  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) rects.push(`M${c + margin},${r + margin}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${rects.join("")}" fill="#0f172a"/></svg>`;
}

export function qrToDataUrl(text: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrToSvg(text))}`;
}

export function buildTicketPayload(slug: string, ticketCode: string, registrationId: string): string {
  return `EF1|${slug}|${ticketCode}|${registrationId}`;
}
