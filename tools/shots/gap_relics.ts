// 第 9 项第 2 批：大乱斗血包。展示外侧 1:45 首刷、碰到回 8% 缺失生命/法力、2.5 秒后光束给双方 16%、内侧 2:30 首刷。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/9_aram_overrides/2_relics';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&map=map12&fog=0&seed=1&champ=Annie', '/tmp/gap_relics_frames');
const { G } = R;
const log: any[] = [];

const readout = async (tag: string) => {
  const s = await G(`(() => {
    const w = G.world;
    const relics = w.relics.map((r, i) => ({ i, ring: r.ring, up: !!r.up, availableAt: r.availableAt, beamAt: r.beamAt, x: +r.x.toFixed(1), z: +r.z.toFixed(1) }));
    const P = G.player;
    const enemy = w.units.find(u => u.kind === 'champion' && u.team === 200 && u.def && u.def.id === 'Annie');
    const d = (u, r) => u && r ? +Math.hypot(u.x - r.x, u.z - r.z).toFixed(1) : null;
    const outer = w.relics.find(r => r.ring === 'outer');
    return {
      t: +w.time.toFixed(2),
      n: w.relics.length,
      relics,
      player: P && { id: P.def && P.def.id, hp: +P.hp.toFixed(1), maxHp: +P.maxHp.toFixed(1), mp: +P.mp.toFixed(1), maxMp: +P.maxMp.toFixed(1), d: d(P, outer), alive: P.alive },
      enemy: enemy && { id: enemy.def && enemy.def.id, hp: +enemy.hp.toFixed(1), maxHp: +enemy.maxHp.toFixed(1), mp: +enemy.mp.toFixed(1), maxMp: +enemy.maxMp.toFixed(1), d: d(enemy, outer), alive: enemy.alive, x: +enemy.x.toFixed(1), z: +enemy.z.toFixed(1) }
    };
  })()`);
  log.push({ tag, ...s });
  return s;
};

await G(`(() => {
  const w = G.world;
  G.cam.locked = false;
  G.cam.dist = 1050;
  for (const u of w.units) {
    if (u.kind === 'champion') { u.controlled = true; u.invuln = true; w.cmdStop(u); u.hpRegen = 0; u.mpRegen = 0; }
  }
  return { nRelics: w.relics.length, rings: w.relics.map(r => r.ring + '@' + r.availableAt) };
})()`);

await G('G.ff(104.2)');

const parked = await G(`(() => {
  const w = G.world;
  const outer = w.relics.find(r => r.ring === 'outer');
  const park = (u, x, z) => {
    const j = w.nav.nearestWalkable(x, z);
    const p = j >= 0 ? w.nav.center(j) : [x, z];
    u.x = u.px = p[0]; u.z = u.pz = p[1]; w.cmdStop(u);
    return p;
  };
  // 清走开场小兵，避免挡镜头
  for (const u of w.units) {
    if (u.kind === 'minion' && u.alive) { park(u, outer.x + 3500, outer.z + 3500); u.hp = 0; u.alive = false; }
  }
  const P = G.player;
  const enemy = w.units.find(u => u.kind === 'champion' && u.team === 200 && u.def && u.def.id === 'Annie');
  const pPos = park(P, outer.x - 220, outer.z - 80);
  const ePos = enemy ? park(enemy, outer.x + 40, outer.z - 210) : null;
  if (enemy) { enemy.invuln = true; enemy.controlled = true; enemy.alive = true; if (enemy.hp < 1) enemy.hp = enemy.maxHp; }
  P.invuln = true; P.alive = true;
  // 其他人拉远
  for (const u of w.units) {
    if (u.kind !== 'champion' || u === P || u === enemy) continue;
    park(u, outer.x + 2500, outer.z + 2500);
  }
  G.lookAt(outer.x - 20, outer.z - 40);
  return {
    outer: { x: +outer.x.toFixed(1), z: +outer.z.toFixed(1), at: outer.availableAt },
    pPos, ePos,
    pDist: +Math.hypot(P.x - outer.x, P.z - outer.z).toFixed(1),
    eDist: enemy ? +Math.hypot(enemy.x - outer.x, enemy.z - outer.z).toFixed(1) : null,
    enemyAlive: !!(enemy && enemy.alive)
  };
})()`);
console.log('parked', JSON.stringify(parked));

