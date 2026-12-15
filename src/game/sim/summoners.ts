/**
 * M5.3b 召唤师技能框架（纯逻辑，不 import three）。每个英雄两格（D/F），带冷却、充能、施放校验和事件；数据由配置驱动：
 *   - 原版读数：rules.summoners（assets_riot/public/riot/rules/summoners.json，tools/data/extract_summoners.py，不进 git）
 *   - 非 wad 读数 / 装配 / 图标 / 特效映射：config/summoners.json（进 git，逐项 _src 标来源）
 * 只在峡谷（World.classic 且 rules.summoners 存在）创建；大乱斗 World.summoners = null，模拟逻辑和随机数消耗完全不变。
 *
 * gap 召唤师技能 B1（程序2）：
 *   - 装配可以来自开局参数（World.configureSummoners / MatchSetup.summoners：每座位 [D, F]）。给了就按它装配；没给的座位峡谷仍按分路表（打野惩戒），大乱斗为空。
 *     大乱斗只有开局参数里至少一格非空时才建 Summoners；全空 = World.summoners 仍是 null（旧哈希逐字节不变）。
 *   - ai 开关：false 时电脑不放召唤师技能（惩戒除外：惩戒的电脑逻辑属于 M5.3b 旧基线，LEGACY_AI，不受开关影响）。正式游戏默认 true。
 *   - 模式覆盖：rule.modeOverrides.cooldown[模式]（bin CooldownTimeModeOverride，如虚弱 ARAM 290）；rule.gameModes 不含本模式的技能不装配（大乱斗无惩戒 / 传送，峡谷无雪球）。
 *   - 落点：cast(u, slot, target, x, z) 的 x/z 来自指令（闪现 / 雪球）。
 *   - 掉线接管：系统指令 bot（aea53ab）把 u.controlled 置 false 后，step 里的电脑逻辑自动替该座位放；onControlChange 清掉该座位的电脑临时记忆（commands.ts bot 分支调用）。
 *   - 施放后才出现的状态（治疗衰减、幽灵穿人等）只写在 u.ai.sum* 和普通 buff 里，没施放就不存在。
 *
 * 扩展（给 程序2）：registerSummoner('名字', handler) 注册一种技能逻辑，config/summoners.json spells.<SpellName>.handler 指向它，
 * loadout 里把 SpellName 放进某个分路的 D/F。框架负责：层数/冷却/充能计时、通用校验（死亡/距离/目标类型）、事件、按键（gameApp 读 keys）、HUD 两格。
 * handler 只写 validate（额外校验，返回失败原因）/ cast（效果）/ ai（电脑什么时候用）。
 */
import type { World, Unit, Team } from './world';
import cfgJson from '../../../config/summoners.json';
import { JunglePet } from './junglePet';
import { dhypot, dsin, dcos } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）
import { halfWallDest } from './dashTerrain'; // 空气墙修复 #4（只峡谷）

export type SumSlot = 'D' | 'F';
export const SUM_SLOTS: SumSlot[] = ['D', 'F'];
/** 原版读数（extract_summoners.py 输出的一项） */
export interface SummonerRule {
  /** gap B0 ext 字段（rules/summoners_ext.json）：modeOverrides = bin CooldownTimeModeOverride / AmmoRechargeTimeModeOverride；gameModes = 开放模式；effectAmount = mEffectAmount 1 级值 */
  modeOverrides?: { cooldown?: Record<string, number>; ammoRechargeTime?: Record<string, number> }; gameModes?: string[]; effectAmount?: (number | null)[];
  displayRange?: number | null; missileSpeed?: number; lineWidth?: number; targeting?: string; cantCastWhileRooted?: boolean; canCastWhileDisabled?: boolean; castFrame?: number;
  path: string; cooldown: number; maxAmmo: number; ammoRechargeTime: number; castRange: number; castRadius: number; castRangeUseBoundingBoxes: boolean;
  forgivenessRange?: number; requiredUnitTags: string[]; dataValues: Record<string, number>;
  calculations: Record<string, { parts: any[] }>; icons?: Record<string, { png: string }>; zh?: { name: string; description: string };
}
export interface SummonersRules { spells: Record<string, SummonerRule>; sub?: Record<string, SummonerRule>; jungleItems: Record<string, { price: number; dataValues: Record<string, number>; zh?: string; icon?: string; evolveSound?: string }> }
export type SummonerCfg = { handler: string; initialAmmo?: number; firstRechargeStart?: number; icons?: Record<string, string>; vfx?: Record<string, string>; sound?: Record<string, string>; ai?: Record<string, any>; [k: string]: any };
export const SUMMONER_CFG = cfgJson as unknown as { slots: SumSlot[]; keys: Record<SumSlot, string>; loadout: { classic: Record<string, Record<SumSlot, string | null>> }; spells: Record<string, SummonerCfg>; jungleItem: Record<string, any>;
  /** gap B1：电脑 / 正式游戏的默认装配表（按大乱斗英雄标签 / 峡谷分路），见 PLAN.md 第 7 节 */
  defaults: { aram: { byTag: Record<string, [string | null, string | null]>; default: [string | null, string | null] }; classic: { byRole: Record<string, [string | null, string | null]>; default: [string | null, string | null] } } };
/** gap B1：开局装配。键 = 座位（蓝 0–4，红 5–9，同 commands.ts seatOf），值 = [D, F] 技能名（null = 空格） */
export type SumLoadout = Record<number, [string | null, string | null]>;
export interface SumSetup { loadout: SumLoadout; ai?: boolean }
/** 旧基线里就有电脑逻辑的技能：ai 开关不管它（M5.3b 惩戒） */
export const LEGACY_AI = new Set(['SummonerSmite']);
const seatOfUnit = (u: Unit) => (u.team === 100 ? 0 : 5) + u.slot;
/** 合并 B0 导出的 summoners_ext.json（只补没有的技能，不覆盖 summoners.json 里的惩戒） */
export function mergeSummonerRules(base: SummonersRules | undefined, ext: { spells: Record<string, SummonerRule>; sub?: Record<string, SummonerRule> } | undefined): SummonersRules | undefined {
  if (!ext) return base; const out: SummonersRules = base ? { ...base, spells: { ...base.spells } } : { spells: {}, jungleItems: {} };
  for (const [k, v] of Object.entries(ext.spells)) if (!out.spells[k]) out.spells[k] = v;
  out.sub = { ...(out.sub ?? {}), ...(ext.sub ?? {}) }; return out;
}
/** 按默认表给一个英雄选 [D, F]（大乱斗按 Data Dragon 第一个标签，峡谷按分路）。只在开局前用，不进模拟随机 */
export function defaultLoadoutFor(classic: boolean, role: string | undefined, tags: string[] | undefined): [string | null, string | null] {
  const D = SUMMONER_CFG.defaults;
  if (classic) return D.classic.byRole[role ?? ''] ?? D.classic.default;
  return D.aram.byTag[(tags ?? [])[0] ?? ''] ?? D.aram.default;
}

