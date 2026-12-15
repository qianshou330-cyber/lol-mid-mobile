/** gap 召唤师技能 B4 自检（node / tsx）：雪球 / 标记。投射、命中伤害、标记 3 秒、二段冲刺、冷却与返还、不能放、电脑使用。
 *  用法：npx tsx tools/sim/summoners_b4_check.ts —— 全部通过才退出 0 */
import { ok, done, near, run, cmd, arena, EXT, freeze } from './sumTestKit';
import type { World, Unit } from '../../src/game/sim/world';
const R = EXT.spells.SummonerSnowball, F = EXT.sub!.SnowballFollowupCast;
const fx = (w: World, ev: string) => w.events.filter(e => e.t === 'summonerFx' && (e as any).ev === ev);
const dmgBy = (w: World, t: Unit) => w.events.filter(e => e.t === 'damage' && e.u === t && (e as any).slot === 'SummonerSnowball').map(e => (e as any).amount as number);
function setup(dist = 1000, opts: { ai?: boolean; meHuman?: boolean } = {}) {
  const a = arena('SummonerFlash', 'SummonerSnowball', opts); const { w, me, ally, foe } = a; freeze(foe); freeze(ally); ally.x = ally.px = me.x; ally.z = ally.pz = me.z - 600;
  foe.x = foe.px = me.x + dist; foe.z = foe.pz = me.z; if (opts.meHuman !== false) freeze(me); w.events.length = 0; return { ...a, s: a.S.get(me, 'F')! };
}
console.log('— bin 读数 —');
ok(R.cooldown === 80 && R.castRange === 1600 && R.missileSpeed === 1200 && R.lineWidth === 50 && R.dataValues.BaseDamage === 10 && R.dataValues.PerLevelDamage === 5 && R.dataValues.MarkDuration === 3 && R.dataValues.CDRefundPerc === 0.25 && R.gameModes!.includes('ARAM') && !R.gameModes!.includes('CLASSIC'),
  `SummonerSnowball：冷却 ${R.cooldown}、射程 ${R.castRange}、速度 ${R.missileSpeed}、宽 ${R.lineWidth}、伤害 ${R.dataValues.BaseDamage}+${R.dataValues.PerLevelDamage}×等级、标记 ${R.dataValues.MarkDuration}s、返还 ${R.dataValues.CDRefundPerc}、开放 ARAM 不开放 CLASSIC`);
ok(F.cantCastWhileRooted === true, 'SnowballFollowupCast：cantCastWhileRooted（冲刺定身不能放）');
{ const { me, S } = arena('SummonerFlash', 'SummonerSnowball', { map: 'map11' }); ok(!S.get(me, 'F'), '峡谷装配雪球：F 格为空（bin mGameModes 无 CLASSIC）'); }

console.log('— 投掷 / 命中 / 标记 —');
{ const { w, me, foe, s } = setup(1000); ok(near(s.maxCd, 80 * 100 / 170, 0.01), `大乱斗冷却上限 ${s.maxCd.toFixed(2)}（80 × 100/170，大乱斗 +70 召唤师急速；wiki 写 48，见 README）`);
  ok(cmd(w, me, 'F', null, foe.x, foe.z) === true, '朝敌方英雄方向扔：成功'); const hp0 = foe.hp;
  run(w, 0.5); ok(fx(w, 'hit').length === 0, '0.5 秒：雪球还在飞（1000 距离 / 1200 速度）');
  run(w, 0.4); const d = dmgBy(w, foe); const tHit = w.time;
  ok(fx(w, 'hit').length === 1 && d.length === 1 && near(d[0], 10 + 5 * me.level, 1e-6), `命中：真实伤害 ${d[0]}（10 + 5 × ${me.level} 级；大乱斗开局 3 级）`); void hp0;
  ok(w.summoners!.marks.get(me)?.t === foe && s.tier === 1 && s.cd > 1e8, '命中后：标记敌人、按钮切到二段（档位 1）、标记窗口里不计冷却');
  ok(foe.revealUntil >= w.time + 2, `标记给真实视野（剩 ${(foe.revealUntil - w.time).toFixed(2)} 秒）`);
  w.summoners!.clearSummonerDebuffs(foe); ok(w.summoners!.marks.has(me), '净化（clearSummonerDebuffs）不移除标记（wiki）');
  run(w, 2.0); ok(!fx(w, 'expire').length && w.summoners!.marks.has(me), '标记 2.x 秒：还在');
  let k = 0; while (!fx(w, 'expire').length && k++ < 60) w.step(1 / 30, () => {}); ok(near(w.time - tHit, 3, 0.15) && fx(w, 'expire').length === 1 && !w.summoners!.marks.has(me) && s.tier === 0 && near(s.cd, s.maxCd, 0.05), `命中后约 3 秒（${(w.time - tHit).toFixed(2)}）不冲：标记结束、档位回 0、这时才进完整冷却 ${s.cd.toFixed(2)}`); }
{ const { w, me, foe, s } = setup(1000); foe.x = foe.px = me.x; foe.z = foe.pz = me.z + 1000; cmd(w, me, 'F', null, me.x + 1000, me.z); run(w, 1.6);
  ok(fx(w, 'miss').length === 1 && !w.summoners!.marks.has(me) && near(s.cd, s.maxCd - 1.6, 0.1), `没打中：发 miss，冷却从施放算（${s.cd.toFixed(2)}）`); }
{ const { w, me, ally, foe } = setup(1000); ally.x = ally.px = me.x + 500; ally.z = ally.pz = me.z; cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1); ok(fx(w, 'hit').length === 1 && (fx(w, 'hit')[0] as any).target === foe, '队友挡在中间：穿过队友，命中敌人'); }
{ const { w, me, foe } = setup(1500); const n0 = w.units.length; (w as any).spawnMinion(200, 'melee'); const mn = w.units.length > n0 ? w.units[w.units.length - 1] : undefined; // 测试里借私有接口放一个小兵
  if (mn) { freeze(mn); mn.x = mn.px = me.x + 600; mn.z = mn.pz = me.z; cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1); ok(w.summoners!.marks.get(me)?.t === mn && dmgBy(w, foe).length === 0, '敌方小兵挡在中间：命中小兵、标记小兵（wiki：第一个敌方单位）'); }
  else ok(false, '放不出测试小兵'); }
{ const { w, me, foe } = setup(1000); w.walls.push({ team: 200, x1: me.x + 500, z1: me.z - 300, x2: me.x + 500, z2: me.z + 300, until: w.time + 5 } as any); cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1);
  ok(fx(w, 'hit').length === 1, '敌方风墙：不挡雪球（wiki）'); }

