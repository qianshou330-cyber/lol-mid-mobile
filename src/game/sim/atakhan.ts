/**
 * batch2 B7：厄塔汗（Atakhan，只峡谷）。World.classic 且有野区时由 World 创建，大乱斗为 null。
 * 数值来源（详见 gaps/gameplay1/batch2/B7/README.md 来源表）：
 *  - wad：shared.cdtb.bin.json 的 Shared/Spells/SRT_2025_Atakhan_*（DataValues）→ ATAKHAN_WAD；
 *    zh_CN lol.stringtable：14:00 锁定位置、20:00 生成（Ruinous Intervention 说明）、形态名 / 公告文案、奖励说明；
 *    map11 bin：NeutralCamp「Atakhan」TypeName = VoraciousAtakhan / RuinousAtakhan / ThornboundAtakhan。
 *  - 非 wad 读数（ATAKHAN_WIKI）：角色属性 / 技能 / 赏金（Wiki「Atakhan」当前页，2026-12 访问）、
 *    渴血形态技能与各版本奖励（Wiki Patch History V25.S1.1–V25.09、riftpatchnotes.com Atakhan 页、Riot 25.S1.1 补丁说明）、
 *    血玫瑰（Wiki「Blood Rose」页 V25.09 数量）。wad SRT_2025_Atakhan_* 角色记录 / 位置不在本机。
 *  - 推测，未核实（ATAKHAN_GUESS）：上下半区分界、积分公式与形态阈值、坑位坐标、玫瑰刷新节奏与位置、处决级以外的细节。
 * 原版在 V25.09 去掉了渴血 / 灭尽两种形态（只剩荆棘），V26.01 整个移除；本机 wad 仍带三种形态的数据。按任务只做渴血 / 灭尽，荆棘没做。
 * 模拟规矩：不用 Math.random、三角函数、pow、幂运算符（角度用 dmath，随机用 w.rng）。
 */
import { Unit, type World, type Team } from './world';
import type { UnitRecord } from './data';
import { NEUTRAL, DRAGON_WAD, type Camp, type CampKind } from './jungle';
import { dcos, dhypot, dsin } from './dmath';

