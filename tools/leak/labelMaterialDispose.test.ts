// r3 泄漏（ui.ts Label.dispose 补材质释放）的 node 测试：真 UiLayer + 真 Label（troika-three-text，不排版：ui.sync 空）。
// 计数：在 three 的 Material.prototype 上挂 blending 的 setter（构造函数里第一次赋值时计一次），dispose 事件出列；troika 走 CJS 的 three，ESM / CJS 两套原型都挂。
// 检查：1) 每个 Label 的基础材质 / 派生材质 / 描边材质都是自己的（两两不同对象）；2) 建 N 个 Label（一半开描边）再全部 dispose 后，存活材质数回到建之前（归零），
// 派生材质和描边材质都收到 dispose 事件；3) 几何同样归零。运行：npx tsx tools/leak/labelMaterialDispose.test.ts
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const live = { mat: new Set<any>(), geo: new Set<any>() };
function hook(proto: any, prop: string, set: Set<any>) {
  Object.defineProperty(proto, prop, { configurable: true, get() { return undefined; }, set(v: unknown) {
    Object.defineProperty(this, prop, { value: v, writable: true, configurable: true, enumerable: true });
    set.add(this); this.addEventListener('dispose', () => set.delete(this));
  } });
}
const T3: any[] = [THREE]; try { const c = createRequire(import.meta.url)('three'); if (c.Material !== THREE.Material) T3.push(c); } catch {}
for (const T of T3) { hook(T.Material.prototype, 'blending', live.mat); hook(T.BufferGeometry.prototype, 'drawRange', live.geo); }
const el = () => ({ style: {} as any, setAttribute() {}, addEventListener() {}, removeEventListener() {}, getContext: () => null });
(globalThis as any).document = { createElement: el, createElementNS: el, body: { appendChild() {} } };
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
const UI = await import('../../src/ui/ui');
const ui: any = new UI.UiLayer({ addEventListener() {}, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } as any);
ui.sync = () => {};
// 先建一个预热再丢掉：troika 第一次建字形几何时会建一个模块级共用的 PlaneGeometry（只建一次，不属于任何 Label）
{ const w = new UI.Label(ui, 0, 0, 'w'); void w.text.material; w.dispose(); }
const m0 = live.mat.size, g0 = live.geo.size;
const N = 40; const labs: any[] = [];
for (let i = 0; i < N; i++) labs.push(new UI.Label(ui, i, i, '测试' + i, i % 2 ? { outlineWidth: 1, outlineColor: 0 } : { size: 12 }));
// Label 构造时读过一次 text.material（设 depthTest），再读一次把描边材质也建出来（渲染时 three 也会读）
const derived: any[] = [], outline: any[] = [], base: any[] = [];
for (const l of labs) { const m = l.text.material; const arr = Array.isArray(m) ? m : [m]; derived.push(arr[arr.length - 1]); if (arr.length > 1) outline.push(arr[0]); base.push(l.text._defaultMaterial); }
const uniq = (a: any[]) => new Set(a).size;
assert.equal(uniq(base), N, '每个 Label 的基础材质应各自独立'); assert.equal(uniq(derived), N, '每个 Label 的派生材质应各自独立'); assert.equal(uniq(outline), N / 2, '描边材质应各自独立');
for (const b of base) assert.ok(b && !labs.some(l => l.text._baseMaterial), '本测试里 Label 不应被外部赋过材质');
const grown = live.mat.size - m0; const geoGrown = live.geo.size - g0;
assert.ok(grown >= N, '每个 Label 至少建 1 个材质（基础材质 clone；派生 / 描边材质是 Object.create 出来的，不走构造函数，计数里看不到，改用 dispose 事件检查），实测 ' + grown);
const got = new Set<any>(); for (const m of [...derived, ...outline]) m.addEventListener('dispose', () => got.add(m));
for (const l of labs) l.dispose();
assert.equal(live.mat.size, m0, 'dispose 后存活材质应回到建之前：多 ' + (live.mat.size - m0));
assert.equal(live.geo.size, g0, 'dispose 后存活几何应回到建之前');
assert.equal(got.size, derived.length + outline.length, '派生 / 描边材质都应收到 dispose');
console.log('PASS：' + N + ' 个 Label（' + N / 2 + ' 个带描边）共建材质 ' + grown + ' 个、几何 ' + geoGrown + ' 个，基础 / 派生 / 描边材质两两独立；全部 dispose 后存活材质 ' + live.mat.size + '（建之前 ' + m0 + '）、几何 ' + live.geo.size + '（建之前 ' + g0 + '），派生与描边 ' + got.size + ' 个都收到 dispose');
process.exit(0);
