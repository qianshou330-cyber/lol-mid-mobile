/**
 * 联机第 ② 步：一局对局的推进器 = World + 指令队列 + tick 计数 + 逐秒哈希。
 *
 * 每个 tick（1/30 秒）：
 *   1. 指令队列取出 tick == 当前 tick 的指令，按 (座位号, 到达顺序 seq) 排序后依次执行（commands.ts execCommand）；
 *   2. World.step(1/30, AI)；
 *   3. 撤销栈按本 tick 的只读事件清栈（原来在 gameApp.processEvents 里做，挪进来是为了无头回放也一样）；
 *   4. tick + 1；每 30 tick（1 秒）记一次状态哈希（hashEvery > 0 时）。
 *
 * 输入延迟（delay，单位 tick）：
 *  - 单机（delay = 0）：指令「立即执行」——在两次 step 之间收到的指令，执行时机和「下一个 tick 开头执行」完全等价
 *    （两次 step 之间模拟状态不变，也没有别的座位），所以手感和改造前一样（0 延迟），而且发指令的界面能马上拿到结果（金币不足之类的提示）。
 *    记录下来的 tick = 下一个要跑的 tick，回放时在那个 tick 开头执行，结果逐位相同（tools/sim/replay_check.ts 验证）。
 *  - 锁步联机（第 ③ 步，delay = 2–4）：指令排到 tick + delay，到点才执行；结果通过回调通知本地界面。
 */
import type { World, Unit } from './world';
import type { SumSetup } from './summoners'; // gap 召唤师技能 B1
import { execCommand, seatOf, type Command, type CmdArgs, type CmdType, type CmdResult } from './commands';
import { stateHash } from './stateHash';

export class CommandQueue {
  /** 已执行的全部指令（按执行顺序），录像 / 回放用 */
  readonly log: Command[] = [];
  private pending: Command[] = [];
  private cbs = new Map<number, (r: CmdResult) => void>();
  private seq = 0;
  /** 收到时已经过了执行 tick 的指令数（锁步里不该发生；发生说明网络层有问题） */
  late = 0;
  constructor(private m: Match, public delay = 0) {}
  get immediate() { return this.delay === 0; }
  /** 本地发指令。delay = 0 时立即执行并返回结果；否则排队、返回 undefined，结果到点后走 onResult。返回值第二项是 seq。 */
  submit<T extends CmdType>(seat: number, type: T, args: CmdArgs[T], onResult?: (r: CmdResult) => void): CmdResult {
    const c: Command<T> = { tick: this.m.tick + this.delay, seat, seq: this.seq++, type, args };
    if (this.immediate) { const r = this.exec(c); onResult?.(r); return r; }
    if (onResult) this.cbs.set(c.seq, onResult);
    this.pending.push(c); return undefined;
  }
  /** 收别处来的指令（回放文件 / 以后的 WebSocket）。seq 用对方给的 */
  receive(c: Command) { if (c.tick < this.m.tick) { this.late++; return; } this.pending.push(c); this.seq = Math.max(this.seq, c.seq + 1); }
  /** 还没执行的指令数（可按座位筛） */
  inFlight(seat?: number) { return seat === undefined ? this.pending.length : this.pending.filter(c => c.seat === seat).length; }
  /** tick 开头调用：执行本 tick 的指令，顺序 = 座位号、再按 seq */
  runTick(tick: number) {
    if (!this.pending.length) return;
    const now = this.pending.filter(c => c.tick <= tick); if (!now.length) return;
    this.pending = this.pending.filter(c => c.tick > tick);
    now.sort((a, b) => a.tick - b.tick || a.seat - b.seat || a.seq - b.seq);
    for (const c of now) { const r = this.exec(c); const cb = this.cbs.get(c.seq); if (cb) { this.cbs.delete(c.seq); cb(r); } }
  }
  private exec(c: Command): CmdResult {
    const u = this.m.seats[c.seat]; this.log.push(c);
    if (!u || (!u.controlled && c.type !== 'bot')) return undefined; // 电脑座位 / 空座位：丢弃（联机的 bot 系统指令除外）
    return execCommand(this.m.w, u, c);
  }
}

/** 开局参数（回放 / 以后建房时广播给各端）。按这些参数 + 指令表就能重建同一局 */
export interface MatchSetup {
  seed: number; map: string;
  /** 英雄加入顺序（决定单位编号，必须一致）：[座位, 英雄 id] */
  order: [number, string][];
  /** 真人座位 */
  humans: number[];
  /** 手动加点的座位（开局退点） */
  manualLevel: number[];
  /** gap 召唤师技能 B1：召唤师技能装配（座位 → [D, F]）+ 电脑放不放。旧回放 / 旧房间没有这个字段 = 不装配（大乱斗）/ 按分路表（峡谷），结果与旧版相同 */
  summoners?: SumSetup;
}

export class Match {
  /** 下一个要跑的 tick（0 起） */
  tick = 0;
  readonly queue: CommandQueue;
  /** 座位 0–9 → 英雄（蓝 0–4，红 5–9） */
  seats: (Unit | null)[] = new Array(10).fill(null);
  /** 逐秒哈希：[tick, 哈希]。hashEvery = 0 时不记 */
  readonly hashes: [number, string][] = [];
  constructor(readonly w: World, opts: { delay?: number; hashEvery?: number } = {}) {
    this.queue = new CommandQueue(this, opts.delay ?? 0); this.hashEvery = opts.hashEvery ?? 30; this.bindSeats();
  }
  hashEvery: number;
  /** 英雄都加完后调用（构造时也会调一次） */
  bindSeats() { this.seats = new Array(10).fill(null); for (const u of this.w.champions()) if (u.slot >= 0) this.seats[seatOf(u)] = u; }
  seatOf(u: Unit) { return seatOf(u); }
  /** 推进一个 tick（固定 1/30 秒） */
  step(think?: (w: World, u: Unit) => void, dt = 1 / 30) {
    this.queue.runTick(this.tick);
    this.w.step(dt, think);
    for (const e of this.w.events) this.w.hist.onEvent(e);
    this.tick++;
    if (this.hashEvery > 0 && this.tick % this.hashEvery === 0) this.hashes.push([this.tick, stateHash(this.w)]);
  }
  hash() { return stateHash(this.w); }
  /** 当前对局的开局参数（英雄加入顺序按 units 里的先后） */
  setup(map: string): MatchSetup {
    const champs = this.w.champions();
    const S = this.w.summoners; const sum: SumSetup | undefined = S?.explicit ? { loadout: S.explicit, ai: S.aiOn } : undefined;
    return { seed: this.w.seed, map, order: champs.map(u => [seatOf(u), u.def!.id]), humans: champs.filter(u => u.controlled).map(seatOf), manualLevel: champs.filter(u => u.manualLevel).map(seatOf), ...(sum ? { summoners: sum } : {}) };
  }
}
