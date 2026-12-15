/** gap 召唤师技能 B2 自检（node / tsx）：闪现 / 治疗术 / 屏障 / 幽灵疾步 / 净化 的数值对照 rules/summoners_ext.json（bin）+ 非 wad 规则 + 电脑使用；峡谷惩戒没被破坏。
 *  每项打印「实测 vs 期望（来源）」，这份输出就是 B2 的数值日志。用法：npx tsx tools/sim/summoners_b2_check.ts —— 全部通过才退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { sumCalc, flashDest, type SumSlot } from '../../src/game/sim/summoners';
import { execCommand } from '../../src/game/sim/commands';
import { loadSummonerRules } from './sumSetup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
const PUB = 'assets_riot/public';
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
}).filter(d => d.rules);
const EXT = loadSummonerRules()!; const R = (id: string) => EXT.spells[id];
function build(map: 'map11' | 'map12') {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); rules.summoners = loadSummonerRules();
  return new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
}
let fails = 0; const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e; const noop = () => {};
const def = (id: string) => pool.find(d => d.id === id)!;
/** 大乱斗：蓝 0 = 真人 me（D/F 由参数给），蓝 1 = 友军，红 0 = 敌人；其余座位不加；不刷兵 */
function arena(D: string | null, F: string | null, opts: { ai?: boolean; meHuman?: boolean } = {}) {
  const w = build('map12'); w.nextWaveAt = 1e9; w.spawnQueue = [];
  const me = w.addChampion(def('Garen'), 100, 0, opts.meHuman !== false); const ally = w.addChampion(def('Lux'), 100, 1); const foe = w.addChampion(def('Darius'), 200, 0);
  w.configureSummoners({ loadout: { 0: [D, F] }, ai: opts.ai ?? false }); w.step(1 / 30, noop);
  const [x, z] = w.lanePoint(0.5, 100); for (const u of [me, ally, foe]) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.target = null; u.dest = null; }
  ally.x = ally.px = x + 300; foe.x = foe.px = x + 2500; w.events.length = 0;
  return { w, me, ally, foe, S: w.summoners!, x, z };
}
const cmd = (w: World, u: Unit, slot: SumSlot, target: Unit | null, x?: number, z?: number) => execCommand(w, u, { tick: 0, seat: 0, seq: 0, type: 'summoner', args: x === undefined ? { slot, target: target?.id ?? null } : { slot, target: target?.id ?? null, x, z } });
const run = (w: World, sec: number) => { for (let i = 0; i < Math.round(sec * 30); i++) w.step(1 / 30, noop); };

console.log('— 闪现 SummonerFlash —');
{ const { w, me, S, x, z } = arena('SummonerFlash', null); const r = R('SummonerFlash');
  ok(r.cooldown === 300 && r.effectAmount?.[0] === 400 && r.cantCastWhileRooted === true, `bin：冷却 ${r.cooldown}、位移 ${r.effectAmount?.[0]}（mEffectAmount[0]）、cantCastWhileRooted ${r.cantCastWhileRooted}`);
  ok(cmd(w, me, 'D', null, x + 1000, z) === true, '指令带落点施放成功');
  const d = Math.hypot(me.x - x, me.z - z); ok(near(d, 400, 1), `落点距离 ${d.toFixed(1)}（期望 400，远于 400 的落点截到 400）`);
  ok(Math.abs(S.get(me, 'D')!.cd - 300 * 100 / 170) < 1e-9, `冷却 ${S.get(me, 'D')!.cd.toFixed(2)}（bin 300，B3 起计入大乱斗光环 +70 召唤师急速 → 176.47）`);
  const { w: w2, me: m2, x: x2, z: z2 } = arena('SummonerFlash', null); cmd(w2, m2, 'D', null, x2 + 150, z2); ok(near(Math.hypot(m2.x - x2, m2.z - z2), 150, 1), `近于 400 的落点：到落点（${Math.hypot(m2.x - x2, m2.z - z2).toFixed(1)}）`);
  const { w: w3, me: m3, x: x3, z: z3 } = arena('SummonerFlash', null); w3.addBuff(m3, { kind: 'root', until: w3.time + 1, amount: 0 });
  ok(cmd(w3, m3, 'D', null, x3 + 400, z3) === false && w3.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'rooted'), '被定身：放不出（summonerFail:rooted）');
  // 撞墙：从中路朝侧面找一个 400 内有墙的方向
  const { w: w4, me: m4 } = arena('SummonerFlash', null); let found = false;
  for (let p = 0; p < 400 && !found; p++) { const [px, pz] = w4.lanePoint(0.2 + (p % 20) * 0.03, 100, ((p / 20) | 0) * 60 - 600); if (!w4.nav.walkable(px, pz)) continue; m4.x = m4.px = px; m4.z = m4.pz = pz;
  for (let a = 0; a < 64 && !found; a++) { const dx = Math.sin(a / 64 * 2 * Math.PI), dz = Math.cos(a / 64 * 2 * Math.PI); const tx = m4.x + dx * 400, tz = m4.z + dz * 400;
    if (!w4.nav.walkable(tx, tz)) { const [fx, fz] = flashDest(w4, m4, tx, tz, 400); found = true; ok(w4.nav.walkable(fx, fz) && Math.hypot(fx - m4.x, fz - m4.z) < 400, `落点在墙里：退回最近可走点（实际 ${Math.hypot(fx - m4.x, fz - m4.z).toFixed(0)}，非 wad 规则）`); } } }
  if (!found) ok(true, '（中路 400 内没找到墙，撞墙用例跳过）'); }

