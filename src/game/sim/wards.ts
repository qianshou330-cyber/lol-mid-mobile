/**
 * M5.4 第 2/3 批：饰品眼（黄/蓝）、控制守卫、扫描透镜。只在峡谷（World.classic）创建；大乱斗不走这里，保证 ARAM 头哈希不变。
 * 数值见 config/wards.json（wad 读数 / 非 wad 读数 / 推断均有标注）。不改商店、不改伤害表。
 */
import type { World, Team } from './world';
import { Unit } from './world';
import type { UnitRecord } from './data';
import { hasLos } from './vision';
import cfgJson from '../../../config/wards.json';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export type TrinketSlot = 'yellow' | 'blue' | 'oracle';
export type WardType = 'yellow' | 'control' | 'blue';

export interface TrinketState {
  slot: TrinketSlot | null;
  charges: number;
  maxCharges: number;
  rechargeAt: number;
  rechargePeriod: number;
  placeCd: number;
  controlCharges: number;
  controlPlaceCd: number;
  oracleUntil: number;
  oracleRadius: number;
  oracleAlerted: boolean;
}

export interface WardCfg {
  scale: { gameTimeThresholdMin: number };
  yellow: {
    hp: number; sight: number; placeRange: number; placeCd: number; maxAmmo: number; maxPlaced: number;
    durationMin: number; durationMax: number; chargeTimeStart: number; chargeTimeEnd: number;
    collisionRadius: number; selectionRadius: number; bounty: number; armStealthDelay: number; model: string;
  };
  control: {
    hp: number; sight: number; placeRange: number; placeCd: number; maxCarry: number; maxPlaced: number; price: number;
    collisionRadius: number; selectionRadius: number; bounty: number; regenDelay: number; regenPeriod: number; regenAmount: number; model: string;
  };
  blue: {
    requiredLevel: number; hp: number; sight: number; scryerSight: number; placeRange: number; revealDuration: number;
    chargeTimeStart: number; chargeTimeEnd: number; maxAmmo: number; detectDieAfter: number; bounty: number; model: string;
  };
  oracle: {
    duration: number; maxAmmo: number; placeCd: number; chargeTimeStart: number; chargeTimeEnd: number;
    radiusStart: number; radiusEnd: number; castTime: number; linger: number;
  };
}

export const WARD_CFG = cfgJson as unknown as WardCfg;

const rec = (hp: number, radius: number): UnitRecord => ({
  hp, hpRegen: 0, ad: 0, armor: 0, mr: 0, moveSpeed: 0, range: 0,
  attackSpeed: 0.625, attackSpeedRatio: 0.625, attackCastTime: null, attackCastOffset: 0,
  gold: 0, xp: 0, radius, healthBarHeight: 80, selectionHeight: 80, tags: 'Ward',
});

