/**
 * gameplay1 B2（手游版，参考英雄联盟手游 7.3g）：符文 = 1 基石 + 主系 3 格 + 副系 1 格，没有属性碎片。两张图都生效。
 * 数值出处（原文 gaps/gameplay1/runes_wr/src/）：
 *  - 「官」= 手游官网补丁说明 7.3 / 7.3b / 7.3g（wildrift.leagueoflegends.com/en-us/news/game-updates/wild-rift-patch-notes-7-3x/）；
 *  - 其余 = LoL Wiki `Template:WR_Rune_data_<名字>`（社区，非官方 → 推测，未核实）。
 * 等级成长按手游 1–15 级线性（Wiki「X to Y for 15」），16–18 级按 15 级封顶（推测，未核实）。
 * 默认页 config/runes_wr.json（wildriftalpha 第三方，推测）；玩家自选页由开局配置 configure() 传入（WR4）。
 * 规矩：sim 里不用 Math.random / 三角函数 / pow / **。
 */
import type { World, Unit } from './world';
import { dhypot } from './dmath';
import { presetForChamp } from './runePresets';
import { pageRunes, validRunePage, type RunePage } from './runeCatalog';
export type { RunePage } from './runeCatalog';

/** 手游等级插值：a + (b-a)/14×(L-1)，L 封顶 15 */
export const lw = (u: Unit, a: number, b: number, top = 15) => a + (b - a) / (top - 1) * (Math.min(top, Math.max(1, u.level)) - 1);
const isRanged = (u: Unit) => !!u.def?.ranged;
const SLOT_IDX: Record<string, number> = { Q: 0, W: 1, E: 2, R: 3 };

/** 基石数值 */
export const WR_KEY = {
  elec: { stacks: 3, window: 3, min: 60, max: 210, ad: 0.10, ap: 0.05, cdMax: 20, cdMin: 13 },            // 伤害 官 7.3b；冷却 W
  dh: { below: 0.5, base: 35, perSoul: 11, ad: 0.10, ap: 0.05, cd: 20, takedownCd: 1 },                   // W
  lt: { dur: 6, max: 6, asMelee: 0.08, asRanged: 0.064, boltMelee: [9, 30], boltRanged: [6, 24], perAsMelee: 1, perAsRanged: 0.67, decay: 0.5 }, // 官 7.3（掉层 0.5 秒 W）
  ff: { charges: 100, perAttack: 6, perDist: 25, healMin: 15, healMax: 110, ad: 0.15, ap: 0.10, ms: 0.20, msDur: 1, minionMelee: 0.35, minionRanged: 0.15, mana: 0.08 }, // W；攒层速度沿用端游（推测）
  conq: { max: 6, dur: 6, decay: 0.5, adMin: 3, adMax: 5, apMin: 5, apMax: 8.333, vampMelee: 0.09, vampRanged: 0.05 }, // 每层 AD/AP 官 7.3；其余 W
  grasp: { max: 3, perSec: 1, ready: 7, dmg: 0.03, dmgRanged: 0.012, heal: 0.013, healRanged: 0.0052, hp: 8, hpRanged: 3 }, // 伤害 / 生命 官 7.3b；其余 W
  aery: { dmgMin: 15, dmgMax: 70, shMin: 20, shMax: 100, ad: 0.10, ap: 0.05, shDur: 2, out: 0.45, outAlly: 0.35, linger: 2, retSpeed: [200, 300, 600] as number[] }, // 护盾 官 7.3b；伤害 W；飞行时间沿用端游（推测）
  comet: { delay: 0.8, radius: 140, min: 15, max: 100, perStack: 2, ad: 0.10, ap: 0.05, cdMax: 16, cdMin: 8 },  // W；半径沿用端游（推测）
  emp: { stacks: 3, dur: 4, min: 40, max: 165, amp: 0.08, after: 5 },                                    // 强化 W
  guard: { range: 350, mark: 3, window: 2.5, thMin: 70, thMax: 240, shMin: 40, shMax: 165, ap: 0.15, bonusHp: 0.06, dur: 2, cdMax: 55, cdMin: 25 }, // 守护者（手游版）W
  fs: { open: 0.25, gold: 10, dur: 3, true: 0.07, back: 0.60, backRanged: 0.45, struckCd: 10, cdMax: 20, cdMin: 13 }, // 先攻（手游版）W
  ice: { zone: 3, slow: 0.15, slowPer100: 0.015, linger: 1.5, res: 35, resBonus: 0.75, dur: 2.5, min: 15, max: 100, bonusHp: 0.05, cd: 20, zoneR: 300, boomR: 300 }, // 冰霜霸主 W；减速区简化成目标周围 300 码圆、爆炸半径 300（推测，未核实）
  pr: { stacks: 3, window: 4, msMin: 0.40, msMax: 0.60, rMsMin: 0.20, rMsMax: 0.35, ah: 10, dur: 3, cdCut: 0.20, cdMax: 21, cdMin: 7 }, // W
};
/** 系符文数值（WR1：两版共有的 16 个） */
export const WR_MINOR = {
  triumph: { missing: 0.10, mana: 0.10, msFlat: 35, msDur: 2 },
  legend: { champ: 15, epic: 15, large: 5, minion: 3, per: 15, alacrityBase: 0.03, alacrityPer: 0.01, alacrityMax: 17, hastePer: 1.5, hasteMax: 10, bloodBase: 0.01, bloodPer: 0.01, bloodSteps: [30, 45, 45, 30, 45, 45] as number[] },
  cut: { above: 0.6, amp: 0.065 }, coup: { below: 0.4, amp: 0.08 }, last: { from: 0.3, full: 0.6, min: 0.05, max: 0.11 },
  wind: { tick: 5, tickHp: 5, flat: 12, flatRanged: 6, missing: 0.04, missingRanged: 0.02, dur: 5 },
  bone: { dur: 1.5, hits: 3, min: 30, max: 60, cd: 40 },
  over: { range: 1400, perMinion: 2, hp: 3, big: 30, bigPct: 0.03 },
  revit: { hsp: 0.05 },
  mfb: { per: 30, max: 300 },
  trans: { ah1: 5, ah5: 5, l9: 9, cdCut: 0.08, cd: 8 },
  focus: { above: 0.70, adMin: 2, adMax: 18, apMin: 3.3, apMax: 30 },                                  // 官 7.3g
  scorch: { min: 21, max: 49, delay: 1, cd: 8 },
  storm: { start: 360, every: 180 },
  brutal: { flat: 5, bad: 0.08 },
  zeal: { per: 0.014, max: 3, every: 1 },
  cheap: { min: 10, max: 45, cd: 5 },                                                                    // 冷却 官 7.3b
  sudden: { min: 10, max: 65, top: 10, l5: 5, l9: 5, ms: 0.10, msDur: 1.5, win: 4, cd: 15 },
  ea: { min: 35, max: 50, ranged: 0.8, cd: 8 },
  chain: { mark: 7, hits: 2, min: 12, max: 38, ad: 0.03, ap: 0.015, cd: 15 },
  tyrant: { below: 0.5, min: 30, max: 50, ad: 0.075, ap: 0.035, cd: 10 },
  hubris: { win: 3, dur: 30, ad: 5, adPer: 1, ap: 10, apPer: 2 },
  eye: { af: 4, max: 8 },
  hunter: { flat: 10, per: 2, max: 5 },
  demolish: { stacks: 3, melee: 85, meleePct: 0.28, ranged: 50, rangedPct: 0.20, lock: 3.5, cd: 30 },  // 官 7.3
  font: { self: 0.01, selfAp: 0.05, ally: 0.03, allyAp: 0.15, melee: 1.3, cd: 20, range: 1000 },        // 找友军范围 1000（推测）
  courage: { min: 25, max: 45, hp: 0.01, dur: 3, cd: 10 },
  unshake: { range: 800, min: 0.04, per: 0.03, max: 3, slowRes: 0.20 },                                // 「附近」按 800 码（推测）
  orb: { below: 0.35, min: 60, max: 180, dur: 4, cd: 60 },
  pers: { ten: 0.10, min: 15, max: 25, dur: 1.5 },
  axiom: { amp: 0.10, aoe: 0.05, cdCut: 0.07 },
  celer: { amp: 0.07, ms: 0.02 },
  nimbus: { min: 0.10, max: 0.40, cdRef: 300, dur: 3 },                                                 // 按冷却 0–300 秒线性（推测）
  vampMinion: 0.33, combat: 3,                                                                           // 全能吸血对非英雄 33%、战斗状态 3 秒：沿用装备系统 / 端游（推测）
};

