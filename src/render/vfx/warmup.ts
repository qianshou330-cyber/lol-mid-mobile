import * as THREE from 'three';
import { QUAD_VS, MESH_VS, MESH_SKIN_VS, FS, DIST_FS, STRIP_VS } from './shaders';
/**
 * 桌面性能：开局前把着色器程序预先编译好（shader 预热），避免团战第一次放某类特效、第一次看到某个敌人时整帧卡住。
 * - 场景里已有的东西（地图、建筑、10 个英雄含看不见的红方、装饰）：renderer.compileAsync 一次编完（three 的 compile 遍历全部对象，不看可见性）。
 * - 特效（src/render/vfx/runtime.ts）的材质是放技能时才建的：按 runtime.ts 里所有用到的着色器组合各建一个占位材质一起编译。
 *   程序缓存键只取决于着色器源码 / defines / 双面与否 / 是否蒙皮 / alphaTest 之类，跟 uniform 值无关，所以占位材质编出来的程序正好被后来的真实材质复用。
 *   占位材质一直留着不 dispose（dispose 会让 three 在没人用时把程序删掉）。
 * - 扭曲粒子（单独的无灯光场景）和 WebGL HUD 也各编一次。
 * - 同时把场景材质的贴图提前上传到显存（renderer.initTexture），首次看到红方英雄时不再临时上传。
 * 只碰渲染层，不改模拟。
 */
const keep: THREE.Material[] = [];
/**
 * r3 回大厅泄漏（M-6）：原来每局 prewarmShaders 都新建一套占位几何（PlaneGeometry ×2）+ dummyTex（DataTexture）+ 全部占位材质，且永不 dispose（keep 数组还只增不减）→
 * 每局 GPU 几何 +2 / 贴图 +1、材质 / 程序引用不断累积。占位件与单位 / 局无关，改成进程内只建一套（跨局复用，不 dispose：dispose 会让 three 在没人用时删程序），每局只新建 Mesh / SkinnedMesh 壳。
 */
