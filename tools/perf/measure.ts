// 桌面性能测量：打开生产构建（带 ?perf&fps），按场景采样 window.__aramPerf 的分段统计。
// 用法：python3 -m http.server 4260 --bind 127.0.0.1 --directory <输出目录> &
//       SITE_PORT=4260 npx tsx tools/perf/measure.ts <结果 json> <场景…>
// 场景：open（刚进游戏：开局 0–30 秒）、fight（团战：?t= 快进到固定种子里的已知团战时刻）、scan（找团战：4 倍速打一局，记录屏幕内英雄数）
// 手机（perf/mobile）：MOBILE=1 → 手机 UA + 触屏 + isMobile + 横屏 VW×VH（默认 844×390）+ DPR（默认 3）+ ?touch=1；THROTTLE=4|6 → 进对局后 CDP CPU 节流（加载阶段不节流，省时间）；
//       每个场景额外记 memStats（几何 / 贴图估算 MB、JS 堆）和 resource timing 的字节数
// 环境变量：Q=high|mid|low|auto（画质档，?quality=）、DPR=1（deviceScaleFactor）、SYNC=1（?perf=sync，把 GPU 时间算进分段）、FIGHT_T=秒、SHOTS=目录
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import cfg from '../../config/champions.json';

const PORT = Number(process.env.SITE_PORT ?? 4260);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] ?? '/tmp/perf.json';
const WANT = process.argv.slice(3);
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const BLUE = CH.slice(0, 5), RED = CH.slice(5, 10);
const Q = process.env.Q ? `&quality=${process.env.Q}&q=${process.env.Q}` : ''; // 基线（10892d4）只认 ?q=，改动版 quality 优先，两个都带
const MOBILE = process.env.MOBILE === '1';
const THROTTLE = Number(process.env.THROTTLE ?? 1);
const VW = Number(process.env.VW ?? (MOBILE ? 844 : 1280)), VH = Number(process.env.VH ?? (MOBILE ? 390 : 720));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const SYNC = process.env.SYNC === '1' ? '=sync' : '';
const DPR = Number(process.env.DPR ?? (process.env.MOBILE === '1' ? 3 : 1));
const SHOTS = process.env.SHOTS;
const TAG = process.env.TAG ?? '';
const res: any = { when: new Date().toString(), dpr: DPR, q: process.env.Q ?? '(默认)', sync: !!SYNC, mobile: MOBILE, throttle: THROTTLE, viewport: [VW, VH], runs: {} };

