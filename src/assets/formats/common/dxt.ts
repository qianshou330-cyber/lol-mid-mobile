/** BC1/BC3 → RGBA8 CPU 解码（GPU 不支持 S3TC 时的后备） */
function c565(c: number, o: number[], i: number) { o[i] = ((c >> 11) & 31) * 255 / 31; o[i + 1] = ((c >> 5) & 63) * 255 / 63; o[i + 2] = (c & 31) * 255 / 31; }
export function decodeBC(src: Uint8Array, width: number, height: number, bc3: boolean): Uint8Array {
  const out = new Uint8Array(width * height * 4); const bw = Math.ceil(width / 4), bh = Math.ceil(height / 4);
  const pal = new Array(16).fill(0); const alpha = new Array(8).fill(255);
  let p = 0;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let abits = 0n;
    if (bc3) {
      const a0 = src[p], a1 = src[p + 1]; alpha[0] = a0; alpha[1] = a1;
      if (a0 > a1) for (let i = 1; i < 7; i++) alpha[i + 1] = ((7 - i) * a0 + i * a1) / 7;
      else { for (let i = 1; i < 5; i++) alpha[i + 1] = ((5 - i) * a0 + i * a1) / 5; alpha[6] = 0; alpha[7] = 255; }
      for (let i = 0; i < 6; i++) abits |= BigInt(src[p + 2 + i]) << BigInt(8 * i);
      p += 8;
    }
    const c0 = src[p] | (src[p + 1] << 8), c1 = src[p + 2] | (src[p + 3] << 8);
    c565(c0, pal, 0); c565(c1, pal, 4); pal[3] = pal[7] = 255;
    if (c0 > c1 || bc3) { for (let k = 0; k < 3; k++) { pal[8 + k] = (2 * pal[k] + pal[4 + k]) / 3; pal[12 + k] = (pal[k] + 2 * pal[4 + k]) / 3; } pal[11] = pal[15] = 255; }
    else { for (let k = 0; k < 3; k++) { pal[8 + k] = (pal[k] + pal[4 + k]) / 2; pal[12 + k] = 0; } pal[11] = 255; pal[15] = 0; }
    const idx = src[p + 4] | (src[p + 5] << 8) | (src[p + 6] << 16) | (src[p + 7] << 24); p += 8;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const px = bx * 4 + x, py = by * 4 + y; if (px >= width || py >= height) continue;
      const k = (idx >>> (2 * (y * 4 + x))) & 3; const o = (py * width + px) * 4;
      out[o] = pal[k * 4]; out[o + 1] = pal[k * 4 + 1]; out[o + 2] = pal[k * 4 + 2];
      out[o + 3] = bc3 ? alpha[Number((abits >> BigInt(3 * (y * 4 + x))) & 7n)] : pal[k * 4 + 3];
    }
  }
  return out;
}
