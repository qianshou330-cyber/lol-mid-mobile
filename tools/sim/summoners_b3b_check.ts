/** gap 召唤师技能 B3b 自检（node / tsx）：传送。只在峡谷；3 秒引导、飞行、落点、冷却在飞行结束后开始、10 分钟升级、打断、电脑使用。
 *  用法：npx tsx tools/sim/summoners_b3b_check.ts —— 全部通过才退出 0 */
import { ok, done, near, build, def, cmd, run, freeze, EXT, arena } from './sumTestKit';
import type { Unit, World } from '../../src/game/sim/world';
import { sumCalc } from '../../src/game/sim/summoners';
const R = EXT.spells.SummonerTeleport, U = EXT.sub!.S12_SummonerTeleportUpgrade;
function rift(opts: { human?: boolean; ai?: boolean } = {}) {
  const w = build('map11'); w.nextWaveAt = 1e9; w.spawnQueue = [];
  const me = w.addChampion(def('Garen'), 100, 0, opts.human !== false); me.ai.role = 'top'; const foe = w.addChampion(def('Darius'), 200, 0); foe.ai.role = 'top';
  w.configureSummoners({ loadout: { 0: ['SummonerFlash', 'SummonerTeleport'] }, ai: opts.ai ?? false }); w.step(1 / 30, () => {}); freeze(foe);
  const home = w.shrine[100]; me.x = me.px = home.x + 300; me.z = me.pz = home.z + 300; me.path = []; me.target = null; w.events.length = 0;
  const S = w.summoners!; return { w, me, foe, S, s: S.get(me, 'F')! };
}
const allyTurret = (w: World, lane: string) => w.units.filter(t => t.kind === 'turret' && t.team === 100 && t.sub !== 'shrine' && t.laneName === lane).sort((a, b) => Math.hypot(b.x - w.shrine[100].x, b.z - w.shrine[100].z) - Math.hypot(a.x - w.shrine[100].x, a.z - w.shrine[100].z))[0];
const fx = (w: World, ev: string) => w.events.filter(e => e.t === 'summonerFx' && (e as any).ev === ev);

console.log('— bin 读数 —');
ok(R.cooldown === 300 && R.dataValues.ChannelDuration === 3 && R.dataValues.TravelSpeed === 1000 && R.dataValues.MaxTravelTime === 8 && R.dataValues.UpgradeMinute === 10 && R.cantCastWhileRooted === true && !R.gameModes!.includes('ARAM') && R.gameModes!.includes('CLASSIC'),
  `SummonerTeleport：冷却 ${R.cooldown}、引导 ${R.dataValues.ChannelDuration}s、飞行速度 ${R.dataValues.TravelSpeed}、最长 ${R.dataValues.MaxTravelTime}s、升级 ${R.dataValues.UpgradeMinute} 分钟、定身不能放、开放模式含 CLASSIC 不含 ARAM`);
ok(U.dataValues.TravelSpeed === 4500 && U.dataValues.MaxTravelTime === 7 && U.dataValues.MSAmount === 0.5 && U.dataValues.MSDuration === 4 && near(sumCalc(U, 'UpgradedCooldown', 1), 330) && near(sumCalc(U, 'UpgradedCooldown', 9), 250) && near(sumCalc(U, 'UpgradedCooldown', 10), 240) && near(sumCalc(U, 'UpgradedCooldown', 18), 240),
  `S12_SummonerTeleportUpgrade：速度 ${U.dataValues.TravelSpeed}、最长 ${U.dataValues.MaxTravelTime}s、加速 ${U.dataValues.MSAmount}×${U.dataValues.MSDuration}s、冷却 1/9/10/18 级 = ${[1, 9, 10, 18].map(l => sumCalc(U, 'UpgradedCooldown', l)).join('/')}（wiki 330–240）`);

console.log('— 大乱斗不开放 —');
{ const { me, S } = arena('SummonerFlash', 'SummonerTeleport'); ok(!S.get(me, 'F') && !!S.get(me, 'D'), '大乱斗装配传送：F 格为空（bin mGameModes 无 ARAM），闪现照常'); }

console.log('— 峡谷：引导 3 秒 → 飞行 → 到达 —');
{ const { w, me, foe, S, s } = rift(); const tw = allyTurret(w, 'top'); const x0 = me.x, z0 = me.z;
  ok(cmd(w, me, 'F', foe) === false, '对敌方英雄放：失败（target）');
  const et = w.units.find(t => t.kind === 'turret' && t.team === 200 && t.sub !== 'shrine')!; w.events.length = 0; ok(cmd(w, me, 'F', et) === false && w.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'target'), '对敌方防御塔放：失败（target）');
  ok(cmd(w, me, 'F', w.shrine[100]) === false, '对己方泉水塔放：失败（非 wad：只认防御塔）');
  w.events.length = 0; ok(cmd(w, me, 'F', tw) === true && fx(w, 'channel').length === 1, `对己方上路外塔放：成功，开始引导（塔 ${Math.round(Math.hypot(tw.x - x0, tw.z - z0))} 远）`);
  ok(s.cd > 1e8, '引导中不计冷却（bin mDoesNotConsumeCooldown）');
  ok(cmd(w, me, 'D', null, me.x + 400, me.z) === false, '引导中不能放别的召唤师技能（busy，推断）');
  w.cmdMove?.(me, me.x - 500, me.z); run(w, 2.9); ok(near(me.x, x0, 0.01) && near(me.z, z0, 0.01) && fx(w, 'travel').length === 0, '2.9 秒：原地不动（移动指令无效），还没起飞');
  run(w, 0.15); const trv = fx(w, 'travel'); ok(trv.length === 1 && !me.targetable, '3 秒：起飞，飞行中不可选中');
  const st = S.tps.get(me)!; const d = Math.hypot(st.tx - x0, st.tz - z0); const expT = Math.min(8, Math.max(0.5, d / 1000));
  ok(near(st.travel, expT, 0.001), `飞行时间 ${st.travel.toFixed(3)}s（距离 ${d.toFixed(0)} / 1000，夹在 [0.5, 8]）`);
  run(w, st.travel + 0.1); const arr = fx(w, 'arrive');
  ok(arr.length === 1 && me.targetable && Math.hypot(me.x - tw.x, me.z - tw.z) < me.radius + tw.radius + 60, `到达塔旁（离塔 ${Math.hypot(me.x - tw.x, me.z - tw.z).toFixed(0)}），恢复可选中`);
  ok(near(s.cd, 300, 0.2) && near(s.maxCd, 300), `到达后才进冷却：${s.cd.toFixed(2)} / ${s.maxCd}（峡谷 300，无急速）`);
  ok(!me.buffs.some(b => b.data?.summoner === 'SummonerTeleport'), '升级前到达不加速（wiki：只有升级版给）'); }

