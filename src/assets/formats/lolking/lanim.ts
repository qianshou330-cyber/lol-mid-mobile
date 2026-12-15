import { BinReader } from '../common/reader';

/** lolking .lanim：多段动画打包，v2 起 zlib 压缩（解压函数由调用方注入，浏览器用 DecompressionStream，Node 用 zlib）。
 *  每条轨道逐帧给局部 pos(3) + quat(4) [+ scale(3) v3]。 */
export interface LAnimClip { name: string; fps: number; frameCount: number; tracks: { bone: string; pos: Float32Array; rot: Float32Array; scl: Float32Array | null }[] }
export interface LAnimFile { version: number; clips: LAnimClip[] }

const MAGIC = 604210092;
export function parseLAnim(b: Uint8Array, inflate: (d: Uint8Array) => Uint8Array): LAnimFile {
  let r = new BinReader(b);
  if (r.u32() !== MAGIC) throw new Error('lanim: bad magic');
  const version = r.u32();
  if (version >= 2) r = new BinReader(inflate(b.subarray(r.p)));
  const n = r.u32(); const clips: LAnimClip[] = [];
  for (let a = 0; a < n; a++) {
    const name = r.str16().toLowerCase(); const fps = r.i32(); const nb = r.u32(); const tracks = [];
    let frameCount = 0;
    for (let t = 0; t < nb; t++) {
      const nf = r.u32(); const bone = r.str16().toLowerCase(); r.u32();
      const pos = new Float32Array(nf * 3), rot = new Float32Array(nf * 4); const scl = version >= 3 ? new Float32Array(nf * 3) : null;
      for (let f = 0; f < nf; f++) {
        pos[f * 3] = r.f32(); pos[f * 3 + 1] = r.f32(); pos[f * 3 + 2] = r.f32();
        rot[f * 4] = r.f32(); rot[f * 4 + 1] = r.f32(); rot[f * 4 + 2] = r.f32(); rot[f * 4 + 3] = r.f32();
        if (scl) { scl[f * 3] = r.f32(); scl[f * 3 + 1] = r.f32(); scl[f * 3 + 2] = r.f32(); }
      }
      frameCount = Math.max(frameCount, nf);
      tracks.push({ bone, pos, rot, scl });
    }
    clips.push({ name, fps, frameCount, tracks });
  }
  return { version, clips };
}
