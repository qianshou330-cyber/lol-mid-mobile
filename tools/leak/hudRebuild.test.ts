// r3 alloc_p3 项 5：HUD resize 重建释放的离线测试（测试 06:35 口径的离线替身）。
// 真 UiLayer + 真 TargetFrame / TeamFrames / ItemShopUI（真版面 json），贴图加载换成同步假图（带宽高），troika 不排版（ui.sync 空）。
// 按 gameApp.resize 的分发（target.resize / team.resize / itemShop.resize，旧代码没有 itemShop.resize 时用 build）连做 5 次横竖屏循环，
// 中间穿插商店开 / 关；每次“渲染”前调 ui.iconTex.flush()（旧代码没有，跳过）。
// 计数：挂在 three 原型上的 setter 统计存活（已建且没 dispose）的 Texture / BufferGeometry / Material，每个 dispose 事件出列。
// 断言：循环后存活数回到循环前（新代码）；同时把每阶段场景快照（网格可见性 / 位置 / 缩放 / 贴图来源 + repeat / offset，文字）写到 argv[2]，
// 另断言宽高没变的 resize 不重建（targetFrame / teamFrames 子节点同一批对象）。叠在 817de86（程序的摘节点 + dispose）上运行。供与改前版本（同一测试在 base 工作树跑）逐项对比画面是否相同。
// 运行：npx tsx tools/leak/hudRebuild.test.ts [快照输出.json] [--no-assert]
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as THREE from 'three';

const live = { tex: new Set<any>(), geo: new Set<any>(), mat: new Set<any>() };
function hook(proto: any, prop: string, set: Set<any>) {
  Object.defineProperty(proto, prop, { configurable: true, get() { return undefined; }, set(v: unknown) {
    Object.defineProperty(this, prop, { value: v, writable: true, configurable: true, enumerable: true });
    set.add(this); this.addEventListener('dispose', () => set.delete(this));
  } });
}
import { createRequire } from 'node:module';
// troika-three-text 走 CJS 的 three（three.cjs，和 ESM 的 three 是两套类），两套原型都挂上（GlyphsGeometry 在 CJS 那套里）
const T3: any[] = [THREE]; try { const c = createRequire(import.meta.url)('three'); if (c.Texture !== THREE.Texture) T3.push(c); } catch {}
for (const T of T3) { hook(T.Texture.prototype, 'mipmaps', live.tex); hook(T.BufferGeometry.prototype, 'drawRange', live.geo); hook(T.Material.prototype, 'blending', live.mat); }
const el = () => ({ style: {} as any, setAttribute() {}, addEventListener() {}, removeEventListener() {}, blur() {}, focus() {}, remove() {}, getContext: () => null });
(globalThis as any).document = { createElement: el, createElementNS: el, body: { appendChild() {} } };
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };

const UI = await import('../../src/ui/ui');
const { TargetFrame } = await import('../../src/ui/targetFrame');
const { TeamFrames } = await import('../../src/ui/teamFrames');
const { ItemShopUI } = await import('../../src/ui/itemShop');

const canvas = { addEventListener() {}, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) } as any;
const ui: any = new UI.UiLayer(canvas);
const texByUrl = new Map<string, THREE.Texture>(); const urlBySrc = new Map<any, string>();
ui.tex = (url: string, cb: (t: THREE.Texture) => void) => {
  let t = texByUrl.get(url);
  if (!t) { const big = /atlas|hud|shop|itemshop/i.test(url); t = new THREE.Texture({ width: big ? 2048 : 64, height: big ? 2048 : 64 } as any); t.source.version = 1; texByUrl.set(url, t); urlBySrc.set(t.source, url); }
  cb(t);
};
ui.sync = () => {};
const base = { tex: 0, geo: 0, mat: 0 };
const frame = () => ui.iconTex?.flush?.();
const counts = () => ({ tex: live.tex.size, geo: live.geo.size, mat: live.mat.size });

