// 暴击系统录屏：同一刀非暴击 vs 暴击（盖伦，倍率 2.0），以及艾希暴击不加伤（倍率 1.0）。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/crit';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&map=map12&fog=0&seed=1&champ=Garen&blue=Garen,Ashe,Yasuo,Ezreal,Darius&red=Annie,Malphite,Lux,Soraka,Vayne', '/tmp/gap_crit_frames');
const { G } = R;
await G(`(() => { G.cam.locked=false; G.cam.dist=1300; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);
const mid = `(() => { const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z); return i>=0?w.nav.center(i):[x,z]; })()`;
await G(`(() => {
  const w=G.world, mid=${mid};
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  const g=w.units.find(u=>u.def?.id==='Garen'&&u.team===100);
  const a=w.units.find(u=>u.def?.id==='Annie'&&u.team===200);
  park(g, mid[0]-80, mid[1]); park(a, mid[0]+80, mid[1]);
  a.armor=0; a.mr=0; a.hp=a.maxHp; a.buffs=[];
  g.critChance=0;
  G.lookAt(mid[0], mid[1]);
  return { gad:g.ad, ahp:a.hp };
})()`);

const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => { const ev=G.world.events.filter(e=>e.t==='damage').map(e=>({amt:+e.amount.toFixed(1),crit:!!e.crit,atk:!!e.atk,u:e.u?.def?.id,src:e.src?.def?.id})); const g=G.world.units.find(u=>u.def?.id==='Garen'&&u.team===100); const a=G.world.units.find(u=>u.def?.id==='Annie'&&u.team===200); return { t:+G.world.time.toFixed(2), ev, annieHp:+a.hp.toFixed(1), garenAd:g.ad, critChance:g.critChance }; })()`);
  log.push({ tag, ...s }); return s;
};

R.cap('暴击系统：盖伦普攻，暴击率 0（英雄基础值），这一刀是普通伤害', 2.6);
await R.hold(0.6);
await G(`(() => { const w=G.world; const g=w.units.find(u=>u.def?.id==='Garen'&&u.team===100); const a=w.units.find(u=>u.def?.id==='Annie'&&u.team===200); a.hp=a.maxHp; w.events.length=0; w.attackHit(g,a); })()`);
await rec('garen-normal');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/01_garen_normal.png`);

await G(`(() => { const a=G.world.units.find(u=>u.def?.id==='Annie'&&u.team===200); a.hp=a.maxHp; const g=G.world.units.find(u=>u.def?.id==='Garen'&&u.team===100); g.critChance=1; })()`);
R.cap('把盖伦暴击率设为 100%，同一刀打出 200% 伤害（wad critDamageMultiplier=2.0）', 3.0);
await R.hold(0.5);
await G(`(() => { const w=G.world; const g=w.units.find(u=>u.def?.id==='Garen'&&u.team===100); const a=w.units.find(u=>u.def?.id==='Annie'&&u.team===200); w.events.length=0; w.attackHit(g,a); })()`);
await rec('garen-crit');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/02_garen_crit.png`);

await G(`(() => {
  const w=G.world, mid=${mid};
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  const ashe=w.units.find(u=>u.def?.id==='Ashe'&&u.team===100);
  const a=w.units.find(u=>u.def?.id==='Annie'&&u.team===200);
  park(ashe, mid[0]-80, mid[1]); park(a, mid[0]+80, mid[1]);
  a.armor=0; a.hp=a.maxHp; ashe.critChance=1;
  G.lookAt(mid[0], mid[1]);
})()`);
R.cap('艾希 wad 暴击伤害倍率是 1.0：暴击不会造成额外伤害（原版是强化减速，减速部分在第 2 批）', 3.2);
await R.hold(0.5);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='Ashe'&&x.team===100); const a=w.units.find(x=>x.def?.id==='Annie'&&x.team===200); a.hp=a.maxHp; w.events.length=0; w.attackHit(u,a); })()`);
await rec('ashe-crit');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/03_ashe_crit_no_bonus.png`);

const r = await R.finish(`${OUT}/crit.mp4`, true);
writeFileSync(`${OUT}/crit.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
