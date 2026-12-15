/**
 * 游戏逻辑层 · 数据驱动技能框架。技能定义全部来自 config/spells.json（kind/target/on/vfx），数值引用 CDragon DataValues，
 * 冷却 / 耗蓝取 Data Dragon。新英雄只需在 spells.json 配数据，不改这里。
 */
import { type SpellCfg, type SpellOn, type SpellRule, type Slot, SLOTS, val } from './data';
import { type World, type Unit, type Vec, type SpellState } from './world';
import { datan2, dcos, dhypot, dsin } from './dmath';
import { dashRule, halfWallDest, wallFrontDest } from './dashTerrain'; // 空气墙修复 #3（只峡谷）
import ammoJson from '../../../config/b10_ammo.json'; // gameplay1 B10：充能技能（wad mMaxAmmo / mAmmoRechargeTime）
const AMMO = ammoJson as unknown as Record<string, Partial<Record<Slot, { maxAmmo: number[]; recharge: number[] }>>>; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export interface CastTarget { x: number; z: number; unit?: Unit | null }
interface Ctx { rule: SpellRule | undefined; rank: number; /** gameplay1 B10 叠层：本次施放第一次命中回调 */ onFirstHit?: (t: Unit) => void; /** gameplay1 B10 多次打击的伤害倍率 */ dmgMul?: number; /** gameplay1 B10 击杀重置 */ resetOnKill?: boolean; inner?: boolean; dist?: number; hitIndex?: number; champHits?: number; slot: Slot; rep?: boolean }

