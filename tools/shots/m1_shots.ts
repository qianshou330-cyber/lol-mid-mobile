// M1 交付截图：无头 Chrome（SwiftShader）打开本地 dev server 的 /map.html，通过调试钩子切换视角并截图。
// 用法: npm run dev（另开） && npx tsx tools/shots/m1_shots.ts [输出目录]
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M1';
const W = 1600, H = 900;
for (const d of ['', 'anim', 'focus']) mkdirSync(join(OUT, d), { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const log: string[] = [];
page.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
page.on('console', m => { if (m.type() === 'error') log.push('console ' + m.text()); });
await page.goto('http://127.0.0.1:4230/map.html?capture=1');
await page.waitForFunction(() => (window as any).__map, null, { timeout: 120000 });
await page.evaluate(() => (window as any).__map.ready);
const run = (code: string) => page.evaluate(async (c) => { const M = (window as any).__map; const r = await eval(c); await M.idle(); M.step(0); return r; }, code);
const shot = async (p: string, code: string) => { const r = await run(code); await page.screenshot({ path: join(OUT, p) }); console.log('shot', p); return r; };
const info: any = {};
const CLIP = { x: W / 2 - 200, y: H / 2 - 260, width: 400, height: 400 };

// 1) 五个主视角
await shot('01_overview.png', `M.view('overview')`);
info.overview = await run('M.info()');
await shot('02_blue_base.png', `M.view('blue')`);
await shot('03_red_base.png', `M.view('red')`);
await shot('04_bridge_5v5.png', `M.view('bridge')`);
info.bridge = await run('M.info()');
await shot('05_brush.png', `M.view('brush')`);
// 2) 可走区域叠加（导航格 v7 解析结果：绿=可走，黄绿=草丛，红=墙）
await shot('06_navgrid_overlay_overview.png', `(M.view('overview'), M.overlay(true))`);
await shot('07_navgrid_overlay_bridge.png', `(M.view('bridge'), M.overlay(true))`);
await shot('08_navgrid_overlay_brush.png', `(M.view('brush'), M.overlay(true))`);
await run(`M.overlay(false)`);
// 3) 建筑近景：站在地形上、无裁剪面、亮度与地图协调
const focus: [string, number, number][] = [['nexus_skin24', 1867, 1981], ['inhibitor_skin22', 3099, 3196], ['turret_skin28', 4943, 4929], ['nexus_skin25', 10936, 10721], ['inhibitor_skin23', 9696, 9545], ['turret_skin29', 9003, 8851], ['turret_skin28', 648, 764], ['turret_skin31', 12183, 11844]];
const fnames = ['blue_nexus', 'blue_inhibitor', 'blue_outer_turret', 'red_nexus', 'red_inhibitor', 'red_outer_turret', 'blue_fountain_turret', 'red_fountain_turret'];
for (const [i, [id, x, z]] of focus.entries()) await shot(`focus/${String(i + 1).padStart(2, '0')}_${fnames[i]}.png`, `M.lookAt(${x}, ${z}, ${id.startsWith('turret') ? 1500 : 1700}, 50, 0)`);
// 4) 动作状态机：伊泽瑞尔沿导航格寻路，逐帧截取 待机→跑步 交叉淡入、跑步、到点后 跑步→待机，再施放 Q
await run(`M.view('bridge')`);
const d0 = await run(`M.demo()`); const [px, pz] = d0.pos;
await run(`M.lookAt(${px}, ${pz}, 1100, 50, 0)`);
await run(`M.move(${px - 700}, ${pz - 640})`);
const frames: string[] = []; const times = [0, 0.05, 0.1, 0.15, 0.2, 0.4, 0.8, 1.2];
let t = 0;
for (const [k, tt] of times.entries()) {
  const dt = tt - t; t = tt;
  const st = await page.evaluate((dt) => { const M = (window as any).__map; M.step(dt); const d = M.demo(); M.lookAt(d.pos[0], d.pos[1], 1100, 50, 0); M.step(0); return d; }, dt);
  const f = join(OUT, `anim/run_${String(k).padStart(2, '0')}.png`); await page.screenshot({ path: f, clip: CLIP }); frames.push(f);
  console.log('anim', tt, JSON.stringify(st));
}
for (let i = 0; i < 80; i++) { const d = await page.evaluate(() => { const M = (window as any).__map; M.step(0.1); return M.demo(); }); if (!d.path) break; }
await page.evaluate(() => { const M = (window as any).__map; const d = M.demo(); M.lookAt(d.pos[0], d.pos[1], 1100, 50, 0); });
for (const [k, dt] of [0.05, 0.1, 0.15, 0.3].entries()) { const st = await page.evaluate((dt) => { const M = (window as any).__map; M.step(dt); return M.demo(); }, dt); const f = join(OUT, `anim/stop_${k}.png`); await page.screenshot({ path: f, clip: CLIP }); frames.push(f); console.log('stop', JSON.stringify(st)); }
await page.evaluate(() => (window as any).__map.cast('Q'));
for (const [k, dt] of [0.15, 0.25, 0.25].entries()) { await page.evaluate((dt) => { const M = (window as any).__map; M.step(dt); }, dt); const f = join(OUT, `anim/cast_${k}.png`); await page.screenshot({ path: f, clip: CLIP }); frames.push(f); }
info.demo = await run(`M.demo()`);
const FONT = join(import.meta.dirname, '../../assets_riot/public/riot/fonts/notosanscjk-regular.ttf');
const labels = ['待机 0s（下达移动）', '淡入 0.05s', '淡入 0.10s', '淡入 0.15s', '跑步 0.2s', '跑步 0.4s', '跑步 0.8s', '跑步 1.2s', '到点 +0.05s', '淡出 +0.15s', '淡出 +0.3s', '待机 +0.6s', 'Q 0.15s', 'Q 0.4s', 'Q 0.65s'];
const cw = 300, ch = 300; const cols = 5;
const filters = frames.map((_, k) => `[${k}:v]scale=${cw}:${ch},drawtext=fontfile=${FONT}:text='${labels[k] ?? k}':x=8:y=6:fontsize=18:fontcolor=0xC8AA6E:borderw=2:bordercolor=black:expansion=none[c${k}]`);
const layout = frames.map((_, k) => `${(k % cols) * cw}_${Math.floor(k / cols) * ch}`).join('|');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...frames.flatMap(f => ['-i', f]), '-filter_complex', `${filters.join(';')};${frames.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${frames.length}:layout=${layout}:fill=black`, join(OUT, '09_anim_state_machine.png')]);
// 5) 导航格原始标志位图（蓝方在左下）
execFileSync('python3', ['-c', `
import numpy as np, json
from PIL import Image
m=json.load(open('assets_riot/public/riot/map/map12/map.json'))['navgrid']; W,H=m['width'],m['height']
f=np.fromfile('assets_riot/public/riot/map/map12/navgrid.bin',dtype='<u2',count=W*H).reshape(H,W)
img=np.zeros((H,W,3),np.uint8); img[:]=[28,28,34]; img[(f&2)==0]=[60,200,120]; img[(f&1)!=0]=[180,255,40]
Image.fromarray(img[::-1]).resize((W*3,H*3),0).save('${join(OUT, '10_navgrid_flags.png')}')`], { cwd: join(import.meta.dirname, '../..') });
// 6) M0 → M1 建筑亮度对比
const m0 = '/workspace/share/aram3d/M0/03_units/structure_nexus_skin24.png';
if (existsSync(m0)) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', m0, '-i', join(OUT, 'focus/01_blue_nexus.png'), '-filter_complex',
  `[0]crop=860:760:370:70,scale=800:-1,drawtext=fontfile=${FONT}:text='M0 查看器（偏暗 + y=0 裁剪面）':x=12:y=10:fontsize=26:fontcolor=0xC8AA6E:borderw=2:bordercolor=black:expansion=none[a];[1]crop=860:760:370:70,scale=800:-1,drawtext=fontfile=${FONT}:text='M1 地图（地形遮挡 + 新光照）':x=12:y=10:fontsize=26:fontcolor=0xC8AA6E:borderw=2:bordercolor=black:expansion=none[b];[a][b]hstack`, join(OUT, '11_m0_vs_m1_nexus.png')]);
writeFileSync(join(OUT, 'shots_info.json'), JSON.stringify({ info, log }, null, 1));
await browser.close();
console.log('done', log.length ? log : 'no errors');