/** wad 读数：SRT_2025_Atakhan_PeacefulReward（渴血）/ BloodyReward（灭尽）/ RoseBuff（血花瓣）；stringtable：锁定 14:00、生成 20:00 */
export const ATAKHAN_WAD = {
  lockAt: 840, spawnAt: 1200,
  peaceful: { stasis: 15, hpRestore: 1, mpRestore: 1, buffDur: 150, takedownGold: 25, petal: 1, triggerGold: 200 },
  bloody: { epicBonus: 0.25 },
  rose: { xpPer: 20, spiritMul: 0.25 },
};
/** 非 wad 读数：Wiki「Atakhan」（当前页 + Patch History）、Wiki「Blood Rose」、riftpatchnotes / Riot 25.S1.1 补丁说明 */
export const ATAKHAN_WIKI = {
  hp: [8000, 18400] as [number, number], ad: [137.5, 212.5] as [number, number], as: 1, windup: 0.25, range: 175, armor: 90, mr: 75, radius: 300,
  gold: 50, globalGold: 25, xp: 300, cs: 4,
  atkCurPct: 0.03, voraciousAtkMissPct: 0.03,
  bolt: { first: 1.5, delay: 0.5, n: 4, every: 0.4375, dmg: [25.5, 68] as [number, number], curPct: 0.02, range: 800, stacks: 5 },
  ring: { delay: 0.5, n: 8, dur: 2.75, dmg: [60, 160] as [number, number], curPct: 0.08, rMax: 900, rMin: 225, width: 150, stacks: 5 },
  aura: { delay: 0.5, dur: 2.75, every: 0.5, dmg: [10, 26.67] as [number, number], missPct: 0.0555, radius: 600, targets: 4, heal: 0.75, stacks: 3 },
  formCd: 7.5, boltAfterForm: 0.5, formAfterBolt: 0.5,
  frail: { dur: 4, max: 50, per: 1, pulse: 2 },
  /** 渴血复活：V25.S1.1 说明「2 秒后传送回泉水」；持续时间按 wad StasisDuration */
  stasisBlink: 2,
  ruinousPetals: 6, ruinousRoses: [6, 6] as [number, number],
  /** 血花瓣每层适应之力：1 → 0.333，到 34 层降到最低（V25.S1.2）；1 适应之力 = 0.6 AD 或 1 AP */
  petalAf: [1, 0.333] as [number, number], petalAfMinAt: 34, afAd: 0.6,
  roseBud: 30, roseLarge: 3, roseSmall: 1, pitRoses: [6, 6] as [number, number],
};
/** 推测，未核实 */
export const ATAKHAN_GUESS = {
  /** 坑位：本作 map11 导航网格高度最低的河道入口中心（上：上路河道口；下：按地图中心点对称） */
  top: [3250, 11300] as [number, number], center: [7422.5, 7434.5] as [number, number],
  /** 积分：伤害 1 分 / 点 ×(1 + 加成 100%→0% 按 0–14 分钟线性)；击杀 1000 ×(首杀 2 倍，之后每杀 −0.1 到 1 倍为止)；越塔 ×2；
   *  身边 1200 内无友军时 ×1.85（近战）/ ×1.65（远程）；上半区的伤害分 / 击杀分 × 上半区权重；总分 ≥ 阈值 → 灭尽，否则渴血 */
  kill: 1000, killFirst: 2, killDecay: 0.1, dive: 2, diveRange: 900, alone: 1200,
  /** 单人加成按出手英雄近战 / 远程（Wiki「Atakhan」Spawn、Riot 25.S1.2 补丁说明）；近战 / 远程看出手英雄角色记录的基础攻击距离（wad CharacterRecords/Root attackRangeModifiable，rules record.range 同源）> 300 为远程 */
  aloneMul: { melee: 1.85, ranged: 1.65 }, rangedRange: 300,
  /** 上半区积分权重：上半区的伤害分和击杀分都乘这个数（推测，未核实；Riot 在 V25.S1.2 / V25.12 调过上下半区权重但没公开数值） */
  topWeight: 1.5,
  threshold: 110000,
  leash: 1100, xpRadius: 1600,
  /** 阴霾：英雄阵亡时 50% 在阵亡点 300 内长一朵普通玫瑰（20:00 前）；坑区：14:00 后每 30 秒一朵（普通 / 大交替），离坑 400–1600 */
  gloomChance: 0.5, gloomR: 300, pitEvery: 30, pitFirst: 15, pitRMin: 400, pitRMax: 1600,
  /** 电脑：600 内有长好的玫瑰、1200 内没有看得见的敌方英雄、没有团队目标时去摘 */
  botRose: 600, botSafe: 1200,
};
export type AtakhanForm = 'voracious' | 'ruinous';
export const FORM_ZH: Record<AtakhanForm, string> = { voracious: '渴血厄塔汗', ruinous: '灭尽厄塔汗' };
export interface AtakhanLog { t: number; ev: string; team?: Team; form?: AtakhanForm; side?: string; who?: string; n?: number; score?: number }

const lerp = (a: [number, number], k: number) => a[0] + (a[1] - a[0]) * (k < 0 ? 0 : k > 1 ? 1 : k);
const CC = new Set(['stun', 'slow', 'knockup', 'asSlow', 'root', 'silence', 'blind']);

export class Atakhan {
  score = { top: 0, bot: 0 }; kills = 0;
  side: 'top' | 'bot' | null = null; form: AtakhanForm | null = null; pos: [number, number] | null = null;
  unit: Unit | null = null; camp: Camp | null = null; slainBy: Team | null = null;
  petals: Record<Team, number> = { 100: 0, 200: 0 };
  peaceful: Record<Team, boolean> = { 100: false, 200: false };
  crown: Record<Team, boolean> = { 100: false, 200: false };
  roses: Unit[] = [];
  log: AtakhanLog[] = [];
  private pitN = 0; private frailed = new Set<Unit>(); private saved: { u: Unit; blinkAt: number; until: number; blinked: boolean }[] = [];
  constructor(private w: World) {}

