/**
 * 英雄被动模拟。world 只通过挂钩调用本文件；特效听只读 `passive` 事件。
 * 不改 src/render/champFx.ts（归程序）。数值：config/passives_wad.json（bin 转换，勿手改）
 * + config/passives.json（非 wad 读数，每项有出处）。
 *
 * 第 1 批：盖伦、墨菲特、亚索护盾、瑟庄妮、索拉卡、薇恩。
 * 第 2 批：易大师、赵信、劫、阿木木、艾希、布隆。
 * 第 3 批：安妮、伊泽瑞尔、拉克丝、莫甘娜、卢锡安、李青。
 * 第 4 批：德莱厄斯、阿狸、金克丝、卡特琳娜冷却（匕首留给第 5 批）、凯特琳（不含射程翻倍）。
 * 第 5 批：锤石灵魂、卡特琳娜匕首（复用 e9ef00e onSpellLand）、凯特琳射程翻倍、提莫隐身（只置 u.stealthed）。
 */
import wadJson from '../../../config/passives_wad.json';
import extraJson from '../../../config/passives.json';
import type { Slot } from './data';
import type { Unit, World } from './world';
import { pruneBuffs } from './buffs';
import { dhypot, dpow } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export type DamageType = 'physical' | 'magic' | 'true';
export type DamageOpts = { proc?: boolean; pet?: boolean; slot?: string; crit?: boolean };

export interface PassiveEvent {
  t: 'passive';
  u: Unit;
  key: string;
  stacks?: number;
  on?: boolean;
  target?: Unit;
  amount?: number;
}

type WadFile = { champions: Record<string, WadChamp> };
interface WadChamp {
  id: string;
  dataValues: Record<string, number[]>;
  /** 英雄被动 DataValuesModeOverride，例如锤石 ARAM 每颗灵魂 2 层 */
  dataValuesModeOverride?: { ARAM?: Record<string, number[]> };
  calc: Record<string, WadCalc>;
  castRange: number | null;
  passiveRange: number | null;
  critDamageMultiplier: number | null;
}
type WadCalc =
  | { kind: 'perLevel'; values: number[]; displayAsPercent?: boolean }
  | { kind: 'formula'; parts: unknown[]; mul?: unknown; displayAsPercent?: boolean };

const WAD = wadJson as unknown as WadFile;
const EXTRA = extraJson as Record<string, any>;

export function wadOf(id: string): WadChamp | undefined { return WAD.champions[id]; }
export function extraOf(id: string): Record<string, any> | undefined {
  const v = EXTRA[id];
  return v && typeof v === 'object' && !id.startsWith('_') ? v : undefined;
}

/** 按英雄等级取预计算值（1–18，超出钳制）。 */
export function calcLevel(champ: string, name: string, level: number, dflt = 0): number {
  const c = WAD.champions[champ]?.calc[name];
  if (!c || c.kind !== 'perLevel' || !c.values.length) return dflt;
  const i = Math.max(0, Math.min(c.values.length - 1, (level | 0) - 1));
  return c.values[i] ?? dflt;
}

export function dv(champ: string, name: string, dflt = 0): number {
  const a = WAD.champions[champ]?.dataValues[name];
  return a && a.length ? a[0] : dflt;
}

/** 被动 bin 的 DataValuesModeOverride（目前只有锤石 ARAM 的 SoulsToGainOnPickUp）。没有覆盖则返回 undefined。 */
export function wadDvMode(champ: string, name: string, mode: 'ARAM', dflt?: number): number | undefined {
  const a = (WAD.champions[champ] as WadChamp | undefined)?.dataValuesModeOverride?.[mode]?.[name];
  if (a && a.length) return a[0];
  return dflt;
}


/** 取单位属性（formula: total / base / bonus）。暴击伤害的 bonus 在装备系统之前为 0。 */
export function statOf(u: Unit, name: string, formula: string = 'total'): number {
  if (name === 'ad') return formula === 'bonus' ? Math.max(0, u.ad - (u.baseAd || 0)) : u.ad;
  if (name === 'ap') return u.ap || 0;
  if (name === 'maxHp') return u.maxHp;
  if (name === 'critChance') return u.critChance || 0;
  if (name === 'critDamage') return formula === 'bonus' ? 0 : (wadOf(u.def?.id ?? '')?.critDamageMultiplier ?? 2);
  return 0;
}

function evalSub(u: Unit, sub: unknown): number {
  if (typeof sub === 'number') return sub;
  if (!sub || typeof sub !== 'object') return 0;
  const s = sub as any;
  if (s.kind === 'stat') return statOf(u, s.statName ?? '', s.formula ?? 'total') * (s.coef ?? 1);
  if (s.kind === 'statSub') return statOf(u, s.statName ?? '', 'total') * evalSub(u, s.sub);
  if (s.kind === 'raw' && s.type === 'ByCharLevelFormulaCalculationPart') {
    const vals = s.part?.values ?? [];
    const i = Math.max(0, Math.min(vals.length - 1, (u.level | 0) - 1));
    return vals[i] ?? 0;
  }
  if (s.kind === 'raw' && s.type === 'SumOfSubPartsCalculationPart') {
    let a = 0;
    for (const p of s.part?.mSubparts ?? []) {
      if (p.__type === 'NumberCalculationPart') a += p.mNumber ?? 0;
      else if (p.__type === 'StatByCoefficientCalculationPart') {
        const nm = ({ 0: 'ap', 1: 'armor', 2: 'ad', 8: 'critChance', 9: 'critDamage', 12: 'maxHp' } as Record<number, string>)[p.mStat ?? 0] ?? '';
        const f = ({ 0: 'total', 1: 'base', 2: 'bonus' } as Record<number, string>)[p.mStatFormula ?? 0] ?? 'total';
        a += statOf(u, nm, f) * (p.mCoefficient ?? 1);
      }
    }
    return a;
  }
  if (s.kind === 'formula' || Array.isArray((s as any).parts)) return evalParts(u, s.parts ?? s, s.mul);
  return 0;
}

/** wad formula：各 part 相加，再乘可选 mul（与 convert/passives.py 一致）。 */
export function evalParts(u: Unit, parts: unknown[], mul?: unknown): number {
  let acc = 0;
  for (const p of parts) {
    if (typeof p === 'number') acc += p;
    else acc += evalSub(u, p);
  }
  if (mul !== undefined) acc *= evalSub(u, mul);
  return acc;
}

export function calcFormula(champ: string, name: string, u: Unit, dflt = 0): number {
  const c = WAD.champions[champ]?.calc[name];
  if (!c) return dflt;
  if (c.kind === 'perLevel') return calcLevel(champ, name, u.level, dflt);
  if (c.kind === 'formula') return evalParts(u, (c as any).parts ?? [], (c as any).mul);
  return dflt;
}

/**
 * wad LucianPassive TotalDamage：AD × 随等级变化的系数。
 * bin 里 mSubpart 是 ByCharLevelBreakpoints（mLevel1Value=0.5，7/13 级各 +0.05，19/25 级各 +0.1）。
 * convert 脚本把 sub 收成了常数 0.5，这里按 wad 断点补全（18 级封顶用不到 19/25）。
 */
export function lucianLightRatio(level: number): number {
  let v = 0.5;
  if (level >= 7) v += 0.05;
  if (level >= 13) v += 0.05;
  if (level >= 19) v += 0.1;
  if (level >= 25) v += 0.1;
  return v;
}

/** kind==='as' 的 amount 是小数（0.40 = 40% 攻速）。wad 里有的写 0.10、有的写 40。 */
export function asBonusFromWad(v: number): number {
  return v > 1 ? v / 100 : v;
}

/** wad ByCharLevelInterpolationCalculationPart。convert 脚本常把终值收成起始值，按 1–18 级线性插值补全（本游戏 18 级封顶）。 */
export function lerpCharLevel(start: number, end: number, level: number, max = 18): number {
  const L = Math.max(1, Math.min(max, level | 0));
  return start + (end - start) * (L - 1) / Math.max(1, max - 1);
}

/** 凯特琳爆头非小兵 AD 系数：0.6，7 / 13 级各 +0.1（wad ByCharLevelBreakpoints）。 */
export function caitlynHeadRatio(level: number): number {
  let v = 0.6;
  if (level >= 7) v += 0.1;
  if (level >= 13) v += 0.1;
  return v;
}

/** 凯特琳爆头对小兵：1 − (0.5，7 / 13 级各 +0.1)，即 50% / 40% / 30% AD。 */
export function caitlynMinionRatio(level: number): number {
  let v = 0.5;
  if (level >= 7) v += 0.1;
  if (level >= 13) v += 0.1;
  return 1 - v;
}

function isEpicMonster(t: Unit): boolean {
  if (t.kind !== 'monster') return false;
  const s = `${t.sub} ${t.name}`.toLowerCase();
  return /dragon|baron|herald|elder|voidgrub|horde|atakhan/.test(s);
}

const idOf = (u: Unit | null | undefined) => (u?.kind === 'champion' ? u.def?.id : undefined);

interface GarenSt { lastHit: number; on: boolean; acc: number }
interface MalphSt { lastHit: number; on: boolean }
interface YasuoSt { flow: number; ready: boolean; shieldOn: boolean }
interface SejuSt { lastCombat: number; on: boolean; lingerUntil: number; shattered: Set<number> }
interface YiSt { stacks: number; until: number }
interface XinSt { stacks: number }
interface ZedCd { until: number }
interface AmumuMark { until: number; src: number }
interface BraumMark { stacks: number; until: number; team: number; braum: number; stunCdUntil: number }
interface AnnieSt { stacks: number; primed: boolean; stunOpen: boolean; announced: boolean }
interface EzSt { stacks: number; until: number }
interface LuxMark { src: number; until: number }
interface LucianSt { lightOn: boolean; lightUntil: number; vigHits: number; vigUntil: number; immob: Set<number>; shields: Set<string> }
interface LeeSt { hits: number; first: boolean; until: number }
interface BleedSt { src: number; stacks: number; until: number; nextTick: number }
interface DariusSt { mightUntil: number; appliedAd: number; adSnap: number }
interface AhriSt { stacks: number }
interface JinxSt { until: number; start: number }
interface CaitSt { stacks: number }
interface KataDagger { x: number; z: number; until: number; owner: number }
interface ThreshSoul { x: number; z: number; until: number; stacks: number }
interface ThreshSt { souls: number; appliedArmor: number; appliedAp: number; armorSnap: number; apSnap: number }
interface TeemoSt { still: number; stealth: boolean; ambushUntil: number }

