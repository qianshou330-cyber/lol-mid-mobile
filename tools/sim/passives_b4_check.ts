/** 第 4 批被动机制自检。用法：npx tsx tools/sim/passives_b4_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { Unit, World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import { calcLevel, caitlynHeadRatio, caitlynMinionRatio, lerpCharLevel } from '../../src/game/sim/passives';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };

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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Darius,Ahri,Jinx,Katarina,Caitlyn', red: 'Garen,Annie,Ashe,Lux,Malphite' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const u of w.units) if (u.kind==='champion') { u.controlled = true; w.cmdStop(u); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };
  const P = w.passives!;
  const prep = (t: Unit) => { t.armor = 0; t.mr = 0; t.hp = t.maxHp; t.buffs = t.buffs.filter(b => b.kind !== 'stun' && b.kind !== 'root' && b.kind !== 'knockup' && b.kind !== 'slow' && b.kind !== 'shield'); };

  // ---- 德莱厄斯：叠层、跳伤、满层激怒、R 击杀激怒 ----
  const darius = by('Darius', 100), gar = by('Garen', 200);
  prep(gar); gar.armor = 0;
  const ad0 = darius.ad;
  for (let i = 0; i < 4; i++) P.onAttackHit(darius, gar);
  const b4 = [...(P as any).bleed.values()].find((x: any) => x.src === darius.id);
  check('德莱厄斯 4 次普攻叠 4 层流血', !!b4 && b4.stacks === 4, `stacks=${b4?.stacks}`);
  w.events.length = 0;
  w.time += 1.26;
  P.tick(0);
  const bleedEv = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.proc && e.src === darius);
  const tickAmt = bleedEv.reduce((s: number, e: any) => s + e.amount, 0);
  const expectTick = (lerpCharLevel(13, 30, darius.level) + 0.3 * Math.max(0, darius.ad - darius.baseAd)) * (1.26 / 5) * 4;
  check('1.26 秒后按（13→30 + 0.3 额外 AD）× 层数 × 1.26/5 跳一次', bleedEv.length >= 1 && Math.abs(tickAmt - expectTick) < 0.6, `tick=${tickAmt.toFixed(2)} expect=${expectTick.toFixed(2)} lv=${darius.level}`);
  P.onAttackHit(darius, gar);
  const mightAd = calcLevel('Darius', 'NoxianMightBonusAD', darius.level, 30);
  check('第 5 层进入激怒并加上 NoxianMightBonusAD', (P as any).darius.get(darius.id).mightUntil > w.time && Math.abs(darius.ad - (ad0 + mightAd)) < 0.2, `ad=${darius.ad.toFixed(1)} expect=${(ad0+mightAd).toFixed(1)} bonus=${mightAd} lv=${darius.level}`);
  // R 击杀（重新来过：清激怒后用 R 打死）
  (P as any).dariusClearMight(darius);
  const lux = by('Lux', 200); prep(lux); lux.hp = 30;
  P.afterDamage(darius, lux, 40, 'magic', false, 'R');
  check('R 命中记入击杀窗口', (P as any).dariusR.has(lux.id), '');
  lux.hp = 0;
  P.onKill(darius, lux, []);
  check('R 击杀也进入激怒', (P as any).darius.get(darius.id).mightUntil > w.time, `until=${(P as any).darius.get(darius.id).mightUntil}`);

  // ---- 阿狸：9 个小兵治疗后清层；参与击杀英雄用更高治疗 ----
  const ahri = by('Ahri', 100);
  ahri.ap = 100; ahri.hp = ahri.maxHp * 0.4;
  const minionHeal = lerpCharLevel(35, 95, ahri.level) + 0.2 * ahri.ap;
  const champHeal = lerpCharLevel(75, 165, ahri.level) + 0.3 * ahri.ap;
  const dummyMinion = () => { const u = new Unit('minion', 200, gar.rec); u.sub = 'melee'; u.hp = 1; u.maxHp = 100; u.alive = true; return u; };
  const h0 = ahri.hp;
  for (let i = 0; i < 8; i++) P.onKill(ahri, dummyMinion(), []);
  check('阿狸 8 个小兵还没治疗', (P as any).ahri.get(ahri.id).stacks === 8 && Math.abs(ahri.hp - h0) < 1e-6, `stacks=${(P as any).ahri.get(ahri.id).stacks} hp=${ahri.hp.toFixed(1)}`);
  P.onKill(ahri, dummyMinion(), []);
  check('第 9 个小兵按 35→95 + 0.2 AP 治疗并清层', Math.abs((ahri.hp - h0) - minionHeal) < 0.5 && (P as any).ahri.get(ahri.id).stacks === 0, `heal=${(ahri.hp-h0).toFixed(1)} expect=${minionHeal.toFixed(1)} stacks=${(P as any).ahri.get(ahri.id).stacks} lv=${ahri.level}`);
  const h1 = ahri.hp;
  const annie = by('Annie', 200);
  P.afterDamage(ahri, annie, 20, 'magic', false, 'Q');
  P.onKill(ahri, annie, []);
  check('3 秒窗口内参与击杀英雄按 75→165 + 0.3 AP 治疗', Math.abs((ahri.hp - h1) - champHeal) < 0.5, `heal=${(ahri.hp-h1).toFixed(1)} expect=${champHeal.toFixed(1)}`);

  // ---- 金克丝：参与击杀后攻速 +25%、移速 175% 并衰减 ----
  const jinx = by('Jinx', 100);
  const as0 = jinx.attackSpeed;
  const mal = by('Malphite', 200); prep(mal);
  P.afterDamage(jinx, mal, 10, 'physical', true);
  P.onKill(jinx, mal, []);
  const as1 = jinx.attackSpeed;
  const msB = jinx.buffs.find(b => b.kind === 'ms' && b.data?.passive === 'Jinx');
  check('金克丝击杀英雄后攻速 +25%', Math.abs(as1 - (jinx.as + jinx.asRatio * 0.25)) < 1e-4, `as0=${as0.toFixed(3)} as1=${as1.toFixed(3)}`);
  check('金克丝击杀后移速加成 175%', !!msB && Math.abs((msB!.amount) - 1.75) < 1e-4, `ms=${msB?.amount}`);
  w.time += 1;
  P.tick(0);
  const ms1 = jinx.buffs.find(b => b.kind === 'ms' && b.data?.passive === 'Jinx');
  check('1 秒后移速按 ×0.875 衰减', !!ms1 && Math.abs(ms1!.amount - 1.75 * 0.875) < 1e-3, `ms=${ms1?.amount} expect=${(1.75*0.875).toFixed(4)}`);
  w.time += 5.01;
  P.tick(0);
  check('6 秒后罪恶快感结束', !(P as any).jinx.get(jinx.id) && Math.abs(jinx.attackSpeed - as0) < 1e-4, `as=${jinx.attackSpeed.toFixed(3)}`);

  // ---- 卡特琳娜：参与击杀减 15 秒冷却（不做匕首）----
  const kata = by('Katarina', 100);
  for (const s of kata.spells) s.cd = 20;
  const ashe = by('Ashe', 200);
  P.afterDamage(kata, ashe, 15, 'magic', false, 'Q');
  P.onKill(jinx, ashe, []);
  check('卡特琳娜参与击杀后四个技能冷却各减 15 秒', kata.spells.every(s => Math.abs(s.cd - 5) < 1e-6), `cd=${kata.spells.map(s => s.cd).join(',')}`);

  // ---- 凯特琳：每 5 次爆头；草丛多算一层；中 root 立刻爆头；射程翻倍已在第 5 批落地 ----
  const cait = by('Caitlyn', 100);
  prep(gar); gar.armor = 0; cait.critChance = 0; cait.inBrush = -1;
  const ratio = caitlynHeadRatio(cait.level);
  check('开局（约 3 级）爆头系数为 0.6，7/13 级为 0.7/0.8', Math.abs(ratio - 0.6) < 1e-9 && Math.abs(caitlynHeadRatio(7) - 0.7) < 1e-9 && Math.abs(caitlynHeadRatio(13) - 0.8) < 1e-9, `lv${cait.level}=${ratio}`);
  check('小兵爆头系数为 0.5/0.4/0.3', Math.abs(caitlynMinionRatio(1) - 0.5) < 1e-9 && Math.abs(caitlynMinionRatio(7) - 0.4) < 1e-9, `m1=${caitlynMinionRatio(1)} m7=${caitlynMinionRatio(7)}`);
  w.events.length = 0;
  for (let i = 0; i < 4; i++) { w.events.length = 0; P.onAttackHit(cait, gar); }
  const early = w.events.filter((e: any) => e.t === 'damage' && e.proc && e.src === cait);
  check('前 4 次普攻不爆头', early.length === 0 && (P as any).caitlyn.get(cait.id).stacks === 4, `proc=${early.length} stacks=${(P as any).caitlyn.get(cait.id).stacks}`);
  w.events.length = 0;
  P.onAttackHit(cait, gar);
  const hs = w.events.filter((e: any) => e.t === 'damage' && e.proc && e.src === cait && e.u === gar);
  const hsAmt = hs.reduce((s: number, e: any) => s + e.amount, 0);
  check('第 5 次普攻附加 60% AD 物理伤害并清层', hs.length >= 1 && Math.abs(hsAmt - cait.ad * 0.6) < 0.6 && (P as any).caitlyn.get(cait.id).stacks === 0, `n=${hs.length} amt=${hsAmt.toFixed(1)} expect=${(cait.ad*0.6).toFixed(1)}`);

  cait.inBrush = 0;
  (P as any).caitlyn.get(cait.id).stacks = 0;
  P.onAttackHit(cait, gar);
  P.onAttackHit(cait, gar);
  check('草丛里两次普攻叠 4 层（每次 +2）', (P as any).caitlyn.get(cait.id).stacks === 4, `stacks=${(P as any).caitlyn.get(cait.id).stacks}`);
  w.events.length = 0;
  P.onAttackHit(cait, gar);
  const hs2 = w.events.filter((e: any) => e.t === 'damage' && e.proc && e.src === cait);
  check('草丛第三次触发爆头', hs2.length >= 1 && (P as any).caitlyn.get(cait.id).stacks === 0, `n=${hs2.length}`);

  cait.inBrush = -1;
  (P as any).caitlyn.get(cait.id).stacks = 0;
  prep(gar);
  w.applyCc(cait, gar, { type: 'root', amount: 0, duration: 1.5 });
  w.events.length = 0;
  P.onAttackHit(cait, gar);
  const hs3 = w.events.filter((e: any) => e.t === 'damage' && e.proc && e.src === cait);
  check('中了凯特琳 root 的目标第一次普攻就爆头', hs3.length >= 1, `n=${hs3.length} stacks=${(P as any).caitlyn.get(cait.id).stacks}`);
  check('中了凯特琳 root 后射程加成为当前攻击距离（第 5 批已落地；这条过期断言在商店过滤提交里顺手改掉）', P.attackRangeBonus(cait, gar) === cait.range, `bonus=${P.attackRangeBonus(cait, gar)} range=${cait.range}`);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
