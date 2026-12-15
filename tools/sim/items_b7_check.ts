/** 装备第 7 批自检：第 6 批遗留（收集者先后 / 朔极之矛基础急速 / 黯炎乘区）+ 峡谷独有 11 件。用法：npx tsx tools/sim/items_b7_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemDv, itemStat } from '../../src/game/sim/items';
import { spellInfo } from '../../src/game/sim/spells';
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
/** 峡谷独有件现行 Map12 商店里没有（商店按地图过滤在单独提交里做）：这里按和 loadShop 相同的规则直接从 DD 造 ShopItem。 */
let DD_ITEMS: Record<string, any> = {};
function rift(id: string) {
  const it = DD_ITEMS[id]; const s = it.stats ?? {};
  return { id, name: it.name, price: it.gold.total, icon: '', tags: it.tags ?? [], depth: it.depth ?? 1, stats: {
    hp: s.FlatHPPoolMod ?? 0, mp: s.FlatMPPoolMod ?? 0, ad: s.FlatPhysicalDamageMod ?? 0, ap: s.FlatMagicDamageMod ?? 0, armor: s.FlatArmorMod ?? 0, mr: s.FlatSpellBlockMod ?? 0,
    as: s.PercentAttackSpeedMod ?? 0, ms: s.FlatMovementSpeedMod ?? 0, msPct: s.PercentMovementSpeedMod ?? 0, hpRegen: s.FlatHPRegenMod ?? 0, lifesteal: s.PercentLifeStealMod ?? 0, crit: s.FlatCritChanceMod ?? 0 } };
}
function give(w: World, u: Unit, id: string) {
  const it = w.shop.find(s => s.id === id) ?? rift(id);
  if (!it) throw new Error(`shop missing ${id}`);
  const sh = w.shrine[u.team]; u.x = u.px = sh.x; u.z = u.pz = sh.z;
  u.gold += it.price + 1;
  if (!w.buy(u, it)) throw new Error(`buy failed ${id} gold=${u.gold} n=${u.items.length} can=${w.canShop(u)}`);
}
function evItem(w: World, id: string, key?: string) {
  return w.events.filter((e: any) => e.t === 'item' && e.id === id && (!key || e.key === key)) as any[];
}
function advance(w: World, sec: number) {
  (w as any).time += sec;
  w.items!.tick(sec);
}
function place(a: Unit, b: Unit, dist: number) {
  a.x = a.px = 0; a.z = a.pz = 0;
  b.x = b.px = dist; b.z = b.pz = 0;
}