interface RuneState {
  cd?: number; souls?: number; hits?: Map<Unit, { at: number; key: string }[]>; aeryAt?: number; prUntil?: number; combatUntil?: number;
  lt?: { n: number; until: number; nextDecay: number }; ff?: { c: number; lx: number; lz: number };
  conq?: { n: number; until: number; nextDecay: number; last: Map<string, number> };
  grasp?: { n: number; nextAt: number; readyUntil: number; hp: number }; comet?: number;
  pts?: number; mfb?: number; scCd?: number; transCd?: number; windTick?: number; swUntil?: number; swRate?: number;
  emp?: { t: Unit | null; n: number; until: number }; empAmp?: boolean; combatStart?: number;
  gdCd?: number; gdMark?: Map<Unit, number>; gdLog?: Map<Unit, { at: number; d: number }[]>;
  fsCd?: number; fsUntil?: number; fsBonus?: number; iceUntil?: number; iceZone?: { x: number; z: number; until: number; slow: number };
  cheapCd?: number; siUntil?: number; siCd?: number; wasDash?: boolean; sc?: Record<string, number>; eaCd?: number; tyCd?: number; chainCd?: number;
  chain?: { t: Unit; until: number; n: number; key: string; at: number }; hub?: number; hubUntil?: number; hubHit?: Map<Unit, number>; eye?: number; hunt?: number;
  demo?: { t: Unit; n: number }; demoCd?: number; foCd?: number; coCd?: number; orbCd?: number; persUntil?: number; axR?: { at: number; t: Unit; aoe: boolean };
  bone?: { src: Unit; n: number; until: number }; boneCd?: number; ogMinions?: number; og?: number; sig?: string; focusHi?: boolean;
  skS?: string; skR?: string[]; skA?: number; skB?: number; skC?: number; skD?: number; skE?: number; skF?: number; // round3 sim_alloc：sig() 输入缓存
}

const CC_KINDS = new Set(['stun', 'root', 'knockup', 'slow', 'silence', 'blind', 'asSlow']);

export interface RuneSetup { pages: Record<number, RunePage> }

