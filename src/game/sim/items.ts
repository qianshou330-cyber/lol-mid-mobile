/**
 * 装备被动 / 主动模拟。world 只通过挂钩调用本文件；特效听只读 `item` 事件。
 * 不改 src/render/champFx.ts（归程序）。数值：config/items_wad.json（bin 转换，勿手改）
 * + config/items.json（非 wad 读数，每项有出处）。
 *
 * 第 0 批：框架和空挂钩。
 * 第 1 批：纯数值和暴击（17 件，含无尽之刃 mFlatCritDamageMod=0.30）。
 * 第 2 批：普攻特效、咒刃、电刀（19 件）。物品冷却走本文件 tick，不用 w.later。
 * 第 3 批：受伤和护盾（23 件）。afterMitigate 在减伤后、扣血前触发救主灵刃；护盾/治疗走 modifyHeal、modifyShield；燃烧和回复用 tick，不用 w.later。
 * 第 4 批：主动装备、物品栏冷却和 AI（21 件）。玩家走 World.useItem；冷却走本文件 tick，不用 w.later；AI 每 6 tick 在 aiConsiderActives 里考虑主动，不改 ai.ts。
 * 第 5 批：光环（深渊面具；冰霜之心范围效果改走同一套查询）。tick 维护光环进出；beforeDamage 给范围内敌方英雄的魔法伤害乘 DamageAmp。
 */
import wadJson from '../../../config/items_wad.json';
import extraJson from '../../../config/items.json';
import type { Unit, World } from './world';
import { pruneBuffs } from './buffs';
import { isEpicMonster, isLargeMonster } from './summoners';
import { addStats, zeroStats } from './shop';
import { Consumables, POTION_IDS, ELIXIR_IDS } from './consumables';
import { datan2, dcos, dhypot, dsin } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export type DamageType = 'physical' | 'magic' | 'true';
export type DamageOpts = { proc?: boolean; pet?: boolean; slot?: string; crit?: boolean };

export interface ItemEvent {
  t: 'item';
  u: Unit;
  id: string;
  key: string;
  on?: boolean;
  target?: Unit;
  amount?: number;
}

export interface WadItem {
  id: string;
  displayName?: string;
  price?: number;
  inStore?: boolean;
  hideFromAll?: boolean;
  clickable?: boolean;
  spellName?: string;
  requiredChampion?: string;
  categories?: string[];
  stats?: Record<string, number>;
  dataValues?: Record<string, number>;
  dataValuesAram?: Record<string, number>;
  dataValuesModeOverride?: Record<string, Record<string, number>>;
  calculations?: unknown;
}

type WadFile = { items: Record<string, WadItem> };

const WAD = wadJson as unknown as WadFile;
const EXTRA = extraJson as Record<string, unknown>;
function extraMap(key: string): Record<string, number> {
  const v = EXTRA[key];
  if (!v || typeof v !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === 'number') out[k] = n;
  return out;
}
const FALLBACKS = extraMap('activeFallbacks');
const AI_TH = extraMap('aiActives');
function fb(name: string, dflt: number): number { return FALLBACKS[name] ?? dflt; }
const B7C = extraMap('batch7'); // 第 7 批（峡谷独有 11 件）的非 wad 读数，来源见 items.json 的 _batch7_来源
function b7(name: string, dflt: number): number { return B7C[name] ?? dflt; }
const B6C = extraMap('batch6'); // 第 6 批的非 wad 读数，来源见 items.json 的 _batch6_来源
function b6(name: string, dflt: number): number { return B6C[name] ?? dflt; }
const GW_PHYS = ['3123', '3033', '6609'];
const GW_MAG = ['3916', '3165'];
const MANA_IDS = ['3004', '3119', '3070', '3003', '2526'];
const ULT_HASTE_IDS = ['2512', '3073', '3118', '3050'];
const SHIELD_IDS = ['3102', '4632', '3814'];
const BURN_IDS = ['6653', '2503', '2508'];
const RAMP_IDS = ['3147', '4633', '6653'];
const CFG_COOLDOWN = 1; // config/consumables.json potion.useCooldown
function aiTh(name: string, dflt: number): number { return AI_TH[name] ?? dflt; }

const HYDRA_IDS = ['3074', '6698', '6631', '3077']; // Unique Cleave，不含泰坦（自成一套）
interface PendingPulse { at: number; x: number; z: number; r: number; src: Unit; id: string; kind: 'redemption' | 'soul' }


const DEFAULT_HOTKEYS = ['1', '2', '3', '5', '6', '7'];

export function wadItem(id: string): WadItem | undefined { return WAD.items[id]; }

/** 大乱斗优先用 DataValuesModeOverride.ARAM，否则用默认 mDataValues。 */
export function itemDv(id: string, name: string, dflt = 0): number {
  const it = WAD.items[id];
  if (!it) return dflt;
  const aram = it.dataValuesAram?.[name];
  if (typeof aram === 'number') return aram;
  const v = it.dataValues?.[name];
  return typeof v === 'number' ? v : dflt;
}

/** gameplay1 B1：读 wad mItemCalculations 的第一段数（NumberCalculationPart.mNumber / ByCharLevel 的 1 级值+断点），没有返回 dflt。 */
export function itemCalcN(id: string, name: string, level = 1, dflt = 0): number {
  const c = (WAD.items[id] as any)?.calculations?.[name]; const p = c?.mFormulaParts?.[0]; if (!p) return dflt;
  if (typeof p.mNumber === 'number') return p.mNumber;
  if (typeof p.mLevel1Value === 'number') {
    let v = p.mLevel1Value + (p.mInitialBonusPerLevel ?? 0) * Math.max(0, level - 1);
    for (const b of p.mBreakpoints ?? []) if (level >= b.mLevel) v += (b.mBonusPerLevelAtAndAfter ?? 0) * (level - b.mLevel + 1);
    return v;
  }
  return dflt;
}
export function itemStat(id: string, name: string, dflt = 0): number {
  const v = WAD.items[id]?.stats?.[name];
  return typeof v === 'number' ? v : dflt;
}

export function itemHotkeys(): string[] {
  const k = EXTRA.hotkeys;
  return Array.isArray(k) && k.length === 6 && k.every(x => typeof x === 'string') ? k as string[] : DEFAULT_HOTKEYS;
}

/** 物品栏快捷键 → 槽位 0–5。键 4 不在表里（留给饰品）。 */
export function itemSlotFromHotkey(key: string): number | null {
  const i = itemHotkeys().indexOf(key);
  return i >= 0 ? i : null;
}

/** 韧性折算后的控制时长。无韧性时原样返回；不会把短于 0.3 秒的控制拉长。 */
export function tenacityDuration(dur: number, tenacity: number): number {
  if (!tenacity) return dur;
  return Math.min(dur, Math.max(0.3, dur * (1 - tenacity)));
}

export interface ItemCombatStats {
  abilityHaste: number;
  lethality: number;
  flatArmorPen: number;
  percentArmorPen: number;
  flatMagicPen: number;
  percentMagicPen: number;
  critDamageBonus: number;
  tenacity: number;
  slowResist: number;
  hpRegenPct: number;
  mpRegenPct: number;
  apAmp: number;
  attackRange: number;
  summonerHaste: number;
  healShieldPower: number;
}

const ZERO_COMBAT: ItemCombatStats = {
  abilityHaste: 0, lethality: 0, flatArmorPen: 0, percentArmorPen: 0,
  flatMagicPen: 0, percentMagicPen: 0, critDamageBonus: 0, tenacity: 0,
  slowResist: 0, hpRegenPct: 0, mpRegenPct: 0, apAmp: 0, attackRange: 0,
  summonerHaste: 0, healShieldPower: 0,
};

function mulPen(acc: number, p: number) { return 1 - (1 - acc) * (1 - p); }
function mulTenacity(acc: number, t: number) { return 1 - (1 - acc) * (1 - t); }

/** 按已购装备汇总第 1/2 批数值。同一件只计一次。Feats* DV 不计入（未核实，程序裁定）。 */
export function itemCombatStats(ids: string[]): ItemCombatStats {
  const seen = new Set<string>();
  const s = { ...ZERO_COMBAT };
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const it = WAD.items[id];
    if (!it) continue;
    const st = it.stats ?? {};
    if (st.mAbilityHasteMod) s.abilityHaste += st.mAbilityHasteMod;
    const leth = st.PhysicalLethality ?? itemDv(id, 'LethalityAmount', 0);
    if (leth) s.lethality += leth;
    if (st.mFlatArmorPenetrationMod) s.flatArmorPen += st.mFlatArmorPenetrationMod;
    if (st.mPercentArmorPenetrationMod) s.percentArmorPen = mulPen(s.percentArmorPen, st.mPercentArmorPenetrationMod);
    if (st.mFlatMagicPenetrationMod) s.flatMagicPen += st.mFlatMagicPenetrationMod;
    if (st.mPercentMagicPenetrationMod) s.percentMagicPen = mulPen(s.percentMagicPen, st.mPercentMagicPenetrationMod);
    if (st.mFlatCritDamageMod) s.critDamageBonus += st.mFlatCritDamageMod;
    if (st.mPercentTenacityItemMod) s.tenacity = mulTenacity(s.tenacity, st.mPercentTenacityItemMod);
    if (st.mPercentSlowResistMod) s.slowResist = mulTenacity(s.slowResist, st.mPercentSlowResistMod);
    if (st.mPercentBaseHPRegenMod) s.hpRegenPct += st.mPercentBaseHPRegenMod;
    if (st.percentBaseMPRegenMod) s.mpRegenPct += st.percentBaseMPRegenMod;
    if (st.mFlatAttackRangeMod) s.attackRange += st.mFlatAttackRangeMod;
    if (st.mPercentHealingAmountMod) s.healShieldPower += st.mPercentHealingAmountMod;
    const amp = itemDv(id, 'APAmp', 0);
    if (amp) s.apAmp = Math.max(s.apAmp, amp); // Unique Magical Opus，Wiki 限购 1 件，取最大
    const sh = itemDv(id, 'SummonerHaste', 0);
    if (sh) s.summonerHaste += sh; // 不含 FeatsHaste
  }
  return s;
}

/** round3 sim_alloc：itemCombatStats(ids).tenacity 的无分配版（每 tick 每英雄只用到韧性）：去重规则、累乘顺序都与 itemCombatStats 相同，结果逐位相同 */
export function itemTenacity(ids: string[]): number {
  let t = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!id) continue;
    let dup = false; for (let j = 0; j < i; j++) if (ids[j] === id) { dup = true; break; }
    if (dup) continue;
    const it = WAD.items[id];
    if (!it) continue;
    const st = it.stats ?? {};
    if (st.mPercentTenacityItemMod) t = mulTenacity(t, st.mPercentTenacityItemMod);
  }
  return t;
}

export function abilityHasteCd(baseCd: number, ah: number): number {
  if (!ah) return baseCd;
  return baseCd * 100 / (100 + ah);
}

/** 穿透后的有效抗性。抗性 ≤ 0 时百分比和平坦穿透都无效。不能把抗性减到 0 以下。 */
export function penetrateResist(resist: number, percentPen: number, flatPen: number): number {
  if (resist <= 0) return resist;
  let r = resist;
  if (percentPen) r *= (1 - percentPen);
  if (r <= 0) return r;
  return Math.max(0, r - flatPen);
}

const SPELLBLADE_IDS = ['3078', '3100', '3508', '6662', '2510'];
const RAGE_IDS = ['3044', '3078', '3071'];

type HitCtx = { bolt?: boolean; lightning?: boolean; phantom?: boolean };

interface StackT { n: number; until: number }
interface Zone { x: number; z: number; r: number; until: number; slow: number; src: Unit; hit: Set<number> }

interface St {
  b1: Record<string, number>; // gameplay1 B1：剩余 21 件装备的状态（键见各处注释）
  b1dd: { src: Unit | null; per: number; left: number; next: number }[]; // gameplay1 B1 死亡之舞：每段存下的伤害分 3 跳流血
  sbArmedUntil: number;
  sbCdUntil: number;
  sbId: string;
  rageUntil: number;
  rageMs: number;
  manaCharge: number;
  manaAmmo: number;
  manaRechargeAt: number | null;
  muramana: boolean;
  spellLock: Record<string, number>;
  guinsooN: number;
  guinsooUntil: number;
  guinsooHits: number;
  krakenHits: number;
  botrk: Map<number, StackT>;
  terminusLight: number;
  terminusDark: number;
  terminusNextLight: boolean;
  terminusUntil: number;
  energy: number;
  moveRemain: number;
  lastX: number | null;
  lastZ: number | null;
  sundered: Map<number, number>;
  pendingSundered: boolean;
  justDawn: boolean;
  bc: Map<number, StackT>;
  ardentUntil: number;
  zones: Zone[];
  gwUntil: number;
  gwAmt: number;
  lifelineUntil: number;
  immolateUntil: number;
  immolateNext: number;
  immolateId: string;
  despairNext: number;
  champCombatUntil: number;
  lastDmgAny: number;
  lastDmgChamp: number;
  warmogsNext: number;
  fonStacks: number;
  fonStackAt: number;
  fonUntil: number;
  jakStacks: number;
  jakAt: number;
  dmStacks: number;
  sterakInit: number;
  kaenicUntil: number;
  kaenicHp: number;
  kaenicHealLeft: number;
  kaenicPerSec: number;
  bansheeUp: boolean;
  bansheeCdUntil: number;
  bansheeBlockUntil: number;
  fimbul: boolean;
  fimbulCdUntil: number;
  mawVampUntil: number;
  // 第 4 批
  stasisUntil: number;
  stasisId: string;
  stasisSetInvuln: boolean;
  implementerUntil: number;
  titanicArmed: boolean;
  vowTarget: number;
  youmuuUntil: number;
  soulUntil: number;
  soulId: string;
  soulX: number;
  soulZ: number;
  strideUntil: number;
  strideMs: number;
  strideDecayAt: number;
  locketInit: Map<number, number>;
  abyssalInside: Set<number>;
  // 第 6 批
  rampStart: number; rampLast: number;
  omniStacks: number; omniUntil: number;
  burns: Map<number, { until: number; next: number; id: string }>;
  mrShredN: number; mrShredUntil: number; mrShredLast: number;
  spellAmpN: number; spellAmpUntil: number;
  critStacks: number;
  mpLeft: number; mpPerSec: number; lvSeen: number;
  ownedSince: number; rodStacks: number;
  streamUntil: number;
  rangeUntil: number;
  burnChamps: number;
  // 第 7 批
  gaCdUntil: number; gaRevive: boolean;
  glory: number;
  adaptive: number;
  hasteUntil: number;
  hubStacks: number; hubUntil: number;
  sabotage: boolean; sabTarget: Unit | null; sabLeft: number; sabPer: number; sabNext: number; sabEnd: number;
}


function emptySt(): St {
  return {
    b1: {}, b1dd: [], sbArmedUntil: 0, sbCdUntil: 0, sbId: '', rageUntil: 0, rageMs: 0,
    manaCharge: 0, manaAmmo: 4, manaRechargeAt: null, muramana: false, spellLock: {},
    guinsooN: 0, guinsooUntil: 0, guinsooHits: 0, krakenHits: 0,
    botrk: new Map(), terminusLight: 0, terminusDark: 0, terminusNextLight: true, terminusUntil: 0,
    energy: 0, moveRemain: 0, lastX: null, lastZ: null, sundered: new Map(), pendingSundered: false, justDawn: false,
    bc: new Map(), ardentUntil: 0, zones: [],
    gwUntil: 0, gwAmt: 0, lifelineUntil: 0,
    immolateUntil: 0, immolateNext: 0, immolateId: '',
    despairNext: 0, champCombatUntil: 0, lastDmgAny: -999, lastDmgChamp: -999, warmogsNext: 0,
    fonStacks: 0, fonStackAt: 0, fonUntil: 0, jakStacks: 0, jakAt: 0, dmStacks: 0,
    sterakInit: 0, kaenicUntil: 0, kaenicHp: 0, kaenicHealLeft: 0, kaenicPerSec: 0,
    bansheeUp: false, bansheeCdUntil: 0, bansheeBlockUntil: 0,
    fimbul: false, fimbulCdUntil: 0, mawVampUntil: 0,
    stasisUntil: 0, stasisId: '', stasisSetInvuln: false, implementerUntil: 0, titanicArmed: false,
    vowTarget: 0, youmuuUntil: 0, soulUntil: 0, soulId: '', soulX: 0, soulZ: 0,
    strideUntil: 0, strideMs: 0, strideDecayAt: 0, locketInit: new Map(), abyssalInside: new Set(),
    rampStart: 0, rampLast: -999, omniStacks: 0, omniUntil: 0, burns: new Map(),
    mrShredN: 0, mrShredUntil: 0, mrShredLast: -999, spellAmpN: 0, spellAmpUntil: 0, critStacks: 0,
    mpLeft: 0, mpPerSec: 0, lvSeen: 0, ownedSince: 0, rodStacks: 0,
    streamUntil: 0, rangeUntil: 0, burnChamps: 0,
    gaCdUntil: 0, gaRevive: false, glory: 0, adaptive: 0, hasteUntil: 0, hubStacks: 0, hubUntil: 0,
    sabotage: false, sabTarget: null, sabLeft: 0, sabPer: 0, sabNext: 0, sabEnd: 0,
  };
}

function isRanged(u: Unit) { return !!u.def?.ranged; }
/** 护盾是否吃这次伤害（魔法 / 物理专属护盾）。 */
function shieldApplies(b: { data?: any }, type: DamageType): boolean {
  if (b.data?.magicOnly && type !== 'magic') return false;
  if (b.data?.physOnly && type !== 'physical') return false;
  return true;
}
function baseHpOf(u: Unit): number {
  if (!u.def) return 0;
  const st = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
  return st.hp + st.hpperlevel * f;
}
/** 峡谷独有件的 DV：峡谷（classic）读 wad 默认值，大乱斗读 ARAM 覆盖。 */
function dvMap(classic: boolean, id: string, name: string, dflt = 0): number {
  if (!classic) return itemDv(id, name, dflt);
  const v = WAD.items[id]?.dataValues?.[name];
  return typeof v === 'number' ? v : dflt;
}
function has(u: Unit, id: string) { return u.items.includes(id); }
const B1_CC = new Set(['slow', 'stun', 'root', 'knockup', 'charm', 'fear', 'taunt', 'suppress', 'sleep', 'polymorph']); // gameplay1 B1 风笛：算「减速或定身」的 buff 种类
function hasEnergize(u: Unit) { return has(u, '3087') || has(u, '3094') || has(u, '3095') || has(u, '6699'); } // gameplay1 B1 充能装备
function champBonusHp(u: Unit): number {
  if (!u.def) return 0;
  const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
  return Math.max(0, u.maxHp - (s.hp + s.hpperlevel * f));
}
/** wad 计算式 mStat：0 AP，2 AD，8 暴击率，12 生命。mStatFormula 1=基础 2=额外，其余总量。缺省 mStat 当 AP。 */
function unitStat(u: Unit, mStat = 0, formula = 0): number {
  let total = 0, base = 0;
  if (mStat === 0) { total = u.ap; base = 0; }
  else if (mStat === 1) { // 护甲
    if (!u.def) return 0;
    const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
    base = s.armor + s.armorperlevel * f;
    total = u.armor + (u.bonusArmor || 0) + (u.itemBonusArmor || 0);
  }
  else if (mStat === 2) { total = u.ad; base = u.baseAd; }
  else if (mStat === 6) { // 魔抗
    if (!u.def) return 0;
    const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
    base = s.spellblock + s.spellblockperlevel * f;
    total = u.mr + (u.bonusMr || 0) + (u.itemBonusMr || 0);
  }
  else if (mStat === 8) { total = u.critChance || 0; base = 0; }
  else if (mStat === 12) {
    if (!u.def) return 0;
    const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
    base = s.hp + s.hpperlevel * f; total = u.maxHp;
  }
  const bonus = total - base;
  if (formula === 1) return base;
  if (formula === 2) return bonus;
  return total;
}

function bpValue(level: number, level1: number, bps: { level: number; add?: number; per?: number }[]): number {
  let v = level1;
  for (const b of bps) {
    if (level < b.level) continue;
    if (b.add) v += b.add;
    if (b.per) v += b.per * (level - b.level + 1);
  }
  return v;
}

/** wad ByCharLevelInterpolation：1 级 start，18 级 end，中间按 (level-1)/17 线性。 */
function lerpLevel(level: number, start: number, end: number): number {
  const L = Math.max(1, Math.min(18, level));
  return start + (end - start) * (L - 1) / 17;
}

function baseMpOf(u: Unit): number {
  if (!u.def) return 0;
  const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
  return s.mp + s.mpperlevel * f;
}

function bounceCount(level: number): number {
  // wad BounceCount：1 级 4，6/10/14/20 级各 +1 → 4/5/6/7/8
  return bpValue(level, 4, [
    { level: 6, add: 1 }, { level: 10, add: 1 }, { level: 14, add: 1 }, { level: 20, add: 1 },
  ]);
}

function krakenBase(u: Unit): number {
  // wad DamageAmount：1 级 150，9 级起每级 +5。远程乘 RangedDamageMultiplier（大乱斗 1.0）
  const v = bpValue(u.level, 150, [{ level: 9, per: 5 }]);
  return v * (isRanged(u) ? itemDv('6672', 'RangedDamageMultiplier', 1) : 1);
}

function terminusResist(level: number): number {
  return bpValue(level, 6, [{ level: 11, add: 1 }, { level: 14, add: 1 }]);
}

export class Items {
  /** 单位 id → 物品 id → 剩余冷却（秒）。冷却跟物品走，不跟槽位。 */
  private cd = new Map<number, Map<string, number>>();
  private cdMax = new Map<number, Map<string, number>>();
  private st = new Map<number, St>();
  private pulses: PendingPulse[] = [];
  private redemptionDim = new Map<string, number>();
  private locketDim = new Map<string, number>();
  /** 防止装备伤害在 afterDamage 里再次触发冲击等效果。黑切仍在 afterDamage 里处理（物理伤害叠层）。 */
  private applying = 0;

  /** 第 5 批：饮品 / 合剂（只给玩家；状态表空时不做任何事） */
  readonly cons: Consumables;
  constructor(readonly w: World) {
    this.cons = new Consumables(w, {
      consume: (u, id) => this.consumeItem(u, id),
      emitUsed: (u, id) => this.emit({ u, id, key: 'consumed', on: false }),
      modifyHeal: (u, a, kind) => this.modifyHeal(u, a, u, kind),
    });
  }

  /** gap 召唤师技能 B3：点燃的重伤（与装备重伤共用 gwUntil / gwAmt，取较大值；只在施放点燃时调用） */
  applyGrievous(t: Unit, amount: number, until: number) { const ts = this.of(t); const now = this.w.time; ts.gwAmt = Math.max(ts.gwUntil > now ? ts.gwAmt : 0, amount); ts.gwUntil = Math.max(ts.gwUntil, until); }
  private of(u: Unit): St {
    let s = this.st.get(u.id);
    if (!s) { s = emptySt(); this.st.set(u.id, s); }
    return s;
  }

