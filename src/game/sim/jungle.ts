/**
 * M5.3 峡谷野区（纯逻辑，不 import three）：营地刷新 / 野怪仇恨与脱战回归 / 击杀奖励 / 红蓝 buff / 元素龙（类型轮换、龙魂、远古龙）/ 虚空幼虫 / 峡谷先锋（先锋之眼 → 放出撞塔）/ 男爵。
 * 数据：rules.jungle（tools/data/extract_jungle_map11.py：原版营地位置、成员摆放、刷野路线、小龙脚本时间）+ rules.units（CharacterRecord）。
 * 原版里属于服务器脚本、客户端数据没有的数值集中在 JUNGLE_ASSUME（README 列为“简化/推测”）。
 * 只在峡谷（World.classic 且 rules.jungle 存在）创建；大乱斗没有这个对象，逻辑不变。
 */
import { type World, Unit, type Team } from './world';
import type { UnitRecord } from './data';
import { pruneBuffs } from './buffs';
import { datan2, dcos, dhypot, dsin } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export const NEUTRAL = 300 as unknown as Team;
export type CampKind = 'buff' | 'small' | 'crab' | 'dragon' | 'horde' | 'herald' | 'baron' | 'atakhan'; // batch2 B7：atakhan 营地由 atakhan.ts 创建
export interface CampMember { unit: string; record: string; position: [number, number]; y: number; yaw: number; name: string }
export interface CampDef {
  id: string; key: string; zh: string; side: number; kind: CampKind; position: [number, number]; icon: string; campLevel?: number;
  index?: number | null; location?: number | null; first: number | null; respawn: number | null; despawn?: number; members: CampMember[];
}
export interface JungleRules {
  camps: CampDef[]; path: Record<string, number[]>; dragonTypes: string[]; script?: Record<string, unknown>;
  /** 红/蓝 buff 外观：classic = 经典 skin0（默认，用户定）；current = Map11 placement 当前皮肤（红 skin3 / 蓝 skin4） */
  buffSkin?: string; buffSkins?: Record<string, Record<string, string>>;
}
export interface Camp { def: CampDef; units: Unit[]; nextAt: number | null; up: boolean; aggroAt: number; spawnedAt: number; type?: string; gone?: boolean }
export interface JungleLog { t: number; ev: string; team?: Team; camp?: string; who?: string; type?: string }

/** 简化/推测值（原版是服务器脚本或物品/符文逻辑，客户端数据里没有） */
export const JUNGLE_ASSUME = {
  /** 脱战：离营地超过 leash 或 patience 秒没被英雄打到 → 全营地回家、回满血；回家途中无敌 */
  leash: { small: 750, buff: 800, crab: 600, dragon: 1000, horde: 900, herald: 1000, baron: 1200, atakhan: 1100 } as Record<string, number>, // batch2 B7：厄塔汗 1100（推测）
  patience: 7, returnSpeedMul: 1.6,
  // M5.3b：M5.3 的自定义“打野伴侣”倍率（对野怪 ×5 / 受野怪 ×0.45 / 普通营地经验 ×1.5）已删除，换成原版惩戒 + 打野宠物（summoners.ts / junglePet.ts）
  /** 史诗野怪等级：max(起始等级, 全场英雄平均等级)，按 CharacterRecord 每级成长加属性 */
  epicStartLevel: { dragon: 1, horde: 7, herald: 9, baron: 11 } as Record<string, number>,
  /** 石甲虫分裂：远古石甲虫 → 2 只石甲虫（SpawnMiniKrug_Mis），石甲虫 → 2 只小石甲虫（SpawnMiniMiniKrug_Mis）；数量取公开资料 */
  krugSplit: 2,
  /** 红 buff：普攻附带真实伤害（灼烧简化成一次性）；蓝 buff：技能冷却加速 + 回蓝；持续时间按公开资料 2 分钟 */
  buffDuration: 120, redTrue: (lvl: number) => 8 + 2 * lvl, blueCdRate: 1.1, blueManaPct: 0.01,
  soulAt: 4,
  /** 远古龙 150 秒（持续时间非 wad：公开资料）；处决阈值 / 灼烧见 DRAGON_WAD.elder；男爵之手 180 秒（非 wad 读数，Wiki Hand of Baron） */
  elderDuration: 150, elderExecute: 0.2, baronDuration: 180,
  /** 虚空幼虫：每只给全队一层，对建筑普攻附带真实伤害（近战 12 / 远程 6 每层）；不做虚空螨 */
  voidMelee: 12, voidRanged: 6,
  /** 峡谷先锋：拿到先锋之眼（240 秒内有效），走到敌方外塔/二塔附近放出；先锋冲向塔造成一次冲撞伤害，然后持续普攻直到被打死 */
  eyeDuration: 240, heraldCharge: 3000, heraldSummonRange: 1600,
};

/**
 * gameplay1 峡谷组 R1（B5）：元素龙层数 / 龙魂 / 远古龙灼烧 —— wad 读数（shared.cdtb.bin.json，见 gaps/gameplay1/rift/wad_dump.txt）。
 * 层数：SRX_DragonBuff*；龙魂：SRX_DragonSoulBuff*（龙魂不再折成两倍层数）；远古龙：ElderDragonBuff。
 */
export const DRAGON_WAD = {
  stack: { fire: { adApPct: 0.03 }, earth: { defPct: 0.05 }, water: { healMissingPct: 0.02, healEvery: 5 }, air: { msPct: 0.05, slowResist: 0.05 }, hextech: { ah: 5, as: 0.05 }, chemtech: { tenacity: 0.06, hsp: 0.06 } } as Record<string, Record<string, number>>,
  soul: {
    fire: { base: 100, bonusAd: 0.225, ap: 0.135, bonusHp: 0.0275, radius: 250, cd: 3 },
    earth: { base: 220, bonusAd: 0.16, ap: 0.12, bonusHp: 0.12, idle: 5 },
    water: { base: 150, bonusAd: 0.26, ap: 0.17, bonusHp: 0.07, mana: 100, manaPct: 0.035, dur: 4, minion: 0.3 },
    air: { persist: 0.15, ms: 0.5, dur: 6, cd: 30 },
    hextech: { dmgMin: 25, dmgMax: 50, units: 4, bounce: 600, cd: 8, slowMelee: 45, slowRanged: 35, slowDur: 2, kHp: 0.005, kAp: 0.01, kAd: 0.03 },
    chemtech: { under: 0.5, dr: 0.13, amp: 0.13 },
  } as Record<string, Record<string, number>>,
  /** 远古龙灼烧：每秒 25–75，3 秒，同目标 2 秒冷却。BurnDamageTimeMultiplierMin/Max 25 / 45 当作「游戏分钟」插值（推测，未核实） */
  elder: { dpsMin: 25, dpsMax: 75, tMin: 25, tMax: 45, dur: 3, perTargetCd: 2, tick: 0.5 },
};
/**
 * 男爵之手（非 wad 读数：Wiki「Hand of Baron」，2026-12 访问；wad 的 ExaltedWithBaronNashor / HandOfBaron 没有 DataValues）。
 * 12–48 攻击力 / 20–80 法强「按分钟」——按男爵被杀时刻 20:00→40:00 线性插值（插值方式推测，未核实）；
 * 强化回城：引导减半；小兵：受英雄伤害 −50%…−70%（同样按分钟插值），近战受小兵伤害 −85%，远程 +20 攻击力，炮车 +50 攻击力；
 * 光环：持有者 1450 内的友方小兵（Wiki：600 内有未强化小兵时强化 1450 内全部，1500 外失去 → 简化为 1450 圆）。
 * 未做：小兵移速下限 / 射程 / 体型 / 炮车溅射 / 超级兵攻速（推测，未核实，列入 PLAN 没做）。
 */
