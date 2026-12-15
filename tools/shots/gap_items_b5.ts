// 装备第 5 批录屏：深渊面具体光环走进/走出，魔法伤害从 100 变成 112 再回到 100。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/5';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b5_frames');
const { G } = R;
const log: any[] = [];

await G(`(() => { G.cam.locked=false; G.cam.dist=2000; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);

await G(`(() => {
  const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  window.__mid = mid;
  G.lookAt(mid[0], mid[1]);
})()`);

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev=G.world.events.filter(e=>e.t==='damage'||e.t==='item').map(e=>({
      t:e.t, amt:e.amount!=null?+e.amount.toFixed(1):undefined, type:e.type, key:e.key, id:e.id, on:e.on,
      u:e.u?.def?.id, src:e.src?.def?.id, target:e.target?.def?.id, proc:!!e.proc
    }));
    const u=G.player, mal=G.world.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
    const dist=Math.hypot(u.x-mal.x, u.z-mal.z);
    return {
      tag:'${tag}', ev, dist:+dist.toFixed(1),
      ann:{ hp:+u.hp.toFixed(1), items:u.items.slice() },
      mal:{ hp:+mal.hp.toFixed(1), maxHp:+mal.maxHp.toFixed(1), mr:+mal.mr.toFixed(1), items:mal.items.slice() }
    };
  })()`);
  log.push(s); return s;
};

const buyPlayer = (ids: string[]) => `(() => {
  const w=G.world, mid=window.__mid, u=G.player;
  const sh=w.shrine[u.team];
  u.x=u.px=sh.x; u.z=u.pz=sh.z;
  while (u.items.length) { if (!w.sell(u, 0)) { u.items.length=0; break; } }
  if (w.items && w.items.reset) w.items.reset(u);
  for (const k of Object.keys(u.itemStats)) u.itemStats[k]=0;
  w.champStats(u,true);
  u.gold += 20000;
  const got=[];
  for (const id of ${JSON.stringify(ids)}) {
    const it=w.shop.find(s=>s.id===id);
    if (it && w.buy(u, it)) got.push({id, name:it.name});
  }
  return { items:u.items.slice(), got };
})()`;

R.cap('对照：墨菲特还没走进深渊面具范围，100 点魔法伤害打出 100', 3.0);
await G(buyPlayer(['8020']));
await G(`(() => {
  const w=G.world, mid=window.__mid, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  const park=(unit,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; unit.x=unit.px=p[0]; unit.z=unit.pz=p[1]; w.cmdStop(unit); };
  park(u, mid[0]-80, mid[1]);
  park(mal, mid[0]+800, mid[1]);
  mal.mr=0; mal.armor=0; mal.hp=mal.maxHp=4000; mal.buffs=[];
  u.buffs=[];
  if (w.items) w.items.tick(0.05);
  G.lookAt(mal.x, mal.z);
  w.events.length=0;
  w.damage(u, mal, 100, 'magic', false, { proc:true });
  return { dist:+Math.hypot(u.x-mal.x,u.z-mal.z).toFixed(1), ev:w.events.filter(e=>e.t==='damage').map(e=>e.amount) };
})()`);
await rec('abyssal-out');
await R.hold(0.45);
await R.snap(`${OUT}/keyframes/01_abyssal_out.png`);
await R.hold(1.1);

R.cap('墨菲特走进 700 范围后，同样 100 点魔法伤害打出 112（+12%）', 3.4);
await G(`(() => {
  const w=G.world, mid=window.__mid, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  const park=(unit,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; unit.x=unit.px=p[0]; unit.z=unit.pz=p[1]; w.cmdStop(unit); };
  park(u, mid[0]-80, mid[1]);
  park(mal, mid[0]+80, mid[1]);
  mal.mr=0; mal.armor=0; mal.hp=mal.maxHp=4000; mal.buffs=[];
  if (w.items) w.items.tick(0.05);
  G.lookAt((u.x+mal.x)/2, (u.z+mal.z)/2);
  w.events.length=0;
  w.damage(u, mal, 100, 'magic', false, { proc:true });
  return { dist:+Math.hypot(u.x-mal.x,u.z-mal.z).toFixed(1), ev:w.events.filter(e=>e.t==='damage'||(e.t==='item'&&e.id==='8020')).map(e=>({t:e.t,amt:e.amount,key:e.key,on:e.on})) };
})()`);
await rec('abyssal-in');
await R.hold(0.45);
await R.snap(`${OUT}/keyframes/02_abyssal_in.png`);
await R.hold(1.2);

R.cap('再走出去，100 点魔法伤害又回到 100', 3.0);
await G(`(() => {
  const w=G.world, mid=window.__mid, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  const park=(unit,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; unit.x=unit.px=p[0]; unit.z=unit.pz=p[1]; w.cmdStop(unit); };
  park(u, mid[0]-80, mid[1]);
  park(mal, mid[0]+800, mid[1]);
  mal.mr=0; mal.hp=mal.maxHp=4000; mal.buffs=[];
  if (w.items) w.items.tick(0.05);
  G.lookAt(mal.x, mal.z);
  w.events.length=0;
  w.damage(u, mal, 100, 'magic', false, { proc:true });
  return { dist:+Math.hypot(u.x-mal.x,u.z-mal.z).toFixed(1), ev:w.events.filter(e=>e.t==='damage').map(e=>e.amount) };
})()`);
await rec('abyssal-out-again');
await R.hold(0.45);
await R.snap(`${OUT}/keyframes/03_abyssal_out_again.png`);
await R.hold(1.1);

const r = await R.finish(`${OUT}/items_b5.mp4`, true);
writeFileSync(`${OUT}/items_b5.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
