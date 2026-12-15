// 装备第 7 批录屏（峡谷 Map11）：第 6 批遗留（收集者 vs 救主 / 朔极之矛基础急速 / 黯炎 +4% AP）+ 峡谷独有 11 件。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/7';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map11&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b7_frames');
const { G } = R;
const log: any[] = [];
let minutes = 0; void minutes;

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


const rec = async (tag: string, extra = '{}') => {
  const s = await G(`(() => {
    const w=G.world, u=G.player, mal=window.__by('Malphite',200);
    return { tag:'${tag}', t:+w.time.toFixed(2), classic:w.classic,
      ev:w.events.filter(e=>e.t==='item').map(e=>({id:e.id, key:e.key, amt:e.amount!=null?+(+e.amount).toFixed(2):undefined})),
      ann:{ items:u.items.slice(), ap:+u.ap.toFixed(1), ad:+u.ad.toFixed(1), ah:u.abilityHaste, ms:+u.moveSpeed.toFixed(1) },
      mal:{ hp:+mal.hp.toFixed(1), alive:mal.alive, invuln:mal.invuln, items:mal.items.slice(), buffs:mal.buffs.map(b=>({k:b.kind,a:+(+b.amount).toFixed(2),item:b.data?.item})) }, extra:${extra} };
  })()`);
  log.push(s); return s;
};
const revive = () => G(`(() => { const m=window.__by('Malphite',200); m.alive=true; m.invuln=false; m.hp=m.maxHp=6000; m.buffs=[]; })()`);
const kill = (victim = 'Malphite', killer = 'player', assist = '') => G(`(() => { const w=G.world; const m=window.__by('${victim}',200); m.alive=true; m.hp=m.maxHp=6000; m.damagers.set(${killer === 'player' ? 'G.player' : 'window.__by("Garen",100)'}, w.time); w.items.onKill(${killer === 'player' ? 'G.player' : 'window.__by("Garen",100)'}, m, ${assist ? '[G.player]' : '[]'}); })()`);

