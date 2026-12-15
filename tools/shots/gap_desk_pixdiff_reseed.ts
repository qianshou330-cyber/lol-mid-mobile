// gap B6 变体：进局瞬间重置 Math.random 种子，排除「加载阶段按真实时间消耗随机数」造成的模块大小敏感。
// 手机档（perf/mobile）验收：桌面像素不变。在 dev server（带调试钩子）上用 ?capture 定帧：开局后 ff 逻辑、固定 dt 步进几帧再截 canvas。
// 用法：npx tsx tools/perf/desk_pixdiff.ts <端口> <输出 png> [额外 URL 参数，如 &quality=high] [DPR=1] [FF 秒=20]
import { chromium } from 'playwright-core';
import cfg from '../../config/champions.json';
const [port, out, extra = '', dprS = '1', ffS = '20'] = process.argv.slice(2);
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const url = `http://127.0.0.1:${port}/game.html?champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&autoplay&capture${extra}`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', timeout: 600000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(dprS) });
const errs: string[] = []; p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { let s = 12345; Math.random = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); (window as any).__reseed = (v: number) => { s = v; }; localStorage.clear(); });
await p.goto(url, { timeout: 600000, waitUntil: 'commit' });
// ?capture 不跑 rAF 主循环：加载阶段也要脚本推帧
await p.waitForFunction(() => !!(window as any).__game, null, { timeout: 1500000, polling: 1000 });
for (let i = 0; i < 2000; i++) { const ph = await p.evaluate(() => { const G = (window as any).__game; G.step(1 / 30); return G.state.phase; }); if (ph === 'game') { await p.evaluate(() => (window as any).__reseed(777)); break; } await p.waitForTimeout(100); }
// 进局后先只渲染不推进（step(0)），等异步加载（模型 / 贴图 / HUD 图集）全部落地，否则两次截图会因为加载先后不同而不同
for (let i = 0; i < 60; i++) { await p.evaluate(async () => { const G = (window as any).__game; G.step(0); await G.idle?.(); }); await p.waitForTimeout(500); }
const info = await p.evaluate(async (ff) => { const G = (window as any).__game; G.ff(ff); for (let i = 0; i < 6; i++) { G.step(1 / 30); await G.idle?.(); } G.step(1 / 30); return { label: (window as any).__aramPerf?.label ?? null, pr: devicePixelRatio, t: G.world.time }; }, Number(ffS));
await p.locator('canvas#gl').screenshot({ path: out });
console.log(JSON.stringify({ url, out, info, errs }));
await b.close();
