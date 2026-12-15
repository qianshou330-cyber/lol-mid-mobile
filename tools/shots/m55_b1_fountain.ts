// M5.5 第 1 批：泉水激光 + 泉水回复对照录屏（峡谷 Map11）。每个用例单独开页：?fx=old（第 1 批之前的画面：泉水塔没有原版光束 / 命中特效）与默认（新）。
// 场景：蓝方泉水塔，蓝方玩家（残血 10%、蓝量 10%）站在泉水里，红方一个英雄钉在塔前 650 单位处（每个模拟步后放回原位、血量回满，不改伤害数值）。
// 其余英雄每步送回各自基地，避免 AI 走进来。逐帧步进，按 AudioSys 日志离线混原版声音。
// 用法：npx tsx tools/shots/m55_b1_fountain.ts [输出目录] [端口=4231]；输出 <目录>/fountain_{old,new}.mp4（带声）+ .json（特效 / 声音日志）+ 关键帧
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.5/batch1'; const PORT = process.argv[3] ?? '4231'; const DUR = Number(process.env.DUR ?? 12);
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const SETUP = `(() => {
  const W = G.world; const sh = W.shrine[100]; const P = G.player; const foe = W.units.find(u => u.kind === 'champion' && u.team === 200);
  const dir = Math.atan2(W.nexus[200].z - sh.z, W.nexus[200].x - sh.x);
  const pins = []; const pin = (u, x, z, o = {}) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; pins.push({ u, x, z, ...o }); };
  for (const u of W.champions()) { if (u === P || u === foe) continue; const n = W.nexus[u.team]; pin(u, n.x + (u.team === 100 ? -300 : 300), n.z, { far: true }); }
  pin(P, sh.x + (P.spawn?.[0] - sh.x) * 0.6, sh.z + (P.spawn?.[1] - sh.z) * 0.6); P.hp = P.maxHp * 0.1; P.mp = P.maxMp * 0.1;
  foe.maxHp = 20000; foe.hp = 20000; // 演示用：德莱厄斯血量放大，泉水塔每发 999 真实伤害（数值未改）打不死，才能连续出光束 / 命中
  pin(foe, sh.x + Math.cos(dir) * 650 - Math.sin(dir) * 150, sh.z + Math.sin(dir) * 650 + Math.cos(dir) * 150, { hp: true });
  const st = W.step.bind(W);
  W.step = (dt, th) => { for (const q of pins) { if (q.far) q.u.target = null; } st(dt, th); for (const q of pins) { q.u.x = q.x; q.u.z = q.z; q.u.path = []; q.u.dest = null; if (q.hp && q.u.alive) q.u.hp = q.u.maxHp; if (q.far) { q.u.hp = q.u.maxHp; } if (q.u === P) { q.u.path = []; } } };
  G.cam.locked = false; G.cam.dist = Number(globalThis.__camDist ?? 1900); const mx = sh.x + Math.cos(dir) * 300, mz = sh.z + Math.sin(dir) * 300; G.lookAt(mx, mz);
  return { shrine: [sh.x, sh.z], player: [P.x, P.z], foe: [foe.x, foe.z], foeName: foe.name, playerName: P.name, hp0: P.hp, maxHp: P.maxHp };
})()`;
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const fx of (process.env.ONLY ? [process.env.ONLY] : ['old', 'new']) as ('old' | 'new')[]) {
  const id = `fountain_${fx}`; const dir = `/tmp/m55b1/${id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Lux&fog=0&seed=5&blue=Garen,Ahri,Lux,Jinx,Thresh&red=Darius,Annie,Ashe,Caitlyn,Braum${fx === 'old' ? '&fx=old' : ''}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); if (fx === 'new') { await G('G.svfx.preload()'); await G('G.ffx && G.ffx.ready'); }
  const info0 = await G(SETUP);
  // 录音窗口从第一步就开始（光束在第一步就建立，激光 cast / 循环声要进混音）；录像也从第一步开始
  const t0 = await audioT(G); const w0 = await G('G.world.time'); let f = 0; const trace: any[] = [];
  for (let i = 0; i < DUR * 30; i++) {
    await G('G.step(1/30)'); await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
    if (i % 15 === 0) trace.push({ t: +((i / 30)).toFixed(2), ...(await G('(() => ({ hp: Math.round(G.player.hp), maxHp: Math.round(G.player.maxHp), mp: Math.round(G.player.mp), maxMp: Math.round(G.player.maxMp), canShop: G.world.canShop(G.player), target: G.world.shrine[100].target?.name ?? null }))()')) });
  }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', vid]);
  const r = await muxAudio(G, vid, `/tmp/m55b1/${id}.mp4`, t0, f);
  writeFileSync(`/tmp/m55b1/${id}.json`, JSON.stringify({ fx, setup: info0, frames: f, t0, w0, trace, ffx: await G('G.ffx ? G.ffx.log : null'), missing: await G('[...G.svfx.missing]'), sfxMissing: await G('[...window.__audio.missing]'),
    audio: await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(3), url: e.url, gain: e.gain, loop: e.loop }))`), errs, mix: r.mix }, null, 1));
  console.log(id, f, 'frames; errs', errs.length, errs.slice(0, 3)); await p.close();
}
await b.close();