  emit(e: Omit<ItemEvent, 't'>) { this.w.events.push({ t: 'item', ...e }); }

  bonusMp(u: Unit): number { return this.of(u).manaCharge + (has(u, '6657') ? this.of(u).rodStacks * itemDv('6657', 'ManaPerStack', 30) : 0); }
  /** 第 6 批：额外法术强度（敬畏 / 时光之杖层数 / 流水法杖），champStats 里在乘区之前加。 */
  bonusAp(u: Unit): number {
    const s = this.of(u);
    let ap = this.cons.bonusAp(u);
    if (has(u, '3003')) ap += itemDv('3003', 'APFromMana', 0.01) * Math.max(0, u.maxMp - baseMpOf(u));
    if (has(u, '6657')) ap += s.rodStacks * itemDv('6657', 'APPerStack', 3);
    if (has(u, '6616') && s.streamUntil > this.w.time) ap += itemDv('6616', 'APMod', 40);
    if (has(u, '3041')) ap += s.glory * itemDv('3041', 'APPerGlory', 5); // 荣耀：每层 5 AP（wad DV）
    if (has(u, '6621')) ap += itemDv('6621', 'APPerManaRegen', 15) * itemCombatStats(u.items).mpRegenPct; // gameplay1 B1 黎明核心：每「额外 100% 基础法力回复」+15 AP（wad DV）；额外 = 装备 percentBaseMPRegenMod 合计、按比例连续算（Wiki First Light；连续而非取整为推测，未核实）
    if (s.adaptive > 0 && !this.adaptiveIsAd(u)) ap += s.adaptive; // 迅速进军：适应之力折 AP（1 点 = 1 AP，Wiki Adaptive_force，非 wad 读数）
    return ap;
  }
  /** 黯炎火炬 2503 Blackfire：每个被邪焰灼烧的英雄/史诗野怪 +4% 法术强度。
   *  系数 0.04：wad DV APPerStack（wad 读数）。乘区：Wiki「Blackfire's multiplier stacks additively with other sources of % ability power such as Infernal Might and Rabadon's Deathcap's Magical Opus」
   *  → 与死亡之帽的 apAmp 相加后乘总法强（非 wad 读数，出处 wiki.leagueoflegends.com/en-us/Blackfire_Torch）。野怪判定：wad 单位标签 monster_large / monster_epic（summoners.ts 的 isLargeMonster）。 */
  apAmpBonus(u: Unit): number {
    return has(u, '2503') ? itemDv('2503', 'APPerStack', 0.04) * this.of(u).burnChamps : 0;
  }
  /** 朔极之矛 3161 Dragonforce：基础技能急速（只对非终极技能）。25：wad DV AHBase；「basic ability haste 不作用于终极技能」：Wiki Spear_of_Shojin（非 wad 读数）。 */
  basicHaste(u: Unit): number { return has(u, '3161') ? itemDv('3161', 'AHBase', 25) : 0; }
  /** gameplay1 B1 黎明核心：治疗和护盾强度 +2% / 每额外 100% 基础法力回复（wad HSPowerPerManaRegen）。 */
  bonusHsp(u: Unit): number { return has(u, '6621') ? itemDv('6621', 'HSPowerPerManaRegen', 0.02) * itemCombatStats(u.items).mpRegenPct : 0; }
  /** gameplay1 B1 帝国指令 Control：带定身效果的技能 +20 技能急速（wad ImmobilizingAbilityAH）。spellInfo 只对带 stun/root/knockup 的技能加。 */
  immobileHaste(u: Unit): number { return has(u, '4005') ? itemDv('4005', 'ImmobilizingAbilityAH', 20) : 0; }
  bonusAh(u: Unit): number {
    return (has(u, '6616') && this.of(u).streamUntil > this.w.time) ? itemDv('6616', 'AHMod', 15) : 0;
  }
  /** 终极技能额外急速（只在 spellInfo 里换算）。 */
  ultHaste(u: Unit): number {
    let h = 0;
    for (const id of ULT_HASTE_IDS) if (has(u, id)) h += itemDv(id, 'UltimateHaste', 0);
    return h;
  }
  bonusCrit(u: Unit): number {
    let c = 0;
    if (has(u, '3039')) c += Math.min(itemDv('3039', 'BonusCritCap', 0.3), itemDv('3039', 'BonusCritPerHundred', 0.01) * champBonusHp(u) / 100);
    if (has(u, '3032')) c += this.of(u).critStacks / 100;
    return c;
  }
  magicReduction(t: Unit): number {
    const s = this.of(t);
    return s.mrShredUntil > this.w.time ? Math.min(0.99, s.mrShredN * itemDv('8010', 'ShredPerStack', 0.075)) : 0;
  }
  bonusHp(u: Unit): number {
    let hp = this.cons.bonusHp(u);
    if (has(u, '3083')) hp += itemStat('3083', 'mFlatHPPoolMod', 1000) * itemDv('3083', 'HPAmp', 0.12);
    if (has(u, '3119')) {
      // wad AbilityResourceByCoefficient mStatFormula 2：额外法力（含法力流层）的 15%
      const bonusMp = Math.max(0, u.maxMp + this.bonusMp(u) - baseMpOf(u));
      hp += bonusMp * 0.15000000596046448;
    }
    const s = this.of(u);
    if (s.kaenicUntil > this.w.time) hp += s.kaenicHp;
    if (has(u, '3084')) hp += s.b1.hsHp ?? 0; // gameplay1 B1 心之钢：永久额外生命（卖掉不保留：Wiki 写的是 permanent，但这里随装备走，推测）
    if (has(u, '6657')) hp += s.rodStacks * itemDv('6657', 'HealthPerStack', 10);
    return hp;
  }
  aweAd(u: Unit): number {
    if (!has(u, '3004') && !has(u, '3042')) return 0;
    return u.maxMp * 0.019999999552965164; // wad BonusADFromMana
  }
  bonusAd(u: Unit): number {
    let ad = this.aweAd(u) + this.cons.bonusAd(u);
    ad += this.hubrisAd(u);
    const sad = this.of(u).adaptive; if (sad > 0 && this.adaptiveIsAd(u)) ad += sad * b7('adaptiveAdRatio', 0.6); // 1 点适应之力 = 0.6 AD（Wiki Adaptive_force，非 wad 读数）
    if (has(u, '3053')) ad += itemDv('3053', 'ADtoAD', 0.5) * u.baseAd;
    if (has(u, '2501')) {
      const fromHp = itemDv('2501', 'HPToADPercentage', 0.025) * champBonusHp(u);
      ad += fromHp;
      const missing = u.maxHp > 0 ? Math.max(0, 1 - u.hp / u.maxHp) : 0;
      const th = itemDv('2501', 'MissingHealthThreshold', 0.7);
      const ratio = th > 0 ? Math.min(1, missing / th) : 0; // 已损失生命到阈值线性插到 10%，公式 wad 未写明，标未核实
      ad += (u.baseAd + (u.itemStats?.ad || 0) + ad) * itemDv('2501', 'MissingHealthAD', 0.1) * ratio;
    }
    return ad;
  }
  /** 狂妄 6697 Eminence 的额外 AD：基础 + 每层。峡谷读 wad 默认，大乱斗读 ARAM 覆盖；远程按 wad 的远程乘数。 */
  hubrisAd(u: Unit): number {
    if (!has(u, '6697')) return 0;
    const s = this.of(u);
    if (s.hubUntil <= this.w.time || s.hubStacks <= 0) return 0;
    const c = this.w.classic, r = isRanged(u);
    const base = dvMap(c, '6697', 'BaseADBonusMelee', 15) * (r ? dvMap(c, '6697', 'BaseADRangedMult', 0.667) : 1);
    const per = dvMap(c, '6697', 'ADPerStatueMelee', 3) * (r ? dvMap(c, '6697', 'ADPerStatueRangedMult', 0.667) : 1);
    return base + per * s.hubStacks;
  }
  /** 适应之力给 AD 还是 AP：装备 AD 高于装备 AP 给 AD；相等看英雄适应类型（DD info：魔法 > 攻击 取 AP；Wiki 的适应类型表没有 wad 读数，按 DD info 近似，未核实）。 */
  private adaptiveIsAd(u: Unit): boolean {
    const ad = u.itemStats?.ad || 0, ap = (u.itemStats?.ap || 0) + (has(u, '3041') ? this.of(u).glory * itemDv('3041', 'APPerGlory', 5) : 0);
    if (ad !== ap) return ad > ap;
    const info = (u.def?.dd as any)?.info;
    return !(info && info.magic > info.attack);
  }
  /** 电刀当前盈能层数（自检 / 录屏用）。 */
  energy(u: Unit): number { return this.of(u).energy; }
  setEnergy(u: Unit, n: number) { this.of(u).energy = Math.max(0, Math.min(100, n)); }
  /** 清空该单位的装备战斗状态（卖光装备 / 自检换件时用，避免层数和充能残留）。 */
  reset(u: Unit) {
    this.st.set(u.id, emptySt());
    this.cd.delete(u.id); this.cdMax.delete(u.id); this.cons.reset(u);
    u.itemFlatMs = 0; u.itemBonusArmor = 0; u.itemBonusMr = 0;
  }
  manaChargeOf(u: Unit): number { return this.of(u).manaCharge; }
  isMuramana(u: Unit): boolean { return this.of(u).muramana; }

  armorReduction(t: Unit): number {
    let best = 0;
    for (const st of this.st.values()) {
      const s = st.bc.get(t.id);
      if (s && s.until > this.w.time) best = Math.max(best, s.n * itemDv('3071', 'ShredPerStack', 0.06));
    }
    return best;
  }
  extraPercentPen(src: Unit, type: string): number {
    const s = this.st.get(src.id);
    if (!s || s.terminusUntil <= this.w.time || s.terminusDark <= 0) return 0;
    void type;
    const p = Math.min(itemDv('3302', 'PenMax', 0.3), s.terminusDark * itemDv('3302', 'PenPerHit', 0.1));
    return p; // 黑暗特效同时提供护甲和法术穿透
  }

  modifyHeal(u: Unit, amount: number, src: Unit | null, kind?: string): number {
    const healer = src && src.kind === 'champion' ? src : u;
    const regen = kind === 'regen' || kind === 'fountain';
    // 自然回复 / 泉水：重伤和振奋生效（Wiki）；治疗护盾强度和实现器不生效（Wiki：Heal and shield power 不影响生命回复）
    let a = regen ? amount : amount * (1 + (healer.healShieldPower || 0));
    if (has(u, '3065')) a *= 1 + itemDv('3065', 'HealingIncrease', 0.25); // 振奋：承受治疗 / 生命回复
    if (!regen && healer && this.of(healer).implementerUntil > this.w.time) a *= 1 + this.implementerAmp(healer);
    if (has(u, '3168') && u.maxHp > 0 && u.hp / u.maxHp < 0.5) a *= 1 + itemDv('3168', 'HealingMod', 0.12); // 不朽之路 Now and Forever：低于 50% 生命，承受治疗 / 回复 +12%（wad DV HealingMod）
    const s = this.of(u);
    if (s.gwUntil > this.w.time && s.gwAmt) a *= (1 - s.gwAmt); // 重伤折治疗和生命回复，不折护盾
    return a;
  }

  modifyShield(u: Unit, src: Unit | null, amount: number): number {
    const shielder = src && src.kind === 'champion' ? src : u;
    let a = amount * (1 + (shielder.healShieldPower || 0));
    if (has(u, '3065')) a *= 1 + itemDv('3065', 'ShieldIncrease', 0.25);
    if (has(u, '3168') && u.maxHp > 0 && u.hp / u.maxHp < 0.5) a *= 1 + itemDv('3168', 'HealingMod', 0.12); // 同上：承受护盾 +12%
    if (shielder && this.of(shielder).implementerUntil > this.w.time) a *= 1 + this.implementerAmp(shielder);
    const vs = this.st.get(u.id); if (vs && (vs.b1.fangUntil ?? 0) > this.w.time) a *= 1 - (vs.b1.fangPct ?? 0); // gameplay1 B1 毒蛇之牙：中毒期间获得的护盾打折
    return a;
  }

  onShield(u: Unit, src: Unit | null, _amount: number, until?: number) {
    if (src && src.kind === 'champion' && src !== u && u.kind === 'champion' && u.team === src.team) { // gameplay1 B1 月石 / 海力亚（月石连锁出来的护盾 src = null，不会再连）
      if (has(src, '6617')) this.moonChain(src, u, _amount, 'shield', until ?? this.w.time + 2);
      if (has(src, '6620')) this.heliaConsume(src, u);
    }
    if (src && src.kind === 'champion') this.tryArdent(src, u);
    if (src && src.kind === 'champion') this.tryStream(src, u);
    if (src && src.kind === 'champion' && src !== u && src.team === u.team) this.noxianHaste(src);
  }

  /** 流水法杖：为友军提供治疗 / 护盾时，双方获得 6 秒 AP / 急速。 */
  private tryStream(src: Unit, t: Unit) {
    if (!has(src, '6616') || t.kind !== 'champion' || t.team !== src.team || t === src) return;
    const until = this.w.time + itemDv('6616', 'BuffDuration', 6);
    for (const x of [src, t]) { this.of(x).streamUntil = until; this.w.champStats(x, true); }
    this.emit({ u: src, id: '6616', key: 'stream', target: t, amount: itemDv('6616', 'APMod', 40), on: true });
  }

  beforeDamage(src: Unit | null, t: Unit, raw: number, type: DamageType, isAttack: boolean, opts?: DamageOpts): number {
    let out = raw;
    if (src && src.kind === 'champion' && t.kind === 'champion' && t.team !== src.team && raw > 0 && has(src, '6695')) this.fang(src, t); // gameplay1 B1 毒蛇之牙：在护盾吸收之前上毒（伤害全被护盾吃掉也算造成伤害，推测）
    if (src && src.kind === 'champion' && t.kind === 'champion' && t.team !== src.team && raw > 0 && has(src, '6620')) { // gameplay1 B1 海力亚 Soul Siphon：对英雄造成的减免前伤害 30% 记魂能，上限 80 + 10/级
      const s6 = this.of(src); s6.b1.helia = Math.min(itemCalcN('6620', 'MaxCharges', src.level, 80), (s6.b1.helia ?? 0) + raw * itemDv('6620', 'DamageStorageRate', 0.3));
    }
    if (src && src.kind === 'champion' && !isAttack && !opts?.proc && this.of(src).implementerUntil > this.w.time) {
      out *= (1 + this.implementerAmp(src));
    }
    // 深渊面具：范围内敌方英雄承受额外魔法伤害。多个光环不叠层。
    if (type === 'magic' && t.kind === 'champion' && t.alive) {
      const holder = this.inEnemyItemAura(t, '8020', 'Radius', 700);
      if (holder) {
        const amp = itemDv('8020', 'DamageAmp', 0.12);
        const before = out;
        out *= (1 + amp);
        this.emit({ u: holder, id: '8020', key: 'amp', on: true, target: t, amount: out - before });
      }
    }
    if (src && src.kind === 'champion' && src.team !== t.team && !t.isStructure && t.kind !== 'ward') out = this.b6Amp(src, t, out, type, isAttack, opts);
    if (t.kind === 'champion' && (this.st.get(t.id)?.b1.vulnUntil ?? 0) > this.w.time) out *= 1 + itemDv('4005', 'DamageAmp', 0.07); // gameplay1 B1 帝国指令易损：承受所有来源伤害 +7%（wad DamageAmp；「所有来源」出自 Wiki Imperial_Mandate，非 wad 读数）
    return out;
  }

  /** 第 6 批的增伤合计（加算后一次乘）。 */
  private b6Amp(src: Unit, t: Unit, out: number, type: DamageType, isAttack: boolean, opts?: DamageOpts): number {
    const now = this.w.time;
    const ss = this.of(src);
    let m = 0;
    if (has(src, '3036') && t.kind === 'champion') m += itemDv('3036', 'MaxBonusDamagePercent', 0.15) * Math.min(1, champBonusHp(t) / itemDv('3036', 'MaxBonusHealth', 1500));
    if (has(src, '2523') && isAttack && !opts?.proc) {
      const d = dhypot(t.x - src.x, t.z - src.z); // 距离按中心到中心，Wiki 写法待核实
      m += itemDv('2523', 'MaxDamageAmp', 0.1) * Math.min(1, d / itemDv('2523', 'MaxRange', 500));
    }
    if (t.kind === 'champion') {
      let ramp = 0;
      for (const id of RAMP_IDS) {
        if (!has(src, id)) continue;
        ramp = Math.max(ramp, this.rampAmp(src, ss, id, now));
      }
      m += ramp;
    }
    if (has(src, '3168') && src.maxHp > 0 && src.hp / src.maxHp > 0.5) m += itemDv('3168', 'DamageMod', 0.04); // 不朽之路 Now and Forever：高于 50% 生命，造成伤害 +4%
    if (has(src, '4645') && type !== 'physical' && t.maxHp > 0 && t.hp / t.maxHp < itemDv('4645', 'HealthThreshold', 0.4)) m += itemDv('4645', 'SpellItemDamageAmp', 0.2);
    if (has(src, '3161') && !isAttack && !opts?.proc && ss.spellAmpUntil > now) m += ss.spellAmpN * itemDv('3161', 'SpellDamageIncrease', 0.03);
    if (m <= 0) return out;
    return out * (1 + m);
  }

  private rampWindow(id: string): number {
    return id === '6653' ? itemDv(id, 'BuffCounterDuration', 3) : itemDv(id, 'SecondsInCombat', 3);
  }
  private rampPerSec(id: string): number {
    return itemDv(id, id === '3147' ? 'DamageIncreasePerSecond' : id === '4633' ? 'EternityDamageIncreasePerSecond' : 'DamageIncreasePerSecond', 0.02);
  }
  private rampMax(id: string): number {
    return itemDv(id, id === '4633' ? 'EternityDamageIncreaseMax' : 'DamageIncreaseMax', 0.06);
  }
  private rampAmp(_u: Unit, s: St, id: string, now: number): number {
    if (now - s.rampLast > this.rampWindow(id)) return 0;
    return Math.min(this.rampMax(id), Math.floor(now - s.rampStart) * this.rampPerSec(id));
  }
  private touchRamp(u: Unit) {
    const s = this.of(u); const now = this.w.time;
    let win = 0;
    for (const id of RAMP_IDS) if (has(u, id)) win = Math.max(win, this.rampWindow(id));
    if (!win) return;
    if (now - s.rampLast > win) s.rampStart = now;
    s.rampLast = now;
  }

  /** 减免之后、护盾吸收 / 扣血之前。坚如磐石和钢铁印章的减伤、救主灵刃护盾都在这里判定。 */
  afterMitigate(src: Unit | null, t: Unit, dmg: number, type: DamageType, isAttack: boolean, opts?: DamageOpts): number {
    if (dmg <= 0) return dmg;
    if (src && src.kind === 'champion' && src.team !== t.team && !isAttack && !opts?.proc) {
      if (this.trySpellShield(t, { kind: 'stun', src })) return 0;
    }
    if ((type === 'physical' || type === 'magic') && t.kind === 'champion' && has(t, '6333')) { // gameplay1 B1 死亡之舞 Ignore Pain
      const k = isRanged(t) ? 0.1 : itemCalcN('6333', 'MeleeItemCalcValue', 1, 0.3); // 近战 30% wad MeleeItemCalcValue；远程 10% 出自 Wiki（wad 远程分支是未解析 hash {06387172}）
      const st = dmg * k; dmg -= st; const now = this.w.time;
      this.of(t).b1dd.push({ src, per: st / 3, left: 3, next: now + itemDv('6333', 'BleedDurationWorst', 3) / 3 }); // Wiki：每秒扣存量的三分之一，3 秒扣完
    }
    if (isAttack && !opts?.proc) {
      if (has(t, '3082')) {
        const block = itemDv('3082', 'BlockBase', 15) + itemDv('3082', 'MaxHPRatio', 0.005) * t.maxHp;
        const cap = itemDv('3082', 'WardenDamageMax', 0.2) * dmg;
        const cut = Math.min(block, cap);
        if (cut > 0) { dmg = Math.max(0, dmg - cut); this.emit({ u: t, id: '3082', key: 'rock_solid', amount: cut, on: true, target: src ?? undefined }); }
      }
      if (has(t, '3047') && dmg > 0) {
        const cut = dmg * b6('platedDR', 0.1); // 镀板：非 wad，见 items.json batch6
        dmg -= cut;
        this.emit({ u: t, id: '3047', key: 'plated', amount: cut, on: true, target: src ?? undefined });
      }
      if (has(t, '3174') && !(src && src.kind === 'turret')) {
        const cut = dmg * itemDv('3174', 'DamageReduction', 0.1); // 装甲战靴 Plating：普攻伤害 -10%，防御塔攻击除外（wad DV；除外条款来自 Wiki Armored_Advance，非 wad 读数）
        dmg -= cut;
        this.emit({ u: t, id: '3174', key: 'plated', amount: cut, on: true, target: src ?? undefined });
      }
      if (has(t, '2019')) {
        const cut = itemDv('2019', 'FlatDR', 3);
        if (cut > 0) { dmg = Math.max(0, dmg - cut); this.emit({ u: t, id: '2019', key: 'flat_dr', amount: cut, on: true, target: src ?? undefined }); }
      }
    }
    if (opts?.crit && has(t, '3143')) {
      const red = itemDv('3143', 'PercentCritDamageReduction', 0.3);
      const cut = dmg * red;
      dmg = Math.max(0, dmg - cut);
      this.emit({ u: t, id: '3143', key: 'crit_reduce', amount: cut, on: true, target: src ?? undefined });
    }
    if (!opts?.proc) dmg = this.vowRedirect(src, t, dmg);
    if (type === 'magic' && dmg > 0 && t.kind === 'champion' && has(t, '2504')) this.of(t).b1.kaeLast = this.w.time; // gameplay1 B1 凯南之猿：受到魔法伤害（含被护盾吸收的）重置 15 秒
    this.tryLifeline(src, t, dmg, type);
    // 收集者 6676 Death：先后顺序 = 救主（Lifeline）先给护盾 → 护盾吸收 → 再看「这次伤害会不会让生命低于 5%」。
    // 出处（非 wad 读数）：Wiki Immortal_Shieldbow「If you would take damage that would reduce you below 30%… you first gain a shield」；
    // Wiki The_Collector「post-mitigation damage that would leave a champion below 5% of their maximum health」「0 damage instances 不触发」「Death deals raw damage」。
    // 两条合读：Lifeline 的护盾先到位，护盾吸收后实际打到生命上的量才算「会让生命低于 5%」；wad 没写先后（未核实：Wiki 未单独写这个交互）。处决本身按原版是原始伤害，不被护盾拦。
    if (src && src.kind === 'champion' && has(src, '6676') && t.kind === 'champion' && t.team !== src.team && t.maxHp > 0 && dmg > 0) {
      const absorb = this.shieldAbsorb(t, type);
      const through = dmg - absorb, left = t.hp - through;
      if (through > 0 && left > 0 && left / t.maxHp < itemDv('6676', 'ExecuteThreshold', 0.05)) {
        this.emit({ u: src, id: '6676', key: 'execute', on: true, target: t, amount: left });
        dmg = absorb + t.hp + 1; // 处决：直接击杀（原始伤害，穿过护盾）
      }
    }
    // 守护天使 3026 Rebirth：护盾吸收之后仍然致命 → 不死，进入 4 秒凝滞，之后按基础生命 50% 复活（不动 world.ts 死亡处理：这里把伤害压到只剩 1 点生命）
    if (t.kind === 'champion' && has(t, '3026') && dmg > 0) {
      const gs = this.of(t);
      if (gs.gaCdUntil <= this.w.time && gs.stasisUntil <= this.w.time && !t.invuln) {
        const absorb = this.shieldAbsorb(t, type);
        if (dmg - absorb >= t.hp) {
          dmg = Math.max(0, absorb + t.hp - 1);
          gs.gaRevive = true;
          this.beginStasis(t, b7('gaStasis', 4), '3026');
          this.emit({ u: t, id: '3026', key: 'rebirth', on: true, amount: b7('gaStasis', 4) });
        }
      }
    }
    return dmg;
  }

