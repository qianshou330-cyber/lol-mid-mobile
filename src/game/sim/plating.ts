/**
 * gameplay1 峡谷组 R2（B4）：外塔镀层 + 堡垒 + 11–15 分钟衰减。只在峡谷（World.classic）创建，大乱斗没有这个对象。
 * wad（items.cdtb.bin.json Items/1515，外塔物品栏里的防御塔装备）：
 *   Tier1SRPalisadeCount 5、Tier1PalisadeGold 120、BulwarkResists 30、BulwarkResistsPerAdditionalChampion 5、BulwarkDuration 20、
 *   OuterDecayBegins 660 / OuterDecayEnds 900、OuterDecayPerMinute −15、OuterGoldDecay −10。
 * 非 wad 读数（Wiki「Turret」页，2026-12 访问）：堡垒触发线 90/75/55/30%、附近 = 850 内存活敌方英雄、镀层金分配（打掉的人 + 10 秒内助攻 + 1200 内存活英雄平分）。
 * 推测，未核实：镀层分段 = 每块 1/5 生命（80/60/40/20/0%，第 5 块与塔倒同时结算）；衰减按分钟线性（双抗最多 −60、镀层金最多 −40）。
 *
 * gameplay2 B4：
 *  - 二塔 / 高地塔也有镀层：wad Tier2PalisadeCount 5 / Tier2PalisadeValue 120（二塔）；Wiki「Turret」V26.01 补丁记录「Inner / Inhibitor Turret: Now have turret plates」。
 *    高地塔 wad 没有单独的 Tier3 字段 → 沿用 Tier2 的 5 块 × 120（推断，未核实）。11–15 分钟衰减（OuterDecay*）只给外塔。
 *    这样峡谷小地图上每座外塔 / 二塔 / 高地塔的「5」= 该塔剩余镀层数（u.ai.plates），门牙塔（sub nexus）没有镀层。
 *  - 14:00 镀层脱落：Wiki V26.01「Removed: Turret plating is no longer removed at 14:00」，本地 wad（Data Dragon 16.22 同期）也没有脱落时刻字段 →
 *    当前版本不脱落，默认关（PLATING_FALL.at = null）。旧版规则保留成开关：at = 840（14:00，非 wad 读数：Wiki 旧版说明），
 *    提前 30 秒发 plateWarn（播报员银行有 TurretPlatingFall30Seconds）、到点发 plateFall（TurretPlatingFallOff + Palisades_shutdown），剩余镀层直接消失、不给金币、堡垒清空。
 */
import type { World, Unit, Team } from './world';
import { dhypot } from './dmath';

export const PLATING_WAD = { count: 5, gold: 120, tier2Count: 5, tier2Gold: 120, bulwark: 30, bulwarkPerExtra: 5, bulwarkDur: 20, decayBegin: 660, decayEnd: 900, decayResPerMin: -15, decayGoldPerMin: -10 };
/** gameplay2 B4：14:00 脱落开关（旧版规则，默认关；见文件头） */
export const PLATING_FALL: { at: number | null; warn: number } = { at: null, warn: 30 };
export const PLATING_WIKI = { bulwarkAt: [0.9, 0.75, 0.55, 0.3], bulwarkRange: 850, shareRange: 1200, assistWindow: 10 };

interface PlateState { left: number; count: number; gold: number; outer: boolean; bulwark: number[]; bwIdx: number; baseArmor: number; baseMr: number }
const enemyOf = (t: Team) => (t === 100 ? 200 : 100) as Team;

