/**
 * M5.5 第 2 批：峡谷玩家回城（Items/2001 + Items/Spells/Recall）。纯逻辑，不 import three；配置 config/recall.json（逐项标来源）。
 * 只在峡谷创建（World.recall = null 的大乱斗完全不走这里，模拟与随机数不变）。电脑不回城（第 3 批）；本批只有玩家按 B / 点 HUD 按钮触发。
 *
 * 流程：start() → 起手 castTime（0.5 秒）→ 引导 channelTime（8 秒）→ 瞬移到出生点。任一时刻满足打断条件就取消（事件 'interrupt'，带原因）。
 * 打断来源：
 *   - 命令类（World.cmdMove / cmdAttack、World.useItem、Summoners.cast、spells.ts 的施法后摇 castLock / 普攻 windup）：见 onOrder / onItem / onSummoner / step；
 *   - 状态类（死亡 / 眩晕 / 击飞 / 定身 / 沉默 / 被位移）：step 里每步查；
 *   - 伤害：World.damage 在扣完护盾、真的扣到生命后调 onDamage（最后 0.1 秒内不打断）。
 * 事件（只读）：{ t: 'recall', ev: 'start' | 'channel' | 'interrupt' | 'arrive' }，表现层（recallFx / HUD / 声音）只听事件和 state()。
 */
import type { World, Unit, Vec } from './world';
import cfgJson from '../../../config/recall.json';

export const RECALL_CFG = cfgJson as unknown as {
  enabled: { map11: boolean; map12: boolean };
  cast: { castTime: number; channelTime: number };
  noInterruptTail: number;
  interrupt: Record<string, boolean> & { cancelableDuringCast: boolean };
  items: { allowed: string[] };
  summoners: { allowed: string[]; interrupt: string[] };
  breaksStealth: boolean; cantCastWhileRooted: boolean; key: string;
};

export type RecallReason = 'move' | 'attack' | 'spell' | 'item' | 'summoner' | 'damage' | 'death' | 'stun' | 'knockup' | 'root' | 'silence' | 'dash' | 'ai';
export interface RecallState { u: Unit; startAt: number; channelAt: number; endAt: number; phase: 'cast' | 'channel'; from: Vec }

export class Recall {
  private st = new Map<Unit, RecallState>();
  constructor(public w: World) {}
  /** 当前的回城状态（没有 = null），HUD / 特效读 */
  state(u: Unit): RecallState | null { return this.st.get(u) ?? null; }
  get active() { return this.st.size > 0; }
  /** 开始回城。失败返回原因：'off' | 'dead' | 'active' | 'busy' | 'rooted' | 'stunned' | 'dash' */
  start(u: Unit): 'ok' | string {
    const w = this.w;
    if (!w.classic || !RECALL_CFG.enabled.map11) return 'off';
    if (!u.alive || w.winner) return 'dead';
    if (this.st.has(u)) return 'active'; // 未核实：重复按键不做任何事
    if (RECALL_CFG.cantCastWhileRooted && (u.rooted || u.stunned)) return u.rooted ? 'rooted' : 'stunned';
    if (u.dash) return 'dash';
    if (u.castLock > 0 || u.windup) return 'busy';
    // 站定：清掉移动 / 目标 / 待施法（起手期间不能走，走就是打断）
    u.target = null; u.pending = null; u.path = []; u.dest = null;
    if (RECALL_CFG.breaksStealth && u.stealthed) u.stealthed = false;
    const T = w.time; const c = RECALL_CFG.cast;
    this.st.set(u, { u, startAt: T, channelAt: T + c.castTime, endAt: T + c.castTime + c.channelTime * (w.jungle?.recallMul(u) ?? 1), /* gameplay1 R1：男爵之手强化回城（引导 ×0.5，非 wad：Wiki） */ phase: 'cast', from: [u.x, u.z] });
    w.events.push({ t: 'recall', ev: 'start', u, x: u.x, z: u.z });
    return 'ok';
  }
  /** 主动取消（HUD / 键盘再次下达别的命令之外的入口，测试用） */
  cancel(u: Unit, reason: RecallReason) {
    const s = this.st.get(u); if (!s) return false;
    this.st.delete(u); this.w.events.push({ t: 'recall', ev: 'interrupt', u, reason, x: u.x, z: u.z, phase: s.phase, left: Math.max(0, s.endAt - this.w.time) }); return true;
  }
  /** World.cmdMove / cmdAttack：玩家下达移动 / 攻击命令 */
  onOrder(u: Unit, kind: 'move' | 'attack') {
    const s = this.st.get(u); if (!s || !RECALL_CFG.interrupt[kind]) return;
    if (s.phase === 'cast' && !RECALL_CFG.interrupt.cancelableDuringCast) return;
    this.cancel(u, kind);
  }
  /** World.useItem：成功用了主动装备（id 不在允许表里就打断） */
  onItem(u: Unit, id: string) { if (this.st.has(u) && !RECALL_CFG.items.allowed.includes(id)) this.cancel(u, 'item'); }
  /** Summoners.cast：成功放了召唤师技能（在打断表里才打断；允许表里的不打断；两张表都没有的按「未核实」不打断） */
  onSummoner(u: Unit, spell: string) { if (this.st.has(u) && RECALL_CFG.summoners.interrupt.includes(spell)) this.cancel(u, 'summoner'); }
  /** World.damage：扣完护盾后落到生命的伤害 > 0。最后 noInterruptTail 秒内不打断。 */
  onDamage(u: Unit, dmg: number) {
    const s = this.st.get(u); if (!s || dmg <= 0 || !RECALL_CFG.interrupt.damage) return;
    if (this.w.time >= s.endAt - RECALL_CFG.noInterruptTail) return;
    this.cancel(u, 'damage');
  }
  /** 每个逻辑步（World.step 早段）：状态类打断 + 起手 → 引导 → 完成 */
  step(_dt: number) {
    if (!this.st.size) return;
    const w = this.w; const T = w.time; const I = RECALL_CFG.interrupt;
    for (const s of [...this.st.values()]) {
      const u = s.u;
      if (!u.alive) { if (I.death) this.cancel(u, 'death'); continue; }
      const why: RecallReason | null =
        u.buffs.some(b => b.kind === 'stun') && I.stun ? 'stun' : u.buffs.some(b => b.kind === 'knockup') && I.knockup ? 'knockup' :
        u.rooted && I.root ? 'root' : u.silenced && I.silence ? 'silence' : u.dash && I.dash ? 'dash' :
        u.castLock > 0 && I.spell ? 'spell' : u.windup && I.attack ? 'attack' : null;
      if (why) { this.cancel(u, why); continue; }
      if (s.phase === 'cast' && T >= s.channelAt) { s.phase = 'channel'; w.events.push({ t: 'recall', ev: 'channel', u, x: u.x, z: u.z, left: s.endAt - T }); }
      if (T >= s.endAt) this.finish(s);
    }
  }
  private finish(s: RecallState) {
    const u = s.u; this.st.delete(u);
    const [x, z] = u.spawn; const from: Vec = [u.x, u.z];
    u.x = u.px = x; u.z = u.pz = z; u.path = []; u.dest = null; u.target = null; u.pending = null; u.windup = null;
    this.w.events.push({ t: 'recall', ev: 'arrive', u, x, z, from });
    this.w.roleQuest?.onRecall(u); // gameplay1 batch2 B15：回城后 12 秒不得被动点（只峡谷有 roleQuest）
  }
}