  private shieldAbsorb(t: Unit, type: DamageType): number {
    let a = 0;
    for (const b of t.buffs) { if (b.kind === 'shield' && shieldApplies(b, type)) a += b.amount; }
    return a;
  }

  afterDamage(src: Unit | null, t: Unit, dmg: number, type: DamageType, isAttack: boolean, slot?: string) {
    if (t.kind === 'champion' && dmg > 0) this.onTaken(src, t, dmg, type, isAttack);
    if (!src || src.kind !== 'champion' || !t.alive) return;
    if (type === 'physical' && t.kind === 'champion' && (has(src, '3071') || has(src, '3044') || has(src, '3078'))) {
      if (has(src, '3071')) this.carve(src, t);
      if (has(src, '3071')) this.rage(src); // 黑切：造成物理伤害时
    }
    this.markCombat(src, t);
    this.armImmolate(src);
    if (has(src, '4629') && t.kind === 'champion' && t.team !== src.team && dmg > 0 && (type === 'magic' || type === 'true')) this.of(src).b1.cosmicUntil = this.w.time + itemDv('4629', 'StackDuration', 4); // gameplay1 B1 星界驱驰 Spelldance：魔法 / 真实伤害命中英雄 → 4 秒 +20 平坦移速（wad MoveSpeedAmount 计算式 20、StackDuration 4；触发条件 Wiki Cosmic_Drive，非 wad；MaxStacks/MovespeedToGrant 不用：Wiki 现版本不叠层）
    if (this.of(src).mawVampUntil > this.w.time && dmg > 0) {
      const h0 = src.hp; src.hp = Math.min(src.maxHp, src.hp + dmg * itemDv('3156', 'BuffVamp', 0.1));
      this.w.restoreEvt(src, h0, src, 'spell');
    }
    if (has(src, '3146') && dmg > 0 && !t.isStructure && t.kind !== 'ward') {
      const v = itemStat('3146', 'PercentOmnivampMod', 0.10);
      if (v) { const h0 = src.hp; src.hp = Math.min(src.maxHp, src.hp + dmg * v); this.w.restoreEvt(src, h0, src, 'lifesteal'); }
    }
    this.vowHeal(src, t, dmg);
    this.b6Hit(src, t, dmg, type);
    if (this.applying) return;
    if (!isAttack && t.kind === 'champion') {
      this.manaflow(src, t, 'spell', slot);
      this.muramanaSpell(src, t, slot);
    }
    if (dmg > 0 && t.kind === 'champion' && t.team !== src.team && has(src, '6692')) this.eclipse(src, t);
    if (!isAttack) this.b6Spell(src, t, dmg, type, slot);
    this.b6Proc(src, t);
  }

  /** 第 6 批：所有伤害（含装备伤害）都吃的效果：重伤、全能吸血、连战计时。 */
  private b6Hit(src: Unit, t: Unit, dmg: number, type: DamageType) {
    const now = this.w.time;
    if (t.kind === 'champion' && t.team !== src.team) {
      this.touchRamp(src);
      let gw = '';
      if (type === 'physical') gw = GW_PHYS.find(i => has(src, i)) ?? '';
      else if (type === 'magic') gw = GW_MAG.find(i => has(src, i)) ?? '';
      if (gw && dmg > 0) {
        const ts = this.of(t);
        ts.gwUntil = now + itemDv(gw, 'GrievousDuration', 3);
        ts.gwAmt = Math.max(ts.gwUntil > now ? ts.gwAmt : 0, itemDv(gw, 'GrievousAmount', 0.4));
        this.emit({ u: src, id: gw, key: 'grievous', target: t, amount: ts.gwAmt, on: true });
      }
      if (type === 'magic' && has(src, '4629')) { /* 4629 数值不全，未做 */ }
    }
    if (dmg > 0 && !t.isStructure && t.kind !== 'ward' && t.team !== src.team) {
      const v = this.omnivamp(src, now);
      if (v > 0) {
        const h0 = src.hp; src.hp = Math.min(src.maxHp, src.hp + dmg * v * (t.kind === 'champion' ? 1 : b6('omnivampMinionMul', 0.33)));
        if (src.hp > h0) this.w.restoreEvt(src, h0, src, 'lifesteal');
      }
    }
  }

  private omnivamp(u: Unit, now: number): number {
    const s = this.of(u);
    let v = 0;
    for (const id of u.items) {
      if (id === '3146') continue; // 炮刃自己算
      v += itemStat(id, 'PercentOmnivampMod', 0);
    }
    if (has(u, '3008')) v += s.omniStacks * itemDv('3008', 'OmnivampOnTakedown', 0.006);
    if (has(u, '3168')) v += s.omniStacks * itemDv('3168', 'OmnivampOnTakedown', 0.006); // 不朽之路 Slay
    if (has(u, '2517') && s.omniUntil > now) v += itemDv('2517', 'OmnivampOnTakedown', 0.15);
    if (has(u, '4633') && this.rampAmp(u, s, '4633', now) >= this.rampMax('4633') - 1e-9) v += isRanged(u) ? itemDv('4633', 'VampAmountRanged', 0.06) : itemDv('4633', 'VampAmountMelee', 0.1);
    return v;
  }

  /** 第 6 批：技能伤害触发（非装备伤害）：减速、灼烧、魔抗削减、专注意志叠层。 */
  private b6Spell(src: Unit, t: Unit, dmg: number, type: DamageType, slot?: string) {
    if (dmg <= 0 || t.isStructure || t.kind === 'ward' || t.team === src.team) return;
    const now = this.w.time;
    const s = this.of(src);
    if (has(src, '6699') && slot && t.kind === 'champion' && s.energy >= 100) this.energized(src, t); // gameplay1 B1 电振镰刀 Galvanize：技能伤害英雄时触发满充能效果
    if (has(src, '6655') && slot && 'QWER'.includes(slot) && (this.cd.get(src.id)?.get('6655') ?? 0) <= 0) this.luden(src, t);
    if (t.kind === 'champion') {
      if (has(src, '3116')) this.itemSlow(src, t, '3116', itemDv('3116', 'SlowAmount', 0.3), itemDv('3116', 'SlowDuration', 1));
      if (has(src, '6694') && t.maxHp > 0 && t.hp / t.maxHp < itemDv('6694', 'SlowThreshold', 0.5)) this.itemSlow(src, t, '6694', itemDv('6694', 'SlowAmount', 0.3), itemDv('6694', 'SlowDuration', 1));
      if (type === 'magic' && has(src, '8010')) {
        const ts = this.of(t);
        if (now - ts.mrShredLast >= itemDv('8010', 'InternalCD', 0.3)) {
          ts.mrShredLast = now;
          ts.mrShredN = Math.min(itemDv('8010', 'MaxStacks', 4), (ts.mrShredUntil > now ? ts.mrShredN : 0) + 1);
          ts.mrShredUntil = now + itemDv('8010', 'DebuffDuration', 6);
          this.emit({ u: src, id: '8010', key: 'mr_shred', target: t, amount: ts.mrShredN, on: true });
        }
      }
    }
    if (has(src, '3171') && t.kind === 'champion') this.noxianHaste(src);
    if (has(src, '2520') && (t.kind === 'champion' || isEpicMonster(t)) && (this.cd.get(src.id)?.get('2520') ?? 0) <= 0) {
      this.startCd(src, '2520', itemDv('2520', 'Cooldown', 20));
      const amt = (40 + 1.5 * (src.lethality || 0)) * (isRanged(src) ? itemDv('2520', 'AbilityDamageRangeMod', 0.5) : 1); // wad AbilityDamageCalc：40 + 1.5×穿甲，远程 ×0.5
      this.deal(src, t, amt, 'true', '2520', 'shaped_charge');
    }
    const bid = BURN_IDS.find(i => has(src, i));
    if (bid) {
      const dur = itemDv(bid, bid === '6653' ? 'BurnDuration' : 'BurnDuration', 3);
      const cur = s.burns.get(t.id);
      if (cur && cur.until > now) cur.until = now + dur;
      else s.burns.set(t.id, { until: now + dur, next: now + itemDv(bid, 'TickFrequency', 0.5), id: bid });
      this.emit({ u: src, id: bid, key: 'burn', target: t, on: true });
    }
    if (has(src, '3161') && slot) {
      const k = '3161' + slot;
      if ((s.spellLock[k] ?? 0) <= now) {
        s.spellLock[k] = now + itemDv('3161', 'CastIDLockout', 1);
        s.spellAmpN = Math.min(itemDv('3161', 'StackCount', 4), (s.spellAmpUntil > now ? s.spellAmpN : 0) + 1);
        s.spellAmpUntil = now + itemDv('3161', 'StackDuration', 6);
        this.emit({ u: src, id: '3161', key: 'stack', amount: s.spellAmpN, on: true });
      }
    }
  }

  private itemSlow(src: Unit, t: Unit, id: string, amt: number, dur: number) {
    this.w.addBuff(t, { kind: 'slow', amount: amt, until: this.w.time + dur, src, data: { item: id } });
    this.emit({ u: src, id, key: 'slow', target: t, amount: amt, on: true });
  }

  /** 海克斯科技发电机 3145 / 斥候弹弓 3144：对英雄造成伤害时额外魔法伤害，冷却 40。 */
  private b6Proc(src: Unit, t: Unit) {
    if (t.kind !== 'champion' || t.team === src.team) return;
    for (const id of ['3145', '3144']) {
      if (!has(src, id) || (this.cd.get(src.id)?.get(id) ?? 0) > 0) continue;
      this.startCd(src, id, itemDv(id, 'Cooldown', 40));
      this.deal(src, t, id === '3145' ? 65 : 40, 'magic', id, 'proc'); // wad calculations DamageAmount mNumber 65 / 40
      break;
    }
  }

  onAttackHit(u: Unit, t: Unit, crit: boolean) {
    if (u.kind !== 'champion' || !u.items.length) return;
    this.sabotageHit(u, t);
    this.applyHits(u, t, crit, {});
  }

  onCast(u: Unit, slot: string) {
    if (u.kind !== 'champion') return;
    const id = SPELLBLADE_IDS.find(i => has(u, i));
    if (!id) return;
    const s = this.of(u);
    const now = this.w.time;
    const window = itemDv(id, 'SpellBladeDuration', 10); // 缺省 10 秒，见 items.json
    s.sbId = id;
    s.sbArmedUntil = now + window;
    this.emit({ u, id, key: 'spellblade_armed', on: true });
    void slot;
  }

  onKill(killer: Unit | null, victim: Unit, assists: Unit[]) {
    this.b6Kill(killer, victim, assists);
    if (!killer || killer.kind !== 'champion' || !has(killer, '6664')) return;
    if (victim.isStructure || victim.kind === 'ward') return;
    const champ = victim.kind === 'champion';
    const r = champ ? itemDv('6664', 'ChampProcAoE', 500) : itemDv('6664', 'ProcAoE', 350);
    const mul = champ ? itemDv('6664', 'ChampProcDPSMultiplier', 4) : itemDv('6664', 'ProcDPSMultiplier', 2);
    const amt = this.immolateTickDamage('6664', killer) * mul;
    for (let _i1 = 0, _a1 = this.w.units; _i1 < _a1.length; _i1++) { const t = _a1[_i1];
      if (!t.alive || t.team === killer.team || t.isStructure || t.kind === 'ward') continue;
      if (dhypot(t.x - victim.x, t.z - victim.z) > r) continue;
      this.deal(killer, t, amt, 'magic', '6664', 'immolate_proc');
    }
  }
  attackRangeBonus(u: Unit, _t: Unit): number {
    if (u.kind !== 'champion') return 0;
    let r = 0;
    if (has(u, '2523') && this.of(u).rangeUntil > this.w.time) r += itemDv('2523', 'ExtraRange', 100); // 奥术瞄准
    if (has(u, '3094') && this.of(u).energy >= 100) r += Math.min(itemDv('3094', 'MaxRangeIncrease', 150), u.range * itemDv('3094', 'RangePercentIncrease', 0.35)); // gameplay1 B1 疾射火炮：满充能那下射程 +35%，上限 150（wad）
    return r;
  }

  /** 第 6 批：击杀英雄时的助攻 / 3 秒内造成过伤害判定。 */
  private b6Kill(killer: Unit | null, victim: Unit, assists: Unit[]) {
    if (victim.kind !== 'champion') return;
    const now = this.w.time;
    this.r7Death(victim);
    const part = new Set<Unit>();
    if (killer && killer.kind === 'champion') part.add(killer);
    for (const a of assists) if (a.kind === 'champion') part.add(a);
    for (const p of part) {
      if (p.team === victim.team) continue;
      const s = this.of(p);
      for (const oid of ['3008', '3168']) {
        if (!has(p, oid)) continue;
        const mx = itemDv(oid, 'MaxStacks', 10);
        if (s.omniStacks < mx) { s.omniStacks++; this.emit({ u: p, id: oid, key: 'stack', amount: s.omniStacks, on: true }); }
      }
      if (has(p, '3041')) { // 梅贾荣耀：击杀 +4 层，助攻 +2 层，上限 25（wad DV）
        const n = p === killer ? itemDv('3041', 'GloryOnKill', 4) : itemDv('3041', 'GloryOnAssist', 2);
        s.glory = Math.min(itemDv('3041', 'MaxGloryStacks', 25), s.glory + n);
        this.w.champStats(p, true);
        this.emit({ u: p, id: '3041', key: 'glory', amount: s.glory, on: true });
      }
    }
    for (const [p, at] of victim.damagers) {
      if (p.kind !== 'champion' || p.team === victim.team || !p.items.length) continue;
      const s = this.of(p);
      if (has(p, '2517') && (part.has(p) || now - at <= itemDv('2517', 'TakedownWindow', 3))) {
        s.omniUntil = now + itemDv('2517', 'OmnivampDuration', 8);
        this.emit({ u: p, id: '2517', key: 'omnivamp', amount: itemDv('2517', 'OmnivampOnTakedown', 0.15), on: true });
      }
      if (has(p, '2520') && part.has(p) && now - at <= itemDv('2520', 'TakedownWindow', 3)) { // 破垒者 Sabotage：下一次对防御塔 / 史诗野怪的普攻
        s.sabotage = true;
        this.emit({ u: p, id: '2520', key: 'sabotage', on: true });
      }
      if (has(p, '6697') && part.has(p) && now - at <= itemDv('6697', 'TakedownWindow', 3)) { // 狂妄 Eminence：永久 +1 层，AD 持续 BuffDuration（峡谷 90 / 大乱斗 45）
        s.hubStacks++; s.hubUntil = now + dvMap(this.w.classic, '6697', 'BuffDuration', 90);
        this.w.champStats(p, true);
        this.emit({ u: p, id: '6697', key: 'eminence', amount: this.hubrisAd(p), on: true });
      }
      if (has(p, '6333') && p.alive && now - at <= itemDv('6333', 'TakedownWindow', 3)) this.defy(p);
      if (has(p, '6696') && now - at <= itemDv('6696', 'ResetWindow', 3)) { // gameplay1 B1 公理圆弧 Flux：伤害后 3 秒内参与击杀 → 返还 R 总冷却的 (10 + 0.25×穿甲)%（wad UltimateRefund 计算式；按「总冷却百分比」出自 Wiki Axiom_Arc，非 wad）
        const sp = p.spells[3]; const pct = (itemDv('6696', 'UltimateRefundBase', 10) + 0.25 * (p.lethality || 0)) / 100;
        if (sp && sp.cd > 0) { const before = sp.cd; sp.cd = Math.max(0, sp.cd - (sp.maxCd || sp.cd) * pct); this.emit({ u: p, id: '6696', key: 'refund', amount: before - sp.cd, on: true }); }
      }
      if (has(p, '2523') && now - at <= itemDv('2523', 'TakedownWindow', 3)) {
        s.rangeUntil = now + itemDv('2523', 'Duration', 8);
        this.emit({ u: p, id: '2523', key: 'range', amount: itemDv('2523', 'ExtraRange', 100), on: true });
      }
    }
    if (killer && killer.kind === 'champion' && has(killer, '6676')) {
      const g = itemDv('6676', 'GoldAmount', 25);
      this.w.grantGold(killer, g, victim.x, victim.z);
      this.emit({ u: killer, id: '6676', key: 'gold', amount: g, on: true });
    }
  }

  private manaId(u: Unit): string {
    if (has(u, '3004') || has(u, '3042')) return '3004';
    if (has(u, '3119')) return '3119';
    return MANA_IDS.find(i => has(u, i)) ?? '';
  }

  /** 第 6 批：普攻命中。女神之泪的小兵加伤、弹弓减冷却、育恩塔尔层数、纳沃利减冷却。 */
  private b6Attack(u: Unit, t: Unit, crit: boolean, struct: boolean) {
    const s = this.of(u);
    if (has(u, '3070') && t.kind === 'minion') this.deal(u, t, itemDv('3070', 'BonusMinionDamage', 5), 'physical', '3070', 'minion');
    if (has(u, '3144')) {
      const m = this.cd.get(u.id); const left = m?.get('3144') ?? 0;
      if (left > 0 && m) m.set('3144', Math.max(0, left - 1)); // 攻击可缩减 1 秒
    }
    if (has(u, '3032') && !struct) {
      const per = itemDv('3032', 'CritPerStackMelee', 0.4) * (isRanged(u) ? itemDv('3032', 'StackRangedMultiplier', 0.5) : 1);
      const mx = itemDv('3032', 'CritMax', 25);
      if (s.critStacks < mx) { s.critStacks = Math.min(mx, s.critStacks + per); this.w.champStats(u, true); }
      if (t.kind === 'champion') {
        const m = this.cd.get(u.id); const left = m?.get('3032') ?? 0;
        if (left > 0 && m) m.set('3032', Math.max(0, left - (crit ? itemDv('3032', 'CritCDR', 2) : itemDv('3032', 'AACDR', 1))));
        else if (left <= 0) {
          this.startCd(u, '3032', itemDv('3032', 'Cooldown', 30));
          this.w.addBuff(u, { kind: 'as', amount: itemDv('3032', 'ASMod', 0.3), until: this.w.time + itemDv('3032', 'ASDuration', 6), src: u, data: { item: '3032' } });
          this.emit({ u, id: '3032', key: 'as', amount: itemDv('3032', 'ASMod', 0.3), on: true });
        }
      }
    }
    if (has(u, '6675') && !struct) {
      const k = itemDv('6675', 'CDRAmount', 0.15);
      for (let i = 0; i < 3; i++) { const sp = u.spells[i]; if (sp && sp.cd > 0) sp.cd *= (1 - k); }
      this.emit({ u, id: '6675', key: 'cdr', amount: k, on: true });
    }
  }

  /** 焚天：对英雄的第一次攻击强制按 critMul×CritModifier 结算，每目标冷却 Cooldown 秒。 */
  modifyAttackRaw(u: Unit, t: Unit, raw: number, crit: boolean): { raw: number; crit: boolean } {
    const s = this.of(u);
    s.pendingSundered = false;
    if (!has(u, '6610') || t.kind !== 'champion') return { raw, crit };
    const until = s.sundered.get(t.id) ?? 0;
    if (until > this.w.time) return { raw, crit };
    const mul = this.w.crit?.damageMul(u) ?? 2;
    const base = crit && mul ? raw / mul : raw;
    const cm = itemDv('6610', 'CritModifier', 0.8);
    s.pendingSundered = true;
    s.sundered.set(t.id, this.w.time + itemDv('6610', 'Cooldown', 10));
    return { raw: base * mul * cm, crit: true };
  }

