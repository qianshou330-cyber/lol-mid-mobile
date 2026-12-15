// M5 水晶爆炸扭曲（distort_in / distort）对比录屏：完整 8 秒死亡时间线（nexusSkip=0），截图模式逐帧步进 + 离线混原版声音。
// 用法：npx tsx tools/shots/m5_distortion.ts <标签 old|new> [端口=4230] [输出目录=/tmp/m5d] [用例过滤正则]
// 输出 <目录>/<标签>_nexus_<red|blue>.mp4（带声）+ .json。旧版对照用 git worktree 起在另一个端口。
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const TAG = process.argv[2] ?? 'new'; const PORT = process.argv[3] ?? '4230'; const OUT = process.argv[4] ?? '/tmp/m5d';
const FILTER = new RegExp(process.argv[5] ?? '.'); mkdirSync(OUT, { recursive: true });
const PRE = 0.5, DUR = 8.6;
for (const team of [200, 100] as const) {
  const id = `${TAG}_nexus_${team === 100 ? 'blue' : 'red'}`; if (!FILTER.test(id)) continue;
  const dir = `${OUT}/${id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${PORT}/game.html?capture=1&champ=Jinx&autoplay&fog=0&seed=5&nexusSkip=0`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); await G('G.svfx.preload()'); await G('G.OUTRO.slowDur = 6.2'); // 胜负字样推迟到爆炸之后
  await G(`G.lookNexus(${team})`);
  for (let i = 0; i < 30; i++) await G('G.step(1/30)');
  const t0 = await audioT(G); let f = 0;
  const shot = async () => { await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.png` }); };
  for (let i = 0; i < PRE * 30; i++) { await G('G.step(1/30)'); await shot(); }
  await G(`G.destroy('nexus', ${team})`);
  for (let i = 0; i < DUR * 30; i++) { await G('G.step(1/30)'); await shot(); }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', vid]);
  const r = await muxAudio(G, vid, `${OUT}/${id}.mp4`, t0, f);
  writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ id, port: PORT, pre: PRE, frames: f, t0, errs, mix: r.mix, svfx: await G('G.svfx.log') }, null, 1));
  console.log(id, f, 'frames, errs', errs.length);
  await b.close(); rmSync(vid, { force: true }); // 逐帧 png 留着（对比图直接取原帧）
}