export function scale01(w: World): number {
  const m = WARD_CFG.scale.gameTimeThresholdMin * 60;
  return m <= 0 ? 1 : Math.max(0, Math.min(1, w.time / m));
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * gameplay1 峡谷组 R4（B16）：仙灵守卫台（Faelights）。位置 = wad map11 placements 的 12 个 SRU_FaeLightWardPad。
 * 非 wad 读数（Wiki「Faelights」页，2026-12 访问）：眼放在守卫台 225 内吸附到 75 内 → 超级守卫：视野半径 +25%，额外区域视野 45 秒；同队已有守卫台眼时旧眼被替换。
 * 推测，未核实：区域形状原版每个守卫台独有（本地没有数据）→ 用守卫台为中心、半径 1100 的圆；
 *   开局 8 个 / 元素化后再出 4 个（边路）的分组是按 Wiki 描述对坐标做的归类；元素化时刻没有地形切换（B9 没做），用「第二条小龙被击杀」代替。
 */
export const FAE_WIKI = { snapFrom: 225, snapTo: 75, sightMul: 1.25, regionDur: 45, regionR: 1100 };
/** 元素化后才出现的 4 个（边路草丛）：按坐标归类（推测，未核实） */
const FAE_LATE: [number, number][] = [[12963, 5903], [5295, 13022], [9270, 2148], [2337, 9714]];
export class Wards {
  readonly states = new Map<Unit, TrinketState>();
  constructor(public w: World) {}
  private faeWards: Unit[] = [];
  /** 当前可用的守卫台（开局 8 个；元素化后 12 个） */
  faePadsActive(): [number, number][] {
    const late = this.w.jungle ? this.w.jungle.dragons[100].length + this.w.jungle.dragons[200].length >= 2 : false;
    return this.w.faePads.filter(([x, z]) => late || !FAE_LATE.some(([a, b]) => dhypot(a - x, b - z) < 50)) as [number, number][];
  }

  trinketState(u: Unit): TrinketState {
    let s = this.states.get(u);
    if (!s) {
      s = { slot: null, charges: 0, maxCharges: 0, rechargeAt: 0, rechargePeriod: 0, placeCd: 0, controlCharges: 0, controlPlaceCd: 0, oracleUntil: 0, oracleRadius: 0, oracleAlerted: false };
      this.states.set(u, s);
    }
    return s;
  }

  /** 程序2 / 调试：发放当前饰品并填满层数。 */
  grantTrinket(u: Unit, slot: TrinketSlot): TrinketState | null {
    if (!this.w.classic || u.kind !== 'champion') return null;
    const s = this.trinketState(u);
    s.slot = slot;
    const max = slot === 'blue' ? WARD_CFG.blue.maxAmmo : slot === 'oracle' ? WARD_CFG.oracle.maxAmmo : WARD_CFG.yellow.maxAmmo;
    s.maxCharges = max;
    s.charges = max;
    s.rechargeAt = 0;
    s.placeCd = 0;
    s.oracleUntil = 0;
    s.oracleAlerted = false;
    return s;
  }

  /** 程序2 / 调试：增加控制守卫携带数（不占装备栏）。 */
  grantControlWards(u: Unit, n: number): number {
    if (!this.w.classic || u.kind !== 'champion') return 0;
    const s = this.trinketState(u);
    s.controlCharges = Math.max(0, Math.min(WARD_CFG.control.maxCarry, s.controlCharges + n));
    return s.controlCharges;
  }

  /** 切换饰品槽。蓝饰需要英雄等级 ≥ requiredLevel。 */
  swapTrinket(u: Unit, slot: TrinketSlot): boolean {
    if (!this.w.classic || u.kind !== 'champion') return false;
    if (slot === 'blue' && u.level < WARD_CFG.blue.requiredLevel) return false;
    const s = this.trinketState(u);
    if (s.slot === slot) return true;
    s.slot = slot;
    const max = slot === 'blue' ? WARD_CFG.blue.maxAmmo : slot === 'oracle' ? WARD_CFG.oracle.maxAmmo : WARD_CFG.yellow.maxAmmo;
    s.maxCharges = max;
    s.charges = max;
    s.rechargeAt = 0;
    s.placeCd = 0;
    s.oracleUntil = 0;
    s.oracleAlerted = false;
    this.w.events.push({ t: 'ward', ev: 'swap', owner: u, wardType: slot });
    return true;
  }

  placeWard(u: Unit, type: WardType, x: number, z: number): Unit | null {
    if (!this.w.classic || !u.alive || u.kind !== 'champion') return null;
    const s = this.trinketState(u);
    const C = type === 'yellow' ? WARD_CFG.yellow : type === 'control' ? WARD_CFG.control : WARD_CFG.blue;
    if (dhypot(x - u.x, z - u.z) > C.placeRange + 1) return null;
    if (type === 'control') {
      if (s.controlCharges < 1 || s.controlPlaceCd > 0) return null;
    } else {
      if (s.slot !== (type === 'blue' ? 'blue' : 'yellow')) return null;
      if (s.charges < 1 || s.placeCd > 0) return null;
    }
    let [px, pz] = this.nudge(x, z);
    // R4：守卫台吸附（225 内 → 75 内）；同队旧的守卫台眼被替换
    let pad: [number, number] | null = null;
    for (const p of this.faePadsActive()) { const d = dhypot(px - p[0], pz - p[1]); if (d <= FAE_WIKI.snapFrom) { pad = p; if (d > FAE_WIKI.snapTo) { const k = FAE_WIKI.snapTo / d; px = p[0] + (px - p[0]) * k; pz = p[1] + (pz - p[1]) * k; } break; } }
    if (pad) for (const o of this.w.units) if (o.alive && o.kind === 'ward' && o.team === u.team && o.ai.faePad === pad) this.expire(o, null);
    if (type === 'yellow') {
      const existing = this.owned(u, 'yellow').filter(w => w.alive);
      if (existing.length >= WARD_CFG.yellow.maxPlaced) {
        existing.sort((a, b) => (a.ai.placedAt ?? 0) - (b.ai.placedAt ?? 0));
        this.expire(existing[0], null);
      }
    }
    if (type === 'control') {
      const prev = this.owned(u, 'control').find(w => w.alive);
      if (prev) this.expire(prev, null);
    }
    const model = C.model;
    const hp = C.hp;
    const radius = 'collisionRadius' in C ? C.collisionRadius : 1;
    const ward = new Unit('ward', u.team, rec(hp, radius));
    ward.name = type === 'yellow' ? '黄饰品' : type === 'control' ? '控制守卫' : '蓝饰品';
    ward.sub = type;
    ward.x = ward.px = px; ward.z = ward.pz = pz;
    ward.face = 0;
    this.w.initStats(ward);
    ward.radius = radius;
    const t = this.w.time;
    ward.ai = {
      wardType: type, sight: type === 'blue' ? WARD_CFG.blue.sight : C.sight, ignoreLos: type === 'blue',
      trueSight: type === 'control', owner: u, placedAt: t, model,
      bounty: C.bounty, lastDamaged: -999, regenAt: 0,
      armedUntil: type === 'yellow' ? t + WARD_CFG.yellow.armStealthDelay : t,
      expiresAt: type === 'yellow' ? t + lerp(WARD_CFG.yellow.durationMin, WARD_CFG.yellow.durationMax, scale01(this.w)) : type === 'blue' ? Infinity : Infinity,
      disabledUntil: 0, detected: false,
    };
    if (type === 'yellow') ward.stealthed = false;
    if (pad) { // R4：超级守卫
      ward.ai.faePad = pad; ward.ai.sight = ward.ai.sight * FAE_WIKI.sightMul;
      const rv = { team: u.team, x: pad[0], z: pad[1], r: FAE_WIKI.regionR, until: t + FAE_WIKI.regionDur }; this.w.reveals.push(rv);
      ward.ai.faeReveal = rv; this.faeWards.push(ward); // 守卫死了区域视野一起没（step 里收）
      this.w.events.push({ t: 'ward', ev: 'faelight', u: ward, owner: u, wardType: type, x: pad[0], z: pad[1] });
    }
    this.w.units.push(ward);
    this.w.events.push({ t: 'spawn', u: ward });
    this.w.events.push({ t: 'ward', ev: 'place', u: ward, owner: u, wardType: type });
    if (type === 'control') { s.controlCharges--; s.controlPlaceCd = WARD_CFG.control.placeCd; }
    else {
      s.charges--;
      s.placeCd = type === 'yellow' ? WARD_CFG.yellow.placeCd : 0;
      if (s.charges < s.maxCharges && s.rechargeAt <= 0) {
        s.rechargePeriod = this.chargePeriod(s.slot);
        s.rechargeAt = t + s.rechargePeriod;
      }
    }
    if (type === 'blue') {
      const R = WARD_CFG.blue;
      this.w.reveals.push({ team: u.team, x: px, z: pz, r: R.scryerSight, until: t + R.revealDuration });
      this.w.events.push({ t: 'ward', ev: 'farsight', u: ward, owner: u, wardType: 'blue', x: px, z: pz });
    }
    return ward;
  }

  startOracle(u: Unit): boolean {
    if (!this.w.classic || !u.alive || u.kind !== 'champion') return false;
    const s = this.trinketState(u);
    if (s.slot !== 'oracle' || s.charges < 1 || s.placeCd > 0) return false;
    const t = this.w.time;
    s.charges--;
    s.placeCd = WARD_CFG.oracle.placeCd;
    s.oracleUntil = t + WARD_CFG.oracle.duration;
    s.oracleRadius = lerp(WARD_CFG.oracle.radiusStart, WARD_CFG.oracle.radiusEnd, scale01(this.w));
    s.oracleAlerted = false;
    u.ai.oracleUntil = s.oracleUntil;
    u.ai.oracleRadius = s.oracleRadius;
    if (s.charges < s.maxCharges && s.rechargeAt <= 0) {
      s.rechargePeriod = this.chargePeriod('oracle');
      s.rechargeAt = t + s.rechargePeriod;
    }
    this.w.events.push({ t: 'ward', ev: 'oracle', owner: u, radius: s.oracleRadius, until: s.oracleUntil });
    return true;
  }

  step(dt: number) {
    if (this.faeWards.length) this.faeWards = this.faeWards.filter(o => { if (o.alive) return true; if (o.ai.faeReveal) o.ai.faeReveal.until = 0; return false; }); // R4
    const w = this.w, T = w.time;
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion') continue;
      // 峡谷开局自带黄饰（不经商店；已有 slot 不覆盖，给程序2 的商店发放留口）
      const st = this.trinketState(u);
      if (!st.slot) this.grantTrinket(u, 'yellow');
      const s = this.states.get(u); if (!s) continue;
      s.placeCd = Math.max(0, s.placeCd - dt);
      s.controlPlaceCd = Math.max(0, s.controlPlaceCd - dt);
      if (s.charges < s.maxCharges) {
        if (s.rechargeAt <= 0) { s.rechargePeriod = this.chargePeriod(s.slot); s.rechargeAt = T + s.rechargePeriod; }
        if (T >= s.rechargeAt) {
          s.charges = Math.min(s.maxCharges, s.charges + 1);
          if (s.charges < s.maxCharges) { s.rechargePeriod = this.chargePeriod(s.slot); s.rechargeAt = T + s.rechargePeriod; }
          else s.rechargeAt = 0;
        }
      }
      if (s.oracleUntil > 0) {
        u.ai.oracleUntil = s.oracleUntil;
        u.ai.oracleRadius = s.oracleRadius;
        if (T >= s.oracleUntil) {
          s.oracleUntil = 0; u.ai.oracleUntil = 0; u.ai.oracleRadius = 0; s.oracleAlerted = false;
          w.events.push({ t: 'ward', ev: 'oracleEnd', owner: u });
        } else if (!s.oracleAlerted) {
          for (let _i2 = 0, _a2 = w.units; _i2 < _a2.length; _i2++) { const o = _a2[_i2];
            if (!o.alive || o.kind !== 'champion' || o.team === u.team) continue;
            if (dhypot(o.x - u.x, o.z - u.z) <= s.oracleRadius && !w.isVisibleTo(o, u.team) && !o.stealthed) {
              s.oracleAlerted = true;
              w.events.push({ t: 'ward', ev: 'oracleAlert', owner: u, u: o });
              break;
            }
          }
        }
      }
    }
    for (let _i3 = 0, _a3 = w.units; _i3 < _a3.length; _i3++) { const u = _a3[_i3];
      if (u.kind !== 'ward' || !u.alive) continue;
      const a = u.ai;
      if (a.expiresAt && T >= a.expiresAt) { this.expire(u, null); continue; }
      if (a.disabledUntil && T >= a.disabledUntil && a.disabled) {
        a.disabled = false; a.disabledUntil = 0;
        w.events.push({ t: 'ward', ev: 'enable', u });
      }
      // armedUntil=0 视为已过武装延迟；禁用期间不恢复隐身，解除后再设
      if (a.wardType === 'yellow' && T >= (a.armedUntil ?? Infinity) && !a.disabled) u.stealthed = true;
      if (a.wardType === 'control') {
        if (T - (a.lastDamaged ?? -999) >= WARD_CFG.control.regenDelay) {
          if (!a.regenAt) a.regenAt = T + WARD_CFG.control.regenPeriod;
          if (T >= a.regenAt && u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + WARD_CFG.control.regenAmount);
            a.regenAt = T + WARD_CFG.control.regenPeriod;
          }
        } else a.regenAt = 0;
      }
      if (a.wardType === 'blue' && !a.detected) {
        for (let _i4 = 0, _a4 = w.units; _i4 < _a4.length; _i4++) { const c = _a4[_i4];
          if (!c.alive || c.kind !== 'champion' || c.team === u.team) continue;
          if (dhypot(c.x - u.x, c.z - u.z) <= (a.sight || WARD_CFG.blue.sight)) {
            a.detected = true;
            a.sight = WARD_CFG.blue.scryerSight;
            a.expiresAt = T + WARD_CFG.blue.detectDieAfter;
            w.events.push({ t: 'ward', ev: 'detect', u, target: c });
            break;
          }
        }
      }
    }
    this.applyScan(T);
  }

  /** 扫描 / 真眼：揭示并禁用敌方隐身守卫（控制守卫本身不被禁用）。 */
  private applyScan(T: number) {
    const w = this.w;
    const linger = WARD_CFG.oracle.linger;
    for (let _i5 = 0, _a5 = w.units; _i5 < _a5.length; _i5++) { const ward = _a5[_i5];
      if (ward.kind !== 'ward' || !ward.alive) continue;
      if (ward.ai.wardType === 'control') continue; // 自身不能被禁用
      let hit = false;
      for (let _i6 = 0, _a6 = w.units; _i6 < _a6.length; _i6++) { const s = _a6[_i6];
        if (!s.alive || s.team === ward.team) continue;
        if (s.kind === 'ward' && s.ai.trueSight) {
          const r = s.ai.sight || WARD_CFG.control.sight;
          if (dhypot(s.x - ward.x, s.z - ward.z) <= r && this.los(s, ward)) { hit = true; break; }
        }
        if (s.kind === 'champion') {
          const until = s.ai.oracleUntil ?? 0, r = s.ai.oracleRadius ?? 0;
          if (until > T && r > 0 && dhypot(s.x - ward.x, s.z - ward.z) <= r) { hit = true; break; }
        }
      }
      if (hit) {
        const was = !!ward.ai.disabled;
        ward.ai.disabled = true;
        ward.ai.disabledUntil = Math.max(ward.ai.disabledUntil ?? 0, T + linger);
        ward.stealthed = false;
        ward.revealUntil = Math.max(ward.revealUntil, T + linger);
        if (!was) w.events.push({ t: 'ward', ev: 'disable', u: ward });
      }
    }
  }

  private los(a: { x: number; z: number }, b: { x: number; z: number }) {
    return hasLos(this.w.nav, a.x, a.z, b.x, b.z);
  }

  private chargePeriod(slot: TrinketSlot | null): number {
    const t = scale01(this.w);
    if (slot === 'oracle') return lerp(WARD_CFG.oracle.chargeTimeStart, WARD_CFG.oracle.chargeTimeEnd, t);
    if (slot === 'blue') return lerp(WARD_CFG.blue.chargeTimeStart, WARD_CFG.blue.chargeTimeEnd, t);
    return lerp(WARD_CFG.yellow.chargeTimeStart, WARD_CFG.yellow.chargeTimeEnd, t);
  }

  private owned(owner: Unit, type: WardType): Unit[] {
    return this.w.units.filter(u => u.kind === 'ward' && u.ai.owner === owner && u.ai.wardType === type);
  }

  /** 将放置点轻推近草丛（Spell targeting NudgeIntoBrush）。找不到可走格子则原坐标。 */
  private nudge(x: number, z: number): [number, number] {
    const nav = this.w.nav;
    const brush = this.w.brushAt(x, z);
    if (brush >= 0) {
      const i = nav.nearestWalkable(x, z);
      return i >= 0 ? [...nav.center(i)] as [number, number] : [x, z];
    }
    // 在附近找草丛格（约 80 码）
    let best: [number, number] | null = null, bd = 80 * 80;
    for (let dx = -80; dx <= 80; dx += nav.h.cellSize) for (let dz = -80; dz <= 80; dz += nav.h.cellSize) {
      const xx = x + dx, zz = z + dz; if (this.w.brushAt(xx, zz) < 0) continue;
      const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = [xx, zz]; }
    }
    if (best) {
      const i = nav.nearestWalkable(best[0], best[1]);
      return i >= 0 ? [...nav.center(i)] as [number, number] : best;
    }
    const i = nav.nearestWalkable(x, z);
    return i >= 0 ? [...nav.center(i)] as [number, number] : [x, z];
  }

  expire(u: Unit, src: Unit | null) {
    if (!u.alive) return;
    this.w.kill(u, src);
  }
}