export class Plating {
  st = new Map<Unit, PlateState>();
  /** gameplay2 B4：脱落开关的状态（0 = 未到、1 = 已预告、2 = 已脱落） */
  fallStage = 0;
  fallAt: number | null = PLATING_FALL.at;
  constructor(public w: World) {
    const P = PLATING_WAD;
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'turret') continue;
      const outer = u.sub === 'outer'; if (!outer && u.sub !== 'inner' && u.sub !== 'inhibitor') continue; // gameplay2 B4：二塔（wad Tier2）/ 高地塔（推断沿用 Tier2）
      const count = outer ? P.count : P.tier2Count;
      this.st.set(u, { left: count, count, gold: outer ? P.gold : P.tier2Gold, outer, bulwark: [], bwIdx: 0, baseArmor: u.armor, baseMr: u.mr }); u.ai.plates = count;
    }
  }
  /** 当前每块镀层的金币（外塔 11:00 起每分钟 −10；二塔 / 高地塔不衰减） */
  plateGold(s?: PlateState) { const P = PLATING_WAD; if (s && !s.outer) return s.gold; const k = Math.max(0, Math.min(P.decayEnd - P.decayBegin, this.w.time - P.decayBegin)) / 60; return (s?.gold ?? P.gold) + P.decayGoldPerMin * k; }
  /** World.damage 扣血之后调用 */
  onDamaged(t: Unit, src: Unit | null) {
    const s = this.st.get(t); if (!s || !t.alive) return;
    const f = t.hp / t.maxHp;
    while (s.left > 1 && f <= (s.left - 1) / s.count) this.breakPlate(t, s, src); // 第 5 块在 onKill 里结算
    const B = PLATING_WIKI.bulwarkAt; while (s.bwIdx < B.length && f <= B[s.bwIdx]) { s.bwIdx++; s.bulwark.push(this.w.time + PLATING_WAD.bulwarkDur); }
  }
  /** World.kill（峡谷塔）调用：最后一块镀层随塔倒结算 */
  onKill(t: Unit, src: Unit | null) { const s = this.st.get(t); if (!s) return; while (s.left > 0) this.breakPlate(t, s, src); s.bulwark = []; }
  private breakPlate(t: Unit, s: PlateState, src: Unit | null) {
    const w = this.w; const T = w.time; s.left--; t.ai.plates = s.left;
    const team = enemyOf(t.team); const got = new Set<Unit>();
    if (src?.kind === 'champion' && src.team === team) got.add(src);
    for (const [u, at] of t.damagers) if (u.kind === 'champion' && u.team === team && T - at <= PLATING_WIKI.assistWindow) got.add(u);
    for (const u of w.units) if (u.kind === 'champion' && u.team === team && u.alive && dhypot(u.x - t.x, u.z - t.z) <= PLATING_WIKI.shareRange) got.add(u);
    const list = [...got].sort((a, b) => a.id - b.id); const g = this.plateGold(s);
    for (const u of list) w.grantGold(u, g / list.length, t.x, t.z);
    w.events.push({ t: 'plate', u: t, left: s.left, gold: g, by: list });
    w.roleQuest?.onPlate(t, list); // R5：镀层点数
  }
  /** 每帧：堡垒层数（附近敌方英雄数）、11–15 分钟双抗衰减 */
  step() {
    const w = this.w; const T = w.time; const P = PLATING_WAD;
    const k = Math.max(0, Math.min(P.decayEnd - P.decayBegin, T - P.decayBegin)) / 60; const decayOuter = P.decayResPerMin * k;
    if (this.fallAt !== null && this.fallStage < 2) this.stepFall(T, this.fallAt);
    this.st.forEach((s, t) => { // r3_rift_alloc：Map 的 for-of 解构每圈新建 [k, v]；forEach 顺序相同（循环体里不增删 st）
      if (!t.alive) return; const decay = s.outer ? decayOuter : 0;
      if (s.bulwark.length) s.bulwark = s.bulwark.filter(x => x > T);
      let bonus = 0;
      if (s.bulwark.length) { let n = 0; for (const u of w.units) if (u.kind === 'champion' && u.alive && u.team !== t.team && dhypot(u.x - t.x, u.z - t.z) <= PLATING_WIKI.bulwarkRange) n++; bonus = s.bulwark.length * (P.bulwark + P.bulwarkPerExtra * Math.max(0, n - 1)); }
      t.armor = s.baseArmor + decay; t.mr = s.baseMr + decay; t.bonusArmor = bonus; t.bonusMr = bonus; t.ai.bulwark = s.bulwark.length;
    });
  }
  /** gameplay2 B4：旧版 14:00 镀层脱落（默认关）。剩余镀层直接消失，不给金币；堡垒清空 */
  private stepFall(T: number, at: number) {
    const w = this.w;
    if (this.fallStage === 0 && T >= at - PLATING_FALL.warn) { this.fallStage = 1; w.events.push({ t: 'plateWarn', at }); }
    if (this.fallStage === 1 && T >= at) {
      this.fallStage = 2; const us: Unit[] = [];
      for (const [t, s] of this.st) { if (t.alive && s.left > 0) us.push(t); s.left = 0; t.ai.plates = 0; s.bulwark = []; s.bwIdx = PLATING_WIKI.bulwarkAt.length; }
      w.events.push({ t: 'plateFall', us });
    }
  }
}