console.log('— 治疗术 SummonerHeal —');
{ const r = R('SummonerHeal'); ok(r.cooldown === 240 && r.dataValues.AllyRange === 900 && r.dataValues.MoveSpeed === 0.3 && r.dataValues.StackingHealDebuff === 0.5 && r.dataValues.DebuffDuration === 30, `bin：冷却 ${r.cooldown}、AllyRange ${r.dataValues.AllyRange}、移速 ${r.dataValues.MoveSpeed}×${r.dataValues.MoveSpeedDuration}s、衰减 ${r.dataValues.StackingHealDebuff}/${r.dataValues.DebuffDuration}s`);
  ok(near(sumCalc(r, 'TotalHeal', 1), 80) && near(sumCalc(r, 'TotalHeal', 18), 318), `TotalHeal 1 级 ${sumCalc(r, 'TotalHeal', 1)}、18 级 ${sumCalc(r, 'TotalHeal', 18)}（bin 80→318）`);
  const { w, me, ally, foe } = arena('SummonerHeal', null); me.hp = 100; ally.hp = 100; foe.hp = 100; const lux0 = ally.hp, ms0 = me.moveSpeed;
  cmd(w, me, 'D', null); ok(near(me.hp, 100 + sumCalc(r, 'TotalHeal', me.level), 0.5) && near(ally.hp, lux0 + sumCalc(r, 'TotalHeal', ally.level), 0.5) && foe.hp === 100, `自己 +${(me.hp - 100).toFixed(1)}、范围内友军 +${(ally.hp - lux0).toFixed(1)}、敌人不变`);
  ok(near(me.moveSpeed, ms0 * 1.3, 0.5), `移速 ${ms0.toFixed(0)}→${me.moveSpeed.toFixed(0)}（+30%）`); run(w, 1.05); ok(near(me.moveSpeed, ms0, 0.5), `1 秒后移速恢复 ${me.moveSpeed.toFixed(0)}`);
  me.hp = 100; const S = w.summoners!; S.get(me, 'D')!.cd = 0; S.get(me, 'D')!.ammo = 1; cmd(w, me, 'D', null); ok(near(me.hp - 100, sumCalc(r, 'TotalHeal', me.level) * 0.5, 0.5), `30 秒内再吃治疗：只回 ${(me.hp - 100).toFixed(1)}（50%）`);
  const { w: w2, me: m2, ally: a2 } = arena('SummonerHeal', null); a2.x = a2.px = m2.x + 1000; a2.hp = 100; cmd(w2, m2, 'D', null); ok(a2.hp === 100, '友军在 AllyRange 900 外：不治疗他'); }

