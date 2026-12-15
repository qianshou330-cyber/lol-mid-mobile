import * as THREE from 'three';

/**
 * r3 leakfix 候选 6：结算页 3D 牌匾的两张 PMREM 环境图。
 *
 * 问题（测试 04:26 实测命中，调用栈 victory3d.ts:175 pm.fromScene）：`PMREMGenerator.fromScene()` 返回的是一个 WebGLRenderTarget（768×1024，HalfFloat，
 * 带 framebuffer；fromScene 里还把 depthBuffer 设成 true → 带 depth renderbuffer），环境图只是它的 `.texture`。原来只存了 `.texture`，
 * 释放时调的是 `texture.dispose()`：three 0.170 里这只删 GL 纹理对象，不删 RT 的 framebuffer / depth renderbuffer，RT 自己的 'dispose' 事件
 * （WebGLTextures.onRenderTargetDispose → deallocateRenderTarget）永远不触发 → 每局结算泄漏 1 个 768×1024 RT（两次 fromScene 里第一次的 envRT / 第二次的 iceEnvRT 各自独立，各 1 个）。
 *
 * three 0.170 PMREMGenerator 的核对（node_modules/three/src/extras/PMREMGenerator.js）：
 *  - fromScene → _allocateTargets：每次调用都新建一个返回用的 cubeUVRenderTarget（这就是调用方要负责 dispose 的那个）；
 *    内部的 _pingPongRenderTarget 只在「还没有 / 宽高变了」时才新建（第二次 fromScene 同尺寸 768×1024 → 复用，不会多建一个），
 *    尺寸变了才会先 _dispose() 旧的再建新的，也不漏。
 *  - pm.dispose() → _dispose()：释放 _blurMaterial、_pingPongRenderTarget、全部 _lodPlanes，再释放 _cubemapMaterial / _equirectMaterial。
 *    所以 pm.dispose() 已经把 pingPong RT 一并释放，**不会**碰 fromScene 返回的那两个 RT（它们是调用方的）。
 *  - rt.dispose() → 触发 'dispose' → deallocateRenderTarget：删 framebuffer、depth renderbuffer，并且遍历 renderTarget.textures 删掉它的 GL 纹理，
 *    所以只要 dispose RT，`.texture` 不用再单独 dispose。
 */
export interface PmremLike { fromScene(scene: THREE.Scene, sigma?: number): THREE.WebGLRenderTarget; dispose(): void }
export interface EnvRTs { envRT: THREE.WebGLRenderTarget; iceEnvRT: THREE.WebGLRenderTarget }

/** 用同一个 pm 连续生成两张环境图，生成完立刻 pm.dispose()（释放 pingPong RT / blur 材质 / lod 平面）。返回两个 RT，调用方负责 disposeEnvRTs */
export function buildEnvRTs(pm: PmremLike, envScene: THREE.Scene, iceScene: THREE.Scene): EnvRTs {
  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    envRT = pm.fromScene(envScene, 0.03);
    const iceEnvRT = pm.fromScene(iceScene, 0.0);
    return { envRT, iceEnvRT };
  } catch (e) { envRT?.dispose(); throw e; } finally { pm.dispose(); }
}

/** 释放两个环境图 RT（含 framebuffer / depth / GL 纹理）；可以重复调用 */
export function disposeEnvRTs(h: { envRT: THREE.WebGLRenderTarget | null; iceEnvRT: THREE.WebGLRenderTarget | null }) {
  h.envRT?.dispose(); h.iceEnvRT?.dispose(); h.envRT = null; h.iceEnvRT = null;
}
