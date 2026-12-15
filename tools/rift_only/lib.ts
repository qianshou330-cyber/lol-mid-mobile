// gap/rift_only 截图公共部分：iPhone 16 横屏 852×393 / 竖屏 393×852（Chrome 模拟 iPhone 15 UA、触屏、SwiftShader）、桌面 1280×720；只连 127.0.0.1，Math.random 固定种子，游客名固定。
// DPR 2（SwiftShader 软渲染下 DPR 3 只有 ~0.3 帧/秒，匹配 / 加载走不动）。不带 capture=1：页面自己的 requestAnimationFrame 循环照常跑（骨架扫光要动、节流下贴图按真实网络到达）。
import { chromium, devices, type BrowserContext } from 'playwright-core';
import { GUEST_INIT } from '../shots/rift_flow_lib';
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export async function phone(url: string, o: { portrait?: boolean; dpr?: number; video?: string; desktop?: boolean } = {}) {
  const d = devices['iPhone 15'] as any; const { defaultBrowserType: _d, viewport: _v, screen: _s, deviceScaleFactor: _f, ...dd } = d;
  const [W, H] = o.desktop ? [1280, 720] : o.portrait ? [393, 852] : [852, 393]; const dpr = o.dpr ?? (o.desktop ? 1 : 2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx: BrowserContext = await b.newContext({ ...(o.desktop ? {} : dd), deviceScaleFactor: dpr, viewport: { width: W, height: H }, ...(o.desktop ? {} : { screen: { width: Math.min(W, H), height: Math.max(W, H) } }), bypassCSP: true, ...(o.video ? { recordVideo: { dir: o.video, size: { width: W, height: H } } } : {}) });
  await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
  await ctx.addInitScript(GUEST_INIT);
  const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = []; const notFound: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console.error: ' + m.text().slice(0, 300)); });
  p.on('response', r => { if (r.status() >= 400) notFound.push(r.status() + ' ' + new URL(r.url()).pathname); });
  const cdp = await ctx.newCDPSession(p);
  if (!o.desktop) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile: true, screenOrientation: o.portrait ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 } } as any);
    try { await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: o.portrait ? { top: 59, right: 0, bottom: 34, left: 0 } : { top: 0, right: 59, bottom: 21, left: 59 } } as any); } catch { /* 旧版 Chrome 没有 */ }
  }
  const t0 = Date.now();
  await p.goto(url, { timeout: 600000 });
  await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
  const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
  const touch = async (type: 'touchStart' | 'touchEnd', x = 0, y = 0) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any); };
  const tap = async (x: number, y: number) => { if (o.desktop) { await p.mouse.click(x, y); return; } await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); };
  const uiPt = async (expr: string) => (await G(`(() => { const F = G.flow; const b = ${expr}; return b ? G.ui.uiToClient(b.x, b.y) : null; })()`)) as [number, number] | null;
  const btnCenter = (b: string) => `(() => { const B = ${b}; return B && B.obj.visible ? { x: B.rect.x + B.rect.w / 2, y: B.rect.y + B.rect.h / 2 } : null; })()`;
  const tapBtn = async (b: string) => { const pt = await uiPt(btnCenter(b)); if (pt) await tap(...pt); return pt; };
  const tapText = async (t: string) => { const pt = await uiPt(`F.button(${JSON.stringify(t)})`); if (pt) await tap(...pt); return pt; };
  const waitFor = async (cond: string, ms = 120000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await G(cond)) return true; await sleep(100); } return false; };
  const idle = async () => { await G('G.ui.idle(120000)'); await sleep(600); };
  /** 节流：Network.emulateNetworkConditions（同时关缓存，保证每张图都走慢网） */
  const throttle = async (on: boolean, kbps = 48, latency = 400) => {
    await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: on });
    await cdp.send('Network.emulateNetworkConditions', on ? { offline: false, latency, downloadThroughput: kbps * 1024, uploadThroughput: kbps * 1024 } : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  };
  /** 画面上可见的骨架块数（ui 场景里 name='skel' 的网格） */
  const skel = () => G(`(() => { let n = 0; G.ui.scene.traverseVisible(o => { if (o.name === 'skel') n++; }); return n; })()`) as Promise<number>;
  /** 画面上可见的、文字 / 名字带 大乱斗 / 嚎哭 / ARAM / HOWLING 的界面元素 */
  const aramEntries = () => G(`(() => { const out = []; const vis = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    for (const n of G.ui.nodes) { if (!vis(n.obj)) continue; const t = n.text?.text ?? n.label?.text?.text ?? ''; const nm = n._name ?? ''; if (/大乱斗|嚎哭|ARAM|HOWLING/i.test(t + ' ' + nm)) out.push(n.constructor.name + ':' + (t || nm)); }
    return out; })()`) as Promise<string[]>;
  return { b, ctx, p, cdp, errors, blocked, notFound, G, tap, uiPt, tapBtn, tapText, waitFor, idle, throttle, skel, aramEntries, t0 };
}