async function main() {
  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  DD_ITEMS = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/item.json`, 'utf8')).data;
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
  const gar = by('Garen', 100), ann = by('Annie', 100), ash = by('Ashe', 100), mal = by('Malphite', 200), lux = by('Lux', 200);


  const baseMp = (u: Unit) => { const st = u.def!.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1)); return st.mp + st.mpperlevel * f; };
  const baseHp = (u: Unit) => { const s = u.def!.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1)); return s.hp + s.hpperlevel * f; };
  const clearAll = () => { for (const u of [gar, ann, ash, mal, lux]) { clearItems(w, u); u.buffs = []; u.invuln = false; u.alive = true; u.mr = 0; u.armor = 0; u.hp = u.maxHp; } };
  const fresh = (t: Unit) => { t.buffs = []; t.hp = t.maxHp = 8000; t.mr = 0; t.armor = 0; t.alive = true; };
  const dmg = (a: Unit, t: Unit, raw: number, type: 'physical' | 'magic' | 'true', atk = false, slot?: string) => { t.hp = t.maxHp; return w.damage(a, t, raw, type, atk, atk ? undefined : { slot: slot ?? 'Q' }); };
  const cdOf = (u: Unit, id: string) => w.items!.itemCd(u, u.items.indexOf(id));
  const hpHeal = (u: Unit) => w.items!.modifyHeal(u, 100, null);

  console.log('遗留 1：收集者 6676 处决与救主（Lifeline）的先后');
  const hitLow = (hp: number, raw: number) => { mal.maxHp = 8000; mal.hp = hp; return w.damage(gar, mal, raw, 'true', false, { slot: 'Q' }); };
  clearAll(); fresh(mal); give(w, gar, '6676'); place(gar, mal, 200);
  hitLow(2600, 2500); ok('无救主：打到 100 血（1.25%）→ 处决', !mal.alive, `alive=${mal.alive}`);
  clearAll(); fresh(mal); give(w, gar, '6676'); give(w, mal, '6673'); place(gar, mal, 200);
  w.events.length = 0; hitLow(2600, 2500);
  const lf = evItem(w, '6673', 'lifeline')[0];
  ok('有不朽盾弓：先给护盾，护盾吸收后生命不到 5% 才处决 → 这里护盾够，活下来', mal.alive && !!lf && mal.hp > 8000 * 0.05, `alive=${mal.alive} hp=${mal.hp.toFixed(0)} shield=${lf?.amount?.toFixed(0)}`);
  ok('活下来时没有处决事件', evItem(w, '6676', 'execute').length === 0);
  // 救主冷却中：第二下照样处决
  w.events.length = 0; mal.buffs = []; hitLow(2600, 2500);
  ok('救主冷却中 → 照样处决', !mal.alive && evItem(w, '6676', 'execute').length === 1, `alive=${mal.alive}`);
  // 护盾吸不完且剩余会让生命低于 5% → 处决（护盾不拦原始伤害）
  clearAll(); fresh(mal); give(w, gar, '6676'); give(w, mal, '6673'); place(gar, mal, 200);

  console.log('遗留 2：朔极之矛 3161 基础技能急速 25（只对非终极技能）');
  clearAll(); const qBase = spellInfo(ann, 'Q').cd, rBase = spellInfo(ann, 'R').cd;
  give(w, ann, '3161');
  ok('3161 wad DV AHBase = 25', itemDv('3161', 'AHBase') === 25);
  ok('Q 冷却 ×100/125', nearly(spellInfo(ann, 'Q').cd, qBase * 100 / 125, 1e-6), `${qBase} → ${spellInfo(ann, 'Q').cd}`);
  ok('R 冷却不变', nearly(spellInfo(ann, 'R').cd, rBase, 1e-6), `${rBase} → ${spellInfo(ann, 'R').cd}`);
  ok('abilityHaste 面板值不含基础急速', ann.abilityHaste === 0, `${ann.abilityHaste}`);

  console.log('遗留 3：黯炎火炬 2503 +4% AP，乘区与死亡之帽相加');
  clearAll(); give(w, ann, '2503'); fresh(mal); place(ann, mal, 300);
  const ap0 = ann.ap; w.damage(ann, mal, 1, 'true', false, { slot: 'Q' }); advance(w, 0.1);
  ok('wad DV APPerStack = 0.04', nearly(itemDv('2503', 'APPerStack'), 0.04, 1e-6));
  ok('被灼烧英雄 +1 → AP ×1.04', nearly(ann.ap / ap0, 1.04, 1e-3), `${ap0} → ${ann.ap}`);
  clearAll(); give(w, ann, '3089'); give(w, ann, '2503'); fresh(mal); place(ann, mal, 300);
  const apD = ann.ap; w.damage(ann, mal, 1, 'true', false, { slot: 'Q' }); advance(w, 0.1);
  ok('与死亡之帽相加：(1+0.35+0.04) / (1+0.35)', nearly(ann.ap / apD, 1.39 / 1.35, 2e-3), `${apD} → ${ann.ap}`);


  const evs = (id: string, key?: string) => evItem(w, id, key);
  const turret = w.units.find(u => u.kind === 'turret' && u.sub !== 'shrine')!;
  const takedown = (killer: Unit, victim: Unit, assists: Unit[] = []) => { victim.damagers.set(killer, w.time); w.items!.onKill(killer, victim, assists); };

  console.log('2520 破垒者：属性 + 成型炸药 + 破坏');
  clearAll(); fresh(mal); give(w, gar, '2520'); place(gar, mal, 200);
  ok('2520 属性：55 AD / 15 技能急速 / 18 穿甲', gar.itemStats.ad === 55 && gar.abilityHaste === 15 && gar.lethality === 18, `ad=${gar.itemStats.ad} ah=${gar.abilityHaste} leth=${gar.lethality}`);
  w.events.length = 0; w.damage(gar, mal, 100, 'magic', false, { slot: 'Q' });
  const sc = evs('2520', 'shaped_charge');
  ok('成型炸药：近战 40 + 1.5×18 = 67 真实伤害', sc.length === 1 && nearly(sc[0].amount, 67, 1e-6), `${sc[0]?.amount}`);
  w.events.length = 0; w.damage(gar, mal, 100, 'magic', false, { slot: 'W' });
  ok('成型炸药 20 秒冷却：第二次不触发', evs('2520', 'shaped_charge').length === 0);
  advance(w, 20.5); w.events.length = 0; w.damage(gar, mal, 100, 'magic', false, { slot: 'E' });
  ok('20 秒后再次触发', evs('2520', 'shaped_charge').length === 1);
  clearAll(); fresh(mal); give(w, ann, '2520'); place(ann, mal, 300); w.events.length = 0; w.damage(ann, mal, 100, 'magic', false, { slot: 'Q' });
  ok('远程 ×0.5 = 33.5', nearly(evs('2520', 'shaped_charge')[0]?.amount ?? 0, 33.5, 1e-6), `${evs('2520', 'shaped_charge')[0]?.amount}`);
  clearAll(); fresh(mal); give(w, gar, '2520'); place(gar, mal, 200);
  takedown(gar, mal); w.events.length = 0;
  w.items!.onAttackHit(gar, mal, false);
  ok('破坏：对英雄的普攻不消耗', evs('2520', 'sabotage_hit').length === 0);
  w.events.length = 0; w.items!.onAttackHit(gar, turret, false);
  const sh = evs('2520', 'sabotage_hit')[0];
  ok('破坏：对防御塔的下一次普攻 300 + 25×18 = 750', !!sh && nearly(sh.amount, 750, 1e-6), `${sh?.amount}`);
  for (let i = 0; i < 14; i++) advance(w, 0.25);
  const sumTick = evs('2520', 'sabotage_tick').reduce((a: number, e: any) => a + e.amount, 0);
  ok('3 秒内每 0.25 秒一跳，12 跳合计 750', evs('2520', 'sabotage_tick').length === 12 && nearly(sumTick, 750, 1e-3), `n=${evs('2520', 'sabotage_tick').length} sum=${sumTick}`);
  w.events.length = 0; w.items!.onAttackHit(gar, turret, false);
  ok('破坏只用一次：没有新击杀就没有第二次', evs('2520', 'sabotage_hit').length === 0);

  console.log('3026 守护天使：Rebirth');
  clearAll(); fresh(mal); give(w, mal, '3026'); place(gar, mal, 200); mal.maxHp = 3000; mal.hp = 100; mal.mp = 0;
  w.events.length = 0; w.damage(gar, mal, 5000, 'true', true);
  ok('3026 属性：55 AD / 45 护甲', mal.itemStats.ad === 55 && mal.itemStats.armor === 45);
  ok('致命伤害：没有死，进入凝滞（无敌、不可选中、1 点生命）', mal.alive && mal.invuln && !mal.targetable && mal.hp === 1, `alive=${mal.alive} hp=${mal.hp}`);
  ok('凝滞期间再打也没用', w.damage(gar, mal, 5000, 'true', true) === 0 && mal.alive);
  advance(w, 3.9); ok('3.9 秒仍在凝滞', mal.invuln && mal.hp === 1);
  advance(w, 0.2);
  const bhp = baseHp(mal) * 0.5;
  ok('4 秒后复活：回复 50% 基础生命、100% 最大法力', !mal.invuln && nearly(mal.hp, 1 + bhp, 1.5) && nearly(mal.mp, mal.maxMp, 1e-6), `hp=${mal.hp} 期望≈${1 + bhp} mp=${mal.mp}/${mal.maxMp}`);
  ok('复活事件', evs('3026', 'rebirth').length === 2);
  w.damage(gar, mal, 99999, 'true', true);
  ok('300 秒冷却内第二次致命伤害 → 死亡', !mal.alive);
  mal.alive = true; mal.deadAt = 0;
  clearAll(); fresh(mal); give(w, mal, '3026'); mal.maxHp = 3000; mal.hp = 100; place(gar, mal, 200);
  w.damage(gar, mal, 5000, 'true', true); advance(w, 4.1); mal.hp = 50; advance(w, 300.5); w.damage(gar, mal, 5000, 'true', true);
  ok('冷却从复活结束起算：300 秒后可以再触发', mal.alive && mal.invuln, `alive=${mal.alive}`);

  console.log('3041 梅贾的窃魂卷：荣耀');
  clearAll(); give(w, ann, '3041'); fresh(mal); place(ann, mal, 300);
  ok('3041 属性：20 AP / 100 生命', ann.itemStats.ap === 20 && ann.itemStats.hp === 100);
  const ap41 = ann.ap; takedown(ann, mal);
  ok('击杀 +4 层，AP +20', nearly(ann.ap - ap41, 20, 1e-6), `${ap41} → ${ann.ap}`);
  mal.alive = true; mal.deadAt = 0; fresh(mal); takedown(gar, mal, [ann]);
  ok('助攻 +2 层：共 6 层，AP +30', nearly(ann.ap - ap41, 30, 1e-6), `${ap41} → ${ann.ap}`);
  advance(w, 0.1); ok('不足 10 层没有移速', !ann.buffs.some(b => b.kind === 'ms' && b.data?.item === '3041'));
  for (let i = 0; i < 2; i++) { mal.alive = true; mal.deadAt = 0; fresh(mal); takedown(ann, mal); }
  advance(w, 0.1);
  ok('14 层：移速 +10%', ann.buffs.some(b => b.kind === 'ms' && b.data?.item === '3041' && nearly(b.amount, 0.1, 1e-6)));
  for (let i = 0; i < 5; i++) { mal.alive = true; mal.deadAt = 0; fresh(mal); takedown(ann, mal); }
  ok('层数上限 25，AP +125', nearly(ann.ap - ap41, 125, 1e-6), `${ann.ap - ap41}`);
  mal.alive = true; fresh(mal); w.items!.onKill(mal, ann, []); ann.alive = true; w.champStats(ann, true);
  ok('死亡 −10 层：剩 15 层，AP +75', nearly(ann.ap - ap41, 75, 1e-6), `${ann.ap - ap41}`);

  console.log('3168 不朽之路：Slay / Now and Forever');
  clearAll(); give(w, gar, '3168'); fresh(mal); place(gar, mal, 200);
  ok('3168 属性：45 移速 / 4% 全能吸血（来自 wad stats）', gar.itemStats.ms === 45 && nearly(itemStat('3168', 'PercentOmnivampMod'), 0.04, 1e-6));
  gar.hp = gar.maxHp * 0.6; let hh = gar.hp; mal.armor = 0; const d68 = w.damage(gar, mal, 200, 'physical', true);
  const bonusNF = d68 / 200;
  ok('高于 50% 生命：伤害 ×1.04', nearly(bonusNF, 1.04, 1e-3), `${bonusNF}`);
  ok('全能吸血 4% 生效', nearly(gar.hp - hh, d68 * 0.04, 0.3), `heal=${gar.hp - hh}`);
  gar.hp = gar.maxHp * 0.4; const d68b = w.damage(gar, mal, 200, 'physical', true);
  ok('低于 50% 生命：不再增伤', nearly(d68b / 200, 1, 1e-3), `${d68b / 200}`);
  ok('低于 50% 生命：承受治疗 +12%', nearly(w.items!.modifyHeal(gar, 100, null), 112, 1e-6), `${w.items!.modifyHeal(gar, 100, null)}`);
  ok('低于 50% 生命：承受护盾 +12%', nearly(w.items!.modifyShield(gar, null, 100), 112, 1e-6));
  gar.hp = gar.maxHp * 0.9; ok('高于 50%：治疗不加成', nearly(w.items!.modifyHeal(gar, 100, null), 100, 1e-6));
  for (let i = 0; i < 12; i++) { mal.alive = true; mal.deadAt = 0; fresh(mal); takedown(gar, mal); }
  gar.hp = gar.maxHp * 0.6; hh = gar.hp; const d68c = w.damage(gar, mal, 200, 'physical', true);
  ok('参与击杀叠层：上限 10 层 → 4% + 6% 全能吸血', nearly(gar.hp - hh, d68c * 0.1, 0.4), `heal=${gar.hp - hh} dmg=${d68c}`);

  console.log('3170 迅速进军：减速抗性 + 适应之力');
  clearAll(); give(w, gar, '3170');
  ok('3170 属性：65 移速、25% 减速抗性', gar.itemStats.ms === 65 && nearly(gar.slowResist, 0.25, 1e-6), `slowResist=${gar.slowResist}`);
  w.addBuff(gar, { kind: 'slow', amount: 0.4, until: w.time + 2, src: lux }); const sl = gar.buffs.find(b => b.kind === 'slow')!;
  ok('40% 减速只剩 30%', nearly(sl.amount, 0.3, 1e-6), `${sl.amount}`);
  gar.buffs = []; const ad0 = gar.ad; advance(w, 0.1);
  ok('战士（装备 AD）：适应之力 = 5% 总移速，折 0.6 AD', nearly(gar.ad - ad0, 0.05 * gar.moveSpeed * 0.6, 0.05), `ad ${ad0} → ${gar.ad} ms=${gar.moveSpeed}`);
  clearAll(); give(w, ann, '3089'); give(w, ann, '3170'); const apM = ann.ap; advance(w, 0.1);
  ok('法师（装备 AP 高）：折 AP（再乘死亡之帽）', ann.ap > apM && nearly((ann.ap - apM) / (1 + itemDv('3089', 'APAmp', 0.35)), 0.05 * ann.moveSpeed, 0.2), `ap ${apM} → ${ann.ap} ms=${ann.moveSpeed}`);

  console.log('3171 猩红明朗 / 3172 炮铜胫甲');
  clearAll(); give(w, gar, '3171'); fresh(mal); place(gar, mal, 200);
  ok('3171 属性：20 技能急速 / 45 移速 / 20 召唤师急速', gar.abilityHaste === 20 && gar.itemStats.ms === 45 && gar.summonerHaste === 20, `ah=${gar.abilityHaste} sh=${gar.summonerHaste}`);
  w.damage(gar, mal, 100, 'magic', false, { slot: 'Q' });
  const hb = gar.buffs.find(b => b.kind === 'ms' && b.data?.item === '3171');
  ok('技能伤害英雄：近战 +10% 移速', !!hb && nearly(hb.amount, 0.1, 1e-6));
  advance(w, 4.1); gar.buffs = gar.buffs.filter(b => b.until > w.time); ok('4 秒后消失', !gar.buffs.some(b => b.data?.item === '3171'));
  clearAll(); give(w, ann, '3171'); place(ann, mal, 300); w.damage(ann, mal, 100, 'magic', false, { slot: 'Q' });
  ok('远程 ×0.8 = +8%', nearly(ann.buffs.find(b => b.data?.item === '3171')?.amount ?? 0, 0.08, 1e-6));
  clearAll(); give(w, ann, '3171'); ann.buffs = []; w.items!.onSummonerCast(ann);
  ok('施放召唤师技能也触发', ann.buffs.some(b => b.data?.item === '3171'));
  clearAll(); give(w, ann, '3171'); ann.buffs = []; w.addBuff(gar, { kind: 'shield', amount: 50, until: w.time + 2, src: ann }); w.events.push({ t: 'heal', u: gar, amount: 10, src: ann, kind: 'spell' } as any); w.items!.tick(0.016);
  ok('护盾友军触发', ann.buffs.some(b => b.data?.item === '3171'));
  clearAll(); give(w, gar, '3172');
  ok('3172 只有属性：45% 攻速 / 45 移速 / 5% 生命偷取', nearly(gar.itemStats.as, 0.45, 1e-6) && gar.itemStats.ms === 45 && nearly(gar.itemStats.lifesteal, 0.05, 1e-6));

  console.log('3173 带链碾碎者 / 3174 装甲战靴 / 3175 灵能使之靴');
  clearAll(); fresh(mal); give(w, mal, '3173'); place(ann, mal, 300);
  ok('3173 属性：25 魔抗 / 30% 韧性 / 45 移速', mal.itemStats.mr === 25 && nearly(mal.tenacity, 0.3, 1e-6) && mal.itemStats.ms === 45);
  mal.buffs = []; mal.maxHp = mal.hp = 4000; w.damage(ann, mal, 100, 'magic', false, { slot: 'Q' });
  const bs = mal.buffs.find(b => b.kind === 'shield' && b.data?.item === '3173')!;
  const L = mal.level, expShield = 90 + (L >= 9 ? 10 * (L - 8) : 0) + 0.08 * Math.max(0, mal.maxHp - baseHp(mal));
  ok('受英雄魔法伤害后获得魔法护盾：90 级别项 + 8% 额外生命', !!bs && nearly(bs.amount, expShield, 1), `${bs?.amount} 期望 ${expShield}`);
  ok('护盾只吃魔法', !!bs && bs.data.magicOnly === true);
  const sh0 = bs.amount; w.damage(ann, mal, 100, 'magic', false, { slot: 'W' });
  ok('15 秒冷却：第二次不再给新盾', mal.buffs.filter(b => b.data?.item === '3173').length === 1, `n=${mal.buffs.filter(b => b.data?.item === '3173').length}`);
  void sh0;
  clearAll(); fresh(mal); give(w, mal, '3174'); place(gar, mal, 200); mal.buffs = []; mal.maxHp = mal.hp = 4000;
  const noBoot = (() => { clearItems(w, mal); mal.armor = 0; mal.hp = mal.maxHp = 4000; const r = w.damage(gar, mal, 200, 'physical', true); give(w, mal, '3174'); mal.armor = 0; mal.buffs = []; return r; })();
  mal.hp = mal.maxHp = 4000; mal.armor = 0; mal.buffs = [];
  const withBoot = w.damage(gar, mal, 200, 'physical', true);
  ok('3174 属性：35 护甲 / 45 移速', mal.itemStats.armor === 35 && mal.itemStats.ms === 45);
  ok('Plating：普攻伤害 −10%', nearly(withBoot / noBoot, 0.9, 1e-3), `${withBoot} / ${noBoot}`);
  mal.hp = mal.maxHp = 4000; mal.armor = 0; mal.buffs = []; const tw = w.damage(turret, mal, 200, 'physical', true);
  ok('防御塔攻击不吃 Plating', nearly(tw, 200, 1e-6), `${tw}`);
  mal.buffs = []; mal.hp = mal.maxHp = 4000; mal.armor = 0; w.items!.reset(mal); give(w, mal, '3174'); mal.armor = 0; mal.buffs = [];
  w.damage(gar, mal, 100, 'physical', false, { slot: 'Q' });
  const ps = mal.buffs.find(b => b.kind === 'shield' && b.data?.item === '3174');
  ok('受英雄物理伤害后获得物理护盾（只吃物理）', !!ps && ps.data.physOnly === true && ps.amount > 0, `${ps?.amount}`);
  const pAmt = ps!.amount; mal.hp = mal.maxHp = 4000; w.damage(ann, mal, 50, 'magic', false, { slot: 'Q' });
  ok('魔法伤害不消耗物理护盾', nearly(ps!.amount, pAmt, 1e-6) && nearly(mal.hp, 4000 - 50 * 100 / (100 + mal.mr), 1), `shield=${ps!.amount} hp=${mal.hp}`);
  mal.hp = mal.maxHp = 4000; mal.armor = 0; const before = ps!.amount; w.damage(turret, mal, 50, 'physical', false, { proc: true });
  ok('物理伤害先消耗物理护盾', nearly(ps!.amount, before - 50, 1e-6) && nearly(mal.hp, 4000, 1e-6), `shield=${ps!.amount} hp=${mal.hp}`);
  clearAll(); fresh(mal); mal.mr = 100; place(lux, mal, 300); const dPlain = dmg(lux, mal, 100, 'magic');
  give(w, lux, '3175'); mal.mr = 100; const dPen = dmg(lux, mal, 100, 'magic');
  ok('3175 属性：20 平坦 + 8% 法术穿透、45 移速', lux.flatMagicPen === 20 && nearly(lux.percentMagicPen, 0.08, 1e-6) && lux.itemStats.ms === 45);
  ok('魔抗 100 的目标：有效魔抗 100×0.92−20 = 72，伤害比 200/172', nearly(dPen / dPlain, 200 / 172, 1e-3), `${dPen} / ${dPlain}`);

  console.log('6697 狂妄：Eminence');
  clearAll(); give(w, gar, '6697'); fresh(mal); place(gar, mal, 200);
  ok('6697 属性：55 AD / 10 技能急速 / 18 穿甲', gar.itemStats.ad === 55 && gar.abilityHaste === 10 && gar.lethality === 18);
  const adH = gar.ad; takedown(gar, mal);
  ok('大乱斗读 ARAM 覆盖：近战 15 + 2×1 = +17 AD，45 秒', nearly(gar.ad - adH, 17, 1e-6) && nearly(gar.items.length, 1), `ad ${adH} → ${gar.ad}`);
  advance(w, 44); ok('44 秒内还在', nearly(gar.ad - adH, 17, 1e-6)); advance(w, 1.5); ok('45 秒到，AD 加成消失', nearly(gar.ad - adH, 0, 1e-6), `${gar.ad - adH}`);
  w.classic = true;
  clearAll(); give(w, gar, '6697'); mal.alive = true; fresh(mal); const adR = gar.ad; takedown(gar, mal);
  ok('峡谷读 wad 默认：15 + 3×1 = +18 AD，90 秒', nearly(gar.ad - adR, 18, 1e-6), `${gar.ad - adR}`);
  mal.alive = true; fresh(mal); takedown(gar, mal); ok('第二层：15 + 3×2 = +21', nearly(gar.ad - adR, 21, 1e-6), `${gar.ad - adR}`);
  advance(w, 89); ok('89 秒仍在', nearly(gar.ad - adR, 21, 1e-6)); advance(w, 1.5); ok('90 秒后消失，层数保留', nearly(gar.ad - adR, 0, 1e-6));
  mal.alive = true; fresh(mal); takedown(gar, mal); ok('层数永久：再击杀一次 = 第三层 15 + 3×3 = +24', nearly(gar.ad - adR, 24, 1e-6), `${gar.ad - adR}`);
  clearAll(); give(w, ash, '6697'); mal.alive = true; fresh(mal); place(ash, mal, 500); const adA = ash.ad; takedown(ash, mal);
  ok('远程（寒冰射手）：15×0.667 + 3×0.667 ≈ +12', nearly(ash.ad - adA, (15 + 3) * 0.667, 0.05), `${ash.ad - adA}`);
  mal.alive = true; fresh(mal); w.classic = false;


  console.log('商店按地图过滤（loadShop 第二个参数）');
  const S12 = await loadShop(ver), S11 = await loadShop(ver, 'map11');
  const ids11 = ['2520', '3026', '3041', '3168', '3170', '3171', '3172', '3173', '3174', '3175', '6697'];
  ok('map12（默认）不含峡谷独有 11 件', ids11.every(i => !S12.some(x => x.id === i)));
  ok('map12 条目数量 179（收紧前 220，去掉不在 wad ARAM 清单里的 41 件，保留 6 件 771 基础件）', S12.length === 179, `n=${S12.length}`);
  ok('map11 含这 11 件', ids11.every(i => S11.some(x => x.id === i)), ids11.filter(i => !S11.some(x => x.id === i)).join(','));
  ok('map11 不含 6 位及以上编号（金铲铲 / 玉等）', S11.every(x => x.id.length < 6));
  ok('map11 不含只在大乱斗卖的 3039 / 4003 / 4004', ['3039', '4003', '4004'].every(i => !S11.some(x => x.id === i)));
  ok('map11 比 map12 多出的只有这 11 件 + 第 5 批只峡谷的 2055/3340/3363/3364', S11.filter(x => !S12.some(y => y.id === x.id)).map(x => x.id).sort().join() === ids11.concat(['2055', '3340', '3363', '3364']).sort().join(), S11.filter(x => !S12.some(y => y.id === x.id)).map(x => x.id).join());

  if (fail) { console.log(`FAILED ${fail}`); process.exit(1); }
  console.log('ALL OK');
}

main().catch(e => { console.error(e); process.exit(1); });