const scr = new UI.Screen(ui, 'hud');
const items = Array.from({ length: 48 }, (_, i) => ({ id: String(1000 + i), name: '测试装备' + i, price: 300 + 25 * i, icon: '/test/item/' + i + '.png', stats: { hp: i, mp: 0, ad: i % 7, ap: 0, armor: 0, mr: 0, as: 0, ms: 0, msPct: 0, hpRegen: 0, lifesteal: 0, crit: 0 }, tags: [['Damage', 'SpellDamage', 'Health', 'Armor'][i % 4]], depth: 1 + (i % 3) }));
const host: any = { shop: () => items, mapId: () => 'map12', ownedIds: () => ['1003', '1010'], gold: () => 1500, canShop: () => true, tryBuy: () => 'ok', close() {} };
let target: any, team: any, shop: any;
scr.build(() => { target = new TargetFrame(ui); team = new TeamFrames(ui); shop = new ItemShopUI(ui, scr, host); });
const resize = (w: number, h: number) => { ui.resize(w, h); target.resize(w, h); team.resize(w, h); if (shop.resize) shop.resize(w, h); else shop.build(w, h); };

const snaps: any[] = [];
function snap(tag: string) {
  const out: any[] = [];
  ui.scene.updateMatrixWorld(true);
  ui.scene.traverse((o: any) => {
    if (!o.isMesh) return; let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
    const r = (v: number) => Math.round(v * 1e6) / 1e6;
    const m = o.material; const map = m?.map; const wp = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    out.push([vis, o.renderOrder, r(wp.x), r(wp.y), r(o.scale.x), r(o.scale.y), m?.type, m?.opacity, map ? urlBySrc.get(map.source) ?? '?' : null, map ? [r(map.repeat.x), r(map.repeat.y), r(map.offset.x), r(map.offset.y)] : null, o.text ?? null, m?.uniforms?.uFill?.value ?? null]);
  });
  snaps.push({ tag, n: out.length, vis: out.filter(x => x[0]).length, out });
}

const L = [1280, 720], P = [720, 1280];
target.build(L[0], L[1]); team.build(L[0], L[1]); shop.build(L[0], L[1]); ui.resize(L[0], L[1]);
shop.setOpen(true); shop.setOpen(false); frame();
Object.assign(base, counts()); snap('start-closed');
console.log('three 实例', T3.length, ' 循环前存活', JSON.stringify(base));
const per: any[] = [];
for (let c = 0; c < 5; c++) {
  resize(P[0], P[1]); frame(); snap('c' + c + '-P');
  if (!process.argv.includes('--no-assert')) { const kids = (o: any) => o.root.children.slice(); const t0 = kids(target), m0 = kids(team); resize(P[0], P[1]); frame();
    assert.ok(kids(target).every((k: any, i: number) => k === t0[i]) && kids(team).every((k: any, i: number) => k === m0[i]), '宽高没变的 resize 不应重建 targetFrame / teamFrames'); }
  if (c % 2 === 0) { shop.setOpen(true); frame(); snap('c' + c + '-P-open'); }
  resize(L[0], L[1]); frame(); snap('c' + c + '-L');
  resize(L[0], L[1]); frame(); // 宽高不变的重复 resize
  if (c % 2 === 0) { shop.setOpen(false); frame(); } else { shop.setOpen(true); frame(); snap('c' + c + '-L-open'); shop.setOpen(false); frame(); }
  per.push(counts());
}
console.log('每轮后存活', per.map(x => JSON.stringify(x)).join(' '));
const end = counts();
console.log('循环后存活', JSON.stringify(end), ' ui.nodes', ui.nodes.size, ' buttons', ui.buttons.length, ui.iconTex ? ' iconTex ' + JSON.stringify(ui.iconTex.stats) + ' 表内 ' + ui.iconTex.size : '');
if (process.argv[2] && !process.argv[2].startsWith('--')) fs.writeFileSync(process.argv[2], JSON.stringify(snaps));
if (!process.argv.includes('--no-assert')) {
  assert.deepEqual(end, base, '5 次横竖屏循环后 Texture / Geometry / Material 存活数要回到原值');
  for (const s of snaps) assert.ok(s.n > 0, s.tag + ' 场景为空');
  console.log('PASS：5 次横竖屏循环（含商店开关、宽高不变的重复 resize），存活 Texture / Geometry / Material 回到循环前 ' + JSON.stringify(base) + '；快照 ' + snaps.length + ' 个（网格数 / 可见数：' + snaps.map(s => s.tag + ' ' + s.n + '/' + s.vis).join('，') + '）');
}

