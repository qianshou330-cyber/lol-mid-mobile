// gaps B9 第 2 阶段：炼狱开关 / 云端风带 / 海克斯门 / 化学科技 前后对比截图（iPhone 16 横屏 852×393 DPR3，SwiftShader）。
// 用法：PORT=4268|4269 TAG=before|after [OUT=目录] [ELS=fire_off,fire_on,air,hextech,chemtech] npx tsx tools/shots/b9_rift_phase2.ts
// before = 基线 300da66（没有元素层；?riftforce 不认），after = gap/b9：?riftforce=<元素>&riftat=21 走模拟的真实锁定流程（不是 preview）。
// 只改相机 / 单位坐标（调试入口）；海克斯另拍玩家用门（G.riftGate = 与右键同一条 'riftgate' 指令）的引导 / 飞行 / 到达。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/b9/phase2/shots'; mkdirSync(OUT, { recursive: true });
const ELS = (process.env.ELS ?? 'fire_off,fire_on,air,hextech,chemtech').split(',');
const SC: Record<string, { k: string; x: number; z: number; d: number }[]> = {
  fire: [{ k: 'pit', x: 9866, z: 4414, d: 1500 }],
  air: [{ k: 'pit', x: 9866, z: 4414, d: 1600 }, { k: 'bluebuff', x: 3821, z: 8050, d: 1400 }, { k: 'chaosblue', x: 10500, z: 7450, d: 1700 }],
  hextech: [{ k: 'pit', x: 9866, z: 4414, d: 1500 }, { k: 'base', x: 2500, z: 2500, d: 1700 }, { k: 'bluebuff_gate', x: 3324, z: 7408, d: 1300 }, { k: 'behind_baron', x: 4400, z: 11300, d: 1300 }],
  chemtech: [{ k: 'pit', x: 9866, z: 4414, d: 1500 }, { k: 'plants_wolves', x: 3300, z: 6200, d: 1500 }, { k: 'plants_base', x: 2300, z: 4400, d: 1500 }],
};
const info: any = { port: PORT, tag: TAG, shots: [] };
for (const E of ELS) {
  const el = E.replace(/_(on|off)$/, ''); const inf = E === 'fire_on' ? '&riftinfernal=1' : '';
  const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,LeeSin,Ahri,Jinx,Braum&red=Darius,XinZhao,Lux,Caitlyn,Soraka&seed=1&capture&riftforce=${el}&riftat=21${inf}`;
  const S = await session('i16l', url); const { p, G } = S;
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
  await G('G.ff(32)'); // 21 秒锁定 + 过渡（炼狱 8 / 云 4.5 / 海克斯、化学 0）+ 门出现动画 3.67
  await G(`(() => { const W = G.world; for (const u of W.units) if (!u.isStructure && u.alive && !(u.ai && u.ai.plant)) { const b = u.team === 100 ? 600 : 14000; u.x = u.px = b; u.z = u.pz = b; u.path = []; u.dest = null; } G.fog(false); G.speed(0); return 0; })()`);
  const settle = async () => { for (let i = 0; i < 8; i++) { await G('(G.step(0), 0)'); await sleep(300); } };
  const look = (x: number, z: number, d: number) => G(`(() => { G.cam.locked = false; G.cam.dist = ${d}; G.lookAt(${x}, ${z}); return 0; })()`);
  const shot = async (k: string) => { await settle(); const f = `${OUT}/${k}_${TAG}.png`; await p.screenshot({ timeout: 180000, path: f }); info.shots.push(f); };
  const st = await p.evaluate(`(() => { const W = window.__game.world, R = W.riftTerrain; return { t: +W.time.toFixed(2), el: R ? R.element : null, applied: R ? R.applied : null, fx: R && R.fx ? { started: R.fx.started, zones: R.fx.zones.length, gates: R.fx.gates.length, mutated: R.fx.mutated } : null, view: window.__riftTerrain ? window.__riftTerrain.stats() : null, ev: window.__riftEl ? window.__riftEl.stats() : null }; })()`);
  info[E] = { url, state: st };
  for (const s of SC[el]) { await look(s.x, s.z, s.d); await shot(`${E}_${s.k}`); }
  if (el === 'hextech' && TAG === 'after') { // 玩家用门：蓝方基地 → 暗影狼（走指令队列）
    await G(`(() => { const W = G.world, P = W.units.find(u => u.controlled) || W.units.find(u => u.kind === 'champion' && u.team === 100); const g = W.riftTerrain.fx.gates[0]; P.x = P.px = g.x + 120; P.z = P.pz = g.z; P.path = []; P.dest = null; G.speed(1); return G.riftGate(0); })()`);
    await look(2500, 3600, 2200);
    const seq: any[] = [];
    for (const [k, sec] of [['use_channel', 0.4], ['use_travel', 1.6], ['use_arrive', 2.0]] as [string, number][]) {
      await G(`G.ff(${sec})`); await G('G.speed(0)'); seq.push({ k, ...((await p.evaluate(`(() => { const W = window.__game.world, P = W.units.find(u => u.controlled); return { t: +W.time.toFixed(2), phase: W.riftTerrain.fx.phaseOf(P), x: Math.round(P.x), z: Math.round(P.z), targetable: P.targetable }; })()`)) as object) });
      await shot(`hextech_${k}`); await G('G.speed(1)');
    }
    info.hextechUse = seq;
  }
  await S.e.b.close();
}
writeFileSync(`${OUT}/info2_${TAG}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info).slice(0, 4000));
process.exit(0);
