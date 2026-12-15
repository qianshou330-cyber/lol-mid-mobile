/**
 * gaps B9 第 2 阶段（只峡谷）：元素峡谷的玩法部分。riftTerrain.ts 持有本类，地形生效（applied）后按锁定元素开启：
 *  - 云端（air）：风带加速区。在区内的英雄 +20% 移速（wad CloudZoneSpeedBuffMSInc），脱战 +35%（非 wad：Wiki V10.12）。
 *  - 海克斯科技（hextech）：4 对海克斯门（基地单向 ×4 + 绕坑双向 ×2，坐标推断）。引导 → 飞行 → 到达；冷却按整对门。
 *    玩家主动用门只走指令队列（commands.ts 'riftgate'）；电脑不用门（遗留）。
 *  - 化学科技（chemtech）：植物强化（plants.ts 的 mutated 分支）+ 额外 8 蜜糖果 / 14 净化果（坐标推断）。
 * 数值和点位全部在 config/rift_elements.json，每项标 wad / 非 wad 读数 / 推断。
 * 确定性：不用随机数、不用三角 / 指数函数（只用 dhypot）；状态进 stateHash（stateHash.ts 峡谷段）。
 */
import cfg from '../../../config/rift_elements.json';
import type { World, Unit, Team } from './world';
import { dhypot } from './dmath';

export const RIFT_EL_CFG = cfg;
const CL = cfg.cloud, HG = cfg.hexgate;

export interface CloudZone { id: string; x: number; z: number; r: number }
export interface RiftGate { idx: number; pair: string; kind: 'base' | 'pit'; team: Team | 0; x: number; z: number; to: number }
interface GateUser { phase: 'walk' | 'channel' | 'travel'; gate: RiftGate; until: number; fx: number; fz: number; tx: number; tz: number; hp: number }

export class RiftElements {
  /** 云：风带（只在 air 生效后非空） */
  zones: CloudZone[] = [];
  /** 云：加速累计（英雄·帧，进 stateHash） */
  cloudTicks = 0;
  /** 海克斯：门（每对两个端点；基地门只有基地端是入口） */
  gates: RiftGate[] = [];
  gatesOpenAt = -1;
  private users = new Map<number, GateUser>();
  /** 整对门冷却：pair → 可再用时刻 */
  readyAt = new Map<string, number>();
  gateUses = 0; gateInterrupts = 0;
  /** 化学科技：植物已强化 */
  mutated = false;
  started: string | null = null;

  constructor(private w: World) {}

  /** riftTerrain.apply() 之后调用一次 */
  start(el: string) {
    if (this.started) return; this.started = el; const w = this.w;
    if (el === 'air') this.zones = CL.zones.map(z => ({ id: z.id, x: z.pos[0], z: z.pos[1], r: z.r }));
    if (el === 'hextech') {
      for (const p of HG.pairs) {
        const a = this.snap(p.a as [number, number]), b = this.snap(p.b as [number, number]); const i = this.gates.length;
        const team = (p as any).team ?? 0;
        this.gates.push({ idx: i, pair: p.id, kind: p.kind as 'base' | 'pit', team, x: a[0], z: a[1], to: i + 1 });
        this.gates.push({ idx: i + 1, pair: p.id, kind: p.kind as 'base' | 'pit', team, x: b[0], z: b[1], to: i });
      }
      this.gatesOpenAt = w.time + HG.spawnAnim.v;
    }
    if (el === 'chemtech' && w.plants) { this.mutated = true; w.plants.mutate(cfg.chemtech); }
    w.events.push({ t: 'riftEl', ev: 'start', x: 0, z: 0, tag: el, n: el === 'air' ? this.zones.length : el === 'hextech' ? this.gates.length : el === 'chemtech' ? cfg.chemtech.honey.length + cfg.chemtech.scryer.length : 0 });
  }
  private snap(p: [number, number]): [number, number] {
    const nav = this.w.nav; if (nav.walkable(p[0], p[1])) return p; const i = nav.nearestWalkable(p[0], p[1], 40); if (i < 0) return p; const c = nav.center(i); return [c[0], c[1]];
  }