// ---- B：共享克隆的随机操作（新代码才有 ui.iconTex）：多个图标同一图集，随机改裁切（MeterFill 方式：改 opts.crop 再 layout）/ 改 rect / 换图 / 换 fit / destroy / 渲染一帧，
// 每步检查每个存活图标的 map.repeat / offset 等于改前 applyFit 公式独立算的值、map 没被 dispose，最后全部 remove + dispose + flush 后克隆全部释放
if (ui.iconTex && !process.argv.includes('--no-assert')) {
  let seed = 20261215; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const disposed = new Set<any>();
  const urls = ['/test/atlas_a.png', '/test/atlas_b.png', '/test/item/3.png'];
  for (const u of urls) ui.tex(u, (t: any) => t.addEventListener('dispose', () => disposed.add(t)));
  const T0 = live.tex.size; // 源图（假图）建好之后再记
  const crops: [number, number, number, number][] = [[0, 0, 0.5, 0.5], [0.25, 0.25, 0.75, 0.5], [0.1, 0.2, 0.3, 0.9]];
  const fits = [undefined, 'cover', 'contain'] as const;
  const scr2 = new UI.Screen(ui, 'b'); const icons: any[] = []; let steps = 0, checks = 0;
  const mk = () => scr2.build(() => { const f = fits[Math.floor(R() * 3)]; const c = R() < 0.8 ? crops[Math.floor(R() * 3)] : undefined;
    const ic = new UI.Icon(ui, { x: 0, y: 0, w: 10 + Math.floor(R() * 3) * 10, h: 20 }, urls[Math.floor(R() * 3)], 2, { fit: f, crop: c }); icons.push(ic); });
  const expect = (ic: any) => { const t = ic.mat.map; const fit = ic.opts.fit ?? 'stretch'; const cr = ic.opts.crop; if (fit === 'stretch' && !cr) return null;
    const iw = t.image.width, ih = t.image.height; const [x0, y0, x1, y1] = cr ?? [0, 0, 1, 1]; const cw = x1 - x0, ch = y1 - y0;
    const ra = fit === 'cover' ? (ic.rect.w / ic.rect.h) / ((iw * cw) / (ih * ch)) : 1;
    return ra > 1 ? [cw, ch / ra, x0, 1 - y1 + (ch - ch / ra) / 2] : [cw * ra, ch, x0 + (cw - cw * ra) / 2, 1 - y1]; };
  for (let i = 0; i < 12; i++) mk();
  for (; steps < 3000; steps++) {
    const k = R(); const ic = icons[Math.floor(R() * icons.length)];
    if (k < 0.35 && ic && ic.opts.crop) { /* 只改本来就带裁切的（MeterFill 都是）；stretch 无裁切的图标直接用源图，中途加裁切会改到源图，改前改后都一样，不是用法 */ const f = R(); ic.opts.crop = [0.1, 0.2, 0.1 + 0.4 * (f < 0.3 ? 1 : Math.round(f * 4) / 4), 0.6]; ic.layout(ic.rect); }
    else if (k < 0.5 && ic) ic.layout({ x: 0, y: 0, w: 10 + Math.floor(R() * 3) * 10, h: 20 });
    else if (k < 0.6 && ic) ic.setUrl(urls[Math.floor(R() * 3)]);
    else if (k < 0.7 && ic) { icons.splice(icons.indexOf(ic), 1); ic.remove(); ic.dispose(); }
    else if (k < 0.8) mk();
    else frame();
    for (const x of icons) { const e = expect(x); const t = x.mat.map; assert.ok(!disposed.has(t), 'step ' + steps + ' 在用的贴图被 dispose 了');
      if (e) { assert.deepEqual([t.repeat.x, t.repeat.y, t.offset.x, t.offset.y], e, 'step ' + steps + ' repeat/offset'); checks++; }
      else assert.ok(urls.some(u => texByUrl.get(u) === t), 'stretch 无裁切应直接用源图'); }
    // 同一张克隆被多个图标共用时，它们算出的参数必须相同
    const by = new Map<any, string>(); for (const x of icons) { const e = expect(x); if (!e) continue; const kk = e.join(','); const p0 = by.get(x.mat.map); if (p0 !== undefined) assert.equal(p0, kk, 'step ' + steps + ' 共用克隆但参数不同'); by.set(x.mat.map, kk); }
  }
  for (const x of icons) { x.remove(); x.dispose(); } icons.length = 0; frame();
  assert.equal(live.tex.size, T0, 'B 全部 remove + dispose + flush 后克隆应全部释放');
  console.log('PASS B：3000 步随机改裁切 / 改尺寸 / 换图 / dispose / 渲染，' + checks + ' 次 repeat/offset 与改前公式逐值相同、在用贴图从未被 dispose、共用克隆参数一致；结束后存活贴图回到 ' + T0 + '；iconTex ' + JSON.stringify(ui.iconTex.stats));
}
process.exit(0);
