// 峡谷手机版 B1：桌面 Chrome 手机模拟进峡谷，记录加载耗时、请求（分段 map / riot_m512）、JS 堆、memStats、Chrome 进程 RSS 峰值，并截图。
// 用法：RIFT_PORT=4265 DEV=iphone|pixel|desktop TAG=xx OUT=<目录> npx tsx tools/shots/rift_b1_mobile.ts
//  iphone = 844×390 DPR3 iPhone UA 触屏 + ?s3tc=0（模拟无 S3TC）；pixel = Pixel 7 横屏 915×412 DPR2.625 安卓 UA 触屏 + ?s3tc=0；desktop = 1280×720
// 只连本机 127.0.0.1:<端口>，其余请求全部拦掉。SwiftShader 软件渲染，帧率不代表手机；真机和微信未核实。
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import cfg from '../../config/champions.json';

const PORT = Number(process.env.RIFT_PORT ?? 4265), DEV = process.env.DEV ?? 'iphone', TAG = process.env.TAG ?? DEV, OUT = process.env.OUT ?? '/tmp/rift_b1';
const MAP = process.env.MAP ?? 'map11';
mkdirSync(OUT, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id); const BLUE = CH.slice(0, 5), RED = CH.slice(5, 10);
const DEVS: Record<string, any> = {
  iphone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
  pixel: { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
};
const mobile = DEV !== 'desktop';
// Chrome 进程树 RSS（本脚本 PID 的子孙进程，只读 /proc，不动别人的进程）
function treeRssMB(): number {
  const kids = new Map<number, number[]>();
  for (const d of readdirSync('/proc')) { if (!/^\d+$/.test(d)) continue; try { const st = readFileSync(`/proc/${d}/stat`, 'utf8'); const pp = Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[1]); (kids.get(pp) ?? kids.set(pp, []).get(pp)!).push(Number(d)); } catch { } }
  let kb = 0; const st = [process.pid];
  while (st.length) { const p = st.pop()!; for (const c of kids.get(p) ?? []) { st.push(c); try { const m = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${c}/status`, 'utf8')); if (m) kb += Number(m[1]); } catch { } } }
  return Math.round(kb / 1024);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
const ctx = await b.newContext(DEVS[DEV]);
const p = await ctx.newPage();
await p.addInitScript(() => performance.setResourceTimingBufferSize(100000));
const errors: string[] = [], bad: string[] = [], blocked: string[] = [], warns: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || (u.hostname === '127.0.0.1' && u.port === String(PORT))) return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
p.on('pageerror', e => errors.push(e.message + ' @ ' + (e.stack ?? '').split('\n').slice(1, 4).join(' | ')));
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning' && m.text().includes('[loader]')) warns.push(m.text()); });
const res: any = { when: new Date().toString(), dev: DEV, map: MAP, port: PORT, viewport: DEVS[DEV].viewport, dpr: DEVS[DEV].deviceScaleFactor };

// 1) 首页 / 大厅：模式按钮里应有「峡谷」
if (mobile && process.env.FRONT !== '0') {
  await p.goto(`http://127.0.0.1:${PORT}/game.html?touch=1&map=${MAP}&lobby=1`);
  for (let i = 0; i < 40; i++) { await p.waitForTimeout(1500); const ph = await p.evaluate(() => document.body.dataset.phase); if (ph && ph !== 'boot') break; }
  await p.waitForTimeout(4000);
  await p.screenshot({ path: `${OUT}/${TAG}_lobby.png` });
  res.lobbyPhase = await p.evaluate(() => document.body.dataset.phase);
}
// 2) 直进峡谷对局
const url = `http://127.0.0.1:${PORT}/game.html?${mobile ? 'touch=1&s3tc=0&' : ''}map=${MAP}&champ=${BLUE[0]}&blue=${BLUE.join(',')}&red=${RED.join(',')}&autoplay&seed=1&perf&fps`;
res.url = url;
const t0 = Date.now(); let peakRss = 0, peakHeap = 0; const trace: any[] = [];
await p.goto(url);
let inGame = false;
for (let i = 0; i < Number(process.env.WAIT ?? 300); i++) {
  await p.waitForTimeout(1000);
  const s: any = await p.evaluate(`({ ph: document.body.dataset.phase, heap: performance.memory?.usedJSHeapSize ?? 0 })`).catch(() => ({ ph: '?', heap: 0 }));
  const rss = treeRssMB(); peakRss = Math.max(peakRss, rss); peakHeap = Math.max(peakHeap, s.heap);
  trace.push({ t: (Date.now() - t0) / 1000, ph: s.ph, heapMB: Math.round(s.heap / 1048576), rssMB: rss });
  if (i % 15 === 0) console.log(JSON.stringify(trace[trace.length - 1]), errors.slice(-2));
  if (s.ph === 'game') { inGame = true; break; }
}
res.loadSec = (Date.now() - t0) / 1000; res.inGame = inGame;
// 进局后再跑 20 秒，看稳态
for (let i = 0; i < 20 && inGame; i++) {
  await p.waitForTimeout(1000);
  const heap = await p.evaluate(`performance.memory?.usedJSHeapSize ?? 0`) as number; const rss = treeRssMB();
  peakRss = Math.max(peakRss, rss); peakHeap = Math.max(peakHeap, heap); trace.push({ t: (Date.now() - t0) / 1000, ph: 'game+', heapMB: Math.round(heap / 1048576), rssMB: rss });
}
await p.screenshot({ path: `${OUT}/${TAG}_game.png` });
res.after = await p.evaluate(String.raw`(() => {
  const P = window.__aramPerf; const pm = performance.memory;
  const r = performance.getEntriesByType('resource');
  const pick = (re) => r.filter(e => re.test(new URL(e.name).pathname)).map(e => ({ path: new URL(e.name).pathname, start: Math.round(e.startTime), dur: Math.round(e.duration), enc: e.encodedBodySize }));
  let enc = 0; for (const e of r) enc += e.encodedBodySize;
  return {
    heapUsedMB: pm ? Math.round(pm.usedJSHeapSize / 1048576) : null, heapTotalMB: pm ? Math.round(pm.totalJSHeapSize / 1048576) : null,
    mem: P?.memStats?.() ?? null, label: P?.label ?? null,
    requests: r.length, encodedMB: Math.round(enc / 1048576 * 10) / 10,
    mapReq: pick(/\/riot\/map\/[^/]+\/map(\.json|\.bin|\.[a-z]+\.bin)$/),
    m512Count: r.filter(e => new URL(e.name).pathname.startsWith('/riot_m512/')).length,
    m512MB: Math.round(r.filter(e => new URL(e.name).pathname.startsWith('/riot_m512/')).reduce((a, e) => a + e.encodedBodySize, 0) / 1048576 * 10) / 10,
    mapTexFull: r.filter(e => /^\/riot\/tex\/map1[12]__/.test(new URL(e.name).pathname)).length,
    mapTexFullMB: Math.round(r.filter(e => /^\/riot\/tex\/map1[12]__/.test(new URL(e.name).pathname)).reduce((a, e) => a + e.encodedBodySize, 0) / 1048576 * 10) / 10,
    loaderTex: window.__loaderTex ? window.__loaderTex.snapshot() : null,
  };
})()`) as any;
// 释放后二次调用：取 snapshot 里出现过的 rel（优先 fetches/calls>1 的，否则前几个 unique），再 loadTexture 一次，对照 resource timing 的 transferSize（0 = 浏览器 HTTP 缓存）
if (inGame) {
  res.refetch = await p.evaluate(String.raw`(() => {
    const L = window.__loaderTex; if (!L) return { ok: false, reason: 'no __loaderTex' };
    const before = L.snapshot();
    const rels = (before.topRepeats.length ? before.topRepeats.map(x => x.rel) : (before.sampleRels || before.topFetches.map(x => x.rel)));
    const pick = rels.slice(0, 5);
    if (!pick.length) {
      // snapshot 没列出 repeats 时，从已见过的 top 没有，就无法挑；仍把 before 记下
      return { ok: true, pick: [], before, after: before, note: '没有可复用的 rel 列表（topRepeats 空）' };
    }
    return Promise.all(pick.map(rel => L.loadTexture(rel))).then(() => {
      const after = L.snapshot();
      const r = performance.getEntriesByType('resource');
      const http = pick.map(rel => {
        const hits = r.filter(e => { const p = new URL(e.name).pathname; return p.endsWith('/' + rel) || p.endsWith('/' + rel.replace(/^/, '')) || p.includes(rel); });
        return { rel, resources: hits.map(e => ({ path: new URL(e.name).pathname, transfer: e.transferSize, enc: e.encodedBodySize, dec: e.decodedBodySize, start: Math.round(e.startTime) })) };
      });
      return { ok: true, pick, before, after, delta: { calls: after.calls - before.calls, fetches: after.fetches - before.fetches, hits: after.hits - before.hits, releasedFetches: after.releasedFetches - before.releasedFetches, cacheSize: after.cacheSize }, http };
    });
  })()`) as any;
}
res.peakHeapMB = Math.round(peakHeap / 1048576); res.peakChromeRssMB = peakRss;
res.trace = trace; res.errors = errors; res.bad = bad; res.blocked = blocked; res.loaderWarns = warns;
writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(res, null, 1));
const lt = res.after?.loaderTex, rf = res.refetch; console.log(JSON.stringify({ tag: TAG, inGame, loadSec: res.loadSec, peakHeapMB: res.peakHeapMB, peakChromeRssMB: peakRss, heapNow: res.after.heapUsedMB, mem: res.after.mem, mapReq: res.after.mapReq, m512: [res.after.m512Count, res.after.m512MB], mapTexFull: [res.after.mapTexFull, res.after.mapTexFullMB], reqs: res.after.requests, encMB: res.after.encodedMB, loaderTex: lt && { calls: lt.calls, unique: lt.unique, repeats: lt.repeats, fetches: lt.fetches, hits: lt.hits, releasedFetches: lt.releasedFetches, cacheSize: lt.cacheSize, release: lt.release, noRift: lt.noRift, used: lt.used, full: lt.full, topN: (lt.topFetches || []).length }, refetch: rf && { ok: rf.ok, pick: rf.pick, delta: rf.delta }, errors: errors.length, bad, warns }));
await b.close();
