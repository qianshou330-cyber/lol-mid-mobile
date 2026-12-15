// M3 水晶爆炸演出：蓝方/红方各录一段（逐帧步进，30fps），并截关键帧、废墟、VICTORY/DEFEAT。
// 用法：npx tsx tools/shots/m3_nexus.ts [输出目录]   （需 dev server 在 127.0.0.1:4230）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M3/nexus_death';
const TMP = '/tmp/m3_nexus_frames';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pad = (n: number) => String(n).padStart(4, '0');
// 玩家在蓝方（100）：红方水晶爆 = VICTORY，蓝方水晶爆 = DEFEAT
for (const [team, tag] of [[200, 'red'], [100, 'blue']] as const) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {}); // 同事在改代码：挡掉 Vite HMR，免得中途整页重载
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto('http://127.0.0.1:4230/game.html?capture=1&champ=Ezreal&autoplay&fog=0');
  await p.waitForFunction(() => (window as any).__game); await p.evaluate(() => (window as any).__game.ready);
  const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
  const step = (n: number) => G(`for (let i = 0; i < ${n}; i++) G.step(1/30)`);
  await G('G.ff(3)'); await G('G.idle()');
  const look = (kind: string) => G(`(() => { const u = G.world.units.find(u => u.kind === '${kind}' && u.team === ${team} && !u.alive); G.cam.locked = false; G.cam.dist = 1500; G.lookAt(u.x, u.z); })()`);
  // 塔：无原版 death 动画，直接换原版碎石子网格 + 爆炸粒子
  await G(`G.destroy('turret', ${team}, 0)`); await look('turret');
  await step(8); await p.screenshot({ path: `${OUT}/${tag}_turret_collapse.png` });
  await step(90); await p.screenshot({ path: `${OUT}/${tag}_turret_ruin.png` });
  // 水晶枢纽：原版 death 动画 → destroyed 网格
  await G(`G.destroy('inhibitor', ${team}, 0)`); await look('inhibitor');
  await step(90); await p.screenshot({ path: `${OUT}/${tag}_inhibitor_ruin.png` });
  // 水晶：录屏（从拆水晶前 1 秒开始，镜头在玩家身上）
  await G('G.cam.locked = true'); await step(15);
  const dir = `${TMP}/${tag}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  let f = 0; const shot = () => p.screenshot({ path: `${dir}/${pad(f++)}.jpg`, type: 'jpeg', quality: 92 });
  for (let i = 0; i < 20; i++) { await step(1); await shot(); }
  await G(`G.destroy('nexus', ${team})`);
  const keys: Record<number, string> = { 28: 'k1_charge', 40: 'k2_charge', 52: 'k3_burst', 62: 'k4_burst', 80: 'k5_smoke', 100: 'k6_settle', 130: 'k7_banner', 185: 'k8_banner_ruin' };
  for (let i = 0; i < 30 * 8.5; i++) {
    await step(1); await shot();
    if (keys[i]) await p.screenshot({ path: `${OUT}/${tag}_nexus_${keys[i]}.png` });
    if (i === 150) await p.screenshot({ path: `${OUT}/${tag === 'red' ? 'VICTORY' : 'DEFEAT'}.png` });
  }
  await p.screenshot({ path: `${OUT}/${tag}_postgame.png` });
  // 废墟：收起结算界面，镜头对准被推掉的水晶
  await G(`G.peek(); G.lookNexus(${team})`); await step(20); await p.screenshot({ path: `${OUT}/${tag}_nexus_ruin.png` });
  console.log(tag, JSON.stringify(await G('({ sfxMissing: G.sfxMissing(), missing: G.missing, phase: G.state.phase })')));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%04d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', `${OUT}/${tag}_nexus_${tag === 'red' ? 'victory' : 'defeat'}.mp4`]);
  await p.close();
}
await b.close();
