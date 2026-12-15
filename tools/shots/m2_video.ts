// M2 录屏：逐帧（30fps）驱动 /game.html?capture=1，选英雄 → 手动右键移动/放技能 → 交给 AI 打完整局（中间快进）→ 结算，ffmpeg 编码 mp4。
// 用法: npm run dev（另开） && npx tsx tools/shots/m2_video.ts [输出目录]
import { chromium, type Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M2';
const W = 1280, H = 720, FPS = 30; const TMP = '/tmp/m2_video_frames';
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page: Page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:4230/game.html?capture=1');
await page.waitForFunction(() => (window as any).__game, null, { timeout: 120000 }); await page.evaluate(() => (window as any).__game.ready);
await page.evaluate(() => (window as any).__game.idle());
const G = (code: string) => page.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, code);
let n = 0;
async function frame(pre = '') { await G(`${pre};G.step(${1 / FPS})`); await page.screenshot({ path: join(TMP, `f${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 }); if (n % 60 === 0) console.log('frames', n); }
async function hold(sec: number, pre = '') { for (let i = 0; i < sec * FPS; i++) await frame(pre); }
const ff = (sec: number) => G(`G.ff(${sec})`);
const lookMinions = `(() => { const w = G.world; const m = w.units.filter(u => u.kind === 'minion' && u.alive); if (!m.length) return; const x = m.reduce((s, u) => s + u.x, 0) / m.length, z = m.reduce((s, u) => s + u.z, 0) / m.length; G.cam.locked = false; G.lookAt(x, z); })()`;

// 1) 选英雄：点伊泽瑞尔（中间卡）→ 开局
await hold(1.2);
await page.mouse.click(W / 2, H / 2 - 30); await hold(1.0);
await page.mouse.click(W / 2, H / 2 + 175); // 锁定
// 选英雄后等进入对局
for (let i = 0; i < 600 && !(await G('!!G.world && !!G.player')); i++) await page.waitForTimeout(100);
await G('G.idle()');
// 2) 手动操作：右键移动 + Q/W 朝鼠标方向
await hold(1.0);
await page.mouse.click(W * 0.68, H * 0.32, { button: 'right' }); await hold(1.6);
await page.mouse.click(W * 0.72, H * 0.30, { button: 'right' }); await hold(1.4);
await page.mouse.move(W * 0.75, H * 0.25); await page.keyboard.press('q'); await hold(1.0);
await page.keyboard.press('w'); await hold(1.0);
await page.mouse.click(W * 0.70, H * 0.30, { button: 'right' }); await hold(1.2);
// 3) 交给 AI（录屏无人值守），快进到第一波兵线交汇
await G('G.player.controlled = false');
await ff(58); await hold(0.2, lookMinions); await hold(5, lookMinions);
// 4) 团战：等到玩家附近有敌方英雄
for (let i = 0; i < 1200; i++) { await G('G.step(1/30)'); if (await G(`(() => { const w = G.world, P = G.player; return P.alive && w.champions(200).filter(c => c.alive && Math.hypot(c.x - P.x, c.z - P.z) < 900).length >= 2; })()`)) break; }
await G('G.cam.locked = true'); await hold(8);
// 5) 防御塔仇恨
for (let i = 0; i < 2400; i++) { await ff(0.5); const ok = await G(`!!G.world.units.find(u => u.kind === 'turret' && u.alive && u.target && u.target.kind === 'champion' && u.sub !== 'shrine')`); if (ok) break; }
await hold(5, `(() => { const t = G.world.units.find(u => u.kind === 'turret' && u.alive && u.target && u.sub !== 'shrine'); if (t) { G.cam.locked = false; G.lookAt((t.x + (t.target?.x ?? t.x)) / 2, (t.z + (t.target?.z ?? t.z)) / 2); } })()`);
// 6) 计分板 + 商店一闪
await G('G.cam.locked = true; G.scoreboard(true)'); await hold(1.5); await G('G.scoreboard(false); G.shop(true)'); await hold(1.5); await G('G.shop(false)');
// 7) 中后期推进
for (let i = 0; i < 3000; i++) { await ff(1); const k = await G(`G.world.units.filter(u => u.isStructure && !u.alive).length`); if ((k as number) >= 3 || (await G('!!G.world.winner'))) break; }
await G('G.cam.locked = true'); await hold(8);
// 8) 推到水晶：最后 6 秒前停下实时录
for (let i = 0; i < 4000 && !(await G('!!G.world.winner')); i++) {
  const nx = await G(`(() => { const nx = G.world.units.find(u => u.kind === 'nexus' && u.alive && u.hp < u.maxHp * 0.35); if (nx) { G.cam.locked = false; G.lookAt(nx.x, nx.z); } return !!nx; })()`);
  if (nx) { await hold(1 / FPS); } else await ff(1);
}
await hold(3);
await hold(4);
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(TMP, 'f%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'medium', '-movflags', '+faststart', join(OUT, 'M2_demo.mp4')]);
console.log('video ->', join(OUT, 'M2_demo.mp4'), n, 'frames');
