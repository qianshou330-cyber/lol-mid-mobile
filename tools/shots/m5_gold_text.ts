// M5 金币飘字录屏：127.0.0.1:4232，大乱斗补刀（单次 + 连续合并）。不碰 4230/4231。
// 用法: npx vite --host 127.0.0.1 --port 4232 --strictPort && npx tsx tools/shots/m5_gold_text.ts
import { chromium, type Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/gold_text';
const W = 1280, H = 720, FPS = 30;
const TMP = '/tmp/aram3d_gold_text_frames';
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, 'keyframes'), { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page: Page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:4232/game.html?champ=Ezreal&map=map12&capture=1&fog=0&t=70&seed=1&autoplay=1');
await page.waitForFunction(() => (window as any).__game, null, { timeout: 180000 });
await page.evaluate(() => (window as any).__game.ready);
await page.evaluate(() => (window as any).__game.idle());
const G = (code: string) => page.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);

let n = 0;
const keys: { name: string; frame: number }[] = [];
async function frame(pre = '') {
  await G(`${pre};G.step(${1 / FPS})`);
  await page.screenshot({ path: join(TMP, `f${String(n).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  n++;
  if (n % 30 === 0) console.log('frames', n, 't=', await G('G.world.time'));
}
async function hold(sec: number, pre = '') { for (let i = 0; i < Math.round(sec * FPS); i++) await frame(pre); }
async function frameFlush() {
  await G(`G.step(${1 / FPS})`);
  await flush();
  await page.screenshot({ path: join(TMP, `f${String(n).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  n++;
}
// troika SDF 在 idle 后才就绪，但须再 step(0) 重绘一次，否则截到的是文字生成前的画布（HUD/飘字都会差一帧）
async function flush() {
  await page.evaluate(() => (window as any).__game.idle());
  await G('G.step(0)');
  await page.evaluate(() => (window as any).__game.idle());
}
async function snap(name: string) {
  await flush();
  const p = join(OUT, 'keyframes', name + '.png');
  await page.screenshot({ path: p, type: 'png' });
  keys.push({ name, frame: n });
  console.log('keyframe', name, 'frame', n);
}

// 等第一波兵线并镜头对准交战处
await G(`(() => {
  const w = G.world, P = G.player;
  P.controlled = true;
  G.cam.locked = false;
  const ms = w.units.filter(u => u.kind === 'minion' && u.alive);
  if (ms.length) {
    const x = ms.reduce((s, u) => s + u.x, 0) / ms.length, z = ms.reduce((s, u) => s + u.z, 0) / ms.length;
    G.lookAt(x, z); G.cam.dist = 1600;
  }
})()`);
await page.evaluate(() => (window as any).__game.idle());
await hold(0.4);

async function nearestEnemyMinion() {
  return G(`(() => {
    const w = G.world, P = G.player;
    const ms = w.units.filter(u => u.kind === 'minion' && u.alive && u.team !== P.team)
      .sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
    const m = ms[0]; if (!m) return null;
    return { id: m.id, x: m.x, z: m.z, gold: m.rec.gold, sub: m.sub, name: m.name };
  })()`) as Promise<{ id: number; x: number; z: number; gold: number; sub: string; name: string } | null>;
}
async function lastHit(id: number) {
  return G(`(() => {
    const w = G.world, P = G.player;
    const m = w.units.find(u => u.id === ${id} && u.alive);
    if (!m) return false;
    G.cam.locked = false; G.lookAt(m.x, m.z);
    w.kill(m, P);
    return true;
  })()`);
}

// 1) 单次补刀，录完整 0.95s 生命周期 + 一点余量
const a = await nearestEnemyMinion();
console.log('first minion', a);
if (!a) throw new Error('no enemy minion at t=70');
await lastHit(a.id);
await frameFlush();
await snap('t_0_spawn');
await hold(0.15); await snap('t_0.15_rise');
await hold(0.25); await snap('t_0.40_rise');
await hold(0.30); await snap('t_0.70_fade_start');
await hold(0.15); await snap('t_0.85_fading');
await hold(0.20); await snap('t_1.05_gone');

// 2) 连续补刀合并：0.15s 间隔打 3 只
const killed: number[] = [];
for (let i = 0; i < 3; i++) {
  const m = await nearestEnemyMinion();
  console.log('merge hit', i, m);
  if (!m) break;
  await lastHit(m.id);
  killed.push(m.gold ?? 0);
  if (i === 0) { await frameFlush(); await snap('merge_1'); }
  if (i === 1) { await hold(0.05); await snap('merge_2'); }
  if (i === 2) { await hold(0.08); await snap('merge_3'); }
  if (i < 2) await hold(0.15);
}
await hold(0.35); await snap('merge_mid');
await hold(0.55); await snap('merge_fade');
await hold(0.3);

await browser.close();

// 放大关键帧：裁出画面中下部偏中（飘字大致在小兵上方）
const crop = (src: string, dst: string) => {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', 'crop=640:400:320:80,scale=1280:800:flags=lanczos', dst]);
};
for (const k of ['t_0_spawn', 't_0.40_rise', 't_0.70_fade_start', 'merge_3']) {
  const src = join(OUT, 'keyframes', k + '.png');
  crop(src, join(OUT, 'keyframes', k + '_zoom.png'));
}

execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart',
  join(OUT, 'gold_text_lasthit.mp4')]);
writeFileSync(join(OUT, 'keyframes', 'index.json'), JSON.stringify({ keys, frames: n, killed }, null, 2));
console.log('video ->', join(OUT, 'gold_text_lasthit.mp4'), n, 'frames');
