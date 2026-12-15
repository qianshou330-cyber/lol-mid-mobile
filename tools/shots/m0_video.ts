// M0 录屏：固定 30fps 逐帧推进（capture 模式，时间不受渲染速度影响），用鼠标点 WebGL 里的按钮切换英雄/皮肤/动作，最后 ffmpeg 编成 mp4。
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M0';
const TMP = '/tmp/aram3d_m0_frames'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const FPS = 30, W = 1600, H = 900;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:4230/?capture=1');
await page.waitForFunction(() => (window as any).__viewer);
await page.evaluate(() => (window as any).__viewer.ready);
await page.evaluate(() => (window as any).__viewer.idle());

let n = 0;
async function hold(sec: number) {
  for (let i = 0; i < Math.round(sec * FPS); i++) {
    await page.evaluate((dt) => (window as any).__viewer.step(dt), 1 / FPS);
    await page.screenshot({ path: join(TMP, `f${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  }
}
async function settle() { await page.waitForTimeout(30); await page.waitForFunction(() => !(window as any).__viewer.busy(), null, { timeout: 120000 }); }
async function click(x: number, y: number) { await page.mouse.move(x, y, { steps: 4 }); await page.mouse.down(); await page.mouse.up(); await settle(); }
// WebGL UI 按钮坐标（1600x900 布局）
const champ = (i: number) => click(162, 172 + i * 58);
const clipX = (i: number) => 513 + 82 * i; const CLIP_Y = 828;
const clip = (i: number) => click(clipX(i), CLIP_Y);
const skin = (red: boolean) => click(red ? 230 : 93, 481);
const source = (lk: boolean) => click(lk ? 230 : 93, 551);
const mode = (i: number) => click(70 + i * 90, 94);

await hold(1.0);
for (let c = 0; c < 5; c++) {
  if (c > 0) { await champ(c); await skin(false); }
  await hold(0.8);
  const lens = [1.0, 1.1, 0.9, 0.9, 0.9, 1.0];
  for (let k = 1; k <= 6; k++) { await clip(k); await hold(lens[k - 1]); }
  await skin(true); await clip(0); await hold(0.8); await clip(3); await hold(0.9);
  console.log('champ', c, 'frames', n);
}
await skin(false); await source(true); await clip(2); await hold(1.2); await source(false);
await mode(1); await clip(1); await hold(1.5); await clip(2); await hold(1.5);
await mode(2); await hold(1.2);
console.log('frames', n);
await browser.close();
mkdirSync(OUT, { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'), '-vf', 'scale=1280:720:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', join(OUT, 'M0_demo.mp4')]);
console.log('video ->', join(OUT, 'M0_demo.mp4'));