  tick(dt: number) {
    for (const m of this.cd.values()) {
      if (m.size === 0) continue; // round3 sim_alloc：空表不遍历；非空时 Map.forEach 按插入顺序走（回调里只删 / 改当前键，与先拷贝 entries 再遍历等价），不再每 tick 为每个单位拷贝 entries
      m.forEach((left, id) => {
        const n = Math.max(0, left - dt);
        if (n <= 0) m.delete(id); else m.set(id, n);
      });
    }
    const now = this.w.time;
    this.tickPulses(now);
    this.cons.tick(dt);
    this.tickItemAuras(now);
    // 咒刃改由 spells.commit 直接调 onCast，不再扫 anim。香炉仍听本步 heal 事件。
    { const evs = this.w.events; for (let ei = 0; ei < evs.length; ei++) { const e = evs[ei]; /* r3_rift_alloc：for-of 改下标 */
      if (e.t === 'heal') this.onHealEvt(e.u, e.src, e.kind, e);
    } }
    for (let _i2 = 0, _a2 = this.w.units; _i2 < _a2.length; _i2++) { const u = _a2[_i2];
      if (u.kind !== 'champion' || !u.alive) continue;
      const s = this.of(u);
      // 电刀移动充能：1 层 / 24 单位（Wiki，非 wad）；亡者的板甲同时用位移积攒层数
      const moved = (s.lastX != null && s.lastZ != null) ? dhypot(u.x - s.lastX, u.z - s.lastZ) : 0;
      if (hasEnergize(u)) { // gameplay1 B1：电刀 / 疾射火炮 / 岚切 / 电振镰刀共用同一份充能（Wiki Energized）
        if (s.lastX != null && s.lastZ != null) {
          const dist = moved + s.moveRemain;
          const add = Math.floor(dist / 24);
          if (add) s.energy = Math.min(100, s.energy + add);
          s.moveRemain = dist - add * 24;
        }
      }
      if (has(u, '3742')) this.tickDeadMan(u, s, dt, moved);
      if (hasEnergize(u) || has(u, '3742')) { s.lastX = u.x; s.lastZ = u.z; }
      if (s.manaRechargeAt != null && now >= s.manaRechargeAt) {
        const mid = this.manaId(u) || '3004';
        s.manaAmmo = Math.min(itemDv(mid, 'ManaChargeMaxAmmo', 4), s.manaAmmo + 1);
        s.manaRechargeAt = s.manaAmmo < itemDv(mid, 'ManaChargeMaxAmmo', 4) ? s.manaRechargeAt + itemDv(mid, 'ManaChargeAmmoCD', 8) : null;
      }
      if (s.guinsooUntil && now >= s.guinsooUntil) { s.guinsooN = 0; s.guinsooHits = 0; s.guinsooUntil = 0; }
      if (s.terminusUntil && now >= s.terminusUntil) { s.terminusLight = 0; s.terminusDark = 0; s.terminusNextLight = true; s.terminusUntil = 0; }
      // 写入单位字段，供 moveSpeed / mitigate 读
      const dmMs = has(u, '3742') ? (s.dmStacks / itemDv('3742', 'MaxStacks', 100)) * itemDv('3742', 'MaxMovementSpeed', 20) : 0;
      const youmuuOoc = (has(u, '3142') && (now - s.lastDmgAny) >= itemDv('3142', 'CombatTimer', 3) && (now - s.lastDmgChamp) >= itemDv('3142', 'CombatTimer', 3))
        ? itemDv('3142', 'BaseOOCMS', 20) * (isRanged(u) ? 0.5 : 1) : 0; // OOC 平坦移速；远程 ×0.5 按 OOCMS 计算式的远程乘数，标未核实
      u.itemFlatMs = ((s.rageUntil > now) ? s.rageMs : 0) + dmMs + youmuuOoc + ((s.b1.cosmicUntil ?? 0) > now ? itemCalcN('4629', 'MoveSpeedAmount', 1, 20) : 0) + ((s.b1.bandUntil ?? 0) > now ? itemDv('2524', 'MoveSpeed', 20) : 0);
      if (has(u, '3084')) this.tickHeartsteel(u, s, dt);
      if (has(u, '2504')) this.tickRookern(u, s);
      if (s.b1dd.length || (s.b1.ddHealLeft ?? 0) > 0) this.tickDeathsDance(u, s, dt);
      if ((s.b1.bandUntil ?? 0) > now && has(u, '2524')) this.bandAura(u);
      if (has(u, '3046')) u.ghostUntil = Math.max(u.ghostUntil, now + 0.2); // gameplay1 B1 幻影之舞 Spectral Waltz：永久幽灵（穿过单位；Wiki Phantom_Dancer，非 wad 读数——wad 无 DV）
      let bArm = 0, bMr = 0;
      if (s.terminusUntil > now && s.terminusLight > 0) {
        const r = terminusResist(u.level) * s.terminusLight;
        bArm += r; bMr += r;
      }
      if (s.fonUntil > now) bMr += itemDv('4401', 'BonusMagicResist', 70);
      this.tickJakSho(u, s, now, dt);
      if (s.jakStacks >= itemDv('6665', 'MaxStacks', 5)) {
        const pct = itemDv('6665', 'BonusResistPercentage', 0.3);
        // 30% 额外抗性：按当前基础额外抗性（不含本行）计算，避免自乘
        const bonusArm = Math.max(0, (u.armor + (u.bonusArmor || 0)) - this.baseArmorOf(u));
        const bonusMr = Math.max(0, (u.mr + (u.bonusMr || 0)) - this.baseMrOf(u));
        bArm += bonusArm * pct; bMr += bonusMr * pct;
      }
      u.itemBonusArmor = bArm; u.itemBonusMr = bMr;
      if (has(u, '2501') || has(u, '3053')) u.ad = u.baseAd + (u.itemStats?.ad || 0) + this.bonusAd(u);
      const itTen = itemTenacity(u.items);
      u.tenacity = (s.kaenicUntil > now) ? mulTenacity(itTen, itemDv('2525', 'TenacityAmount', 0.25)) : itTen;
      // 鬼索攻速buff：用 as 增益，过期后不再加
      this.syncGuinsooAs(u, s);
      this.syncArdentAs(u, s, now);
      this.tickImmolate(u, s, now);
      this.tickWarmogs(u, s, now);
      this.tickDespair(u, s, now);
      this.tickSterakDecay(u, s, now, dt);
      this.tickKaenic(u, s, now, dt);
      this.tickBanshee(u, s, now);
      this.b6Tick(u, s, now, dt);
      this.r7Tick(u, s, now);
      this.tickFonBuff(u, s, now);
      if (s.mawVampUntil > now && s.champCombatUntil > now) s.mawVampUntil = Math.max(s.mawVampUntil, now + itemDv('3156', 'BuffDuration', 5));
      if (s.kaenicUntil && s.kaenicUntil <= now) {
        const hp0 = u.hp; s.kaenicUntil = 0; const lost = s.kaenicHp; s.kaenicHp = 0;
        this.w.champStats(u, true);
        // 到期只减最大生命，当前生命不变，除非超过新上限
        u.hp = Math.min(u.maxHp, hp0); void lost;
      }
      this.tickStasis(u, s, now);
      this.tickImplementer(u, s, now, dt);
      this.tickStrideMs(u, s, now);
      this.tickLocketDecay(u, s, now);
      this.tickSoul(u, s, now);
      // 冰脉地带
      { const zs0 = s.zones; for (let zi = 0; zi < zs0.length; zi++) { const z = zs0[zi];
        if (z.until <= now) continue;
        for (let _i3 = 0, _a3 = this.w.units; _i3 < _a3.length; _i3++) { const t = _a3[_i3];
          if (!t.alive || t.team === u.team || t.isStructure || t.kind === 'ward') continue;
          if (dhypot(t.x - z.x, t.z - z.z) > z.r) continue;
          if (z.hit.has(t.id)) continue;
          z.hit.add(t.id);
          this.w.addBuff(t, { kind: 'slow', amount: z.slow, until: z.until, src: u, data: { item: '6662' } });
        }
      }
      }
      { const zs = s.zones; let drop = false; for (let zi = 0; zi < zs.length; zi++) if (!(zs[zi].until > now)) { drop = true; break; } if (drop) s.zones = zs.filter(z => z.until > now); } // r3_rift_alloc：没有到期地带时不新建数组
    }
  }

  /** 硬控锁定主动装备。水银饰带 3140、水银弯刀 3139 例外。压制 buff 目前没有独立 kind，预留 suppression。 */
  itemLockedByHardCc(u: Unit, id: string): boolean {
    if (id === '3140' || id === '3139') return false;
    if (POTION_IDS.includes(id) || ELIXIR_IDS.includes(id)) return false; // 第 5 批：饮品 / 合剂不受硬控限制（未核实：Wiki 没写）
    return u.buffs.some(b => b.kind === 'stun' || b.kind === 'knockup' || (b.kind as string) === 'suppression');
  }

  itemCd(u: Unit, slotIndex: number): number {
    const id = u.items[slotIndex];
    if (!id) return 0;
    return this.cd.get(u.id)?.get(id) ?? 0;
  }

  itemMaxCd(u: Unit, slotIndex: number): number {
    const id = u.items[slotIndex];
    if (!id) return 0;
    return this.cdMax.get(u.id)?.get(id) ?? 0;
  }

  /** 救赎要点地面（CastRange 5500）。未冷却才进瞄准态。 */
  needsGround(u: Unit, slotIndex: number): boolean {
    const id = u.items[slotIndex];
    return id === '3107' && (this.cd.get(u.id)?.get(id) ?? 0) <= 0;
  }

  useItem(u: Unit, slotIndex: number, at?: { x: number; z: number }): boolean {
    if (!u.alive || u.kind !== 'champion' || this.w.winner) return false;
    if (slotIndex < 0 || slotIndex > 5) return false;
    const id = u.items[slotIndex];
    if (!id) return false;
    const s = this.of(u);
    const now = this.w.time;
    if (s.stasisUntil > now) return false;
    // 硬控（眩晕 / 击飞 / 压制）期间不能用主动，水银饰带 / 水银弯刀例外；沉默和定身不拦。非 wad，见 items.json。
    if (this.itemLockedByHardCc(u, id)) return false;
    // 救生索 / 幽魂弯刀：冷却中也可再次激活提前召回
    if ((id === '4003' || id === '4004') && s.soulUntil > now && s.soulId === id) {
      this.doSoulReturn(u, s);
      return true;
    }
    if ((this.cd.get(u.id)?.get(id) ?? 0) > 0) return false;
    const ok = this.activate(u, id, at);
    if (ok) {
      const cd = this.activeCooldown(id);
      if (cd > 0) this.startCd(u, id, cd);
    }
    return ok;
  }

  aiConsiderActives(u: Unit) {
    if (!u.alive || u.kind !== 'champion' || u.controlled || this.w.winner) return;
    if (this.of(u).stasisUntil > this.w.time) return;
    const tryUse = (id: string) => {
      const slot = u.items.indexOf(id);
      if (slot < 0) return false;
      if ((this.cd.get(u.id)?.get(id) ?? 0) > 0) return false;
      return this.useItem(u, slot);
    };
    const hardCc = u.buffs.some(b => b.kind === 'stun' || b.kind === 'root' || b.kind === 'silence' || b.kind === 'blind' || b.kind === 'knockup'); // 第 6 批遗留项：纯击飞也交水银
    if (hardCc && (has(u, '3140') || has(u, '3139'))) { if (tryUse(has(u, '3139') ? '3139' : '3140')) return; }
    const enemyNear = (r: number) => this.enemiesInRange(u, r, true).length > 0;
    const hpR = u.maxHp > 0 ? u.hp / u.maxHp : 1;
    if (hpR <= aiTh('zhonyaHpRatio', 0.30) && enemyNear(aiTh('zhonyaEnemyRange', 800))) {
      if (has(u, '3157') && tryUse('3157')) return;
      if (has(u, '2420') && tryUse('2420')) return;
    }
    const allyLow = (r: number, ratio: number) => this.alliesInRange(u, r, false).some(a => a.maxHp > 0 && a.hp / a.maxHp <= ratio);
    if (has(u, '3222')) {
      const ally = this.ccedAlly(u, fb('mikaelRange', 650));
      if (ally && tryUse('3222')) return;
    }
    if (has(u, '3190') && allyLow(itemDv('3190', 'ShieldRange', 850), aiTh('locketAllyHpRatio', 0.40)) && tryUse('3190')) return;
    if (has(u, '3107') && allyLow(1800, aiTh('redemptionAllyHpRatio', 0.40)) && tryUse('3107')) return;
    if (has(u, '2065') && this.alliesInRange(u, itemDv('2065', 'ItemRange', 1000), false).length >= aiTh('shurelyaMinAllies', 1) && tryUse('2065')) return;
    if (has(u, '3109') && !this.vowAlly(u) && this.alliesInRange(u, itemDv('3109', 'TetherRange', 1250), false).length && tryUse('3109')) return;
    const nEn = (r: number) => this.enemiesInRange(u, r, false).length;
    if (has(u, '3143') && nEn(itemDv('3143', 'Radius', 500)) >= aiTh('randuinMinEnemies', 2) && tryUse('3143')) return;
    if (has(u, '6631') && nEn(itemDv('6631', 'CleaveRadius', 450)) >= aiTh('strideMinEnemies', 1) && tryUse('6631')) return;
    for (const hid of ['3074', '6698', '3077']) {
      if (has(u, hid) && nEn(itemDv(hid, 'Radius', itemDv(hid, 'ActiveRadius', 450))) >= aiTh('hydraMinEnemies', 2) && tryUse(hid)) return;
    }
    if (has(u, '3748') && nEn(400) >= 1 && tryUse('3748')) return;
    if (has(u, '3146')) {
      const t = this.enemyChampInRange(u, fb('gunbladeRange', 700), true);
      if (t && (t.maxHp <= 0 || t.hp / t.maxHp <= aiTh('gunbladeHpRatio', 1)) && tryUse('3146')) return;
    }
    if (has(u, '3152') && u.target && u.target.alive && u.target.team !== u.team && u.target.kind === 'champion') {
      const d = dhypot(u.target.x - u.x, u.target.z - u.z);
      if (d >= aiTh('rocketbeltMinGap', 200) && d <= aiTh('rocketbeltMaxGap', 700) && tryUse('3152')) return;
    }
    if (has(u, '2522') && this.of(u).champCombatUntil > this.w.time && tryUse('2522')) return;
    if (has(u, '3142') && u.target && u.target.alive && u.target.team !== u.team && tryUse('3142')) return;
    const soulId = has(u, '4004') ? '4004' : has(u, '4003') ? '4003' : '';
    if (soulId) {
      const s = this.of(u);
      if (s.soulUntil > this.w.time && s.soulId === soulId) {
        if (s.soulUntil - this.w.time <= 0.4 || !enemyNear(700)) { this.doSoulReturn(u, s); return; }
      } else if (hpR <= aiTh('soulAnchorHpRatio', 0.25) && enemyNear(800) && tryUse(soulId)) return;
    }
  }

  // ---------------- 内部 ----------------
  private deal(u: Unit, t: Unit, amt: number, type: DamageType, id: string, key: string) {
    if (amt <= 0 || !t.alive) return 0;
    this.applying++;
    const dmg = this.w.damage(u, t, amt, type, false, { proc: true });
    this.applying--;
    this.emit({ u, id, key, target: t, amount: amt, on: true });
    return dmg;
  }

  private applyHits(u: Unit, t: Unit, crit: boolean, ctx: HitCtx) {
    const struct = t.isStructure || t.kind === 'ward';
    const primary = !ctx.bolt && !ctx.lightning && !ctx.phantom;

    if (primary && hasEnergize(u)) this.addEnergy(u, 6 + (has(u, '3087') ? itemDv('3087', 'BonusEnergizedStacks', 9) : 0)); // 普攻 6 层沿用原有值；+9 是电刀独有的 wad BonusEnergizedStacks

    if (!struct) {
      if (has(u, '1043')) this.deal(u, t, itemDv('1043', 'OnHitDamage', 15), 'physical', '1043', 'onhit');
      if (has(u, '3091')) this.deal(u, t, 45, 'magic', '3091', 'onhit'); // wad OnHitDamage mNumber=45
      if (has(u, '3115')) this.deal(u, t, itemDv('3115', 'NashorsBaseValue', 15) + itemDv('3115', 'NashorsAPValue', 0.15) * u.ap, 'magic', '3115', 'onhit');
      if (has(u, '3124')) this.deal(u, t, itemDv('3124', 'OnHitDamage', 30), 'magic', '3124', 'onhit');
      if (has(u, '3302')) {
        const dmg = 30 + 0.10 * Math.max(0, u.ad - u.baseAd) + 0.10 * u.ap;
        this.deal(u, t, dmg, 'magic', '3302', 'onhit');
      }
      if (has(u, '3153')) this.botrkHit(u, t);
      if (has(u, '6672') && primary) this.krakenHit(u, t);
      if ((has(u, '3004') || has(u, '3042')) && this.of(u).muramana && t.kind === 'champion') {
        this.deal(u, t, u.maxMp * 0.012000000104308128, 'physical', '3042', 'shock'); // wad 3042 OnHitManaRatioTOOLTIPONLY
      }
      const st = this.of(u);
      if (st.ardentUntil > this.w.time) this.deal(u, t, itemDv('3504', 'OnHitMin', 20), 'magic', '3504', 'onhit');
      if (primary) this.hydraOnHit(u, t);
    }

    if (primary) {
      if (has(u, '3084') && t.kind === 'champion') this.heartsteelHit(u, t);
      if (has(u, '3181')) this.hullbreakerHit(u, t);
      if (has(u, '3742') && !struct) this.consumeDeadMan(u, t);
      if (has(u, '3044') || has(u, '3078')) this.rage(u);
      this.manaflow(u, t, 'attack');
      this.b6Attack(u, t, crit, struct);
      if (has(u, '3124') && !struct) this.guinsooStack(u);
      if (has(u, '3302') && t.kind === 'champion') this.terminusStack(u);
      if (has(u, '3153') && t.kind === 'champion') this.botrkSlow(u, t);
      this.trySpellblade(u, t, struct);
      if (this.of(u).pendingSundered) { this.sunderedHeal(u); this.of(u).pendingSundered = false; }
    }

    // 电刀放电（对建筑也可以，Wiki）。主目标已经挨了普攻特效，闪电再打主目标伤害 + 次要目标伤害和特效。
    if (primary && hasEnergize(u) && this.of(u).energy >= 100) this.energized(u, t);

    // 卢安娜：只从主攻发出
    if (primary && has(u, '3085') && !struct) this.runaan(u, t, crit);

    // 满层鬼索 / 黄昏与黎明咒刃：再施加一次攻击特效（不再递归飓风、电刀、咒刃）
    if (primary && !struct && !ctx.phantom) {
      const s = this.of(u);
      if (has(u, '3124') && s.guinsooN >= itemDv('3124', 'MaxStacks', 4) && s.guinsooHits % 3 === 0) {
        this.applyHits(u, t, crit, { phantom: true });
        this.emit({ u, id: '3124', key: 'phantom', target: t, on: true });
      }
      if (s.justDawn) {
        s.justDawn = false;
        this.applyHits(u, t, crit, { phantom: true });
        this.emit({ u, id: '2510', key: 'extra_onhit', target: t, on: true });
      }
    }
    void crit;
  }