console.log('— 屏障 SummonerBarrier —');
{ const r = R('SummonerBarrier'); ok(r.cooldown === 180 && r.dataValues.ShieldDuration === 2.5 && near(sumCalc(r, 'ShieldStrength', 1), 100) && near(sumCalc(r, 'ShieldStrength', 18), 460), `bin：冷却 ${r.cooldown}、护盾 ${sumCalc(r, 'ShieldStrength', 1)}→${sumCalc(r, 'ShieldStrength', 18)}、持续 ${r.dataValues.ShieldDuration}s`);
  const { w, me, foe } = arena('SummonerBarrier', null); cmd(w, me, 'D', null); const sh = sumCalc(r, 'ShieldStrength', me.level); ok(near(me.shield, sh, 0.5), `${me.level} 级护盾 ${me.shield.toFixed(1)}（期望 100+360×(${me.level}−1)/17 = ${sh.toFixed(1)}）`);
  const hp0 = me.hp; w.damage(foe, me, 60, 'true'); ok(me.hp === hp0 && near(me.shield, sh - 60, 0.5), `吃 60 真实伤害：血量不变、护盾剩 ${me.shield.toFixed(1)}`);
  run(w, 2.6); ok(me.shield === 0, `2.5 秒后护盾消失（${me.shield}）`); }

console.log('— 幽灵疾步 SummonerHaste —');
{ const r = R('SummonerHaste'); ok(r.cooldown === 240 && r.dataValues.Duration === 10 && near(sumCalc(r, 'MoveSpeedMod', 1), 0.24) && near(sumCalc(r, 'MoveSpeedMod', 18), 0.48), `bin：冷却 ${r.cooldown}、持续 ${r.dataValues.Duration}s、移速 ${sumCalc(r, 'MoveSpeedMod', 1).toFixed(2)}→${sumCalc(r, 'MoveSpeedMod', 18).toFixed(2)}`);
  const { w, me, ally } = arena('SummonerHaste', null); const ms0 = me.moveSpeed; cmd(w, me, 'D', null);
  const gm = sumCalc(r, 'MoveSpeedMod', me.level); ok(near(me.moveSpeed, ms0 * (1 + gm), 0.5) && near(me.ghostUntil - w.time, 10, 0.05), `${me.level} 级移速 ${ms0.toFixed(0)}→${me.moveSpeed.toFixed(0)}（+${(gm * 100).toFixed(1)}%），穿人到 ${(me.ghostUntil - w.time).toFixed(2)}s 后`);
  ally.x = ally.px = me.x + 5; ally.z = ally.pz = me.z; const d0 = Math.hypot(ally.x - me.x, ally.z - me.z); w.step(1 / 30, noop); ok(near(Math.hypot(ally.x - me.x, ally.z - me.z), d0, 0.01), '幽灵期间重叠的单位不互相挤开（非 wad：Ghosting）');
  run(w, 10.1); ok(near(me.moveSpeed, ms0, 0.5) && me.ghostUntil <= w.time, `10 秒后移速恢复 ${me.moveSpeed.toFixed(0)}、不再穿人`);
  const { w: w2, me: m2, ally: a2 } = arena(null, null); void m2; a2.x = a2.px = m2.x + 5; a2.z = a2.pz = m2.z; w2.step(1 / 30, noop); ok(Math.hypot(a2.x - m2.x, a2.z - m2.z) > 5.01, '没放幽灵：重叠单位照旧被挤开（行为不变）'); }

console.log('— 净化 SummonerBoost —');
{ const r = R('SummonerBoost'); ok(r.cooldown === 240 && r.dataValues.TenacityValue === 0.75 && r.dataValues.TenacityDuration === 3 && r.canCastWhileDisabled === true, `bin：冷却 ${r.cooldown}、韧性 ${r.dataValues.TenacityValue}×${r.dataValues.TenacityDuration}s、canCastWhileDisabled ${r.canCastWhileDisabled}`);
  const { w, me, foe } = arena('SummonerBoost', null); const T = w.time;
  for (const k of ['stun', 'root', 'slow', 'silence', 'knockup'] as const) w.addBuff(me, { kind: k, until: T + 2, amount: k === 'slow' ? 0.5 : 0, src: foe });
  ok(cmd(w, me, 'D', null) === true, '眩晕中也能放（canCastWhileDisabled）');
  const left = me.buffs.filter(b => b.until > w.time).map(b => b.kind); ok(!left.includes('stun') && !left.includes('root') && !left.includes('slow') && !left.includes('silence') && left.includes('knockup'), `清除后剩下：${left.join(',')}（击飞不清，非 wad 清单）`);
  w.addBuff(me, { kind: 'stun', until: w.time + 2, amount: 0, src: foe }); const st = me.buffs.find(b => b.kind === 'stun')!; ok(near(st.until - w.time, 0.5, 0.01), `净化后 3 秒内新眩晕 2s → ${(st.until - w.time).toFixed(2)}s（韧性 75%）`);
  run(w, 3.1); w.addBuff(me, { kind: 'stun', until: w.time + 2, amount: 0, src: foe }); const st2 = me.buffs.filter(b => b.kind === 'stun').pop()!; ok(near(st2.until - w.time, 2, 0.01), `3 秒后韧性消失：新眩晕 ${(st2.until - w.time).toFixed(2)}s`); }