export function spellInfo(u: Unit, slot: Slot) {
  const i = SLOTS.indexOf(slot); const def = u.def!; const cfg = def.spells[slot]; const rule = def.rules.spells[slot]; const s = u.spells[i]; const dd = def.dd.spells[i];
  const rank = Math.max(1, s.rank);
  const range = cfg ? val(cfg.range ?? 'castRange', rule, rank, dd?.range?.[rank - 1] ?? 600) : 0;
  const cost = dd?.cost?.[rank - 1] ?? 0;
  // 大乱斗：若本技能有 {f9c2333e}.ARAM 冷却覆盖（已由 applyAramChampDef 合并），优先用规则冷却，避免被 Data Dragon 盖掉。
  // 写死在 spells.json 且本条没有冷却覆盖的（凯特琳 Q=10、提莫 R=20）保持原样。
  let cd: number;
  if (rule?.cooldownFromAramOverride && rule.cooldown) cd = rule.cooldown[Math.min(rank, rule.cooldown.length - 1)] ?? 8;
  else if (cfg?.cooldown !== undefined) cd = val(cfg.cooldown, rule, rank, 8);
  else cd = dd?.cooldown?.[rank - 1] ?? (rule?.cooldown?.[rank] || 8);
  const ah = (u.abilityHaste || 0) + (slot === 'R' ? (u.ultHaste || 0) : (u.basicHaste || 0)) + (u.immobileHaste && immobilizes(cfg) ? u.immobileHaste : 0); if (ah) cd = cd * 100 / (100 + ah); // gap 装备 #1：技能急速，公式 CD×100/(100+AH)，非 wad 读数；只改 spellInfo，不进 go
  return { i, cfg, rule, s, rank, range: range > 20000 ? 25000 : range, cost, cd, castTime: Math.min(1, rule?.castTime ?? 0.25) };
}
/** gameplay1 B1 帝国指令：技能配置里（含 also / alt / 再按段）有 stun / root / knockup 即算「带定身效果」（推测，未核实：原版按技能标签判定，wad 里没有逐技能列表） */
const IMMO = new WeakMap<object, boolean>();
function immobilizes(cfg: SpellCfg | undefined): boolean {
  if (!cfg) return false; const c = IMMO.get(cfg); if (c !== undefined) return c;
  const walk = (o: any, d: number): boolean => { if (!o || typeof o !== 'object' || d > 6) return false; if (o.type === 'stun' || o.type === 'root' || o.type === 'knockup') return true; for (const k in o) if (k !== 'vfx' && walk(o[k], d + 1)) return true; return false; };
  const r = walk(cfg, 0); IMMO.set(cfg, r); return r;
}
/** gameplay1 B10：充能配置（没有返回 null）。数组下标 = 技能等级 */
function ammoOf(u: Unit, slot: Slot) {
  const a = u.def ? AMMO[u.def.id]?.[slot] : undefined; if (!a) return null; const r = Math.max(1, u.spells[SLOTS.indexOf(slot)].rank);
  const ah = (u.abilityHaste || 0) + (slot === 'R' ? (u.ultHaste || 0) : (u.basicHaste || 0)) + (u.immobileHaste && u.def && immobilizes(u.def.spells[slot]) ? u.immobileHaste : 0);
  return { max: a.maxAmmo[Math.min(r, a.maxAmmo.length - 1)], rech: a.recharge[Math.min(r, a.recharge.length - 1)] * 100 / (100 + ah) };
}
/** gameplay1 B10：每拍更新充能层数（world 在冷却递减后调用）。没有充能配置的技能不碰 */
export function stepAmmo(w: World, u: Unit) {
  for (let i = 0; i < 4; i++) { const s = u.spells[i]; if (!s.on) continue; stepToggle(w, u, SLOTS[i], s); } // gameplay1 B10 开关技
  for (let i = 0; i < 4; i++) { const s = u.spells[i]; if (s.mcLeft && s.mcLeft > 0 && w.time > (s.mcUntil ?? 0)) { s.mcLeft = 0; const cd = spellInfo(u, SLOTS[i]).cd; s.cd = Math.max(s.cd, cd); s.maxCd = cd; } } // gameplay1 B10 多段施放窗口结束：进完整冷却
  if (!u.def || !AMMO[u.def.id]) return;
  for (let i = 0; i < 4; i++) {
    const slot = SLOTS[i]; const s = u.spells[i]; if (s.rank <= 0) continue; const a = ammoOf(u, slot); if (!a) continue;
    if (s.maxAmmo === undefined) { s.maxAmmo = a.max; s.ammo = a.max; s.rechargeAt = null; }
    else if (a.max !== s.maxAmmo) { s.ammo = Math.max(0, (s.ammo ?? 0) + a.max - s.maxAmmo); s.maxAmmo = a.max; }
    if ((s.ammo ?? 0) >= a.max) { s.ammo = a.max; s.rechargeAt = null; continue; }
    if (s.rechargeAt === null || s.rechargeAt === undefined) { s.rechargeAt = w.time + a.rech; s.rechargeT = a.rech; }
    if (w.time >= s.rechargeAt) { s.ammo = (s.ammo ?? 0) + 1; s.rechargeAt = s.ammo < a.max ? w.time + a.rech : null; s.rechargeT = a.rech; }
  }
}
function toggleOff(w: World, u: Unit, slot: Slot, s: SpellState) { s.on = false; const cd = spellInfo(u, slot).cd; s.cd = Math.max(s.cd, cd); s.maxCd = cd; w.events.push({ t: 'passive', u, key: `${u.def?.id}.${slot}.toggle`, on: false }); }
function stepToggle(w: World, u: Unit, slot: Slot, s: SpellState) {
  const info = spellInfo(u, slot); const cfg = info.cfg; const tg = cfg?.toggle;
  if (!cfg || !tg) return; // on 也被换形态（金克丝 Q）用，非开关技不碰
  if (!u.alive || (u.respawnAt ?? 0) > (s.onAt ?? 0)) { s.on = false; return; }
  if (!u.controlled && tg.offRange !== undefined && !w.units.some(o => o.alive && o.kind === 'champion' && o.team !== u.team && dhypot(o.x - u.x, o.z - u.z) <= tg.offRange!)) { toggleOff(w, u, slot, s); return; }
  const iv = val(tg.interval, info.rule, info.rank, 1);
  while (s.on && w.time >= (s.nextTick ?? 0)) {
    if (w.time > (s.onAt ?? 0) + 1e-6) { if (u.mp < info.cost * iv) { toggleOff(w, u, slot, s); break; } u.mp -= info.cost * iv; }
    execute(w, u, cfg, { rule: info.rule, rank: info.rank, slot, rep: true }, { x: u.x, z: u.z, unit: null }, info.range);
    s.nextTick = (s.nextTick ?? w.time) + iv;
  }
}
const mcActive = (w: World, s: SpellState) => !!s.mcLeft && s.mcLeft > 0 && w.time <= (s.mcUntil ?? 0); // gameplay1 B10 多段施放窗口内再放免费
export function canCast(w: World, u: Unit, slot: Slot) {
  const { cfg, s, cost } = spellInfo(u, slot); if (s.maxAmmo !== undefined && (s.ammo ?? 0) <= 0) return false; /* gameplay1 B10 充能 */ if (cfg?.passiveOnly) return false; /* gameplay1 B10 纯被动 */ if (cfg?.needStacks && ((s.stk ?? 0) < Math.round(val(cfg.needStacks.count, spellInfo(u, slot).rule, Math.max(1, s.rank), 4)) || w.time > (s.stkUntil ?? 0))) return false; /* gameplay1 B10 满层（艾希 Q） */ if (cfg?.hpCost && u.hp <= u.maxHp * val(cfg.hpCost.min, spellInfo(u, slot).rule, Math.max(1, s.rank), 0.05)) return false; /* gameplay1 B10 生命消耗（索拉卡 W） */ if (cfg?.toggle && s.on) return false; /* gameplay1 B10 开关技开着时 AI 不再按 */ return !!cfg && u.alive && s.rank > 0 && s.cd <= 0 && (u.mp >= cost || mcActive(w, s) || !!cfg?.swap) && !u.stunned && !u.silenced && u.castLock <= 0 && !u.dash && !w.winner;
}
/** 施放：单位目标超出射程时先走近（pending），其余类型在射程内钳制。返回 true=已施放 / 'move'=走近中 / false=不能放 */
export function tryCast(w: World, u: Unit, slot: Slot, tgt: CastTarget): boolean | 'move' {
  // 再按引爆（拉克丝 E）：冷却已在第一次走，不重新扣蓝/CD；引爆时刻再判定圈内目标
  if (u.recast && u.recast.slot === slot && w.time <= u.recast.until) { const go = u.recast.go; u.recast = null; go(); return true; }
  { const ti = spellInfo(u, slot); const ts = ti.s; if (ti.cfg?.toggle && ts.on) { toggleOff(w, u, slot, ts); return true; } } // gameplay1 B10 开关技：开着时再按 = 关闭（不看冷却 / 蓝）
  if (!canCast(w, u, slot)) return false;
  const info = spellInfo(u, slot); const cfg = info.cfg!;
  if (cfg.target === 'unit') {
    const t = tgt.unit; if (!t || !t.alive || t.team === u.team || t.isStructure || (cfg.unitTypes === 'champion' && t.kind !== 'champion') || !w.isVisibleTo(t, u.team)) return false;
    if (cfg.needsAirborne && !t.buffs.some(b => b.kind === 'knockup' && b.until > w.time)) return false; // gameplay1 B10：亚索 R 只能对击飞中的英雄
    if (dhypot(t.x - u.x, t.z - u.z) > info.range + t.gameplayRadius) { u.pending = { slot, unit: t }; u.target = null; return 'move'; }
  }
  commit(w, u, slot, tgt); return true;
}
/** 走近完成后由 world 回调 */
export function checkPending(w: World, u: Unit) {
  const p = u.pending; if (!p) return; const info = spellInfo(u, p.slot);
  if (!canCast(w, u, p.slot) || !w.isVisibleTo(p.unit, u.team)) { u.pending = null; return; } // audit_3 P1-5：丢视野断开
  if (dhypot(p.unit.x - u.x, p.unit.z - u.z) <= info.range + p.unit.gameplayRadius) { u.pending = null; u.path = []; commit(w, u, p.slot, { x: p.unit.x, z: p.unit.z, unit: p.unit }); }
}
function commit(w: World, u: Unit, slot: Slot, tgt: CastTarget) {
  const info = spellInfo(u, slot); const { s, cfg, rule, rank } = info;
  s.cd = info.cd; s.maxCd = info.cd; u.mp -= info.cost;
  if (s.maxAmmo !== undefined) { // gameplay1 B10 充能：扣一层；没层了冷却显示到下一层（界面沿用 cd/maxCd，不改界面）
    s.ammo = Math.max(0, (s.ammo ?? 0) - 1); const a = ammoOf(u, slot);
    if (a && (s.rechargeAt === null || s.rechargeAt === undefined)) { s.rechargeAt = w.time + a.rech; s.rechargeT = a.rech; }
    if (s.ammo <= 0 && s.rechargeAt) { s.cd = Math.max(s.cd, s.rechargeAt - w.time); s.maxCd = s.rechargeT ?? s.cd; }
  }
  if (cfg!.hpCost) { const h0 = u.hp; u.hp = Math.max(1, u.hp - u.maxHp * val(cfg!.hpCost.pct, rule, rank, 0.1)); if (u.hp < h0) w.events.push({ t: 'passive', u, key: `${u.def?.id}.${slot}.hpCost`, amount: h0 - u.hp }); } // gameplay1 B10 索拉卡 W
  if (cfg!.needStacks) { s.stk = 0; s.buffUntil = w.time + val(cfg!.needStacks.duration, rule, rank, 4); } // gameplay1 B10 艾希 Q
  if (cfg!.multiCast) { // gameplay1 B10 多段施放（阿狸 R：RMaxCasts / RRecastWindow / RDashCooldown，wad）
    const mc = cfg!.multiCast;
    if (mcActive(w, s)) { u.mp += info.cost; s.mcLeft = (s.mcLeft ?? 1) - 1; } else { s.mcLeft = Math.max(0, Math.round(val(mc.count, rule, rank, 1)) - 1); s.mcUntil = w.time + val(mc.window, rule, rank, 10); }
    if ((s.mcLeft ?? 0) > 0) { s.cd = val(mc.gap, rule, rank, 1); s.maxCd = s.cd; } else { s.cd = info.cd; s.maxCd = info.cd; }
  }
  w.cancelWindup(u); u.path = []; u.dest = null; // audit_3 P1-1
  if (cfg!.kind !== 'buff') u.face = datan2(tgt.x - u.x, tgt.z - u.z);
  u.castLock = cfg!.lock !== undefined ? Math.max(info.castTime, val(cfg!.lock, rule, rank, 0)) : info.castTime; w.events.push({ t: 'anim', u, clip: slot, speed: 1 }); w.items?.onCast(u, slot); w.jungle?.onCast(w, u, slot); /* gameplay1 R1 云端龙魂（只峡谷） */ w.items?.onSpellCost(u, info.cost); // gap 装备 #3 咒刃；#4 实现器额外法力（挂钩，不进 go）
  if (cfg!.swap) { u.mp += info.cost; s.on = !s.on; w.events.push({ t: 'passive', u, key: `${u.def?.id}.${slot}.swap`, on: s.on }); return; } // gameplay1 B10 换枪（金克丝 Q）
  if (cfg!.toggle) { s.on = true; s.onAt = w.time; s.nextTick = w.time + info.castTime; s.cd = 0; w.events.push({ t: 'passive', u, key: `${u.def?.id}.${slot}.toggle`, on: true }); return; } // gameplay1 B10 开关技：打开（第一秒的蓝已在上面扣）
  const unit = tgt.unit ?? null;
  let ecfg = cfg!; let erange = info.range; let onFirstHit: Ctx['onFirstHit'];
  if (cfg!.stacked) { // gameplay1 B10 叠层变形（亚索 Q：满层放旋风，否则命中叠层）
    const st = cfg!.stacked; const n = Math.max(1, Math.round(val(st.count, rule, rank, 2)));
    if ((s.stk ?? 0) > 0 && w.time > (s.stkUntil ?? 0)) s.stk = 0;
    if ((s.stk ?? 0) >= n) { s.stk = 0; ecfg = st.alt; erange = val(st.alt.range ?? 'castRange', rule, rank, info.range); w.events.push({ t: 'passive', u, key: `${u.def?.id}.${slot}.alt` }); }
    else onFirstHit = () => { s.stk = Math.min(n, (s.stk ?? 0) + 1); s.stkUntil = w.time + val(st.duration, rule, rank, 6); };
  }
  w.later(info.castTime, () => { if (u.alive) execute(w, u, ecfg, { rule, rank, slot, onFirstHit, resetOnKill: ecfg.resetOnKill }, { x: unit?.alive ? unit.x : tgt.x, z: unit?.alive ? unit.z : tgt.z, unit }, erange); });
}
const clampTo = (u: Unit, x: number, z: number, r: number): Vec => { const dx = x - u.x, dz = z - u.z, d = dhypot(dx, dz); return d <= r || d < 1 ? [x, z] : [u.x + dx / d * r, u.z + dz / d * r]; };

