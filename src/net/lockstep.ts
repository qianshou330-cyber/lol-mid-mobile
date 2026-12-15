/**
 * 联机第 ③ 步：锁步（lockstep）对局同步。
 *
 * 模型：「房主排程」锁步。所有客户端都跑完整模拟（同一个种子、同一份指令表 → 逐位相同，靠第 ② 步的 Match / commands / stateHash
 * 和第 ③ 步 A 的确定性数学保证）。服务器只转发。
 *  - 房主每跑一个 tick T 之前，把收到的所有指令（自己的 + 队友发来的）排到 tick F = T + delay（delay = 2–4，默认 3），
 *    F 及以前的指令从此「定稿」。每 3 个 tick 打一个包 { f: F, c: 新定稿的指令, h: 新的逐秒哈希 } 发给所有人（约 10 包 / 秒）。
 *  - 队友只能跑到已定稿的 tick（M.tick ≤ final）；收不到包就原地等，落后了就一帧多跑几步追上。
 *  - 每秒（30 tick）各端记一次状态哈希。队友把自己的哈希报给房主，并和房主包里的哈希比对；不一致就记日志、弹提示。
 *  - 掉线：服务器通知房主，房主排一条 bot{on:true} 指令，到点后所有端同时把这个英雄交给电脑。
 *    重连（刷新页面或网络恢复，同一个 cid）：房主把开局参数 + 全部已定稿指令发过去，对方从 tick 0 快进追上，然后报 live，
 *    房主再排 bot{on:false} 交还控制。
 *  - 房主刷新页面：向队友要回指令表，同样快进追上后继续排程（期间所有人暂停）。
 */
import type { Match } from '../game/sim/match';
import type { Command, CmdArgs, CmdType } from '../game/sim/commands';
import type { NetClient, ServerMsg } from './netClient';
import { validRunePage, type RunePage } from '../game/sim/runeCatalog';

export interface NetHuman { seat: number; cid: string; name: string }
/** summoners（gap 召唤师技能，可选）：房主定的召唤师技能装配 { v: 1, loadout: 座位号 → [D, F], ai? }。
 *  兼容：不带这个字段 = 旧行为（大乱斗没有召唤师技能、峡谷按分路表），旧房主发的开局参数在新客户端上照旧；
 *  JSON 里多一个字段，旧客户端 / 房间服务器原样忽略或转发。v = 字段格式版本号，客户端只认 v === 1，其他值当作没带。
 *  注意：房主只应在全房都是新客户端时带上（旧客户端会无视它→ 模拟不同 → 逐秒哈希报分叉，不会静默错下去）。 */
export interface NetSumSetup { v: 1; loadout: Record<number, [string | null, string | null]>; ai?: boolean }
/** runes（gameplay1 B2 手游符文 WR4，可选）：{ v: 1, pages: 座位号 → 符文页 }。只放真人自选的页；没带的座位用默认页。兼容规则同 summoners（房主只在全房都报过 rune1 时带） */
export interface NetRuneSetup { v: 1; pages: Record<number, RunePage> }
export interface NetSetup { seed: number; blue: string[]; red: string[]; humans: NetHuman[]; delay: number; summoners?: NetSumSetup; runes?: NetRuneSetup }
/** 取开局参数里的符文页（没带 / 版本不认识 = null；不合法的页丢掉） */
export function netRuneSetup(s: NetSetup | null | undefined): { pages: Record<number, RunePage> } | null {
  const x = s?.runes; if (!x || x.v !== 1 || !x.pages || typeof x.pages !== 'object') return null;
  const pages: Record<number, RunePage> = {}; for (const [k, p] of Object.entries(x.pages)) if (validRunePage(p) && +k >= 0 && +k <= 9) pages[+k] = p;
  return Object.keys(pages).length ? { pages } : null;
}
/** 取开局参数里的召唤师技能装配（没带 / 版本不认识 = null） */
export function netSumSetup(s: NetSetup | null | undefined): { loadout: NetSumSetup['loadout']; ai?: boolean } | null {
  const x = s?.summoners; if (!x || x.v !== 1 || !x.loadout || typeof x.loadout !== 'object') return null;
  return { loadout: x.loadout, ai: x.ai };
}
type Pend = { seat: number; type: CmdType; args: any };

