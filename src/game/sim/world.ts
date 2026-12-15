/**
 * 游戏逻辑层 · 对局世界（纯逻辑，不 import three）。固定步长（30Hz）推进：
 *   单位（英雄 / 小兵 / 防御塔 / 水晶枢纽 / 基地水晶）· 移动与软碰撞 · 普攻（前摇 / 弹道）· 伤害（护甲 / 魔抗 / 护盾 / dr_ 系数）
 *   · 死亡复活（DeathTimes）· 金币经验升级（map12.bin 常量）· 兵营波次与小兵升级 · 塔索敌与仇恨 · 建筑层级保护 · 血包 · 视野与草丛 · 胜负
 * 渲染层只读 units / projectiles / events。
 */
import { NavGrid } from '../nav';
import type { MapPlacement } from '../../assets/model';
import { type MapRules, type ChampDef, type UnitRecord, type MinionUpgrade, type Slot, SLOTS, SHARED_VFX, type VfxSprite } from './data';
import { isApHealthRelic, makeRelic, finalizeRelics, stepRelics } from './relics';
import { isHexgatePlacement, buildHexgates, stepHexgates, type HexgateState } from './hexgates';
import { checkPending, stepAmmo } from './spells';
import { type ShopItem, type ItemStats, zeroStats, addStats, pickPurchase, sellValue } from './shop';
import { ShopHistory } from './shopHistory';
import type { RecipeBook } from './recipes';
import { Jungle } from './jungle';
import { Plating } from './plating'; // gameplay1 R2（B4）：外塔镀层（只峡谷）
import { RoleQuest } from './roleQuest';
import { Atakhan } from './atakhan'; // batch2 B7：厄塔汗 / 血玫瑰（只峡谷） // gameplay1 R5（B15）：角色任务（只峡谷）
import { Runes } from './runes'; // gameplay1 B2：符文（两图）
import { Summoners, type SumSlot, type SumSetup } from './summoners';
import { updateVisionRift, VISION_CFG } from './vision';
import { Passives } from './passives';
import { Items, itemCombatStats } from './items';
import { pruneBuffs } from './buffs';
import { Crit } from './crit';
import { applyEnergyStats } from './energy';
import { Wards } from './wards';
import { Plants } from './plants'; // gameplay2 B8：峡谷植物（只峡谷）
import { POTION_IDS, ELIXIR_IDS } from './consumables';
import fountainJson from '../../../config/fountain.json';
import killBountyJson from '../../../config/kill_bounty.json';
import mvmJson from '../../../config/mvm.json';
import levelUpHealJson from '../../../config/levelup_heal.json'; // gameplay1 B14：升级回血（大乱斗 NetGain wad 值）
import aramBalanceJson from '../../../config/aram_balance.json'; // gameplay1 B12：大乱斗逐英雄造成 / 承受伤害（公开资料，非 wad 读数）
const ARAM_BAL = (aramBalanceJson as { champions: Record<string, { dmg_dealt?: number; dmg_taken?: number }> }).champions; // gameplay1 B11：小兵追赶（大乱斗 wad 值 + 塔类型映射） // gameplay1 B3：连杀 / 终结赏金（wad 读数，字段语义推测）
import { Recall } from './recall';
import { SimRng } from './rng';
import { WallContour } from './wallContour'; // r3_wall_slide2：摇杆贴墙滑用的导航格边界轮廓
import { RiftTerrain } from './riftTerrain'; // gaps B9：元素峡谷地形（只峡谷）
import { datan2, dcos, dhypot, dsin, sq, A2, datan2A } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

/** M5.5 第 1 批：商店半径 / 泉水回复配置（config/fountain.json，逐项标来源） */
export const FOUNTAIN_CFG = fountainJson as unknown as { shop: { radius: { map11: number; map12: number }; deadCanShop: boolean }; regen: { energy: { flat: number; maxPct: number } } };

export type Team = 100 | 200;
/** 差价购买的结果。第 5 批新增：limit = 持有上限 / 同类药水只能带一种 / 已装备该饰品；level = 等级不够（合剂、远见改造 9 级） */
export type BuyResult = 'ok' | 'far' | 'full' | 'gold' | 'limit' | 'level';
const TRINKET_SLOT: Record<string, 'yellow' | 'blue' | 'oracle'> = { '3340': 'yellow', '3363': 'blue', '3364': 'oracle' }; // 饰品切换（价格 0）：swapTrinket 的接口名
export const enemyOf = (t: Team): Team => (t === 100 ? 200 : 100);
/** monster：M5.3 峡谷野怪（中立 team = 300；放出的峡谷先锋 team = 召唤方） */
export type Kind = 'champion' | 'minion' | 'turret' | 'inhibitor' | 'nexus' | 'monster' | 'ward';
export interface Buff { kind: 'stun' | 'slow' | 'knockup' | 'asSlow' | 'ms' | 'as' | 'shield' | 'nextAttack' | 'empower' | 'root' | 'silence' | 'blind' | 'dr' | 'monster'; until: number; amount: number; data?: any; src?: Unit }
export interface SpellState { rank: number; cd: number; maxCd: number; /** gameplay1 B10 充能：当前层数 / 上限 / 下一层到达时刻 */ ammo?: number; maxAmmo?: number; rechargeAt?: number | null; rechargeT?: number; /** gameplay1 B10 多段施放：剩余段数 / 窗口截止 */ mcLeft?: number; mcUntil?: number; /** gameplay1 B10 叠层变形：层数 / 过期时刻 */ stk?: number; stkUntil?: number; /** gameplay1 B10 艾希 Q 箭雨截止 */ buffUntil?: number; /** gameplay1 B10 开关技：开着 / 打开时刻 / 下一跳 */ on?: boolean; onAt?: number; nextTick?: number }
export type Vec = [number, number];

/** 单位 / 弹道编号。联机第 ② 步：每个 World 构造时归零（AI 思考节拍按 id 错开，id 必须各端一致；以前同一页面第二局 id 会接着上一局往上加） */
let NEXT_ID = 1;
export class Unit {
  id = NEXT_ID++;
  name = ''; sub = '';
  x = 0; z = 0; px = 0; pz = 0; face = 0; radius = 50;
  /** r3 峡谷摇杆：贴墙滑锁定的滑动方向（边界段切线，0,0 = 未选）；不进 stateHash */
  joySX = 0; joySZ = 0;
  /** r3_wall_slide2：最近一次贴墙滑时的摇杆方向与时刻（锁定有效期 0.5 秒、摇杆变向 < 20°）；不进 stateHash */
  joySDX = 0; joySDZ = 0; joyST = -1;
  /** r3_wall_slide2 v7：上次按导航格判成死角时的格下标 / 摇杆方向 / 导航格版本（站在死角里不重算）；-1 = 无。不进 stateHash */
  joyGI = -1; joyGDX = 0; joyGDZ = 0; joyGPX = 0; joyGPZ = 0; joyGR = -1; joyXX = 0; joyXZ = 0; joyXT = -1; joyXDX = 0; joyXDZ = 0;
  /** r3_wall_slide2 v7：上一步贴墙滑是不是在往摇杆反方向退（绕墙角）；不进 stateHash */
  joyBk = false;
  /** r3_wall_slide2 v8.2：上一步贴墙滑实际步进方向 + 前瞻死兜缓存（均不进 stateHash） */
  joyPX = 0; joyPZ = 0; joyTPI = -1; joyTPR = -1; joyTPX = 0; joyTPZ = 0; joyTPDX = 0; joyTPDZ = 0; joyTPV = false;
  /** audit_3 + 策划 2026-12-13 拍板（测试钩子 H10）：受击 / 碰撞半径（普攻边缘距、技能命中判定用）。英雄 = 原版 overrideGameplayCollisionRadius，缺省按 LoL 标准 r.radius ≥ 55 ? r.radius : 65（非 wad 读数：LoL Wiki Unit radius）；
   *  其它单位没设时等于 radius。radius 本身保留给寻路 / 推开（separate）。 */
  get gameplayRadius(): number { return this.gpRadius ?? this.radius; }
  set gameplayRadius(v: number) { this.gpRadius = v; }
  gpRadius: number | null = null; // r3_rift_alloc：去掉 private，让热循环（turretInR）直接读字段，不经 gameplayRadius getter 返回 double 装箱
  maxHp = 1; hp = 1; maxMp = 0; mp = 0; ad = 0; baseAd = 0; ap = 0; armor = 0; mr = 0; as = 0.625; baseAs = 0.625; asRatio = 0.625; range = 125; ms = 0; hpRegen = 0; mpRegen = 0;
  windupFrac = 0.3; missileSpeed = 0; lifesteal = 0;
  level = 1; xp = 0; gold = 0; points = 0;
  /** gap #2：玩家手动加点（true 时升级不自动加点，由 rankUp 消耗技能点）；电脑英雄始终 false */
  manualLevel = false;
  /** 联机第 ② 步：英雄在本方的位置 0–4（addChampion 的 slot）；座位号 = 蓝方 slot / 红方 5 + slot */
  slot = -1;
  alive = true; deadAt = 0; respawnAt = 0;
  target: Unit | null = null; dest: Vec | null = null; path: Vec[] = []; repathAt = 0;
  atkTimer = 0; windup: { t: number; target: Unit } | null = null; castLock = 0;
  pending: { slot: Slot; unit: Unit } | null = null;
  /** 已放出、可再按提前引爆的区域（拉克丝 E）；死亡不清除，好让到期自动引爆仍能跑 */
  /** gameplay1 B10：已布置、未触发的陷阱（按技能槽），用于陷阱上限 */
  traps?: Partial<Record<string, { fired: boolean }[]>>;
  recast: { slot: Slot; until: number; x: number; z: number; radius: number; go: () => void } | null = null;
  dash: { tx: number; tz: number; speed: number; done?: () => void; free?: boolean; until?: number } | null = null; // free：空气墙修复 #3（只峡谷）直线冲到终点、途中不看地形（终点已按过墙规则算好、一定可走）
  buffs: Buff[] = [];
  spells: SpellState[] = [];
  k = 0; d = 0; a = 0; cs = 0; dmgToChamps = 0; goldEarned = 0;
  /** gameplay1 B3：上次阵亡以来的英雄击杀数（连杀；阵亡清零） */
  streak = 0;
  damagers = new Map<Unit, number>();
  items: string[] = []; itemStats: ItemStats = zeroStats();
  invuln = false; prereq: Unit[] = []; tier = 0;
  /** M5.2 峡谷：任意一个先倒下即可（门牙塔要求任一路水晶枢纽被破） */
  prereqAny: Unit[] = [];
  /** M5.2 峡谷：所属兵线 top/mid/bot（基地塔/水晶 = base） */
  laneName = '';
  lane: Vec[] = []; laneIdx = 0; laneOff = 0; upgrades = 0;
  bdMinionAt = -99; /* round3：建筑最近一次有敌方小兵在旁的时刻（后门保护恢复延迟） */ helpAt = -99; champAggroAt = -99; aggroVictimTeam: Team = 100; aggroVictimX = 0; aggroVictimZ = 0; // round3 P1-a：最近一次打到敌方英雄时受害者的位置（塔仇恨判「受害者距塔 1400」用）
  revealUntil = 0; visible: Record<Team, boolean> = { 100: true, 200: true };
  /** M5.4：隐身。为 true 时对敌方不可见；真眼 / 扫描的反隐以后接在这里。由被动等系统置位（提莫被动归程序2）。未置位时行为与现在完全一样。 */
  stealthed?: boolean;
  /** gap 被动：额外护甲 / 魔抗（瑟庄妮冰霜护甲）；flatMs = 额外平坦移速（薇恩 +30）。默认为 0，champStats 不改。 */
  bonusArmor = 0; bonusMr = 0; flatMs = 0;
  /** gameplay1 B2 手游符文：迅捷（移速加成效果 +7%）/ 无情猎手（脱战平坦移速）。默认 0 = 旧行为 */
  runeMsAmp = 0; runeFlatMs = 0;
  /** gap 暴击：0–1，champStats 写入（基础 + 装备），亚索再由 Crit.applyStats 调整 */
  critChance = 0;
  /** gap 装备 #1：新数值，默认 0。由 champStats 按 items_wad.json 写入（不含已由 itemStats 接入的 12 项基础属性） */
  abilityHaste = 0; ultHaste = 0; basicHaste = 0; lethality = 0; flatArmorPen = 0; percentArmorPen = 0;
  flatMagicPen = 0; percentMagicPen = 0; critDamageBonus = 0;
  tenacity = 0; slowResist = 0;
  /** gap 召唤师技能 B2：幽灵疾步「穿过单位」截止时刻（0 = 没有；只有放过幽灵疾步才会大于 0） */
  ghostUntil = 0;
  immobileHaste = 0; // gameplay1 B1 帝国指令：只加给带定身效果的技能（spellInfo）
  /** gap 装备 #2：明朗之靴等召唤师技能急速；治疗/护盾强度；怒意平坦移速；界弓光明层护甲/魔抗；切割者/交相的额外抗性削减或穿透由 items 查询 */
  summonerHaste = 0; healShieldPower = 0; itemFlatMs = 0; itemBonusArmor = 0; itemBonusMr = 0;
  /** gap 能量：mana / energy / none，champStats 写入。能量条用原版黄色贴图 */
  parType: 'mana' | 'energy' | 'none' = 'none';
  /** M5.5：上一 tick 的 canShop（只用来发边沿事件，不参与模拟） */
  canShopPrev?: boolean;
  heat = 0; heatTarget: Unit | null = null;
  controlled = false; ai: Record<string, any> = {};
  /** r3_rift_alloc：以前是 (u as any).placement / .model 事后追加（建筑 / 野怪各多一个对象形状，Unit 在热循环里有 3 个 map，反复 wrong map 反优化）；现在构造时就声明，所有单位同一形状。值仍只在原来的地方赋，未赋为 undefined（读法 (u as any).model / .placement 不变） */
  placement: unknown = undefined; model: unknown = undefined;
  /** gap #7 原地不动（只有玩家输入会设）：目标出了攻击距离就放掉，不追击 */
  holdPos = false;
  spawn: Vec = [0, 0];
  inBrush = -1;
  constructor(public kind: Kind, public team: Team, public rec: UnitRecord, public def?: ChampDef) {}
  get isStructure() { return this.kind === 'turret' || this.kind === 'inhibitor' || this.kind === 'nexus'; }
  /** 第 9 项第 3 批：gateUntargetable 在传送门飞行期间为真，使本属性为假；不设 invuln。 */
  gateUntargetable = false;
  /** gap 召唤师技能 B3b / B4：传送飞行、雪球冲刺期间不可选中（只在施放后为真） */
  sumUntargetable = false;
  /** round3 sim_alloc：getter 里的 every / some / reduce 回调每次调用都会新建闭包，改成下标循环（语义不变，短路顺序相同） */
  get targetable() {
    if (!(this.alive && !this.invuln && !this.gateUntargetable && !this.sumUntargetable)) return false;
    const pr = this.prereq; for (let i = 0; i < pr.length; i++) if (pr[i].alive) return false;
    const pa = this.prereqAny; if (!pa.length) return true;
    for (let i = 0; i < pa.length; i++) if (!pa[i].alive) return true;
    return false;
  }
  get stunned() { const bs = this.buffs; for (let i = 0; i < bs.length; i++) { const k = bs[i].kind; if (k === 'stun' || k === 'knockup') return true; } return false; }
  /** M4：定身（能普攻/放技能，不能移动）、沉默（不能放技能）、致盲（普攻无伤害） */
  get rooted() { const bs = this.buffs; for (let i = 0; i < bs.length; i++) if (bs[i].kind === 'root') return true; return false; }
  get silenced() { const bs = this.buffs; for (let i = 0; i < bs.length; i++) if (bs[i].kind === 'silence') return true; return false; }
  get blinded() { const bs = this.buffs; for (let i = 0; i < bs.length; i++) if (bs[i].kind === 'blind') return true; return false; }
  get shield() { const bs = this.buffs; let s = 0; for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (b.kind === 'shield') s += b.amount; } return s; }
  get moveSpeed() {
    let slow = 0, bonus = 0; for (const b of this.buffs) { if (b.kind === 'slow') slow = Math.max(slow, b.amount); if (b.kind === 'ms') bonus += b.amount; }
    const v = this.ms * (1 + bonus * (1 + this.runeMsAmp)) * (1 - slow) + (this.flatMs || 0) + (this.itemFlatMs || 0) + this.runeFlatMs; // gap 被动：flatMs；gap 装备 #2：itemFlatMs（净蚀/三相/黑切狂怒）
    return this.minMs > v ? this.minMs : v; // gameplay2 B5：男爵强化小兵最低移速（只峡谷设置；默认 0 → 与原来相同）
  }
  /** gameplay2 B5：最低移速（减速压不下去）。只有峡谷男爵强化小兵会设，默认 0 */
  minMs = 0;
  get attackSpeed() {
    let bonus = 0, slow = 0; for (const b of this.buffs) { if (b.kind === 'as') bonus += b.amount; if (b.kind === 'asSlow') slow = Math.max(slow, b.amount); }
    return Math.min(2.5, Math.max(0.2, (this.as + this.asRatio * bonus) * (1 - slow)));
  }
}

