/**
 * M5.4 第 4 批：峡谷电脑插眼 / 排眼。只在 classic 且 World.wards 非空时运行。
 * 点位、走位预算、9 级换饰品见 config/ward_ai.json（非 wad 读数，可改）。不改大乱斗。
 */
import cfg from '../../../config/ward_ai.json';
import { WARD_CFG } from './wards';
import type { World, Unit } from './world';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

type Spot = { id: string; x: number; z: number; tags: string[]; roles: string[] };

const SPOTS = cfg.spots as Spot[];
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => dhypot(a.x - b.x, a.z - b.z);

function roleOf(u: Unit): string { return (u.ai.role as string) || 'mid'; }

function walkBudget(u: Unit): number {
  const b = cfg.walkBudget as Record<string, number>;
  return b[roleOf(u)] ?? b.default ?? 900;
}

function inCombat(w: World, u: Unit): boolean {
  const R = cfg.combatRange as number;
  return w.units.some(o => o.alive && o.kind === 'champion' && o.team !== u.team && dist(o, u) < R && w.isVisibleTo(o, u.team));
}

function covered(w: World, x: number, z: number, team: number): boolean {
  const R = cfg.coverRadius as number;
  return w.units.some(o => o.alive && o.kind === 'ward' && o.team === team && dist(o, { x, z }) < R);
}

function isRiverish(s: Spot): boolean {
  return s.tags.includes('river') || s.tags.includes('dragon') || s.tags.includes('baron');
}

function spotOpen(s: Spot, T: number): boolean {
  return T >= (isRiverish(s) ? cfg.riverAfter : cfg.laneBrushAfter);
}

function shrineOf(w: World, team: number) { return w.shrine[team as 100 | 200]; }

function goWard(w: World, u: Unit, x: number, z: number) {
  if (!w.nav.walkable(x, z)) {
    const i = w.nav.nearestWalkable(x, z);
    if (i < 0) return;
    [x, z] = w.nav.center(i);
  }
  w.cmdMove(u, x, z);
}

function busyFighting(u: Unit): boolean {
  const t = u.target;
  return !!t && t.alive && (t.kind === 'monster' || t.kind === 'champion' || t.kind === 'minion' || t.kind === 'turret' || t.kind === 'inhibitor' || t.kind === 'nexus');
}

