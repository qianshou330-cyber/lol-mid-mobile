/** gap 召唤师技能 B6 自检（node / tsx）：玩家 D/F 的放法分类、落点 / 单位解析、范围指示形状、手机点按自动目标、失败提示、界面函数不改世界。
 *  界面（gameApp 键盘 / touchHud 拖动）只调这里测的纯函数，再走 order('summoner') 指令队列；这里用同一条 execCommand 路径验证。
 *  用法：npx tsx tools/sim/summoners_b6_check.ts —— 全部通过才退出 0 */
import fs from 'node:fs';
import { ok, done, near, run, cmd, arena, EXT, freeze } from './sumTestKit';
import { sumAimKind, sumAimRange, sumPick, sumShape, sumAutoTarget, sumAutoPoint, sumUnitCandidates, sumFailTip } from '../../src/ui/summonerAim';
import type { World, Unit } from '../../src/game/sim/world';

const AIM: Record<string, string> = { SummonerSmite: 'unit', SummonerFlash: 'point', SummonerHeal: 'self', SummonerBarrier: 'self', SummonerBoost: 'self', SummonerHaste: 'self', SummonerDot: 'unit', SummonerExhaust: 'unit', SummonerSnowball: 'dir', SummonerTeleport: 'unit' };
const snap = (w: World) => JSON.stringify([w.time, w.units.map(u => [u.id, u.x, u.z, u.hp, u.path.length, u.target?.id ?? null]), w.events.length, [...w.summoners!.marks.keys()].length]);
const setup = (D: string, F: string, o: { map?: 'map11' | 'map12' } = {}) => { const a = arena(D, F, o); freeze(a.me); freeze(a.ally); freeze(a.foe); a.w.events.length = 0; return { ...a, d: a.S.get(a.me, 'D')!, f: a.S.get(a.me, 'F')! }; };

console.log('— 配置：10 个技能都有 aim 分类 —');
{ const cfg = JSON.parse(fs.readFileSync('config/summoners.json', 'utf8')); const names = Object.keys(AIM);
  ok(names.every(n => cfg.spells[n]?.aim === AIM[n]), `config/summoners.json 10 个技能 aim 与设计一致（${names.map(n => `${n.replace('Summoner', '')}=${AIM[n]}`).join(' ')}）`);
  ok(Object.keys(cfg.spells).length === 10, `spells 共 ${Object.keys(cfg.spells).length} 项，没有漏分类的`); }
for (const [sp, kind] of Object.entries(AIM)) { const { w, me, d, f } = setup(sp === 'SummonerFlash' ? 'SummonerHeal' : sp, 'SummonerFlash', { map: sp === 'SummonerSmite' || sp === 'SummonerTeleport' ? 'map11' : 'map12' }); const st = sp === 'SummonerFlash' ? f : d; ok(!!st && sumAimKind(w, me, st) === kind, `${sp} → 分类 ${st ? sumAimKind(w, me, st) : '没装上'}（应为 ${kind}）`); }

console.log('— 范围 / 指示形状 —');
{ const { w, me, f } = setup('SummonerHeal', 'SummonerFlash'); const r = sumAimRange(f); ok(r === (EXT.spells.SummonerFlash.effectAmount?.[0] ?? 400) && r === 400, `闪现射程 ${r}（bin mEffectAmount[0] = 400）`);
  const near1 = sumShape(me, f, 'point', me.x + 200, me.z), far = sumShape(me, f, 'point', me.x + 900, me.z + 0);
  ok(near(near1.ax, me.x + 200, 1e-6) && near(far.ax, me.x + 400, 1e-6) && far.range === 400, '点类：射程内原样，射程外钳到 400（指示点不画出范围圈）');
  ok(far.width === 0, '闪现指示不画宽度'); }
{ const { w, me, f } = setup('SummonerHeal', 'SummonerSnowball'); const r = sumAimRange(f); const s = sumShape(me, f, 'dir', me.x, me.z + 300);
  ok(r === 1600 && s.width === 50 && near(s.az, me.z + 1600, 1e-6) && near(s.ax, me.x, 1e-6), `雪球：射程 ${r}、线宽 ${s.width}、方向类固定画满射程（${s.az - me.z}）`); }
{ const { w, me, d } = setup('SummonerTeleport', 'SummonerFlash', { map: 'map11' }); ok(sumAimRange(d) === 0, '传送没有射程圈（0）'); }
{ const { w, me, d } = setup('SummonerDot', 'SummonerFlash'); ok(sumAimRange(d) === 600, `点燃射程圈 ${sumAimRange(d)}（castRange 600）`); }