const st = await readout('pre-outer');
console.log('pre-outer', JSON.stringify(st));

R.cap('外侧血包 1:45 首刷（Wiki V8.11，非 wad 读数）；点位来自 HA_AP_HealthRelic', 3.4);
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/01_outer_spawn.png`);
const spawned = await readout('outer-spawn');
console.log('outer-spawn', JSON.stringify(spawned));

const lowered = await G(`(() => {
  const w = G.world;
  const P = G.player;
  const enemy = w.units.find(u => u.kind === 'champion' && u.team === 200 && u.def && u.def.id === 'Annie');
  const setLow = (u) => { u.hp = u.maxHp * 0.4; u.mp = u.maxMp * 0.5; u.hpRegen = 0; u.mpRegen = 0; u.alive = true; };
  setLow(P);
  if (enemy) setLow(enemy);
  return { php: +P.hp.toFixed(1), pmp: +P.mp.toFixed(1), ehp: enemy ? +enemy.hp.toFixed(1) : null };
})()`);
console.log('lowered', JSON.stringify(lowered));

// 先拍一帧低血，再瞬移进触发半径，马上拍到飘字
await R.hold(0.35);
await G(`(() => {
  const w = G.world;
  const P = G.player;
  const outer = w.relics.find(r => r.ring === 'outer' && r.up) || w.relics.find(r => r.ring === 'outer');
  const j = w.nav.nearestWalkable(outer.x, outer.z);
  const p = j >= 0 ? w.nav.center(j) : [outer.x, outer.z];
  P.x = P.px = p[0]; P.z = P.pz = p[1]; w.cmdStop(P);
  return { d: +Math.hypot(P.x - outer.x, P.z - outer.z).toFixed(1), up: outer.up };
})()`);

R.cap('碰到时只有触发者立刻回复 8% 缺失生命和法力（触发半径 150）', 3.0);
await R.hold(0.45);
await R.snap(`${OUT}/keyframes/02_pickup.png`);
const mid = await readout('after-pickup');
console.log('after-pickup', JSON.stringify(mid));

const waitBeam = await G(`(() => {
  const r = G.world.relics.find(x => x.beamAt != null);
  return r ? Math.max(0.5, r.beamAt - G.world.time + 0.4) : 2.6;
})()`);
console.log('waitBeam', waitBeam);

R.cap('2.5 秒后光束：850 范围内双方各回复 16% 缺失生命和法力，触发者叠加', 3.6);
await R.hold(Number(waitBeam) || 2.6);
await R.snap(`${OUT}/keyframes/03_beam.png`);
const beam = await readout('after-beam');
console.log('after-beam', JSON.stringify(beam));

await G(`(() => {
  const w = G.world;
  const inner = w.relics.find(r => r.ring === 'inner');
  G.cam.dist = 1000;
  G.lookAt(inner.x, inner.z);
  return { t: w.time, inner: { x: +inner.x.toFixed(1), z: +inner.z.toFixed(1), up: inner.up, at: inner.availableAt } };
})()`);
await G('(async () => { const left = 149.25 - G.world.time; if (left > 0) G.ff(left); return G.world.time; })()');

R.cap('内侧血包 2:30 首刷；重生从光束时刻起 90 秒（均 Wiki，非 wad 读数）', 3.4);
await R.hold(1.25);
await R.snap(`${OUT}/keyframes/04_inner_spawn.png`);
const fin = await readout('inner-spawn');
console.log('inner-spawn', JSON.stringify(fin));

const r = await R.finish(`${OUT}/relics.mp4`, true);
writeFileSync(`${OUT}/relics.log.json`, JSON.stringify({ parked, log, frames: r.frames, start: st, spawned, lowered, mid, beam, fin }, null, 1));
await R.b.close();
console.log('done', r.frames);