// 1 收集者 6676 vs 不朽盾弓 6673：先给护盾，护盾吸收后才看是否低于 5%
R.cap('6676 收集者 vs 6673 不朽盾弓：救主先给护盾，护盾吸收（含马尔扎哈自带的被动护盾）后剩余生命 ≥ 5%，不处决', 4.2);
await G(`(() => { const m=window.__by('Malphite',200); window.__buy(G.player, ['6676']); window.__buy(m, ['6673']); window.__face(150); m.mr=0; m.armor=0; m.maxHp=8000; m.hp=2600; G.world.events.length=0; })()`);
await R.hold(0.4);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 2500, 'true', false, { slot: 'Q' })`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/01_collector_after_lifeline.png`); await R.hold(0.8);
await rec('6676-vs-6673-survive');
R.cap('救主冷却中：同样的一击 → 打到 100 血（1.25%）→ 收集者处决', 3.6);
await G(`(() => { const m=window.__by('Malphite',200); m.buffs=[]; m.hp=2600; G.world.events.length=0; G.world.damage(G.player, m, 2500, 'true', false, { slot: 'Q' }); })()`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/02_collector_execute.png`); await R.hold(0.9);
await rec('6676-execute');
await revive();

// 2 朔极之矛 3161 基础技能急速 25 + 黯炎 2503 +4% AP
R.cap('3161 朔极之矛：基础技能急速 25，只作用于非终极技能（Q 冷却 ×100/125，R 不变）', 3.6);
await G(`(() => { const u=G.player; window.__buy(u, ['3161']); window.__face(150); })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/03_shojin_basic_haste.png`);
await rec('3161-basic-haste', `(() => { const u=G.player; return { basicHaste:G.world.items.basicHaste(u), panelAH:u.abilityHaste, ultHaste:u.ultHaste }; })()`);
await R.hold(1.0);
R.cap('2503 黯炎火炬：每个被灼烧的敌方英雄 +4% 法术强度（并入 apAmp，和死亡之帽相加）', 4.4);
await G(`(() => { window.__buy(G.player, ['2503']); window.__face(150); window.__ap0 = G.player.ap; })()`);
await R.hold(0.4);
await G(`window.__hit(1,'true','Q',true)`);
await R.hold(0.8); await R.snap(`${OUT}/keyframes/04_blackfire_ap.png`); await R.hold(0.8);
await rec('2503-ap', `({ ap0:window.__ap0, ap1:G.player.ap })`);
await G(`(() => { const m=window.__by('Malphite',200); m.buffs=[]; G.world.items.reset(m); })()`);

// 3 守护天使 3026
R.cap('3026 守护天使：致命伤害 → 4 秒凝滞（无敌、不可选中）', 4.6);
await G(`(() => { const m=window.__by('Malphite',200); window.__buy(G.player, []); window.__buy(m, ['3026']); window.__face(150); m.mr=0; m.armor=0; m.maxHp=3000; m.hp=300; m.mp=0; G.world.events.length=0; })()`);
await R.hold(0.3);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 5000, 'true', false, { slot: 'Q' })`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/05_ga_stasis.png`);
await rec('3026-stasis');
await R.hold(3.2);
R.cap('复活：回复 50% 基础生命、100% 最大法力，300 秒冷却', 2.8);
await R.hold(1.0); await R.snap(`${OUT}/keyframes/06_ga_revived.png`);
await rec('3026-revived');
R.cap('冷却内再一次致命伤害 → 这次真的死了', 2.8);
await G(`(() => { const m=window.__by('Malphite',200); G.world.events.length=0; G.world.damage(G.player, m, 99999, 'true', false, { slot: 'Q' }); })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/07_ga_second_death.png`); await R.hold(1.0);
await rec('3026-second');
await revive(); await G(`window.__by('Malphite',200).items.length=0; G.world.items.reset(window.__by('Malphite',200))`);

// 4 梅贾 3041
R.cap('3041 梅贾的窃魂卷：击杀 +4 层、助攻 +2 层，每层 +5 法强，10 层起 +10% 移速', 4.6);
await G(`(() => { window.__buy(G.player, ['3041']); window.__face(150); window.__ap0=G.player.ap; })()`);
await R.hold(0.4);
await kill('Malphite', 'player');
await R.hold(0.5); await R.snap(`${OUT}/keyframes/08_mejai_4stacks.png`);
await kill('Lux', 'player'); await kill('Yasuo', 'player');
await R.hold(0.8); await R.snap(`${OUT}/keyframes/09_mejai_12stacks.png`); await R.hold(0.6);
await rec('3041', `({ ap0:window.__ap0 })`);
await revive();

// 5 不朽之路 3168
R.cap('3168 不朽之路：参与击杀叠全能吸血；高于 50% 生命 +4% 伤害', 4.0);
await G(`(() => { window.__buy(G.player, ['3168']); window.__face(150); G.player.hp=G.player.maxHp*0.9; G.world.events.length=0; })()`);
await R.hold(0.3);
await kill('Malphite', 'player'); await G(`(() => { const m=window.__by('Malphite',200); m.hp=m.maxHp; G.player.hp=G.player.maxHp*0.6; window.__hit(200,'physical','Q',true); })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/10_immortal_path.png`); await R.hold(0.6);
await rec('3168');
await revive();

// 6 迅速进军 3170 / 猩红明朗 3171
R.cap('3170 迅速进军：25% 减速抗性（40% 减速只剩 30%）+ 适应之力 = 5% 移速', 3.6);
await G(`(() => { const u=G.player; window.__buy(u, ['3170']); window.__face(150); u.buffs=[]; window.__ap0=u.ap; })()`);
await R.hold(0.3);
await G(`(() => { const u=G.player, m=window.__by('Malphite',200); G.world.addBuff(u, { kind:'slow', amount:0.4, until:G.world.time+3, src:m }); })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/11_swiftmarch.png`);
await rec('3170', `({ slow:G.player.buffs.filter(b=>b.kind==='slow').map(b=>+b.amount.toFixed(3)), ap0:window.__ap0, slowResist:G.player.slowResist })`);
await R.hold(0.6);
R.cap('3171 猩红明朗：技能伤害英雄 → 4 秒移速加成（远程 +8%）', 3.6);
await G(`(() => { const u=G.player; window.__buy(u, ['3171']); window.__face(150); u.buffs=[]; })()`);
await R.hold(0.3);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 100, 'magic', false, { slot: 'Q' })`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/12_crimson_haste.png`);
await rec('3171', `({ ms:G.player.buffs.filter(b=>b.kind==='ms').map(b=>({a:+b.amount.toFixed(3),item:b.data?.item})), sh:G.player.summonerHaste, ah:G.player.abilityHaste })`);
await R.hold(0.6);

// 7 带链碾碎者 3173 / 装甲战靴 3174 / 灵能使之靴 3175
R.cap('3173 带链碾碎者：受英雄魔法伤害后获得魔法护盾（90 + 等级项 + 8% 额外生命，15 秒冷却）', 4.2);
await G(`(() => { const m=window.__by('Malphite',200); window.__buy(G.player, []); window.__buy(m, ['3173']); window.__face(150); m.mr=0; m.armor=0; m.maxHp=m.hp=6000; G.world.events.length=0; })()`);
await R.hold(0.3);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 100, 'magic', false, { slot: 'Q' })`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/13_chainlaced_shield.png`);
await rec('3173'); await R.hold(0.8);
R.cap('3174 装甲战靴：普攻 −10%（防御塔除外）；受英雄物理伤害后获得物理护盾', 4.2);
await G(`(() => { const m=window.__by('Malphite',200); G.world.items.reset(m); window.__buy(m, ['3174']); window.__face(150); m.mr=0; m.armor=0; m.maxHp=m.hp=6000; m.buffs=[]; G.world.events.length=0; })()`);
await R.hold(0.3);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 100, 'physical', false, { slot: 'Q' })`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/14_armored_advance_shield.png`);
await rec('3174'); await R.hold(0.8);
R.cap('3175 灵能使之靴：20 平坦 + 8% 法术穿透。魔抗 100 的目标，同样 100 魔法伤害 50 → 58', 4.2);
await G(`(() => { const u=G.player, m=window.__by('Malphite',200); G.world.items.reset(m); m.buffs=[]; window.__buy(m, []); window.__buy(u, []); window.__face(150); m.maxHp=m.hp=6000; m.mr=100; m.armor=0; G.world.events.length=0; window.__hit(100,'magic','Q',true); })()`);
await R.hold(0.8);
await G(`(() => { const u=G.player, m=window.__by('Malphite',200); window.__buy(u, ['3175']); m.hp=m.maxHp; m.mr=100; window.__face(150); m.mr=100; window.__hit(100,'magic','W',true); })()`);
await R.hold(0.5); await R.snap(`${OUT}/keyframes/15_spellslinger_pen.png`);
await rec('3175', `({ flatPen:G.player.flatMagicPen, pctPen:G.player.percentMagicPen })`); await R.hold(0.8);

// 8 破垒者 2520
R.cap('2520 破垒者：成型炸药（远程 33.5 真实伤害，20 秒冷却）', 3.8);
await G(`(() => { const m=window.__by('Malphite',200); G.world.items.reset(m); m.buffs=[]; window.__buy(m, []); window.__buy(G.player, ['2520']); window.__face(150); m.maxHp=m.hp=6000; G.world.events.length=0; })()`);
await R.hold(0.3);
await G(`G.world.damage(G.player, window.__by('Malphite',200), 100, 'magic', false, { slot: 'Q' })`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/16_bastionbreaker_shaped.png`); await R.hold(0.6);
await rec('2520-shaped');
R.cap('参与击杀 3 秒内被你打过的英雄 → 破坏：下一次对防御塔的普攻 3 秒内 600 真实伤害', 5.2);
await G(`(() => {
  const w=G.world, u=G.player, tur=w.units.find(x=>x.kind==='turret'&&x.sub!=='shrine'&&x.team===200&&x.alive&&x.targetable);
  window.__tur=tur; window.__park(u, tur.x-1100, tur.z); u.invuln=true; /* 防御塔会打安妮，录像里只演示破坏的伤害，所以让安妮不可选中 */ G.lookAt((u.x+tur.x)/2,(u.z+tur.z)/2); w.events.length=0; window.__tur0=tur.hp;
  const m=window.__by('Malphite',200); m.alive=true; m.hp=m.maxHp=6000; m.damagers.set(u, w.time); w.items.onKill(u, m, []);
  w.items.onAttackHit(u, tur, false);
})()`);
await R.hold(1.6); await R.snap(`${OUT}/keyframes/17_bastionbreaker_sabotage.png`); await R.hold(2.2);
await rec('2520-sabotage', `({ tur0:window.__tur0, tur1:window.__tur.hp })`);
await G(`(() => { const m=window.__by('Malphite',200); m.alive=true; m.hp=m.maxHp=6000; m.buffs=[]; G.player.invuln=false; })()`);

// 9 狂妄 6697
R.cap('6697 狂妄：参与击杀 3 秒内被你打过的英雄 → 永久 +1 层，+AD 90 秒（峡谷：远程 10 + 2×层）', 4.4);
await G(`(() => { window.__buy(G.player, ['6697']); window.__face(150); window.__ad0=G.player.ad; })()`);
await R.hold(0.3);
await G(`(() => { const w=G.world, m=window.__by('Malphite',200); m.hp=m.maxHp=6000; m.damagers.set(G.player, w.time); w.items.onKill(G.player, m, []); })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/18_hubris_stack1.png`);
await G(`(() => { const w=G.world, m=window.__by('Malphite',200); m.alive=true; m.damagers.set(G.player, w.time); w.items.onKill(G.player, m, []); })()`);
await R.hold(0.8); await R.snap(`${OUT}/keyframes/19_hubris_stack2.png`); await R.hold(0.6);
await rec('6697', `({ ad0:window.__ad0, ad1:G.player.ad })`);

const r = await R.finish(`${OUT}/items_b7.mp4`, true);
writeFileSync(`${OUT}/items_b7.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames);
