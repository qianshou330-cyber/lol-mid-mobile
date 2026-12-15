// 装备第 3 批录屏：护盾条、普攻减伤、重伤折治疗。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/3';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b3_frames');
const { G } = R;
const log: any[] = [];

await G(`(() => { G.cam.locked=false; G.cam.dist=1100; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);

await G(`(() => {
  const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  const ann=w.units.find(u=>u.def?.id==='Annie'&&u.team===100);
  const mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200);
  park(ann, mid[0]-90, mid[1]); park(mal, mid[0]+90, mid[1]);
  G.lookAt(mid[0], mid[1]);
  window.__mid = mid;
})()`);

const parkFight = `(() => {
  const mid=window.__mid, w=G.world;
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  const ann=G.player, mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200);
  park(ann, mid[0]-90, mid[1]); park(mal, mid[0]+90, mid[1]);
  G.lookAt(mid[0], mid[1]);
  return true;
})()`;

const buy = (who: 'player' | 'mal', ids: string[]) => `(() => {
  const w=G.world, mid=window.__mid;
  const u=${who === 'player' ? 'G.player' : "w.units.find(x=>x.def?.id==='Malphite'&&x.team===200)"};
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
  const p = mid[0] + (${who === 'player' ? '-90' : '90'});
  u.x=u.px=p; u.z=u.pz=mid[1];
  return { who:'${who}', items:u.items.slice(), hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), ad:+u.ad.toFixed(1), armor:+u.armor.toFixed(1) };
})()`;

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev=G.world.events.filter(e=>e.t==='damage'||e.t==='item'||e.t==='heal').map(e=>({
      t:e.t, amt:e.amount!=null?+e.amount.toFixed(1):undefined, type:e.type, key:e.key, id:e.id,
      u:e.u?.def?.id, src:e.src?.def?.id, proc:!!e.proc, atk:!!e.atk
    }));
    const u=G.player, mal=G.world.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
    return {
      tag:'${tag}', ev,
      ann:{ hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), shield:+(u.shield||0).toFixed(1), items:u.items.slice() },
      mal:{ hp:+mal.hp.toFixed(1), maxHp:+mal.maxHp.toFixed(1), items:mal.items.slice() }
    };
  })()`);
  log.push(s); return s;
};

R.cap('对照：没有守望者铠甲时，墨菲特的普攻打出全额伤害', 3.0);
await G(buy('player', []));
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.armor=0; u.mr=0; u.hp=u.maxHp=2000; u.buffs=[]; u.critChance=0;
  mal.ad=100; mal.critChance=0; mal.buffs=[];
  w.events.length=0; w.attackHit(mal, u);
})()`);
await rec('warden-off');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/01_warden_off.png`);

R.cap('买下守望者铠甲后再挨一刀：坚如磐石减伤，飘字比刚才低（最多减 20%）', 3.4);
await G(buy('player', ['3082']));
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.armor=0; u.mr=0; u.hp=u.maxHp=2000; u.buffs=[]; u.critChance=0;
  mal.ad=100; mal.critChance=0; mal.buffs=[];
  w.events.length=0; w.attackHit(mal, u);
})()`);
await rec('warden-on');
await R.hold(1.5);
await R.snap(`${OUT}/keyframes/02_warden_on.png`);

R.cap('不朽盾弓：生命值刚过 30%，挨一刀会触发救主灵刃，血条上出现护盾', 3.6);
await G(buy('player', ['6673']));
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.armor=0; u.mr=0; w.champStats(u,true);
  u.hp = u.maxHp * 0.32;
  u.buffs=[]; u.critChance=0;
  mal.ad=120; mal.critChance=0; mal.buffs=[];
  w.events.length=0; w.attackHit(mal, u);
  return { hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), shield:+(u.shield||0).toFixed(1) };
})()`);
await rec('shieldbow-lifeline');
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/03_shieldbow.png`);

R.cap('对照：没有重伤时，安妮回复 200 生命，绿字是 200', 3.0);
await G(buy('player', []));
await G(buy('mal', ['3075']));
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.hp=Math.min(800, u.maxHp*0.4); u.buffs=[];
  mal.hp=mal.maxHp=4000; mal.buffs=[];
  const h0=u.hp; u.hp=Math.min(u.maxHp, u.hp+200);
  w.events.length=0; w.restoreEvt(u,h0,u,'spell');
})()`);
await rec('heal-no-gw');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/04_heal_no_gw.png`);

R.cap('安妮普攻带荆棘之甲的墨菲特，自己被施加重伤；再回 200 生命，绿字变成 120', 3.6);
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.critChance=0; u.buffs=[]; mal.mr=0; mal.armor=mal.armor; mal.hp=mal.maxHp; mal.buffs=[];
  w.events.length=0; w.attackHit(u, mal);
  u.hp=Math.min(800, u.maxHp*0.4);
  const h0=u.hp; u.hp=Math.min(u.maxHp, u.hp+200);
  w.restoreEvt(u,h0,u,'spell');
})()`);
await rec('heal-grievous');
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/05_heal_grievous.png`);

const r = await R.finish(`${OUT}/items_b3.mp4`, true);
writeFileSync(`${OUT}/items_b3.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
