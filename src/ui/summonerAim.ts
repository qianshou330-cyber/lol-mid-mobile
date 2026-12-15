/**
 * gap 召唤师技能 B6：玩家怎么放召唤师技能（桌面 D/F 键、手机拖动共用；只读模拟状态，不改世界；放出去走指令队列 order('summoner')）。
 * 四类（config/summoners.json 每个技能的 aim，推断，见 _aim）：
 *   self  自身（治疗可顺手点友军英雄）    unit  指向单位（惩戒 / 点燃 / 虚弱 敌方，传送 友方防御塔 / 小兵 / 守卫）
 *   point 落点（闪现）                      dir   方向（雪球；已有标记时再按 = 二段冲刺，按 self 处理）
 */
import type { World, Unit } from '../game/sim/world';
import { isEpicMonster, sumDist, type SummonerState } from '../game/sim/summoners';

export type AimKind = 'self' | 'unit' | 'point' | 'dir';
export interface SumPick { target: Unit | null; x?: number; z?: number }
export interface SumShape { kind: AimKind; px: number; pz: number; range: number; ax: number; az: number; width: number }

export function sumAimKind(W: World, P: Unit, st: SummonerState): AimKind {
  if (st.cfg.handler === 'snowball' && W.summoners?.marks.has(P)) return 'self'; // 二段：不再瞄准
  return ((st.cfg as any).aim as AimKind | undefined) ?? 'self';
}
/** 显示射程：闪现取 mEffectAmount[0]（400）、雪球射程 1600、点燃 / 虚弱 / 惩戒 castRange；传送 / 自身没有（0 = 不画圈） */
export function sumAimRange(st: SummonerState): number {
  const r = st.rule; const h = st.cfg.handler;
  if (h === 'flash') return r.effectAmount?.[0] ?? 400;
  if (h === 'teleport') return 0;
  return r.castRange > 0 && r.castRange < 20000 ? r.castRange : 0;
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** round3 P1（策划签字 spec_1to1.md §10-10）：召唤师技能射程判定直接复用模拟层 sumDist（summoners.ts:92），加不加双方 gameplayRadius 由 wad 字段 castRangeUseBoundingBoxes 决定，与模拟层逐字一致 */
export const sumInRange = (st: SummonerState, P: Unit, t: Unit) => sumDist(st, P, t) <= st.rule.castRange;
/** 这个技能能指向的单位类型（只看类型，射程 / 冷却等由 Summoners.check 判） */
function unitKindOk(P: Unit, st: SummonerState, u: Unit) {
  if (!u.alive || u === P) return false;
  switch (st.cfg.handler) {
    case 'smite': return !u.isStructure;
    case 'ignite': case 'exhaust': return u.kind === 'champion' && u.team !== P.team;
    case 'teleport': { const kinds: string[] = (st.cfg as any).targets ?? ['turret', 'minion', 'ward']; return u.team === P.team && kinds.includes(u.kind) && u.sub !== 'shrine'; } // 与 tpTargetOk 同一规则（泉水不能当目标）
    default: return false;
  }
}
/** 候选单位：鼠标下的单位（hover）+ 落点 forgive 范围内（含单位半径）的可见单位；惩戒史诗野怪优先，其余按离落点远近 */
export function sumUnitCandidates(W: World, P: Unit, st: SummonerState, gx: number, gz: number, hover: Unit | null, forgive?: number): Unit[] {
  const R = forgive ?? st.rule.forgivenessRange ?? 125;
  const near = W.units.filter(u => unitKindOk(P, st, u) && W.isVisibleTo(u, P.team) && Math.hypot(u.x - gx, u.z - gz) < R + u.gameplayRadius)
    .sort((a, b) => Number(isEpicMonster(b)) - Number(isEpicMonster(a)) || Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
  return [hover, ...near].filter((u, i, arr): u is Unit => !!u && unitKindOk(P, st, u) && arr.indexOf(u) === i);
}
/**
 * 把「落点 + 鼠标下的单位」换成放出去的参数。unit 类：能放的第一个，其次不是「目标不对」的第一个，否则 target = null（放出去会失败并给提示）。
 * 惩戒这条逻辑与 M5.3b 的 castSummoner 一致（同样的候选顺序）。
 */
export function sumPick(W: World, P: Unit, st: SummonerState, kind: AimKind, gx: number, gz: number, hover: Unit | null, forgive?: number): SumPick {
  const S = W.summoners!;
  if (kind === 'point' || kind === 'dir') return { target: null, x: gx, z: gz };
  if (kind === 'self') return { target: st.cfg.handler === 'heal' && hover && hover.kind === 'champion' && hover.team === P.team && hover !== P ? hover : null };
  const cands = sumUnitCandidates(W, P, st, gx, gz, hover, forgive);
  // round3 P1：forgive 只决定「落点附近哪些单位算候选」，不能把施法者射程外的目标选进来（否则选得中、放不出）；候选里没有射程内可放的，就不再退回射程外的目标。冷却中等其它失败仍按原样退回，提示不变
  const tg = cands.find(u => S.check(P, st, u) === null) ?? cands.find(u => { const why = S.check(P, st, u); return why !== 'target' && why !== 'range'; }) ?? null;
  return { target: tg };
}
/** 手机点按（没有落点）：自动选人。点燃 / 虚弱 = 射程内最近的可见敌方英雄；惩戒 = 射程内能放的（史诗优先）；传送没有自动目标（null） */
export function sumAutoTarget(W: World, P: Unit, st: SummonerState, prefer: Unit | null = null): Unit | null {
  const S = W.summoners!; if (st.cfg.handler === 'teleport') return null;
  const c = W.units.filter(u => unitKindOk(P, st, u) && W.isVisibleTo(u, P.team) && sumInRange(st, P, u)) // round3 P1：射程与模拟层一致（原来无条件加双方半径，点燃 / 虚弱会选中射程外目标）
    .sort((a, b) => Number(isEpicMonster(b)) - Number(isEpicMonster(a)) || dist(P, a) - dist(P, b));
  if (prefer && c.includes(prefer) && S.check(P, st, prefer) === null) return prefer; // audit_2 P1-7：头像锁定目标在射程内、可放时优先
  return c.find(u => S.check(P, st, u) === null) ?? null;
}
/** 手机点按（雪球 / 闪现没有落点）：雪球朝射程 90% 内最近的可见敌方英雄，没有就朝面向；闪现朝正在走的方向，没在走就朝面向。返回落点（离英雄 range 远，方向对即可） */
export function sumAutoPoint(W: World, P: Unit, st: SummonerState): [number, number] {
  const range = Math.max(200, sumAimRange(st)); let dx: number, dz: number;
  if (st.cfg.handler === 'snowball') {
    const foes = W.units.filter(u => u.kind === 'champion' && u.team !== P.team && u.alive && !u.invuln && W.isVisibleTo(u, P.team) && dist(P, u) <= range * 0.9).sort((a, b) => dist(P, a) - dist(P, b));
    if (foes[0]) return [foes[0].x, foes[0].z];
  }
  const dest = P.path?.length ? P.path[P.path.length - 1] : P.dest; // 正在走：朝目的地
  if (dest && dist(P, { x: dest[0], z: dest[1] }) > 30) { dx = dest[0] - P.x; dz = dest[1] - P.z; } else { dx = Math.sin(P.face); dz = Math.cos(P.face); } // face 与 items.ts 一致：x = sin、z = cos
  const L = Math.hypot(dx, dz) || 1; return [P.x + dx / L * range, P.z + dz / L * range];
}
/** 指示器形状（范围圈 + 瞄准点）：点 / 方向类把瞄准点钳到射程内；没有射程的（传送）圈为 0 */
export function sumShape(P: Unit, st: SummonerState, kind: AimKind, gx: number, gz: number): SumShape {
  const range = sumAimRange(st); let ax = gx, az = gz; const d = dist(P, { x: gx, z: gz });
  if (range > 0 && (kind === 'point' || kind === 'dir')) { const k = d > range ? range / d : 1; ax = P.x + (gx - P.x) * k; az = P.z + (gz - P.z) * k; if (kind === 'dir' && d > 1e-3) { ax = P.x + (gx - P.x) / d * range; az = P.z + (gz - P.z) / d * range; } }
  // round3 P2（策划签字 spec_1to1.md §10-11）：只改显示——带 castRangeUseBoundingBoxes 的召唤师技能（惩戒），射程圈半径 = castRange + 己 gameplayRadius；瞄准点钳位仍用原 range
  const ringR = range > 0 && st.rule.castRangeUseBoundingBoxes ? range + P.gameplayRadius : range;
  return { kind, px: P.x, pz: P.z, range: ringR, ax, az, width: st.cfg.handler === 'snowball' ? (st.rule.lineWidth ?? 50) : 0 };
}
/** round3 P2：UI 提示用的「附近」范围（约一屏地面宽，镜头距离 1250 / FOV 40° 时 ≈ 2000）。只决定提示语，不参与任何施放判定（判定仍是 Summoners.check → sumDist） */
export const SUM_TIP_NEAR = 2000;
/** round3 P2：失败原因（只改提示，不改判定）。Summoners.check(target=null) 对点燃 / 虚弱 / 惩戒一律返回 'target'；但目标其实在，只是在射程外（自动选人 / 拖到目标时都会因射程过滤选不出人）时，应提示「目标太远」。
 *  规则：原因是 'target' 且没传目标 → 附近有类型对、可见、check 为 'range' 的单位 = 'range'；其余原样返回 */
export function sumFailWhy(W: World, P: Unit, st: SummonerState, target: Unit | null): string | null {
  const S = W.summoners!; const why = S.check(P, st, target);
  if (why !== 'target' || target || st.cfg.handler === 'teleport') return why;
  const far = W.units.some(u => unitKindOk(P, st, u) && W.isVisibleTo(u, P.team) && dist(P, u) <= SUM_TIP_NEAR && S.check(P, st, u) === 'range');
  return far ? 'range' : why;
}
/** 失败提示（按钮 / 按键共用） */
export function sumFailTip(st: SummonerState, why: string | null): string {
  const nm = st.rule.zh?.name ?? st.id; const h = st.cfg.handler;
  switch (why) {
    case 'cooldown': return `${nm}冷却中`;
    case 'range': return '目标太远';
    case 'dead': return '';
    case 'rooted': return h === 'flash' ? '被定身，无法闪现' : '被定身，无法施放';
    case 'disabled': return '被控制，无法施放';
    case 'busy': return '正在施法，无法施放';
    case 'target': return h === 'teleport' ? '需要指向友方防御塔、小兵或守卫' : h === 'ignite' || h === 'exhaust' ? '需要指向可见的敌方英雄' : '需要指向野怪或敌方小兵';
    default: return `${nm}放不出`;
  }
}