/** 返回 true = 本帧已行动，调用方应结束思考。 */
export function thinkWarding(w: World, u: Unit): boolean {
  if (!w.classic || !w.wards || !u.alive || u.kind !== 'champion') return false;
  if (u.ai.retreat || u.ai.home) return false;
  const Wd = w.wards;
  const s = Wd.trinketState(u);
  const role = roleOf(u);
  const T = w.time;

  // 9 级换饰品（只动电脑；玩家手动换）。未到等级则保持黄饰。
  if (!u.controlled && u.level >= (WARD_CFG.blue.requiredLevel ?? 9) && s.slot === 'yellow') {
    const want = (cfg.level9Swap as Record<string, 'blue' | 'oracle' | 'yellow'>)[role];
    if (want && want !== 'yellow') Wd.swapTrinket(u, want);
  }

  // 辅助在泉水用金币补控制守卫（商店接上后，已达上限则不会再发）
  if (!u.controlled && (cfg.controlWard.roles as string[]).includes(role) && w.canShop(u)) {
    const price = WARD_CFG.control.price;
    if (s.controlCharges < WARD_CFG.control.maxCarry && u.gold >= price) {
      u.gold -= price;
      Wd.grantControlWards(u, 1);
    }
  }

  // 已在去一个未覆盖点的路上：继续走，避免被野区/对线逻辑拽走
  if (u.dest) {
    const dest = { x: u.dest[0], z: u.dest[1] };
    const going = SPOTS.find(sp => dist(sp, dest) < 280 && spotOpen(sp, T) && !covered(w, sp.x, sp.z, u.team));
    if (going && dist(going, u) > 90) return true;
  }

  // 排眼：可见的敌方守卫 — 辅助/打野会走近拆；对线英雄只打普攻距离内的
  const enemyWards = w.units.filter(o => o.alive && o.kind === 'ward' && o.team !== u.team && w.isVisibleTo(o, u.team));
  if (enemyWards.length) {
    const reach = u.range + 80;
    const near = enemyWards.filter(o => dist(o, u) <= reach).sort((a, b) => dist(a, u) - dist(b, u))[0];
    if (near) { u.target = near; u.dest = null; u.path = []; return true; }
    const roam = role === 'support' || role === 'jungle';
    if (roam && !inCombat(w, u) && !busyFighting(u)) {
      const far = [...enemyWards].sort((a, b) => dist(a, u) - dist(b, u))[0];
      if (far && dist(far, u) <= walkBudget(u) * 1.2) {
        const st = Wd.trinketState(u);
        if (st.slot === 'oracle' && st.charges >= 1 && st.placeCd <= 0 && dist(far, u) <= (st.oracleRadius || 700) + 200) Wd.startOracle(u);
        goWard(w, u, far.x, far.z); return true;
      }
    }
  }

  if (inCombat(w, u)) return false;

  const st = Wd.trinketState(u);
  // 扫描：辅助/打野路过河道且冷却好，且附近还没在扫（推断：不浪费层数）
  if ((role === 'support' || role === 'jungle') && st.slot === 'oracle' && st.charges >= 1 && st.placeCd <= 0 && st.oracleUntil <= T) {
    const riverish = SPOTS.some(sp => isRiverish(sp) && dist(sp, u) < 900);
    if (riverish && T >= cfg.riverAfter && T >= (u.ai.oracleActAt ?? 0)) {
      if (Wd.startOracle(u)) { u.ai.oracleActAt = T + 40; return true; }
    }
  }
  // 扫描进行中：占住本帧思考，避免打野立刻被营地逻辑拉走；可见敌眼已在上面处理
  if (st.oracleUntil > T) return true;

  // 插眼
  const type = st.slot === 'blue' ? 'blue' as const : 'yellow' as const;
  const canTrinket = (st.slot === 'yellow' || st.slot === 'blue') && st.charges >= 1 && st.placeCd <= 0;
  const canControl = st.controlCharges >= 1 && st.controlPlaceCd <= 0 && (cfg.controlWard.roles as string[]).includes(role);
  if (!canTrinket && !canControl) return false;

  const home = shrineOf(w, u.team);
  const scored = SPOTS.filter(sp => sp.roles.includes(role) && spotOpen(sp, T) && !covered(w, sp.x, sp.z, u.team))
    .map(sp => {
      const d = dist(sp, u);
      const homeD = home ? dist(sp, home) : 0;
      const late = T > 600 ? 0 : 1;
      const obj = (sp.tags.includes('dragon') || sp.tags.includes('baron')) ? (T > 300 ? -200 : 200) : 0;
      return { sp, d, score: d + homeD * 0.25 * late + obj };
    })
    .sort((a, b) => a.score - b.score);

  const budget = type === 'blue' && canTrinket ? WARD_CFG.blue.placeRange : walkBudget(u);
  // 打野：除非已经很近，或中后期目标草，否则不跑远去插，避免误了清野
  const startWalkMax = role === 'jungle' ? Math.min(budget, T > 300 ? 1800 : 1500) : budget;

  for (const pick of scored) {
    const sp = pick.sp;
    const placeType = canControl && (sp.tags.includes('dragon') || sp.tags.includes('baron') || sp.tags.includes('tri') || T > 240)
      ? 'control' as const
      : (canTrinket ? type : canControl ? 'control' as const : null);
    if (!placeType) continue;
    const range = placeType === 'yellow' ? WARD_CFG.yellow.placeRange
      : placeType === 'control' ? WARD_CFG.control.placeRange
      : WARD_CFG.blue.placeRange;
    if (pick.d <= range) {
      if (Wd.placeWard(u, placeType, sp.x, sp.z)) { u.ai.wardActAt = T + 12; return true; }
      continue;
    }
    if (placeType === 'blue') continue; // 远见够不到就换点，不走路过去
    if (busyFighting(u)) continue; // 正在打野/补兵时不走开，但上面够得到的点已经插了
    if (pick.d > startWalkMax) continue;
    if (T < (u.ai.wardActAt ?? 0)) continue;
    goWard(w, u, sp.x, sp.z);
    u.ai.wardActAt = T + 16;
    return true;
  }
  return false;
}
