// T-33 程序2：水晶爆炸实时录屏（不逐帧步进，页面按真实时间跑；同一 seed）。只读调试钩子 G.destroy('nexus', 200) 触发结束流程（参考原 scripts/rec.ts:109）。
// 用法：PORT=4269 MODE=mobile|pc MAP=map11|map12 TAG=<标签> [DPR=1] [S3TC=0|1（手机默认 0 = 走手机 CPU 解码路径）] [EXTRA=&k=v] npx tsx tools/shots/nexus_rec.ts
//  → ui_pages/nexus/<TAG>_<MODE>_<MAP>/{full.webm, log.json}；log 每 100ms 记 {ms(相对录像开始), phase, ot(outro.t), wt(world.time), hud(#tc-root 不透明度)}
import { chromium, devices } from 'playwright-core';
import { mkdirSync, writeFileSync, readdirSync, renameSync } from 'node:fs';
const PORT = process.env.PORT ?? '4269', MODE = process.env.MODE ?? 'mobile', MAP = process.env.MAP ?? 'map11', TAG = process.env.TAG ?? 'before';
const DPR = Number(process.env.DPR ?? 1), EXTRA = process.env.EXTRA ?? '';
const OUT = `/workspace/share/aram3d/gaps/rift_online/ui_pages/nexus/${TAG}_${MODE}_${MAP}`; mkdirSync(OUT, { recursive: true });
const mob = MODE === 'mobile'; const vp = mob ? { width: 852, height: 393 } : { width: 1280, height: 720 };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const { defaultBrowserType: _d, viewport: _v, screen: _s, ...dd } = devices['iPhone 15'] as any;
const ctx = await b.newContext({ ...(mob ? dd : {}), viewport: vp, deviceScaleFactor: DPR, recordVideo: { dir: OUT, size: vp } });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const t0 = Date.now(); const errors: string[] = [];
p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await p.route('**/*', r => { const u = new URL(r.request().url()); return u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
const url = `http://127.0.0.1:${PORT}/game.html?map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default${mob ? '&touch=1' : ''}${(process.env.S3TC ?? (mob ? '0' : '')) === '0' ? '&s3tc=0' : ''}${EXTRA}`;
await p.goto(url, { timeout: 300000 });
await p.waitForFunction(() => (window as any).__game?.state?.phase === 'game' || (window as any).__game?.phase === 'game', null, { timeout: 600000, polling: 500 }).catch(() => {});
const st = () => p.evaluate(() => { const G = (window as any).__game; const r = document.getElementById('tc-root'); return { phase: G?.state?.phase ?? G?.phase, ot: G?.outro?.t ?? null, wt: G?.world?.time, hud: r ? Number(getComputedStyle(r).opacity) : null }; });
await sleep(6000); const log: any[] = []; let destroyAt = 0;
await p.evaluate(() => (window as any).__game.destroy('nexus', 200)); destroyAt = Date.now() - t0;
let endAt = 0;
for (;;) { const s = await st(); log.push({ ms: Date.now() - t0, ...s }); if (s.phase === 'end' && !endAt) endAt = Date.now(); if (endAt && Date.now() - endAt > 1500) break; if (Date.now() - t0 - destroyAt > 20000) break; await sleep(100); }
await ctx.close(); await b.close();
const v = readdirSync(OUT).filter(f => f.endsWith('.webm') && f !== 'full.webm'); if (v[0]) renameSync(`${OUT}/${v[0]}`, `${OUT}/full.webm`);
writeFileSync(`${OUT}/log.json`, JSON.stringify({ url, destroyAt, errors, log }, null, 0));
console.log(JSON.stringify({ OUT, destroyAt, endOt: log.find(l => l.phase === 'end')?.ot, hudMin: Math.min(...log.map(l => l.hud ?? 1)), errors: errors.slice(0, 5) }));