/** 一格的运行状态（HUD 直接读） */
export interface SummonerState {
  id: string; slot: SumSlot; rule: SummonerRule; cfg: SummonerCfg;
  /** 当前层数 / 上限 */
  ammo: number; maxAmmo: number;
  /** 两次施放之间的冷却（剩余 / 总） */
  cd: number; maxCd: number;
  /** 下一层充能完成的时刻（世界时间）；满层 = null */
  rechargeAt: number | null; rechargeTime: number;
  casts: number; tier: number;
}
export interface SumCtx { w: World; u: Unit; s: SummonerState; sys: Summoners }
export interface SummonerHandler {
  /** gap B4：二段施放。返回 undefined = 不在二段（走普通施放）；null = 二段成功；字符串 = 二段失败原因。二段不扣次数、不重置冷却 */
  recast?(c: SumCtx, target: Unit | null, x: number, z: number): string | null | undefined;
  /** gap B3b：每个逻辑步对每个装配了它的格子调用（升级转换等）；在电脑逻辑之前 */
  tick?(c: SumCtx): void;
  /** gap B3b：本格当前的基础冷却（缺省 = 模式覆盖 / cooldownTime）。传送升级后用 bin UpgradedCooldown */
  baseCd?(c: SumCtx): number;
  /** 额外校验：返回失败原因（'target' 目标不对 / 'range' 太远 / 自定义）；null = 可以放 */
  validate?(c: SumCtx, target: Unit | null): string | null;
  cast(c: SumCtx, target: Unit | null, x: number, z: number): void;
  /** 电脑：每个逻辑步调用（不是玩家控制且活着） */
  ai?(c: SumCtx): void;
  /** 图标档位（升级后的惩戒换图标）；缺省 0 */
  tier?(c: SumCtx): number;
}
const HANDLERS: Record<string, SummonerHandler> = {};
export function registerSummoner(name: string, h: SummonerHandler) { HANDLERS[name] = h; }

/** 两点距离（castRangeUseBoundingBoxes：加上双方半径） */
export const sumDist = (s: SummonerState, u: Unit, t: Unit) => dhypot(u.x - t.x, u.z - t.z) - (s.rule.castRangeUseBoundingBoxes ? u.gameplayRadius + t.gameplayRadius : 0);
/** 目标类型标签（CharacterRecord unitTagsString）：rule.requiredUnitTags 里任意一个命中即可（minion 标签只认敌方小兵） */
export function tagOk(rule: SummonerRule, u: Unit, t: Unit) {
  const tags = (t.rec?.tags ?? '').split('|').map(s => s.trim().toLowerCase());
  return rule.requiredUnitTags.some(r => { const k = r.toLowerCase(); if (k === 'minion') return t.kind === 'minion' && t.team !== u.team && tags.includes('minion'); return t.kind === 'monster' && tags.includes(k); });
}
export const isEpicMonster = (t: Unit) => t.kind === 'monster' && /monster_epic/i.test(t.rec?.tags ?? '');
export const isLargeMonster = (t: Unit) => t.kind === 'monster' && /monster_large|monster_epic/i.test(t.rec?.tags ?? '');
/** gap 装备 #2：明朗之靴 SummonerHaste。只折算冷却，不改挂接。公式与技能急速相同 CD×100/(100+SH)，非 wad 读数。大乱斗 World.summoners 仍是 null。 */
function summonerMaxCd(u: Unit, base: number, modeHaste = 0) {
  const sh = (u.summonerHaste || 0) + modeHaste; // gap B3：modeHaste = 大乱斗嚎哭深渊光环 +70 召唤师技能急速（非 wad，见 config modeSummonerHaste）
  return sh ? base * 100 / (100 + sh) : base;
}