export class Runes {
  constructor(public w: World) {}
  st = new Map<Unit, RuneState>();
  /** 开局配置的座位页（蓝 0–4 / 红 5–9）；没配的座位用默认页 */
  seatPages: Record<number, RunePage> = {};
  private busy = false;
  private S(u: Unit) { let x = this.st.get(u); if (!x) { x = {}; this.st.set(u, x); } return x; }
  /** 开局配置（WR4）：只收合法页 */
  configure(setup: RuneSetup | null) { this.seatPages = {}; for (const [k, p] of Object.entries(setup?.pages ?? {})) if (validRunePage(p)) this.seatPages[+k] = p; }
  page(u: Unit): RunePage | null {
    if (u.kind !== 'champion' || !u.def) return null; const seat = (u.team === 100 ? 0 : 5) + u.slot;
    return this.seatPages[seat] ?? presetForChamp(u.def.id, (u.def as any).dd?.tags) ?? null;
  }
  has(u: Unit, id: string) { const p = this.page(u); return !!p && pageRunes(p).includes(id); }
  private key(u: Unit) { return this.page(u)?.keystone ?? ''; }
  /** 适应：额外 AD 与 AP 谁多取谁；相等按英雄 info.attack ≥ info.magic 取 AD（推测，未核实） */
  adaptiveIsAd(u: Unit) { const bad = u.ad - u.baseAd; if (bad > u.ap) return true; if (u.ap > bad) return false; const i = (u.def?.dd as { info?: { attack?: number; magic?: number } } | undefined)?.info; return !i || (i.attack ?? 0) >= (i.magic ?? 0); }
  private adaptiveType(u: Unit): 'physical' | 'magic' { return this.adaptiveIsAd(u) ? 'physical' : 'magic'; }
  /** 分别给出的 AD / AP 数（征服者、绝对专注、风暴聚集等） */
  private addAdAp(u: Unit, ad: number, ap: number, isAd: boolean) { if (isAd) u.ad += ad; else u.ap += ap; }
  /** 手游适应之力 N → 0.5N AD 或 N AP（Wiki Template:Adaptive wr=true，推测） */
  protected addAF(u: Unit, n: number, isAd: boolean) { this.addAdAp(u, n * 0.5, n, isAd); }
  private ratio(u: Unit, adR: number, apR: number) { return Math.max(0, u.ad - u.baseAd) * adR + u.ap * apR; }
  /** 等级成长后的白值（与 World.champStats 同公式），用来算「额外」生命 / 护甲 / 魔抗 */
  private baseStat(u: Unit, k: 'hp' | 'armor' | 'spellblock') { const s = u.def!.dd.stats as any; const L = u.level; const f = (L - 1) * (0.7025 + 0.0175 * (L - 1)); return (s[k] ?? 0) + (s[k + 'perlevel'] ?? 0) * f; }
  bonusHp(u: Unit) { return Math.max(0, u.maxHp - this.baseStat(u, 'hp')); }
  private guards: Unit[] = [];
  private demoLock = new Map<Unit, number>();
  protected heal(u: Unit, n: number) { if (n <= 0 || !u.alive) return; const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + n); this.w.restoreEvt(u, h0, u, 'spell'); }
  protected deal(u: Unit, t: Unit, n: number, type: 'physical' | 'magic' | 'true') { if (!t.alive || n <= 0) return; const b = this.busy; this.busy = true; try { this.w.damage(u, t, n, type, false, { proc: true }); } finally { this.busy = b; } }
  protected evt(u: Unit, id: string, target?: Unit) { this.w.events.push({ t: 'rune', u, id, target } as any); }
  inCombat(u: Unit) { return this.w.time < (this.st.get(u)?.combatUntil ?? -1); }

  // ---------------- 属性 ----------------
  /** World.champStats 里、jungle.statMods 之前调用 */
  statMods(u: Unit) { u.runeMsAmp = 0; u.runeFlatMs = 0; const p = this.page(u); if (!p) return; const isAd = this.adaptiveIsAd(u); this.keystoneStats(u, p, isAd); this.minorStats(u, p, isAd); }
  protected keystoneStats(u: Unit, p: RunePage, isAd: boolean) {
    const x = this.st.get(u); if (!x) return; const W = this.w.time; const K = WR_KEY;
    if (p.keystone === 'LethalTempo' && x.lt && x.lt.n > 0) u.as += u.asRatio * (isRanged(u) ? K.lt.asRanged : K.lt.asMelee) * x.lt.n;
    if (p.keystone === 'Conqueror' && x.conq && x.conq.n > 0) this.addAdAp(u, lw(u, K.conq.adMin, K.conq.adMax) * x.conq.n, lw(u, K.conq.apMin, K.conq.apMax) * x.conq.n, isAd);
    if (p.keystone === 'Grasp' && x.grasp && x.grasp.hp > 0) u.maxHp += x.grasp.hp;
    if (p.keystone === 'PhaseRush' && W < (x.prUntil ?? 0)) u.basicHaste += K.pr.ah;
    if (p.keystone === 'IceOverlord' && W < (x.iceUntil ?? 0)) { const I = K.ice; const ba = Math.max(0, u.armor - this.baseStat(u, 'armor')) + (u.bonusArmor || 0), bm = Math.max(0, u.mr - this.baseStat(u, 'spellblock')) + (u.bonusMr || 0);
      u.armor += I.res + I.resBonus * ba; u.mr += I.res + I.resBonus * bm; }
  }
  private legendN(x: RuneState, per: number, max: number) { return Math.min(max, Math.floor((x.pts ?? 0) / per)); }
  private bloodN(x: RuneState) { let n = 0, need = 0; for (const s of WR_MINOR.legend.bloodSteps) { need += s; if ((x.pts ?? 0) >= need) n++; else break; } return n; }
  /** 随时间 / 血量变化的状态签名：变了才重算属性 */
  private sig(u: Unit, p: RunePage) { const W = this.w.time; const M = WR_MINOR; const r = pageRunes(p);
    // round3 sim_alloc：签名字符串是下面 6 个数值输入的纯函数（-1 = 该符文不在页里）。先算输入，和上次相同就直接复用上次的字符串，不再每 tick 为每个英雄拼串；输入有变化时按原来的拼法重建
    const x = this.st.get(u);
    const a = r.includes('GatheringStorm') ? (W >= M.storm.start ? Math.floor(W / M.storm.every) : 0) : -1;
    const b = r.includes('AbsoluteFocus') ? (u.hp > u.maxHp * M.focus.above ? 1 : 0) : -1;
    const c = r.includes('RelentlessHunter') ? (this.inCombat(u) ? 1 : 0) : -1;
    const d = r.includes('Hubris') ? (W < (x?.hubUntil ?? 0) ? 1 : 0) : -1;
    const e = r.includes('Perseverance') ? (W < (x?.persUntil ?? 0) ? 1 : 0) : -1;
    const f = r.includes('Unshakeable') ? this.nearEnemies(u) : -1;
    if (x && x.skS !== undefined && x.skR === r && x.skA === a && x.skB === b && x.skC === c && x.skD === d && x.skE === e && x.skF === f) return x.skS;
    let s = '';
    if (a >= 0) s += a + '|';
    if (b >= 0) s += b;
    if (c >= 0) s += '|h' + c;
    if (d >= 0) s += '|b' + d;
    if (e >= 0) s += '|p' + e;
    if (f >= 0) s += '|u' + f;
    if (x) { x.skS = s; x.skR = r; x.skA = a; x.skB = b; x.skC = c; x.skD = d; x.skE = e; x.skF = f; }
    return s; }
  private nearEnemies(u: Unit) { let n = 0; const R = WR_MINOR.unshake.range; const us = this.w.units; for (let k = 0; k < us.length; k++) { const e = us[k]; if (e.alive && e.kind === 'champion' && e.team !== u.team && dhypot(e.x - u.x, e.z - u.z) <= R) { if (++n >= WR_MINOR.unshake.max) break; } } return n; }
  protected minorStats(u: Unit, p: RunePage, isAd: boolean) {
    const x = this.S(u); const M = WR_MINOR; const W = this.w.time; const r = pageRunes(p); const has = (id: string) => r.includes(id); const L = M.legend;
    if (has('LegendAlacrity')) u.as += u.asRatio * (L.alacrityBase + L.alacrityPer * this.legendN(x, L.per, L.alacrityMax));
    if (has('LegendHaste')) u.abilityHaste += L.hastePer * this.legendN(x, L.per, L.hasteMax);
    if (has('Transcendence')) { u.abilityHaste += M.trans.ah1; if (u.level >= 5) u.abilityHaste += M.trans.ah5; }
    if (has('AbsoluteFocus') && x.focusHi) this.addAdAp(u, lw(u, M.focus.adMin, M.focus.adMax), lw(u, M.focus.apMin, M.focus.apMax), isAd);
    if (has('GatheringStorm') && W >= M.storm.start) { const n = 1 + Math.floor(W / M.storm.every); this.addAdAp(u, (n * n + 3 * n) / 2, n * n + 3 * n, isAd); }
    if (has('Revitalize')) u.healShieldPower += M.revit.hsp;
    if (has('ManaflowBand') && (x.mfb ?? 0) > 0) u.maxMp += x.mfb!;
    if (has('Celerity')) { u.ms *= 1 + M.celer.ms; u.runeMsAmp = M.celer.amp; }
    if (has('RelentlessHunter') && !this.inCombat(u)) u.runeFlatMs = M.hunter.flat + M.hunter.per * (x.hunt ?? 0); // 脱战 10 + 每层 2（推测：叠层也只在脱战时生效）
    if (has('Hubris') && W < (x.hubUntil ?? 0)) { const n = x.hub ?? 0; this.addAdAp(u, M.hubris.ad + M.hubris.adPer * n, M.hubris.ap + M.hubris.apPer * n, isAd); }
    if (has('EyeballCollection') && (x.eye ?? 0) > 0) this.addAF(u, M.eye.af * x.eye!, isAd);
    if (has('Unshakeable')) { const n = this.nearEnemies(u); const k = 1 + M.unshake.min + M.unshake.per * n; u.armor *= k; u.mr *= k; if (n >= M.unshake.max) u.slowResist += M.unshake.slowRes; } // 按百分比加双抗（推测）
    if (has('Perseverance')) { u.tenacity = 1 - (1 - (u.tenacity || 0)) * (1 - M.pers.ten); if (W < (x.persUntil ?? 0)) { const a = lw(u, M.pers.min, M.pers.max); u.armor += a; u.mr += a; } }
    if (has('Overgrowth') && (x.og ?? 0) > 0) { u.maxHp += M.over.hp * x.og!; if (x.og! >= M.over.big) u.maxHp *= 1 + M.over.bigPct; }
  }
  /** 全能吸血（征服者满层 + 传说：血统） */
  omnivamp(u: Unit) { const p = this.page(u); if (!p) return 0; const x = this.st.get(u); let v = 0;
    if (p.keystone === 'Conqueror' && x?.conq && x.conq.n >= WR_KEY.conq.max) v += isRanged(u) ? WR_KEY.conq.vampRanged : WR_KEY.conq.vampMelee;
    if (pageRunes(p).includes('LegendBloodline')) v += WR_MINOR.legend.bloodBase + WR_MINOR.legend.bloodPer * (x ? this.bloodN(x) : 0);
    return v; }

  // ---------------- 伤害钩子 ----------------
  /** World.damage 减免前（增伤类） */
  beforeDamage(src: Unit | null, t: Unit, raw: number, type: string, isAttack: boolean, opts?: { proc?: boolean; pet?: boolean; slot?: string }) {
    if (!src || src.kind !== 'champion' || t.kind !== 'champion' || src.team === t.team) return raw;
    const p = this.page(src); if (!p) return raw; return this.amp(src, t, raw, type, isAttack, p, opts);
  }
  protected amp(src: Unit, t: Unit, raw: number, type: string, _isAttack: boolean, p: RunePage, _opts?: { proc?: boolean; pet?: boolean; slot?: string }) {
    const M = WR_MINOR; const r = pageRunes(p); const th = t.hp / t.maxHp; if (type === 'true') return raw;
    if (p.keystone === 'Empowerment') { const x = this.st.get(src); if (x?.empAmp) { if (this.w.time < (x.combatUntil ?? -1) + WR_KEY.emp.after) raw *= 1 + WR_KEY.emp.amp; else x.empAmp = false; } } // 强化：之后对英雄 +8% 直到脱战 5 秒
    const sl = _opts?.slot; const W = this.w.time;
    if (r.includes('BattleZeal') && (sl === 'Q' || sl === 'W' || sl === 'E') && !_opts?.proc && this.inCombat(src)) { const x = this.st.get(src)!; raw *= 1 + M.zeal.per * Math.min(M.zeal.max, 1 + Math.floor((W - (x.combatStart ?? W)) / M.zeal.every)); }
    if (r.includes('AxiomArcanist') && sl === 'R' && !_opts?.proc) { const x = this.S(src); const a = x.axR; // 同一次大招 0.25 秒内打到第二个目标 → 算范围技能 5%（推测）
      if (a && W - a.at < 0.25) { if (a.t !== t) a.aoe = true; } else x.axR = { at: W, t, aoe: false };
      raw *= 1 + (x.axR!.aoe ? M.axiom.aoe : M.axiom.amp); }
    if (r.includes('CutDown') && th > M.cut.above) raw *= 1 + M.cut.amp;
    if (r.includes('CoupDeGrace') && th < M.coup.below) raw *= 1 + M.coup.amp;
    if (r.includes('LastStand')) { const miss = 1 - src.hp / src.maxHp; if (miss >= M.last.from) raw *= 1 + M.last.min + (M.last.max - M.last.min) * Math.min(1, (miss - M.last.from) / (M.last.full - M.last.from)); } // 已损 30%→60% 线性 5%→11%（推测）
    return raw;
  }
  /** World.damage 减免后、护盾前（受伤减免类） */
  afterMitigate(src: Unit | null, t: Unit, dmg: number) {
    const b = this.st.get(t)?.bone; if (b && src && src === b.src && b.n > 0 && this.w.time < b.until && dmg > 0) { b.n--; dmg = Math.max(0, dmg - lw(t, WR_MINOR.bone.min, WR_MINOR.bone.max)); } // 骸骨镀层：触发者接下来 3 次伤害各减 30–60
    if (this.guards.length && dmg > 0) this.guardHit(src, t, dmg);
    if (dmg > 0 && t.hp - dmg < t.maxHp * WR_MINOR.orb.below && this.has(t, 'NullifyingOrb')) { const x = this.S(t); const O = WR_MINOR.orb; const W = this.w.time; // 无效化之法球：将被打到 35% 以下 → 先得护盾
      if (W >= (x.orbCd ?? 0)) { x.orbCd = W + O.cd; this.w.addBuff(t, { kind: 'shield', amount: lw(t, O.min, O.max), until: W + O.dur, src: t, data: { rune: 'NullifyingOrb' } } as any); this.evt(t, 'NullifyingOrb'); } }
    return dmg;
  }
  /** World.damage 扣血后 */
  afterDamage(src: Unit | null, t: Unit, dmg: number, type: string, isAttack: boolean, opts?: { proc?: boolean; pet?: boolean; slot?: string }) {
    if (src && src.kind === 'champion' && t.kind === 'champion' && src.team !== t.team) { this.fsPre(src, t); this.combat(src); this.combat(t); this.victim(src, t, dmg); }
    if (!src || src.kind !== 'champion' || !src.alive || src.team === t.team || !this.page(src)) return;
    const v = this.omnivamp(src); if (v > 0 && dmg > 0) this.heal(src, dmg * v * (t.kind === 'champion' ? 1 : WR_MINOR.vampMinion));
    if (this.busy) return; this.busy = true; // 符文自己的伤害不再触发符文
    try { this.keystoneHit(src, t, dmg, type, isAttack, opts); this.minorHit(src, t, dmg, type, isAttack, opts); } finally { this.busy = false; }
  }
  private combat(u: Unit) { const x = this.S(u); const W = this.w.time; const was = W < (x.combatUntil ?? -1); x.combatUntil = W + WR_MINOR.combat; if (!was) { x.combatStart = W; this.enterCombat(u); } }
  protected enterCombat(u: Unit) { const g = this.st.get(u)?.grasp; if (g && this.key(u) === 'Grasp') { g.nextAt = this.w.time + WR_KEY.grasp.perSec; if (g.n >= WR_KEY.grasp.max) g.readyUntil = this.w.time + WR_KEY.grasp.ready; } }
  protected victim(src: Unit, t: Unit, dmg: number) {
    const p = this.page(t); if (!p || !t.alive) return; const W = this.w.time; const M = WR_MINOR; const x = this.S(t); const r = pageRunes(p);
    if (r.includes('SecondWind')) { const rg = isRanged(t); x.swUntil = W + M.wind.dur; x.swRate = ((rg ? M.wind.flatRanged : M.wind.flat) + (rg ? M.wind.missingRanged : M.wind.missing) * (t.maxHp - t.hp)) / M.wind.dur; }
    if (r.includes('BonePlating') && dmg > 0 && W >= (x.boneCd ?? 0)) { x.bone = { src, n: M.bone.hits, until: W + M.bone.dur }; x.boneCd = W + M.bone.cd; }
  }
  /** 同一施法实例只算一次：普攻每下一个 key；技能按技能槽去重 0.25 秒内的多段（推测，未核实） */
  protected castKey(isAttack: boolean, opts?: { slot?: string }) { return isAttack ? `A${this.w.time}` : (opts?.slot ?? '?'); }
  protected keystoneHit(src: Unit, t: Unit, dmg: number, _type: string, isAttack: boolean, opts?: { proc?: boolean; pet?: boolean; slot?: string }) {
    const k = this.key(src); const proc = !!opts?.proc; const champ = t.kind === 'champion';
    if ((k === 'Electrocute' || k === 'PhaseRush') && champ && !proc) this.hitStack(src, t, this.castKey(isAttack, opts));
    else if (k === 'Conqueror' && champ && (!proc || !!opts?.pet)) this.conq(src, this.castKey(isAttack, opts));
    else if (k === 'LethalTempo' && isAttack && !proc && champ) this.lt(src, t);
    else if (k === 'FleetFootwork' && isAttack && !proc) this.ff(src, t);
    else if (k === 'DarkHarvest' && champ && !proc && t.alive && t.hp < t.maxHp * WR_KEY.dh.below) this.dh(src, t);
    else if (k === 'Aery' && champ && !proc) this.aeryAttack(src, t);
    else if (k === 'ArcaneComet' && champ && !isAttack && (!proc || !!opts?.pet)) this.comet(src, t);
    else if (k === 'Grasp' && champ && isAttack && !proc) this.graspHit(src, t);
    else if (k === 'Empowerment' && champ && isAttack && !proc) this.emp(src, t);
    else if (k === 'FirstStrike' && champ) this.fsHit(src, t, dmg);
    void dmg;
  }
  protected minorHit(u: Unit, t: Unit, _dmg: number, _type: string, isAttack: boolean, opts?: { proc?: boolean; pet?: boolean; slot?: string }) {
    const p = this.page(u)!; const r = pageRunes(p); const W = this.w.time; const M = WR_MINOR; const x = this.S(u); const champ = t.kind === 'champion';
    const ability = !isAttack && ((!opts?.proc && !!opts?.slot) || !!opts?.pet);
    const atk = isAttack && !opts?.proc; const any = atk || ability; const ad = this.adaptiveType(u);
    if (champ && any) {
      (x.hubHit ??= new Map()).set(t, W);
      if (r.includes('Brutal') && atk) this.deal(u, t, M.brutal.flat + M.brutal.bad * Math.max(0, u.ad - u.baseAd), ad);
      if (r.includes('CheapShot') && W >= (x.cheapCd ?? 0) && t.buffs.some(b => CC_KINDS.has(b.kind))) { x.cheapCd = W + M.cheap.cd; this.deal(u, t, lw(u, M.cheap.min, M.cheap.max), 'true'); }
      if (r.includes('SuddenImpact') && W < (x.siUntil ?? 0) && W >= (x.siCd ?? 0)) { const S2 = M.sudden; x.siCd = W + S2.cd; x.siUntil = 0;
        this.deal(u, t, lw(u, S2.min, S2.max, S2.top) + (u.level >= 5 ? S2.l5 : 0) + (u.level >= 9 ? S2.l9 : 0), 'true');
        if (u.level >= 9) this.w.addBuff(u, { kind: 'ms', amount: S2.ms, until: W + S2.msDur, src: u, data: { rune: 'SuddenImpact' } } as any); }
      if (r.includes('EmpoweredAttack') && atk && W >= (x.eaCd ?? 0)) { x.eaCd = W + M.ea.cd; this.deal(u, t, lw(u, M.ea.min, M.ea.max) * (isRanged(u) ? M.ea.ranged : 1), ad); }
      if (r.includes('ChainAssault')) { const C = M.chain; const ck = this.castKey(isAttack, opts); const c = x.chain;
        if (c && c.t === t && W < c.until && c.n > 0) { if (!(c.key === ck && W - c.at < 0.25)) { c.n--; c.key = ck; c.at = W; this.deal(u, t, lw(u, C.min, C.max) + this.ratio(u, C.ad, C.ap), ad); } }
        else if (ability && W >= (x.chainCd ?? 0)) { x.chainCd = W + C.cd; x.chain = { t, until: W + C.mark, n: C.hits, key: ck, at: W }; } }
      if (r.includes('Tyrant') && t.alive && t.hp < t.maxHp * M.tyrant.below && W >= (x.tyCd ?? 0)) { x.tyCd = W + M.tyrant.cd; this.deal(u, t, lw(u, M.tyrant.min, M.tyrant.max) + this.ratio(u, M.tyrant.ad, M.tyrant.ap), ad); }
      if (r.includes('FontOfLife') && W >= (x.foCd ?? 0)) { const F = M.font; x.foCd = W + F.cd; const mul = isRanged(u) ? 1 : F.melee;
        this.heal(u, (F.self * u.maxHp + F.selfAp * u.ap) * mul); let best: Unit | null = null, br = 2;
        for (const a of this.w.units) if (a !== u && a.alive && a.kind === 'champion' && a.team === u.team && dhypot(a.x - u.x, a.z - u.z) <= F.range && a.hp / a.maxHp < br) { br = a.hp / a.maxHp; best = a; }
        if (best) this.heal(best, (F.ally * u.maxHp + F.allyAp * u.ap) * mul); this.evt(u, 'FontOfLife', t); }
    }
    if (r.includes('Demolish') && t.kind === 'turret' && atk) { const D = M.demolish; const s2 = (x.demo && x.demo.t === t) ? x.demo : (x.demo = { t, n: 0 }); s2.n = Math.min(D.stacks, s2.n + 1);
      if (s2.n >= D.stacks && W >= (x.demoCd ?? 0) && W >= (this.demoLock.get(t) ?? 0)) { s2.n = 0; x.demoCd = W + D.cd; this.demoLock.set(t, W + D.lock); const rg = isRanged(u);
        this.deal(u, t, (rg ? D.ranged : D.melee) + (rg ? D.rangedPct : D.meleePct) * u.maxHp, 'physical'); this.evt(u, 'Demolish', t); } }
    if (r.includes('Scorch') && champ && ability && W >= (x.scCd ?? 0)) { x.scCd = W + M.scorch.cd; const d = lw(u, M.scorch.min, M.scorch.max); this.w.later(M.scorch.delay, () => this.deal(u, t, d, 'magic')); }
    if (r.includes('ManaflowBand') && champ && ability && (x.mfb ?? 0) < M.mfb.max && u.maxMp > 0) { x.mfb = Math.min(M.mfb.max, (x.mfb ?? 0) + M.mfb.per); const m0 = u.mp; this.w.champStats(u); u.mp = m0; } // 手游没写冷却 → 不加（推测）
    if (r.includes('Transcendence') && u.level >= M.trans.l9 && ability && opts?.slot && SLOT_IDX[opts.slot] < 3 && W >= (x.transCd ?? 0)) { const s = u.spells[SLOT_IDX[opts.slot]]; if (s && s.cd > 0) { s.cd *= 1 - M.trans.cdCut; x.transCd = W + M.trans.cd; } }
  }

  // ---------------- 基石 ----------------
  /** 电刑 / 相位猛冲：对同一英雄 N 秒内 3 次不同施法实例的命中 */
  private hitStack(u: Unit, t: Unit, key: string) {
    const x = this.S(u); const W = this.w.time; if (W < (x.cd ?? 0)) return; const k = this.key(u); const K = WR_KEY;
    const win = k === 'Electrocute' ? K.elec.window : K.pr.window;
    const hits = (x.hits ??= new Map<Unit, { at: number; key: string }[]>()); const list = (hits.get(t) ?? []).filter(h => W - h.at < win);
    if (list.some(h => h.key === key && W - h.at < 0.25)) { hits.set(t, list); return; }
    list.push({ at: W, key }); hits.set(t, list); if (list.length < 3) return; hits.delete(t);
    if (k === 'Electrocute') { x.cd = W + lw(u, K.elec.cdMax, K.elec.cdMin); this.deal(u, t, lw(u, K.elec.min, K.elec.max) + this.ratio(u, K.elec.ad, K.elec.ap), this.adaptiveType(u)); this.evt(u, 'Electrocute', t); }
    else { const P = K.pr; x.cd = W + lw(u, P.cdMax, P.cdMin); x.prUntil = W + P.dur;
      this.w.addBuff(u, { kind: 'ms', amount: isRanged(u) ? lw(u, P.rMsMin, P.rMsMax) : lw(u, P.msMin, P.msMax), until: W + P.dur, src: u, data: { rune: 'PhaseRush' } } as any);
      for (let i = 0; i < 3; i++) { const s = u.spells[i]; if (s && s.cd > 0) s.cd *= 1 - P.cdCut; } // 基础技能剩余冷却 −20%
      this.w.champStats(u); this.evt(u, 'PhaseRush', t); }
  }
  private conq(u: Unit, key: string) {
    const C = WR_KEY.conq; const x = this.S(u); const W = this.w.time; const s = (x.conq ??= { n: 0, until: 0, nextDecay: 0, last: new Map() });
    const prev = s.last.get(key); s.last.set(key, W); if (prev !== undefined && W - prev < 0.25) { s.until = W + C.dur; s.nextDecay = 0; return; }
    if (s.last.size > 16) for (const [k2, t2] of s.last) if (W - t2 > 1) s.last.delete(k2);
    const n0 = s.n; s.n = Math.min(C.max, s.n + 1); s.until = W + C.dur; s.nextDecay = 0; if (s.n !== n0) this.w.champStats(u);
  }
  private lt(u: Unit, t: Unit) {
    const L = WR_KEY.lt; const x = this.S(u); const W = this.w.time; const s = (x.lt ??= { n: 0, until: 0, nextDecay: 0 }); const rg = isRanged(u);
    if (s.n >= L.max) { // 满层：这一下额外发射一发弹道（伤害随额外攻速提高）
      const bonusAs = Math.max(0, (u.attackSpeed - u.baseAs) / u.asRatio) * 100; const [a, b] = rg ? L.boltRanged : L.boltMelee;
      this.deal(u, t, lw(u, a, b) * (1 + bonusAs * (rg ? L.perAsRanged : L.perAsMelee) / 100), this.adaptiveType(u)); this.evt(u, 'LethalTempo', t);
    }
    const n0 = s.n; s.n = Math.min(L.max, s.n + 1); s.until = W + L.dur; s.nextDecay = 0; if (s.n !== n0) this.w.champStats(u);
  }
  private ff(u: Unit, t: Unit) {
    const F = WR_KEY.ff; const s = (this.S(u).ff ??= { c: 0, lx: u.x, lz: u.z });
    if (s.c >= F.charges) { s.c = 0; const champ = t.kind === 'champion';
      const mul = champ ? 1 : isRanged(u) ? F.minionRanged : F.minionMelee; this.heal(u, (lw(u, F.healMin, F.healMax) + this.ratio(u, F.ad, F.ap)) * mul);
      if (champ && u.maxMp > 0) u.mp = Math.min(u.maxMp, u.mp + (u.maxMp - u.mp) * F.mana);
      this.w.addBuff(u, { kind: 'ms', amount: F.ms, until: this.w.time + F.msDur, src: u, data: { rune: 'FleetFootwork' } } as any); this.evt(u, 'FleetFootwork', t); return; }
    s.c = Math.min(F.charges, s.c + F.perAttack);
  }
  private dh(u: Unit, t: Unit) {
    const D = WR_KEY.dh; const x = this.S(u); const W = this.w.time; if (W < (x.cd ?? 0)) return;
    x.cd = W + D.cd; this.deal(u, t, D.base + D.perSoul * (x.souls ?? 0) + this.ratio(u, D.ad, D.ap), this.adaptiveType(u)); x.souls = (x.souls ?? 0) + 1; this.evt(u, 'DarkHarvest', t);
  }
  /** 艾黎：出去 0.45 秒（给友军 0.35）→ 停 2 秒 → 按等级速度飞回；飞回前不能再派（推测，未核实） */
  private aeryFree(u: Unit, t: Unit, out: number) { const A = WR_KEY.aery; const x = this.S(u); const W = this.w.time; if (W < (x.aeryAt ?? 0)) return false;
    const sp = u.level >= 11 ? A.retSpeed[2] : u.level >= 6 ? A.retSpeed[1] : A.retSpeed[0]; x.aeryAt = W + out + A.linger + dhypot(t.x - u.x, t.z - u.z) / sp; return true; }
  private aeryAttack(u: Unit, t: Unit) {
    const A = WR_KEY.aery; if (!this.aeryFree(u, t, A.out)) return;
    this.w.later(A.out, () => { if (u.alive) this.deal(u, t, lw(u, A.dmgMin, A.dmgMax) + this.ratio(u, A.ad, A.ap), this.adaptiveType(u)); }); this.evt(u, 'Aery', t);
  }
  protected aeryAlly(u: Unit, t: Unit) {
    const A = WR_KEY.aery; if (!this.aeryFree(u, t, A.outAlly)) return;
    this.w.later(A.outAlly, () => { if (!t.alive || !u.alive) return; this.w.addBuff(t, { kind: 'shield', amount: lw(u, A.shMin, A.shMax) + this.ratio(u, A.ad, A.ap), until: this.w.time + A.shDur, src: u, data: { rune: 'Aery' } } as any); });
    this.evt(u, 'Aery', t);
  }
  private comet(u: Unit, t: Unit) {
    const C = WR_KEY.comet; const x = this.S(u); const W = this.w.time; if (W < (x.cd ?? 0)) return;
    x.cd = W + lw(u, C.cdMax, C.cdMin); const tx = t.x, tz = t.z;
    const dmg = lw(u, C.min, C.max) + C.perStack * (x.comet ?? 0) + this.ratio(u, C.ad, C.ap);
    const bad = Math.max(0, u.ad - u.baseAd); const type: 'physical' | 'magic' = bad === 0 && u.ap === 0 ? this.adaptiveType(u) : bad * C.ad >= u.ap * C.ap ? 'physical' : 'magic'; // 10% 额外AD ≥ 5% AP → 物理（W）；两者都为 0 按适应方向（推测）
    this.w.later(C.delay, () => { let hitChamp = false;
      for (const e of this.w.units) if (e.alive && e.team !== u.team && (e.kind === 'champion' || e.kind === 'minion' || e.kind === 'monster') && dhypot(e.x - tx, e.z - tz) <= C.radius + e.gameplayRadius) { if (e.kind === 'champion') hitChamp = true; this.deal(u, e, dmg, type); }
      if (hitChamp) x.comet = (x.comet ?? 0) + 1; });
    this.evt(u, 'ArcaneComet', t);
  }
  /** 强化：普攻同一英雄 3 层（4 秒，换目标清零）→ 40–165 额外适应伤害，之后 +8% 对英雄伤害 */
  private emp(u: Unit, t: Unit) {
    const E = WR_KEY.emp; const x = this.S(u); const W = this.w.time; const s = (x.emp ??= { t: null, n: 0, until: 0 });
    if (s.t !== t || W >= s.until) { s.t = t; s.n = 0; } s.n++; s.until = W + E.dur; if (s.n < E.stacks) return;
    s.n = 0; s.t = null; this.deal(u, t, lw(u, E.min, E.max), this.adaptiveType(u)); x.empAmp = true; this.evt(u, 'Empowerment', t);
  }
  /** 先攻：英雄战斗开始 0.25 秒内先手（伤害或控制）→ 10 金 + 3 秒内对英雄伤害追加 7% 真实伤害，结束返还额外伤害 60%/45% 金；被对方先手 → 冷却 10 秒 */
  private fsPre(src: Unit, t: Unit) {
    const F = WR_KEY.fs; const W = this.w.time;
    if (this.key(t) === 'FirstStrike' && !this.inCombat(t)) { const xt = this.S(t); xt.fsCd = Math.max(xt.fsCd ?? 0, W + F.struckCd); }
    if (this.key(src) !== 'FirstStrike') return; const x = this.S(src);
    if (W < (x.fsCd ?? 0) || W < (x.fsUntil ?? 0)) return; if (this.inCombat(src) && W - (x.combatStart ?? -99) > F.open) return;
    x.fsCd = W + lw(src, F.cdMax, F.cdMin); x.fsUntil = W + F.dur; x.fsBonus = 0; this.w.grantGold(src, F.gold); this.evt(src, 'FirstStrike', t);
    this.w.later(F.dur, () => { const g = (x.fsBonus ?? 0) * (isRanged(src) ? F.backRanged : F.back); x.fsBonus = 0; if (g > 0) this.w.grantGold(src, g); });
  }
  private fsHit(u: Unit, t: Unit, dmg: number) { const x = this.st.get(u); if (!x || this.w.time >= (x.fsUntil ?? 0) || dmg <= 0) return; const b = dmg * WR_KEY.fs.true; x.fsBonus = (x.fsBonus ?? 0) + b; this.deal(u, t, b, 'true'); }
  /** 守护者：350 码内友军 / 3 秒内被你单体技能（简化为你给的任何增益，推测）影响的友军受「守护」；任一方 2.5 秒内受 70–240 伤害或致命伤 → 双方护盾 */
  private guarded(g: Unit, a: Unit) { return a !== g && a.alive && a.kind === 'champion' && a.team === g.team && (dhypot(a.x - g.x, a.z - g.z) <= WR_KEY.guard.range || this.w.time < (this.st.get(g)?.gdMark?.get(a) ?? -1)); }
  private guardHit(src: Unit | null, t: Unit, dmg: number) {
    if (!src || src.team === t.team || !(src.kind === 'champion' || src.kind === 'monster' || src.kind === 'turret')) return; const G = WR_KEY.guard; const W = this.w.time;
    for (const g of this.guards) {
      if (!g.alive || g.team !== t.team) continue; const x = this.S(g); if (W < (x.gdCd ?? 0)) continue;
      let ally: Unit | null = null;
      if (t === g) { let bd = Infinity; for (const a of this.w.units) if (this.guarded(g, a)) { const d = dhypot(a.x - g.x, a.z - g.z); if (d < bd) { bd = d; ally = a; } } }
      else if (this.guarded(g, t)) ally = t;
      if (!ally) continue;
      const log = (x.gdLog ??= new Map()); const arr: { at: number; d: number }[] = (log.get(t) ?? []).filter((e: { at: number; d: number }) => W - e.at < G.window); arr.push({ at: W, d: dmg }); log.set(t, arr);
      let sum = 0; for (const e of arr) sum += e.d; let sh = 0; for (const b of t.buffs) if (b.kind === 'shield') sh += b.amount;
      if (sum < lw(g, G.thMin, G.thMax) && dmg < t.hp + sh) continue;
      x.gdCd = W + lw(g, G.cdMax, G.cdMin); log.clear(); const amt = lw(g, G.shMin, G.shMax) + G.ap * g.ap + G.bonusHp * this.bonusHp(g);
      for (const v of [g, ally]) this.w.addBuff(v, { kind: 'shield', amount: amt, until: W + G.dur, src: g, data: { rune: 'Guardian' } } as any);
      this.evt(g, 'Guardian', ally); return;
    }
  }
  /** 冰霜霸主：定身敌方英雄 → 目标处减速区 3 秒；自身 +35 +75% 额外双抗 2.5 秒，结束爆炸 */
  private iceOn(u: Unit, t: Unit) {
    const I = WR_KEY.ice; const x = this.S(u); const W = this.w.time; if (W < (x.cd ?? 0)) return; x.cd = W + I.cd;
    x.iceZone = { x: t.x, z: t.z, until: W + I.zone, slow: I.slow + I.slowPer100 * this.bonusHp(u) / 100 }; x.iceUntil = W + I.dur; this.w.champStats(u); this.evt(u, 'IceOverlord', t);
    this.w.later(I.dur, () => { this.w.champStats(u); if (!u.alive) return; const d = lw(u, I.min, I.max) + I.bonusHp * this.bonusHp(u);
      for (const e of this.w.units) if (e.alive && e.team !== u.team && (e.kind === 'champion' || e.kind === 'minion' || e.kind === 'monster') && dhypot(e.x - u.x, e.z - u.z) <= I.boomR + e.gameplayRadius) this.deal(u, e, d, 'magic'); });
  }
  private iceZoneStep(u: Unit, x: RuneState) {
    const z = x.iceZone!; const W = this.w.time; if (W >= z.until) { x.iceZone = undefined; return; } const I = WR_KEY.ice;
    for (let _i1 = 0, _a1 = this.w.units; _i1 < _a1.length; _i1++) { const e = _a1[_i1]; if (!e.alive || e.team === u.team || !(e.kind === 'champion' || e.kind === 'minion' || e.kind === 'monster') || dhypot(e.x - z.x, e.z - z.z)  > I.zoneR + e.gameplayRadius) continue;
      const b = e.buffs.find(b2 => b2.kind === 'slow' && (b2 as any).data?.rune === 'IceOverlord' && b2.src === u);
      if (b) b.until = W + I.linger; else this.w.addBuff(e, { kind: 'slow', amount: z.slow, until: W + I.linger, src: u, data: { rune: 'IceOverlord' } } as any); }
  }
  private graspHit(u: Unit, t: Unit) {
    const g = this.S(u).grasp; const W = this.w.time; const G = WR_KEY.grasp; if (!g || g.n < G.max || W >= g.readyUntil) return; const r = isRanged(u);
    g.n = 0; g.readyUntil = 0; g.nextAt = W + G.perSec; this.deal(u, t, u.maxHp * (r ? G.dmgRanged : G.dmg), 'magic');
    this.heal(u, u.maxHp * (r ? G.healRanged : G.heal)); g.hp += r ? G.hpRanged : G.hp; this.w.champStats(u); this.evt(u, 'Grasp', t);
  }

  // ---------------- 其它钩子 ----------------
  /** World.addBuff 之后（施加控制 / 给友军增益） */
  onBuff(t: Unit, b: { kind: string; src?: Unit | null; until: number; amount: number; data?: any }) {
    const u = b.src; if (!u || u === t || u.kind !== 'champion' || !u.alive || b.data?.rune) return; const k = this.key(u);
    if (t.team === u.team && t.kind === 'champion' && k === 'Aery' && (b.kind === 'shield' || b.kind === 'ms' || b.kind === 'as' || b.kind === 'empower')) this.aeryAlly(u, t);
    if (k === 'Guardian' && t.team === u.team && t.kind === 'champion') (this.S(u).gdMark ??= new Map()).set(t, this.w.time + WR_KEY.guard.mark);
    if (t.team !== u.team && t.kind === 'champion' && (b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup')) { if (k === 'IceOverlord') this.iceOn(u, t); }
    const immob = b.kind === 'stun' || b.kind === 'root' || b.kind === 'knockup'; const W = this.w.time;
    if (immob && t.team !== u.team && t.kind === 'champion') {
      if (this.has(u, 'CourageOfTheColossus')) { const x = this.S(u); const C = WR_MINOR.courage; if (W >= (x.coCd ?? 0)) { x.coCd = W + C.cd; this.w.addBuff(u, { kind: 'shield', amount: lw(u, C.min, C.max) + C.hp * u.maxHp, until: W + C.dur, src: u, data: { rune: 'Courage' } } as any); this.evt(u, 'CourageOfTheColossus', t); } }
      if (this.has(t, 'Perseverance')) { const xt = this.S(t); const was = W < (xt.persUntil ?? 0); xt.persUntil = W + WR_MINOR.pers.dur; if (!was) { xt.sig = undefined; this.w.champStats(t); } } }
    if (k === 'FirstStrike' && t.team !== u.team && t.kind === 'champion' && CC_KINDS.has(b.kind)) this.fsPre(u, t);
    this.onBuffMore(u, t, b);
  }
  protected onBuffMore(_u: Unit, _t: Unit, _b: { kind: string; src?: Unit | null; until: number; amount: number; data?: any }) {}
  /** World.kill（英雄 / 小兵 / 野怪） */
  onKill(killer: Unit | null, victim: Unit, assists: Unit[]) {
    const W = this.w.time; const M = WR_MINOR;
    if (victim.kind === 'minion' || victim.kind === 'monster') {
      for (let _i2 = 0, _a2 = this.w.units; _i2 < _a2.length; _i2++) { const u = _a2[_i2]; if (u.kind !== 'champion' || !u.alive || u.team === victim.team || !this.has(u, 'Overgrowth')) continue; // 过度生长：附近每死 1 野怪 / 2 敌方小兵 +1 层
        if (dhypot(u.x - victim.x, u.z - victim.z) > M.over.range) continue; const x = this.S(u);
        if (victim.kind === 'monster') { x.og = (x.og ?? 0) + 1; this.w.champStats(u); } else { x.ogMinions = (x.ogMinions ?? 0) + 1; if (x.ogMinions % M.over.perMinion === 0) { x.og = (x.og ?? 0) + 1; this.w.champStats(u); } } }
      if (killer && /monster_epic/i.test(victim.rec?.tags ?? '')) this.takedownMinors(killer, victim, false);
      if (killer) { const tags = victim.rec?.tags ?? ''; this.legend(killer, victim.kind === 'minion' ? M.legend.minion : /monster_epic/i.test(tags) ? M.legend.epic : /monster_large/i.test(tags) ? M.legend.large : 0); }
      this.onKillMore(killer, victim, assists); return;
    }
    if (victim.kind !== 'champion') return;
    for (const u of [killer, ...assists]) { if (!u || u.kind !== 'champion') continue; this.legend(u, M.legend.champ);
      this.takedownMinors(u, victim, true);
      if (this.key(u) === 'DarkHarvest') { const x = this.S(u); if ((x.cd ?? 0) > W + WR_KEY.dh.takedownCd) x.cd = W + WR_KEY.dh.takedownCd; }
      if (this.has(u, 'Triumph') && u.alive) { this.heal(u, (u.maxHp - u.hp) * M.triumph.missing); if (u.maxMp > 0) u.mp = Math.min(u.maxMp, u.mp + u.maxMp * M.triumph.mana);
        this.w.addBuff(u, { kind: 'ms', amount: M.triumph.msFlat / Math.max(1, u.ms), until: W + M.triumph.msDur, src: u, data: { rune: 'Triumph' } } as any); } // +35 平坦移速：按当时移速折成百分比（推测）
    }
    this.onKillMore(killer, victim, assists);
  }
  /** 狂妄 / 眼球收集 / 无情猎手 / 公理秘术师：参与击杀英雄（史诗野怪只算眼球和猎手） */
  private takedownMinors(u: Unit, victim: Unit, champ: boolean) {
    const p = this.page(u); if (!p) return; const r = pageRunes(p); const x = this.S(u); const M = WR_MINOR; const W = this.w.time; let ch = false;
    if (champ && r.includes('Hubris') && W - (x.hubHit?.get(victim) ?? -99) <= M.hubris.win) { x.hub = (x.hub ?? 0) + 1; x.hubUntil = W + M.hubris.dur; ch = true; }
    if (r.includes('EyeballCollection') && (x.eye ?? 0) < M.eye.max) { x.eye = (x.eye ?? 0) + 1; ch = true; }
    if (r.includes('RelentlessHunter') && (x.hunt ?? 0) < M.hunter.max) { x.hunt = (x.hunt ?? 0) + 1; ch = true; }
    if (champ && r.includes('AxiomArcanist')) { const s3 = u.spells[3]; if (s3 && s3.cd > 0) s3.cd *= 1 - M.axiom.cdCut; }
    if (ch) { x.sig = undefined; this.w.champStats(u); }
  }
  protected onKillMore(_killer: Unit | null, _victim: Unit, _assists: Unit[]) {}
  private legend(u: Unit, pts: number) {
    if (pts <= 0 || u.kind !== 'champion' || !this.page(u)?.minors.concat(this.page(u)!.secMinor).some(m => m.startsWith('Legend'))) return;
    const x = this.S(u); const n0 = Math.floor((x.pts ?? 0) / WR_MINOR.legend.per), b0 = this.bloodN(x); x.pts = (x.pts ?? 0) + pts;
    if (Math.floor(x.pts / WR_MINOR.legend.per) !== n0 || this.bloodN(x) !== b0) this.w.champStats(u);
  }
  step(dt: number) {
    const W = this.w.time; const K = WR_KEY; const M = WR_MINOR;
    this.guards = [];
    for (let _i3 = 0, _a3 = this.w.units; _i3 < _a3.length; _i3++) { const u = _a3[_i3];
      if (u.kind !== 'champion') continue; const p = this.page(u); if (!p) continue; const x = this.S(u); const r = pageRunes(p);
      if (p.keystone === 'Guardian') this.guards.push(u);
      if (x.iceZone) this.iceZoneStep(u, x);
      if (x.lt && x.lt.n > 0 && W >= x.lt.until) { if (!x.lt.nextDecay || W >= x.lt.nextDecay) { x.lt.n--; x.lt.nextDecay = W + K.lt.decay; this.w.champStats(u); } if (x.lt.n <= 0) { x.lt.n = 0; x.lt.nextDecay = 0; } } // 致命节奏：到期后每 0.5 秒掉 1 层
      if (x.conq && x.conq.n > 0 && W >= x.conq.until) { if (!x.conq.nextDecay || W >= x.conq.nextDecay) { x.conq.n--; x.conq.nextDecay = W + K.conq.decay; this.w.champStats(u); } if (x.conq.n <= 0) { x.conq.n = 0; x.conq.nextDecay = 0; } }
      if (p.keystone === 'Grasp') { const g = (x.grasp ??= { n: 0, nextAt: 0, readyUntil: 0, hp: 0 }); const G = K.grasp; // 握持：战斗中每秒 1 层，满 3 层后 7 秒内普攻英雄引爆；脱战清层（W）
        if (!this.inCombat(u)) { if (g.n > 0 && g.n < G.max) g.n = 0; if (g.n >= G.max && W >= g.readyUntil) g.n = 0; }
        else if (g.n < G.max) { while (W >= g.nextAt && g.n < G.max) { g.n++; g.nextAt += G.perSec; } if (g.n >= G.max) g.readyUntil = W + G.ready; }
        else if (W >= g.readyUntil) g.n = 0; }
      if (x.prUntil && W >= x.prUntil) { x.prUntil = 0; this.w.champStats(u); }
      if (p.keystone === 'FleetFootwork') { const s = (x.ff ??= { c: 0, lx: u.x, lz: u.z }); const F = K.ff; // 迅捷步法：每移动 25 码 1 层（沿用端游，推测）
        if (!u.alive) { s.lx = u.x; s.lz = u.z; } else { const dx = u.x - s.lx, dz = u.z - s.lz, d2 = dx * dx + dz * dz;
          if (d2 > 1e6) { s.lx = u.x; s.lz = u.z; } else if (d2 >= F.perDist * F.perDist) { s.c = Math.min(F.charges, s.c + Math.floor(dhypot(dx, dz) / F.perDist)); s.lx = u.x; s.lz = u.z; } } }
      if (!u.alive) continue;
      const g = this.sig(u, p); if (g !== (x.sig ?? '')) { x.sig = g; x.focusHi = r.includes('AbsoluteFocus') && g.endsWith('1'); this.w.champStats(u); }
      if (r.includes('SecondWind')) { // 复苏之风：每 5 秒回 5；受英雄伤害后 5 秒内回 12/6 +4%/2% 已损生命
        if (x.windTick === undefined) x.windTick = W + M.wind.tick; else if (W >= x.windTick) { x.windTick += M.wind.tick; if (u.hp < u.maxHp) this.regen(u, M.wind.tickHp); }
        if (x.swUntil && W < x.swUntil && dt > 0 && u.hp < u.maxHp) this.regen(u, (x.swRate ?? 0) * dt); }
      if (r.includes('SuddenImpact')) { if (u.dash && !x.wasDash) x.siUntil = W + M.sudden.win; x.wasDash = !!u.dash; } // 突然冲击：冲刺开始算（出隐身未接，推测）
      if ((r.includes('NimbusCloak') || r.includes('SuddenImpact')) && this.w.summoners) { const sc = (x.sc ??= {});
        for (const s3 of this.w.summoners.slots(u)) { const prev = sc[s3.slot]; sc[s3.slot] = s3.casts; if (prev === undefined || s3.casts <= prev) continue;
          if (r.includes('NimbusCloak')) { const N = M.nimbus; this.w.addBuff(u, { kind: 'ms', amount: N.min + (N.max - N.min) * Math.min(1, s3.maxCd / N.cdRef), until: W + N.dur, src: u, data: { rune: 'NimbusCloak' } } as any); }
          if (r.includes('SuddenImpact') && /Flash/i.test(s3.id)) x.siUntil = W + M.sudden.win; } }
      this.stepMore(u, p, x, dt);
    }
  }
  /** 按回复算，不出飘字 */
  protected regen(u: Unit, n: number) { u.hp = Math.min(u.maxHp, u.hp + (this.w.items ? this.w.items.modifyHeal(u, n, u, 'regen') : n)); }
  protected stepMore(_u: Unit, _p: RunePage, _x: RuneState, _dt: number) {}
}