/**
 * gameplay1 峡谷组 R3（B6）：迅捷蟹加速神龛（非 wad 读数：Wiki「Rift Scuttler」页 Speed Shrine，2026-12 访问；wad 只有 Sru_CrabWard 角色名、没有记录）。
 * 击杀者队伍在该河蟹营地原位置得到神龛 90 秒：视野（半径 900，推测，未核实）+ 站在 350 内（推测，未核实）、5 秒内没对非植物造成伤害的英雄得 30% 移速 1.5 秒；
 * 造成或受到伤害提前移除。现行版本河蟹没有护盾，不做；20:00 后虚空化河蟹不做。
 */
export const SHRINE_WIKI = { dur: 90, sight: 900, radius: 350, ms: 0.3, msDur: 1.5, noDmg: 5 };
/**
 * gameplay2 B6 剩余：河蟹本体（非 wad 读数：Wiki「Rift Scuttler」2026-12-09 访问；wad Sru_Crab 记录 = 1550 血 / 255 移速 / 42 双抗 / 55 金 / 100 经验，与 Wiki 1 级一致）。
 *  - 护盾：Wiki V12.22「No longer has a 60% of her maximum health shield」→ 当前版本没有，不做。
 *  - 等级 = 刷新时全体英雄平均等级（四舍五入）；生命 1550–5270、金币 55–121、经验 100–150 按等级 1–18 线性（Wiki 只给两端，线性是推断）。
 *  - 首轮两只：生命 −35%、经验 −80%、体型 −13%（表现层读 ai.sizeMul）；两只首轮都死了才开始 150 秒计时，之后地图上同时只有一只、上下随机。
 *  - 脱战移速 155（−100）；受到英雄伤害或被晕眩 / 定身 / 击飞后恢复 255 并背离来源逃跑（逃跑时长 4 秒 = 推断）；不逃跑时 100% 减速抗性；−100% 韧性（控制时长 ×2）。
 *  - 20:00（男爵刷新）后虚空化（首轮的体型惩罚取消）；虚空河蟹被杀：1.5 秒内向外扩散到 1200（半径推断）的视野，扩散完再保留 3 秒；
 *    扩散范围内的敌方英雄 3 秒内草丛里也看得见（revealUntil），敌方守卫生命降到 1。
 *  - 没做：沿固定河道路线游走（本机没有路线数据，仍在出生点附近随机游走）、跑到河道尽头冲回中间、刷新预告标记。
 */
export const CRAB_WIKI = { hp: [1550, 5270], gold: [55, 121], xp: [100, 150], firstHp: 0.65, firstXp: 0.2, firstSize: 0.87, msIdle: 155, msFlee: 255, fleeDur: 4, fleeDist: 450,
  slowResistIdle: 1, tenacity: -1, respawn: 150, voidAt: 1200, voidR: 1200, voidSpread: 1.5, voidHold: 3, voidChampReveal: 3 };
export const BARON_WIKI = { adMin: 12, adMax: 48, apMin: 20, apMax: 80, tMin: 1200, tMax: 2400, recallMul: 0.5, aura: 1450, champDrMin: 0.5, champDrMax: 0.7, meleeMinionDr: 0.85, casterAd: 20, siegeAd: 50 };
/**
 * gameplay2 B5：男爵之手补全（非 wad 读数：Wiki「Hand of Baron」，2026-12-09 访问；wad 的 HandOfBaron 没有 DataValues）。
 *  - 攻击力 / 法强 / 小兵受英雄伤害减免改成 Wiki V9.2 起的「加速增长」表：20:00–40:00 每 2 分钟一个点（减免 20 / 30 / 40 分钟三个点），点之间线性插值（推断，Wiki 写「每秒增长」）。
 *  - 强化小兵（持有者 1450 内获得、1500 外失去；Wiki 的「600 内有未强化小兵才触发」简化掉）：近战 +75 射程、远程 +100 射程 / 弹道 900、
 *    炮车 +750 射程 / 弹道 1600 / 攻速 −50% / 对建筑 200% 基础 + 300% 额外攻击、对英雄和小兵 100% 基础 + 200% 额外、200 范围溅射；超级兵 +25% 攻速；
 *    最低移速 = 附近（1500 内）英雄平均移速 × 92.5%（上限 500，减速也压不下去）；近战 500 / 超级兵 800 内有敌方小兵或防御塔时 +50% 移速；体型 +30% / +15%（表现层）。
 *  - 没做：范围 / 持续 / proc 伤害再减 15%（模拟没有伤害标签）、泉水「归乡」额外 +50% 移速、炮车「不进塔下」站位。
 */
export const BARON_WIKI2 = {
  t: [1200, 1320, 1440, 1560, 1680, 1800, 1920, 2040, 2160, 2280, 2400],
  ad: [12, 14, 16, 19, 22, 26, 30, 34, 39, 43, 48], ap: [20, 23, 27, 32, 37, 43, 50, 57, 65, 72, 80],
  drT: [1200, 1800, 2400], dr: [0.5, 0.58, 0.7],
  lose: 1500, range: { melee: 75, ranged: 100, siege: 750, super: 0 } as Record<string, number>, missile: { ranged: 900, siege: 1600 } as Record<string, number>,
  asMul: { siege: 0.5, super: 1.25 } as Record<string, number>, siegeSplash: 200, minMsK: 0.925, minMsCap: 500, minMsRange: 1500,
  rushMs: 0.5, rushRange: { melee: 500, super: 800 } as Record<string, number>, size: { melee: 1.3, siege: 1.3, super: 1.15 } as Record<string, number>,
};
const pw = (xs: number[], ys: number[], x: number) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[ys.length - 1]; };
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** gameplay2 B5：击杀男爵时刻 T（秒）→ 男爵之手数值（Wiki 表，点间线性插值） */
export const baronData = (T: number) => ({ ad: pw(BARON_WIKI2.t, BARON_WIKI2.ad, T), ap: pw(BARON_WIKI2.t, BARON_WIKI2.ap, T), k: clamp01((T - BARON_WIKI.tMin) / (BARON_WIKI.tMax - BARON_WIKI.tMin)), dr: pw(BARON_WIKI2.drT, BARON_WIKI2.dr, T) });

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => dhypot(a.x - b.x, a.z - b.z);
const isEpic = (k: CampKind) => k === 'dragon' || k === 'horde' || k === 'herald' || k === 'baron' || k === 'atakhan'; // batch2 B7

export class Jungle {
  camps: Camp[] = [];
  log: JungleLog[] = [];
  dragons: Record<Team, string[]> = { 100: [], 200: [] };
  soul: Record<Team, string | null> = { 100: null, 200: null };
  grubs: Record<Team, number> = { 100: 0, 200: 0 };
  dragonSeq: string[] = []; elderPhase = false;
  heralds: Unit[] = [];
  private recs = new Map<string, UnitRecord>();
  private timed: { u: Unit; until: number }[] = [];
  /** R1：远古龙灼烧（逐目标）、水龙层数下次回复时刻、伤害结算重入保护 */
  private burns: { t: Unit; src: Unit; until: number; next: number; dps: number }[] = [];
  private oceanAt = 5; private inProc = false; private dt = 0;
  /** R3：加速神龛 */
  shrines: { team: Team; x: number; z: number; until: number; camp: string }[] = [];
  /** gameplay2 B6：首轮河蟹还活着几只（两只都死了才开始计时）、虚空视野扩散 */
  private crabFirstLeft = -1; private crabFirstDone = false;
  voidPulses: { team: Team; x: number; z: number; t0: number; rv: { team: Team; x: number; z: number; r: number; until: number }; hit: Set<Unit> }[] = [];
  constructor(w: World, public rules: JungleRules) {
    for (const [k, v] of Object.entries(w.rules.units)) this.recs.set(k.toLowerCase(), v);
    for (const d of rules.camps) this.camps.push({ def: d, units: [], nextAt: d.first, up: false, aggroAt: -99, spawnedAt: -99 });
    // 元素龙：前两条随机且不同，第三条决定峡谷元素、之后都是它（当前版本规则）
    const pool = [...rules.dragonTypes]; const pick = () => pool.splice(Math.floor(w.rng.next() * pool.length), 1)[0];
    this.dragonSeq = [pick(), pick(), pick()];
  }
  camp(id: string) { return this.camps.find(c => c.def.id === id); }
  /** 某方野区营地（含河蟹 = 300） */
  sideCamps(t: Team) { return this.camps.filter(c => c.def.side === t); }
  nextDragonType() { if (this.elderPhase) return 'elder'; const n = this.dragons[100].length + this.dragons[200].length; return this.dragonSeq[Math.min(n, 2)]; }