export const NET = { delay: 3, batch: 3, loadTimeout: 90, maxCatchUp: 90 };

export class NetGame {
  M: Match | null = null;
  /** 已定稿的最后一个 tick（-1 = 还没有） */
  final = -1;
  started = false;
  /** 全部已定稿指令（房主：自己排的；队友：收到的）——重连时整份发给对方 */
  readonly all: Command[] = [];
  private pend: Pend[] = [];
  private batch: Command[] = [];
  private hBatch: [number, string][] = [];
  private seq = 0;
  private seqs = new Set<number>();
  private hashSent = 0; private hashChecked = 0;
  readonly desyncs: { tick: number; seat: number; mine: string; theirs: string }[] = [];
  /** 房主：每个座位最近一次报上来的哈希检查结果 */
  readonly peerOk: Record<number, { tick: number; ok: boolean }> = {};
  readonly bots = new Set<number>();
  private loaded = new Set<string>(); private loadT0 = 0;
  /** 等待开局参数 / 指令表的重连者（房主刷新页面时也用） */
  needSync = false; wantLive = false;
  tip: (s: string) => void = () => {};
  log: (s: string) => void = s => console.info('[net] ' + s);
  /** 收到同步数据、需要从 tick 0 建局时（刷新页面重连） */
  onSetup: (s: NetSetup) => void = () => {};
  constructor(readonly c: NetClient, public setup: NetSetup | null, readonly mySeat: number) {}
  get host() { return this.c.isHost; }
  get delay() { return this.setup?.delay ?? NET.delay; }
  seatOfCid(cid: string) { return this.setup?.humans.find(h => h.cid === cid)?.seat ?? -1; }

  attach(M: Match) {
    this.M = M; M.queue.delay = this.delay; // 本地 submit 不再立即执行（gameApp 的 order 在联机时改走 net.order）
    for (const c of this.all) M.queue.receive(c); // 建局之前（重连加载期间）收到的指令
  }
  /** 本机玩家的指令 */
  order<T extends CmdType>(type: T, args: CmdArgs[T]) {
    if (!this.started || this.mySeat < 0) return;
    if (this.host) this.pend.push({ seat: this.mySeat, type, args });
    else this.c.toHost({ k: 'cmd', type, args });
  }
  // ---------------- 推进 ----------------
  /** 跑下一个 tick 之前调用；false = 还不能跑（没开局 / 没定稿） */
  beforeStep(): boolean {
    const M = this.M; if (!M || !this.started || this.needSync) return false;
    if (!this.host) return M.tick <= this.final;
    const F = M.tick + this.delay;
    if (F <= this.final) return true; // 房主刷新页面后追赶中：这些 tick 早已定稿（队友可能已经跑过），不往里排新指令
    if (this.pend.length) {
      const p = this.pend; this.pend = [];
      for (const x of p) { const cmd: Command = { tick: F, seat: x.seat, seq: this.seq++, type: x.type, args: x.args }; M.queue.receive(cmd); this.all.push(cmd); this.seqs.add(cmd.seq); this.batch.push(cmd); }
    }
    this.final = F;
    if (M.tick % NET.batch === 0 || this.batch.length > 20) this.flush();
    return true;
  }
  private flush() { if (!this.host) return; const d: any = { k: 'b', f: this.final }; if (this.batch.length) d.c = this.batch; if (this.hBatch.length) d.h = this.hBatch; this.c.toAll(d); this.batch = []; this.hBatch = []; }
  /** 跑完一个 tick 之后调用：处理新出的逐秒哈希 */
  afterStep() {
    const M = this.M!; const H = M.hashes;
    for (; this.hashChecked < H.length; this.hashChecked++) {
      const [t, h] = H[this.hashChecked];
      if (this.host) this.hBatch.push([t, h]);
      else this.myH.set(t, h); // 先记自己的，等房主包里的到了再比（checkHost）
    }
    if (!this.host) { this.checkHost(); if (H.length - this.hashSent >= 1 && M.tick % 30 === 0) { this.c.toHost({ k: 'h', l: H.slice(this.hashSent) }); this.hashSent = H.length; } }
  }
  private myH = new Map<number, string>(); private theirH = new Map<number, string>();
  private checkHost() {
    for (const [t, h] of this.theirH) { const mine = this.myH.get(t); if (mine === undefined) continue; this.theirH.delete(t); if (mine !== h) this.desync(t, -1, mine, h); }
  }
  private desync(tick: number, seat: number, mine: string, theirs: string) {
    if (this.desyncs.length < 200) this.desyncs.push({ tick, seat, mine, theirs });
    console.warn(`[net] 状态哈希不一致 tick ${tick} 座位 ${seat}：本机 ${mine} / 对方 ${theirs}`);
    if (this.desyncs.length === 1) this.tip(`联机状态不一致（第 ${Math.round(tick / 30)} 秒）：已记录日志`);
  }
  /** 队友：已定稿但还没跑的 tick 数（> 0 时可以多跑几步追上） */
  behind() { return this.M ? this.final - this.M.tick : 0; }