export class Summoners {
  pets: JunglePet;
  private assigned = new Set<Unit>();
  private ctxBuf = { w: undefined as unknown as World, u: undefined as unknown as Unit, s: undefined as unknown as SummonerState, sys: undefined as unknown as Summoners }; // r3_rift_alloc：step 里 tick/tier 复用的 ctx
  /** gap B1：开局参数给的装配（null = 没给，峡谷全按分路表）；aiOn = 电脑放不放（惩戒不受影响） */
  explicit: SumLoadout | null = null; aiOn = true;
  /** 游戏模式名（与 bin mGameModes / CooldownTimeModeOverride 的键一致） */
  readonly mode: string;
  /** gap B3：本模式额外召唤师技能急速（大乱斗光环 +70，非 wad：wiki Howling Abyss「+70 summoner spell haste」；峡谷 0） */
  readonly modeHaste: number;
  /** gap B3：点燃持续伤害（施放后才有） */
  dots: { src: Unit; t: Unit; per: number; next: number; left: number; until: number }[] = [];
  constructor(public w: World, public rules: SummonersRules) { this.pets = new JunglePet(w, this); this.mode = w.classic ? 'CLASSIC' : 'ARAM'; this.modeHaste = (SUMMONER_CFG as any).modeSummonerHaste?.[this.mode] ?? 0; }
  /** 某格当前的最大冷却（模式覆盖 + 召唤师急速 + 模式急速） */
  maxCdOf(u: Unit, rule: SummonerRule, s?: SummonerState) { const h = s ? HANDLERS[s.cfg.handler] : undefined; return summonerMaxCd(u, h?.baseCd && s ? h.baseCd({ w: this.w, u, s, sys: this }) : this.baseCd(rule), this.modeHaste); }
  /** gap B3b：传送进行中的状态（施放后才有） */
  tps = new Map<Unit, TpState>();
  /** gap B4：雪球命中后的标记 / 冲刺（施放并命中后才有；键 = 施法者） */
  marks = new Map<Unit, MarkState>();
  /** gap B3：World.damage 扣减前调用——被虚弱的单位造成的伤害 ×(1−DamageReduction)。没被虚弱时原样返回（结果逐位不变） */
  outDamage(src: Unit, dmg: number) { const e = src.ai.sumExhaust as { until: number; v: number } | undefined; return e && e.until > this.w.time ? dmg * (1 - e.v) : dmg; }
  /** gap B3：净化 / 复活等清掉召唤师技能减益（点燃持续伤害、虚弱减伤；重伤保留 = wiki Cleanse） */
  clearSummonerDebuffs(u: Unit) { this.dots = this.dots.filter(d => d.t !== u); delete u.ai.sumExhaust; u.buffs = u.buffs.filter(b => b.data?.summoner !== 'SummonerExhaust'); }
  /** gap B1：开局参数装配（要在第一次 step 之前调用；World.configureSummoners 负责） */
  /** 开局参数给了非空装配（至少一格不是 null）——只有这时 stateHash 才把召唤师技能状态算进去（空装配 / 没给 = 旧哈希） */
  hasLoadout() { const ex = this.explicit; if (!ex) return false; for (const k in ex) { const v = ex[k as any]; if (v && (v[0] || v[1])) return true; } return false; }
  configure(setup: SumSetup) { this.explicit = setup.loadout; this.aiOn = setup.ai !== false; }
  /** 本模式下的基础冷却：bin CooldownTimeModeOverride[模式] 优先（虚弱 ARAM 290），否则 cooldownTime */
  baseCd(rule: SummonerRule) { return rule.modeOverrides?.cooldown?.[this.mode] ?? rule.cooldown; }
  baseRecharge(rule: SummonerRule) { return rule.modeOverrides?.ammoRechargeTime?.[this.mode] ?? rule.ammoRechargeTime; }
  /** 电脑这一格放不放：ai 开关 + 惩戒例外 */
  /** gap B5：电脑这一步整体不放召唤师技能的情形——传送引导 / 飞行中、雪球冲刺中（玩家这时放别的会得到 busy；电脑别每步去撞） */
  aiBusy(u: Unit) { return this.tps.has(u) || this.marks.get(u)?.phase === 'dash'; }
  aiAllowed(s: SummonerState) { return this.aiOn || LEGACY_AI.has(s.id); }
  /** 系统指令 bot 交接（掉线电脑接管 on = true / 重连交还 false）：清掉该座位的电脑临时记忆。接管后 step 按 !u.controlled 自动替他放 */
  onControlChange(u: Unit, _botOn: boolean) { delete u.ai.sumAi; }
  /** gap B2：净化的临时韧性和装备韧性相乘叠加（1−(1−a)(1−b)，非 wad：wiki Tenacity 乘法叠加）。没放净化时原样返回 u.tenacity */
  tenacity(u: Unit) { const base = u.tenacity || 0; const b = u.ai.sumTen as { until: number; v: number } | undefined; return b && b.until > this.w.time ? 1 - (1 - base) * (1 - b.v) : base; }
  /** 某英雄的两格（未装配 = 空数组；ARAM 永远空） */
  slots(u: Unit): SummonerState[] { return (u.ai.summoners as SummonerState[] | undefined) ?? []; }
  get(u: Unit, slot: SumSlot) { return this.slots(u).find(s => s.slot === slot) ?? null; }
  has(u: Unit, id: string) { return this.slots(u).some(s => s.id === id); }
  /** 按分路装配（第一次 step 时调用：addChampion 之后才设 ai.role） */
  private assign(u: Unit) {
    this.assigned.add(u);
    const ex = this.explicit?.[seatOfUnit(u)];
    const lo = SUMMONER_CFG.loadout.classic; const L: Record<SumSlot, string | null> = ex ? { D: ex[0], F: ex[1] } : this.w.classic ? (lo[u.ai.role as string] ?? lo.default ?? { D: null, F: null }) : { D: null, F: null };
    const out: SummonerState[] = [];
    for (const slot of SUM_SLOTS) {
      const id = L[slot]; if (!id) continue; const rule = this.rules.spells[id]; const cfg = SUMMONER_CFG.spells[id];
      if (!rule || !cfg || !HANDLERS[cfg.handler]) { console.warn('summoner missing', id); continue; }
      if (rule.gameModes?.length && !rule.gameModes.includes(this.mode)) { console.warn('summoner not in mode', id, this.mode); continue; } // bin mGameModes：大乱斗无惩戒 / 传送，峡谷无雪球
      if (out.some(o => o.id === id)) continue; // 同一技能不能带两个
      const max = rule.maxAmmo || 1; const init = Math.min(max, cfg.initialAmmo ?? max); const rt = this.baseRecharge(rule);
      out.push({ id, slot, rule, cfg, ammo: init, maxAmmo: max, cd: 0, maxCd: this.maxCdOf(u, rule), rechargeAt: init < max ? Math.max(this.w.time, cfg.firstRechargeStart ?? 0) + rt : null, rechargeTime: rt, casts: 0, tier: 0 });
    }
    u.ai.summoners = out;
    if (out.some(s => s.id === 'SummonerSmite')) this.pets.equip(u);
  }
  step(dt: number) {
    const T = this.w.time;
    for (let _i1 = 0, _a1 = this.w.units; _i1 < _a1.length; _i1++) { const u = _a1[_i1];
      if (u.kind !== 'champion') continue;
      if (!this.assigned.has(u)) this.assign(u);
      const sl = this.slots(u);
      for (let si = 0; si < sl.length; si++) { const s = sl[si]; // r3_rift_alloc：for-of → 下标；tick/tier 的 ctx 复用同一个对象（handler 只同步读 c，不外泄；原来每槽每拍新建 2 个）
        if (s.cd <= 0) s.maxCd = this.maxCdOf(u, s.rule, s); // 空闲时按当前召唤师急速更新显示，不改正在走的冷却
        s.cd = Math.max(0, s.cd - dt);
        if (s.rechargeAt !== null && T >= s.rechargeAt) { s.ammo = Math.min(s.maxAmmo, s.ammo + 1); s.rechargeAt = s.ammo < s.maxAmmo ? s.rechargeAt + s.rechargeTime : null; }
        const h = HANDLERS[s.cfg.handler]; const cx = this.ctxBuf; cx.w = this.w; cx.u = u; cx.s = s; cx.sys = this; if (h.tick) h.tick(cx); s.tier = h.tier ? h.tier(cx) : s.tier;
      }
    }
    this.pets.step(dt);
    if (this.dots.length) this.stepDots();
    if (this.tps.size) stepTeleports(this);
    if (this.marks.size) stepMarks(this, dt);
    for (let ui = 0, us = this.w.units; ui < us.length; ui++) { const u = us[ui]; if (u.kind === 'champion' && u.alive && !u.controlled && !this.aiBusy(u)) { const sl = this.slots(u); for (let si = 0; si < sl.length; si++) { const s = sl[si]; const h = HANDLERS[s.cfg.handler]; if (h.ai && s.ammo > 0 && s.cd <= 0 && this.aiAllowed(s)) h.ai({ w: this.w, u, s, sys: this }); } } }
  }
  /** gap B3：点燃每跳（真实伤害，proc：不吃大乱斗平衡系数等增伤；wiki Ignite「cannot be amplified」） */
  private stepDots() {
    const w = this.w, T = w.time;
    for (const d of this.dots) {
      if (!d.t.alive) { d.left = 0; continue; }
      while (d.left > 0 && T + 1e-9 >= d.next) { d.left--; d.next += 1; w.damage(d.src, d.t, d.per, 'true', false, { proc: true, slot: 'SummonerDot' }); if (!d.t.alive) { d.left = 0; break; } }
    }
    this.dots = this.dots.filter(d => d.left > 0);
  }
  /** World.damage（只在峡谷）：记野怪按队伍累计受到的伤害（判定“抢”）+ 通知宠物 */
  onDamage(src: Unit, t: Unit, dmg: number, pet: boolean) {
    if (t.kind !== 'monster') return; if (src.kind === 'champion') { const by = (t.ai.dmgBy ??= {}); by[src.team] = (by[src.team] ?? 0) + dmg; }
    this.pets.onDamage(src, t, pet);
  }
  /** 通用校验：返回失败原因；null = 可放 */
  check(u: Unit, s: SummonerState, target: Unit | null): string | null {
    if (!u.alive) return 'dead';
    if (this.tps.has(u) || this.marks.get(u)?.phase === 'dash') return 'busy'; // gap B3b：传送引导 / 飞行中不能放别的召唤师技能（推断：wiki「unable to act」）
    if (s.ammo <= 0 || s.cd > 0) return 'cooldown';
    if (s.rule.cantCastWhileRooted && u.buffs.some(b => (b.kind === 'root' || b.kind === 'stun' || b.kind === 'knockup') && b.until > this.w.time)) return 'rooted'; // bin cantCastWhileRooted（闪现）
    if (!s.rule.canCastWhileDisabled && s.id !== 'SummonerSmite' && u.buffs.some(b => (b.kind === 'stun' || b.kind === 'knockup') && b.until > this.w.time)) return 'disabled'; // bin canCastWhileDisabled = false 的技能：眩晕 / 击飞中不能放（惩戒保持 M5.3b 原行为）
    const h = HANDLERS[s.cfg.handler];
    return h.validate ? h.validate({ w: this.w, u, s, sys: this }, target) : null;
  }
  /** 施放（玩家按键 / 电脑）。失败发 summonerFail 事件并返回 false */
  cast(u: Unit, slot: SumSlot, target: Unit | null = null, x = target?.x ?? u.x, z = target?.z ?? u.z): boolean {
    const s = this.get(u, slot); if (!s) return false;
    const h0 = HANDLERS[s.cfg.handler];
    if (h0.recast) { const r = h0.recast({ w: this.w, u, s, sys: this }, target, x, z); if (r !== undefined) {
      if (r) { this.w.events.push({ t: 'summonerFail', u, slot, spell: s.id, reason: r }); return false; }
      this.w.events.push({ t: 'summoner', u, slot, spell: s.id, target, x, z, tier: s.tier }); this.w.recall?.onSummoner(u, s.id); return true; // 二段不触发 items.onSummonerCast（推断）
    } }
    const why = this.check(u, s, target);
    if (why) { this.w.events.push({ t: 'summonerFail', u, slot, spell: s.id, reason: why }); return false; }
    s.ammo--; s.maxCd = this.maxCdOf(u, s.rule, s); s.cd = s.maxCd; s.casts++; // gap 装备 #2：施放时按当时的召唤师急速折算
    if (s.rechargeAt === null && s.ammo < s.maxAmmo) s.rechargeAt = this.w.time + s.rechargeTime;
    this.w.events.push({ t: 'summoner', u, slot, spell: s.id, target, x, z, tier: s.tier });
    HANDLERS[s.cfg.handler].cast({ w: this.w, u, s, sys: this }, target, x, z); this.w.recall?.onSummoner(u, s.id); this.w.items?.onSummonerCast(u); // M5.5 第 2 批：回城打断表；gap 装备 第 7 批：猩红明朗 Noxian Haste（只读挂钩）
    return true;
  }
}

