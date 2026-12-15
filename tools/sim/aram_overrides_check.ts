/** 第 9 项第 1 批：大乱斗技能数值覆盖自检。用法：npx tsx tools/sim/aram_overrides_check.ts */
import fs from 'node:fs';
import { Unit } from '../../src/game/sim/world';
import { SPELLS, applyAramChampDef, val, type ChampDef } from '../../src/game/sim/data';
import { spellInfo } from '../../src/game/sim/spells';
import { wadDvMode, dv } from '../../src/game/sim/passives';
import champs from '../../config/champions.json';

const PUB = 'assets_riot/public';

function loadDef(id: string): ChampDef {
  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${id}.json`, 'utf8')).data[id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${id}.json`, 'utf8'));
  const c = (champs as any).champions.find((x: any) => x.id === id);
  return { id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red ?? 0 };
}

function unit(def: ChampDef, rank: number) {
  const u = new Unit('champion', 100, def.rules.record, def);
  u.spells = [0, 1, 2, 3].map(() => ({ rank, cd: 0 })) as any;
  return u;
}

async function main() {
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e = '') => { (c ? ok : bad).push(`${c ? 'OK' : 'FAIL'} ${n}${e ? ' ' + e : ''}`); };
  const nearly = (a: number, b: number, eps = 1e-5) => Math.abs(a - b) < eps;

  const ashe0 = loadDef('Ashe');
  const ashe = applyAramChampDef(ashe0);
  check('艾希 W 写出了冷却覆盖', Array.isArray(ashe0.rules.spells.W.cooldownModeOverride?.ARAM), `ov=${ashe0.rules.spells.W.cooldownModeOverride?.ARAM}`);
  check('apply 之后标记 cooldownFromAramOverride', ashe.rules.spells.W.cooldownFromAramOverride === true);
  check('未 apply 的原对象没有该标记', ashe0.rules.spells.W.cooldownFromAramOverride !== true);
  const cdAt = (def: ChampDef, rank: number) => spellInfo(unit(def, rank), 'W').cd;
  // val / spellInfo 用 rank 当从 1 起的下标（与现有技能取值一致）
  check('峡谷/未合并：艾希 W 1–5 级冷却 18 / 14.5 / 11 / 7.5 / 4', [1, 2, 3, 4, 5].every((r, i) => nearly(cdAt(ashe0, r), [18, 14.5, 11, 7.5, 4][i])), `got=${[1, 2, 3, 4, 5].map(r => cdAt(ashe0, r))}`);
  check('大乱斗：艾希 W 1–5 级冷却 18 / 17 / 16 / 15 / 14', [1, 2, 3, 4, 5].every((r, i) => nearly(cdAt(ashe, r), [18, 17, 16, 15, 14][i])), `got=${[1, 2, 3, 4, 5].map(r => cdAt(ashe, r))}`);

  const yas0 = loadDef('Yasuo'), yas = applyAramChampDef(yas0);
  const ycd = (def: ChampDef, rank: number) => spellInfo(unit(def, rank), 'W').cd;
  check('大乱斗：亚索 W 1–5 级冷却 27 / 25 / 23 / 21 / 19', [1, 2, 3, 4, 5].every((r, i) => nearly(ycd(yas, r), [27, 25, 23, 21, 19][i])), `got=${[1, 2, 3, 4, 5].map(r => ycd(yas, r))}`);
  check('未合并：亚索 W 保持默认 25 / 23 / 21 / 19 / 17', [1, 2, 3, 4, 5].every((r, i) => nearly(ycd(yas0, r), [25, 23, 21, 19, 17][i])), `got=${[1, 2, 3, 4, 5].map(r => ycd(yas0, r))}`);

  const lux0 = loadDef('Lux'), lux = applyAramChampDef(lux0);
  const lcd = (def: ChampDef, rank: number) => spellInfo(unit(def, rank), 'R').cd;
  check('大乱斗：拉克丝 R 1–3 级冷却 80 / 70 / 60', [1, 2, 3].every((r, i) => nearly(lcd(lux, r), [80, 70, 60][i])), `got=${[1, 2, 3].map(r => lcd(lux, r))}`);
  check('未合并：拉克丝 R 保持默认 60 / 50 / 40', [1, 2, 3].every((r, i) => nearly(lcd(lux0, r), [60, 50, 40][i])), `got=${[1, 2, 3].map(r => lcd(lux0, r))}`);

  const cait0 = loadDef('Caitlyn'), cait = applyAramChampDef(cait0);
  const ratio = (def: ChampDef, rank: number) => val('tADRatio', def.rules.spells.Q, rank, 0);
  // 与现有 val() 相同：rank 当从 1 起的下标，1 级取到数组第 2 档（默认和 ARAM 都是 1.25）
  check('未合并：凯特琳 Q tADRatio 2–5 级 1.45 / 1.65 / 1.85 / 2.05', [2, 3, 4, 5].every((r, i) => nearly(ratio(cait0, r), [1.45, 1.65, 1.85, 2.05][i])), `r1=${ratio(cait0, 1)} rest=${[2, 3, 4, 5].map(r => ratio(cait0, r))}`);
  check('大乱斗：凯特琳 Q tADRatio 2–5 级 1.40 / 1.55 / 1.70 / 1.85', [2, 3, 4, 5].every((r, i) => nearly(ratio(cait, r), [1.40, 1.55, 1.70, 1.85][i], 1e-5)), `r1=${ratio(cait, 1)} rest=${[2, 3, 4, 5].map(r => ratio(cait, r))}`);
  check('凯特琳 Q 写死冷却 10 不被覆盖改掉', spellInfo(unit(cait, 1), 'Q').cd === 10 && spellInfo(unit(cait0, 1), 'Q').cd === 10);

  const tee0 = loadDef('Teemo'), tee = applyAramChampDef(tee0);
  const dmg = (def: ChampDef, rank: number) => val('BaseDamage', def.rules.spells.R, rank, 0);
  const slow = (def: ChampDef, rank: number) => val('SlowAmount', def.rules.spells.R, rank, 0);
  check('大乱斗：提莫 R BaseDamage 1–3 级 180 / 290 / 400（val 下标从 1 起）', [1, 2, 3].every((r, i) => nearly(dmg(tee, r), [180, 290, 400][i])), `got=${[1, 2, 3].map(r => dmg(tee, r))} raw0=${tee.rules.spells.R.dataValues.BaseDamage}`);
  check('未合并：提莫 R BaseDamage 1–3 级 200 / 325 / 450', [1, 2, 3].every((r, i) => nearly(dmg(tee0, r), [200, 325, 450][i])), `got=${[1, 2, 3].map(r => dmg(tee0, r))}`);
  check('大乱斗：提莫 R SlowAmount 各档 20', [1, 2, 3].every(r => nearly(slow(tee, r), 20)), `got=${[1, 2, 3].map(r => slow(tee, r))}`);
  check('提莫 R 写死冷却 20 不被覆盖改掉', spellInfo(unit(tee, 1), 'R').cd === 20);
  check('提莫 R 写死 ap 0.55、trap.duration 60 未改', (SPELLS as any).Teemo.R.on.damage.ap === 0.55 && (SPELLS as any).Teemo.R.trap.duration === 60);

  const sor0 = loadDef('Soraka'), sor = applyAramChampDef(sor0);
  const hot = (def: ChampDef, rank: number) => val('BaseHoT', def.rules.spells.Q, rank, 0);
  const hap = (def: ChampDef, rank: number) => val('HealAPRatio', def.rules.spells.Q, rank, 0);
  check('大乱斗：索拉卡 Q HoT 1–5 级 75 / 90 / 105 / 120 / 135（val 下标从 1 起）', [1, 2, 3, 4, 5].every((r, i) => nearly(hot(sor, r), [75, 90, 105, 120, 135][i])), `got=${[1, 2, 3, 4, 5].map(r => hot(sor, r))} raw=${sor.rules.spells.Q.dataValues.BaseHoT}`);
  check('大乱斗：索拉卡 Q HealAPRatio 0.4', nearly(hap(sor, 1), 0.4), `got=${hap(sor, 1)}`);
  check('未合并：索拉卡 Q HoT 默认 60 / 75 / 90 / 105 / 120，AP 0.3', [1, 2, 3, 4, 5].every((r, i) => nearly(hot(sor0, r), [60, 75, 90, 105, 120][i])) && nearly(hap(sor0, 1), 0.3));
  check('索拉卡 W PercentHealthCost 已写入覆盖但 spells.json 未接消耗', nearly(val('PercentHealthCost', sor.rules.spells.W, 1, -1), 0.05) && !(SPELLS as any).Soraka.W.on.heal.missingPct);

  const gar0 = loadDef('Garen'), gar = applyAramChampDef(gar0);
  check('盖伦 W 只覆盖 Tooltip 0.4，ResistGainOnKill 仍是 0.2', nearly(val('ResistGainOnKillTooltip', gar.rules.spells.W, 1, 0), 0.4) && nearly(val('ResistGainOnKill', gar.rules.spells.W, 1, 0), 0.2));
  check('未合并：盖伦 Tooltip 默认 0.2', nearly(val('ResistGainOnKillTooltip', gar0.rules.spells.W, 1, 0), 0.2));

  check('锤石被动 ARAM 覆盖读到 2', wadDvMode('Thresh', 'SoulsToGainOnPickUp', 'ARAM') === 2);
  check('锤石被动默认仍是 1', dv('Thresh', 'SoulsToGainOnPickUp', 0) === 1);

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}

main();
