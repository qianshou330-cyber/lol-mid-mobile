// 第 9 项第 3 批：大乱斗传送门。先拍电脑出泉水后用门，再拍玩家右键入口引导并飞出。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/9_aram_overrides/3_hexgate';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&map=map12&fog=0&seed=1&champ=Annie', '/tmp/gap_hexgate_frames');
const { G, p } = R;
const log: any[] = [];

const readout = async (tag: string) => {
  const s = await G(`(() => {
    const w = G.world, H = w.hexgates, P = G.player;
    const users = [];
    if (H) for (const [id, st] of H.users) {
      const u = w.units.find(x => x.id === id);
      users.push({ id, name: u && u.def && u.def.id, team: u && u.team, phase: st.phase });
    }
    const g = H && H.entrances.find(e => e.team === 100);
    return {
      t: +w.time.toFixed(2),
      users,
      player: P && { x: +P.x.toFixed(1), z: +P.z.toFixed(1), d: g ? +Math.hypot(P.x - g.x, P.z - g.z).toFixed(1) : null, untarget: !!P.gateUntargetable }
    };
  })()`);
  log.push({ tag, ...s });
  return s;
};

const setup = await G(`(() => {
  const w = G.world;
  G.cam.locked = false;
  G.cam.dist = 1250;
  const g = w.hexgates && w.hexgates.entrances.find(e => e.team === 100);
  if (g) G.lookAt(g.x + 80, g.z + 80);
  return { classic: w.classic, nEnt: w.hexgates && w.hexgates.entrances.length, nExit: w.hexgates && w.hexgates.exits.length, gate: g && { x: +g.x.toFixed(1), z: +g.z.toFixed(1) } };
})()`);
console.log('setup', JSON.stringify(setup));

await G('G.ff(13.8)');
console.log('pre-ai', JSON.stringify(await readout('pre-ai')));

R.cap('电脑出泉水后走向传送门；15 秒门开启，引导 0.75 秒后飞向外塔前（Wiki V12.23）', 4.2);
let saw = { channel: false, travel: false };
for (let i = 0; i < 210; i++) {
  await R.hold(1 / 30);
  if (i % 10 !== 0) continue;
  const s = await readout('ai-wait');
  const ph = (s.users || []).map((u: any) => u.phase);
  if (ph.includes('channel')) saw.channel = true;
  if (ph.includes('travel')) { saw.travel = true; if (i > 40) break; }
}
await R.snap(`${OUT}/keyframes/01_ai_gate.png`);
const ai = await readout('ai-shot');
console.log('ai-shot', JSON.stringify(ai), 'saw', saw);

// 玩家演示：拉回蓝方入口附近，真正发一条右键
const prep = await G(`(() => {
  const w = G.world, P = G.player, g = w.hexgates.entrances.find(e => e.team === P.team);
  P.controlled = true; P.alive = true; P.hp = P.maxHp; P.mp = P.maxMp;
  P.invuln = true; P.gateUntargetable = false; P.castLock = 0; P.dash = null;
  w.hexgates.users.delete(P.id);
  for (const k of [...w.hexgates.readyAt.keys()]) if (String(k).startsWith(P.id + ':')) w.hexgates.readyAt.delete(k);
  const j = w.nav.nearestWalkable(g.x - 240, g.z - 60);
  const pos = j >= 0 ? w.nav.center(j) : [g.x - 240, g.z - 60];
  P.x = P.px = pos[0]; P.z = P.pz = pos[1];
  w.cmdStop(P);
  G.cam.dist = 1100;
  G.lookAt(g.x, g.z);
  const scr = G.worldToScreen(g.x, g.z, 80);
  return { gate: { x: +g.x.toFixed(1), z: +g.z.toFixed(1) }, scr, d: +Math.hypot(P.x - g.x, P.z - g.z).toFixed(1) };
})()`);
console.log('prep', JSON.stringify(prep));

R.cap('玩家右键点入口：走到施法距离 350 内后自动开始同一段引导（cmdUseHexgate）', 3.8);
const sx = prep && prep.scr ? prep.scr.x : 640;
const sy = prep && prep.scr ? prep.scr.y : 300;
await p.mouse.click(sx, sy, { button: 'right' });
await R.hold(0.3);
const afterClick = await readout('after-click');
console.log('after-click', JSON.stringify(afterClick));
if (!(afterClick.users || []).some((u: any) => u.phase === 'walk' || u.phase === 'channel' || u.phase === 'travel')) {
  const fb = await G('G.useHexgate(G.player)');
  console.log('fallback useHexgate', fb);
}
await R.hold(0.5);
await G('G.lookAt(G.player.x, G.player.z)');
await R.snap(`${OUT}/keyframes/02_player_channel.png`);
const mid = await readout('player-channel');
console.log('player-channel', JSON.stringify(mid));

// 飞行途中镜头跟着玩家，落地后再对准出口
for (let i = 0; i < 70; i++) {
  await R.hold(1 / 30);
  if (i % 8 === 0) await G('G.lookAt(G.player.x, G.player.z)');
}
await G('G.lookAt(G.player.x, G.player.z)');
await R.hold(0.25);
await R.snap(`${OUT}/keyframes/03_player_arrive.png`);
const fin = await readout('player-arrive');
console.log('player-arrive', JSON.stringify(fin));

const r = await R.finish(`${OUT}/hexgate.mp4`, true);
writeFileSync(`${OUT}/hexgate.log.json`, JSON.stringify({ setup, log, frames: r.frames, ai, saw, prep, mid, fin }, null, 1));
await R.b.close();
console.log('done', r.frames);