export function execute(w: World, u: Unit, cfg: SpellCfg, ctx: Ctx, tgt: CastTarget, range: number) {
  const V = (v: any, d = 0) => val(v, ctx.rule, ctx.rank, d);
  /** audit_3 P1-3（策划拍板，LoL Wiki）：原版 mLineWidth 是半宽 → width: 'lineWidth' 传全宽 2×；手写数字（赵信 W 100、亚索 StabWidth 等）已是全宽，不动 */
  const LW = (v: any, d: number) => (v === 'lineWidth' ? 2 * V(v, d / 2) : V(v, d));
  const vfx = cfg.vfx ?? {};
  const fx = (k: string, x: number, z: number, extra: object = {}) => { if (vfx[k]) w.events.push({ t: 'vfx', s: vfx[k], x, z, ...extra }); };
  if (cfg.range !== undefined) range = Math.min(V(cfg.range, range), 25000);
  // M4 扩展：self（同时作用到施法者）/ also（同时再放一个）/ repeat（重复 count 次）。旧 5 人不配这些字段，不走这里
  if (!ctx.rep) {
    if (cfg.self) applyOn(w, u, cfg.self, u, ctx, true);
    if (cfg.also?.tether) { // gameplay1 B10 莫甘娜 R：施放时圈内的英雄被拴住，ChainDuration 后仍在拴绳距离内才吃第二段（距离 1050 推测，未核实）
      const a = cfg.also; const tr = V(a.tether!.range, 1050); const held = w.enemiesNear(u.team, u.x, u.z, V(cfg.radius, 600)).filter(t => t.kind === 'champion');
      w.later(V(a.delay, 3), () => { if (!u.alive) return; for (const t of held) { const ok = t.alive && dhypot(t.x - u.x, t.z - u.z) <= tr; w.events.push({ t: 'passive', u, key: `${u.def?.id}.${ctx.slot}.tether`, target: t, on: ok }); if (ok) { applyOn(w, u, a.on, t, ctx); fx('hit', t.x, t.z); } } });
    } else
    if (cfg.also) { if (cfg.also.delay && cfg.also.kind !== 'area') { const a = cfg.also; const kx = tgt.x - u.x, kz = tgt.z - u.z, kl = dhypot(kx, kz) || 1; w.later(a.delay!, () => { if (u.alive) execute(w, u, a, ctx, a.keepDir ? { ...tgt, x: u.x + kx / kl * 1000, z: u.z + kz / kl * 1000 } : tgt, range); }); } else execute(w, u, cfg.also, ctx, tgt, range); } // gameplay1 B10：非区域类的 also 支持 delay（瑟庄妮 W 第二段）；区域类仍由 area 自己处理 delay（莫甘娜 R 不变）
    if (cfg.repeat) {
      const n = Math.max(1, Math.round(V(cfg.repeat.count, 1))); const iv = V(cfg.repeat.interval, 0.5); const ox = tgt.x - u.x, oz = tgt.z - u.z; const fixed = cfg.target === 'location';
      const persist = !!cfg.persistAfterDeath;
      for (let i = 0; i < n; i++) { const run = () => { if (persist || u.alive) execute(w, u, cfg, { ...ctx, rep: true }, fixed ? tgt : { x: u.x + ox, z: u.z + oz, unit: tgt.unit }, range); }; if (i === 0) run(); else w.later(i * iv, run); }
      return;
    }
  }
  switch (cfg.kind) {
    case 'projectile': {
      const speed = cfg.speed !== undefined ? V(cfg.speed, 1800) : (ctx.rule?.missileSpeed || 1800); const pv = vfx.projectile;
      let firstHit = !!ctx.onFirstHit; // gameplay1 B10 叠层（亚索 Q）
      let marked = false; const mr = cfg.markRecast; // gameplay1 B10 李青 Q1 标记→Q2
      const mark = (t: Unit) => { if (!mr || marked || t.isStructure || !t.alive) return; marked = true;
        const go = () => { if (!u.alive || !t.alive) return; const dsp = V(mr.dashSpeed, 1350); const dx = t.x - u.x, dz = t.z - u.z, d = dhypot(dx, dz) || 1; const k = Math.max(0, d - t.radius - u.radius) / d; const nx = u.x + dx * k, nz = u.z + dz * k;
          if (w.nav.walkable(nx, nz)) u.dash = { tx: nx, tz: nz, speed: dsp, ...(w.classic ? { free: true } : {}) };
          // 空气墙修复 #3（只峡谷）：李青 Q2 越墙（Wiki），直线飞
          w.events.push({ t: 'anim', u, clip: ctx.slot, speed: 1 }); // 再按也算一次施放（李青被动疾风骤雨按施放触发）
          w.later(d * k / dsp, () => { if (u.alive && t.alive) { applyOn(w, u, mr.on, t, ctx); fx('hit', t.x, t.z); } }); };
        u.recast = { slot: ctx.slot, until: w.time + V(mr.window, 3), x: t.x, z: t.z, radius: 25000, go }; }; // radius 取大：AI 标记后即再按（简化）
      const hit = (t: Unit, p: { hitIndex: number; travelled?: number }) => { if (firstHit && !t.isStructure) { firstHit = false; ctx.onFirstHit!(t); } mark(t); applyOn(w, u, cfg.on, t, { ...ctx, hitIndex: p.hitIndex, dist: dhypot(t.x - u.x, t.z - u.z) }); fx('hit', t.x, t.z); w.passives?.onSpellLand(u, ctx.slot, t.x, t.z); }; // gap 被动：只读落点（卡特琳娜 Q 无弹跳，第一次命中即匕首落点）
      if (cfg.target === 'unit') { if (tgt.unit?.alive) w.spawnProjectile({ owner: u, homing: tgt.unit, speed, vfx: pv, onHit: t => hit(t, { hitIndex: 0 }) }); }
      else if (cfg.target === 'nearestEnemy') {
        const c = w.enemiesNear(u.team, u.x, u.z, range).filter(e => w.isVisibleTo(e, u.team)).sort((a, b) => (a.kind === 'champion' ? 0 : 1e5) + dhypot(a.x - u.x, a.z - u.z) - ((b.kind === 'champion' ? 0 : 1e5) + dhypot(b.x - u.x, b.z - u.z)))[0];
        if (c) w.spawnProjectile({ owner: u, homing: c, speed, vfx: pv, onHit: t => hit(t, { hitIndex: 0 }) });
      } else if (cfg.target === 'location') {
        const dest = clampTo(u, tgt.x, tgt.z, range);
        w.spawnProjectile({ owner: u, dest, speed, vfx: pv, onHit: () => {}, onEnd: (x, z) => { applyArea(w, u, cfg.on, x, z, ctx); fx('hit', x, z); } });
      } else {
        let dx = tgt.x - u.x, dz = tgt.z - u.z; const d = dhypot(dx, dz) || 1; dx /= d; dz /= d;
        if (vfx.cone) w.events.push({ t: 'cone', s: vfx.cone, x: u.x, z: u.z, face: datan2(dx, dz), angle: 2 * Math.atan2(LW(cfg.width, 80) / 2, range), range }); // round3：直线型 also（瑟庄妮 W 第二段）沿用锥形鞭打特效，角度按线宽/射程折算
        w.spawnProjectile({ owner: u, dx, dz, speed, maxDist: range, width: LW(cfg.width, 80), stopAt: cfg.pierce ? 'none' : cfg.stopAt ?? 'any', vfx: pv, onHit: (t, p) => hit(t, p),
          onEnd: cfg.returns && cfg.on?.damage ? (ex, ez) => { // gameplay1 B10：折返（阿狸 Q）：从最远点飞回施法者当前位置，路径上的敌人再吃一次（回程真伤，非 wad 读数：LoL Wiki Orb of Deception）；回程不追踪移动（简化）
            const on2 = { ...cfg.on, damage: { ...cfg.on!.damage!, type: cfg.returns!.type } }; let rx = u.x - ex, rz = u.z - ez; const rd = dhypot(rx, rz) || 1; rx /= rd; rz /= rd;
            w.spawnProjectile({ owner: u, x: ex, z: ez, dx: rx, dz: rz, speed, maxDist: rd, width: LW(cfg.width, 80), stopAt: 'none', vfx: pv, onHit: (t, p) => { applyOn(w, u, on2, t, { ...ctx, hitIndex: p.hitIndex, dist: dhypot(t.x - u.x, t.z - u.z) }); fx('hit', t.x, t.z); } });
          } : undefined });
      }
      break;
    }
    case 'volley': {
      const n = Math.max(1, Math.round(V(cfg.count, 7))); const ang = (cfg.angleStep !== undefined ? Math.max(0, n - 1) * cfg.angleStep : V(cfg.angle, 40) * (cfg.angleScale ?? 1)) * Math.PI / 180; const base = datan2(tgt.x - u.x, tgt.z - u.z); // round3 P2（spec §10-17）：volley 配了 angleStep（每两支箭的固定间隔，度）时，扇面全角 = (箭数 − 1) × angleStep，随等级（箭数）变宽；否则沿用 angle const base = datan2(tgt.x - u.x, tgt.z - u.z);
      const shared = new Set<Unit>(); const speed = cfg.speed !== undefined ? V(cfg.speed, 1500) : (ctx.rule?.missileSpeed || 1500);
      for (let i = 0; i < n; i++) { const a = base + (n > 1 ? (i / (n - 1) - 0.5) * ang : 0);
        w.spawnProjectile({ owner: u, dx: dsin(a), dz: dcos(a), speed, maxDist: range, width: LW(cfg.width, 40), stopAt: 'any', hit: shared, vfx: vfx.projectile, onHit: t => applyOn(w, u, cfg.on, t, ctx) }); }
      break;
    }
    case 'area': {
      const [cx, cz] = cfg.target === 'location' ? clampTo(u, tgt.x, tgt.z, range) : [u.x, u.z];
      fx('area', cx, cz, { ground: true, follow: cfg.target === 'self' ? u : undefined });
      const go = () => { const x = cfg.target === 'self' ? u.x : cx, z = cfg.target === 'self' ? u.z : cz; fx('burst', x, z, { ground: true }); const hr = cfg.hitRecast; const hh = hr ? w.enemiesNear(u.team, x, z, V(cfg.radius, 250)) : null; applyArea(w, u, cfg.on, x, z, ctx, V(cfg.radius, 250), cfg.innerRadius);
        if (hr && hh && hh.length) { const g2 = () => { fx('self', u.x, u.z, { follow: u }); for (const t of hh) if (t.alive) { applyOn(w, u, hr.on, t, ctx); fx('hit', t.x, t.z); w.events.push({ t: 'passive', u, key: `${u.def?.id}.${ctx.slot}2`, target: t }); } }; u.recast = { slot: ctx.slot, until: w.time + V(hr.window, 3), x: u.x, z: u.z, radius: 25000, go: g2 }; } }; // gameplay1 B10 李青 E1 命中→窗口内 E2 对被 E1 打中的敌人生效（ReactivateTime，wad）；radius 取大：AI 命中后即再按（简化）
      if (cfg.trap) { // M4：陷阱（提莫 R / 凯特琳 W / 金克丝 E）：arm 秒后生效，duration 内有敌人进入 trigger 半径就触发一次。施法者死后陷阱仍在（Trait_Trap / 原版）。
        const arm = V(cfg.trap.arm, 0.5), dur = V(cfg.trap.duration, 5) * (cfg.trap.durationScale ?? 1), trig = V(cfg.trap.trigger, V(cfg.radius, 150)); const tok = { fired: false }; let k = 0;
        if (cfg.trap.max !== undefined) { // gameplay1 B10：同时存在的陷阱上限（凯特琳 W MaximumTraps，wad）；超出时最早的一个消失
          const key = ctx.slot; const list = (u.traps ??= {})[key] ??= []; list.push(tok); const mx = Math.max(1, Math.round(V(cfg.trap.max, 99)));
          while (list.filter(x => !x.fired).length > mx) { const old = list.find(x => !x.fired); if (old) old.fired = true; }
          u.traps[key] = list.filter(x => !x.fired);
        }
        if (dur > 60) { // gameplay1 B10：长时陷阱（提莫蘑菇 3~5 分钟）改为逐个续排检查定时器，避免一次排上千个定时器拖慢每拍过滤；短陷阱保持原排法（不动凯特琳 / 金克丝的哈希）
          const t0 = w.time; const chk = (kk: number) => { if (tok.fired) return; if (kk % 5 === 0) fx('trap', cx, cz, { ground: true }); if (w.enemiesNear(u.team, cx, cz, trig).length) { tok.fired = true; go(); return; } const nt = arm + (kk + 1) * 0.2; if (nt <= dur + 1e-6) w.later(t0 + nt - w.time, () => chk(kk + 1)); };
          w.later(arm, () => chk(0));
        } else for (let t = arm; t <= dur + 1e-6; t += 0.2, k++) { const kk = k; w.later(t, () => { if (tok.fired) return; if (kk % 5 === 0) fx('trap', cx, cz, { ground: true }); if (w.enemiesNear(u.team, cx, cz, trig).length) { tok.fired = true; go(); } }); }
        if (cfg.trap.max !== undefined) w.later(dur + 0.01, () => { tok.fired = true; });
        break;
      }
      const aliveOk = (fn: () => void) => cfg.persistAfterDeath ? fn : () => { if (u.alive) fn(); };
      if (cfg.recast) { // 拉克丝 E：落地后窗口内可再按引爆，到期自动引爆；窗口 = SlowZoneDuration（wad）
        const arm = cfg.delay ? V(cfg.delay, 0) : 0; const dur = V(cfg.recast.duration, 5); const radius = V(cfg.radius, 250);
        let fired = false;
        const once = () => { if (fired) return; fired = true; if (u.recast?.go === once) u.recast = null; go(); };
        const activate = () => { u.recast = { slot: ctx.slot, until: w.time + dur, x: cx, z: cz, radius, go: once }; w.later(dur, once); };
        if (arm) w.later(arm, aliveOk(activate)); else aliveOk(activate)();
        break;
      }
      if (cfg.delay) w.later(cfg.delay, aliveOk(go)); else go();
      break;
    }
    case 'cone': {
      const face = datan2(tgt.x - u.x, tgt.z - u.z); const ang = V(cfg.angle, 50) * (cfg.angleScale ?? 1) * Math.PI / 180;
      if (cfg.coneRange !== undefined) range = V(cfg.coneRange, range); // gameplay1 B10 赵信 W 扫击段（作 also 时不用主技能射程）
      if (vfx.cone) w.events.push({ t: 'cone', s: vfx.cone, x: u.x, z: u.z, face, angle: ang, range });
      for (const t of w.enemiesNear(u.team, u.x, u.z, range)) {
        let da = datan2(t.x - u.x, t.z - u.z) - face; da = datan2(dsin(da), dcos(da));
        if (Math.abs(da) <= ang / 2 + datan2(t.gameplayRadius, Math.max(1, dhypot(t.x - u.x, t.z - u.z)))) applyOn(w, u, cfg.on, t, ctx);
      }
      break;
    }
    case 'buff': {
      if (cfg.allies !== undefined) { // M4：作用到友方英雄（索拉卡 W/R、璐璐式护盾等）
        const R = V(cfg.allies, 600); let al = w.units.filter(o => o.alive && o.kind === 'champion' && o.team === u.team && dhypot(o.x - u.x, o.z - u.z) <= R);
        if (cfg.allyPick) al = al.filter(o => o !== u || cfg.allyPick === 'lowestAny').sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 1);
        for (const a of al) { fx('self', a.x, a.z, { follow: a }); applyOn(w, u, cfg.on, a, { ...ctx }, true); }
        break;
      }
      fx('self', u.x, u.z, { follow: u }); applyOn(w, u, cfg.on, u, { ...ctx }, true); w.passives?.onSpellLand(u, ctx.slot, u.x, u.z); break; // gap 被动：只读落点（卡特琳娜 W 在自己脚下）
    }
    case 'wall': { // M4：风墙（亚索 W）：施法者前方垂直放一段，duration 秒内挡住敌方弹道（防御塔弹道除外）
      const f = datan2(tgt.x - u.x, tgt.z - u.z); const fx0 = dsin(f), fz0 = dcos(f); const cx = u.x + fx0 * 200, cz = u.z + fz0 * 200; const L = V(cfg.length, 320) / 2;
      const wall = { team: u.team, x1: cx - fz0 * L, z1: cz + fx0 * L, x2: cx + fz0 * L, z2: cz - fx0 * L, until: w.time + V(cfg.duration, 4) }; w.walls.push(wall);
      for (let i = 0; i <= 4; i++) fx('wall', wall.x1 + (wall.x2 - wall.x1) * i / 4, wall.z1 + (wall.z2 - wall.z1) * i / 4);
      break;
    }
    case 'dash': {
      let [dx, dz] = cfg.backward ? (() => { const vx = u.x - tgt.x, vz = u.z - tgt.z, d = dhypot(vx, vz) || 1; return [u.x + vx / d * range, u.z + vz / d * range] as Vec; })() : clampTo(u, tgt.x, tgt.z, range); if (!w.nav.walkable(dx, dz)) { const c = w.nav.nearestWalkable(dx, dz, 20, u.x, u.z); if (c >= 0) [dx, dz] = w.nav.center(c); } // 空气墙修复 #5：同距离偏向施法者一侧（fx/fz 只在峡谷 exact 时用到）
      let free = false;
      if (w.classic) { // 空气墙修复 #3（只峡谷）：按原版过墙规则重算终点（大乱斗保留上面的最近可走格）
        const [rx, rz] = cfg.backward ? (() => { const vx = u.x - tgt.x, vz = u.z - tgt.z, d = dhypot(vx, vz) || 1; return [u.x + vx / d * range, u.z + vz / d * range] as Vec; })() : clampTo(u, tgt.x, tgt.z, range);
        const vx = rx - u.x, vz = rz - u.z, L = dhypot(vx, vz);
        if (L >= 1) { [dx, dz] = (cfg.blink || dashRule(u.def?.id, ctx.slot) === 'pass' ? halfWallDest : wallFrontDest)(w.nav, u.x, u.z, vx / L, vz / L, L); free = true; } else { dx = u.x; dz = u.z; }
      }
      fx('start', u.x, u.z);
      const done = () => { fx('end', u.x, u.z); if (cfg.then) execute(w, u, cfg.then, ctx, cfg.then.target === 'self' ? { x: u.x, z: u.z } : tgt, range); };
      if (cfg.blink) { u.x = u.px = dx; u.z = u.pz = dz; done(); }
      else { u.dash = { tx: dx, tz: dz, speed: V(cfg.speed, 1500), done, ...(free ? { free } : {}) }; if (vfx.trail) w.events.push({ t: 'vfx', s: { ...vfx.trail, life: dhypot(dx - u.x, dz - u.z) / (V(cfg.speed, 1500)) }, x: u.x, z: u.z, follow: u }); }
      break;
    }
  }
}
function applyArea(w: World, u: Unit, on: SpellOn | undefined, x: number, z: number, ctx: Ctx, radius?: number, inner?: number) {
  if (!on) return;
  if (on.reveal) { const r = val(on.reveal.radius, ctx.rule, ctx.rank, 400) * (on.reveal.scale ?? 1); w.reveals.push({ team: u.team, x, z, r: Math.min(r, 1600), until: w.time + val(on.reveal.duration, ctx.rule, ctx.rank, 5) }); }
  if (radius === undefined) return;
  const hits = w.enemiesNear(u.team, x, z, radius); const champHits = hits.filter(h => h.kind === 'champion').length;
  if (on.strikes) { // gameplay1 B10 多次打击（易 Q：AlphaStrikeBounces / SubsequentHitMultiplier，wad）；英雄优先、再按距离
    const n = Math.max(1, Math.round(val(on.strikes.count, ctx.rule, ctx.rank, 4))); const rm = val(on.strikes.repeatMul, ctx.rule, ctx.rank, 0.25);
    const ord = [...hits].sort((a, b) => (a.kind === 'champion' ? 0 : 1e5) + dhypot(a.x - x, a.z - z) - ((b.kind === 'champion' ? 0 : 1e5) + dhypot(b.x - x, b.z - z)));
    for (let i = 0; i < n && ord.length; i++) { const t = i < ord.length ? ord[i] : ord[0]; applyOn(w, u, on, t, { ...ctx, champHits, dmgMul: i < ord.length ? 1 : rm }); }
  } else
  for (const t of hits) applyOn(w, u, on, t, { ...ctx, inner: inner !== undefined && dhypot(t.x - x, t.z - z) < inner, champHits });
  if (on.healMissingPct && champHits) { const h = on.healMissingPct; let pct = val(h.pct, ctx.rule, ctx.rank, 0) * (h.scale ?? 1) * (h.perChampion ? champHits : 1); const cap = val(h.cap, ctx.rule, ctx.rank, 0) * (h.scale ?? 1); if (cap) pct = Math.min(pct, cap); const h0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + (u.maxHp - u.hp) * pct); w.restoreEvt(u, h0, u, 'spell'); }
}
const pct = (v: number) => (v > 1.5 ? v / 100 : v);
function applyOn(w: World, src: Unit, on: SpellOn | undefined, t: Unit, ctx: Ctx, self = false) {
  if (!on) return; const V = (v: any, d = 0) => val(v, ctx.rule, ctx.rank, d);
  if (self) { // 作用对象 t：施法者自己（t === src），或 M4 的友方英雄（buff.allies）；数值按施法者属性算
    if (on.shield) w.addBuff(t, { kind: 'shield', amount: V(on.shield.base) + V(on.shield.ap) * src.ap, until: w.time + V(on.shield.duration, 3) });
    if (on.moveSpeed) w.addBuff(t, { kind: 'ms', amount: pct(V(on.moveSpeed.pct) * (on.moveSpeed.scale ?? 1)), until: w.time + V(on.moveSpeed.duration, 2) });
    if (on.attackSpeed) w.addBuff(t, { kind: 'as', amount: V(on.attackSpeed.pct) * (on.attackSpeed.scale ?? 1), until: w.time + V(on.attackSpeed.duration, 4) });
    if (on.nextAttack) { const c = on.nextAttack.cc; w.addBuff(t, { kind: 'nextAttack', amount: V(on.nextAttack.adMult, 1.4), until: w.time + 4, data: { cc: c && { type: c.type, amount: V(c.amount) * (c.amountScale ?? 1), duration: V(c.duration, 1) }, ...(on.nextAttack.base !== undefined ? { base: V(on.nextAttack.base) } : {}) } }); t.atkTimer = 0; }
    if (on.empowerAttacks) { const e = on.empowerAttacks; w.addBuff(t, { kind: 'empower', amount: V(e.base), until: w.time + V(e.duration, 5), data: { ap: V(e.ap), armor: V(e.armor), splash: V(e.splash), ...(e.ad !== undefined ? { ad: V(e.ad) } : {}), ...(e.type ? { type: e.type } : {}), ...(e.targetMaxHp !== undefined ? { maxHp: V(e.targetMaxHp) * (e.hpScale ?? 1) } : {}), ...(e.stack ? { stack: true } : {}) } }); }
    if (on.damageReduction) w.addBuff(t, { kind: 'dr', amount: pct(V(on.damageReduction.pct) * (on.damageReduction.scale ?? 1)), until: w.time + V(on.damageReduction.duration, 2) });
    if (on.heal && t.alive) { const h = on.heal; const amt = (V(h.base) + V(h.ap) * src.ap) * (h.scale ?? 1) + (h.missingPct !== undefined ? pct(V(h.missingPct)) * (t.maxHp - t.hp) : 0); const h0 = t.hp; t.hp = Math.min(t.maxHp, t.hp + Math.max(0, amt)); w.restoreEvt(t, h0, src, 'spell'); }
    return;
  }
  if (!t.alive) return;
  if (on.damage) {
    const d = on.damage; let amt = V(d.base) + V(d.ap) * src.ap + V(d.ad) * (d.adScale ?? 1) * src.ad + V(d.bonusAd) * (src.ad - src.baseAd) + V(d.armor) * src.armor;
    if (d.targetMaxHp !== undefined || d.targetMissingHp !== undefined || d.targetCurHp !== undefined || d.selfMaxHp !== undefined) { const hs = d.hpScale ?? 1; amt += V(d.selfMaxHp) * src.maxHp + V(d.targetMaxHp) * hs * t.maxHp + V(d.targetMissingHp) * hs * (t.maxHp - t.hp) + V(d.targetCurHp) * hs * t.hp; }
    if (ctx.inner && d.innerPct !== undefined) amt *= V(d.innerPct) * (d.innerScale ?? 1);
    if (d.falloff !== undefined && ctx.hitIndex) amt *= Math.max(pct(V(d.minPct, 0.3)), 1 - pct(V(d.falloff, 0.1)) * ctx.hitIndex);
    if (ctx.dmgMul !== undefined) amt *= ctx.dmgMul; // gameplay1 B10
    if (d.missingHpAmp !== undefined && t.maxHp > 0) amt *= 1 + (1 - t.hp / t.maxHp) * V(d.missingHpAmp); // gameplay1 B10 李青 Q2
    if (d.perBleedStack !== undefined) amt *= 1 + (w.passives?.dariusStacks(src, t) ?? 0) * V(d.perBleedStack); // gameplay1 B10 德莱厄斯 R
    w.damage(src, t, Math.max(0, amt), d.type, false, { slot: ctx.slot }); // gap #8：只透传技能槽给 damage 事件（只读）
    if (ctx.resetOnKill && !t.alive && t.kind === 'champion') { const s = src.spells[SLOTS.indexOf(ctx.slot)]; if (s) { s.cd = 0; w.events.push({ t: 'passive', u: src, key: `${src.def?.id}.${ctx.slot}.reset`, target: t }); } } // gameplay1 B10 德莱厄斯 R 斩杀重置
    if (on.splash) { const r = V(on.splash.radius, 250); for (const o of w.enemiesNear(src.team, t.x, t.z, r)) if (o !== t) { w.damage(src, o, amt * on.splash.damagePct, d.type, false, { slot: ctx.slot }); if (on.splash.cc) cc(w, src, o, on.splash.cc, ctx); } }
  }
  if (on.cc) cc(w, src, t, on.cc, ctx);
  if (on.pull) { const f = on.pull.distance; const nx = t.x + (src.x - t.x) * f, nz = t.z + (src.z - t.z) * f; if (w.nav.walkable(nx, nz)) { t.dash = { tx: nx, tz: nz, speed: 1800 }; } }
  if (on.knockback && t.alive) { // M4：击退，沿途撞墙则停下（stunIfWall 时眩晕）
    const D = V(on.knockback.distance, 300); const dx = t.x - src.x, dz = t.z - src.z, d = dhypot(dx, dz) || 1; let lx = t.x, lz = t.z, wall = false;
    for (let i = 1; i <= 12; i++) { const px = t.x + dx / d * D * i / 12, pz = t.z + dz / d * D * i / 12; if (!w.nav.walkable(px, pz)) { wall = true; break; } lx = px; lz = pz; }
    t.dash = { tx: lx, tz: lz, speed: 1600 }; if (wall && on.knockback.stunIfWall !== undefined) w.applyCc(src, t, { type: 'stun', amount: 0, duration: V(on.knockback.stunIfWall, 1) });
  }
  if (on.dashToTarget && src.alive && t.alive) { const dx = t.x - src.x, dz = t.z - src.z, d = dhypot(dx, dz) || 1; const k = Math.max(0, d - t.radius - src.radius) / d; const nx = src.x + dx * k, nz = src.z + dz * k; if (w.nav.walkable(nx, nz)) src.dash = { tx: nx, tz: nz, speed: on.dashToTarget.speed ?? 1800, ...(w.classic ? { free: true } : {}) }; } // 空气墙修复 #3（只峡谷）：阿木木 Q 越墙（Wiki），直线飞
  if (on.refundAll) { const r = V(on.refundAll); src.spells.forEach((s, i) => { if (SLOTS[i] !== ctx.slot) s.cd = Math.max(0, s.cd - r); }); }
}
function cc(w: World, src: Unit, t: Unit, c: NonNullable<SpellOn['cc']>, ctx: Ctx) {
  const V = (v: any, d = 0) => val(v, ctx.rule, ctx.rank, d);
  let dur = V(c.duration, 1); if (c.maxDuration !== undefined && c.byDistance) dur = dur + (V(c.maxDuration) - dur) * Math.min(1, (ctx.dist ?? 0) / c.byDistance);
  w.applyCc(src, t, { type: c.type, amount: c.amount !== undefined ? pct(V(c.amount) * (c.amountScale ?? 1)) : 0, duration: dur });
}