console.log('— 闪现在眩晕中 —');
{ const { w, me, x, z } = arena('SummonerFlash', null); w.addBuff(me, { kind: 'stun', until: w.time + 1, amount: 0 }); ok(cmd(w, me, 'D', null, x + 400, z) === false, '眩晕中闪现放不出（bin canCastWhileDisabled 未设）'); }

console.log('— 电脑使用（ai: true，非真人座位）—');
{ const { w, me, foe, S } = arena('SummonerBarrier', 'SummonerHeal', { ai: true, meHuman: false }); foe.x = foe.px = me.x + 300; me.hp = me.maxHp * 0.2; w.damage(foe, me, 1, 'true'); run(w, 0.2);
  ok(S.get(me, 'D')!.casts === 1 && S.get(me, 'F')!.casts === 1, `残血被打：电脑放了屏障 ${S.get(me, 'D')!.casts} 次、治疗 ${S.get(me, 'F')!.casts} 次`); }
{ const { w, me, foe, S } = arena('SummonerBoost', 'SummonerFlash', { ai: true, meHuman: false }); foe.x = foe.px = me.x + 300; w.addBuff(me, { kind: 'stun', until: w.time + 1.5, amount: 0, src: foe }); run(w, 0.1);
  ok(S.get(me, 'D')!.casts === 1, '被眩晕 1.5 秒且附近有敌人：电脑放净化'); me.hp = me.maxHp * 0.1; run(w, 0.1); ok(S.get(me, 'F')!.casts === 1, '残血且敌人在 650 内：电脑闪现逃跑'); }
{ const { w, me, S } = arena('SummonerBarrier', 'SummonerHeal', { ai: false, meHuman: false }); me.hp = me.maxHp * 0.2; run(w, 0.5); ok(S.get(me, 'D')!.casts === 0 && S.get(me, 'F')!.casts === 0, 'ai:false：电脑不放'); }

console.log('— 峡谷惩戒没被破坏 —');
{ const w = build('map11'); const roles = ['top', 'jungle', 'mid', 'bot', 'support']; const us: Unit[] = [];
  for (let i = 0; i < 5; i++) { const a = w.addChampion(pool[i], 100, i); a.ai.role = roles[i]; us.push(a); const b = w.addChampion(pool[5 + i], 200, i); b.ai.role = roles[i]; }
  w.step(1 / 30, noop); const jg = us[1]; const S = w.summoners!; const sm = S.get(jg, 'F')!;
  ok(sm.id === 'SummonerSmite' && sm.maxCd === 15 && sm.maxAmmo === 2 && sm.ammo === 1 && sm.rechargeTime === 90, `惩戒 冷却 ${sm.maxCd}、层数 ${sm.ammo}/${sm.maxAmmo}、充能 ${sm.rechargeTime}s（与 M5.3b 相同）`);
  let mon: Unit | undefined; for (let i = 0; i < 30 * 150 && !(mon = w.units.find(u => u.alive && u.kind === 'monster' && /monster_large/i.test(u.rec?.tags ?? ''))); i++) w.step(1 / 30, noop);
  if (mon) { mon.x = mon.px = jg.x + 200; mon.z = mon.pz = jg.z; const hp0 = mon.hp; sm.cd = 0; sm.ammo = 1; const okc = S.cast(jg, 'F', mon); ok(okc && near(hp0 - mon.hp, 600, 0.5), `惩戒大型野怪 ${mon.name}：伤害 ${(hp0 - mon.hp).toFixed(0)}（期望 600 真实，M5.3b 原值）`); } else ok(false, '找不到大型野怪'); }
console.log(fails ? `\n${fails} 项失败` : '\n全部通过'); process.exit(fails ? 1 : 0);
