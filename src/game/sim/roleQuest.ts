/**
 * gameplay1 峡谷组 R5（B15）：角色任务（Role Quests）。只在峡谷（World.classic）创建，大乱斗为 null。
 * wad 里只有 SR_2026_S1_RoleBound_* 粒子 / 图标，没有任务点数 → 全部非 wad 读数：Wiki「Role Quests」页（V26.19，2026-12 访问）。
 * 做了：
 *   上 1200 / 中 1350 / 下 1350 点：1:05 起每 3 秒 1 点，在本路每 5 秒 7.5 点；参与击杀英雄 15（中 25）、补兵 2（下 3）、
 *     塔 50、镀层 40、史诗野怪 30；本路以外的小兵 / 塔 / 镀层 / 史诗野怪按 25%→100%（随进度线性）折算；中路另得对英雄伤害 3%（近战）/ 1.5%（远程）。
 *   打野 35 点：喂宠物零食 1 点 / 个（junglePet 的 treats）。
 *   辅助 800 点：原版 = 辅助任务装赚的金币，本作辅助装体系不同 → 每 10 秒 3 点 + 参与击杀英雄 18 + 补兵 18（推测，未核实）。
 *   奖励（纯数值部分）：上 600 经验、经验 +11%、参与击杀 +80 经验、等级上限 20；中 +8% AD / +8% AP；
 *     下 300 金、补兵 +2 金、参与击杀 +40 金；打野 清营 +10 金 +10 经验、野区 / 河道移速 +4%（脱战 8%）。
 * 推测，未核实：「在本路」= 离该路线 900 内且不在己方泉水 1500 内；「野区 / 河道」= 离三条路线都超过 900；脱战 = 5 秒内没造成也没受到英雄伤害。
 * 没做：上路解放传送、中路三级鞋、下路鞋子栏、打野原始惩戒、辅助世界之赐 / 控制守卫栏（本作没有这些物品 / 技能）。
 * batch2 B15 补（同样是 Wiki「Role Quests」V26.19 Notes / Quests 表，非 wad 读数）：
 *   - 回城到家后 12 秒内不得被动点（Notes「Passive point earn is disabled for 12 seconds after Recalling」）。
 *   - 游走额度（RoamingBank）：在本路每 2 分钟攒 1 分钟；离开本路时先扣额度，额度内的被动点按在本路算、目标点数不打折。
 *     额度上限 60 秒、额度内被动点也按本路速率，都是推测，未核实（Wiki 只写「不影响任务进度」）。
 *   - 中路：3 级前在中路以外补兵，金币 / 经验 −25%；辅助：5 级前在下路以外补兵，金币 / 经验 −33%（Quests 表 Passive 列）。
 *     「在 X 路以外」按被击杀小兵所属的路判断（推测，未核实）。
 */
import type { World, Unit, Team } from './world';
import { polyDist } from './world';
import { dhypot } from './dmath';

export const RQ_WIKI = {
  need: { top: 1200, mid: 1350, bot: 1350, support: 800, jungle: 35 } as Record<string, number>,
  start: 65, passiveOut: [1, 3], passiveIn: [7.5, 5], takedown: { top: 15, mid: 25, bot: 15, support: 18 } as Record<string, number>,
  minion: { top: 2, mid: 2, bot: 3, support: 18 } as Record<string, number>, turret: 50, plate: 40, epic: 30, outMin: 0.25,
  midDmg: { melee: 0.03, ranged: 0.015 }, supportPassive: [3, 10],
  laneRange: 900, baseRange: 1500, combat: 5,
  recallLock: 12, roamPerLane: 0.5, roamCap: 60, // batch2 B15：回城后 12 秒不得被动点；本路 2 分钟攒 1 分钟游走（上限 60 推测）
  minionPen: { mid: { lane: 'mid', mul: 0.75, below: 3 }, support: { lane: 'bot', mul: 0.67, below: 5 } } as Record<string, { lane: string; mul: number; below: number }>,
  top: { xp: 600, xpMul: 1.11, takedownXp: 80, levelCap: 20 }, mid: { adPct: 0.08, apPct: 0.08 }, bot: { gold: 300, minionGold: 2, takedownGold: 40 },
  jungle: { campGold: 10, campXp: 10, ms: 0.04, msOoc: 0.08 },
};
const ROLE_LANE: Record<string, string> = { top: 'top', mid: 'mid', bot: 'bot', support: 'bot' };