// ---------------- 惩戒 ----------------
const smiteDamage = (c: SumCtx) => { const dv = c.s.rule.dataValues; const t = c.sys.pets.tier(c.u); return t >= 2 ? dv.Smite2ndUpgradedDamage : t >= 1 ? dv.SmiteUpgradedDamage : dv.SmiteBaseDamage; };
/** 惩戒能打的目标：大型/中型/史诗野怪、敌方小兵（wad requiredUnitTags）；一次升级后还能打敌方英雄 */
function smiteTargetOk(c: SumCtx, t: Unit | null) {
  if (!t || !t.alive || t.invuln || t === c.u) return false;
  if (t.kind === 'champion') return t.team !== c.u.team && c.sys.pets.tier(c.u) >= 1;
  return tagOk(c.s.rule, c.u, t);
}
registerSummoner('smite', {
  tier: c => c.sys.pets.tier(c.u),
  validate(c, t) {
    if (!smiteTargetOk(c, t)) return 'target';
    if (sumDist(c.s, c.u, t!) > c.s.rule.castRange) return 'range'; // ForgivenessRange 125 只影响鼠标选目标（gameApp 用），射程按 castRange
    return null;
  },
  cast(c, t) {
    const w = c.w, u = c.u, dv = c.s.rule.dataValues; if (!t) return;
    if (t.kind === 'champion') {
      w.damage(u, t, dv.FirstPVPDamage ?? 40, 'true', false, { proc: true });
      t.buffs.push({ kind: 'slow', until: w.time + (dv.SmiteSlowDuration ?? 2), amount: dv.SmiteSlowAmount ?? 0.2, src: u });
      return;
    }
    const dmg = smiteDamage(c); const hpBefore = t.hp; const epic = isEpicMonster(t);
    const others = c.sys.pets.tier(u) >= 2 ? w.units.filter(o => o !== t && o.alive && o.kind === 'monster' && !o.invuln && dhypot(o.x - t.x, o.z - t.z) < (c.s.cfg.aoeRadius ?? 500)) : [];
    w.damage(u, t, dmg, 'true', false, { proc: true });
    for (const o of others) w.damage(u, o, dmg * (dv.AoESmiteRatio ?? 1), 'true', false, { proc: true });
    if (w.jungle && t.kind === 'monster') w.jungle.log.push({ t: w.time, ev: 'smite', team: u.team, who: u.name, camp: t.ai.camp?.def?.id, type: !t.alive ? (epic && isSteal(w, t, u.team) ? 'steal' : 'kill') : `hit ${Math.round(hpBefore)}→${Math.round(t.hp)}` });
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; const dmg = smiteDamage(c);
    let best: Unit | null = null;
    for (let _i2 = 0, _a2 = w.units; _i2 < _a2.length; _i2++) { const t = _a2[_i2];
      if (!t.alive || t.kind !== 'monster' || t.invuln || !isLargeMonster(t)) continue;
      if (t.hp > dmg || sumDist(c.s, u, t) > c.s.rule.castRange) continue;
      const epic = isEpicMonster(t); const buff = /monster_buff/i.test(t.rec.tags ?? '');
      // 史诗野怪 / buff：只要能斩杀就按（抢龙/抢男爵 = 对方正在打，自己在惩戒范围内）；普通营地：满层才用，不在史诗野怪附近留着时浪费
      if (!epic && !buff) {
        if (!A.useOnCampsAtFullAmmo || c.s.ammo < c.s.maxAmmo) continue;
        if (epicSoon(w, A.reserveEpicWindow ?? 60) && c.s.ammo < 2) continue;
        // 只惩戒自己正在打的营地（别抢队友的普通野怪）
        if (!t.damagers.has(u)) continue;
      } else if (!epic && buff && !t.damagers.has(u) && !enemyNear(w, u.team, t)) continue;
      if (!best || (epic && !isEpicMonster(best))) best = t;
    }
    if (best) c.sys.cast(u, c.s.slot, best);
  },
});
/** 抢：击杀前 6 秒里对它出伤最多的是对方英雄 */
function isSteal(w: World, t: Unit, team: Team) {
  void w; const by = (t.ai.dmgBy ?? {}) as Record<number, number>; const other = team === 100 ? 200 : 100;
  return (by[other] ?? 0) > (by[team] ?? 0);
}
function enemyNear(w: World, team: Team, t: Unit) { return w.units.some(o => o.kind === 'champion' && o.alive && o.team !== team && dhypot(o.x - t.x, o.z - t.z) < 900); }
function epicSoon(w: World, win: number) {
  const J = w.jungle; if (!J) return false;
  return J.camps.some(c => (c.def.kind === 'dragon' || c.def.kind === 'baron' || c.def.kind === 'herald') && !c.gone && (c.up || (c.nextAt !== null && c.nextAt - w.time < win)));
}

// ---------------- gap 召唤师技能 B2：闪现 / 治疗 / 屏障 / 幽灵疾步 / 净化 ----------------
// 数值全部来自 rules（bin，summoners_ext.json）；规则里没有的（闪现撞墙、治疗选人、净化清除列表、幽灵穿人、电脑阈值）在 config/summoners.json 逐项 _src 标「非 wad」/「推断」。
/** bin 计算公式按等级求值：ByCharLevelInterpolation（1→18 级线性插值）/ ByCharLevelBreakpoints（同 junglePet.petHeal 的写法） */
export function sumCalc(rule: SummonerRule, name: string, level: number): number {
  const c = rule.calculations?.[name]; if (!c) return 0; let v = 0;
  for (const p of c.parts) {
    if (p.byLevelInterp) v += p.byLevelInterp[0] + (p.byLevelInterp[1] - p.byLevelInterp[0]) * Math.min(1, Math.max(0, (level - 1) / 17));
    else if (p.byLevelBreakpoints) v += levelBreakpoints(p.byLevelBreakpoints, level);
  }
  return v;
}
/** bin ByCharLevelBreakpointsCalculationPart：1 级值，之后每升一级加「当前每级加值」；到断点 mLevel 起每级加值换成 mBonusPerLevelAtAndAfter，
 *  并在该级一次性加 mAdditionalBonusAtThisLevel（breakpoints 第 3 项，可缺省）。
 *  核对：点燃 70 / 6 级 175 / 18 级 475（= wiki Ignite 表）。注意 junglePet.petHeal 用的是另一种（叠加）写法，那是 M5.3b 旧基线，这里不动它。 */
export function levelBreakpoints(b: { level1: number; perLevel: number; breakpoints: number[][] }, level: number) {
  let v = b.level1, per = b.perLevel; const bps = [...b.breakpoints].sort((x, y) => x[0] - y[0]);
  for (let L = 2; L <= level; L++) { for (const bp of bps) if (bp[0] === L) { per = bp[1]; v += bp[2] ?? 0; } /* 断点没写 mBonusPerLevelAtAndAfter = 0（之后不再加） */ v += per; }
  return v;
}
const dv = (s: SummonerState, k: string, d: number) => s.rule.dataValues?.[k] ?? d;
const enemyChampsNear = (w: World, u: Unit, r: number) => w.units.filter(o => o.kind === 'champion' && o.alive && o.team !== u.team && w.isVisibleTo(o, u.team) && dhypot(o.x - u.x, o.z - u.z) < r);
const hpPct = (u: Unit) => (u.maxHp > 0 ? u.hp / u.maxHp : 1);
const homeOf = (w: World, u: Unit) => w.shrine[u.team] ?? w.nexus[u.team];

