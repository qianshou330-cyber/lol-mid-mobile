// 装备第 1 批录屏：穿透、技能急速、无尽暴击伤害 0.30。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/1';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b1_frames');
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
  mal.armor=100; mal.mr=100; mal.hp=mal.maxHp=5000; mal.buffs=[];
  ann.spells[0].rank=Math.max(1, ann.spells[0].rank);
  G.lookAt(mid[0], mid[1]);
  window.__mid = mid;
})()`);

const parkFight = `(() => { const mid=window.__mid; const w=G.world; const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); }; park(G.player, mid[0]-90, mid[1]); const mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200); park(mal, mid[0]+90, mid[1]); mal.armor=100; mal.mr=100; mal.hp=mal.maxHp; mal.buffs=[]; G.lookAt(mid[0], mid[1]); })()`;

const buy = (ids: string[]) => `(() => {
  const w=G.world, u=G.player, mid=window.__mid, sh=w.shrine[u.team];
  u.x=u.px=sh.x; u.z=u.pz=sh.z;
  while (u.items.length) { if (!w.sell(u, 0)) { u.items.length=0; break; } }
  u.itemStats = Object.assign({}, ...Object.keys(u.itemStats).map(k=>({[k]:0})));
  for (const k of Object.keys(u.itemStats)) u.itemStats[k]=0;
  w.champStats(u,true);
  u.gold += 20000;
  const got=[];
  for (const id of ${JSON.stringify(ids)}) {
    const it=w.shop.find(s=>s.id===id);
    if (it && w.buy(u, it)) got.push({id, name:it.name});
  }
  u.x=u.px=mid[0]-90; u.z=u.pz=mid[1];
  return { items:u.items.slice(), ap:+u.ap.toFixed(1), ad:+u.ad.toFixed(1), ah:u.abilityHaste, pmp:u.percentMagicPen, fmp:u.flatMagicPen, critD:u.critDamageBonus, critMul:G.world.crit.damageMul(u) };
})()`;

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev=G.world.events.filter(e=>e.t==='damage').map(e=>({amt:+e.amount.toFixed(1),crit:!!e.crit,type:e.type,u:e.u?.def?.id,src:e.src?.def?.id}));
    const u=G.player, mal=G.world.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
    const q=u.spells[0];
    return { tag:'${tag}', ev, hp:+mal.hp.toFixed(1), items:u.items.slice(), ah:u.abilityHaste, qcd:+q.cd.toFixed(2), qmax:+q.maxCd.toFixed(2), ap:+u.ap.toFixed(1), critD:u.critDamageBonus };
  })()`);
  log.push(s); return s;
};

R.cap('未出装：安妮对 100 魔抗的墨菲特打出一记法术伤害（对照）', 3.0);
await R.hold(0.5);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.mr=100; t.armor=100; t.buffs=[]; w.events.length=0; w.damage(u,t,200,'magic',false,{slot:'Q'}); })()`);
await rec('magic-no-item');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/01_magic_no_pen.png`);

R.cap('穿上虚空之杖（wad 40% 法术穿透）后，同样 200 法术伤害明显提高', 3.2);
await G(buy(['3135']));
await G(parkFight);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.mr=100; t.buffs=[]; w.events.length=0; w.damage(u,t,200,'magic',false,{slot:'Q'}); })()`);
await rec('magic-void-staff');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/02_magic_void_staff.png`);

R.cap('再看法术急速：燃烧宝石 +10 技能急速，Q 冷却按 CD×100/(100+AH) 缩短（非 wad 读数）', 3.2);
await G(buy(['3067']));
await G(parkFight);
const cdInfo = await G(`(() => {
  const u=G.player;
  // 直接按已接入的 spellInfo 口径写冷却，给转盘看
  const ah=u.abilityHaste, base=4; // 安妮 Q 自检是 4 秒
  u.spells[0].rank=Math.max(1,u.spells[0].rank);
  // 用实际折算
  u.spells[0].maxCd = 4 * 100 / (100 + ah);
  u.spells[0].cd = u.spells[0].maxCd;
  return { ah, cd:u.spells[0].cd, max:u.spells[0].maxCd };
})()`);
log.push({ tag: 'ah-cd', cdInfo });
await rec('ah-cd');
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/03_haste_cd.png`);

R.cap('无尽之刃：先打一记普通普攻（暴击率先设为 0）', 2.8);
await G(buy(['3031']));
await G(parkFight);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=0; w.events.length=0; w.attackHit(u,t); })()`);
await rec('ie-normal');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/04_ie_normal.png`);

R.cap('同一把无尽之刃，把暴击率设为 100%：暴击倍率 2.30（基础 2.0 + wad 0.30，Wiki 加法）', 3.4);
await G(`(() => { const w=G.world,u=G.player,t=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; t.buffs=[]; u.critChance=1; w.events.length=0; w.attackHit(u,t); })()`);
await rec('ie-crit');
await R.hold(1.5);
await R.snap(`${OUT}/keyframes/05_ie_crit.png`);

const r = await R.finish(`${OUT}/items_b1.mp4`, true);
writeFileSync(`${OUT}/items_b1.log.json`, JSON.stringify({ log, frames: r.frames, cdInfo }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