console.log('— 二段冲刺 —');
{ const { w, me, foe, s } = setup(1200); cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1.1); ok(w.summoners!.marks.has(me), '命中标记'); const t0 = w.time; const x0 = me.x;
  ok(cmd(w, me, 'D', null, me.x - 300, me.z) === true, '标记期间别的召唤师技能照常（闪现）'); w.events.length = 0;
  foe.x += 200; foe.px = foe.x; // 目标走开：冲刺追踪
  ok(cmd(w, me, 'F', foe) === true && fx(w, 'dash').length === 1 && !me.targetable, '二段：开始冲刺，冲刺中不可选中');
  ok(cmd(w, me, 'D', null, me.x, me.z) === false, '冲刺中不能放别的召唤师技能（busy）');
  let steps = 0; while (!fx(w, 'arrive').length && steps < 90) { w.step(1 / 30, () => {}); steps++; }
  const dist = 1200 + 200 + 300 - (me.radius + foe.radius); const dd = dmgBy(w, foe);
  ok(fx(w, 'arrive').length === 1 && Math.abs(steps / 30 - dist / 2500) < 0.08, `追到目标新位置：${(steps / 30).toFixed(2)} 秒（约 ${dist.toFixed(0)} / 2500 = ${(dist / 2500).toFixed(2)}）`);
  ok(dd.length === 1 && near(dd[0], 10 + 5 * me.level, 1e-6) && me.targetable && me.target === foe, `到达：再打 ${dd[0]} 真实伤害、恢复可选中、普攻目标 = 被标记的敌人`);
  ok(near(s.cd, s.maxCd * 0.75, 0.05) && s.tier === 0, `冲刺结束后进冷却并返还 25%：${s.cd.toFixed(2)} = ${s.maxCd.toFixed(2)} × 0.75`); void t0; void x0; }
{ const { w, me, foe } = setup(1000); cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1); w.addBuff(me, { kind: 'root', until: w.time + 1, amount: 0 }); w.events.length = 0;
  ok(cmd(w, me, 'F', foe) === false && w.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'rooted'), '被定身：冲刺放不出（rooted；扔可以，bin cantCastWhileRooted 只在二段）'); }
{ const { w, me, foe } = setup(1000); w.addBuff(me, { kind: 'root', until: w.time + 1, amount: 0 }); ok(cmd(w, me, 'F', null, foe.x, foe.z) === true, '被定身：可以扔（bin SummonerSnowball cantCastWhileRooted = false）'); }
{ const { w, me, foe, s } = setup(1000); cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1); foe.hp = 0; foe.alive = false; run(w, 0.05);
  ok(!w.summoners!.marks.has(me) && near(s.cd, s.maxCd, 0.1), '标记期间目标死亡：标记结束、进完整冷却'); }
{ const { w, me, foe } = setup(1000); me.level = 18; cmd(w, me, 'F', null, foe.x, foe.z); run(w, 1); ok(near(dmgBy(w, foe)[0], 100, 1e-6), `18 级伤害 ${dmgBy(w, foe)[0]}（wiki 100）`); }

console.log('— 电脑使用 —');
{ const { w, me, foe, s } = setup(1100, { meHuman: false, ai: true }); me.path = []; run(w, 0.1);
  ok(s.casts === 1, `电脑：可见敌方英雄在射程 85% 内、直线没遮挡 → 扔（casts ${s.casts}）`);
  foe.hp = foe.maxHp * 0.3; run(w, 1.2); ok(fx(w, 'dash').length === 1 || fx(w, 'arrive').length === 1, '命中后目标血量低于自己 / 50% → 电脑冲刺'); }
{ const { w, me, s } = setup(1100, { meHuman: false, ai: false }); me.path = []; run(w, 0.3); ok(s.casts === 0, 'ai:false：电脑不扔'); }
done();
