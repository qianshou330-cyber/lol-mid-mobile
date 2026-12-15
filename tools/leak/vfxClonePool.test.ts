// r3 alloc_p3：src/render/vfx.ts（序列帧克隆贴图池 + Vfx.color 缓存 + 出生位置临时向量）对拍。新（src/render/vfx.ts）与旧（tools/leak/ref5223549/vfx.ts = 5223549 原文）
// 跑同一段脚本：burst（地面 / 公告板 / 跟随）、cone、trail（条带 / 小粒子）、sprite（序列帧、竖条贴图转 90° 的克隆、横条子网格）、removeSprite（连带 killTrail）、update，
// 第 200 帧回大厅式收尾（removeSprite 全部 → update(1e6) → unloadTextures），之后继续放（克隆池换代），最后再收尾一次。
// 逐帧比较 root 下整棵树：每个对象的类型 / 位置 / 缩放 / 旋转 / renderOrder / 可见性、材质全部相关参数（颜色、透明度、旋转、混合、深度写入、色调映射、面）、
// 贴图（是哪张原图 / 是克隆、offset / repeat / center / rotation / matrix（先 updateMatrix，等同渲染器）/ matrixAutoUpdate / 采样参数 / version / source.version）、条带几何缓冲。
// 第 300 帧另有一次「活粒子还在时」的 unloadTextures，查旧代克隆不会混进新一代的池。
// 另查：新版活粒子 / 活弹道之间不共用克隆、活着的克隆不在池里；每个克隆贴图收尾后恰好 dispose 1 次（不漏、不重复），原图 dispose 次数新旧相同。
// Math.random：three 的 generateUUID（建 Texture 时吃 4 次）和特效本身用两条独立的确定性序列——新版少建 Texture 会少吃 UUID 的随机数，分开后特效的随机序列新旧一致（见 README 风险一节）。
// 运行：npx tsx tools/leak/vfxClonePool.test.ts
import assert from 'node:assert/strict';
const DIM: Record<string, [number, number]> = { 'teemo/teemo_base_w_leaf': [64, 512], 'yasuo/yasuo_e_dash_smoke': [1024, 64], 'darius/darius_base_q_outterring_blur': [32, 256] };
(globalThis as any).document = { createElementNS: () => { const L: Record<string, Function[]> = {}; const img: any = { width: 0, height: 0, addEventListener(t: string, f: Function) { (L[t] ??= []).push(f); }, removeEventListener(t: string, f: Function) { L[t] = (L[t] ?? []).filter(g => g !== f); },
  set src(v: string) { const k = String(v).replace(/^\/riot\/vfx\//, '').replace(/\.png$/, ''); [img.width, img.height] = DIM[k] ?? [128, 128]; setTimeout(() => { for (const f of [...(L.load ?? [])]) f.call(img, {}); }, 0); } }; return img; } };
// 两条随机序列，按当前在跑哪个版本切换状态
type St = { r: number; u: number; nr: number; nu: number }; const ST = { N: { r: 11, u: 77, nr: 0, nu: 0 } as St, O: { r: 11, u: 77, nr: 0, nu: 0 } as St }; let cur: St = ST.N;
Math.random = () => { const uuid = (new Error().stack ?? '').includes('generateUUID'); if (uuid) { cur.nu++; return (cur.u = (cur.u * 16807) % 2147483647) / 2147483647; } cur.nr++; return (cur.r = (cur.r * 16807) % 2147483647) / 2147483647; };
const THREE = await import('three');
// dispose 计数 + 每个版本建了哪些 Texture
const disp = new Map<any, number>(); const made = { N: [] as any[], O: [] as any[] }; let tag: 'N' | 'O' = 'N';
const od = THREE.Texture.prototype.dispose; THREE.Texture.prototype.dispose = function (this: any) { disp.set(this, (disp.get(this) ?? 0) + 1); return od.call(this); };
Object.defineProperty(THREE.Texture.prototype, 'mipmaps', { configurable: true, get() { return undefined; }, set(v) { made[tag].push(this); Object.defineProperty(this, 'mipmaps', { value: v, writable: true, configurable: true, enumerable: true }); } });
const { Vfx: VN } = await import('../../src/render/vfx');
const { Vfx: VO } = await import('./ref5223549/vfx');
const S = (tex: string, o: Record<string, unknown> = {}) => ({ tex, size: 120, color: '#ff8040', intensity: 1.5, life: 0.4, ...o }) as any;
const SPR = {
  rnd: S('annie/annie_base_fireshapes_00', { count: 3 }), fps: S('masteryi/masteryi_base_q_disappear'), life: S('amumu/amumu_base_q_wisps', { life: 0.3 }), gnd: S('zed/zed_w_groundshadow', { life: 0.5 }),
  plain: S('annie/annie_base_q_radgrad'), alpha: S('annie/radialring_01', { count: 2 }), rib: S('annie/annie_base_q_mis_trail'), ribF: S('ahri/ahri_base_q_trail_01'),
  tallF: S('teemo/teemo_base_w_leaf', { trail: 'annie/annie_base_fireshapes_00' }), wide: S('yasuo/yasuo_e_dash_smoke', { trail: 'annie/annie_base_q_mis_trail' }), tall: S('darius/darius_base_q_outterring_blur', { trail: 'amumu/amumu_base_q_wisps' }),
  projF: S('ezreal/ezreal_base_ba_whisps', { trail: 'ahri/ahri_base_q_trail_01' }), proj: S('annie/annie_base_q_radgrad', { under: 0.5, trail: 'masteryi/masteryi_base_q_disappear' }), white: { tex: 'annie/annie_base_shockwave', size: 90 } as any,
};
const paths = [...new Set(Object.values(SPR).flatMap((s: any) => [s.tex, s.trail].filter(Boolean)))];
function mk(V: any, t: 'N' | 'O') { tag = t; cur = ST[t]; const v = new V(new THREE.Scene()); v.hold = () => {}; v.preload(paths); return v; }
const vn = mk(VN, 'N'), vo = mk(VO, 'O'); await new Promise(r => setTimeout(r, 20));
const num = (a: any, b: any, w: string) => assert.ok(Object.is(a, b), w + ': ' + a + ' vs ' + b);
function texCls(v: any, t: any) { if (!t) return 'null'; for (const [k, b] of v.tex) if (b === t) return 'base:' + k; for (const [k, b] of v.tex) if (b && b.source === t.source) return 'clone:' + k; return '???'; }
function cmpTex(va: any, a: any, vb: any, b: any, w: string) {
  num(texCls(va, a), texCls(vb, b), w + ' 贴图'); if (!a) return; a.updateMatrix(); b.updateMatrix();
  for (const k of ['rotation', 'matrixAutoUpdate', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'flipY', 'colorSpace', 'version', 'generateMipmaps', 'premultiplyAlpha']) num(a[k], b[k], w + '.' + k);
  num(a.source.version, b.source.version, w + '.source.version');
  for (const k of ['offset', 'repeat', 'center']) { num(a[k].x, b[k].x, w + '.' + k + '.x'); num(a[k].y, b[k].y, w + '.' + k + '.y'); }
  for (let i = 0; i < 9; i++) num(a.matrix.elements[i], b.matrix.elements[i], w + '.matrix[' + i + ']');
}
let objs = 0;
function cmpObj(a: any, b: any, w: string) {
  num(a.type, b.type, w + ' type'); num(a.renderOrder, b.renderOrder, w + ' renderOrder'); num(a.visible, b.visible, w + ' visible'); num(a.frustumCulled, b.frustumCulled, w + ' culled');
  for (const k of ['position', 'scale']) for (const c of ['x', 'y', 'z']) num(a[k][c], b[k][c], w + '.' + k + '.' + c);
  for (const c of ['x', 'y', 'z']) num(a.rotation[c], b.rotation[c], w + '.rotation.' + c);
  const ma = a.material, mb = b.material; if (ma || mb) { num(ma?.type, mb?.type, w + ' mat');
    for (const k of ['opacity', 'rotation', 'blending', 'blendSrc', 'blendDst', 'transparent', 'depthWrite', 'depthTest', 'toneMapped', 'side', 'vertexColors']) num(ma[k], mb[k], w + ' mat.' + k);
    for (const c of ['r', 'g', 'b']) num(ma.color[c], mb.color[c], w + ' mat.color.' + c);
    cmpTex(VA, ma.map, VB, mb.map, w + ' map'); cmpTex(VA, ma.alphaMap, VB, mb.alphaMap, w + ' alphaMap'); }
  if (a.geometry && a.geometry !== b.geometry) { const ga = a.geometry, gb = b.geometry; num(ga.drawRange.count, gb.drawRange.count, w + ' drawRange');
    for (const k of Object.keys(ga.attributes)) { const x = ga.attributes[k].array, y = gb.attributes[k].array; num(x.length, y.length, w + ' ' + k + ' len'); for (let i = 0; i < x.length; i++) num(x[i], y[i], w + ' ' + k + '[' + i + ']'); } }
  num(a.children.length, b.children.length, w + ' children'); for (let i = 0; i < a.children.length; i++) cmpObj(a.children[i], b.children[i], w + '/' + i); objs++;
}
let VA: any = vn, VB: any = vo;
const sprA: any[] = [], sprB: any[] = []; const at = (i: number) => new THREE.Vector3(-100 * i, 30, 50 + 20 * i);
const both = (f: (v: any, t: 'N' | 'O', spr: any[]) => void) => { tag = 'N'; cur = ST.N; f(vn, 'N', sprA); tag = 'O'; cur = ST.O; f(vo, 'O', sprB); };
const flw = (i: number) => { const p = at(i); return () => p.set(p.x - 2, p.y, p.z + 1); };
const keys = Object.keys(SPR) as (keyof typeof SPR)[]; const projKeys: (keyof typeof SPR)[] = ['tallF', 'wide', 'tall', 'projF', 'proj', 'rnd', 'plain'];
let frames = 0; const oldGen = new Set<any>(); let unloads = 0;
function step(f: number) {
  both((v, _t, spr) => {
    if (f % 5 === 0) { const s = SPR[keys[f / 5 % keys.length]]; v.burst(s, at(f % 7), { ground: f % 3 === 0, scale: 1 + (f % 4) * 0.1, follow: f % 2 ? flw(f % 5) : undefined }); }
    if (f % 13 === 0) v.cone(SPR[keys[(f / 13 | 0) % keys.length]], at(3), f * 0.1, 0.8, 400);
    if (f % 11 === 0) { const sp = v.sprite(SPR[projKeys[(f / 11 | 0) % projKeys.length]]); if (sp) { sp.position.copy(at(f % 6)); spr.push({ sp, s: SPR[projKeys[(f / 11 | 0) % projKeys.length]], born: f }); } }
    for (const o of spr) { o.sp.position.x += 7; o.sp.position.z += (o.born % 3) - 1; if (o.s.trail && f % 2 === 0) v.trail(o.s.trail, o.sp.position, 60, o.s); }
    for (let i = spr.length - 1; i >= 0; i--) if (f - spr[i].born > 40) { v.removeSprite(spr[i].sp); spr.splice(i, 1); }
    v.update(1 / 30);
  });
  frames++;
  cmpObj(vn.root, vo.root, 'f' + f);
  // 新版池子不变量
  const live = new Set<any>(); const own = (t: any, w: string) => { if (!t) return; assert.ok(!live.has(t), w + ' 克隆贴图被两个活对象共用'); live.add(t); };
  for (const p of (vn as any).parts) own(p.own, 'f' + f + ' 粒子'); for (const o of sprA) for (const t of (vn as any).sprOwn.get(o.sp) ?? []) own(t, 'f' + f + ' 弹道');
  for (const l of (vn as any).clonePool.values()) for (const t of l) assert.ok(!live.has(t), 'f' + f + ' 活着的克隆在池里');
  for (const l of (vn as any).clonePool.values()) for (const t of l) assert.ok(!oldGen.has(t), 'f' + f + ' unloadTextures 之前建的克隆进了新一代的池');
  if (f === 300) { both(v => v.unloadTextures()); for (const x of made.N) oldGen.add(x); unloads++; } // 活粒子还在时直接 unloadTextures（这些克隆之后死亡归还时必须直接 dispose，不能进新一代的池）
}
function lobby() { both((v, _t, spr) => { for (const o of spr) v.removeSprite(o.sp); spr.length = 0; v.update(1e6); v.unloadTextures(); }); assert.equal(vn.root.children.length, vo.root.children.length); }
for (let f = 0; f < 200; f++) step(f);
lobby();
for (let f = 200; f < 400; f++) step(f);
assert.equal(unloads, 1);
lobby();
num(ST.N.nr, ST.O.nr, '特效随机数调用次数'); num(ST.N.r, ST.O.r, '特效随机序列末状态');
// dispose 账：每个克隆恰好 1 次；原图次数新旧相同
const bases = (v: any) => new Set([...v.tex.values()].filter(Boolean));
for (const t of ['N', 'O'] as const) { const v = t === 'N' ? vn : vo; const B = bases(v); const clones = made[t].filter(x => !B.has(x));
  const bad = clones.filter(x => disp.get(x) !== 1); assert.equal(bad.length, 0, t + '：' + bad.length + ' 个克隆 dispose 次数 ≠ 1（' + bad.slice(0, 3).map(x => disp.get(x) ?? 0).join(',') + '）'); }
const bd = (v: any) => [...v.tex.entries()].map(([k, x]: any) => k + ':' + (disp.get(x) ?? 0)).sort().join(' ');
assert.equal(bd(vn), bd(vo), '原图 dispose 次数');
const cN = made.N.length - bases(vn).size, cO = made.O.length - bases(vo).size;
console.log('PASS：' + frames + ' 帧、对拍 ' + objs + ' 个对象帧（树结构 / 变换 / 材质 / 贴图 / 条带缓冲）逐值相同；克隆贴图 新建 旧 ' + cO + ' → 新 ' + cN + '（复用 ' + (vn as any).cloneStats.reused + ' 次）；每个克隆收尾后恰好 dispose 1 次，原图 dispose 次数相同；特效随机数 ' + ST.N.nr + ' 次同序列（UUID 随机数 旧 ' + ST.O.nu + ' / 新 ' + ST.N.nu + '）');
process.exit(0);