  private trySpellblade(u: Unit, t: Unit, struct: boolean) {
    const s = this.of(u);
    const id = SPELLBLADE_IDS.find(i => has(u, i)) ?? '';
    if (!id || s.sbArmedUntil <= this.w.time || s.sbCdUntil > this.w.time) return;
    // 咒刃可对建筑触发（Wiki Essence Reaver / Spellblade）
    const dmg = this.spellbladeDamage(u, id);
    const type: DamageType = (id === '3100' || id === '2510') ? 'magic' : 'physical';
    if (id === '6662' && t.kind === 'monster') {
      this.deal(u, t, dmg * itemDv('6662', 'MonsterMod', 1.5), type, id, 'spellblade');
    } else {
      this.deal(u, t, dmg, type, id, 'spellblade');
    }
    if (id === '3508') {
      const refund = dmg * 0.5; // wad TotalManaRefund = 0.5 × SpellbladeDamage
      u.mp = Math.min(u.maxMp, u.mp + refund);
      this.emit({ u, id, key: 'mana_refund', amount: refund, on: true });
    }
    if (id === '2510') {
      const heal = 0.10 * u.ap + 0.029999999329447746 * champBonusHp(u);
      if (heal > 0) { const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell'); this.emit({ u, id, key: 'spellblade_heal', amount: heal, on: true }); }
    }
    if (id === '6662' && !struct) this.icebornZone(u, t);
    s.sbArmedUntil = 0;
    s.sbCdUntil = this.w.time + itemDv(id, 'SpellbladeCooldown', 1.5);
    s.sbId = id;
    if (id === '2510') s.justDawn = true;
  }

  private spellbladeDamage(u: Unit, id: string): number {
    if (id === '3078') return itemDv('3078', 'SpellbladeMultiplier', 2) * u.baseAd;
    if (id === '6662') return itemDv('6662', 'SpellbladeMultiplier', 1.5) * u.baseAd;
    if (id === '3100') return itemDv('3100', 'SpellbladeADRatio', 0.75) * u.baseAd + itemDv('3100', 'LichBaneAPValue', 0.45) * u.ap;
    if (id === '3508') return itemDv('3508', 'BaseADRatio', 1.25) * u.baseAd + itemDv('3508', 'CritChanceMultiplier', 50) * (u.critChance || 0);
    if (id === '2510') return 0.75 * u.baseAd + 0.10 * u.ap;
    return 0;
  }

  private rage(u: Unit) {
    const id = RAGE_IDS.find(i => has(u, i));
    if (!id) return;
    const s = this.of(u);
    // 三相之力没有 RangedMod，远程也是 20；净蚀/黑切远程 ×0.5
    const bonus = itemDv(id, 'MoveSpeedBonus', 20);
    const rangedMod = id === '3078' ? 1 : (isRanged(u) ? itemDv(id, 'RangedMod', 0.5) : 1);
    const flat = bonus * rangedMod;
    const dur = id === '3078' ? itemDv('3078', 'MSDuration', 2) : itemDv(id, 'MoveSpeedDuration', 2);
    s.rageMs = Math.max(s.rageMs, flat);
    s.rageUntil = this.w.time + dur;
    u.itemFlatMs = s.rageMs;
    this.emit({ u, id, key: 'rage', amount: s.rageMs, on: true });
  }

  private carve(src: Unit, t: Unit) {
    const s = this.of(src);
    const max = itemDv('3071', 'MaxStacks', 5);
    const dur = itemDv('3071', 'DebuffDuration', 6);
    const cur = s.bc.get(t.id);
    const n = Math.min(max, (cur && cur.until > this.w.time ? cur.n : 0) + 1);
    s.bc.set(t.id, { n, until: this.w.time + dur });
    this.emit({ u: src, id: '3071', key: 'carve', target: t, amount: n, on: true });
  }

  private manaflow(u: Unit, t: Unit, how: 'attack' | 'spell', slot?: string) {
    const id = this.manaId(u);
    if (!id) return;
    const s = this.of(u);
    if ((id === '3004' && s.muramana) || (id === '3119' && s.fimbul)) return; // 转完不再叠
    if (how === 'spell' && slot) {
      if ((s.spellLock[slot] ?? 0) > this.w.time) return;
      s.spellLock[slot] = this.w.time + itemDv(id, 'InternalCDPerCastID', 6.5);
    }
    if (s.manaAmmo <= 0) return;
    const per = itemDv(id, 'ManaPerCharge', 3) * (t.kind === 'champion' ? 2 : 1); // 对英雄翻倍：DD，非 wad
    const cap = itemDv(id, 'MaxMana', 360);
    const add = Math.min(per, cap - s.manaCharge);
    if (add <= 0) return;
    s.manaCharge += add;
    s.manaAmmo -= 1;
    if (s.manaRechargeAt == null) s.manaRechargeAt = this.w.time + itemDv(id, 'ManaChargeAmmoCD', 8);
    this.w.champStats(u, true);
    this.emit({ u, id, key: 'manaflow', amount: s.manaCharge, on: true });
    if (s.manaCharge >= cap) {
      if (id === '3004' && !s.muramana) {
        s.muramana = true;
        this.w.champStats(u, true);
        this.emit({ u, id, key: 'muramana', on: true });
      }
      if (id === '3119' && !s.fimbul) {
        s.fimbul = true;
        this.w.champStats(u, true);
        this.emit({ u, id, key: 'fimbulwinter', on: true });
      }
    }
  }

  private muramanaSpell(u: Unit, t: Unit, slot?: string) {
    if ((!has(u, '3004') && !has(u, '3042')) || !this.of(u).muramana) return;
    if (t.kind !== 'champion') return;
    const s = this.of(u);
    const key = slot || 'X';
    const lock = 6.5; // wad 3042 PerCastIDLockout / 3004 InternalCDPerCastID
    if ((s.spellLock['shock_' + key] ?? 0) > this.w.time) return;
    s.spellLock['shock_' + key] = this.w.time + lock;
    const ratio = isRanged(u) ? 0.029999999329447746 : 0.03999999910593033; // 3042 TOOLTIPONLY
    this.deal(u, t, u.maxMp * ratio, 'physical', '3042', 'spell_shock');
  }

  private botrkHit(u: Unit, t: Unit) {
    const ratio = isRanged(u) ? itemDv('3153', 'RangedValue', 0.06) : itemDv('3153', 'MeleeValue', 0.09);
    let dmg = t.hp * ratio; // 当前生命值，DD
    if (t.kind === 'monster') dmg = Math.min(dmg, itemDv('3153', 'MonsterDamageCap', 100));
    this.deal(u, t, dmg, 'physical', '3153', 'onhit');
  }

  private botrkSlow(u: Unit, t: Unit) {
    const s = this.of(u);
    const window = itemDv('3153', 'AttackCounterDuration', 6);
    const cur = s.botrk.get(t.id);
    const n = (cur && cur.until > this.w.time ? cur.n : 0) + 1;
    s.botrk.set(t.id, { n: n >= 3 ? 0 : n, until: this.w.time + window });
    if (n >= 3) {
      const amt = isRanged(u) ? Math.abs(itemDv('3153', 'RangedMoveSpeedMod', -0.15)) : Math.abs(itemDv('3153', 'MoveSpeedMod', -0.3));
      this.w.addBuff(t, { kind: 'slow', amount: amt, until: this.w.time + itemDv('3153', 'MoveSpeedDuration', 1), src: u });
      this.emit({ u, id: '3153', key: 'slow', target: t, amount: amt, on: true });
    }
  }

  private krakenHit(u: Unit, t: Unit) {
    const s = this.of(u);
    s.krakenHits = (s.krakenHits % itemDv('6672', 'AttackCount', 3)) + 1;
    if (s.krakenHits < itemDv('6672', 'AttackCount', 3)) return;
    const base = krakenBase(u);
    const missing = t.maxHp > 0 ? 1 - t.hp / t.maxHp : 0;
    const dmg = base * (1 + (itemDv('6672', 'MaxAmpNumber', 1.75) - 1) * missing);
    this.deal(u, t, dmg, 'physical', '6672', 'onhit');
  }

  private guinsooStack(u: Unit) {
    const s = this.of(u);
    const max = itemDv('3124', 'MaxStacks', 4);
    const dur = itemDv('3124', 'BuffDuration', 4);
    if (s.guinsooUntil <= this.w.time) { s.guinsooN = 0; s.guinsooHits = 0; }
    s.guinsooN = Math.min(max, s.guinsooN + 1);
    s.guinsooUntil = this.w.time + dur;
    if (s.guinsooN >= max) s.guinsooHits++;
    else s.guinsooHits = 0;
    this.syncGuinsooAs(u, s);
    this.emit({ u, id: '3124', key: 'as', amount: s.guinsooN, on: true });
  }

  private syncGuinsooAs(u: Unit, s: St) {
    pruneBuffs(u, b => !(b.kind === 'as' && b.data?.item === '3124'));
    if (s.guinsooN > 0 && s.guinsooUntil > this.w.time) {
      this.w.addBuff(u, { kind: 'as', amount: itemDv('3124', 'AttackSpeedPerStack', 0.08) * s.guinsooN, until: s.guinsooUntil, data: { item: '3124' } });
    }
  }

  private terminusStack(u: Unit) {
    const s = this.of(u);
    const dur = itemDv('3302', 'BuffDuration', 5);
    if (s.terminusUntil <= this.w.time) { s.terminusLight = 0; s.terminusDark = 0; s.terminusNextLight = true; }
    if (s.terminusNextLight) s.terminusLight = Math.min(3, s.terminusLight + 1);
    else s.terminusDark = Math.min(3, s.terminusDark + 1);
    s.terminusNextLight = !s.terminusNextLight;
    s.terminusUntil = this.w.time + dur;
    const r = terminusResist(u.level) * s.terminusLight;
    u.itemBonusArmor = r; u.itemBonusMr = r;
    this.emit({ u, id: '3302', key: s.terminusNextLight ? 'dark' : 'light', amount: s.terminusNextLight ? s.terminusDark : s.terminusLight, on: true });
  }

  private addEnergy(u: Unit, n: number) {
    const s = this.of(u);
    s.energy = Math.min(100, s.energy + n);
  }

  /** gameplay1 B1：满充能的一次普攻（或电振镰刀 Galvanize 的技能伤害）同时触发身上所有充能装备的效果，然后清零（Wiki Energized；多件同时触发，推测，未核实）。
   *  3094 Sharpshooter 40 魔法；3095 Bolt 100 魔法 + 45% 移速 1.5 秒；6699 Firmament 当前生命 9% / 7% 物理（非英雄上限 200）+ 4 秒 15 / 12 穿甲（全部 wad dataValues；Wiki 写 8% / 6%，以 wad 为准）。
   *  对建筑也照样触发（沿用电刀的做法，其余三件对建筑是否生效未核实）。 */
  private energized(u: Unit, t: Unit) {
    const s = this.of(u); s.energy = 0; const now = this.w.time; const rg = isRanged(u);
    if (has(u, '3087')) this.statikk(u, t);
    if (has(u, '3094')) this.deal(u, t, itemDv('3094', 'BonusDamage', 40), 'magic', '3094', 'sharpshooter');
    if (has(u, '3095')) {
      this.deal(u, t, itemCalcN('3095', 'TotalProcDamage', u.level, 100), 'magic', '3095', 'bolt');
      this.setMsBuff(u, '3095', itemDv('3095', 'BuffStrength', 0.45), now + itemDv('3095', 'BuffDuration', 1.5));
    }
    if (has(u, '6699') && t.alive) {
      let amt = t.hp * itemDv('6699', rg ? 'PercentCurrentHPRanged' : 'PercentCurrentHPMelee', rg ? 7 : 9) / 100;
      if (t.kind !== 'champion') amt = Math.min(itemDv('6699', 'NonChampCap', 200), amt);
      this.deal(u, t, amt, 'physical', '6699', 'firmament');
      s.b1.voltLeth = itemDv('6699', rg ? 'LethalityBonusModRanged' : 'LethalityBonusModMelee', rg ? 12 : 15);
      s.b1.voltUntil = now + itemDv('6699', 'LethalityBonusDuration', 4);
    }
  }
  /** gameplay1 B1 电振镰刀 Firmament 的临时穿甲（world 伤害公式里加在平坦穿甲上）。 */
  tempLethality(u: Unit): number {
    if (u.kind !== 'champion') return 0; const s = this.st.get(u.id); if (!s) return 0;
    return (s.b1.voltUntil ?? 0) > this.w.time ? (s.b1.voltLeth ?? 0) : 0;
  }

  private statikk(u: Unit, t: Unit) {
    const s = this.of(u);
    s.energy = 0;
    const max = bounceCount(u.level);
    const champ = itemDv('3087', 'ChainDamage', 60);
    const non = itemDv('3087', 'NonChampChainDamage', 90);
    const range = itemDv('3087', 'BounceRange', 500);
    const hit: Unit[] = [];
    const dmgOf = (x: Unit) => x.kind === 'champion' ? champ : non;
    this.deal(u, t, dmgOf(t), 'magic', '3087', 'electrospark');
    hit.push(t);
    let from = t;
    while (hit.length < max) {
      let best: Unit | null = null, bd = 1e9;
      for (let _i4 = 0, _a4 = this.w.units; _i4 < _a4.length; _i4++) { const o = _a4[_i4];
        if (!o.alive || o.team === u.team || hit.includes(o) || o.kind === 'ward') continue;
        if (o.isStructure && o !== t) continue; // Wiki：不以建筑为弹跳目标，除非就是被打的那个
        const d = dhypot(o.x - from.x, o.z - from.z);
        if (d <= range && d < bd) { bd = d; best = o; }
      }
      if (!best) break;
      this.deal(u, best, dmgOf(best), 'magic', '3087', 'electrospark');
      this.applyHits(u, best, false, { lightning: true });
      hit.push(best);
      from = best;
    }
  }

  private runaan(u: Unit, t: Unit, crit: boolean) {
    const n = isRanged(u) ? 2 : 1; // wad ChampRange 条件计算
    const range = u.range + itemDv('3085', 'ExtraRangeOnBoltCheck', 65);
    const dmg = u.ad * 0.6000000238418579;
    const cands = this.w.units.filter(o => o.alive && o.team !== u.team && o !== t && !o.isStructure && o.kind !== 'ward' && dhypot(o.x - t.x, o.z - t.z) <= range)
      .sort((a, b) => dhypot(a.x - t.x, a.z - t.z) - dhypot(b.x - t.x, b.z - t.z));
    for (const o of cands.slice(0, n)) {
      this.deal(u, o, dmg, 'physical', '3085', 'bolt');
      this.applyHits(u, o, crit, { bolt: true });
    }
  }

  private icebornZone(u: Unit, t: Unit) {
    const s = this.of(u);
    const slow = isRanged(u) ? itemDv('6662', 'RangedSlowAmount', 0.125) : itemDv('6662', 'SlowAmount', 0.25);
    const z: Zone = { x: t.x, z: t.z, r: itemDv('6662', 'AoERadius', 300), until: this.w.time + itemDv('6662', 'SlowFieldDuration', 2), slow, src: u, hit: new Set() };
    s.zones.push(z);
    // 立刻套到已在范围内的目标
    for (let _i5 = 0, _a5 = this.w.units; _i5 < _a5.length; _i5++) { const o = _a5[_i5];
      if (!o.alive || o.team === u.team || o.isStructure || o.kind === 'ward') continue;
      if (dhypot(o.x - z.x, o.z - z.z) > z.r) continue;
      z.hit.add(o.id);
      this.w.addBuff(o, { kind: 'slow', amount: slow, until: z.until, src: u, data: { item: '6662' } });
    }
    this.emit({ u, id: '6662', key: 'zone', target: t, on: true });
  }

  private sunderedHeal(u: Unit) {
    const adh = itemDv('6610', 'HealBaseADRatio', 0.9) * u.baseAd * (isRanged(u) ? itemDv('6610', 'RangedHealMod', 0.5) : 1);
    const hp = itemDv('6610', 'MissingHealthHeal', 0.04) * Math.max(0, u.maxHp - u.hp);
    const heal = adh + hp;
    const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell');
    this.emit({ u, id: '6610', key: 'lightshield', amount: heal, on: true });
  }

  private onHealEvt(u: Unit, src: Unit | null, kind: string, e?: any) {
    if (e && !e.b1chain && kind !== 'lifesteal' && kind !== 'relic' && src && src.kind === 'champion' && src !== u && u.kind === 'champion' && u.team === src.team) { // gameplay1 B1
      if (has(src, '6617')) this.moonChain(src, u, e.amount, 'heal', 0);
      if (has(src, '6620')) this.heliaConsume(src, u);
    }
    if (kind === 'lifesteal' || kind === 'relic') return; // 香炉：对友方施加治疗。生命偷取 / 血包不算，标未核实只排除这两类
    if (src && src.kind === 'champion') this.tryArdent(src, u);
    if (src && src.kind === 'champion') this.tryStream(src, u);
    if (src && src.kind === 'champion' && src !== u && src.team === u.team) this.noxianHaste(src);
  }

  private tryArdent(src: Unit, t: Unit) {
    if (!has(src, '3504')) return;
    if (t.kind !== 'champion' || t.team !== src.team) return;
    if (t === src) return; // 只给自己时不触发，未核实
    const dur = itemDv('3504', 'Duration', 6);
    const until = this.w.time + dur;
    this.of(src).ardentUntil = until;
    this.of(t).ardentUntil = until;
    this.syncArdentAs(src, this.of(src), this.w.time);
    this.syncArdentAs(t, this.of(t), this.w.time);
    this.emit({ u: src, id: '3504', key: 'ardent', target: t, on: true });
  }

  private syncArdentAs(u: Unit, s: St, now: number) {
    pruneBuffs(u, b => !(b.kind === 'as' && b.data?.item === '3504'));
    if (s.ardentUntil > now) this.w.addBuff(u, { kind: 'as', amount: itemDv('3504', 'AttackSpeedMin', 0.25), until: s.ardentUntil, data: { item: '3504' } });
  }
  trySpellShield(u: Unit, b: { kind: string; src?: Unit; data?: any }): boolean {
    const sid = this.shieldId(u);
    if (!sid) return false;
    if (b.data?.item) return false;
    const src = b.src;
    if (!src || src.kind !== 'champion' || src.team === u.team) return false;
    const cc = b.kind === 'stun' || b.kind === 'root' || b.kind === 'silence' || b.kind === 'blind' || b.kind === 'knockup' || b.kind === 'slow' || b.kind === 'asSlow';
    if (!cc) return false;
    const s = this.of(u);
    if (s.bansheeBlockUntil > this.w.time) return true;
    if (!s.bansheeUp) return false;
    s.bansheeUp = false;
    s.bansheeCdUntil = this.w.time + this.shieldCd(sid);
    s.bansheeBlockUntil = this.w.time + 0.05;
    this.emit({ u, id: sid, key: 'spell_shield', on: false, target: src });
    return true;
  }

  onOutgoingBuff(src: Unit, t: Unit, b: { kind: string; data?: any }) {
    if (has(src, '2524') && src.kind === 'champion' && t.kind === 'champion' && t.team !== src.team && B1_CC.has(b.kind)) // gameplay1 B1 风笛 Fanfare：减速或定身敌方英雄（装备减速也算，Wiki 未限制来源）
      this.of(src).b1.bandUntil = this.w.time + (isRanged(src) ? 4 : itemDv('2524', 'Duration', 8)); // 远程 4 秒出自 Wiki「(8 / 4) seconds」，wad 只有 Duration 8
    if (has(src, '4005') && src.kind === 'champion' && t.kind === 'champion' && t.team !== src.team && !b.data?.item && (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup')) { // gameplay1 B1 帝国指令 Command：定身敌方英雄 → 易损 4 秒（wad DamageAmpDuration），再次定身刷新（Wiki「extend」按刷新到满算，推测，未核实）
      this.of(t).b1.vulnUntil = this.w.time + itemDv('4005', 'DamageAmpDuration', 4); this.emit({ u: src, id: '4005', key: 'vulnerable', target: t, on: true });
    }
    if (src.kind === 'champion' && t.kind === 'champion' && t !== src && t.team === src.team && !b.data?.item && (b.kind === 'ms' || b.kind === 'as' || b.kind === 'dr')) this.noxianHaste(src); // 猩红明朗：为友军施加增益
    if (has(src, '3119') && this.of(src).fimbul && !isRanged(src) && t.kind === 'champion' && t.team !== src.team) {
      const k = b.kind;
      if ((k === 'slow' || k === 'root' || k === 'stun' || k === 'knockup') && !b.data?.item) this.tryFimbulShield(src);
    }
    if (has(t, '4401') && src.kind === 'champion' && src.team !== t.team) {
      if (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup') this.fonStack(t, itemDv('4401', 'ImmobilizeStacks', 2));
    }
  }

  // ---------------- 第 7 批：峡谷独有 11 件 ----------------
  /** 不朽盾弓 / 装甲战靴 / 带链碾碎者的「受到英雄伤害后获得护盾」。ShieldAmountCalc：1 级 90，9 级起每级 +10，另加 8% 额外生命（wad calculations）；Wiki 写 100–200 随等级，与 wad 断点式不同，按 wad。 */
  private bootShield(t: Unit, type: DamageType) {
    const id = type === 'magic' ? '3173' : type === 'physical' ? '3174' : '';
    if (!id || !has(t, id) || (this.cd.get(t.id)?.get(id) ?? 0) > 0) return;
    const L = Math.max(1, Math.min(18, t.level));
    const amt = 90 + (L >= 9 ? 10 * (L - 8) : 0) + itemDv(id, 'ShieldAmount', 0.08) * champBonusHp(t);
    this.startCd(t, id, itemDv(id, 'Cooldown', 15));
    this.w.addBuff(t, { kind: 'shield', amount: amt, until: this.w.time + itemDv(id, 'ShieldDuration', 5), src: t, data: { item: id, ...(id === '3173' ? { magicOnly: true } : { physOnly: true }) } });
    this.emit({ u: t, id, key: 'boot_shield', amount: amt, on: true });
  }

  /** 猩红明朗 Noxian Haste：技能治疗 / 护盾 / 增益友军、技能伤害英雄、施放召唤师技能 → 4 秒 +10% 移速（远程 ×0.8）。同一次施放 4 秒内只触发一次这一条按「刷新持续时间」近似，未核实。 */
  private noxianHaste(u: Unit) {
    if (!has(u, '3171')) return;
    const amt = itemDv('3171', 'MeleeMS', 0.1) * (isRanged(u) ? itemDv('3171', 'RangedMSMultiplier', 0.8) : 1);
    this.setMsBuff(u, '3171', amt, this.w.time + itemDv('3171', 'Duration', 4));
    this.emit({ u, id: '3171', key: 'noxian_haste', amount: amt, on: true });
  }
  onSummonerCast(u: Unit) { if (u.kind === 'champion') this.noxianHaste(u); }

  private setMsBuff(u: Unit, item: string, amount: number, until: number) {
    pruneBuffs(u, b => !(b.kind === 'ms' && b.data?.item === item));
    if (amount > 0) this.w.addBuff(u, { kind: 'ms', amount, until, src: u, data: { item } });
  }

  private r7Death(victim: Unit) {
    const s = this.of(victim);
    if (has(victim, '3041')) { s.glory = Math.max(0, s.glory - itemDv('3041', 'GloryLossOnDeath', 10)); this.emit({ u: victim, id: '3041', key: 'glory', amount: s.glory, on: false }); }
    s.b1dd = []; s.b1.ddHealLeft = 0; // gameplay1 B1 死亡之舞：死亡清掉流血和回复
    s.hubUntil = 0; s.sabotage = false; s.sabLeft = 0; s.gaRevive = false; // 狂妄 / 破垒者的增益死亡即失（Wiki）；层数永久保留
    this.w.champStats(victim, true);
  }

  /** 破垒者 Sabotage：对防御塔 / 史诗野怪的下一次普攻，3 秒内每 0.25 秒结算真实伤害。DamageCalc：300 + 25×穿甲，远程 ×0.8（wad calculations / DV RangeModifier）。 */
  private sabotageHit(u: Unit, t: Unit) {
    if (!has(u, '2520')) return;
    const s = this.of(u);
    if (!s.sabotage) return;
    if (!((t.kind === 'turret' && t.sub !== 'shrine') || isEpicMonster(t))) return;
    s.sabotage = false;
    const dur = itemDv('2520', 'DoTDuration', 3), tick = b7('sabotageTick', 0.25);
    const total = (300 + 25 * (u.lethality || 0)) * (isRanged(u) ? itemDv('2520', 'RangeModifier', 0.8) : 1);
    this.sabFlush(u, s);
    s.sabLeft = total; s.sabPer = total / Math.round(dur / tick); s.sabNext = this.w.time + tick; s.sabEnd = this.w.time + dur;
    s.sabTarget = t;
    this.emit({ u, id: '2520', key: 'sabotage_hit', target: t, amount: total, on: true });
  }
  private sabFlush(u: Unit, s: St) { // 重新施加时，上一段没结算完的伤害立刻全部结算（Wiki）
    const t = s.sabTarget ?? undefined;
    if (s.sabLeft > 0 && t && t.alive) this.deal(u, t, s.sabLeft, 'true', '2520', 'sabotage_tick');
    s.sabLeft = 0;
  }

  private r7Tick(u: Unit, s: St, now: number) {
    if (s.sabLeft > 0) {
      const t = s.sabTarget ?? undefined;
      if (!t || !t.alive) s.sabLeft = 0;
      else while (s.sabLeft > 0 && s.sabNext <= now + 1e-6) {
        const part = Math.min(s.sabLeft, s.sabPer);
        s.sabLeft -= part; s.sabNext += b7('sabotageTick', 0.25);
        this.deal(u, t, part, 'true', '2520', 'sabotage_tick');
        if (!t.alive) { s.sabLeft = 0; break; }
      }
    }
    if (s.hubUntil && s.hubUntil <= now) { s.hubUntil = 0; this.w.champStats(u, true); }
    if (has(u, '3041')) {
      const want = s.glory >= itemDv('3041', 'GloryThreshold', 10) ? itemDv('3041', 'MoveSpeedMod', 0.1) : 0;
      const cur = u.buffs.find(b => b.kind === 'ms' && b.data?.item === '3041');
      if ((cur?.amount ?? 0) !== want) this.setMsBuff(u, '3041', want, now + 1e9);
    }
    const ad = has(u, '3170') ? itemDv('3170', 'MSAdaptiveRatio', 0.05) * u.moveSpeed : 0; // 迅速进军 Noxian Fervor：总移速 5% 折适应之力（wad calculations MSToAdaptiveCalc）
    if (Math.abs(ad - s.adaptive) > 0.2 || (ad === 0 && s.adaptive !== 0)) { s.adaptive = ad; this.w.champStats(u, true); }
  }

  private tryLifeline(_src: Unit | null, t: Unit, dmg: number, type: DamageType) {
    const s = this.of(t);
    if (s.lifelineUntil > this.w.time) return;
    const id = this.lifelineId(t, type);
    if (!id) return;
    let remain = dmg;
    for (const b of t.buffs) {
      if (b.kind !== 'shield') continue;
      if (!shieldApplies(b, type)) continue;
      remain -= b.amount;
      if (remain <= 0) return;
    }
    const line = t.maxHp * 0.30000001192092896;
    if (!(t.hp > line && (t.hp - remain) <= line)) return;
    const sh = this.lifelineShield(t, id);
    if (sh.amount > 0) {
      const data: Record<string, unknown> = { item: id };
      if (sh.magicOnly) data.magicOnly = true;
      if (id === '3053') data.decayAfter = this.w.time + itemDv('3053', 'TimeBeforeDecay', 0.75);
      this.w.addBuff(t, { kind: 'shield', amount: sh.amount, until: this.w.time + sh.dur, src: t, data });
      const got = t.buffs.find(b => b.kind === 'shield' && b.data?.item === id);
      if (got && id === '3053') s.sterakInit = got.amount;
    }
    this.applyLifelineExtras(t, id);
    s.lifelineUntil = this.w.time + itemDv(id, 'Cooldown', 90);
    this.emit({ u: t, id, key: 'lifeline', amount: sh.amount, on: true });
  }

  private lifelineId(t: Unit, type: DamageType): string {
    const magic = type === 'magic';
    if (has(t, '3156') && magic) return '3156';
    if (has(t, '3155') && magic) return '3155';
    if (has(t, '3053')) return '3053';
    if (has(t, '6673')) return '6673';
    if (has(t, '2525')) return '2525';
    return '';
  }

  private lifelineShield(t: Unit, id: string): { amount: number; dur: number; magicOnly: boolean } {
    if (id === '3155') return { amount: lerpLevel(t.level, 110, 280) * (isRanged(t) ? 0.75 : 1), dur: itemDv('3155', 'ShieldLifetime', 2.5), magicOnly: true };
    if (id === '3156') {
      const melee = itemDv('3156', 'ShieldSize', 200) + itemDv('3156', 'ShieldADScaling', 1.5) * Math.max(0, t.ad - t.baseAd);
      return { amount: melee * (isRanged(t) ? itemDv('3156', 'RangedShieldMod', 0.75) : 1), dur: itemDv('3156', 'ShieldDuration', 3), magicOnly: true };
    }
    if (id === '3053') return { amount: itemDv('3053', 'BaseShieldRatio', 0.6) * champBonusHp(t), dur: itemDv('3053', 'ShieldDuration', 4.5), magicOnly: false };
    if (id === '6673') {
      let amt = bpValue(t.level, 400, [{ level: 9, per: 30 }]);
      if (isRanged(t)) amt *= 0.800000011920929; // wad ShieldAmount.mRangedMultiplier
      return { amount: amt, dur: itemDv('6673', 'ShieldDuration', 3), magicOnly: false };
    }
    return { amount: 0, dur: 0, magicOnly: false };
  }

  private applyLifelineExtras(t: Unit, id: string) {
    const now = this.w.time;
    const s = this.of(t);
    if (id === '3156') s.mawVampUntil = now + itemDv('3156', 'BuffDuration', 5);
    if (id !== '2525') return;
    const dur = itemDv('2525', 'Duration', 5);
    s.kaenicHp = lerpLevel(t.level, 100, 300);
    s.kaenicUntil = now + dur;
    const heal = lerpLevel(t.level, 100, 400) + 1.75 * unitStat(t, 1, 2) + 1.75 * unitStat(t, 6, 2);
    s.kaenicHealLeft = heal;
    s.kaenicPerSec = dur > 0 ? heal / dur : 0;
    const hp0 = t.hp;
    this.w.champStats(t, true);
    // 原版：最大生命和当前生命同时加上同一个平坦值，不按比例保留（Wiki Health，Protoplasm Harness 例）
    t.hp = Math.min(t.maxHp, hp0 + s.kaenicHp);
    pruneBuffs(t, b => !(b.kind === 'ms' && b.data?.item === '2525'));
    this.w.addBuff(t, { kind: 'ms', amount: itemDv('2525', 'MSAmount', 0.1), until: s.kaenicUntil, src: t, data: { item: '2525' } });
  }

  private onTaken(src: Unit | null, t: Unit, dmg: number, type: DamageType, isAttack: boolean) {
    const s = this.of(t);
    s.lastDmgAny = this.w.time;
    if (src?.kind === 'champion' && src.team !== t.team) {
      this.touchRamp(t);
      if (dmg > 0 && (has(t, '3803') || has(t, '6657'))) {
        const id = has(t, '3803') ? '3803' : '6657';
        t.mp = Math.min(t.maxMp, t.mp + dmg * itemDv(id, 'EternityManaRestore', 0.1));
      }
    }
    this.armImmolate(t);
    if (src?.kind === 'champion') {
      s.lastDmgChamp = this.w.time;
      this.markCombat(t, src);
      if (type === 'magic') this.fonStack(t, 1);
      if (src.team !== t.team) this.bootShield(t, type);
    }
    if (isAttack && src && !src.isStructure && src.kind !== 'ward') {
      const id = has(t, '3075') ? '3075' : has(t, '3076') ? '3076' : '';
      if (id) {
        let amt = itemDv(id, 'BaseDamage', id === '3075' ? 20 : 10);
        if (id === '3075') amt += itemDv(id, 'BonusArmorDamageRatio', 0.1) * unitStat(t, 1, 2);
        this.deal(t, src, amt, 'magic', id, 'reflect');
        if (src.kind === 'champion') {
          const gs = this.of(src);
          gs.gwUntil = this.w.time + itemDv(id, 'GrievousDuration', 3);
          gs.gwAmt = itemDv(id, 'GrievousAmount', 0.4);
          this.emit({ u: t, id, key: 'grievous', target: src, amount: gs.gwAmt, on: true });
        }
      }
    }
  }

  /** gameplay1 B1 卢登的回声 6655 Echo：技能伤害命中敌人 → 消耗 6 层：主目标 + 附近（MissileRange 650 内，最近优先）每个额外敌人各一发 75+5%AP 魔法伤害；
   *  没用掉的层数每层对主目标再打 20%（wad BaseDamage / APRatio / MaxCharges / RepeatDamageReduction / MissileRange / Cooldown 12；规则出自 Wiki Luden's_Echo 与 DD，非 wad）。
   *  原版回声弹道 0.528 s 后命中，这里立即结算（推测简化）；选目标按距离（推测，未核实）。 */
  private luden(u: Unit, t: Unit) {
    this.startCd(u, '6655', itemDv('6655', 'Cooldown', 12));
    const n = Math.max(1, Math.round(itemDv('6655', 'MaxCharges', 6))); const r = itemDv('6655', 'MissileRange', 650);
    const dmg = itemDv('6655', 'BaseDamage', 75) + itemDv('6655', 'APRatio', 0.05) * u.ap;
    const others = this.w.units.filter(o => o !== t && o.alive && o.team !== u.team && o.targetable !== false && !o.isStructure && o.kind !== 'ward' && dhypot(o.x - t.x, o.z - t.z) <= r)
      .sort((a, b) => dhypot(a.x - t.x, a.z - t.z) - dhypot(b.x - t.x, b.z - t.z) || a.id - b.id).slice(0, n - 1);
    const rest = n - 1 - others.length;
    this.deal(u, t, dmg * (1 + rest * itemDv('6655', 'RepeatDamageReduction', 0.2)), 'magic', '6655', 'echo');
    for (const o of others) if (o.alive) this.deal(u, o, dmg, 'magic', '6655', 'echo');
  }

  /** gameplay1 B1 心之钢 3084 Colossal Consumption：在敌方英雄 700 码内每 0.5 秒记一跳，满 6 跳（=3 秒）后对他的下一次普攻加伤
   *  （wad DistanceToChampion / TrackerTickRate / NumTicksToTrigger）；离开范围就清零（Wiki 写「每秒一层、最多 3 层」，层数掉落规则没写，推测）。 */
  private tickHeartsteel(u: Unit, s: St, dt: number) {
    const r = itemDv('3084', 'DistanceToChampion', 700), need = itemDv('3084', 'NumTicksToTrigger', 6) * itemDv('3084', 'TrackerTickRate', 0.5);
    for (let _i6 = 0, _a6 = this.w.units; _i6 < _a6.length; _i6++) { const o = _a6[_i6];
      if (o.kind !== 'champion' || o.team === u.team) continue; const k = 'hs' + o.id;
      if (!o.alive || dhypot(o.x - u.x, o.z - u.z) > r) { if (s.b1[k]) s.b1[k] = 0; continue; }
      s.b1[k] = Math.min(need, (s.b1[k] ?? 0) + dt);
    }
  }
  /** 心之钢触发：70 + 6% 最大生命 物理伤害，并永久 +10% 该伤害的最大生命（ARAM wad dataValuesAram 覆盖为 5%）；每目标冷却 30 秒（wad DamageCalc / ProcHealthGain / PerTargetCooldown）。 */
  private heartsteelHit(u: Unit, t: Unit) {
    const s = this.of(u); const k = 'hs' + t.id, kc = 'hscd' + t.id; const now = this.w.time;
    const need = itemDv('3084', 'NumTicksToTrigger', 6) * itemDv('3084', 'TrackerTickRate', 0.5);
    if ((s.b1[k] ?? 0) < need - 1e-6 || (s.b1[kc] ?? 0) > now) return;
    s.b1[k] = 0; s.b1[kc] = now + itemDv('3084', 'PerTargetCooldown', 30);
    const amt = itemDv('3084', 'BaseDamage', 70) + itemDv('3084', 'MaxHPRatio', 0.06) * u.maxHp;
    this.deal(u, t, amt, 'physical', '3084', 'consume');
    s.b1.hsHp = (s.b1.hsHp ?? 0) + amt * itemDv('3084', 'DamageToMaxHealthRatio', 0.1);
    const h0 = u.maxHp; this.w.champStats(u, true); u.hp = Math.min(u.maxHp, u.hp + Math.max(0, u.maxHp - h0));
  }
  /** gameplay1 B1 破舰者 3181 Skipper：普攻命中任何敌人 +1 层（10 秒，wad SkipperStackDuration），第 5 下对英雄 / 史诗野怪 / 建筑消耗全部层：
   *  1.2×基础 AD + 5% 最大生命（对建筑 3.0×基础 AD + 10%）物理伤害（wad Skipper* / MaxStackDamage* 计算式）。远程把这四个系数都乘 RangedSkipperADRatio 0.7
   *  （按 Wiki 84% / 3.5% / 210% / 7% 反推的用法，wad 名称上看不出，推测，未核实）；5 层 / 第 5 下出自 DD「每第五次攻击」。附近攻城兵 / 超级兵的护甲魔抗光环没做。 */
  private hullbreakerHit(u: Unit, t: Unit) {
    const s = this.of(u); const now = this.w.time;
    if ((s.b1.hbUntil ?? 0) <= now) s.b1.hbN = 0;
    const big = t.kind === 'champion' || t.isStructure || isEpicMonster(t);
    if ((s.b1.hbN ?? 0) >= 4 && big) {
      s.b1.hbN = 0; s.b1.hbUntil = 0;
      const rm = isRanged(u) ? itemDv('3181', 'RangedSkipperADRatio', 0.7) : 1;
      const st = !!t.isStructure;
      const amt = rm * ((st ? itemDv('3181', 'SkipperADRatioVSStructures', 3) : itemDv('3181', 'SkipperADRatio', 1.2)) * u.baseAd + (st ? itemDv('3181', 'MaxStackDamageVSStructuresHPRatio', 0.1) : itemDv('3181', 'MaxStackDamageHPRatio', 0.05)) * u.maxHp);
      this.deal(u, t, amt, 'physical', '3181', 'skipper');
      return;
    }
    s.b1.hbN = Math.min(5, (s.b1.hbN ?? 0) + 1); s.b1.hbUntil = now + itemDv('3181', 'SkipperStackDuration', 10);
  }

  /** gameplay1 B1 凯南之猿 2504 Magebane：15 秒没受魔法伤害 → 魔法护盾 15% 最大生命（wad OutOfCombatDuration / ShieldCalc）。
   *  刚买到时从那一刻起算；护盾一直挂着直到被打掉，15 秒到点时若残余不足就补满到当前值（Wiki 没写补满规则，推测，未核实）。 */
  private tickRookern(u: Unit, s: St) {
    const now = this.w.time; if (s.b1.kaeLast === undefined) s.b1.kaeLast = now;
    if (now - s.b1.kaeLast < itemDv('2504', 'OutOfCombatDuration', 15)) return;
    const amt = itemDv('2504', 'ShieldAmount', 0.15) * u.maxHp;
    const b = u.buffs.find(x => x.kind === 'shield' && x.data?.item === '2504');
    if (b && b.amount >= (b.data.full ?? 0) - 1e-6) return;
    if (b) u.buffs = u.buffs.filter(x => x !== b);
    const nb = { kind: 'shield' as const, amount: amt, until: now + 1e9, src: u, data: { item: '2504', magicOnly: true, full: 0 } };
    this.w.addBuff(u, nb); nb.data.full = nb.amount; // addBuff 里已乘承受护盾加成
    this.emit({ u, id: '2504', key: 'magebane', amount: amt, on: true });
  }
  /** gameplay1 B1 星蚀 6692 Ever Rising Moon：2 秒内对同一敌方英雄两次「不同时刻」的普攻 / 技能伤害 → 目标最大生命 8%（远程 ×0.625）物理伤害
   *  + 2 秒护盾 150 + 0.4×额外 AD（远程 ×0.5），冷却 6 秒（wad WindowDuration / MeleePercMaxHP / Cooldown / {d02ea590}）。
   *  wad 的 ARAM 覆盖写的是 MeleeShieldADRatio，但护盾公式引用的是 MeleeBonusADShieldRatio（hash e367e801），覆盖不生效 → ARAM 仍 0.4。
   *  「不同次」按时间戳区分：同一帧的多段伤害只算一次（推测，未核实）。 */
  private eclipse(u: Unit, t: Unit) {
    const s = this.of(u); const now = this.w.time;
    if ((this.cd.get(u.id)?.get('6692') ?? 0) > 0) return;
    if (s.b1.ecT === t.id && now > (s.b1.ecAt ?? 0) && now - (s.b1.ecAt ?? 0) <= itemDv('6692', 'WindowDuration', 2)) {
      s.b1.ecT = -1; this.startCd(u, '6692', itemDv('6692', 'Cooldown', 6));
      const rg = isRanged(u);
      this.deal(u, t, t.maxHp * itemDv('6692', 'MeleePercMaxHP', 0.08) * (rg ? itemDv('6692', 'RangedPercMaxHPMult', 0.625) : 1), 'physical', '6692', 'moon');
      const sh = (itemDv('6692', 'MeleeBaseShield', 150) + itemDv('6692', 'MeleeBonusADShieldRatio', 0.4) * Math.max(0, u.ad - u.baseAd)) * (rg ? itemDv('6692', 'RangedShieldMult', 0.5) : 1);
      pruneBuffs(u, b => !(b.kind === 'shield' && b.data?.item === '6692'));
      this.w.addBuff(u, { kind: 'shield', amount: sh, until: now + itemDv('6692', 'ShieldDuration', 2), src: u, data: { item: '6692' } });
      return;
    }
    if (!(s.b1.ecT === t.id && now === s.b1.ecAt)) { s.b1.ecT = t.id; s.b1.ecAt = now; }
  }

  /** gameplay1 B1 风笛 2524：激昂期间自己和 900 码内友方英雄 +30% 攻速（远程持有者 ×0.667），以 1 秒的攻速 buff 每帧续上（wad AuraRange / MeleeAuraAttackSpeed / RangedAttackSpeedMultiplier / ASDuration）。
   *  多个风笛不叠加（同 data.item 只留一个）。远近按持有者算（Wiki「(30 / 20)%」写在持有者描述里，推测，未核实）。 */
  private bandAura(u: Unit) {
    const now = this.w.time; const r = itemDv('2524', 'AuraRange', 900);
    const amt = itemDv('2524', 'MeleeAuraAttackSpeed', 0.3) * (isRanged(u) ? itemDv('2524', 'RangedAttackSpeedMultiplier', 0.667) : 1);
    const until = now + itemDv('2524', 'ASDuration', 1);
    for (let _i7 = 0, _a7 = this.w.units; _i7 < _a7.length; _i7++) { const a = _a7[_i7];
      if (a.kind !== 'champion' || !a.alive || a.team !== u.team || dhypot(a.x - u.x, a.z - u.z) > r) continue;
      const b = a.buffs.find(x => x.kind === 'as' && x.data?.item === '2524');
      if (b) { if (amt >= b.amount) { b.amount = amt; b.until = until; } continue; }
      this.w.addBuff(a, { kind: 'as', amount: amt, until, src: u, data: { item: '2524' } });
    }
  }

  /** gameplay1 B1 月石 6617 Starlit Grace：治疗 / 护盾友方英雄 → 连到被治疗者 800 码内另一名「最残血（同等时最近）」的友方英雄（不含自己），
   *  给 30% 治疗 / 35% 护盾初始值；附近没人则同一目标再得一份（wad ChainHeal / ChainShield / SingleHeal / SingleShield / EffectRange，规则文字出自 Wiki）。
   *  治疗量用实际生效量（溢出部分拿不到，推测）；连出的治疗只吃重伤、不再吃治疗护盾强度；连出的护盾经 addBuff 只吃承受方加成，时长同原护盾（推测，未核实）。 */
  private moonChain(src: Unit, u: Unit, amount: number, what: 'heal' | 'shield', until: number) {
    if (!(amount > 0)) return;
    const r = itemDv('6617', 'EffectRange', 800); let best: Unit | null = null, bp = 2, bd = 1e18;
    for (let _i8 = 0, _a8 = this.w.units; _i8 < _a8.length; _i8++) { const a = _a8[_i8];
      if (a.kind !== 'champion' || !a.alive || a.team !== src.team || a === src || a === u) continue;
      const d = dhypot(a.x - u.x, a.z - u.z); if (d > r) continue;
      const p = a.maxHp > 0 ? a.hp / a.maxHp : 1;
      if (p < bp - 1e-9 || (p <= bp + 1e-9 && d < bd)) { best = a; bp = p; bd = d; }
    }
    const tgt = best ?? u;
    const k = what === 'heal' ? itemDv('6617', best ? 'ChainHeal' : 'SingleHeal', 0.3) : itemDv('6617', best ? 'ChainShield' : 'SingleShield', 0.35);
    if (what === 'heal') this.b1Heal(src, tgt, amount * k);
    else this.w.addBuff(tgt, { kind: 'shield', amount: amount * k, until, data: { item: '6617' } });
    this.emit({ u: src, id: '6617', key: what === 'heal' ? 'chain_heal' : 'chain_shield', target: tgt, amount: amount * k, on: true });
  }
  /** gameplay1 B1 海力亚 6620：治疗 / 护盾友方英雄（不含自己）→ 消耗全部魂能（≥10 才触发，wad MinimumHealToTrigger），治疗该友军等量（ChargeToHealConversion 1.0）。 */
  private heliaConsume(src: Unit, u: Unit) {
    const s = this.of(src); const c = s.b1.helia ?? 0;
    if (c < itemDv('6620', 'MinimumHealToTrigger', 10)) return;
    s.b1.helia = 0; const amt = c * itemDv('6620', 'ChargeToHealConversion', 1);
    this.b1Heal(src, u, amt); this.emit({ u: src, id: '6620', key: 'siphon', target: u, amount: amt, on: true });
  }
  /** 装备连出的治疗：只吃目标身上的重伤，不再吃治疗护盾强度；事件打 b1chain，不再触发月石 / 海力亚（推测，未核实）。 */
  private b1Heal(src: Unit, t: Unit, amt: number) {
    if (!t.alive) return; const ts = this.of(t);
    if (ts.gwUntil > this.w.time && ts.gwAmt) amt *= (1 - ts.gwAmt);
    const h0 = t.hp; t.hp = Math.min(t.maxHp, t.hp + amt);
    if (t.hp > h0) this.w.events.push({ t: 'heal', u: t, amount: t.hp - h0, src, kind: 'spell', b1chain: true } as any);
  }

  /** gameplay1 B1 死亡之舞：流血每秒结算一跳（真实伤害、proc，算原伤害来源的）；Defy 的回复在 2 秒里线性给完（走 restoreEvt：吃治疗强度和重伤）。 */
  private tickDeathsDance(u: Unit, s: St, dt: number) {
    const now = this.w.time;
    for (const c of s.b1dd) {
      while (c.left > 0 && now + 1e-9 >= c.next && u.alive) {
        c.left--; c.next += itemDv('6333', 'BleedDurationWorst', 3) / 3;
        this.applying++; this.w.damage(c.src, u, c.per, 'true', false, { proc: true }); this.applying--;
        this.emit({ u, id: '6333', key: 'bleed', amount: c.per, on: true });
      }
    }
    s.b1dd = s.b1dd.filter(c => c.left > 0);
    if ((s.b1.ddHealLeft ?? 0) > 0 && u.alive) {
      const h = Math.min(s.b1.ddHealLeft, (s.b1.ddHealRate ?? 0) * dt); s.b1.ddHealLeft -= h;
      const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + h); this.w.restoreEvt(u, h0, u, 'spell');
    }
  }
  /** gameplay1 B1 死亡之舞 Defy：3 秒内伤害过的敌方英雄阵亡 → 清掉剩余流血，2 秒内回复 额外 AD × BonusADRatio（wad 0.75，ARAM 覆盖 1.0）。
   *  多个英雄同时阵亡各触发一次、回复叠加剩余量（推测，未核实）。wad 里还有 MS 0.4，DD / Wiki 当前描述都没有移速 → 不做。 */
  private defy(u: Unit) {
    const s = this.of(u); s.b1dd = [];
    const tot = itemDv('6333', 'BonusADRatio', 0.75) * Math.max(0, u.ad - u.baseAd); const dur = itemDv('6333', 'HealDuration', 2);
    s.b1.ddHealLeft = (s.b1.ddHealLeft ?? 0) + tot; s.b1.ddHealRate = s.b1.ddHealLeft / dur;
    this.emit({ u, id: '6333', key: 'defy', amount: tot, on: true });
  }

  /** gameplay1 B1 毒蛇之牙 6695 Shield Reaver：伤害敌方英雄 → 3 秒中毒，期间获得的护盾 −50%（远程 −35%）；原本没中毒时，身上现有护盾立刻 −同样比例
   *  （wad ShieldShred / ShieldShredRange / DebuffDuration；「Range」= 远程版按 Wiki 50% / 35% 对应）。ShieldWounds 两个值用途不明，不用。 */
  private fang(src: Unit, t: Unit) {
    const ts = this.of(t); const now = this.w.time; const pct = itemDv('6695', isRanged(src) ? 'ShieldShredRange' : 'ShieldShred', isRanged(src) ? 35 : 50) / 100;
    const fresh = (ts.b1.fangUntil ?? 0) <= now;
    if (fresh) { for (const b of t.buffs) if (b.kind === 'shield') b.amount *= 1 - pct; this.emit({ u: src, id: '6695', key: 'reave', target: t, amount: pct, on: true }); }
    ts.b1.fangPct = fresh ? pct : Math.max(ts.b1.fangPct ?? 0, pct); ts.b1.fangUntil = now + itemDv('6695', 'DebuffDuration', 3);
  }
  /** gameplay1 B1 饮血剑 3072 Ichorshield：普攻生命偷取溢出最大生命的部分转成护盾，上限 165，9 级起每级 +15（18 级 315；wad OvershieldCalc，Wiki 写 165–345，以 wad 为准），直到被打掉。
   *  只算 world 普攻吸血这一处（全能吸血、贪欲九头蛇的吸血不算，推测）；溢出量按吃过治疗加成 / 重伤后的值算；wad 的 Threshold 0.7 / DecayTime 25 当前描述里没有对应，不做（推测，未核实）。 */
  lifestealOver(u: Unit, h0: number, raw: number) {
    if (u.kind !== 'champion' || !has(u, '3072') || !(raw > 0)) return;
    const over = h0 + this.modifyHeal(u, raw, u, 'lifesteal') - u.maxHp; if (!(over > 0)) return;
    const cap = itemCalcN('3072', 'OvershieldCalc', u.level, 165);
    const b = u.buffs.find(x => x.kind === 'shield' && x.data?.item === '3072');
    if (b) { b.amount = Math.min(cap, b.amount + over); return; }
    const nb = { kind: 'shield' as const, amount: Math.min(cap, over), until: this.w.time + 1e9, data: { item: '3072' } };
    this.w.addBuff(u, nb); nb.amount = Math.min(cap, nb.amount); // addBuff 里会乘承受护盾加成，再压回上限
  }

  private markCombat(a: Unit, b: Unit) {
    if (a.kind !== 'champion' || b.kind !== 'champion') return;
    const ooc = 5; // 千变者贾修脱战秒数 wad 没有，标未核实
    this.of(a).champCombatUntil = this.w.time + ooc;
    this.of(b).champCombatUntil = this.w.time + ooc;
  }

  private armImmolate(u: Unit) {
    const id = this.immolateBest(u);
    if (!id) return;
    const s = this.of(u);
    const now = this.w.time;
    const first = s.immolateUntil <= now;
    s.immolateId = id;
    s.immolateUntil = now + itemDv(id, 'AuraDuration', 3);
    if (first) s.immolateNext = now;
  }

  private immolateBest(u: Unit): string {
    if (has(u, '3068')) return '3068';
    if (has(u, '6664')) return '6664';
    if (has(u, '6660')) return '6660';
    return '';
  }

  private immolateTickDamage(id: string, u: Unit): number {
    if (id === '6660') return 15;
    if (id === '3068') return 20 + 0.014999999664723873 * champBonusHp(u);
    if (id === '6664') return 15 + 0.009999999776482582 * champBonusHp(u);
    return 0;
  }

  private tickImmolate(u: Unit, s: St, now: number) {
    if (s.immolateUntil <= now) return;
    if (now < s.immolateNext) return;
    const id = s.immolateId || this.immolateBest(u);
    if (!id) return;
    const range = itemDv(id, 'Range', 300);
    const base = this.immolateTickDamage(id, u);
    for (let _i9 = 0, _a9 = this.w.units; _i9 < _a9.length; _i9++) { const t = _a9[_i9];
      if (!t.alive || t.team === u.team || t.isStructure || t.kind === 'ward') continue;
      if (dhypot(t.x - u.x, t.z - u.z) > range) continue;
      let amt = base;
      if (t.kind === 'minion') amt *= itemDv(id, 'MinionMod', 0.5);
      if (t.kind === 'monster') amt *= itemDv(id, 'MonsterMod', 1);
      this.deal(u, t, amt, 'magic', id, 'immolate');
    }
    const tps = itemDv(id, 'TicksPerSecond', 1);
    s.immolateNext = now + (tps > 0 ? 1 / tps : 1);
  }

  private tickWarmogs(u: Unit, s: St, now: number) {
    if (!has(u, '3083')) return;
    if (champBonusHp(u) < itemDv('3083', 'HealthThreshold', 2000)) return;
    const inCombat = (now - s.lastDmgChamp) < itemDv('3083', 'OOCTimerChampion', 8) || (now - s.lastDmgAny) < itemDv('3083', 'OOCTimer', 4);
    if (inCombat) { s.warmogsNext = 0; return; }
    if (!s.warmogsNext) s.warmogsNext = now;
    if (now < s.warmogsNext) return;
    const heal = itemDv('3083', 'MaxHealthRatio', 0.015) * u.maxHp;
    const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell');
    this.emit({ u, id: '3083', key: 'warmogs', amount: heal, on: true });
    s.warmogsNext = now + itemDv('3083', 'SecondsPerHeal', 0.5);
  }

  private tickDespair(u: Unit, s: St, now: number) {
    if (!has(u, '2502')) return;
    if (s.champCombatUntil <= now) { s.despairNext = 0; return; }
    if (!s.despairNext) s.despairNext = now + itemDv('2502', 'Cooldown', 4);
    if (now < s.despairNext) return;
    s.despairNext = now + itemDv('2502', 'Cooldown', 4);
    const amt = itemDv('2502', 'BonusHealthDrainPercentage', 0.03) * champBonusHp(u);
    const range = itemDv('2502', 'DrainRange', 650);
    let dealt = 0;
    for (let _i10 = 0, _a10 = this.w.units; _i10 < _a10.length; _i10++) { const t = _a10[_i10];
      if (!t.alive || t.kind !== 'champion' || t.team === u.team) continue;
      if (dhypot(t.x - u.x, t.z - u.z) > range) continue;
      dealt += this.deal(u, t, amt, 'magic', '2502', 'despair');
    }
    if (dealt > 0) {
      const heal = dealt * itemDv('2502', 'HealMultiplier', 2.5);
      const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell');
      this.emit({ u, id: '2502', key: 'despair_heal', amount: heal, on: true });
    }
  }

  /** 光环范围查询：持有者周围满足关系的单位。距离按中心到中心，与第 3 批冰心一致。冰霜之心和深渊面具共用。 */
  auraTargets(holder: Unit, radius: number, who: 'enemyChamp'): Unit[] {
    const out: Unit[] = [];
    if (!holder.alive) return out;
    for (let _i11 = 0, _a11 = this.w.units; _i11 < _a11.length; _i11++) { const t = _a11[_i11];
      if (!t.alive) continue;
      if (who === 'enemyChamp' && (t.kind !== 'champion' || t.team === holder.team)) continue;
      if (dhypot(t.x - holder.x, t.z - holder.z) > radius) continue;
      out.push(t);
    }
    return out;
  }

  /** 目标是否处于某件装备任一存活持有者的敌方英雄光环内。多个持有者不叠加，只返回其中一个。 */
  inEnemyItemAura(t: Unit, itemId: string, radiusKey: string, radiusDefault: number): Unit | null {
    if (!t.alive || t.kind !== 'champion') return null;
    const r = itemDv(itemId, radiusKey, radiusDefault);
    for (let _i12 = 0, _a12 = this.w.units; _i12 < _a12.length; _i12++) { const u = _a12[_i12];
      if (!u.alive || u.kind !== 'champion' || u.team === t.team) continue;
      if (!has(u, itemId)) continue;
      if (dhypot(t.x - u.x, t.z - u.z) <= r) return u;
    }
    return null;
  }

  private tickItemAuras(now: number) {
    // 冰霜之心：所有持有者范围取并集，asSlow 不叠层（Wiki：物品光环视为独特）
    let fhInside: Set<Unit> | null = null; // round3 sim_alloc：没人持有冰霜之心时不建 Set
    let fhSrc: Unit | null = null;
    const fhR = itemDv('3110', 'AuraRadius', 700);
    for (let _i13 = 0, _a13 = this.w.units; _i13 < _a13.length; _i13++) { const u = _a13[_i13];
      if (u.kind !== 'champion' || !u.alive || !has(u, '3110')) continue;
      if (!fhSrc) fhSrc = u;
      if (!fhInside) fhInside = new Set<Unit>();
      for (const t of this.auraTargets(u, fhR, 'enemyChamp')) fhInside.add(t);
    }
    const slow = Math.abs(itemDv('3110', 'ASPDSlow', -0.2));
    for (let _i14 = 0, _a14 = this.w.units; _i14 < _a14.length; _i14++) { const t = _a14[_i14];
      if (t.kind !== 'champion' || !t.alive) continue;
      pruneBuffs(t, b => !(b.kind === 'asSlow' && b.data?.item === '3110'));
      if (!fhInside || !fhInside.has(t) || !fhSrc) continue;
      this.w.addBuff(t, { kind: 'asSlow', amount: slow, until: now + 0.4, src: fhSrc, data: { item: '3110' } });
    }

    // 深渊面具：只在进出范围时发事件；增伤在 beforeDamage 按实时距离判定
    for (let _i15 = 0, _a15 = this.w.units; _i15 < _a15.length; _i15++) { const u = _a15[_i15];
      if (u.kind !== 'champion') continue;
      const s = this.of(u);
      if (!(u.alive && has(u, '8020')) && s.abyssalInside.size === 0) continue; // round3 sim_alloc：没持有深渊面具、也没有残留的范围内目标 = 无事可做，不建 Set / 数组
      const want = (u.alive && has(u, '8020'))
        ? this.auraTargets(u, itemDv('8020', 'Radius', 700), 'enemyChamp')
        : [];
      const next = new Set(want.map(t => t.id));
      for (const t of want) {
        if (!s.abyssalInside.has(t.id)) this.emit({ u, id: '8020', key: 'aura', on: true, target: t });
      }
      for (const id of s.abyssalInside) {
        if (!next.has(id)) {
          const tgt = this.w.units.find(x => x.id === id);
          if (tgt) this.emit({ u, id: '8020', key: 'aura', on: false, target: tgt });
        }
      }
      s.abyssalInside = next;
    }
  }

  private tickSterakDecay(u: Unit, s: St, now: number, _dt: number) {
    for (const b of u.buffs) {
      if (b.kind !== 'shield' || b.data?.item !== '3053') continue;
      const decayAt = b.data?.decayAfter as number | undefined;
      if (decayAt == null || now < decayAt) continue;
      const left = Math.max(0, b.until - now);
      const span = Math.max(1e-6, b.until - decayAt);
      b.amount = s.sterakInit * (left / span);
    }
    pruneBuffs(u, b => b.kind !== 'shield' || b.amount > 0.5);
  }

  private tickKaenic(u: Unit, s: St, now: number, dt: number) {
    if (s.kaenicUntil <= now || s.kaenicHealLeft <= 0) return;
    const heal = Math.min(s.kaenicHealLeft, s.kaenicPerSec * dt);
    if (heal <= 0) return;
    s.kaenicHealLeft -= heal;
    const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal); this.w.restoreEvt(u, h0, u, 'spell');
  }

  private tickBanshee(u: Unit, s: St, now: number) {
    const sid = this.shieldId(u);
    if (!sid) return;
    if (!s.bansheeUp && s.bansheeCdUntil <= now) {
      s.bansheeUp = true;
      this.emit({ u, id: sid, key: 'spell_shield', on: true });
    }
  }

  /** 第 6 批每帧：灼烧、败魔护盾、时光之杖层数、升级回蓝、流水到期。 */
  private b6Tick(u: Unit, s: St, now: number, dt: number) {
    {
      let nc = 0;
      if (has(u, '2503')) for (const [tid, b] of s.burns) { if (b.until > now && this.w.units.some(x => x.id === tid && x.alive && (x.kind === 'champion' || isLargeMonster(x)))) nc++; }
      if (nc !== s.burnChamps) { s.burnChamps = nc; this.w.champStats(u, true); }
    }
    if (s.burns.size) {
      for (const [tid, b] of [...s.burns.entries()]) {
        const t = this.w.units.find(x => x.id === tid);
        if (!t || !t.alive) { s.burns.delete(tid); continue; }
        while (b.next <= now + 1e-6 && b.next <= b.until + 1e-6) {
          b.next += itemDv(b.id, 'TickFrequency', 0.5);
          const tf = itemDv(b.id, 'TickFrequency', 0.5);
          let per = 0;
          if (b.id === '2508') per = itemDv('2508', 'BurnFlatDamagePerSecond', 5); // wad：Burn 5/s
          else if (b.id === '2503') per = itemDv('2503', 'BurnFlatDamagePerSecond', 20) + itemDv('2503', 'APRatio', 0.02) * u.ap;
          else per = itemDv('6653', 'BurnPercentHealthDamage', 0.02) * t.maxHp;
          this.deal(u, t, per * tf, 'magic', b.id, 'burn_tick');
          if (!t.alive) break;
        }
        if (b.until <= now + 1e-6 && b.next > b.until + 1e-6) s.burns.delete(tid);
      }
    }
    if (has(u, '6657')) {
      if (!s.ownedSince) s.ownedSince = now;
      const n = Math.min(itemDv('6657', 'MaxStacks', 10), Math.floor((now - s.ownedSince) / itemDv('6657', 'SecondsPerStack', 60)));
      if (n !== s.rodStacks) { s.rodStacks = n; this.w.champStats(u, true); this.emit({ u, id: '6657', key: 'stack', amount: n, on: true }); }
    } else if (s.ownedSince) { s.ownedSince = 0; if (s.rodStacks) { s.rodStacks = 0; this.w.champStats(u, true); } }
    if (has(u, '3802')) {
      if (!s.lvSeen) s.lvSeen = u.level;
      if (u.level > s.lvSeen) {
        s.lvSeen = u.level;
        const dur = itemDv('3802', 'RestorationDuration', 3);
        s.mpLeft += u.maxMp * itemDv('3802', 'ManaRestorePercent', 0.2);
        s.mpPerSec = s.mpLeft / dur;
        this.emit({ u, id: '3802', key: 'levelup_mana', amount: s.mpLeft, on: true });
      }
      if (s.mpLeft > 0) {
        const add = Math.min(s.mpLeft, s.mpPerSec * dt);
        s.mpLeft -= add; u.mp = Math.min(u.maxMp, u.mp + add);
      }
    } else { s.lvSeen = 0; s.mpLeft = 0; }
    if (s.streamUntil && s.streamUntil <= now) { s.streamUntil = 0; this.w.champStats(u, true); }
  }

  /** 法术护盾：女妖面纱 3102 / 翠绿屏障 4632 / 夜之锋刃 3814 共用一套（不叠加）。 */
  private shieldId(u: Unit): string { return SHIELD_IDS.find(i => has(u, i)) ?? ''; }
  private shieldCd(id: string): number {
    return id === '4632' ? itemDv('4632', 'SpellShieldCooldown', 60) : itemDv(id, 'Cooldown', id === '3102' ? 40 : 30);
  }

  private tickFonBuff(u: Unit, s: St, now: number) {
    pruneBuffs(u, b => !(b.kind === 'ms' && b.data?.item === '4401'));
    if (s.fonUntil > now) this.w.addBuff(u, { kind: 'ms', amount: itemDv('4401', 'MoveSpeed', 0.06), until: s.fonUntil, src: u, data: { item: '4401' } });
  }

  private tickJakSho(u: Unit, s: St, now: number, dt: number) {
    if (!has(u, '6665')) { s.jakStacks = 0; s.jakAt = 0; return; }
    if (s.champCombatUntil <= now) { s.jakStacks = 0; s.jakAt = 0; return; }
    s.jakAt += dt;
    const cap = itemDv('6665', 'MaxStacks', 5);
    while (s.jakAt >= 1 && s.jakStacks < cap) {
      s.jakAt -= 1;
      s.jakStacks += 1;
      if (s.jakStacks >= cap) this.emit({ u, id: '6665', key: 'jaksho', amount: cap, on: true });
    }
  }

  private tickDeadMan(u: Unit, s: St, dt: number, moved: number) {
    const max = itemDv('3742', 'MaxStacks', 100);
    const dur = itemDv('3742', 'DurationToMaxStack', 4);
    const rate = dur > 0 ? max / dur : 0;
    if (moved > 1) s.dmStacks = Math.min(max, s.dmStacks + rate * dt);
    else s.dmStacks = Math.max(0, s.dmStacks - rate * dt); // 站住后衰减速率 wad 未写，按同样 4 秒掉光，标未核实
    void u;
  }

  private consumeDeadMan(u: Unit, t: Unit) {
    const s = this.of(u);
    if (s.dmStacks <= 0) return;
    const max = itemDv('3742', 'MaxStacks', 100);
    const dmg = (itemDv('3742', 'MaxStacksADRatio', 1) * u.baseAd + itemDv('3742', 'BonusDamagePerStack', 0.4) * max) * (s.dmStacks / max);
    this.deal(u, t, dmg, 'physical', '3742', 'momentum');
    s.dmStacks = 0;
  }

  private fonStack(u: Unit, n: number) {
    if (!has(u, '4401')) return;
    const s = this.of(u);
    const now = this.w.time;
    if (now < s.fonStackAt + itemDv('4401', 'StackRefreshTimer', 1)) return;
    s.fonStackAt = now;
    s.fonStacks = Math.min(itemDv('4401', 'MaxStacks', 8), s.fonStacks + n);
    if (s.fonStacks >= itemDv('4401', 'MaxStacks', 8)) {
      s.fonStacks = 0;
      s.fonUntil = now + itemDv('4401', 'BuffDuration', 7);
      this.emit({ u, id: '4401', key: 'force_of_nature', on: true });
    }
  }

  private tryFimbulShield(u: Unit) {
    const s = this.of(u);
    const now = this.w.time;
    if (s.fimbulCdUntil > now) return;
    s.fimbulCdUntil = now + itemDv('3121', 'Cooldown', 8);
    let amt = 100 + itemDv('3121', 'CurrentManaShieldRatio', 0.045) * u.mp;
    let near = 0;
    const r = 700; // 附近敌人判定距离 wad 没有，标未核实
    for (let _i16 = 0, _a16 = this.w.units; _i16 < _a16.length; _i16++) { const o = _a16[_i16];
      if (!o.alive || o.team === u.team || o.isStructure || o.kind === 'ward') continue;
      if (dhypot(o.x - u.x, o.z - u.z) <= r) near++;
    }
    if (near > 1) amt *= 1 + itemDv('3121', 'Multiplier', 0.8); // DD：附近多于 1 名敌人时护盾提升 80%
    this.w.addBuff(u, { kind: 'shield', amount: amt, until: now + itemDv('3121', 'ShieldDuration', 3), src: u, data: { item: '3121' } });
    this.emit({ u, id: '3121', key: 'fimbulwinter', amount: amt, on: true });
  }

  private baseArmorOf(u: Unit): number {
    if (!u.def) return 0;
    const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
    return s.armor + s.armorperlevel * f;
  }
  private baseMrOf(u: Unit): number {
    if (!u.def) return 0;
    const s = u.def.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1));
    return s.spellblock + s.spellblockperlevel * f;
  }

  // ---------------- 第 4 批：主动 / 分裂 / 冷却 ----------------
  onSpellCost(u: Unit, cost: number) {
    if (u.kind !== 'champion' || cost <= 0) return;
    if (has(u, '3803') || has(u, '6657')) {
      const id = has(u, '3803') ? '3803' : '6657';
      const heal = Math.min(itemDv(id, 'EternityMaxHealPerCast', 20), cost * itemDv(id, 'EternityHealthRestore', 0.25));
      const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + heal);
      if (u.hp > h0) this.w.restoreEvt(u, h0, u, 'spell');
    }
    const s = this.of(u);
    if (s.implementerUntil <= this.w.time) return;
    const extra = cost * itemDv('2522', 'ManaCostIncrease', 1);
    if (extra <= 0) return;
    u.mp = Math.max(0, u.mp - extra);
    this.emit({ u, id: '2522', key: 'mana_cost', amount: extra, on: true });
  }

  private activeCooldown(id: string): number {
    if (id === '2420') return 0; // 探索者的护臂：用完即毁，无冷却
    if (POTION_IDS.includes(id)) return CFG_COOLDOWN; // 第 5 批：药水 1 秒冷却（Wiki，非 wad，见 config/consumables.json）
    if (ELIXIR_IDS.includes(id)) return 0;
    const active = itemDv(id, 'ActiveCooldown', 0);
    if (active) return active;
    const cleanse = itemDv(id, 'CleanseCooldown', 0);
    if (id === '3222' && cleanse) return cleanse;
    return itemDv(id, 'Cooldown', 0);
  }

  private startCd(u: Unit, id: string, seconds: number) {
    let m = this.cd.get(u.id); if (!m) { m = new Map(); this.cd.set(u.id, m); }
    let mx = this.cdMax.get(u.id); if (!mx) { mx = new Map(); this.cdMax.set(u.id, mx); }
    m.set(id, seconds);
    mx.set(id, seconds);
  }

  private implementerAmp(u: Unit): number {
    // wad ManaCalc：15 + 0.5% 额外法力，再显示成百分比 → (15 + 0.5% 额外法力)%
    const bonusMp = Math.max(0, u.maxMp + this.bonusMp(u) - baseMpOf(u));
    return (15 + 0.004999999888241291 * bonusMp) * 0.009999999776482582;
  }

  private activate(u: Unit, id: string, at?: { x: number; z: number }): boolean {
    switch (id) {
      case '2003': case '2031': return this.cons.drink(u, id);
      case '2138': case '2139': case '2140': this.cons.drinkElixir(u, id); this.consumeItem(u, id); return true;
      case '2420': return this.actStasis(u, id, true);
      case '3157': return this.actStasis(u, id, false);
      case '3077': case '3074': case '6698': return this.actHydraSlash(u, id);
      case '3140': return this.actQss(u, id, false);
      case '3139': return this.actQss(u, id, true);
      case '2065': return this.actShurelya(u);
      case '2522': return this.actImplementer(u);
      case '3107': return this.actRedemption(u, at);
      case '3109': return this.actKnightsVow(u);
      case '3142': return this.actYoumuu(u);
      case '3143': return this.actRanduin(u);
      case '3146': return this.actGunblade(u);
      case '3152': return this.actRocketbelt(u);
      case '3190': return this.actLocket(u);
      case '3222': return this.actMikael(u);
      case '3748': return this.actTitanic(u);
      case '4003': case '4004': return this.actSoulAnchor(u, id);
      case '6631': return this.actStridebreaker(u);
      default: return false;
    }
  }

  private actStasis(u: Unit, id: string, consume: boolean): boolean {
    const dur = itemDv(id, 'Duration', 2.5);
    this.beginStasis(u, dur, id);
    if (consume) this.consumeItem(u, id);
    return true;
  }

  private beginStasis(u: Unit, dur: number, id: string) {
    const s = this.of(u);
    s.stasisUntil = this.w.time + dur;
    s.stasisId = id;
    s.stasisSetInvuln = !u.invuln;
    u.invuln = true;
    u.dash = null; u.windup = null; u.path = []; u.dest = null; u.target = null; u.pending = null;
    u.castLock = Math.max(u.castLock, dur);
    this.emit({ u, id, key: 'stasis', on: true, amount: dur });
  }

  private tickStasis(u: Unit, s: St, now: number) {
    if (s.stasisUntil <= 0) return;
    if (now < s.stasisUntil) {
      u.invuln = true;
      if (s.gaRevive) u.hp = 1; // 复活期间生命回复为 0（Wiki）
      u.castLock = Math.max(u.castLock, s.stasisUntil - now);
      u.dash = null; u.windup = null; u.path = []; u.dest = null; u.target = null;
      return;
    }
    this.emit({ u, id: s.stasisId || '3157', key: 'stasis', on: false });
    if (s.stasisSetInvuln && u.kind === 'champion') u.invuln = false;
    if (s.gaRevive) { // 守护天使复活：回复 50% 基础生命、100% 最大法力，冷却 300 秒从复活结束起算
      s.gaRevive = false;
      const heal = this.modifyHeal(u, baseHpOf(u) * b7('gaHealBaseHp', 0.5), null, 'spell'); // Wiki：复活回复算治疗，吃治疗修正
      u.hp = Math.min(u.maxHp, Math.max(1, u.hp) + heal); u.mp = u.maxMp;
      s.gaCdUntil = now + itemDv('3026', 'Cooldown', 300);
      this.emit({ u, id: '3026', key: 'rebirth', on: false, amount: heal });
    }
    s.stasisUntil = 0; s.stasisId = ''; s.stasisSetInvuln = false;
  }

  private consumeItem(u: Unit, id: string) {
    const idx = u.items.indexOf(id);
    if (idx < 0) return;
    u.items.splice(idx, 1);
    u.itemStats = zeroStats();
    for (const i of u.items) {
      const it = this.w.shop.find(s => s.id === i);
      if (it) addStats(u.itemStats, it.stats);
    }
    this.w.champStats(u, true);
    this.emit({ u, id, key: 'consumed', on: false });
  }

  private cleanseCc(u: Unit, id: string) {
    const drop = new Set(['stun', 'root', 'slow', 'asSlow', 'silence', 'blind']);
    const n0 = u.buffs.length;
    pruneBuffs(u, b => !drop.has(b.kind)); // 滞空 / 击飞保留
    this.emit({ u, id, key: 'cleanse', on: true, amount: n0 - u.buffs.length });
  }

  private actQss(u: Unit, id: string, mercurial: boolean): boolean {
    this.cleanseCc(u, id);
    if (mercurial) {
      this.w.addBuff(u, { kind: 'ms', amount: itemDv('3139', 'MoveSpeed', 0.5), until: this.w.time + itemDv('3139', 'MSDuration', 2), src: u, data: { item: id } });
    }
    return true;
  }

  private actShurelya(u: Unit): boolean {
    const r = itemDv('2065', 'ItemRange', 1000);
    const ms = itemDv('2065', 'ActiveMoveSpeed', 0.30);
    const dur = itemDv('2065', 'BuffDuration', 4);
    let n = 0;
    for (const t of this.alliesInRange(u, r, true)) {
      this.w.addBuff(t, { kind: 'ms', amount: ms, until: this.w.time + dur, src: u, data: { item: '2065' } });
      n++;
    }
    this.emit({ u, id: '2065', key: 'active', on: true, amount: n });
    return true;
  }

  private actImplementer(u: Unit): boolean {
    const dur = itemDv('2522', 'Duration', 8);
    this.of(u).implementerUntil = this.w.time + dur;
    this.emit({ u, id: '2522', key: 'active', on: true, amount: dur });
    return true;
  }

  private tickImplementer(u: Unit, s: St, now: number, dt: number) {
    if (s.implementerUntil <= now) return;
    // 基础技能冷却加快 CooldownTick（默认 0.30），只改 Q/W/E，大招是否加速标未核实
    const extra = itemDv('2522', 'CooldownTick', 0.30);
    for (let i = 0; i < 3; i++) {
      const sp = u.spells[i];
      if (sp && sp.cd > 0) sp.cd = Math.max(0, sp.cd - dt * extra);
    }
  }

  private actRedemption(u: Unit, at?: { x: number; z: number }): boolean {
    const delay = fb('redemptionDelay', 2.5); // 非 wad：客户端/DD 描述「2.5 秒后」
    let x = u.x, z = u.z;
    if (at) {
      // 地面点选：落点限制在 CastRange（wad 5500）以内，超出则沿方向截断
      const range = itemDv('3107', 'CastRange', 5500);
      const d = dhypot(at.x - u.x, at.z - u.z);
      const k = d > range ? range / d : 1;
      x = u.x + (at.x - u.x) * k; z = u.z + (at.z - u.z) * k;
    } else {
      // 电脑：没有点选时，落在 5500 内血量比例最低的友方英雄脚下（含自己）；找不到再退回旧逻辑
      let best: Unit | null = null, br = 2;
      for (let _i17 = 0, _a17 = this.w.units; _i17 < _a17.length; _i17++) { const a = _a17[_i17];
        if (!a.alive || a.kind !== 'champion' || a.team !== u.team || a.maxHp <= 0) continue;
        if (dhypot(a.x - u.x, a.z - u.z) > itemDv('3107', 'CastRange', 5500)) continue;
        const r = a.hp / a.maxHp; if (r < br) { br = r; best = a; }
      }
      if (best) { x = best.x; z = best.z; }
      else if (u.target && u.target.alive) { x = u.target.x; z = u.target.z; }
    }
    const r = itemDv('3107', 'AOESize', 550);
    this.pulses.push({ at: this.w.time + delay, x, z, r, src: u, id: '3107', kind: 'redemption' });
    this.emit({ u, id: '3107', key: 'cast', on: true, amount: delay });
    return true;
  }

  private tickPulses(now: number) {
    if (!this.pulses.length) return; // r3_rift_alloc：空表不新建两个数组
    const due = this.pulses.filter(p => p.at <= now);
    this.pulses = this.pulses.filter(p => p.at > now);
    for (const p of due) {
      if (p.kind === 'redemption') this.resolveRedemption(p);
    }
  }

  private resolveRedemption(p: PendingPulse) {
    const u = p.src;
    const heal = lerpLevel(u.level, itemDv('3107', 'HealMin', 150), itemDv('3107', 'HealMax', 350));
    const dim = itemDv('3107', 'DiminishedEffect', 0.5);
    const dimT = itemDv('3107', 'DiminishedTimer', 8);
    this.emit({ u, id: '3107', key: 'pulse', on: true, amount: heal });
    for (let _i18 = 0, _a18 = this.w.units; _i18 < _a18.length; _i18++) { const t = _a18[_i18];
      if (!t.alive || t.kind !== 'champion' || t.isStructure) continue;
      if (dhypot(t.x - p.x, t.z - p.z) > p.r) continue;
      const key = `${u.id}:${t.id}`;
      const reduced = (this.redemptionDim.get(key) ?? 0) > this.w.time;
      if (t.team === u.team) {
        const amt = heal * (reduced ? dim : 1);
        const h0 = t.hp; t.hp = Math.min(t.maxHp, t.hp + amt); this.w.restoreEvt(t, h0, u, 'spell');
        this.emit({ u, id: '3107', key: 'heal', target: t, amount: amt, on: true });
      } else {
        const amt = t.maxHp * itemDv('3107', 'DamageToChampions', 0.10) * (reduced ? dim : 1);
        this.deal(u, t, amt, 'true', '3107', 'pulse_dmg');
      }
      this.redemptionDim.set(key, this.w.time + dimT);
    }
  }

  private actKnightsVow(u: Unit): boolean {
    const r = itemDv('3109', 'TetherRange', 1250);
    const ally = this.allyChampInRange(u, r, true, true);
    if (!ally) return false;
    this.of(u).vowTarget = ally.id;
    this.emit({ u, id: '3109', key: 'vow', on: true, target: ally });
    return true;
  }

  private vowAlly(u: Unit): Unit | null {
    const id = this.of(u).vowTarget;
    if (!id) return null;
    const t = this.w.units.find(o => o.id === id && o.alive && o.kind === 'champion' && o.team === u.team) ?? null;
    return t;
  }

  private vowRedirect(src: Unit | null, t: Unit, dmg: number): number {
    if (dmg <= 0 || t.kind !== 'champion') return dmg;
    for (let _i19 = 0, _a19 = this.w.units; _i19 < _a19.length; _i19++) { const holder = _a19[_i19];
      if (holder.kind !== 'champion' || !holder.alive || holder === t || !has(holder, '3109')) continue;
      if (this.of(holder).vowTarget !== t.id) continue;
      if (dhypot(holder.x - t.x, holder.z - t.z) > itemDv('3109', 'TetherRange', 1250)) continue;
      if (holder.maxHp > 0 && holder.hp / holder.maxHp <= itemDv('3109', 'DamageRedirectionThreshold', 0.30)) continue;
      const share = dmg * itemDv('3109', 'DamageRedirection', 0.14);
      if (share <= 0) continue;
      dmg = Math.max(0, dmg - share);
      this.emit({ u: holder, id: '3109', key: 'redirect', target: t, amount: share, on: true });
      const from = src && src.alive ? src : t;
      this.deal(from, holder, share, 'true', '3109', 'redirect_taken');
    }
    return dmg;
  }

  private vowHeal(src: Unit, t: Unit, dmg: number) {
    if (dmg <= 0 || t.kind !== 'champion' || src.kind !== 'champion') return;
    for (let _i20 = 0, _a20 = this.w.units; _i20 < _a20.length; _i20++) { const holder = _a20[_i20];
      if (!has(holder, '3109') || !holder.alive) continue;
      if (this.of(holder).vowTarget !== src.id) continue;
      if (dhypot(holder.x - src.x, holder.z - src.z) > itemDv('3109', 'TetherRange', 1250)) continue;
      const amt = dmg * itemDv('3109', 'AllyHealingConversion', 0.12);
      if (amt <= 0) continue;
      const h0 = holder.hp; holder.hp = Math.min(holder.maxHp, holder.hp + amt); this.w.restoreEvt(holder, h0, holder, 'spell');
      this.emit({ u: holder, id: '3109', key: 'vow_heal', target: src, amount: amt, on: true });
    }
  }

  private actYoumuu(u: Unit): boolean {
    const dur = 6 * (isRanged(u) ? 0.6669999957084656 : 1); // wad Duration 计算式，远程 ×0.667
    const ms = (isRanged(u) ? itemDv('3142', 'RangedItemCalcValueB', 15) : itemDv('3142', 'MeleeItemCalcValueB', 20)) / 100;
    // 主动移速按百分比（默认 20/15，大乱斗 45/30）。脱战 BaseOOCMS 按平坦移速。约定标未核实。
    this.w.addBuff(u, { kind: 'ms', amount: ms, until: this.w.time + dur, src: u, data: { item: '3142' } });
    this.of(u).youmuuUntil = this.w.time + dur;
    this.emit({ u, id: '3142', key: 'active', on: true, amount: ms });
    return true;
  }

  private actRanduin(u: Unit): boolean {
    const r = itemDv('3143', 'Radius', 500);
    const slow = itemDv('3143', 'SlowAmount', 0.70);
    const dur = itemDv('3143', 'SlowDuration', 2);
    let n = 0;
    for (const t of this.enemiesInRange(u, r, false)) {
      this.w.addBuff(t, { kind: 'slow', amount: slow, until: this.w.time + dur, src: u, data: { item: '3143' } });
      n++;
    }
    this.emit({ u, id: '3143', key: 'active', on: true, amount: n });
    return true;
  }

  private actGunblade(u: Unit): boolean {
    const t = this.enemyChampInRange(u, fb('gunbladeRange', 700), true);
    if (!t) return false;
    const dmg = lerpLevel(u.level, 175, 253) + 0.30 * u.ap;
    this.deal(u, t, dmg, 'magic', '3146', 'active');
    this.w.addBuff(t, { kind: 'slow', amount: itemDv('3146', 'SlowAmount', 0.25), until: this.w.time + itemDv('3146', 'SlowDuration', 1.5), src: u, data: { item: '3146' } });
    return true;
  }

  private actRocketbelt(u: Unit): boolean {
    const dist = fb('rocketbeltDash', 275);
    const speed = fb('rocketbeltDashSpeed', 1400);
    let ang = u.face;
    if (!u.controlled && u.target && u.target.alive) ang = datan2(u.target.x - u.x, u.target.z - u.z);
    const tx = u.x + dsin(ang) * dist, tz = u.z + dcos(ang) * dist;
    const i = this.w.nav.nearestWalkable(tx, tz);
    const dest = i >= 0 ? this.w.nav.center(i) : [tx, tz] as [number, number];
    const fire = () => this.rocketbeltBolts(u, dest[0], dest[1]);
    u.face = ang;
    u.dash = { tx: dest[0], tz: dest[1], speed, done: fire };
    u.path = []; u.dest = null;
    this.emit({ u, id: '3152', key: 'dash', on: true, amount: dist });
    return true;
  }

  private rocketbeltBolts(u: Unit, x: number, z: number) {
    const dmg = itemDv('3152', 'BaseDamage', 135) + itemDv('3152', 'APRatio', 0.15) * u.ap;
    const r = fb('rocketbeltBoltRange', 700);
    for (let _i21 = 0, _a21 = this.w.units; _i21 < _a21.length; _i21++) { const t = _a21[_i21];
      if (!t.alive || t.team === u.team || t.isStructure || t.kind === 'ward') continue;
      if (dhypot(t.x - x, t.z - z) > r) continue;
      this.deal(u, t, dmg, 'magic', '3152', 'firebolt');
    }
  }

  private actLocket(u: Unit): boolean {
    const r = itemDv('3190', 'ShieldRange', 850);
    const dur = itemDv('3190', 'ShieldDuration', 2.5);
    const base = bpValue(u.level, 290, [{ level: 9, per: 7 }]);
    const dimMul = itemDv('3190', 'DiminishedEffectMulitplier', 0.25);
    const dimT = itemDv('3190', 'DiminishedTimer', 20);
    let n = 0;
    for (const t of this.alliesInRange(u, r, true)) {
      const key = `${u.id}:${t.id}`;
      const reduced = (this.locketDim.get(key) ?? 0) > this.w.time;
      const amt = base * (reduced ? dimMul : 1);
      this.w.addBuff(t, { kind: 'shield', amount: amt, until: this.w.time + dur, src: u, data: { item: '3190', decayAfter: this.w.time, locketInit: amt } });
      const got = t.buffs.find(b => b.kind === 'shield' && b.data?.item === '3190');
      if (got) this.of(t).locketInit.set(u.id, got.amount);
      this.locketDim.set(key, this.w.time + dimT);
      n++;
    }
    this.emit({ u, id: '3190', key: 'active', on: true, amount: n });
    return true;
  }

  private tickLocketDecay(u: Unit, _s: St, now: number) {
    for (const b of u.buffs) {
      if (b.kind !== 'shield' || b.data?.item !== '3190') continue;
      const decayAt = b.data?.decayAfter as number | undefined;
      if (decayAt == null || now < decayAt) continue;
      const init = (b.data?.locketInit as number) ?? b.amount;
      const left = Math.max(0, b.until - now);
      const span = Math.max(1e-6, b.until - decayAt);
      b.amount = init * (left / span);
    }
    pruneBuffs(u, b => b.kind !== 'shield' || b.amount > 0.5);
  }

  private actMikael(u: Unit): boolean {
    const r = fb('mikaelRange', 650);
    const ally = this.ccedAlly(u, r) ?? this.allyChampInRange(u, r, true, true);
    if (!ally) return false;
    this.cleanseCc(ally, '3222');
    const heal = lerpLevel(u.level, itemDv('3222', 'HealAmountMin', 100), itemDv('3222', 'HealAmountMax', 250));
    const h0 = ally.hp; ally.hp = Math.min(ally.maxHp, ally.hp + heal); this.w.restoreEvt(ally, h0, u, 'spell');
    this.emit({ u, id: '3222', key: 'active', target: ally, amount: heal, on: true });
    return true;
  }

  private actTitanic(u: Unit): boolean {
    this.of(u).titanicArmed = true;
    this.emit({ u, id: '3748', key: 'armed', on: true });
    return true;
  }

  private actSoulAnchor(u: Unit, id: string): boolean {
    const s = this.of(u);
    s.soulUntil = this.w.time + itemDv(id, 'Duration', 4);
    s.soulId = id;
    s.soulX = u.x; s.soulZ = u.z;
    this.emit({ u, id, key: 'mark', on: true, amount: itemDv(id, 'Duration', 4) });
    return true;
  }

  private tickSoul(u: Unit, s: St, now: number) {
    if (s.soulUntil <= 0) return;
    if (!u.alive) { s.soulUntil = 0; s.soulId = ''; return; } // 死亡取消召回，标未核实
    if (now < s.soulUntil) return;
    this.doSoulReturn(u, s);
  }

  private doSoulReturn(u: Unit, s: St) {
    if (s.soulUntil <= 0) return;
    const i = this.w.nav.nearestWalkable(s.soulX, s.soulZ);
    const p = i >= 0 ? this.w.nav.center(i) : [s.soulX, s.soulZ] as [number, number];
    u.x = u.px = p[0]; u.z = u.pz = p[1];
    u.path = []; u.dest = null; u.dash = null;
    this.emit({ u, id: s.soulId || '4003', key: 'return', on: true });
    s.soulUntil = 0; s.soulId = '';
  }

  private actStridebreaker(u: Unit): boolean {
    const r = itemDv('6631', 'CleaveRadius', 450);
    const dmg = itemDv('6631', 'ADRatio', 0.80) * u.ad;
    const slow = Math.abs(itemDv('6631', 'MSSlow', -0.35));
    const slowDur = itemDv('6631', 'Duration', 3);
    for (const t of this.enemiesInRange(u, r, false)) {
      this.deal(u, t, dmg, 'physical', '6631', 'active');
      this.w.addBuff(t, { kind: 'slow', amount: slow, until: this.w.time + slowDur, src: u, data: { item: '6631' } });
    }
    const ms = itemDv('6631', 'ActiveMS', 0.35);
    const msDur = itemDv('6631', 'MoveSpeedDuration', 2);
    const s = this.of(u);
    s.strideUntil = this.w.time + msDur;
    s.strideDecayAt = this.w.time;
    s.strideMs = ms;
    this.w.addBuff(u, { kind: 'ms', amount: ms, until: s.strideUntil, src: u, data: { item: '6631' } });
    this.emit({ u, id: '6631', key: 'active', on: true, amount: dmg });
    return true;
  }

  private tickStrideMs(u: Unit, s: St, now: number) {
    pruneBuffs(u, b => !(b.kind === 'ms' && b.data?.item === '6631'));
    if (s.strideUntil <= now) { s.strideMs = 0; return; }
    const span = Math.max(1e-6, s.strideUntil - s.strideDecayAt);
    const amt = s.strideMs * Math.max(0, (s.strideUntil - now) / span);
    if (amt > 0) this.w.addBuff(u, { kind: 'ms', amount: amt, until: s.strideUntil, src: u, data: { item: '6631' } });
  }

  private actHydraSlash(u: Unit, id: string): boolean {
    const r = itemDv(id, 'Radius', itemDv(id, 'ActiveRadius', 450));
    let ratio = itemDv(id, 'ActiveADRatio', 0);
    if (id === '6698') ratio = 0.80; // SlashDamageBase / Max 都是 0.80×AD；HealthThreshold 无对应更高计算，不用作斩杀
    const dmg = ratio * u.ad;
    let dealt = 0;
    for (const t of this.enemiesInRange(u, r, false)) {
      const got = this.deal(u, t, dmg, 'physical', id, 'active');
      dealt += got;
    }
    if (id === '3074' && dealt > 0 && u.lifesteal) {
      const vamp = dealt * u.lifesteal * itemDv('3074', 'VampAmp', 1);
      const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + vamp); this.w.restoreEvt(u, h0, u, 'lifesteal');
    }
    if (dealt <= 0) this.emit({ u, id, key: 'active', on: true, amount: dmg }); // 范围内没人时 deal 不会发事件，补一条
    return true;
  }

  private hydraOnHit(u: Unit, t: Unit) {
    if (has(u, '3748')) { this.titanicOnHit(u, t); return; } // Unique Cleave：有泰坦只用泰坦
    const id = HYDRA_IDS.find(i => has(u, i));
    if (!id) return;
    const r = id === '6631' ? itemDv('6631', 'PassiveRadius', 350) : itemDv(id, 'CleaveRadius', 350);
    const ratio = isRanged(u) ? 0.20 : 0.40;
    const cap = itemDv(id, 'MaxProcPerAuto', 10);
    let n = 0;
    let dealt = 0;
    for (let _i22 = 0, _a22 = this.w.units; _i22 < _a22.length; _i22++) { const o = _a22[_i22];
      if (!o.alive || o === t || o.team === u.team || o.isStructure || o.kind === 'ward') continue;
      if (dhypot(o.x - u.x, o.z - u.z) > r) continue;
      dealt += this.deal(u, o, u.ad * ratio, 'physical', id, 'cleave');
      n++;
      if (n >= cap) break;
    }
    if (id === '3074' && dealt > 0 && u.lifesteal) {
      const vamp = dealt * u.lifesteal * itemDv('3074', 'VampAmp', 1);
      const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + vamp); this.w.restoreEvt(u, h0, u, 'lifesteal');
    }
  }

  private titanicOnHit(u: Unit, t: Unit) {
    const s = this.of(u);
    const armed = s.titanicArmed;
    s.titanicArmed = false;
    const mul = isRanged(u) ? itemDv('3748', 'RangedEffectiveness', 0.5) : 1;
    const pRatio = armed ? itemDv('3748', 'ActivePrimaryTargetHPRatio', 0.04) : itemDv('3748', 'PrimaryTargetHPRatio', 0.01);
    const sRatio = armed ? itemDv('3748', 'ActiveSplashHPRatio', 0.09) : itemDv('3748', 'SplashHPRatio', 0.03);
    this.deal(u, t, u.maxHp * pRatio * mul, 'physical', '3748', armed ? 'active_primary' : 'cleave_primary');
    const r = fb('titanicSplashRadius', 350);
    const cap = itemDv('3748', 'MaxProcPerAuto', 10);
    const vx = t.x - u.x, vz = t.z - u.z, vlen = dhypot(vx, vz) || 1;
    let n = 0;
    for (let _i23 = 0, _a23 = this.w.units; _i23 < _a23.length; _i23++) { const o = _a23[_i23];
      if (!o.alive || o === t || o.team === u.team || o.isStructure || o.kind === 'ward') continue;
      if (dhypot(o.x - t.x, o.z - t.z) > r) continue;
      const dx = o.x - u.x, dz = o.z - u.z;
      if ((dx * vx + dz * vz) / vlen < vlen) continue; // 目标背后
      this.deal(u, o, u.maxHp * sRatio * mul, 'physical', '3748', armed ? 'active_splash' : 'cleave_splash');
      n++;
      if (n >= cap) break;
    }
    if (armed) this.emit({ u, id: '3748', key: 'active_cleave', target: t, on: true });
  }

  private enemiesInRange(u: Unit, r: number, champsOnly: boolean): Unit[] {
    const out: Unit[] = [];
    for (let _i24 = 0, _a24 = this.w.units; _i24 < _a24.length; _i24++) { const t = _a24[_i24];
      if (!t.alive || t.team === u.team || t.isStructure || t.kind === 'ward') continue;
      if (champsOnly && t.kind !== 'champion') continue;
      if (dhypot(t.x - u.x, t.z - u.z) <= r) out.push(t);
    }
    return out;
  }

  private alliesInRange(u: Unit, r: number, includeSelf: boolean): Unit[] {
    const out: Unit[] = [];
    for (let _i25 = 0, _a25 = this.w.units; _i25 < _a25.length; _i25++) { const t = _a25[_i25];
      if (!t.alive || t.kind !== 'champion' || t.team !== u.team) continue;
      if (!includeSelf && t === u) continue;
      if (dhypot(t.x - u.x, t.z - u.z) <= r) out.push(t);
    }
    return out;
  }

  private allyChampInRange(u: Unit, r: number, preferTarget: boolean, excludeSelf: boolean): Unit | null {
    if (preferTarget && u.target && u.target.alive && u.target.kind === 'champion' && u.target.team === u.team) {
      if (!excludeSelf || u.target !== u) {
        if (dhypot(u.target.x - u.x, u.target.z - u.z) <= r) return u.target;
      }
    }
    let best: Unit | null = null, bd = 1e9;
    for (const t of this.alliesInRange(u, r, !excludeSelf)) {
      if (t === u && excludeSelf) continue;
      const d = dhypot(t.x - u.x, t.z - u.z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  private enemyChampInRange(u: Unit, r: number, preferTarget: boolean): Unit | null {
    if (preferTarget && u.target && u.target.alive && u.target.kind === 'champion' && u.target.team !== u.team && !u.target.isStructure) {
      if (dhypot(u.target.x - u.x, u.target.z - u.z) <= r) return u.target;
    }
    let best: Unit | null = null, bd = 1e9;
    for (const t of this.enemiesInRange(u, r, true)) {
      const d = dhypot(t.x - u.x, t.z - u.z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  private ccedAlly(u: Unit, r: number): Unit | null {
    const kinds = new Set(['stun', 'root', 'silence', 'blind', 'slow', 'asSlow']);
    let best: Unit | null = null, bd = 1e9;
    for (const t of this.alliesInRange(u, r, false)) {
      if (!t.buffs.some(b => kinds.has(b.kind))) continue;
      const d = dhypot(t.x - u.x, t.z - u.z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }


}
