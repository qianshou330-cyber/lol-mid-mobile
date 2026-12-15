// T-32 峡谷手机大厅流程（ui_flow_clone）自测公共部分：机型 / 打开页面 / 推进 / 触摸 / 布局检查。
// 机型 = iPhone 16 横屏 852×393（DPR 3，Chrome 模拟 iPhone 15 的 UA），安全区 左右 59 / 下 21（推断，同 rift_b3_mobile.ts 的 i16l；真机未核实）。
// 只连 127.0.0.1（m3_lib.open 拦截其它主机）；SwiftShader 软件渲染；Math.random 固定种子（m3_lib.open 的 initScript）。
import { DEVS, open, sleep, SCAN_JS } from './m3_lib';
export { sleep, SCAN_JS };
DEVS.i16l = { key: 'i16l', name: 'iPhone16_landscape', base: 'iPhone 15', vp: [852, 393], screen: [393, 852], ins: { top: 0, right: 59, bottom: 21, left: 59 }, note: 'iPhone 16 横屏 852×393 DPR3（安全区 59/59/21 推断）' };
/** 游客名字固定（guestName 用 Math.random，页面加载时序不同会抽到不同名字 → 像素对比误报） */
export const GUEST_INIT = "try { localStorage.setItem('aram3d.guestName', '霜原魄罗123'); } catch {}";
export const SAFE = { l: 59, r: 59, b: 21, t: 0, w: 852, h: 393 };

export async function session(devKey: string, url: string) {
  const e = await open(devKey); const p = e.p;
  await e.ctx.addInitScript(GUEST_INIT);
  await p.goto(url, { timeout: 600000 });
  await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
  const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
  const step = async (n = 1) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
  const touch = async (type: 'touchStart' | 'touchEnd', x = 0, y = 0) => { await e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any); };
  const tap = async (x: number, y: number) => { await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); await step(2); };
  /** expr 在页面里求值，得到界面坐标 {x,y}（按钮中心），换成屏幕坐标 */
  const uiPt = async (expr: string) => (await G(`(() => { const F = G.flow; const b = ${expr}; return b ? G.ui.uiToClient(b.x, b.y) : null; })()`)) as [number, number] | null;
  const btnCenter = (b: string) => `(() => { const B = ${b}; return B && B.obj.visible ? { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 } : null; })()`;
  const tapBtn = async (b: string) => { const pt = await uiPt(btnCenter(b)); if (pt) await tap(...pt); return pt; };
  const tapText = async (t: string) => { const pt = await uiPt(`F.button(${JSON.stringify(t)})`); if (pt) await tap(...pt); return pt; };
  const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); } await step(2); };
  return { e, p, G, step, tap, uiPt, tapBtn, tapText, settle };
}

/**
 * 布局检查（页面里跑，投影到屏幕 CSS 像素）：
 *  - hit：可见按钮命中区 宽、高 ≥ 44
 *  - overlap：同一层（opts.z 相同）的两个可见按钮命中区相交面积 > 0（弹窗遮罩键 _blocker 除外；不同层的叠放 = 弹窗盖在页面上，只记录不算失败）
 *  - safe：可见按钮 / 文字落在安全区外（背景铺满整块画布不算）
 *  - text：可见文字字号 ≥ 12（复用 m3_lib.SCAN_JS 的算法）
 */
export const CHECK_JS = `(() => {
  const g = window.__game, ui = g.ui, f = ui.frame || { s: 1 }; const s = f.s; const S = ${JSON.stringify(SAFE)};
  const onScreen = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === ui.root) return true; } return false; };
  const bs = ui.buttons.filter(b => b.visible && onScreen(b.obj) && !b._blocker).map(b => { const [x, y] = ui.uiToClient(b.rect.x, b.rect.y); const lab = (b.label && b.label.text.text) || (b.opts && b.opts.skin && String(b.opts.skin.normal).split('/').pop()) || b._name || '?'; return { lab: String(lab).slice(0, 24), x: +x.toFixed(1), y: +y.toFixed(1), w: +(b.rect.w * s).toFixed(1), h: +(b.rect.h * s).toFixed(1), z: b.opts.z ?? 10 }; });
  const hit = bs.filter(b => b.w < 44 - 0.01 || b.h < 44 - 0.01);
  const overlap = [], layered = [];
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i], b = bs[j]; const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (ix > 0.5 && iy > 0.5) (a.z === b.z ? overlap : layered).push([a.lab, b.lab, +ix.toFixed(1), +iy.toFixed(1)]); }
  const safe = bs.filter(b => b.x < S.l - 1 || b.y < S.t - 1 || b.x + b.w > S.w - S.r + 1 || b.y + b.h > S.h - S.b + 1);
  return { buttons: bs.length, hit, overlap, layered: layered.length, safe, list: bs };
})()`;
export async function checkLayout(p: any) {
  const c = await p.evaluate(CHECK_JS) as any; const sc = await p.evaluate(SCAN_JS) as any;
  const smallText = sc.bad.filter((b: any) => b.kind === 'canvas-text'); const outText = sc.outside.filter((o: any) => o.kind === 'canvas-text');
  return { pass: c.hit.length === 0 && c.overlap.length === 0 && c.safe.length === 0 && smallText.length === 0 && outText.length === 0, hit: c.hit, overlap: c.overlap, safeBtn: c.safe, smallText, outText, buttons: c.buttons, layered: c.layered, list: c.list };
}
