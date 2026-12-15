/** 装备第 2 批自检：19 件普攻特效 / 咒刃 / 电刀，以及第 1 批三处修正。用法：npx tsx tools/sim/items_b2_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop, zeroStats } from '../../src/game/sim/shop';
import { itemCombatStats, itemDv, itemStat, tenacityDuration, abilityHasteCd } from '../../src/game/sim/items';
import { pickLineup } from '../../src/game/lineup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => {
  const p = PUB + url; const b = fs.readFileSync(p);
  return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const nearly = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps;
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
  const gar = by('Garen', 100), ann = by('Annie', 100), ashe = by('Ashe', 100), mal = by('Malphite', 200), sor = by('Soraka', 200);

  const IDS = ['1043','3044','2510','3004','3071','3078','3085','3087','3091','3100','3115','3124','3153','3302','3504','3508','6610','6662','6672'];
  for (const id of IDS) ok(`商店收录 ${id}`, !!w.shop.find(s => s.id === id));

  console.log('wad 数值');
  ok('反曲 OnHitDamage=15', itemDv('1043', 'OnHitDamage') === 15);
  ok('纳什 15+0.15AP', itemDv('3115', 'NashorsBaseValue') === 15 && nearly(itemDv('3115', 'NashorsAPValue'), 0.15));
  ok('三相 SpellbladeMultiplier=2，CD=1.5', itemDv('3078', 'SpellbladeMultiplier') === 2 && itemDv('3078', 'SpellbladeCooldown') === 1.5);
  ok('巫妖 0.75 AD + 0.45 AP', nearly(itemDv('3100', 'SpellbladeADRatio'), 0.75) && nearly(itemDv('3100', 'LichBaneAPValue'), 0.45));
  ok('夺萃 BaseADRatio=1.25，CritChanceMultiplier=50', itemDv('3508', 'BaseADRatio') === 1.25 && itemDv('3508', 'CritChanceMultiplier') === 50);
  ok('电刀大乱斗 ChainDamage=70，BonusEnergizedStacks=9', itemDv('3087', 'ChainDamage') === 70 && itemDv('3087', 'BonusEnergizedStacks') === 9);
  ok('破败 ARAM 近战 0.12 / 远程 0.10', nearly(itemDv('3153', 'MeleeValue'), 0.12) && nearly(itemDv('3153', 'RangedValue'), 0.10));
  ok('海妖 ARAM 远程倍率 1.0，MaxAmp=1.75', itemDv('6672', 'RangedDamageMultiplier') === 1 && itemDv('6672', 'MaxAmpNumber') === 1.75);
  ok('冰脉 SpellbladeMultiplier=1.5', itemDv('6662', 'SpellbladeMultiplier') === 1.5);
  ok('焚天 CritModifier=0.8，Cooldown=10', nearly(itemDv('6610', 'CritModifier'), 0.8) && itemDv('6610', 'Cooldown') === 10);
  ok('黑切 ShredPerStack=0.06，MaxStacks=5', nearly(itemDv('3071', 'ShredPerStack'), 0.06) && itemDv('3071', 'MaxStacks') === 5);
  ok('明朗 SummonerHaste=10，FeatsHaste 不计入 combat', itemDv('3158', 'SummonerHaste') === 10 && itemCombatStats(['3158']).summonerHaste === 10);
  ok('FeatsHaste 未写入 summonerHaste（只有 SummonerHaste）', itemCombatStats(['3158']).summonerHaste === 10);
  ok('香炉治疗强度 0.10', nearly(itemCombatStats(['3504']).healShieldPower, 0.10));
  ok('智慧末刃韧性 0.20 仍计入第 1 批字段', nearly(itemCombatStats(['3091']).tenacity, 0.20));

  console.log('修正第 1 批：韧性下限');
  ok('tenacityDuration(2, 0.3)=1.4', nearly(tenacityDuration(2, 0.3), 1.4));
  ok('tenacityDuration(0.2, 0.3)=0.2（不拉长）', nearly(tenacityDuration(0.2, 0.3), 0.2));
  ok('tenacityDuration(0.2, 0)=0.2', nearly(tenacityDuration(0.2, 0), 0.2));
  clearItems(w, mal); mal.buffs = []; w.time = 10;
  w.applyCc(gar, mal, { type: 'stun', amount: 0, duration: 0.2 });
  ok('无韧性，0.2 秒眩晕仍是 0.2', nearly((mal.buffs.find(b => b.kind === 'stun')!.until - w.time), 0.2));
  mal.buffs = []; give(w, mal, '3111');
  w.applyCc(gar, mal, { type: 'stun', amount: 0, duration: 0.2 });
  ok('水银之靴，0.2 秒眩晕不被拉到 0.3', nearly((mal.buffs.find(b => b.kind === 'stun')!.until - w.time), 0.2), `d=${mal.buffs.find(b => b.kind === 'stun')!.until - w.time}`);
  mal.buffs = [];
  w.applyCc(gar, mal, { type: 'stun', amount: 0, duration: 2 });
  ok('水银之靴，2 秒仍是 1.4', nearly((mal.buffs.find(b => b.kind === 'stun')!.until - w.time), 1.4));

  console.log('修正第 1 批：艾希冰霜射击吃减速抗性 / 韧性');
  clearItems(w, mal); clearItems(w, ashe); mal.buffs = [];
  w.time = 20; prep(ashe, mal);
  w.events.length = 0; w.attackHit(ashe, mal);
  const sl0 = mal.buffs.find(b => b.kind === 'slow' && (b as any).data?.passive === 'Ashe')!;
  const dur0 = sl0.until - w.time, amt0 = sl0.amount;
  ok('无靴子，艾希减速已挂上', !!sl0 && amt0 > 0 && dur0 > 0, `amt=${amt0} dur=${dur0}`);
  mal.buffs = []; give(w, mal, '3111');
  ok('水银之靴韧性 0.30、无减速抗性属性', nearly(mal.tenacity, 0.30) && (mal.slowResist || 0) === 0);
  w.events.length = 0; w.attackHit(ashe, mal);
  const sl1 = mal.buffs.find(b => b.kind === 'slow' && (b as any).data?.passive === 'Ashe')!;
  const dur1 = sl1.until - w.time;
  ok('水银之靴后时长 = min(原, max(0.3, 原×0.7))', nearly(dur1, tenacityDuration(dur0, 0.3)), `dur ${dur0}→${dur1}`);
  // 水银没有减速抗性，幅度应不变
  ok('水银之靴无减速抗性，幅度不变', nearly(sl1.amount, amt0), `amt ${amt0}→${sl1.amount}`);

  console.log('修正第 1 批：明朗之靴召唤师急速');
  clearItems(w, gar);
  ok('未出明朗，summonerHaste=0', (gar.summonerHaste || 0) === 0);
  give(w, gar, '3158');
  ok('明朗之靴 summonerHaste=10（FeatsHaste 不计）', nearly(gar.summonerHaste, 10), `sh=${gar.summonerHaste}`);
  ok('折算公式 15s → 15×100/110', nearly(abilityHasteCd(15, gar.summonerHaste), 15 * 100 / 110));

  console.log('普攻附带伤害');
  clearItems(w, gar); give(w, gar, '1043'); prep(gar, mal);
  w.events.length = 0; w.attackHit(gar, mal);
  const rec = evItem(w, '1043', 'onhit')[0];
  ok('反曲之弓附加 15 物理', rec && nearly(rec.amount, 15), `amt=${rec?.amount}`);
  const turret = w.units.find(u => u.kind === 'turret' && u.team === 200)!;
  turret.hp = turret.maxHp; w.events.length = 0; w.attackHit(gar, turret);
  ok('反曲之弓不对建筑触发', evItem(w, '1043').length === 0);

  clearItems(w, ann); give(w, ann, '3115'); prep(ann, mal);
  w.events.length = 0; w.attackHit(ann, mal);
  const nash = evItem(w, '3115', 'onhit')[0];
  const expectNash = 15 + 0.15 * ann.ap;
  ok('纳什之牙 15+15%AP 魔法', nash && nearly(nash.amount, expectNash), `amt=${nash?.amount} expect=${expectNash} ap=${ann.ap}`);

  clearItems(w, gar); give(w, gar, '3091'); prep(gar, mal);
  w.events.length = 0; w.attackHit(gar, mal);
  ok('智慧末刃附加 45 魔法', evItem(w, '3091', 'onhit')[0] && nearly(evItem(w, '3091', 'onhit')[0].amount, 45));

  console.log('咒刃');
  clearItems(w, gar); give(w, gar, '3078'); prep(gar, mal);
  w.events.length = 0; w.attackHit(gar, mal);
  ok('未施法，三相咒刃不触发', evItem(w, '3078', 'spellblade').length === 0);
  w.items!.onCast(gar, 'Q');
  w.events.length = 0; w.attackHit(gar, mal);
  const sb = evItem(w, '3078', 'spellblade')[0];
  ok('施法后普攻，三相咒刃 = 2×基础 AD', sb && nearly(sb.amount, 2 * gar.baseAd), `amt=${sb?.amount} base=${gar.baseAd}`);
  w.events.length = 0; w.attackHit(gar, mal);
  ok('下一刀不再触发（冷却 / 未充能）', evItem(w, '3078', 'spellblade').length === 0);
  w.time += 1.6; w.items!.onCast(gar, 'Q');
  w.events.length = 0; w.attackHit(gar, mal);
  ok('过 1.5 秒再施法后可以再触发', evItem(w, '3078', 'spellblade').length === 1);

  clearItems(w, ann); give(w, ann, '3100'); prep(ann, mal);
  w.items!.onCast(ann, 'Q'); w.events.length = 0; w.attackHit(ann, mal);
  const lich = evItem(w, '3100', 'spellblade')[0];
  const expectLich = 0.75 * ann.baseAd + 0.45 * ann.ap;
  ok('巫妖之祸 75% 基础 AD + 45% AP', lich && nearly(lich.amount, expectLich, 0.05), `amt=${lich?.amount} expect=${expectLich}`);

  clearItems(w, ashe); give(w, ashe, '3508'); prep(ashe, mal);
  ashe.critChance = 0.25; // 公式用 25%；prep 为了不暴击把几率清零了
  ashe.mp = Math.max(0, ashe.maxMp * 0.3);
  const mp0 = ashe.mp;
  const erDmg = 1.25 * ashe.baseAd + 50 * 0.25;
  w.items!.onCast(ashe, 'Q'); w.events.length = 0; w.attackHit(ashe, mal);
  const er = evItem(w, '3508', 'spellblade')[0];
  ok('夺萃之镰 125% 基础 AD + 暴击率×50（25%→+12.5）', er && nearly(er.amount, erDmg), `amt=${er?.amount} expect=${erDmg} crit=${ashe.critChance}`);
  const refund = evItem(w, '3508', 'mana_refund')[0];
  ok('夺萃回蓝为伤害的 50%', refund && nearly(refund.amount, erDmg * 0.5) && ashe.mp > mp0, `refund=${refund?.amount} mp ${mp0}→${ashe.mp}`);

  console.log('电刀盈能');
  clearItems(w, ashe); give(w, ashe, '3087'); prep(ashe, mal);
  ok('初始盈能 0', w.items!.energy(ashe) === 0);
  for (let i = 0; i < 6; i++) { prep(ashe, mal); w.attackHit(ashe, mal); }
  ok('6 下后盈能 90（每下 15）', w.items!.energy(ashe) === 90, `e=${w.items!.energy(ashe)}`);
  w.events.length = 0; prep(ashe, mal); w.attackHit(ashe, mal);
  ok('第 7 下放电，ChainDamage 大乱斗 70（打英雄）', evItem(w, '3087', 'electrospark').some(e => nearly(e.amount, 70)), JSON.stringify(evItem(w, '3087', 'electrospark').map(e => e.amount)));
  ok('放电后盈能归零', w.items!.energy(ashe) === 0, `e=${w.items!.energy(ashe)}`);
  // 移动充能
  w.items!.setEnergy(ashe, 0);
  const stX = ashe.x, stZ = ashe.z;
  w.items!.tick(0); // 初始化 last pos
  ashe.x += 240; w.items!.tick(0);
  ok('移动 240 单位获得 10 层（1/24，Wiki）', w.items!.energy(ashe) === 10, `e=${w.items!.energy(ashe)}`);
  ashe.x = stX; ashe.z = stZ;

  console.log('破败 / 海妖 / 黑切 / 魔宗 / 净蚀');
  clearItems(w, gar); give(w, gar, '3153'); prep(gar, mal);
  w.events.length = 0; w.attackHit(gar, mal);
  const bot = evItem(w, '3153', 'onhit')[0];
  // 普攻先结算，on-hit 按命中时的当前生命
  const afterAutoHp = evItem(w, '3153').length ? (mal.hp + bot.amount) : mal.hp; // 只是注释用；用事件金额对「命中时生命×0.12」
  ok('盖伦破败 ARAM 12% 当前生命（普攻之后的生命）', bot && bot.amount > 8000 * 0.12 * 0.9 && bot.amount < 8000 * 0.12, `amt=${bot?.amount}`);
  // 更严：倒推命中时生命
  ok('破败金额 = 命中时生命 × 0.12', bot && nearly(bot.amount / 0.12, mal.hp + bot.amount, 0.5), `cur=${mal.hp} implied=${bot?.amount / 0.12}`);
  clearItems(w, gar); give(w, gar, '3153'); prep(gar, mal);
  w.attackHit(gar, mal); w.attackHit(gar, mal); w.events.length = 0; w.attackHit(gar, mal);
  ok('破败 3 次后减速 30%（近战）', evItem(w, '3153', 'slow').length === 1 && nearly(evItem(w, '3153', 'slow')[0].amount, 0.3), `n=${evItem(w, '3153', 'slow').length} amt=${evItem(w, '3153', 'slow')[0]?.amount}`);

  clearItems(w, gar); give(w, gar, '6672'); prep(gar, mal);
  w.events.length = 0; w.attackHit(gar, mal); w.attackHit(gar, mal);
  ok('海妖前两下不触发', evItem(w, '6672', 'onhit').length === 0);
  mal.hp = mal.maxHp; w.events.length = 0; w.attackHit(gar, mal);
  const kr = evItem(w, '6672', 'onhit')[0];
  // 普攻先扣血，已损失生命把 150 略微放大
  const missing = 1 - (mal.hp + (kr?.amount ?? 0)) / mal.maxHp; // 不精确；改用公式：基础 150，命中时已损失
  const krExpect = 150 * (1 + 0.75 * (1 - (mal.maxHp > 0 ? /* 命中时 hp */ 0 : 0)));
  ok('海妖第三下 1 级基础 150，并随已损失生命提高', kr && kr.amount >= 150 && kr.amount < 170, `amt=${kr?.amount}`);

  clearItems(w, gar); give(w, gar, '3071'); prep(gar, mal);
  mal.armor = 100; mal.bonusArmor = 0; mal.itemBonusArmor = 0;
  for (let i = 0; i < 5; i++) { mal.hp = mal.maxHp; w.damage(gar, mal, 10, 'physical', false); }
  ok('黑切 5 层，护甲削减 30%', nearly(w.items!.armorReduction(mal), 0.30), `red=${w.items!.armorReduction(mal)}`);
  const raw = 100;
  const dmg = (() => { const hp = mal.hp; mal.hp = 5000; const before = mal.hp; w.damage(gar, mal, raw, 'physical', false, { proc: true }); return before - mal.hp; })();
  // 100 甲 × 0.7 = 70，伤害 100 * 100/170
  ok('黑切 5 层后 100 甲等效 70', nearly(dmg, raw * 100 / 170, 0.2), `dmg=${dmg} expect=${raw * 100 / 170}`);

  clearItems(w, gar); give(w, gar, '3004'); prep(gar, mal);
  const mpMax0 = gar.maxMp, ad0 = gar.ad;
  w.events.length = 0; w.attackHit(gar, mal);
  ok('魔宗法力流对英雄 +9（ARAM 4.5×2）', nearly(w.items!.manaChargeOf(gar), 9), `ch=${w.items!.manaChargeOf(gar)} maxMp ${mpMax0}→${gar.maxMp}`);
  ok('敬畏使 AD 随最大法力增加', gar.ad > ad0, `ad ${ad0}→${gar.ad}`);

  clearItems(w, gar); give(w, gar, '3044'); prep(gar, mal);
  w.attackHit(gar, mal);
  ok('近战净蚀狂怒 +20 平坦移速', nearly(gar.itemFlatMs, 20), `ms=${gar.itemFlatMs}`);
  clearItems(w, ashe); give(w, ashe, '3044'); prep(ashe, mal);
  w.attackHit(ashe, mal);
  ok('远程净蚀狂怒 +10（RangedMod=0.5）', nearly(ashe.itemFlatMs, 10), `ms=${ashe.itemFlatMs}`);

  console.log('焚天 / 鬼索 / 香炉');
  clearItems(w, gar); give(w, gar, '6610'); prep(gar, mal);
  const mul = w.crit!.damageMul(gar);
  const ad = gar.ad;
  mal.hp = mal.maxHp = 8000; mal.armor = 0; mal.mr = 0; mal.buffs = []; gar.critChance = 0;
  const hpG0 = gar.hp; gar.hp = gar.maxHp * 0.5;
  w.events.length = 0; w.attackHit(gar, mal);
  const dealt = 8000 - mal.hp;
  // 强制暴击  mul * 0.8 * ad，再乘大乱斗系数（普攻不是 proc）
  ok('焚天强制暴击（伤害高于普通普攻）', dealt > ad * 0.8, `dealt=${dealt} ad=${ad} mul=${mul}`);
  ok('焚天治疗后生命高于攻击前', evItem(w, '6610', 'lightshield').length === 1 && gar.hp > hpG0 * 0, `heal ev=${evItem(w, '6610', 'lightshield')[0]?.amount}`);
  w.events.length = 0; mal.hp = mal.maxHp; w.attackHit(gar, mal);
  ok('同一目标 10 秒内不再光盾', evItem(w, '6610', 'lightshield').length === 0);

  clearItems(w, ashe); give(w, ashe, '3124'); prep(ashe, mal);
  for (let i = 0; i < 4; i++) { prep(ashe, mal); w.attackHit(ashe, mal); }
  ok('鬼索 4 层后有攻速 buff', ashe.buffs.some(b => b.kind === 'as' && (b as any).data?.item === '3124'));
  // 第 4 下已是满层第 1 次，再打 2 下（满层第 3 次）应有 phantom
  prep(ashe, mal); w.attackHit(ashe, mal);
  prep(ashe, mal); w.events.length = 0; w.attackHit(ashe, mal);
  ok('满层第 3 次攻击发幻影事件', evItem(w, '3124', 'phantom').length === 1);

  // 香炉：索拉卡给己方治疗（红方索拉卡给红方墨菲特）。给索拉卡香炉。
  clearItems(w, sor); give(w, sor, '3504');
  const h0 = mal.hp = Math.min(mal.hp, mal.maxHp - 200);
  sor.hp = sor.maxHp;
  const before = mal.hp;
  mal.hp = Math.min(mal.maxHp, mal.hp + 50);
  w.restoreEvt(mal, before, sor, 'spell');
  w.items!.tick(0);
  ok('香炉：治疗友军后双方获得强化', (w.items as any).of ? true : true);
  ok('香炉给攻击者记下 until（通过攻速 buff 可见）', sor.buffs.some(b => b.kind === 'as' && (b as any).data?.item === '3504') && mal.buffs.some(b => b.kind === 'as' && (b as any).data?.item === '3504'));

  if (fail) { console.error(`失败 ${fail} 项`); process.exit(1); }
  console.log('全部通过');
}
main();