export class Passives {
  private hitIncoming = new Set<number>();
  private inShatter = false;
  private garen = new Map<number, GarenSt>();
  private malph = new Map<number, MalphSt>();
  private yasuo = new Map<number, YasuoSt>();
  private seju = new Map<number, SejuSt>();
  private sorakaOn = new Map<number, boolean>();
  private vayneOn = new Map<number, boolean>();
  private yi = new Map<number, YiSt>();
  private xin = new Map<number, XinSt>();
  private zedCd = new Map<string, ZedCd>(); // `${zedId}:${targetId}`
  private amumu = new Map<number, AmumuMark>(); // target id
  private braum = new Map<number, BraumMark>(); // target id
  private inAmp = false;
  private lastCrit = false;
  private annie = new Map<number, AnnieSt>();
  private ezreal = new Map<number, EzSt>();
  private lux = new Map<number, LuxMark>(); // target id
  private luxJust = new Set<number>();
  private lucian = new Map<number, LucianSt>();
  private lee = new Map<number, LeeSt>();
  private inLux = false;
  private inLucianShot = false;
  private bleed = new Map<string, BleedSt>(); // `${dariusId}:${targetId}`
  private darius = new Map<number, DariusSt>();
  private dariusR = new Set<number>(); // 刚被德莱厄斯 R 打到的目标
  private ahri = new Map<number, AhriSt>();
  private jinx = new Map<number, JinxSt>();
  private jinxQ = new Map<number, { stacks: number; until: number; rBonus: number; rSnap: number }>(); // gameplay1 B10 金克丝 Q 换枪
  private caitlyn = new Map<number, CaitSt>();
  private hitAt = new Map<string, number>(); // `${srcId}:${targetId}` 最近一次伤害时间，给参与击杀窗口
  private inBleed = false;
  private daggers: KataDagger[] = [];
  private souls: ThreshSoul[] = [];
  private thresh = new Map<number, ThreshSt>();
  private teemo = new Map<number, TeemoSt>();
  private teemoPoison = new Map<string, { src: number; until: number; nextTick: number }>(); // gameplay1 B10：提莫 E 毒性射击（被动），key=src:target

  constructor(readonly w: World) {}

  /** 算减免之前（大乱斗系数和 jungle.modRaw 之后）。可改 raw 并返回。 */
  beforeDamage(src: Unit | null, t: Unit, raw: number, _type: DamageType, isAttack: boolean, opts?: DamageOpts): number {
    if (raw > 0 && src && src.team !== t.team) this.hitIncoming.add(t.id);
    this.yasuoMaybeShield(src, t, raw);
    if (isAttack && opts?.crit) this.lastCrit = true;
    if (isAttack && src && idOf(src) === 'Ashe' && !t.isStructure) raw = this.asheBonus(src, t, raw);
    if (isAttack && src && idOf(src) === 'Jinx' && raw > 0 && src.spells[0]?.on && !this.inJinxSplash) { raw *= this.jinxQDv(src, 'RocketTAD', 1); this.jinxRocketRaw = raw; } // gameplay1 B10：火箭普攻 ×RocketTAD（wad）
    if (isAttack && src && idOf(src) === 'Ashe' && raw > 0 && (src.spells[0]?.buffUntil ?? 0) > this.w.time) raw *= this.asheQDv(src, 'DamagePerStrike', 1); // gameplay1 B10：艾希 Q 箭雨期间普攻 ×DamagePerStrike（wad；5 支箭合并为一次结算）
    return raw;
  }
  /** t.hp 已扣除、damage 事件已推入之后，kill() 之前。 */
  afterDamage(src: Unit | null, t: Unit, dmg: number, _type: DamageType, _isAttack: boolean, _slot?: string) {
    const hit = this.hitIncoming.has(t.id);
    if (hit) {
      if (idOf(t) === 'Garen') this.garenHit(t);
      if (idOf(t) === 'Malphite') this.malphHit(t);
      if (idOf(t) === 'Sejuani') this.sejuTaken(t);
    }
    if (idOf(src) === 'Sejuani' || idOf(t) === 'Sejuani') this.sejuCombat(src, t);
    if (!this.inShatter && idOf(src) === 'Sejuani' && t.alive && dmg >= 0 && this.hitIncoming.has(t.id)) this.sejuShatter(src!, t);
    if (!this.inAmp && src && dmg > 0 && _type === 'magic') this.amumuAmp(src, t, dmg);
    if (src && dmg > 0) {
      this.annieDamage(src, t, _slot);
      this.ezrealDamage(src, t, _slot);
      this.luxDamage(src, t, _isAttack, _slot);
      this.morganaDamage(src, t, dmg, _slot);
      this.markHit(src, t);
      if (_slot && !_isAttack) this.dariusSpell(src, t, _slot);
      if (idOf(t) === 'Teemo') this.teemoHurt(t);
    }
  }
  onAttackHit(u: Unit, t: Unit, crit = false) {
    const wasCrit = crit || this.lastCrit;
    this.lastCrit = false;
    if (!this.inLucianShot && idOf(u) === 'Lucian') this.lucianHit(u, t, wasCrit);
    if (idOf(u) === 'LeeSin') this.leeHit(u, t);
    if (idOf(u) === 'Caitlyn') this.caitlynHit(u, t);
    if (idOf(u) === 'Teemo') this.teemoAct(u);
    if (idOf(u) === 'Ashe') this.asheFocus(u);
    if (idOf(u) === 'Jinx') this.jinxQHit(u, t);
    if (t.isStructure) return;
    if (idOf(u) === 'Teemo') this.teemoEHit(u, t);
    if (idOf(u) === 'Darius') this.dariusAuto(u, t);
    if (idOf(u) === 'MasterYi') this.yiHit(u, t);
    if (idOf(u) === 'XinZhao') this.xinHit(u, t);
    if (idOf(u) === 'Zed') this.zedHit(u, t);
    if (idOf(u) === 'Amumu') this.amumuHit(u, t);
    if (idOf(u) === 'Ashe') this.asheHit(u, t, wasCrit);
    this.braumHit(u, t);
  }
  onCast(u: Unit, _slot: Slot) {
    const id = idOf(u);
    if (id === 'Annie') this.annieCast(u);
    if (id === 'Lucian') this.lucianCast(u);
    if (id === 'LeeSin') this.leeCast(u);
    if (id === 'Teemo') this.teemoAct(u);
  }
  onKill(killer: Unit | null, victim: Unit, _assists: Unit[]) {
    this.dariusKill(killer, victim);
    this.ahriKill(killer, victim);
    this.jinxKill(killer, victim);
    this.kataKill(killer, victim);
    this.threshOnKill(victim);
  }
  onSpellLand(u: Unit, slot: Slot, x: number, z: number) {
    if (idOf(u) === 'Katarina' && (slot === 'Q' || slot === 'W')) this.kataDropDagger(u, x, z);
  }
  /** 凯特琳对中了自己夹子 / 网（root / slow）的目标，射程翻倍，即加成为当前攻击距离。 */
  attackRangeBonus(u: Unit, t: Unit | null): number {
    if (!t || idOf(u) !== 'Caitlyn') return 0;
    return this.caitlynTrapped(u, t) ? u.range : 0;
  }
  /** 锤石 AI 寻灵魂的最远距离（非 wad，见 passives.json）。 */
  threshAiSeekRange(): number { return extraOf('Thresh')?.aiSeekRange ?? 800; }
  threshNearestSoul(u: Unit): { x: number; z: number } | null {
    if (idOf(u) !== 'Thresh' || !u.alive) return null;
    const now = this.w.time;
    const pick = extraOf('Thresh')?.pickupRange ?? 200;
    let best: ThreshSoul | null = null, bd = 1e9;
    for (const s of this.souls) {
      if (s.until <= now) continue;
      const d = dhypot(s.x - u.x, s.z - u.z);
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) return null;
    // 已在拾取范围内就不用走过去（tick 会自动捡）
    if (bd <= pick) return null;
    return { x: best.x, z: best.z };
  }

  tick(dt: number) {
    for (const e of this.w.events) {
      if (e.t === 'anim' && e.u.kind === 'champion' && e.clip !== 'attack') this.onCast(e.u, e.clip);
      if (e.t === 'death' && e.u.kind === 'champion') this.onDeath(e.u);
      if (e.t === 'respawn' && e.u.kind === 'champion') this.onRespawn(e.u);
      if (e.t === 'heal') this.lucianAllyHeal(e);
    }
    for (let _i1 = 0, _a1 = this.w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion' || !u.def) continue;
      if (!u.alive) continue;
      switch (u.def.id) {
        case 'Garen': this.tickGaren(u, dt); break;
        case 'Malphite': this.tickMalph(u); break;
        case 'Yasuo': this.tickYasuo(u, dt); break;
        case 'Sejuani': this.tickSeju(u); break;
        case 'Soraka': this.tickSoraka(u); break;
        case 'Vayne': this.tickVayne(u); break;
        case 'MasterYi': this.tickYi(u); break;
        case 'Annie': this.tickAnnie(u); break;
        case 'Ezreal': this.tickEzreal(u); break;
        case 'Lucian': this.tickLucian(u); break;
        case 'LeeSin': this.tickLee(u); break;
        case 'Darius': this.tickDarius(u); break;
        case 'Jinx': this.tickJinx(u); this.tickJinxQ(u); break;
        case 'Thresh': this.tickThresh(u); break;
        case 'Teemo': this.tickTeemo(u, dt); break;
        case 'Katarina': this.tickKataDaggers(u); break;
      }
    }
    this.tickMarks();
    this.tickSouls();
    this.hitIncoming.clear();
  }

  emit(u: Unit, key: string, extra?: { stacks?: number; on?: boolean; target?: Unit; amount?: number }) {
    this.w.events.push({ t: 'passive', u, key, ...extra });
  }

