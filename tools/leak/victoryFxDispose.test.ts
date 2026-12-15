// r3 victoryfx：胜利牌匾 VictoryFx 销毁时的资源释放测试（node，不开浏览器）。
// 真 UiLayer / 真 Screen / 真 VictoryFx / 真 three；画布用 2d 上下文代理 mock（方法都返回自身、属性可写），FontFace 可控 resolve 时机。
// 计数：three 的 Material / Texture / BufferGeometry 的 dispose 事件；另建一个和 three WebGLShaderCache.materialCache 同构的「材质为强键的 Map」，
//   模拟渲染时把用到的材质登记进去；材质 dispose 时 three 发 dispose 事件，渲染器据此删掉该键（WebGLShaderCache.remove）。
// 运行：npx tsx tools/leak/victoryFxDispose.test.ts [victoryFx.ts 路径]   —— 可指向修前版本，用来出前后对比
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const file = path.resolve(process.argv[2] ?? 'src/ui/touch/victoryFx.ts');
// ---------- DOM mock ----------
const canvases: any[] = [];
const ctxProxy = (): any => new Proxy(function () {}, {
  get(t: any, k) { if (k === Symbol.toPrimitive) return () => ''; if (k in t) return t[k]; return (..._a: any[]) => ctxProxy(); },
  set(t: any, k, v) { t[k] = v; return true; },
});
const mkCanvas = () => { const c: any = { width: 0, height: 0, style: {}, getContext: () => ctxProxy(), toDataURL: () => 'data:,' }; canvases.push(c); return c; };
const fontResolvers: (() => void)[] = [];
(globalThis as any).FontFace = class { constructor(public f: string) {} load() { return new Promise(r => fontResolvers.push(() => r(this))); } };
(globalThis as any).document = { createElement: (t: string) => (t === 'canvas' ? mkCanvas() : { style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {} }), createElementNS: () => ({ style: {} }), body: { appendChild() {} }, fonts: { add() {} } };
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
(globalThis as any).location ??= { search: '' };

// ---------- dispose 事件计数 ----------
const disposed = { mat: [] as any[], tex: [] as any[], geo: [] as any[] };
const materialCache = new Map<any, number>(); // ≈ three WebGLShaderCache.materialCache（键 = 材质，强引用）
const seen = new WeakSet();
const allTexDisposed: any[] = [];
{ const od = THREE.Texture.prototype.dispose; THREE.Texture.prototype.dispose = function (this: any) { allTexDisposed.push(this); return od.call(this); }; }
function watch(o: any, kind: 'mat' | 'tex' | 'geo') { if (!o || seen.has(o)) return; seen.add(o); o.addEventListener('dispose', () => { disposed[kind].push(o); if (kind === 'mat') materialCache.delete(o); }); }
const cnt = (arr: any[], o: any) => arr.filter(x => x === o).length;

const UI = await import('../../src/ui/ui');
const V: any = await import(pathToFileURL(file).href);
const ui: any = new UI.UiLayer({ addEventListener() {}, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 852, height: 393 }) } as any);
ui.sync = () => {};
const fakeRenderer: any = { getPixelRatio: () => 2 };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };
const opts = (v7: boolean) => ({ win: true, cx: 426, cy: 163, unit: 100, plateW: 322, full: { x: 0, y: 0, w: 852, h: 393 }, z: 3, v7 });

