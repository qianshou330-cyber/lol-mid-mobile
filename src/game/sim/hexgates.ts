/**
 * 大乱斗单向传送门（Frost-gates / HA_Hexgate）。
 * world.ts 只在构造摆放和 step() 里调用本文件。玩家右键与电脑 thinkChampion 都走 cmdUseHexgate。
 * 数值：wad HA_Hexgate_Shared（引导 0.75、距离 350、OneWay 15 / 2.25）；
 * 配对、出口随外塔切换、15 秒后出现：Wiki（非 wad 读数，V12.23 / Warp gate 页，2026-11-24）。
 * 引导打断：wad mChannelIsInterruptedByDisables=false，故控制（root/stun/knockup/silence）不打断已开始的引导；
 * 受伤、非 Hold/Stop 的指令、死亡按 Wiki（wad 未写，非 wad 读数）。打断后入口锁 1.5 秒仍按 Wiki。
 * 穿坑门不做。Bloom 加速不接。
 */
import cfgJson from '../../../config/hexgates.json';
import aiJson from '../../../config/hexgate_ai.json';
import type { MapPlacement } from '../../assets/model';
import type { World, Unit, Team } from './world';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

const WAD = cfgJson.wad;
const WIKI = cfgJson.wiki;
const AI = aiJson.inferred;

export const HEXGATE_CFG = cfgJson;
export const HEXGATE_AI_CFG = aiJson;

export type HexPhase = 'walk' | 'channel' | 'travel';

export interface HexEntrance {
  id: string;
  x: number; y: number; z: number;
  yaw: number;
  team: Team;
}

export interface HexExit {
  id: string;
  x: number; y: number; z: number;
  yaw: number;
  team: Team;
  kind: 'outer' | 'inhib';
}

interface HexUser {
  phase: HexPhase;
  entrance: HexEntrance;
  exit?: HexExit;
  channelUntil?: number;
  travelUntil?: number;
  fx: number; fz: number;
  tx: number; tz: number;
  hpSnap: number;
}

export interface HexgateState {
  entrances: HexEntrance[];
  exits: HexExit[];
  users: Map<number, HexUser>;
  /** 该英雄对该入口下次可再次引导的时间（成功后 = OneWayCD，打断后 = interruptLockout） */
  readyAt: Map<string, number>;
}

export function isHexgatePlacement(p: MapPlacement): boolean {
  const rec = (p.record ?? '').toLowerCase();
  const unit = (p.unit ?? '').toLowerCase();
  return rec.includes('ha_hexgate') || unit.includes('ha_hexgate');
}

export function isHexgateEntrance(p: MapPlacement): boolean {
  const rec = (p.record ?? '').toLowerCase();
  const unit = (p.unit ?? '').toLowerCase();
  if (rec.includes('ha_hexgate_exit') || unit.includes('ha_hexgate_exit')) return false;
  return rec.includes('ha_hexgate') || unit.includes('ha_hexgate');
}

function keyOf(u: Unit, g: HexEntrance) { return `${u.id}:${g.id}`; }

function teamByNexus(w: World, x: number, z: number): Team {
  const a = w.nexus[100], b = w.nexus[200];
  if (a && b) return dhypot(x - a.x, z - a.z) < dhypot(x - b.x, z - b.z) ? 100 : 200;
  return (x + z) < 13000 ? 100 : 200;
}

export function buildHexgates(w: World, placements: MapPlacement[]): HexgateState {
  const entrances: HexEntrance[] = [];
  const exits: HexExit[] = [];
  for (const p of placements) {
    const id = p.name || `${p.unit}:${p.position[0].toFixed(1)}`;
    const x = p.position[0], y = p.position[1], z = p.position[2];
    const yaw = p.yaw ?? 0;
    const team = teamByNexus(w, x, z);
    if (isHexgateEntrance(p)) entrances.push({ id, x, y, z, yaw, team });
    else exits.push({ id, x, y, z, yaw, team, kind: 'outer' });
  }
  // 同侧两个出口：更靠河（对蓝是 x+z 更大，对红是 x+z 更小）为 outer，另一个为 inhib。
  for (const team of [100, 200] as Team[]) {
    const list = exits.filter(e => e.team === team).sort((a, b) => (a.x + a.z) - (b.x + b.z));
    if (list.length >= 2) {
      if (team === 100) { list[0].kind = 'inhib'; list[list.length - 1].kind = 'outer'; }
      else { list[0].kind = 'outer'; list[list.length - 1].kind = 'inhib'; }
    } else if (list.length === 1) list[0].kind = 'outer';
  }
  return { entrances, exits, users: new Map(), readyAt: new Map() };
}

export function alliedEntrance(w: World, u: Unit): HexEntrance | undefined {
  const H = w.hexgates; if (!H) return;
  return H.entrances.find(g => g.team === u.team);
}