  half(x: number, z: number): 'top' | 'bot' { const [cx, cz] = ATAKHAN_GUESS.center; return (z - cz) - (x - cx) > 0 ? 'top' : 'bot'; }
  pitOf(side: 'top' | 'bot'): [number, number] { const [x, z] = ATAKHAN_GUESS.top; const [cx, cz] = ATAKHAN_GUESS.center; return side === 'top' ? [x, z] : [2 * cx - x, 2 * cz - z]; }

  // ---------------- 积分（14:00 前） ----------------
  private alone(src: Unit) { return !this.w.units.some(o => o !== src && o.kind === 'champion' && o.alive && o.team === src.team && dhypot(o.x - src.x, o.z - src.z) < ATAKHAN_GUESS.alone); }
  onChampDamage(src: Unit, t: Unit, dmg: number) {
    const T = this.w.time; if (T >= ATAKHAN_WAD.lockAt || src.team === t.team || dmg <= 0) return;
    const h = this.half(t.x, t.z); const early = 1 + (1 - T / ATAKHAN_WAD.lockAt);
    const ranged = src.rec.range > ATAKHAN_GUESS.rangedRange;
    this.score[h] += dmg * early * (this.alone(src) ? (ranged ? ATAKHAN_GUESS.aloneMul.ranged : ATAKHAN_GUESS.aloneMul.melee) : 1) * (h === 'top' ? ATAKHAN_GUESS.topWeight : 1);
  }
  onChampionKill(t: Unit, killer: Unit | null, assists: Unit[]) {
    const w = this.w; const T = w.time; const G = ATAKHAN_GUESS;
    if (T < ATAKHAN_WAD.lockAt && killer) {
      const h = this.half(t.x, t.z); const m = Math.max(1, G.killFirst - G.killDecay * this.kills); this.kills++;
      const dive = w.units.some(o => o.kind === 'turret' && o.alive && o.team === t.team && o.sub !== 'shrine' && dhypot(o.x - t.x, o.z - t.z) < G.diveRange);
      this.score[h] += G.kill * m * (dive ? G.dive : 1) * (h === 'top' ? G.topWeight : 1);
    }
    if (T < ATAKHAN_WAD.spawnAt && w.rng.next() < G.gloomChance) this.spawnRose(t.x, t.z, false, G.gloomR, 0, 'gloom');
    // 渴血：参与击杀英雄额外金币（wad TakedownBounty 25）
    for (const u of new Set([killer, ...assists])) if (u && u.kind === 'champion' && this.peaceful[u.team]) { w.grantGold(u, ATAKHAN_WAD.peaceful.takedownGold, t.x, t.z); u.ai.atkBonusGold = (u.ai.atkBonusGold ?? 0) + ATAKHAN_WAD.peaceful.takedownGold; }
  }