console.log('— 解析：落点 / 单位 → 放出去的参数 —');
{ const { w, me, f } = setup('SummonerHeal', 'SummonerFlash'); const p = sumPick(w, me, f, 'point', me.x + 120, me.z - 40, null); ok(p.target === null && p.x === me.x + 120 && p.z === me.z - 40, '点类：不带目标，带落点'); }
{ const { w, me, ally, d } = setup('SummonerHeal', 'SummonerFlash'); ok(sumPick(w, me, d, 'self', 0, 0, ally).target === ally, '治疗：鼠标在友军英雄上 → 带目标（TargetOrLocation）'); ok(sumPick(w, me, d, 'self', 0, 0, null).target === null && sumPick(w, me, d, 'self', 0, 0, me).target === null, '治疗：没点人 / 点自己 → 自身'); }
{ const { w, me, ally, foe, d } = setup('SummonerDot', 'SummonerFlash'); foe.x = foe.px = me.x + 400; foe.z = foe.pz = me.z; w.step(1 / 30, () => {}); freeze(foe);
  const c = sumUnitCandidates(w, me, d, foe.x, foe.z, null); ok(c.length === 1 && c[0] === foe, '点燃候选：只有敌方英雄（友军 / 小兵不算）');
  ok(sumPick(w, me, d, 'unit', foe.x + 60, foe.z, null).target === foe, '点燃：落点离敌方英雄 60（在 125 + 半径内）→ 选中');
  ok(sumPick(w, me, d, 'unit', foe.x + 600, foe.z, null).target === null, '点燃：落点离 600 → 没目标（放出去会失败并给「需要指向」）');
  ok(sumPick(w, me, d, 'unit', foe.x, foe.z, ally).target === foe, '点燃：鼠标下是友军（不是有效类型）→ 不选，改在落点附近找'); }
{ const { w, me, foe, d } = setup('SummonerSmite', 'SummonerFlash', { map: 'map11' }); (w as any).spawnMinion(200, 'melee'); const mn = w.units[w.units.length - 1]; freeze(mn); mn.x = mn.px = me.x + 200; mn.z = mn.pz = me.z; mn.team = 200;
  const c = sumUnitCandidates(w, me, d, mn.x, mn.z, null); ok(c.includes(mn) && !c.includes(foe), '惩戒候选：敌方小兵可选，英雄不算（与 M5.3b 一致：非建筑单位里按 check 判；英雄在射程外）');
  const p = sumPick(w, me, d, 'unit', mn.x, mn.z, mn); ok(p.target === mn, '惩戒：鼠标下的敌方小兵 → 选中'); }
{ const { w, me, d } = setup('SummonerTeleport', 'SummonerFlash', { map: 'map11' }); const tw = w.units.find(u => u.kind === 'turret' && u.team === 100 && u.alive && u.sub !== 'shrine')!; ok(!!tw, '地图上有己方防御塔'); { const sh = w.units.find(u => u.kind === 'turret' && u.team === 100 && u.sub === 'shrine'); if (sh) { me.x = me.px = sh.x + 500; me.z = me.pz = sh.z; ok(sumPick(w, me, d, 'unit', sh.x, sh.z, sh).target === null, '传送：泉水（shrine）不能当目标'); } }
  me.x = me.px = tw.x + 2000; me.z = me.pz = tw.z; w.step(1 / 30, () => {}); freeze(me);
  const p = sumPick(w, me, d, 'unit', tw.x + 20, tw.z, null); ok(p.target === tw, '传送：落点在己方防御塔上 → 选中塔');
  ok(sumPick(w, me, d, 'unit', tw.x, tw.z, null, 40).target === tw, '传送：拖到塔心 → 选中');
  ok(sumAutoTarget(w, me, d) === null, '传送点按：没有自动目标（要拖）'); }

