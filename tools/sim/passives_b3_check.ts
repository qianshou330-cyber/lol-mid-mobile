/** 第 3 批被动机制自检。用法：npx tsx tools/sim/passives_b3_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { Unit, World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import { calcFormula, calcLevel, dv, lucianLightRatio } from '../../src/game/sim/passives';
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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Annie,Ezreal,Lux,Morgana,Lucian', red: 'LeeSin,Garen,Ashe,Darius,Malphite' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const u of w.units) if (u.kind==='champion') { u.controlled = true; w.cmdStop(u); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };
  const P = w.passives!;
  const prep = (t: Unit) => { t.armor = 0; t.mr = 0; t.hp = t.maxHp; t.buffs = t.buffs.filter(b => b.kind !== 'stun' && b.kind !== 'root' && b.kind !== 'knockup' && b.kind !== 'slow' && b.kind !== 'shield'); };
  const stunned = (u: Unit) => u.buffs.some(b => b.kind === 'stun' && b.until > w.time);

  // ---- 安妮：开局满层，第一次伤害技能晕；叠到 4 的那次不晕；下一次才晕；范围多目标都晕 ----
  const annie = by('Annie', 100), gar = by('Garen', 200), mal = by('Malphite', 200);
  prep(gar); prep(mal);
  P.tick(0);
  const a0 = (P as any).annie.get(annie.id);
  check('安妮开局满层可晕', !!a0 && a0.primed && a0.stacks === 4, `s=${JSON.stringify(a0 && { stacks: a0.stacks, primed: a0.primed })}`);
  P.onCast(annie, 'Q');
  P.afterDamage(annie, gar, 40, 'magic', false, 'Q');
  P.afterDamage(annie, mal, 40, 'magic', false, 'Q');
  const dur0 = calcLevel('Annie', 'StunDuration', annie.level, 1.25);
  const gStun = gar.buffs.find(b => b.kind === 'stun');
  check('开局第一次技能伤害使范围目标都晕', stunned(gar) && stunned(mal), `gar=${stunned(gar)} mal=${stunned(mal)}`);
  check('晕眩时长按等级 StunDuration', !!gStun && Math.abs((gStun!.until - w.time) - dur0) < 1e-6, `until=${gStun?.until} dur=${dur0} lv=${annie.level}`);
  check('晕过之后层数清零', (P as any).annie.get(annie.id).stacks === 0 && !(P as any).annie.get(annie.id).primed, `s=${(P as any).annie.get(annie.id).stacks}`);

  prep(gar); prep(mal);
  for (const slot of ['Q', 'W', 'E', 'R'] as const) P.onCast(annie, slot);
  const a4 = (P as any).annie.get(annie.id);
  check('第 4 次施法满层可晕', a4.primed && a4.stacks === 4, `s=${a4.stacks} primed=${a4.primed}`);
  P.afterDamage(annie, gar, 40, 'magic', false, 'R');
  check('叠到 4 的那次技能伤害不晕', !stunned(gar), `stun=${stunned(gar)}`);
  P.onCast(annie, 'Q');
  P.afterDamage(annie, gar, 40, 'magic', false, 'Q');
  check('下一次伤害技能才晕', stunned(gar) && !(P as any).annie.get(annie.id).primed, `stun=${stunned(gar)}`);

  // 11 级时长 1.75
  const lv = annie.level; annie.level = 11;
  (P as any).annie.set(annie.id, { stacks: 4, primed: true, stunOpen: false, announced: true });
  prep(gar);
  P.onCast(annie, 'Q'); P.afterDamage(annie, gar, 20, 'magic', false, 'Q');
  const g11 = gar.buffs.find(b => b.kind === 'stun');
  check('11 级晕眩 1.75 秒', !!g11 && Math.abs((g11!.until - w.time) - 1.75) < 1e-6, `dur=${(g11!.until - w.time)}`);
  annie.level = lv;

  // ---- 伊泽瑞尔：每技能命中 +1 层 10% 攻速，最多 5，6 秒过期 ----
  const ez = by('Ezreal', 100); prep(gar);
  const as0 = ez.attackSpeed;
  for (let i = 1; i <= 6; i++) P.afterDamage(ez, gar, 30, 'magic', false, 'Q');
  const as5 = ez.attackSpeed;
  const stacks = (P as any).ezreal.get(ez.id).stacks;
  check('伊泽瑞尔最多 5 层', stacks === 5, `stacks=${stacks}`);
  check('5 层增加 50% 攻速（asRatio × 0.5）', Math.abs(as5 - (ez.as + ez.asRatio * 0.5)) < 1e-4, `as0=${as0.toFixed(3)} as5=${as5.toFixed(3)} expect=${(ez.as + ez.asRatio * 0.5).toFixed(3)}`);
  w.time += 6.01;
  P.tick(0);
  check('6 秒后层数过期', (P as any).ezreal.get(ez.id).stacks === 0 && Math.abs(ez.attackSpeed - as0) < 1e-4, `stacks=${(P as any).ezreal.get(ez.id).stacks} as=${ez.attackSpeed.toFixed(3)}`);

  // ---- 拉克丝：第一段只挂标记，普攻或第二段引爆并按公式结算；第二段再挂标记 ----
  const lux = by('Lux', 100); prep(gar);
  lux.ap = 100;
  const expectLux = calcFormula('Lux', 'TotalDamage', lux, 20 + 10 * (lux.level - 1) + 0.35 * lux.ap);
  w.events.length = 0;
  P.afterDamage(lux, gar, 40, 'magic', false, 'Q');
  const marked = (P as any).lux.get(gar.id);
  const dmg1 = w.events.filter((e: any) => e.t === 'damage' && e.u === gar).reduce((s: number, e: any) => s + e.amount, 0);
  check('拉克丝第一段技能只挂标记不引爆', !!marked && dmg1 < 0.01, `mark=${!!marked} extra=${dmg1}`);
  P.tick(0); // 同一步施加的标记本步不引爆，下一拍才可引爆
  w.events.length = 0;
  P.afterDamage(lux, gar, 10, 'physical', true); // 普攻引爆
  const evLux = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.src === lux);
  const det = evLux.reduce((s: number, e: any) => s + e.amount, 0);
  check('普攻引爆光芒四射，伤害按 20+10×(等级-1)+0.35 AP', evLux.length === 1 && Math.abs(det - expectLux) < 0.6, `det=${det.toFixed(1)} expect=${expectLux.toFixed(1)} lv=${lux.level} ap=${lux.ap}`);
  check('普攻引爆后不再挂标记', !(P as any).lux.get(gar.id), `mark=${!!(P as any).lux.get(gar.id)}`);
  prep(gar);
  P.afterDamage(lux, gar, 40, 'magic', false, 'Q');
  P.tick(0);
  w.events.length = 0;
  P.afterDamage(lux, gar, 40, 'magic', false, 'E');
  const det2 = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.type === 'magic' && e.proc).reduce((s: number, e: any) => s + e.amount, 0);
  check('第二段技能可引爆并再挂标记', det2 > 0 && !!(P as any).lux.get(gar.id), `det=${det2.toFixed(1)} remount=${!!(P as any).lux.get(gar.id)}`);

  // ---- 莫甘娜：英雄 / 炮车 18%，近战兵不吸 ----
  const mor = by('Morgana', 100); prep(gar);
  mor.hp = mor.maxHp * 0.4;
  const h1 = mor.hp;
  P.afterDamage(mor, gar, 100, 'magic', false, 'Q');
  check('莫甘娜对英雄吸 18% 技能伤害', Math.abs((mor.hp - h1) - 18) < 0.2, `heal=${(mor.hp - h1).toFixed(2)}`);
  const melee = new Unit('minion', 200, gar.rec);
  melee.sub = 'melee'; melee.hp = 300; melee.maxHp = 300; melee.alive = true;
  const h2 = mor.hp;
  P.afterDamage(mor, melee, 100, 'magic', false, 'Q');
  check('莫甘娜对近战兵不吸', Math.abs(mor.hp - h2) < 1e-6, `heal=${(mor.hp - h2).toFixed(2)}`);
  const siege = new Unit('minion', 200, gar.rec);
  siege.sub = 'siege'; siege.hp = 400; siege.maxHp = 400; siege.alive = true;
  const h3 = mor.hp;
  P.afterDamage(mor, siege, 100, 'magic', false, 'W');
  check('莫甘娜对炮车吸 18%', Math.abs((mor.hp - h3) - 18) < 0.2, `heal=${(mor.hp - h3).toFixed(2)}`);

  // ---- 卢锡安：技能后下一次普攻追加第二发（非小兵按等级 AD 系数）----
  const luc = by('Lucian', 100); prep(gar);
  luc.critChance = 0;
  const ratio = lucianLightRatio(luc.level);
  check('卢锡安开局（约 3 级）第二发系数为 0.5', Math.abs(ratio - 0.5) < 1e-9 && Math.abs(lucianLightRatio(7) - 0.55) < 1e-9 && Math.abs(lucianLightRatio(13) - 0.6) < 1e-9, `lv${luc.level}=${ratio} L7=${lucianLightRatio(7)} L13=${lucianLightRatio(13)}`);
  P.onCast(luc, 'Q');
  w.events.length = 0;
  w.attackHit(luc, gar);
  const phys: any[] = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.type === 'physical');
  const auto = phys[0]?.amount ?? 0;
  const shot = phys.slice(1).reduce((s: number, e: any) => s + e.amount, 0);
  check('技能后第一次普攻追加第二发（50% AD）', phys.length >= 2 && Math.abs(shot - luc.ad * 0.5) < 0.6, `n=${phys.length} auto=${auto.toFixed(1)} shot=${shot.toFixed(1)} expect=${(luc.ad * 0.5).toFixed(1)}`);
  w.events.length = 0;
  w.attackHit(luc, gar);
  const phys2 = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.type === 'physical');
  check('没有新技能时第二次普攻不再追加', phys2.length === 1, `n=${phys2.length}`);

  // 警戒：友军治疗
  luc.hp = luc.maxHp * 0.5;
  const h0 = luc.hp;
  luc.hp = Math.min(luc.maxHp, luc.hp + 40);
  w.events.length = 0;
  w.restoreEvt(luc, h0, lux, 'spell');
  P.tick(0);
  check('友军治疗后获得 2 次警戒', (P as any).lucian.get(luc.id).vigHits === 2, `vig=${(P as any).lucian.get(luc.id)?.vigHits}`);
  prep(gar);
  w.events.length = 0;
  w.attackHit(luc, gar);
  const vigDmg = w.events.filter((e: any) => e.t === 'damage' && e.u === gar && e.type === 'magic' && e.src === luc).reduce((s: number, e: any) => s + e.amount, 0);
  const vigExpect = calcFormula('Lucian', 'PassiveTotalDamage', luc, 5 + 0.15 * luc.ad);
  check('警戒普攻附带 5+0.15 AD 魔法伤害', Math.abs(vigDmg - vigExpect) < 0.6, `magic=${vigDmg.toFixed(1)} expect=${vigExpect.toFixed(1)}`);
  check('警戒还剩 1 次', (P as any).lucian.get(luc.id).vigHits === 1, `vig=${(P as any).lucian.get(luc.id).vigHits}`);

  // 禁锢上升沿
  (P as any).lucian.get(luc.id).vigHits = 0;
  luc.x = gar.x; luc.z = gar.z;
  w.applyCc(annie, gar, { type: 'stun', amount: 0, duration: 1 });
  P.tick(0);
  check('附近敌人被晕眩时获得警戒', (P as any).lucian.get(luc.id).vigHits === 2, `vig=${(P as any).lucian.get(luc.id).vigHits}`);

  // ---- 李青：技能后两下普攻 +40% 攻速，并回能量（第一下 ×2）----
  const lee = by('LeeSin', 200);
  prep(gar); // not needed
  // 打对面
  const asLee0 = lee.attackSpeed;
  lee.mp = 80;
  P.onCast(lee, 'Q');
  const asLee1 = lee.attackSpeed;
  check('李青施法后攻速 +40%（asRatio × 0.40）', Math.abs(asLee1 - (lee.as + lee.asRatio * 0.4)) < 1e-4, `as0=${asLee0.toFixed(3)} as1=${asLee1.toFixed(3)} expect=${(lee.as + lee.asRatio * 0.4).toFixed(3)}`);
  const ret = calcLevel('LeeSin', 'EnergyReturn', lee.level, 10);
  w.attackHit(lee, by('Annie', 100));
  check('第一下普攻回复 EnergyReturn × 2', Math.abs(lee.mp - (80 + ret * 2)) < 0.2, `mp=${lee.mp} expect=${80 + ret * 2} ret=${ret} lv=${lee.level}`);
  w.attackHit(lee, by('Annie', 100));
  check('第二下普攻回复 EnergyReturn，并结束攻速', Math.abs(lee.mp - (80 + ret * 3)) < 0.2 && Math.abs(lee.attackSpeed - asLee0) < 1e-4, `mp=${lee.mp} as=${lee.attackSpeed.toFixed(3)}`);

  // 3 秒窗口过期（非 wad，Wiki）
  lee.mp = 80;
  P.onCast(lee, 'W');
  w.time += 3.01;
  P.tick(0);
  const mpBefore = lee.mp;
  w.attackHit(lee, by('Annie', 100));
  check('3 秒后疾风骤雨过期，不再回能量', Math.abs(lee.mp - mpBefore) < 1e-6 && (P as any).lee.get(lee.id).hits === 0, `mp=${lee.mp} hits=${(P as any).lee.get(lee.id)?.hits}`);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