  // ---------------- 每帧 ----------------
  step(dt: number) {
    const w = this.w; const T = w.time; void dt;
    if (!this.side && T >= ATAKHAN_WAD.lockAt) this.lock();
    if (this.side && !this.unit && T < ATAKHAN_WAD.spawnAt) {
      const G = ATAKHAN_GUESS; const n = ATAKHAN_WIKI.pitRoses[0] + ATAKHAN_WIKI.pitRoses[1];
      while (this.pitN < n && T >= ATAKHAN_WAD.lockAt + G.pitFirst + this.pitN * G.pitEvery) { const p = this.pos!; this.spawnRose(p[0], p[1], this.pitN % 2 === 1, G.pitRMax, G.pitRMin, 'pit'); this.pitN++; }
    }
    if (this.side && !this.unit && T >= ATAKHAN_WAD.spawnAt) this.spawn();
    // 玫瑰长成
    for (const r of this.roses) if (r.alive && r.invuln && T >= r.ai.grownAt) { r.invuln = false; w.events.push({ t: 'atakhan', ev: 'roseGrown', u: r }); }
    if (this.roses.length) this.roses = this.roses.filter(r => r.alive);
    const u = this.unit; if (u && u.alive) this.stepBoss(u);
    // 脆弱且低价值到期
    if (this.frailed.size) for (const c of [...this.frailed]) { const f = c.ai.atkFrail; if (!f || f.until <= T || !c.alive) { c.ai.atkFrail = undefined; this.frailed.delete(c); if (c.alive) w.champStats(c); } }
    // 渴血复活：2 秒后回泉水，到时恢复
    if (this.saved.length) this.saved = this.saved.filter(s => {
      const c = s.u; if (!c.alive) return false;
      if (!s.blinked && T >= s.blinkAt) { s.blinked = true; c.x = c.px = c.spawn[0]; c.z = c.pz = c.spawn[1]; c.path = []; c.dest = null; c.target = null; w.events.push({ t: 'atakhan', ev: 'blink', u: c }); }
      if (T < s.until) return true;
      c.invuln = false; c.hp = c.maxHp * ATAKHAN_WAD.peaceful.hpRestore; c.mp = c.maxMp * ATAKHAN_WAD.peaceful.mpRestore; c.buffs = c.buffs.filter(b => !b.data?.atkStasis);
      w.events.push({ t: 'atakhan', ev: 'revive', u: c }); return false;
    });
  }
  private lock() {
    const s = this.score; this.side = s.top > s.bot ? 'top' : 'bot'; this.pos = this.pitOf(this.side);
    const total = s.top + s.bot; this.form = total >= ATAKHAN_GUESS.threshold ? 'ruinous' : 'voracious';
    this.log.push({ t: this.w.time, ev: 'lock', side: this.side, form: this.form, score: Math.round(total) });
    this.w.events.push({ t: 'atakhan', ev: 'lock', side: this.side, form: this.form, x: this.pos[0], z: this.pos[1] });
  }
  private spawn() {
    const w = this.w; const J = w.jungle; if (!J || !this.pos || !this.form) return; const W = ATAKHAN_WIKI; const [x, z] = this.pos;
    const ch = w.champions(); const avg = ch.length ? ch.reduce((a, o) => a + o.level, 0) / ch.length : 1; const k = (avg - 1) / 17;
    const rec: UnitRecord = { hp: lerp(W.hp, k), hpRegen: 0, ad: lerp(W.ad, k), armor: W.armor, mr: W.mr, moveSpeed: 0, range: W.range, attackSpeed: W.as, attackSpeedRatio: W.as, attackCastTime: W.windup / W.as, attackCastOffset: 0,
      gold: W.gold, xp: W.xp, radius: W.radius, healthBarHeight: 500, selectionHeight: 500, tags: 'Monster_Epic', globalGold: W.globalGold, xpRadius: ATAKHAN_GUESS.xpRadius };
    const kind = 'atakhan' as CampKind;
    const c: Camp = { def: { id: 'Atakhan', key: 'atakhan', zh: FORM_ZH[this.form], side: 300, kind, position: [x, z], icon: '', first: null, respawn: null, members: [] }, units: [], nextAt: null, up: true, aggroAt: -99, spawnedAt: w.time, type: this.form };
    const u = new Unit('monster', NEUTRAL, rec); u.sub = 'sru_atakhan'; u.name = FORM_ZH[this.form]; w.initStats(u); u.missileSpeed = 0; u.level = Math.max(1, Math.round(avg));
    u.x = u.px = x; u.z = u.pz = z; u.face = 0; u.ai = { camp: c, home: [x, z], homeFace: 0, atk: this.form };
    c.units.push(u); J.camps.push(c); w.units.push(u); this.unit = u; this.camp = c;
    w.events.push({ t: 'spawn', u }); w.events.push({ t: 'atakhan', ev: 'spawn', side: this.side!, form: this.form, u, x, z });
    this.log.push({ t: w.time, ev: 'spawn', side: this.side!, form: this.form, n: Math.round(u.maxHp) });
    J.log.push({ t: w.time, ev: 'spawn', camp: 'Atakhan', type: this.form });
  }

