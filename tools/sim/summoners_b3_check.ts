/** gap 召唤师技能 B3 自检（node / tsx）：点燃 / 虚弱 + 大乱斗光环召唤师急速 + 计算公式断点。每项打印「实测 vs 期望（来源）」。
 *  用法：npx tsx tools/sim/summoners_b3_check.ts —— 全部通过才退出 0 */
import { ok, done, near, arena, cmd, run, freeze, build, def, EXT } from './sumTestKit';
import { sumCalc, levelBreakpoints } from '../../src/game/sim/summoners';
const R = (id: string) => EXT.spells[id];

console.log('— 断点公式（ByCharLevelBreakpoints）—');
{ const r = R('SummonerDot'); const wiki = [70, 90, 110, 130, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 425, 450, 475];
  const got = wiki.map((_v, i) => sumCalc(r, 'TooltipTrueDamageCalculation', i + 1));
  ok(got.every((v, i) => near(v, wiki[i])), `点燃总伤 1–18 级 = ${got.join('/')}（wiki Ignite 表 70…475；bin 70 + 每级 20、6 级起每级 25）`);
  ok(near(levelBreakpoints({ level1: 330, perLevel: -10, breakpoints: [[10, 0, -10]] }, 1), 330) && near(levelBreakpoints({ level1: 330, perLevel: -10, breakpoints: [[10, 0, -10]] }, 10), 240) && near(levelBreakpoints({ level1: 330, perLevel: -10, breakpoints: [[10, 0, -10]] }, 18), 240), '一次性加值写法（传送升级后冷却用）：1 级 330、10 级 240、18 级 240（wiki Unleashed Teleport 330–240）'); }

console.log('— 大乱斗光环 +70 召唤师急速（非 wad：wiki Howling Abyss）—');
{ const { me, S } = arena('SummonerFlash', 'SummonerExhaust'); const f = S.get(me, 'D')!, e = S.get(me, 'F')!;
  ok(near(f.maxCd, 300 * 100 / 170, 0.01) && near(e.maxCd, 290 * 100 / 170, 0.01), `闪现 ${f.maxCd.toFixed(2)}s（300×100/170 = 176.47，wiki 嚎哭深渊表）、虚弱 ${e.maxCd.toFixed(2)}s（bin ARAM 290 → 170.59）`);
  const w2 = build('map11'); const a = w2.addChampion(def('Garen'), 100, 0); w2.addChampion(def('Darius'), 200, 0); w2.configureSummoners({ loadout: { 0: ['SummonerExhaust', 'SummonerDot'] }, ai: false }); w2.step(1 / 30, () => {});
  ok(near(w2.summoners!.get(a, 'D')!.maxCd, 240) && near(w2.summoners!.get(a, 'F')!.maxCd, 180), `峡谷不加：虚弱 ${w2.summoners!.get(a, 'D')!.maxCd}、点燃 ${w2.summoners!.get(a, 'F')!.maxCd}（bin 240 / 180）`); }

console.log('— 点燃 SummonerDot —');
{ const r = R('SummonerDot'); ok(r.cooldown === 180 && r.castRange === 600 && r.dataValues.DotDuration === 5 && r.dataValues.GrievousAmount === 0.4 && r.dataValues.InverseDuration === 0.2 && r.canCastWhileDisabled === true, `bin：冷却 ${r.cooldown}、射程 ${r.castRange}、${r.dataValues.DotDuration}s、重伤 ${r.dataValues.GrievousAmount}、每秒 ×${r.dataValues.InverseDuration}`);
  const { w, me, ally, foe, S } = arena('SummonerDot', null); freeze(foe);
  ok(cmd(w, me, 'D', ally) === false && w.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'target'), '对友军放：失败（target）');
  foe.x = foe.px = me.x + 700; foe.z = foe.pz = me.z; w.events.length = 0; ok(cmd(w, me, 'D', foe) === false && w.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'range'), '700 外：失败（range）');
  foe.x = foe.px = me.x + 500; w.events.length = 0; const hp0 = foe.hp; const total = sumCalc(r, 'TooltipTrueDamageCalculation', me.level);
  ok(cmd(w, me, 'D', foe) === true, `500 内施放成功（${me.level} 级总伤 ${total}）`);
  const ticks: number[] = []; const t0 = w.time; let sum = 0;
  for (let i = 0; i < 30 * 6; i++) { w.step(1 / 30, () => {}); for (const e of w.events) if (e.t === 'damage' && (e as any).slot === 'SummonerDot') { ticks.push(+(w.time - t0).toFixed(2)); sum += (e as any).amount; } w.events.length = 0; }
  ok(ticks.length === 5 && near(ticks[0], 0.25, 0.04) && near(ticks[4] - ticks[0], 4, 0.05), `5 跳，时刻 ${ticks.join(' / ')}s（第一跳 ≈0.25 非 wad，之后每秒）`);
  ok(near(sum, total, 0.01), `点燃伤害事件合计 ${sum.toFixed(2)}（期望 ${total} 真实伤害；同期血量 ${hp0.toFixed(1)} → ${foe.hp.toFixed(1)}，差额是自然回复）`);
  const { w: w2, me: m2, foe: f2, S: S2 } = arena('SummonerDot', null); freeze(f2); f2.x = f2.px = m2.x + 400; f2.z = f2.pz = m2.z; cmd(w2, m2, 'D', f2); run(w2, 0.1);
  ok(near(w2.items!.modifyHeal(f2, 100, f2, 'spell'), 60, 0.01), `点燃期间对方受治疗 100 → ${w2.items!.modifyHeal(f2, 100, f2, 'spell').toFixed(1)}（重伤 40%）`);
  const st = S2.get(m2, 'D')!; st.cd = 0; st.ammo = 1; cmd(w2, m2, 'D', f2); ok(S2.dots.filter(d => d.t === f2).length === 1 && S2.dots[0].left === 5, '再次点燃同一目标：覆盖刷新，不叠加（非 wad：wiki）');
  run(w2, 5.5); ok(near(w2.items!.modifyHeal(f2, 100, f2, 'spell'), 100, 0.01), '5 秒后重伤消失'); void S; }
{ const { w, me, foe, S } = arena('SummonerDot', null, { foeLoadout: ['SummonerBoost', null] }); freeze(foe); foe.x = foe.px = me.x + 400; foe.z = foe.pz = me.z;
  cmd(w, me, 'D', foe); run(w, 1.3); const hpA = foe.hp; ok(w.summoners!.cast(foe, 'D', null) === true && S.dots.length === 0, '对方放净化：点燃持续伤害清掉（非 wad：wiki Cleanse）');
  run(w, 4); ok(near(foe.hp, hpA, 0.01) || foe.hp > hpA, `之后不再掉血（${hpA.toFixed(1)} → ${foe.hp.toFixed(1)}，只有自然回复）`);
  void w.items; }

