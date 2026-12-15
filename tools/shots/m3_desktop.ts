// 手机版 M3：桌面版（1280×720，无触控）前后逐像素对比用截图。在 m2c_desktop.ts 的基础上补选英雄锁定、加载页、结算页（M3 改到了这几页的代码路径）。
// ?capture 不跑主循环，脚本固定步进；Math.random 换成固定种子。用法：npx tsx tools/shots/m3_desktop.ts <标签> [基址] [页面=game.html]
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { OUT, sleep } from './m3_lib';
const TAG = process.argv[2] ?? 'cur'; const BASE = process.argv[3] ?? 'http://127.0.0.1:4261'; const PAGE = process.argv[4] ?? 'game.html';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
const p = await ctx.newPage(); const errors: string[] = []; const blocked: string[] = []; const log: string[] = [];
await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === '127.0.0.1') return r.continue(); blocked.push(r.request().url()); return r.abort(); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
await p.goto(`${BASE}/${PAGE}?capture&seed=1`);
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => (window as any).__game?.flow?.stage === 'login')) break; await sleep(1000); }
const step = async (n: number) => { for (let i = 0; i < n; i++) await p.evaluate(() => (window as any).__game.step(1 / 30)); };
const settle = async () => { for (let k = 0; k < 6; k++) { await p.evaluate(() => (window as any).__game.idle()); await step(1); await sleep(250); } };
const shot = async (n: string) => { await settle(); await p.screenshot({ path: `${OUT}/shots/desktop_${TAG}_${n}.png` }); log.push('shot ' + n); console.log('shot', n); };
const F = (f: string) => p.evaluate(`(() => { const F = window.__game.flow; return (${f}); })()`) as Promise<any>;
const phase = () => p.evaluate(() => (window as any).__game?.state?.phase ?? null);
await step(5); await shot('f1_login');
await F('F.guest()'); await step(5); await shot('f2_lobby');
const net = await F("F.button('联机房间')"); if (net) { await p.mouse.click(net.x, net.y); await sleep(1500); await shot('f3_room'); await p.evaluate(() => { const r = document.querySelector('.nr-root') as HTMLElement; if (r) r.style.display = 'none'; }); }
await F('F.findMatch()'); await step(30); await shot('f4_queue');
for (let i = 0; i < 400 && (await F('F.stage')) !== 'ready'; i++) await step(10);
await step(5); await shot('f5_ready');
await F('F.accept()'); for (let i = 0; i < 200 && (await F('F.stage')) !== 'select'; i++) await step(5);
log.push('stage ' + await F('F.stage'));
await sleep(3000); await step(30); await shot('f6_select');
await F('F.lockIn()'); await step(15); await shot('f7_locked');
for (let i = 0; i < 400 && (await F('F.stage')) !== 'loading'; i++) await step(10);
log.push('stage ' + await F('F.stage')); await step(5); await shot('f8_loading');
let inGame = false; for (let i = 0; i < 600; i++) { if ((await phase()) === 'game') { inGame = true; break; } await step(2); await sleep(200); }
log.push('inGame ' + inGame);
if (inGame) {
  await step(60); await p.evaluate(() => (window as any).__game.destroy('nexus', 200));
  let end = false; for (let i = 0; i < 600; i++) { if ((await phase()) === 'end') { end = true; break; } await step(5); }
  log.push('end ' + end); if (end) { await step(240); await sleep(1500); await shot('f9_end'); }
}
writeFileSync(`${OUT}/logs/desktop_front_${TAG}.json`, JSON.stringify({ base: BASE, page: PAGE, at: new Date().toString(), log, errors, blocked: blocked.length, vp: await p.evaluate(() => document.querySelector('meta[name=viewport]')?.getAttribute('content') ?? null), tc: await p.evaluate(() => !!document.getElementById('tc-root')) }, null, 1));
console.log(JSON.stringify({ log, errors: errors.slice(0, 5), blocked: blocked.length }));
await b.close();