type WarmEntry = { m: THREE.Material; skinned: boolean };
let warmShared: { geo: THREE.PlaneGeometry; dummyTex: THREE.DataTexture; entries: WarmEntry[] } | null = null;
function warmGroup(skinSrc: THREE.SkinnedMesh | null): THREE.Group {
  const g = new THREE.Group();
  if (!warmShared) warmShared = { geo: new THREE.PlaneGeometry(1, 1), dummyTex: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), entries: [] };
  const S = warmShared; const geo = S.geo; const dummyTex = S.dummyTex; const first = S.entries.length === 0; if (first) dummyTex.needsUpdate = true; let ei = 0;
  const add = (mk: () => THREE.Material, skinned = false) => {
    let e = S.entries[ei]; if (!e) { e = { m: mk(), skinned }; S.entries.push(e); keep.push(e.m); } ei++;
    const m = e.m;
    if (skinned && skinSrc) { const o = new THREE.SkinnedMesh(skinSrc.geometry, m); o.bind(skinSrc.skeleton, skinSrc.bindMatrix); o.bindMode = skinSrc.bindMode; g.add(o); }
    else if (!skinned) g.add(new THREE.Mesh(geo, m));
  };
  // transparent=false + NormalBlending 时 three 的程序键多一个 opaque 标记（applyBlend 里 cutout 混合就是这样），两种都要编
  const sh = (vs: string, fs: string, side: THREE.Side, transparent: boolean, defines: Record<string, number> = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, defines, uniforms: {} }); m.side = side; m.transparent = transparent; return m; };
  for (const side of [THREE.FrontSide, THREE.DoubleSide] as THREE.Side[]) for (const tr of [true, false]) {
    add(() => sh(QUAD_VS, FS, side, tr)); // 普通粒子（ensureBatch）
    add(() => sh(MESH_VS, FS, side, tr)); add(() => sh(MESH_VS, FS, side, tr, { VCOLOR: 1 })); // 网格粒子（makeMesh，带 / 不带顶点色）
    add(() => sh(STRIP_VS, FS, side, tr)); // 拖尾 / 光束（writeStrip）
    add(() => sh(MESH_SKIN_VS, FS, side, tr), true); // 叠在单位身上的 Avatar（makeAttached）
  }
  for (const side of [THREE.FrontSide, THREE.DoubleSide] as THREE.Side[]) for (const alphaTest of [0, 0.3]) add(() => new THREE.MeshLambertMaterial({ map: dummyTex, transparent: alphaTest === 0, alphaTest, side }), true); // makeSkinned
  return g;
}
/** 扭曲粒子画在单独的 distScene 里（没有灯光，程序键里灯光数是 0），单独编 */
let distShared: { m: THREE.ShaderMaterial; geo: THREE.PlaneGeometry } | null = null;
function distGroup(): THREE.Group {
  const g = new THREE.Group();
  if (!distShared) { const m = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: DIST_FS, uniforms: {} }); m.transparent = true; m.side = THREE.DoubleSide; keep.push(m); distShared = { m, geo: new THREE.PlaneGeometry(1, 1) }; }
  g.add(new THREE.Mesh(distShared.geo, distShared.m)); return g;
}
/** 预热：返回耗时（毫秒）。失败不影响开局（只是退回到第一次使用时再编译）。 */
export async function prewarmShaders(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, skinSrc: THREE.SkinnedMesh | null, ui?: { scene: THREE.Scene; camera: THREE.Camera }): Promise<number> {
  const t0 = performance.now();
  try {
    const texs = new Set<THREE.Texture>();
    scene.traverse(o => { const m = (o as THREE.Mesh).material; if (!m) return; for (const mm of Array.isArray(m) ? m : [m]) for (const v of Object.values(mm as any)) if ((v as THREE.Texture)?.isTexture) texs.add(v as THREE.Texture); });
    for (const t of texs) if (t.image) renderer.initTexture(t);
    // 占位网格缩成 0（三角形退化，不出像素）、不做视锥剔除，临时挂进主场景，和场景里的东西用同一套灯光编译
    const wg = warmGroup(skinSrc); wg.traverse(o => { o.frustumCulled = false; }); wg.scale.setScalar(0); scene.add(wg);
    const ds = new THREE.Scene(); const dg = distGroup(); dg.traverse(o => { o.frustumCulled = false; }); dg.scale.setScalar(0); ds.add(dg);
    // 有 KHR_parallel_shader_compile 时用 compileAsync（编译在驱动后台并行，不卡加载界面）；没有就直接同步编（compileAsync 在没有扩展时会打一条警告，本地验证把警告算作报错）
    const par = renderer.extensions.has('KHR_parallel_shader_compile');
    const comp = (s0: THREE.Object3D, cam: THREE.Camera, target: THREE.Scene | null = null) => par ? renderer.compileAsync(s0, cam, target) : (renderer.compile(s0, cam, target), Promise.resolve(s0));
    await comp(scene, camera);
    await comp(ds, camera);
    if (ui) await comp(ui.scene, ui.camera); // HUD 各界面（含还没打开的商店 / 计分板 / 死亡回放等已建好的节点）
    // 再真正画一次（剪裁到左下角 1 像素，下一帧就被盖掉）：three 在程序第一次使用时才读 uniform 列表（getProgramParameter / getActiveUniform 是同步调用，
    // 要等 GPU 进程把之前的活干完），不画这一次，团战第一次用到时还是会卡一下
    const sc = renderer.getScissorTest(); const ac = renderer.autoClear; renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1); renderer.autoClear = false;
    try { renderer.render(scene, camera); renderer.render(ds, camera); if (ui) renderer.render(ui.scene, ui.camera); }
    finally { renderer.setScissorTest(sc); renderer.autoClear = ac; scene.remove(wg); }
  } catch (e) { console.warn('[prewarm] 预热失败，退回首次使用时编译', e); }
  return performance.now() - t0;
}
