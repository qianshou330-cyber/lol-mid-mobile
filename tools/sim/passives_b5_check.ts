/** 第 5 批被动机制自检。用法：npx tsx tools/sim/passives_b5_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { Unit, World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { pickLineup } from '../../src/game/lineup';
import { calcFormula, calcLevel, dv } from '../../src/game/sim/passives';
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
  const LU = pickLineup(pool, { get: (k: string) => ({ blue: 'Thresh,Katarina,Caitlyn,Teemo,Darius', red: 'Garen,Annie,Ashe,Lux,Malphite' } as any)[k] ?? null, has: (k: string) => k==='blue'||k==='red' });
  for (let i = 0; i < 5; i++) { w.addChampion(LU.blue[i], 100, i); w.addChampion(LU.red[i], 200, i); }
  for (const u of w.units) if (u.kind==='champion') { u.controlled = true; w.cmdStop(u); }
  const by = (id: string, team: number) => w.units.find(u => u.kind==='champion' && u.def?.id===id && u.team===team)!;
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e='') => { (c?ok:bad).push(`${c?'OK':'FAIL'} ${n} ${e}`); };
  const P = w.passives!;
  const prep = (t: Unit) => { t.armor = 0; t.mr = 0; t.hp = t.maxHp; t.buffs = t.buffs.filter(b => b.kind !== 'stun' && b.kind !== 'root' && b.kind !== 'knockup' && b.kind !== 'slow' && b.kind !== 'shield'); };

  // ---- 凯特琳：中夹子后射程翻倍；inRange 认加成；没中时加成为 0 ----
  const cait = by('Caitlyn', 100), gar = by('Garen', 200);
  prep(gar);
  const baseR = cait.range;
  check('未中夹子 / 网时射程加成为 0', P.attackRangeBonus(cait, gar) === 0 && P.attackRangeBonus(cait, null) === 0, `bonus=${P.attackRangeBonus(cait, gar)} range=${baseR}`);
  const far = baseR + cait.radius * 0.5 + gar.radius + 80;
  gar.x = cait.x + far; gar.z = cait.z;
  check('未中时远距离不在普攻范围内', !w.inRange(cait, gar), `dist=${Math.hypot(gar.x-cait.x, gar.z-cait.z).toFixed(0)}`);
  w.applyCc(cait, gar, { type: 'root', amount: 0, duration: 2 });
  check('中了夹子后加成为当前射程（总距离翻倍）', P.attackRangeBonus(cait, gar) === baseR, `bonus=${P.attackRangeBonus(cait, gar)}`);
  check('中了夹子后原来够不着的目标进入射程', w.inRange(cait, gar), `dist=${Math.hypot(gar.x-cait.x, gar.z-cait.z).toFixed(0)} range=${baseR} doubled=${baseR*2}`);

  // ---- 卡特琳娜：Q 落匕首，走近拾取造成范围伤害并减少 E 冷却 ----
  const kata = by('Katarina', 100);
  const lux = by('Lux', 200); prep(lux); lux.armor = 0; lux.mr = 0;
  lux.x = kata.x + 80; lux.z = kata.z;
  for (const s of kata.spells) { s.cd = 12; s.maxCd = 12; }
  const expectDmg = calcFormula('Katarina', 'TotalDamage', kata, 68);
  const refund = calcLevel('Katarina', '{e1ba6b0f}', kata.level || 1, 0.78);
  P.onSpellLand(kata, 'Q', kata.x + 40, kata.z);
  check('Q 落点生成匕首', (P as any).daggers.length === 1, `n=${(P as any).daggers.length}`);
  kata.x = kata.x + 40; kata.px = kata.x; kata.pz = kata.z; // 走进拾取范围
  lux.x = kata.x + 50; lux.z = kata.z;
  w.events.length = 0;
  P.tick(0);
  const hits = w.events.filter((e: any) => e.t === 'damage' && e.proc && e.src === kata && e.u === lux);
  const amt = hits.reduce((s: number, e: any) => s + e.amount, 0);
  check('走近匕首后对 340 范围内敌人造成 TotalDamage 魔法伤害', hits.length >= 1 && Math.abs(amt - expectDmg) < 1, `n=${hits.length} amt=${amt.toFixed(1)} expect=${expectDmg.toFixed(1)} lv=${kata.level} ap=${kata.ap}`);
  check('拾取后 E 冷却按 {e1ba6b0f} 减少总冷却的比例', Math.abs(kata.spells[2].cd - (12 - refund * 12)) < 1e-6, `cd=${kata.spells[2].cd} refund=${refund}`);
  check('匕首被拾取后消失', (P as any).daggers.length === 0, `n=${(P as any).daggers.length}`);

  // W 落在脚下
  P.onSpellLand(kata, 'W', kata.x, kata.z);
  check('W 在自己脚下也落匕首', (P as any).daggers.length === 1, `n=${(P as any).daggers.length}`);
  // 清掉以免干扰
  (P as any).daggers.length = 0;

  // ---- 锤石：炮车死亡必掉灵魂，走近拾取后护甲和法强按层数增加（大乱斗每颗 2 层）----
  const thresh = by('Thresh', 100);
  const armor0 = thresh.armor, ap0 = thresh.ap;
  const rec = gar.rec;
  const siege = new Unit('minion', 200, rec); siege.sub = 'siege'; siege.hp = 1; siege.maxHp = 100; siege.alive = true; siege.x = thresh.x + 50; siege.z = thresh.z;
  P.onKill(thresh, siege, []);
  check('炮车在 1900 内死亡掉落灵魂', (P as any).souls.length === 1 && (P as any).souls[0].stacks === 2, `n=${(P as any).souls.length} stacks=${(P as any).souls[0]?.stacks}`);
  P.tick(0);
  check('走近自动拾取，大乱斗每颗 2 层，护甲和法强各 +2', (P as any).thresh.get(thresh.id).souls === 2 && Math.abs(thresh.armor - (armor0 + 2)) < 1e-6 && Math.abs(thresh.ap - (ap0 + 2)) < 1e-6, `souls=${(P as any).thresh.get(thresh.id)?.souls} armor=${thresh.armor.toFixed(1)} (${armor0}+2) ap=${thresh.ap.toFixed(1)} (${ap0}+2)`);

  // ---- 提莫：静止 1.5 秒进入隐身；攻击破隐并获得攻速 ----
  const teemo = by('Teemo', 100);
  teemo.px = teemo.x; teemo.pz = teemo.z; teemo.revealUntil = 0; teemo.inBrush = -1;
  const as0 = teemo.attackSpeed;
  P.tick(1.6);
  check('静止 1.5 秒后进入隐身（只置 u.stealthed）', teemo.stealthed === true && (P as any).teemo.get(teemo.id).stealth === true, `stealthed=${teemo.stealthed}`);
  P.onAttackHit(teemo, gar);
  const asWant = teemo.as + teemo.asRatio * calcLevel('Teemo', 'BonusAttackSpeed', teemo.level || 1, 0.2);
  check('攻击破隐并获得出奇制胜攻速（bin 5 秒，3 级为 20%）', teemo.stealthed !== true && Math.abs(teemo.attackSpeed - asWant) < 1e-4, `stealthed=${teemo.stealthed} as0=${as0.toFixed(3)} as=${teemo.attackSpeed.toFixed(3)} want=${asWant.toFixed(3)}`);
  check('隐身冷却 wad 为 1.5 秒，攻速持续 wad 为 5 秒', dv('Teemo', 'StealthCooldownDuration', 0) === 1.5 && dv('Teemo', 'AttackSpeedDuration', 0) === 5, '');

  console.log(ok.join('\n'));
  if (bad.length) { console.log('---'); console.log(bad.join('\n')); process.exit(1); }
  console.log('ALL OK');
}
main();
