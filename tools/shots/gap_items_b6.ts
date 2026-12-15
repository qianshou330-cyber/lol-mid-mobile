// 装备第 6 批录屏：影焰 / 魔抗削减 / 专注意志 / 灼烧 / 法术护盾 / 发电机 / 救赎地面点选。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/6';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b6_frames');
const { G } = R;
const log: any[] = [];

await G(`(() => { G.cam.locked=false; G.cam.dist=2000; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);
await G(`(() => {
  const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  window.__mid = mid; window.__park = park;
  window.__by=(id,team)=>w.units.find(x=>x.kind==='champion'&&x.def?.id===id&&x.team===team);
  window.__buy=(u,ids)=>{
    const sh=w.shrine[u.team]; u.x=u.px=sh.x; u.z=u.pz=sh.z;
    while (u.items.length) { if (!w.sell(u, 0)) { u.items.length=0; break; } }
    if (w.items && w.items.reset) w.items.reset(u);
    for (const k of Object.keys(u.itemStats)) u.itemStats[k]=0;
    w.champStats(u,true); u.gold += 20000; u.buffs=[];
    const got=[]; for (const id of ids) { const it=w.shop.find(s=>s.id===id); if (it && w.buy(u,it)) got.push(id); }
    return got;
  };
  window.__face=(dx)=>{ const u=G.player, mal=window.__by('Malphite',200); window.__park(u, mid[0]-80, mid[1]); window.__park(mal, mid[0]-80+dx, mid[1]); mal.buffs=[]; mal.hp=mal.maxHp=6000; mal.mr=0; mal.armor=0; G.lookAt((u.x+mal.x)/2,(u.z+mal.z)/2); };
  window.__hit=(raw,type,slot,proc)=>G.world.damage(G.player, window.__by('Malphite',200), raw, type, false, { proc, slot });
  G.lookAt(mid[0], mid[1]);
})()`);

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const w=G.world, u=G.player, mal=window.__by('Malphite',200);
    return { tag:'${tag}', t:+w.time.toFixed(2),
      ev:w.events.filter(e=>e.t==='damage'||e.t==='item').map(e=>({t:e.t, amt:e.amount!=null?+(+e.amount).toFixed(2):undefined, type:e.type, key:e.key, id:e.id, on:e.on, proc:!!e.proc})),
      ann:{ items:u.items.slice(), ap:+u.ap.toFixed(1), ah:u.abilityHaste },
      mal:{ hp:+mal.hp.toFixed(1), mr:+mal.mr.toFixed(1), items:mal.items.slice(), buffs:mal.buffs.map(b=>({k:b.kind,a:+(+b.amount).toFixed(2),item:b.data?.item})) } };
  })()`);
  log.push(s); return s;
};

// 1 影焰 4645：低于 40% 生命的目标，魔法伤害 ×1.2
R.cap('影焰 4645：目标高于 40% 生命，100 魔法伤害', 3.6);
await G(`(() => { window.__buy(G.player, ['4645']); window.__face(150); G.world.events.length=0; window.__hit(100,'magic','Q',true); })()`);
await rec('4645-high');
await R.hold(0.5); await R.snap(`${OUT}/keyframes/01_shadowflame_high.png`); await R.hold(0.9);
R.cap('影焰 4645：目标低于 40% 生命，同样 100 魔法伤害变 120', 3.2);
await G(`(() => { window.__by('Malphite',200).hp=window.__by('Malphite',200).maxHp*0.3; G.world.events.length=0; window.__hit(100,'magic','Q',true); })()`);
await rec('4645-low');
await R.hold(0.5); await R.snap(`${OUT}/keyframes/02_shadowflame_low.png`); await R.hold(1.2);

// 2 8010 魔抗削减：墨菲特魔抗 100，每次 -7.5%，叠 4 层
R.cap('8010：每次魔法技能削减 7.5% 魔抗，四层共 30%（魔抗 100，伤害 50 → 58.8）', 5.2);
await G(`(() => { window.__buy(G.player, ['8010']); window.__face(150); const m=window.__by('Malphite',200); m.mr=100; G.world.events.length=0; })()`);
for (let i = 0; i < 5; i++) {
  await G(`(() => { const m=window.__by('Malphite',200); m.hp=m.maxHp; window.__hit(100,'magic','Q',true); })()`);
  if (i === 3) { await R.hold(0.2); await R.snap(`${OUT}/keyframes/03_mr_shred_4stacks.png`); }
  await R.hold(0.4);
}
await rec('8010');
await R.hold(0.6);

// 3 3161 专注意志
R.cap('3161：用技能造成伤害，之后技能伤害每层 +3%（最多 4 层，同一技能 1 秒内不重复叠）', 5.6);
await G(`(() => { window.__buy(G.player, ['3161']); window.__face(150); G.world.events.length=0; })()`);
for (const sl of ['Q', 'W', 'E', 'R', 'Q']) {
  await G(`(() => { const m=window.__by('Malphite',200); m.hp=m.maxHp; G.world.damage(G.player, m, 100, 'magic', false, { slot:'${sl}' }); })()`);
  await R.hold(1.1);
}
await rec('3161');
await R.snap(`${OUT}/keyframes/04_spell_amp_stacks.png`);

