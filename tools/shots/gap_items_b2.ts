// 装备第 2 批录屏：咒刃额外伤害、电刀充能放电、普攻附带伤害。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/2';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b2_frames');
const { G } = R;
const log: any[] = [];

await G(`(() => { G.cam.locked=false; G.cam.dist=1200; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);

await G(`(() => {
  const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  const ann=w.units.find(u=>u.def?.id==='Annie'&&u.team===100);
  const mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200);
  park(ann, mid[0]-90, mid[1]); park(mal, mid[0]+90, mid[1]);
  mal.armor=0; mal.mr=0; mal.hp=mal.maxHp=8000; mal.buffs=[];
  G.lookAt(mid[0], mid[1]);
  window.__mid = mid;
})()`);

const parkFight = `(() => { const mid=window.__mid; const w=G.world; const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); }; park(G.player, mid[0]-90, mid[1]); const mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200); park(mal, mid[0]+90, mid[1]); mal.armor=0; mal.mr=0; mal.hp=mal.maxHp; mal.buffs=[]; G.lookAt(mid[0], mid[1]); })()`;

const buy = (ids: string[]) => `(() => {
  const w=G.world, u=G.player, mid=window.__mid, sh=w.shrine[u.team];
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
  u.x=u.px=mid[0]-90; u.z=u.pz=mid[1];
  return { items:u.items.slice(), ap:+u.ap.toFixed(1), ad:+u.ad.toFixed(1), baseAd:+u.baseAd.toFixed(1) };
})()`;

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev=G.world.events.filter(e=>e.t==='damage'||e.t==='item').map(e=>({
      t:e.t, amt:e.amount!=null?+e.amount.toFixed(1):undefined, type:e.type, key:e.key, id:e.id,
      u:e.u?.def?.id, src:e.src?.def?.id, proc:!!e.proc
    }));
    const u=G.player, mal=G.world.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
    const energy = G.world.items && G.world.items.energy ? G.world.items.energy(u) : null;
    return { tag:'${tag}', ev, hp:+mal.hp.toFixed(1), items:u.items.slice(), ap:+u.ap.toFixed(1), ad:+u.ad.toFixed(1), energy };
  })()`);
  log.push(s); return s;
};

R.cap('纳什之牙：普攻在基础伤害之外再打出 15+15% 法强的魔法伤害', 3.0);
await G(buy(['3115']));
await G(parkFight);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0; w.events.length=0; w.attackHit(u,t); })()`);
await rec('nashor-onhit');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/01_nashor_onhit.png`);

R.cap('三相之力咒刃：先不放技能，平 A 只有普攻伤害，没有咒刃', 2.8);
await G(buy(['3078']));
await G(parkFight);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0; w.events.length=0; w.attackHit(u,t); })()`);
await rec('trinity-no-cast');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/02_trinity_no_cast.png`);

R.cap('放一次技能后再平 A：咒刃打出 2 倍基础攻击力的额外物理伤害', 3.4);
await G(parkFight);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0; w.items.onCast(u,'Q'); w.events.length=0; w.attackHit(u,t); })()`);
await rec('trinity-spellblade');
await R.hold(1.5);
await R.snap(`${OUT}/keyframes/03_trinity_spellblade.png`);

R.cap('紧接着再平 A：咒刃还在 1.5 秒冷却，没有第二次额外伤害', 2.8);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.buffs=[]; u.critChance=0; w.events.length=0; w.attackHit(u,t); })()`);
await rec('trinity-cd');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/04_trinity_cd.png`);

R.cap('斯塔缇克电刃：先普攻 6 次把盈能叠到 90（每下 15 层）', 3.2);
await G(buy(['3087']));
await G(parkFight);
const e6 = await G(`(() => {
  const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  t.hp=t.maxHp=8000; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0;
  w.items.reset(u);
  // 刚 reset 会清掉购买状态以外的充能，装备还在
  for (let i=0;i<6;i++) { t.hp=t.maxHp; t.buffs=[]; w.attackHit(u,t); }
  return { energy:w.items.energy(u) };
})()`);
log.push({ tag: 'statikk-6', e6 });
await rec('statikk-90');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/05_statikk_charged.png`);

R.cap('第 7 下普攻：盈能满 100，电刀放电，对英雄打出大乱斗 70 点魔法伤害', 3.4);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0; w.events.length=0; w.attackHit(u,t); return { energy:w.items.energy(u) }; })()`);
await rec('statikk-discharge');
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/06_statikk_discharge.png`);

const r = await R.finish(`${OUT}/items_b2.mp4`, true);
writeFileSync(`${OUT}/items_b2.log.json`, JSON.stringify({ log, frames: r.frames, e6 }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
