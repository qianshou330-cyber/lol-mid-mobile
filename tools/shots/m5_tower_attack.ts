// M5 防御塔攻击特效对照录屏：每个用例单独开页（?fx=old 旧简化精灵 / 默认原版定义），截图模式逐帧步进，按 AudioSys 日志离线混原版声音。
// 场景都用「钉住」单位控制（每个模拟步后把单位放回原位、血量回满），不改模拟代码：
//   minion_blue：蓝方外塔打红方小兵（3 个，钉在塔前）；heat_red：红方外塔打玩家提莫（开局 ~0s，没小兵），完整升温；champ_blue：蓝方外塔打红方英雄。
// 用法：npx tsx tools/shots/m5_tower_attack.ts [用例过滤正则]；输出 /tmp/m5t/<用例>_<old|new>.mp4（带声）+ .json（特效/声音日志）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = '/tmp/m5t'; mkdirSync(OUT, { recursive: true });
const FILTER = new RegExp(process.argv[2] ?? '.');
import { CASES, SETUP } from './m5_tower_scene';
for (const c of CASES) for (const fx of ['old', 'new'] as const) {
  const id = `${c.id}_${fx}`; if (!FILTER.test(id)) continue;
  if (existsSync(`${OUT}/${id}.mp4`) && !process.env.FORCE) { console.log('skip', id); continue; } // nohup 中断后可续
  const dir = `${OUT}/${id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:4230/game.html?capture=1&champ=Teemo&fog=0&seed=5${fx === 'old' ? '&fx=old' : ''}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); if (fx === 'new') await G('G.svfx.preload()');
  const info0 = await G(SETUP(c));
  for (let i = 0; i < 6; i++) await G('G.step(1/30)'); // 预热（塔要先选目标）
  const t0 = await audioT(G); const w0 = await G('G.world.time'); let f = 0;
  for (let i = 0; i < c.dur * 30; i++) { await G('G.step(1/30)'); await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 }); }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', vid]);
  const r = await muxAudio(G, vid, `${OUT}/${id}.mp4`, t0, f);
  const info = { case: c, fx, setup: info0, frames: f, t0, w0, shots: await G(`G.__shots.filter(e => e.t >= ${w0}).map(e => ({ ...e, t: +(e.t - ${w0}).toFixed(3) }))`), tfx: await G('G.tfx ? G.tfx.log : null'), missing: await G('[...G.svfx.missing]'), sfxMissing: await G('G.sfxMissing()'),
    audio: await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(3), url: e.url, off: e.off, gain: e.gain }))`), errs, mix: r.mix };
  writeFileSync(`${OUT}/${id}.json`, JSON.stringify(info, null, 1));
  console.log(id, f, 'frames; missing', info.missing.length, 'errs', errs.length);
  await b.close(); rmSync(vid, { force: true }); // 帧图留着做关键帧对照
}
