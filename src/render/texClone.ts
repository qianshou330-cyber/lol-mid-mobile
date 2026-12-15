import type * as THREE from 'three';
/**
 * 审查 P1-7（audit_4_perf.md）：克隆贴图但不让共享的源图重新上传。
 * three r170 的 Texture.clone() → copy() 末尾会设 needsUpdate = true，连带 source.needsUpdate（Source.version + 1）——
 * 克隆和原图共用一个 Source，版本号一变，下次渲染就把整张源图 texImage2D 重传一遍（并重建 mip）。
 * 克隆只是为了改 offset / repeat / rotation / center（这些只进 uvTransform uniform，不需要重传），所以克隆后把 Source 版本号还原：
 *  - 源图已上传过：WebGLTextures 按 (source, 采样参数) 复用同一个 GL 纹理，不再上传；
 *  - 源图还没上传：sourceProperties.__version 为空，照样会在第一次用时上传（首次显示不受影响）；
 *  - 源图还没加载（version = 0）：不动，等 TextureLoader 回调自己置位。
 * 克隆自己的 version 仍是 1（> 0），会正常走初始化。单独删掉 clone 之后的 needsUpdate = true 没用（copy 里已经置过一次），所以用这个函数。
 */
export function cloneShared<T extends THREE.Texture>(t: T): T {
  const src = t.source; const v = src.version; const c = t.clone() as T;
  if (v > 0 && c.source === src) src.version = v;
  return c;
}