export function activeExit(w: World, team: Team): HexExit | undefined {
  const H = w.hexgates; if (!H) return;
  const outerUp = w.units.some(t => t.kind === 'turret' && t.team === team && t.sub === 'outer' && t.alive);
  const kind: HexExit['kind'] = outerUp ? 'outer' : 'inhib';
  return H.exits.find(e => e.team === team && e.kind === kind) ?? H.exits.find(e => e.team === team);
}

export function isChanneling(w: World, u: Unit) { return w.hexgates?.users.get(u.id)?.phase === 'channel'; }
export function isTraveling(w: World, u: Unit) { return w.hexgates?.users.get(u.id)?.phase === 'travel'; }

function canStart(w: World, u: Unit): string | true {
  if (!u.alive) return 'dead';
  if (w.time < WIKI.appearAt) return 'closed';
  if (u.stunned || u.silenced || u.rooted) return 'cc';
  if (isTraveling(w, u) || isChanneling(w, u)) return 'busy';
  return true;
}

function walkableNear(w: World, x: number, z: number): [number, number] {
  if (w.nav.walkable(x, z)) return [x, z];
  const i = w.nav.nearestWalkable(x, z);
  if (i >= 0) return w.nav.center(i) as [number, number];
  return [x, z];
}

function interrupt(w: World, u: Unit, reason: string) {
  const H = w.hexgates; if (!H) return;
  const st = H.users.get(u.id); if (!st || st.phase !== 'channel') return;
  H.readyAt.set(keyOf(u, st.entrance), w.time + WIKI.interruptLockout);
  H.users.delete(u.id);
  u.castLock = 0;
  u.gateUntargetable = false;
  u.dash = null;
  w.events.push({ t: 'hexgate', ev: 'interrupt', u, id: st.entrance.id, x: st.entrance.x, z: st.entrance.z, reason });
}

/** 飞行中不打断。引导中：非 Hold/Stop 的指令会打断（Wiki）。 */
export function onHexgateOrder(w: World, u: Unit, kind: 'move' | 'attack' | 'spell' | 'item' | 'use' | 'stop') {
  if (!w.hexgates) return;
  if (isTraveling(w, u)) return;
  if (isChanneling(w, u) && kind !== 'use' && kind !== 'stop') interrupt(w, u, kind);
}

export type UseResult = 'walk' | 'channel' | 'busy' | 'denied' | 'cd';

/** 玩家右键与电脑共用。太远就走过去，进入施法距离后开始引导。 */
export function cmdUseHexgate(w: World, u: Unit, gate?: HexEntrance): UseResult {
  const H = w.hexgates; if (!H || w.classic) return 'denied';
  const g = gate ?? alliedEntrance(w, u); if (!g || g.team !== u.team) return 'denied';
  if (isTraveling(w, u)) return 'busy';
  if (isChanneling(w, u)) return 'busy';
  const ready = H.readyAt.get(keyOf(u, g)) ?? 0;
  if (w.time < ready) return 'cd';
  const ok = canStart(w, u);
  const d = dhypot(u.x - g.x, u.z - g.z);
  if (ok !== true && ok !== 'closed') return 'denied';
  if (d > WAD.castRange || ok === 'closed') {
    const [x, z] = walkableNear(w, g.x, g.z);
    H.users.set(u.id, { phase: 'walk', entrance: g, fx: u.x, fz: u.z, tx: x, tz: z, hpSnap: u.hp });
    w.cmdMove(u, x, z);
    return 'walk';
  }
  startChannel(w, u, g);
  return 'channel';
}

function startChannel(w: World, u: Unit, g: HexEntrance) {
  const H = w.hexgates!;
  const ex = activeExit(w, u.team);
  const [tx, tz] = walkableNear(w, ex ? ex.x : g.x, ex ? ex.z : g.z);
  w.cmdStop(u);
  u.target = null;
  u.pending = null;
  u.windup = null;
  u.castLock = Math.max(u.castLock, WAD.channelDuration + 0.05);
  if (u.stealthed) u.stealthed = false;
  H.users.set(u.id, {
    phase: 'channel', entrance: g, exit: ex,
    channelUntil: w.time + WAD.channelDuration,
    fx: u.x, fz: u.z, tx, tz, hpSnap: u.hp,
  });
  w.events.push({ t: 'hexgate', ev: 'channel', u, id: g.id, x: g.x, z: g.z });
}

function beginTravel(w: World, u: Unit, st: HexUser) {
  const ex = st.exit ?? activeExit(w, u.team);
  const [tx, tz] = walkableNear(w, ex ? ex.x : st.tx, ex ? ex.z : st.tz);
  st.phase = 'travel';
  st.exit = ex;
  st.fx = u.x; st.fz = u.z; st.tx = tx; st.tz = tz;
  st.travelUntil = w.time + WAD.oneWayTravel;
  u.path = []; u.dest = null; u.target = null; u.dash = null;
  u.castLock = Math.max(u.castLock, WAD.oneWayTravel + 0.05);
  u.gateUntargetable = true;
  w.events.push({ t: 'hexgate', ev: 'travel', u, id: st.entrance.id, x: tx, z: tz });
}