  // ---------------- 厄塔汗战斗 ----------------
  private lvlK(u: Unit) { return (u.level - 1) / 17; }
  private foesNear(x: number, z: number, r: number) { return this.w.units.filter(o => o.kind === 'champion' && o.alive && o.targetable && dhypot(o.x - x, o.z - z) <= r + o.gameplayRadius); }
  addFrail(t: Unit, n: number) {
    if (t.kind !== 'champion' || !t.alive) return; const F = ATAKHAN_WIKI.frail; const T = this.w.time; const f = t.ai.atkFrail;
    const cur = f && f.until > T ? f.n : 0; t.ai.atkFrail = { n: Math.min(F.max, cur + n * F.per), until: T + F.dur }; this.frailed.add(t); if (cur !== t.ai.atkFrail.n) this.w.champStats(t);
  }
  private stepBoss(u: Unit) {
    const w = this.w; const T = w.time; const W = ATAKHAN_WIKI; const ai = u.ai;
    if (u.buffs.length) u.buffs = u.buffs.filter(b => !CC.has(b.kind)); // 免疫控制（Wiki：除凝滞外）
    const fighting = !!u.target && !ai.returning;
    if (!fighting) { ai.cs = null; return; }
    if (!ai.cs) ai.cs = { bolt: T + W.bolt.first, form: 1e9, boltHits: 0, formHits: 0, pulse: T + W.frail.pulse };
    const s = ai.cs; const p = ai.home as [number, number];
    if (T >= s.pulse) { s.pulse += W.frail.pulse; for (const o of this.foesNear(p[0], p[1], W.ring.rMax)) this.addFrail(o, 1); }
    // 弹幕：施放后 0.5 秒起每 0.4375 秒一发，共 4 发；打离厄塔汗最近、800 内的敌方英雄（原版是朝最近目标方向的弹道，这里简化为直接命中，推测）
    if (T >= s.bolt) {
      const B = W.bolt; const end = s.bolt + B.delay + B.every * (B.n - 1) + 0.01; u.castLock = Math.max(u.castLock, end - T); u.windup = null;
      while (s.boltHits < B.n && T >= s.bolt + B.delay + B.every * s.boltHits) {
        s.boltHits++; const t = this.foesNear(u.x, u.z, B.range).sort((a, b) => dhypot(a.x - u.x, a.z - u.z) - dhypot(b.x - u.x, b.z - u.z) || a.id - b.id)[0];
        if (t) { w.damage(u, t, lerp(B.dmg, this.lvlK(u)) + B.curPct * t.hp, 'magic'); this.addFrail(t, B.stacks); w.events.push({ t: 'atakhan', ev: 'bolt', u, target: t }); }
      }
      if (s.boltHits >= B.n) { s.boltHits = 0; if (s.form > 1e8) s.form = end + W.formAfterBolt; s.bolt = 1e9; }
    }
    if (T >= s.form) {
      const ru = this.form === 'ruinous'; const R = W.ring, A = W.aura; const dur = ru ? R.delay + R.dur : A.delay + A.dur; const end = s.form + dur;
      u.castLock = Math.max(u.castLock, end - T); u.windup = null;
      if (ru) while (s.formHits < R.n && T >= s.form + R.delay + (R.dur / R.n) * (s.formHits + 1)) { // 灭尽：8 道收缩的圆环，900 → 225，宽 150
        const r = R.rMax - (R.rMax - R.rMin) * s.formHits / (R.n - 1); s.formHits++;
        for (const o of this.foesNear(p[0], p[1], r + R.width / 2)) { const d = dhypot(o.x - p[0], o.z - p[1]); if (d + o.gameplayRadius < r - R.width / 2) continue; w.damage(u, o, lerp(R.dmg, this.lvlK(u)) + R.curPct * o.hp, 'magic'); this.addFrail(o, R.stacks); }
        w.events.push({ t: 'atakhan', ev: 'ring', u, r });
      }
      else while (s.formHits < A.dur / A.every && T >= s.form + A.delay + A.every * s.formHits) { // 渴血：600 内最近 4 人，每 0.5 秒，按已损生命，治疗 75%
        s.formHits++; const ts = this.foesNear(u.x, u.z, A.radius).sort((a, b) => dhypot(a.x - u.x, a.z - u.z) - dhypot(b.x - u.x, b.z - u.z) || a.id - b.id).slice(0, A.targets);
        let dealt = 0; for (const o of ts) { dealt += w.damage(u, o, lerp(A.dmg, this.lvlK(u)) + A.missPct * (o.maxHp - o.hp), 'magic'); this.addFrail(o, A.stacks); }
        if (dealt > 0 && u.alive) u.hp = Math.min(u.maxHp, u.hp + dealt * A.heal);
        w.events.push({ t: 'atakhan', ev: 'aura', u, r: A.radius });
      }
      if (T >= end) { s.formHits = 0; s.bolt = end + W.boltAfterForm; s.form = s.form + W.formCd; if (s.form < s.bolt + W.bolt.delay + W.bolt.every * (W.bolt.n - 1)) s.form = s.bolt + W.bolt.delay + W.bolt.every * (W.bolt.n - 1) + W.formAfterBolt; }
    }
  }
  /** World.attackHit：厄塔汗普攻 +3% 当前生命（渴血另 +3% 已损生命）物理伤害，1 层脆弱 */
  onAttackHit(u: Unit, t: Unit) {
    if (u !== this.unit || !t.alive) return; const W = ATAKHAN_WIKI;
    let extra = W.atkCurPct * t.hp; if (this.form === 'voracious') extra += W.voraciousAtkMissPct * (t.maxHp - t.hp);
    if (extra > 0) this.w.damage(u, t, extra, 'physical', false, { proc: true }); if (t.alive) this.addFrail(t, 1);
  }
  /** World.kill 野怪分支、jungle.onKill 之后：击杀奖励 */
  onMonsterKill(t: Unit, src: Unit | null) {
    if (t !== this.unit) return; const w = this.w; const T = w.time;
    let killer: Unit | null = src?.kind === 'champion' ? src : null;
    if (!killer) { let best = -1; for (const [o, at] of t.damagers) if (o.kind === 'champion' && T - at < 6 && at > best) { best = at; killer = o; } }
    for (const c of [...this.frailed]) { c.ai.atkFrail = undefined; if (c.alive) w.champStats(c); } this.frailed.clear(); // 死亡时移除全部脆弱
    const team = killer?.team ?? null; this.slainBy = team;
    this.log.push({ t: T, ev: 'slain', team: team ?? undefined, form: this.form!, who: killer?.name });
    w.events.push({ t: 'atakhan', ev: 'slain', team: team ?? undefined, form: this.form!, u: t, who: killer, x: t.x, z: t.z });
    if (!team) return;
    if (killer) killer.cs += ATAKHAN_WIKI.cs - 1; // 补刀 4（jungle.onKill 已给 1）
    const mates = w.champions(team);
    if (this.form === 'voracious') { // 渴血：伪造生命（150 秒一次性免死）+ 永久参与击杀 +25 金
      this.peaceful[team] = true; for (const m of mates) m.ai.atkFalseLife = T + ATAKHAN_WAD.peaceful.buffDur;
    } else { // 灭尽：杀戮之冠（史诗野怪奖励 +25%）+ 6 血花瓣 + 坑边 6 普通 6 大玫瑰
      this.crown[team] = true; this.addPetals(team, ATAKHAN_WIKI.ruinousPetals);
      const [n1, n2] = ATAKHAN_WIKI.ruinousRoses; const p = this.pos!;
      for (let i = 0; i < n1 + n2; i++) this.spawnRose(p[0], p[1], i >= n1, ATAKHAN_GUESS.pitRMax / 2, ATAKHAN_GUESS.pitRMin / 2, 'ruinous');
    }
    for (const m of mates) w.champStats(m);
  }