export class RoleQuest {
  constructor(public w: World) {}
  private st(u: Unit) { return (u.ai.rq ??= { pts: 0, done: false, nextOut: RQ_WIKI.start, nextIn: RQ_WIKI.start, bank: 0, lastT: -1, lockUntil: -1 }) as { pts: number; done: boolean; nextOut: number; nextIn: number; bank: number; lastT: number; lockUntil: number }; }
  need(u: Unit) { return RQ_WIKI.need[u.ai.role as string] ?? 0; }
  progress(u: Unit) { const n = this.need(u); return n ? Math.min(1, this.st(u).pts / n) : 0; }
  done(u: Unit) { return !!u.ai.rq?.done; }
  private inLane(u: Unit, lane: string) {
    const L = this.w.lanes[lane]; if (!L) return false; const sp = this.w.shrine[u.team];
    if (sp && dhypot(u.x - sp.x, u.z - sp.z) < RQ_WIKI.baseRange) return false;
    return polyDist(L, u.x, u.z) <= RQ_WIKI.laneRange;
  }
  private inJungle(u: Unit) { for (const L of Object.values(this.w.lanes)) if (polyDist(L, u.x, u.z) <= RQ_WIKI.laneRange) return false; const sp = this.w.shrine[u.team]; return !(sp && dhypot(u.x - sp.x, u.z - sp.z) < RQ_WIKI.baseRange); }
  /** 本路以外的折算（随进度 25%→100%） */
  private laneMul(u: Unit, lane: string | undefined) { const own = ROLE_LANE[u.ai.role as string]; if (!own || u.ai.role === 'support' || lane === own) return 1; if (this.roaming(u)) return 1; /* batch2 B15：游走额度内不打折 */ return RQ_WIKI.outMin + (1 - RQ_WIKI.outMin) * this.progress(u); }
  /** batch2 B15：正在用游走额度（离开本路、额度 > 0，由 step 维护） */
  private roaming(u: Unit) { return !!u.ai.rqRoam; }
  /** batch2 B15：回城到家（recall.ts finish 调用） */
  onRecall(u: Unit) { if (u.kind !== 'champion' || !RQ_WIKI.need[u.ai.role as string]) return; this.st(u).lockUntil = this.w.time + RQ_WIKI.recallLock; }
  /** batch2 B15：中路 / 辅助早期在本路以外补兵的金币 / 经验倍率（world.kill 调用；没有惩罚 = 1） */
  minionMul(u: Unit, m: Unit) { const P = RQ_WIKI.minionPen[u.ai.role as string]; if (!P || u.level >= P.below || !m.laneName || m.laneName === P.lane) return 1; return P.mul; }
  add(u: Unit, n: number) {
    if (u.kind !== 'champion' || !n) return; const r = u.ai.role as string; if (!RQ_WIKI.need[r] || r === 'jungle') return;
    const s = this.st(u); if (s.done) return; s.pts += n; if (s.pts >= this.need(u)) this.complete(u);
  }
  private complete(u: Unit) {
    const s = this.st(u); if (s.done) return; s.done = true; s.pts = Math.max(s.pts, this.need(u)); const w = this.w; const r = u.ai.role as string; const R = RQ_WIKI;
    if (r === 'top') { u.ai.levelCap = R.top.levelCap; u.ai.rqXpMul = R.top.xpMul; w.addXp(u, R.top.xp); }
    if (r === 'mid') w.champStats(u);
    if (r === 'bot') w.grantGold(u, R.bot.gold);
    w.events.push({ t: 'roleQuest', u, role: r });
  }
  // ---------------- 挂钩（World / Jungle / Plating 调用） ----------------
  step() {
    const w = this.w; const T = w.time; const R = RQ_WIKI;
    if (T < R.start) return;
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion') continue; const r = u.ai.role as string; if (!R.need[r]) continue; const s = this.st(u);
      if (r === 'jungle') {
        if (!s.done) { const tr = (u.ai.pet?.treats as number | undefined) ?? 0; s.pts = tr; if (tr >= R.need.jungle) this.complete(u); }
        if (s.done && u.alive && this.inJungle(u)) { const ooc = T - Math.max(u.champAggroAt, u.ai.soulHurtAt ?? -99) >= R.combat; const amt = ooc ? R.jungle.msOoc : R.jungle.ms; const b = u.buffs.find(x => x.kind === 'ms' && x.data?.rq); if (b) { b.until = T + 0.25; b.amount = amt; } else w.addBuff(u, { kind: 'ms', until: T + 0.25, amount: amt, data: { rq: true } }); }
        continue;
      }
      const dt = s.lastT < 0 ? 0 : T - s.lastT; s.lastT = T;
      if (s.done || !u.alive) { u.ai.rqRoam = false; continue; }
      const locked = T < s.lockUntil; // batch2 B15：回城后 12 秒不得被动点
      if (r === 'support') { if (T >= s.nextOut) { s.nextOut += R.supportPassive[1]; if (!locked) this.add(u, R.supportPassive[0]); } continue; }
      const own = ROLE_LANE[r]; const sp = w.shrine[u.team]; const atBase = !!sp && dhypot(u.x - sp.x, u.z - sp.z) < R.baseRange;
      const inL = this.inLane(u, own);
      // batch2 B15 游走额度：在本路攒（每秒 0.5 秒，上限 60），离开本路（不在泉水）时扣；额度内按在本路算
      if (inL) { s.bank = Math.min(R.roamCap, s.bank + dt * R.roamPerLane); u.ai.rqRoam = false; }
      else if (!atBase && s.bank > 0) { s.bank = Math.max(0, s.bank - dt); u.ai.rqRoam = true; }
      else u.ai.rqRoam = false;
      if (inL || u.ai.rqRoam) { if (T >= s.nextIn) { s.nextIn = T + R.passiveIn[1]; s.nextOut = T + R.passiveOut[1]; if (!locked) this.add(u, R.passiveIn[0]); } }
      else if (T >= s.nextOut) { s.nextOut = T + R.passiveOut[1]; s.nextIn = T + R.passiveIn[1]; if (!locked) this.add(u, R.passiveOut[0]); }
    }
  }
  /** 英雄被击杀：击杀者 + 助攻 */
  onTakedown(killer: Unit | null, assists: Unit[]) {
    const R = RQ_WIKI;
    for (const u of [killer, ...assists]) {
      if (!u || u.kind !== 'champion') continue; this.add(u, R.takedown[u.ai.role as string] ?? 0);
      if (this.done(u) && u.ai.role === 'top') this.w.addXp(u, R.top.takedownXp);
      if (this.done(u) && u.ai.role === 'bot') this.w.grantGold(u, R.bot.takedownGold);
    }
  }
  onMinionKill(u: Unit | null, m: Unit) {
    if (!u || u.kind !== 'champion') return; const r = u.ai.role as string;
    this.add(u, (RQ_WIKI.minion[r] ?? 0) * this.laneMul(u, m.laneName));
    if (r === 'bot' && this.done(u)) this.w.grantGold(u, RQ_WIKI.bot.minionGold, m.x, m.z);
  }
  /** 塔被推：击杀者 + 10 秒内打过塔的英雄 */
  onTurret(t: Unit, src: Unit | null) {
    const T = this.w.time; const got = new Set<Unit>(); if (src?.kind === 'champion') got.add(src);
    for (const [u, at] of t.damagers) if (u.kind === 'champion' && u.team !== t.team && T - at <= 10) got.add(u);
    for (const u of [...got].sort((a, b) => a.id - b.id)) this.add(u, RQ_WIKI.turret * this.laneMul(u, t.laneName));
  }
  onPlate(t: Unit, by: Unit[]) { for (const u of by) this.add(u, RQ_WIKI.plate * this.laneMul(u, t.laneName)); }
  /** 史诗野怪：击杀方 1500 内（或击杀者本人）参与 */
  onEpic(team: Team, x: number, z: number, killer: Unit | null) {
    for (const u of this.w.units) if (u.kind === 'champion' && u.team === team && (u === killer || (u.alive && dhypot(u.x - x, u.z - z) <= 1500))) this.add(u, RQ_WIKI.epic * this.laneMul(u, undefined));
  }
  /** 打野清营奖励（任务完成后） */
  onCampClear(killer: Unit | null) { if (killer && killer.ai.role === 'jungle' && this.done(killer)) { this.w.grantGold(killer, RQ_WIKI.jungle.campGold); this.w.addXp(killer, RQ_WIKI.jungle.campXp); } }
  onChampDamage(src: Unit, dmg: number) { if (src.ai.role === 'mid') this.add(src, dmg * (src.range > 300 ? RQ_WIKI.midDmg.ranged : RQ_WIKI.midDmg.melee)); }
  statMods(u: Unit) { if (u.ai.role === 'mid' && this.done(u)) { u.ad += u.ad * RQ_WIKI.mid.adPct; u.ap += u.ap * RQ_WIKI.mid.apPct; } }
  xpMul(u: Unit) { return (u.ai.rqXpMul as number | undefined) ?? 1; }
}
