// 手机版 M3（横屏铺满布局）自测公共部分。Chrome 设备模拟（WebKit 缺系统库用不了，见 m2c / m3 README）：
// - 只连 127.0.0.1，其它主机一律拦截
// - 安全区：CDP Emulation.setSafeAreaInsetsOverride 模拟 env(safe-area-inset-*)
// - 「带工具栏」= 视口高度按 Safari 工具栏展开时的可见高度（Chrome 画不出 Safari 的工具栏本身，只能把视口设成那么高）
import { chromium, devices, type Page, type BrowserContext } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

export const OUT = process.env.M3_OUT ?? '/workspace/share/aram3d/deploy/m3_mobile_landscape';
mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true }); mkdirSync(`${OUT}/compare`, { recursive: true });
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export type Ins = { top: number; right: number; bottom: number; left: number };
export type Dev = { key: string; name: string; base: string; vp: [number, number]; screen: [number, number]; ins: Ins; note: string };
/**
 * 机型（横屏）。高度 / 安全区的来源见 README §5：
 *  - iPhone 14：屏幕 844×390；横屏安全区 左 47 / 右 47 / 下 21（Safari 常见值，推断）。
 *    带工具栏 = 390 − 50 = 340（Playwright 自带「iPhone 14 landscape」预设的实测可见高度 340；宽度用 844，因为页面是 viewport-fit=cover）。
 *  - iPhone SE（第 3 代，Home 键，无刘海）：屏幕 667×375，安全区 0。带工具栏 = 375 − 50 = 325（横屏顶部地址栏按 Playwright iPhone 14 / 15 Pro 横屏预设的 50px 推断；doesitfit 估 44px）。
 *  - Pixel 7：Playwright 预设横屏 863×360；左 24（状态栏一侧，推断）。
 *  - iPhone 16 Pro（牵手的真机截图 2622×1206 = 874×402 @3x）：可见 874×340（截图实测：画布从 y=62 起），安全区 左右 62 / 下 21（推断）。只用来做同场景对比图。
 */
export const DEVS: Record<string, Dev> = {
  iphoneTb: { key: 'iphoneTb', name: 'iPhone14_toolbar', base: 'iPhone 14', vp: [844, 340], screen: [390, 844], ins: { top: 0, right: 47, bottom: 21, left: 47 }, note: 'iPhone 14 横屏·带工具栏 844×340' },
  iphoneFs: { key: 'iphoneFs', name: 'iPhone14_fullscreen', base: 'iPhone 14', vp: [844, 390], screen: [390, 844], ins: { top: 0, right: 47, bottom: 21, left: 47 }, note: 'iPhone 14 横屏·全屏 844×390' },
  seTb: { key: 'seTb', name: 'iPhoneSE_toolbar', base: 'iPhone SE (3rd gen)', vp: [667, 325], screen: [375, 667], ins: { top: 0, right: 0, bottom: 0, left: 0 }, note: 'iPhone SE 横屏·带工具栏 667×325' },
  pixel: { key: 'pixel', name: 'Pixel7', base: 'Pixel 7', vp: [863, 360], screen: [412, 915], ins: { top: 0, right: 0, bottom: 0, left: 24 }, note: 'Pixel 7 横屏 863×360' },
  i16: { key: 'i16', name: 'iPhone16Pro_toolbar', base: 'iPhone 15 Pro', vp: [874, 340], screen: [402, 874], ins: { top: 0, right: 62, bottom: 21, left: 62 }, note: 'iPhone 16 Pro 横屏·带工具栏 874×340（牵手截图同机型）' },
};

export async function open(devKey: string) {
  const dev = DEVS[devKey]; const d = devices[dev.base] as any; if (!d) throw new Error('no device ' + dev.base);
  const { defaultBrowserType: _d, viewport: _v, screen: _s, ...dd } = d;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const [w, h] = dev.vp;
  const ctx: BrowserContext = await b.newContext({ ...dd, viewport: { width: w, height: h }, screen: { width: dev.screen[0], height: dev.screen[1] }, bypassCSP: true });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d.deviceScaleFactor, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
  let safeOk: boolean | string = true;
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: dev.ins } as any); } catch (err) { safeOk = String(err).slice(0, 200); }
  return { b, ctx, p, cdp, dev, errors, blocked, safeOk };
}
export type Env = Awaited<ReturnType<typeof open>>;
/** 改视口高度（模拟 Safari 工具栏展开 / 收起），派发 resize */
export async function setHeight(e: Env, h: number) {
  const d = devices[e.dev.base] as any; const w = e.dev.vp[0];
  await e.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d.deviceScaleFactor, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } } as any);
  await e.p.setViewportSize({ width: w, height: h });
  await e.p.evaluate(() => { window.dispatchEvent(new Event('resize')); });
}

/**
 * 字号 / 触控区扫描（页面里跑）：按「投影到屏幕后的 CSS 像素」算。
 *  - 画布 UI 层：可见的文字（troika Text，字号 × 界面层缩放 × 节点世界缩放）≥ 12；可见的按钮命中矩形（× 缩放）宽高都 ≥ 44。
 *  - DOM 浮层：有直接文字的可见元素 computed font-size ≥ 12；button / input / select / a[href] / [role=button] 的矩形宽高都 ≥ 44。
 *  - 例外：版权角标 #notice（要求里说明可以小于 12，单独记录）。
 *  - 另外记录：投影后落到「安全区外」的可见文字 / 按钮（画布 UI 层），不计入字号 / 触控区。
 */