let pass = 0, fail = 0;
const check = (name: string, fn: () => void) => { try { fn(); pass++; console.log('  PASS ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '：' + (e instanceof Error ? e.message : String(e))); } };

async function round(v7: boolean, lateFont: boolean) {
  const scr = new UI.Screen(ui, 'end');
  const nodesBefore = new Set<any>(ui.nodes);
  let fx: any;
  scr.build(() => { fx = new V.VictoryFx(ui, opts(v7)); });
  const mats: Record<string, any> = { fxMat: fx.fxMat, dustMat: fx.dustMat, sheenMat: fx.sheenMat, plateMat: fx.plateMat };
  if (v7 && fx.vm) mats.vm = fx.vm;
  const v3: any[] = [];
  for (const n of ui.nodes) if (!nodesBefore.has(n) && n.constructor?.name === 'Victory3DView') v3.push(n);
  for (const m of Object.values(mats)) { watch(m, 'mat'); materialCache.set(m, 1); }
  for (const n of v3) { watch(n.mat, 'mat'); materialCache.set(n.mat, 1); }
  watch(fx.dust.geometry, 'geo');
  const texBefore = allTexDisposed.length;
  if (!lateFont) { fontResolvers.splice(0).forEach(f => f()); await flush(); }
  const tex = fx.plateMat.map as any;
  if (tex) watch(tex, 'tex');
  const plaqueCanvases = canvases.filter(c => c.width === 1024 && c.height === 512).length;
  // 销毁：Screen.clear() → 节点 dispose；下一帧 ui.pre 里 onTick 发现节点脱离 → gone
  scr.clear();
  for (const f of [...ui.pre]) f(fakeRenderer);
  if (lateFont) { fontResolvers.splice(0).forEach(f => f()); await flush(); }
  return { fx, mats, v3, tex, plaqueCanvases, texDisposedLate: allTexDisposed.length - texBefore };
}

console.log('被测文件：' + file);
for (const [v7, late] of [[true, false], [false, false], [true, true]] as const) {
  const tag = (v7 ? 'v7 胜利页' : '2D（失败页 / v7=0）') + (late ? '，字体在销毁后才加载完' : '');
  console.log('— ' + tag);
  const r = await round(v7, late);
  for (const [k, m] of Object.entries(r.mats)) check(k + ' 收到 dispose', () => assert.equal(cnt(disposed.mat, m), 1, 'dispose 次数 ' + cnt(disposed.mat, m)));
  if (v7) check('v7 暗角 vm 存成实例字段且收到 dispose', () => { assert.ok(r.fx.vm, '没有实例字段 vm'); assert.equal(cnt(disposed.mat, r.fx.vm), 1, 'dispose 次数 ' + cnt(disposed.mat, r.fx.vm)); });
  if (!late) {
    check('牌匾画布纹理存在', () => assert.ok(r.tex, '字体 resolve 后应有 plateMat.map'));
    check('牌匾画布纹理 dispose 恰好 1 次（plateMat.map 与 sheenMat.uniforms.map 同一张，不重复出错）', () => assert.equal(cnt(disposed.tex, r.tex), 1, 'dispose 次数 ' + cnt(disposed.tex, r.tex)));
    check('销毁后 plateMat.map / sheenMat.uniforms.map 已置空', () => { assert.equal(r.fx.plateMat.map, null); assert.equal(r.fx.sheenMat.uniforms.map.value, null); });
  } else {
    check('字体晚到：销毁后不再挂纹理', () => assert.equal(r.fx.plateMat.map, null, '销毁后又挂上了纹理'));
    check('字体晚到：销毁后才建的纹理也被 dispose', () => assert.ok(r.texDisposedLate >= 1, '晚到纹理没 dispose'));
  }
  check('dust.geometry 收到 dispose', () => assert.equal(cnt(disposed.geo, r.fx.dust.geometry), 1));
  check('模拟 materialCache 里本轮材质已全部移除', () => { const left = [...Object.values(r.mats), ...r.v3.map((n: any) => n.mat)].filter(m => materialCache.has(m)); assert.equal(left.length, 0, '还剩 ' + left.length + ' 个'); });
  const own = [...Object.values(r.mats)];
  console.log('  [近似 renderer.info] 本轮建：材质 ' + (own.length + r.v3.length) + '（VictoryFx ' + own.length + ' + Victory3DView ' + r.v3.length + '），牌匾画布 ' + r.plaqueCanvases + ' 张（drawPlaque 每次另建 1 张临时 1024×512 画布，用完不留）');
  console.log('  [近似 renderer.info] 销毁后 dispose 次数：材质 ' + own.filter(m => cnt(disposed.mat, m) > 0).length + '/' + own.length + '，Victory3DView 材质 ' + r.v3.filter((n: any) => cnt(disposed.mat, n.mat) > 0).length + '/' + r.v3.length + '，牌匾纹理 dispose 事件 ' + r.texDisposedLate + '，dust 几何 ' + cnt(disposed.geo, r.fx.dust.geometry) + '；模拟 materialCache 累计残留 ' + materialCache.size);
}
console.log('\n结果：PASS ' + pass + '，FAIL ' + fail);
process.exit(fail ? 1 : 0);
