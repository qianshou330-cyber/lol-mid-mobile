// T-24 gap/lobby 截图公共部分：iPhone 16 横屏 852×393、DPR 3.282 → 截图 2796×1290（和 orig_user10 真机图同尺寸，可直接叠图）。
// 安全区 左右 59 / 下 21（推断，同 rift_flow_lib）；只连 127.0.0.1；SwiftShader；Math.random 固定种子；游客名固定。
import { chromium, devices, type BrowserContext } from 'playwright-core';
import { GUEST_INIT } from '../shots/rift_flow_lib';
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const DPR = 2796 / 852; // 3.2817…（× 393 = 1289.7 → Chrome 截 1290）
export async function lobbySession(url: string) {
  const d = devices['iPhone 15'] as any; const { defaultBrowserType: _d, viewport: _v, screen: _s, deviceScaleFactor: _f, ...dd } = d;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx: BrowserContext = await b.newContext({ ...dd, deviceScaleFactor: DPR, viewport: { width: 852, height: 393 }, screen: { width: 393, height: 852 }, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  await ctx.addInitScript(GUEST_INIT);
  const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 852, height: 393, deviceScaleFactor: DPR, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: 0, right: 59, bottom: 21, left: 59 } } as any); } catch { /* 旧版 Chrome 没有 */ }
  if (!/[?&]frontpr=/.test(url)) url += '&frontpr=3'; // 对比截图 / compare / 录屏固定像素比 3（关掉帧率自适应）；fps.ts / test_adapt.ts 显式传 frontpr=auto
  await p.goto(url, { timeout: 600000 });
  await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
  const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
  const step = async (n = 1) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
  const touch = async (type: 'touchStart' | 'touchEnd', x = 0, y = 0) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any); };
  const tap = async (x: number, y: number) => { await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); await step(2); };
  const uiPt = async (expr: string) => (await G(`(() => { const F = G.flow; const b = ${expr}; return b ? G.ui.uiToClient(b.x, b.y) : null; })()`)) as [number, number] | null;
  const btnCenter = (b: string) => `(() => { const B = ${b}; return B && B.obj.visible ? { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 } : null; })()`;
  const tapBtn = async (b: string) => { const pt = await uiPt(btnCenter(b)); if (pt) await tap(...pt); return pt; };
  const tapText = async (t: string) => { const pt = await uiPt(`F.button(${JSON.stringify(t)})`); if (pt) await tap(...pt); return pt; };
  const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } await step(2); };
  /** 页面里每个命名元素（H.el.*）的屏幕 CSS 像素外框（852 坐标），给偏差表用 */
  const rects = async (path: string) => G(`(() => { const el = ${path}; const ui = G.ui; const out = {};
    const box = (n) => { if (!n || !n.obj || !n.obj.visible) return null; if (n.rect) { const [x, y] = ui.uiToClient(n.rect.x, n.rect.y); const [x1, y1] = ui.uiToClient(n.rect.x + n.rect.w, n.rect.y + n.rect.h); return [x, y, x1, y1]; }
      if (n.text) { const b = n.text.textRenderInfo?.visibleBounds || n.text.textRenderInfo?.blockBounds; if (!b) return null; const px = n.text.position.x, py = -n.text.position.y; const [x, y] = ui.uiToClient(px + b[0], py - b[3]); const [x1, y1] = ui.uiToClient(px + b[2], py - b[1]); return [x, y, x1, y1]; } return null; };
    for (const [k, v] of Object.entries(el)) { if (Array.isArray(v)) v.forEach((n, i) => { if (n && n.ic) { out[k + i + '.ic'] = box(n.ic); out[k + i + '.lb'] = box(n.lb); } else out[k + i] = box(n); }); else out[k] = box(v); }
    return out; })()`);
  return { b, ctx, p, cdp, errors, blocked, G, step, tap, uiPt, tapBtn, tapText, settle, rects };
}
