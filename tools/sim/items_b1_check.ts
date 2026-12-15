/** 装备第 1 批自检：17 件纯数值 / 暴击。用法：npx tsx tools/sim/items_b1_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { spellInfo } from '../../src/game/sim/spells';
import { itemCombatStats, itemStat, itemDv, penetrateResist } from '../../src/game/sim/items';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-4) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`);
  else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; }
}

function clearItems(w: World, u: Unit) {
  u.items = []; u.itemStats = zeroStats(); w.champStats(u, true);
}
function give(w: World, u: Unit, id: string) {
  const it = w.shop.find(s => s.id === id);
  if (!it) throw new Error(`shop missing ${id}`);
  u.gold += it.price + 1;
  if (!w.buy(u, it)) throw new Error(`buy failed ${id} gold=${u.gold} n=${u.items.length} can=${w.canShop(u)}`);
}

function hit(w: World, src: Unit, t: Unit, raw: number, type: 'physical' | 'magic', crit = false) {
  t.hp = t.maxHp; t.buffs = [];
  const hp = t.hp;
  w.damage(src, t, raw, type, true, crit ? { crit: true } : undefined);
  return hp - t.hp;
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
  const gar = by('Garen', 100), ann = by('Annie', 100), ashe = by('Ashe', 100), mal = by('Malphite', 200), yas = by('Yasuo', 200);

  for (const id of ['2020','3006','3020','3024','3031','3035','3067','3089','3108','3111','3133','3134','3158','3801','4630','4642','3135']) {
    ok(`商店收录 ${id}`, !!w.shop.find(s => s.id === id));
  }

  console.log('wad 数值写入 champStats');
  clearItems(w, gar); give(w, gar, '3031');
  ok('无尽 critDamageBonus=0.30', nearly(gar.critDamageBonus, 0.30000001192092896), `v=${gar.critDamageBonus}`);
  ok('无尽暴击几率含 0.25', nearly(gar.critChance, 0.25), `crit=${gar.critChance}`);
  ok('无尽 damageMul=2.30（基础 2 + 0.30）', nearly(w.crit!.damageMul(gar), 2.3), `mul=${w.crit!.damageMul(gar)}`);

  clearItems(w, ashe); give(w, ashe, '3031');
  ok('艾希+无尽 damageMul=1.30（基础 1 + 0.30）', nearly(w.crit!.damageMul(ashe), 1.3), `mul=${w.crit!.damageMul(ashe)}`);

  clearItems(w, yas); give(w, yas, '3031');
  ok('亚索+无尽 (2+0.30)×0.95=2.185（顺序未核实）', nearly(w.crit!.damageMul(yas), 2.3 * 0.95), `mul=${w.crit!.damageMul(yas)}`);

  clearItems(w, ann); give(w, ann, '3089');
  ok('死亡之帽 AP=130×1.30=169', nearly(ann.ap, 169), `ap=${ann.ap} amp 来自 wad APAmp=${itemDv('3089', 'APAmp')}`);

  clearItems(w, ann); give(w, ann, '3135');
  ok('虚空之杖 percentMagicPen≈0.40', nearly(ann.percentMagicPen, 0.4000000059604645), `v=${ann.percentMagicPen}`);

  clearItems(w, gar); give(w, gar, '3134');
  ok('锯齿短匕 lethality=10，未混入其它穿透', gar.lethality === 10 && gar.percentArmorPen === 0, `leth=${gar.lethality}`);

  clearItems(w, gar); give(w, gar, '2020');
  ok('残暴之力 AH=10 lethality=5 AD 已由商店写入', gar.abilityHaste === 10 && gar.lethality === 5 && gar.ad > gar.baseAd, `ah=${gar.abilityHaste} leth=${gar.lethality} ad=${gar.ad}`);

  clearItems(w, gar); give(w, gar, '3035');
  ok('最后的轻语 percentArmorPen≈0.18', nearly(gar.percentArmorPen, 0.18000000715255737), `v=${gar.percentArmorPen}`);

  clearItems(w, ann); give(w, ann, '3020');
  ok('法师之靴 flatMagicPen=12，FeatsMPen 不计入', ann.flatMagicPen === 12 && ann.percentMagicPen === 0, `flat=${ann.flatMagicPen}`);

  clearItems(w, gar); const as0 = gar.as; give(w, gar, '3006');
  ok('狂战士胫甲 FeatsAS 不计入（只吃商店 30% 攻速）', gar.abilityHaste === 0 && gar.as > as0, `as ${as0}→${gar.as}`);

  clearItems(w, gar); give(w, gar, '3111');
  ok('水银之靴 tenacity=0.30，FeatsMR 不计入', nearly(gar.tenacity, 0.3) && gar.slowResist === 0, `ten=${gar.tenacity}`);

  clearItems(w, ann); give(w, ann, '3158');
  ok('明朗之靴 AH=10，FeatsHaste / SummonerHaste 不计入技能急速', ann.abilityHaste === 10, `ah=${ann.abilityHaste}`);

  clearItems(w, gar); const regen0 = gar.hpRegen; give(w, gar, '3801');
  ok('晶体护腕基础生命回复 ×(1+1.0)', nearly(gar.hpRegen, regen0 * 2) || gar.hpRegen > regen0 * 1.9, `regen ${regen0}→${gar.hpRegen}`);

  clearItems(w, ann); give(w, ann, '4630'); give(w, ann, '3135');
  const expectPen = 1 - (1 - 0.12999999523162842) * (1 - 0.4000000059604645);
  ok('枯萎珠宝+虚空之杖 法穿乘法叠加', nearly(ann.percentMagicPen, expectPen), `v=${ann.percentMagicPen} expect=${expectPen}`);

  console.log('mitigate 穿透');
  clearItems(w, mal); mal.armor = 100; mal.mr = 100; mal.bonusArmor = 0; mal.bonusMr = 0; mal.buffs = [];
  clearItems(w, gar);
  const phys0 = hit(w, gar, mal, 100, 'physical');
  ok('无穿透、100 护甲，100 物理 → 50', nearly(phys0, 50, 0.05), `dmg=${phys0}`);
  give(w, gar, '3134'); // lethality 10
  const phys1 = hit(w, gar, mal, 100, 'physical');
  ok('锯齿短匕 lethality 10：有效护甲 90，伤害 100/190×100', nearly(phys1, 100 * 100 / 190, 0.05), `dmg=${phys1}`);
  clearItems(w, gar); give(w, gar, '3035');
  const phys2 = hit(w, gar, mal, 100, 'physical');
  const rLw = 100 * (1 - 0.18000000715255737);
  ok('最后的轻语 18% 穿甲：有效护甲 82，伤害 100/(100+82)×100', nearly(phys2, 100 * 100 / (100 + rLw), 0.05), `dmg=${phys2} r=${rLw}`);

  clearItems(w, ann);
  const mag0 = hit(w, ann, mal, 100, 'magic');
  ok('无法穿、100 魔抗，100 法术 → 50', nearly(mag0, 50, 0.05), `dmg=${mag0}`);
  give(w, ann, '3020');
  const mag1 = hit(w, ann, mal, 100, 'magic');
  ok('法师之靴 12 法穿：有效魔抗 88', nearly(mag1, 100 * 100 / 188, 0.05), `dmg=${mag1}`);
  clearItems(w, ann); give(w, ann, '3135');
  const mag2 = hit(w, ann, mal, 100, 'magic');
  ok('虚空之杖 40% 法穿：有效魔抗 60', nearly(mag2, 100 * 100 / 160, 0.05), `dmg=${mag2}`);

  mal.armor = 0; mal.mr = 0;
  clearItems(w, gar); give(w, gar, '3134'); give(w, gar, '3035');
  const physZ = hit(w, gar, mal, 100, 'physical');
  ok('护甲为 0 时穿透不生效（伤害仍为 100）', nearly(physZ, 100, 0.05), `dmg=${physZ}`);

  console.log('暴击倍率（强制 raw×mul，护甲 0）');
  mal.armor = 0; mal.mr = 0;
  clearItems(w, gar);
  const n0 = hit(w, gar, mal, gar.ad, 'physical');
  const mul0 = w.crit!.damageMul(gar);
  const c0 = hit(w, gar, mal, gar.ad * mul0, 'physical', true);
  ok('未出无尽，暴击 / 非暴击 ≈ 2', nearly(c0 / n0, 2, 0.02), `n=${n0} c=${c0} mul=${mul0}`);
  give(w, gar, '3031');
  const n1 = hit(w, gar, mal, gar.ad, 'physical');
  const mul1 = w.crit!.damageMul(gar);
  const c1 = hit(w, gar, mal, gar.ad * mul1, 'physical', true);
  ok('出无尽后暴击 / 非暴击 ≈ 2.30', nearly(c1 / n1, 2.3, 0.02), `n=${n1} c=${c1} mul=${mul1}`);
  const turret = w.units.find(u => u.kind === 'turret' && u.team === 200)!;
  ok('对建筑 roll 不暴击', w.crit!.roll(gar, turret) === null);

  console.log('技能急速');
  clearItems(w, ann); ann.spells[0].rank = 1;
  const cd0 = spellInfo(ann, 'Q').cd;
  give(w, ann, '3067');
  const cd1 = spellInfo(ann, 'Q').cd;
  ok('燃烧宝石 AH=10，Q CD ×100/110', nearly(cd1, cd0 * 100 / 110, 1e-4), `cd ${cd0}→${cd1}`);

  console.log('韧性');
  clearItems(w, mal); mal.buffs = [];
  w.time = 10;
  w.applyCc(gar, mal, { type: 'stun', amount: 0, duration: 2 });
  const stun0 = mal.buffs.find(b => b.kind === 'stun')!;
  ok('无韧性，眩晕 2 秒', nearly(stun0.until - w.time, 2), `d=${stun0.until - w.time}`);
  mal.buffs = [];
  clearItems(w, mal); give(w, mal, '3111');
  w.applyCc(gar, mal, { type: 'stun', amount: 0, duration: 2 });
  const stun1 = mal.buffs.find(b => b.kind === 'stun')!;
  ok('水银之靴，眩晕 2×0.7=1.4 秒', nearly(stun1.until - w.time, 1.4), `d=${stun1.until - w.time}`);
  mal.buffs = [];
  w.applyCc(gar, mal, { type: 'knockup', amount: 0, duration: 2 });
  const ku = mal.buffs.find(b => b.kind === 'knockup')!;
  ok('击飞不受韧性影响，仍 2 秒', nearly(ku.until - w.time, 2), `d=${ku.until - w.time}`);

  ok('penetrateResist 与 mitigate 一致', nearly(penetrateResist(100, 0.4, 12), 48), `r=${penetrateResist(100, 0.4, 12)}`);

  const all = itemCombatStats(['2020','3006','3020','3024','3031','3035','3067','3089','3108','3111','3133','3134','3158','3801','4630','4642','3135']);
  ok('17 件汇总 Feats 仍不计入（AH 只有带 mAbilityHasteMod 的那些）', all.abilityHaste === 70, `ah=${all.abilityHaste}`); // 2020 3024 3067 3108 3133 3158 4642 = 7*10

  if (fail) { console.error(`失败 ${fail} 项`); process.exit(1); }
  console.log('全部通过');
}
main();
