// gap vfx_aim 截图 / 录屏公共部分：桌面 1280×720（DPR 1）或手机 852×393；SwiftShader；只连 127.0.0.1；Math.random 固定种子（同 m3_lib）。
// 只改相机 / 单位坐标 / 技能等级（调试入口，录屏摆拍用）；施法走真实输入（键盘 Q/E/R + 鼠标 / 触摸拖动 → SpellTargeting → order('cast')）。
import { chromium, devices } from 'playwright-core';
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export async function openGame(url: string, opt: { mobile?: boolean; w?: number; h?: number; dpr?: number } = {}) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const w = opt.w ?? (opt.mobile ? 852 : 1280), h = opt.h ?? (opt.mobile ? 393 : 720);
  const base = opt.mobile ? (devices['iPhone 15'] as any) : {}; const { defaultBrowserType: _d, viewport: _v, screen: _s, ...dd } = base;
  const ctx = await b.newContext({ ...dd, viewport: { width: w, height: h }, deviceScaleFactor: opt.dpr ?? (opt.mobile ? 3 : 1), hasTouch: !!opt.mobile, isMobile: !!opt.mobile, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); } try { localStorage.setItem("aram3d.guestName", "霜原魄罗123"); } catch {}');
  const p = await ctx.newPage(); const errors: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 300)); });
  const cdp = await ctx.newCDPSession(p);
  await p.goto(url, { timeout: 600000 });
  await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
  const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  for (let i = 0; i < 10; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(200); }
  return { b, ctx, p, cdp, G, errors, w, h };
}
