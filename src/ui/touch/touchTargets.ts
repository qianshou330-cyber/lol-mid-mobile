import type { World, Unit } from '../../game/sim/world';
import { spellInfo } from '../../game/sim/spells';
import type { Slot } from '../../game/sim/data';
import { isEpicMonster, type SumSlot } from '../../game/sim/summoners';
import { sumInRange } from '../summonerAim';
import CFG from '../../../config/touch_controls.json';

/**
 * 手机版 M1：触控自动选目标（只读模拟状态，不下指令）。规则是手机版的常见做法，全部标「推断」，阈值在 config/touch_controls.json。
 * - 普攻键：攻击距离（含双方半径）+ attack.searchSlack 内，英雄优先，其次离玩家最近的其它单位（小兵 / 野怪 / 建筑）。
 * - 补刀键：同一范围内只看小兵 / 野怪，血量最低优先；没有再找建筑。
 * - 技能点按（不拖动）：射程 + cast.autoSlack 内最近的敌方英雄；没有再找最近的敌方单位；都没有就朝英雄面向放。
 */
const C = CFG as { attack: { searchSlack: number; minSearch?: number }; cast: { autoSlack: number; fallbackDist: number } };
const dist = (a: Unit, b: Unit) => Math.hypot(a.x - b.x, a.z - b.z);
/** gameplay2 B8 补充：峡谷植物（ai.plant，只在峡谷存在）不进普攻键 / 补刀键的自动选目标；玩家手点选中的植物仍由 prefer 返回。大乱斗没有植物，结果不变。 */
const isPlant = (u: Unit) => !!u.ai?.plant;

export function enemiesOf(W: World, P: Unit): Unit[] {
  return W.units.filter(u => u.alive && u.team !== P.team && u.kind !== 'ward' && u.targetable !== false && (!u.isStructure || u.targetable) && !u.invuln && W.isVisibleTo(u, P.team) && !(u.isStructure && u.sub === 'shrine'));
}
/** round3 P2（策划签字 spec_1to1.md §10-8）：与普攻边缘距（world.inRange）同公式 range + 己 gameplayRadius + 目标 gameplayRadius，松量照旧；普攻键 / 补刀键 / 推塔键共用 */
function inReach(P: Unit, u: Unit, slack: number) { return dist(P, u) <= P.range + P.gameplayRadius + u.gameplayRadius + slack; }

/** phonefix：普攻键找目标的最小搜索半径（推断，config attack.minSearch；不写 = 旧行为）。近战射程只有 125–175，原来只能找到 ≈500 以内的敌人，
 *  按下普攻键、敌人在屏幕里但稍远时什么也不发生（没有动作、没有伤害）；远程英雄射程长，不受影响。找到后仍走 cmdAttack（会自己走过去再打）。 */
function inSearch(P: Unit, u: Unit) { const m = C.attack.minSearch ?? 0; return inReach(P, u, C.attack.searchSlack) || (m > 0 && dist(P, u) <= m + u.gameplayRadius); }
export function pickAttackTarget(W: World, P: Unit, prefer: Unit | null = null): Unit | null {
  const es = enemiesOf(W, P).filter(u => inSearch(P, u)).sort((a, b) => dist(P, a) - dist(P, b));
  if (prefer && es.includes(prefer)) return prefer; // 峡谷手机版 B3：点选的敌人在范围内优先（不传 = 原逻辑）
  const auto = es.filter(u => !isPlant(u)); // gameplay2 B8 补充
  return auto.find(u => u.kind === 'champion') ?? auto[0] ?? null;
}
/** audit_2 P1-6 推塔键：射程（含双方半径）+ attack.searchSlack 内最近的可攻击敌方建筑（防御塔 / 水晶 / 主堡；泉水不算）；没有 = null（调用方回退默认普攻） */
export function pickTurretTarget(W: World, P: Unit): Unit | null {
  return enemiesOf(W, P).filter(u => u.isStructure && (u.kind === 'turret' || u.kind === 'inhibitor' || u.kind === 'nexus') && inReach(P, u, C.attack.searchSlack)).sort((a, b) => dist(P, a) - dist(P, b))[0] ?? null;
}
/** audit_2 P1-7 头像锁敌：可锁 = 存活、可选中（非金身 / 传送 / 传送门飞行）、对我方可见 */
export function lockable(W: World, P: Unit, u: Unit): boolean { return u.alive && u.team !== P.team && u.targetable && W.isVisibleTo(u, P.team); }
export function pickLastHitTarget(W: World, P: Unit): Unit | null {
  const es = enemiesOf(W, P).filter(u => inReach(P, u, C.attack.searchSlack));
  const small = es.filter(u => (u.kind === 'minion' || u.kind === 'monster') && !isPlant(u)).sort((a, b) => a.hp - b.hp || dist(P, a) - dist(P, b));
  return small[0] ?? es.filter(u => u.isStructure).sort((a, b) => dist(P, a) - dist(P, b))[0] ?? null;
}

/** 点按技能的自动落点：返回 (x, z, unit) */
export function autoCastTarget(W: World, P: Unit, slot: Slot, prefer: Unit | null = null): { x: number; z: number; unit: Unit | null } {
  const info = spellInfo(P, slot); const R = Math.min(info.range || 600, 3000) + C.cast.autoSlack;
  const es = enemiesOf(W, P).filter(u => !u.isStructure && dist(P, u) <= R + u.gameplayRadius).sort((a, b) => dist(P, a) - dist(P, b));
  const t = (prefer && es.includes(prefer) ? prefer : null) ?? es.find(u => u.kind === 'champion') ?? es[0] ?? null; // audit_2 P1-7：锁定目标在射程 + 余量内、存活、可见时优先
  if (t) return { x: t.x, z: t.z, unit: t };
  if (info.cfg?.target === 'self') return { x: P.x, z: P.z, unit: null };
  const d = Math.min(info.range || C.cast.fallbackDist, C.cast.fallbackDist);
  return { x: P.x + Math.sin(P.face) * d, z: P.z + Math.cos(P.face) * d, unit: null };
}

/** 拖动瞄准：落点 (x, z) 附近的单位目标（单位目标技能用）：落点 cast.aimPick 内最近的敌方英雄，其次其它非建筑单位 */
export function aimUnit(W: World, P: Unit, x: number, z: number, slot: Slot): Unit | null {
  const info = spellInfo(P, slot); if (info.cfg?.target !== 'unit') return null;
  const es = enemiesOf(W, P).filter(u => !u.isStructure && Math.hypot(u.x - x, u.z - z) < (CFG as any).cast.aimPick + u.gameplayRadius).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  return es.find(u => u.kind === 'champion') ?? es[0] ?? null;
}

/** 召唤师技能点按（峡谷惩戒）：射程内按 Summoners.check 能放的单位，史诗野怪优先，其次最近（同 castSummoner 的候选顺序） */
export function pickSummonerTarget(W: World, P: Unit, slot: SumSlot): Unit | null {
  const S = W.summoners; const st = S?.get(P, slot); if (!S || !st) return null;
  const c = W.units.filter(u => u.alive && !u.isStructure && u !== P && W.isVisibleTo(u, P.team) && sumInRange(st, P, u)) // round3 P1：射程与模拟层一致（castRangeUseBoundingBoxes 决定是否加双方 gameplayRadius）
    .sort((a, b) => Number(isEpicMonster(b)) - Number(isEpicMonster(a)) || dist(P, a) - dist(P, b));
  return c.find(u => S.check(P, st, u) === null) ?? null;
}