async function page(url: string) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, ...(MOBILE ? { isMobile: true, hasTouch: true, userAgent: IPHONE_UA } : {}) });
  const p = await ctx.newPage();
  await p.addInitScript(() => performance.setResourceTimingBufferSize(100000)); // 默认只记 250 条，统计不全
  const errors: string[] = []; const bad: string[] = []; const blocked: string[] = [];
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || (u.hostname === '127.0.0.1' && u.port === String(PORT))) return r.continue(); blocked.push(r.request().url()); return r.abort(); });
  p.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(url);
  for (let i = 0; i < 120; i++) { await p.waitForTimeout(2000); if ((await p.evaluate(() => document.body.dataset.phase)) === 'game') break; }
  if (THROTTLE > 1) { const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE }); }
  const gpu = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2')!; const e = c.getExtension('WEBGL_debug_renderer_info'); return { vendor: e ? c.getParameter(e.UNMASKED_VENDOR_WEBGL) : c.getParameter(c.VENDOR), renderer: e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER), timer: !!c.getExtension('EXT_disjoint_timer_query_webgl2'), cores: navigator.hardwareConcurrency, mem: (navigator as any).deviceMemory ?? null }; });
  return { b, p, errors, bad, blocked, gpu };
}
const snap = (p: any) => p.evaluate(() => { const P = (window as any).__aramPerf; return { ...P.snapshot(), scene: P.sceneStats(), mem: P.memStats?.() ?? null, onScreen: P.probe?.onScreenChamps() ?? 0, gameT: P.probe?.time() ?? 0, label: P.label }; });
/** 采样 secs 秒：每 window 秒一份快照，最后合并 */
async function sample(p: any, secs: number, win = 5) {
  await p.evaluate(() => (window as any).__aramPerf.snapshot(true));
  const parts: any[] = [];
  for (let t = 0; t < secs; t += win) { await p.waitForTimeout(win * 1000); parts.push(await snap(p)); }
  return parts;
}
function merge(parts: any[]) {
  const n = parts.reduce((a, s) => a + s.frames, 0) || 1; const w = (k: string) => parts.reduce((a, s) => a + s[k] * s.frames, 0) / n;
  const sec: Record<string, number> = {}; for (const k of Object.keys(parts[0]?.sec ?? {})) sec[k] = parts.reduce((a, s) => a + s.sec[k] * s.frames, 0) / n;
  const avgMs = w('avgMs');
  return { frames: n, avgMs, fps: 1000 / avgMs, p95: Math.max(...parts.map(s => s.p95)), max: Math.max(...parts.map(s => s.max)), calls: w('calls'), tris: w('tris'), sec, onScreenMax: Math.max(...parts.map(s => s.onScreen)), onScreenAvg: parts.reduce((a, s) => a + s.onScreen, 0) / parts.length, last: parts[parts.length - 1] };
}
const URL0 = `${BASE}/?${MOBILE ? 'touch=1&' : ''}champ=${BLUE[0]}&blue=${BLUE.join(',')}&red=${RED.join(',')}&autoplay&seed=1&perf${SYNC}&fps${Q}${process.env.EXTRA ?? ""}`;
for (const sc of WANT) {
  if (sc === 'scan') {
    const { b, p, gpu } = await page(`${URL0}&speed=4`); res.gpu = gpu; const log: any[] = [];
    for (let i = 0; i < 200; i++) { await p.waitForTimeout(3000); const s = await p.evaluate(() => { const P = (window as any).__aramPerf; return { t: P.probe.time(), n: P.probe.onScreenChamps(), ph: document.body.dataset.phase }; }); log.push(s); console.log(JSON.stringify(s)); if (s.ph === 'end' || s.t > 900) break; }
    res.runs.scan = log; await b.close(); continue;
  }
  const fight = sc === 'fight'; const T = Number(process.env.FIGHT_T ?? 0);
  const { b, p, errors, bad, blocked, gpu } = await page(fight ? `${URL0}&t=${T}` : URL0); res.gpu = gpu;
  if (!fight) await p.waitForTimeout(500);
  const parts = await sample(p, Number(process.env.SECS ?? (fight ? 20 : 30)));
  if (process.env.PROGS) res.runs[sc + '_programs'] = await p.evaluate(() => { const P = (window as any).__aramPerf; return { atPrewarm: P.progsAtPrewarm, now: P.programList() }; });
  if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${TAG}${sc}.png` }); }
  const bytes = await p.evaluate(() => { const r = performance.getEntriesByType('resource') as PerformanceResourceTiming[]; const by: Record<string, number> = {}; let enc = 0, dec = 0; for (const e of r) { enc += e.encodedBodySize; dec += e.decodedBodySize; const m = /\.([a-z0-9]+)(?:\?|$)/i.exec(e.name); const k = m ? m[1] : '?'; by[k] = (by[k] ?? 0) + e.encodedBodySize; } return { n: r.length, encodedMB: enc / 1048576, decodedMB: dec / 1048576, byExtMB: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v / 1048576])) }; });
  res.runs[sc] = { bytes, url: fight ? `${URL0}&t=${T}` : URL0, ...merge(parts), parts, errors, bad, blocked };
  console.log(sc, JSON.stringify({ fps: res.runs[sc].fps.toFixed(1), ms: res.runs[sc].avgMs.toFixed(1), calls: res.runs[sc].calls.toFixed(0), tris: res.runs[sc].tris.toFixed(0), sec: Object.fromEntries(Object.entries(res.runs[sc].sec).map(([k, v]: any) => [k, v.toFixed(2)])), on: res.runs[sc].onScreenMax, label: res.runs[sc].last?.label, pr: res.runs[sc].last?.pixelRatio, mem: res.runs[sc].last?.mem, errors: errors.length, bad: bad.length }));
  await b.close();
}
writeFileSync(OUT, JSON.stringify(res, null, 1));
