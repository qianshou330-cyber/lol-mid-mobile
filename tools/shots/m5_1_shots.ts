// M5.1 召唤师峡谷静态地图截图：无头 Chrome（SwiftShader）打开 /map.html?map=map11，按 config/maps.json 的视角逐个截图。
// 用法: npx tsx tools/shots/m5_1_shots.ts [输出目录] [视角,…|all] [端口=4231]   （可续：已存在的图跳过）
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.1';
const CFG = JSON.parse(readFileSync(new URL('../../config/maps.json', import.meta.url), 'utf8')).maps.map11;
const VIEWS = !process.argv[3] || process.argv[3] === 'all' ? Object.keys(CFG.views) : process.argv[3].split(',');
const PORT = process.argv[4] ?? '4231'; const W = 1600, H = 900;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const log: string[] = [];
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.type() + ' ' + m.text()); });
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${PORT}/map.html?map=map11&capture=1`);
await page.waitForFunction(() => (window as any).__map, null, { timeout: 600000 });
await page.evaluate(() => (window as any).__map.ready);
console.log('loaded', ((Date.now() - t0) / 1000).toFixed(0) + 's');
const run = (code: string) => page.evaluate(async (c) => { const M = (window as any).__map; const r = await eval(c); await M.idle(); M.step(0); return r; }, code);
for (const [i, v] of VIEWS.entries()) {
  const f = join(OUT, `${String(Object.keys(CFG.views).indexOf(v) + 1).padStart(2, '0')}_${v}.png`);
  if (existsSync(f)) continue;
  await run(`M.view('${v}')`); await page.screenshot({ path: f }); console.log('shot', f);
}
const extra = process.env.EXTRA; // 例: "nav:overview" 可走区域叠加
if (extra) for (const e of extra.split(',')) { const [k, v] = e.split(':'); const f = join(OUT, `nav_${v}.png`); if (k === 'nav' && !existsSync(f)) { await run(`(M.view('${v}'), M.overlay(true))`); await page.screenshot({ path: f }); await run('M.overlay(false)'); console.log('shot', f); } }
const info = await run('M.units ? M.units().length : 0');
writeFileSync(join(OUT, 'shots_log.json'), JSON.stringify({ units: info, log }, null, 1));
await browser.close();