/** 闪现：朝落点瞬移 min(距离, effectAmount[0]=400)；落点在墙里时沿施法方向往回找最近的可走点（非 wad，步长 25）。被定身不能放（bin cantCastWhileRooted，check 里判） */
export function flashDest(w: World, u: Unit, x: number, z: number, range: number): [number, number] {
  let dx = x - u.x, dz = z - u.z; let d = dhypot(dx, dz);
  if (d < 1) { dx = dsin(u.face); dz = dcos(u.face); d = 1; }
  const L = Math.min(d, range), ux = dx / d, uz = dz / d; const step = SUMMONER_CFG.spells.SummonerFlash?.wallStep ?? 25;
  if (w.classic) return halfWallDest(w.nav, u.x, u.z, ux, uz, L); // 空气墙修复 #4（只峡谷）：Wiki 半墙规则——过了墙厚一半落墙后，否则墙前最后一个可走点（阈值 0.5 = 推断，wad 无读数）；大乱斗走下面的旧规则
  for (let k = L; k > 0; k -= step) { const tx = u.x + ux * k, tz = u.z + uz * k; if (w.nav.walkable(tx, tz)) return [tx, tz]; }
  return [u.x, u.z];
}
registerSummoner('flash', {
  validate(c) { return c.u.dash ? 'busy' : null; },
  cast(c, _t, x, z) {
    const u = c.u; const range = c.s.rule.effectAmount?.[0] ?? 400; const [tx, tz] = flashDest(c.w, u, x, z, range);
    u.x = u.px = tx; u.z = u.pz = tz; u.path = []; u.repathAt = 0; // 特效 / 音效在 B8 按 summoner 事件接（事件里有起点 u 和落点 x/z）
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; const range = c.s.rule.effectAmount?.[0] ?? 400;
    if (u.rooted || u.stunned || u.dash) return; // gap B3：被定身 / 眩晕时不每帧重试（B2 日志里 121 次 rooted 失败）；B5：被位移（u.dash，如布隆 E 之类英雄技能 / 击退）中 validate 返回 busy，也不重试
    const foes = enemyChampsNear(w, u, (A.threat ?? 650) + range + u.range);
    if (hpPct(u) < (A.lowHp ?? 0.2) && foes.some(o => dhypot(o.x - u.x, o.z - u.z) < (A.threat ?? 650))) { const h = homeOf(w, u); if (h) c.sys.cast(u, c.s.slot, null, h.x, h.z); return; } // 逃
    const t = foes.find(o => hpPct(o) < (A.killHp ?? 0.15) && !o.invuln && dhypot(o.x - u.x, o.z - u.z) > u.range + u.gameplayRadius + o.gameplayRadius && dhypot(o.x - u.x, o.z - u.z) < u.range + range); // 闪现补刀
    if (t && hpPct(u) > 0.3) { c.sys.cast(u, c.s.slot, t, t.x, t.z); u.target = t; }
  },
});
/** 治疗术：自己 + 一名友方英雄（指定的友军在 AllyRange 内就给他，否则给范围内生命百分比最低的友军；非 wad 选人规则），各回 TotalHeal（80→318 按等级），
 *  30 秒内再吃召唤师治疗只回 StackingHealDebuff=50%，移速 +MoveSpeed 30% 持续 MoveSpeedDuration 1 秒。都是 bin 读数。走 restoreEvt（吃治疗强度 / 重伤） */
registerSummoner('heal', {
  cast(c, t) {
    const w = c.w, u = c.u, s = c.s; const R = dv(s, 'AllyRange', 900); const amt = sumCalc(s.rule, 'TotalHeal', u.level);
    let ally: Unit | null = t && t !== u && t.kind === 'champion' && t.team === u.team && t.alive && dhypot(t.x - u.x, t.z - u.z) <= R ? t : null;
    if (!ally) { let best = 2; for (const o of w.units) if (o !== u && o.kind === 'champion' && o.alive && o.team === u.team && dhypot(o.x - u.x, o.z - u.z) <= R && hpPct(o) < best) { best = hpPct(o); ally = o; } }
    for (const r of ally ? [u, ally] : [u]) {
      const deb = (r.ai.sumHealDebuffUntil ?? 0) > w.time ? 1 - dv(s, 'StackingHealDebuff', 0.5) : 1;
      const h0 = r.hp; r.hp = Math.min(r.maxHp, r.hp + amt * deb); w.restoreEvt(r, h0, u, 'spell');
      r.ai.sumHealDebuffUntil = w.time + dv(s, 'DebuffDuration', 30);
      w.addBuff(r, { kind: 'ms', amount: dv(s, 'MoveSpeed', 0.3), until: w.time + dv(s, 'MoveSpeedDuration', 1), src: u, data: { summoner: 'SummonerHeal' } });
    }
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; const R = dv(c.s, 'AllyRange', 900);
    if (!enemyChampsNear(w, u, A.threat ?? 900).length) return;
    const low = (o: Unit) => o.alive && hpPct(o) < (A.lowHp ?? 0.25);
    if (low(u)) { c.sys.cast(u, c.s.slot, null); return; }
    const ally = w.units.find(o => o !== u && o.kind === 'champion' && o.team === u.team && low(o) && dhypot(o.x - u.x, o.z - u.z) <= R);
    if (ally) c.sys.cast(u, c.s.slot, ally);
  },
});
/** 屏障：自身护盾 ShieldStrength（100→460 按等级），持续 ShieldDuration 2.5 秒（bin）。走 addBuff（吃护盾强度） */
registerSummoner('barrier', {
  cast(c) { const w = c.w, u = c.u; w.addBuff(u, { kind: 'shield', amount: sumCalc(c.s.rule, 'ShieldStrength', u.level), until: w.time + dv(c.s, 'ShieldDuration', 2.5), src: u, data: { summoner: 'SummonerBarrier' } }); },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; if (hpPct(u) >= (A.lowHp ?? 0.25)) return;
    for (const [src, at] of u.damagers) if (src.kind === 'champion' && src.team !== u.team && w.time - at <= (A.recent ?? 1)) { c.sys.cast(u, c.s.slot, null); return; }
  },
});
/** 幽灵疾步：移速 +MoveSpeedMod（24%→48% 按等级）持续 Duration 10 秒（bin）；期间穿过单位（非 wad，wiki Ghosting → Unit.ghostUntil，world.separate 跳过） */
registerSummoner('ghost', {
  cast(c) { const w = c.w, u = c.u; const dur = dv(c.s, 'Duration', 10); w.addBuff(u, { kind: 'ms', amount: sumCalc(c.s.rule, 'MoveSpeedMod', u.level), until: w.time + dur, src: u, data: { summoner: 'SummonerHaste' } }); if (c.s.cfg.ghosting !== false) u.ghostUntil = w.time + dur; },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {};
    if (hpPct(u) < (A.lowHp ?? 0.25) && enemyChampsNear(w, u, A.threat ?? 650).length) { c.sys.cast(u, c.s.slot, null); return; }
    const t = u.target; if (t && t.kind === 'champion' && t.alive && t.team !== u.team && hpPct(t) < (A.chaseHp ?? 0.3)) { const d = dhypot(t.x - u.x, t.z - u.z); if (d > u.range + u.gameplayRadius + t.gameplayRadius + 50 && d < 1200) c.sys.cast(u, c.s.slot, null); }
  },
});
/** 净化：清除 cfg.removes 里的控制（不含击飞 / 压制，非 wad 清单），并获得韧性 TenacityValue 75% 持续 TenacityDuration 3 秒（bin） */
registerSummoner('cleanse', {
  cast(c) {
    const w = c.w, u = c.u; const rm = new Set<string>(c.s.cfg.removes ?? ['stun', 'root', 'slow', 'silence', 'blind', 'asSlow']);
    u.buffs = u.buffs.filter(b => !(rm.has(b.kind) && b.until > w.time) || b.data?.item); // 物品光环类减益（data.item）不清，避免和装备逻辑打架（推断）
    u.ai.sumTen = { until: w.time + dv(c.s, 'TenacityDuration', 3), v: dv(c.s, 'TenacityValue', 0.75) };
    c.sys.clearSummonerDebuffs(u); // gap B3：点燃持续伤害 / 虚弱一并清除，重伤保留（非 wad：wiki Cleanse / Ignite）
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; if (!enemyChampsNear(w, u, A.threat ?? 900).length) return;
    if (u.buffs.some(b => (b.kind === 'stun' || b.kind === 'root' || b.kind === 'silence') && b.until - w.time >= (A.minCc ?? 1))) c.sys.cast(u, c.s.slot, null);
  },
});