console.log('— 不能放 / 打断 —');
{ const { w, me, s } = rift(); const tw = allyTurret(w, 'top'); w.addBuff(me, { kind: 'root', until: w.time + 1, amount: 0 }); ok(cmd(w, me, 'F', tw) === false, '被定身：放不出（bin cantCastWhileRooted）'); void s; }
{ const { w, me, foe, s } = rift(); const tw = allyTurret(w, 'top'); const x0 = me.x; cmd(w, me, 'F', tw); run(w, 1); w.events.length = 0; w.addBuff(me, { kind: 'stun', until: w.time + 0.5, amount: 0, src: foe }); run(w, 0.1);
  ok(fx(w, 'interrupt').length === 1 && (fx(w, 'interrupt')[0] as any).reason === 'stun' && near(me.x, x0, 0.01), '引导 1 秒时被眩晕：打断，原地不动');
  ok(near(s.cd, 300, 0.2), `打断后进完整冷却 ${s.cd.toFixed(1)}（推断，见 config _src_interrupt）`); }
{ const { w, me } = rift(); const mn = w.units.find(u => u.kind === 'minion' && u.team === 100); void mn;
  const tw = allyTurret(w, 'mid'); const tgt = tw; cmd(w, me, 'F', tgt); const dest = [w.summoners!.tps.get(me)!.tx, w.summoners!.tps.get(me)!.tz]; run(w, 1); tgt.hp = 0; (tgt as Unit).alive = false; run(w, 12);
  ok(near(me.x, dest[0], 0.5) && near(me.z, dest[1], 0.5), '引导中目标被摧毁：不取消，照样到施放时的落点（非 wad：wiki）'); }

console.log('— 10 分钟升级 —');
{ const { w, me, s } = rift(); s.cd = 1; w.time = 600 - 0.05; run(w, 0.1);
  ok(s.tier === 1 && near(s.cd, 2, 0.05), `10:00 升级：图标档位 ${s.tier}、冷却 1 → ${s.cd.toFixed(2)}（wiki：升级时 2 秒冷却）`);
  ok(near(s.maxCd, 330), `1 级升级版冷却上限 ${s.maxCd}（bin 330）`);
  me.level = 10; s.cd = 0; run(w, 0.05); ok(near(s.maxCd, 240), `10 级 ${s.maxCd}（bin 240）`);
  const tw = allyTurret(w, 'top'); w.events.length = 0; cmd(w, me, 'F', tw); run(w, 3.05); const st = w.summoners!.tps.get(me)!; const d = Math.hypot(st.tx - st.fx, st.tz - st.fz);
  ok(near(st.travel, Math.min(7, Math.max(0.5, d / 4500)), 0.001), `升级版飞行 ${st.travel.toFixed(3)}s（距离 ${d.toFixed(0)} / 4500，上限 7）`);
  const ms0 = me.moveSpeed; run(w, st.travel + 0.05); w.step(1 / 30, () => {});
  const tb = me.buffs.find(b => b.data?.summoner === 'SummonerTeleport'); console.log('   buff', tb && { kind: tb.kind, amount: tb.amount, left: +(tb.until - w.time).toFixed(3) });
  ok(!!tb && near(tb.amount, 0.5) && near(tb.until - w.time, 4, 0.15) && me.moveSpeed > ms0 * 1.4, `到达加速 50% × 4 秒（bin 升级版；移速 ${ms0.toFixed(0)} → ${me.moveSpeed.toFixed(0)}）`);
  ok(near(s.cd, 240, 0.2), `到达后冷却 ${s.cd.toFixed(1)}（10 级升级版 240）`);
}
{ const { w, s } = rift(); s.cd = 299; w.time = 600 - 0.05; run(w, 0.1); ok(near(s.cd, 299, 0.2), `升级时当前冷却 299 ≤ 上限 330：保持（${s.cd.toFixed(1)}）`); }

console.log('— 电脑使用 —');
{ const { w, me, s } = rift({ human: false, ai: true }); me.ai.lane = 'top'; w.time = 100; run(w, 0.1);
  const st = w.summoners!.tps.get(me); ok(!!st && st.t === allyTurret(w, 'top'), `泉水附近满血、开局 90 秒后：电脑传送到本路最前的防御塔（${st ? 'OK' : '没放'}）`); void s; }
{ const { w, me, s } = rift({ human: false, ai: false }); me.ai.lane = 'top'; w.time = 100; run(w, 0.3); ok(!w.summoners!.tps.has(me) && s.casts === 0, 'ai:false：电脑不放'); }
done();
