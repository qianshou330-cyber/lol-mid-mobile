/** gameplay1 B2 手游版符文自检，逐批追加。用法：npx tsx tools/sim/gp1_runes_wr_check.ts [wr1|wr2|wr3|wr4|all] */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { classicLineup, ROLES } from '../../src/game/roles';
import { WR_KEY, WR_MINOR, lw } from '../../src/game/sim/runes';
import { validRunePage, RUNE_INFO, type RunePage } from '../../src/game/sim/runeCatalog';
import WRJ from '../../config/runes_wr.json';
import { presetForChamp, presetPage, presetValid, presetRuneIds, classOfChamp, classOfPage, RUNE_CLASSES } from '../../src/game/sim/runePresets';
import * as RL from '../../src/app/runeLoadout';
import { netRuneSetup } from '../../src/net/lockstep';
import { runesFor, CLIENT_CAPS } from '../../src/net/netCaps';
import { lcg } from '../../src/game/sim/rng';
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
const PRE = (WRJ as any).presets as Record<string, RunePage>, CLS = (WRJ as any).classes as Record<string, string>;
const PG: Record<string, RunePage> = Object.fromEntries(Object.keys(CLS).map(c => [c, presetForChamp(c)!])); // 英雄 → 定位预设页
/** pages：按英雄 id 指定自造页（经 Runes.configure 按座位传入，同开局配置路径） */
async function mkWorld(BLUE = 'Garen,LeeSin,Ahri,Jinx,Braum', RED = 'Darius,XinZhao,Lux,Caitlyn,Soraka', pages: Record<string, RunePage> = {}) {
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map11.json`, 'utf8'));
  rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  const w = new World(nav, rules, m.placements, (maps as any).maps.map11.lanes.mid, 1);
  w.shop = await loadShop(ver, 'map11');
  const LU = classicLineup(pool, BLUE.split(','), RED.split(','), lcg(1));
  for (let i = 0; i < 5; i++) for (const [t, d] of [[100, LU.blue[i]], [200, LU.red[i]]] as [Team, ChampDef][]) { const a = w.addChampion(d, t, i); a.ai.role = ROLES[i]; }
  const sp: Record<number, RunePage> = {}; for (const u of w.champions()) if (pages[u.def!.id]) sp[(u.team === 100 ? 0 : 5) + u.slot] = pages[u.def!.id];
  w.runes!.configure({ pages: sp }); for (const u of w.champions()) w.champStats(u, false);
  return w;
}
const at = (u: Unit, x: number, z: number) => { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; };
const byId = (w: World, id: string) => w.champions().find(u => u.def?.id === id)!;
function dummy(w: World, d: Unit, near: Unit, dx = 150) { at(d, near.x + dx, near.z); d.maxHp = d.hp = 20000; d.armor = 0; d.mr = 0; d.buffs = []; d.ai.think = false; d.hpRegen = 0; }
/** 推进时间：跑 w.later 定时器 + runes.step(dt)，不跑 AI / 移动 */
function run(w: World, sec: number) { const W: any = w; const n = Math.max(1, Math.round(sec * 30)); for (let i = 0; i < n; i++) { w.time += 1 / 30; const due = W.timers.filter((t: any) => t.at <= w.time); W.timers = W.timers.filter((t: any) => t.at > w.time); for (const t of due) t.fn(); w.runes!.step(1 / 30); } }
const pg = (keystone: string, primary: any, minors: string[], secondary: any, secMinor: string): RunePage => ({ keystone, primary, minors: minors as any, secondary, secMinor });
/** 只验基石用的「空」页 */
const bare = (k: string) => pg(k, 'Precision', ['Triumph', 'LastStand', 'LegendHaste'], 'Sorcery', 'Botanist'); // WR3 起凶狠 / 灵光披风有效果 → 换成凯旋（只在击杀时）+ 植物学家（未实现）
const which = process.argv[2] ?? 'all';

/** 夹具：WR1–WR3 的逐英雄默认页（wildriftalpha）。系符文的单元测试要这些页，默认页现在是按定位的预设 */
const mk = (k: string, pr: string, m: string[], se: string, sm: string): RunePage => ({ keystone: k, primary: pr, minors: m, secondary: se, secMinor: sm } as any);
const OLD_PAGES: Record<string, RunePage> = {
  Ashe: mk('LethalTempo', 'Precision', ['Brutal', 'CutDown', 'LegendBloodline'], 'Resolve', 'BonePlating'), Jinx: mk('LethalTempo', 'Precision', ['Brutal', 'CutDown', 'LegendAlacrity'], 'Resolve', 'BonePlating'),
  MasterYi: mk('LethalTempo', 'Precision', ['Triumph', 'CoupDeGrace', 'LegendAlacrity'], 'Sorcery', 'NimbusCloak'), XinZhao: mk('PhaseRush', 'Precision', ['Triumph', 'CutDown', 'LegendHaste'], 'Sorcery', 'AbsoluteFocus'),
  Annie: mk('Electrocute', 'Sorcery', ['Hexflash', 'AbsoluteFocus', 'NimbusCloak'], 'Resolve', 'BonePlating'), Lux: mk('ArcaneComet', 'Sorcery', ['ManaflowBand', 'Transcendence', 'Scorch'], 'Domination', 'ZombieWard'),
  Darius: mk('Conqueror', 'Resolve', ['Demolish', 'SecondWind', 'Unshakeable'], 'Sorcery', 'NimbusCloak'), Ezreal: mk('FleetFootwork', 'Precision', ['Brutal', 'CutDown', 'LegendBloodline'], 'Sorcery', 'AbsoluteFocus'),
  Malphite: mk('ArcaneComet', 'Resolve', ['CourageOfTheColossus', 'SecondWind', 'Overgrowth'], 'Sorcery', 'Transcendence'), Garen: mk('Grasp', 'Resolve', ['Demolish', 'SecondWind', 'Overgrowth'], 'Sorcery', 'NimbusCloak'),
};
async function wr1() {
  console.log('== WR1 框架 + 两版共有符文（手游数值）');
  ok('6 个定位预设都合法，且 6 页互不相同', RUNE_CLASSES.length === 6 && RUNE_CLASSES.every(presetValid) && new Set(RUNE_CLASSES.map(c => JSON.stringify(presetPage(c)))).size === 6);
  ok('预设里没有未实现的符文（僵尸守卫 / 植物学家 / 海克斯闪现 / 伊克斯塔利种子罐）', RUNE_CLASSES.every(c => presetRuneIds(c).every(id => RUNE_INFO[id].impl)) && !RUNE_CLASSES.some(c => presetRuneIds(c).some(id => ['ZombieWard', 'Botanist', 'Hexflash', 'IxtaliSeedjar'].includes(id))));
  ok('25 个英雄都有定位和预设页', Object.keys(CLS).length === 25 && Object.values(PG).every(p => p && validRunePage(p)) && champs.champions.every(c => !!CLS[c.id]));
  ok('定位表 = Data Dragon tags[0]（逐个核对）', pool.every(c => classOfChamp(c.id) === (c.dd as any).tags[0]));
  ok('不在表里的英雄按 tags[0] 回退；都没有 = null', classOfChamp('NoSuch', ['Mage', 'Support']) === 'Mage' && classOfChamp('NoSuch', 'Tank,Fighter') === 'Tank' && classOfChamp('NoSuch') === null && presetForChamp('NoSuch') === null);
  ok('classOfPage：预设页 → 定位；改一格就不是预设', classOfPage(presetPage('Mage')) === 'Mage' && classOfPage({ ...presetPage('Mage'), secMinor: 'Brutal' }) === null);
  const w0 = await mkWorld('Annie,Ashe,Ezreal,Darius,Malphite', 'Annie,Ashe,Ezreal,Darius,Malphite', { Darius: bare('Conqueror') }); const d0 = byId(w0, 'Darius');
  { const R = w0.runes; w0.runes = null; w0.champStats(d0, false); const a = { ad: d0.ad, as: d0.as, hp: d0.maxHp, ah: d0.abilityHaste }; w0.runes = R; w0.champStats(d0, false);
    ok('没有碎片：德莱厄斯 1 级开局属性与关符文相同', nearly(a.ad, d0.ad) && nearly(a.as, d0.as) && nearly(a.hp, d0.maxHp) && nearly(a.ah, d0.abilityHaste), `${a.ad}/${d0.ad}`); }
  const P: Record<string, RunePage> = { Ahri: bare('Electrocute'), Jinx: bare('LethalTempo'), Garen: bare('Grasp'), Lux: bare('ArcaneComet'), XinZhao: bare('PhaseRush'), Darius: bare('Conqueror'), Caitlyn: bare('FleetFootwork'), Soraka: bare('Aery'), LeeSin: bare('DarkHarvest'), Braum: bare('Electrocute') /* 默认页带复苏之风，会把彗星伤害回掉 */ };
  const w = await mkWorld(undefined, undefined, P); w.time = 100; const K = WR_KEY;
  const ah = byId(w, 'Ahri'), da = byId(w, 'Darius'); at(ah, 7000, 7000); dummy(w, da, ah);
  w.damage(ah, da, 10, 'magic', true); w.damage(ah, da, 10, 'magic', false, { slot: 'Q' }); w.damage(ah, da, 10, 'magic', false, { slot: 'Q' });
  let h = da.hp; w.damage(ah, da, 10, 'magic', false, { slot: 'W' }); ok('电刑 第 3 次不同施法 → 60（1 级）+5% AP 适应', nearly(h - da.hp - 10, 60 + ah.ap * 0.05, 0.01), (h - da.hp - 10).toFixed(2));
  h = da.hp; for (const s of ['Q', 'W', 'E']) w.damage(ah, da, 10, 'magic', false, { slot: s }); ok('电刑 冷却 20 秒（1 级）', nearly(h - da.hp, 30, 0.01));
  ah.level = 15; ok('电刑 15 级 210、冷却 13（lw）', nearly(lw(ah, K.elec.min, K.elec.max), 210) && nearly(lw(ah, K.elec.cdMax, K.elec.cdMin), 13)); ah.level = 18; ok('18 级按 15 级封顶', nearly(lw(ah, 60, 210), 210)); ah.level = 1;
  const jx = byId(w, 'Jinx'), lx = byId(w, 'Lux'); at(jx, 7400, 6600); dummy(w, lx, jx);
  const as0 = jx.as; for (let i = 0; i < 6; i++) w.damage(jx, lx, 10, 'physical', true);
  ok('致命节奏 6 层 远程每层 6.4% 攻速', nearly(jx.as - as0, jx.asRatio * 0.064 * 6, 1e-6), `${(jx.as - as0).toFixed(4)}`);
  h = lx.hp; w.damage(jx, lx, 10, 'physical', true); const bas = (jx.attackSpeed - jx.baseAs) / jx.asRatio * 100;
  ok('致命节奏 满层弹道 6（远程 1 级）× (1 + 额外攻速% × 0.67%)', nearly(h - lx.hp - 10, 6 * (1 + bas * 0.0067), 0.01), `${(h - lx.hp - 10).toFixed(3)}（额外攻速 ${bas.toFixed(1)}%）`);
  run(w, 6.1); const n1 = (w.runes as any).st.get(jx).lt.n; run(w, 0.55); ok('致命节奏 6 秒后每 0.5 秒掉 1 层', n1 === 5 && (w.runes as any).st.get(jx).lt.n === 4, `${n1} → ${(w.runes as any).st.get(jx).lt.n}`);
  const dr = byId(w, 'Darius'), ca = byId(w, 'Jinx'); at(dr, 6600, 7400); dummy(w, ca, dr); const ad0 = dr.ad;
  w.damage(dr, ca, 10, 'physical', true); w.damage(dr, ca, 10, 'physical', false, { slot: 'Q' }); w.damage(dr, ca, 10, 'physical', false, { slot: 'Q' });
  ok('征服者 同一技能多段只算一层（3 下 → 2 层）', (w.runes as any).st.get(dr).conq.n === 2);
  for (let i = 0; i < 5; i++) { run(w, 0.3); w.damage(dr, ca, 10, 'physical', true); } ok('征服者 6 层 × 3 AD（1 级）', nearly(dr.ad - ad0, 18, 1e-6), `${(dr.ad - ad0).toFixed(2)}`);
  dr.hp = dr.maxHp * 0.5; h = dr.hp; const hc = ca.hp; w.damage(dr, ca, 100, 'physical', true); ok('征服者 满层 9% 全能吸血（近战，按实际伤害）', nearly(dr.hp - h, 0.09 * (hc - ca.hp), 0.01), (dr.hp - h).toFixed(2) + ' / ' + (hc - ca.hp).toFixed(1));
  const ga = byId(w, 'Garen'), xz = byId(w, 'XinZhao'); at(ga, 7600, 7600); dummy(w, xz, ga);
  w.damage(xz, ga, 1, 'physical', false); run(w, 2.05); w.damage(xz, ga, 1, 'physical', false); run(w, 1.05); ok('不灭之握 战斗 3 秒 → 3 层', (w.runes as any).st.get(ga).grasp.n === 3);
  const mh = ga.maxHp; h = xz.hp; w.damage(ga, xz, 10, 'physical', true); ok('不灭之握 3% 最大生命 魔法 + 永久 8 生命', nearly(h - xz.hp - 10, mh * 0.03, 0.01) && nearly(ga.maxHp - mh, 8, 1e-6), `${(h - xz.hp - 10).toFixed(2)} / ${(ga.maxHp - mh)}`);
  const lux = byId(w, 'Lux'), so = byId(w, 'Braum'); at(lux, 6400, 6400); dummy(w, so, lux, 300); so.maxHp = so.hp = 20000;
  h = so.hp; w.damage(lux, so, 10, 'magic', false, { slot: 'Q' }); run(w, 0.85); ok('奥术彗星 15 +5% AP（1 级）', nearly(h - so.hp - 10, 15 + lux.ap * 0.05, 0.01), (h - so.hp - 10).toFixed(2));
  run(w, 16.1); h = so.hp; w.damage(lux, so, 10, 'magic', false, { slot: 'E' }); run(w, 0.85); ok('奥术彗星 冷却 16 秒，命中英雄后 +2', nearly(h - so.hp - 10, 17 + lux.ap * 0.05, 0.01), (h - so.hp - 10).toFixed(2));
  const xin = byId(w, 'XinZhao'), lee = byId(w, 'LeeSin'); at(xin, 7200, 7800); dummy(w, lee, xin); xin.spells[0].cd = 10;
  w.damage(xin, lee, 1, 'physical', true); w.damage(xin, lee, 1, 'physical', false, { slot: 'W' }); w.damage(xin, lee, 1, 'physical', false, { slot: 'E' });
  const ms = xin.buffs.find(b => (b as any).data?.rune === 'PhaseRush'); ok('相位猛冲 近战 40% 移速 + 10 基础技能急速 + Q 剩余冷却 −20%', !!ms && nearly(ms.amount, 0.4) && nearly(xin.basicHaste, 10, 1e-6) && nearly(xin.spells[0].cd, 8, 1e-6), `${ms?.amount} / ${xin.basicHaste} / ${xin.spells[0].cd}`);
  run(w, 3.1); ok('相位猛冲 3 秒后撤掉技能急速', nearly(xin.basicHaste, 0, 1e-6));
  const li = byId(w, 'LeeSin'), cai = byId(w, 'Caitlyn'); at(li, 7800, 7200); dummy(w, cai, li); cai.hp = cai.maxHp * 0.4;
  h = cai.hp; w.damage(li, cai, 10, 'physical', true); ok('黑暗收割 50% 以下 35 +0 魂（适应）', nearly(h - cai.hp - 10, 35 + (li.ad - li.baseAd) * 0.1, 0.01), (h - cai.hp - 10).toFixed(2));
  ok('黑暗收割 +1 魂、冷却 20', (w.runes as any).st.get(li).souls === 1 && nearly((w.runes as any).st.get(li).cd - w.time, 20, 1e-6));
  w.kill(cai, li); ok('黑暗收割 参与击杀冷却变 1 秒', (w.runes as any).st.get(li).cd <= w.time + 1 + 1e-9);
  const sr = byId(w, 'Soraka'), br = byId(w, 'Braum'), ga2 = byId(w, 'Garen'); at(sr, 6800, 6000); dummy(w, ga2, sr, 300); at(br, 6900, 6000);
  h = ga2.hp; w.damage(sr, ga2, 10, 'magic', false, { slot: 'Q' }); run(w, 0.5); ok('艾黎 伤害 15 +5% AP（1 级）', nearly(h - ga2.hp - 10, 15 + sr.ap * 0.05, 0.01), (h - ga2.hp - 10).toFixed(2));
  void br;
  const ct = byId(w, 'Caitlyn'), dk = byId(w, 'Ahri'); ct.alive = true; ct.hp = ct.maxHp; /* 黑暗收割那段把凯特琳 w.kill 了，复原 */ at(ct, 6000, 6800); dummy(w, dk, ct); ct.hp = ct.maxHp * 0.5; (w.runes as any).S(ct).ff = { c: 100, lx: ct.x, lz: ct.z };
  h = ct.hp; w.damage(ct, dk, 10, 'physical', true); ok('迅捷步法 满能量普攻回 15 +15% 额外AD（1 级）+ 20% 移速', nearly(ct.hp - h, 15 + (ct.ad - ct.baseAd) * 0.15, 0.01) && !!ct.buffs.find(b => (b as any).data?.rune === 'FleetFootwork'), (ct.hp - h).toFixed(2));
  // 系符文（用 WR1–WR3 时的逐英雄页当夹具，固定下来；默认页已改成按定位的预设，见 WR5 节）
  const v = await mkWorld('Ashe,Darius,Malphite,Lux,XinZhao', 'Jinx,Ezreal,Annie,MasterYi,Garen', OLD_PAGES); v.time = 100; const R: any = v.runes; const M = WR_MINOR;
  const as_ = byId(v, 'Ashe'), ya = byId(v, 'MasterYi'), ez = byId(v, 'Ezreal'), an = byId(v, 'Annie'), dv = byId(v, 'Darius'), mp = byId(v, 'Malphite'), lv_ = byId(v, 'Lux'), xv = byId(v, 'XinZhao'), jv = byId(v, 'Jinx');
  at(as_, 7000, 7000); dummy(v, ya, as_); ya.hp = ya.maxHp;
  ok('砍倒 60% 以上 +6.5%', nearly(R.beforeDamage(as_, ya, 100, 'physical', true), 106.5)); ya.hp = ya.maxHp * 0.3; ok('致命一击 40% 以下 +8%（易：凯旋 / 致命一击）', nearly(R.beforeDamage(ya, as_, 100, 'physical', true), 100) && nearly(R.beforeDamage(byId(v, 'MasterYi'), (as_.hp = as_.maxHp * 0.3, as_), 100, 'physical', true), 108)); as_.hp = as_.maxHp; ya.hp = ya.maxHp;
  ok('真实伤害不吃增伤', nearly(R.beforeDamage(as_, ya, 100, 'true', false), 100));
  const vb = R.omnivamp(as_); ok('传说：血统 0 层 1% 全能吸血', nearly(vb, 0.01)); R.legend(as_, 30); ok('传说：血统 30 分 → 1 层 2%', nearly(R.omnivamp(as_), 0.02));
  const asp = jv.as; R.legend(jv, 15); ok('传说：欢欣 15 分一层 +1% 攻速（基础 3%）', nearly(jv.as - asp, jv.asRatio * 0.01, 1e-6));
  const ahx = xv.abilityHaste; R.legend(xv, 30); ok('传说：急速 每层 1.5 技能急速', nearly(xv.abilityHaste - ahx, 3, 1e-6));
  v.champStats(ya, false); ya.hp = ya.maxHp * 0.5; R.legend(ya, 200); ya.hp = ya.maxHp * 0.5; const m0 = ya.hp; R.onKill(ya, xv, []); ok('凯旋 回 10% 已损生命 + 35 移速', nearly(ya.hp - m0, ya.maxHp * 0.5 * 0.1, 0.01) && !!ya.buffs.find(b => (b as any).data?.rune === 'Triumph'));
  run(v, 0.1); const ap0 = an.ap; an.hp = an.maxHp * 0.6; run(v, 0.1); ok('绝对专注（官 7.3g）70% 以上 3.3 AP（1 级），掉到 60% 撤掉', nearly(ap0 - an.ap, 3.3, 1e-6), (ap0 - an.ap).toFixed(2)); an.hp = an.maxHp; run(v, 0.1);
  const ahl = lv_.abilityHaste; ok('超然 1 级 +5 技能急速', ahl >= 5 - 1e-9); lv_.level = 5; v.champStats(lv_); ok('超然 5 级再 +5', nearly(lv_.abilityHaste - ahl, 5, 1e-6)); lv_.level = 1; v.champStats(lv_);
  at(lv_, 6600, 7000); dummy(v, jv, lv_); const mm = lv_.maxMp, mc = lv_.mp; w.time; v.damage(lv_, jv, 10, 'magic', false, { slot: 'Q' }); ok('法力流系带 技能命中英雄 +30 最大法力（当前不变）', nearly(lv_.maxMp - mm, 30) && nearly(lv_.mp, mc));
  (R as any).S(jv).bone = undefined; /* 金克丝默认页带骸骨镀层，先清掉 */ run(v, 0.85); (R as any).S(jv).bone = undefined; const hj = jv.hp; run(v, 0.2); ok('灼烧 1 秒后 21 魔法（1 级）', nearly(hj - jv.hp, 21, 0.01), (hj - jv.hp).toFixed(2));
  at(dv, 7400, 7000); dummy(v, jv, dv); dv.maxHp = dv.hp = 20000; dv.hpRegen = 0; const l = () => { const h0 = dv.hp; v.damage(ez, dv, 100, 'physical', false); return h0 - dv.hp; };
  const d1 = l(), d2 = l(), d3 = l(), d4 = l(), d5 = l(); ok('（德莱厄斯无骸骨镀层）5 次全额', nearly(d1, d5) && nearly(d2, d1), [d1, d2].map(x => x.toFixed(1)).join('/')); void d3; void d4;
  at(as_, 7000, 7400); as_.maxHp = as_.hp = 20000; as_.hpRegen = 0; const la = () => { const h0 = as_.hp; v.damage(ez, as_, 100, 'physical', false); return h0 - as_.hp; };
  const e1 = la(), e2 = la(), e3 = la(), e4 = la(), e5 = la(); ok('骸骨镀层（艾希）后 3 次各 −30（1 级），第 5 次全额', nearly(e1 - e2, 30, 0.01) && nearly(e1 - e4, 30, 0.01) && nearly(e5, e1, 0.01), [e1, e2, e3, e4, e5].map(x => x.toFixed(1)).join('/'));
  run(v, 0.05); v.champStats(dv); dv.hp = dv.maxHp * 0.5; /* WR3 不动如山会按附近敌人数重算属性，不能手改 maxHp */ v.damage(ez, dv, 1, 'physical', false); const miss = dv.maxHp - dv.hp; const hw = dv.hp; run(v, 5.05); const gain = dv.hp - hw; const exp = 12 + 0.04 * miss + 5;
  ok('复苏之风 受英雄伤害后 5 秒回 12 +4% 已损，另每 5 秒 +5', nearly(gain, exp, 0.6), `${gain.toFixed(2)} 预期 ≈${exp.toFixed(2)}`);
  const hpm = mp.maxHp; for (let i = 0; i < 2; i++) R.onKill(null, { kind: 'minion', team: 200, x: mp.x + 100, z: mp.z, alive: false } as any, []); ok('过度生长 附近死 2 个敌方小兵 +3 生命', nearly(mp.maxHp - hpm, 3, 1e-6));
  v.time = 359; run(v, 0.05); const apx = an.ap; v.time = 361; run(v, 0.05); // 安妮没有风暴聚集 → 不变
  ok('（安妮无风暴聚集）6:00 前后 AP 不变', nearly(an.ap, apx));
}
async function wr2() {
  console.log('== WR2 手游新基石：强化 / 先攻 / 守护者 / 冰霜霸主');
  const NEW = ['Empowerment', 'Guardian', 'FirstStrike', 'IceOverlord'];
  const P: Record<string, RunePage> = { Jinx: bare('Empowerment'), Braum: bare('Guardian'), Ahri: bare('FirstStrike'), Darius: bare('IceOverlord'), Lux: bare('Electrocute') };
  const w = await mkWorld(undefined, undefined, P); w.time = 100; const K = WR_KEY;
  const jx = byId(w, 'Jinx'), da = byId(w, 'Darius'), xz = byId(w, 'XinZhao');
  at(jx, 7000, 7000); dummy(w, da, jx); at(xz, 7000, 7300); xz.maxHp = xz.hp = 20000; xz.armor = 0; xz.ai.think = false;
  const hit = (a: Unit, t: Unit, n = 10) => { run(w, 0.5); const h = t.hp; w.damage(a, t, n, 'physical', true); return h - t.hp; };
  const e1 = hit(jx, da), e2 = hit(jx, da), e3 = hit(jx, da), e4 = hit(jx, da);
  ok('强化 第 3 下 +40 适应（1 级，物理）', nearly(e1, 10) && nearly(e2, 10) && nearly(e3, 50, 0.01), `${e1}/${e2}/${e3.toFixed(2)}`);
  ok('强化 之后对英雄 +8%', nearly(e4, 10.8, 0.01), e4.toFixed(2));
  run(w, 3 + K.emp.after + 0.2); const e5 = hit(jx, da); ok('强化 脱战 5 秒后增伤结束', nearly(e5, 10, 0.01), e5.toFixed(2));
  const f1 = hit(jx, da), f2 = hit(jx, xz), f3 = hit(jx, da), f4 = hit(jx, da); ok('强化 换目标清层（2+1+2 下不触发）', [f1, f2, f3, f4].every(v => v < 11), [f1, f2, f3, f4].map(v => v.toFixed(1)).join('/'));

  const w2 = await mkWorld(undefined, undefined, P); w2.time = 100;
  const ah = byId(w2, 'Ahri'), lx = byId(w2, 'Lux'); at(ah, 7000, 7000); dummy(w2, lx, ah); ah.ai.think = false;
  let g0 = ah.gold, h0 = lx.hp; w2.damage(ah, lx, 100, 'magic', false, { slot: 'Q' });
  ok('先攻 先手 +10 金，伤害追加 7% 真实', nearly(ah.gold - g0, 10) && nearly(h0 - lx.hp, 107, 0.01), `${ah.gold - g0} / ${(h0 - lx.hp).toFixed(2)}`);
  run(w2, 3.05); ok('先攻 3 秒后返还额外伤害 45%（远程）金', nearly(ah.gold - g0, 10 + 7 * K.fs.backRanged, 0.01), (ah.gold - g0).toFixed(2));
  run(w2, 5); g0 = ah.gold; w2.damage(ah, lx, 100, 'magic', false, { slot: 'W' }); ok('先攻 冷却 20 秒（1 级）内不再触发', nearly(ah.gold - g0, 0));
  run(w2, 20); run(w2, 1); g0 = ah.gold; w2.damage(lx, ah, 1, 'magic', false, { slot: 'Q' }); w2.damage(ah, lx, 100, 'magic', false, { slot: 'Q' });
  ok('先攻 被敌方英雄先手 → 不触发（冷却 10 秒）', nearly(ah.gold - g0, 0), `${ah.gold - g0}`);

  const w3 = await mkWorld(undefined, undefined, P); w3.time = 100;
  const br = byId(w3, 'Braum'), j3 = byId(w3, 'Jinx'), d3 = byId(w3, 'Darius'); at(br, 7000, 7000); dummy(w3, j3, br, 200); br.ai.think = false; at(d3, 7300, 7300); run(w3, 0.05);
  let hj = j3.hp; w3.damage(d3, j3, 80, 'true', false); const shB = br.buffs.find(b => (b as any).data?.rune === 'Guardian')?.amount ?? 0;
  ok('守护者 友军 2.5 秒内受 70 伤害（1 级）→ 双方护盾 40（这一下就吃护盾）', nearly(hj - j3.hp, 40, 0.01) && nearly(shB, 40, 0.01), `${(hj - j3.hp).toFixed(1)} / ${shB.toFixed(1)}`);
  run(w3, 3); hj = j3.hp; w3.damage(d3, j3, 80, 'true', false); ok('守护者 冷却 55 秒（1 级）', nearly(hj - j3.hp, 80));
  run(w3, 56); j3.hp = 30; w3.damage(d3, j3, 50, 'true', false); ok('守护者 致命伤也触发（30 血吃 50 → 剩 20）', j3.alive && nearly(j3.hp, 20, 0.01), j3.hp.toFixed(1));
  run(w3, 56); j3.hp = j3.maxHp; at(j3, 8200, 7000); hj = j3.hp; w3.damage(d3, j3, 80, 'true', false); ok('守护者 350 码外的友军不受守护', nearly(hj - j3.hp, 80));
  run(w3, 3); w3.addBuff(j3, { kind: 'ms', amount: 0.1, until: w3.time + 1, src: br } as any); hj = j3.hp; w3.damage(d3, j3, 80, 'true', false);
  ok('守护者 布隆给过增益的友军 3 秒内不论距离也受守护（单体技能简化，推测）', nearly(hj - j3.hp, 40, 0.01), (hj - j3.hp).toFixed(1));

  const w4 = await mkWorld(undefined, undefined, P); w4.time = 100;
  const d4 = byId(w4, 'Darius'), a4 = byId(w4, 'Ahri'); at(d4, 7000, 7000); dummy(w4, a4, d4); const ar0 = d4.armor, mr0 = d4.mr;
  w4.addBuff(a4, { kind: 'stun', amount: 0, until: w4.time + 1, src: d4 } as any); run(w4, 0.1);
  const sl = a4.buffs.find(b => b.kind === 'slow' && (b as any).data?.rune === 'IceOverlord');
  ok('冰霜霸主 定身 → 自身 +35 护甲 / 魔抗（1 级无额外双抗）', nearly(d4.armor - ar0, 35, 1e-6) && nearly(d4.mr - mr0, 35, 1e-6), `${(d4.armor - ar0).toFixed(1)}/${(d4.mr - mr0).toFixed(1)}`);
  ok('冰霜霸主 冰区减速 15%（无额外生命）', !!sl && nearly(sl.amount, 0.15, 1e-6));
  run(w4, 2.3); const hA = a4.hp; run(w4, 0.2); ok('冰霜霸主 2.5 秒后爆炸 15 魔法（1 级）、双抗还原', nearly(hA - a4.hp, 15, 0.01) && nearly(d4.armor, ar0, 1e-6), (hA - a4.hp).toFixed(2));
  w4.addBuff(a4, { kind: 'root', amount: 0, until: w4.time + 1, src: d4 } as any); run(w4, 0.1); ok('冰霜霸主 冷却 20 秒', nearly(d4.armor, ar0, 1e-6));
  w4.addBuff(a4, { kind: 'slow', amount: 0.3, until: w4.time + 1, src: d4 } as any); ok('冰霜霸主 减速不算定身', nearly(d4.armor, ar0, 1e-6));
}

const ok2nz = (v: number) => ok('爆破 测试塔普攻伤害非 0', v > 0, v.toFixed(2));
async function wr3() {
  console.log('== WR3 手游新系符文 19 个');
  const G = 'Guardian';
  const P: Record<string, RunePage> = {
    Jinx: pg(G, 'Domination', ['CheapShot', 'ChainAssault', 'EyeballCollection'], 'Precision', 'Brutal'),
    Lux: pg(G, 'Domination', ['SuddenImpact', 'Tyrant', 'RelentlessHunter'], 'Sorcery', 'Celerity'),
    Caitlyn: pg(G, 'Domination', ['EmpoweredAttack', 'Hubris', 'EyeballCollection'], 'Resolve', 'SecondWind'),
    Garen: pg(G, 'Resolve', ['Demolish', 'NullifyingOrb', 'Perseverance'], 'Sorcery', 'AxiomArcanist'),
    Braum: pg(G, 'Resolve', ['CourageOfTheColossus', 'BonePlating', 'Unshakeable'], 'Domination', 'ZombieWard'),
    Soraka: pg(G, 'Resolve', ['FontOfLife', 'SecondWind', 'Overgrowth'], 'Precision', 'Triumph'), // 不带复苏：复苏会经 modifyHeal 放大治疗
    Darius: bare('Electrocute'), Ahri: bare('Electrocute'), XinZhao: bare('Electrocute'), // 旁观者用空页：默认页的不动如山 / 骸骨镀层会干扰读数
    LeeSin: pg(G, 'Precision', ['BattleZeal', 'LastStand', 'LegendHaste'], 'Sorcery', 'NimbusCloak'),
  };
  ok('测试页全部合法', Object.values(P).every(validRunePage));
  const w = await mkWorld(undefined, undefined, P); w.time = 100; const M = WR_MINOR; const R: any = w.runes;
  ok('测试页经 configure 按座位生效', Object.entries(P).every(([id, p]) => w.runes!.page(byId(w, id))?.minors.join() === p.minors.join()));
  const jx = byId(w, 'Jinx'), da = byId(w, 'Darius'), xz = byId(w, 'XinZhao');
  at(jx, 7000, 7000); dummy(w, da, jx);
  const D = (a: Unit, t: Unit, n: number, atk: boolean, slot?: string) => { const h = t.hp; w.damage(a, t, n, 'physical', atk, slot ? { slot } : undefined); return h - t.hp; };
  run(w, 0.3); ok('凶狠 普攻对英雄 +5 +8% 额外AD（1 级 0 额外AD）', nearly(D(jx, da, 10, true), 15, 0.01));
  run(w, 0.3); w.addBuff(da, { kind: 'slow', amount: 0.2, until: w.time + 1, src: xz } as any); const cs1 = D(jx, da, 10, true); run(w, 0.3); const cs2 = D(jx, da, 10, true);
  ok('恶意中伤 对减速中的英雄 +10 真实（1 级），冷却 5 秒', nearly(cs1, 25, 0.01) && nearly(cs2, 15, 0.01), `${cs1.toFixed(1)}/${cs2.toFixed(1)}`);
  run(w, 1.2); da.buffs = [];
  const c1 = D(jx, da, 10, false, 'Q'); run(w, 0.3); const c2 = D(jx, da, 10, false, 'W'); run(w, 0.3); const c3 = D(jx, da, 10, false, 'E'); run(w, 0.3); const c4 = D(jx, da, 10, false, 'Q');
  ok('连锁攻击 技能命中标记，之后两次各 +12（1 级），第 4 下没有', nearly(c1, 10) && nearly(c2, 22, 0.01) && nearly(c3, 22, 0.01) && nearly(c4, 10), [c1, c2, c3, c4].map(v => v.toFixed(1)).join('/'));
  const ad0 = jx.ad; R.onKill(jx, xz, []); ok('眼球收集 参与击杀英雄 +4 适应 = +2 AD', nearly(jx.ad - ad0, 2, 1e-6), (jx.ad - ad0).toFixed(2));

  const lx = byId(w, 'Lux'), gr = byId(w, 'Garen'); at(lx, 6000, 6000); dummy(w, gr, lx); run(w, 0.1);
  ok('无情猎手 脱战 +10 移速', nearly(lx.runeFlatMs, 10, 1e-6));
  ok('迅捷 +2% 移速、移速加成效果 ×1.07', nearly(lx.runeMsAmp, 0.07, 1e-9));
  { const ms0 = lx.moveSpeed; w.addBuff(lx, { kind: 'ms', amount: 0.2, until: w.time + 1, src: lx, data: { rune: 'x' } } as any); const ms1 = lx.moveSpeed;
    ok('迅捷 20% 移速加成按 21.4% 生效', nearly(ms1 - ms0, lx.ms * 0.2 * 1.07, 1e-6), `${(ms1 - ms0).toFixed(2)}`); lx.buffs = []; }
  gr.hp = gr.maxHp * 0.4; const t1 = (() => { const h = gr.hp; w.damage(lx, gr, 10, 'magic', false, { slot: 'Q' }); return h - gr.hp; })();
  ok('暴君 对 50% 以下英雄 +30（1 级，魔法）', nearly(t1, 40, 0.01), t1.toFixed(2));
  run(w, 0.1); ok('无情猎手 进战后移速撤掉', nearly(lx.runeFlatMs, 0, 1e-9));
  gr.hp = gr.maxHp; lx.dash = { tx: lx.x + 100, tz: lx.z, speed: 1000 }; run(w, 0.05); lx.dash = null; run(w, 0.3);
  const s1 = (() => { const h = gr.hp; w.damage(lx, gr, 10, 'magic', false, { slot: 'W' }); return h - gr.hp; })();
  ok('突然冲击 冲刺后 4 秒内伤害英雄 +10 真实（1 级）', nearly(s1, 20, 0.01), s1.toFixed(2));
  R.onKill(lx, xz, []); run(w, 3.2); ok('无情猎手 参与击杀 1 层 → 脱战 12', nearly(lx.runeFlatMs, 12, 1e-6), String(lx.runeFlatMs));

  const ct = byId(w, 'Caitlyn'), ah = byId(w, 'Ahri'); at(ct, 8000, 6000); dummy(w, ah, ct); run(w, 0.1);
  const ea1 = (() => { const h = ah.hp; w.damage(ct, ah, 10, 'physical', true); return h - ah.hp; })(); run(w, 0.5); const ea2 = (() => { const h = ah.hp; w.damage(ct, ah, 10, 'physical', true); return h - ah.hp; })();
  ok('强化攻击 下次普攻 +35×0.8 = 28（远程），冷却 8 秒', nearly(ea1, 38, 0.01) && nearly(ea2, 10, 0.01), `${ea1.toFixed(1)}/${ea2.toFixed(1)}`);
  const cad = ct.ad; R.onKill(ct, ah, []); ok('狂妄 伤害后 3 秒内击杀 → 1 层，30 秒 +6 AD（另含眼球 +2）', nearly(ct.ad - cad, 8, 1e-6), (ct.ad - cad).toFixed(2));
  run(w, 30.2); ok('狂妄 30 秒后 AD 增益结束（眼球 +2 留着）', nearly(ct.ad - cad, 2, 1e-6), (ct.ad - cad).toFixed(2));

  const w2 = await mkWorld(undefined, undefined, P); w2.time = 100; const R2: any = w2.runes;
  const g2 = byId(w2, 'Garen'), d2 = byId(w2, 'Darius'), x2 = byId(w2, 'XinZhao');
  const tur = w2.units.filter(u => u.kind === 'turret' && u.team === 200 && u.alive).find(u => { const h = u.hp; w2.damage(g2, u, 1, 'true', false); const ok2 = u.hp < h; u.hp = h; return ok2; })!; ok('找到一座能受伤的红方塔', !!tur); at(g2, tur.x + 300, tur.z); g2.ai.think = false;
  const th: number[] = []; for (let i = 0; i < 4; i++) { run(w2, 1); const h = tur.hp; w2.damage(g2, tur, 10, 'physical', true); th.push(h - tur.hp); }
  ok2nz(th[0]); const kp = (() => { const h = tur.hp; w2.damage(g2, tur, 100, 'physical', false, { proc: true } as any); const d = h - tur.hp; tur.hp = h; return d / 100; })(); /* 塔对普攻另有减伤，爆破按附加伤害折算 */ ok('爆破 普攻塔第 3 下 +85 +28% 最大生命（近战，按塔减伤折算），第 4 下没有', nearly(th[2] - th[0], (85 + 0.28 * g2.maxHp) * kp, 0.05) && nearly(th[3], th[0], 0.01), th.map(v => v.toFixed(1)).join('/'));
  at(g2, 7000, 7000); dummy(w2, d2, g2); run(w2, 0.1);
  ok('坚持 10% 韧性', g2.tenacity >= 0.1 - 1e-9, g2.tenacity.toFixed(3));
  { const a0 = g2.armor; w2.addBuff(g2, { kind: 'stun', amount: 0, until: w2.time + 0.5, src: d2 } as any); const a1 = g2.armor; run(w2, 1.6);
    ok('坚持 被英雄定身 +15 双抗（1 级）1.5 秒', nearly(a1 - a0, 15, 1e-6) && nearly(g2.armor, a0, 1e-6), `${(a1 - a0).toFixed(1)}`); }
  { g2.hp = g2.maxHp * 0.4; const h = g2.hp; w2.damage(d2, g2, 100, 'true', false); ok('无效化之法球 将被打到 35% 以下 → 先得 60 护盾（1 级）', nearly(h - g2.hp, 40, 0.01), (h - g2.hp).toFixed(1));
    const h2 = g2.hp; run(w2, 5); g2.hp = h2; w2.damage(d2, g2, 100, 'true', false); ok('无效化之法球 冷却 60 秒', nearly(h2 - g2.hp, 100, 0.01)); }
  { g2.hp = g2.maxHp; at(x2, d2.x, d2.z + 100); x2.maxHp = x2.hp = 20000; x2.mr = 0; x2.ai.think = false; run(w2, 1);
    const a = (() => { const h = d2.hp; w2.damage(g2, d2, 100, 'magic', false, { slot: 'R' }); return h - d2.hp; })(); const b = (() => { const h = x2.hp; w2.damage(g2, x2, 100, 'magic', false, { slot: 'R' }); return h - x2.hp; })();
    ok('公理秘术师 大招 +10%；同一次大招打到第二个目标按范围 +5%（推测）', nearly(a, 110, 0.01) && nearly(b, 105, 0.01), `${a.toFixed(1)}/${b.toFixed(1)}`);
    g2.spells[3].cd = 100; R2.onKill(g2, d2, []); ok('公理秘术师 参与击杀大招剩余冷却 −7%', nearly(g2.spells[3].cd, 93, 1e-6)); }

  const b2 = byId(w2, 'Braum'), j2 = byId(w2, 'Jinx'); at(b2, 9000, 9000); b2.ai.think = false; run(w2, 0.1); const ar0 = b2.armor, sr0 = b2.slowResist;
  for (const [i, e] of [d2, x2, byId(w2, 'Lux')].entries()) { at(e, 9000 + 200 * (i + 1), 9000); e.ai.think = false; } run(w2, 0.1);
  ok('不动如山 附近 0 → 3 个敌方英雄：双抗 ×1.04 → ×1.13，满层 +20% 减速抗性', nearly(b2.armor / ar0, 1.13 / 1.04, 1e-6) && nearly(b2.slowResist - sr0, 0.2, 1e-9), (b2.armor / ar0).toFixed(4));
  { const sh0 = b2.shield; w2.addBuff(d2, { kind: 'stun', amount: 0, until: w2.time + 0.5, src: b2 } as any); ok('巨像的勇气 定身英雄 → 护盾 25 +1% 最大生命（1 级）', nearly(b2.shield - sh0, 25 + 0.01 * b2.maxHp, 0.01), (b2.shield - sh0).toFixed(1)); }
  void j2;

  const sk = byId(w2, 'Soraka'), ca = byId(w2, 'Caitlyn'), lu = byId(w2, 'Lux'), jj = byId(w2, 'Jinx'); at(sk, 5000, 9000); dummy(w2, jj, sk); at(ca, 5100, 9100); at(lu, 5200, 9100); ca.ai.think = false; lu.ai.think = false;
  sk.hp = sk.maxHp * 0.5; ca.hp = ca.maxHp * 0.5; lu.hp = lu.maxHp * 0.8; const hs = sk.hp, hc = ca.hp, hl = lu.hp; w2.damage(sk, jj, 10, 'magic', false, { slot: 'Q' });
  ok('生命源泉 命中英雄 → 自己 1% 最大生命、最残友军 3%（远程 ×1）', nearly(sk.hp - hs, sk.maxHp * 0.01, 0.01) && nearly(ca.hp - hc, sk.maxHp * 0.03, 0.01) && nearly(lu.hp, hl, 0.01), `${(sk.hp - hs).toFixed(1)}/${(ca.hp - hc).toFixed(1)}`);

  const le = byId(w2, 'LeeSin'), d3 = byId(w2, 'Darius'); at(le, 3000, 9000); dummy(w2, d3, le); le.hp = le.maxHp; run(w2, 0.1);
  w2.damage(le, d3, 1, 'physical', true); run(w2, 0.2); const z1 = (() => { const h = d3.hp; w2.damage(le, d3, 100, 'physical', false, { slot: 'Q' }); return h - d3.hp; })();
  run(w2, 2.1); const z3 = (() => { const h = d3.hp; w2.damage(le, d3, 100, 'physical', false, { slot: 'Q' }); return h - d3.hp; })();
  ok('战斗狂热 英雄战斗中基础技能 +1.4%，每秒一层到 4.2%', nearly(z1, 101.4, 0.01) && nearly(z3, 104.2, 0.01), `${z1.toFixed(2)}/${z3.toFixed(2)}`);
  (le.ai as any).summoners = [{ id: 'SummonerFlash', slot: 'D', casts: 0, maxCd: 300, cd: 0 }]; run(w2, 0.05); (le.ai as any).summoners[0].casts = 1; run(w2, 0.05);
  const nb = le.buffs.find(b => (b as any).data?.rune === 'NimbusCloak'); ok('灵光披风 放召唤师技能（冷却 300 秒）→ 40% 移速 3 秒', !!nb && nearly(nb.amount, 0.4, 1e-9)); (le.ai as any).summoners = [];
  ok('未实现：僵尸守卫 / 植物学家 / 海克斯闪现 / 种子罐 在目录里标 impl=false', ['ZombieWard', 'Botanist', 'Hexflash', 'IxtaliSeedjar'].every(id => RUNE_INFO[id] && !RUNE_INFO[id].impl));
}

async function wr4() {
  console.log('== WR4 选符文界面 → 开局配置 / 联机字段');
  const mem = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
  ok('没存过 → 推荐页（null）', RL.loadRunePage(false) === null && RL.loadRunePage(true) === null);
  const my = presetPage('Fighter'); // 界面只会选出 6 个预设页之一
  RL.saveRunePage(false, my); ok('大乱斗存一页，峡谷不受影响', JSON.stringify(RL.loadRunePage(false)) === JSON.stringify(my) && RL.loadRunePage(true) === null);
  mem.set('aram3d.runes.classic', JSON.stringify({ ...my, secondary: 'Precision' })); ok('存的页不合法 → 当推荐页', RL.loadRunePage(true) === null);
  mem.set('aram3d.runes.classic', JSON.stringify({ ...my, secMinor: 'Brutal' })); ok('存的页是旧版逐格自选的（不是任何预设）→ 当推荐页', RL.loadRunePage(true) === null);
  RL.saveRunePage(false, null); ok('改回推荐页 = 删掉存档', RL.loadRunePage(false) === null && !mem.has('aram3d.runes.aram'));
  ok('推荐页 = 英雄定位的预设页（去掉 source）', JSON.stringify(RL.defaultPageFor('Darius')) === JSON.stringify(RL.strip(presetPage('Fighter'))) && !('source' in (RL.defaultPageFor('Darius') as any)));
  ok('手游没有的英雄没有推荐页', RL.defaultPageFor('NoSuchChamp') === null);
  ok('buildRuneSetup：没有自选页 → null（不调 configure）', RL.buildRuneSetup({}) === null && RL.buildRuneSetup({ 0: null, 3: { keystone: 'x' } }) === null);
  const rs = RL.buildRuneSetup({ 1: my, 12: my }); ok('buildRuneSetup：只收 0–9 座位的合法页', !!rs && Object.keys(rs.pages).join() === '1');
  ok('NetSetup.runes：没带 / 版本不对 / 页不合法 → null', netRuneSetup({} as any) === null && netRuneSetup({ runes: { v: 2, pages: { 0: my } } } as any) === null && netRuneSetup({ runes: { v: 1, pages: { 0: { keystone: 'x' } } } } as any) === null);
  ok('NetSetup.runes v1 → 页', JSON.stringify(netRuneSetup({ runes: { v: 1, pages: { 2: my } } } as any)?.pages[2]) === JSON.stringify(my));
  const H = (...c: string[]) => c.map((cid, seat) => ({ seat, cid, name: cid }));
  const caps = (o: Record<string, string[]>) => new Map(Object.entries(o).map(([k, v]) => [k, new Set(v)]));
  ok('runesFor：全房报 rune1 → 带', runesFor(H('h', 'a'), caps({ a: ['sum1', 'rune1'] }), 'h', { 0: my })?.v === 1);
  ok('runesFor：有旧客户端（只报 sum1）→ 不带', runesFor(H('h', 'a'), caps({ a: ['sum1'] }), 'h', { 0: my }) === undefined);
  ok('runesFor：没人自选 → 不带', runesFor(H('h', 'a'), caps({ a: ['rune1'] }), 'h', {}) === undefined);
  ok('本客户端能力位含 rune1（仍含 sum1）', CLIENT_CAPS.includes('rune1') && CLIENT_CAPS.includes('sum1'));
  // 端到端：开局配置只改自选座位
  const w = await mkWorld('Annie,Ashe,Ezreal,Darius,Malphite', 'Annie,Ashe,Ezreal,Darius,Malphite'); const ash = w.champions().find(u => u.team === 100 && u.def!.id === 'Ashe')!;
  const rs2 = RL.buildRuneSetup({ [ash.slot]: my })!; w.runes!.configure(rs2);
  ok('开局配置：自选座位用自选页，其他座位（含对面艾希）仍是默认页', w.runes!.page(ash)?.keystone === 'Conqueror' && w.champions().filter(u => u !== ash).every(u => w.runes!.page(u)?.keystone === PG[u.def!.id].keystone));
  { const wp = await mkWorld('Annie,Ashe,Ezreal,Darius,Malphite', 'Garen,Jinx,Braum,Zed,Sejuani'); const bad = wp.champions().filter(u => JSON.stringify(wp.runes!.page(u)) !== JSON.stringify(presetForChamp(u.def!.id)));
    ok('电脑 / 没选过的座位：10 个英雄都用自己定位的预设页', bad.length === 0 && wp.champions().length === 10, bad.map(u => u.def!.id).join());
    ok('定位 → 预设：安妮 法师 / 艾希 射手 / 德莱厄斯 战士 / 墨菲特 坦克 / 劫 刺客 / 索拉卡 辅助', [['Annie', 'Mage'], ['Ashe', 'Marksman'], ['Darius', 'Fighter'], ['Malphite', 'Tank'], ['Zed', 'Assassin'], ['Soraka', 'Support']].every(([c, k]) => classOfChamp(c) === k && JSON.stringify(presetForChamp(c)) === JSON.stringify(presetPage(k as any)))); }
}

(async () => {
  if (which === 'all' || which === 'wr1') await wr1();
  if (which === 'all' || which === 'wr2') await wr2();
  if (which === 'all' || which === 'wr3') await wr3();
  if (which === 'all' || which === 'wr4') await wr4();
  console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