// ---------------- gap 召唤师技能 B3：点燃 / 虚弱 ----------------
const enemyChampOk = (c: SumCtx, t: Unit | null) => !!t && t.kind === 'champion' && t.alive && t.team !== c.u.team && t.targetable && c.w.isVisibleTo(t, c.u.team);
/** 点燃：指向敌方英雄，射程 castRange 600（bin）；5 秒（DotDuration）内共造成 TooltipTrueDamageCalculation（70 + 每级 20、6 级起每级 25 → 18 级 475，bin）真实伤害，
 *  每秒一跳 = 总伤 × InverseDuration 0.2（bin DamagePerSecond 公式）；第一跳在施放后 firstTick 秒（非 wad：wiki「0–0.264 秒」取 0.25）；
 *  期间重伤 GrievousAmount 40%（bin）。再次点燃同一目标 = 刷新覆盖（非 wad：wiki）。显形：目标 revealUntil（只做草丛 / 隐身显形，非 wad 简化） */
registerSummoner('ignite', {
  validate(c, t) { if (!enemyChampOk(c, t)) return 'target'; if (sumDist(c.s, c.u, t!) > c.s.rule.castRange) return 'range'; return null; },
  cast(c, t) {
    const w = c.w, u = c.u, s = c.s; if (!t) return; const dur = dv(s, 'DotDuration', 5); const total = sumCalc(s.rule, 'TooltipTrueDamageCalculation', u.level);
    const n = Math.max(1, Math.round(1 / dv(s, 'InverseDuration', 0.2))); // 每跳 = 总伤 × InverseDuration → 5 跳
    c.sys.dots = c.sys.dots.filter(d => d.t !== t);
    c.sys.dots.push({ src: u, t, per: total / n, next: w.time + (s.cfg.firstTick ?? 0.25), left: n, until: w.time + dur });
    w.items?.applyGrievous(t, dv(s, 'GrievousAmount', 0.4), w.time + dur);
    t.revealUntil = Math.max(t.revealUntil, w.time + dur);
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; const total = sumCalc(c.s.rule, 'TooltipTrueDamageCalculation', u.level);
    for (let _i3 = 0, _a3 = w.units; _i3 < _a3.length; _i3++) { const t = _a3[_i3];
      if (!enemyChampOk(c, t) || sumDist(c.s, u, t) > c.s.rule.castRange || c.sys.dots.some(d => d.t === t)) continue;
      if (t.hp <= total * (A.killFrac ?? 1) || hpPct(t) < (A.lowHp ?? 0.25)) { c.sys.cast(u, c.s.slot, t); return; }
    }
  },
});
/** 虚弱：指向敌方英雄，射程 650（bin）；Slow 40% 减速 + DamageReduction 35% 减少其造成的伤害，持续 DebuffDuration 3 秒（bin）。
 *  大乱斗冷却 290（bin CooldownTimeModeOverride）。减速走 addBuff（吃韧性 / 减速抗性，同项目其他减速）；减伤 = Summoners.outDamage（World.damage 扣减后、护盾前） */
registerSummoner('exhaust', {
  validate(c, t) { if (!enemyChampOk(c, t)) return 'target'; if (sumDist(c.s, c.u, t!) > c.s.rule.castRange) return 'range'; return null; },
  cast(c, t) {
    const w = c.w, s = c.s; if (!t) return; const dur = dv(s, 'DebuffDuration', 3);
    w.addBuff(t, { kind: 'slow', amount: dv(s, 'Slow', 40) / 100, until: w.time + dur, src: c.u, data: { summoner: 'SummonerExhaust' } });
    t.ai.sumExhaust = { until: w.time + dur, v: dv(s, 'DamageReduction', 35) / 100 };
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {};
    for (let _i4 = 0, _a4 = w.units; _i4 < _a4.length; _i4++) { const t = _a4[_i4];
      if (!enemyChampOk(c, t) || sumDist(c.s, u, t) > c.s.rule.castRange) continue;
      const v = t.target; // 正在打我方英雄、且那名友军（含自己）血量低于阈值
      if (v && v.kind === 'champion' && v.team === u.team && v.alive && hpPct(v) < (A.allyHp ?? 0.5) && w.time - t.champAggroAt < 1.5) { c.sys.cast(u, c.s.slot, t); return; }
    }
  },
});