  step() {
    if (this.zones.length) this.stepCloud();
    if (this.gates.length) this.stepGates();
  }

  // ---------------- 云：风带加速 ----------------
  zoneAt(x: number, z: number) { for (const c of this.zones) if (dhypot(x - c.x, z - c.z) <= c.r) return c; return null; }
  /** 脱战：combatWindow 秒内没有对英雄造成伤害、也没有受到英雄伤害（推断） */
  outOfCombat(u: Unit) {
    const T = this.w.time; let last = u.champAggroAt;
    for (const [s, t] of u.damagers) if (s.kind === 'champion' && t > last) last = t;
    return T - last >= CL.combatWindow.v;
  }
  private stepCloud() {
    const w = this.w, T = w.time;
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion' || !u.alive) continue;
      if (!this.zoneAt(u.x, u.z)) continue;
      const amt = this.outOfCombat(u) ? CL.msOutOfCombat.v : CL.msInZone.v;
      const b = u.buffs.find(x => x.kind === 'ms' && x.data?.cloudZone);
      if (b) { b.until = T + CL.refresh.v; b.amount = amt; } else { w.addBuff(u, { kind: 'ms', until: T + CL.refresh.v, amount: amt, data: { cloudZone: true } }); w.events.push({ t: 'riftEl', ev: 'cloudZone', u, x: u.x, z: u.z }); }
      this.cloudTicks++;
    }
  }

  // ---------------- 海克斯门 ----------------
  /** 能从这个端点进门吗：基地门只有基地端（a，偶数下标）是入口且只给本队；绕坑门两端、两队都能用 */
  canEnter(u: Unit, g: RiftGate) { return g.kind === 'pit' || (g.idx % 2 === 0 && g.team === u.team); }
  gateAt(x: number, z: number, r = HG.hoverRadius.v) { let best: RiftGate | null = null, bd = r; for (const g of this.gates) { const d = dhypot(g.x - x, g.z - z); if (d < bd) { bd = d; best = g; } } return best; }
  isTraveling(u: Unit) { return this.users.get(u.id)?.phase === 'travel'; }
  phaseOf(u: Unit) { return this.users.get(u.id)?.phase ?? null; }
  open() { return this.gates.length > 0 && this.w.time >= this.gatesOpenAt; }

  /** 指令 'riftgate'（commands.ts）唯一入口。太远先走过去，进入施法距离后开始引导 */
  use(u: Unit, gi: number): string {
    const w = this.w; const g = this.gates[gi];
    if (!g || !u.alive || u.kind !== 'champion') return 'denied';
    if (!this.canEnter(u, g)) return 'denied';
    const st = this.users.get(u.id); if (st && st.phase !== 'walk') return 'busy';
    if ((this.readyAt.get(g.pair) ?? 0) > w.time) return 'cd';
    if (u.stunned || u.silenced || u.rooted) return 'denied';
    if (!this.open() || dhypot(u.x - g.x, u.z - g.z) > HG.castRange.v) {
      w.cmdMove(u, g.x, g.z); this.users.set(u.id, { phase: 'walk', gate: g, until: 0, fx: u.x, fz: u.z, tx: g.x, tz: g.z, hp: u.hp }); return 'walk';
    }
    this.channel(u, g); return 'channel';
  }
  /** 别的指令（commands.ts 在 switch 前调用一次）：走路中 = 取消；引导中 = 打断（非 wad：Wiki）；飞行中不受影响 */
  onOrder(u: Unit, type: string) {
    const st = this.users.get(u.id); if (!st) return;
    if (type === 'riftgate' || type === 'rank' || type === 'buy' || type === 'sell' || type === 'undo' || type === 'bot' || type === 'hold' && st.phase !== 'walk') return;
    if (st.phase === 'walk') { this.users.delete(u.id); return; }
    if (st.phase === 'channel' && type !== 'stop') this.interrupt(u, st, type);
  }
  private channel(u: Unit, g: RiftGate) {
    const w = this.w; w.cmdStop(u); u.target = null; u.pending = null; u.windup = null;
    u.castLock = Math.max(u.castLock, HG.channel.v + 0.05); if (u.stealthed) u.stealthed = false;
    this.users.set(u.id, { phase: 'channel', gate: g, until: w.time + HG.channel.v, fx: u.x, fz: u.z, tx: 0, tz: 0, hp: u.hp });
    w.events.push({ t: 'riftEl', ev: 'gateChannel', u, x: g.x, z: g.z, n: g.idx, until: w.time + HG.channel.v });
  }
  private interrupt(u: Unit, st: GateUser, reason: string) {
    const w = this.w; this.users.delete(u.id); u.castLock = 0; this.gateInterrupts++;
    this.readyAt.set(st.gate.pair, Math.max(this.readyAt.get(st.gate.pair) ?? 0, w.time + HG.interruptLockout.v));
    w.events.push({ t: 'riftEl', ev: 'gateInterrupt', u, x: st.gate.x, z: st.gate.z, n: st.gate.idx, tag: reason });
  }
  private stepGates() {
    const w = this.w, T = w.time;
    for (const [id, st] of [...this.users]) {
      const u = w.unitById(id); if (!u) { this.users.delete(id); continue; }
      if (!u.alive) { this.users.delete(id); u.gateUntargetable = false; continue; }
      const g = st.gate;
      if (st.phase === 'walk') {
        if (this.open() && (this.readyAt.get(g.pair) ?? 0) <= T && dhypot(u.x - g.x, u.z - g.z) <= HG.castRange.v && !(u.stunned || u.silenced || u.rooted)) this.channel(u, g);
        continue;
      }
      if (st.phase === 'channel') {
        if (u.hp < st.hp - 0.5) { this.interrupt(u, st, 'damage'); continue; } // 受伤打断（非 wad：Wiki）；控制不打断（wad）
        st.hp = u.hp; u.castLock = Math.max(u.castLock, st.until - T + 0.02);
        if (T >= st.until) { // 开始飞行
          const d = this.gates[g.to]; const [tx, tz] = this.snap([d.x, d.z]); const tt = g.kind === 'base' ? HG.baseTravel.v : HG.pitTravel.v;
          st.phase = 'travel'; st.fx = u.x; st.fz = u.z; st.tx = tx; st.tz = tz; st.until = T + tt;
          u.path = []; u.dest = null; u.target = null; u.dash = null; u.castLock = Math.max(u.castLock, tt + 0.05); u.gateUntargetable = true;
          this.readyAt.set(g.pair, T + (g.kind === 'base' ? HG.baseCd.v : HG.pitCd.v)); this.gateUses++; // 整对门冷却（非 wad：Wiki；时长 wad）
          w.events.push({ t: 'riftEl', ev: 'gateTravel', u, x: tx, z: tz, n: g.idx, until: st.until });
        }
        continue;
      }
      // 飞行：直线插值（与大乱斗传送门同法），期间不可选中
      const tt = g.kind === 'base' ? HG.baseTravel.v : HG.pitTravel.v; const k = Math.min(1, Math.max(0, 1 - (st.until - T) / tt));
      u.x = st.fx + (st.tx - st.fx) * k; u.z = st.fz + (st.tz - st.fz) * k;
      u.gateUntargetable = true; u.castLock = Math.max(u.castLock, st.until - T + 0.02); u.path = []; u.dest = null; u.dash = null; u.target = null;
      if (T + 1e-6 >= st.until) {
        u.x = u.px = st.tx; u.z = u.pz = st.tz; u.gateUntargetable = false; u.castLock = 0; this.users.delete(id);
        w.events.push({ t: 'riftEl', ev: 'gateArrive', u, x: st.tx, z: st.tz, n: g.to });
      }
    }
  }
  /** stateHash 用：门使用中的英雄（id 升序） */
  usersForHash() { return [...this.users.entries()].sort((a, b) => a[0] - b[0]).map(([id, s]) => ({ id, phase: s.phase, gate: s.gate.idx, until: s.until })); }
}