  // ---------------- 渴血：伪造生命 ----------------
  /** World.damage 扣血后 hp ≤ 0 时调用：true = 这次免死（凝滞 15 秒，2 秒后回泉水，结束回满） */
  saveFromDeath(t: Unit, src: Unit | null): boolean {
    const w = this.w; const T = w.time; if (t.kind !== 'champion' || !(t.ai.atkFalseLife > T)) return false;
    t.ai.atkFalseLife = 0; t.hp = 1; t.invuln = true; t.target = null; t.windup = null; t.path = []; t.dest = null; t.dash = null; t.pending = null;
    const P = ATAKHAN_WAD.peaceful; t.buffs.push({ kind: 'stun', until: T + P.stasis, amount: 0, data: { atkStasis: true } });
    this.saved.push({ u: t, blinkAt: T + ATAKHAN_WIKI.stasisBlink, until: T + P.stasis, blinked: false });
    let killer: Unit | null = src?.kind === 'champion' && src.team !== t.team ? src : null;
    if (!killer) { let best = -1; for (const [o, at] of t.damagers) if (o.kind === 'champion' && o.team !== t.team && T - at < 10 && at > best) { best = at; killer = o; } }
    if (killer) { w.grantGold(killer, P.triggerGold, t.x, t.z); this.addPetals(killer.team, P.petal); }
    this.log.push({ t: T, ev: 'falseLife', team: t.team, who: t.name });
    w.events.push({ t: 'atakhan', ev: 'falseLife', u: t, who: killer });
    return true;
  }