function arrive(w: World, u: Unit, st: HexUser) {
  const H = w.hexgates!;
  u.x = u.px = st.tx; u.z = u.pz = st.tz;
  u.gateUntargetable = false;
  u.castLock = 0;
  u.dash = null;
  u.path = []; u.dest = null; u.target = null;
  H.readyAt.set(keyOf(u, st.entrance), w.time + WAD.oneWayCd);
  H.users.delete(u.id);
  w.events.push({ t: 'hexgate', ev: 'arrive', u, id: st.entrance.id, x: st.tx, z: st.tz });
}

export function stepHexgates(w: World): void {
  const H = w.hexgates; if (w.classic || !H) return;
  const T = w.time;
  for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
    if (u.kind !== 'champion') continue;
    const st = H.users.get(u.id);
    if (!st) { if (u.gateUntargetable) u.gateUntargetable = false; continue; }
    if (st.phase === 'walk') {
      if (!u.alive) { H.users.delete(u.id); continue; }
      if (T >= WIKI.appearAt && (H.readyAt.get(keyOf(u, st.entrance)) ?? 0) <= T && dhypot(u.x - st.entrance.x, u.z - st.entrance.z) <= WAD.castRange) {
        const ok = canStart(w, u);
        if (ok === true) startChannel(w, u, st.entrance);
      }
      continue;
    }
    if (st.phase === 'channel') {
      if (!u.alive) { H.users.delete(u.id); u.gateUntargetable = false; continue; }
      if (u.hp < st.hpSnap - 0.5) { interrupt(w, u, 'damage'); continue; }
      // wad mChannelIsInterruptedByDisables=false：控制不打断引导。
      st.hpSnap = u.hp;
      u.castLock = Math.max(u.castLock, (st.channelUntil ?? T) - T + 0.02);
      if (T >= (st.channelUntil ?? 0)) beginTravel(w, u, st);
      continue;
    }
    if (st.phase === 'travel') {
      if (!u.alive) { u.gateUntargetable = false; H.users.delete(u.id); continue; }
      const until = st.travelUntil ?? T;
      const start = until - WAD.oneWayTravel;
      const k = Math.min(1, Math.max(0, (T - start) / WAD.oneWayTravel));
      u.x = st.fx + (st.tx - st.fx) * k;
      u.z = st.fz + (st.tz - st.fz) * k;
      u.gateUntargetable = true;
      u.castLock = Math.max(u.castLock, until - T + 0.02);
      u.path = []; u.dest = null; u.dash = null; u.target = null;
      if (T + 1e-6 >= until || k >= 1) arrive(w, u, st);
    }
  }
}

/** 电脑是否应该去用己方入口。条件全部为推断，见 config/hexgate_ai.json。 */
export function wantHexgate(w: World, u: Unit): boolean {
  if (w.classic || !w.hexgates || !u.alive) return false;
  if (u.ai?.retreat) return false;
  if (isChanneling(w, u) || isTraveling(w, u)) return false;
  const g = alliedEntrance(w, u); if (!g) return false;
  if ((w.hexgates.readyAt.get(keyOf(u, g)) ?? 0) > w.time) return false;
  const dist = dhypot(u.x - g.x, u.z - g.z);
  if (!w.canShop(u) && dist > AI.approachRadius) return false;
  const pu = w.progress(u.x, u.z, u.team);
  const pg = w.progress(g.x, g.z, u.team);
  if (pu > pg + AI.notPastGateSlack) return false;
  const minions = w.units.filter(o => o.alive && o.team === u.team && o.kind === 'minion');
  const front = minions.length ? Math.max(...minions.map(m => w.progress(m.x, m.z, u.team))) : AI.defaultFrontProgress;
  if (front - pu < AI.minFrontLead) return false;
  if (AI.enemyClearRadius > 0) {
    for (let _i2 = 0, _a2 = w.units; _i2 < _a2.length; _i2++) { const o = _a2[_i2];
      if (o.kind !== 'champion' || !o.alive || o.team === u.team) continue;
      if (dhypot(o.x - u.x, o.z - u.z) < AI.enemyClearRadius) return false;
    }
  }
  return true;
}

/** 屏幕/地面点选入口：点在 hoverRadius（wad 150）内即视为点中该门。 */
export function pickHexgateAt(w: World, x: number, z: number, radius = WAD.hoverRadius): HexEntrance | undefined {
  const H = w.hexgates; if (!H || w.classic || w.time < WIKI.appearAt) return;
  let best: HexEntrance | undefined, bd = radius;
  for (const g of H.entrances) {
    const d = dhypot(g.x - x, g.z - z);
    if (d < bd) { bd = d; best = g; }
  }
  return best;
}

export function hexgateReadyAt(w: World, u: Unit, g: HexEntrance): number {
  return w.hexgates?.readyAt.get(keyOf(u, g)) ?? 0;
}
