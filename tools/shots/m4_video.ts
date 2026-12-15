// M4 录屏：新英雄 5v5 团战。逐帧（30fps）驱动 /game.html?capture=1&autoplay，玩家与 9 个电脑都由 AI 操作；
// 快进到中期，等玩家附近聚起多名双方英雄时实时录一段，录两场团战，ffmpeg 编码 mp4。
// 用法: vite 起在 127.0.0.1:4231（另开） && npx tsx tools/shots/m4_video.ts [输出目录] [端口]
import { chromium, type Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M4'; const PORT = process.argv[3] ?? '4231';
const W = 1280, H = 720, FPS = 30; const TMP = '/tmp/m4_video_frames';
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
const BLUE = ['Yasuo', 'Lux', 'Thresh', 'Jinx', 'Garen'], RED = ['Zed', 'Ahri', 'Braum', 'Caitlyn', 'Sejuani'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page: Page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${PORT}/game.html?capture=1&autoplay&champ=${BLUE[0]}&blue=${BLUE.join(',')}&red=${RED.join(',')}`);
await page.waitForFunction(() => (window as any).__game?.player, null, { timeout: 180000 }); await page.evaluate(() => (window as any).__game.ready);
const G = (code: string) => page.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);
await G('G.idle()');
let n = 0;
async function frame(pre = '') { await G(`${pre};G.step(${1 / FPS})`); await page.screenshot({ path: join(TMP, `f${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 }); if (n % 90 === 0) console.log('frames', n); }
async function hold(sec: number, pre = '') { for (let i = 0; i < sec * FPS; i++) await frame(pre); }
// 镜头跟随交战中心（双方存活英雄里离玩家 1400 内的平均位置）
const follow = `(() => { const w = G.world, P = G.player; const cs = w.champions().filter(c => c.alive && Math.hypot(c.x - P.x, c.z - P.z) < 1400); if (!cs.length) return; G.cam.locked = false; G.lookAt(cs.reduce((s, c) => s + c.x, 0) / cs.length, cs.reduce((s, c) => s + c.z, 0) / cs.length); })()`;
const fight = `(() => { const w = G.world, P = G.player; if (!P.alive) return false; const near = w.champions().filter(c => c.alive && Math.hypot(c.x - P.x, c.z - P.z) < 1000); return near.filter(c => c.team !== P.team).length >= 3 && near.filter(c => c.team === P.team).length >= 3; })()`;
await hold(1.5, follow); // 开局泉水一瞬（阵容展示）
for (const start of [200, 420]) {
  await G(`G.ff(Math.max(0, ${start} - G.world.time))`);
  for (let i = 0; i < 6000 && !(await G(fight)); i++) await G('G.ff(1/30)');
  await hold(14, follow);
}
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'medium', '-movflags', '+faststart', join(OUT, 'M4_teamfight.mp4')]);
console.log('video ->', join(OUT, 'M4_teamfight.mp4'), n, 'frames');
