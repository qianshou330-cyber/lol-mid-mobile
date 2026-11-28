/**
 * Zero-dependency ISO/IEC 18004 QR Code (Byte mode, ECC Level L, Versions 1–6) SVG generator.
 * Produces real, phone-scannable QR codes for live WebRTC P2P room invite URLs (`?room=XXXXXX`).
 */

interface QrVersionSpec {
  version: number;
  size: number;
  totalCodewords: number;
  ecCodewordsPerBlock: number;
  blocks: number;
  dataCodewords: number;
  alignments: number[];
}

// ISO/IEC 18004 Table 9 — ECC Level L specs for Versions 1..6 (supports up to 134 UTF-8 bytes)
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, totalCodewords: 26, ecCodewordsPerBlock: 7, blocks: 1, dataCodewords: 19, alignments: [] },
  { version: 2, size: 25, totalCodewords: 44, ecCodewordsPerBlock: 10, blocks: 1, dataCodewords: 34, alignments: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, ecCodewordsPerBlock: 15, blocks: 1, dataCodewords: 55, alignments: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, ecCodewordsPerBlock: 20, blocks: 1, dataCodewords: 80, alignments: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, ecCodewordsPerBlock: 26, blocks: 1, dataCodewords: 108, alignments: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, ecCodewordsPerBlock: 18, blocks: 2, dataCodewords: 136, alignments: [6, 34] },
];

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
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

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out.push(c & 0xff);
  }
  return new Uint8Array(out);
}

function buildCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator (8 bits for versions 1..9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxDataBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes[byteIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < spec.dataCodewords) {
    dataBytes[byteIdx++] = padBytes[padIdx & 1];
    padIdx++;
  }

  // Split into RS blocks & interleave
  const blockLen = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataBytes.subarray(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, spec.ecCodewordsPerBlock));
  }

  const result = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      result[outIdx++] = dataBlocks[b][i];
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      result[outIdx++] = eccBlocks[b][i];
    }
  }
  return result;
}

function buildMatrix(spec: QrVersionSpec, codewords: Uint8Array): boolean[][] {
  const n = spec.size;
  const modules: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const isFunc: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    isFunc[r][c] = true;
  };

  const drawFinder = (topR: number, topC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = topC + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 0; i < n; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const aligns = spec.alignments;
  for (let i = 0; i < aligns.length; i++) {
    for (let j = 0; j < aligns.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === aligns.length - 1) || (i === aligns.length - 1 && j === 0)) {
        continue;
      }
      const cr = aligns[i];
      const cc = aligns[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = n - 8; i < n; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(n - 8, 8, true);

  // Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < n; vert++) {
      const r = upward ? n - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
          modules[r][c] = dark;
        }
      }
    }
  }

  // Apply Mask Pattern 0 ((r + c) % 2 === 0) — standard high-contrast mask, then write ECC-L format bits
  const maskId = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        modules[r][c] = !modules[r][c];
      }
    }
  }

  // Format information for ECC-L (01) + maskId (000) -> 5-bit data = 0b01000
  const data5 = (0b01 << 3) | maskId;
  let rem = data5;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const formatBits = ((data5 << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i++) modules[8][i] = ((formatBits >>> i) & 1) !== 0;
  modules[8][7] = ((formatBits >>> 6) & 1) !== 0;
  modules[8][8] = ((formatBits >>> 7) & 1) !== 0;
  modules[7][8] = ((formatBits >>> 8) & 1) !== 0;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = ((formatBits >>> i) & 1) !== 0;

  for (let i = 0; i < 8; i++) modules[n - 1 - i][8] = ((formatBits >>> i) & 1) !== 0;
  for (let i = 8; i < 15; i++) modules[8][n - 15 + i] = ((formatBits >>> i) & 1) !== 0;
  modules[n - 8][8] = true;

  return modules;
}

export function generateQrCodeSvg(
  text: string,
  opts?: { fg?: string; bg?: string; quietZone?: number; className?: string },
): string {
  const bytes = encodeUtf8(text);
  // 2 bytes overhead for byte mode (4 bits mode + 8 bits count + 4 bits terminator)
  let spec = VERSION_SPECS[VERSION_SPECS.length - 1];
  for (const s of VERSION_SPECS) {
    if (bytes.length + 2 <= s.dataCodewords) {
      spec = s;
      break;
    }
  }
  const clipped = bytes.length + 2 > spec.dataCodewords ? bytes.subarray(0, spec.dataCodewords - 2) : bytes;
  const codewords = buildCodewords(clipped, spec);
  const matrix = buildMatrix(spec, codewords);
  const qz = opts?.quietZone ?? 2;
  const fg = opts?.fg ?? '#0b1320';
  const bg = opts?.bg ?? '#ffffff';
  const dim = spec.size + qz * 2;
  const cls = opts?.className ? ` class="${opts.className}"` : '';

  const paths: string[] = [];
  for (let r = 0; r < spec.size; r++) {
    let runStart = -1;
    for (let c = 0; c <= spec.size; c++) {
      const dark = c < spec.size && matrix[r][c];
      if (dark && runStart < 0) {
        runStart = c;
      } else if (!dark && runStart >= 0) {
        const len = c - runStart;
        paths.push(`M${runStart + qz},${r + qz}h${len}v1h-${len}z`);
        runStart = -1;
      }
    }
  }

  return `<svg${cls} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="房间二维码"><rect width="${dim}" height="${dim}" fill="${bg}"/><path fill="${fg}" d="${paths.join('')}"/></svg>`;
}
