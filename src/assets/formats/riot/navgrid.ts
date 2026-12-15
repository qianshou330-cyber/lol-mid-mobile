/**
 * Riot 导航格 aimesh_ngrid v7 解析（自行逆向，嚎哭深渊 v7.1 已验证）：
 *   头 39 字节：u8 major=7, u16 minor, vec3 min, vec3 max, f32 cellSize, u32 xCount, u32 zCount
 *   单元格 xCount*zCount 个 × 48 字节：+0 f32 中心高度，+20 i16 x，+22 i16 z（其余是寻路运行时字段）
 *   紧随其后 u16 × N：VisionPathingFlags（bit0 草丛、bit1 墙、bit6 透明墙…）
 *   再往后是区域/车道等 u8/u32 数组和高度采样，暂不需要。
 * 自校验：每格 x/z 字段与行列号一致。
 */
import { BinReader } from '../common/reader';

export interface NavGrid { version: string; min: number[]; max: number[]; cellSize: number; width: number; height: number; flags: Uint16Array; heights: Float32Array }

export function parseNavGrid(b: Uint8Array): NavGrid {
  const r = new BinReader(b);
  const major = r.u8(), minor = r.u16();
  if (major !== 7) throw new Error('navgrid: unsupported version ' + major);
  const min = r.vec3(), max = r.vec3(); const cellSize = r.f32(); const width = r.u32(), height = r.u32();
  const n = width * height; const CELL = 48; const base = r.p;
  if (base + n * CELL + n * 2 > b.length) throw new Error('navgrid: truncated');
  const heights = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = base + i * CELL; heights[i] = r.dv.getFloat32(o, true);
    const x = r.dv.getInt16(o + 20, true), z = r.dv.getInt16(o + 22, true);
    if (i > 0 && (x !== i % width || z !== Math.floor(i / width))) throw new Error(`navgrid: cell ${i} 自校验失败 (${x},${z})`);
  }
  const fo = base + n * CELL; const flags = new Uint16Array(b.slice(fo, fo + n * 2).buffer);
  return { version: `${major}.${minor}`, min, max, cellSize, width, height, flags, heights };
}
