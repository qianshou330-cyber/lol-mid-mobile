/**
 * 游戏逻辑层 · 规则数据（纯数据，不 import three）。
 * 来源：assets_riot/public/riot/rules/（tools/data/extract_rules.py 从 map12.bin + CommunityDragon 提取，不进 git）
 *      + Data Dragon（英雄基础属性/成长、技能冷却/耗蓝、装备）+ config/spells.json（数据驱动技能表，进 git，只存引用和简化常量）。
 */
import spellsCfg from '../../../config/spells.json';
import { mergeSummonerRules } from './summoners'; // gap 召唤师技能 B1
import aramSpellOv from '../../../config/aram_spell_overrides.json';
import type { ChampionData } from '../../data/ddragon';

export interface UnitRecord {
  hp: number; hpRegen: number; ad: number; armor: number; mr: number; moveSpeed: number; range: number;
  attackSpeed: number; attackSpeedRatio: number; attackCastTime: number | null; attackCastOffset: number;
  gold: number; xp: number; radius: number; healthBarHeight: number; selectionHeight: number; tags: string;
  /** M5.2：建筑被摧毁时给敌方全体的金币（globalGoldGivenOnDeath，峡谷塔/泉水塔） */
  globalGold?: number;
  /** M5.3 野怪：经验/金币半径（-1 = 只给击杀者）、每级成长（史诗野怪）、索敌范围 */
  xpRadius?: number; goldRadius?: number; hpPerLevel?: number; adPerLevel?: number; armorPerLevel?: number; mrPerLevel?: number; acquisition?: number | null;
}
export interface MinionUpgrade { HPUpgrade?: number; HPUpgradeLate?: number; DamageUpgrade?: number; DamageUpgradeLate?: number; ArmorUpgrade?: number; MagicResistance?: number; HpMaxBonus?: number; DamageMax?: number; GoldMax?: number }
export interface MapRules {
  /** M5.2：'classic' = 峡谷（map11.bin Modes/CLASSIC）；缺省 = 大乱斗 */
  mode?: string;
  /** 开局经验（峡谷 0 级起；大乱斗缺省用 ASSUME.startXp） */
  startXp?: number;
  /** 峡谷兵线路径（base_srx.materials.bin MinionPath_Top/Mid/Bot，蓝方 → 红方）和兵营位置 */
  lanes?: Record<string, number[][]>;
  barracksPos?: { team: number; lane: string; position: number[] }[];
  constants: Record<string, number>;
  killGold: { base: number; firstBlood: number; assistWindow: number; baseByLevel?: number[] };
  deathTimes: { mTimeDeadPerLevel: number[]; mScalingStartTime: number; mScalingIncrementTime: number; mScalingPercentIncrease: number; mScalingPercentCap: number; mScalingPoints?: { mStartTime: number; mPercentIncrease: number }[] };
  xpCurve: { mExperienceRequiredPerLevel: number[]; mExperienceGrantedForKillPerLevel: number[] };
  respawn: { Team: number; FirstSpawnPositionOffset: number[] }[];
  barracks: {
    InitialSpawnTimeSecs: number; WaveSpawnIntervalSecs: number; MinionSpawnIntervalSecs: number; UpgradeIntervalSecs: number; UpgradesBeforeLateGameScaling: number;
    MoveSpeedIncreaseInitialDelaySecs: number; MoveSpeedIncreaseIntervalSecs: number; MoveSpeedIncreaseIncrement: number; MoveSpeedIncreaseMaxTimes: number;
    ExpRadius: number; goldRadius: number;
    units: { type: string; upgrade: MinionUpgrade; count?: number; timed?: { start: number; counts: number[] }[]; perInhibitorDown?: number[] }[];
  };
  units: Record<string, UnitRecord>;
  /** M5.3 峡谷野区（tools/data/extract_jungle_map11.py） */
  jungle?: import('./jungle').JungleRules;
  /** M5.3b 召唤师技能 / 打野宠物原版读数（tools/data/extract_summoners.py → rules/summoners.json，loadMapRules 在峡谷时并入） */
  summoners?: import('./summoners').SummonersRules;
  /** gaps B9：元素峡谷地形导航变化（/riot/map/map11/srx/navdelta.json，缺失 = 只记状态不改导航） */
  riftTerrain?: import('./riftTerrain').RiftTerrainRules;
}
export interface SpellRule {
  path: string; cooldown: number[] | null; mana: number[] | null; castRange: number[] | null; castRadius: number[] | null; castConeAngle: number | null;
  missileSpeed: number | null; castTime: number | null; lineWidth: number | null; targeting: string | null; dataValues: Record<string, number[]>;
  /** 大乱斗 DataValuesModeOverride.ARAM（提取自英雄 bin）。峡谷加载时不要合并。 */
  dataValuesModeOverride?: { ARAM?: Record<string, number[]> };
  /**
   * 来自英雄 bin 的 `{f9c2333e}.ARAM`。正式字段名未破解；结构是 mode → SpellEffectAmount（7 个秒数），按冷却覆盖使用。
   * 只在大乱斗合并进 cooldown。
   */
  cooldownModeOverride?: { ARAM?: number[] };
  /** applyAramChampRules 之后为 true：spellInfo 优先用已合并的规则冷却，避免被 Data Dragon 盖掉。原始规则文件里没有这个字段。 */
  cooldownFromAramOverride?: boolean;
}
export interface ChampRules { record: UnitRecord; spells: Record<string, SpellRule>; basicAttack: { castTime: number | null; missileSpeed: number } }

