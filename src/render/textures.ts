import * as THREE from 'three';
import { decodeBC } from '../assets/formats/common/dxt';
import type { LoadedTexture } from '../assets/loader';
import { getQuality } from './quality';

/** 中间格式贴图 → three 纹理。桌面 GPU 直接上传 BC1/BC3；没有 S3TC 扩展时 CPU 解码。
 *  LoL 的 UV 原点在左上，和 GL 首行对应，所以都不翻转。
 *
 *  手机档（perf/mobile）：画质档 tier.maxTextureSize > 0 时（手机三档 = 512），跳过边长超过上限的 mip 级，从第一个 ≤ 上限的级开始用：
 *    - 有 S3TC：上传剩下的完整 mip 链（仍压缩）；
 *    - 没有 S3TC（iPhone 和大多数安卓）：只 CPU 解码那一级（2048² → 512² 解码量 1/16），再由 GPU 生成 mip；上传后丢掉 CPU 端的 RGBA 副本。
 *    贴图本身只有一级 mip（没 mip 链）时没法降，照原样用（会计入 memStats）。
 *  桌面三档 maxTextureSize = 0：走和原来逐字相同的分支，像素不变。
 *  构建期的降级文件（只下载 512² 起的 mip）由 tools/deploy/mobile_textures.py 生成，目录约定见 MOBILE_TEX_DIR。 */
let s3tc: boolean | null = null;
/** 测量用：?s3tc=0 假装没有 S3TC（在桌面上模拟手机的 CPU 解码路径） */
const S3TC_OFF = typeof location !== 'undefined' && /(?:^|[?&])s3tc=0(?:&|$)/.test(location.search);
export function hasS3TC(renderer: THREE.WebGLRenderer) {
  if (s3tc === null) s3tc = !S3TC_OFF && !!renderer.extensions.has('WEBGL_compressed_texture_s3tc');
  return s3tc;
}
/** 当前画质档的贴图边长上限（0 = 不限） */
export function maxTextureSize() { return getQuality()?.tier.maxTextureSize ?? 0; }
/** 手机降级贴图的目录约定（给加载层用）：站点里 /riot/<rel> 的降级版在 /riot_m512/<rel>；只有 /riot_m512/index.json 里列出的 rel 才有降级版，其余照旧读 /riot/ */
export const MOBILE_TEX_DIR = 'riot_m512';
/** 从第几级 mip 开始用：第一个最大边 ≤ cap 的级（不超过已有级数） */
function baseLevel(w: number, h: number, n: number, cap: number) {
  if (!cap) return 0; let b = 0;
  while (b < n - 1 && Math.max(w >> b, h >> b) > cap) b++;
  return b;
}
export function toThreeTexture(renderer: THREE.WebGLRenderer, t: LoadedTexture): THREE.Texture {
  let tex: THREE.Texture;
  if (t.kind === 'image') { tex = new THREE.Texture(t.image as any); tex.flipY = false; tex.generateMipmaps = true; }
  else {
    const d = t.data; const cap = maxTextureSize();
    const b = baseLevel(d.width, d.height, d.mips.length, cap);
    if (b === 0) {
      if (d.format !== 'RGBA8' && hasS3TC(renderer)) {
        const fmt = d.format === 'BC1' ? THREE.RGBA_S3TC_DXT1_Format : THREE.RGBA_S3TC_DXT5_Format;
        // WebGL 要求完整 mip 链到 1x1；不全时只用第 0 级
        const mips = d.mips.map((m, i) => ({ data: m, width: Math.max(1, d.width >> i), height: Math.max(1, d.height >> i) }));
        const full = mips.length === Math.floor(Math.log2(Math.max(d.width, d.height))) + 1;
        tex = new THREE.CompressedTexture(full ? mips as any : [mips[0]] as any, d.width, d.height, fmt);
        tex.minFilter = full ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      } else {
        const rgba = d.format === 'RGBA8' ? d.mips[0] : decodeBC(d.mips[0], d.width, d.height, d.format === 'BC3');
        tex = new THREE.DataTexture(rgba as Uint8Array<ArrayBuffer>, d.width, d.height, THREE.RGBAFormat);
        tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
        if (cap) releaseAfterUpload(tex);
      }
    } else { // 手机档：从第 b 级起
      const w = Math.max(1, d.width >> b), h = Math.max(1, d.height >> b);
      if (d.format !== 'RGBA8' && hasS3TC(renderer)) {
        const fmt = d.format === 'BC1' ? THREE.RGBA_S3TC_DXT1_Format : THREE.RGBA_S3TC_DXT5_Format;
        const mips = d.mips.slice(b).map((m, i) => ({ data: m, width: Math.max(1, w >> i), height: Math.max(1, h >> i) }));
        const full = mips.length === Math.floor(Math.log2(Math.max(w, h))) + 1;
        tex = new THREE.CompressedTexture(full ? mips as any : [mips[0]] as any, w, h, fmt);
        tex.minFilter = full ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      } else {
        const rgba = d.format === 'RGBA8' ? d.mips[b] : decodeBC(d.mips[b], w, h, d.format === 'BC3');
        tex = new THREE.DataTexture(rgba as Uint8Array<ArrayBuffer>, w, h, THREE.RGBAFormat);
        tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
        releaseAfterUpload(tex);
      }
    }
    tex.flipY = false;
  }
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
/** 手机档：CPU 解码出的 RGBA 上传到 GPU 后就不再需要（这些贴图不会再改 needsUpdate），丢掉引用省 JS 内存。宽高留着（memStats 要读） */
function releaseAfterUpload(tex: THREE.Texture) {
  tex.onUpdate = () => { const img = tex.image as { data: unknown }; if (img) img.data = null; tex.onUpdate = () => {}; };
}
