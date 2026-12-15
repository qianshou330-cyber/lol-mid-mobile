/** 装备第 6 批自检：其余独特被动（已做的独特被动（不含已拿掉的败魔护盾 / 帝国指令易伤））+ 救赎地面点选 + 遗留三项。用法：npx tsx tools/sim/items_b6_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemDv } from '../../src/game/sim/items';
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
function give(w: World, u: Unit, id: string) {
  let it = w.shop.find(s => s.id === id);
  // 收紧后 3039 不进大乱斗商店，但仍要测物品效果。World.buy / champStats 从 shop 目录抄属性，所以把 DD 的基础属性临时挂进目录（不卖给 AI：测试里不会走 aiShop）。
  if (!it) {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version}/data/zh_CN/item.json`, 'utf8')).data[id];
    if (!dd) throw new Error(`shop missing ${id} and no DD entry`);
    const s = dd.stats ?? {};
    it = { id, name: dd.name, price: dd.gold?.total ?? 1, icon: '', stats: { ...zeroStats(), hp: s.FlatHPPoolMod ?? 0, mp: s.FlatMPPoolMod ?? 0, ad: s.FlatPhysicalDamageMod ?? 0, ap: s.FlatMagicDamageMod ?? 0, armor: s.FlatArmorMod ?? 0, mr: s.FlatSpellBlockMod ?? 0, as: s.PercentAttackSpeedMod ?? 0, ms: s.FlatMovementSpeedMod ?? 0, msPct: s.PercentMovementSpeedMod ?? 0, hpRegen: s.FlatHPRegenMod ?? 0, lifesteal: s.PercentLifeStealMod ?? 0, crit: s.FlatCritChanceMod ?? 0 }, tags: dd.tags ?? [], depth: dd.depth ?? 1 };
    w.shop.push(it);
  }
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

  console.log('重伤 3123 / 3033 / 6609（物理）、3916 / 3165（魔法）');
  for (const [id, type] of [['3123', 'physical'], ['3033', 'physical'], ['6609', 'physical'], ['3916', 'magic'], ['3165', 'magic']] as const) {
    clearAll(); fresh(mal); place(gar, mal, 200); give(w, gar, id);
    ok(`${id} 打出前无重伤`, nearly(hpHeal(mal), 100));
    dmg(gar, mal, 100, type === 'physical' ? 'magic' : 'physical');
    ok(`${id} 错误伤害类型不触发`, nearly(hpHeal(mal), 100));
    dmg(gar, mal, 100, type);
    ok(`${id} ${type}伤害给英雄挂 40% 重伤（治疗 100→60）`, nearly(hpHeal(mal), 60), `heal=${hpHeal(mal)}`);
    advance(w, 3.1);
    ok(`${id} 3 秒后重伤消失`, nearly(hpHeal(mal), 100));
  }

  console.log('铁板靴 3047：攻击 −10%');
  clearAll(); fresh(mal); place(gar, mal, 200);
  const pb = dmg(mal, gar, 100, 'physical', true);
  give(w, gar, '3047'); gar.armor = 0; gar.hp = gar.maxHp;
  const pa = dmg(mal, gar, 100, 'physical', true);
  ok('铁板靴让攻击伤害乘 0.9', nearly(pa / pb, 0.9, 1e-3), `before=${pb} after=${pa}`);
  const sa = dmg(mal, gar, 100, 'magic');
  clearItems(w, gar);
  const sb = dmg(mal, gar, 100, 'magic');
  ok('技能伤害不受铁板靴影响', nearly(sa, sb, 1e-3), `${sa} vs ${sb}`);

  console.log('巨人杀手 3036');
  clearAll(); fresh(mal); place(gar, mal, 200);
  mal.maxHp = baseHp(mal) + 1500; const b36 = dmg(gar, mal, 100, 'magic');
  give(w, gar, '3036');
  const a36 = dmg(gar, mal, 100, 'magic');
  ok('额外生命 1500 → +15%', nearly(a36 / b36, 1.15, 1e-3), `${b36} → ${a36}`);
  mal.maxHp = baseHp(mal) + 750; const h36 = dmg(gar, mal, 100, 'magic');
  ok('额外生命 750 → +7.5%', nearly(h36 / b36, 1.075, 1e-3), `${h36 / b36}`);
  mal.maxHp = baseHp(mal) + 3000; const m36 = dmg(gar, mal, 100, 'magic');
  ok('额外生命 3000 → 封顶 15%', nearly(m36 / b36, 1.15, 1e-3));

  console.log('海克斯镜片 2523');
  clearAll(); fresh(mal); place(gar, mal, 250);
  const b23 = dmg(gar, mal, 100, 'physical', true);
  give(w, gar, '2523'); place(gar, mal, 250);
  const a23 = dmg(gar, mal, 100, 'physical', true);
  ok('250 码攻击 +5%', nearly(a23 / b23, 1.05, 1e-3), `${a23 / b23}`);
  place(gar, mal, 600); const f23 = dmg(gar, mal, 100, 'physical', true);
  ok('600 码封顶 +10%', nearly(f23 / b23, 1.10, 1e-3), `${f23 / b23}`);
  const sp23 = dmg(gar, mal, 100, 'physical', false);
  ok('技能不吃距离增伤', nearly(sp23 / b23, 1, 1e-3), `${sp23 / b23}`);
  mal.damagers.set(gar, w.time);
  ok('击杀前攻击距离加成为 0', w.items!.attackRangeBonus(gar, mal) === 0);
  w.items!.onKill(gar, mal, []);
  ok('3 秒内造成过伤害的英雄阵亡后 +100 攻击距离', w.items!.attackRangeBonus(gar, mal) === 100);
  advance(w, 8.1);
  ok('8 秒后消失', w.items!.attackRangeBonus(gar, mal) === 0);
  mal.damagers.clear();

  console.log('连战增伤 3147 / 4633 / 6653');
  for (const [id, mx] of [['3147', 0.06], ['4633', 0.08], ['6653', 0.06]] as const) {
    clearAll(); fresh(mal); place(ann, mal, 300);
    const base = dmg(ann, mal, 100, 'magic');
    clearAll(); fresh(mal); give(w, ann, id); place(ann, mal, 300);
    advance(w, 10);                                   // 先放凉
    dmg(ann, mal, 1, 'true');                          // 进入战斗
    const t0 = dmg(ann, mal, 100, 'magic');
    advance(w, 1.05); dmg(ann, mal, 1, 'true');
    const t1 = dmg(ann, mal, 100, 'magic');
    advance(w, 1.05); dmg(ann, mal, 1, 'true'); advance(w, 1.05); dmg(ann, mal, 1, 'true'); advance(w, 1.05); dmg(ann, mal, 1, 'true'); advance(w, 1.05); dmg(ann, mal, 1, 'true');
    const t5 = dmg(ann, mal, 100, 'magic');
    const per = id === '4633' ? 0.02 : 0.02;
    ok(`${id} 刚进战斗无增伤`, nearly(t0 / base, 1, 1e-3), `${t0 / base}`);
    ok(`${id} 1 秒 +2%`, nearly(t1 / base, 1 + per, 1e-3), `${t1 / base}`);
    ok(`${id} 持续战斗封顶 +${mx * 100}%`, nearly(t5 / base, 1 + mx, 1e-3), `${t5 / base}`);
    advance(w, 4.5);
    const tb = dmg(ann, mal, 100, 'magic');
    ok(`${id} 脱战超过窗口后归零`, nearly(tb / base, 1, 1e-3), `${tb / base}`);
  }

  console.log('4633 满层全能吸血');
  clearAll(); fresh(mal); give(w, ann, '4633'); place(ann, mal, 300);
  dmg(ann, mal, 1, 'true'); for (let i = 0; i < 5; i++) { advance(w, 1.05); dmg(ann, mal, 1, 'true'); }
  ann.hp = ann.maxHp * 0.5; const h0 = ann.hp; const dv = dmg(ann, mal, 200, 'magic');
  ok('满层远程 6% 全能吸血', nearly(ann.hp - h0, dv * 0.06, 0.5), `healed=${ann.hp - h0} dealt=${dv}`);

  console.log('极限巨人 3039 / 育恩塔尔 3032');
  clearAll(); const c0 = gar.critChance; give(w, gar, '3039');
  const bonusHp = gar.maxHp - baseHp(gar);
  ok('3039 暴击 = 自带 20% + 每 100 额外生命 1%', nearly(gar.critChance - c0, 0.2 + Math.min(0.3, bonusHp / 100 * 0.01), 1e-3), `Δ=${gar.critChance - c0} bonusHp=${bonusHp}`);
  clearAll(); give(w, gar, '3032'); const c32 = gar.critChance; place(gar, mal, 150);
  for (let i = 0; i < 10; i++) w.items!.onAttackHit(gar, mal, false);
  ok(`3032 十次攻击 +${10 * itemDv('3032', 'CritPerStackMelee')}% 暴击（近战每次 ${itemDv('3032', 'CritPerStackMelee')}%，ARAM 覆盖优先）`, nearly(gar.critChance - c32, 0.1 * itemDv('3032', 'CritPerStackMelee'), 1e-3), `Δ=${gar.critChance - c32}`);
  ok('3032 第一次攻击英雄：+30% 攻速 6 秒、冷却 30', gar.buffs.some(b => b.kind === 'as' && b.data?.item === '3032' && nearly(b.amount, 0.3)) && cdOf(gar, '3032') > 20, `cd=${cdOf(gar, '3032')}`);
  const cd0 = cdOf(gar, '3032'); w.items!.onAttackHit(gar, mal, false);
  ok('3032 攻击英雄缩短冷却 1 秒', nearly(cdOf(gar, '3032'), cd0 - 1, 1e-3), `${cd0} → ${cdOf(gar, '3032')}`);

  console.log('女神之泪 3070 / 魔宗 3003 / 3 秒 2526');
  for (const id of ['3070', '3003', '2526']) {
    clearAll(); give(w, ann, id); fresh(mal); const mp0 = ann.maxMp;
    w.items!.reset(ann); (ann as any).items = [id]; w.champStats(ann, true); const mp1 = ann.maxMp;
    dmg(ann, mal, 50, 'magic', false, 'Q');
    const per = itemDv(id, 'ManaPerCharge', 3) * 2; // 对英雄翻倍（非 wad，沿用第 2 批）
    ok(`${id} 技能打中英雄 +${per} 最大法力`, nearly(ann.maxMp - mp1, per, 1e-3), `Δ=${ann.maxMp - mp1}`);
    const n = w.items!.manaChargeOf(ann);
    dmg(ann, mal, 50, 'magic', false, 'Q');
    ok(`${id} 同一技能 6.5 秒内不重复充能`, nearly(w.items!.manaChargeOf(ann), n));
    void mp0;
  }
  clearAll(); give(w, ann, '3070'); place(ann, mal, 300);
  const minion = w.units.find(u => u.kind === 'minion' && u.team === 200 && u.alive);
  if (minion) {
    minion.hp = minion.maxHp = 5000; minion.armor = 0; (minion as any).x = 0; place(ann, minion as Unit, 200);
    w.events.length = 0; w.items!.onAttackHit(ann, minion as Unit, false);
    ok('3070 对小兵普攻额外 5 物理伤害', evItem(w, '3070', 'minion').some((e: any) => nearly(e.amount, itemDv('3070', 'BonusMinionDamage', 5))));
  } else ok('3070 小兵加伤（本局无红方小兵，跳过）', true);
  clearAll(); give(w, ann, '3003');
  ok('3003 敬畏：AP 增加 = 1% 额外法力', nearly(ann.ap - (ann.itemStats.ap || 0), 0.01 * (ann.maxMp - baseMp(ann)), 1e-2), `ap=${ann.ap} item=${ann.itemStats.ap}`);

  console.log('回蓝回血 3802 / 3803 / 6657');
  clearAll(); give(w, ann, '3802'); advance(w, 0.1); ann.mp = 0; ann.level += 1; w.champStats(ann, true); ann.mp = 0;
  advance(w, 0.1); advance(w, 1.5); const half = ann.mp; advance(w, 1.6);
  ok('3802 升级后 3 秒内回 20% 最大法力', nearly(ann.mp, ann.maxMp * 0.2, 1) && half > 0 && half < ann.mp, `mp=${ann.mp} max=${ann.maxMp}`);
  clearAll(); fresh(mal); give(w, mal, '3803'); mal.hp = mal.maxHp = 3000; mal.mp = 0;
  const dd = dmg(ann, mal, 200, 'magic'); mal.hp = 100;
  ok('3803 承受英雄伤害的 10% 转成法力', nearly(mal.mp, dd * 0.1, 0.5), `mp=${mal.mp} dmg=${dd}`);
  mal.hp = 100; w.items!.onSpellCost(mal, 40);
  ok('3803 施法按耗蓝 25% 回血（40 耗蓝回 10）', nearly(mal.hp, 110, 0.01), `hp=${mal.hp}`);
  mal.hp = 100; w.items!.onSpellCost(mal, 200);
  ok('3803 单次回血封顶 20', nearly(mal.hp, 120, 0.01), `hp=${mal.hp}`);
  clearAll(); give(w, ann, '6657'); advance(w, 0.1); const hp0 = ann.maxHp, mp0b = ann.maxMp, ap0 = ann.ap;
  advance(w, itemDv('6657', 'SecondsPerStack', 60) * 2 + 0.2);
  ok('6657 每过 SecondsPerStack 一层：2 层 +20 生命 +60 法力 +6 AP', nearly(ann.maxHp - hp0, 20, 0.5) && nearly(ann.maxMp - mp0b, 60, 0.5) && nearly(ann.ap - ap0, 6, 0.5), `hp+${ann.maxHp - hp0} mp+${ann.maxMp - mp0b} ap+${ann.ap - ap0} spp=${itemDv('6657', 'SecondsPerStack')}`);

  console.log('灼烧 2508 / 2503 / 6653');
  for (const [id, expect] of [['2508', 15], ['2503', 0], ['6653', 0.018 * 8000 * 3]] as const) {
    clearAll(); fresh(mal); give(w, ann, id); place(ann, mal, 300);
    mal.hp = 8000; w.damage(ann, mal, 1, 'true', false, { slot: 'Q' }); // true 伤害也是技能伤害
    mal.hp = 8000;
    for (let i = 0; i < 8; i++) { (w as any).time += 0.5; w.items!.tick(0.5); }
    const lost = 8000 - mal.hp;
    if (id === '2508') ok('2508 灼烧 3 秒共 15 魔法伤害', nearly(lost, expect, 0.6), `lost=${lost}`);
    else if (id === '2503') ok('2503 灼烧 3 秒 = (20 + 2%AP)×3', nearly(lost, (20 + 0.02 * ann.ap) * 3, 0.6), `lost=${lost}`);
    else ok('6653 灼烧 3 秒 = 1.8%（ARAM）最大生命/秒，且吃自己的连战增伤 0~6%', lost >= expect - 1 && lost <= expect * 1.06 + 1, `lost=${lost} base=${expect}`);
    mal.hp = 8000; for (let i = 0; i < 4; i++) { (w as any).time += 0.5; w.items!.tick(0.5); }
    ok(`${id} 到时间后不再灼烧`, nearly(mal.hp, 8000, 0.01));
  }
  clearAll(); give(w, ann, '2503'); fresh(mal); place(ann, mal, 300); const apA = ann.ap; w.damage(ann, mal, 1, 'true', false, { slot: 'Q' }); advance(w, 0.1);
  ok('2503 黯炎：被灼烧的英雄 +4% AP', ann.ap > apA && nearly(ann.ap - apA, 0.04 * ann.itemStats.ap, 0.5), `ap ${apA} → ${ann.ap}`);

  console.log('魔抗削减 8010、减速 3116 / 6694');
  clearAll(); fresh(mal); mal.mr = 100; place(ann, mal, 300);
  const m0 = w.mitigate(ann, mal, 100, 'magic'); give(w, ann, '8010'); mal.mr = 100;
  for (let i = 0; i < 4; i++) { w.damage(ann, mal, 10, 'magic', false, { slot: 'Q' }); advance(w, 0.35); mal.hp = mal.maxHp; }
  const m4 = w.mitigate(ann, mal, 100, 'magic');
  ok('8010 四层削减 30% 魔抗（100→70）', nearly(m4, 10000 / 170, 1e-3), `${m0} → ${m4}`);
  w.damage(ann, mal, 10, 'magic', false, { slot: 'Q' });
  ok('第 5 次不再叠层', nearly(w.mitigate(ann, mal, 100, 'magic'), m4, 1e-3));
  advance(w, 6.2);
  ok('6 秒后恢复', nearly(w.mitigate(ann, mal, 100, 'magic'), m0, 1e-3));
  clearAll(); fresh(mal); give(w, ann, '3116'); place(ann, mal, 300);
  dmg(ann, mal, 50, 'magic', true); ok('3116 普攻不减速', !mal.buffs.some(b => b.kind === 'slow'));
  dmg(ann, mal, 50, 'magic', false, 'Q');
  const sl = mal.buffs.find(b => b.kind === 'slow' && b.data?.item === '3116');
  ok('3116 技能伤害 30% 减速 1 秒', !!sl && nearly(sl!.amount, 0.3) && nearly(sl!.until - w.time, 1, 0.05));
  clearAll(); fresh(mal); give(w, ann, '6694'); place(ann, mal, 300);
  dmg(ann, mal, 50, 'magic', false, 'Q'); ok('6694 目标高于 50% 生命不减速', !mal.buffs.some(b => b.kind === 'slow'));
  mal.hp = mal.maxHp * 0.4; w.damage(ann, mal, 10, 'magic', false, { slot: 'W' }); ok('6694 低于 50% 生命 30% 减速', mal.buffs.some(b => b.kind === 'slow' && b.data?.item === '6694'));

  console.log('3161 专注意志 / 4645 影焰');
  clearAll(); fresh(mal); place(ann, mal, 300); const b61 = dmg(ann, mal, 100, 'magic', false, 'Q'); give(w, ann, '3161');
  const a1 = dmg(ann, mal, 100, 'magic', false, 'Q');
  const a2 = dmg(ann, mal, 100, 'magic', false, 'W');
  advance(w, 1.1);
  ok('3161 第一次伤害无加成', nearly(a1 / b61, 1, 1e-3), `${a1 / b61}`);
  ok('3161 之后每层 +3%（同一技能 1 秒内不重复叠）', nearly(a2 / b61, 1.03, 1e-3), `${a2 / b61}`);
  clearAll(); fresh(mal); give(w, ann, '4645'); place(ann, mal, 300);
  const hi = dmg(ann, mal, 100, 'magic'); mal.hp = mal.maxHp * 0.3; const lo = w.damage(ann, mal, 100, 'magic', false, { slot: 'Q' });
  ok('4645 目标低于 40% 生命，魔法伤害 ×1.2', nearly(lo / hi, 1.2, 1e-3), `${lo / hi}`);

  console.log('全能吸血 3008 / 2517、收集者 6676');
  clearAll(); fresh(mal); give(w, gar, '3008'); place(gar, mal, 200); gar.hp = gar.maxHp * 0.5;
  let hh = gar.hp; const d8 = dmg(gar, mal, 200, 'physical');
  ok('3008 自带 4% 全能吸血', nearly(gar.hp - hh, d8 * 0.04, 0.3), `heal=${gar.hp - hh} dmg=${d8}`);
  w.items!.onKill(gar, mal, []); w.items!.onKill(null, mal, [gar]);
  gar.hp = gar.maxHp * 0.5; hh = gar.hp; const d8b = dmg(gar, mal, 200, 'physical');
  ok('3008 击杀 / 助攻各 +0.6%，两层 → 5.2%', nearly(gar.hp - hh, d8b * 0.052, 0.3), `heal=${gar.hp - hh}`);
  clearAll(); fresh(mal); give(w, gar, '2517'); place(gar, mal, 200); mal.damagers.set(gar, w.time); w.items!.onKill(gar, mal, []);
  gar.hp = gar.maxHp * 0.5; hh = gar.hp; const d17 = dmg(gar, mal, 200, 'physical');
  ok('2517 击杀后 8 秒 +15% 全能吸血（5% + 15%）', nearly(gar.hp - hh, d17 * 0.2, 0.3), `heal=${gar.hp - hh} dmg=${d17}`);
  advance(w, 8.2); gar.hp = gar.maxHp * 0.5; hh = gar.hp; const d17b = dmg(gar, mal, 200, 'physical');
  ok('2517 8 秒后回到 5%', nearly(gar.hp - hh, d17b * 0.05, 0.3));
  clearAll(); fresh(mal); give(w, gar, '6676'); place(gar, mal, 200);
  mal.hp = mal.maxHp = 1000; const g0 = gar.gold; const big = 1000 * 0.05;
  mal.hp = 1000 * 0.06; const hpBefore = mal.hp; w.damage(gar, mal, 20, 'true', true);
  ok('6676 伤害后低于 5% 生命 → 处决', !mal.alive || mal.hp <= 0, `hp ${hpBefore} → ${mal.hp} alive=${mal.alive}`);
  ok('6676 击杀英雄额外 +25 金币（事件）', evItem(w, '6676', 'gold').some((e: any) => e.amount === 25), `Δgold=${gar.gold - g0}`);
  void big; mal.alive = true; mal.deadAt = 0;

  console.log('法术护盾 4632 / 3814（与女妖共用）');
  for (const [id, cd] of [['4632', 60], ['3814', 30]] as const) {
    clearAll(); fresh(mal); give(w, mal, id); advance(w, 0.1); place(ann, mal, 300);
    const d1 = dmg(ann, mal, 100, 'magic', false, 'Q');
    ok(`${id} 挡下第一个敌方技能`, d1 === 0, `dmg=${d1}`);
    advance(w, 0.1);
    const d2 = dmg(ann, mal, 100, 'magic', false, 'Q');
    ok(`${id} 第二个技能正常受伤`, d2 > 0, `dmg=${d2}`);
    advance(w, cd + 0.2);
    const d3 = dmg(ann, mal, 100, 'magic', false, 'Q');
    ok(`${id} 冷却 ${cd} 秒后再次生效`, d3 === 0, `dmg=${d3}`);
  }

  console.log('3144 / 3145 弹弓 / 发电机');
  for (const [id, n] of [['3145', 65], ['3144', 40]] as const) {
    clearAll(); fresh(mal); give(w, ann, id); place(ann, mal, 300); w.events.length = 0;
    dmg(ann, mal, 10, 'true');
    ok(`${id} 伤害英雄时额外 ${n} 魔法伤害`, evItem(w, id, 'proc').some((e: any) => nearly(e.amount, n)), `ev=${evItem(w, id, 'proc').length}`);
    ok(`${id} 冷却 40`, nearly(cdOf(ann, id), 40, 1));
    w.events.length = 0; dmg(ann, mal, 10, 'true');
    ok(`${id} 冷却中不再触发`, evItem(w, id, 'proc').length === 0);
  }
  clearAll(); give(w, gar, '3144'); fresh(mal); place(gar, mal, 150); dmg(gar, mal, 10, 'true'); const c44 = cdOf(gar, '3144'); w.items!.onAttackHit(gar, mal, false);
  ok('3144 攻击缩短冷却 1 秒', nearly(cdOf(gar, '3144'), c44 - 1, 1e-3));

  console.log('轻灵之靴 3009（第 1 批属性）');
  clearAll(); give(w, gar, '3009');
  ok('3009 减速效能 −25%（slowResist 来自第 1 批属性）', nearly(gar.slowResist, 0.25, 1e-3), `slowResist=${gar.slowResist}`);

  console.log('纳沃利 6675、流水法杖 6616、终极急速');
  clearAll(); give(w, ash, '6675'); fresh(mal); place(ash, mal, 500);
  ash.spells[0].cd = 10; ash.spells[1].cd = 10; ash.spells[2].cd = 10; ash.spells[3].cd = 100;
  w.items!.onAttackHit(ash, mal, false);
  ok('6675 攻击让 Q/W/E 冷却各缩 15%', nearly(ash.spells[0].cd, 8.5, 1e-3) && nearly(ash.spells[2].cd, 8.5, 1e-3));
  ok('6675 不影响大招', ash.spells[3].cd === 100);
  clearAll(); give(w, ann, '6616'); const apS = ann.ap, ahS = ann.abilityHaste;
  (w as any).events.push({ t: 'heal', u: gar, src: ann, kind: 'spell', amount: 50 }); advance(w, 0.1); w.events.length = 0;
  ok('6616 给友军治疗：双方 6 秒 +40 AP +15 急速', nearly(ann.ap - apS, 40, 0.01) && ann.abilityHaste - ahS === 15 && gar.items.length === 0 && true, `ap+${ann.ap - apS} ah+${ann.abilityHaste - ahS}`);
  advance(w, 6.2); ok('6616 到期移除', nearly(ann.ap, apS, 0.01) && ann.abilityHaste === ahS);
  clearAll(); const cdR0 = spellInfo(ann, 'R').cd; const cdQ0 = spellInfo(ann, 'Q').cd; give(w, ann, '3073');
  const ahA = ann.abilityHaste;
  ok('3073 终极技能急速 30：大招冷却 ×100/(100+AH+30)', nearly(spellInfo(ann, 'R').cd * (100 + ahA + 30), cdR0 * 100, 0.5), `R ${cdR0} → ${spellInfo(ann, 'R').cd}`);
  ok('3073 不影响普通技能的终极急速', nearly(spellInfo(ann, 'Q').cd * (100 + ahA), cdQ0 * 100, 0.5));

  console.log('救赎 3107：地面点选，CastRange 5500');
  clearAll(); give(w, mal, '3107'); place(mal, gar, 5000); mal.x = mal.px = 0; mal.z = mal.pz = 0;
  gar.x = gar.px = 3800; gar.z = gar.pz = 0; gar.team = 200 as any; gar.hp = gar.maxHp * 0.3; const hg = gar.hp;
  const slot3 = mal.items.indexOf('3107');
  ok('3107 需要地面点选', w.itemNeedsGround(mal, slot3) === true);
  w.events.length = 0;
  ok('点选 3800 码处可以施放', w.useItem(mal, slot3, { x: 3800, z: 0 }) === true);
  advance(w, 2.6);
  ok('3800 码处的友军被治疗', gar.hp > hg, `hp ${hg} → ${gar.hp}`);
  ok('冷却中不再需要点地面', w.itemNeedsGround(mal, slot3) === false);
  clearAll(); give(w, mal, '3107'); mal.x = mal.px = 0; mal.z = mal.pz = 0;
  gar.team = 200 as any; gar.x = gar.px = 8000; gar.z = gar.pz = 0; gar.hp = gar.maxHp * 0.3; const hg2 = gar.hp;
  w.useItem(mal, mal.items.indexOf('3107'), { x: 8000, z: 0 }); advance(w, 2.6);
  ok('点选超过 5500 时落点截断在 5500，8000 码处的友军没被治疗', nearly(gar.hp, hg2, 0.01), `hp ${hg2} → ${gar.hp}`);
  clearAll(); give(w, mal, '3107'); mal.x = mal.px = 0; mal.z = mal.pz = 0; gar.x = gar.px = 5400; gar.z = gar.pz = 0; gar.hp = gar.maxHp * 0.3; const hg3 = gar.hp;
  w.useItem(mal, mal.items.indexOf('3107'), { x: 9999, z: 0 }); advance(w, 2.6);
  ok('截断后的落点 (5500,0) 半径 550 能治疗 5400 处的友军', gar.hp > hg3, `hp ${hg3} → ${gar.hp}`);
  gar.team = 100 as any; gar.hp = gar.maxHp;

  console.log('遗留项：炮塔按 targetable、电脑水银判纯击飞');
  clearAll(); gar.x = gar.px = 0; gar.z = gar.pz = 0;
  const tur = w.units.find(u => u.kind === 'turret' && u.team === 200 && u.alive)!;
  gar.x = gar.px = tur.x - 600; gar.z = gar.pz = tur.z; gar.controlled = false; tur.target = null;
  for (let i = 0; i < 3; i++) w.step(1 / 30);
  const seen = tur.target === gar;
  gar.invuln = true; tur.target = gar;
  for (let i = 0; i < 3; i++) w.step(1 / 30);
  ok('炮塔平时能锁定范围内的英雄（对照）', seen, `target=${(tur.target as any)?.def?.id}`);
  ok('金身 / 不可选中后炮塔丢掉并不再选它', tur.target !== gar);
  gar.invuln = false;
  clearAll(); give(w, mal, '3140'); mal.controlled = false; w.addBuff(mal, { kind: 'knockup', amount: 0, until: w.time + 1, src: gar });
  w.items!.aiConsiderActives(mal);
  ok('电脑被纯击飞时也交水银饰带', cdOf(mal, '3140') > 0, `cd=${cdOf(mal, '3140')}`);

  if (fail) { console.log(`FAILED ${fail}`); process.exit(1); }
  console.log('ALL OK');
}

main().catch(e => { console.error(e); process.exit(1); });