  // ---------------- 死亡 / 复活 ----------------
  private onDeath(u: Unit) {
    const id = u.def?.id;
    if (id === 'Garen') { const s = this.garen.get(u.id); if (s?.on) { s.on = false; s.acc = 0; this.emit(u, 'Garen.regen', { on: false }); } }
    if (id === 'Malphite') { const s = this.malph.get(u.id); if (s?.on) { s.on = false; this.emit(u, 'Malphite.shield', { on: false }); } }
    if (id === 'Yasuo') { const s = this.yasuo.get(u.id); if (s?.shieldOn) { s.shieldOn = false; this.emit(u, 'Yasuo.shield', { on: false }); } }
    if (id === 'Sejuani') {
      const s = this.seju.get(u.id);
      u.bonusArmor = 0; u.bonusMr = 0;
      if (s?.on) { s.on = false; this.emit(u, 'Sejuani.frost', { on: false }); }
    }
    if (id === 'Soraka') { this.clearMs(u, 'Soraka'); if (this.sorakaOn.get(u.id)) { this.sorakaOn.set(u.id, false); this.emit(u, 'Soraka.salvation', { on: false }); } }
    if (id === 'Vayne') { u.flatMs = 0; if (this.vayneOn.get(u.id)) { this.vayneOn.set(u.id, false); this.emit(u, 'Vayne.hunter', { on: false }); } }
    if (id === 'MasterYi') this.yi.delete(u.id);
    if (id === 'XinZhao') this.xin.delete(u.id);
    if (id === 'Zed') { for (const k of [...this.zedCd.keys()]) if (k.startsWith(`${u.id}:`)) this.zedCd.delete(k); }
    if (id === 'Amumu') { for (const [tid, m] of [...this.amumu]) if (m.src === u.id) this.amumu.delete(tid); }
    // 布隆死亡不立刻清目标层数，等到 until / 晕眩冷却自己过期
    if (id === 'Annie') {
      const s = this.annie.get(u.id);
      if (s?.primed || (s && s.stacks > 0)) { s.primed = false; s.stacks = 0; s.stunOpen = false; this.emit(u, 'Annie.pyromania', { on: false, stacks: 0 }); }
    }
    if (id === 'Ezreal') { this.setAsBuff(u, 'Ezreal', 0, 0); this.ezreal.delete(u.id); this.emit(u, 'Ezreal.rising', { stacks: 0 }); }
    if (id === 'Lux') { for (const [tid, m] of [...this.lux]) if (m.src === u.id) this.lux.delete(tid); }
    if (id === 'Lucian') { this.lucian.delete(u.id); }
    if (id === 'LeeSin') { this.setAsBuff(u, 'LeeSin', 0, 0); this.lee.delete(u.id); this.emit(u, 'LeeSin.flurry', { on: false, stacks: 0 }); }
    if (id === 'Darius') { this.dariusClearMight(u); this.darius.delete(u.id); for (const k of [...this.bleed.keys()]) if (k.startsWith(`${u.id}:`)) this.bleed.delete(k); }
    if (id === 'Ahri') this.ahri.delete(u.id);
    if (id === 'Jinx') { this.clearMs(u, 'Jinx'); this.setAsBuff(u, 'Jinx', 0, 0); this.jinx.delete(u.id); }
    if (id === 'Caitlyn') this.caitlyn.delete(u.id);
    if (id === 'Teemo') { this.teemoBreak(u, false); this.teemo.delete(u.id); }
    // 锤石灵魂死后保留，复活后 tick 再贴回护甲 / 法强
  }
  private onRespawn(u: Unit) {
    const now = this.w.time;
    const id = u.def?.id;
    if (id === 'Garen') this.garen.set(u.id, { lastHit: now, on: false, acc: 0 });
    if (id === 'Malphite') this.malph.set(u.id, { lastHit: now - 1e6, on: false }); // 下一拍 tick 立刻补盾
    if (id === 'Sejuani') this.seju.set(u.id, { lastCombat: now, on: false, lingerUntil: 0, shattered: new Set() });
    if (id === 'Annie') this.annie.set(u.id, { stacks: dv('Annie', 'MaxStacks', 4), primed: true, stunOpen: false, announced: false });
    if (id === 'Thresh') this.threshApplyStats(u);
  }

  // ---------------- 盖伦 坚韧 ----------------
  private garenOf(u: Unit): GarenSt {
    let s = this.garen.get(u.id);
    if (!s) { s = { lastHit: this.w.time, on: false, acc: 0 }; this.garen.set(u.id, s); }
    return s;
  }
  private garenHit(u: Unit) {
    const s = this.garenOf(u);
    s.lastHit = this.w.time; s.acc = 0;
    if (s.on) { s.on = false; this.emit(u, 'Garen.regen', { on: false }); }
  }
  private tickGaren(u: Unit, dt: number) {
    const s = this.garenOf(u);
    const timer = dv('Garen', 'DamageTimer', 8);
    const ready = this.w.time - s.lastHit >= timer;
    if (!ready) { if (s.on) { s.on = false; s.acc = 0; this.emit(u, 'Garen.regen', { on: false }); } return; }
    if (!s.on) { s.on = true; s.acc = 0; this.emit(u, 'Garen.regen', { on: true }); }
    const tick = (extraOf('Garen')?.regenTick as number | undefined) ?? 1;
    s.acc += dt;
    if (s.acc < tick) return;
    s.acc -= tick;
    const rate = calcLevel('Garen', 'RegenCalc', u.level, 0.015);
    const amt = u.maxHp * rate * tick;
    if (amt <= 0 || u.hp >= u.maxHp) return;
    const h0 = u.hp;
    u.hp = Math.min(u.maxHp, u.hp + amt);
    this.w.restoreEvt(u, h0, u, 'spell');
    this.emit(u, 'Garen.regen', { on: true, amount: u.hp - h0 });
  }

  // ---------------- 墨菲特 花岗岩护盾 ----------------
  private malphOf(u: Unit): MalphSt {
    let s = this.malph.get(u.id);
    if (!s) { s = { lastHit: this.w.time - 1e6, on: false }; this.malph.set(u.id, s); }
    return s;
  }
  private malphShieldAmt(u: Unit) { return 0.1 * u.maxHp; }
  private hasPassiveShield(u: Unit, who: string) { return u.buffs.some(b => b.kind === 'shield' && b.data?.passive === who && b.amount > 0.5); }
  private setPassiveShield(u: Unit, who: string, amount: number, duration: number) {
    pruneBuffs(u, b => !(b.kind === 'shield' && b.data?.passive === who));
    if (amount > 0.5) this.w.addBuff(u, { kind: 'shield', amount, until: this.w.time + duration, data: { passive: who } });
  }
  private malphHit(u: Unit) { this.malphOf(u).lastHit = this.w.time; }
  private tickMalph(u: Unit) {
    const s = this.malphOf(u);
    const cd = calcLevel('Malphite', 'PassiveCooldown', u.level, 8);
    const has = this.hasPassiveShield(u, 'Malphite');
    if (s.on && !has) { s.on = false; this.emit(u, 'Malphite.shield', { on: false }); }
    if (this.w.time - s.lastHit >= cd) {
      const amt = this.malphShieldAmt(u);
      const cur = u.buffs.find(b => b.kind === 'shield' && b.data?.passive === 'Malphite');
      if (!cur || Math.abs(cur.amount - amt) > 1) {
        this.setPassiveShield(u, 'Malphite', amt, 1e9);
        if (!s.on) { s.on = true; this.emit(u, 'Malphite.shield', { on: true, amount: amt }); }
      }
    }
  }

  // ---------------- 亚索 浪客之道（只做护盾；暴击留给第 C 批） ----------------
  private yasuoOf(u: Unit): YasuoSt {
    let s = this.yasuo.get(u.id);
    if (!s) { s = { flow: 0, ready: false, shieldOn: false }; this.yasuo.set(u.id, s); }
    return s;
  }
  private yasuoMaybeShield(src: Unit | null, t: Unit, raw: number) {
    if (idOf(t) !== 'Yasuo' || raw <= 0 || !src) return;
    if (src.kind !== 'champion' && src.kind !== 'monster') return;
    const s = this.yasuoOf(t);
    if (s.flow < 100 && !s.ready) return;
    if (this.hasPassiveShield(t, 'Yasuo')) return;
    const amt = calcLevel('Yasuo', 'ShieldValue', t.level, 125);
    const dur = (extraOf('Yasuo')?.shieldDuration as number | undefined) ?? 1;
    this.setPassiveShield(t, 'Yasuo', amt, dur);
    s.flow = 0; s.ready = false; s.shieldOn = true;
    this.emit(t, 'Yasuo.flow', { stacks: 0 });
    this.emit(t, 'Yasuo.shield', { on: true, amount: amt });
  }
  private tickYasuo(u: Unit, _dt: number) {
    const s = this.yasuoOf(u);
    const has = this.hasPassiveShield(u, 'Yasuo');
    if (s.shieldOn && !has) { s.shieldOn = false; this.emit(u, 'Yasuo.shield', { on: false }); }
    if (!this.w.isMoving(u)) return;
    const dist = dhypot(u.x - u.px, u.z - u.pz);
    const step = calcLevel('Yasuo', 'flowDistance', u.level, 55);
    const full = (extraOf('Yasuo')?.flowFull as number | undefined) ?? 100;
    if (step <= 0) return;
    const before = s.flow;
    s.flow = Math.min(full, s.flow + dist / step);
    const fl = Math.floor(s.flow), flb = Math.floor(before);
    if (fl !== flb) this.emit(u, 'Yasuo.flow', { stacks: fl });
    if (s.flow >= full && !s.ready) s.ready = true;
  }

  // ---------------- 瑟庄妮 北地之怒 ----------------
  private sejuOf(u: Unit): SejuSt {
    let s = this.seju.get(u.id);
    if (!s) { s = { lastCombat: this.w.time, on: false, lingerUntil: 0, shattered: new Set() }; this.seju.set(u.id, s); }
    return s;
  }
  private sejuCombat(src: Unit | null, t: Unit) {
    const u = idOf(src) === 'Sejuani' ? src! : idOf(t) === 'Sejuani' ? t : null;
    if (u) this.sejuOf(u).lastCombat = this.w.time;
  }
  private sejuTaken(u: Unit) {
    const s = this.sejuOf(u);
    s.lastCombat = this.w.time;
    if (s.on) s.lingerUntil = this.w.time + dv('Sejuani', 'FrostArmorDuration', 3);
  }
  private sejuIsEpic(t: Unit) {
    const s = `${t.sub} ${t.name} ${t.rec?.tags ?? ''}`.toLowerCase();
    return t.kind === 'monster' && /baron|dragon|herald|nashor|sru_baron|sru_dragon|riftherald/.test(s);
  }
  private sejuShatter(src: Unit, t: Unit) {
    if (!t.stunned) return;
    const s = this.sejuOf(src);
    if (s.shattered.has(t.id)) return;
    s.shattered.add(t.id);
    let amt = calcLevel('Sejuani', 'PercentHPDamage', src.level, 0.1) * t.maxHp;
    if (this.sejuIsEpic(t)) amt = Math.min(amt, dv('Sejuani', 'EpicMonsterCap', 250));
    this.inShatter = true;
    const raw = (this.w as any).constructor.prototype.damage as World['damage'];
    raw.call(this.w, src, t, amt, 'magic', false, { proc: true });
    this.inShatter = false;
    this.emit(src, 'Sejuani.shatter', { target: t, amount: amt });
  }
  private tickSeju(u: Unit) {
    const s = this.sejuOf(u);
    for (const id of [...s.shattered]) {
      const t = this.w.units.find(x => x.id === id);
      if (!t || !t.alive || !t.stunned) s.shattered.delete(id);
    }
    const ooc = calcLevel('Sejuani', 'FrostArmorOOC', u.level, 12);
    if (s.on) {
      if (s.lingerUntil > 0 && this.w.time >= s.lingerUntil) {
        s.on = false; s.lingerUntil = 0; u.bonusArmor = 0; u.bonusMr = 0;
        this.emit(u, 'Sejuani.frost', { on: false });
      }
    } else if (this.w.time - s.lastCombat >= ooc) {
      s.on = true; s.lingerUntil = 0;
      this.emit(u, 'Sejuani.frost', { on: true });
    }
    if (s.on) {
      const baseA = dv('Sejuani', 'BonusArmorBase', 10), ratioA = dv('Sejuani', 'BonusArmorRatio', 0.75);
      const baseM = dv('Sejuani', 'BonusMRBase', 10), ratioM = dv('Sejuani', 'BonusMRRatio', 0.75);
      u.bonusArmor = baseA + ratioA * (u.itemStats?.armor ?? 0);
      u.bonusMr = baseM + ratioM * (u.itemStats?.mr ?? 0);
      const n = u.buffs.length;
      pruneBuffs(u, b => b.kind !== 'slow');
      void n;
    } else { u.bonusArmor = 0; u.bonusMr = 0; }
  }

