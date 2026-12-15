// 第 9 项第 1 批：大乱斗技能覆盖。展示已合并的冷却 / 数值（拉克丝 R、凯特琳 Q、提莫 R、索拉卡 Q、亚索 W）。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/9_aram_overrides/1_ability_overrides';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Lux&blue=Lux,Caitlyn,Teemo,Yasuo,Soraka&red=Annie,Ashe,Ezreal,Darius,Malphite';
const R = await open(q, '/tmp/gap_aram_overrides_frames');
const { G } = R;
const log: any[] = [];

const readout = async (tag: string) => {
  const s = await G(`(() => {
    const lux = G.world.units.find(u => u.def && u.def.id === 'Lux' && u.team === 100);
    const cait = G.world.units.find(u => u.def && u.def.id === 'Caitlyn' && u.team === 100);
    return {
      t: +G.world.time.toFixed(2),
      classic: G.world.classic,
      luxFromAram: !!(lux && lux.def.rules.spells.R.cooldownFromAramOverride),
      luxR: lux && lux.def.rules.spells.R.cooldown,
      caitQ: cait && cait.def.rules.spells.Q.dataValues.tADRatio
    };
  })()`);
  log.push({ tag, ...s });
  return s;
};

await G(`(() => { G.cam.locked=false; G.cam.dist=1100; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);
// 把演示英雄拉到画面中央并升到需要的等级
await G(`(() => {
  const w=G.world, a=w.nexus[100], b=w.nexus[200], x=(a.x+b.x)/2, z=(a.z+b.z)/2, i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,ox,oz)=>{ const j=w.nav.nearestWalkable(mid[0]+ox, mid[1]+oz); const p=j>=0?w.nav.center(j):[mid[0]+ox,mid[1]+oz]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  const ids=['Lux','Caitlyn','Teemo','Yasuo','Soraka'];
  ids.forEach((id,n)=>{ const u=w.units.find(x=>x.def?.id===id && x.team===100); if(!u) return; park(u, (n-2)*140, 0); u.level=11; for (const [i,rk] of [5,5,5,3].entries()) u.spells[i].rank=rk; });
  for (const u of w.units) if (u.kind==='champion' && u.team===200) park(u, 0, 800);
  G.lookAt(mid[0], mid[1]);
  const lux=w.units.find(u=>u.def?.id==='Lux'&&u.team===100);
  return { classic:w.classic, luxCd: lux?.def.rules.spells.R.cooldown, fromAram: lux?.def.rules.spells.R.cooldownFromAramOverride };
})()`);

const st = await readout('start');
console.log('start', JSON.stringify(st));

R.cap('大乱斗技能覆盖已合并：拉克丝 R 冷却 80/70/60（默认 60/50/40）', 3.4);
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/01_lux_caitlyn.png`);

R.cap('凯特琳 Q 的 tADRatio 走 ARAM 档；提莫 R 基础伤害走 ARAM 档（蘑菇持续时间仍是写死的 60）', 3.6);
await G(`(() => { const u=G.world.units.find(x=>x.def?.id==='Caitlyn'&&x.team===100); if(u) G.lookAt(u.x,u.z); })()`);
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/02_caitlyn.png`);

R.cap('索拉卡 Q 回复量按 ARAM 提高（HoT + HealAPRatio 0.4）；亚索 W 冷却更长', 3.4);
await G(`(() => { const u=G.world.units.find(x=>x.def?.id==='Soraka'&&x.team===100); if(u) G.lookAt(u.x,u.z); })()`);
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/03_soraka_yasuo.png`);

const r = await R.finish(`${OUT}/overrides.mp4`, true);
writeFileSync(`${OUT}/overrides.log.json`, JSON.stringify({ log, frames: r.frames, start: st }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(st));
