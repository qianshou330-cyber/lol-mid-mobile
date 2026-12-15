import { BinReader } from '../common/reader';

/** Riot .tex 和 .dds → 统一的 GPU 纹理描述（mips 从大到小） */
export type GpuFormat = 'BC1' | 'BC3' | 'RGBA8';
export interface TextureData { width: number; height: number; format: GpuFormat; mips: Uint8Array[] }

const blockBytes = (f: GpuFormat) => (f === 'BC1' ? 8 : f === 'BC3' ? 16 : 0);
function mipSize(f: GpuFormat, w: number, h: number) { const bb = blockBytes(f); return bb ? Math.ceil(w / 4) * Math.ceil(h / 4) * bb : w * h * 4; }
function bgraToRgba(b: Uint8Array) { const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i += 4) { o[i] = b[i + 2]; o[i + 1] = b[i + 1]; o[i + 2] = b[i]; o[i + 3] = b[i + 3]; } return o; }

export function parseTexture(b: Uint8Array): TextureData {
  if (b[0] === 0x44 && b[1] === 0x44 && b[2] === 0x53) return parseDds(b);
  const r = new BinReader(b);
  if (r.u32() !== 0x00584554) throw new Error('tex: bad magic');
  const width = r.u16(), height = r.u16(); r.u8(); const fmt = r.u8(); r.u8(); const flags = r.u8();
  const format: GpuFormat = fmt === 10 || fmt === 11 ? 'BC1' : fmt === 12 ? 'BC3' : fmt === 20 ? 'RGBA8' : (() => { throw new Error('tex: unsupported format ' + fmt); })();
  const count = flags & 1 ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
  // 文件里 mip 从最小到最大排列；倒序切出来
  const mips: Uint8Array[] = []; let end = b.length;
  for (let i = 0; i < count; i++) {
    const w = Math.max(1, width >> i), h = Math.max(1, height >> i); const sz = mipSize(format, w, h);
    const m = b.subarray(end - sz, end); end -= sz;
    mips.push(format === 'RGBA8' ? bgraToRgba(m) : m);
  }
  if (end !== 12) throw new Error(`tex: size mismatch (${end})`);
  return { width, height, format, mips };
}

function parseDds(b: Uint8Array): TextureData {
  const r = new BinReader(b); r.u32(); r.u32(); r.u32();
  const height = r.u32(), width = r.u32(); r.u32(); r.u32(); const mipCount = Math.max(1, r.u32());
  r.seek(84); const four = r.fixedStr(4);
  const format: GpuFormat = four === 'DXT1' ? 'BC1' : four === 'DXT5' ? 'BC3' : 'RGBA8';
  let p = 128; const mips: Uint8Array[] = [];
  for (let i = 0; i < mipCount; i++) {
    const w = Math.max(1, width >> i), h = Math.max(1, height >> i); const sz = mipSize(format, w, h);
    if (p + sz > b.length) break; const m = b.subarray(p, p + sz); p += sz;
    mips.push(format === 'RGBA8' ? bgraToRgba(m) : m);
  }
  return { width, height, format, mips };
}