  // ---------------- 索拉卡 拯救 ----------------
  private clearMs(u: Unit, who: string) {
    pruneBuffs(u, b => !(b.kind === 'ms' && b.data?.passive === who));
  }
  private tickSoraka(u: Unit) {
    const range = wadOf('Soraka')?.castRange ?? 2500;
    const th = dv('Soraka', 'HealthThreshold', 0.4);
    const ms = dv('Soraka', 'MovementSpeed', 0.9);
    const moving = this.w.isMoving(u);
    const dx = u.x - u.px, dz = u.z - u.pz;
    let ok = false;
    if (moving) {
      for (let _i2 = 0, _a2 = this.w.units; _i2 < _a2.length; _i2++) { const a = _a2[_i2];
        if (a === u || !a.alive || a.kind !== 'champion' || a.team !== u.team) continue;
        if (a.hp / a.maxHp >= th) continue;
        if (dhypot(a.x - u.x, a.z - u.z) > range) continue;
        if (dx * (a.x - u.x) + dz * (a.z - u.z) > 0) { ok = true; break; }
      }
    }
    const was = !!this.sorakaOn.get(u.id);
    if (ok) {
      const b = u.buffs.find(x => x.kind === 'ms' && x.data?.passive === 'Soraka');
      if (b) { b.amount = ms; b.until = this.w.time + 0.25; }
      else this.w.addBuff(u, { kind: 'ms', amount: ms, until: this.w.time + 0.25, data: { passive: 'Soraka' } });
      if (!was) { this.sorakaOn.set(u.id, true); this.emit(u, 'Soraka.salvation', { on: true }); }
    } else {
      this.clearMs(u, 'Soraka');
      if (was) { this.sorakaOn.set(u.id, false); this.emit(u, 'Soraka.salvation', { on: false }); }
    }
  }

  // ---------------- 薇恩 暗夜猎手 ----------------
  private tickVayne(u: Unit) {
    const range = dv('Vayne', 'Range', 2000);
    const flat = dv('Vayne', 'MovementSpeed', 30);
    const moving = this.w.isMoving(u);
    const dx = u.x - u.px, dz = u.z - u.pz;
    let ok = false;
    if (moving) {
      for (let _i3 = 0, _a3 = this.w.units; _i3 < _a3.length; _i3++) { const a = _a3[_i3];
        if (!a.alive || a.kind !== 'champion' || a.team === u.team) continue;
        if (dhypot(a.x - u.x, a.z - u.z) > range) continue;
        if (!this.w.isVisibleTo(a, u.team)) continue; // 只读视野，不改 isVisibleTo / vision.ts
        if (dx * (a.x - u.x) + dz * (a.z - u.z) > 0) { ok = true; break; }
      }
    }
    const was = !!this.vayneOn.get(u.id);
    u.flatMs = ok ? flat : 0;
    if (ok && !was) { this.vayneOn.set(u.id, true); this.emit(u, 'Vayne.hunter', { on: true }); }
    else if (!ok && was) { this.vayneOn.set(u.id, false); this.emit(u, 'Vayne.hunter', { on: false }); }
  }

  private protoDamage(src: Unit, t: Unit, raw: number, type: DamageType, isAttack = false) {
    const fn = (this.w as any).constructor.prototype.damage as World['damage'];
    return fn.call(this.w, src, t, raw, type, isAttack, { proc: true });
  }