export type Num = number | string;
export interface VfxSprite { tex: string; size?: number; life?: number; trail?: string; count?: number; spin?: number; speed?: number; color?: string; intensity?: number; frames?: [number, number];
  /** polish：混合方式（缺省读 config/vfx_tex.json，由原版 blendMode 推出）、序列帧播放（random/life/每秒帧数）、暗底衬强度（加色粒子在雪地上的对比度，0=关） */
  blend?: 'add' | 'alpha' | 'premul'; anim?: 'random' | 'life' | number; under?: number }
export interface SpellOn {
  /** gameplay1 B10：多次打击（易 Q）：区域内最多 count 个不同敌人各吃一次；目标不足时余下打击落在首目标、伤害 ×repeatMul */
  strikes?: { count: Num; repeatMul: Num };
  damage?: { type: 'physical' | 'magic' | 'true'; base?: Num; ap?: Num; ad?: Num; adScale?: number; bonusAd?: Num; armor?: Num; innerPct?: Num; innerScale?: number; minionBase?: Num; falloff?: Num; minPct?: Num;
    /** M4：按目标生命百分比加伤（0~1 或百分数），maxHp=最大生命，missingHp=已损失生命，curHp=当前生命；scale 用于数据是百分数时缩放 */
    targetMaxHp?: Num; targetMissingHp?: Num; targetCurHp?: Num; hpScale?: number; selfMaxHp?: Num;
    /** gameplay1 B10：按目标已损失生命比例增伤，×(1 + 损失比例×missingHpAmp)（李青 Q2） */ missingHpAmp?: Num;
    /** gameplay1 B10：按德莱厄斯出血层数增伤，×(1 + 层数×perBleedStack)（德莱厄斯 R） */ perBleedStack?: Num };
  cc?: { type: 'stun' | 'slow' | 'knockup' | 'attackSlow' | 'root' | 'silence' | 'blind'; amount?: Num; amountScale?: number; duration: Num; maxDuration?: Num; byDistance?: number };
  splash?: { radius: Num; damagePct: number; cc?: SpellOn['cc'] };
  shield?: { base: Num; ap?: Num; duration: Num };
  moveSpeed?: { pct: Num; duration: Num; scale?: number };
  attackSpeed?: { pct: Num; duration: Num; scale?: number };
  healMissingPct?: { pct: Num; scale?: number; perChampion?: boolean; cap?: Num };
  nextAttack?: { adMult: Num; cc?: SpellOn['cc']; base?: Num };
  empowerAttacks?: { base: Num; ap?: Num; armor?: Num; duration: Num; splash?: Num; ad?: Num; type?: 'physical' | 'magic' | 'true'; targetMaxHp?: Num; hpScale?: number; stack?: boolean };
  /** M4：减伤（百分比，取最大值），盖伦 W / 布隆 E / 易 W */
  damageReduction?: { pct: Num; duration: Num; scale?: number };
  /** M4：治疗（施法者或友方英雄）；missingPct = 额外按已损失生命百分比 */
  heal?: { base: Num; ap?: Num; missingPct?: Num; scale?: number };
  /** M4：击退（远离施法者 distance）；stunIfWall = 撞墙时眩晕秒数（薇恩 E） */
  knockback?: { distance: Num; stunIfWall?: Num };
  /** M4：命中后施法者冲到目标身边（阿木木 Q、李青 Q 二段的简化） */
  dashToTarget?: { speed?: number };
  pull?: { distance: number };
  reveal?: { radius: Num; duration: Num; scale?: number };
  refundAll?: Num;
}
export interface SpellCfg {
  kind: 'projectile' | 'area' | 'cone' | 'dash' | 'buff' | 'volley' | 'wall';
  /** gameplay1 B10：原版为纯被动的技能（提莫 E），不能主动施放，效果在 passives.ts */
  passiveOnly?: boolean;
  /** gameplay1 B10：直线飞弹到最远处后折返施法者，回程再结算一次 on（伤害类型改为 returnType，阿狸 Q 回程真伤） */
  returns?: { type: 'true' | 'magic' | 'physical' };
  /** gameplay1 B10：多段施放（阿狸 R）：第一次施放后 window 秒内可再放到共 count 次、每段间隔 gap 秒、再放不耗蓝；用完或窗口结束才进完整冷却（推测，未核实） */
  multiCast?: { count: Num; window: Num; gap: Num };
  /** gameplay1 B10：叠层变形（亚索 Q）：本技能第一次命中非建筑敌人叠 1 层（duration 秒），满 count 层时下一次施放改用 alt（旋风） */
  stacked?: { count: Num; duration: Num; alt: SpellCfg };
  /** gameplay1 B10：只能对被击飞的英雄施放（亚索 R） */
  needsAirborne?: boolean;
  /** gameplay1 B10：需满层才能施放（艾希 Q：SpellState.stk 由 passives 普攻叠），施放清层并记 buffUntil = now + duration */
  needStacks?: { count: Num; duration: Num };
  /** gameplay1 B10：生命消耗（索拉卡 W）：施放扣 pct×最大生命；生命比例 ≤ min 时不能放 */
  hpCost?: { pct: Num; min: Num };
  /** gameplay1 B10：本技能击杀英雄后冷却清零（德莱厄斯 R 斩杀重置） */
  resetOnKill?: boolean;
  /** gameplay1 B10：开关技（阿木木 W）：打开后每 interval 秒在自身结算一次本技能（area/self）并扣一次技能消耗（DDragon cost，按每秒）；再按关闭；蓝不够 / 死亡自动关；AI 附近 offRange 内没有敌方英雄时关 */
  toggle?: { interval: Num; offRange?: number };
  /** gameplay1 B10：换形态（金克丝 Q）：施放只翻转 SpellState.on，不结算、不耗蓝（消耗在 passives 里按发扣） */
  swap?: boolean;
  /** gameplay1 B10：命中标记 + 再按（李青 Q1→Q2）：第一次命中非建筑敌人后 window 秒内再按冲向该目标并结算 on */
  markRecast?: { window: Num; dashSpeed: Num; on: SpellOn };
  hitRecast?: { window: Num; on: SpellOn }; // gameplay1 B10 李青 E1→E2
  tether?: { range: Num }; // gameplay1 B10 莫甘娜 R 拴绳（用在 also 上）
  coneRange?: Num; // gameplay1 B10 cone 自带半径
  target?: 'unit' | 'location' | 'direction' | 'self' | 'nearestEnemy';
  range?: Num; radius?: Num; innerRadius?: number; width?: Num; speed?: Num; angle?: Num; angleScale?: number; /** round3 P2（spec §10-17）：volley 每两支相邻箭之间的固定角度间隔（度）；配了它时扇面全角 = (count − 1) × angleStep，angle 不再使用（艾希 W = 5，wad） */ angleStep?: number; count?: Num; delay?: number;
  stopAt?: 'any' | 'champion'; pierce?: boolean; /** round3：also 带 delay 时，朝向取施法瞬间的方向、起点取执行瞬间施法者位置（瑟庄妮 W 第二段，Wiki：沿同方向、从施法结束时的位置打出） */ keepDir?: boolean; blink?: boolean; unitTypes?: 'champion';
  ai?: string; aiRange?: number;
  on?: SpellOn; then?: SpellCfg;
  /** M4 扩展（旧 5 人不用，行为不变）：
   *  self = 施放时对施法者生效的效果（治疗/加速/攻速等，与主效果同时）；also = 同时再执行一个技能（如凯特琳 E 后跳）；
   *  repeat = 重复执行 count 次、间隔 interval 秒（持续伤害/引导/连射）；allies = buff 作用到半径内友方英雄（allyPick:'lowest' 只给血量最低的一名、不含自己）；
   *  trap = 地面陷阱（arm 秒后生效，duration 秒内有敌人进入 trigger 半径就触发 on）；backward = dash 反方向（后跳）；noFace = 施放不转身 */
  self?: SpellOn; also?: SpellCfg; repeat?: { count: Num; interval: Num }; allies?: Num; allyPick?: 'lowest' | 'lowestAny';
  /** M4：cooldown 覆盖冷却（被动类技能 DDragon 冷却为 0 时用）；lock = 施放后锁定时长（引导类）；wall = 风墙（length 宽、duration 秒，挡敌方弹道） */
  cooldown?: Num; lock?: Num; length?: Num; duration?: Num;
  trap?: { duration: Num; trigger?: Num; arm?: Num; /** gameplay1 B10：同时存在上限 / 持续时间单位换算（提莫 MushroomDuration 是分钟，推测） */ max?: Num; durationScale?: number }; backward?: boolean; dashRange?: Num;
  /** 施法者死后，已经放出的区域/持续地面效果是否仍结算。未写时：延迟范围要人活着才引爆，陷阱默认仍触发。依据见 M5/timerfix README。 */
  persistAfterDeath?: boolean;
  /** 区域落地后可再按同一技能提前引爆（拉克丝 E）；duration = 自动引爆窗口。冷却在第一次施放时已走。 */
  recast?: { duration: Num };
  vfx?: Record<string, VfxSprite>;
}
export interface ChampSpells { basicAttack?: { projectile?: VfxSprite }; Q?: SpellCfg; W?: SpellCfg; E?: SpellCfg; R?: SpellCfg; /** 大乱斗平衡系数：造成/承受伤害倍率（原版 ARAM 也是这样逐英雄修正） */ aram?: { dealt?: number; taken?: number } }
export const SPELLS = spellsCfg as unknown as Record<string, ChampSpells> & { _shared: Record<string, any> };
export const SHARED_VFX = (spellsCfg as any)._shared as Record<string, any>;