  // ---------------- 血玫瑰 / 血花瓣 ----------------
  private spawnRose(x: number, z: number, large: boolean, rMax: number, rMin: number, why: string) {
    const w = this.w; if (!w.jungle) return; let px = x, pz = z, ok = false;
    for (let i = 0; i < 8 && !ok; i++) { const a = w.rng.next() * Math.PI * 2, r = rMin + w.rng.next() * (rMax - rMin); px = x + dcos(a) * r; pz = z + dsin(a) * r; ok = w.nav.walkable(px, pz); }
    if (!ok) { if (!w.nav.walkable(x, z)) return; px = x; pz = z; }
    const rec: UnitRecord = { hp: 1, hpRegen: 0, ad: 0, armor: 0, mr: 0, moveSpeed: 0, range: 0, attackSpeed: 0.625, attackSpeedRatio: 0.625, attackCastTime: null, attackCastOffset: 0, gold: 0, xp: 0, radius: large ? 60 : 40, healthBarHeight: 60, selectionHeight: 60, tags: 'Plant', xpRadius: -1 };
    const u = new Unit('monster', NEUTRAL, rec); u.sub = large ? 'sru_bloodrose_large' : 'sru_bloodrose'; u.name = '血玫瑰'; w.initStats(u); u.missileSpeed = 0;
    u.x = u.px = px; u.z = u.pz = pz; u.invuln = true; u.ai = { rose: true, large, grownAt: w.time + ATAKHAN_WIKI.roseBud, why };
    w.units.push(u); this.roses.push(u); w.events.push({ t: 'spawn', u }); w.events.push({ t: 'atakhan', ev: 'rose', u, x: px, z: pz });
  }
  /** World.kill：玫瑰被打掉 → 打掉它的队伍得血花瓣（普通 1 / 大 3） */
  onRoseKill(t: Unit, src: Unit | null) {
    const team = src && (src.team === 100 || src.team === 200) ? src.team : null; if (!team) return;
    const n = t.ai.large ? ATAKHAN_WIKI.roseLarge : ATAKHAN_WIKI.roseSmall; this.addPetals(team, n);
    this.log.push({ t: this.w.time, ev: 'harvest', team, n, who: src?.name });
    this.w.events.push({ t: 'atakhan', ev: 'harvest', team, u: t, who: src, n, x: t.x, z: t.z });
  }
  addPetals(team: Team, n: number) {
    const w = this.w; const before = this.petals[team]; this.petals[team] += n;
    for (const c of w.champions(team)) { w.addXp(c, ATAKHAN_WAD.rose.xpPer * n); c.ai.atkPetalXp = (c.ai.atkPetalXp ?? 0) + ATAKHAN_WAD.rose.xpPer * n; w.champStats(c); }
    void before;
  }
  /** 第 i 层（从 0 起）的适应之力：1 → 0.333 线性，第 34 层起最低（线性插值推测） */
  petalAf(n: number) { const W = ATAKHAN_WIKI; let s = 0; for (let i = 0; i < n; i++) s += lerp(W.petalAf, i / W.petalAfMinAt); return s; }

