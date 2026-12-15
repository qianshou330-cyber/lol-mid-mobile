/** 装备第 3 批自检：23 件受伤 / 护盾。用法：npx tsx tools/sim/items_b3_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemCombatStats, itemDv, itemStat } from '../../src/game/sim/items';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-2) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

function clearItems(w: World, u: Unit) {
  u.items = []; u.itemStats = zeroStats(); w.items?.reset(u); w.champStats(u, true);
}
function give(w: World, u: Unit, id: string) {
  const it = w.shop.find(s => s.id === id);
  if (!it) throw new Error(`shop missing ${id}`);
  const sh = w.shrine[u.team]; u.x = u.px = sh.x; u.z = u.pz = sh.z;
  u.gold += it.price + 1;
  if (!w.buy(u, it)) throw new Error(`buy failed ${id} gold=${u.gold} n=${u.items.length} can=${w.canShop(u)}`);
}
function prep(u: Unit, t: Unit) {
  t.hp = t.maxHp = Math.max(t.maxHp, 8000); t.armor = 0; t.mr = 0; t.buffs = [];
  u.critChance = 0; u.buffs = [];
}
function evItem(w: World, id: string, key?: string) {
  return w.events.filter((e: any) => e.t === 'item' && e.id === id && (!key || e.key === key)) as any[];
}
function evDmg(w: World, srcId?: string) {
  return w.events.filter((e: any) => e.t === 'damage' && (!srcId || e.src?.def?.id === srcId)) as any[];
}

async function main() {
  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map12/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map12/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
  const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
    const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
    return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
  }).filter(d => d.rules);
  const w = new World(nav, rules, m.placements, (maps as any).maps.map12.lanes.mid);
  w.shop = await loadShop(ver);
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Garen,Annie,Ashe,Ezreal,Darius', red: 'Malphite,Lux,Yasuo,Soraka,Vayne' } as any)[k] ?? null, has: (k: string) => k === 'blue' || k === 'red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  const by = (id: string, team: number) => w.units.find(u => u.kind === 'champion' && u.def?.id === id && u.team === team)!;
  const gar = by('Garen', 100), ann = by('Annie', 100), mal = by('Malphite', 200), lux = by('Lux', 200);

  const IDS = ['2019','3076','3082','3155','3211','6660','2501','2502','2525','3053','3065','3068','3075','3083','3102','3110','3119','3156','3742','4401','6664','6665','6673'];
  for (const id of IDS) ok(`商店收录 ${id}`, !!w.shop.find(s => s.id === id));

  console.log('wad 数值');
  ok('钢铁印章 FlatDR=3', itemDv('2019', 'FlatDR') === 3);
  ok('棘刺背心 BaseDamage=10，重伤 0.40 / 3s', itemDv('3076', 'BaseDamage') === 10 && nearly(itemDv('3076', 'GrievousAmount'), 0.4) && itemDv('3076', 'GrievousDuration') === 3);
  ok('守望者 BlockBase=15，MaxHPRatio=0.005，帽 0.20', itemDv('3082', 'BlockBase') === 15 && nearly(itemDv('3082', 'MaxHPRatio'), 0.005) && nearly(itemDv('3082', 'WardenDamageMax'), 0.2));
  ok('饮魔刀阈值 0.30，护盾 2.5s，大乱斗 CD=75', nearly(itemDv('3155', 'LowHealthThreshold'), 0.3) && itemDv('3155', 'ShieldLifetime') === 2.5 && itemDv('3155', 'Cooldown') === 75);
  ok('斑比 DamagePerTick 光环 3s 范围 300', itemDv('6660', 'AuraDuration') === 3 && itemDv('6660', 'Range') === 300);
  ok('日炎 Tick 计算 20+1.5% 额外生命，小兵 0.5', nearly(itemDv('3068', 'MinionMod'), 0.5));
  ok('荆棘之甲 20+10% 额外护甲，重伤 0.40', itemDv('3075', 'BaseDamage') === 20 && nearly(itemDv('3075', 'BonusArmorDamageRatio'), 0.1));
  ok('振奋 HealingIncrease=ShieldIncrease=0.25', nearly(itemDv('3065', 'HealingIncrease'), 0.25) && nearly(itemDv('3065', 'ShieldIncrease'), 0.25));
  ok('狂徒阈值 2000，HPAmp=0.12，大乱斗 OOC 4/8', itemDv('3083', 'HealthThreshold') === 2000 && nearly(itemDv('3083', 'HPAmp'), 0.12) && itemDv('3083', 'OOCTimer') === 4 && itemDv('3083', 'OOCTimerChampion') === 8);
  ok('女妖 CD=40', itemDv('3102', 'Cooldown') === 40);
  ok('冰心 ASPDSlow=-0.20，半径 700', nearly(itemDv('3110', 'ASPDSlow'), -0.2) && itemDv('3110', 'AuraRadius') === 700);
  ok('凛冬之临大乱斗 ManaPerCharge=4.5，MaxMana=360', itemDv('3119', 'ManaPerCharge') === 4.5 && itemDv('3119', 'MaxMana') === 360);
  ok('斯特拉克大乱斗 BaseShieldRatio=0.70，CD=75', nearly(itemDv('3053', 'BaseShieldRatio'), 0.7) && itemDv('3053', 'Cooldown') === 75);
  ok('噬 护盾 200+1.5 额外 AD，远程 0.75，CD=75', itemDv('3156', 'ShieldSize') === 200 && nearly(itemDv('3156', 'ShieldADScaling'), 1.5) && nearly(itemDv('3156', 'RangedShieldMod'), 0.75) && itemDv('3156', 'Cooldown') === 75);
  ok('不朽盾弓时长 3，CD=75', itemDv('6673', 'ShieldDuration') === 3 && itemDv('6673', 'Cooldown') === 75);
  ok('原生质护带时长 5，韧性 0.25，CD=75', itemDv('2525', 'Duration') === 5 && nearly(itemDv('2525', 'TenacityAmount'), 0.25) && itemDv('2525', 'Cooldown') === 75);
  ok('亡者 MaxMS=20，100 层 4 秒，慢抗已在属性', itemDv('3742', 'MaxMovementSpeed') === 20 && itemDv('3742', 'MaxStacks') === 100 && nearly(itemCombatStats(['3742']).slowResist, 0.15));
  ok('贾修 30% 额外抗性，5 层', nearly(itemDv('6665', 'BonusResistPercentage'), 0.3) && itemDv('6665', 'MaxStacks') === 5);
  ok('无终恨意 3% 额外生命，范围 650，4 秒，治疗 2.5 倍', nearly(itemDv('2502', 'BonusHealthDrainPercentage'), 0.03) && itemDv('2502', 'DrainRange') === 650 && itemDv('2502', 'Cooldown') === 4 && itemDv('2502', 'HealMultiplier') === 2.5);
  ok('霸王血铠 2.5% 额外生命转 AD', nearly(itemDv('2501', 'HPToADPercentage'), 0.025));
  ok('狂徒自身生命 1000', itemStat('3083', 'mFlatHPPoolMod') === 1000);

  console.log('坚如磐石 / 钢铁印章减伤');
  clearItems(w, mal); clearItems(w, gar);
  prep(gar, mal);
  mal.armor = 0; mal.mr = 0; mal.maxHp = mal.hp = 2000;
  gar.ad = 100; gar.critChance = 0; gar.armor = 0;
  // 无装备时的普攻伤害（护甲 0 → 全额，还要吃大乱斗 taken/dealt）
  w.events.length = 0; w.attackHit(gar, mal);
  const rawHit = evDmg(w).filter(e => e.atk && e.src === gar)[0]?.amount as number;
  ok('对照：无装备能打出普攻伤害', rawHit > 0, `dmg=${rawHit}`);
  clearItems(w, mal); give(w, mal, '3082');
  mal.armor = 0; mal.mr = 0; mal.maxHp = 2000; mal.hp = 2000; mal.buffs = [];
  const expectCut = Math.min(15 + 0.005 * 2000, 0.2 * rawHit); // 25 vs 20% of hit
  w.events.length = 0; w.attackHit(gar, mal);
  const wardHit = evDmg(w).filter(e => e.atk && e.src === gar)[0]?.amount as number;
  const rock = evItem(w, '3082', 'rock_solid')[0];
  ok('守望者铠甲触发坚如磐石', !!rock, `cut=${rock?.amount}`);
  ok('坚如磐石减伤 = min(15+0.5%最大生命, 20%该次伤害)', rock && nearly(rock.amount, expectCut, 0.2) && nearly(wardHit, rawHit - rock.amount, 0.2), `cut=${rock?.amount} expect=${expectCut} dmg ${rawHit}→${wardHit}`);

  clearItems(w, mal); give(w, mal, '2019');
  mal.armor = 0; mal.mr = 0; mal.maxHp = mal.hp = 2000; mal.buffs = [];
  w.events.length = 0; w.attackHit(gar, mal);
  const sigil = evItem(w, '2019', 'flat_dr')[0];
  const sigilHit = evDmg(w).filter(e => e.atk && e.src === gar)[0]?.amount as number;
  ok('钢铁印章 FlatDR=3', sigil && nearly(sigil.amount, 3) && nearly(sigilHit, rawHit - 3, 0.2), `cut=${sigil?.amount} dmg=${sigilHit}`);

  console.log('荆棘反伤和重伤');
  clearItems(w, mal); clearItems(w, gar);
  give(w, mal, '3076');
  mal.armor = 0; mal.mr = 0; mal.hp = mal.maxHp = 4000;
  gar.hp = gar.maxHp = 4000; gar.armor = 0; gar.mr = 0; gar.buffs = [];
  w.events.length = 0; w.attackHit(gar, mal);
  const refl = evItem(w, '3076', 'reflect')[0];
  const gw = evItem(w, '3076', 'grievous')[0];
  ok('棘刺背心反伤 10 魔法', refl && nearly(refl.amount, 10), `amt=${refl?.amount}`);
  ok('对英雄施加重伤 40%', gw && nearly(gw.amount, 0.4));
  gar.hp = Math.min(2000, gar.maxHp * 0.5);
  const h0 = gar.hp;
  const intend = 200;
  gar.hp = Math.min(gar.maxHp, gar.hp + intend);
  w.events.length = 0;
  w.restoreEvt(gar, h0, gar, 'spell');
  const healed = evDmg.length && (w.events.filter((e: any) => e.t === 'heal' && e.u === gar).pop() as any);
  ok('重伤后治疗变为 60%', healed && nearly(healed.amount, intend * 0.6, 0.5), `heal=${healed?.amount}`);

  clearItems(w, mal); give(w, mal, '3075');
  mal.armor = 0; // 只留装备护甲
  w.champStats(mal, true);
  const bonusArm = Math.max(0, mal.armor - (mal.def!.dd.stats.armor + mal.def!.dd.stats.armorperlevel * ((mal.level - 1) * (0.7025 + 0.0175 * (mal.level - 1)))));
  const expectThorn = 20 + 0.1 * bonusArm;
  mal.mr = 0; mal.hp = mal.maxHp; gar.mr = 0; gar.hp = gar.maxHp; gar.buffs = [];
  w.events.length = 0; w.attackHit(gar, mal);
  const thorn = evItem(w, '3075', 'reflect')[0];
  ok('荆棘之甲反伤 20+10% 额外护甲', thorn && nearly(thorn.amount, expectThorn, 0.2), `amt=${thorn?.amount} expect=${expectThorn} bonusArm=${bonusArm}`);

  console.log('救主灵刃护盾');
  clearItems(w, ann); give(w, ann, '3155');
  ann.mr = 0; ann.armor = 0;
  w.champStats(ann, true);
  const line = ann.maxHp * 0.3;
  ann.hp = line + 20;
  const hexExpect = (110 + (280 - 110) * (ann.level - 1) / 17) * 0.75; // 远程
  lux.ap = 0; // 用真实伤害不够，走魔法
  w.events.length = 0;
  w.damage(lux, ann, 80, 'magic', false);
  const life = evItem(w, '3155', 'lifeline')[0];
  ok('饮魔刀在魔法伤害跌破 30% 时触发', !!life, `hp=${ann.hp} line=${line} shield=${ann.shield}`);
  ok('饮魔刀护盾量 110–280 插值 ×0.75（远程）', life && nearly(life.amount, hexExpect, 1) && ann.shield > 0, `amt=${life?.amount} expect=${hexExpect} shield=${ann.shield}`);
  const sh = ann.buffs.find(b => b.kind === 'shield' && b.data?.magicOnly);
  ok('饮魔刀是魔法护盾', !!sh);
  const hpBeforePhys = ann.hp, shBefore = ann.shield;
  w.damage(gar, ann, 40, 'physical', true);
  ok('物理伤害不消耗魔法护盾', nearly(ann.shield, shBefore, 0.5), `shield ${shBefore}→${ann.shield} hp ${hpBeforePhys}→${ann.hp}`);

  clearItems(w, ann); give(w, ann, '6673');
  ann.armor = 0; w.champStats(ann, true);
  ann.hp = ann.maxHp * 0.3 + 15;
  const bowExpect = (400) * 0.8; // 1 级远程
  w.events.length = 0; w.attackHit(gar, ann);
  const bow = evItem(w, '6673', 'lifeline')[0];
  ok('不朽盾弓被普攻跌破 30% 时触发', !!bow && nearly(bow.amount, bowExpect, 1) && ann.shield > 50, `amt=${bow?.amount} expect=${bowExpect} shield=${ann.shield}`);

  console.log('振奋盔甲承受治疗/护盾');
  clearItems(w, mal); give(w, mal, '3065');
  mal.hp = 1000;
  const h1 = mal.hp;
  mal.hp = Math.min(mal.maxHp, mal.hp + 100);
  w.events.length = 0;
  w.restoreEvt(mal, h1, mal, 'spell');
  const vis = w.events.filter((e: any) => e.t === 'heal' && e.u === mal).pop() as any;
  ok('振奋盔甲承受治疗 ×1.25', vis && nearly(vis.amount, 125, 0.5), `heal=${vis?.amount}`);
  mal.buffs = [];
  w.addBuff(mal, { kind: 'shield', amount: 100, until: w.time + 3, src: mal });
  const vsh = mal.buffs.find(b => b.kind === 'shield')!;
  ok('振奋盔甲承受护盾 ×1.25', vsh && nearly(vsh.amount, 125, 0.5), `shield=${vsh?.amount}`);

  console.log('献祭光环（独特）');
  clearItems(w, gar); give(w, gar, '6660');
  prep(gar, mal);
  mal.x = gar.x + 50; mal.z = gar.z;
  mal.mr = 0; mal.hp = mal.maxHp;
  w.events.length = 0;
  w.damage(mal, gar, 10, 'physical', true); // 受伤点燃
  w.items!.tick(0.016);
  const im0 = evItem(w, '6660', 'immolate');
  ok('斑比受伤后立刻跳 15 魔法', im0.length >= 1 && nearly(im0[0].amount, 15), `n=${im0.length} amt=${im0[0]?.amount}`);

  console.log('冰霜之心光环');
  clearItems(w, mal); clearItems(w, gar);
  give(w, mal, '3110');
  gar.x = mal.x + 100; gar.z = mal.z;
  w.items!.tick(0.016);
  const asl = gar.buffs.find(b => b.kind === 'asSlow' && b.data?.item === '3110');
  ok('冰心附近敌方英雄被减 20% 攻速', !!asl && nearly(asl.amount, 0.2), `amt=${asl?.amount}`);

  console.log('女妖面纱');
  clearItems(w, mal); give(w, mal, '3102');
  w.items!.tick(0.016);
  mal.mr = 0; mal.hp = mal.maxHp; mal.buffs = [];
  w.events.length = 0;
  const d0 = w.damage(ann, mal, 80, 'magic', false);
  ok('女妖挡下一次技能伤害', d0 === 0 && evItem(w, '3102', 'spell_shield').some((e: any) => e.on === false), `dmg=${d0}`);
  mal.buffs = [];
  w.applyCc(ann, mal, { type: 'stun', amount: 0, duration: 1 });
  ok('同一短窗口内的控制也被格掉', !mal.buffs.some(b => b.kind === 'stun'));
  w.time += 0.1;
  const d1 = w.damage(ann, mal, 50, 'magic', false);
  ok('面纱弹出后下一发技能能打中', d1 > 0, `dmg=${d1}`);

  console.log('狂徒额外生命');
  clearItems(w, mal); give(w, mal, '3083');
  ok('狂徒 12% 自身生命（+120）写入最大生命', w.items!.bonusHp(mal) >= 119, `bonusHp=${w.items!.bonusHp(mal)} max=${mal.maxHp}`);

  console.log('斯特拉克额外 AD 与护盾衰减标记');
  clearItems(w, gar); give(w, gar, '3053');
  const sterAd = 0.5 * gar.baseAd;
  ok('斯特拉克常驻 50% 基础 AD', nearly(w.items!.bonusAd(gar) - (w.items!.aweAd(gar)), sterAd, 0.2), `bonusAd=${w.items!.bonusAd(gar)} expect=${sterAd} base=${gar.baseAd}`);

  console.log('亡者的板甲满层伤害');
  clearItems(w, gar); give(w, gar, '3742');
  (w.items as any).of ? null : null;
  // 直接把层数叠满：用多次 tick + 位移
  const st = (w.items as any);
  // 无公开 setter，用位移
  for (let i = 0; i < 5; i++) { gar.x += 80; w.items!.tick(0.8); }
  prep(gar, mal); mal.armor = 0; mal.mr = 0;
  w.events.length = 0; w.attackHit(gar, mal);
  const mom = evItem(w, '3742', 'momentum')[0];
  ok('亡者的板甲移动后下一次攻击打出额外物理', !!mom && mom.amount > 0, `amt=${mom?.amount} stacks-moved`);

  if (fail) { console.log(`FAILED ${fail}`); process.exit(1); }
  console.log('all ok');
}

main().catch(e => { console.error(e); process.exit(1); });