  // ---------------- 刷新 ----------------
  step(w: World, dt = 0) {
    const T = w.time; this.dt = dt;
    for (const c of this.camps) {
      if (c.gone) continue;
      if (c.def.despawn && T >= c.def.despawn) { // 虚空幼虫 14:45 / 先锋 19:45 离开（战斗中原版延后 10 秒，这里简化为直接离开）
        const fighting = c.units.some(u => u.alive && u.target); if (!fighting || T >= c.def.despawn + 10) { for (const u of c.units) if (u.alive) { u.alive = false; u.deadAt = T; w.events.push({ t: 'death', u }); } c.gone = true; c.up = false; if (c.def.kind !== 'horde' || c.units.length) this.log.push({ t: T, ev: 'despawn', camp: c.def.id }); continue; }
      }
      if (!c.up && c.nextAt !== null && T >= c.nextAt) this.spawnCamp(w, c);
    }
    // buff 到期 → 重算属性
    if (this.timed.length) this.timed = this.timed.filter(x => { if (x.until > T) return true; if (x.u.alive) w.champStats(x.u); return false; });
    this.stepDragonEffects(w);
    this.stepBaronMinions(w); // gameplay2 B5
    if (this.shrines.length) this.stepShrines(w);
    this.stepCrabs(w); // gameplay2 B6
    // 先锋之眼：持有者靠近敌方塔就放出先锋
    for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion' || !u.alive || !u.ai.heraldEye) continue;
      if (T > u.ai.heraldEye) { u.ai.heraldEye = 0; continue; }
      const tur = this.heraldTarget(w, u); if (tur && dist(tur, u) < JUNGLE_ASSUME.heraldSummonRange) { u.ai.heraldEye = 0; this.summonHerald(w, u, tur); }
    }
  }
  /** 先锋目标：最近的可攻击敌方外塔/二塔/高地塔 */
  heraldTarget(w: World, u: Unit) {
    return w.units.filter(t => t.alive && t.kind === 'turret' && t.team !== u.team && t.sub !== 'shrine' && t.sub !== 'nexus' && t.targetable).sort((a, b) => dist(a, u) - dist(b, u))[0];
  }
  private spawnCamp(w: World, c: Camp) {
    const T = w.time; c.up = true; c.spawnedAt = T; c.units = []; c.aggroAt = -99;
    if (c.def.kind === 'dragon') {
      const ty = this.nextDragonType(); c.type = ty;
      this.spawnMonster(w, c, `sru_dragon_${ty}_skin0`, `characters/sru_dragon_${ty}/characterrecords/root`, c.def.position[0], c.def.position[1], 0.06 + Math.PI);
      this.log.push({ t: T, ev: 'spawn', camp: c.def.id, type: ty });
    } else {
      for (const m of c.def.members) this.spawnMonster(w, c, m.unit, m.record, m.position[0], m.position[1], m.yaw);
      if (isEpic(c.def.kind)) this.log.push({ t: T, ev: 'spawn', camp: c.def.id });
    }
  }
  spawnMonster(w: World, c: Camp, model: string, recKey: string, x: number, z: number, yaw: number) {
    if (c.def.kind === 'buff') { const ch = model.replace(/_skin\d+$/, ''); const alt = this.rules.buffSkins?.[this.rules.buffSkin ?? 'classic']?.[ch]; if (alt) model = alt; }
    const rec = this.recs.get(recKey.toLowerCase()); if (!rec) return null;
    const u = new Unit('monster', NEUTRAL, rec); u.sub = model.replace(/_skin\d+$/, ''); u.name = c.def.kind === 'dragon' ? DRAGON_ZH[c.type ?? ''] ?? c.def.zh : c.def.zh;
    w.initStats(u); u.missileSpeed = 0;
    if (isEpic(c.def.kind)) {
      const ch = w.units.filter(o => o.kind === 'champion'); const avg = ch.length ? ch.reduce((s, o) => s + o.level, 0) / ch.length : 1;
      const lvl = Math.max(JUNGLE_ASSUME.epicStartLevel[c.def.kind] ?? 1, Math.round(avg)); u.level = lvl; const k = lvl - 1;
      u.maxHp = u.hp = rec.hp + (rec.hpPerLevel ?? 0) * k; u.ad = u.baseAd = rec.ad + (rec.adPerLevel ?? 0) * k; u.armor += (rec.armorPerLevel ?? 0) * k; u.mr += (rec.mrPerLevel ?? 0) * k;
    }
    if (c.def.kind === 'baron') u.ms = 0; // 男爵不离开坑
    if (!u.ad) u.ad = u.baseAd = 16; // 小狼的 CharacterRecord 没有攻击力字段 → 推测值
    if (!(u.range > 0)) u.range = 150; // 蓝 buff 的 CharacterRecord 没有攻击距离字段 → 推测值（近战 150）
    u.x = u.px = x; u.z = u.pz = z; u.face = yaw; u.ai = { camp: c, home: [x, z], homeFace: yaw };
    if (c.def.kind === 'crab') this.initCrab(w, u); // gameplay2 B6
    (u as any).model = model; c.units.push(u); w.units.push(u); w.events.push({ t: 'spawn', u });
    return u;
  }

  // ---------------- 野怪行为 ----------------
  /** 每帧调用；true = 本帧已处理（不走通用的目标/寻路），false = 交给 World 的通用普攻/寻路 */
  think(w: World, u: Unit, dt: number): boolean {
    if (u.ai.rose) return true; // batch2 B7：血玫瑰不动不打
    const ai = u.ai; const c: Camp = ai.camp; const T = w.time; const home = ai.home as [number, number]; const hx = home[0], hz = home[1]; /* r3_rift_alloc：数组解构走迭代器协议（每个野怪每拍分配迭代器对象），改下标读 */
    if (u.team !== NEUTRAL) return this.thinkHerald(w, u);
    if (ai.returning) {
      u.target = null; u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25 * dt);
      if (u.moveSpeed <= 0 || T - (ai.returnAt ?? T) > 8) { u.x = hx; u.z = hz; } // 男爵不移动（被挤开也直接回原位）；回家超过 8 秒也直接归位，避免卡在地形里永远无敌
      if (dhypot(u.x - hx, u.z - hz) < 40 || (!u.path.length && dhypot(u.x - hx, u.z - hz) < 200)) { ai.returning = false; u.invuln = false; u.hp = u.maxHp; u.face = ai.homeFace; u.path = []; u.dest = null; u.damagers.clear(); pruneBuffs(u, b => b.kind === 'monster'); return true; /* r3_rift_alloc：无分配版 */ }
      if (!u.path.length) w.cmdMove(u, hx, hz);
      return false;
    }
    if (c.def.kind === 'crab') { // 迅捷蟹：不还手，在河道里慢慢游走
      u.target = null; if (this.crabThink(w, u)) return false;
      if (!u.path.length && T >= (ai.wanderAt ?? 0)) { ai.wanderAt = T + 4 + w.rng.next() * 4; const a = w.rng.next() * Math.PI * 2, r = 150 + w.rng.next() * 250; const x = hx + dcos(a) * r, zz = hz + dsin(a) * r; if (w.nav.walkable(x, zz)) w.cmdMove(u, x, zz); }
      return false;
    }
    const t = u.target;
    if (!t) { if (dhypot(u.x - hx, u.z - hz) > 60 && !u.path.length) this.reset(w, c); return !u.path.length; }
    const L = JUNGLE_ASSUME.leash[c.def.kind] ?? 800;
    const lost = !t.alive || dhypot(t.x - hx, t.z - hz) > L + 250 || dhypot(u.x - hx, u.z - hz) > L || (T - c.aggroAt > JUNGLE_ASSUME.patience && !w.inRange(u, t, 30));
    if (lost) {
      // 换一个最近打过它、还在范围里的英雄；没有就整营回家
      /* r3_rift_alloc：展开 entries + filter + sort 改一趟取最大 at（稳定排序降序取 [0] = 最大者中最靠前的，用严格 >） */
      let alt: Unit | undefined, altAt = 0; for (const [o, at] of u.damagers) if (o !== t && o.alive && T - at < 6 && dhypot(o.x - hx, o.z - hz) < L && (alt === undefined || at > altAt)) { alt = o; altAt = at; }
      if (alt) { u.target = alt; return false; }
      // 史诗野怪（小龙/先锋/男爵/幼虫）：坑里还有活着的英雄（双方在坑边对打、暂时没人打它）就不重置，改打最近的英雄；人都走了/死了才回家
      if (isEpic(c.def.kind)) {
        /* r3_rift_alloc：champions() + filter + sort 改一趟取最近（稳定排序取 [0] = 最小者中最靠前的，用严格 <） */
        let near: Unit | undefined, nearD = 0; { const us = w.units; for (let k = 0; k < us.length; k++) { const o = us[k]; if (o.kind !== 'champion' || !(o.alive && !o.invuln && dhypot(o.x - hx, o.z - hz) < L)) continue; const d = dhypot(o.x - u.x, o.z - u.z); if (near === undefined || d < nearD) { near = o; nearD = d; } } }
        if (near && dhypot(u.x - hx, u.z - hz) <= L) { u.target = near; c.aggroAt = T; return false; }
      }
      this.reset(w, c); return false;
    }
    return false;
  }
  reset(w: World, c: Camp) {
    for (let _i2 = 0, _a2 = c.units; _i2 < _a2.length; _i2++) { const m = _a2[_i2]; if (!m.alive) continue; m.ai.dmgBy = undefined; m.target = null; m.windup = null; m.ai.returning = true; m.ai.returnAt = w.time; m.invuln = true; const [x, z] = m.ai.home; w.cmdMove(m, x, z); }
  }
  /** World.damage 调用：野怪被打 → 整营地仇恨 */
  onDamaged(w: World, t: Unit, src: Unit | null) {
    if (t.team !== NEUTRAL || !src || src.team === NEUTRAL) return; const c: Camp = t.ai.camp; if (!c) return;
    c.aggroAt = w.time;
    if (c.def.kind === 'crab' && src.kind === 'champion') this.crabFlee(w, t, src); // gameplay2 B6：受英雄伤害 → 逃跑
    for (const m of c.units) if (m.alive && !m.ai.returning && c.def.kind !== 'crab' && (!m.target || !m.target.alive)) m.target = src.kind === 'champion' || src.kind === 'minion' ? src : m.target;
  }
  /** 伤害修正（World.damage 里 mitigate 之前）：打野宠物（M5.3b）、男爵光环 */
  modRaw(w: World, src: Unit | null, t: Unit, raw: number, type = 'physical') {
    if (!src) return raw;
    if (w.summoners) raw = w.summoners.pets.modRaw(src, t, raw, type);
    if (src.kind === 'champion' && this.soul[src.team] === 'chemtech' && src.hp < src.maxHp * DRAGON_WAD.soul.chemtech.under) raw *= 1 + DRAGON_WAD.soul.chemtech.amp; // 化学科技龙魂增伤
    // 男爵之手小兵强化（非 wad 读数，Wiki）
    if (src.kind === 'minion' && (src.sub === 'ranged' || src.sub === 'siege')) { const b = this.baronNear(w, src); if (b) { const A = src.sub === 'ranged' ? BARON_WIKI.casterAd : BARON_WIKI.siegeAd;
      // gameplay2 B5：强化炮车对建筑 200% 基础 + 300% 额外、对英雄 / 小兵 100% 基础 + 200% 额外（Wiki，原文标 bug）；溅射那一下（inProc）按普通 +50 结算
      raw = src.sub === 'siege' && !this.inProc ? (t.isStructure ? 2 * raw + 3 * A : raw + 2 * A) : raw + A; } }
    if (t.kind === 'minion' && (t.sub === 'melee' || t.sub === 'ranged')) {
      const b = this.baronNear(w, t);
      if (b && src.kind === 'champion') raw *= 1 - (b.data?.dr ?? (BARON_WIKI.champDrMin + (BARON_WIKI.champDrMax - BARON_WIKI.champDrMin) * (b.data?.k ?? 0))); // gameplay2 B5：dr = Wiki 表（旧存档没有 dr 时按线性）
      else if (b && src.kind === 'minion' && t.sub === 'melee') raw *= 1 - BARON_WIKI.meleeMinionDr;
    }
    return raw;
  }
  /** 附近（1450）有男爵之手的友方英雄 → 返回那个 buff（data.k = 男爵被杀时刻的分钟插值 0..1） */
  private baronNear(w: World, m: Unit) { for (let _i3 = 0, _a3 = w.units; _i3 < _a3.length; _i3++) { const o = _a3[_i3]; if (o.kind !== 'champion' || !o.alive || o.team !== m.team || dist(o, m) >= BARON_WIKI.aura) continue; const b = o.buffs.find(x => x.kind === 'monster' && x.data?.type === 'baron'); if (b) return b; } return null; }
  /** 普攻命中后（World.attackHit）：红 buff 灼烧、虚空幼虫对建筑 */
  onAttackHit(w: World, u: Unit, t: Unit) {
    if (u.kind === 'minion' && u.sub === 'siege' && u.ai.baronEmp && !this.inProc) { // gameplay2 B5：强化炮车 200 范围溅射（Wiki；伤害 = 对英雄 / 小兵那一档，推断）
      const hits = w.enemiesNear(u.team, t.x, t.z, BARON_WIKI2.siegeSplash, o => o !== t && o.alive && !o.isStructure && o.kind !== 'ward');
      this.proc(() => { for (const o of hits) w.damage(u, o, u.ad + BARON_WIKI.siegeAd, 'physical'); }); // modRaw 里 inProc 再 +50 → 与主目标同为 100% 基础 + 200% 额外
      if (hits.length) w.events.push({ t: 'riftFx', ev: 'siegeSplash', u, x: t.x, z: t.z, n: hits.length });
    }
    if (u.kind !== 'champion' || !t.alive) return;
    if (u.buffs.some(b => b.kind === 'monster' && b.data?.type === 'red') && !t.isStructure) w.damage(u, t, JUNGLE_ASSUME.redTrue(u.level), 'true');
    const g = this.grubs[u.team]; if (g && t.isStructure && t.alive) w.damage(u, t, g * (u.range > 300 ? JUNGLE_ASSUME.voidRanged : JUNGLE_ASSUME.voidMelee), 'true');
  }
  /** 伤害结算后（World.damage）：远古龙处决 */
  afterDamage(w: World, src: Unit | null, t: Unit, dmg = 0) {
    if (t.kind === 'champion' && dmg > 0) { t.ai.soulHurtAt = w.time; this.dropShrineMs(t); } // 山脉龙魂计时（受到伤害）；R3 受伤移除神龛移速
    if (src?.kind === 'champion' && dmg > 0) { src.ai.dealtAt = w.time; this.dropShrineMs(src); } // R3：造成伤害移除神龛移速、5 秒内不再给
    if (src?.kind === 'champion' && !this.inProc && src.team !== t.team && dmg > 0) this.onDealt(w, src, t, dmg);
    if (src?.kind === 'champion' && t.kind === 'champion' && t.hp > 0 && t.hp < t.maxHp * JUNGLE_ASSUME.elderExecute && src.buffs.some(b => b.kind === 'monster' && b.data?.type === 'elder')) { t.hp = 0; w.events.push({ t: 'riftFx', ev: 'elderExec', u: src, target: t, x: t.x, z: t.z }); } // gameplay2 B5：处决表现
  }
  /** 蓝 buff 冷却加速 */
  cdRate(u: Unit) { return u.buffs.some(b => b.kind === 'monster' && b.data?.type === 'blue') ? JUNGLE_ASSUME.blueCdRate : 1; }
  manaRegen(u: Unit) { return u.buffs.some(b => b.kind === 'monster' && b.data?.type === 'blue') ? u.maxMp * JUNGLE_ASSUME.blueManaPct : 0; }
  /** 属性（World.champStats 末尾调用）：元素龙层数（wad）/ 风龙魂常驻移速 / 男爵之手 */
  statMods(u: Unit) {
    const n = this.stacks(u.team); const S = DRAGON_WAD.stack;
    if (n.fire) { u.ad += u.ad * S.fire.adApPct * n.fire; u.ap += u.ap * S.fire.adApPct * n.fire; }
    if (n.earth) { u.armor += u.armor * S.earth.defPct * n.earth; u.mr += u.mr * S.earth.defPct * n.earth; }
    if (n.air) { u.ms *= 1 + S.air.msPct * n.air; for (let i = 0; i < n.air; i++) u.slowResist = 1 - (1 - u.slowResist) * (1 - S.air.slowResist); }
    if (n.hextech) { u.abilityHaste += S.hextech.ah * n.hextech; u.as += u.asRatio * S.hextech.as * n.hextech; }
    if (n.chemtech) { for (let i = 0; i < n.chemtech; i++) u.tenacity = 1 - (1 - u.tenacity) * (1 - S.chemtech.tenacity); u.healShieldPower += S.chemtech.hsp * n.chemtech; }
    if (this.soul[u.team] === 'air') u.ms *= 1 + DRAGON_WAD.soul.air.persist;
    const b = u.buffs.find(x => x.kind === 'monster' && x.data?.type === 'baron'); if (b) { u.ad += b.data.ad ?? 0; u.ap += b.data.ap ?? 0; }
  }
  /** 某方元素龙层数（不含远古龙；龙魂不再折算层数） */
  stacks(team: Team) { const n: Record<string, number> = {}; for (const ty of this.dragons[team]) if (ty !== 'elder') n[ty] = (n[ty] ?? 0) + 1; return n; }
  /** 化学科技龙魂：生命低于 50% 时减伤 13% */
  damageTakenMul(u: Unit) { const C = DRAGON_WAD.soul.chemtech; return this.soul[u.team] === 'chemtech' && u.hp < u.maxHp * C.under ? 1 - C.dr : 1; }
  /** 强化回城：男爵之手引导时间 ×0.5（Recall.start 调用） */
  recallMul(u: Unit) { return u.buffs.some(b => b.kind === 'monster' && b.data?.type === 'baron' && b.until > 0) ? BARON_WIKI.recallMul : 1; }

  // ---------------- gameplay2 B5：男爵强化小兵 ----------------
  private holders(w: World, team: Team) { return w.units.filter(o => o.kind === 'champion' && o.alive && o.team === team && o.buffs.some(b => b.kind === 'monster' && b.data?.type === 'baron')); }
  private stepBaronMinions(w: World) {
    const B = BARON_WIKI2; const T = w.time;
    const hold: Record<number, Unit[]> = { 100: this.holders(w, 100 as Team), 200: this.holders(w, 200 as Team) };
    if (!hold[100].length && !hold[200].length && !this.empowered.size) return;
    for (let _i4 = 0, _a4 = w.units; _i4 < _a4.length; _i4++) { const m = _a4[_i4];
      if (m.kind !== 'minion' || !m.alive) continue; const hs = hold[m.team] ?? []; const on = !!m.ai.baronEmp;
      const d = hs.length ? Math.min(...hs.map(o => dist(o, m))) : Infinity;
      if (!on && d < BARON_WIKI.aura) this.empower(m, true); else if (on && d > B.lose) this.empower(m, false);
      if (!m.ai.baronEmp) continue;
      // 最低移速：1500 内英雄平均移速 × 92.5%（上限 500）
      const cs = w.units.filter(o => o.kind === 'champion' && o.alive && dist(o, m) <= B.minMsRange);
      m.minMs = cs.length ? Math.min(B.minMsCap, B.minMsK * cs.reduce((a, o) => a + o.moveSpeed, 0) / cs.length) : 0;
      const rr = B.rushRange[m.sub];
      if (rr) { const near = w.units.some(o => o.alive && o.team !== m.team && (o.kind === 'minion' || (o.kind === 'turret' && o.sub !== 'shrine')) && dist(o, m) <= rr);
        const bf = m.buffs.find(b => b.kind === 'ms' && b.data?.baronRush); if (near) { if (bf) bf.until = T + 0.25; else w.addBuff(m, { kind: 'ms', until: T + 0.25, amount: B.rushMs, data: { baronRush: true } }); } }
    }
    for (const m of [...this.empowered]) if (!m.alive) this.empowered.delete(m);
  }
  private empowered = new Set<Unit>();
  /** 强化 / 取消：射程、弹道速度、攻速倍率（存原值，取消时还原） */
  private empower(m: Unit, on: boolean) {
    const B = BARON_WIKI2;
    if (on) { m.ai.baronEmp = { range: m.range, missile: m.missileSpeed, as: m.as }; m.range += B.range[m.sub] ?? 0; if (B.missile[m.sub]) m.missileSpeed = B.missile[m.sub]; if (B.asMul[m.sub]) m.as *= B.asMul[m.sub]; this.empowered.add(m); }
    else { const o = m.ai.baronEmp; if (o) { m.range = o.range; m.missileSpeed = o.missile; m.as = o.as; } m.ai.baronEmp = undefined; m.minMs = 0; m.buffs = m.buffs.filter(b => !(b.kind === 'ms' && b.data?.baronRush)); this.empowered.delete(m); }
  }

  // ---------------- gameplay2 B6：河蟹本体 ----------------
  private crabLevel(w: World) { const ch = w.units.filter(o => o.kind === 'champion'); return Math.max(1, Math.min(18, Math.round(ch.length ? ch.reduce((s, o) => s + o.level, 0) / ch.length : 1))); }
  private initCrab(w: World, u: Unit) {
    const C = CRAB_WIKI; const lvl = this.crabLevel(w); const k = (lvl - 1) / 17; const lerp = (a: number[]) => a[0] + (a[1] - a[0]) * k;
    if (this.crabFirstLeft < 0) this.crabFirstLeft = this.camps.filter(c => c.def.kind === 'crab').length;
    const first = !this.crabFirstDone;
    u.level = lvl; u.maxHp = u.hp = lerp(C.hp) * (first ? C.firstHp : 1);
    u.ai.bounty = { gold: lerp(C.gold), xp: lerp(C.xp) * (first ? C.firstXp : 1) }; u.ai.firstCrab = first; u.ai.sizeMul = first ? C.firstSize : 1;
    u.ms = C.msIdle; u.slowResist = C.slowResistIdle; u.tenacity = C.tenacity;
    if (w.time >= this.voidTime()) this.makeVoid(u);
  }
  private voidTime() { const b = this.camps.find(c => c.def.kind === 'baron'); return b?.def.first ?? CRAB_WIKI.voidAt; }
  private makeVoid(u: Unit) { if (u.ai.voidborn) return; u.ai.voidborn = true; u.ai.sizeMul = 1; }
  private crabFlee(w: World, u: Unit, src: Unit) {
    if (!u.alive) return; const C = CRAB_WIKI; const fresh = !(w.time < (u.ai.fleeUntil ?? -1));
    if (fresh || u.ai.fleeFrom === src || u.ai.fleeFrom?.alive === false) { u.ai.fleeFrom = src; } // 别的伤害来源不换逃跑对象（Wiki）
    u.ai.fleeUntil = w.time + C.fleeDur; u.ms = C.msFlee; u.slowResist = 0; u.ai.fleeRepath = 0;
  }
  /** true = 本帧已处理（逃跑） */
  private crabThink(w: World, u: Unit) {
    const C = CRAB_WIKI; const T = w.time; const ai = u.ai;
    const cc = u.buffs.some(b => b.until > T && (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup'));
    if (cc) { const src = u.buffs.find(b => b.until > T && (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup'))?.src ?? ai.fleeFrom; if (src) this.crabFlee(w, u, src); }
    if (!(T < (ai.fleeUntil ?? -1))) { if (u.ms !== C.msIdle) { u.ms = C.msIdle; u.slowResist = C.slowResistIdle; ai.fleeFrom = null; } return false; }
    const f = ai.fleeFrom as Unit | null; if (!f) return false;
    if (T >= (ai.fleeRepath ?? 0)) {
      ai.fleeRepath = T + 0.5; let dx = u.x - f.x, dz = u.z - f.z; const d = dhypot(dx, dz) || 1; dx /= d; dz /= d;
      for (const a of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) { const ca = dcos(a), sa = dsin(a); const x = u.x + (dx * ca - dz * sa) * C.fleeDist, z = u.z + (dx * sa + dz * ca) * C.fleeDist; if (w.nav.walkable(x, z)) { w.cmdMove(u, x, z); break; } }
    }
    return true;
  }
  private crabRespawn(w: World, c: Camp) {
    const crabs = this.camps.filter(o => o.def.kind === 'crab'); const T = w.time;
    if (this.crabFirstLeft > 0) this.crabFirstLeft--;
    for (const o of crabs) o.nextAt = null;
    if (this.crabFirstLeft > 0) return; // 首轮还有一只活着：不计时
    if (crabs.some(o => o.up && o.units.some(m => m.alive))) return; // 地图上还有河蟹（同时只有一只）
    this.crabFirstDone = true;
    const pick = crabs[Math.floor(w.rng.next() * crabs.length)]; pick.nextAt = T + (c.def.respawn ?? CRAB_WIKI.respawn);
  }
  private stepCrabs(w: World) {
    const T = w.time; const C = CRAB_WIKI;
    if (T >= this.voidTime()) for (const c of this.camps) if (c.def.kind === 'crab') for (const u of c.units) if (u.alive && !u.ai.voidborn) { this.makeVoid(u); w.events.push({ t: 'riftFx', ev: 'crabVoidborn', u, x: u.x, z: u.z }); }
    if (!this.voidPulses.length) return;
    this.voidPulses = this.voidPulses.filter(p => {
      if (T > p.rv.until) return false;
      p.rv.r = C.voidR * Math.min(1, (T - p.t0) / C.voidSpread);
      if (T - p.t0 <= C.voidSpread) for (let _i5 = 0, _a5 = w.units; _i5 < _a5.length; _i5++) { const o = _a5[_i5];
        if (!o.alive || o.team === p.team || (o.team as number) === 300 || dhypot(o.x - p.x, o.z - p.z) > p.rv.r) continue;
        if (o.kind === 'champion') o.revealUntil = Math.max(o.revealUntil, T + C.voidChampReveal);
        else if (o.kind === 'ward' && !p.hit.has(o)) { p.hit.add(o); o.hp = Math.min(o.hp, 1); }
      }
      return true;
    });
  }

  // ---------------- R3：加速神龛 ----------------
  private stepShrines(w: World) {
    const T = w.time; const S = SHRINE_WIKI; this.shrines = this.shrines.filter(s => s.until > T);
    for (const s of this.shrines) for (let _i6 = 0, _a6 = w.units; _i6 < _a6.length; _i6++) { const u = _a6[_i6];
      if (u.kind !== 'champion' || !u.alive || u.team !== s.team || dhypot(u.x - s.x, u.z - s.z) > S.radius) continue;
      if (T - (u.ai.dealtAt ?? -99) < S.noDmg) continue;
      const b = u.buffs.find(x => x.kind === 'ms' && x.data?.shrine); if (b) b.until = T + S.msDur; else w.addBuff(u, { kind: 'ms', until: T + S.msDur, amount: S.ms, data: { shrine: true } });
    }
  }
  private dropShrineMs(u: Unit) { if (u.buffs.some(b => b.data?.shrine)) u.buffs = u.buffs.filter(b => !(b.kind === 'ms' && b.data?.shrine)); }

  // ---------------- R1：龙魂 / 远古龙 / 水龙层数（每帧） ----------------
  private bonusHp(u: Unit) { const s = u.def?.dd.stats; if (!s) return 0; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1)); return Math.max(0, u.maxHp - (s.hp + s.hpperlevel * f)); }
  private scale(u: Unit, k: Record<string, number>) { return k.base + k.bonusAd * Math.max(0, u.ad - u.baseAd) + k.ap * u.ap + k.bonusHp * this.bonusHp(u); }
  private stepDragonEffects(w: World) {
    const T = w.time;
    // 水龙层数：每 5 秒回复 2%×层数 已损生命
    if (T >= this.oceanAt) {
      this.oceanAt += DRAGON_WAD.stack.water.healEvery;
      for (const team of [100, 200] as Team[]) { const n = this.stacks(team).water; if (!n) continue; for (const u of w.units) if (u.kind === 'champion' && u.team === team && u.alive && u.hp < u.maxHp) { const h = (u.maxHp - u.hp) * DRAGON_WAD.stack.water.healMissingPct * n; u.hp = Math.min(u.maxHp, u.hp + (w.items ? w.items.modifyHeal(u, h, u, 'regen') : h)); } }
    }
    const dt = this.dt;
    for (let _i7 = 0, _a7 = w.units; _i7 < _a7.length; _i7++) { const u = _a7[_i7];
      if (u.kind !== 'champion' || !u.alive) continue; const soul = this.soul[u.team];
      // 山脉龙魂：5 秒没受伤 → 护盾（打破后再等 5 秒）
      if (soul === 'earth' && T - (u.ai.soulHurtAt ?? -99) >= DRAGON_WAD.soul.earth.idle && !u.buffs.some(b => b.kind === 'shield' && b.data?.soul === 'earth')) { w.addBuff(u, { kind: 'shield', until: 1e9, amount: this.scale(u, DRAGON_WAD.soul.earth), data: { soul: 'earth' } }); w.events.push({ t: 'riftFx', ev: 'earthSoul', u, x: u.x, z: u.z }); } // gameplay2 B5
      // 海洋龙魂：4 秒回复
      const o = u.ai.oceanHot as { until: number; hps: number; mps: number } | undefined;
      if (o && T < o.until) { u.hp = Math.min(u.maxHp, u.hp + (w.items ? w.items.modifyHeal(u, o.hps * dt, u, 'regen') : o.hps * dt)); u.mp = Math.min(u.maxMp, u.mp + o.mps * dt); }
    }
    // 远古龙灼烧（真实伤害，每 0.5 秒一跳）
    if (this.burns.length) {
      const E = DRAGON_WAD.elder;
      for (const b of this.burns) { while (b.next <= T && b.next <= b.until + 1e-6 && b.t.alive) { b.next += E.tick; this.proc(() => w.damage(b.src, b.t, b.dps * E.tick, 'true')); } }
      this.burns = this.burns.filter(b => b.t.alive && b.next <= b.until + 1e-6);
    }
  }
  /** 龙魂 / 远古龙触发的伤害不再触发它们自己 */
  private proc(fn: () => void) { const p = this.inProc; this.inProc = true; try { fn(); } finally { this.inProc = p; } }
  /** spells.ts 施法时调用：云端龙魂，放大招后 +50% 移速 6 秒（30 秒冷却） */
  onCast(w: World, u: Unit, slot: string) {
    if (slot !== 'R' || u.kind !== 'champion' || this.soul[u.team] !== 'air') return; const A = DRAGON_WAD.soul.air;
    if (w.time < (u.ai.airSoulCd ?? 0)) return; u.ai.airSoulCd = w.time + A.cd;
    w.addBuff(u, { kind: 'ms', until: w.time + A.dur, amount: A.ms, data: { soul: 'air' } });
    w.events.push({ t: 'riftFx', ev: 'airSoul', u, x: u.x, z: u.z, until: w.time + A.dur }); // gameplay2 B5
  }
  /** 伤害结算后（World.damage，扣血之后、kill 之前）：龙魂 / 远古龙触发 */
  private onDealt(w: World, src: Unit, t: Unit, dmg: number) {
    const T = w.time; const soul = this.soul[src.team]; const hitChamp = t.kind === 'champion';
    if (soul === 'fire' && hitChamp && T >= (src.ai.fireSoulCd ?? 0)) { // 炼狱龙魂：250 范围爆炸，3 秒冷却，自适应伤害
      const F = DRAGON_WAD.soul.fire; src.ai.fireSoulCd = T + F.cd; const amt = this.scale(src, F); const ty = Math.max(0, src.ad - src.baseAd) >= src.ap ? 'physical' : 'magic';
      const hits = w.enemiesNear(src.team, t.x, t.z, F.radius, o => o.alive && (o.kind === 'champion' || o.kind === 'minion' || o.kind === 'monster'));
      this.proc(() => { for (const o of hits) w.damage(src, o, amt, ty); });
      w.events.push({ t: 'riftFx', ev: 'fireSoul', u: src, target: t, x: t.x, z: t.z, n: hits.length }); // gameplay2 B5：表现用
    }
    if (soul === 'hextech' && hitChamp && T >= (src.ai.hexSoulCd ?? 0)) { // 海克斯科技龙魂：最多 4 个单位链式伤害 + 减速，8 秒冷却
      const H = DRAGON_WAD.soul.hextech; src.ai.hexSoulCd = T + H.cd;
      const amt = H.dmgMin + (H.dmgMax - H.dmgMin) * clamp01((src.level - 1) / 17);
      const slow = Math.min(90, (src.range > 300 ? H.slowRanged : H.slowMelee) + H.kHp * this.bonusHp(src) + H.kAp * src.ap + H.kAd * Math.max(0, src.ad - src.baseAd)) / 100;
      const chain: Unit[] = [t]; let cur = t;
      while (chain.length < H.units) { const nx = w.enemiesNear(src.team, cur.x, cur.z, H.bounce, o => o.alive && !chain.includes(o) && (o.kind === 'champion' || o.kind === 'minion' || o.kind === 'monster')).sort((a, b) => dhypot(a.x - cur.x, a.z - cur.z) - dhypot(b.x - cur.x, b.z - cur.z) || a.id - b.id)[0]; if (!nx) break; chain.push(nx); cur = nx; }
      this.proc(() => { for (const o of chain) { w.damage(src, o, amt, 'magic'); if (o.alive) w.addBuff(o, { kind: 'slow', until: T + H.slowDur, amount: slow, src }); } });
      w.events.push({ t: 'riftFx', ev: 'hexSoul', u: src, target: t, chain: [...chain], x: t.x, z: t.z, n: chain.length }); // gameplay2 B5
    }
    if (soul === 'water' && t.team !== src.team && (hitChamp || t.kind === 'minion' || t.kind === 'monster') && !(T < (src.ai.oceanHot?.until ?? 0))) { // 海洋龙魂：4 秒内回复；对非英雄 ×0.3
      const O = DRAGON_WAD.soul.water; const k = hitChamp ? 1 : O.minion;
      src.ai.oceanHot = { until: T + O.dur, hps: this.scale(src, O) * k / O.dur, mps: (O.mana + O.manaPct * src.maxMp) * k / O.dur };
      w.events.push({ t: 'riftFx', ev: 'waterSoul', u: src, x: src.x, z: src.z, until: T + O.dur }); // gameplay2 B5
    }
    if (hitChamp && t.alive && src.buffs.some(b => b.kind === 'monster' && b.data?.type === 'elder') && T >= (t.ai.elderBurnCd ?? 0)) { // 远古龙灼烧
      const E = DRAGON_WAD.elder; t.ai.elderBurnCd = T + E.perTargetCd; const dps = E.dpsMin + (E.dpsMax - E.dpsMin) * clamp01((T / 60 - E.tMin) / (E.tMax - E.tMin));
      this.burns.push({ t, src, until: T + E.dur, next: T + E.tick, dps });
      w.events.push({ t: 'riftFx', ev: 'elderBurn', u: src, target: t, x: t.x, z: t.z, until: T + E.dur }); // gameplay2 B5
    }
    void dmg;
  }

  // ---------------- 击杀 ----------------
  onKill(w: World, t: Unit, src: Unit | null) {
    const T = w.time; const c: Camp | undefined = t.ai.camp;
    if (t.team !== NEUTRAL) { if (t.ai.herald) this.log.push({ t: T, ev: 'herald_dead', team: t.team }); return; }
    let killer: Unit | null = src?.kind === 'champion' ? src : null;
    if (!killer) { let best = -1; for (const [o, at] of t.damagers) if (o.kind === 'champion' && T - at < 6 && at > best) { best = at; killer = o; } }
    const rec = t.rec;
    if (killer) {
      w.grantGold(killer, t.ai.bounty?.gold ?? rec.gold, t.x, t.z); killer.cs += 1; /* gameplay2 B6：河蟹按等级 */ killer.ai.jungleCs = (killer.ai.jungleCs ?? 0) + 1;
      const team = w.units.filter(o => o.kind === 'champion' && o.team === killer!.team);
      if (rec.globalGold) team.forEach(o => w.grantGold(o, rec.globalGold!, o.x, o.z));
      const R = rec.xpRadius ?? -1; const xs = R > 0 ? team.filter(o => o.alive && dhypot(o.x - t.x, o.z - t.z) < R) : [killer];
      xs.forEach(o => w.addXp(o, t.ai.bounty?.xp ?? rec.xp));
    }
    w.summoners?.pets.onMonsterKill(killer, t); // M5.3b 打野宠物：零食 / 额外经验 / 回复
    // 石甲虫分裂
    if (c && (t.sub === 'sru_krug' || t.sub === 'sru_krugmini')) {
      const child = t.sub === 'sru_krug' ? 'sru_krugmini' : 'sru_krugminimini';
      for (let i = 0; i < JUNGLE_ASSUME.krugSplit; i++) {
        const a = t.face + (i ? 1 : -1) * 1.2; const x = t.x + dsin(a) * 90, z = t.z + dcos(a) * 90;
        const m = this.spawnMonster(w, c, `${child}_skin0`, `characters/${child}/characterrecords/root`, x, z, t.face);
        if (m) { m.ai.home = [x, z]; if (killer) m.target = killer; c.aggroAt = T; }
      }
    }
    if (!c) return;
    const kteam = killer?.team ?? null;
    const k = c.def.kind;
    if (k === 'buff' && killer) this.giveBuff(w, killer, c.def.key === 'red' ? 'red' : 'blue', JUNGLE_ASSUME.buffDuration);
    if (k === 'crab' && kteam) { // R3：加速神龛（该河蟹营地原位置）+ 视野
      const S = SHRINE_WIKI; const [x, z] = c.def.position; this.shrines = this.shrines.filter(s => s.camp !== c.def.id);
      this.shrines.push({ team: kteam, x, z, until: T + S.dur, camp: c.def.id }); w.reveals.push({ team: kteam, x, z, r: S.sight, until: T + S.dur });
      w.events.push({ t: 'shrine', team: kteam, x, z, until: T + S.dur }); this.log.push({ t: T, ev: 'shrine', team: kteam, camp: c.def.id, who: killer!.name });
      if (t.ai.voidborn) { // gameplay2 B6：虚空河蟹死亡 → 虚空视野扩散
        const rv = { team: kteam, x: t.x, z: t.z, r: 0, until: T + CRAB_WIKI.voidSpread + CRAB_WIKI.voidHold }; w.reveals.push(rv);
        this.voidPulses.push({ team: kteam, x: t.x, z: t.z, t0: T, rv, hit: new Set() }); w.events.push({ t: 'riftFx', ev: 'crabVoid', u: t, x: t.x, z: t.z, until: rv.until, n: CRAB_WIKI.voidR });
      }
    }
    if (k === 'horde' && kteam) { this.grubs[kteam]++; this.log.push({ t: T, ev: 'grub', team: kteam, who: killer!.name }); }
    if (k === 'herald' && killer) { killer.ai.heraldEye = T + JUNGLE_ASSUME.eyeDuration; this.log.push({ t: T, ev: 'herald', team: kteam!, who: killer.name }); }
    if (k === 'baron' && kteam) {
      const data = baronData(T); // gameplay2 B5：Wiki 加速增长表
      w.units.filter(o => o.kind === 'champion' && o.team === kteam && o.alive).forEach(o => this.giveBuff(w, o, 'baron', JUNGLE_ASSUME.baronDuration, data)); this.log.push({ t: T, ev: 'baron', team: kteam, who: killer!.name });
    }
    if (k === 'dragon' && kteam) {
      const ty = c.type ?? 'fire';
      if (ty === 'elder') { w.units.filter(o => o.kind === 'champion' && o.team === kteam && o.alive).forEach(o => this.giveBuff(w, o, 'elder', JUNGLE_ASSUME.elderDuration)); this.log.push({ t: T, ev: 'elder', team: kteam, who: killer!.name }); }
      else {
        this.dragons[kteam].push(ty); this.log.push({ t: T, ev: 'dragon', team: kteam, type: ty, who: killer!.name });
        w.riftTerrain?.onDragon(this.dragons, this.dragonSeq); // gaps B9：第 2 条元素龙 → 元素峡谷地形
        if (!this.soul[kteam] && this.dragons[kteam].length >= JUNGLE_ASSUME.soulAt) { this.soul[kteam] = this.dragonSeq[2]; this.elderPhase = true; this.log.push({ t: T, ev: 'soul', team: kteam, type: this.soul[kteam]! }); }
        w.units.filter(o => o.kind === 'champion' && o.team === kteam).forEach(o => w.champStats(o));
      }
    }
    if (c.units.every(u => !u.alive || u === t)) {
      c.up = false; w.roleQuest?.onCampClear(killer); if (isEpic(k) && kteam) w.roleQuest?.onEpic(kteam, t.x, t.z, killer); // gameplay1 R5
      const rs = k === 'dragon' ? (this.elderPhase ? 360 : c.def.respawn) : c.def.respawn;
      c.nextAt = rs ? T + rs : null;
      if (k === 'crab') this.crabRespawn(w, c); // gameplay2 B6：首轮两只都死才计时、之后同时只有一只（上下随机）
      this.log.push({ t: T, ev: 'clear', camp: c.def.id, team: kteam ?? undefined, who: killer?.name });
    }
    w.events.push({ t: 'monsterKill', killer, victim: t, camp: c.def.id, kind: k, type: c.type, team: kteam });
  }
  giveBuff(w: World, u: Unit, type: string, dur: number, extra?: Record<string, number>) {
    u.buffs = u.buffs.filter(b => !(b.kind === 'monster' && b.data?.type === type));
    w.addBuff(u, { kind: 'monster', until: w.time + dur, amount: 0, data: { type, ...extra } });
    w.champStats(u); this.timed.push({ u, until: w.time + dur + 0.05 });
  }
  /** 英雄死亡：红/蓝 buff 转给击杀者（原版规则） */
  onChampionDeath(w: World, t: Unit, killer: Unit | null, buffs: { kind: string; until: number; data?: any }[]) {
    if (!killer || killer.kind !== 'champion') return;
    for (const b of buffs) if (b.kind === 'monster' && (b.data?.type === 'red' || b.data?.type === 'blue')) this.giveBuff(w, killer, b.data.type, Math.max(10, b.until - w.time));
  }

  // ---------------- 峡谷先锋（放出） ----------------
  private summonHerald(w: World, owner: Unit, tur: Unit) {
    const rec = this.recs.get('characters/sru_riftherald_mercenary/characterrecords/root'); if (!rec) return;
    const u = new Unit('monster', owner.team, rec); u.sub = 'sru_riftherald_mercenary'; u.name = '峡谷先锋'; w.initStats(u); u.missileSpeed = 0;
    const lvl = Math.max(1, owner.level); u.maxHp = u.hp = rec.hp + (rec.hpPerLevel ?? 0) * (lvl - 1); u.ad = u.baseAd = rec.ad + (rec.adPerLevel ?? 0) * (lvl - 1);
    u.x = u.px = owner.x; u.z = u.pz = owner.z; u.face = datan2(tur.x - u.x, tur.z - u.z);
    u.ai = { herald: true, turret: tur, charged: false, home: [u.x, u.z] }; (u as any).model = 'sru_riftherald_mercenary_skin0';
    w.units.push(u); this.heralds.push(u); w.events.push({ t: 'spawn', u });
    this.log.push({ t: w.time, ev: 'herald_summon', team: owner.team, who: owner.name, camp: tur.name });
  }
  private thinkHerald(w: World, u: Unit) {
    const ai = u.ai; let tur: Unit | undefined = ai.turret;
    if (!tur || !tur.alive || !tur.targetable) { tur = this.heraldTarget(w, u); ai.turret = tur; ai.charged = false; if (!tur) { u.target = null; return true; } }
    const d = dist(u, tur);
    if (!ai.charged && d < 450 + tur.gameplayRadius) { // 冲撞：一次性伤害（原版是冲刺撞塔，这里简化成到达即结算）
      ai.charged = true; w.damage(u, tur, JUNGLE_ASSUME.heraldCharge, 'true'); w.events.push({ t: 'anim', u, clip: 'E', speed: 1 });
      this.log.push({ t: w.time, ev: 'herald_charge', team: u.team, camp: tur.name });
    }
    if (u.target !== tur) { u.target = tur; u.path = []; }
    return false;
  }
}
export const DRAGON_ZH: Record<string, string> = { fire: '炼狱亚龙', earth: '山脉亚龙', water: '海洋亚龙', air: '云端亚龙', hextech: '海克斯科技亚龙', chemtech: '炼金科技亚龙', elder: '远古巨龙' };
