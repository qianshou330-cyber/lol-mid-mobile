// M5.5 第 2 批：玩家回城录屏（峡谷 Map11）。两个用例各开一页：
//   full      ：按 B → 起手 0.5 秒 → 引导 8 秒 → 瞬移回泉水（到达特效 / 声音）；
//   interrupt ：按 B，4 秒后下达移动命令（打断 1）；再按 B，3 秒后受到一发伤害（打断 2）。
// 玩家 = 蓝方拉克丝，放在中路；其余英雄每步钉回各自基地（避免 AI 走过来）；游戏开局不久，还没有兵线刷出来。
// 按键走真实键盘入口（B）；「移动」走 W.cmdMove（与右键同一个入口），「受伤」是演示用的一次 W.damage（数值与原版无关，只为触发打断）。
// 逐帧步进，按 AudioSys 日志离线混原版声音。
// 用法：npx tsx tools/shots/m55_b2_recall.ts [输出目录] [端口=4231]；ONLY=full|interrupt；输出 /tmp/m55b2/recall_<case>.mp4（带声）+ .json（事件 / 特效 / 声音日志）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const PORT = process.argv[3] ?? '4231'; const DUR = Number(process.env.DUR ?? 12);
mkdirSync('/tmp/m55b2', { recursive: true });
const SETUP = `(() => {
  const W = G.world; const P = G.player; const pins = [];
  const pin = (u, x, z) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; pins.push({ u, x, z }); };
  for (const u of W.champions()) { if (u === P) continue; const n = W.nexus[u.team]; pin(u, n.x + (u.team === 100 ? -300 : 300), n.z); }
  const [mx, mz] = W.lanePoint(0.5, 100); P.x = P.px = mx; P.z = P.pz = mz; P.path = []; P.dest = null; P.target = null;
  const st = W.step.bind(W); W.step = (dt, th) => { for (const q of pins) q.u.target = null; st(dt, th); for (const q of pins) { q.u.x = q.x; q.u.z = q.z; q.u.path = []; q.u.dest = null; q.u.hp = q.u.maxHp; } };
  G.cam.locked = true; G.cam.dist = 1500; G.lookAt(P.x, P.z);
  return { player: [P.x, P.z], spawn: P.spawn, name: P.name };
})()`;
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const cs of (process.env.ONLY ? [process.env.ONLY] : ['full', 'interrupt']) as ('full' | 'interrupt')[]) {
  const id = `recall_${cs}`; const dir = `/tmp/m55b2/${id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=Lux&fog=0&seed=5&blue=Garen,Ahri,Lux,Jinx,Thresh&red=Darius,Annie,Ashe,Caitlyn,Braum`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); await G('G.svfx.preload()'); await G('G.rfx && G.rfx.ready');
  const info0 = await G(SETUP);
  const t0 = await audioT(G); let f = 0; const trace: any[] = [];
  // 事件日志：包一层 W.step，把 recall 事件连同世界时间记下来（只读）
  await G(`(() => { const W = G.world; globalThis.__rlog = []; const st = W.step.bind(W); W.step = (dt, th) => { st(dt, th); for (const e of W.events) if (e.t === 'recall') globalThis.__rlog.push({ t: +W.time.toFixed(3), ev: e.ev, reason: e.reason, phase: e.phase, left: e.left === undefined ? undefined : +e.left.toFixed(2), x: Math.round(e.x), z: Math.round(e.z) }); }; })()`);
  const acts: Record<number, () => Promise<void>> = {};
  const press = async () => { await p.keyboard.press('b'); };
  if (cs === 'full') acts[15] = press; // 0.5 秒时按 B
  else {
    acts[15] = press;                                                              // 0.5s 按 B
    acts[135] = () => G('G.world.cmdMove(G.player, G.player.x + 600, G.player.z - 300)') as any; // 4.5s 下达移动命令 → 打断 1
    acts[195] = press;                                                             // 6.5s 再按 B
    acts[285] = () => G('G.world.damage(G.world.champions(200)[0], G.player, 80, "physical")') as any; // 9.5s 受伤 → 打断 2
  }
  for (let i = 0; i < DUR * 30; i++) {
    if (acts[i]) await acts[i]();
    await G('G.step(1/30)'); await p.screenshot({ path: `${dir}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
    if (i % 15 === 0) trace.push({ t: +(i / 30).toFixed(2), ...(await G('(() => { const P = G.player, W = G.world; const s = W.recall.state(P); return { pos: [Math.round(P.x), Math.round(P.z)], recall: s ? { phase: s.phase, left: +(s.endAt - W.time).toFixed(2) } : null, canShop: W.canShop(P) }; })()')) });
  }
  const vid = `${dir}.silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', vid]);
  const r = await muxAudio(G, vid, `/tmp/m55b2/${id}.mp4`, t0, f);
  writeFileSync(`/tmp/m55b2/${id}.json`, JSON.stringify({ case: cs, setup: info0, frames: f, t0, trace, recall: await G('globalThis.__rlog'), rfx: await G('G.rfx ? G.rfx.log : null'), missing: await G('[...G.svfx.missing]'), sfxMissing: await G('[...window.__audio.missing]'),
    audio: await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(3), url: e.url, gain: e.gain, loop: e.loop }))`), errs, mix: r.mix }, null, 1));
  console.log(id, f, 'frames; errs', errs.length, errs.slice(0, 3)); await p.close();
}
await b.close();
