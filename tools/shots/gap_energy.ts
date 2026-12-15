// 能量系统录屏：李青 / 劫，原版黄色能量条，上限 200，每秒回复 10，Q 消耗按 wad。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/energy';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=LeeSin&blue=LeeSin,Zed,Annie,Ashe,Garen&red=MasterYi,Lux,Malphite,Darius,Ezreal';
const R = await open(q, '/tmp/gap_energy_frames');
const { G } = R;
const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => {
    const lee=G.world.units.find(u=>u.def?.id==='LeeSin'&&u.team===100);
    const zed=G.world.units.find(u=>u.def?.id==='Zed'&&u.team===100);
    const ann=G.world.units.find(u=>u.def?.id==='Annie'&&u.team===100);
    const info=u=>({ id:u.def.id, parType:u.parType, mp:+u.mp.toFixed(1), maxMp:u.maxMp, regen:u.mpRegen });
    return { t:+G.world.time.toFixed(2), lee:info(lee), zed:info(zed), annie:info(ann) };
  })()`);
  log.push({ tag, ...s }); return s;
};

await G(`(() => { G.cam.locked=false; G.cam.dist=1100; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);
await G(`(() => {
  const w=G.world, a=w.nexus[100], b=w.nexus[200], x=(a.x+b.x)/2, z=(a.z+b.z)/2, i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  const lee=w.units.find(u=>u.def?.id==='LeeSin'&&u.team===100);
  const zed=w.units.find(u=>u.def?.id==='Zed'&&u.team===100);
  park(lee, mid[0]-80, mid[1]); park(zed, mid[0]+80, mid[1]);
  G.lookAt(mid[0], mid[1]);
  return { lee: lee.parType, zed: zed.parType, mp:[lee.mp, zed.mp] };
})()`);

R.cap('李青和劫是能量英雄：上限 200，头顶和底部都用原版黄色能量条（不是蓝条）', 3.2);
await rec('full');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/01_energy_full.png`);

R.cap('李青 Q 按 wad 消耗 50 能量（200→150）', 3.0);
await G(`(() => { const u=G.world.units.find(x=>x.def?.id==='LeeSin'&&x.team===100); u.mp=Math.max(0,u.mp-50); })()`);
await rec('lee-q');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02_leesin_after_q.png`);

R.cap('能量按 wad 每秒回复 10：约 5 秒从 150 回到 200', 5.4);
await R.hold(5.0);
await rec('lee-regen');
await R.snap(`${OUT}/keyframes/03_leesin_regen.png`);

R.cap('劫 Q 按 wad 1 级消耗 75 能量（200→125）', 3.0);
await G(`(() => { const u=G.world.units.find(x=>x.def?.id==='Zed'&&x.team===100); u.mp=Math.max(0,u.mp-75); })()`);
await rec('zed-q');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/04_zed_after_q.png`);

const r = await R.finish(`${OUT}/energy.mp4`, true);
writeFileSync(`${OUT}/energy.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