  // ---------------- 属性（World.champStats 末尾，jungle.statMods 之后） ----------------
  statMods(u: Unit) {
    const T = this.w.time; const f = u.ai.atkFrail; if (f && f.until > T) { u.armor -= f.n; u.mr -= f.n; }
    const n = this.petals[u.team]; if (n > 0) {
      const af = this.petalAf(n); const bonusAd = u.ad - u.baseAd;
      const adaptAd = bonusAd > u.ap || (bonusAd === u.ap && ((u.def?.dd as any)?.info?.attack ?? 0) >= ((u.def?.dd as any)?.info?.magic ?? 0));
      if (adaptAd) u.ad += af * ATAKHAN_WIKI.afAd; else u.ap += af;
    }
    if (this.crown[u.team] && this.w.jungle) { // 杀戮之冠：元素龙层数 / 男爵之手效果 +25%（龙魂 / 远古龙 / 幼虫 / 先锋没做）
      const k = ATAKHAN_WAD.bloody.epicBonus; const st = this.w.jungle.stacks(u.team); const S = DRAGON_WAD.stack;
      if (st.fire) { const m = S.fire.adApPct * st.fire; u.ad += u.ad / (1 + m) * m * k; u.ap += u.ap / (1 + m) * m * k; }
      if (st.earth) { const m = S.earth.defPct * st.earth; u.armor += u.armor / (1 + m) * m * k; u.mr += u.mr / (1 + m) * m * k; }
      if (st.air) { const m = S.air.msPct * st.air; u.ms += u.ms / (1 + m) * m * k; }
      if (st.hextech) { u.abilityHaste += S.hextech.ah * st.hextech * k; u.as += u.asRatio * S.hextech.as * st.hextech * k; }
      if (st.chemtech) u.healShieldPower += S.chemtech.hsp * st.chemtech * k;
      const b = u.buffs.find(x => x.kind === 'monster' && x.data?.type === 'baron'); if (b) { u.ad += (b.data.ad ?? 0) * k; u.ap += (b.data.ap ?? 0) * k; }
    }
  }

  // ---------------- 电脑：摘玫瑰 ----------------
  botHarvest(u: Unit): boolean {
    const w = this.w; if (u.ai.obj || !u.alive) return false; const G = ATAKHAN_GUESS;
    if (u.target?.ai?.rose && u.target.alive && u.target.targetable) return true;
    const r = this.roses.filter(o => o.alive && o.targetable && dhypot(o.x - u.x, o.z - u.z) < G.botRose).sort((a, b) => dhypot(a.x - u.x, a.z - u.z) - dhypot(b.x - u.x, b.z - u.z) || a.id - b.id)[0];
    if (!r) return false;
    if (w.units.some(o => o.kind === 'champion' && o.alive && o.team !== u.team && w.isVisibleTo(o, u.team) && dhypot(o.x - u.x, o.z - u.z) < G.botSafe)) return false;
    w.cmdAttack(u, r); return true;
  }
}