export interface Projectile {
  id: number; team: Team; owner: Unit; x: number; z: number; px: number; pz: number; y: number;
  dx: number; dz: number; speed: number; maxDist: number; travelled: number; width: number;
  homing: Unit | null; dest: Vec | null; stopAt: 'any' | 'champion' | 'none'; hit: Set<Unit>; alive: boolean;
  onHit: (u: Unit, p: Projectile) => void; onEnd?: (x: number, z: number) => void;
  vfx?: VfxSprite; hitIndex: number; structures?: boolean;
  /** gap 召唤师技能 B4（缺省不影响旧弹道）：filter 返回 false 的单位不算命中；noWall = 不被风墙挡（雪球，wiki） */
  filter?: (u: Unit) => boolean; noWall?: boolean;
}
export type GameEvent =
  | { t: 'anim'; u: Unit; clip: 'attack' | Slot; speed: number }
  | { t: 'vfx'; s: VfxSprite; x: number; z: number; follow?: Unit; ground?: boolean; face?: number; scale?: number }
  | { t: 'cone'; s: VfxSprite; x: number; z: number; face: number; angle: number; range: number }
  | { t: 'riftTerrain'; element: string; phase: 'start' | 'applied'; duration: number; cells: number } // gaps B9：元素峡谷地形（start = 锁定，applied = 导航已改）
  | { t: 'riftEl'; ev: 'start' | 'cloudZone' | 'gateChannel' | 'gateInterrupt' | 'gateTravel' | 'gateArrive'; u?: Unit; x: number; z: number; n?: number; until?: number; tag?: string } // gaps B9 第 2 阶段：云风带 / 海克斯门（riftElements.ts）
  | { t: 'death'; u: Unit } | { t: 'respawn'; u: Unit } | { t: 'spawn'; u: Unit }
  | { t: 'kill'; killer: Unit | null; victim: Unit; assists: Unit[]; gold: number; first: boolean; bounty?: number; streak?: number }
  | { t: 'level'; u: Unit; hp0?: number; max0?: number; hp1?: number; max1?: number } | { t: 'xp'; u: Unit; amount: number; ambient?: boolean } /* gameplay1 A6：经验飘字（只读，表现层用） */ | { t: 'gold'; u: Unit; amount: number; x: number; z: number }
  | { t: 'damage'; u: Unit; amount: number; type: string; src: Unit | null; atk?: boolean; proc?: boolean; readonly slot?: string; crit?: boolean; abs?: number } // gap #8：atk = 普攻（isAttack），proc = 惩戒 / 宠物等 proc 伤害；slot = 造成这次伤害的技能槽（Q/W/E/R，只有 spells.ts 的技能伤害带）；crit = 普攻暴击；只读（死亡回放用）
  | { t: 'heal'; u: Unit; amount: number; src: Unit | null; kind: 'lifesteal' | 'spell' | 'relic' } // gap #1：只给出飘字的来源发（不含自然回复 / 泉水），只读
  | { t: 'manaHeal'; u: Unit; amount: number; kind: 'relic' }
  | { t: 'relic'; i: number; on: boolean } | { t: 'end'; winner: Team; nexus: Unit }
  | { t: 'plate'; u: Unit; left: number; gold: number; by: Unit[] }
  | { t: 'plateWarn'; at: number } | { t: 'plateFall'; us: Unit[] }
  /** gameplay2 B5：峡谷龙魂 / 远古龙 / 男爵小兵触发（只读，表现层用；不进 jungle.log，模拟不读） */
  | { t: 'riftFx'; ev: 'fireSoul' | 'hexSoul' | 'earthSoul' | 'waterSoul' | 'airSoul' | 'chemSoul' | 'elderBurn' | 'elderExec' | 'siegeSplash' | 'crabVoid' | 'crabVoidborn' | 'plantSpawn' | 'plantGrow' | 'plantBlast' | 'plantHoney' | 'plantScryer' | 'fruitEat'; u: Unit; target?: Unit; chain?: Unit[]; x: number; z: number; n?: number; until?: number } // gameplay2 B4：旧版 14:00 镀层脱落（默认关，只峡谷）
  | { t: 'roleQuest'; u: Unit; role: string } // gameplay1 R5：角色任务完成（只峡谷）
  | { t: 'atakhan'; ev: string; u?: Unit; target?: Unit; who?: Unit | null; team?: Team; form?: string; side?: string; x?: number; z?: number; r?: number; n?: number } // batch2 B7：厄塔汗 / 血玫瑰（只峡谷，只读）
  | { t: 'shrine'; team: Team; x: number; z: number; until: number } // gameplay1 R3：迅捷蟹加速神龛（只峡谷） // gameplay1 R2：外塔镀层被打掉（只峡谷）
  | { t: 'monsterKill'; killer: Unit | null; victim: Unit; camp: string; kind: string; type?: string; team: Team | null }
  /** M5.3b 召唤师技能（只在峡谷）：施放成功 / 失败（reason: dead | cooldown | target | range | handler 自定义）/ 打野宠物进化 */
  | { t: 'summoner'; u: Unit; slot: SumSlot; spell: string; target: Unit | null; x: number; z: number; tier: number }
  /** gap 召唤师技能 B3b / B4（只读）：传送 channel / interrupt / travel / arrive / upgrade；雪球 hit / miss / dash / arrive / expire */
  | { t: 'summonerFx'; spell: string; ev: string; u: Unit; target?: Unit | null; x: number; z: number; reason?: string }
  | { t: 'summonerFail'; u: Unit; slot: SumSlot; spell: string; reason: string }
  | { t: 'petEvolve'; u: Unit; item: string; tier: number }
  | { t: 'passive'; u: Unit; key: string; stacks?: number; on?: boolean; target?: Unit; amount?: number } // gap 被动：只读状态变化（叠层 / 触发 / 到期），不每帧发；champFx 监听，本文件只加类型
  | { t: 'item'; u: Unit; id: string; key: string; on?: boolean; target?: Unit; amount?: number } // gap 装备：只读状态变化（触发 / 到期），不每帧发；champFx 监听，本文件只加类型；第 0 批不发出
  /** M5.4 第 2/3 批：眼 / 扫描（只在峡谷发出） */
  /** M5.5 第 1 批：canShop 边沿（只在英雄的 canShop 值变化时发一次，只读；程序2 的撤销栈在 true→false 时清空）。开局第一次求值不发。 */
  | { t: 'shop'; kind: 'canShop'; u: Unit; value: boolean }
  /** M5.5 第 2 批：玩家回城（只读）。start = 按下（起手 0.5 秒开始）；channel = 起手结束、开始引导（特效 / 持续音在这里起）；interrupt = 被打断（reason）；arrive = 到达出生点（x,z 为落点，from 为起点） */
  | { t: 'recall'; ev: 'start' | 'channel' | 'interrupt' | 'arrive'; u: Unit; x: number; z: number; reason?: string; phase?: 'cast' | 'channel'; left?: number; from?: Vec }
  | { t: 'ward'; ev: 'place' | 'swap' | 'farsight' | 'oracle' | 'oracleEnd' | 'oracleAlert' | 'disable' | 'enable' | 'detect' | 'faelight'; u?: Unit; owner?: Unit; wardType?: string; x?: number; z?: number; radius?: number; until?: number; target?: Unit }
  /** 第 9 项第 3 批：传送门（只读）。channel = 开始引导；interrupt = 被打断；travel = 开始飞行；arrive = 落到出口 */
  | { t: 'hexgate'; ev: 'channel' | 'interrupt' | 'travel' | 'arrive'; u: Unit; id: string; x: number; z: number; reason?: string };

export interface Relic { x: number; z: number; availableAt: number; up: boolean; ring?: 'inner' | 'outer'; beamAt?: number | null }
/** 假设值（原版数据里没找到或是脚本逻辑），集中在这里，README 里列出 */
/** round3 P1-a：塔仇恨转火的「受害者距塔」阈值 1400。非 wad 读数；出处 LoL Wiki Turret「Target selection」https://wiki.leagueoflegends.com/en-us/Turret（策划签字 spec_1to1.md D6 / §10-3）。 */
export const TURRET_AGGRO_RANGE = 1400;
export const ASSUME = {
  inhibitorRespawn: 300,
  /** 血包已改走 config/relics.json（wad + Wiki）。下列 relic* 不再使用，只留着避免外部若引用 ASSUME 字段时报缺。 */
  relicFirst: 90, relicRespawn: 40, relicHealBase: 95, relicHealPct: 0.1, relicManaPct: 0.08,
  turretGlobalGold: 150, inhibGlobalGold: 50, shrineDamage: 2000, shrineRange: 1350, shrineAS: 2.5,
  turretHeatPerShot: 0.4, turretHeatMax: 1.2, turretVsMinionPct: { melee: 0.45, ranged: 0.7, siege: 0.14, super: 0.07 } as Record<string, number>,
  sight: { champion: 1350, minion: 1200, turret: 1350, inhibitor: 800, nexus: 1000 } as Record<string, number>,
  /** round3 P2（spec §10-13）：小兵索敌 / 呼救半径按 wad：SRU 近战兵 firstAcquisitionRange=1000、perceptionBubbleRadius=1200（assets_riot/raw/cdragon/sru_chaosminionmelee.bin.json；HA_ 小兵 bin 只有 1200，无 firstAcquisitionRange，大乱斗沿用 1000）。原 700/900 是 M5.2 推测 */
  // 推断，待核实（1）：大乱斗小兵索敌 1000 —— 沿用峡谷小兵（SRU）bin 的 firstAcquisitionRange=1000；大乱斗小兵（HA_）bin 里没有 firstAcquisitionRange 字段。
  // 推断，待核实（2）：呼救半径 1200 —— 取的是 perceptionBubbleRadius=1200；wad 里没有 callForHelp 字段，把它当「感知泡 / 呼救」半径用是推断。
  minionAcquire: 1000, callForHelp: 1200, startXp: 662,
  /** M5.2 峡谷（原版是脚本/装备逻辑，数据里没有直接数值）：塔的本地金币（击杀附近敌方英雄平分）、后门保护（附近没有敌方小兵时建筑受英雄伤害减免）、水晶枢纽金币 */
  // 外塔本地金 0（非 wad 读数：Wiki「Turret」，外塔金币全部由镀层 + 全局金给出；德邦 12-08 定；原 250 为 M5.2 推测）。内塔 / 高地 / 门牙仍是 M5.2 推测值
  srTurretLocalGold: { outer: 0, inner: 175, inhibitor: 175, nexus: 50 } as Record<string, number>, srLocalGoldRadius: 1400,
  /** round3 P2（spec §10-13）后门保护：wad / bin 里没有该字段（已查 map11.json constants、turret/inhibitor/nexus.bin.json，见 README），按 Wiki「Turret → Reinforced Armor」现行值：减伤 80%（含真伤）、附近无敌方小兵时生效、小兵出现立即失效、恢复延迟 3 s（非 wad 读数；https://wiki.leagueoflegends.com/en-us/Turret）。判定半径 1000 仍是 M5.2 推测（Wiki 未给） */
  // 推断，待核实（3）：后门判定半径 1000 —— 旧推测（M5.2），Wiki「Turret → Reinforced Armor」只给了 80% / 3 s，没有给出半径。
  srBackdoorDr: 0.8, srBackdoorDelay: 3, srBackdoorRadius: 1000, srInhibGold: 50,
};

