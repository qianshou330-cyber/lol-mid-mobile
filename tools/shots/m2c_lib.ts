// 手机版 M2c（横屏半屏急修）自测公共部分：Chrome 设备模拟（WebKit 缺系统库装不上，见 m2c_orientation/README）
// - 只连 127.0.0.1，其它主机一律拦截
// - 安全区：CDP Emulation.setSafeAreaInsetsOverride 模拟 env(safe-area-inset-*)
// - 转屏：setViewportSize + Emulation.setDeviceMetricsOverride(screenOrientation) + 派发 orientationchange / resize
import { chromium, devices, type Page, type CDPSession, type BrowserContext } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

export const OUT = process.env.M2C_OUT ?? '/workspace/share/aram3d/deploy/m2c_orientation';
mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** 设备：竖屏尺寸 + 横屏尺寸 + 两个方向的安全区（iPhone 14 的值按 Safari 实测常见值，推断；Pixel 7 无刘海，按 0 加一个 24px 状态栏推断） */
export type Dev = { name: string; base: string; portrait: [number, number]; landscape: [number, number]; insP: Ins; insL: Ins };
export type Ins = { top: number; right: number; bottom: number; left: number };
export const DEVS: Record<string, Dev> = {
  // 全屏（隐藏工具栏 / 主屏幕 Web App）：844×390，刘海在左、Home 条在下
  iphone: { name: 'iPhone14', base: 'iPhone 14', portrait: [390, 844], landscape: [844, 390], insP: { top: 47, right: 0, bottom: 34, left: 0 }, insL: { top: 0, right: 47, bottom: 21, left: 47 } },
  // Playwright 自带预设（带 Safari 工具栏的可视区）：390×664 / 750×340
  iphoneTb: { name: 'iPhone14_toolbar', base: 'iPhone 14', portrait: [390, 664], landscape: [750, 340], insP: { top: 0, right: 0, bottom: 0, left: 0 }, insL: { top: 0, right: 47, bottom: 21, left: 47 } },
  pixel: { name: 'Pixel7', base: 'Pixel 7', portrait: [412, 839], landscape: [863, 360], insP: { top: 24, right: 0, bottom: 0, left: 0 }, insL: { top: 0, right: 0, bottom: 0, left: 24 } },
};

export async function open(devKey: string, orient: 'portrait' | 'landscape', opts: { browserArgs?: string[] } = {}) {
  const dev = DEVS[devKey]; const { defaultBrowserType: _d, viewport: _v, ...dd } = devices[dev.base] as any;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(opts.browserArgs ?? [])] });
  const [w, h] = dev[orient];
  const ctx: BrowserContext = await b.newContext({ ...dd, viewport: { width: w, height: h }, screen: { width: Math.min(...dev.portrait), height: Math.max(...dev.portrait) }, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f;');
  const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
  const cdp = await ctx.newCDPSession(p);
  const env = { b, ctx, p, cdp, dev, errors, blocked, orient, safeOk: false as boolean | string };
  await setOrient(env, orient, false);
  return env;
}
export type Env = Awaited<ReturnType<typeof open>>;

/** 转屏：改视口 + 屏幕方向 + 安全区，然后派发 orientationchange / resize（真机上浏览器自己会发；这里补发一次保证两种事件都走到） */
export async function setOrient(e: Env, orient: 'portrait' | 'landscape', fire = true) {
  const [w, h] = e.dev[orient]; e.orient = orient;
  const dsf = (devices[e.dev.base] as any).deviceScaleFactor;
  await e.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dsf, mobile: true, screenOrientation: orient === 'portrait' ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 } } as any);
  await e.p.setViewportSize({ width: w, height: h });
  const ins = orient === 'portrait' ? e.dev.insP : e.dev.insL;
  try { await e.cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: ins } as any); e.safeOk = true; } catch (err) { e.safeOk = String(err).slice(0, 200); }
  if (fire) await e.p.evaluate(() => { window.dispatchEvent(new Event('orientationchange')); window.dispatchEvent(new Event('resize')); });
}

/** 画布 / 视口 / 安全区读数（页面里量） */
export async function measure(p: Page) {
  return p.evaluate(() => {
    const c = document.getElementById('gl') as HTMLCanvasElement; const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(probe); const cs = getComputedStyle(probe); const ins = { t: parseFloat(cs.paddingTop), r: parseFloat(cs.paddingRight), b: parseFloat(cs.paddingBottom), l: parseFloat(cs.paddingLeft) }; probe.remove();
    const g = (window as any).__game; const ui = g?.ui;
    const fv = g?.frontView?.last ?? null; return { fv, inner: [innerWidth, innerHeight], client: [c.clientWidth, c.clientHeight], buffer: [c.width, c.height], dbuf: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null, dpr: devicePixelRatio, ins, phase: document.body.dataset.phase ?? null, ui: ui ? { w: ui.width, h: ui.height, frame: ui.frame ?? null } : null, stage: g?.flow?.stage ?? null };
  });
}

export function makeLog(tag: string) {
  const t0 = Date.now(); const lines: string[] = []; const results: { item: string; pass: boolean | null; evidence: any }[] = [];
  const log = (s: string) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; lines.push(l); console.log(l); };
  const check = (item: string, pass: boolean | null, evidence: any) => { results.push({ item, pass, evidence }); log(`${pass === null ? '— ' : pass ? '通过' : '失败'} ${item} ${JSON.stringify(evidence)}`); };
  const save = (extra: any = {}) => writeFileSync(`${OUT}/logs/${tag}.json`, JSON.stringify({ tag, at: new Date().toString(), results, lines, ...extra }, null, 1));
  return { log, check, save, results };
}
