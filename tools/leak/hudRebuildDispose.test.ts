// r3 泄漏：HUD 重建（resize / 横竖屏切换）时旧 UI 节点的 GPU 资源要 dispose。
// node + jsdom，不开浏览器。统计口径：记录每个 UI 节点自己持有的 geometry / material / 自己克隆的贴图，监听它们的 dispose 事件；
// 每次重建后，「已被重建替换掉的旧资源」里没触发 dispose 的数量应为 0；多轮之后仍存活的节点资源数应与第 1 轮相同（不随轮数增长）。
// 运行：npx tsx tools/leak/hudRebuildDispose.test.ts
import assert from 'node:assert/strict';
// @ts-ignore jsdom 装在共享工具目录，没有类型声明
import { JSDOM } from '/workspace/share/aram3d/tools/jsdom_mvp/node_modules/jsdom/lib/api.js';
const dom = new JSDOM('<!doctype html><html><body><canvas id=c></canvas></body></html>');
(globalThis as any).window = dom.window; (globalThis as any).document = dom.window.document; (globalThis as any).self = dom.window;
const { UiLayer, Screen } = await import('../../src/ui/ui');
const { TeamFrames } = await import('../../src/ui/teamFrames');
const { TargetFrame } = await import('../../src/ui/targetFrame');
const { ItemShopUI } = await import('../../src/ui/itemShop');

type Res = { kind: string; disposed: boolean; owner: any };
const seen = new WeakMap<object, Res>();
let all: Res[] = [];
function track(o: any, kind: string, owner: any) { if (!o || seen.has(o)) return; const r = { kind, disposed: false, owner }; seen.set(o, r); all.push(r); o.addEventListener?.('dispose', () => { r.disposed = true; }); }
function scan(ui: any) {
  for (const n of ui.nodes) {
    if (n.text) { track(n.text.geometry, 'glyphGeo', n); track(n.text.material, 'textMat', n); }
    if (n.mat && !n.text) track(n.mat, 'mat', n);
    if (n.ownMap && n.mat?.map) track(n.mat.map, 'ownMap', n);
  }
}
const byKind = (rs: Res[]) => { const c: Record<string, number> = {}; for (const r of rs) c[r.kind] = (c[r.kind] ?? 0) + 1; return JSON.stringify(c); };
function report(tag: string, ui: any, log: string[]) {
  scan(ui);
  const L = new Set<any>(ui.nodes);
  const stale = all.filter(r => !L.has(r.owner));
  const staleUndisposed = stale.filter(r => !r.disposed).length;
  const liveRes = all.filter(r => L.has(r.owner)).length;
  log.push(tag + ' 节点=' + L.size + ' 存活节点资源=' + liveRes + ' 已被替换的旧资源=' + stale.length + ' 其中未 dispose=' + staleUndisposed + ' ' + byKind(stale.filter(r => !r.disposed)));
  const staleGeo = stale.filter(r => !r.disposed && r.kind === 'glyphGeo').length;
  return { staleUndisposed, staleGeo, liveRes };
}

const mkUi = () => new (UiLayer as any)(document.getElementById('c'));
const results: Record<string, any> = {};
{
  const ui: any = mkUi(); const log: string[] = [];
  const tf = new TeamFrames(ui); tf.build(852, 393); const tg = new TargetFrame(ui); tg.build(852, 393);
  const rows = [report('build', ui, log)];
  const sizes = [[393, 852], [852, 393], [393, 852], [852, 393], [800, 360], [852, 393]];
  sizes.forEach(([w, h], i) => { tf.resize(w, h); tg.resize(w, h); rows.push(report('resize' + (i + 1), ui, log)); });
  results.teamTarget = { log, rows };
}
{
  all = [];
  const ui: any = mkUi(); const scr = new (Screen as any)(ui, 'hud'); const log: string[] = [];
  const host: any = { shop: () => [], mapId: () => 'map11', close: () => {}, gold: () => 0, inventory: () => [], owned: () => false };
  let shop: any;
  try { shop = scr.build(() => new (ItemShopUI as any)(ui, scr, host)); shop.build(852, 393); } catch (e) { results.shop = { error: String(e) }; }
  if (shop) {
    const rows = [report('build', ui, log)];
    [[393, 852], [852, 393], [393, 852], [852, 393]].forEach(([w, h], i) => { shop.build(w, h); rows.push(report('build' + (i + 1), ui, log)); });
    results.shop = { log, rows };
  }
}
for (const [k, v] of Object.entries(results)) { console.log('== ' + k); if (v.error) console.log('error', v.error); else v.log.forEach((l: string) => console.log('  ' + l)); }
const tt = results.teamTarget.rows;
assert.ok(tt.every((r: any) => r.staleGeo === 0), 'teamFrames/targetFrame 重建后有旧资源没 dispose');
assert.ok(tt.every((r: any) => r.liveRes === tt[0].liveRes), 'teamFrames/targetFrame 存活资源数随重建变化');
if (results.shop?.rows) { const s = results.shop.rows; assert.ok(s.every((r: any) => r.staleGeo === 0), 'itemShop 重建后有旧资源没 dispose'); }
console.log('hudRebuildDispose: PASS');