export const SCAN_JS = `(() => {
  const MINF = 12, MINT = 44, tol = 0.01;
  const g = window.__game; const ui = g && g.ui; const out = { canvas: null, dom: null, bad: [], notice: null, outside: [] };
  const vw = innerWidth, vh = innerHeight;
  const pr = document.createElement('div'); pr.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(pr); const cs0 = getComputedStyle(pr); const ins = { t: parseFloat(cs0.paddingTop), r: parseFloat(cs0.paddingRight), b: parseFloat(cs0.paddingBottom), l: parseFloat(cs0.paddingLeft) }; pr.remove();
  if (ui) {
    const c = document.getElementById('gl'); const cr = c.getBoundingClientRect(); const f = ui.frame; const s = f ? f.s : cr.width / ui.width;
    const onScreen = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === ui.root) return true; } return false; };
    const V = new g.THREE.Vector3(); let nl = 0, nb = 0;
    for (const n of ui.nodes) {
      const t = n.text; if (!t || !n.visible || !onScreen(n.obj)) continue; const str = String(t.text || '').trim(); if (!str) continue;
      t.getWorldScale(V); const px = t.fontSize * s * Math.abs(V.y); nl++;
      if (px < MINF - tol) out.bad.push({ kind: 'canvas-text', text: str.slice(0, 40), px: +px.toFixed(2) });
      const bb = t.textRenderInfo && t.textRenderInfo.blockBounds;
      if (bb && ui.uiToClient) { const [x0, y0] = ui.uiToClient(n.x + bb[0], n.y - bb[3]); const [x1, y1] = ui.uiToClient(n.x + bb[2], n.y - bb[1]);
        if (x0 < ins.l - 1 || y0 < ins.t - 1 || x1 > vw - ins.r + 1 || y1 > vh - ins.b + 1) out.outside.push({ kind: 'canvas-text', text: str.slice(0, 30), x0: +x0.toFixed(1), y0: +y0.toFixed(1), x1: +x1.toFixed(1), y1: +y1.toFixed(1) }); }
    }
    for (const b of ui.buttons) {
      if (!b.visible || !onScreen(b.obj)) continue; nb++;
      const w = b.rect.w * s, h = b.rect.h * s; const [x, y] = ui.uiToClient ? ui.uiToClient(b.rect.x, b.rect.y) : [b.rect.x, b.rect.y];
      const lab = (b.label && b.label.text.text) || (b.opts && b.opts.skin && String(b.opts.skin.normal).split('/').pop()) || '?';
      if (w < MINT - tol || h < MINT - tol) out.bad.push({ kind: 'canvas-button', text: lab, w: +w.toFixed(1), h: +h.toFixed(1) });
      if (x < ins.l - 1 || y < ins.t - 1 || x + w > vw - ins.r + 1 || y + h > vh - ins.b + 1) out.outside.push({ kind: 'canvas-button', text: lab, x: +x.toFixed(1), y: +y.toFixed(1), w: +w.toFixed(1), h: +h.toFixed(1) });
    }
    out.canvas = { labels: nl, buttons: nb, scale: +s.toFixed(4), frame: f };
  }
  let nd = 0, ni = 0;
  const vis = (el) => { const st = getComputedStyle(el); if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) return false; for (let p = el.parentElement; p; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.display === 'none' || ps.visibility === 'hidden' || +ps.opacity === 0) return false; } const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh; };
  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.id === 'gl') continue;
    const direct = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const inter = el.matches('button,input,select,textarea,a[href],[role=button]');
    if (!direct && !inter) continue; if (!vis(el)) continue;
    const st = getComputedStyle(el); const fs = parseFloat(st.fontSize); const r = el.getBoundingClientRect();
    if (el.id === 'notice') { out.notice = { text: el.textContent, px: fs, color: st.color, rect: [r.left, r.top, r.width, r.height].map(v => +v.toFixed(1)) }; continue; }
    if (direct) { nd++; if (fs < MINF - tol) out.bad.push({ kind: 'dom-text', text: el.textContent.trim().slice(0, 40), px: fs, cls: el.className }); }
    if (inter) { ni++; if (r.width < MINT - 0.5 || r.height < MINT - 0.5) out.bad.push({ kind: 'dom-control', text: (el.textContent || el.placeholder || el.tagName).trim().slice(0, 30), w: +r.width.toFixed(1), h: +r.height.toFixed(1), cls: el.className }); }
  }
  out.dom = { texts: nd, controls: ni };
  return out;
})()`;

export async function measure(p: Page) {
  return p.evaluate(() => {
    const c = document.getElementById('gl') as HTMLCanvasElement; const g = (window as any).__game; const ui = g?.ui; const vv = window.visualViewport;
    return { inner: [innerWidth, innerHeight], vv: vv ? [vv.offsetLeft, vv.offsetTop, vv.width, vv.height] : null, client: [c.clientWidth, c.clientHeight], rect: c.getBoundingClientRect().toJSON(), phase: document.body.dataset.phase ?? null, ui: ui ? { w: ui.width, h: ui.height, frame: ui.frame ?? null } : null, stage: g?.flow?.stage ?? null, fv: g?.frontView?.last ?? null, bg: getComputedStyle(document.body).backgroundColor };
  });
}
export function makeLog(tag: string) {
  const t0 = Date.now(); const lines: string[] = []; const results: { item: string; pass: boolean | null; evidence: any }[] = [];
  const log = (s: string) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; lines.push(l); console.log(l); };
  const check = (item: string, pass: boolean | null, evidence: any) => { results.push({ item, pass, evidence }); log(`${pass === null ? '— ' : pass ? '通过' : '失败'} ${item} ${JSON.stringify(evidence).slice(0, 600)}`); };
  const save = (extra: any = {}) => writeFileSync(`${OUT}/logs/${tag}.json`, JSON.stringify({ tag, at: new Date().toString(), results, lines, ...extra }, null, 1));
  return { log, check, save, results };
}