// ---------------- gap 召唤师技能 B3b：传送（只在峡谷：bin mGameModes 没有 ARAM，装配时已过滤） ----------------
export interface TpState { s: SummonerState; t: Unit; phase: 'channel' | 'travel'; until: number; fx: number; fz: number; tx: number; tz: number; travel: number; upgraded: boolean }
const tpUpgraded = (s: SummonerState) => s.tier >= 1;
/** 升级前 / 后的 bin 规则（升级后 = rules.sub[S12_SummonerTeleportUpgrade]） */
const tpRule = (c: SumCtx) => (tpUpgraded(c.s) ? c.sys.rules.sub?.[c.s.cfg.upgradeSub ?? ''] : undefined) ?? c.s.rule;
const tpDv = (c: SumCtx, k: string, d: number) => tpRule(c).dataValues?.[k] ?? d;
export function tpTargetOk(c: SumCtx, t: Unit | null) {
  if (!t || t === c.u || t.team !== c.u.team || !t.alive) return false;
  const kinds: string[] = c.s.cfg.targets ?? ['turret', 'minion', 'ward'];
  if (t.kind === 'turret') return kinds.includes('turret') && t.sub !== 'shrine';
  return (t.kind === 'minion' && kinds.includes('minion')) || (t.kind === 'ward' && kinds.includes('ward'));
}
/** 落点：施放时目标的位置，往己方基地一侧让开双方半径（非 wad：wiki V6.13「appear on the side closest to your nexus」），取最近可走点 */
function tpLanding(w: World, u: Unit, t: Unit): [number, number] {
  const home = w.nexus[u.team] ?? w.shrine[u.team]; let dx = (home?.x ?? t.x) - t.x, dz = (home?.z ?? t.z) - t.z; const d = dhypot(dx, dz) || 1; dx /= d; dz /= d;
  const off = u.radius + t.radius + 10; let x = t.x + dx * off, z = t.z + dz * off;
  if (!w.nav.walkable(x, z)) { const i = w.nav.nearestWalkable(x, z); if (i >= 0) [x, z] = w.nav.center(i) as [number, number]; }
  return [x, z];
}
function tpEnd(sys: Summoners, u: Unit, st: TpState, ev: 'arrive' | 'interrupt', reason?: string) {
  const w = sys.w; sys.tps.delete(u); u.sumUntargetable = false; u.castLock = 0; u.ghostUntil = Math.min(u.ghostUntil, w.time);
  st.s.maxCd = sys.maxCdOf(u, st.s.rule, st.s); st.s.cd = st.s.maxCd; // 「飞行结束后才进冷却」（wiki）；打断也进完整冷却（推断，config interruptCd）
  w.events.push({ t: 'summonerFx', spell: st.s.id, ev, u, target: st.t, x: u.x, z: u.z, reason });
}
export function stepTeleports(sys: Summoners) {
  const w = sys.w, T = w.time;
  for (const [u, st] of [...sys.tps]) {
    const c: SumCtx = { w, u, s: st.s, sys };
    if (!u.alive) { tpEnd(sys, u, st, 'interrupt', 'death'); continue; }
    if (st.phase === 'channel') {
      const by: string[] = st.s.cfg.interruptBy ?? ['stun', 'knockup', 'root', 'silence']; const b = u.buffs.find(x => by.includes(x.kind) && x.until > T);
      if (b) { tpEnd(sys, u, st, 'interrupt', b.kind); continue; }
      u.path = []; u.dest = null; u.target = null; u.windup = null; u.castLock = Math.max(u.castLock, st.until - T + 0.05);
      if (T + 1e-9 >= st.until) { // 开始飞行：飞行时间 = 距离 / TravelSpeed，夹在 [minTravel, MaxTravelTime]
        const d = dhypot(st.tx - u.x, st.tz - u.z); st.travel = Math.min(tpDv(c, 'MaxTravelTime', 8), Math.max(st.s.cfg.minTravel ?? 0.5, d / tpDv(c, 'TravelSpeed', 1000)));
        st.phase = 'travel'; st.fx = u.x; st.fz = u.z; st.until = T + st.travel; u.sumUntargetable = true; u.ghostUntil = Math.max(u.ghostUntil, st.until);
        w.events.push({ t: 'summonerFx', spell: st.s.id, ev: 'travel', u, target: st.t, x: st.tx, z: st.tz });
      }
      continue;
    }
    const k = Math.min(1, Math.max(0, 1 - (st.until - T) / st.travel));
    u.x = st.fx + (st.tx - st.fx) * k; u.z = st.fz + (st.tz - st.fz) * k; u.path = []; u.dest = null; u.target = null; u.castLock = Math.max(u.castLock, st.until - T + 0.05);
    if (T + 1e-9 >= st.until) {
      u.x = u.px = st.tx; u.z = u.pz = st.tz; u.repathAt = 0;
      if (st.upgraded) w.addBuff(u, { kind: 'ms', amount: tpDv(c, 'MSAmount', 0.5), until: T + tpDv(c, 'MSDuration', 4), src: u, data: { summoner: 'SummonerTeleport' } });
      tpEnd(sys, u, st, 'arrive');
    }
  }
}
registerSummoner('teleport', {
  tier: c => c.s.tier,
  baseCd(c) { return tpUpgraded(c.s) ? levelOrCd(c) : c.sys.baseCd(c.s.rule); },
  /** UpgradeMinute（bin 10 分钟）到点：换成升级版；冷却 = max(upgradeCd 2 秒, min(当前, 升级版上限))（非 wad：wiki） */
  tick(c) {
    if (tpUpgraded(c.s) || c.w.time < (c.s.rule.dataValues?.UpgradeMinute ?? 10) * 60) return;
    c.s.tier = 1; const max = c.sys.maxCdOf(c.u, c.s.rule, c.s); c.s.maxCd = max; c.s.cd = Math.max(c.s.cfg.upgradeCd ?? 2, Math.min(c.s.cd, max));
    const st = c.sys.tps.get(c.u); void st; // 正在传送中的这一次仍按施放时的版本走完（推断）
    c.w.events.push({ t: 'summonerFx', spell: c.s.id, ev: 'upgrade', u: c.u, x: c.u.x, z: c.u.z });
  },
  validate(c, t) { if (!tpTargetOk(c, t)) return 'target'; if (c.u.dash) return 'busy'; return null; },
  cast(c, t) {
    if (!t) return; const w = c.w, u = c.u; const [tx, tz] = tpLanding(w, u, t);
    c.sys.tps.set(u, { s: c.s, t, phase: 'channel', until: w.time + tpDv(c, 'ChannelDuration', 3), fx: u.x, fz: u.z, tx, tz, travel: 0, upgraded: tpUpgraded(c.s) });
    c.s.cd = 1e9; // 引导 + 飞行期间不计冷却（bin mDoesNotConsumeCooldown；wiki「goes on cooldown after the dash ends」），结束时 tpEnd 再设
    u.path = []; u.dest = null; u.target = null; u.windup = null; u.castLock = Math.max(u.castLock, tpDv(c, 'ChannelDuration', 3) + 0.05);
    w.events.push({ t: 'summonerFx', spell: c.s.id, ev: 'channel', u, target: t, x: tx, z: tz });
  },
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; const home = w.shrine[u.team] ?? w.nexus[u.team]; if (!home) return;
    if (w.time < (A.minTime ?? 90) || hpPct(u) < (A.minHp ?? 0.9) || dhypot(u.x - home.x, u.z - home.z) > (A.nearHome ?? 1500) || c.sys.tps.has(u) || u.dash || w.recall?.state(u)) return;
    const L = u.ai.lane as string | undefined; let best: Unit | null = null, bd = 0;
    for (let _i5 = 0, _a5 = w.units; _i5 < _a5.length; _i5++) { const t = _a5[_i5]; if (!tpTargetOk(c, t) || t.kind !== 'turret' || (L && t.laneName !== L)) continue; const d = dhypot(t.x - home.x, t.z - home.z); if (d > bd) { bd = d; best = t; } }
    if (best && bd > (A.minGain ?? 4000)) c.sys.cast(u, c.s.slot, best);
  },
});
/** 升级版冷却：S12_SummonerTeleportUpgrade 的 UpgradedCooldown（ByCharLevelBreakpoints，330 起每级 −10、10 级起 240；BuffCounter 分路任务加成项不算） */
function levelOrCd(c: SumCtx) { const r = c.sys.rules.sub?.[c.s.cfg.upgradeSub ?? '']; const v = r ? sumCalc(r, 'UpgradedCooldown', c.u.level) : 0; return v > 0 ? v : c.sys.baseCd(c.s.rule); }

