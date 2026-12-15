/** gap 召唤师技能 B5 自检（node / tsx）：电脑使用规则的修正——传送引导 / 飞行中电脑不再尝试别的召唤师技能；雪球被定身时电脑二段冲刺不重试；
 *  以及电脑规则整体的「不刷失败事件」约束。用法：npx tsx tools/sim/summoners_b5_check.ts —— 全部通过才退出 0 */
import { ok, done, run, freeze, build, def, arena } from './sumTestKit';
import type { World, Unit } from '../../src/game/sim/world';
const fails = (w: World) => w.events.filter(e => e.t === 'summonerFail') as any[];
const casts = (w: World, spell?: string) => w.events.filter(e => e.t === 'summoner' && (!spell || (e as any).spell === spell)) as any[];
const fx = (w: World, ev: string) => w.events.filter(e => e.t === 'summonerFx' && (e as any).ev === ev);

console.log('— 传送中电脑不放别的（修 B4 统计里的「闪现:busy 5」）—');
function rift() {
  const w = build('map11'); w.nextWaveAt = 1e9; w.spawnQueue = [];
  const me = w.addChampion(def('Garen'), 100, 0, false); me.ai.role = 'top'; const foe = w.addChampion(def('Darius'), 200, 0); foe.ai.role = 'top';
  w.configureSummoners({ loadout: { 0: ['SummonerFlash', 'SummonerTeleport'] }, ai: true }); w.step(1 / 30, () => {}); freeze(foe);
  const home = w.shrine[100]; me.x = me.px = home.x + 300; me.z = me.pz = home.z + 300; me.path = []; me.target = null;
  const tw = w.units.filter(t => t.kind === 'turret' && t.team === 100 && t.sub !== 'shrine' && t.laneName === 'top').sort((a, b) => Math.hypot(b.x - home.x, b.z - home.z) - Math.hypot(a.x - home.x, a.z - home.z))[0];
  foe.x = foe.px = me.x + 250; foe.z = foe.pz = me.z; w.events.length = 0; return { w, me, foe, tw, S: w.summoners! };
}
{ const { w, me, foe, tw, S } = rift(); ok(S.cast(me, 'F', tw), '先放传送（引导开始）'); me.hp = me.maxHp * 0.15; run(w, 2.5);
  ok(S.tps.has(me) && casts(w, 'SummonerFlash').length === 0 && fails(w).length === 0, `引导中残血且敌英雄贴脸：电脑不闪现、不产生失败事件（闪现 ${casts(w, 'SummonerFlash').length} 次、失败 ${fails(w).length} 次）`); void foe; }
{ const { w, me, tw, S } = rift(); S.cast(me, 'F', tw); me.hp = me.maxHp * 0.15; run(w, 3.1); ok(S.tps.get(me)?.phase === 'travel', '飞行阶段开始'); run(w, 1);
  ok(casts(w, 'SummonerFlash').length === 0 && fails(w).length === 0, `飞行中同样不放（失败 ${fails(w).length}）`); }
{ const { w, me, S } = rift(); me.hp = me.maxHp * 0.15; run(w, 0.3); ok(casts(w, 'SummonerFlash').length === 1, `对照：没在传送时，残血被贴脸电脑会闪现（${casts(w, 'SummonerFlash').length} 次）`); void S; }
{ const { w, me, tw, S } = rift(); S.cast(me, 'F', tw); me.hp = me.maxHp * 0.15; run(w, 12); const arr = fx(w, 'arrive').length; me.hp = me.maxHp * 0.15; w.events.length = 0; run(w, 0.3);
  ok(arr === 1 && !S.tps.has(me), '传送结束后电脑照常可以放别的（到达事件 1 次、tps 已清）'); }

