/**
 * 极地大乱斗选英雄规则（纯逻辑，不含界面；按 V8.11–V25.12 的原版「重随 + 替补席」规则，出处见 share/aram3d/polish/champselect/README.md）：
 * - 开局：按座位顺序给 10 人各随机一个英雄，从「可上场英雄 − 本局已随到过的英雄」里抽，全场不重复（两队之间也不重复）。
 * - 重随：消耗 1 个重随点（每人最多存 2 个），从「可上场 − 本局已随到过」里再抽一个；原来的英雄放进本队替补席（按先后顺序排在后面）。
 * - 替补席：同队任何人都可以点替补席里的英雄换过来，自己原来的英雄进替补席。对方看不到我方替补席和英雄。
 * - 交换：同队两人互换英雄，需要对方接受。
 * - 锁定：沿用 M3 的流程（锁定后不能再重随 / 换 / 交换；倒计时结束全部自动锁定）。
 * 电脑：各自有随机的英雄偏好，会重随、拿替补席、发起和响应交换，带随机延迟。
 * 时间全部由 update(dt) 推进（截图脚本可逐帧步进）。
 */
export const DRAFT = {
  /** 原版：每人最多 2 个重随点，每个需要 250 点大乱斗积分 */
  maxCredits: 2, creditCost: 250,
  /** 原版：每局结束获得 65 + 1.5 × 可用英雄数 积分（向下取整） */
  pointsBase: 65, pointsPerChamp: 1.5,
  /** 本地设定（原版没查到公开数值）：交换请求多少秒没回应就作废 */
  tradeTimeout: 8,
};
export type Rng = () => number;
/** 可复现的随机数（截图 / 录屏用 ?seed=） */
export function mulberry32(seed: number): Rng { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export interface DSeat {
  name: string; bot: boolean; team: 0 | 1; champ: string; credits: number; locked: boolean;
  /** 电脑的英雄偏好 0~1 */
  taste: Record<string, number>;
  /** 电脑：下次思考的时间、锁定时间 */
  next: number; lockAt: number;
}
export interface Trade { id: number; from: number; to: number; give: string; get: string; t0: number; state: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled'; respondAt: number }
export type DEventKind = 'roll' | 'reroll' | 'bench' | 'trade_req' | 'trade_ok' | 'trade_no' | 'trade_exp' | 'lock';
export interface DEvent { t: number; kind: DEventKind; seat: number; other?: number; champ?: string; champ2?: string }

export class AramDraft {
  seats: DSeat[] = []; bench: [string[], string[]] = [[], []]; rolled = new Set<string>(); trades: Trade[] = []; events: DEvent[] = []; t = 0;
  private tradeN = 0;
  /**
   * allowed：仅约束非电脑座位（玩家）可随到 / 重随 / 替补 / 交换到的英雄，通常是 availableIds() ∩ playableIds()。
   * 不传或为空时与原来一样，全池可上场。电脑仍从完整 pool 抽，不缩小公共奖池。
   */
  constructor(public pool: string[], init: { name: string; bot: boolean; team: 0 | 1; credits: number }[], public rng: Rng = Math.random, public allowed: string[] | null = null) {
    this.seats = init.map(s => ({ ...s, champ: '', locked: false, taste: Object.fromEntries(pool.map(c => [c, this.rng()])), next: 1 + this.rng() * 2.5, lockAt: 0 }));
    // 开局随机：按座位顺序抽，全场不重复（可上场英雄不够 10 个时才允许两队重复，并在 README 里说明）
    for (let i = 0; i < this.seats.length; i++) { const c = this.draw(this.restrict(i)); this.seats[i].champ = c; this.emit('roll', i, { champ: c }); }
  }
  /** 玩家座位的拥有/周免名单；电脑不受限 */
  private restrict(i: number): string[] | null {
    if (!this.allowed || this.seats[i].bot) return null;
    return this.allowed;
  }
  /** 从「可上场 − 本局已随到过」里随机抽一个；抽完了返回空串。only 只缩小玩家的抽取，不改公共奖池。 */
  private draw(only?: string[] | null): string {
    let c = this.pool.filter(id => !this.rolled.has(id));
    if (only) {
      const pref = c.filter(id => only.includes(id));
      if (!pref.length) return '';
      c = pref;
    } else if (!c.length && this.rolled.size < this.seats.length) {
      c = this.pool.filter(id => !this.seats.some(s => s.champ === id)); // 兜底：英雄不够 10 个
    }
    if (!c.length) return '';
    const id = c[Math.floor(this.rng() * c.length)]; this.rolled.add(id); return id;
  }
  private emit(kind: DEventKind, seat: number, o: Partial<DEvent> = {}) { this.events.push({ t: this.t, kind, seat, ...o }); }
  allies(i: number) { return this.seats.map((_s, k) => k).filter(k => k !== i && this.seats[k].team === this.seats[i].team); }
  canRollMore() { return this.pool.some(id => !this.rolled.has(id)); }
  canReroll(i: number) {
    const s = this.seats[i]; if (s.locked || s.credits <= 0) return false;
    const only = this.restrict(i);
    if (only) return this.pool.some(id => !this.rolled.has(id) && only.includes(id));
    return this.canRollMore();
  }
  reroll(i: number) {
    if (!this.canReroll(i)) return false; const s = this.seats[i]; const old = s.champ; const c = this.draw(this.restrict(i)); if (!c) return false;
    s.credits--; this.bench[s.team].push(old); s.champ = c; this.cancelTradesOf(i); this.emit('reroll', i, { champ: c, champ2: old }); return true;
  }
  canBench(i: number, champ: string) {
    const s = this.seats[i]; if (s.locked || !this.bench[s.team].includes(champ)) return false;
    const only = this.restrict(i); return !only || only.includes(champ);
  }
  benchSwap(i: number, champ: string) {
    if (!this.canBench(i, champ)) return false; const s = this.seats[i]; const b = this.bench[s.team]; const k = b.indexOf(champ);
    const old = s.champ; b.splice(k, 1); b.push(old); s.champ = champ; this.cancelTradesOf(i); this.emit('bench', i, { champ, champ2: old }); return true;
  }
  pendingOf(i: number) { return this.trades.find(t => t.state === 'pending' && (t.from === i || t.to === i)); }
  canTrade(from: number, to: number) {
    const a = this.seats[from], b = this.seats[to];
    if (!(from !== to && a.team === b.team && !a.locked && !b.locked && !this.pendingOf(from) && !this.pendingOf(to))) return false;
    const rf = this.restrict(from); if (rf && !rf.includes(b.champ)) return false;
    const rt = this.restrict(to); if (rt && !rt.includes(a.champ)) return false;
    return true;
  }
  requestTrade(from: number, to: number) {
    if (!this.canTrade(from, to)) return null; const a = this.seats[from], b = this.seats[to];
    const tr: Trade = { id: ++this.tradeN, from, to, give: a.champ, get: b.champ, t0: this.t, state: 'pending', respondAt: this.t + 1 + this.rng() * 2.2 };
    this.trades.push(tr); this.emit('trade_req', from, { other: to, champ: a.champ, champ2: b.champ }); return tr;
  }
  respond(id: number, accept: boolean) {
    const tr = this.trades.find(t => t.id === id); if (!tr || tr.state !== 'pending') return false;
    const a = this.seats[tr.from], b = this.seats[tr.to];
    if (!accept || a.locked || b.locked || a.champ !== tr.give || b.champ !== tr.get) { tr.state = 'declined'; this.emit('trade_no', tr.to, { other: tr.from }); return false; }
    const rf = this.restrict(tr.from); const rt = this.restrict(tr.to);
    if ((rf && !rf.includes(tr.get)) || (rt && !rt.includes(tr.give))) { tr.state = 'declined'; this.emit('trade_no', tr.to, { other: tr.from }); return false; }
    tr.state = 'accepted'; a.champ = tr.get; b.champ = tr.give;
    // 电脑答应了交换就认下换来的英雄（不再马上想换回去）
    for (const s of [a, b]) if (s.bot) s.taste[s.champ] = Math.max(s.taste[s.champ], s.taste[s === a ? tr.give : tr.get] + 0.01); this.emit('trade_ok', tr.from, { other: tr.to, champ: a.champ, champ2: b.champ }); return true;
  }
  private cancelTradesOf(i: number) { for (const tr of this.trades) if (tr.state === 'pending' && (tr.from === i || tr.to === i)) tr.state = 'cancelled'; }
  lock(i: number) { const s = this.seats[i]; if (s.locked) return; s.locked = true; this.cancelTradesOf(i); this.emit('lock', i, { champ: s.champ }); }
  lockAll() { this.seats.forEach((_s, i) => this.lock(i)); }

  /** 电脑锁定时间：timeLeft 为倒计时总长（秒） */
  planBots(total: number) { for (const s of this.seats) if (s.bot) s.lockAt = total * (0.55 + this.rng() * 0.38); }
  update(dt: number) {
    this.t += dt;
    for (const tr of this.trades) {
      if (tr.state !== 'pending') continue;
      if (this.t - tr.t0 >= DRAFT.tradeTimeout) { tr.state = 'expired'; this.emit('trade_exp', tr.from, { other: tr.to }); continue; }
      const b = this.seats[tr.to];
      if (b.bot && this.t >= tr.respondAt) { const want = b.taste[tr.give] >= b.taste[tr.get] - 0.05 || this.rng() < 0.35; this.respond(tr.id, want); }
    }
    this.seats.forEach((s, i) => { if (s.bot && !s.locked && this.t >= s.next) { s.next = this.t + 1.2 + this.rng() * 2.4; this.think(i); } });
  }
  /** 电脑一次思考：替补席有更想要的就拿；英雄不喜欢且有重随点就重随；偶尔找队友交换；到点锁定 */
  private think(i: number) {
    const s = this.seats[i]; const my = s.taste[s.champ] ?? 0; const pend = this.pendingOf(i);
    if (this.t >= s.lockAt && !pend) { this.lock(i); return; }
    if (pend) return;
    const best = this.bench[s.team].slice().sort((a, b) => s.taste[b] - s.taste[a])[0];
    if (best && s.taste[best] > my + 0.15 && this.rng() < 0.7) { this.benchSwap(i, best); return; }
    if (my < 0.45 && s.credits > 0 && this.rng() < 0.6) { this.reroll(i); return; }
    if (this.rng() < 0.3) {
      const cand = this.allies(i).filter(k => this.canTrade(i, k) && s.taste[this.seats[k].champ] > my + 0.2);
      if (cand.length) this.requestTrade(i, cand[Math.floor(this.rng() * cand.length)]);
    }
  }
}

/** 玩家的重随积分（本机 localStorage，不联网）：首次进入时给满 2 个重随点（本地设定），每局结束按原版公式加分，满 2 个后不再累积 */
const PKEY = 'aram3d.rerollPoints';
export function loadRerollPoints() { try { const v = localStorage.getItem(PKEY); if (v !== null && !isNaN(+v)) return Math.max(0, Math.min(DRAFT.maxCredits * DRAFT.creditCost, +v)); } catch { /* 无痕模式 */ } return DRAFT.maxCredits * DRAFT.creditCost; }
export function saveRerollPoints(p: number) { try { localStorage.setItem(PKEY, String(Math.round(p))); } catch { /* 忽略 */ } }
export function creditsOf(points: number) { return Math.min(DRAFT.maxCredits, Math.floor(points / DRAFT.creditCost)); }
export function pointsPerGame(available: number) { return Math.floor(DRAFT.pointsBase + DRAFT.pointsPerChamp * available); }