console.log('— 虚弱 SummonerExhaust —');
{ const r = R('SummonerExhaust'); ok(r.cooldown === 240 && r.modeOverrides?.cooldown?.ARAM === 290 && r.castRange === 650 && r.dataValues.Slow === 40 && r.dataValues.DamageReduction === 35 && r.dataValues.DebuffDuration === 3, `bin：冷却 ${r.cooldown}（ARAM ${r.modeOverrides?.cooldown?.ARAM}）、射程 ${r.castRange}、减速 ${r.dataValues.Slow}%、减伤 ${r.dataValues.DamageReduction}%、${r.dataValues.DebuffDuration}s`);
  const { w, me, foe } = arena('SummonerExhaust', null); freeze(foe); foe.x = foe.px = me.x + 600; foe.z = foe.pz = me.z; const ms0 = foe.moveSpeed;
  const hpA = me.hp; w.damage(foe, me, 100, 'true'); const base = hpA - me.hp;
  ok(cmd(w, me, 'D', foe) === true, '600 内施放成功');
  w.step(1 / 30, () => {}); ok(near(foe.moveSpeed, ms0 * 0.6, 1), `对方移速 ${ms0.toFixed(0)} → ${foe.moveSpeed.toFixed(0)}（−40%）`);
  const hpB = me.hp; w.damage(foe, me, 100, 'true'); ok(near(hpB - me.hp, base * 0.65, 0.01), `对方造成的 100 真实伤害：${base.toFixed(1)} → ${(hpB - me.hp).toFixed(1)}（×0.65）`);
  const hpC = foe.hp; w.damage(me, foe, 100, 'true'); ok(near(hpC - foe.hp, 100, 0.01), '我对它造成的伤害不受影响');
  run(w, 3.1); const hpD = me.hp; w.damage(foe, me, 100, 'true'); ok(near(hpD - me.hp, base, 0.01) && near(foe.moveSpeed, ms0, 1), '3 秒后减伤和减速都消失'); }
{ const { w, me, foe } = arena('SummonerExhaust', null, { foeLoadout: ['SummonerBoost', null] }); freeze(foe); foe.x = foe.px = me.x + 600; foe.z = foe.pz = me.z; cmd(w, me, 'D', foe); w.step(1 / 30, () => {});
  w.summoners!.cast(foe, 'D', null); const hpB = me.hp; w.damage(foe, me, 100, 'true'); ok(near(hpB - me.hp, 100, 0.01) && !foe.buffs.some(b => b.data?.summoner === 'SummonerExhaust'), '对方放净化：虚弱的减伤和减速都清掉（非 wad：wiki Cleanse）'); }

console.log('— 电脑使用（ai: true，非真人座位）—');
{ const { w, me, foe, S } = arena('SummonerDot', 'SummonerExhaust', { ai: true, meHuman: false }); freeze(foe); foe.x = foe.px = me.x + 400; foe.z = foe.pz = me.z; foe.hp = 60; run(w, 0.2);
  ok(S.get(me, 'D')!.casts === 1, `敌人残血（60 ≤ 总伤）且在 600 内：电脑放点燃（${S.get(me, 'D')!.casts} 次）`); }
{ const { w, me, ally, foe, S } = arena(null, 'SummonerExhaust', { ai: true, meHuman: false }); freeze(ally); foe.x = foe.px = me.x + 400; foe.z = foe.pz = me.z; ally.x = ally.px = foe.x + 100; ally.z = ally.pz = foe.z; ally.hp = ally.maxHp * 0.3;
  foe.target = ally; foe.champAggroAt = w.time; run(w, 0.1); ok(S.get(me, 'F')!.casts === 1, '敌人正在打残血友军：电脑放虚弱'); }
{ const { w, me, foe, S } = arena('SummonerDot', 'SummonerExhaust', { ai: false, meHuman: false }); foe.x = foe.px = me.x + 400; foe.z = foe.pz = me.z; foe.hp = 60; run(w, 0.3); ok(S.get(me, 'D')!.casts === 0 && S.get(me, 'F')!.casts === 0, 'ai:false：电脑不放'); }
done();