console.log('— 被位移（u.dash）中电脑不重试闪现（修峡谷统计里剩下的「闪现:busy 5」：布隆 331 秒被位移时每步重试）—');
{ const { w, me, foe } = rift(); void foe; me.hp = me.maxHp * 0.15; me.dash = { tx: me.x + 400, tz: me.z, speed: 300 }; w.events.length = 0; run(w, 0.5);
  ok(!!me.dash && casts(w, 'SummonerFlash').length === 0 && fails(w).length === 0, `u.dash 期间：电脑不闪现、不刷 busy（失败 ${fails(w).length}）`);
  me.dash = null; run(w, 0.2); ok(casts(w, 'SummonerFlash').length === 1, '位移结束后电脑照常闪现'); }

console.log('— 雪球被定身时电脑二段不重试（修 B4 统计里的「雪球:rooted 17 / 31」）—');
function snow() {
  const a = arena('SummonerFlash', 'SummonerSnowball', { ai: true, meHuman: false }); const { w, me, ally, foe } = a; freeze(foe); freeze(ally);
  ally.x = ally.px = me.x; ally.z = ally.pz = me.z - 800; foe.x = foe.px = me.x + 900; foe.z = foe.pz = me.z; foe.hp = foe.maxHp * 0.3; w.events.length = 0; return { ...a, s: a.S.get(me, 'F')! };
}
{ const { w, me, foe, s, S } = snow(); let k = 0; while (!S.marks.has(me) && k++ < 60) w.step(1 / 30, () => {}); // 电脑自己扔出并命中
  ok(S.marks.has(me) || fx(w, 'dash').length > 0, '电脑自己扔出雪球并命中（或已冲刺）'); }
{ const { w, me, foe, s, S } = snow();
  // 只借 S.cast 扔、关电脑造出标记，再开电脑 + 定身，避免电脑在中途冲出去
  const x = foe.x, z = foe.z; S.aiOn = false; S.cast(me, 'F', null, x, z); run(w, 0.9); ok(S.marks.has(me) && S.marks.get(me)!.phase === 'mark', '手动扔出并命中（电脑暂关，只为造出标记）');
  S.aiOn = true; w.addBuff(me, { kind: 'root', until: w.time + 1.5, amount: 0 }); w.events.length = 0; run(w, 1.4);
  ok(fails(w).length === 0 && fx(w, 'dash').length === 0 && S.marks.get(me)?.phase === 'mark', `定身 1.4 秒里：电脑不重试冲刺（失败 ${fails(w).length}）、没冲、标记还在`);
  run(w, 0.3); ok(fx(w, 'dash').length === 1 || fx(w, 'arrive').length === 1, '定身解除（窗口内）后电脑冲刺'); void s; }
{ const { w, me, foe, S } = snow(); S.aiOn = false; S.cast(me, 'F', null, foe.x, foe.z); run(w, 0.9); S.aiOn = true; w.addBuff(me, { kind: 'stun', until: w.time + 5, amount: 0 }); w.events.length = 0; run(w, 2.5);
  const mid = fails(w).length === 0 && fx(w, 'dash').length === 0; run(w, 0.6);
  ok(mid && fails(w).length === 0 && fx(w, 'dash').length === 0 && fx(w, 'expire').length === 1 && !S.marks.has(me), `眩晕盖住整个标记窗口：不冲、不刷失败（失败 ${fails(w).length}），3 秒窗口结束标记过期（expire ${fx(w, 'expire').length}）`); }

console.log('— ai:false / 玩家不受影响 —');
{ const { w, me, S } = snow(); S.aiOn = false; run(w, 2); ok(casts(w).length === 0, 'ai:false：电脑什么都不放'); }
{ const a = arena('SummonerFlash', 'SummonerSnowball', { ai: true, meHuman: true }); const { w, me, foe, S } = a; freeze(foe); freeze(me); foe.x = foe.px = me.x + 900; foe.z = foe.pz = me.z; w.events.length = 0; run(w, 1); ok(casts(w).length === 0, '玩家座位（controlled）：电脑规则不替玩家放'); void S; }
done();