type RiftTerrainRulesT = import('./riftTerrain').RiftTerrainRules;
const RULES = '/riot/rules';
async function json<T>(url: string): Promise<T> { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
export const loadMapRules = async (id = 'map12') => {
  const r = await json<MapRules>(`${RULES}/${id}.json`);
  if (r.mode === 'classic') r.summoners = await json<NonNullable<MapRules['summoners']>>(`${RULES}/summoners.json`).catch(e => (console.warn('summoners.json', e), undefined)); // M5.3b：只有峡谷带召唤师技能
  // gap 召唤师技能 B1：两张图都并入 B0 导出的 8 个技能（rules/summoners_ext.json）。大乱斗只有开局参数装配非空时 World 才建 Summoners，所以只加载规则不改模拟
  const ext = await json<Parameters<typeof mergeSummonerRules>[1]>(`${RULES}/summoners_ext.json`).catch(e => (console.warn('summoners_ext.json', e), undefined));
  r.summoners = mergeSummonerRules(r.summoners, ext);
  if (r.mode === 'classic') r.riftTerrain = { navdelta: await json<NonNullable<RiftTerrainRulesT['navdelta']>>(`/riot/map/${id}/srx/navdelta.json`).catch(e => (console.warn('navdelta.json', e), undefined)) }; // gaps B9
  return r;
};
export const loadChampRules = (id: string) => json<ChampRules>(`${RULES}/champions/${id}.json`);

/** 英雄定义：Data Dragon（属性成长 / 冷却 / 耗蓝 / 图标）+ CDragon 规则（技能数值、普攻前摇）+ 技能表 */
export interface ChampDef { id: string; key: string; name: string; dd: ChampionData; rules: ChampRules; spells: ChampSpells; ranged: boolean; skinRed: number }
export const SLOTS = ['Q', 'W', 'E', 'R'] as const;

/** 把 ARAM 模式覆盖合并进一份规则拷贝（不改原对象）。峡谷请不要调用。
 *  优先用规则 json 里 extract_rules 写出的字段；若本地规则尚未重提，则用进 git 的 config/aram_spell_overrides.json。 */
export function applyAramChampRules(rules: ChampRules, champId?: string): ChampRules {
  const file = champId ? (aramSpellOv as { champions?: Record<string, Record<string, { dataValues?: Record<string, number[]>; cooldown?: number[] }>> }).champions?.[champId] : undefined;
  let changed = false;
  const spells: Record<string, SpellRule> = {};
  for (const [slot, rule] of Object.entries(rules.spells)) {
    const cd = rule.cooldownModeOverride?.ARAM ?? file?.[slot]?.cooldown;
    const dv = rule.dataValuesModeOverride?.ARAM ?? file?.[slot]?.dataValues;
    if (!cd && !dv) { spells[slot] = rule; continue; }
    changed = true;
    spells[slot] = {
      ...rule,
      cooldown: cd ?? rule.cooldown,
      dataValues: dv ? { ...rule.dataValues, ...dv } : rule.dataValues,
      cooldownFromAramOverride: !!cd,
    };
  }
  return changed ? { ...rules, spells } : rules;
}

/** 大乱斗用的 ChampDef 拷贝；无覆盖时返回原对象。 */
export function applyAramChampDef(def: ChampDef): ChampDef {
  const rules = applyAramChampRules(def.rules, def.id);
  return rules === def.rules ? def : { ...def, rules };
}
export type Slot = (typeof SLOTS)[number];

/** 取值：数字原样；字符串 = 技能 DataValues 名（按等级下标，0 级占位）或规则字段名（castRange/castRadius/lineWidth/castConeAngle/missileSpeed） */
export function val(v: Num | undefined, rule: SpellRule | undefined, rank: number, dflt = 0): number {
  if (v === undefined) return dflt;
  if (typeof v === 'number') return v;
  if (!rule) return dflt;
  const dv = rule.dataValues?.[v];
  if (dv) return dv[Math.min(rank, dv.length - 1)] ?? dflt;
  const f = (rule as any)[v];
  if (Array.isArray(f)) return f[Math.min(rank, f.length - 1)] ?? dflt;
  if (typeof f === 'number') return f;
  if (!(v in rule) && !/^[a-z]/.test(v)) console.warn('spell value missing', v, rule.path);
  return dflt;
}