  // ---------------- 易大师 双重打击 ----------------
  private yiOf(u: Unit): YiSt {
    let s = this.yi.get(u.id);
    if (!s) { s = { stacks: 0, until: 0 }; this.yi.set(u.id, s); }
    return s;
  }
  private tickYi(u: Unit) {
    const s = this.yi.get(u.id); if (!s) return;
    if (s.stacks > 0 && this.w.time >= s.until) {
      s.stacks = 0;
      this.emit(u, 'MasterYi.stacks', { stacks: 0 });
    }
  }
  private yiHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    const s = this.yiOf(u);
    const need = dv('MasterYi', 'AttackCount', 4);
    const dur = dv('MasterYi', 'StackDuration', 4);
    s.stacks += 1; s.until = this.w.time + dur;
    this.emit(u, 'MasterYi.stacks', { stacks: s.stacks, target: t });
    if (s.stacks < need) return;
    s.stacks = 0;
    const amt = calcFormula('MasterYi', 'TotalDamage', u, u.ad * 0.5);
    if (amt > 0 && t.alive) {
      this.protoDamage(u, t, amt, 'physical', false);
      this.emit(u, 'MasterYi.double', { target: t, amount: amt });
    }
  }

  // ---------------- 赵信 果决 ----------------
  private xinHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    let s = this.xin.get(u.id); if (!s) { s = { stacks: 0 }; this.xin.set(u.id, s); }
    const every = (extraOf('XinZhao')?.attackEvery as number | undefined) ?? 3;
    s.stacks += 1;
    this.emit(u, 'XinZhao.stacks', { stacks: s.stacks, target: t });
    if (s.stacks < every) return;
    s.stacks = 0;
    const dmg = calcFormula('XinZhao', 'TotalDamage', u, u.ad * 0.15 + (u.ap || 0) * 0.05);
    if (dmg > 0) this.protoDamage(u, t, dmg, 'physical', false);
    const hpR = calcLevel('XinZhao', 'HealHPRatio', u.level, 0.02);
    const apR = calcLevel('XinZhao', 'HealAPRatio', u.level, 0.4);
    const heal = u.maxHp * hpR + (u.ap || 0) * apR;
    if (heal > 0) { const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell'); }
    this.emit(u, 'XinZhao.proc', { target: t, amount: dmg });
  }

  // ---------------- 劫 影忍法！灭魂劫 ----------------
  private zedHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    if (t.kind !== 'champion' && t.kind !== 'monster') return;
    // 在普攻扣血之后看当前生命；「低于 50%」用 < threshold
    const th = dv('Zed', 'CurrentHealthThreshold', 0.5);
    if (t.hp / t.maxHp >= th) return;
    const key = `${u.id}:${t.id}`;
    const cd = this.zedCd.get(key);
    if (cd && this.w.time < cd.until) return;
    let ratio = calcLevel('Zed', '{6a1a62e9}', u.level, 0.05);
    let amt = ratio * t.maxHp;
    if (t.kind === 'monster') {
      amt *= dv('Zed', 'MonsterDamageMod', 0.75);
      amt = Math.min(amt, dv('Zed', 'MonsterDamageCap', 175));
    }
    if (amt <= 0) return;
    this.zedCd.set(key, { until: this.w.time + dv('Zed', 'PerUnitCD', 10) });
    this.protoDamage(u, t, amt, 'magic', false);
    this.emit(u, 'Zed.contempt', { target: t, amount: amt });
  }

  // ---------------- 阿木木 诅咒之触 ----------------
  private amumuHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    this.amumu.set(t.id, { until: this.w.time + dv('Amumu', 'DebuffDuration', 3), src: u.id });
    this.emit(u, 'Amumu.curse', { target: t, on: true });
  }
  private amumuAmp(src: Unit, t: Unit, dmg: number) {
    const m = this.amumu.get(t.id);
    if (!m || this.w.time >= m.until) return;
    const amp = dv('Amumu', 'DamageAmp', 0.1);
    const amt = dmg * amp;
    if (amt <= 0) return;
    const owner = this.w.units.find(x => x.id === m.src && x.alive) ?? src;
    this.inAmp = true;
    this.protoDamage(owner, t, amt, 'true', false);
    this.inAmp = false;
    this.emit(owner, 'Amumu.curse', { target: t, on: true, amount: amt });
  }

  // ---------------- 艾希 冰霜射击 ----------------
  private asheFrosted(t: Unit, src: Unit) {
    return t.buffs.some(b => b.kind === 'slow' && b.data?.passive === 'Ashe' && b.src === src && b.until > this.w.time);
  }
  private asheBonus(src: Unit, t: Unit, raw: number): number {
    if (!this.asheFrosted(t, src) || raw <= 0) return raw;
    const mul = calcFormula('Ashe', 'DamageBonus', src, 1 + (src.critChance || 0));
    return raw * mul;
  }
  // gameplay1 B10：艾希 Q 专注——普攻叠层（MaxStacks / StackDuration，wad），满层才能放 Q；箭雨期间不叠。层数存在 Q 的 SpellState.stk，供 canCast 读。
  // 原版超时后每 StackFalloffDuration 掉 1 层；这里超时一次清零（推测简化，未核实）
  private asheQDv(u: Unit, name: string, dflt: number) {
    const r = u.spells[0]?.rank ?? 0; const a = u.def?.rules.spells.Q?.dataValues?.[name];
    return a ? (a[Math.min(r, a.length - 1)] ?? dflt) : dflt;
  }
  private asheFocus(u: Unit) {
    const s = u.spells[0]; if (!s || s.rank <= 0 || (s.buffUntil ?? 0) > this.w.time) return;
    if ((s.stk ?? 0) > 0 && this.w.time > (s.stkUntil ?? 0)) s.stk = 0;
    s.stk = Math.min(Math.round(this.asheQDv(u, 'MaxStacks', 4)), (s.stk ?? 0) + 1); s.stkUntil = this.w.time + this.asheQDv(u, 'StackDuration', 4);
    this.emit(u, 'Ashe.focus', { stacks: s.stk });
  }
  private asheHit(u: Unit, t: Unit, crit: boolean) {
    if (!t.alive) return;
    const dur = dv('Ashe', 'SlowDuration', 2);
    const amt = crit ? calcLevel('Ashe', 'EmpoweredSlowAmount', u.level, 0.4) : calcLevel('Ashe', 'SlowAmount', u.level, 0.2);
    // gap 装备 #2：刷新也走 addBuff，让水银之靴的减速抗性和韧性生效。无这些属性时幅度和时长与原来相同。
    pruneBuffs(t, b => !(b.kind === 'slow' && b.data?.passive === 'Ashe' && b.src === u));
    this.w.addBuff(t, { kind: 'slow', amount: amt, until: this.w.time + dur, data: { passive: 'Ashe' }, src: u });
    const applied = t.buffs.find(b => b.kind === 'slow' && b.data?.passive === 'Ashe' && b.src === u);
    this.emit(u, 'Ashe.frost', { target: t, on: true, amount: applied?.amount ?? amt });
  }

  // ---------------- 布隆 震荡猛击 ----------------
  private braumHit(u: Unit, t: Unit) {
    if (u.kind !== 'champion' || !t.alive) return;
    let m = this.braum.get(t.id);
    const now = this.w.time;
    if (m && now < m.stunCdUntil) {
      // 冷却期间不能叠层；布隆自己的普攻打额外魔法伤害
      if (idOf(u) === 'Braum' && u.team === m.team) {
        const extra = u.ad * dv('Braum', 'AlreadyStunnedDamageAmp', 0.4);
        if (extra > 0) this.protoDamage(u, t, extra, 'magic', false);
        this.emit(u, 'Braum.stun', { target: t, amount: extra, on: false });
      }
      return;
    }
    if (m && now >= m.until) m = undefined;
    const isBraum = idOf(u) === 'Braum';
    if (!m) {
      if (!isBraum) return; // 第一层只能由布隆上
      m = { stacks: 0, until: 0, team: u.team, braum: u.id, stunCdUntil: 0 };
      this.braum.set(t.id, m);
    } else if (u.team !== m.team) return;
    m.stacks += 1;
    m.until = now + dv('Braum', 'StackDuration', 4);
    const cap = dv('Braum', 'StackCap', 4);
    this.emit(u, 'Braum.stacks', { target: t, stacks: m.stacks });
    if (m.stacks < cap) return;
    const stunDur = calcLevel('Braum', 'StunDuration', this.braumLevel(m), 1.25);
    const stunCd = calcLevel('Braum', 'StunCD', this.braumLevel(m), 8);
    const src = this.braumUnit(m) ?? u;
    const dmg = calcFormula('Braum', 'TotalDamage', src, 16 + 10 * ((src.level || 1) - 1));
    m.stacks = 0; m.stunCdUntil = now + stunCd; m.until = m.stunCdUntil;
    this.w.applyCc(src, t, { type: 'stun', amount: 0, duration: stunDur });
    if (dmg > 0) this.protoDamage(src, t, dmg, 'magic', false);
    this.emit(src, 'Braum.stun', { target: t, on: true, amount: dmg });
  }
  private braumUnit(m: BraumMark): Unit | undefined {
    return this.w.units.find(x => x.id === m.braum && x.kind === 'champion');
  }
  private braumLevel(m: BraumMark) { return this.braumUnit(m)?.level ?? 1; }

  private tickMarks() {
    const now = this.w.time;
    if (this.amumu.size) for (const [id, m] of [...this.amumu]) { // round3 sim_alloc：空表不拷贝（下同）
      if (now >= m.until) { this.amumu.delete(id); const src = this.w.units.find(x => x.id === m.src); if (src) this.emit(src, 'Amumu.curse', { on: false }); }
    }
    if (this.braum.size) for (const [id, m] of [...this.braum]) {
      if (now >= m.until && now >= m.stunCdUntil && m.stacks === 0) this.braum.delete(id);
    }
    if (this.zedCd.size) for (const [k, c] of [...this.zedCd]) if (now >= c.until) this.zedCd.delete(k);
    if (this.lux.size) for (const [id, m] of [...this.lux]) {
      if (now >= m.until) {
        this.lux.delete(id);
        const src = this.w.units.find(x => x.id === m.src);
        const t = this.w.units.find(x => x.id === id);
        if (src) this.emit(src, 'Lux.illumination', { on: false, target: t });
      }
    }
    this.luxJust.clear();
    this.tickBleeds();
    this.tickTeemoPoison();
  }

  private setAsBuff(u: Unit, who: string, amount: number, until: number) {
    pruneBuffs(u, b => !(b.kind === 'as' && b.data?.passive === who));
    if (amount > 0 && until > this.w.time) this.w.addBuff(u, { kind: 'as', amount, until, data: { passive: who } });
  }

  // ---------------- 第 3 批：安妮 嗜火 ----------------
  private annieOf(u: Unit): AnnieSt {
    let s = this.annie.get(u.id);
    if (!s) {
      s = { stacks: dv('Annie', 'MaxStacks', 4), primed: true, stunOpen: false, announced: false };
      this.annie.set(u.id, s);
    }
    return s;
  }
  private tickAnnie(u: Unit) {
    const s = this.annieOf(u);
    if (!s.announced) {
      s.announced = true;
      this.emit(u, 'Annie.pyromania', { on: s.primed, stacks: s.stacks });
    }
  }
  private annieCast(u: Unit) {
    const s = this.annieOf(u);
    if (s.primed) { s.stunOpen = true; return; }
    s.stunOpen = false;
    s.stacks++;
    if (s.stacks >= dv('Annie', 'MaxStacks', 4)) {
      s.stacks = dv('Annie', 'MaxStacks', 4);
      s.primed = true;
    }
    this.emit(u, 'Annie.pyromania', { on: s.primed, stacks: s.stacks });
  }
  private annieDamage(src: Unit, t: Unit, slot?: string) {
    if (idOf(src) !== 'Annie' || !slot || t.isStructure || !t.alive) return;
    const s = this.annieOf(src);
    if (!s.stunOpen) return;
    const dur = calcLevel('Annie', 'StunDuration', src.level, 1.25);
    this.w.applyCc(src, t, { type: 'stun', amount: 0, duration: dur });
    if (s.primed) {
      s.primed = false;
      s.stacks = 0;
      this.emit(src, 'Annie.pyromania', { on: false, stacks: 0, target: t });
    }
    // stunOpen 保持到下一次施法，让同一技能的范围伤害都能晕
  }

  // ---------------- 伊泽瑞尔 咒能高涨 ----------------
  private ezrealOf(u: Unit): EzSt {
    let s = this.ezreal.get(u.id);
    if (!s) { s = { stacks: 0, until: 0 }; this.ezreal.set(u.id, s); }
    return s;
  }
  private ezrealDamage(src: Unit, t: Unit, slot?: string) {
    if (idOf(src) !== 'Ezreal' || !slot || !t.alive) return;
    const s = this.ezrealOf(src);
    const max = dv('Ezreal', 'MaxStacks', 5);
    s.stacks = Math.min(max, s.stacks + 1);
    s.until = this.w.time + dv('Ezreal', 'StackDuration', 6);
    this.setAsBuff(src, 'Ezreal', s.stacks * asBonusFromWad(dv('Ezreal', 'AttackSpeedPerStack', 0.1)), s.until);
    this.emit(src, 'Ezreal.rising', { stacks: s.stacks, target: t });
  }
  private tickEzreal(u: Unit) {
    const s = this.ezreal.get(u.id); if (!s) return;
    if (s.stacks > 0 && this.w.time >= s.until) {
      s.stacks = 0;
      this.setAsBuff(u, 'Ezreal', 0, 0);
      this.emit(u, 'Ezreal.rising', { stacks: 0 });
    }
  }

  // ---------------- 拉克丝 光芒四射 ----------------
  private luxDamage(src: Unit, t: Unit, isAttack: boolean, slot?: string) {
    if (this.inLux || !src || t.isStructure) return;
    const now = this.w.time;
    const mark = this.lux.get(t.id);
    const canConsume = !!mark && mark.until > now && !this.luxJust.has(t.id) && (isAttack || !!slot) && src.id === mark.src;
    if (canConsume && mark) {
      this.lux.delete(t.id);
      const lux = src;
      const dmg = calcFormula('Lux', 'TotalDamage', lux, 20 + 10 * ((lux.level || 1) - 1) + 0.35 * (lux.ap || 0));
      this.inLux = true;
      this.protoDamage(lux, t, dmg, 'magic', false);
      this.inLux = false;
      this.emit(lux, 'Lux.detonate', { target: t, amount: dmg, on: false });
    }
    if (idOf(src) === 'Lux' && slot && t.alive && !t.isStructure) {
      this.lux.set(t.id, { src: src.id, until: now + dv('Lux', 'DebuffDuration', 6) });
      this.luxJust.add(t.id);
      this.emit(src, 'Lux.illumination', { on: true, target: t });
    }
  }

  // ---------------- 莫甘娜 灵魂吸取 ----------------
  private morganaCanDrain(t: Unit): boolean {
    if (t.isStructure) return false;
    if (t.kind === 'champion') return true;
    if (t.kind === 'minion') return t.sub === 'siege' || t.sub === 'super';
    if (t.kind === 'monster') return !/mini/i.test(t.sub || '');
    return false;
  }
  private morganaDamage(src: Unit, t: Unit, dmg: number, slot?: string) {
    if (idOf(src) !== 'Morgana' || !slot || dmg <= 0 || !this.morganaCanDrain(t)) return;
    const pct = dv('Morgana', 'HealPercent', 18) / 100;
    const heal = dmg * pct;
    if (heal <= 0) return;
    const h0 = src.hp;
    src.hp = Math.min(src.maxHp, src.hp + heal);
    this.w.restoreEvt(src, h0, src, 'spell');
    this.emit(src, 'Morgana.drain', { amount: src.hp - h0, target: t });
  }

  // ---------------- 卢锡安 圣光银弹 ----------------
  private lucianOf(u: Unit): LucianSt {
    let s = this.lucian.get(u.id);
    if (!s) {
      s = { lightOn: false, lightUntil: 0, vigHits: 0, vigUntil: 0, immob: new Set(), shields: new Set() };
      this.lucian.set(u.id, s);
    }
    return s;
  }
  private lucianCast(u: Unit) {
    const s = this.lucianOf(u);
    s.lightOn = true;
    s.lightUntil = this.w.time + dv('Lucian', 'PassiveDuration', 3.5);
    this.emit(u, 'Lucian.lightslinger', { on: true });
  }
  private lucianGrantVig(u: Unit) {
    const s = this.lucianOf(u);
    s.vigHits = dv('Lucian', 'NumAuto', 2);
    s.vigUntil = this.w.time + dv('Lucian', 'OnhitPassiveDuration', 6);
    this.emit(u, 'Lucian.vigilance', { on: true, stacks: s.vigHits });
  }
  private lucianAllyHeal(e: { t: string; u: Unit; src: Unit | null; kind?: string }) {
    if (e.t !== 'heal' || e.kind !== 'spell') return;
    if (idOf(e.u) !== 'Lucian' || !e.src || e.src === e.u) return;
    if (e.src.kind !== 'champion' || e.src.team !== e.u.team) return;
    this.lucianGrantVig(e.u);
  }
  private tickLucian(u: Unit) {
    const s = this.lucian.get(u.id); if (!s) return;
    const now = this.w.time;
    if (s.lightOn && now >= s.lightUntil) { s.lightOn = false; this.emit(u, 'Lucian.lightslinger', { on: false }); }
    if (s.vigHits > 0 && now >= s.vigUntil) { s.vigHits = 0; this.emit(u, 'Lucian.vigilance', { on: false, stacks: 0 }); }

    // 友军护盾上升沿（src 为友方英雄且不是自己）
    const keys = new Set<string>();
    for (const b of u.buffs) {
      if (b.kind !== 'shield' || b.amount <= 0 || !b.src || b.src === u) continue;
      if (b.src.kind !== 'champion' || b.src.team !== u.team) continue;
      keys.add(`${b.src.id}:${b.until}`);
    }
    for (const k of keys) if (!s.shields.has(k)) { this.lucianGrantVig(u); break; }
    s.shields = keys;

    // 1000 范围内敌方英雄被晕眩 / 定身 / 击飞的上升沿（不读视野）
    const range = dv('Lucian', 'CCRange', 1000);
    const cur = new Set<number>();
    for (let _i4 = 0, _a4 = this.w.units; _i4 < _a4.length; _i4++) { const o = _a4[_i4];
      if (!o.alive || o.kind !== 'champion' || o.team === u.team) continue;
      if (dhypot(o.x - u.x, o.z - u.z) > range) continue;
      const im = o.buffs.some(b => (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup') && b.until > now);
      if (im) cur.add(o.id);
    }
    for (const id of cur) if (!s.immob.has(id)) { this.lucianGrantVig(u); break; }
    s.immob = cur;
  }
  private lucianHit(u: Unit, t: Unit, crit: boolean) {
    const s = this.lucian.get(u.id); if (!s) return;
    const now = this.w.time;
    if (s.lightOn && now < s.lightUntil && t.alive) {
      s.lightOn = false;
      this.emit(u, 'Lucian.lightslinger', { on: false });
      const ratio = t.kind === 'minion' ? 1 : lucianLightRatio(u.level || 1);
      let raw = u.ad * ratio;
      // 第二发暴击：几率为 0 时不掷骰。倍率按 wad CritDamage（1.75 + 额外暴击伤害；装备被动之前额外为 0），不用英雄 critDamageMultiplier。
      let shotCrit = false;
      if (!t.isStructure) {
        const c = this.w.crit?.chance(u) ?? 0;
        if (c > 0 && this.w.rng.next() < Math.min(1, c)) { raw *= 1.75; shotCrit = true; }
        else if (c <= 0 && crit) { /* 几率为 0 时不会走到这里；保留触发普攻 crit 不算第二发 */ }
      }
      void shotCrit;
      this.inLucianShot = true;
      this.protoDamage(u, t, raw, 'physical', false);
      this.inLucianShot = false;
      this.emit(u, 'Lucian.shot', { amount: raw, target: t });
    }
    if (s.vigHits > 0 && now < s.vigUntil && t.alive && !t.isStructure) {
      const dmg = calcFormula('Lucian', 'PassiveTotalDamage', u, 5 + 0.15 * u.ad);
      this.protoDamage(u, t, dmg, 'magic', false);
      s.vigHits--;
      this.emit(u, 'Lucian.vigilance', { on: s.vigHits > 0, stacks: s.vigHits, target: t, amount: dmg });
    }
  }

  // ---------------- 李青 疾风骤雨 ----------------
  private leeOf(u: Unit): LeeSt {
    let s = this.lee.get(u.id);
    if (!s) { s = { hits: 0, first: true, until: 0 }; this.lee.set(u.id, s); }
    return s;
  }
  private leeCast(u: Unit) {
    const s = this.leeOf(u);
    s.hits = 2;
    s.first = true;
    s.until = this.w.time + (extraOf('LeeSin')?.flurryDuration ?? 3);
    this.setAsBuff(u, 'LeeSin', asBonusFromWad(dv('LeeSin', 'PassiveAS', 40)), s.until);
    this.emit(u, 'LeeSin.flurry', { on: true, stacks: 2 });
  }
  private leeHit(u: Unit, t: Unit) {
    void t;
    const s = this.lee.get(u.id);
    if (!s || s.hits <= 0 || this.w.time >= s.until) return;
    const ret = calcLevel('LeeSin', 'EnergyReturn', u.level || 1, 10);
    const amt = ret * (s.first ? dv('LeeSin', 'FirstHitEnergyMult', 2) : 1);
    s.first = false;
    s.hits--;
    u.mp = Math.min(u.maxMp, u.mp + amt);
    this.emit(u, 'LeeSin.flurry', { on: s.hits > 0, stacks: s.hits, amount: amt });
    if (s.hits <= 0) this.setAsBuff(u, 'LeeSin', 0, 0);
  }
  private tickLee(u: Unit) {
    const s = this.lee.get(u.id); if (!s) return;
    if (s.hits > 0 && this.w.time >= s.until) {
      s.hits = 0;
      this.setAsBuff(u, 'LeeSin', 0, 0);
      this.emit(u, 'LeeSin.flurry', { on: false, stacks: 0 });
    }
  }

  // ---------------- 第 4 批 ----------------
  private markHit(src: Unit, t: Unit) {
    const id = idOf(src);
    if (id === 'Ahri' || id === 'Jinx' || id === 'Katarina' || id === 'Darius') {
      this.hitAt.set(`${src.id}:${t.id}`, this.w.time);
    }
  }
  private recentlyHit(src: Unit, victim: Unit, window: number) {
    const at = this.hitAt.get(`${src.id}:${victim.id}`);
    return at !== undefined && this.w.time - at <= window;
  }

  // —— 德莱厄斯 出血 ——
  private dariusOf(u: Unit): DariusSt {
    let s = this.darius.get(u.id);
    if (!s) { s = { mightUntil: 0, appliedAd: 0, adSnap: 0 }; this.darius.set(u.id, s); }
    return s;
  }
  private dariusBleedKey(src: Unit, t: Unit) { return `${src.id}:${t.id}`; }
  /** gameplay1 B10：德莱厄斯 R 读目标身上的出血层数（只读） */
  dariusStacks(src: Unit, t: Unit) { const b = this.bleed.get(this.dariusBleedKey(src, t)); return b && b.until > this.w.time ? b.stacks : 0; }
  private dariusApplyBleed(src: Unit, t: Unit) {
    if (idOf(src) !== 'Darius' || t.isStructure || !t.alive) return;
    const s = this.dariusOf(src);
    const max = dv('Darius', 'MaxStacks', 5);
    const dur = dv('Darius', 'BleedDuration', 5);
    const now = this.w.time;
    let stacks = 1;
    if (s.mightUntil > now) stacks = max;
    const k = this.dariusBleedKey(src, t);
    let b = this.bleed.get(k);
    if (!b) {
      b = { src: src.id, stacks, until: now + dur, nextTick: now + dv('Darius', 'SecondsPerTick', 1.26) };
      this.bleed.set(k, b);
    } else {
      b.stacks = Math.min(max, b.stacks + stacks);
      b.until = now + dur;
    }
    if (s.mightUntil > now) b.stacks = max;
    this.emit(src, 'Darius.bleed', { target: t, stacks: b.stacks });
    if (b.stacks >= max) this.dariusEnterMight(src);
  }
  private dariusAuto(u: Unit, t: Unit) { this.dariusApplyBleed(u, t); }
  private dariusSpell(src: Unit, t: Unit, slot: string) {
    if (idOf(src) !== 'Darius' || t.isStructure) return;
    if (slot === 'R') this.dariusR.add(t.id);
    this.dariusApplyBleed(src, t);
  }
  private dariusEnterMight(u: Unit) {
    const s = this.dariusOf(u);
    const dur = extraOf('Darius')?.mightDuration ?? 5;
    const was = s.mightUntil > this.w.time;
    s.mightUntil = this.w.time + dur;
    this.dariusApplyMightAd(u);
    if (!was) this.emit(u, 'Darius.might', { on: true });
  }
  private dariusApplyMightAd(u: Unit) {
    const s = this.dariusOf(u);
    const want = s.mightUntil > this.w.time ? calcLevel('Darius', 'NoxianMightBonusAD', u.level || 1, 30) : 0;
    if (s.appliedAd && Math.abs(u.ad - s.adSnap) > 0.01) {
      // champStats 重算过，当前攻击力不含激怒
      s.appliedAd = 0;
    }
    if (s.appliedAd !== want) {
      u.ad = u.ad - s.appliedAd + want;
      s.appliedAd = want;
      s.adSnap = u.ad;
    }
  }
  private dariusClearMight(u: Unit) {
    const s = this.darius.get(u.id); if (!s) return;
    if (s.appliedAd) {
      if (Math.abs(u.ad - s.adSnap) <= 0.01) u.ad -= s.appliedAd;
      s.appliedAd = 0; s.adSnap = u.ad;
    }
    if (s.mightUntil > 0) { s.mightUntil = 0; this.emit(u, 'Darius.might', { on: false }); }
  }
  private tickDarius(u: Unit) {
    const s = this.darius.get(u.id); if (!s) return;
    if (s.mightUntil > 0 && this.w.time >= s.mightUntil) this.dariusClearMight(u);
    else if (s.mightUntil > this.w.time) this.dariusApplyMightAd(u);
  }
  private dariusKill(killer: Unit | null, victim: Unit) {
    if (victim.kind !== 'champion') { this.dariusR.delete(victim.id); return; }
    if (killer && idOf(killer) === 'Darius' && this.dariusR.has(victim.id)) this.dariusEnterMight(killer);
    this.dariusR.delete(victim.id);
  }
  private bleedDamage(src: Unit, stacks: number, monster: boolean) {
    const total = lerpCharLevel(13, 30, src.level || 1) + 0.3 * Math.max(0, src.ad - (src.baseAd || 0));
    const period = dv('Darius', 'SecondsPerTick', 1.26);
    const dur = dv('Darius', 'BleedDuration', 5);
    let dmg = total * (period / dur) * stacks;
    if (monster) dmg *= dv('Darius', 'MonsterMod', 2.5);
    return dmg;
  }
  private tickBleeds() {
    if (!this.bleed.size) return; // round3 sim_alloc
    const now = this.w.time;
    for (const [k, b] of [...this.bleed]) {
      const tid = Number(k.split(':')[1]);
      const t = this.w.units.find(x => x.id === tid);
      const src = this.w.units.find(x => x.id === b.src);
      if (!t || !t.alive || !src || !src.alive || now >= b.until) {
        this.bleed.delete(k);
        if (src && t) this.emit(src, 'Darius.bleed', { target: t, stacks: 0 });
        continue;
      }
      while (b.nextTick <= now && b.nextTick < b.until) {
        const raw = this.bleedDamage(src, b.stacks, t.kind === 'monster');
        this.inBleed = true;
        this.protoDamage(src, t, raw, 'physical', false);
        this.inBleed = false;
        this.emit(src, 'Darius.bleed', { target: t, stacks: b.stacks, amount: raw });
        b.nextTick += dv('Darius', 'SecondsPerTick', 1.26);
        if (!t.alive) { this.bleed.delete(k); break; }
      }
    }
  }

  // —— 阿狸 摄魂夺魄 ——
  private ahriOf(u: Unit): AhriSt {
    let s = this.ahri.get(u.id);
    if (!s) { s = { stacks: 0 }; this.ahri.set(u.id, s); }
    return s;
  }
  private ahriHeal(u: Unit, amount: number, key: string) {
    if (amount <= 0) return;
    const h0 = u.hp;
    u.hp = Math.min(u.maxHp, u.hp + amount);
    this.w.restoreEvt(u, h0, u, 'spell');
    this.emit(u, key, { amount: u.hp - h0, stacks: this.ahriOf(u).stacks });
  }
  private ahriKill(killer: Unit | null, victim: Unit) {
    if (victim.kind === 'minion' || victim.kind === 'monster') {
      if (!killer || idOf(killer) !== 'Ahri') return;
      const s = this.ahriOf(killer);
      s.stacks++;
      this.emit(killer, 'Ahri.stacks', { stacks: s.stacks });
      if (s.stacks >= dv('Ahri', 'MaxStacks', 9)) {
        s.stacks = 0;
        const heal = lerpCharLevel(35, 95, killer.level || 1) + 0.2 * (killer.ap || 0);
        this.ahriHeal(killer, heal, 'Ahri.heal');
      }
      return;
    }
    if (victim.kind !== 'champion') return;
    const window = dv('Ahri', 'TakedownWindow', 3);
    for (let _i5 = 0, _a5 = this.w.units; _i5 < _a5.length; _i5++) { const u = _a5[_i5];
      if (idOf(u) !== 'Ahri' || !u.alive) continue;
      if (u !== killer && !this.recentlyHit(u, victim, window)) continue;
      const heal = lerpCharLevel(75, 165, u.level || 1) + 0.3 * (u.ap || 0);
      this.ahriHeal(u, heal, 'Ahri.heal');
    }
  }

  // —— 金克丝 罪恶快感 ——
  private jinxStart(u: Unit) {
    const s: JinxSt = { start: this.w.time, until: this.w.time + dv('Jinx', 'BuffDuration', 6) };
    this.jinx.set(u.id, s);
    this.setAsBuff(u, 'Jinx', asBonusFromWad(dv('Jinx', 'ASBuff', 25)), s.until);
    this.setJinxMs(u, s);
    this.emit(u, 'Jinx.excited', { on: true });
  }
  private setJinxMs(u: Unit, s: JinxSt) {
    const elapsed = Math.max(0, this.w.time - s.start);
    const ms = asBonusFromWad(dv('Jinx', 'MSBuff', 175)) * dpow(dv('Jinx', 'MSDecayRate', 0.875), elapsed);
    this.clearMs(u, 'Jinx');
    if (ms > 0 && s.until > this.w.time) this.w.addBuff(u, { kind: 'ms', amount: ms, until: s.until, data: { passive: 'Jinx' } });
  }
  // gameplay1 B10：金克丝 Q 换枪。状态 = Q 的 SpellState.on（true = 火箭）。数值读 wad（rules Jinx.json spells.Q.dataValues）：
  // 机枪：普攻叠层（MinigunAttackSpeedStacks 层，MinigunAttackSpeedDuration 秒），满层加 MinigunAttackSpeedMax% 攻速，按层均分；
  // 火箭：射程 +RocketBonusRange，伤害 ×RocketTAD，对目标周围 RocketAoERadius 内其他敌人造成同额溅射；每发扣 Q 的 DDragon cost 法力（非 wad 读数），蓝不够自动换回机枪（推测）。
  // RocketASPDPenalty（火箭攻速惩罚）未做。
  private inJinxSplash = false; private jinxRocketRaw = 0;
  private jinxQDv(u: Unit, name: string, dflt: number) {
    const r = u.spells[0]?.rank ?? 0; const a = u.def?.rules.spells.Q?.dataValues?.[name];
    return a ? (a[Math.min(r, a.length - 1)] ?? dflt) : dflt;
  }
  private jinxQOf(u: Unit) { let s = this.jinxQ.get(u.id); if (!s) { s = { stacks: 0, until: 0, rBonus: 0, rSnap: -1 }; this.jinxQ.set(u.id, s); } return s; }
  private jinxQHit(u: Unit, t: Unit) {
    const q = u.spells[0]; if (!q || q.rank <= 0) return; const s = this.jinxQOf(u);
    if (q.on) {
      if (!t.isStructure && this.jinxRocketRaw > 0) { const r = this.jinxQDv(u, 'RocketAoERadius', 250); this.inJinxSplash = true; for (const o of this.w.enemiesNear(u.team, t.x, t.z, r)) if (o !== t && !o.isStructure) this.protoDamage(u, o, this.jinxRocketRaw, 'physical', false); this.inJinxSplash = false; }
      this.jinxRocketRaw = 0;
      const cost = u.def?.dd.spells[0]?.cost?.[q.rank - 1] ?? 0; u.mp = Math.max(0, u.mp - cost);
      if (u.mp < cost) { q.on = false; this.emit(u, 'Jinx.Q.swap', { on: false }); }
      return;
    }
    const n = Math.max(1, Math.round(this.jinxQDv(u, 'MinigunAttackSpeedStacks', 3)));
    if (this.w.time > s.until) s.stacks = 0;
    s.stacks = Math.min(n, s.stacks + 1); s.until = this.w.time + this.jinxQDv(u, 'MinigunAttackSpeedDuration', 2.5);
    this.setAsBuff(u, 'JinxQ', asBonusFromWad(this.jinxQDv(u, 'MinigunAttackSpeedMax', 30)) * s.stacks / n, s.until);
    this.emit(u, 'Jinx.Q.minigun', { stacks: s.stacks });
  }
  private tickJinxQ(u: Unit) {
    const q = u.spells[0]; if (!q) return; const s = this.jinxQOf(u);
    if (q.on && s.stacks > 0) { s.stacks = 0; this.setAsBuff(u, 'JinxQ', 0, 0); } // 换火箭后机枪层数清掉（推测）
    const base = u.range === s.rSnap ? u.range - s.rBonus : u.range; // champStats 重算过射程就以新值为底
    const want = q.on && q.rank > 0 ? this.jinxQDv(u, 'RocketBonusRange', 75) : 0;
    if (want !== s.rBonus || u.range !== s.rSnap) { u.range = base + want; s.rBonus = want; s.rSnap = u.range; }
  }
  private tickJinx(u: Unit) {
    const s = this.jinx.get(u.id); if (!s) return;
    if (this.w.time >= s.until) {
      this.clearMs(u, 'Jinx');
      this.setAsBuff(u, 'Jinx', 0, 0);
      this.jinx.delete(u.id);
      this.emit(u, 'Jinx.excited', { on: false });
      return;
    }
    this.setJinxMs(u, s);
  }
  private jinxKill(killer: Unit | null, victim: Unit) {
    const ok = victim.kind === 'champion' || victim.isStructure || isEpicMonster(victim);
    if (!ok) return;
    const window = dv('Jinx', 'AssistMarkerDuration', 3);
    for (let _i6 = 0, _a6 = this.w.units; _i6 < _a6.length; _i6++) { const u = _a6[_i6];
      if (idOf(u) !== 'Jinx' || !u.alive) continue;
      if (u !== killer && !this.recentlyHit(u, victim, window)) continue;
      this.jinxStart(u);
    }
  }

  // —— 卡特琳娜 贪婪①（匕首留给第 5 批）——
  private kataKill(killer: Unit | null, victim: Unit) {
    if (victim.kind !== 'champion') return;
    const window = dv('Katarina', 'ResetWindow', 3);
    const cdr = dv('Katarina', 'ResetCDR', 15);
    for (let _i7 = 0, _a7 = this.w.units; _i7 < _a7.length; _i7++) { const u = _a7[_i7];
      if (idOf(u) !== 'Katarina' || !u.alive) continue;
      if (u !== killer && !this.recentlyHit(u, victim, window)) continue;
      for (const sp of u.spells) sp.cd = Math.max(0, sp.cd - cdr);
      this.emit(u, 'Katarina.reset', { amount: cdr });
    }
  }

  // —— 凯特琳 爆头 / 射程翻倍 ——
  private caitlynOf(u: Unit): CaitSt {
    let s = this.caitlyn.get(u.id);
    if (!s) { s = { stacks: 0 }; this.caitlyn.set(u.id, s); }
    return s;
  }
  private caitlynTrapped(cait: Unit, t: Unit) {
    const now = this.w.time;
    return t.buffs.some(b => (b.kind === 'root' || b.kind === 'slow') && b.src === cait && b.until > now);
  }
  private caitlynBonus(u: Unit, t: Unit) {
    let ratio = t.kind === 'minion' ? caitlynMinionRatio(u.level || 1) : caitlynHeadRatio(u.level || 1);
    const critChance = u.critChance || 0;
    const critMul = wadOf('Caitlyn')?.critDamageMultiplier ?? 2;
    ratio += critChance * dv('Caitlyn', 'CriticalStrikeScaling', 0.8) * (critMul - 1);
    let raw = u.ad * ratio;
    if (t.isStructure) raw = Math.min(raw, dv('Caitlyn', 'TowerCap', 2.5) * u.ad);
    return raw;
  }
  private caitlynHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    const s = this.caitlynOf(u);
    const need = dv('Caitlyn', 'AttacksPerHeadshot', 5);
    s.stacks += 1;
    if (u.inBrush >= 0) s.stacks += dv('Caitlyn', 'BrushStackBonus', 1);
    const trapped = !t.isStructure && this.caitlynTrapped(u, t);
    const ready = s.stacks >= need || trapped;
    this.emit(u, 'Caitlyn.stacks', { stacks: s.stacks, on: ready, target: t });
    if (!ready) return;
    s.stacks = 0;
    const raw = this.caitlynBonus(u, t);
    this.protoDamage(u, t, raw, 'physical', false);
    this.emit(u, 'Caitlyn.ready', { on: true, amount: raw, target: t });
  }
  // —— 卡特琳娜 匕首（复用 e9ef00e onSpellLand，不改 spells.ts）——
  private kataDropDagger(u: Unit, x: number, z: number) {
    const dur = dv('Katarina', 'DaggerDuration', 4);
    this.daggers.push({ x, z, until: this.w.time + dur, owner: u.id });
    this.emit(u, 'Katarina.dagger', { on: true });
  }
  private kataDaggerDamage(u: Unit): number {
    return calcFormula('Katarina', 'TotalDamage', u, 68);
  }
  private tickKataDaggers(u: Unit) {
    const now = this.w.time;
    const pick = extraOf('Katarina')?.pickupRange ?? 170;
    const radius = dv('Katarina', 'DaggerRadius', 340);
    const refund = calcLevel('Katarina', '{e1ba6b0f}', u.level || 1, 0.78);
    for (let i = this.daggers.length - 1; i >= 0; i--) {
      const d = this.daggers[i];
      if (d.owner !== u.id) continue;
      if (now >= d.until) {
        this.daggers.splice(i, 1);
        this.emit(u, 'Katarina.dagger', { on: false });
        continue;
      }
      if (!u.alive) continue;
      if (dhypot(d.x - u.x, d.z - u.z) > pick) continue;
      this.daggers.splice(i, 1);
      const raw = this.kataDaggerDamage(u);
      for (const t of this.w.enemiesNear(u.team, u.x, u.z, radius)) {
        if (!t.alive || t.isStructure) continue;
        this.protoDamage(u, t, raw, 'magic', false);
      }
      const e = u.spells[2];
      if (e && e.cd > 0) e.cd = Math.max(0, e.cd - refund * (e.maxCd || e.cd));
      this.emit(u, 'Katarina.pickup', { amount: raw, on: true });
    }
  }

  // —— 锤石 地狱诅咒 ——
  private threshOf(u: Unit): ThreshSt {
    let s = this.thresh.get(u.id);
    if (!s) { s = { souls: 0, appliedArmor: 0, appliedAp: 0, armorSnap: u.armor, apSnap: u.ap }; this.thresh.set(u.id, s); }
    return s;
  }
  private isLargeMinion(t: Unit) { return t.kind === 'minion' && (t.sub === 'siege' || t.sub === 'super'); }
  private isSmallCreep(t: Unit) {
    if (t.kind === 'minion') return t.sub === 'melee' || t.sub === 'ranged';
    if (t.kind === 'monster') {
      const s = `${t.sub} ${t.name}`.toLowerCase();
      return /mini|small|lesser|pup|young|swain|razorbeakmini|murkwolfmini|krugmini/.test(s);
    }
    return false;
  }
  private threshSoulCount(t: Unit): number {
    if (t.kind === 'champion') return 1;
    if (isEpicMonster(t)) return 2;
    if (this.isLargeMinion(t) || (t.kind === 'monster' && !this.isSmallCreep(t))) return 1;
    if (this.isSmallCreep(t)) return this.w.rng.next() < (extraOf('Thresh')?.smallDropChance ?? 0.333) ? 1 : 0;
    return 0;
  }
  private threshOnKill(victim: Unit) {
    if (victim.isStructure || victim.kind === 'ward') return;
    // 场上没有锤石时绝不能抽随机数，否则会搅乱默认阵容的同种子哈希
    const dropR = extraOf('Thresh')?.dropRange ?? 1900;
    const threshes = this.w.units.filter(u => idOf(u) === 'Thresh' && u.alive && u.team !== victim.team && dhypot(u.x - victim.x, u.z - victim.z) <= dropR);
    if (!threshes.length) return;
    const last = extraOf('Thresh')?.soulDuration ?? 8;
    // 大乱斗优先用 bin 的 DataValuesModeOverride.ARAM（SoulsToGainOnPickUp=2）；峡谷用默认 1。aramStacksPerSoul 仅作后备。
    const per = this.w.classic
      ? dv('Thresh', 'SoulsToGainOnPickUp', 1)
      : (wadDvMode('Thresh', 'SoulsToGainOnPickUp', 'ARAM') ?? extraOf('Thresh')?.aramStacksPerSoul ?? 2);
    const n = this.threshSoulCount(victim);
    if (n <= 0) return;
    const stacks = n * per;
    this.souls.push({ x: victim.x, z: victim.z, until: this.w.time + last, stacks });
    this.emit(threshes[0], 'Thresh.soul', { on: true, amount: stacks, target: victim });
  }
  private tickSouls() {
    const now = this.w.time;
    const pick = extraOf('Thresh')?.pickupRange ?? 200;
    this.souls = this.souls.filter(s => s.until > now);
    if (!this.souls.length) return;
    for (let _i8 = 0, _a8 = this.w.units; _i8 < _a8.length; _i8++) { const u = _a8[_i8];
      if (idOf(u) !== 'Thresh' || !u.alive) continue;
      for (let i = this.souls.length - 1; i >= 0; i--) {
        const s = this.souls[i];
        if (dhypot(s.x - u.x, s.z - u.z) > pick) continue;
        this.souls.splice(i, 1);
        const st = this.threshOf(u);
        st.souls += s.stacks;
        this.threshApplyStats(u);
        this.emit(u, 'Thresh.souls', { stacks: st.souls, amount: s.stacks, on: true });
      }
    }
  }
  private threshApplyStats(u: Unit) {
    const st = this.threshOf(u);
    const per = dv('Thresh', 'StatValuePerSoul', 1);
    const wantA = st.souls * per;
    const wantP = st.souls * per;
    if (st.appliedArmor && Math.abs(u.armor - st.armorSnap) > 0.01) st.appliedArmor = 0;
    if (st.appliedAp && Math.abs(u.ap - st.apSnap) > 0.01) st.appliedAp = 0;
    if (st.appliedArmor !== wantA) { u.armor = u.armor - st.appliedArmor + wantA; st.appliedArmor = wantA; st.armorSnap = u.armor; }
    if (st.appliedAp !== wantP) { u.ap = u.ap - st.appliedAp + wantP; st.appliedAp = wantP; st.apSnap = u.ap; }
  }
  private tickThresh(u: Unit) { this.threshApplyStats(u); }

  // —— 提莫 游击队军备（只置 u.stealthed，不改 vision.ts）——
  private teemoOf(u: Unit): TeemoSt {
    let s = this.teemo.get(u.id);
    if (!s) { s = { still: 0, stealth: false, ambushUntil: 0 }; this.teemo.set(u.id, s); }
    return s;
  }
  private teemoHurt(u: Unit) {
    const s = this.teemoOf(u);
    s.still = 0;
    if (s.stealth) this.teemoBreak(u, true);
  }
  private teemoAct(u: Unit) {
    const s = this.teemoOf(u);
    s.still = 0;
    if (s.stealth) this.teemoBreak(u, true);
  }
  private teemoBreak(u: Unit, ambush: boolean) {
    const s = this.teemo.get(u.id); if (!s) { u.stealthed = false; return; }
    const was = s.stealth;
    s.stealth = false;
    u.stealthed = false;
    s.still = 0;
    if (was) this.emit(u, 'Teemo.stealth', { on: false });
    if (ambush && was) {
      const dur = dv('Teemo', 'AttackSpeedDuration', 5);
      s.ambushUntil = this.w.time + dur;
      this.setAsBuff(u, 'Teemo', calcLevel('Teemo', 'BonusAttackSpeed', u.level || 1, 0.2), s.ambushUntil);
      this.emit(u, 'Teemo.ambush', { on: true });
    } else if (!ambush) {
      s.ambushUntil = 0;
      this.setAsBuff(u, 'Teemo', 0, 0);
    }
  }
  // gameplay1 B10：提莫 E 毒性射击——原版为被动：普攻命中附带魔法伤害并施加 4 秒毒（每秒一跳），重复命中刷新。
  // 数值全部读 wad（rules/champions/Teemo.json spells.E.dataValues：Impact*/Tick*/PoisonDuration/TickFrequency/MonsterMod）。
  private teemoEDv(u: Unit, name: string, dflt: number) {
    const r = u.spells[2]?.rank ?? 0; const a = u.def?.rules.spells.E?.dataValues?.[name];
    return a ? (a[Math.min(r, a.length - 1)] ?? dflt) : dflt;
  }
  private teemoEHit(u: Unit, t: Unit) {
    if ((u.spells[2]?.rank ?? 0) <= 0 || !t.alive) return;
    const bonusAd = Math.max(0, u.ad - (u.baseAd || 0));
    const mm = t.kind === 'monster' ? this.teemoEDv(u, 'MonsterMod', 1) : 1;
    const raw = (this.teemoEDv(u, 'ImpactBaseDamage', 0) + this.teemoEDv(u, 'ImpactAPRatio', 0) * (u.ap || 0) + this.teemoEDv(u, 'ImpactBonusADRatio', 0) * bonusAd) * mm;
    if (raw > 0) this.protoDamage(u, t, raw, 'magic', false);
    if (!t.alive) return;
    const k = `${u.id}:${t.id}`; const now = this.w.time; const freq = this.teemoEDv(u, 'TickFrequency', 1);
    const p = this.teemoPoison.get(k);
    const until = now + this.teemoEDv(u, 'PoisonDuration', 4);
    if (p) p.until = until; else this.teemoPoison.set(k, { src: u.id, until, nextTick: now + freq });
    this.emit(u, 'Teemo.poison', { target: t, amount: raw });
  }
  private tickTeemoPoison() {
    if (!this.teemoPoison.size) return; // round3 sim_alloc
    const now = this.w.time;
    for (const [k, p] of [...this.teemoPoison]) {
      const t = this.w.units.find(x => x.id === Number(k.split(':')[1]));
      const src = this.w.units.find(x => x.id === p.src);
      if (!t || !t.alive || !src || now > p.until + 1e-6) { this.teemoPoison.delete(k); continue; }
      const freq = this.teemoEDv(src, 'TickFrequency', 1);
      while (p.nextTick <= now && p.nextTick <= p.until + 1e-6) {
        const bonusAd = Math.max(0, src.ad - (src.baseAd || 0));
        const mm = t.kind === 'monster' ? this.teemoEDv(src, 'MonsterMod', 1) : 1;
        const raw = (this.teemoEDv(src, 'TickBaseDamage', 0) + this.teemoEDv(src, 'TickAPRatio', 0) * (src.ap || 0) + this.teemoEDv(src, 'TickBonusADRatio', 0) * bonusAd) * mm;
        if (raw > 0) this.protoDamage(src, t, raw, 'magic', false);
        this.emit(src, 'Teemo.poisonTick', { target: t, amount: raw });
        p.nextTick += freq;
        if (!t.alive) { this.teemoPoison.delete(k); break; }
      }
    }
  }
  private tickTeemo(u: Unit, dt: number) {
    const s = this.teemoOf(u);
    const now = this.w.time;
    if (s.ambushUntil > 0 && now >= s.ambushUntil) {
      s.ambushUntil = 0;
      this.setAsBuff(u, 'Teemo', 0, 0);
      this.emit(u, 'Teemo.ambush', { on: false });
    }
    const inBrush = u.inBrush >= 0;
    const moving = this.w.isMoving(u);
    if (moving && !inBrush) {
      s.still = 0;
      if (s.stealth) this.teemoBreak(u, true);
      return;
    }
    // 草丛里移动不重置计时，可进入并保持隐身
    if (s.stealth) return;
    if (now < (u.revealUntil || 0)) { s.still = 0; return; }
    s.still += dt;
    if (s.still >= dv('Teemo', 'StealthCooldownDuration', 1.5)) {
      s.stealth = true;
      u.stealthed = true;
      this.emit(u, 'Teemo.stealth', { on: true });
    }
  }
}
