// gap vfx_aim 性能读数：同一场景下 vfxaim=0（旧）vs 开（新）的 draw calls / 三角面 / 每帧 step 墙钟毫秒（SwiftShader 软件渲染，只作相对参考；真机未核实）。
// 场景：Q 瞄准态 / E 瞄准态 / R 光束发射中（拉克丝，三个敌人在射程内）。用法：PORT=4269 OUT=文件.json npx tsx tools/shots/vfx_aim_perf.ts
import { writeFileSync } from 'node:fs';
import { openGame } from './vfx_aim_lib';
const PORT = process.env.PORT ?? '4269', OUT = process.env.OUT ?? '/tmp/vfx_aim_perf.json', MOBILE = process.env.MOBILE === '1';
const res: any = {};
for (const [tag, q] of [['old', '&vfxaim=0'], ['new', '']] as [string, string][]) {
  const S = await openGame(`http://127.0.0.1:${PORT}/game.html?map=map11&champ=Lux&blue=Lux,Garen,LeeSin,Jinx,Braum&red=Darius,XinZhao,Ahri,Caitlyn,Soraka&seed=1&capture&touch=${MOBILE ? 1 : 0}${q}`, MOBILE ? { mobile: true, dpr: 1.5 } : {}); const { p, G } = S;
  await G('G.ff(3)');
  await G(`(() => { const W = G.world, P = G.player; G.fog(false);
    for (const u of W.units) if (!u.isStructure && u.alive && u.kind === 'champion') { const b = u.team === 100 ? 600 : 14000; u.x = u.px = b; u.z = u.pz = b; u.path = []; u.dest = null; }
    P.x = P.px = 7000; P.z = P.pz = 7000; P.level = 11; P.spells.forEach((s, i) => { s.rank = i === 3 ? 2 : 4; s.cd = 0; }); P.mp = P.maxMp = 3000;
    W.units.filter(u => u.kind === 'champion' && u.team !== P.team).slice(0, 3).forEach((e, i) => { e.x = e.px = 7700 + i * 140; e.z = e.pz = 7350 - i * 200; e.path = []; e.dest = null; });
    G.cam.locked = false; G.cam.dist = 2000; G.lookAt(7350, 7150); G.speed(1); return 0; })()`);
  const meas = async (n: number) => { const t0 = Date.now(); let calls = 0, tris = 0; for (let i = 0; i < n; i++) { await G('(G.step(1/30), 0)'); const f = await G('G.info()'); calls = Math.max(calls, f.calls); tris = Math.max(tris, f.tris); } return { msPerFrame: +((Date.now() - t0) / n).toFixed(0), maxCalls: calls, maxTris: tris }; };
  const r: any = {}; r.idle = await meas(10);
  const scr = async (x: number, z: number) => (await G(`G.worldToScreen(${x}, ${z}, 0)`)) as { x: number; y: number };
  let s = await scr(7900, 7300);
  if (!MOBILE) {
    await p.mouse.move(s.x, s.y); await p.keyboard.press('q'); r.q_aim = await meas(10); await p.mouse.click(5, 5, { button: 'right' });
    await p.keyboard.press('e'); r.e_aim = await meas(10); await p.mouse.click(5, 5, { button: 'right' });
    await p.keyboard.press('r'); await meas(3); await p.mouse.click(s.x, s.y); r.r_fire = await meas(30);
  }
  r.pools = await G('(() => { const v = G.vfxAim(); return v.fx ? { cap: v.fx.cap, total: v.fx.stats, efk: v.efk && v.efk.info() } : null; })()');
  res[tag] = r; await S.b.close();
}
writeFileSync(OUT, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
process.exit(0);