// 4 2508 命定灰烬：技能伤害灼烧 3 秒
R.cap('2508 命定灰烬：技能命中后灼烧 3 秒，每 0.5 秒 2.5 魔法伤害，共 15', 4.6);
await G(`(() => { window.__buy(G.player, ['2508']); window.__face(150); G.world.events.length=0; window.__hit(1,'true','Q',true); })()`);
await R.hold(1.3); await R.snap(`${OUT}/keyframes/05_burn_ticks.png`); await R.hold(3.0);
await rec('2508');

// 5 3145 海克斯科技发电机
R.cap('3145 发电机：对英雄伤害时额外 65 魔法伤害，冷却 40 秒（第二次不触发）', 4.6);
await G(`(() => { window.__buy(G.player, ['3145']); window.__face(150); G.world.events.length=0; window.__hit(100,'magic','Q',true); })()`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/06_hextech_proc.png`); await R.hold(1.0);
await G(`(() => { const m=window.__by('Malphite',200); m.hp=m.maxHp; window.__hit(100,'magic','W',true); })()`);
await R.hold(1.2);
await rec('3145');

// 6 3814 夜之锋刃：法术护盾
R.cap('3814 夜之锋刃：法术护盾挡下第一个敌方技能（伤害 0），冷却 30 秒', 4.6);
await G(`(() => { const m=window.__by('Malphite',200); window.__buy(G.player, []); window.__buy(m, ['3814']); window.__face(150); m.mr=0; m.armor=0; m.hp=m.maxHp=6000; G.world.events.length=0; })()`);
await R.hold(0.3);
await G(`window.__hit(100,'magic','Q',false)`); // 法术护盾只挡非装备的敌方技能伤害，所以这里不用 proc
await R.hold(0.5); await R.snap(`${OUT}/keyframes/07_spell_shield_block.png`); await R.hold(0.8);
await G(`window.__hit(100,'magic','W',false)`);
await R.hold(1.4);
await rec('3814');

// 7 救赎 3107：地面点选，CastRange 5500
R.cap('救赎 3107：地面点选，落点在 5500 以内。点到 3800 码外的友军脚下', 5.4);
await G(`(() => {
  const w=G.world, u=G.player, gar=window.__by('Garen',100), mid=window.__mid;
  window.__buy(u, ['3107']); window.__park(u, mid[0]-1600, mid[1]); window.__park(gar, mid[0]+2200, mid[1]);
  gar.hp=gar.maxHp*0.25; window.__hp0=gar.hp; w.events.length=0;
  G.lookAt(gar.x, gar.z);
  window.__ok = w.useItem(u, u.items.indexOf('3107'), { x: gar.x, z: gar.z });
  window.__dist=Math.hypot(u.x-gar.x,u.z-gar.z);
})()`);
await R.hold(1.0);
await R.hold(2.2); await R.snap(`${OUT}/keyframes/08_redemption_pulse.png`); await R.hold(1.6);
const red1 = await G(`(() => { const g=window.__by('Garen',100); return { cast:window.__ok, dist:+window.__dist.toFixed(0), hp0:+window.__hp0.toFixed(0), hp1:+g.hp.toFixed(0), ev:G.world.events.filter(e=>e.t==='item'&&e.id==='3107').map(e=>({key:e.key,amt:e.amount})) }; })()`);
log.push({ tag: '3107-ground', ...red1 });

R.cap('救赎点到 8000 码外：落点被截在 5500，8000 码外的友军没有被治疗', 5.0);
await G(`(() => {
  const w=G.world, u=G.player, gar=window.__by('Garen',100), mid=window.__mid;
  u.buffs=[]; w.items.reset(u); window.__buy(u, ['3107']); window.__park(u, mid[0]-3000, mid[1]); window.__park(gar, mid[0]+5000, mid[1]);
  gar.hp=gar.maxHp*0.25; window.__hp0=gar.hp; w.events.length=0; G.lookAt((u.x+gar.x)/2, (u.z+gar.z)/2);
  window.__dist=Math.hypot(u.x-gar.x,u.z-gar.z);
  window.__ok = w.useItem(u, u.items.indexOf('3107'), { x: gar.x, z: gar.z });
})()`);
await R.hold(3.0); await R.snap(`${OUT}/keyframes/09_redemption_clamped.png`); await R.hold(1.8);
const red2 = await G(`(() => { const g=window.__by('Garen',100); return { cast:window.__ok, dist:+window.__dist.toFixed(0), hp0:+window.__hp0.toFixed(0), hp1:+g.hp.toFixed(0) }; })()`);
log.push({ tag: '3107-clamped', ...red2 });

const r = await R.finish(`${OUT}/items_b6.mp4`, true);
writeFileSync(`${OUT}/items_b6.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(red1), JSON.stringify(red2));