console.log('— 走指令队列放出去（execCommand 同一条路径）—');
{ const { w, me, f } = setup('SummonerHeal', 'SummonerFlash'); const x0 = me.x, z0 = me.z; const p = sumPick(w, me, f, 'point', me.x + 300, me.z, null);
  const before = snap(w); const r = cmd(w, me, 'F', null, p.x, p.z); run(w, 0.1); ok(r === true && me.x - x0 > 250 && me.x - x0 <= 400 && near(me.z, z0, 30), `闪现：按落点放出，朝落点方向位移 ${(me.x - x0).toFixed(0)}（≤ 400；落点会按地形 / 最近可走点调整）`); void before; }
{ const { w, me, foe, f } = setup('SummonerHeal', 'SummonerSnowball'); foe.x = foe.px = me.x + 1000; foe.z = foe.pz = me.z; const p = sumPick(w, me, f, 'dir', foe.x, foe.z, null);
  ok(cmd(w, me, 'F', null, p.x, p.z) === true, '雪球：按方向放出'); run(w, 1.1); ok(w.summoners!.marks.get(me)?.t === foe, '雪球：命中、打上标记'); const k = sumAimKind(w, me, f);
  ok(k === 'self' && f.cd > 1e8, '有标记后：分类变 self（再按 = 二段冲刺，不再瞄准）、cd = 1e9 占位（HUD 显示剩余秒数）'); }

console.log('— 手机点按：自动目标 —');
{ const { w, me, foe, d } = setup('SummonerDot', 'SummonerFlash'); foe.x = foe.px = me.x + 500; foe.z = foe.pz = me.z; w.step(1 / 30, () => {}); freeze(foe); ok(sumAutoTarget(w, me, d) === foe, '点燃点按：射程内最近的敌方英雄');
  foe.x = foe.px = me.x + 900; ok(sumAutoTarget(w, me, d) === null, '点燃点按：射程外 → 没目标'); }
{ const { w, me, foe, f } = setup('SummonerHeal', 'SummonerSnowball'); foe.x = foe.px = me.x + 1000; foe.z = foe.pz = me.z + 0; w.step(1 / 30, () => {}); freeze(foe);
  const [ax, az] = sumAutoPoint(w, me, f); ok(near(ax, foe.x, 1) && near(az, foe.z, 1), '雪球点按：朝射程 90% 内的敌方英雄');
  foe.x = foe.px = me.x + 2400; me.face = 0; const [bx, bz] = sumAutoPoint(w, me, f); ok(near(bx, me.x, 1) && near(bz, me.z + 1600, 1), '雪球点按：没人 → 朝面向（face = 0 → +z）'); }
{ const { w, me, f } = setup('SummonerHeal', 'SummonerFlash'); me.face = Math.PI / 2; const [ax, az] = sumAutoPoint(w, me, f); ok(near(ax, me.x + 400, 1) && near(az, me.z, 1), '闪现点按：没在走 → 朝面向 400（face = π/2 → +x）');
  me.path = [[me.x, me.z + 800]] as any; const [bx, bz] = sumAutoPoint(w, me, f); ok(near(bx, me.x, 1) && near(bz, me.z + 400, 1), '闪现点按：正在走 → 朝走的方向 400'); }

console.log('— 失败提示 —');
{ const { f, d } = setup('SummonerTeleport', 'SummonerFlash', { map: 'map11' }); const t = (st: any, why: string | null) => sumFailTip(st, why);
  ok(t(f, 'cooldown') === '闪现冷却中' && t(f, 'rooted').includes('定身') && t(d, 'target').includes('友方防御塔') && t(f, 'dead') === '' && t(f, 'range') === '目标太远', '冷却 / 定身 / 传送目标 / 死亡 / 太远 提示'); }

console.log('— 界面函数不改世界 —');
{ const { w, me, ally, foe, d, f } = setup('SummonerDot', 'SummonerFlash'); foe.x = foe.px = me.x + 500; w.step(1 / 30, () => {}); freeze(foe); const a = snap(w);
  for (let i = 0; i < 50; i++) { sumAimKind(w, me, d); sumAimRange(f); sumShape(me, f, 'point', me.x + i * 20, me.z); sumPick(w, me, d, 'unit', foe.x, foe.z, foe); sumPick(w, me, f, 'point', 1, 2, null); sumAutoTarget(w, me, d); sumAutoPoint(w, me, f); sumUnitCandidates(w, me, d, foe.x, foe.z, ally); }
  ok(snap(w) === a, '50 轮调用后：时间 / 单位位置血量 / 事件数 / 标记 全部不变'); }
done();