  // ---------------- 消息 ----------------
  onServer(m: ServerMsg) {
    if (m.t === 'peer' && this.host) {
      const seat = this.seatOfCid(m.cid); if (seat < 0) return;
      if (m.ev === 'leave') { this.log(`座位 ${seat} 掉线 → 电脑接管`); this.tip(`${this.nameOf(seat)} 掉线，电脑接管`); this.setBot(seat, true); }
      else if (m.ev === 'rejoin' || m.ev === 'join') { this.log(`座位 ${seat} 重连 → 发送指令表`); this.sendSync(m.cid); }
      return;
    }
    if (m.t !== 'msg') return;
    const d = m.d; if (!d || typeof d !== 'object') return;
    if (this.host) this.hostMsg(m.from, d); else this.guestMsg(d);
  }
  private nameOf(seat: number) { return this.setup?.humans.find(h => h.seat === seat)?.name ?? `座位${seat}`; }
  private setBot(seat: number, on: boolean) {
    if (on === this.bots.has(seat)) return; if (on) this.bots.add(seat); else this.bots.delete(seat);
    this.pend.push({ seat, type: 'bot', args: { on } });
  }
  private hostMsg(from: string, d: any) {
    const seat = this.seatOfCid(from);
    switch (d.k) {
      case 'cmd': if (seat >= 0 && this.started && typeof d.type === 'string' && d.type !== 'bot' && d.args && typeof d.args === 'object') this.pend.push({ seat, type: d.type, args: d.args }); return;
      case 'loaded': this.loaded.add(from); return;
      case 'h': if (seat >= 0 && Array.isArray(d.l)) for (const [t, h] of d.l) { const mine = this.M?.hashes.find(x => x[0] === t)?.[1]; if (mine === undefined) continue; this.peerOk[seat] = { tick: t, ok: mine === h }; if (mine !== h) this.desync(t, seat, mine, h); } return;
      case 'live': if (seat >= 0) { this.log(`座位 ${seat} 已追上 → 交还控制`); this.tip(`${this.nameOf(seat)} 已重连`); this.setBot(seat, false); } return;
      case 'resume': if (seat >= 0) this.sendSync(from); return;
      case 'sync': if (this.needSync) this.recvSync(d); return; // 房主刷新页面后向队友要回的指令表
    }
  }
  private guestMsg(d: any) {
    switch (d.k) {
      case 'b': if (this.needSync) return; if (Array.isArray(d.c)) for (const c of d.c) this.recvCmd(c); if (typeof d.f === 'number') this.final = Math.max(this.final, d.f);
        if (Array.isArray(d.h)) for (const [t, h] of d.h) this.theirH.set(t, h); return;
      case 'go': this.started = true; this.log('开局'); return;
      case 'sync': this.recvSync(d); return;
      case 'need-sync': if (this.M && this.started) this.c.toHost({ k: 'sync', setup: this.setup, c: this.all, f: this.final, go: true, bots: [...this.bots] }); return;
      case 'tip': if (typeof d.s === 'string') this.tip(d.s); return;
    }
  }
  private recvCmd(c: Command) { if (this.seqs.has(c.seq)) return; this.seqs.add(c.seq); this.M?.queue.receive(c); this.all.push(c); this.seq = Math.max(this.seq, c.seq + 1); if (c.type === 'bot') { if ((c.args as any).on) this.bots.add(c.seat); else this.bots.delete(c.seat); } }
  private sendSync(cid: string) { if (!this.setup) return; this.c.to(cid, { k: 'sync', setup: this.setup, c: this.all, f: this.final, go: this.started }); }
  private recvSync(d: any) {
    if (!d.setup) return;
    const first = !this.setup;
    if (first) { this.setup = d.setup; this.wantLive = !this.host; }
    this.applySync(d.c ?? [], d.f ?? -1); if (d.go) this.started = true;
    if (first) this.onSetup(d.setup); // 刷新页面重连：建局（加载期间继续收包，指令先存在 all 里，attach 时交给 Match）
  }
  private applySync(cmds: Command[], f: number) {
    for (const c of cmds) this.recvCmd(c);
    this.final = Math.max(this.final, f); this.needSync = false;
    if (this.host) { for (const c of cmds) if (c.type === 'bot') { if ((c.args as any).on) this.bots.add(c.seat); else this.bots.delete(c.seat); } }
  }
  /** 本机加载完成（模型都好了）。房主等所有真人都报 loaded（或超时）再发 go */
  loadedLocal() {
    this.loadT0 = performance.now();
    if (!this.host) { this.c.toHost({ k: 'loaded' }); return; }
    this.loaded.add(this.c.cid);
  }
  /** 每帧调用（房主：检查能不能开局） */
  frame() {
    if (this.wantLive && !this.needSync && this.started && this.M && this.behind() <= this.delay + NET.batch) { this.wantLive = false; this.caughtUp(); }
    if (!this.host || this.started || !this.M || this.needSync || !this.setup || !this.loadT0) return;
    const humans = this.setup.humans;
    const waitFor = humans.filter(h => !this.loaded.has(h.cid) && this.c.members.some(m => m.cid === h.cid && m.online));
    if (waitFor.length && performance.now() - this.loadT0 < NET.loadTimeout * 1000) return;
    for (const h of humans) if (!this.loaded.has(h.cid)) this.setBot(h.seat, true);
    this.started = true; this.c.toAll({ k: 'go' }); this.log('全部加载完成 → 开局');
  }
  /** 重连追赶完成 */
  caughtUp() { if (!this.host) this.c.toHost({ k: 'live' }); }
  /** 队友：同一页面断线后重新连上——暂停推进、丢掉包，等房主的完整指令表（房主收到 resume / 服务器的 rejoin 都会发） */
  reconnected() { if (this.host) { if (this.M && this.started) return; this.requestSync(); return; } if (!this.M) return; this.needSync = true; this.wantLive = true; this.c.toHost({ k: 'resume' }); }
  /** 房主刷新页面回到对局中的房间：向队友要指令表 */
  requestSync() { this.needSync = true; this.c.toAll({ k: 'need-sync' }); }
  stats() {
    const M = this.M;
    return { host: this.host, seat: this.mySeat, tick: M?.tick ?? -1, final: this.final, started: this.started, behind: this.behind(), cmds: this.all.length, hashes: M?.hashes.length ?? 0, desyncs: this.desyncs.length, bots: [...this.bots], rtt: Math.round(this.c.rtt), sentBytes: this.c.sentBytes, recvBytes: this.c.recvBytes, sentMsgs: this.c.sentMsgs, recvMsgs: this.c.recvMsgs, peerOk: this.peerOk, needSync: this.needSync };
  }
}