export class World {
  time = 0; private lastDt = 1 / 30; units: Unit[] = []; projectiles: Projectile[] = []; events: GameEvent[] = [];
  winner: Team | null = null; firstBlood = false; paused = false;
  /** 胜负已分后是否继续推进（结算前的慢放演出：单位继续动作，但不再造成伤害/施法） */
  afterWin = false;
  relics: Relic[] = []; reveals: { team: Team; x: number; z: number; r: number; until: number }[] = [];
  /** 第 9 项第 3 批：大乱斗单向传送门状态；峡谷为 null */
  hexgates: HexgateState | null = null;
  /** M4：风墙（亚索 W） */
  walls: { team: Team; x1: number; z1: number; x2: number; z2: number; until: number }[] = [];
  private timers: { at: number; fn: () => void }[] = [];
  nexus: Record<Team, Unit> = {} as any; shrine: Record<Team, Unit> = {} as any;
  lanePath: Record<Team, Vec[]> = { 100: [], 200: [] }; laneStart: Record<Team, number> = { 100: 0, 200: 0 };
  laneA: Vec = [0, 0]; laneDir: Vec = [1, 0]; laneLen = 1;
  brushId: Int16Array; fogW: number; fogH: number; fog: Record<Team, Uint8Array>;
  waveNo = 0; nextWaveAt: number; spawnQueue: { at: number; team: Team; type: string; lane?: string }[] = [];
  nextAmbientGold: number; ambientXpAcc = 0; visAcc = 0;
  /** 最近一次峡谷 updateVision 耗时（毫秒，大乱斗为 0） */
  visionMs = 0;
  shop: ShopItem[] = [];
  /** gap 局内商店 #2：合成配方（玩家差价购买用；AI 的 aiShop 仍走 buy 整件价，不读这个，哈希不变） */
  recipes: RecipeBook | null = null;
  /** 买到某件的最后一个部件时是否自动合成。默认关：目前找到的资料只有「付合成费合成」，没有自动合成的证据（未核实） */
  autoCombine = false;
  /** 第 3 批：玩家的买卖撤销栈（AI 不用；清栈由 gameApp 转发只读事件，规则见 shopHistory.ts） */
  readonly hist = new ShopHistory();
  /** M5.2：峡谷模式（rules.mode = 'classic'）——三路兵线、分层保护、峡谷经济；大乱斗走原逻辑不变 */
  /** gaps B9：元素峡谷地形（只峡谷） */
  riftTerrain?: RiftTerrain;
  classic = false;
  /** gameplay1 B11：小兵追赶状态（每 mvm_UpdateInterval 秒重算）。lv[队] = 等级优势（≤0 记 0），tw[队][路] = 塔优势 */
  mvm: { next: number; lv: Record<number, number>; tw: Record<number, Record<string, number>>; towers: Unit[] | null } = { next: 0, lv: {}, tw: {}, towers: null };
  lanes: Record<string, { pts: Vec[]; cum: number[]; len: number }> = {};
  srPaths: Record<string, Record<Team, Vec[]>> = {};
  /** M5.2 峡谷：各方野区营地位置（原版摆放里的野怪营地，打野巡逻用；野怪本身 M5.3 做） */
  jungleCamps: Record<Team, Vec[]> = { 100: [], 200: [] };
  /** M5.3 峡谷野区（营地/野怪/大小龙/先锋/男爵）；大乱斗为 null */
  jungle: Jungle | null = null;
  /** gameplay1 R2（B4）：外塔镀层 / 堡垒 / 衰减；只在峡谷创建，大乱斗为 null */
  plating: Plating | null = null;
  /** gameplay1 R4（B16）：仙灵守卫台位置（只峡谷收集；大乱斗为空） */
  faePads: Vec[] = [];
  /** gameplay1 R5（B15）：角色任务；只在峡谷创建，大乱斗为 null */
  roleQuest: RoleQuest | null = null;
  atakhan: Atakhan | null = null; // batch2 B7（只峡谷）
  /** gameplay2 B8：峡谷植物（爆炸果 / 蜜糖果 / 净化果）；只在 classic 分支创建 */
  plants: Plants | null = null;
  /** gameplay1 B2：符文（两图都有） */
  runes: Runes | null = null;
  /** M5.3b 召唤师技能 + 打野宠物（只在峡谷且 rules.summoners 存在；大乱斗 = null） */
  summoners: Summoners | null = null;
  /**
   * gap 召唤师技能 B1：开局参数装配（英雄都加完、第一次 step 之前调用；联机 / 回放由 MatchSetup.summoners 传进来）。
   * 大乱斗：装配里至少一格非空且有规则才建 Summoners；全空 = 什么都不做（World.summoners 仍是 null，旧哈希不变）。
   * 峡谷：Summoners 已在构造时建好，这里只覆盖给了装配的座位（没给的座位照旧按分路表）。
   */
  configureSummoners(setup: SumSetup | null | undefined) {
    if (!setup) return;
    const any = Object.values(setup.loadout ?? {}).some(p => !!(p?.[0] || p?.[1]));
    if (!this.summoners) { if (!any || !this.rules.summoners) return; this.summoners = new Summoners(this, this.rules.summoners); }
    this.summoners.configure(setup);
  }
  /** gap 被动：挂钩实现在 passives.ts；没有实现的英雄走空方法 */
  passives: Passives | null = null;
  /** gap 装备：挂钩实现在 items.ts；第 0 批空实现，不改模拟 */
  items: Items | null = null;
  /** gap 暴击：实现在 crit.ts；几率为 0 时不掷骰 */
  crit: Crit | null = null;
  /** M5.4 第 2/3 批：饰品眼 / 控制守卫 / 扫描。只在峡谷创建；大乱斗 = null */
  wards: Wards | null = null;
  /** M5.5 第 2 批：玩家回城。只在峡谷创建；大乱斗 = null */
  recall: Recall | null = null;
  /** 联机第 ② 步：本局种子 */
  readonly seed: number;
  /** 联机第 ② 步：模拟专用随机数（src/game/sim 里所有随机都走这里；渲染层不许碰），见 rng.ts */
  readonly rng: SimRng;
  constructor(public nav: NavGrid, public rules: MapRules, placements: MapPlacement[], lane: [Vec, Vec], seed = 1) {
    NEXT_ID = 1; this.seed = SimRng.normSeed(seed); this.rng = new SimRng(this.seed);
    const R = rules; this.classic = R.mode === 'classic'; if (this.classic) { nav.exact = true; this.nav = nav = new NavGrid(nav.h, nav.flags.slice(), nav.heights.slice()); nav.exact = true; } // gaps B9：峡谷每局拷一份导航格（元素地形会改它，不碰地图渲染那份）； 空气墙修复 #5：峡谷的最近可走格取真正最近（大乱斗不置，nav 行为不变）
    this.nextWaveAt = R.barracks.InitialSpawnTimeSecs; this.nextAmbientGold = R.constants.mission_AmbientGoldStartTime ?? 60;
    this.laneA = lane[0]; const L = dhypot(lane[1][0] - lane[0][0], lane[1][1] - lane[0][1]); this.laneLen = L; this.laneDir = [(lane[1][0] - lane[0][0]) / L, (lane[1][1] - lane[0][1]) / L];
    // 建筑：原版摆放（位置/阵营/记录）
    const rec = (k: string) => R.units[k] ?? R.units['Characters/Turret/CharacterRecords/HA_Outer'];
    const byTeam: Record<Team, Record<string, Unit[]>> = { 100: {}, 200: {} };
    const camps: Vec[] = []; const hexPlacements: MapPlacement[] = [];
    for (const p of placements) {
      if (this.classic && p.kind === 'unit' && p.team === 300 && /^sru_(blue|red|gromp|murkwolf|razorbeak|krug)_/.test(p.unit ?? '')) { camps.push([p.position[0], p.position[2]]); continue; }
      if (this.classic && p.kind === 'unit' && /SRU_FaeLightWardPad/i.test(p.record ?? '')) { this.faePads.push([p.position[0], p.position[2]]); continue; } // gameplay1 R4（B16）：仙灵守卫台位置（wad map11 placements，12 个）
      // 第 9 项：大乱斗用 HA_AP_HealthRelic 角色摆放；不再用 Info_HealthPack*（其中 1、2 点偏差 370–450 码）。HA_FB 跳过。峡谷没有血包。
      if (!this.classic && isApHealthRelic(p)) { this.relics.push(makeRelic(p)); continue; }
      if (p.kind === 'healthpack') continue;
      // 第 9 项第 3 批：收下 HA_Hexgate / HA_Hexgate_Exit（team 300，必须写在阵营过滤之前）
      if (!this.classic && isHexgatePlacement(p)) { hexPlacements.push(p); continue; }
      if (!p.unit || !p.record || (p.team !== 100 && p.team !== 200)) continue;
      const team = p.team as Team; let u: Unit | null = null; const r = p.record;
      if (/Shrine/i.test(r)) { u = new Unit('turret', team, { ...rec('Characters/Turret/CharacterRecords/HA_Outer'), ad: ASSUME.shrineDamage, range: ASSUME.shrineRange, attackSpeed: ASSUME.shrineAS }); u.sub = 'shrine'; u.invuln = true; this.shrine[team] = u; }
      // M5.2 峡谷泉水塔：蓝方 SRUAP_Turret_Order5、红方 SRUAP_MageCrystal（base_srx 摆放，同为 LaneDefinition lane1/position0），数值取各自 CharacterRecord
      else if (/SRUAP_Turret_Order5|SRUAP_MageCrystal/.test(r) && R.units[r]) { u = new Unit('turret', team, R.units[r]); u.sub = 'shrine'; u.invuln = true; this.shrine[team] = u; }
      else if (/Turret\/CharacterRecords\/(HA|SR)_(Outer|Inner|Inhibitor|Nexus)/.test(r)) { u = new Unit('turret', team, rec(r)); u.sub = r.split('_').pop()!.toLowerCase(); }
      else if (/Inhibitor/.test(r)) { u = new Unit('inhibitor', team, rec('Characters/Inhibitor/CharacterRecords/Root')); u.sub = 'inhibitor'; }
      else if (/Nexus\/CharacterRecords/.test(r)) { u = new Unit('nexus', team, rec('Characters/Nexus/CharacterRecords/Root')); u.sub = 'nexus'; this.nexus[team] = u; }
      if (!u) continue;
      u.x = u.px = p.position[0]; u.z = u.pz = p.position[2]; u.face = p.yaw; u.name = p.name; (u as any).placement = p;
      this.initStats(u); (byTeam[team][u.sub] ??= []).push(u); this.units.push(u);
    }
    if (!this.classic) { finalizeRelics(this.relics); this.hexgates = buildHexgates(this, hexPlacements); }
    if (this.classic) { // 野区营地归属：离哪方水晶近就是哪方野区
      for (const c of camps) { const n1 = this.nexus[100], n2 = this.nexus[200]; this.jungleCamps[dhypot(c[0] - n1.x, c[1] - n1.z) < dhypot(c[0] - n2.x, c[1] - n2.z) ? 100 : 200].push(c); }
      this.initClassic(byTeam);
      if (R.jungle) this.jungle = new Jungle(this, R.jungle);
      if (R.summoners) this.summoners = new Summoners(this, R.summoners); // M5.3b 召唤师技能（惩戒）+ 打野宠物
      this.wards = new Wards(this); // M5.4：眼 / 扫描（classic 分支内，大乱斗不创建）
      this.plants = new Plants(this); // gameplay2 B8
      this.plating = new Plating(this); // gameplay1 R2（B4）：外塔镀层（classic 分支内，大乱斗不创建）
      this.roleQuest = new RoleQuest(this); // gameplay1 R5（B15）：角色任务（classic 分支内，大乱斗不创建）
      if (this.jungle) this.atakhan = new Atakhan(this); // batch2 B7：厄塔汗（classic 分支内，大乱斗不创建）
      this.riftTerrain = new RiftTerrain(this, R.riftTerrain); // gaps B9：元素峡谷地形（classic 分支内，大乱斗不创建）
      this.recall = new Recall(this); // M5.5 第 2 批：玩家回城（classic 分支内，大乱斗不创建）
    }
    // 层级保护：外塔 → 门牙塔 → 水晶枢纽 → 两座基地塔 → 基地水晶（ARAM 单路，每层一座/两座）
    else for (const t of [100, 200] as Team[]) {
      const g = byTeam[t]; const outer = g.outer ?? [], inh = g.inhibitor ?? [], hub = (g as any).inhibitor_ ?? [];
      const tur = (s: string) => (g[s] ?? []).filter(u => u.kind === 'turret');
      const inhibTurrets = tur('inhibitor'), inhibs = (g.inhibitor ?? []).filter(u => u.kind === 'inhibitor');
      inhibTurrets.forEach(u => (u.prereq = tur('outer')));
      inhibs.forEach(u => (u.prereq = inhibTurrets));
      tur('nexus').forEach(u => (u.prereq = inhibs));
      if (this.nexus[t]) this.nexus[t].prereq = tur('nexus');
      void outer; void inh; void hub;
    }
    // 草丛连通区域（导航格 bit0），视野用
    const N = nav.flags.length, W = nav.h.width; this.brushId = new Int16Array(N).fill(-1); let rid = 0;
    for (let i = 0; i < N; i++) { if (this.brushId[i] >= 0 || !(nav.flags[i] & 1)) continue; const q = [i]; this.brushId[i] = rid;
      while (q.length) { const j = q.pop()!; for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < N && this.brushId[k] < 0 && (nav.flags[k] & 1)) { this.brushId[k] = rid; q.push(k); } } rid++; }
    this.fogW = Math.ceil(nav.h.width / 2); this.fogH = Math.ceil(nav.h.height / 2); this.fog = { 100: new Uint8Array(this.fogW * this.fogH), 200: new Uint8Array(this.fogW * this.fogH) };
    // 兵线路径：己方基地水晶 → 敌方基地水晶（A*），出兵点在己方水晶枢纽前
    if (!this.classic) for (const t of [100, 200] as Team[]) {
      const a = this.nexus[t], b = this.nexus[enemyOf(t)]; const p = nav.findPath(a.x, a.z, b.x, b.z) ?? [[a.x, a.z], [b.x, b.z]];
      const dense: Vec[] = []; for (let i = 0; i < p.length - 1; i++) { const [x0, z0] = p[i], [x1, z1] = p[i + 1]; const n = Math.max(1, Math.ceil(dhypot(x1 - x0, z1 - z0) / 200)); for (let k = 0; k < n; k++) dense.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); }
      dense.push(p[p.length - 1] as Vec); this.lanePath[t] = dense;
      const inh = this.units.find(u => u.kind === 'inhibitor' && u.team === t)!; let bi = 0, bd = 1e9;
      dense.forEach(([x, z], i) => { const dd = dhypot(x - inh.x, z - inh.z); if (dd < bd) { bd = dd; bi = i; } }); this.laneStart[t] = Math.min(dense.length - 1, bi + 1);
    }
    this.passives = new Passives(this);
    this.items = new Items(this);
    this.runes = new Runes(this); // gameplay1 B2
    this.crit = new Crit(this);
  }

  /** M5.2 峡谷：三路兵线（原版 MinionPath + 兵营位置）、建筑分路、分层保护（外塔 → 二塔 → 高地塔 → 水晶枢纽；门牙塔要求任一水晶枢纽被破；水晶要求两座门牙塔） */
  private initClassic(byTeam: Record<Team, Record<string, Unit[]>>) {
    const R = this.rules; const nav = this.nav;
    for (const [name, pts] of Object.entries(R.lanes ?? {})) {
      const P = pts.map(p => [p[0], p[1]] as Vec); const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + dhypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
      this.lanes[name] = { pts: P, cum, len: cum[cum.length - 1] };
    }
    const bn = this.nexus[100], rn = this.nexus[200];
    this.laneA = [bn.x, bn.z]; const L = dhypot(rn.x - bn.x, rn.z - bn.z); this.laneLen = L; this.laneDir = [(rn.x - bn.x) / L, (rn.z - bn.z) / L];
    // 建筑归路：基地塔 / 水晶 = base，其余取最近的兵线
    for (let _i1 = 0, _a1 = this.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (!u.isStructure || u.sub === 'shrine') continue;
      if (u.kind === 'nexus' || u.sub === 'nexus') { u.laneName = 'base'; continue; }
      let best = '', bd = 1e9; for (const [n, l] of Object.entries(this.lanes)) { const d = polyDist(l, u.x, u.z); if (d < bd) { bd = d; best = n; } } u.laneName = best;
    }
    for (const t of [100, 200] as Team[]) {
      const g = byTeam[t]; const tur = (s: string, lane?: string) => (g[s] ?? []).filter(u => u.kind === 'turret' && (!lane || u.laneName === lane));
      const inhibs = (g.inhibitor ?? []).filter(u => u.kind === 'inhibitor');
      for (const lane of Object.keys(this.lanes)) {
        tur('inner', lane).forEach(u => (u.prereq = tur('outer', lane)));
        tur('inhibitor', lane).forEach(u => (u.prereq = tur('inner', lane)));
        inhibs.filter(u => u.laneName === lane).forEach(u => (u.prereq = tur('inhibitor', lane)));
      }
      tur('nexus').forEach(u => (u.prereqAny = inhibs));
      if (this.nexus[t]) this.nexus[t].prereq = tur('nexus');
    }
    // 兵线路径：兵营 → 原版路径点（红方反向）→ 敌方水晶；两点间不可直达时用 A* 接上，再按 200 加密
    for (const lane of Object.keys(this.lanes)) {
      this.srPaths[lane] = {} as Record<Team, Vec[]>;
      for (const t of [100, 200] as Team[]) {
        const bp = R.barracksPos?.find(b => b.team === t && b.lane === lane); const own = this.nexus[t], foe = this.nexus[enemyOf(t)];
        const pts = t === 100 ? this.lanes[lane].pts : [...this.lanes[lane].pts].reverse();
        const wp: Vec[] = [bp ? [bp.position[0], bp.position[1]] : [own.x, own.z], ...pts, [foe.x, foe.z]];
        const full: Vec[] = [wp[0]];
        for (let i = 1; i < wp.length; i++) {
          const a = full[full.length - 1], b = wp[i];
          if (nav.lineWalkable(a[0], a[1], b[0], b[1])) full.push(b); else { const p = nav.findPath(a[0], a[1], b[0], b[1]); if (p) full.push(...(p.slice(1) as Vec[])); else full.push(b); }
        }
        const dense: Vec[] = []; for (let i = 0; i < full.length - 1; i++) { const [x0, z0] = full[i], [x1, z1] = full[i + 1]; const n = Math.max(1, Math.ceil(dhypot(x1 - x0, z1 - z0) / 200)); for (let k = 0; k < n; k++) dense.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); }
        dense.push(full[full.length - 1]); this.srPaths[lane][t] = dense;
      }
    }
    this.lanePath = this.srPaths.mid ?? this.lanePath;
  }

  // ---------------- 属性 ----------------
  initStats(u: Unit) {
    const r = u.rec; u.maxHp = u.hp = r.hp; u.ad = u.baseAd = r.ad; u.armor = r.armor; u.mr = r.mr; u.range = r.range; u.ms = r.moveSpeed; u.radius = r.radius || 50;
    u.as = u.baseAs = r.attackSpeed || 0.625; u.asRatio = r.attackSpeedRatio || u.as; u.hpRegen = r.hpRegen;
    u.windupFrac = r.attackCastTime ? Math.min(0.5, Math.max(0.15, r.attackCastTime * u.as)) : 0.25;
    if (u.kind === 'turret') u.missileSpeed = 1200;
    if (u.kind === 'minion' && r.range > 300) u.missileSpeed = 650;
    if (u.kind === 'minion' && u.sub === 'siege') u.missileSpeed = 1200;
  }
  champStats(u: Unit, keepRatio = true) {
    const s = u.def!.dd.stats; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1)); const it = u.itemStats;
    const hpR = u.maxHp > 0 ? u.hp / u.maxHp : 1, mpR = u.maxMp > 0 ? u.mp / u.maxMp : 1;
    u.maxHp = s.hp + s.hpperlevel * f + it.hp; u.maxMp = s.mp + s.mpperlevel * f + it.mp;
    if (this.items) { u.maxHp += this.items.bonusHp(u); u.maxMp += this.items.bonusMp(u); } // gap 装备 #2：魔宗法力层 / 焚天过量治疗转生命（本批焚天过量未做）
    u.baseAd = s.attackdamage + s.attackdamageperlevel * f; u.ad = u.baseAd + it.ad + (this.items?.bonusAd(u) ?? 0); u.ap = it.ap; // gap 装备 #2/#3：魔宗敬畏 / 霸王血铠 / 斯特拉克额外 AD
    u.armor = s.armor + s.armorperlevel * f + it.armor; u.mr = s.spellblock + s.spellblockperlevel * f + it.mr;
    u.baseAs = s.attackspeed; u.asRatio = u.def!.rules.record.attackSpeedRatio || s.attackspeed;
    u.as = u.baseAs + u.asRatio * ((s.attackspeedperlevel * f + it.as * 100) / 100);
    u.ms = (s.movespeed + it.ms) * (1 + it.msPct);
    const cs = itemCombatStats(u.items);
    u.abilityHaste = cs.abilityHaste + (this.items?.bonusAh(u) ?? 0); u.ultHaste = this.items?.ultHaste(u) ?? 0; u.basicHaste = this.items?.basicHaste(u) ?? 0; u.lethality = cs.lethality;
    u.flatArmorPen = cs.flatArmorPen; u.percentArmorPen = cs.percentArmorPen;
    u.flatMagicPen = cs.flatMagicPen; u.percentMagicPen = cs.percentMagicPen;
    u.critDamageBonus = cs.critDamageBonus; u.tenacity = cs.tenacity; u.slowResist = cs.slowResist;
    u.summonerHaste = cs.summonerHaste; u.healShieldPower = cs.healShieldPower + (this.items?.bonusHsp(u) ?? 0); u.immobileHaste = this.items?.immobileHaste(u) ?? 0; // gameplay1 B1：黎明核心治疗护盾强度 / 帝国指令定身技能急速
    u.ap = (it.ap + (this.items?.bonusAp(u) ?? 0)) * (1 + cs.apAmp + (this.items?.apAmpBonus(u) ?? 0)); // gap 装备 #1：死亡之帽 Unique Magical Opus，先加再乘
    u.range = s.attackrange + cs.attackRange;
    u.hpRegen = (s.hpregen + s.hpregenperlevel * f) / 5 * (1 + it.hpRegen + cs.hpRegenPct);
    u.mpRegen = (s.mpregen + s.mpregenperlevel * f + (this.items?.cons.bonusMpRegen5(u) ?? 0)) / 5 * (1 + cs.mpRegenPct); u.lifesteal = it.lifesteal;
    if (!applyEnergyStats(u)) u.parType = u.maxMp > 0 ? 'mana' : 'none'; // gap 能量：李青 / 劫上限 200、每秒 10，不吃装备法力
    u.critChance = (s.crit ?? 0) + (s.critperlevel ?? 0) * f + (it.crit ?? 0) + (this.items?.bonusCrit(u) ?? 0); // gap 装备 第 6 批：极限巨人 / 育恩塔尔
    this.runes?.statMods(u); // gameplay1 B2：符文碎片 / 基石 / 小符文属性
    if (this.jungle) this.jungle.statMods(u); // M5.3：元素龙层数 / 龙魂 / 男爵
    if (this.roleQuest) this.roleQuest.statMods(u); // gameplay1 R5：中路任务 +8% AD / AP
    if (this.atakhan) this.atakhan.statMods(u); // batch2 B7：血花瓣适应之力 / 脆弱且低价值 / 杀戮之冠
    this.crit?.applyStats(u); // gap 暴击：亚索几率翻倍 / 超限转 AD（当前 wad 倍率为 1.0）
    if (keepRatio) { u.hp = u.maxHp * hpR; u.mp = u.maxMp * mpR; } else { u.hp = u.maxHp; u.mp = u.maxMp; }
  }
  addChampion(def: ChampDef, team: Team, slot: number, controlled = false) {
    const r = def.rules.record; const u = new Unit('champion', team, r, def);
    u.name = def.dd.title; u.controlled = controlled; u.radius = r.radius || 65; u.slot = slot;
    { const o = Number((r as any).overrideGameplayCollisionRadius) || 0; const rr = r.radius || 65; u.gameplayRadius = o > 0 ? o : rr >= 55 ? rr : 65; } // audit_3 gameplayRadius（策划拍板：标准 65 / 小体型 55 / 大体型 80）
    u.windupFrac = Math.min(0.45, Math.max(0.15, (def.rules.basicAttack.castTime ?? 0.35) * def.dd.stats.attackspeed));
    u.missileSpeed = def.ranged ? def.rules.basicAttack.missileSpeed || 1800 : 0;
    u.spells = SLOTS.map(() => ({ rank: 0, cd: 0, maxCd: 1 }));
    const sh = this.shrine[team]; const off = this.rules.respawn.find(r => r.Team === team)?.FirstSpawnPositionOffset ?? [0, 0, 0];
    const ang = (slot - 2) * 0.45; const bx = sh.x + off[0] * 1.6, bz = sh.z + off[2] * 1.6; const dir = datan2(off[2], off[0]) + Math.PI / 2;
    const sx = bx + dcos(dir) * ang * 260, sz = bz + dsin(dir) * ang * 260; const ci = this.nav.nearestWalkable(sx, sz); const [wx, wz] = ci >= 0 ? this.nav.center(ci) : [sx, sz];
    u.spawn = [wx, wz]; u.x = u.px = wx; u.z = u.pz = wz; u.face = team === 100 ? datan2(this.laneDir[0], this.laneDir[1]) : datan2(-this.laneDir[0], -this.laneDir[1]);
    u.gold = this.rules.constants.ai_StartingGold ?? 1400; u.xp = 0; u.level = 1; u.points = 1;
    this.champStats(u, false); this.addXp(u, this.rules.startXp ?? ASSUME.startXp, true);
    u.hp = u.maxHp; u.mp = u.maxMp;
    this.units.push(u); return u;
  }

  // ---------------- gameplay1 B11：小兵追赶（mvm_*） ----------------
  private mvmC() {
    const k = this.rules.constants as Record<string, number | undefined>; const m = (mvmJson.map12 as Record<string, number | null>);
    const g = (n: string) => (this.classic ? k[n] : m[n]) ?? 0;
    return { flat: g('mvm_FlatDRFromOtherMinionsBase'), cap: (this.classic ? k.mvm_LevelDiffCap : m.mvm_LevelDiffCap) ?? -1, pBase: g('mvm_PercentDamageToOtherMinionsBase'), pTower: g('mvm_PercentDamageToOtherMinionsByTowerAdvantage'), start: (this.classic ? k.mvm_StartTime : m.mvm_StartTime) ?? 210, every: (this.classic ? k.mvm_UpdateInterval : m.mvm_UpdateInterval) || 1 };
  }
  private stepMvm() {
    const M = this.mvm;
    if (!M.towers) { const subs = this.classic ? mvmJson.map11TowerSubs : mvmJson.map12TowerSubs; M.towers = this.units.filter(u => u.kind === 'turret' && subs.includes(u.sub)); }
    const C = this.mvmC(); if (this.time < C.start || this.time < M.next) return; M.next = this.time + C.every;
    const sum: Record<number, number> = { 100: 0, 200: 0 }, n: Record<number, number> = { 100: 0, 200: 0 };
    for (const u of this.units) if (u.kind === 'champion' && (u.team === 100 || u.team === 200)) { sum[u.team] += u.level; n[u.team]++; }
    const avg = (t: number) => (n[t] ? sum[t] / n[t] : 0);
    for (const t of [100, 200]) { let a = avg(t) - avg(300 - t); if (a < 0) a = 0; if (C.cap >= 0 && a > C.cap) a = C.cap; M.lv[t] = a; }
    const down: Record<number, Record<string, number>> = { 100: {}, 200: {} };
    for (const u of M.towers) if (!u.alive) { const ln = this.classic ? u.laneName : ''; down[u.team][ln] = (down[u.team][ln] ?? 0) + 1; }
    for (const t of [100, 200]) { const r: Record<string, number> = {}; for (const ln of new Set([...Object.keys(down[100]), ...Object.keys(down[200])])) { const d = (down[300 - t][ln] ?? 0) - (down[t][ln] ?? 0); if (d > 0) r[ln] = d; } M.tw[t] = r; }
  }
  /** 小兵打敌方小兵的增伤比例（峡谷：(基础 + 每塔优势 × 塔优势) × 等级优势；大乱斗 wad 两项均未设 = 0） */
  private mvmBonus(src: Unit) {
    const lv = this.mvm.lv[src.team] ?? 0; if (lv <= 0) return 0; const C = this.mvmC();
    const tw = this.mvm.tw[src.team]?.[this.classic ? src.laneName : ''] ?? 0; return (C.pBase + C.pTower * tw) * lv;
  }
  /** 小兵受到敌方小兵伤害的每次固定减免（峡谷：1 + 塔优势 × 等级优势；大乱斗：塔优势 × 等级优势） */
  private mvmDr(t: Unit) {
    const lv = this.mvm.lv[t.team] ?? 0; if (lv <= 0) return 0; const C = this.mvmC();
    const tw = this.mvm.tw[t.team]?.[this.classic ? t.laneName : ''] ?? 0; return C.flat + tw * lv;
  }

  // ---------------- 经验 / 等级 / 技能点 ----------------
  addXp(u: Unit, n: number, silent = false, ambient = false) {
    if (!u.alive && !silent) n *= 1; if (this.roleQuest) n *= this.roleQuest.xpMul(u); /* gameplay1 R5：上路任务经验 +11%（只峡谷） */ u.xp += n; if (!silent && n > 0 && u.kind === 'champion') this.events.push({ t: 'xp', u, amount: n, ambient }); /* gameplay1 A6 */ const req = this.rules.xpCurve.mExperienceRequiredPerLevel;
    while (u.level < ((u.ai.levelCap as number | undefined) ?? 18) && u.xp >= req[u.level - 1]) { // gameplay1 R5：上路任务等级上限 20（只峡谷会设 levelCap）
      u.level++; u.points++; const hp0 = u.hp, max0 = u.maxHp; this.champStats(u);
      // gameplay1 B14：升级回血 —— 当前生命 += 最大生命增量 × ai_levelUp_healthGainNetGain（峡谷 1.0 / 大乱斗 1.1，wad），代替按比例保持
      if (u.alive && max0 > 0) { const g = (this.classic ? this.rules.constants.ai_levelUp_healthGainNetGain : levelUpHealJson.map12.ai_levelUp_healthGainNetGain) ?? 1; u.hp = Math.min(u.maxHp, hp0 + (u.maxHp - max0) * g); }
      if (!silent) this.events.push({ t: 'level', u, hp0, max0, hp1: u.hp, max1: u.maxHp });
    }
    if (!u.manualLevel) this.autoLevel(u);
  }
  /** gap #2：切换手动加点。开局时（refund）把已自动加的点退回成技能点，让玩家自己点（原版 1 级先点一个，大乱斗开局 3 级 3 点） */
  setManualLevel(u: Unit, on: boolean, refund = false) {
    u.manualLevel = on;
    if (on && refund) { for (const s of u.spells) { u.points += s.rank; s.rank = 0; } }
    if (!on) this.autoLevel(u);
  }
  canRank(u: Unit, i: number) {
    const s = u.spells[i]; if (i === 3) return s.rank < 3 && u.level >= 6 + s.rank * 5; return s.rank < 5 && s.rank < Math.ceil(u.level / 2);
  }
  rankUp(u: Unit, i: number) { if (u.points <= 0 || !this.canRank(u, i)) return false; u.spells[i].rank++; u.points--; return true; }
  autoLevel(u: Unit) {
    const order = (u.ai.skillOrder as number[]) ?? [0, 1, 2];
    while (u.points > 0) {
      if (this.rankUp(u, 3)) continue;
      const zero = order.find(i => u.spells[i].rank === 0 && this.canRank(u, i)); if (zero !== undefined) { this.rankUp(u, zero); continue; }
      const next = order.find(i => this.canRank(u, i)); if (next === undefined) break; this.rankUp(u, next);
    }
  }

  // ---------------- 指令（玩家与 AI 共用） ----------------
  cmdMove(u: Unit, x: number, z: number, joy = false) {
    if (!u.alive) return; if (this.recall) this.recall.onOrder(u, 'move'); u.target = null; u.pending = null; this.cancelWindup(u);
    if (joy && this.classic) { const p = this.joyTarget(u, x, z); u.path = p ? [p] : []; u.dest = p; return; } // 空气墙修复 #1（只峡谷手机摇杆）：按摇杆方向走 / 贴墙滑，不寻路（不会绕到墙另一边 = 不反向）
    const p = this.nav.findPath(u.x, u.z, x, z); u.path = p ? p.slice(1) : []; u.dest = u.path.length ? u.path[u.path.length - 1] : null;
  }
  cmdAttack(u: Unit, t: Unit) { if (!u.alive || !t.alive || t.team === u.team) return; if (this.recall) this.recall.onOrder(u, 'attack'); if (u.target !== t) { u.target = t; u.path = []; u.repathAt = 0; } u.pending = null; u.dest = null; }
  /** 联机第 ② 步：按编号找单位（指令里的目标只传编号）；找不到（已被清理）返回 null */
  unitById(id: number | null | undefined): Unit | null { if (id == null) return null; for (const u of this.units) if (u.id === id) return u; return null; }
  cmdStop(u: Unit) { u.target = null; u.path = []; u.dest = null; u.pending = null; this.cancelWindup(u); }
  /** audit_3 P1-1：取消还没出手的前摇时退回普攻冷却（原版取消前摇不消耗攻击间隔）；已出手的弹道不受影响 */
  cancelWindup(u: Unit) { if (u.windup) { u.windup = null; u.atkTimer = 0; } }
  /** gap #1：回血 / 回蓝之后补发飘字事件（h0 = 回复前的值）。只发事件，不改状态 */
  restoreEvt(u: Unit, h0: number, src: Unit | null, kind: 'lifesteal' | 'spell' | 'relic', m0?: number) {
    if (u.hp > h0 && this.items) { // gap 装备 #2：治疗/护盾强度（炽热香炉 10%）；在已结算的回复上再折一次，已顶满上限时不再抬
      const got = u.hp - h0; const adj = this.items.modifyHeal(u, got, src, kind);
      if (adj !== got) u.hp = Math.min(u.maxHp, h0 + adj);
    }
    if (u.hp > h0) this.events.push({ t: 'heal', u, amount: u.hp - h0, src, kind }); if (m0 !== undefined && u.mp > m0) this.events.push({ t: 'manaHeal', u, amount: u.mp - m0, kind: 'relic' });
  }
  later(sec: number, fn: () => void) { this.timers.push({ at: this.time + sec, fn }); }
  /** gap 装备：按物品栏槽位使用主动。实现在 items.ts；第 0 批为空，不改模拟。 */
  useItem(u: Unit, slotIndex: number, at?: { x: number; z: number }) { const id = u.items[slotIndex]; const ok = this.items?.useItem(u, slotIndex, at) ?? false; if (ok && this.recall) this.recall.onItem(u, id); return ok; }
  /** 第 6 批：这个物品栏位是不是要点地面（救赎）。 */
  itemNeedsGround(u: Unit, slotIndex: number) { return this.items?.needsGround(u, slotIndex) ?? false; }
  buy(u: Unit, it: ShopItem) {
    if (u.items.length >= 6 || u.gold < it.price || !this.canShop(u)) return false;
    u.gold -= it.price; u.items.push(it.id); addStats(u.itemStats, it.stats); this.champStats(u); return true;
  }
  /** gap 局内商店 #2（只给玩家）：差价购买。持有的部件被并入，只付差价；栏位按「持有 − 并入 + 1 ≤ 6」判断。返回原因，成功 'ok'。 */
  buyRecipe(u: Unit, it: ShopItem): BuyResult {
    const before = u.items.slice(), g0 = u.gold, stacks = this.items?.cons.snapStacks(u); this.noUndoOnce = false; const r = this.buyRecipeRaw(u, it);
    if (r === 'ok') { if (this.noUndoOnce) this.hist.clear(u); else this.hist.push(u, { kind: 'buy', id: it.id, before, gold: g0 - u.gold, stacks }); }
    this.noUndoOnce = false; return r;
  }
  private noUndoOnce = false;
  /** 第 5 批（只给玩家）：饮品 / 合剂 / 控制守卫 / 饰品。不是这几件返回 null，走原来的差价购买。控制守卫和饰品只调 World.wards 的接口（grantControlWards / swapTrinket / trinketState）。 */
  private buySpecial(u: Unit, it: ShopItem): BuyResult | null {
    const id = it.id, C = this.items?.cons;
    if (id === '2055' || TRINKET_SLOT[id]) {
      if (!this.wards || !this.canShop(u)) return 'far';
      if (id === '2055') {
        if (u.gold < it.price) return 'gold';
        const b = this.wards.trinketState(u).controlCharges, a = this.wards.grantControlWards(u, 1); if (a <= b) return 'limit'; // 携带上限在 wards 里
        u.gold -= it.price; this.noUndoOnce = true; return 'ok';
      }
      const slot = TRINKET_SLOT[id]; if (this.wards.trinketState(u).slot === slot) return 'limit';
      if (!this.wards.swapTrinket(u, slot)) return 'level'; // 蓝饰需 9 级（wards 里判断）
      this.noUndoOnce = true; return 'ok';
    }
    if (!C || !(POTION_IDS.includes(id) || ELIXIR_IDS.includes(id))) return null;
    if (!this.canShop(u)) return 'far';
    const lim = C.canBuy(u, id); if (lim !== 'ok') return lim;
    if (u.gold < it.price) return 'gold';
    if (id === '2003' && u.items.includes(id)) { u.gold -= it.price; C.addOne(u, id); return 'ok'; } // 叠一瓶，不新开格
    if (ELIXIR_IDS.includes(id) && u.items.length >= 6) { u.gold -= it.price; C.drinkElixir(u, id); this.noUndoOnce = true; return 'ok'; } // Wiki：背包满了买合剂会直接喝掉
    if (u.items.length >= 6) return 'full';
    u.gold -= it.price; u.items.push(id); C.onNewSlot(u, id); addStats(u.itemStats, it.stats); this.champStats(u); return 'ok';
  }
  private buyRecipeRaw(u: Unit, it: ShopItem): BuyResult {
    const sp = this.buySpecial(u, it); if (sp) return sp;
    const pl = this.recipes?.plan(it.id, u.items);
    if (!pl) return this.canShop(u) ? (u.items.length >= 6 ? 'full' : u.gold < it.price ? 'gold' : this.buy(u, it) ? 'ok' : 'far') : 'far';
    if (!this.canShop(u)) return 'far'; if (u.items.length - pl.consumed.length + 1 > 6) return 'full'; if (u.gold < pl.cost) return 'gold';
    u.gold -= pl.cost; for (const c of pl.consumed) { const k = u.items.indexOf(c); if (k >= 0) u.items.splice(k, 1); }
    u.items.push(it.id); u.itemStats = zeroStats(); for (const i of u.items) { const s = this.shop.find(x => x.id === i); if (s) addStats(u.itemStats, s.stats); } this.champStats(u);
    if (this.autoCombine) this.autoCombineFor(u, it);
    return 'ok';
  }
  /** 自动合成：买到的件若让某个上级配方只差合成费，就接着买它（buyRecipe 递归，层数不超过配方深度）。默认关闭。 */
  private autoCombineFor(u: Unit, got: ShopItem) {
    const up = this.recipes?.intoOf(got.id, n => this.shop.some(s => s.name === n.name)).find(n => { const p = this.recipes!.plan(n.id, u.items); return !!p && p.cost === n.base && p.consumed.length === n.from.length && u.gold >= p.cost; });
    const nx = up && this.shop.find(s => s.name === up.name); if (nx) this.buyRecipeRaw(u, nx);
  }
  /** 出售：退款按 wad sellBackModifier（没有字段用 0.7，非 wad 读数，见 shop.ts sellValue）；记进撤销栈。AI 不调用。 */
  sell(u: Unit, idx: number) {
    const id = u.items[idx]; const it = this.shop.find(i => i.id === id); if (!it || !this.canShop(u)) return false;
    const before = u.items.slice(), g = sellValue(it.id, it.price), stacks = this.items?.cons.snapStacks(u);
    if (this.items?.cons.sellOne(u, id)) { u.gold += g; this.hist.push(u, { kind: 'sell', id, before, gold: g, stacks }); return true; } // 一叠药水卖一瓶
    u.items.splice(idx, 1); u.gold += g; this.rebuildItemStats(u); this.hist.push(u, { kind: 'sell', id, before, gold: g, stacks }); return true;
  }
  /** 撤销最近一笔买 / 卖（新 → 旧，无次数上限）：恢复背包顺序并退回金币。返回被撤销的操作（含装备编号），没有或不在商店范围返回 null。 */
  undo(u: Unit): { kind: 'buy' | 'sell'; id: string } | null {
    const op = this.hist.peek(u); if (!op || !this.canShop(u)) return null;
    this.hist.pop(u);
    if (op.kind === 'buy') u.gold += op.gold; else u.gold = Math.max(0, u.gold - op.gold);
    u.items.length = 0; u.items.push(...op.before); this.items?.cons.restoreStacks(u, op.stacks); this.rebuildItemStats(u); return { kind: op.kind, id: op.id };
  }
  private rebuildItemStats(u: Unit) { u.itemStats = zeroStats(); for (const i of u.items) { const s = this.shop.find(x => x.id === i); if (s) addStats(u.itemStats, s.stats); } this.champStats(u); }
  /** 峡谷泉水回复：wad 常量 sp_HealthRegenPercent / sp_ManaRegenPercent / sp_RegenRadius / sp_RegenTickInterval（rules/map11.json）；能量英雄的恢复量来自 config/fountain.json（非 wad 读数）。sp_HPMaxPenaltyRegenPercent 未核实，不使用。 */
  private fountainRegen(u: Unit, dt: number) {
    const C = this.rules.constants; const s = this.shrine[u.team];
    if (!s || dhypot(u.x - s.x, u.z - s.z) >= (C.sp_RegenRadius ?? 1100)) return;
    const k = dt / (C.sp_RegenTickInterval || 0.25); const fh = u.maxHp * C.sp_HealthRegenPercent * k;
    u.hp = Math.min(u.maxHp, u.hp + (this.items ? this.items.modifyHeal(u, fh, u, 'fountain') : fh));
    const E = FOUNTAIN_CFG.regen.energy;
    const fm = u.parType === 'energy' ? (E.flat + u.maxMp * E.maxPct) * k : u.maxMp * (C.sp_ManaRegenPercent ?? 0) * k;
    u.mp = Math.min(u.maxMp, u.mp + fm);
  }
  /** 商店半径（config/fountain.json；峡谷 map11 / 大乱斗 map12 分开，大乱斗保持原来的 1400） */
  shopRadius() { return this.classic ? FOUNTAIN_CFG.shop.radius.map11 : FOUNTAIN_CFG.shop.radius.map12; }
  canShop(u: Unit) { const s = this.shrine[u.team]; return (FOUNTAIN_CFG.shop.deadCanShop && !u.alive) || dhypot(u.x - s.x, u.z - s.z) < this.shopRadius(); }
  /** 每 tick 求一次英雄的 canShop，值变了发一次 { t: 'shop' } 边沿事件（只读，不改模拟状态） */
  private shopEdge(u: Unit) {
    const v = this.canShop(u);
    if (u.canShopPrev !== undefined && u.canShopPrev !== v) this.events.push({ t: 'shop', kind: 'canShop', u, value: v });
    u.canShopPrev = v;
  }

  // ---------------- 伤害 ----------------
  mitigate(src: Unit | null, t: Unit, amount: number, type: string) {
    const C = this.rules.constants; let m = 1;
    if (src) {
      const sk = src.kind === 'champion' ? 'Hero' : src.isStructure ? 'Building' : 'Unit', tk = t.kind === 'champion' ? 'Hero' : t.isStructure ? 'Building' : 'Unit';
      m = C[`dr_${sk}To${tk}`] ?? 1;
    }
    if (type === 'true') return amount * m;
    let r = (type === 'magic' ? t.mr + (t.bonusMr || 0) + (t.itemBonusMr || 0) : t.armor + (t.bonusArmor || 0) + (t.itemBonusArmor || 0));
    if (src && r > 0) { // gap 装备 #1/#2：先百分比抗性削减（黑切），再百分比穿透（含界弓黑暗），再平坦穿透 / lethality；抗性 ≤ 0 时穿透无效
      const red = type === 'magic' ? (this.items?.magicReduction(t) ?? 0) : (this.items?.armorReduction(t) ?? 0); // 第 6 批：魔抗削减（8010）
      if (red) r *= (1 - Math.min(0.99, red));
      const extra = this.items?.extraPercentPen(src, type) ?? 0;
      const pct = 1 - (1 - (type === 'magic' ? (src.percentMagicPen || 0) : (src.percentArmorPen || 0))) * (1 - extra);
      const flat = type === 'magic' ? (src.flatMagicPen || 0) : ((src.flatArmorPen || 0) + (src.lethality || 0) + (this.items?.tempLethality(src) ?? 0)); // gameplay1 B1：电振镰刀临时穿甲
      if (pct) r *= (1 - pct);
      if (r > 0 && flat) r = Math.max(0, r - flat);
    }
    return amount * m * (r >= 0 ? 100 / (100 + r) : 2 - 100 / (100 - r)); // gap 被动：bonusArmor / bonusMr（瑟庄妮）
  }
  /** opts.proc（M5.3b，惩戒/宠物）：不吃任何伤害加成/减免倍率（原版 proc damage），直接按真实伤害结算；opts.pet = 宠物造成（不触发宠物、不吸血） */
  damage(src: Unit | null, t: Unit, raw: number, type: 'physical' | 'magic' | 'true', isAttack = false, opts?: { proc?: boolean; pet?: boolean; slot?: string; crit?: boolean }) {
    if (!t.alive || t.invuln || (t.isStructure && !t.targetable) || this.winner) return 0;
    if (this.plants && t.ai?.plant) return this.plants.onHit(t, src, isAttack); // gameplay2 B8：植物只吃普攻、打掉即触发、不算击杀（只峡谷）
    // M5.4：守卫只吃英雄普攻，每次 1 点（真实伤害，不走护甲/倍率）。技能与非英雄攻击不成伤。
    if (t.kind === 'ward') {
      if (!isAttack || src?.kind !== 'champion') return 0;
      const dmg = 1;
      t.ai.lastDamaged = this.time;
      t.hp -= dmg; this.events.push({ t: 'damage', u: t, amount: dmg, type: 'true', src, atk: true, proc: false, slot: opts?.slot });
      if (t.hp <= 0) this.kill(t, src);
      return dmg;
    }
    const proc = !!opts?.proc;
    if (!proc && !this.classic && src?.def) { const m = ARAM_BAL[src.def.id]?.dmg_dealt; if (m && m !== 1) raw *= m; } // gameplay1 B12：大乱斗逐英雄造成伤害（config/aram_balance.json，峡谷不用）
    if (!proc && !this.classic && t.def) { const m = ARAM_BAL[t.def.id]?.dmg_taken; if (m && m !== 1) raw *= m; } // gameplay1 B12：承受伤害
    // M5.2 峡谷后门保护：建筑附近没有敌方小兵时，英雄对它的伤害减免
    if (!proc && this.classic && t.isStructure && src?.kind === 'champion' && this.time - t.bdMinionAt >= ASSUME.srBackdoorDelay && !this.backdoorBroken(t)) raw *= 1 - ASSUME.srBackdoorDr; // 敌方小兵 / 召唤出的峡谷先锋在旁：本拍立即失效（backdoorBroken）；离开后 3 s 才恢复（bdMinionAt 每拍在 trackBackdoor 里刷新）
    if (this.jungle && !proc) raw = this.jungle.modRaw(this, src, t, raw, type); // M5.3：男爵光环 / M5.3b 打野宠物
    if (this.passives) raw = this.passives.beforeDamage(src, t, raw, type, isAttack, opts); // gap 被动：增伤 / 护盾触发，在减免之前
    if (this.items) raw = this.items.beforeDamage(src, t, raw, type, isAttack, opts); // gap 装备：第 0 批空实现，返回原值
    if (this.runes) raw = this.runes.beforeDamage(src, t, raw, type, isAttack, opts); // gameplay1 B2：强攻 / 致命一击 / 砍倒 / 最后抵抗
    const mvmOn = !proc && src?.kind === 'minion' && t.kind === 'minion' && src.team !== t.team && this.time >= this.mvmC().start; // gameplay1 B11
    if (mvmOn) raw *= 1 + this.mvmBonus(src!);
    let dmg = this.mitigate(src, t, raw, type);
    if (mvmOn) dmg = Math.max(0, dmg - this.mvmDr(t));
    if (this.jungle && !proc && t.kind === 'champion') dmg *= this.jungle.damageTakenMul(t); // M5.3：化学科技龙
    if (this.summoners && src) dmg = this.summoners.outDamage(src, dmg); // gap B3：虚弱（没被虚弱时原样返回）
    if (t.buffs.length) { let dr = 0; for (const b of t.buffs) if (b.kind === 'dr') dr = Math.max(dr, b.amount); if (dr) dmg *= 1 - Math.min(0.9, dr); } // M4：减伤
    if (this.runes && t.kind === 'champion') dmg = this.runes.afterMitigate(src, t, dmg); // gameplay1 B2：骸骨镀层
    if (this.items && t.kind === 'champion') dmg = this.items.afterMitigate(src, t, dmg, type, isAttack, opts); // gap 装备 #3：坚如磐石 / 救主灵刃（减伤后、扣血前）
    let abs = 0; for (const b of t.buffs) { if (b.kind !== 'shield' || dmg <= 0) continue; if (b.data?.magicOnly && type !== 'magic') continue; if (b.data?.physOnly && type !== 'physical') continue; const a = Math.min(b.amount, dmg); b.amount -= a; dmg -= a; abs += a; } // gameplay1 A6：abs = 护盾吸收量（只记到事件里给飘字用）
    pruneBuffs(t, b => b.kind !== 'shield' || b.amount > 0.5);
    t.hp -= dmg; this.events.push({ t: 'damage', u: t, amount: dmg, type, src, atk: isAttack, proc, slot: opts?.slot, crit: opts?.crit, abs: abs || undefined });
    if (this.plating && t.kind === 'turret') this.plating.onDamaged(t, src); // gameplay1 R2：镀层 / 堡垒（只峡谷）
    if (this.recall) this.recall.onDamage(t, dmg); // M5.5 第 2 批：伤害打断回城（只看真正落到生命的部分）
    if (this.jungle) { this.jungle.onDamaged(this, t, src); this.jungle.afterDamage(this, src, t, dmg); } // M5.3：野怪仇恨、远古龙处决；gameplay1 R1：龙魂 / 远古龙灼烧触发
    if (this.summoners && src) this.summoners.onDamage(src, t, dmg, !!opts?.pet); // M5.3b：抢龙判定 / 宠物开打
    this.passives?.afterDamage(src, t, dmg, type, isAttack, opts?.slot); // gap 被动：叠层 / 受伤重置计时（kill 之前，hp 已扣）
    this.items?.afterDamage(src, t, dmg, type, isAttack, opts?.slot); // gap 装备：第 0 批空实现
    this.runes?.afterDamage(src, t, dmg, type, isAttack, opts); // gameplay1 B2：基石叠层 / 触发
    if (src) {
      if (src.kind === 'champion') { t.damagers.set(src, this.time); if (t.kind === 'champion') { src.dmgToChamps += dmg; this.roleQuest?.onChampDamage(src, dmg); /* gameplay1 R5 中路 */ this.atakhan?.onChampDamage(src, t, dmg); /* batch2 B7 积分 */ src.champAggroAt = this.time; src.aggroVictimTeam = t.team; src.aggroVictimX = t.x; src.aggroVictimZ = t.z; } if (isAttack && !opts?.pet && src.lifesteal) { const h0 = src.hp; src.hp = Math.min(src.maxHp, src.hp + dmg * src.lifesteal); this.restoreEvt(src, h0, src, 'lifesteal'); this.items?.lifestealOver(src, h0, dmg * src.lifesteal); /* gameplay1 B1 饮血剑 */ } }
      if (src.kind === 'champion' || isAttack) src.revealUntil = Math.max(src.revealUntil, this.time + 1.0);
      // M5.4 峡谷：被攻击方队伍看见近距离攻击者（map11 ca_RevealAttackerRange / TimeOut）。不改伤害，大乱斗不走。
      if (this.classic && (t.team === 100 || t.team === 200)) {
        const d = dhypot(src.x - t.x, src.z - t.z); const near = d <= VISION_CFG.wad.revealAttackerRange;
        // round3 R3-T-P2-2（spec D23②）：在草丛里出手 → 攻击者暴露 ca_RevealAttackerTimeOut = 2 s（wad map11），不再要求受害者在 300 码内；300 码内的旧规则（立即可见）保留
        if (near || src.inBrush >= 0) {
          src.revealUntil = Math.max(src.revealUntil, this.time + VISION_CFG.wad.revealAttackerTimeout);
          if (near) src.visible[t.team] = true;
        }
      }
    }
    if (t.hp <= 0 && !this.atakhan?.saveFromDeath(t, src)) this.kill(t, src); // batch2 B7：渴血厄塔汗「伪造生命」免死
    return dmg;
  }
  grantGold(u: Unit, n: number, x = u.x, z = u.z) { if (n <= 0) return; u.gold += n; u.goldEarned += n; this.events.push({ t: 'gold', u, amount: Math.round(n), x, z }); }
  kill(t: Unit, src: Unit | null) {
    const oldBuffs = t.buffs;
    t.alive = false; t.hp = 0; t.deadAt = this.time; t.target = null; t.windup = null; t.path = []; t.dest = null; t.dash = null; t.buffs = [];
    this.events.push({ t: 'death', u: t });
    for (const u of this.units) if (u.target === t) { u.target = null; u.windup = null; }
    const enemies = this.units.filter(c => c.kind === 'champion' && c.alive && c.team !== t.team);
    if (t.kind === 'monster' && t.ai?.rose) { this.atakhan?.onRoseKill(t, src); return; } // batch2 B7：血玫瑰（不算野怪击杀）
    if (t.kind === 'monster') { this.passives?.onKill(src, t, []); this.items?.onKill(src, t, []); this.runes?.onKill(src?.kind === 'champion' ? src : null, t, []); this.jungle?.onKill(this, t, src); this.atakhan?.onMonsterKill(t, src); return; } // M5.3；gap 被动在 jungle.onKill 之前
    if (t.kind === 'ward') {
      const g = (t.ai?.bounty as number) || 0;
      const killer = src?.kind === 'champion' ? src : null;
      if (killer && g) this.grantGold(killer, g, t.x, t.z);
      this.events.push({ t: 'kill', killer, victim: t, assists: [], gold: killer ? g : 0, first: false });
      return;
    }
    if (t.kind === 'minion') {
      if (src?.kind === 'champion') { const up = t.upgrades; const g = t.rec.gold + Math.min(up * 0.5, 0); this.grantGold(src, this.roleQuest ? g * this.roleQuest.minionMul(src, t) : g, t.x, t.z); src.cs++; this.roleQuest?.onMinionKill(src, t); /* gameplay1 R5；batch2 B15 中路 / 辅助早期路外补兵 −25% / −33% */ }
      const near = enemies.filter(c => dhypot(c.x - t.x, c.z - t.z) < this.rules.barracks.ExpRadius);
      for (const c of near) this.addXp(c, this.roleQuest && c === src ? t.rec.xp / near.length * this.roleQuest.minionMul(c, t) : t.rec.xp / near.length); // batch2 B15：经验惩罚只给补刀者本人（推测）
      this.passives?.onKill(src?.kind === 'champion' ? src : null, t, []);
      this.items?.onKill(src?.kind === 'champion' ? src : null, t, []);
      this.runes?.onKill(src?.kind === 'champion' ? src : null, t, []); // gameplay1 B2：过度生长 / 传说
    } else if (t.kind === 'champion') {
      const C = this.rules; const win = C.killGold.assistWindow;
      let killer = src?.kind === 'champion' ? src : null;
      if (!killer) { let best = -1; for (const [u, at] of t.damagers) if (this.time - at < 10 && at > best && u.alive) { best = at; killer = u; } }
      const assists = [...t.damagers.entries()].filter(([u, at]) => u !== killer && this.time - at <= win && u.team !== t.team).map(([u]) => u);
      const first = !this.firstBlood && !!killer; if (killer) this.firstBlood = true;
      const kb = C.killGold.baseByLevel; const gold = (kb ? kb[Math.min(t.level, kb.length) - 1] : C.killGold.base) + (first ? C.killGold.firstBlood : 0);
      const KB = (this.classic ? killBountyJson.map11 : killBountyJson.map12); const vs = t.streak; t.streak = 0;
      const bounty = vs >= KB.start ? Math.min(KB.cap, KB.perKill * (vs - KB.start + 1)) : 0; // gameplay1 B3：终结赏金 = 被杀者身上的连杀加成
      if (killer) { killer.k++; killer.streak++; this.grantGold(killer, gold + bounty, t.x, t.z); }
      this.roleQuest?.onTakedown(killer, assists); // gameplay1 R5：角色任务（只峡谷）
      this.atakhan?.onChampionKill(t, killer, assists); // batch2 B7：积分 / 阴霾玫瑰 / 渴血参与击杀金币
      this.passives?.onKill(killer, t, assists); // gap 被动：已算完击杀者和助攻，jungle.onChampionDeath 之前
      this.items?.onKill(killer, t, assists);
      this.runes?.onKill(killer, t, assists); // gameplay1 B2：凯旋 / 传说 / 黑暗收割
      if (this.jungle) this.jungle.onChampionDeath(this, t, killer, oldBuffs); // M5.3：红/蓝 buff 转给击杀者
      if (this.summoners) this.summoners.pets.onChampionKill(killer); // M5.3b：宠物零食
      assists.forEach(a => { a.a++; this.grantGold(a, gold * 0.5 / assists.length, t.x, t.z); });
      const xp = C.xpCurve.mExperienceGrantedForKillPerLevel[t.level - 1] ?? 0; const share = [killer, ...assists].filter((u): u is Unit => !!u && dhypot(u.x - t.x, u.z - t.z) < (C.constants.ai_ExpRadius2 ?? 1600));
      share.forEach(u => this.addXp(u, xp / share.length));
      t.d++; t.damagers.clear();
      const D = C.deathTimes; let dt = D.mTimeDeadPerLevel[Math.min(t.level, D.mTimeDeadPerLevel.length) - 1];
      if (D.mScalingPoints) dt *= deathScale(D, this.time); // M5.2 峡谷：分段增长（mScalingPoints）
      else if (this.time > D.mScalingStartTime) dt *= Math.min(D.mScalingPercentCap, 1 + Math.floor((this.time - D.mScalingStartTime) / D.mScalingIncrementTime) * D.mScalingPercentIncrease);
      t.respawnAt = this.time + dt;
      this.events.push({ t: 'kill', killer, victim: t, assists, gold: gold + (killer ? bounty : 0), first, bounty: killer ? bounty : 0, streak: vs });
    } else if (t.kind === 'turret' && this.classic) {
      this.plating?.onKill(t, src); // gameplay1 R2：最后一块镀层随塔倒结算
      this.roleQuest?.onTurret(t, src); // gameplay1 R5
      this.passives?.onKill(src, t, []);
      this.items?.onKill(src, t, []);
      const all = this.units.filter(c => c.kind === 'champion' && c.team !== t.team); const glob = t.rec.globalGold ?? 0; all.forEach(c => this.grantGold(c, glob));
      const near = enemies.filter(c => dhypot(c.x - t.x, c.z - t.z) < ASSUME.srLocalGoldRadius); const loc = ASSUME.srTurretLocalGold[t.sub] ?? 0;
      near.forEach(c => this.grantGold(c, loc / near.length, t.x, t.z));
      this.events.push({ t: 'kill', killer: src, victim: t, assists: [], gold: glob + (near.length ? loc / near.length : 0), first: false });
    } else if (t.kind === 'turret') {
      this.passives?.onKill(src, t, []);
      this.items?.onKill(src, t, []);
      enemies.concat(this.units.filter(c => c.kind === 'champion' && !c.alive && c.team !== t.team)).forEach(c => this.grantGold(c, ASSUME.turretGlobalGold));
      this.events.push({ t: 'kill', killer: src, victim: t, assists: [], gold: ASSUME.turretGlobalGold, first: false });
    } else if (t.kind === 'inhibitor') {
      this.passives?.onKill(src, t, []);
      this.items?.onKill(src, t, []);
      t.respawnAt = this.time + ASSUME.inhibitorRespawn; this.units.filter(c => c.kind === 'champion' && c.team !== t.team).forEach(c => this.grantGold(c, this.classic ? ASSUME.srInhibGold : ASSUME.inhibGlobalGold));
      this.events.push({ t: 'kill', killer: src, victim: t, assists: [], gold: ASSUME.inhibGlobalGold, first: false });
    } else if (t.kind === 'nexus') {
      this.passives?.onKill(src, t, []);
      this.items?.onKill(src, t, []);
      this.winner = enemyOf(t.team); this.events.push({ t: 'end', winner: this.winner, nexus: t });
    }
  }
  addBuff(u: Unit, b: Buff) {
    if (!u.alive) return;
    if ((u.invuln || u.gateUntargetable || u.sumUntargetable) && b.src && b.src.team !== u.team && b.kind !== 'shield') return; // audit_3 P1-4：金身 / 复活甲停滞、传送 / 传送门飞行期间不吃敌方控制 / 减益
    if (this.items?.trySpellShield(u, b)) return; // gap 装备 #3：女妖面纱拦下一次敌方技能控制（物品光环/标了 data.item 的不拦）
    if (b.kind === 'knockup') { this.cancelWindup(u); u.dash = null; }
    if (b.kind === 'stun' || b.kind === 'knockup') { this.cancelWindup(u); } // audit_3 P1-1
    // gap 装备 #2 修正第 1 批：减速从这里吃减速抗性（艾希冰霜射击走 addBuff，不经过 applyCc）。
    // 韧性也在这里按 CC 种类折时长，公式 min(dur, max(0.3, dur×(1−韧性)))，短于 0.3 秒的不被拉长。无韧性/无抗性时时长和幅度都不变。
    const isSlow = b.kind === 'slow' || b.kind === 'asSlow';
    const isCc = isSlow || b.kind === 'stun' || b.kind === 'root' || b.kind === 'silence' || b.kind === 'blind';
    if (isSlow && (u.slowResist || 0) > 0) b.amount *= (1 - u.slowResist);
    if (isCc) {
      const dur = b.until - this.time;
      const ten = this.summoners ? this.summoners.tenacity(u) : (u.tenacity || 0); // gap B2：净化的临时韧性（没放净化时返回 u.tenacity，结果不变）
      const adj = ten < 0 ? dur * (1 - ten) : ten ? Math.min(dur, Math.max(0.3, dur * (1 - ten))) : dur; // gameplay2 B6：负韧性（只有峡谷河蟹 −100%）拉长控制；大乱斗没有负韧性，结果不变
      b.until = this.time + adj;
    }
    if (b.kind === 'shield' && this.items) b.amount = this.items.modifyShield(u, b.src ?? null, b.amount); // gap 装备 #3：振奋盔甲承受护盾 / 治疗护盾强度
    u.buffs.push(b);
    if (b.kind === 'shield') this.items?.onShield(u, b.src ?? null, b.amount, b.until); /* gameplay1 B1：多传 until 给月石 */ // gap 装备 #2：炽热香炉「治疗或护盾」
    if (b.src && b.src !== u) this.items?.onOutgoingBuff(b.src, u, b); // gap 装备 #3：凛冬之临 / 自然之力叠层
    this.runes?.onBuff(u, b); // gameplay1 B2：余震 / 电刑 / 相位猛冲（施加控制）、艾黎（给友军护盾）
  }

  // ---------------- 普攻 ----------------
  inRange(u: Unit, t: Unit, extra = 0) { const bonus = (this.passives?.attackRangeBonus(u, t) ?? 0) + (this.items?.attackRangeBonus(u, t) ?? 0); return dhypot(t.x - u.x, t.z - u.z) <= u.range + bonus + u.gameplayRadius + t.gameplayRadius + extra; } // round3 P1-b：边缘距 = range + 己 gameplayRadius + 目标 gameplayRadius（Wiki Edge range / Unit radius；去掉无出处的 0.5 系数，spec_1to1.md B9 / §10-4）；audit_3：边缘距用 gameplayRadius // gap 被动 #5 / 装备：加成都为 0 时与原来逐字节相同
  private attackStep(u: Unit, dt: number) {
    const t = u.target!;
    if (u.windup) {
      u.windup.t -= dt; { A2[0] = t.x - u.x; A2[1] = t.z - u.z; datan2A(); u.face = A2[2]; }
      if (u.windup.t <= 0) { const tt = u.windup.target; u.windup = null; if (tt.alive && this.inRange(u, tt, 200)) this.fireAttack(u, tt); }
      return true;
    }
    if (u.atkTimer > 0) return this.inRange(u, t);
    if (!this.inRange(u, t)) return false;
    const as = u.attackSpeed; u.atkTimer = 1 / as; u.windup = { t: u.windupFrac / as, target: t };
    { A2[0] = t.x - u.x; A2[1] = t.z - u.z; datan2A(); u.face = A2[2]; }
    this.events.push({ t: 'anim', u, clip: 'attack', speed: Math.max(1, as / u.baseAs) });
    return true;
  }
  private fireAttack(u: Unit, t: Unit) {
    const hit = (tt: Unit) => this.attackHit(u, tt);
    if (u.missileSpeed > 0) {
      const k = u.team === 100 ? 'projectile' : 'projectileChaos';
      const vfx: VfxSprite | undefined = u.kind === 'turret' ? SHARED_VFX.turret[k] : u.kind === 'minion' ? SHARED_VFX.minionRanged[k] : u.def?.spells.basicAttack?.projectile;
      this.spawnProjectile({ owner: u, homing: t, speed: u.missileSpeed, onHit: tt => hit(tt), vfx, y: u.kind === 'turret' ? 520 : 100 });
    } else hit(t);
  }
  attackHit(u: Unit, t: Unit) {
    if (!t.alive) return;
    let raw = u.ad; let type: 'physical' | 'magic' | 'true' = 'physical';
    if (u.kind === 'turret') {
      if (u.sub === 'shrine') { this.damage(u, t, raw, 'true', true); return; }
      if (t.kind === 'minion') { raw = t.maxHp * (ASSUME.turretVsMinionPct[t.sub] ?? 0.3); type = 'true'; }
      else if (t.kind === 'champion') { if (u.heatTarget === t) u.heat = Math.min(ASSUME.turretHeatMax, u.heat + ASSUME.turretHeatPerShot); else { u.heat = 0; u.heatTarget = t; } raw *= 1 + u.heat; }
      this.events.push({ t: 'vfx', s: SHARED_VFX.turret.hit, x: t.x, z: t.z });
    }
    const na = u.buffs.find(b => b.kind === 'nextAttack');
    if (u.blinded && u.kind !== 'turret') return; // M4：致盲（提莫 Q）
    if (na) { raw = u.ad * na.amount + (na.data?.base ?? 0); u.buffs = u.buffs.filter(b => b !== na); if (na.data?.cc) this.applyCc(u, t, na.data.cc); }
    let crit = false;
    if (this.crit && u.kind === 'champion') { const r = this.crit.roll(u, t); if (r) { raw *= r.mul; crit = true; } } // gap 暴击：只乘普攻 raw，强化普攻额外段不在这里乘
    if (this.items && u.kind === 'champion') { const m = this.items.modifyAttackRaw(u, t, raw, crit); raw = m.raw; crit = m.crit; } // gap 装备 #2：焚天光盾打击（强制暴击）
    this.damage(u, t, raw, type, true, crit ? { crit: true } : undefined);
    this.passives?.onAttackHit(u, t, crit); // gap 被动：普攻命中后；jungle.onAttackHit 之前。crit 给艾希强化减速。致盲已在前面 return，不会走到这里
    this.items?.onAttackHit(u, t, crit); // gap 装备：第 0 批空实现
    if (this.jungle) this.jungle.onAttackHit(this, u, t); // M5.3：红 buff / 虚空幼虫
    this.atakhan?.onAttackHit(u, t); // batch2 B7：厄塔汗普攻附带伤害 / 脆弱
    const ems = u.buffs.filter(b => b.kind === 'empower'); const em = ems[0];
    for (const e of ems.slice(1)) if (e.data?.stack) { const x = e.amount + (e.data.ap ?? 0) * u.ap + (e.data.ad !== undefined ? e.data.ad * u.ad : 0) + (e.data.maxHp !== undefined ? e.data.maxHp * t.maxHp : 0); this.damage(u, t, x, e.data.type ?? 'magic'); } // M4：可叠加的强化普攻（薇恩 W+R 等）
    if (em && t.alive !== undefined) {
      const extra = em.amount + (em.data.ap ?? 0) * u.ap + (em.data.armor ?? 0) * u.armor + (em.data.ad !== undefined ? em.data.ad * u.ad : 0) + (em.data.maxHp !== undefined ? em.data.maxHp * t.maxHp : 0);
      this.damage(u, t, extra, em.data.type ?? 'magic');
      if (em.data.splash) for (const o of this.enemiesNear(u.team, t.x, t.z, em.data.splash)) if (o !== t) this.damage(u, o, extra, 'magic');
    }
  }
  applyCc(src: Unit, t: Unit, cc: { type: string; amount: number; duration: number }) {
    const kind = cc.type === 'attackSlow' ? 'asSlow' : (cc.type as Buff['kind']);
    // gap 装备 #2：韧性和减速抗性改在 addBuff 里统一折算，避免 applyCc 与 addBuff 走两套。击飞不加进 CC 列表，不受韧性。
    this.addBuff(t, { kind, until: this.time + cc.duration, amount: cc.amount ?? 0, src });
  }

  // ---------------- 弹道 ----------------
  spawnProjectile(o: Partial<Projectile> & { owner: Unit; onHit: Projectile['onHit']; speed: number }): Projectile {
    const u = o.owner; const p: Projectile = {
      id: NEXT_ID++, team: u.team, x: o.x ?? u.x, z: o.z ?? u.z, px: o.x ?? u.x, pz: o.z ?? u.z, y: o.y ?? 100, dx: o.dx ?? 0, dz: o.dz ?? 0,
      maxDist: o.maxDist ?? 1e9, travelled: 0, width: o.width ?? 0, homing: o.homing ?? null, dest: o.dest ?? null, stopAt: o.stopAt ?? 'none',
      hit: o.hit ?? new Set(), alive: true, hitIndex: 0, ...o,
    } as Projectile;
    this.projectiles.push(p); return p;
  }
  private stepProjectiles(dt: number) {
    let h1 = 0, h2 = 0; // r3_rift_alloc：轴向粗筛的临时量
    const ps = this.projectiles, us = this.units; // round3 sim_alloc：for-of 改下标循环（数组本身 / 长度每圈重读，与 for-of 迭代器看到的增删一致），不再每圈新建迭代结果对象
    for (let pi = 0; pi < ps.length; pi++) {
      const p = ps[pi];
      if (!p.alive) continue; p.px = p.x; p.pz = p.z; const step = p.speed * dt;
      if (p.homing) {
        const t = p.homing; if (!t.alive) { p.alive = false; continue; }
        const dx = t.x - p.x, dz = t.z - p.z, d = Math.sqrt(dx * dx + dz * dz);
        if (d <= step + t.gameplayRadius * 0.5) { p.x = t.x; p.z = t.z; p.alive = false; p.onHit(t, p); continue; }
        p.dx = dx / d; p.dz = dz / d; p.x += p.dx * step; p.z += p.dz * step; continue;
      }
      if (p.dest) {
        const dx = p.dest[0] - p.x, dz = p.dest[1] - p.z, d = Math.sqrt(dx * dx + dz * dz);
        if (d <= step) { p.x = p.dest[0]; p.z = p.dest[1]; p.alive = false; p.onEnd?.(p.x, p.z); continue; }
        p.dx = dx / d; p.dz = dz / d; p.x += p.dx * step; p.z += p.dz * step; continue;
      }
      // 直线技能：扫掠检测（每段起止点到单位的距离）
      // round3 P1-4：最后一步夹到 maxDist（不再多飞最多一步），终点按指示器矩形的平头截线判（目标碰撞圈碰到截线才算），实际最远命中 = 射程 + 目标 gameplayRadius（spec B1/B8）
      const st = Math.min(step, p.maxDist - p.travelled);
      const x0 = p.x, z0 = p.z; p.x += p.dx * st; p.z += p.dz * st; p.travelled += st; if (p.travelled >= p.maxDist - 1e-6) p.travelled = p.maxDist; /* 浮点残差：射程恰为步长整数倍时（如 1000 = 6×166.67）会剩 1e-13 再飞一个零长步，终点退化成圆头，多命中 1 个目标半径 */ const last = p.travelled >= p.maxDist;
      for (let ui = 0; ui < us.length; ui++) {
        const u = us[ui];
        if (!u.alive || u.team === p.team || p.hit.has(u) || u.isStructure || u.invuln || u.gateUntargetable || u.sumUntargetable) continue; // audit_3 P1-4：停滞 / 传送 / 传送门飞行不挡不吃
        if (p.stopAt === 'champion' && u.kind !== 'champion' && !p.width) continue;
        if (p.filter && !p.filter(u)) continue;
        const r = p.width / 2 + u.gameplayRadius; const ex = p.x - x0, ez = p.z - z0; const L2 = ex * ex + ez * ez || 1;
        const kr = ((u.x - x0) * ex + (u.z - z0) * ez) / L2;
        if (kr > 1) { // 目标在本段前端之外：超出射程截线 + 目标半径的不算；最后一步用平头（只看横向距离），不用圆头
          const sl = Math.sqrt(ex * ex + ez * ez) || 1; const beyond = (kr - 1) * sl;
          if (p.travelled + beyond > p.maxDist + u.gameplayRadius) continue;
          if (last) { if (Math.abs((u.x - x0) * ez - (u.z - z0) * ex) / sl > r) continue; }
          else if (((h1 = u.x - p.x) > r || h1 < -r || (h2 = u.z - p.z) > r || h2 < -r || Math.sqrt(h1 * h1 + h2 * h2) > r)) continue;
        } else if (kr < 0) { // 目标在本段起点之后：落后弹道起点（如阿狸 Q 回程从最远点出发）超过目标半径的不算；越过起点截线的按平头判
          const sl = Math.sqrt(ex * ex + ez * ez) || 1; const behind = -kr * sl - (p.travelled - st);
          if (behind > u.gameplayRadius) continue;
          if (behind > 0) { if (Math.abs((u.x - x0) * ez - (u.z - z0) * ex) / sl > r) continue; }
          else if (((h1 = u.x - x0) > r || h1 < -r || (h2 = u.z - z0) > r || h2 < -r || Math.sqrt(h1 * h1 + h2 * h2) > r)) continue;
        } else {
          const cx = x0 + ex * kr, cz = z0 + ez * kr;
          if (((h1 = u.x - cx) > r || h1 < -r || (h2 = u.z - cz) > r || h2 < -r || Math.sqrt(h1 * h1 + h2 * h2) > r)) continue;
        }
        if (p.stopAt === 'champion' && u.kind !== 'champion') continue;
        p.hit.add(u); p.onHit(u, p); p.hitIndex++;
        if (p.stopAt !== 'none') { p.alive = false; p.onEnd?.(p.x, p.z); break; }
      }
      if (p.alive && p.travelled >= p.maxDist) { p.alive = false; p.onEnd?.(p.x, p.z); }
    }
    if (this.walls.length) { // M4：风墙挡弹道
      this.walls = this.walls.filter(w => w.until > this.time);
      const cross = (ax: number, az: number, bx: number, bz: number, w: { x1: number; z1: number; x2: number; z2: number }) => { const d = (x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) => (x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1); return d(w.x1, w.z1, w.x2, w.z2, ax, az) * d(w.x1, w.z1, w.x2, w.z2, bx, bz) <= 0 && d(ax, az, bx, bz, w.x1, w.z1) * d(ax, az, bx, bz, w.x2, w.z2) <= 0; };
      for (const p of this.projectiles) if (p.alive && !p.noWall && p.owner.kind !== 'turret' && this.walls.some(w => w.team !== p.team && cross(p.px, p.pz, p.x, p.z, w))) p.alive = false;
    }
    { let dead = false; for (let i = 0; i < ps.length; i++) if (!ps[i].alive) { dead = true; break; } if (dead) this.projectiles = this.projectiles.filter(p => p.alive); }
  }

  // ---------------- 查询 ----------------
  enemiesNear(team: Team, x: number, z: number, r: number, filter?: (u: Unit) => boolean) {
    return this.units.filter(u => u.alive && u.team !== team && !u.isStructure && !u.invuln && !u.gateUntargetable && !u.sumUntargetable && dhypot(u.x - x, u.z - z) <= r + u.gameplayRadius && (!filter || filter(u))); // audit_3 P1-4 / gameplayRadius
  }
  champions(team?: Team) { return this.units.filter(u => u.kind === 'champion' && (team === undefined || u.team === team)); }
  /** 沿兵线的推进量（0 = 蓝方水晶，1 = 红方水晶），按阵营换向 */
  progress(x: number, z: number, team: Team, lane?: string) {
    const L = lane ? this.lanes[lane] : undefined; if (L) { const t = polyProject(L, x, z); return team === 100 ? t : 1 - t; }
    const t = ((x - this.laneA[0]) * this.laneDir[0] + (z - this.laneA[1]) * this.laneDir[1]) / this.laneLen; return team === 100 ? t : 1 - t; }
  /** M5.2：某条兵线的长度（大乱斗 / 未知兵线 = 唯一那条） */
  laneLength(lane?: string) { const L = lane ? this.lanes[lane] : undefined; return L ? L.len : this.laneLen; }
  lanePoint(t: number, team: Team, off = 0, lane?: string): Vec {
    const L = lane ? this.lanes[lane] : undefined; if (L) return polyPoint(L, team === 100 ? t : 1 - t, team === 100 ? off : -off);
    const tt = team === 100 ? t : 1 - t; const n: Vec = [-this.laneDir[1], this.laneDir[0]];
    return [this.laneA[0] + this.laneDir[0] * this.laneLen * tt + n[0] * off, this.laneA[1] + this.laneDir[1] * this.laneLen * tt + n[1] * off];
  }
  isVisibleTo(u: Unit, team: Team) { return u.team === team || u.isStructure || u.visible[team] || (team as number) === 300; } // M5.3：中立野怪看得见所有单位

  // ---------------- 兵营 ----------------
  private stepBarracks() {
    const B = this.rules.barracks;
    if (this.classic) { this.stepBarracksClassic(); return; }
    if (this.time >= this.nextWaveAt) {
      const w = this.waveNo++; this.nextWaveAt += B.WaveSpawnIntervalSecs;
      for (const t of [100, 200] as Team[]) {
        const types: string[] = [];
        const melee = B.units.find(u => u.type === 'melee'), ranged = B.units.find(u => u.type === 'ranged'), siege = B.units.find(u => u.type === 'siege'), sup = B.units.find(u => u.type === 'super');
        const enemyInhibDown = this.units.filter(u => u.kind === 'inhibitor' && u.team !== t && !u.alive).length;
        if (sup && enemyInhibDown) for (let i = 0; i < (sup.perInhibitorDown?.[0] ?? 1) * enemyInhibDown; i++) types.push('super');
        for (let i = 0; i < (melee?.count ?? 3); i++) types.push('melee');
        if (siege?.timed) { const ph = [...siege.timed].reverse().find(p => this.time >= p.start) ?? siege.timed[0]; const c = ph.counts[w % ph.counts.length] ?? 0; for (let i = 0; i < c; i++) types.push('siege'); }
        for (let i = 0; i < (ranged?.count ?? 3); i++) types.push('ranged');
        types.forEach((ty, i) => this.spawnQueue.push({ at: this.time + i * B.MinionSpawnIntervalSecs, team: t, type: ty }));
      }
    }
    this.spawnQueue = this.spawnQueue.filter(q => { if (q.at > this.time) return true; this.spawnMinion(q.team, q.type); return false; });
  }
  /** M5.2 峡谷兵营：三路各自出兵；超级兵只在对面该路水晶枢纽被破时出（全破时按 SpawnCountPerInhibitorDown 加量）；各兵种波次按 TimedVariableWaveBehavior */
  private stepBarracksClassic() {
    const B = this.rules.barracks;
    if (this.time >= this.nextWaveAt) {
      const w = this.waveNo++; this.nextWaveAt += B.WaveSpawnIntervalSecs;
      const cnt = (ty: string) => { const c = B.units.find(u => u.type === ty); if (!c) return 0; if (c.timed) { const ph = [...c.timed].reverse().find(p => this.time >= p.start) ?? c.timed[0]; return ph.counts[w % ph.counts.length] ?? 0; } return c.count ?? 0; };
      const sup = B.units.find(u => u.type === 'super');
      for (const t of [100, 200] as Team[]) {
        const down = this.units.filter(u => u.kind === 'inhibitor' && u.team !== t && !u.alive);
        for (const lane of Object.keys(this.srPaths)) {
          const types: string[] = [];
          if (sup && down.some(u => u.laneName === lane)) { const arr = sup.perInhibitorDown ?? [1]; for (let i = 0; i < arr[Math.min(down.length, arr.length) - 1]; i++) types.push('super'); }
          for (let i = 0; i < cnt('melee'); i++) types.push('melee');
          for (let i = 0; i < cnt('siege'); i++) types.push('siege');
          for (let i = 0; i < cnt('ranged'); i++) types.push('ranged');
          types.forEach((ty, i) => this.spawnQueue.push({ at: this.time + i * B.MinionSpawnIntervalSecs, team: t, type: ty, lane }));
        }
      }
    }
    this.spawnQueue = this.spawnQueue.filter(q => { if (q.at > this.time) return true; this.spawnMinion(q.team, q.type, q.lane); return false; });
  }
  private spawnMinion(team: Team, type: string, lane?: string) {
    const B = this.rules.barracks; const side = team === 100 ? 'Order' : 'Chaos'; const pre = this.classic ? 'SRU' : 'HA';
    const rec = this.rules.units[`Characters/${pre}_${side}Minion${type[0].toUpperCase()}${type.slice(1)}/CharacterRecords/Root`] ?? this.rules.units[`Characters/${pre}_OrderMinion${type[0].toUpperCase()}${type.slice(1)}/CharacterRecords/Root`];
    if (!rec) return;
    const u = new Unit('minion', team, rec); u.sub = type; u.name = `${team === 100 ? '蓝' : '红'}方${{ melee: '近战', ranged: '远程', siege: '炮车', super: '超级' }[type] ?? ''}小兵`;
    this.initStats(u);
    const up = B.units.find(x => x.type === type)?.upgrade as MinionUpgrade | undefined; const n = Math.max(0, Math.floor((this.time - B.InitialSpawnTimeSecs) / B.UpgradeIntervalSecs));
    if (up) {
      const early = Math.min(n, B.UpgradesBeforeLateGameScaling), late = Math.max(0, n - B.UpgradesBeforeLateGameScaling);
      const hpB = Math.min(up.HpMaxBonus ?? 1e9, (up.HPUpgrade ?? 0) * early + (up.HPUpgradeLate ?? up.HPUpgrade ?? 0) * late);
      u.maxHp = u.hp = rec.hp + hpB; u.ad = rec.ad + Math.min(up.DamageMax ?? 1e9, (up.DamageUpgrade ?? 0) * early + (up.DamageUpgradeLate ?? up.DamageUpgrade ?? 0) * late); u.armor += (up.ArmorUpgrade ?? 0) * n; u.mr += (up.MagicResistance ?? 0) * n;
    }
    u.upgrades = n;
    const msUps = Math.min(B.MoveSpeedIncreaseMaxTimes, Math.max(0, Math.floor((this.time - B.MoveSpeedIncreaseInitialDelaySecs) / B.MoveSpeedIncreaseIntervalSecs) + 1));
    if (this.time >= B.MoveSpeedIncreaseInitialDelaySecs) u.ms += msUps * B.MoveSpeedIncreaseIncrement;
    if (lane && this.srPaths[lane]) { u.lane = this.srPaths[lane][team]; u.laneIdx = 1; u.laneName = lane; } else { u.lane = this.lanePath[team]; u.laneIdx = this.laneStart[team]; }
    u.laneOff = ((this.units.length * 37) % 5 - 2) * 45;
    const [x, z] = u.lane[u.laneIdx - 1] ?? u.lane[0]; u.x = u.px = x; u.z = u.pz = z;
    const nx = u.lane[u.laneIdx] ?? [x, z]; u.face = datan2(nx[0] - x, nx[1] - z);
    this.units.push(u); this.events.push({ t: 'spawn', u });
  }
  /** round3：后门保护的恢复延迟——记录该建筑最近一次有敌方小兵在旁（ASSUME.srBackdoorRadius 内）的时刻；只峡谷，不分配对象 */
  /** round3 P2（spec §10-18）：后门保护的「解除者」= 建筑半径内的敌方小兵，或敌方「召唤出的峡谷先锋」（ai.herald，jungle.summonHerald 置位）。Wiki Turret「Reinforced Armor」：「when no enemy minions or Summoned Rift Herald are nearby」（非 wad 读数）；野区里的中立先锋 / 宠物 / 陷阱 / 守卫不解除（同页 "Pets, traps, and neutral monsters do not deactivate this effect"）。半径沿用 srBackdoorRadius（推断，待核实：Wiki 未给）。不分配对象 */
  private backdoorBroken(s: Unit): boolean {
    // r3_rift_alloc：原版对每个单位调 dhypot（非内联调用装箱 double 实参，建筑 ~30 个 × 单位 ~100 × 30 tick/s ≈ 峡谷模拟层最大分配源）。
    // 改成内联同式 Math.sqrt(dx*dx+dz*dz)（位一致）+ 轴向粗筛（|dx| 或 |dz| > R+1 时 sqrt(dx²+dz²) 必 ≥ R，不可能 < R；NaN 比较为 false 照常落到 sqrt，结果同原版）；判定条件与 backdoorBreaker 逐项相同、顺序相同。
    const R = ASSUME.srBackdoorRadius, lim = R + 1, us = this.units, sx = s.x, sz = s.z, st = s.team;
    for (let k = 0; k < us.length; k++) {
      const m = us[k]; if (!m.alive || m.team === st) continue;
      if (m.kind !== 'minion' && !(m.kind === 'monster' && m.ai?.herald === true)) continue;
      const dx = m.x - sx; if (dx > lim || dx < -lim) continue;
      const dz = m.z - sz; if (dz > lim || dz < -lim) continue;
      if (Math.sqrt(dx * dx + dz * dz) < R) return true;
    }
    return false;
  }
  private trackBackdoor(s: Unit) { if (this.backdoorBroken(s)) s.bdMinionAt = this.time; }
  private thinkMinion(u: Unit) {
    const A = ASSUME.minionAcquire; let t = u.target;
    if (t && (!t.alive || !t.targetable || dhypot(t.x - u.x, t.z - u.z) > A + 400 || !this.isVisibleTo(t, u.team))) t = null;
    // 呼救：敌方英雄攻击我方英雄 → 附近小兵转火
    const help = this.units.find(c => c.kind === 'champion' && c.alive && c.team !== u.team && this.time - c.champAggroAt < 2 && c.aggroVictimTeam === u.team && dhypot(c.x - u.x, c.z - u.z) < ASSUME.callForHelp && this.isVisibleTo(c, u.team));
    if (help && (!t || t.kind !== 'champion')) { t = help; u.helpAt = this.time; }
    // M5.2 峡谷：呼救仇恨只持续一小段时间（不再追着英雄一直打），之后按正常优先级重新选目标；大乱斗不变
    if (this.classic && t && t.kind === 'champion' && !help && this.time - (u.helpAt ?? -99) > 2.5) t = null;
    if (!t) {
      let best: Unit | null = null, bs = 1e9;
      for (let _i2 = 0, _a2 = this.units; _i2 < _a2.length; _i2++) { const o = _a2[_i2];
        if (!o.alive || o.team === u.team || o.kind === 'ward' || (o.isStructure && !o.targetable) || o.invuln || !this.isVisibleTo(o, u.team) || (o.team as number) === 300) continue;
        const d = dhypot(o.x - u.x, o.z - u.z); if (d > A + o.gameplayRadius) continue;
        const s = d + (o.kind === 'minion' ? 0 : o.isStructure ? 300 : (this.rules.constants.ai_MinionTargetingHeroBoost ?? 150) + 600);
        if (s < bs) { bs = s; best = o; }
      }
      t = best;
    }
    u.target = t;
  }
  /** round3 sim_alloc：塔的「射程内可选目标」判定（原 thinkTurret 里每塔每 tick 新建的 inR 闭包，条件与顺序不变） */
  private turretInR(u: Unit, o: Unit) {
    // r3_rift_alloc：先做不涉及浮点的纯布尔判定（死亡 / 同队 / 建筑 / 守卫 / 中立），再做距离；各条件都无副作用，顺序不影响结果（原来是 targetable && 异队 && 非建筑 && 非守卫 && 非中立 && 距离 && 可见）。R 不再作为 double 实参传入（非内联调用会装箱），改在内部读 u.range
    if (!o.alive || o.team === u.team || o.isStructure || o.kind === 'ward' || (o.team as number) === 300) return false;
    const R = u.range, gr = o.gpRadius ?? o.radius, lim = R + gr + 1, dx = o.x - u.x; /* gr = o.gameplayRadius（同式，直接读字段） */ if (dx > lim || dx < -lim) return false;
    const dz = o.z - u.z; if (dz > lim || dz < -lim) return false;
    return o.targetable && Math.sqrt(dx * dx + dz * dz) <= R + gr && this.isVisibleTo(o, u.team);
  }
  private thinkTurret(u: Unit) {
    // round3 P1-a 塔仇恨（Wiki Turret「Target selection」，非 wad 读数，https://wiki.leagueoflegends.com/en-us/Turret ；spec_1to1.md D6）：
    // ① 塔「正在打英雄」时不转火；② 塔没在打英雄时，敌方英雄刚（事件触发：本拍或上一拍）对「距本塔 TURRET_AGGRO_RANGE=1400 内」的友方英雄造成伤害 → 转打该英雄；
    // ③ 攻击者须已在塔射程内（inR）：塔打不到射程外的目标，进圈后下一拍 u.target && inR 判定会把它丢掉，所以这里不放行射程外目标；④ 持续到目标死亡 / 离开射程 / 不可选中（下面的 inR 保持）。
    if (!(u.target && u.target.kind === 'champion' && this.turretInR(u, u.target))) {
      const win = this.lastDt * 1.001 + 1e-9;
      let agg: Unit | undefined; const us = this.units;
      for (let k = 0; k < us.length; k++) { const c = us[k]; if (c.kind === 'champion' && this.turretInR(u, c) && this.time - c.champAggroAt <= win && c.aggroVictimTeam === u.team && dhypot(c.aggroVictimX - u.x, c.aggroVictimZ - u.z) <= TURRET_AGGRO_RANGE) { agg = c; break; } }
      if (agg && u.target !== agg) { u.target = agg; u.atkTimer = Math.min(u.atkTimer, 0.2); return; }
    }
    if (u.target && this.turretInR(u, u.target)) return;
    // 目标优先级：炮车 / 超级兵 0 < 近战兵 1（含未知类型）< 远程兵 2 < 其他 10，再按距离；取最小值（同分取单位表里靠前的，与原来的稳定排序取 [0] 相同），不再新建 cand 数组 / 比较闭包
    let best: Unit | null = null, bp = 0; const us = this.units;
    for (let k = 0; k < us.length; k++) {
      const o = us[k]; if (!this.turretInR(u, o)) continue;
      const cls = o.kind === 'minion' ? (o.sub === 'siege' || o.sub === 'super' ? 0 : o.sub === 'ranged' ? 2 : 1) : 10;
      const p = cls * 1e4 + dhypot(o.x - u.x, o.z - u.z);
      if (best === null || p < bp) { best = o; bp = p; }
    }
    u.target = best; u.heat = 0;
  }

  // ---------------- 移动 ----------------
  /** r3_wall_slide2：贴墙滑用的导航格边界轮廓（懒建；元素地形改了导航格 nav.rev 变就重建）；不进 stateHash */
  private wallC: WallContour | null = null; private wallBuf: number[] = []; private wallWalk: number[] = [0, 0, 0, 0]; private wallCand = new Float64Array(48);
  wallContour() { if (!this.wallC || this.wallC.rev !== this.nav.rev) this.wallC = new WallContour(this.nav); return this.wallC; }
  private joyGridOut: number[] = [0, 0];
  private joyTrapOut: number[] = [0, 0];
  /** r3_wall_slide2 v8.2：判断前方直走撞点 (hx, hz) 是否是进得去出不来的凹兜（如 #70 50–54°）。
   *  先从 (hx, hz) 沿 ±30° / ±55° 射 4 条 55 单位探测线（均在 ±60° 出口扇区内，耗时 <0.5 µs）：
   *  任一条通畅即证明撞点一定有路，立刻返回 false，保证 99% 普通斜墙零开销、不抬高 p99；
   *  仅在 4 条全被挡时再用 gridExit + contExit 精确复判，两项皆无路才判定为死兜 */
  private isPocketTrap(u: Unit, hx: number, hz: number, dx: number, dz: number): boolean {
    const probe = (c: number, sn: number) => {
      const ux = dx * c - dz * sn, uz = dx * sn + dz * c;
      for (let k = 10; k <= 55; k += 10) if (!this.nav.walkable(hx + ux * k, hz + uz * k)) return false;
      return this.nav.walkable(hx + ux * 55, hz + uz * 55);
    };
    const C30 = 0.8660254037844386, S30 = 0.5, C55 = 0.573576436351046, S55 = 0.8191520442889918;
    if (probe(C30, S30) || probe(C30, -S30) || probe(C55, S55) || probe(C55, -S55)) return false;
    const hci = this.nav.cellIdx(hx, hz);
    if (u.joyTPI === hci && u.joyTPR === this.nav.rev && dx * u.joyTPDX + dz * u.joyTPDZ > 0.9997 && Math.abs(hx - u.joyTPX) < 12 && Math.abs(hz - u.joyTPZ) < 12) return u.joyTPV;
    const wc = this.wallContour();
    const o = this.joyTrapOut;
    const trap = !wc.gridExit(hx, hz, dx, dz, 400, 50, o) && !wc.contExit(hx, hz, dx, dz, 400, 50, o);
    u.joyTPI = hci; u.joyTPR = this.nav.rev; u.joyTPX = hx; u.joyTPZ = hz; u.joyTPDX = dx; u.joyTPDZ = dz; u.joyTPV = trap;
    return trap;
  }
  /** r3_wall_slide2 v8：contExit 选定出口点后（3 s 内、摇杆变向 < 20°），每拍从当前位置沿可见图最短路朝出口点走；到了（< 1）、够不着、摇杆变向就取消，回到正常逻辑 */
  private joyCommit(u: Unit, dx: number, dz: number): [number, number] | null {
    if (dx * u.joyXDX + dz * u.joyXDZ <= 0.9396926207859084) { u.joyXT = -1; return null; }
    const tx = u.joyXX, tz = u.joyXZ; if ((u.x - tx) * (u.x - tx) + (u.z - tz) * (u.z - tz) < 1) { u.joyXT = -1; return null; }
    const o = this.joyGridOut; if (!this.wallContour().pathTo(u.x, u.z, tx, tz, 450, o)) { u.joyXT = -1; return null; }
    const ex = o[0] - u.x, ez = o[1] - u.z, l = Math.sqrt(ex * ex + ez * ez); if (l < 1e-6) { u.joyXT = -1; return null; }
    u.joySX = ex / l; u.joySZ = ez / l; u.joyPX = u.joySX; u.joyPZ = u.joySZ; u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; return [o[0], o[1]];
  }
  /** r3_wall_slide2 v7：轮廓找不到出口时按导航格判（同验收死角判据：路程 ≤ 400、±60° 扇区、离开 > 50）。有出口 → 朝路径下一格走；没有 → 死角站住（续上锁定）。
   *  每个单位缓存上次的格与摇杆方向，站在死角里不重复算；缓存不进 stateHash */
  private joyGrid(u: Unit, dx: number, dz: number, lockOk: boolean, commit = false): [number, number] | null {
    const ci = this.nav.cellIdx(u.x, u.z);
    if (u.joyGI === ci && u.joyGR === this.nav.rev && dx * u.joyGDX + dz * u.joyGDZ > 0.9997 && Math.abs(u.x - u.joyGPX) < 0.5 && Math.abs(u.z - u.joyGPZ) < 0.5) { if (lockOk) { u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; } return null; } // 同一格、摇杆变化 < 1.4°：上次判过是死角
    const o = this.joyGridOut;
    const wcn = this.wallContour(), viaGrid = wcn.gridExit(u.x, u.z, dx, dz, 400, 50, o), viaCont = !viaGrid && wcn.contExit(u.x, u.z, dx, dz, 400, 45, o); // 连续出口门槛 45（验收 50）：采样（2° / 6）会漏掉刚过 50 的出口，留 5 的余量，停点的前进量才稳定 ≤ 50
    if (viaGrid || viaCont) {
      u.joyGI = -1; const ex = o[0] - u.x, ez = o[1] - u.z, l = Math.sqrt(ex * ex + ez * ez);
      const bk = ex * dx + ez * dz < 0;
      if (viaCont || commit || bk) { u.joyXX = wcn.cxX; u.joyXZ = wcn.cxZ; u.joyXT = this.time + 3; u.joyXDX = dx; u.joyXDZ = dz; } // v8 / v8.2：选定出口点后持续沿可见图最短路走出，避免下一拍被 DP 轮廓带回凹兜来回抖
      if (l > 1e-6) { u.joySX = ex / l; u.joySZ = ez / l; u.joyPX = u.joySX; u.joyPZ = u.joySZ; u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; u.joyBk = bk; }
      return [o[0], o[1]];
    }
    u.joyGI = ci; u.joyGDX = dx; u.joyGDZ = dz; u.joyGPX = u.x; u.joyGPZ = u.z; u.joyGR = this.nav.rev; if (lockOk) { u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; } return null;
  }

  /** 空气墙修复 #1（只峡谷，摇杆）：朝 (x, z) 方向的直线上能走多远就走多远；前方 < 30 就贴墙滑。
   *  r3_wall_slide2（根因修复，全图统一，不再分出生区）：墙的法线 / 切线取导航格真实边界轮廓（wallContour.ts：格边串环 + Douglas–Peucker 简化）的简化段，
   *  不再用周围 16 方向射线采样估法线（斜墙格子是阶梯状，采样法线会随位置跳，正对时切向分量在 0 附近来回变号 → 换边抖）。
   *  贴墙时把摇杆方向投到附近边界段的切线上（候选 = 附近每条段的 ±切线，切线方向撞墙就往离墙一侧偏 10°–80°）：
   *   - 有锁定方向（上一次滑的切线，0.5 秒内、摇杆方向变化 < 20°）：取与锁定方向最接近的候选；只有摇杆越过墙法线到另一侧超过 20°（切向分量 < -sin20°）才换边（滞回）。
   *     垂直顶墙（越过法线不到 20°）沿用锁定方向，不换边。
   *   - 角点：两条段的公共顶点附近两条段都在候选里，按两条段的切线和摇杆方向（有锁定先看锁定）选出口；滑出后靠锁定方向 + 「仍贴着摇杆顶的墙就接着滑」不被推回角里。
   *     锁定那一侧滑到头（被挡死）才掉头；所有出口都和摇杆反向超过 20°（摇杆指进凹角里面 = 死角）就站住，不倒着走。
   *   - 没有锁定：取切向分量最大的候选（平手取射线长的）。
   *  参数为设计值（推断：原版手游摇杆贴墙滑动，没有 wad 读数） */
  private joyTarget(u: Unit, x: number, z: number): [number, number] | null {
    let dx = x - u.x, dz = z - u.z; const d = dhypot(dx, dz); if (d < 1) return null; dx /= d; dz /= d; const L = Math.min(d, 400);
    if (u.joyXT > this.time) { const c = this.joyCommit(u, dx, dz); if (c) return c; }
    const COS20 = 0.9396926207859084, SIN20 = 0.3420201433256687;
    const lockOk = (u.joySX !== 0 || u.joySZ !== 0) && this.time - u.joyST <= 0.5 + 1e-6 && dx * u.joySDX + dz * u.joySDZ > COS20;
    if (!lockOk) { u.joySX = 0; u.joySZ = 0; u.joyPX = 0; u.joyPZ = 0; u.joyST = -1; u.joyBk = false; }
    if (u.joyGI >= 0 && u.joyGR === this.nav.rev && u.joyGI === this.nav.cellIdx(u.x, u.z) && dx * u.joyGDX + dz * u.joyGDZ > 0.9997 && Math.abs(u.x - u.joyGPX) < 0.5 && Math.abs(u.z - u.joyGPZ) < 0.5) {
      if (lockOk) { u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; }
      return null;
    }
    const ray = (ux: number, uz: number) => { let s = 0; for (let k = 10; k <= L; k += 10) { if (!this.nav.walkable(u.x + ux * k, u.z + uz * k)) break; s = k; } return s; };
    const s0 = ray(dx, dz);
    if (s0 >= (u.joyBk ? 200 : 100)) { u.joyBk = false; return [u.x + dx * s0, u.z + dz * s0]; }
    if (s0 >= 30 && !lockOk) {
      const hx = u.x + dx * s0, hz = u.z + dz * s0;
      if (s0 > 60 || !this.isPocketTrap(u, hx, hz, dx, dz)) { u.joyBk = false; return [hx, hz]; }
      // v8.2：撞点已确认为 60 单位内死兜（如 #70 50–54°），跳过直走入兜与可能被 DP 抹平的轮廓段，直接从当前起点走连续出口并锁定
      return this.joyGrid(u, dx, dz, lockOk, true);
    }
    const wc = this.wallContour(), nb = this.wallBuf, S = wc.seg; const n = Math.min(4, wc.near(u.x, u.z, 80, nb));
    if (!n) return s0 > 0 ? [u.x + dx * s0, u.z + dz * s0] : this.joyGrid(u, dx, dz, lockOk);
    if (s0 >= 30) { // 正在贴墙滑（有锁定）、前方 30–100 才撞墙：仍贴着（40 内）摇杆顶着的那面墙就接着滑，不走一步直线又撞回墙（格子阶梯会让 s0 在 30 上下跳，直走 / 滑动交替成锯齿）
      let hug = false; for (let i = 0; i < n && !hug; i++) { const si = nb[2 * i] * 8; if (nb[2 * i + 1] <= 40 && dx * S[si + 6] + dz * S[si + 7] < -0.05) hug = true; }
      if (!hug && !u.joyBk) return [u.x + dx * s0, u.z + dz * s0]; } // 上一步是绕墙角的倒退滑（joyBk）时，前方要通畅 ≥ 200 才改直走（滞回），免得在墙角「倒退一步、直走撞一下」来回
    // 候选：附近每条边界段的 ±切线 e。每个候选沿轮廓往那边走，看能不能「绕出去往前」：走 ≤ LA 的轮廓长度内到达摇杆两侧 60° 扇区内、离起点 > 50 的点
    // （和验收的死角判据同一个扇区与门槛；LA 先 400，都到不了再放宽到 800）。到得了的才是出口；都到不了 = 死角，站住。
    // 实际这一步沿 e 走（撞墙往离墙一侧偏 10°–90°）；整体走向 m = 沿轮廓走 200 的终点方向，用来和锁定方向比较、和摇杆比较。
    const wk = this.wallWalk; let pk = -1, pv = -Infinity, fk = -1, fsc = -Infinity;
    const cand = this.wallCand; let nc = 0;
    const startPass = u.joyBk ? 1 : 0; // v8.2：正在倒退绕角时直接用 LA=800，避免 1 格 DP 跨墙短路在 pass=0 截胡后丢掉退角候选
    for (let pass = startPass; pass < 2 && nc === 0; pass++) { const LA = pass === 0 ? 400 : 800;
      for (let i = 0; i < n; i++) { const sid = nb[2 * i], si = sid * 8; const tx = S[si + 4], tz = S[si + 5], nx = S[si + 6], nz = S[si + 7];
        for (let sg = 1; sg >= -1; sg -= 2) { const ex = tx * sg, ez = tz * sg;
          const gd = wc.reach(sid, sg, u.x, u.z, dx, dz, LA, 50); if (gd < 0) continue;
          let rx = 0, rz = 0, s1 = 0; for (let deg = 0; deg <= 90; deg += 10) { const a = deg * Math.PI / 180, c = dcos(a), sn = dsin(a); rx = ex * c + nx * sn; rz = ez * c + nz * sn; s1 = ray(rx, rz); if (s1 >= 20) break; }
          if (s1 < 20) continue;
          if (rx * dx + rz * dz < -0.4) { // 倒退绕墙角：DP 线段在台阶处是斜的，会让这一步比实际墙更「往回」；能走的话往摇杆方向收（每次 10°，最多 60°），收到 e·d ≥ -0.4 为止
            const cr = rx * dz - rz * dx >= 0 ? 1 : -1; for (let deg = 10; deg <= 60; deg += 10) { const a = cr * deg * Math.PI / 180, c = dcos(a), sn = dsin(a); const qx = rx * c - rz * sn, qz = rx * sn + rz * c; const q1 = ray(qx, qz); if (q1 >= 20 && qx * dx + qz * dz >= -0.4) { rx = qx; rz = qz; s1 = q1; break; } } }
          wc.walk(sid, sg, u.x, u.z, 200, wk); let mx = wk[2] - wk[0], mz = wk[3] - wk[1]; const ml = Math.sqrt(mx * mx + mz * mz); if (ml > 1) { mx /= ml; mz /= ml; } else { mx = ex; mz = ez; }
          const o = nc * 6; cand[o] = rx; cand[o + 1] = rz; cand[o + 2] = s1; cand[o + 3] = mx; cand[o + 4] = mz; cand[o + 5] = gd; nc++;
        } } }
    if (!nc) return this.joyGrid(u, dx, dz, lockOk); // 轮廓上两边都绕不出去：按导航格再判一次（DP 简化会抹掉 ≤ 1.25 格的小凹口）
    for (let c = 0; c < nc; c++) { const o = c * 6, rx = cand[o], rz = cand[o + 1], mx = cand[o + 3], mz = cand[o + 4], mv = mx * dx + mz * dz;
      if (lockOk) {
        const revStep = u.joyBk && (u.joyPX !== 0 || u.joyPZ !== 0) && rx * u.joyPX + rz * u.joyPZ < -0.5;
        const v = mx * u.joySX + mz * u.joySZ;
        if (!revStep && v > -0.3 && v > pv) { pv = v; pk = c; }
      }
      // 没锁定时：整体走向明显顺着摇杆（≥ sin20°）的取顺得最多的；否则（基本垂直顶墙）取最快绕出去的一边（到达前进点的轮廓路程短）
      const sc = mv >= SIN20 ? 10 + mv : 1 - cand[o + 5] / 1000;
      if (sc > fsc + 1e-9) { fsc = sc; fk = c; } }
    // 滞回：锁定那一边仍是出口就一直沿它走；只有摇杆越过法线到另一边超过 20°（锁定边整体走向 m·d < -sin20°，另一边 ≥ sin20°）且当前不是倒退绕角（joyBk）才换边
    if (pk >= 0 && !u.joyBk) { const o = pk * 6, lv = cand[o + 3] * dx + cand[o + 4] * dz, f = fk * 6, fvv = cand[f + 3] * dx + cand[f + 4] * dz; if (lv < -SIN20 && fvv >= SIN20) pk = -1; }
    const ch = (pk >= 0 ? pk : fk) * 6; const prx = cand[ch], prz = cand[ch + 1], ps1 = cand[ch + 2], pex = cand[ch + 3], pez = cand[ch + 4];
    u.joySX = pex; u.joySZ = pez; u.joyPX = prx; u.joyPZ = prz; u.joySDX = dx; u.joySDZ = dz; u.joyST = this.time; u.joyBk = prx * dx + prz * dz < 0;
    return [u.x + prx * ps1, u.z + prz * ps1];
  }
  /** audit_3 P0-1：非 free 冲刺一拍。懒初始化截止时刻 until = 起点到终点距离 / 速度 + 0.25s；到点、超时或这一拍位移 < 0.5（贴墙滑不动）都结束冲刺（两张图统一） */
  stepDash(u: Unit, dt: number) {
    const d = u.dash; if (!d) return; const x0 = u.x, z0 = u.z;
    d.until ??= this.time + dhypot(d.tx - u.x, d.tz - u.z) / Math.max(1, d.speed) + 0.25;
    if (this.moveToward(u, d.tx, d.tz, dt * d.speed / Math.max(1, u.moveSpeed)) || this.time > d.until || dhypot(u.x - x0, u.z - z0) < 0.5) { u.dash = null; d.done?.(); }
  }
  private moveToward(u: Unit, tx: number, tz: number, dt: number, stopDist = 0) {
    const dx = tx - u.x, dz = tz - u.z, d = Math.sqrt(dx * dx + dz * dz); /* r3_rift_alloc：内联 dhypot（同式），少一次非内联调用的 double 装箱 */ if (d <= stopDist + 0.5) return true;
    const step = Math.min(d - stopDist, u.moveSpeed * dt); let nx = u.x + dx / d * step, nz = u.z + dz / d * step;
    if (this.classic && !this.nav.walkable(nx, nz)) { // 空气墙修复 #14（只峡谷）：前方一步进墙 → 先试把方向转 15°…75°（同角度取离目标更近的一侧），整步长走，贴着凸角绕过去；都不行再走旧的 x / z 轴滑
      A2[0] = dx; A2[1] = dz; datan2A(); const a0 = A2[2]; let bx = 0, bz = 0, found = false;
      for (let deg = 15; deg <= 75 && !found; deg += 15) { let bd = Infinity; for (let si = 0; si < 2; si++) { const sg = si === 0 ? 1 : -1; /* r3_rift_alloc：原 for-of [1,-1] 每圈新建数组+迭代器 */ const a = a0 + sg * deg * Math.PI / 180, cx = u.x + dsin(a) * step, cz = u.z + dcos(a) * step; if (!this.nav.walkable(cx, cz)) continue; const rx = tx - cx, rz = tz - cz, r = Math.sqrt(rx * rx + rz * rz); if (r < bd) { bd = r; bx = cx; bz = cz; found = true; } } }
      if (found) { u.x = bx; u.z = bz; { A2[0] = dx; A2[1] = dz; datan2A(); u.face = A2[2]; } const fx = tx - bx, fz = tz - bz; return Math.sqrt(fx * fx + fz * fz) <= stopDist + 0.5; }
    }
    if (!this.nav.walkable(nx, nz)) { if (this.nav.walkable(nx, u.z)) nz = u.z; else if (this.nav.walkable(u.x, nz)) nx = u.x; else return true; }
    u.x = nx; u.z = nz; { A2[0] = dx; A2[1] = dz; datan2A(); u.face = A2[2]; } return d - step <= stopDist + 0.5;
  }
  private followPath(u: Unit, dt: number) {
    if (u.rooted) return;
    if (this.classic) { // 空气墙修复 #14（只峡谷）：到了路点（拐角）这一帧剩下的步长接着走下一个路点，不在拐角处慢一帧；最多连走 4 个路点
      let left = dt; for (let n = 0; n < 4 && u.path.length; n++) { const wp = u.path[0], x = wp[0], z = wp[1]; /* r3_rift_alloc：数组解构走迭代器，改下标 */ const x0 = u.x, z0 = u.z; if (!this.moveToward(u, x, z, left)) break; u.path.shift(); if (!u.path.length) u.dest = null; const ux = u.x - x0, uz = u.z - z0, used = Math.sqrt(ux * ux + uz * uz); left -= used / Math.max(1, u.moveSpeed); if (left <= 1e-4 || used < 0.01) break; }
      return;
    }
    while (u.path.length) { const wp = u.path[0], x = wp[0], z = wp[1]; if (this.moveToward(u, x, z, dt)) { u.path.shift(); if (!u.path.length) u.dest = null; } break; }
  }
  private chase(u: Unit, t: Unit, dt: number) {
    if (u.rooted) return;
    if (this.nav.lineWalkable(u.x, u.z, t.x, t.z)) {
      const x0 = u.x, z0 = u.z; const stop = (u.range + (this.passives?.attackRangeBonus(u, t) ?? 0) + (this.items?.attackRangeBonus(u, t) ?? 0)) * 0.9 + t.gameplayRadius; this.moveToward(u, t.x, t.z, dt, stop); // gap 被动 #5 / 装备：加成都为 0 时与原来相同
      // M5.3（只在峡谷）：直线被墙角卡住（一步都走不动）时改走寻路；大乱斗保持原逻辑不变
      if (!this.jungle || u.x !== x0 || u.z !== z0 || dhypot(t.x - u.x, t.z - u.z) <= stop + 0.5) { u.path = []; return; }
      u.repathAt = 0;
    }
    if (this.time >= u.repathAt || !u.path.length) { const p = this.nav.findPath(u.x, u.z, t.x, t.z); u.path = p ? p.slice(1) : []; u.repathAt = this.time + 0.5; }
    const x0 = u.x, z0 = u.z; this.followPath(u, dt);
    // M5.3（只在峡谷）：站在不可走格子边缘时一步都迈不出去 → 直接朝最近的路点挪（路点本身可走）；大乱斗不变
    if (this.jungle && u.x === x0 && u.z === z0 && u.path.length) { const wp = u.path[0], x = wp[0], z = wp[1]; const dx = x - u.x, dz = z - u.z, d = Math.sqrt(dx * dx + dz * dz); if (d > 1 && d < 250 && this.nav.walkable(x, z)) { const k = Math.min(1, u.moveSpeed * dt / d); u.x += (x - u.x) * k; u.z += (z - u.z) * k; } }
  }
  isMoving(u: Unit) { return dhypot(u.x - u.px, u.z - u.pz) > 0.5; }

  // ---------------- 主循环 ----------------
  lastPrune = 0;
  step(dt: number, think?: (w: World, u: Unit) => void) {
    if ((this.winner && !this.afterWin) || this.paused) { this.units.forEach(u => { u.px = u.x; u.pz = u.z; }); return; }
    this.time += dt; this.lastDt = dt; const T = this.time;
    for (let k = 0, us0 = this.units; k < us0.length; k++) { const u = us0[k]; u.px = u.x; u.pz = u.z; }
    // 先把到期的拿出来再执行：later() 若写在 filter 回调里，新定时器会被推进原数组，随后被 this.timers = filter(...) 丢掉。
    // 施法前摇到期后 execute 里再 later 的延迟（拉克丝 E 引爆、金克丝/提莫/凯特琳陷阱、达瑞斯 Q 等）因此不会触发。同一帧里 later(0) 的新定时器留到下一拍。
    // round3 sim_alloc：没有到期 / 需丢弃的定时器时不新建数组（!(at > T) 同时覆盖 NaN 被 filter 丢掉的旧行为）
    let anyTimer = false; for (let i = 0; i < this.timers.length; i++) if (!(this.timers[i].at > T)) { anyTimer = true; break; }
    if (anyTimer) {
      const due = this.timers.filter(t => t.at <= T);
      this.timers = this.timers.filter(t => t.at > T);
      for (const t of due) t.fn();
    }
    this.stepMvm(); // gameplay1 B11
    this.stepBarracks();
    if (this.plating) this.plating.step(); // gameplay1 R2：堡垒 / 衰减
    if (this.roleQuest) this.roleQuest.step(); // gameplay1 R5：角色任务被动点数 / 打野移速
    this.plants?.step(dt); // gameplay2 B8（只峡谷）
    this.riftTerrain?.step(); // gaps B9（只峡谷）：元素锁定后过渡结束写导航
    if (this.jungle) this.jungle.step(this, dt); // M5.3 野区刷新；gameplay1 R1：龙魂持续效果用 dt
    if (this.atakhan) this.atakhan.step(dt); // batch2 B7：厄塔汗锁定 / 生成 / 技能，血玫瑰
    if (this.summoners) this.summoners.step(dt); // M5.3b 召唤师技能充能 / 宠物 / 电脑惩戒
    if (this.wards) this.wards.step(dt); // M5.4：饰品充电 / 扫描 / 守卫到期
    if (this.recall) this.recall.step(dt); // M5.5 第 2 批：玩家回城（打断检查 / 起手 → 引导 → 到达）
    // 清理死亡 5 秒以上的小兵（否则长局 units 数组无限增长）
    if (T - this.lastPrune >= 1) { this.lastPrune = T; this.units = this.units.filter(u => u.alive || (u.kind !== 'minion' && u.kind !== 'monster' && u.kind !== 'ward') || T - u.deadAt < 5); }
    // 环境金币 / 经验
    const C = this.rules.constants;
    if (T >= this.nextAmbientGold) { this.nextAmbientGold += C.ai_AmbientGoldInterval ?? 5; this.champions().forEach(c => { c.gold += C.ai_AmbientGoldAmount ?? 0; c.goldEarned += C.ai_AmbientGoldAmount ?? 0; }); }
    this.ambientXpAcc += dt; if (this.ambientXpAcc >= (C.ai_AmbientXPInterval ?? 1)) { this.ambientXpAcc -= C.ai_AmbientXPInterval ?? 1; this.champions().filter(c => c.alive).forEach(c => this.addXp(c, C.ai_AmbientXPAmount ?? 0, false, true)); }
    // 血包（逻辑在 relics.ts；只改这一段）
    stepRelics(this);
    // 传送门（逻辑在 hexgates.ts；只改这一段）
    stepHexgates(this);
    if (this.winner) for (const p of this.projectiles) if (p.alive && p.owner.kind === 'turret') p.alive = false; // r3_turret_death：胜负已分后，塔飞行中的弹道也不再结算（damage 本来就在 winner 后返回 0，这里去掉演出期间还在飞的弹体）
    for (let ui = 0, usm = this.units; ui < usm.length; ui++) {
      const u = usm[ui];
      if (u.kind === 'champion') this.shopEdge(u); // M5.5：canShop 边沿事件（只读）
      // 复活 / 重建
      if (!u.alive) {
        if (u.kind === 'champion' && T >= u.respawnAt) { u.alive = true; u.x = u.px = u.spawn[0]; u.z = u.pz = u.spawn[1]; u.hp = u.maxHp; u.mp = u.maxMp; u.buffs = []; this.events.push({ t: 'respawn', u }); }
        if (u.kind === 'inhibitor' && T >= u.respawnAt) { u.alive = true; u.hp = u.maxHp; this.events.push({ t: 'respawn', u }); }
        if (u.kind === 'champion' && !u.controlled && !u.alive) this.aiShop(u);
        continue;
      }
      { const bs = u.buffs; let exp = false; for (let i = 0; i < bs.length; i++) if (!(bs[i].until > T)) { exp = true; break; } if (exp) u.buffs = bs.filter(b => b.until > T); } // round3 sim_alloc：没有到期 buff 时不新建数组
      if (u.kind === 'champion' && this.classic && C.sp_HealthRegenPercent) this.fountainRegen(u, dt); // M5.2 峡谷泉水回复；gap 装备 #4 修正 #3：泉水走 modifyHeal（重伤/振奋，不吃治疗护盾强度）；M5.5：能量英雄走 config/fountain.json regen.energy
      if (u.kind === 'champion') { const rh = u.hpRegen * dt; u.hp = Math.min(u.maxHp, u.hp + (this.items ? this.items.modifyHeal(u, rh, u, 'regen') : rh)); u.mp = Math.min(u.maxMp, u.mp + u.mpRegen * dt); if (this.jungle) { const k = this.jungle.cdRate(u); for (const s of u.spells) s.cd = Math.max(0, s.cd - dt * k); u.mp = Math.min(u.maxMp, u.mp + this.jungle.manaRegen(u) * dt); } else for (const s of u.spells) s.cd = Math.max(0, s.cd - dt); stepAmmo(this, u); /* gameplay1 B10 充能 */ if (!u.controlled && this.canShop(u)) this.aiShop(u); } // gap 装备 #4 修正 #3：自然生命回复走 modifyHeal
      u.atkTimer = Math.max(0, u.atkTimer - dt); u.castLock = Math.max(0, u.castLock - dt);
      if (this.classic && u.isStructure) this.trackBackdoor(u);
      if (u.kind === 'turret') { if (this.winner) { u.target = null; u.windup = null; u.heat = 0; u.heatTarget = null; continue; } /* r3_turret_death：胜负已分（水晶爆炸演出 afterWin 期间世界还在走），塔停止索敌和开火 */ this.thinkTurret(u); if (u.target) this.attackStep(u, dt); continue; }
      if (u.kind === 'ward') continue; // M5.4：守卫不移动、不索敌
      if (this.plants && u.ai?.plant) continue; // gameplay2 B8：植物不动、不索敌
      if (u.isStructure) continue;
      if (u.dash?.free) { const d = u.dash; const ex = d.tx - u.x, ez = d.tz - u.z, dd = dhypot(ex, ez), st = d.speed * dt; if (dd <= st + 0.5) { u.x = d.tx; u.z = d.tz; u.dash = null; d.done?.(); } else { u.x += ex / dd * st; u.z += ez / dd * st; { A2[0] = ex; A2[1] = ez; datan2A(); u.face = A2[2]; } } continue; } // 空气墙修复 #3（只峡谷才会有 free）
      if (this.classic && !u.dash && u.kind === 'champion' && !this.nav.walkable(u.x, u.z)) { const i = this.nav.nearestWalkable(u.x, u.z, 20, u.px, u.pz); if (i >= 0) { const [cx, cz] = this.nav.center(i); u.x = cx; u.z = cz; u.path = []; u.dest = null; } } // 空气墙修复 #3（只峡谷）：越墙冲刺途中被打断（击飞 / 死亡复活之外）停在墙格里 → 放到最近可走点（来路一侧优先）
      if (u.dash) { this.stepDash(u, dt); continue; } // audit_3 P0-1：冲刺超时 / 微位移兜底，大乱斗峡谷统一（原 M5.3 只峡谷）
      if (u.stunned || u.castLock > 0) continue;
      if (u.kind === 'monster' && this.jungle && this.jungle.think(this, u, dt)) continue; // M5.3 野怪：脱战回归 / 河蟹游走 / 先锋撞塔
      if (u.kind === 'minion' && ((T * 30 + u.id) | 0) % 6 === 0) this.thinkMinion(u);
      if (u.kind === 'champion' && !u.controlled && think && ((T * 30 + u.id) | 0) % 6 === 0) think(this, u);
      if (u.kind === 'champion' && !u.controlled && ((T * 30 + u.id) | 0) % 6 === 0) this.items?.aiConsiderActives(u); // gap 装备 #4：主动，节奏同 thinkChampion，不改 ai.ts
      if (u.pending) { const p = u.pending; if (!p.unit.alive || !p.unit.targetable || !this.isVisibleTo(p.unit, u.team)) u.pending = null; /* audit_3 P1-5：目标进草丢视野 → 断开走近施法 */ else { this.chase(u, p.unit, dt); checkPending(this, u); continue; } }
      if (u.target) {
        // gap 装备 #5：统一用 targetable（含金身 invuln），电脑会放开目标改打别人，不改 ai.ts
        if (!u.target.alive || !u.target.targetable || (!this.isVisibleTo(u.target, u.team) && !u.windup)) { u.target = null; u.windup = null; }
        else if (this.attackStep(u, dt)) continue;
        else { if (u.target) { if (u.holdPos) u.target = null; else this.chase(u, u.target, dt); } continue; } // gap #7：原地不动时不追击
      }
      if (u.path.length) { this.followPath(u, dt); continue; }
      if (u.kind === 'minion') {
        const li = Math.min(u.laneIdx, u.lane.length - 1); const lp = u.lane[li]; let x = lp[0], z = lp[1]; let nx = -this.laneDir[1], nz = this.laneDir[0];
        if (u.laneName) { const a = u.lane[Math.max(0, li - 1)], b = u.lane[Math.min(u.lane.length - 1, li + 1)]; const dd = dhypot(b[0] - a[0], b[1] - a[1]) || 1; nx = -(b[1] - a[1]) / dd; nz = (b[0] - a[0]) / dd; }
        x += nx * u.laneOff; z += nz * u.laneOff; if (u.laneName && !this.nav.walkable(x, z)) { const q = u.lane[li]; x = q[0]; z = q[1]; }
        if (!u.rooted && this.moveToward(u, x, z, dt, 40) && u.laneIdx < u.lane.length - 1) u.laneIdx++;
      }
    }
    this.separate();
    this.stepProjectiles(dt);
    { const rv = this.reveals; let exp = false; for (let i = 0; i < rv.length; i++) if (!(rv[i].until > T)) { exp = true; break; } if (exp) this.reveals = rv.filter(r => r.until > T); } // round3 sim_alloc
    this.visAcc += dt; if (this.visAcc >= 0.1) { this.visAcc = 0; this.updateVision(); }
    this.passives?.tick(dt); // gap 被动：step 末尾、定时器 / later 段之后；计时不走 w.later
    this.items?.tick(dt); // gap 装备：物品冷却走本模块 tick，不走 w.later；第 0 批无冷却
    this.runes?.step(dt); // gameplay1 B2
  }
  private mobBuf: Unit[] = []; // round3 sim_alloc：separate 的参与者缓冲（每 tick 复用）
  private separate() {
    const units = this.units, mob = this.mobBuf; mob.length = 0;
    for (let k = 0; k < units.length; k++) { const u = units[k]; if (u.alive && !u.isStructure && u.kind !== 'ward' && !u.dash && !(this.jungle && u.kind === 'monster' && u.moveSpeed <= 0)) mob.push(u); } // M5.3：男爵（移速 0）不被挤开；M5.4：守卫不参与挤开
    for (let i = 0; i < mob.length; i++) for (let j = i + 1; j < mob.length; j++) {
      const a = mob[i], b = mob[j];
      // r3_rift_alloc：|Δx| 或 |Δz| ≥ r 时 d2 = Δx² + Δz² ≥ r²（浮点单调），原条件 d2 >= r*r 必真 → continue；ghost 判定无副作用，放后面不改结果；NaN 比较为 false，照常走原判定
      const dx = b.x - a.x, r = (a.radius + b.radius) * 0.7; if (dx >= r || dx <= -r) continue; const dz = b.z - a.z; if (dz >= r || dz <= -r) continue;
      if (a.ghostUntil > this.time || b.ghostUntil > this.time) continue; // gap B2：幽灵疾步穿过单位（非 wad，wiki Ghosting）；没放过时 ghostUntil = 0，不跳过
      const d2 = dx * dx + dz * dz; if (d2 >= r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (r - d) * 0.5; const ux = dx / d, uz = dz / d;
      const wa = a.kind === 'champion' && b.kind === 'minion' ? 0.2 : b.kind === 'champion' && a.kind === 'minion' ? 1.8 : 1;
      const ax = a.x - ux * push * wa, az = a.z - uz * push * wa, bx = b.x + ux * push * (2 - wa), bz = b.z + uz * push * (2 - wa);
      if (this.nav.walkable(ax, az)) { a.x = ax; a.z = az; } if (this.nav.walkable(bx, bz)) { b.x = bx; b.z = bz; }
    }
    for (let k = 0; k < units.length; k++) { const s = units[k]; if (s.isStructure && s.alive && s.kind !== 'turret') for (let m = 0; m < mob.length; m++) { const u = mob[m]; const dx = u.x - s.x, dz = u.z - s.z, r = s.radius * 0.8 + u.radius * 0.5; if (dx > r + 1 || dx < -r - 1 || dz > r + 1 || dz < -r - 1) continue; /* r3_rift_alloc：轴向粗筛，|Δ| > r+1 时 d > r，原条件 d < r 必假 */ const d = Math.sqrt(dx * dx + dz * dz); if (d < r && d > 1) { const nx = s.x + dx / d * r, nz = s.z + dz / d * r; if (this.nav.walkable(nx, nz)) { u.x = nx; u.z = nz; } } } }
  }

  brushAt(x: number, z: number) { const i = this.nav.cellIdx(x, z); /* round3 P1-7：同公式，不建元组 */ return i < 0 ? -1 : this.brushId[i]; }
  private visSrcBuf: Unit[] = []; // round3 sim_alloc：大乱斗视野的视源缓冲（每队每次复用，不再 filter 新建数组）
  /** 大乱斗视野：把以 (x, z) 为心、半径 r 的圆内的雾格置亮（原闭包提成方法；算术与原来逐运算相同，sq(a) 展开成 a * a，循环上界只算一次） */
  private markFogAram(fog: Uint8Array, ng: NavGrid['h'], cs: number, x: number, z: number, r: number, region: number) {
    const cx = (x - ng.min[0]) / cs, cz = (z - ng.min[2]) / cs, rr = r / cs;
    const j1 = Math.min(this.fogH - 1, Math.ceil(cz + rr)), i1 = Math.min(this.fogW - 1, Math.ceil(cx + rr)), rr2 = rr * rr;
    for (let j = Math.max(0, Math.floor(cz - rr)); j <= j1; j++) for (let i = Math.max(0, Math.floor(cx - rr)); i <= i1; i++) {
      const da = i + 0.5 - cx, db = j + 0.5 - cz;
      if (da * da + db * db > rr2) continue;
      const b = this.brushId[(j * 2) * ng.width + i * 2] ?? -1; if (b >= 0 && b !== region) continue; fog[j * this.fogW + i] = 255;
    }
  }
  updateVision() {
    if (this.classic) { updateVisionRift(this); return; }
    this.visionMs = 0;
    const units = this.units;
    for (let k = 0; k < units.length; k++) { const u = units[k]; u.inBrush = u.alive && !u.isStructure ? this.brushAt(u.x, u.z) : -1; }
    for (let ti = 0; ti < 2; ti++) {
      const team = (ti === 0 ? 100 : 200) as Team;
      const src = this.visSrcBuf; src.length = 0;
      for (let k = 0; k < units.length; k++) { const u = units[k]; if (u.alive && u.team === team) src.push(u); }
      const fog = this.fog[team]; fog.fill(0); const ng = this.nav.h; const cs = ng.cellSize * 2;
      for (let k = 0; k < src.length; k++) { const u = src[k]; this.markFogAram(fog, ng, cs, u.x, u.z, ASSUME.sight[u.kind] ?? 1000, u.inBrush); }
      const rvs = this.reveals;
      for (let k = 0; k < rvs.length; k++) { const r = rvs[k]; if (r.team === team) this.markFogAram(fog, ng, cs, r.x, r.z, r.r, this.brushAt(r.x, r.z)); }
      for (let k = 0; k < units.length; k++) {
        const u = units[k];
        if (u.team === team || u.isStructure) { u.visible[team] = true; continue; }
        if (!u.alive) { u.visible[team] = false; continue; }
        let vis = false;
        for (let m = 0; m < src.length; m++) {
          const s = src[m];
          const d = dhypot(s.x - u.x, s.z - u.z); if (d > (ASSUME.sight[s.kind] ?? 1000)) continue;
          if (u.inBrush >= 0 && s.inBrush !== u.inBrush && this.time > u.revealUntil) continue; // round3 P2（spec §10-13）：删除大乱斗「草丛外 150 码内可窥视」例外（wad / Wiki Brush 均无出处，峡谷早已没有）
          vis = true; break;
        }
        if (!vis) for (let m = 0; m < rvs.length; m++) { const r = rvs[m]; if (r.team === team && dhypot(r.x - u.x, r.z - u.z) <= r.r) { vis = true; break; } }
        if (vis && u.stealthed && this.time > u.revealUntil) vis = false; // M5.4 隐身接口：无人置位时不生效，不改变哈希
        u.visible[team] = vis;
      }
    }
  }
  aiShop(u: Unit) {
    if ((u.ai.shopAt ?? 0) > this.time) return; u.ai.shopAt = this.time + 1;
    const role = u.def!.dd.tags[0]; for (let i = 0; i < 3; i++) { const it = pickPurchase(this.shop, u.items, u.gold, role); if (!it || !this.buy(u, it)) break; }
  }
}