// ---------------- gap 召唤师技能 B4：雪球 / 标记（只在大乱斗：bin mGameModes 有 ARAM，没有 CLASSIC） ----------------
export interface MarkState { s: SummonerState; t: Unit; phase: 'mark' | 'dash'; until: number }
const sbRule = (c: SumCtx) => c.sys.rules.sub?.SnowballFollowupCast ?? c.s.rule;
/** 伤害（投掷命中、冲刺到达各一次）：BaseDamage 10 + PerLevelDamage 5 × 等级（bin；wiki 15–100） */
const sbDamage = (s: SummonerState, u: Unit) => (s.rule.dataValues.BaseDamage ?? 10) + (s.rule.dataValues.PerLevelDamage ?? 5) * u.level;
/** 能被雪球命中：敌方、活着、可选中的非建筑单位，守卫不算（推断：wiki「first enemy unit hit」） */
const sbHitOk = (u: Unit, t: Unit) => t.alive && t.team !== u.team && t.kind !== 'ward' && !t.isStructure && t.targetable;
function markEnd(sys: Summoners, u: Unit, m: MarkState, ev: 'expire' | 'arrive' | 'lost') {
  sys.marks.delete(u); const s = m.s; s.tier = 0; s.maxCd = sys.maxCdOf(u, s.rule, s);
  s.cd = m.phase === 'dash' ? s.maxCd * (1 - (s.rule.dataValues.CDRefundPerc ?? 0.25)) : s.maxCd; // 冷却从标记结束 / 冲刺结束算起；冲刺了返还 25%（bin CDRefundPerc；wiki）
  if (m.phase === 'dash') { u.sumUntargetable = false; u.castLock = 0; u.ghostUntil = Math.min(u.ghostUntil, sys.w.time); }
  sys.w.events.push({ t: 'summonerFx', spell: s.id, ev, u, target: m.t, x: u.x, z: u.z });
}
export function stepMarks(sys: Summoners, dt: number) {
  const w = sys.w, T = w.time;
  for (const [u, m] of [...sys.marks]) {
    if (!u.alive) { markEnd(sys, u, m, 'lost'); continue; }
    if (m.phase === 'mark') {
      if (!m.t.alive || T + 1e-9 >= m.until) { markEnd(sys, u, m, m.t.alive ? 'expire' : 'lost'); continue; }
      m.t.revealUntil = Math.max(m.t.revealUntil ?? 0, T + 0.1); continue; // 标记期间真实视野（wiki；不能被净化移除：clearSummonerDebuffs 不碰）
    }
    const t = m.t; if (!t.alive) { markEnd(sys, u, m, 'lost'); continue; } // 目标冲刺中死亡：停在原地，照样返还（推断）
    const step = (sbRule({ w, u, s: m.s, sys }).dataValues?.DashSpeed ?? 2500) * dt; let dx = t.x - u.x, dz = t.z - u.z; const d = dhypot(dx, dz) || 1; dx /= d; dz /= d;
    const reach = u.gameplayRadius + t.gameplayRadius;
    u.path = []; u.dest = null; u.windup = null; u.castLock = Math.max(u.castLock, dt * 2); u.ghostUntil = Math.max(u.ghostUntil, T + dt * 2);
    if (d - reach <= step) {
      u.x = u.px = t.x - dx * reach; u.z = u.pz = t.z - dz * reach;
      if (!w.nav.walkable(u.x, u.z)) { const i = w.nav.nearestWalkable(u.x, u.z); if (i >= 0) { const [cx, cz] = w.nav.center(i) as [number, number]; u.x = u.px = cx; u.z = u.pz = cz; } }
      u.repathAt = 0; markEnd(sys, u, m, 'arrive');
      w.damage(u, t, sbDamage(m.s, u), 'true', false, { proc: true, slot: 'SummonerSnowball' });
      if (t.alive && t.targetable) u.target = t; // 到达后普攻目标（wiki）
      continue;
    }
    u.x += dx * step; u.z += dz * step; // 追踪目标，无最远距离（wiki）
  }
}
registerSummoner('snowball', {
  tier: c => (c.sys.marks.has(c.u) ? 1 : 0),
  validate(c, _t) { return c.sys.marks.has(c.u) ? 'busy' : null; },
  cast(c, _t, x, z) {
    const w = c.w, u = c.u, s = c.s, r = s.rule; let dx = x - u.x, dz = z - u.z; let d = dhypot(dx, dz);
    if (d < 1e-6) { dx = dsin(u.face); dz = dcos(u.face); d = 1; /* 没给方向：朝面向（face 与 items.ts 一致：x = sin、z = cos） */ } dx /= d; dz /= d;
    let hit = false;
    w.spawnProjectile({ owner: u, speed: r.missileSpeed ?? 1200, dx, dz, maxDist: r.castRange || 1600, width: r.lineWidth ?? 50, stopAt: 'any', noWall: true, filter: t => sbHitOk(u, t),
      onHit: t => {
        hit = true; w.damage(u, t, sbDamage(s, u), 'true', false, { proc: true, slot: 'SummonerSnowball' });
        w.events.push({ t: 'summonerFx', spell: s.id, ev: 'hit', u, target: t, x: t.x, z: t.z });
        if (!t.alive || !u.alive) return;
        const until = w.time + (r.dataValues.MarkDuration ?? 3); c.sys.marks.set(u, { s, t, phase: 'mark', until }); s.cd = 1e9; // 标记窗口内不计冷却（wiki：窗口结束或冲刺结束后才进冷却）
        t.revealUntil = Math.max(t.revealUntil ?? 0, until);
      },
      onEnd: (ex, ez) => { if (!hit) w.events.push({ t: 'summonerFx', spell: s.id, ev: 'miss', u, x: ex, z: ez }); } });
  },
  recast(c, _t) {
    const m = c.sys.marks.get(c.u); if (!m) return undefined; const u = c.u, T = c.w.time, fr = sbRule(c);
    if (m.phase === 'dash') return 'busy';
    if (!u.alive) return 'dead';
    if (fr.cantCastWhileRooted && u.buffs.some(b => (b.kind === 'root' || b.kind === 'stun' || b.kind === 'knockup') && b.until > T)) return 'rooted'; // bin SnowballFollowupCast cantCastWhileRooted
    if (!fr.canCastWhileDisabled && u.buffs.some(b => (b.kind === 'stun' || b.kind === 'knockup') && b.until > T)) return 'disabled';
    if (!m.t.alive) return 'target';
    m.phase = 'dash'; u.sumUntargetable = true; u.path = []; u.dest = null; u.target = null; u.windup = null;
    c.w.events.push({ t: 'summonerFx', spell: c.s.id, ev: 'dash', u, target: m.t, x: m.t.x, z: m.t.z });
    return null;
  },
  /** 电脑：可见敌方英雄在 85% 射程内、中间没有别的可命中单位挡着、自己生命 ≥ 30% 时朝它当前位置扔（推断） */
  ai(c) {
    const w = c.w, u = c.u, A = c.s.cfg.ai ?? {}; if (c.sys.marks.has(u) || hpPct(u) < (A.minHp ?? 0.3)) return; const R = (c.s.rule.castRange || 1600) * (A.rangeFrac ?? 0.85);
    let best: Unit | null = null, bd = 1e9;
    for (let _i6 = 0, _a6 = w.units; _i6 < _a6.length; _i6++) { const t = _a6[_i6]; if (t.kind !== 'champion' || !sbHitOk(u, t) || !w.isVisibleTo(t, u.team)) continue; const d = dhypot(t.x - u.x, t.z - u.z); if (d <= R && d < bd) { bd = d; best = t; } }
    if (!best) return; const ex = (best.x - u.x) / (bd || 1), ez = (best.z - u.z) / (bd || 1); const W = (c.s.rule.lineWidth ?? 50) / 2;
    for (let _i7 = 0, _a7 = w.units; _i7 < _a7.length; _i7++) { const o = _a7[_i7]; if (o === best || !sbHitOk(u, o)) continue; const k = (o.x - u.x) * ex + (o.z - u.z) * ez; if (k <= 0 || k >= bd) continue; if (Math.abs((o.x - u.x) * ez - (o.z - u.z) * ex) <= W + o.gameplayRadius) return; }
    c.sys.cast(u, c.s.slot, null, best.x, best.z);
  },
  /** 电脑二段（标记窗口内每步看一次）：目标是英雄、自己生命 ≥ 35%、目标生命比例不高于自己或低于 50%、目标不在敌方防御塔 900 内（推断） */
  tick(c) {
    const m = c.sys.marks.get(c.u); if (!m || m.phase !== 'mark' || c.u.controlled || !c.sys.aiAllowed(c.s)) return; const t = m.t, A = c.s.cfg.ai ?? {};
    if (c.u.rooted || c.u.stunned) return; /* gap B5：定身 / 眩晕时二段冲刺放不出（bin cantCastWhileRooted），不每步重试；窗口内解除了再冲 */
    if (t.kind !== 'champion' || hpPct(c.u) < (A.dashMinHp ?? 0.35) || (hpPct(t) > hpPct(c.u) && hpPct(t) >= (A.dashFoeHp ?? 0.5))) return;
    if (c.w.units.some(o => o.alive && o.kind === 'turret' && o.team === t.team && dhypot(o.x - t.x, o.z - t.z) < (A.turretR ?? 900))) return;
    c.sys.cast(c.u, c.s.slot, t);
  },
});
