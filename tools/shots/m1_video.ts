// M1 录屏：逐帧（30fps）驱动 /map.html?capture=1，相机飞行 + 右键寻路演示 + 点 WebGL 按钮开叠加，ffmpeg 编码 mp4。
// 用法: npx tsx tools/shots/m1_video.ts [输出目录]
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M1';
const W = 1280, H = 720, FPS = 30; const TMP = '/tmp/m1_video_frames';
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:4230/map.html?capture=1');
await page.waitForFunction(() => (window as any).__map, null, { timeout: 120000 });
await page.evaluate(() => (window as any).__map.ready);
await page.evaluate(() => (window as any).__map.idle());
let n = 0;
type Cam = [number, number, number, number, number]; // x z dist pitch yaw（LoL 坐标，度）
const CAMS: Record<string, Cam> = { overview: [6500, 6250, 15500, 84, -45], blue: [2350, 2350, 3300, 56, 0], bridge: [6500, 6300, 2600, 56, 0], red: [10350, 10250, 3300, 56, 0] };
async function frame(cam: Cam | null, dt = 1 / FPS) {
  await page.evaluate(([cam, dt]) => { const M = (window as any).__map; if (cam) M.lookAt(...cam); M.step(dt); }, [cam, dt] as const);
  await page.screenshot({ path: join(TMP, `f${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  if (n % 30 === 0) console.log('frames', n);
}
const ease = (t: number) => t * t * (3 - 2 * t);
const lerpCam = (a: Cam, b: Cam, t: number): Cam => a.map((v, i) => v + (b[i] - v) * ease(t)) as Cam;
async function hold(c: Cam, sec: number) { for (let i = 0; i < sec * FPS; i++) await frame(c); }
async function fly(a: Cam, b: Cam, sec: number, mark?: string) { if (mark) await page.evaluate(k => (window as any).__map.mark(k), mark); for (let i = 1; i <= sec * FPS; i++) await frame(lerpCam(a, b, i / (sec * FPS))); }

await page.evaluate(() => (window as any).__map.mark('overview'));
await hold(CAMS.overview, 2);
await fly(CAMS.overview, CAMS.blue, 3, 'blue');
await hold(CAMS.blue, 1);
await fly(CAMS.blue, CAMS.bridge, 2.5, 'bridge');
await hold(CAMS.bridge, 0.7);
// 右键寻路：伊泽瑞尔从蓝方阵中跑向桥的另一侧（屏幕上真实右键点击地面）
const d0 = await page.evaluate(() => (window as any).__map.demo());
const follow = async (sec: number, zoomTo = 1500) => { for (let i = 0; i < sec * FPS; i++) { const d = await page.evaluate(() => (window as any).__map.demo()); const cur = await page.evaluate(() => { const c = (window as any).__map.cam; return [c.dist]; });
  const dist = cur[0] + (zoomTo - cur[0]) * 0.08; await frame([d.pos[0], d.pos[1], dist, 56, 0]); } };
await page.mouse.click(W * 0.36, H * 0.70, { button: 'right' });
await follow(2.6);
await page.mouse.click(W * 0.62, H * 0.38, { button: 'right' });
await follow(2.2);
await page.keyboard.press('q'); await follow(1.2);
await page.keyboard.press('w'); await follow(1.2);
await page.keyboard.press('r'); await follow(1.6);
// 点 WebGL 按钮：可走区域叠加
const cam1 = await page.evaluate(() => { const M = (window as any).__map; const d = M.demo(); return [d.pos[0], d.pos[1], M.cam.dist, 56, 0]; }) as Cam;
await fly(cam1, CAMS.bridge, 1.2);
await page.mouse.click(134, 100 + 5 * 46 + 30 + 19); await hold(CAMS.bridge, 1.5);
await fly(CAMS.bridge, CAMS.overview, 2, 'overview'); await hold(CAMS.overview, 1.5);
await page.mouse.click(134, 100 + 5 * 46 + 30 + 19);
const brush = await page.evaluate(() => { const M = (window as any).__map; M.view('brush'); const c = M.cam; return [-c.target.x, c.target.z, c.dist, 56, 0]; }) as Cam;
await fly(CAMS.overview, brush, 2.5, 'brush'); await hold(brush, 1.2);
await fly(brush, CAMS.red, 3, 'red'); await hold(CAMS.red, 2);
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', join(OUT, 'M1_demo.mp4')]);
console.log('video ->', join(OUT, 'M1_demo.mp4'), n, 'frames');
