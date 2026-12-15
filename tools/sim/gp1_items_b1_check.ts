/** gameplay1 B1 装备剩余效果自检（逐批追加）。用法：npx tsx tools/sim/gp1_items_b1_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemDv, itemCalcN } from '../../src/game/sim/items';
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

  const sp = (u: Unit, s: 'Q' | 'W' | 'E' | 'R') => spellInfo(u, s).cd;
  void itemDv; void baseMp; void cdOf; void hpHeal; void itemCalcN;
  // @@B1-1
  console.log('B1-1 黎明核心 6621：每额外 100% 基础法力回复 +15 AP、+2% 治疗护盾强度');
  clearAll(); const ap0 = ann.ap, hsp0 = ann.healShieldPower; give(w, ann, '6621');
  ok('6621 AP = 装备 45 + 15×1.0', nearly(ann.ap - ap0, 45 + 15, 0.01), `Δap=${(ann.ap - ap0).toFixed(2)}`);
  ok('6621 治疗护盾强度 = 装备 16% + 2%', nearly(ann.healShieldPower - hsp0, 0.18, 1e-3), `hsp=${ann.healShieldPower}`);
  console.log('B1-1 帝国指令 4005：定身技能 +20 急速；定身英雄易损 7% / 4 秒');
  clearAll(); const lq0 = sp(lux, 'Q'), le0 = sp(lux, 'E'); give(w, lux, '4005');
  ok('4005 拉克丝 Q（禁锢）冷却 = 100/(100+15+20)', nearly(sp(lux, 'Q') / lq0, 100 / 135, 1e-3), `${lq0}→${sp(lux, 'Q')}`);
  ok('4005 拉克丝 E（只减速）冷却 = 100/(100+15)', nearly(sp(lux, 'E') / le0, 100 / 115, 1e-3), `${le0}→${sp(lux, 'E')}`);
  clearAll(); fresh(mal); place(gar, mal, 200); give(w, gar, '4005');
  const v0 = dmg(ash, mal, 100, 'magic');
  w.addBuff(mal, { kind: 'slow', amount: 0.3, until: w.time + 1, src: gar } as any);
  ok('4005 减速不算定身', nearly(dmg(ash, mal, 100, 'magic'), v0, 1e-6));
  w.addBuff(mal, { kind: 'stun', amount: 0, until: w.time + 1, src: gar } as any);
  const v1 = dmg(ash, mal, 100, 'magic');
  ok('4005 眩晕后友军伤害 ×1.07', nearly(v1 / v0, 1.07, 1e-4), `${v0}→${v1}`);
  advance(w, 4.05); mal.buffs = [];
  ok('4005 4 秒后易损消失', nearly(dmg(ash, mal, 100, 'magic'), v0, 1e-6));
  console.log('B1-1 星界驱驰 4629：魔法 / 真实伤害命中英雄 +20 平坦移速 4 秒');
  clearAll(); fresh(mal); place(ann, mal, 200); give(w, ann, '4629');
  dmg(ann, mal, 100, 'physical'); advance(w, 0.01);
  ok('4629 物理伤害不触发', (ann.itemFlatMs || 0) === 0, `flat=${ann.itemFlatMs}`);
  dmg(ann, mal, 100, 'magic'); advance(w, 0.01);
  ok('4629 魔法伤害 → +20', nearly(ann.itemFlatMs || 0, 20), `flat=${ann.itemFlatMs}`);
  advance(w, 4.1);
  ok('4629 4 秒后消失', (ann.itemFlatMs || 0) === 0, `flat=${ann.itemFlatMs}`);
  console.log('B1-1 幻影之舞 3046：永久幽灵');
  clearAll(); give(w, ash, '3046'); advance(w, 0.01);
  ok('3046 幽灵（ghostUntil > now）', ash.ghostUntil > w.time, `ghost=${ash.ghostUntil} t=${w.time}`);
  // @@B1-2
  console.log('B1-2 卢登的回声 6655：主目标 + 附近每敌一发，剩余层对主目标各 20%；冷却 12 秒');
  clearAll(); fresh(mal); fresh(lux); for (const u of w.units) if (u.kind === 'champion' && u.team === 200) { u.x = u.px = 6000 + u.id * 300; u.z = u.pz = 6000; }
  place(ann, mal, 300); lux.x = lux.px = mal.x + 150; lux.z = lux.pz = mal.z;
  give(w, ann, '6655'); place(ann, mal, 300); lux.x = lux.px = mal.x + 150; lux.z = lux.pz = mal.z;
  const e0 = evItem(w, '6655', 'echo').length; dmg(ann, mal, 100, 'magic', false, 'Q');
  const ev = evItem(w, '6655', 'echo').slice(e0); const base = 75 + 0.05 * ann.ap;
  ok('6655 一次技能 = 2 发回声（主目标 + 拉克丝）', ev.length === 2, `n=${ev.length}`);
  ok('6655 主目标 = 基础 ×(1+4×0.2)', ev.length > 0 && nearly(ev[0].amount, base * 1.8, 0.01), `${ev[0]?.amount} vs ${base * 1.8}`);
  ok('6655 拉克丝吃一发基础伤害', ev.length > 1 && ev[1].target === lux && nearly(ev[1].amount, base, 0.01));
  dmg(ann, mal, 100, 'magic', false, 'Q');
  ok('6655 冷却中不再触发', evItem(w, '6655', 'echo').length === e0 + 2);
  ok('6655 冷却 12 秒', nearly(cdOf(ann, '6655'), 12, 0.05), `cd=${cdOf(ann, '6655')}`);
  dmg(ann, mal, 100, 'magic', true);
  console.log('B1-2 公理圆弧 6696：伤害后 3 秒内击杀返还 R 总冷却 (10+0.25×穿甲)%');
  clearAll(); give(w, ash, '6696'); ash.spells[3].rank = 1; ash.spells[3].cd = 100; ash.spells[3].maxCd = 100;
  mal.damagers.set(ash, w.time); w.items!.onKill(ash, mal, []);
  const exp = 100 - 100 * (10 + 0.25 * ash.lethality) / 100;
  ok('6696 R 冷却返还', nearly(ash.spells[3].cd, exp, 1e-3), `cd=${ash.spells[3].cd} exp=${exp} leth=${ash.lethality}`);
  ash.spells[3].cd = 100; mal.damagers.set(ash, w.time - 3.5); w.items!.onKill(lux, mal, []);
  ok('6696 3 秒外不返还', nearly(ash.spells[3].cd, 100, 1e-6), `cd=${ash.spells[3].cd}`);
  // @@B1-3
  console.log('B1-3 心之钢 3084：700 码内 3 秒后下一次普攻 70+6% 最大生命，永久 +10% 该伤害的生命；每目标 30 秒');
  clearAll(); fresh(mal); give(w, gar, '3084'); place(gar, mal, 500);
  w.items!.onAttackHit(gar, mal, false);
  ok('3084 未满 3 秒不触发', evItem(w, '3084', 'consume').length === 0);
  advance(w, 1.5); advance(w, 1.6);
  const mh0 = gar.maxHp; const hsExp = 70 + 0.06 * gar.maxHp; w.items!.onAttackHit(gar, mal, false);
  const hs = evItem(w, '3084', 'consume');
  ok('3084 满 3 秒触发 70+6% 最大生命', hs.length === 1 && nearly(hs[0].amount, hsExp, 0.01), `${hs[0]?.amount} vs ${hsExp}`);
  ok('3084 最大生命 +5% 伤害（ARAM wad 覆盖 0.05）', nearly(gar.maxHp - mh0, hsExp * 0.05, 0.01), `Δ=${gar.maxHp - mh0}`);
  advance(w, 3.1); w.items!.onAttackHit(gar, mal, false);
  ok('3084 同目标 30 秒冷却', evItem(w, '3084', 'consume').length === 1);
  place(gar, mal, 900); advance(w, 3.1); advance(w, 28); place(gar, mal, 900); w.items!.onAttackHit(gar, mal, false);
  ok('3084 700 码外不积攒', evItem(w, '3084', 'consume').length === 1);
  console.log('B1-3 破舰者 3181：第 5 下对英雄 1.2×基础 AD + 5% 最大生命；远程 ×0.7');
  for (const [who, rm] of [[gar, 1], [ash, 0.7]] as const) {
    clearAll(); fresh(mal); give(w, who, '3181'); place(who, mal, 300);
    const n0 = evItem(w, '3181', 'skipper').length;
    for (let i = 0; i < 4; i++) w.items!.onAttackHit(who, mal, false);
    ok(`3181 ${who.def!.id} 前 4 下不触发`, evItem(w, '3181', 'skipper').length === n0);
    const exp = rm * (1.2 * who.baseAd + 0.05 * who.maxHp); w.items!.onAttackHit(who, mal, false);
    const e = evItem(w, '3181', 'skipper').slice(n0);
    ok(`3181 ${who.def!.id} 第 5 下触发`, e.length === 1 && nearly(e[0].amount, exp, 0.01), `${e[0]?.amount} vs ${exp}`);
  }
  // @@B1-4
  console.log('B1-4 充能：疾射火炮 3094 / 岚切 3095 / 电振镰刀 6699（共用充能，满 100 下一次普攻触发）');
  clearAll(); fresh(mal); give(w, ash, '3094'); place(ash, mal, 500);
  ok('3094 未满充能无射程加成', w.items!.attackRangeBonus(ash, mal) === 0);
  w.items!.setEnergy(ash, 100);
  ok('3094 满充能射程 +min(150, 35%)', nearly(w.items!.attackRangeBonus(ash, mal), Math.min(150, ash.range * 0.35), 1e-6), `${w.items!.attackRangeBonus(ash, mal)}`);
  w.items!.onAttackHit(ash, mal, false); let e4 = evItem(w, '3094', 'sharpshooter');
  ok('3094 满充能普攻 40 魔法', e4.length === 1 && nearly(e4[0].amount, 40), `${e4[0]?.amount}`);
  ok('3094 触发后充能清零', w.items!.energy(ash) === 0, `${w.items!.energy(ash)}`);
  w.items!.onAttackHit(ash, mal, false);
  ok('3094 普攻 +6 充能、不触发', w.items!.energy(ash) === 6 && evItem(w, '3094', 'sharpshooter').length === 1, `${w.items!.energy(ash)}`);
  clearAll(); fresh(mal); give(w, gar, '3095'); place(gar, mal, 150); w.items!.setEnergy(gar, 100);
  w.items!.onAttackHit(gar, mal, false); e4 = evItem(w, '3095', 'bolt');
  ok('3095 100 魔法', e4.length === 1 && nearly(e4[0].amount, 100), `${e4[0]?.amount}`);
  ok('3095 45% 移速 1.5 秒', gar.buffs.some(b => b.kind === 'ms' && b.data?.item === '3095' && nearly(b.amount, 0.45) && nearly(b.until - w.time, 1.5)));
  for (const [who, pct, leth] of [[gar, 9, 15], [ash, 7, 12]] as const) {
    clearAll(); fresh(mal); give(w, who, '6699'); place(who, mal, 300); w.items!.setEnergy(who, 100);
    const f0 = evItem(w, '6699', 'firmament').length; const hp0 = mal.hp; w.items!.onAttackHit(who, mal, false); const e = evItem(w, '6699', 'firmament').slice(f0);
    ok(`6699 ${who.def!.id} 当前生命 ${pct}%`, e.length === 1 && nearly(e[0].amount, hp0 * pct / 100, 0.01), `${e[0]?.amount} vs ${hp0 * pct / 100}`);
    ok(`6699 ${who.def!.id} 临时穿甲 ${leth}`, w.items!.tempLethality(who) === leth);
    advance(w, 4.1); ok(`6699 ${who.def!.id} 4 秒后穿甲消失`, w.items!.tempLethality(who) === 0);
  }
  clearAll(); fresh(mal); give(w, gar, '6699'); place(gar, mal, 300); w.items!.setEnergy(gar, 99); const g0 = evItem(w, '6699', 'firmament').length;
  dmg(gar, mal, 50, 'physical', false, 'Q'); ok('6699 未满充能技能不触发', evItem(w, '6699', 'firmament').length === g0);
  w.items!.setEnergy(gar, 100); dmg(gar, mal, 50, 'physical', false, 'Q');
  ok('6699 Galvanize：满充能技能伤害英雄触发', evItem(w, '6699', 'firmament').length === g0 + 1 && w.items!.energy(gar) === 0);
  // @@B1-5
  console.log('B1-5 凯南之猿 2504：15 秒没受魔法伤害 → 15% 最大生命魔法护盾');
  clearAll(); fresh(mal); give(w, mal, '2504'); mal.buffs = mal.buffs.filter(b => b.kind !== 'shield');
  const kSh = () => mal.buffs.find(b => b.kind === 'shield' && b.data?.item === '2504');
  advance(w, 0.1); advance(w, 14); ok('2504 不到 15 秒无护盾', !kSh());
  advance(w, 1); const kExp = w.items!.modifyShield(mal, mal, 0.15 * mal.maxHp);
  ok('2504 15 秒后护盾 15% 最大生命', !!kSh() && nearly(kSh()!.amount, kExp, 0.01) && !!kSh()!.data.magicOnly, `${kSh()?.amount} vs ${kExp}`);
  dmg(gar, mal, 80, 'physical', true); ok('2504 物理伤害不吃这个护盾', !!kSh() && nearly(kSh()!.amount, kExp, 0.01));
  const k1 = kSh()!.amount; dmg(ann, mal, 100, 'magic', false, 'Q'); const k2 = kSh()?.amount ?? 0;
  ok('2504 魔法伤害扣护盾', k2 < k1 - 1, `${k1} → ${k2}`);
  advance(w, 14.5); ok('2504 魔法伤害后重新计时（14.5 秒未补满）', nearly(kSh()?.amount ?? 0, k2, 1e-6));
  advance(w, 0.6); ok('2504 再满 15 秒补满', nearly(kSh()?.amount ?? 0, kExp, 0.01), `${kSh()?.amount}`);
  console.log('B1-5 星蚀 6692：2 秒内两次命中英雄 → 8% 最大生命物理 + 护盾 150+0.4 额外 AD（远程 ×0.625 / ×0.5），冷却 6 秒');
  for (const [who, dm, sm] of [[gar, 1, 1], [ash, 0.625, 0.5]] as const) {
    clearAll(); fresh(mal); give(w, who, '6692'); place(who, mal, 300); who.buffs = who.buffs.filter(b => b.kind !== 'shield');
    const n0 = evItem(w, '6692', 'moon').length;
    dmg(who, mal, 30, 'physical', true); dmg(who, mal, 30, 'physical', false, 'Q');
    ok(`6692 ${who.def!.id} 同一时刻两段不算两次`, evItem(w, '6692', 'moon').length === n0);
    advance(w, 0.5); dmg(who, mal, 30, 'physical', true);
    const e = evItem(w, '6692', 'moon').slice(n0); const exp = mal.maxHp * 0.08 * dm;
    ok(`6692 ${who.def!.id} 第二次命中触发`, e.length === 1 && nearly(e[0].amount, exp, 0.01), `${e[0]?.amount} vs ${exp}`);
    const sh = who.buffs.find(b => b.kind === 'shield' && b.data?.item === '6692'); const se = w.items!.modifyShield(who, who, (150 + 0.4 * (who.ad - who.baseAd)) * sm);
    ok(`6692 ${who.def!.id} 护盾 2 秒`, !!sh && nearly(sh.amount, se, 0.01) && nearly(sh.until - w.time, 2), `${sh?.amount} vs ${se}`);
    advance(w, 0.5); dmg(who, mal, 30, 'physical', true); advance(w, 0.5); dmg(who, mal, 30, 'physical', true);
    ok(`6692 ${who.def!.id} 冷却 6 秒内不再触发`, evItem(w, '6692', 'moon').length === n0 + 1);
  }
  clearAll(); fresh(mal); give(w, gar, '6692'); const n1 = evItem(w, '6692', 'moon').length;
  dmg(gar, mal, 30, 'physical', true); advance(w, 2.5); dmg(gar, mal, 30, 'physical', true);
  ok('6692 间隔超过 2 秒不触发', evItem(w, '6692', 'moon').length === n1);
  // @@B1-6
  console.log('B1-6 风笛 2524：减速 / 定身敌方英雄 → 8 秒（远程 4 秒）+20 移速，自己和 900 码内友军 +30% 攻速（远程 ×0.667）');
  for (const [who, dur, amt] of [[gar, 8, 0.3], [ash, 4, 0.3 * 0.667]] as const) {
    clearAll(); fresh(mal); give(w, who, '2524'); place(who, mal, 300);
    const near = who === gar ? ann : gar, far = who === gar ? ash : ann;
    near.x = near.px = 500; near.z = near.pz = 0; far.x = far.px = 3000; far.z = far.pz = 0;
    for (const u of [who, near, far]) u.buffs = u.buffs.filter(b => !(b.kind === 'as' && b.data?.item === '2524'));
    advance(w, 0.1); ok(`2524 ${who.def!.id} 未触发时无光环`, !who.buffs.some(b => b.data?.item === '2524') && who.itemFlatMs === 0);
    w.addBuff(mal, { kind: 'stun', amount: 0, until: w.time + 0.5, src: who } as any); advance(w, 0.05);
    const asOf = (u: Unit) => u.buffs.find(b => b.kind === 'as' && b.data?.item === '2524');
    ok(`2524 ${who.def!.id} 自己 +${amt.toFixed(3)} 攻速、+20 移速`, nearly(asOf(who)?.amount ?? 0, amt, 1e-4) && who.itemFlatMs === 20, `as=${asOf(who)?.amount} ms=${who.itemFlatMs}`);
    ok(`2524 ${who.def!.id} 900 码内友军拿到攻速`, nearly(asOf(near)?.amount ?? 0, amt, 1e-4));
    ok(`2524 ${who.def!.id} 900 码外友军没有`, !asOf(far));
    advance(w, dur - 0.2); ok(`2524 ${who.def!.id} ${dur} 秒内仍在`, who.itemFlatMs === 20);
    advance(w, 0.3); ok(`2524 ${who.def!.id} ${dur} 秒后结束`, who.itemFlatMs === 0, `ms=${who.itemFlatMs}`);
  }
  // @@B1-7
  console.log('B1-7 月石 6617：治疗 / 护盾友军 → 800 码内最残血的另一友军 30% 治疗 / 35% 护盾；没人则同一目标再一份');
  const clrHeal = () => { for (let i = w.events.length - 1; i >= 0; i--) if ((w.events[i] as any).t === 'heal') w.events.splice(i, 1); };
  const farAll = () => { for (const u of w.units) if (u.kind === 'champion') { u.x = u.px = 9000 + u.id * 400; u.z = u.pz = 9000; } };
  const healBy = (src: Unit, t: Unit, n: number) => { const h0 = t.hp; t.hp = Math.min(t.maxHp, t.hp + n); w.restoreEvt(t, h0, src, 'spell'); return t.hp - h0; };
  clearAll(); give(w, ann, '6617'); farAll(); clrHeal();
  ann.x = ann.px = 0; ann.z = ann.pz = 0; gar.x = gar.px = 300; gar.z = gar.pz = 0; ash.x = ash.px = 700; ash.z = ash.pz = 0;
  gar.hp = gar.maxHp * 0.5; ash.hp = ash.maxHp * 0.3;
  let m0 = evItem(w, '6617', 'chain_heal').length; let a0 = ash.hp; const got = healBy(ann, gar, 200); advance(w, 0);
  let me = evItem(w, '6617', 'chain_heal').slice(m0);
  ok('6617 治疗连到 800 码内残血友军 30%', me.length === 1 && me[0].target === ash && nearly(me[0].amount, got * 0.3, 0.01) && nearly(ash.hp - a0, got * 0.3, 0.01), `${me[0]?.amount} vs ${got * 0.3} tgt=${me[0]?.target?.def?.id}`);
  ok('6617 连出的治疗不再连', evItem(w, '6617', 'chain_heal').length === m0 + 1);
  ash.x = ash.px = 2000; clrHeal(); m0 = evItem(w, '6617', 'chain_heal').length; gar.hp = gar.maxHp * 0.5; const mg0 = gar.hp; const got2 = healBy(ann, gar, 200); advance(w, 0);
  me = evItem(w, '6617', 'chain_heal').slice(m0);
  ok('6617 附近没人 → 同一目标再 30%', me.length === 1 && me[0].target === gar && nearly(gar.hp - mg0, got2 * 1.3, 0.01), `Δ=${gar.hp - mg0} vs ${got2 * 1.3}`);
  clrHeal(); m0 = evItem(w, '6617', 'chain_heal').length; ann.hp = ann.maxHp * 0.5; healBy(ann, ann, 100); advance(w, 0);
  ok('6617 治疗自己不触发', evItem(w, '6617', 'chain_heal').length === m0);
  ash.x = ash.px = 700; for (const u of [gar, ash]) u.buffs = u.buffs.filter(b => b.kind !== 'shield');
  w.addBuff(gar, { kind: 'shield', amount: 100, until: w.time + 3, src: ann } as any);
  const gb = gar.buffs.find(b => b.kind === 'shield' && !b.data?.item)!; const mab = ash.buffs.find(b => b.kind === 'shield' && b.data?.item === '6617');
  ok('6617 护盾连到友军 35% 初始值、同时长', !!mab && nearly(mab.amount, w.items!.modifyShield(ash, null, gb.amount * 0.35), 0.01) && nearly(mab.until, gb.until), `${mab?.amount} vs ${gb.amount * 0.35}`);
  console.log('B1-7 海力亚 6620：对英雄伤害 30% 记魂能（上限 80+10/级），治疗 / 护盾友军时全部转成治疗');
  clearAll(); fresh(mal); give(w, ann, '6620'); farAll(); clrHeal(); place(ann, mal, 400); gar.x = gar.px = 200; gar.z = gar.pz = 0;
  dmg(ann, mal, 100, 'magic', false, 'Q');
  gar.hp = gar.maxHp * 0.5; const hh0 = gar.hp; let s0 = evItem(w, '6620', 'siphon').length; const got3 = healBy(ann, gar, 50); advance(w, 0);
  let se = evItem(w, '6620', 'siphon').slice(s0);
  const bal = JSON.parse(fs.readFileSync('config/aram_balance.json', 'utf8')); const balOf = (id: string, k: string) => (bal[id] ?? bal.champions?.[id])?.[k] ?? 1; const hx = 30 * balOf('Annie', 'dmg_dealt') * balOf('Malphite', 'dmg_taken');
  ok(`6620 100 伤害（ARAM 平衡后）→ ${hx.toFixed(2)} 魂能治疗友军`, se.length === 1 && nearly(se[0].amount, hx, 1e-4) && nearly(gar.hp - hh0, got3 + hx, 0.01), `${se[0]?.amount} Δ=${gar.hp - hh0}`);
  clrHeal(); healBy(ann, gar, 10); advance(w, 0); ok('6620 魂能用完后不再触发', evItem(w, '6620', 'siphon').length === s0 + 1);
  dmg(ann, mal, 5000, 'magic', false, 'Q'); clrHeal(); s0 = evItem(w, '6620', 'siphon').length; gar.hp = gar.maxHp * 0.3; healBy(ann, gar, 10); advance(w, 0);
  se = evItem(w, '6620', 'siphon').slice(s0); const cap = 80 + 10 * (ann.level - 1);
  ok(`6620 上限 80+10×(等级-1)=${cap}`, se.length === 1 && nearly(se[0].amount, cap, 1e-6), `${se[0]?.amount}`);
  dmg(ann, mal, 20, 'magic', false, 'Q'); clrHeal(); s0 = evItem(w, '6620', 'siphon').length; healBy(ann, gar, 10); advance(w, 0);
  ok('6620 不足 10 魂能不触发', evItem(w, '6620', 'siphon').length === s0);
  dmg(ann, mal, 100, 'magic', false, 'Q'); clrHeal(); ann.hp = ann.maxHp * 0.5; healBy(ann, ann, 10); advance(w, 0);
  ok('6620 治疗自己不消耗', evItem(w, '6620', 'siphon').length === s0);
  // @@B1-8
  console.log('B1-8 死亡之舞 6333：物理 / 魔法伤害的 30%（远程 10%）改为 3 秒内每秒 1/3 的真实伤害；击杀清流血并 2 秒回复 额外 AD×1.0（ARAM）');
  for (const [who, k] of [[gar, 0.3], [ash, 0.1]] as const) {
    clearAll(); fresh(mal); give(w, who, '6333'); farAll(); place(mal, who, 300);
    const b0 = evItem(w, '6333', 'bleed').length;
    dmg(mal, who, 100, 'physical', true); const d = who.maxHp - who.hp; const st = d * k / (1 - k);
    ok(`6333 ${who.def!.id} 先少扣 ${k * 100}%`, d > 0 && w.items!['of'](who).b1dd.length === 1 && nearly(w.items!['of'](who).b1dd[0].per * 3, st, 1e-6), `d=${d}`);
    advance(w, 0.99); ok(`6333 ${who.def!.id} 1 秒前不流血`, evItem(w, '6333', 'bleed').length === b0);
    const hp1 = who.hp; advance(w, 0.02); const e = evItem(w, '6333', 'bleed').slice(b0);
    ok(`6333 ${who.def!.id} 第 1 秒流 1/3`, e.length === 1 && nearly(e[0].amount, st / 3, 1e-6) && nearly(hp1 - who.hp, st / 3, 1e-6), `${e[0]?.amount} vs ${st / 3}`);
    advance(w, 1); advance(w, 1); ok(`6333 ${who.def!.id} 3 秒流完 3 跳`, evItem(w, '6333', 'bleed').length === b0 + 3 && w.items!['of'](who).b1dd.length === 0);
  }
  clearAll(); fresh(mal); give(w, gar, '6333'); farAll(); place(mal, gar, 300);
  dmg(mal, gar, 200, 'magic', false, 'Q'); gar.hp = gar.maxHp * 0.5; const bb = evItem(w, '6333', 'bleed').length;
  mal.damagers.set(gar, w.time - 1); w.items!.onKill(gar, mal, []);
  ok('6333 击杀清空流血', w.items!['of'](gar).b1dd.length === 0);
  const hd0 = gar.hp; advance(w, 1); advance(w, 1.1); const healExp = w.items!.modifyHeal(gar, 1.0 * (gar.ad - gar.baseAd), gar, 'spell');
  ok('6333 2 秒回复 额外 AD×1.0（ARAM 覆盖）', nearly(gar.hp - hd0, healExp, 0.01) && evItem(w, '6333', 'bleed').length === bb, `Δ=${gar.hp - hd0} vs ${healExp} bonusAD=${gar.ad - gar.baseAd}`);
  clearAll(); fresh(mal); give(w, gar, '6333'); farAll(); mal.damagers.set(gar, w.time - 3.5); const dfy = evItem(w, '6333', 'defy').length; w.items!.onKill(ann, mal, []);
  ok('6333 3 秒外不触发 Defy', evItem(w, '6333', 'defy').length === dfy);
  // @@B1-9
  console.log('B1-9 饮血剑 3072：普攻吸血溢出转护盾，上限 165（9 级起每级 +15）');
  clearAll(); fresh(mal); give(w, gar, '3072'); farAll(); place(gar, mal, 150); gar.buffs = [];
  const bsh = () => gar.buffs.find(b => b.kind === 'shield' && b.data?.item === '3072');
  gar.hp = gar.maxHp - 5; const ls = gar.lifesteal; let raw = 0;
  { const h0 = mal.hp; w.damage(gar, mal, 200, 'physical', true); raw = (h0 - mal.hp) * ls; }
  const over1 = gar.hp - 5 + w.items!.modifyHeal(gar, raw, gar, 'lifesteal') - gar.maxHp + 5 - (gar.hp - (gar.maxHp - 5)) ;
  ok('3072 有吸血属性', ls > 0, `ls=${ls}`);
  ok('3072 溢出部分成护盾', !!bsh() && nearly(bsh()!.amount, w.items!.modifyHeal(gar, raw, gar, 'lifesteal') - 5, 0.01) && gar.hp === gar.maxHp, `${bsh()?.amount} raw=${raw} over1=${over1}`);
  for (let i = 0; i < 40; i++) { mal.hp = mal.maxHp; w.damage(gar, mal, 2000, 'physical', true); }
  const capL = 165 + 15 * Math.max(0, gar.level - 8);
  ok(`3072 上限 ${capL}（${gar.level} 级）`, !!bsh() && nearly(bsh()!.amount, capL, 1e-6), `${bsh()?.amount}`);
  gar.level = 18; for (let i = 0; i < 40; i++) { mal.hp = mal.maxHp; w.damage(gar, mal, 2000, 'physical', true); }
  ok('3072 18 级上限 315', nearly(bsh()?.amount ?? 0, 315, 1e-6), `${bsh()?.amount}`); gar.level = 1;
  console.log('B1-9 毒蛇之牙 6695：伤害英雄 → 3 秒中毒，现有护盾立刻 −50%（远程 −35%），期间新护盾同样打折');
  for (const [who, pct] of [[gar, 0.5], [ash, 0.35]] as const) {
    clearAll(); fresh(mal); give(w, who, '6695'); farAll(); place(who, mal, 300); mal.buffs = [];
    w.addBuff(mal, { kind: 'shield', amount: 200, until: w.time + 10, src: mal } as any); const s0 = mal.buffs.find(b => b.kind === 'shield')!.amount;
    dmg(who, mal, 0.01, 'physical', true); const s1 = mal.buffs.find(b => b.kind === 'shield')?.amount ?? 0;
    ok(`6695 ${who.def!.id} 现有护盾 −${pct * 100}%`, nearly(s1, s0 * (1 - pct), 0.5), `${s0} → ${s1}`);
    dmg(who, mal, 0.01, 'physical', true); ok(`6695 ${who.def!.id} 已中毒再打不重复削`, nearly(mal.buffs.find(b => b.kind === 'shield')?.amount ?? 0, s1, 0.5));
    mal.buffs = []; w.addBuff(mal, { kind: 'shield', amount: 100, until: w.time + 10, src: mal } as any);
    ok(`6695 ${who.def!.id} 中毒期间新护盾 −${pct * 100}%`, nearly(mal.buffs[0]?.amount ?? 0, w.items!.modifyShield(mal, mal, 100), 1e-6) && nearly(mal.buffs[0]?.amount ?? 0, 100 * (1 - pct) * (1 + (mal.healShieldPower || 0)), 0.01), `${mal.buffs[0]?.amount}`);
    advance(w, 3.1); ok(`6695 ${who.def!.id} 3 秒后不再打折`, nearly(w.items!.modifyShield(mal, mal, 100), 100 * (1 + (mal.healShieldPower || 0)), 1e-6));
  }
  // @@NEXT

  if (fail) { console.log(`FAILED ${fail}`); process.exit(1); }
  console.log('ALL OK');
}

main().catch(e => { console.error(e); process.exit(1); });
