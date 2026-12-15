// M5 泛光加前/加后对照：同一页面、同一模拟时刻，先关泛光截一张、再开泛光 G.step(0) 重画同一帧截一张（不推进模拟），保证完全同一时刻。
// 用法：npx tsx tools/shots/m5_bloom.ts [用例过滤正则]   输出 /tmp/m5b/<用例>/{off,on}/%05d.jpg、<用例>.json（帧时间、日志）；视频用例另混声。
// 泛光参数：?bloomThr= 等走 URL（BLOOM_Q 环境变量，例 'bloomThr=0.8&bloomStr=0.9&bloomRad=0.55'），页面里 G.bloom.o 开关。
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
import { CASES, SETUP } from './m5_tower_scene';
const OUT = process.env.OUT ?? '/tmp/m5b'; mkdirSync(OUT, { recursive: true });
const FILTER = new RegExp(process.argv[2] ?? '.');
const BQ = process.env.BLOOM_Q ?? '';
type B = { id: string; url: string; setup: (G: (s: string) => Promise<any>) => Promise<void>; frames: number; pick?: number[]; video?: boolean };
const tower = (id: string, frames: number, pick: number[], video = false): B => {
  const c = CASES.find(c => c.id === id)!;
  return { id: `${id}${video ? '_video' : ''}`, url: 'champ=Teemo&fog=0&seed=5', frames, pick, video, setup: async G => { await G(SETUP(c)); for (let i = 0; i < 6; i++) await G('G.step(1/30)'); } };
};
const CS: B[] = [
  // ① 红塔满温（第 4 发以后，弹体约 5.1s 出手）② 蓝塔打小兵：挑出手后飞行中的帧
  tower('heat_red', 200, [160, 163, 166, 169, 196, 199]),
  tower('minion_blue', 60, [46, 49, 52]),
  // ③ 大乱斗普通团战：自动对局快进到双方 ≥3 人挤在 900 码内
  { id: 'aram_fight', url: 'champ=Jinx&autoplay&fog=0&seed=5', frames: 90, pick: [0, 30, 60, 89], setup: async G => {
    const t = await G(`(() => { const W = G.world; for (let k = 0; k < 600; k++) { G.ff(0.5); const cs = W.units.filter(u => u.kind === 'champion' && u.alive);
      for (const c of cs) { const nb = cs.filter(o => Math.hypot(o.x - c.x, o.z - c.z) < 900); if (nb.filter(o => o.team === 100).length >= 3 && nb.filter(o => o.team === 200).length >= 3) { G.cam.locked = false; G.cam.dist = 2300; G.lookAt(c.x, c.z); G.__fc = c; return W.time; } } } return -1; })()`);
    console.log('fight at', t); for (let i = 0; i < 4; i++) await G('G.step(1/30)'); } },
  // ④ 峡谷对线空画面：开局 70s（小兵未到线），中路镜头
  { id: 'rift_lane', url: 'map=map11&champ=Ahri&fog=0&seed=5', frames: 60, pick: [59], setup: async G => {
    await G(`(() => { G.ff(20); const W = G.world; const a = W.nexus[100], b = W.nexus[200]; G.cam.locked = false; G.cam.dist = 2300; G.lookAt(a.x * 0.6 + b.x * 0.4, a.z * 0.6 + b.z * 0.4); })()`); for (let i = 0; i < 4; i++) await G('G.step(1/30)'); } },
  // 红塔升温全程视频（16s，每帧关/开各一张）
  tower('heat_red', 480, [], true),
];
for (const c of CS) {
  if (!FILTER.test(c.id)) continue;
  if (existsSync(`${OUT}/${c.id}.json`) && !process.env.FORCE) { console.log('skip', c.id); continue; }
  const dir = `${OUT}/${c.id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(`${dir}/off`, { recursive: true }); mkdirSync(`${dir}/on`, { recursive: true });
  const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); await p.routeWebSocket(/.*/, () => {});
  const errs: string[] = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:4230/game.html?capture=1&${c.url}&bloom=0${BQ ? '&' + BQ : ''}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; return await eval(s); }, s);
  await G('G.idle()'); await G('G.svfx.ready'); await G('G.svfx.preload()');
  await c.setup(G);
  const opts = await G('({ ...G.bloom.o })');
  await G('G.bloom.o.enabled = true; G.step(0); G.bloom.o.enabled = false; G.step(0)'); // 预热：先编译泛光着色器，免得首帧计入帧时间
  const t0 = await audioT(G); let f = 0; const ft = { off: [] as number[], on: [] as number[] };
  // 帧时间：每帧 G.step 后 gl.finish()，关/开各测（开 = 同一帧再画一遍的整帧耗时，含场景+泛光）
  const tstep = (dt: number) => G(`(() => { const gl = G.bloom.renderer.getContext(); const t = performance.now(); G.step(${dt}); gl.finish(); return performance.now() - t; })()`);
  for (let i = 0; i < c.frames; i++) {
    await G('G.bloom.o.enabled = false'); ft.off.push(await tstep(1 / 30));
    const want = c.video || c.pick!.includes(i);
    if (want) await p.screenshot({ path: `${dir}/off/${String(c.video ? f : i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90, timeout: 180000 });
    await G('G.bloom.o.enabled = true'); const tOn = await tstep(0); await G('G.bloom.o.enabled = false'); const tOff0 = await tstep(0); ft.on.push(tOn - tOff0); // 泛光增量 = 同帧 开 - 关
    if (want) { await G('G.bloom.o.enabled = true; G.step(0)'); await p.screenshot({ path: `${dir}/on/${String(c.video ? f : i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90, timeout: 180000 }); await G('G.bloom.o.enabled = false'); }
    if (c.video) f++;
  }
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(2); };
  const info: any = { case: c.id, url: c.url, bloom: opts, frames: c.frames, frameMsOff: med(ft.off), bloomExtraMs: med(ft.on), errs, missing: await G('[...G.svfx.missing]') };
  if (c.video) {
    for (const k of ['off', 'on']) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/${k}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', `${dir}/${k}.silent.mp4`]);
    for (const k of ['off', 'on']) info['mix_' + k] = (await muxAudio(G, `${dir}/${k}.silent.mp4`, `${dir}/${k}.mp4`, t0, f)).mix;
  }
  writeFileSync(`${OUT}/${c.id}.json`, JSON.stringify(info, null, 1));
  console.log(c.id, 'frameMsOff', info.frameMsOff, 'bloomExtraMs', info.bloomExtraMs, 'errs', errs.length);
  await b.close();
}
