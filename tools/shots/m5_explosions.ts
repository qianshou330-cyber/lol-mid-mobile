// M5 建筑爆炸对比录屏：每个用例单独开页（?fx=old 旧简化粒子 / 默认原版定义），截图模式逐帧步进，按 AudioSys 日志离线混原版声音。
// 用法：npx tsx tools/shots/m5_explosions.ts [用例过滤正则]；输出 /tmp/m5x/<用例>.mp4（带声）+ <用例>.json（特效/声音日志）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = '/tmp/m5x'; mkdirSync(OUT, { recursive: true });
const FILTER = new RegExp(process.argv[2] ?? '.');
type Case = { id: string; kind: 'nexus' | 'inhibitor' | 'turret'; team: 100 | 200; fx: 'old' | 'new'; dur: number; extra?: string; setup?: string };
const cases: Case[] = [];
for (const kind of ['nexus', 'inhibitor', 'turret'] as const) for (const team of [100, 200] as const) for (const fx of ['old', 'new'] as const)
  cases.push({ id: `${kind}_${team === 100 ? 'blue' : 'red'}_${fx}`, kind, team, fx, dur: kind === 'nexus' ? 6.5 : 5.5 });
// 红方水晶完整 8 秒时间线（不跳片头），与原版录像并排对时
cases.push({ id: 'nexus_red_new_full', kind: 'nexus', team: 200, fx: 'new', dur: 8.6, extra: '&nexusSkip=0', setup: 'G.OUTRO.slowDur = 6.2' }); // 字样推迟到爆炸之后，不挡对照
const PRE = 0.5;
for (const c of cases) {
  if (!FILTER.test(c.id)) continue;
  if (existsSync(`${OUT}/${c.id}.mp4`) && !process.env.FORCE) { console.log('skip', c.id); continue; } // nohup 中断后可续
  const dir = `${OUT}/${c.id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:4230/game.html?capture=1&champ=Jinx&autoplay&fog=0&seed=5${c.fx === 'old' ? '&fx=old' : ''}${c.extra ?? ''}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); if (c.fx === 'new') await G('G.svfx.preload()');
  if (c.setup) await G(c.setup);
  if (c.kind === 'nexus') await G(`G.lookNexus(${c.team})`);
  else await G(`(() => { const u = G.world.units.find(u => u.kind === '${c.kind}' && u.team === ${c.team} && u.alive && u.sub !== 'shrine'); G.cam.locked = false; G.cam.dist = 1500; G.lookAt(u.x, u.z); })()`);
  for (let i = 0; i < 30; i++) await G('G.step(1/30)'); // 预热贴图
  const t0 = await audioT(G); let f = 0;
  const shot = async () => { await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 }); };
  for (let i = 0; i < PRE * 30; i++) { await G('G.step(1/30)'); await shot(); }
  await G(c.kind === 'nexus' ? `G.destroy('nexus', ${c.team})` : `G.destroy('${c.kind}', ${c.team}, 0)`);
  for (let i = 0; i < c.dur * 30; i++) { await G('G.step(1/30)'); await shot(); }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', vid]);
  const r = await muxAudio(G, vid, `${OUT}/${c.id}.mp4`, t0, f);
  const info = { case: c, pre: PRE, frames: f, t0, svfx: await G('G.svfx.log'), missing: await G('[...G.svfx.missing]'), sfxMissing: await G('G.sfxMissing()'),
    audio: await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(3), url: e.url, off: e.off, gain: e.gain }))`), errs, mix: r.mix };
  writeFileSync(`${OUT}/${c.id}.json`, JSON.stringify(info, null, 1));
  console.log(c.id, f, 'frames; missing', info.missing.length, 'errs', errs.length);
  await b.close(); rmSync(dir, { recursive: true, force: true }); rmSync(vid, { force: true });
}
