// 贴图解码（BC1/BC3/RGBA8 → RGBA）和 PNG 编码，vfx_png.ts / vfx_assets.ts 共用
import { deflateSync } from 'node:zlib';
import type { TextureData } from '../../src/assets/formats/riot/tex';

function c565(v: number): [number, number, number] { return [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31]; }
export function decode(t: TextureData): Uint8Array {
  const { width: w, height: h, format } = t; const src = t.mips[0];
  if (format === 'RGBA8') return src;
  const out = new Uint8Array(w * h * 4); const bb = format === 'BC1' ? 8 : 16; let p = 0;
  for (let by = 0; by < Math.ceil(h / 4); by++) for (let bx = 0; bx < Math.ceil(w / 4); bx++, p += bb) {
    let alpha: number[] | null = null; let cp = p;
    if (format === 'BC3') {
      const a0 = src[p], a1 = src[p + 1]; const pal = [a0, a1];
      if (a0 > a1) for (let i = 1; i < 7; i++) pal.push(((7 - i) * a0 + i * a1) / 7); else { for (let i = 1; i < 5; i++) pal.push(((5 - i) * a0 + i * a1) / 5); pal.push(0, 255); }
      let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(src[p + 2 + i]) << BigInt(8 * i);
      alpha = []; for (let i = 0; i < 16; i++) alpha.push(pal[Number((bits >> BigInt(3 * i)) & 7n)]);
      cp = p + 8;
    }
    const v0 = src[cp] | (src[cp + 1] << 8), v1 = src[cp + 2] | (src[cp + 3] << 8); const c0 = c565(v0), c1 = c565(v1);
    const pal: number[][] = [[...c0, 255], [...c1, 255]];
    if (v0 > v1 || format === 'BC3') { pal.push(c0.map((x, i) => (2 * x + c1[i]) / 3).concat(255), c0.map((x, i) => (x + 2 * c1[i]) / 3).concat(255)); }
    else { pal.push(c0.map((x, i) => (x + c1[i]) / 2).concat(255), [0, 0, 0, 0]); }
    const idx = src[cp + 4] | (src[cp + 5] << 8) | (src[cp + 6] << 16) | (src[cp + 7] << 24);
    for (let i = 0; i < 16; i++) {
      const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2); if (x >= w || y >= h) continue;
      const c = pal[(idx >>> (2 * i)) & 3]; const o = (y * w + x) * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = alpha ? alpha[i] : c[3];
    }
  }
  return out;
}
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc(b: Uint8Array) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type: string, data: Uint8Array) { const o = new Uint8Array(12 + data.length); const dv = new DataView(o.buffer); dv.setUint32(0, data.length); o.set(Buffer.from(type, 'ascii'), 4); o.set(data, 8); dv.setUint32(8 + data.length, crc(o.subarray(4, 8 + data.length))); return o; }
export function png(rgba: Uint8Array, w: number, h: number) {
  const raw = new Uint8Array((w * 4 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const ih = new Uint8Array(13); const dv = new DataView(ih.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}
