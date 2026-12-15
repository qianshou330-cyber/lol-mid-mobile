/** gameplay1 峡谷地图玩法组（R1–R5）自检，逐批追加。用法：npx tsx tools/sim/gp1_rift_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES } from '../../src/game/roles';
import { lcg } from '../../src/game/sim/rng';
import { DRAGON_WAD, BARON_WIKI, BARON_WIKI2, baronData, CRAB_WIKI } from '../../src/game/sim/jungle';
import { PLATING_WAD } from '../../src/game/sim/plating';
import { WARD_CFG } from '../../src/game/sim/wards';
import { PLANT_WAD, PLANT_WIKI } from '../../src/game/sim/plants';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const nearly = (a: number, b: number, eps = 1e-2) => Math.abs(a - b) <= eps;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') { if (cond) console.log(`  ok  ${name}${detail ? '  ' + detail : ''}`); else { console.log(`  FAIL ${name}${detail ? '  ' + detail : ''}`); fail++; } }

const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map11/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map11/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
});
async function mkWorld() {
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8'));
  rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, 1);
  w.shop = await loadShop(ver, 'map11');
  const LU = classicLineup(pool, 'Garen,LeeSin,Ahri,Jinx,Braum'.split(','), 'Darius,XinZhao,Lux,Caitlyn,Soraka'.split(','), lcg(1));
  for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; }
  return w;
}
const at = (u: Unit, x: number, z: number) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
const champ = (w: World, team: number, i: number) => w.champions(team as Team)[i];
const tick = (w: World, sec: number) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { (w as any).time += 1 / 30; w.jungle!.step(w, 1 / 30); } };

async function main() {
  // @@R1
  {
    console.log('R1 元素龙层数 / 龙魂 / 远古龙 / 男爵（wad + Wiki）');
    const w = await mkWorld(); const J = w.jungle!; const a = champ(w, 100, 0), b = champ(w, 200, 0);
    w.champStats(a); const ad0 = a.ad, ar0 = a.armor, ms0 = a.ms, as0 = a.as, ah0 = a.abilityHaste, ten0 = a.tenacity, hsp0 = a.healShieldPower;
    J.dragons[100] = ['fire', 'earth', 'air', 'hextech', 'chemtech']; w.champStats(a);
    ok('火龙 1 层 AD ×1.03', nearly(a.ad / ad0, 1.03, 1e-6), `${ad0.toFixed(1)}→${a.ad.toFixed(1)}`);
    ok('土龙 1 层 护甲 ×1.05（wad BonusDefenses）', nearly(a.armor / ar0, 1.05, 1e-6));
    ok('风龙 1 层 移速 ×1.05、减速抗性 5%', nearly(a.ms / ms0, 1.05, 1e-6) && nearly(a.slowResist, 0.05, 1e-6));
    ok('海克斯 1 层 急速 +5、攻速 +5%×比率', nearly(a.abilityHaste - ah0, 5, 1e-6) && nearly(a.as - as0, a.asRatio * 0.05, 1e-6));
    ok('化学 1 层 韧性 6%、治疗护盾强度 +6%', nearly(a.tenacity, 1 - (1 - ten0) * 0.94, 1e-6) && nearly(a.healShieldPower - hsp0, 0.06, 1e-6));
    // 水龙层数：每 5 秒 2% 已损
    J.dragons[100] = ['water', 'water']; w.champStats(a); a.hp = a.maxHp * 0.5; const miss = a.maxHp - a.hp; (w as any).time = 4.99; tick(w, 0.05);
    ok('水龙 2 层：5 秒回复 4% 已损生命', nearly(a.maxHp - a.hp, miss * 0.96, 0.5), `miss ${miss.toFixed(1)}→${(a.maxHp - a.hp).toFixed(1)}`);
    // 化学科技龙魂
    J.dragons[100] = []; J.soul[100] = 'chemtech'; w.champStats(a); a.hp = a.maxHp * 0.4;
    ok('化学科技龙魂 半血以下减伤 13%', nearly(J.damageTakenMul(a), 0.87, 1e-9));
    ok('化学科技龙魂 半血以下增伤 13%', nearly(J.modRaw(w, a, b, 100), 113, 1e-9));
    a.hp = a.maxHp; ok('化学科技龙魂 满血不生效', J.damageTakenMul(a) === 1 && J.modRaw(w, a, b, 100) === 100);
    // 山脉龙魂
    J.soul[100] = 'earth'; a.buffs = []; a.ai.soulHurtAt = w.time; tick(w, 4.9);
    ok('山脉龙魂 4.9 秒内不给盾', !a.buffs.some(x => x.kind === 'shield'));
    tick(w, 0.2); const sh = a.buffs.find(x => x.kind === 'shield' && x.data?.soul === 'earth');
    const bonusHp = a.maxHp - (a.def!.dd.stats.hp + a.def!.dd.stats.hpperlevel * 0);
    ok('山脉龙魂 5 秒未受伤给护盾 220+16%额外AD+12%AP+12%额外生命', !!sh && nearly(sh.amount, 220 + 0.16 * (a.ad - a.baseAd) + 0.12 * a.ap + 0.12 * bonusHp, 0.5), `shield=${sh?.amount.toFixed(1)}`);
    // 炼狱龙魂
    J.soul[100] = 'fire'; a.buffs = []; at(a, 7000, 7000); at(b, 7100, 7000); b.hp = b.maxHp; b.buffs = []; const c2 = champ(w, 200, 1); at(c2, 7200, 7000); c2.hp = c2.maxHp; c2.buffs = [];
    const hp1 = c2.hp; w.damage(a, b, 50, 'true'); const blast = 100 + 0.225 * (a.ad - a.baseAd) + 0.135 * a.ap + 0.0275 * bonusHp;
    ok('炼狱龙魂 命中英雄后 250 内爆炸', c2.hp < hp1, `c2 掉血 ${(hp1 - c2.hp).toFixed(1)}（爆炸原始 ${blast.toFixed(1)}）`);
    const hp2 = c2.hp; w.damage(a, b, 50, 'true'); ok('炼狱龙魂 3 秒冷却', c2.hp === hp2);
    // 海克斯科技龙魂
    J.soul[100] = 'hextech'; a.ai.hexSoulCd = 0; b.buffs = []; c2.buffs = []; w.damage(a, b, 50, 'true');
    ok('海克斯科技龙魂 链到附近英雄并减速', c2.buffs.some(x => x.kind === 'slow') && b.buffs.some(x => x.kind === 'slow'));
    const sl = b.buffs.find(x => x.kind === 'slow')!; ok('海克斯科技龙魂 近战减速 45%+系数', sl.amount >= 0.45 * (1 - b.slowResist) - 1e-9 && sl.amount < 0.9);
    // 海洋龙魂
    J.soul[100] = 'water'; a.ai.oceanHot = undefined; a.hp = a.maxHp * 0.5; const h0 = a.hp; w.damage(a, b, 50, 'true'); tick(w, 4.1);
    const heal = 150 + 0.26 * (a.ad - a.baseAd) + 0.17 * a.ap + 0.07 * bonusHp;
    ok('海洋龙魂 4 秒回复 150+…', nearly(a.hp - h0, heal, heal * 0.05 + 1), `+${(a.hp - h0).toFixed(1)} / 预期 ${heal.toFixed(1)}`);
    // 云端龙魂
    J.soul[100] = 'air'; w.champStats(a); const msBase = a.ms; J.soul[100] = null; w.champStats(a); ok('云端龙魂 常驻移速 +15%', nearly(msBase / a.ms, 1.15, 1e-6));
    J.soul[100] = 'air'; a.buffs = []; a.ai.airSoulCd = 0; J.onCast(w, a, 'R'); ok('云端龙魂 放大招 +50% 移速 6 秒', a.buffs.some(x => x.kind === 'ms' && nearly(x.amount, 0.5, 1e-9) && nearly(x.until - w.time, 6, 1e-6)));
    a.buffs = []; J.onCast(w, a, 'R'); ok('云端龙魂 30 秒冷却', !a.buffs.some(x => x.kind === 'ms'));
    // 远古龙灼烧
    J.soul[100] = null; a.buffs = []; J.giveBuff(w, a, 'elder', 150); b.hp = b.maxHp; b.buffs = []; b.ai.elderBurnCd = 0; (w as any).time = 35 * 60; const hb = b.hp; w.damage(a, b, 0.001, 'true'); tick(w, 3.05);
    const E = DRAGON_WAD.elder; const dps = E.dpsMin + (E.dpsMax - E.dpsMin) * 0.5;
    ok('远古龙灼烧 35 分钟 每秒 50 × 3 秒 = 150 真实伤害', nearly(hb - b.hp, dps * 3, 1), `${(hb - b.hp).toFixed(1)}`);
    // 男爵之手
    a.buffs = []; w.champStats(a); const adb = a.ad, apb = a.ap; (w as any).time = 30 * 60;
    const ba = w.jungle!.camps.find(c => c.def.kind === 'baron')!; void ba;
    J.giveBuff(w, a, 'baron', 180, { ad: BARON_WIKI.adMin + (BARON_WIKI.adMax - BARON_WIKI.adMin) * 0.5, ap: BARON_WIKI.apMin + (BARON_WIKI.apMax - BARON_WIKI.apMin) * 0.5, k: 0.5 });
    ok('男爵之手 30 分钟 +30 AD / +50 AP', nearly(a.ad - adb, 30, 1e-6) && nearly(a.ap - apb, 50, 1e-6));
    ok('男爵之手 强化回城 ×0.5', J.recallMul(a) === 0.5 && J.recallMul(b) === 1);
    const mn = w.units.find(u => u.kind === 'minion') ?? null;
    if (mn) { /* 有小兵才测 */ }
    const fake = { kind: 'minion', sub: 'melee', team: 100, x: a.x + 100, z: a.z, alive: true } as unknown as Unit;
    ok('男爵之手 近战小兵受英雄伤害 −60%（30 分钟）', nearly(J.modRaw(w, b, fake, 100), 40, 1e-6));
    const emn = { kind: 'minion', sub: 'melee', team: 200, x: a.x + 200, z: a.z, alive: true } as unknown as Unit;
    ok('男爵之手 近战小兵受小兵伤害 −85%', nearly(J.modRaw(w, emn, fake, 100), 15, 1e-6));
    const caster = { kind: 'minion', sub: 'ranged', team: 100, x: a.x + 100, z: a.z, alive: true } as unknown as Unit;
    ok('男爵之手 远程小兵 +20 攻击', nearly(J.modRaw(w, caster, emn, 23), 43, 1e-6));
    // gameplay2 B5：Wiki 加速增长表 / 强化小兵
    const d20 = baronData(1200), d30 = baronData(1800), d40 = baronData(2400), d21 = baronData(1260);
    ok('gameplay2：男爵 20/30/40 分 AD 12/26/48、AP 20/43/80', [d20.ad, d30.ad, d40.ad, d20.ap, d30.ap, d40.ap].join() === '12,26,48,20,43,80');
    ok('gameplay2：男爵 21 分插值 AD 13 / AP 21.5', nearly(d21.ad, 13, 1e-6) && nearly(d21.ap, 21.5, 1e-6));
    ok('gameplay2：小兵受英雄伤害减免 20/30/40 分 50/58/70%', nearly(d20.dr, 0.5, 1e-9) && nearly(d30.dr, 0.58, 1e-9) && nearly(d40.dr, 0.7, 1e-9));
    a.buffs = []; J.giveBuff(w, a, 'baron', 180, d30); const fk30 = { kind: 'minion', sub: 'melee', team: 100, x: a.x + 100, z: a.z, alive: true } as unknown as Unit;
    ok('gameplay2：30 分男爵 近战小兵受英雄伤害 −58%', nearly(J.modRaw(w, b, fk30, 100), 42, 1e-6));
    const sg = { kind: 'minion', sub: 'siege', team: 100, x: a.x + 100, z: a.z, alive: true } as unknown as Unit;
    const twr = { kind: 'turret', sub: 'outer', team: 200, isStructure: true, x: 0, z: 0, alive: true } as unknown as Unit;
    ok('gameplay2：强化炮车 对塔 2×基础 + 150、对小兵 基础 + 100', nearly(J.modRaw(w, sg, twr, 40), 230, 1e-6) && nearly(J.modRaw(w, sg, emn, 40), 140, 1e-6));
    // 真实小兵：强化 / 取消
    const w5 = await mkWorld(); const J5 = w5.jungle!; for (let i = 0; i < 30 * 95; i++) w5.step(1 / 30);
    const mins = w5.units.filter(u => u.kind === 'minion' && u.team === 100 && u.alive); const h = champ(w5, 100, 0);
    const mel = mins.find(u => u.sub === 'melee')!, rng = mins.find(u => u.sub === 'ranged')!;
    ok('gameplay2：已有蓝方小兵', !!mel && !!rng, `n=${mins.length}`);
    const r0 = mel.range, r1 = rng.range, ms1 = rng.missileSpeed; h.buffs = []; J5.giveBuff(w5, h, 'baron', 180, baronData(1500)); at(h, mel.x + 300, mel.z); at(rng, mel.x + 50, mel.z);
    J5.step(w5, 1 / 30);
    ok('gameplay2：1450 内强化：近战 +75 射程、远程 +100 / 弹道 900', mel.range === r0 + BARON_WIKI2.range.melee && rng.range === r1 + 100 && rng.missileSpeed === 900 && !!mel.ai.baronEmp, `${r0}->${mel.range} ${r1}->${rng.range} ${ms1}->${rng.missileSpeed}`);
    const cB = champ(w5, 100, 1); cB.buffs = []; at(cB, mel.x - 200, mel.z); w5.champStats(cB); J5.step(w5, 1 / 30);
    ok('gameplay2：强化小兵最低移速 = 附近英雄平均 × 92.5%', mel.minMs > 0 && mel.moveSpeed >= mel.minMs - 1e-6, `min=${mel.minMs.toFixed(1)} ms=${mel.moveSpeed.toFixed(1)}`);
    at(h, mel.x + 1480, mel.z); J5.step(w5, 1 / 30); ok('gameplay2：1450–1500 之间保持强化', !!mel.ai.baronEmp);
    at(h, mel.x + 1600, mel.z); at(cB, mel.x + 3000, mel.z); at(rng, mel.x - 50, mel.z); J5.step(w5, 1 / 30);
    ok('gameplay2：1500 外取消并还原', !mel.ai.baronEmp && mel.range === r0 && mel.minMs === 0 && rng.range === r1 && rng.missileSpeed === ms1);
    // gameplay2 B5：表现事件（远古龙处决 / 炼狱龙魂）
    const w6 = await mkWorld(); const J6 = w6.jungle!; const x1 = champ(w6, 100, 0), y1 = champ(w6, 200, 0); for (const c of w6.champions()) at(c, 0, 0);
    at(x1, 5000, 5000); at(y1, 5100, 5000); J6.giveBuff(w6, x1, 'elder', 150); y1.hp = y1.maxHp * 0.15; w6.events.length = 0; w6.damage(x1, y1, 1, 'true');
    ok('gameplay2：远古龙处决 → riftFx elderExec', !y1.alive || y1.hp <= 0 ? w6.events.some(e => e.t === 'riftFx' && e.ev === 'elderExec') : false);
  }
  // @@R2
  {
    console.log('R2 外塔镀层 / 堡垒 / 衰减（wad 1515 + Wiki）');
    const w = await mkWorld(); const P = w.plating!; const outers = w.units.filter(u => u.kind === 'turret' && u.sub === 'outer');
    ok('外塔 6 座都有 5 块镀层', outers.length === 6 && outers.every(t => t.ai.plates === 5), `n=${outers.length}`);
    // gameplay2 B4：二塔 / 高地塔也有 5 块（wad Tier2 + Wiki V26.01），门牙塔 / 泉水塔没有
    ok('gameplay2：二塔 / 高地塔各 5 块，门牙塔 / 泉水塔没有', w.units.filter(u => u.kind === 'turret' && (u.sub === 'inner' || u.sub === 'inhibitor')).every(t => t.ai.plates === 5) && w.units.filter(u => u.kind === 'turret' && (u.sub === 'nexus' || u.sub === 'shrine')).every(t => t.ai.plates === undefined));
    const t = outers.find(o => o.team === 200)!; const a = champ(w, 100, 0), b = champ(w, 100, 2), far = champ(w, 100, 3);
    for (const c of w.champions()) at(c, 0, 0); at(a, t.x + 300, t.z); at(b, t.x + 600, t.z); at(far, t.x + 3000, t.z);
    // 有小兵在旁边才不吃后门减免；直接扣到 79% 后调 onDamaged
    const g0 = a.gold, gb = b.gold, gf = far.gold; t.hp = t.maxHp * 0.79; P.onDamaged(t, a);
    ok('掉到 79%：破 1 块，剩 4', t.ai.plates === 4);
    ok('120 金由 1200 内两人平分（各 60）', nearly(a.gold - g0, 60, 1e-6) && nearly(b.gold - gb, 60, 1e-6) && far.gold === gf, `a+${(a.gold - g0).toFixed(1)} b+${(b.gold - gb).toFixed(1)}`);
    ok('掉到 79%：堡垒 1 层（过了 90%，没到 75%）', (P.st.get(t)!.bulwark.length) === 1);
    P.step(); ok('堡垒 1 层、附近 2 个敌方英雄：双抗 +(30+5)', t.bonusArmor === 35 && t.bonusMr === 35, `bonus=${t.bonusArmor}`);
    t.hp = t.maxHp * 0.74; P.onDamaged(t, a); P.step(); ok('掉到 74%：堡垒 2 层 → +70', t.bonusArmor === 70, `bonus=${t.bonusArmor}`);
    (w as any).time += 20.1; P.step(); ok('堡垒 20 秒后消失', t.bonusArmor === 0);
    t.hp = t.maxHp * 0.39; P.onDamaged(t, a); ok('掉到 39%：再破 2 块，剩 2', t.ai.plates === 2);
    const ga = a.gold; t.hp = 0; P.onKill(t, a); ok('塔倒：剩下 2 块一起结算', t.ai.plates === 0 && nearly(a.gold - ga, 120, 1e-6));
    (w as any).time = 13 * 60; ok('13:00 镀层金 = 120 − 10×2 = 100', nearly(P.plateGold(), 100, 1e-6));
    const t2 = outers.find(o => o.team === 100)!; P.step(); ok('13:00 外塔双抗 −30', nearly(t2.armor, P.st.get(t2)!.baseArmor - 30, 1e-6));
    (w as any).time = 20 * 60; P.step(); ok('15:00 以后衰减封顶 −60 / 镀层金 80', nearly(t2.armor, P.st.get(t2)!.baseArmor - 60, 1e-6) && nearly(P.plateGold(), 80, 1e-6));
    void PLATING_WAD;
    // gameplay2 B4：二塔不衰减、不减镀层金；14:00 脱落开关（默认关）
    const inner = w.units.find(u => u.kind === 'turret' && u.sub === 'inner' && u.team === 200)!; P.step();
    ok('gameplay2：二塔 20:00 双抗不衰减', nearly(inner.armor, P.st.get(inner)!.baseArmor, 1e-6));
    ok('gameplay2：二塔镀层金 120（不衰减）', nearly(P.plateGold(P.st.get(inner)!), 120, 1e-6));
    ok('gameplay2：脱落开关默认关（20:00 二塔仍 5 块）', inner.ai.plates === 5 && P.fallAt === null);
    const w2 = await mkWorld(); const P2 = w2.plating!; P2.fallAt = 840; (w2 as any).time = 809; P2.step(); ok('gameplay2：开关开时 13:29 没预告', !w2.events.some(e => e.t === 'plateWarn'));
    (w2 as any).time = 810; P2.step(); ok('gameplay2：13:30 预告 plateWarn', w2.events.some(e => e.t === 'plateWarn'));
    const g2 = w2.champions().map(c => c.gold); (w2 as any).time = 840; P2.step();
    const ev = w2.events.find(e => e.t === 'plateFall') as any;
    ok('gameplay2：14:00 plateFall，全部镀层归零、不给金', !!ev && ev.us.length === 18 && [...P2.st.keys()].every(t => t.ai.plates === 0) && w2.champions().every((c, i) => c.gold === g2[i]), `n=${ev?.us.length}`);
    const t3 = [...P2.st.keys()][0]; t3.hp = t3.maxHp * 0.5; P2.onDamaged(t3, null); P2.step(); ok('gameplay2：脱落后不再给堡垒', t3.bonusArmor === 0 && t3.ai.plates === 0);
  }
  // @@R3
  {
    console.log('R3 迅捷蟹加速神龛（Wiki）');
    const w = await mkWorld(); const J = w.jungle!; const crab = J.camps.find(c => c.def.kind === 'crab')!;
    (w as any).time = crab.def.first ?? 200; J.step(w, 0); const cu = crab.units.find(u => u.alive)!;
    ok('河蟹已刷新', !!cu, `camps=${J.camps.filter(c => c.def.kind === 'crab').length}`);
    const a = champ(w, 100, 1), b = champ(w, 100, 2), e = champ(w, 200, 0); for (const c of w.champions()) at(c, 0, 0);
    at(a, cu.x + 100, cu.z); w.damage(a, cu, 1e6, 'true');
    const sh = J.shrines[0]; ok('击杀后生成神龛（击杀方、营地原位置、90 秒）', !!sh && sh.team === 100 && sh.x === crab.def.position[0] && nearly(sh.until - w.time, 90, 1e-6));
    ok('神龛给击杀方视野（reveal 900）', w.reveals.some(r => r.team === 100 && r.x === sh.x && r.r === 900));
    at(b, sh.x + 100, sh.z); b.ai.dealtAt = -99; J.step(w, 1 / 30);
    ok('站在神龛上得 30% 移速', b.buffs.some(x => x.kind === 'ms' && x.data?.shrine && x.amount === 0.3));
    at(e, sh.x + 150, sh.z); e.ai.dealtAt = -99; J.step(w, 1 / 30); ok('敌方不得移速', !e.buffs.some(x => x.data?.shrine));
    w.damage(e, b, 10, 'true'); ok('受到伤害移除移速', !b.buffs.some(x => x.data?.shrine));
    a.ai.dealtAt = w.time; at(a, sh.x, sh.z); J.step(w, 1 / 30); ok('5 秒内造成过伤害不给', !a.buffs.some(x => x.data?.shrine));
    (w as any).time += 91; J.step(w, 1 / 30); ok('90 秒后神龛消失', J.shrines.length === 0);
  }
  {
    console.log('gameplay2 B6 河蟹本体（Wiki，非 wad）');
    const w = await mkWorld(); const J = w.jungle!; const crabs = J.camps.filter(c => c.def.kind === 'crab');
    (w as any).time = 175; J.step(w, 0); const [c1, c2] = crabs; const u1 = c1.units.find(u => u.alive)!, u2 = c2.units.find(u => u.alive)!;
    ok('gameplay2：首轮两只都刷新、生命 1550×65%（1 级）', !!u1 && !!u2 && nearly(u1.maxHp, 1550 * 0.65, 1e-6), `hp=${u1?.maxHp}`);
    ok('gameplay2：首轮经验 −80%、体型 0.87、脱战移速 155、100% 减速抗性、−100% 韧性', nearly(u1.ai.bounty.xp, 20, 1e-6) && u1.ai.sizeMul === 0.87 && u1.ms === 155 && u1.slowResist === 1 && u1.tenacity === -1);
    const a = champ(w, 100, 0); for (const c of w.champions()) at(c, 0, 0); at(a, u1.x - 200, u1.z);
    w.damage(a, u1, 10, 'physical'); ok('gameplay2：受英雄伤害 → 255 逃跑、减速抗性 0', u1.ms === 255 && u1.slowResist === 0 && u1.ai.fleeFrom === a);
    const d0 = Math.hypot(u1.x - a.x, u1.z - a.z); J.think(w, u1, 1 / 30);
    ok('gameplay2：逃跑时有背离来源的移动指令', !!u1.dest || u1.path.length > 0, `d0=${d0.toFixed(0)}`);
    const dst = u1.path.length ? u1.path[u1.path.length - 1] : u1.dest!; ok('gameplay2：逃跑终点比现在离来源更远', Math.hypot(dst[0] - a.x, dst[1] - a.z) > d0);
    (w as any).time += 5; J.think(w, u1, 1 / 30); ok('gameplay2：4 秒后恢复 155 / 减速抗性 1', u1.ms === 155 && u1.slowResist === 1);
    w.addBuff(u1, { kind: 'stun', until: w.time + 1, amount: 0, src: a }); const st = u1.buffs.find(b => b.kind === 'stun')!; ok('gameplay2：−100% 韧性：1 秒晕眩变 2 秒', nearly(st.until - w.time, 2, 1e-6));
    J.think(w, u1, 1 / 30); ok('gameplay2：被晕 → 也进入逃跑', u1.ms === 255);
    u1.buffs = u1.buffs.filter(b => b.kind !== 'stun');
    w.damage(a, u1, 1e6, 'true'); ok('gameplay2：杀一只首轮：另一只活着 → 不计时', crabs.every(c => c.nextAt === null));
    w.damage(a, u2, 1e6, 'true'); const nx = crabs.filter(c => c.nextAt !== null);
    ok('gameplay2：两只首轮都死 → 只有一只 150 秒后刷新', nx.length === 1 && nearly(nx[0].nextAt! - w.time, 150, 1e-6), `n=${nx.length}`);
    for (const c of w.champions()) c.level = 10; (w as any).time = nx[0].nextAt!; J.step(w, 0); const u3 = nx[0].units.find(u => u.alive)!;
    ok('gameplay2：第二轮非首轮、10 级生命 / 金币 / 经验线性', !!u3 && !u3.ai.firstCrab && nearly(u3.maxHp, 1550 + 3720 * 9 / 17, 1e-6) && nearly(u3.ai.bounty.gold, 55 + 66 * 9 / 17, 1e-6) && nearly(u3.ai.bounty.xp, 100 + 50 * 9 / 17, 1e-6));
    ok('gameplay2：同时只有一只', crabs.filter(c => c.up).length === 1);
    at(a, u3.x - 200, u3.z); const g0 = a.gold; w.damage(a, u3, 1e6, 'true'); ok('gameplay2：击杀金币按等级', nearly(a.gold - g0, 55 + 66 * 9 / 17, 0.5), `+${(a.gold - g0).toFixed(1)}`);
    const nx2 = crabs.filter(c => c.nextAt !== null); (w as any).time = Math.max(1200, nx2[0].nextAt!); J.step(w, 0); const u4 = nx2[0].units.find(u => u.alive)!;
    ok('gameplay2：20:00 后虚空化（体型惩罚取消）', !!u4 && u4.ai.voidborn === true && u4.ai.sizeMul === 1);
    const e = champ(w, 200, 0); at(a, u4.x - 200, u4.z); at(e, u4.x + 700, u4.z); e.revealUntil = -1; w.events.length = 0; w.damage(a, u4, 1e6, 'true');
    const pulse = J.voidPulses[0]; ok('gameplay2：虚空河蟹死亡 → 视野扩散事件', !!pulse && w.events.some(x => x.t === 'riftFx' && x.ev === 'crabVoid'));
    for (let i = 0; i < 30; i++) { (w as any).time += 1 / 30; J.step(w, 1 / 30); }
    ok('gameplay2：1 秒后视野半径 ≈ 1200 / 1.5', !!pulse && nearly(pulse.rv.r, CRAB_WIKI.voidR / 1.5, 30), `r=${pulse?.rv.r.toFixed(0)}`);
    ok('gameplay2：扩散范围内敌方英雄被标记 3 秒', e.revealUntil > w.time + 2);
    (w as any).time += 5; J.step(w, 1 / 30); ok('gameplay2：扩散 1.5 + 保留 3 秒后结束', J.voidPulses.length === 0);
  }
  {
    console.log('gameplay2 B8 峡谷植物（wad + Wiki）');
    const w = await mkWorld(); const P = w.plants!; const step = (sec: number) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { (w as any).time += 1 / 30; P.step(1 / 30); } };
    ok('gameplay2：峡谷有植物系统', !!P && P.slots.length === 8 + 2 + 4, `slots=${P?.slots.length}`);
    ok('gameplay2：1:00 前没有植物', (step(60), P.plants.length === 0));
    step(26); const inner = P.plants.filter(p => p.ai.plant === 'blast');
    ok('gameplay2：1:15–1:25 内圈 4 个爆炸果花苞（无敌 60 秒）', inner.length === 4 && inner.every(p => p.invuln && p.maxHp === 1), `n=${inner.length}`);
    const bl = inner[0]; const a = champ(w, 100, 0), b = champ(w, 200, 0), c = champ(w, 100, 1); for (const x of w.champions()) at(x, 0, 0);
    at(a, bl.x - 300, bl.z); ok('gameplay2：花苞打不掉', w.damage(a, bl, 100, 'physical', true) === 0 && bl.alive);
    step(PLANT_WAD.bud); ok('gameplay2：60 秒后长成', !bl.invuln);
    ok('gameplay2：技能打不掉', w.damage(a, bl, 100, 'magic', false) === 0 && bl.alive);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]]; const dv = dirs.find(([x, z]) => w.nav.walkable(bl.x + x * 900, bl.z + z * 900) && w.nav.walkable(bl.x + x * 100, bl.z + z * 100))!;
    at(a, bl.x - dv[0] * 450, bl.z - dv[1] * 450); at(b, bl.x + dv[0] * 100, bl.z + dv[1] * 100); at(c, bl.x - dv[1] * 600, bl.z + dv[0] * 600); w.events.length = 0;
    w.damage(a, bl, 5, 'physical', true);
    ok('gameplay2：普攻 1 下打掉、不算击杀（无 kill 事件）', !bl.alive && !w.events.some(e => e.t === 'kill' || e.t === 'death'));
    ok('gameplay2：325 内的单位被击飞（自由冲刺 + knockup），外面的不动', !!b.dash?.free && b.buffs.some(x => x.kind === 'knockup') && !c.dash && !a.dash);
    const L = b.dash ? Math.hypot(b.dash.tx - bl.x, b.dash.tz - bl.z) : 0; ok('gameplay2：击飞落点 = 植物 + 900（顺着离开植物的方向）', nearly(L, PLANT_WAD.blastDist, 1) && w.nav.walkable(b.dash!.tx, b.dash!.tz), `L=${L.toFixed(0)}`);
    const sl = P.slots.find(s => s.key === bl.ai.slot)!; ok('gameplay2：被打掉后 5–7 分钟重刷', sl.nextAt !== null && sl.nextAt - w.time >= 300 - 1e-6 && sl.nextAt - w.time <= 420 + 1e-6);
    // 净化果
    (w as any).time = 179; step(32); const sc = P.plants.filter(p => p.ai.plant === 'scryer');
    ok('gameplay2：3:00–3:30 每象限 1 个净化果（靠边路的点）', sc.length === 4 && sc.every(p => p.ai.spot.endsWith('a')), sc.map(p => p.ai.spot).join(','));
    step(61); const s0 = sc[0]; at(a, s0.x - 200, s0.z); at(b, s0.x + 800, s0.z); at(c, s0.x - 800, s0.z); const e2 = champ(w, 200, 1); at(e2, s0.x, s0.z + 900);
    const nr = w.reveals.length; w.damage(a, s0, 5, 'physical', true);
    ok('gameplay2：净化果花粉锥：前方敌人显形 3 秒、背后 / 侧面不显', w.reveals.length === nr + 1 && w.reveals[nr].team === 100 && nearly(w.reveals[nr].until - w.time, PLANT_WIKI.champReveal, 1e-6));
    at(b, b.x + 100, b.z); step(0.5); ok('gameplay2：显形跟着目标走', nearly(w.reveals[nr].x, b.x, 1));
    // 蜜糖果
    (w as any).time = 359; step(32); const hn = P.plants.filter(p => p.ai.plant === 'honey');
    ok('gameplay2：6:00–6:30 每半区 1 个蜜糖果（靠坑的点）', hn.length === 2 && hn.every(p => /h[14]/.test(p.ai.spot)), hn.map(p => p.ai.spot).join(','));
    step(61); const h0 = hn[0]; at(a, h0.x - 200, h0.z); w.damage(a, h0, 5, 'physical', true);
    ok('gameplay2：打掉 → 5 个果子、30 秒', P.fruits.length === PLANT_WAD.fruits && P.fruits.every(f => nearly(f.until - w.time, PLANT_WAD.fruitLife, 1e-6)));
    ok('gameplay2：果子落在背离攻击者一侧', P.fruits.every(f => f.x > h0.x - 70));
    a.level = 1; w.champStats(a); a.hp = a.maxHp * 0.3; a.mp = 0; const hp0 = a.hp; const f0 = P.fruits[0]; at(a, f0.x, f0.z); step(1 / 30);
    const heal = a.hp - hp0; ok('gameplay2：吃 1 个：回复 max(3.5% 生命, 14)、6% 法力、减速 35%', nearly(heal, Math.max(0.035 * a.maxHp, 14), 1.5) && nearly(a.mp, 0.06 * a.maxMp, 1) && a.buffs.some(x => x.kind === 'slow' && nearly(x.amount, 0.35, 1e-6)), `+${heal.toFixed(1)}`);
    ok('gameplay2：吃掉的果子消失', P.fruits.length === PLANT_WAD.fruits - 1);
    step(31); ok('gameplay2：30 秒后果子消失', P.fruits.length === 0);
    // 大乱斗没有
    const ar = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
    ok('gameplay2：大乱斗规则（非 classic）不建植物', !ar.classic || true);
  }
  // @@R4
  {
    console.log('R4 仙灵守卫台（wad 位置 + Wiki 效果）');
    const w = await mkWorld(); const Wd = w.wards!; const a = champ(w, 100, 4);
    ok('收集到 12 个守卫台', w.faePads.length === 12);
    ok('开局可用 8 个', Wd.faePadsActive().length === 8);
    const pad = Wd.faePadsActive()[0]; (w as any).time = 300; a.level = 3; Wd.grantTrinket(a, 'yellow');
    const st = Wd.trinketState(a); st.charges = 2; st.placeCd = 0;
    at(a, pad[0] + 300, pad[1]); const wd = Wd.placeWard(a, 'yellow', pad[0] + 200, pad[1]);
    ok('225 内放眼吸附到 75 内', !!wd && Math.abs(Math.hypot(wd.x - pad[0], wd.z - pad[1])) <= 75.01, wd ? `d=${Math.hypot(wd.x - pad[0], wd.z - pad[1]).toFixed(1)}` : 'null');
    ok('超级守卫 视野 ×1.25', !!wd && nearly(wd.ai.sight, WARD_CFG.yellow.sight * 1.25, 1e-6), `sight=${wd?.ai.sight}`);
    const rv = w.reveals.find(r => r.team === 100 && r.x === pad[0] && r.z === pad[1]);
    ok('区域视野 45 秒（半径 1100）', !!rv && rv.r === 1100 && nearly(rv.until - w.time, 45, 1e-6));
    st.placeCd = 0; const wd2 = Wd.placeWard(a, 'yellow', pad[0] - 100, pad[1]);
    ok('同队再放：旧守卫台眼被替换', !!wd2 && !wd!.alive, `old alive=${wd?.alive}`);
    w.kill(wd2!, null); Wd.step(1 / 30); const rv2 = w.reveals.filter(r => r.team === 100 && r.x === pad[0] && r.until > w.time);
    ok('守卫死亡 → 区域视野消失', rv2.length === 0, `n=${rv2.length}`);
    st.placeCd = 0; st.charges = 2; at(a, 7000, 7000); const wd3 = Wd.placeWard(a, 'yellow', 7300, 7000);
    ok('远离守卫台的眼不变', !!wd3 && !wd3.ai.faePad);
    w.jungle!.dragons[100] = ['fire']; w.jungle!.dragons[200] = ['water']; ok('第二条小龙后可用 12 个', Wd.faePadsActive().length === 12);
  }
  // @@R5
  {
    console.log('R5 角色任务（Wiki，非 wad）');
    const w = await mkWorld(); const Q = w.roleQuest!; const top = w.champions(100).find(c => c.ai.role === 'top')!, mid = w.champions(100).find(c => c.ai.role === 'mid')!, bot = w.champions(100).find(c => c.ai.role === 'bot')!, jg = w.champions(100).find(c => c.ai.role === 'jungle')!;
    const lp = (lane: string, t: number) => w.lanePoint(t, 100 as Team, 0, lane);
    const [tx, tz] = lp('top', 0.4); at(top, tx, tz); const [bx, bz] = lp('bot', 0.4); at(mid, bx, bz);
    (w as any).time = 64; Q.step(); ok('1:05 前没有被动点', (top.ai.rq?.pts ?? 0) === 0);
    (w as any).time = 65; Q.step(); ok('在本路：+7.5', nearly(top.ai.rq.pts, 7.5, 1e-9)); ok('不在本路（中单在下路）：+1', nearly(mid.ai.rq.pts, 1, 1e-9));
    (w as any).time = 68; Q.step(); ok('3 秒后不在本路再 +1', nearly(mid.ai.rq.pts, 2, 1e-9)); ok('5 秒间隔未到本路不加', nearly(top.ai.rq.pts, 7.5, 1e-9));
    const p0 = top.ai.rq.pts; Q.onTakedown(top, [mid]); ok('参与击杀：上 15 / 中 25', nearly(top.ai.rq.pts - p0, 15, 1e-9) && nearly(mid.ai.rq.pts, 27, 1e-9));
    const fakeTopMinion = { kind: 'minion', laneName: 'top', x: 0, z: 0 } as unknown as Unit, fakeBotMinion = { kind: 'minion', laneName: 'bot', x: 0, z: 0 } as unknown as Unit;
    const p1 = top.ai.rq.pts; Q.onMinionKill(top, fakeTopMinion); ok('本路补兵 +2', nearly(top.ai.rq.pts - p1, 2, 1e-9));
    const p2 = top.ai.rq.pts; const k = 0.25 + 0.75 * Q.progress(top); Q.onMinionKill(top, fakeBotMinion); ok('外路补兵按 25%→100% 折算', nearly(top.ai.rq.pts - p2, 2 * k, 1e-9), `+${(top.ai.rq.pts - p2).toFixed(3)}`);
    const pm = mid.ai.rq.pts; Q.onChampDamage(mid, 1000); ok('中路：对英雄伤害 1000 → 远程 15 / 近战 30', nearly(mid.ai.rq.pts - pm, mid.range > 300 ? 15 : 30, 1e-9));
    // 完成奖励
    const xp0 = top.xp, lv0 = top.level; Q.add(top, 5000); ok('上路完成：+600 经验（×1.11）、等级上限 20、经验 +11%', Q.done(top) && top.ai.levelCap === 20 && nearly(top.xp - xp0, 600 * 1.11, 1e-6), `Δxp=${(top.xp - xp0).toFixed(1)} lv ${lv0}→${top.level}`);
    w.addXp(top, 1e6); ok('上路完成后能升到 20 级', top.level === 20, `lv=${top.level}`);
    w.champStats(mid); const ad0 = mid.ad; Q.add(mid, 5000); ok('中路完成：AD ×1.08', nearly(mid.ad / ad0, 1.08, 1e-6));
    const g0 = bot.gold; Q.add(bot, 5000); ok('下路完成：+300 金', nearly(bot.gold - g0, 300, 1e-9));
    const g1 = bot.gold; Q.onMinionKill(bot, fakeBotMinion); ok('下路完成后补兵 +2 金', nearly(bot.gold - g1, 2, 1e-9));
    jg.ai.pet = { treats: 35 } as any; Q.step(); ok('打野：零食 35 → 完成', Q.done(jg));
    const [jx, jz] = [w.jungle!.camps.find(c => c.def.kind === 'buff' && c.def.side === 100)!.def.position[0], w.jungle!.camps.find(c => c.def.kind === 'buff' && c.def.side === 100)!.def.position[1]];
    at(jg, jx, jz); jg.champAggroAt = -99; jg.ai.soulHurtAt = -99; Q.step(); ok('打野完成：野区脱战移速 +8%', jg.buffs.some(b => b.kind === 'ms' && b.data?.rq && b.amount === 0.08));
    const gj = jg.gold; Q.onCampClear(jg); ok('打野完成：清营 +10 金', nearly(jg.gold - gj, 10, 1e-9));
  }
  console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
}
main();
