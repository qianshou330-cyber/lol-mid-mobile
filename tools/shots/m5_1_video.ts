// M5.1 召唤师峡谷走图录屏：逐帧（30fps）驱动 /map.html?map=map11&capture=1，按 config/maps.json 视角飞行巡游，ffmpeg 编码 mp4。
// 用法: npx tsx tools/shots/m5_1_video.ts [输出目录] [端口=4231]   （帧存在 /tmp/m5_1_video_frames，可续：已有帧跳过截图但照常推进相机）
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.1'; const PORT = process.argv[3] ?? '4231';
const W = 1280, H = 720, FPS = 30; const TMP = '/tmp/m5_1_video_frames';
mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
type Cam = [number, number, number, number, number]; // x z dist pitch yaw（LoL 坐标，度）
const CFG = JSON.parse(readFileSync(new URL('../../config/maps.json', import.meta.url), 'utf8')).maps.map11;
const C = CFG.views as Record<string, { cam: Cam | string }>;
const cam = (k: string) => C[k].cam as Cam;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${PORT}/map.html?map=map11&capture=1`);
await page.waitForFunction(() => (window as any).__map, null, { timeout: 600000 });
await page.evaluate(() => (window as any).__map.ready);
await page.evaluate(() => (window as any).__map.idle());
let n = 0;
async function frame(c: Cam, dt = 1 / FPS) {
  const f = join(TMP, `f${String(n++).padStart(5, '0')}.jpg`);
  await page.evaluate(([c, dt]) => { const M = (window as any).__map; M.lookAt(...c); M.step(dt); }, [c, dt] as const);
  if (!existsSync(f)) await page.screenshot({ path: f, type: 'jpeg', quality: 92 });
  if (n % 30 === 0) console.log('frames', n);
}
const ease = (t: number) => t * t * (3 - 2 * t);
// 远距离飞行时中途抬高相机，避免贴地穿越
const lerpCam = (a: Cam, b: Cam, t: number): Cam => { const e = ease(t); const r = a.map((v, i) => v + (b[i] - v) * e) as Cam;
  const span = Math.hypot(b[0] - a[0], b[1] - a[1]); r[2] += Math.sin(Math.PI * t) * Math.min(4000, span * 0.35); return r; };
let cur: Cam = cam('overview');
async function hold(sec: number) { for (let i = 0; i < sec * FPS; i++) await frame(cur); }
async function to(k: string, sec: number, stay: number) {
  await page.evaluate(k => (window as any).__map.mark(k), k);
  const a = cur, b = cam(k); for (let i = 1; i <= sec * FPS; i++) await frame(lerpCam(a, b, i / (sec * FPS))); cur = b; await hold(stay);
}
await page.evaluate(() => (window as any).__map.mark('overview'));
await hold(2.5);
await to('blue', 3, 1.5);
await to('bot', 2.5, 1.2);
await to('dragon', 2.5, 1.2);
await to('jungleRed', 2.5, 1.2);
await to('mid', 2.5, 1.2);
await to('red', 2.5, 1.5);
await to('top', 3, 1.2);
await to('baron', 2.5, 1.2);
await to('jungleBlue', 2.5, 1.2);
await to('overview', 3, 1.5);
await page.evaluate(() => (window as any).__map.overlay(true)); await hold(2);
await page.evaluate(() => (window as any).__map.overlay(false)); await hold(0.5);
await browser.close();
const mp4 = join(OUT, 'M5.1_walkthrough.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'), '-frames:v', String(n), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', mp4]);
console.log('video ->', mp4, n, 'frames');