// ---------------- M5.2 折线兵线工具 ----------------
type Poly = { pts: Vec[]; cum: number[]; len: number };
// r3_aram_alloc：结果写进模块级 Float64Array（_pn），不再每次 new {d,s}，下标改标量读取免数组解构；浮点运算顺序与原式逐字一致（行为不变，只被 polyProject / polyDist 同步调用）
const _pn = new Float64Array(2); // [0] = 最近距离 d，[1] = 沿线弧长 s。用 Float64Array 而不是模块级 let：V8 里 let 上下文槽存 double 每次赋值要装箱成 HeapNumber（实测每次调用仍分配 ~72B）
function polyNearest(L: Poly, x: number, z: number) {
  let bd = 1e18, bs = 0; const pts = L.pts, cum = L.cum;
  for (let i = 0; i < pts.length - 1; i++) {
    const pa = pts[i], pb = pts[i + 1]; const ax = pa[0], az = pa[1], bx = pb[0], bz = pb[1]; const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)); const cx = ax + ex * k, cz = az + ez * k; const d = sq(x - cx) + sq(z - cz);
    if (d < bd) { bd = d; bs = cum[i] + Math.sqrt(l2) * k; }
  }
  _pn[0] = Math.sqrt(bd); _pn[1] = bs;
}
/** 沿折线的推进量 0..1（蓝方起点 = 0） */
export function polyProject(L: Poly, x: number, z: number) { polyNearest(L, x, z); return _pn[1] / L.len; }
export function polyDist(L: Poly, x: number, z: number) { polyNearest(L, x, z); return _pn[0]; }
export function polyPoint(L: Poly, t: number, off = 0): Vec {
  const s = Math.max(0, Math.min(1, t)) * L.len; let i = 0; while (i < L.pts.length - 2 && L.cum[i + 1] < s) i++;
  const [ax, az] = L.pts[i], [bx, bz] = L.pts[i + 1]; const seg = (L.cum[i + 1] - L.cum[i]) || 1; const k = (s - L.cum[i]) / seg;
  const dx = (bx - ax) / seg, dz = (bz - az) / seg; return [ax + (bx - ax) * k - dz * off, az + (bz - az) * k + dx * off];
}
/** 峡谷死亡时间分段增长：mScalingStartTime 起每 mScalingIncrementTime 秒加 mScalingPercentIncrease，到 mScalingPoints 的时间点换增速，上限 mScalingPercentCap */
export function deathScale(D: MapRules['deathTimes'], time: number) {
  const seg = [{ at: D.mScalingStartTime, inc: D.mScalingPercentIncrease }, ...(D.mScalingPoints ?? []).map(p => ({ at: p.mStartTime, inc: p.mPercentIncrease }))].sort((a, b) => a.at - b.at);
  let pct = 0; for (let i = 0; i < seg.length; i++) { const end = Math.min(time, seg[i + 1]?.at ?? Infinity); if (end <= seg[i].at) break; pct += Math.floor((end - seg[i].at) / D.mScalingIncrementTime) * seg[i].inc; }
  return Math.min(D.mScalingPercentCap, 1 + pct);
}
