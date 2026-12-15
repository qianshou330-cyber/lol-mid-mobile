// gap #7 技能指示器：按原版 mTargeterDefinitions（英雄 bin，tools/convert/targeters.py → controls 包 targeters.json）画贴地指示器。
// 贴图全部是原版：全局表（shared bin {fb25811b}：圆形射程 / 锥形 / 本地·全局直线 base+target / aoe / 墙）+ 各技能 *OverrideName。
// 只用 StructureVfx 公开接口拿贴图（loadPack('controls') 返回的 AssetCache.texture），网格是自己建的贴地网格（每帧按 nav 高度采样）。
// 施法方式：aram.bin [q] = evtCastSpell1（普通施法：按键出指示器，左键确认 / 右键取消），[Shift][q] = evtSmartCastSpell1（快速施法）。
// 自身技能（targeting Self / SelfAoe）、二段（recast）、没有 targeter 定义的技能按下直接放（同原版普通施法下的自身技能，未核实）。
// locator 的 basePosition / orientationType 枚举没有反查到名字，下面按各英雄数据推断（README「未核实」）：
//   basePosition 无 / 0 / 1 / 6 = 施法者，2 = 鼠标下的目标单位，3 = 鼠标点，7 = 鼠标点（钳到射程内）；orientationType 一律按施法者 → 鼠标方向。
import * as THREE from 'three';
import type { StructureVfx } from '../render/vfx/runtime';
type AssetCache = Awaited<ReturnType<StructureVfx['loadPack']>>;
import type { World, Unit } from '../game/sim/world';
import type { Slot } from '../game/sim/data';
import CFG from '../../config/controls_feedback.json';
import { spellInfo } from '../game/sim/spells';
import { val } from '../game/sim/data';

type Loc = { type?: string; basePosition?: number; distanceOffset?: number; angleOffsetRadian?: number; orientationType?: number };
type TDef = Record<string, any> & { type: string };
interface SpellT { path: string; targeting: string | null; castRange: number[] | null; castRangeDisplayOverride?: number[] | null; castRadius: number[] | null; lineWidth: number | null; targeters: TDef[] }
export interface TargetingDeps {
  scene: THREE.Object3D; svfx: StructureVfx; world: () => World; player: () => Unit;
  height: (x: number, z: number) => number; ground: (px: number, py: number) => [number, number]; unitAt: (px: number, py: number) => Unit | null;
  canCast: (slot: Slot) => boolean; cast: (slot: Slot) => void; uiBlock?: () => boolean;
  /** gap vfx_aim：峡谷 GLSL 发光指示器（直线 / AoE / 射程圈改画发光版；锥形 / 墙仍用原版贴图）。大乱斗不给 = 行为与旧版完全相同 */
  glow?: () => AimGlowLike | null;
}
export interface AimGlowLike { begin(): void; end(): void; hide(): void; line(sx: number, sz: number, fx: number, fz: number, w: number, len: number, arrow: number): void; circle(cx: number, cz: number, r: number, kind: 'aoe' | 'range'): void }
const G = {
  circle: 'assets/spells/textures/circularrangeindicatorul.tex', cone: 'assets/spells/textures/conicrangeindicator.tex', aoe: 'assets/spells/textures/aoe.tex',
  lineBase: 'assets/spells/textures/locallinemissilebase.tex', lineTarget: 'assets/spells/textures/locallinemissiletarget.tex',
  gLineBase: 'assets/spells/textures/globallinemissilebase.tex', gLineTarget: 'assets/spells/textures/globallinemissiletarget.tex', wall: 'assets/spells/textures/walltargetcursor.tex',
};
const OFF = CFG.groundOffset.value, STEP = CFG.gridStep.value, HIDE = CFG.hideRangeAbove.value;
const pl = (v: any, rank: number) => (Array.isArray(v) ? v[Math.min(v.length - 1, Math.max(0, rank - 1))] : typeof v === 'number' ? v : undefined); // mPerLevelValues：下标 = 等级-1（未核实）
const rv = (v: number[] | null | undefined, rank: number) => (v ? v[Math.min(v.length - 1, rank)] : undefined); // 规则数组：下标 = 等级（0 级占位）

/** config patches（非 wad 读数，公开资料补）：只补原版缺的项——原版 targeters 为空才用 patch 的 targeters，原版显示射程 / 射程都为空才用 castRangeDisplay */
export function applyPatches(data: Record<string, Record<Slot, SpellT>>) {
  const P = (CFG as any).patches as Record<string, any> | undefined; if (!P) return data;
  for (const [cid, row] of Object.entries(P)) {
    if (cid.startsWith('_') || !data[cid]) continue;
    for (const [slot, pt] of Object.entries(row as Record<string, any>)) {
      const s = data[cid][slot as Slot]; if (!s) continue;
      if (pt.targeters && !s.targeters.length) s.targeters = pt.targeters;
      if (pt.castRangeDisplay && !rv(s.castRangeDisplayOverride, 1) && !rv(s.castRange, 1)) s.castRangeDisplayOverride = [0, ...Array(6).fill(pt.castRangeDisplay)];
    }
  }
  return data;
}

/** audit_3 P1-2：模拟层真值（与 spells.ts execute 同一套取值）。直线 = projectile 朝方向（width 'lineWidth' 按半宽 ×2 = 全宽，与 spells.ts LW 一致）；
 *  area = cfg.radius（陷阱另给 trigger 触发半径）；cone = coneRange ?? 射程、全角 angle × angleScale。cfg 缺字段 = undefined（调用方回退 targeter 显示数据） */
export interface SimAim { range: number; kind?: 'line' | 'aoe' | 'cone'; width?: number; radius?: number; trigger?: number; coneRange?: number; angleFull?: number; /** round3 P1-5：扇形连发（艾希 W volley）：n 条直线按全角 angleFull 均分，每条宽 width、长 range */ fan?: { n: number; angleFull: number } }
export function simAimDims(P: Unit, slot: Slot, time?: number): SimAim | null {
  if (!P.def) return null; const info = spellInfo(P, slot); let cfg = info.cfg; if (!cfg) return null; const { rule, rank } = info; let range = info.range;
  const st = cfg.stacked; if (st) { const n = Math.max(1, Math.round(val(st.count, rule, rank, 2))); const s = info.s; if ((s.stk ?? 0) >= n && (time === undefined || time <= (s.stkUntil ?? 0))) { /* 叠满层（亚索 Q3）显示旋风段，同 commit 的判定 */ cfg = st.alt; range = val(st.alt.range ?? 'castRange', rule, rank, info.range); } }
  const V = (v: any, d = 0) => val(v, rule, rank, d);
  if (cfg.range !== undefined) range = Math.min(V(cfg.range, range), 25000);
  const out: SimAim = { range };
  if (cfg.kind === 'projectile' && (cfg.target === undefined || cfg.target === 'direction') && cfg.width !== undefined) { out.kind = 'line'; out.width = cfg.width === 'lineWidth' ? 2 * V(cfg.width, 40) : V(cfg.width, 80); }
  else if (cfg.kind === 'area' && cfg.radius !== undefined) { out.kind = 'aoe'; out.radius = V(cfg.radius, 250); if (cfg.trap) out.trigger = V(cfg.trap.trigger, V(cfg.radius, 150)); }
  else if (cfg.kind === 'volley') { out.kind = 'line'; out.width = cfg.width === 'lineWidth' ? 2 * V(cfg.width, 20) : V(cfg.width, 40); const fanN = Math.max(1, Math.round(V(cfg.count, 7))); out.fan = { n: fanN, angleFull: (cfg as { angleStep?: number }).angleStep !== undefined ? Math.max(0, fanN - 1) * (cfg as { angleStep?: number }).angleStep! : V(cfg.angle, 40) * (cfg.angleScale ?? 1) }; /* round3 P2（spec §10-17）：配了 angleStep 时全角 = (当前等级箭数 − 1) × angleStep，与 spells.ts case 'volley' 同一写法（那边此时不乘 angleScale）；没配则回退 angle */ } // round3 P1-5：与 spells.ts case 'volley' 同一套取值（LW(cfg.width, 40) / count / angle / maxDist = range）
  else if (cfg.kind === 'cone') { out.kind = 'cone'; out.coneRange = cfg.coneRange !== undefined ? V(cfg.coneRange, range) : range; out.angleFull = V(cfg.angle, 50) * (cfg.angleScale ?? 1); }
  return out;
}
/** round3 R3-S-P2-2：模拟层 cfg.also 为锥形时的判定数值（同 spells.ts execute 'cone'：coneRange 优先，否则主技能射程；全角 = angle × angleScale） */
export function simAlsoCone(P: Unit, slot: Slot): { range: number; angleFull: number } | null {
  const sim = simAimDims(P, slot); if (!sim || !P.def) return null; const info = spellInfo(P, slot); const a = info.cfg?.also; if (!a || a.kind !== 'cone') return null;
  const V = (v: any, d = 0) => val(v, info.rule, info.rank, d);
  return { range: a.coneRange !== undefined ? V(a.coneRange, sim.range) : sim.range, angleFull: V(a.angle, 50) * (a.angleScale ?? 1) };
}
/** round3 R3-S-P2-4：模拟层 cfg.also 为直线弹道（瑟庄妮 W 第二段）时的判定数值（同 spells.ts execute 'projectile'：also.range 优先，否则主技能射程；width 手写数字即全宽，'lineWidth' 则 ×2） */
export function simAlsoLine(P: Unit, slot: Slot): { range: number; width: number } | null {
  const sim = simAimDims(P, slot); if (!sim || !P.def) return null; const info = spellInfo(P, slot); const a = info.cfg?.also; if (!a || a.kind !== 'projectile' || a.width === undefined) return null;
  const V = (v: any, d = 0) => val(v, info.rule, info.rank, d);
  return { range: a.range !== undefined ? Math.min(V(a.range, sim.range), 25000) : sim.range, width: a.width === 'lineWidth' ? 2 * V(a.width, 40) : V(a.width, 80) };
}
/** 测试钩子 H1：指示器数值（length = 最大长度 / 半径，width = 直线全宽，radius = AoE 半径，angleFull = 锥形全角°；trigger = 陷阱触发半径）；src = 用的模拟真值还是 targeter 回退 */
export interface AimDims { slot: Slot; kind: 'line' | 'aoe' | 'cone' | 'range' | 'none'; length: number; width: number; radius: number; angleFull: number; trigger?: number; src: 'sim' | 'targeter' }
/** 不画图，只按 update() 的同一套规则算主形状的数值（自测 / 探针用；update() 也用它填 lastDims） */
export function indicatorDims(P: Unit, slot: Slot, s: SpellT, time?: number): AimDims {
  const rank = Math.max(1, P.spells[['Q', 'W', 'E', 'R'].indexOf(slot)]?.rank ?? 1); const sim = simAimDims(P, slot, time);
  const castRange = sim && sim.range > 0 ? sim.range : (rv(s.castRangeDisplayOverride, rank) ?? rv(s.castRange, rank) ?? 0);
  const ts = s.targeters.filter(t => t.type !== 'Minimap'); const pick = (k: string) => ts.find(t => t.type === k);
  const L = pick('Line'), C = pick('Cone'), A = pick('Aoe'), Rg = pick('Range');
  if (L) { const ok = sim?.kind === 'line'; return { slot, kind: 'line', length: ok ? sim!.range : (pl(L.overrideBaseRange, rank) ?? castRange), width: ok ? sim!.width! : (pl(L.lineWidth, rank) ?? s.lineWidth ?? 0), radius: 0, angleFull: 0, src: ok ? 'sim' : 'targeter' }; }
  if (C || sim?.kind === 'cone') { const ok = sim?.kind === 'cone'; return { slot, kind: 'cone', length: ok ? sim!.coneRange! : (C?.coneRange ?? castRange), width: 0, radius: 0, angleFull: ok ? sim!.angleFull! : 2 * (C?.coneAngleDegrees ?? 30), src: ok ? 'sim' : 'targeter' }; } // round3 P1-6：原版 targeter 没有 Cone、模拟层是锥（锤石 E）也报锥形
  if (A) { const ok = sim?.kind === 'aoe'; return { slot, kind: 'aoe', length: castRange, width: 0, radius: ok ? sim!.radius! : (pl(A.overrideRadius, rank) ?? rv(s.castRadius, rank) ?? 0), angleFull: 0, ...(ok && sim!.trigger !== undefined ? { trigger: sim!.trigger } : {}), src: ok ? 'sim' : 'targeter' }; }
  if (Rg) return { slot, kind: 'range', length: (sim ? castRange : pl(Rg.overrideBaseRange, rank) ?? castRange), width: 0, radius: 0, angleFull: 0, src: sim ? 'sim' : 'targeter' };
  return { slot, kind: 'none', length: castRange, width: 0, radius: 0, angleFull: 0, src: sim ? 'sim' : 'targeter' };
}

/** 一块贴地网格：局部坐标 (a 沿右, b 沿前) ∈ 矩形，uv 由 uvFn 给 */
class Decal {
  mesh: THREE.Mesh; geo = new THREE.BufferGeometry(); private n = 0;
  constructor(parent: THREE.Object3D, tex: THREE.Texture | null) {
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.renderOrder = 5; this.mesh.frustumCulled = false; this.mesh.visible = false; parent.add(this.mesh);
  }
  /** 中心 (cx,cz)、前方向 (fx,fz)、右半宽 hw、后/前距离 b0..b1；uv(a01, b01) */
  set(h: (x: number, z: number) => number, cx: number, cz: number, fx: number, fz: number, hw: number, b0: number, b1: number, uv: (a: number, b: number) => [number, number]) {
    const rx = fz, rz = -fx; // 右方向（LoL 坐标，俯视）
    const na = Math.max(2, Math.ceil(hw * 2 / STEP)), nb = Math.max(2, Math.ceil((b1 - b0) / STEP));
    const N = (na + 1) * (nb + 1);
    if (N !== this.n) {
      if (this.n) this.geo.dispose(); // r3 glbuf（草案）：同 GroundMesh
      this.n = N; this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
      const idx: number[] = []; for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) { const k = j * (na + 1) + i; idx.push(k, k + 1, k + na + 1, k + 1, k + na + 2, k + na + 1); }
      this.geo.setIndex(idx);
    }
    const P = this.geo.getAttribute('position') as THREE.BufferAttribute, U = this.geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const a01 = i / na, b01 = j / nb; const a = -hw + a01 * hw * 2, b = b0 + b01 * (b1 - b0);
      const x = cx + rx * a + fx * b, z = cz + rz * a + fz * b; const k = j * (na + 1) + i;
      P.setXYZ(k, x, h(x, z) + OFF, z); const [u, v] = uv(a01, b01); U.setXY(k, u, v);
    }
    P.needsUpdate = true; U.needsUpdate = true; this.geo.computeBoundingSphere(); this.mesh.visible = true;
  }
  hide() { this.mesh.visible = false; }
  setTex(t: THREE.Texture | null) { const m = this.mesh.material as THREE.MeshBasicMaterial; if (m.map !== t) { m.map = t; m.needsUpdate = true; } }
}

export class SpellTargeting {
  mode: 'normal' | 'quick' = (CFG.castMode.default as 'normal' | 'quick');
  active: Slot | null = null;
  private data: Record<string, Record<Slot, SpellT>> | null = null; private cache: AssetCache | null = null;
  private pool: Decal[] = []; private used = 0; private mouse: [number, number] = [0, 0];
  /** 录屏 / README 用：当前画的东西 */
  last: { slot: Slot; shapes: string[] } | null = null;
  /** 测试钩子 H1（只读）：当前指示器主形状数值，见 AimDims；没在瞄准 = null */
  lastDims: AimDims | null = null;
  constructor(private d: TargetingDeps) {
    void d.svfx.preloadPack('controls').then(async () => { this.cache = await d.svfx.loadPack('controls'); }).catch(() => {});
    void fetch('/riot/vfx/controls/targeters.json').then(r => r.json()).then(j => { this.data = applyPatches(j.champions); }).catch(() => {});
  }
  get ready() { return !!this.data && !!this.cache; }
  spell(slot: Slot): SpellT | null { const id = this.d.player().def?.id; return (id && this.data?.[id]?.[slot]) || null; }
  /** 这个技能按下是否出指示器（否则走原来的直接施放） */
  wantsIndicator(slot: Slot) {
    const s = this.spell(slot); const P = this.d.player();
    if (!s || !s.targeters.length) return false;
    if (s.targeting === 'Self' || s.targeting === 'SelfAoe') return false;
    if (P.recast && P.recast.slot === slot) return false;
    return s.targeters.some(t => t.type !== 'Minimap');
  }
  /** keydown：返回 true = 已处理（进入 / 确认指示器） */
  key(e: KeyboardEvent, slot: Slot): boolean {
    if (!this.ready || this.mode !== 'normal' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) { this.cancel(); return false; }
    if (this.active === slot) { this.confirm(); return true; } // 再按同一个键 = 确认（未核实）
    if (!this.wantsIndicator(slot) || !this.d.canCast(slot)) { this.cancel(); return false; }
    this.active = slot; this.update(); return true;
  }
  /** pointerdown：左键确认（吃掉事件），右键取消（不吃，照常移动 / 攻击） */
  pointerDown(e: PointerEvent): boolean {
    if (!this.active) return false;
    if (e.button === 0) { this.confirm(); return true; }
    this.cancel(); return false;
  }
  mouseAt(x: number, y: number) { this.mouse = [x, y]; }
  confirm() { const s = this.active; this.cancel(); if (s) this.d.cast(s); }
  cancel() { this.active = null; this.last = null; this.lastDims = null; for (const p of this.pool) p.hide(); this.d.glow?.()?.hide(); }
  private decal(tex: string): Decal {
    const t = this.cache?.texture(tex, true) ?? null;
    let p = this.pool[this.used]; if (!p) { p = new Decal(this.d.scene, t); this.pool.push(p); } else p.setTex(t);
    this.used++; return p;
  }
  /** 每帧：施法者 / 鼠标变了就重建贴地网格 */
  update() {
    const slot = this.active; if (!slot) return;
    const P = this.d.player(); if (!P.alive || !P.controlled || this.d.uiBlock?.() || !this.d.canCast(slot)) { this.cancel(); return; }
    const s = this.spell(slot); if (!s) { this.cancel(); return; }
    const rank = Math.max(1, P.spells[['Q', 'W', 'E', 'R'].indexOf(slot)].rank); const h = this.d.height;
    const [mx, mz] = this.d.ground(this.mouse[0], this.mouse[1]); const tu = this.d.unitAt(this.mouse[0], this.mouse[1]);
    let dx = mx - P.x, dz = mz - P.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const sim = simAimDims(P, slot, this.d.world().time); // audit_3 P1-2：射程 / 宽度 / 半径 / 角度优先用模拟层真值，cfg 缺字段才回退 targeter 显示数据；贴图照旧用原版
    const castRange = sim && sim.range > 0 ? sim.range : (rv(s.castRangeDisplayOverride, rank) ?? rv(s.castRange, rank) ?? 0); // 回退：castRangeDisplayOverride 优先（原版 mSpell 字段）
    const rot = (x: number, z: number, a = 0) => { const c = Math.cos(a), si = Math.sin(a); return [x * c - z * si, x * si + z * c] as [number, number]; };
    const locPos = (l: Loc | undefined, clampR: number): [number, number] | null => {
      const bp = l?.basePosition ?? 0; let x = P.x, z = P.z;
      if (bp === 2) { if (!tu) return null; x = tu.x; z = tu.z; }
      else if (bp === 3 || bp === 7) { const lim = bp === 7 ? castRange : clampR; const r = lim > 0 ? Math.min(dl, lim) : dl; x = P.x + dx * r; z = P.z + dz * r; }
      const off = l?.distanceOffset ?? 0; if (off) { const [ox, oz] = rot(dx, dz, l?.angleOffsetRadian ?? 0); x += ox * off; z += oz * off; }
      return [x, z];
    };
    this.used = 0; const shapes: string[] = []; const GL = this.d.glow?.() ?? null; GL?.begin();
    const hasLine = s.targeters.some(t => t.type === 'Line');
    // round3 P1-5：扇形连发（艾希 W）原版 7 条线的扇角按 wad 显示值（±15°），模拟层按 cfg.angle（±20°）发射：线的角度偏移按 模拟半角 / wad 最大偏移 等比放大，使每条线与对应弹道同向
    const fanK = (() => { const f = sim?.fan; if (!f || f.n < 2) return 1; const ls = s.targeters.filter(x => x.type === 'Line'); if (ls.length < 2) return 1; /* 箭数随等级变成 8–11 支时原版仍只有 7 条线：按最外侧线的偏移等比缩放到模拟半角，扇面外缘仍与最外侧弹道同向 */ let m = 0; for (const x of ls) m = Math.max(m, Math.abs(x.endLocator?.angleOffsetRadian ?? 0)); return m > 0 ? (f.angleFull * Math.PI / 360) / m : 1; })();
    const drawCone = (R: number, halfDeg: number, tex: string) => { const hw = R * Math.tan(halfDeg * Math.PI / 180); this.decal(tex).set(h, P.x, P.z, dx, dz, hw, 0, R, (a, b) => [a, 1 - b]); shapes.push(`Cone ${halfDeg * 2}° r=${R}`); }; // 角度 = 全角（lastDims.angleFull 同）
    for (const t of s.targeters) {
      if (t.type === 'Range') {
        if (t.hideWithLineIndicator && hasLine) continue;
        const R = pl(t.overrideBaseRange, rank) ?? castRange; if (!R || R > HIDE) continue;
        const c = locPos(t.centerLocator, 0) ?? [P.x, P.z];
        if (GL) GL.circle(c[0], c[1], R, 'range');
        else if (t.textureOverrideName) this.decal(t.textureOverrideName).set(h, c[0], c[1], t.textureOrientation === 3 ? dx : 0, t.textureOrientation === 3 ? dz : 1, R, -R, R, (a, b) => [a, 1 - b]);
        else this.decal(G.circle).set(h, c[0], c[1], 0, 1, R, -R, R, (a, b) => [Math.abs(a * 2 - 1), Math.abs(b * 2 - 1)]); // 原版只给 1/4 圆（贴图左上角 = 圆心，弧在对角），四象限镜像
        shapes.push(`Range r=${R}`);
      } else if (t.type === 'Aoe') {
        const r = sim?.kind === 'aoe' ? sim.radius! : (pl(t.overrideRadius, rank) ?? rv(s.castRadius, rank) ?? 0); if (!r) continue;
        const clamp = castRange && castRange <= HIDE ? castRange : 0; const c = locPos(t.centerLocator, clamp); if (!c) continue;
        const or = t.textureOrientation === 3; if (GL) GL.circle(c[0], c[1], r, 'aoe'); else this.decal(t.textureRadiusOverrideName ?? G.aoe).set(h, c[0], c[1], or ? dx : 0, or ? dz : 1, r, -r, r, (a, b) => [a, 1 - b]);
        shapes.push(`Aoe r=${r}`);
        const trig = sim?.kind === 'aoe' ? sim.trigger : undefined; // audit_3 P1-2：陷阱外圈 = 作用 / 爆炸半径，内圈 = 触发半径
        if (trig && trig > 0 && Math.abs(trig - r) > 0.5) { if (GL) GL.circle(c[0], c[1], trig, 'aoe'); else this.decal(G.aoe).set(h, c[0], c[1], 0, 1, trig, -trig, trig, (a, b) => [a, 1 - b]); shapes.push(`Aoe r=${trig} trigger`); }
      } else if (t.type === 'Line') {
        if (slot === 'W' && P.def?.id === 'Sejuani') continue; // round3 R3-S-P2-4：瑟庄妮 W 的 wad 直线 targeter 改画模拟层第二段（见下方瑟庄妮分支）
        const simL = sim?.kind === 'line'; const W = simL ? sim!.width! : (pl(t.lineWidth, rank) ?? s.lineWidth ?? 0); if (!W) continue; // audit_3 P1-2 / P1-3：W = 弹道全宽（hw = W / 2）
        const R = simL ? sim!.range : (pl(t.overrideBaseRange, rank) ?? castRange);
        const S = locPos(fanK !== 1 ? { ...t.startLocator, angleOffsetRadian: (t.startLocator?.angleOffsetRadian ?? 0) * fanK } : t.startLocator, 0); if (!S) continue;
        let ex: number, ez: number; const eb = t.endLocator?.basePosition;
        if (t.startLocator?.basePosition === 2) { const [fx, fz] = [dx, dz]; const len = simL ? R : (pl(t.overrideBaseRange, rank) ?? t.endLocator?.distanceOffset ?? 0); ex = S[0] + fx * len; ez = S[1] + fz * len; }
        else if (eb === 2) { if (!tu) continue; const ux = tu.x - P.x, uz = tu.z - P.z, ul = Math.hypot(ux, uz) || 1; ex = P.x + ux / ul * R; ez = P.z + uz / ul * R; }
        else { const [fx, fz] = rot(dx, dz, (t.endLocator?.angleOffsetRadian ?? 0) * fanK); const len = t.lineStopsAtEndPosition ? Math.min(dl, R) : R; ex = P.x + fx * len; ez = P.z + fz * len; }
        let fx = ex - S[0], fz = ez - S[1]; let L = Math.hypot(fx, fz); if (L < 1) continue; fx /= L; fz /= L;
        const minL = t.minimumDisplayedRange; if (minL && L < minL) { L = minL; }
        const glob = !!t.useGlobalLineIndicator; const base = t.textureBaseOverrideName ?? (glob ? G.gLineBase : G.lineBase), tip = t.textureTargetOverrideName ?? (glob ? G.gLineTarget : G.lineTarget);
        const hw = W / 2; const A = t.arrowSize ?? W; // 箭头长度：arrowSize（XinZhao W / Sejuani R 有写），没写按线宽（非 wad 读数）
        const bodyL = Math.max(0, L - A);
        if (GL) GL.line(S[0], S[1], fx, fz, W, L, A);
        else { if (bodyL > 1) this.decal(base).set(h, S[0], S[1], fx, fz, hw, 0, bodyL, (a, b) => [a, 1 - b]); this.decal(tip).set(h, S[0], S[1], fx, fz, hw, bodyL, L, (a, b) => [a, 1 - b]); }
        shapes.push(`Line w=${W} L=${Math.round(L)}${glob ? ' global' : ''}`);
      } else if (t.type === 'Cone') {
        const simC = sim?.kind === 'cone'; const R = simC ? sim!.coneRange! : (t.coneRange ?? castRange); const halfDeg = simC ? sim!.angleFull! / 2 : (t.coneAngleDegrees ?? 30); const half = halfDeg * Math.PI / 180; // audit_3 P1-2：模拟全角 angle×angleScale 的一半；回退时 coneAngleDegrees 按半角
        void half; drawCone(R, halfDeg, t.textureConeOverrideName ?? G.cone);
      } else if (t.type === 'Wall') {
        const len = pl(t.length, rank) ?? 0, th = pl(t.thickness, rank) ?? 0; if (!len) continue;
        const c = locPos(t.centerLocator, 0) ?? [P.x, P.z]; const hw = len / 2; // 墙沿施法方向的垂直方向展开：贴图横向 = 墙长；纵向按贴图方形比例（未核实）
        this.decal(G.wall).set(h, c[0], c[1], dx, dz, hw, -hw, hw, (a, b) => [a, 1 - b]);
        shapes.push(`Wall len=${len} th=${th}`);
      }
    }
    // round3 P1-6：原版 targeter 没有 Cone、模拟层是锥（锤石 E：90° / 500）→ 补一个按模拟层取值的锥形指示器（贴图用全局锥形表）
    if (sim?.kind === 'cone' && !s.targeters.some(t => t.type === 'Cone')) drawCone(sim.coneRange!, sim.angleFull! / 2, G.cone);
    // gap vfx_aim：峡谷发光版里 AoE 技能总带最大施法距离圈（原版 targeter 没写 Range 的也补上；半径 = 同一个显示射程，超过 hideRangeAbove 不画）
    if (GL && !shapes.some(x => x.startsWith('Range')) && shapes.some(x => x.startsWith('Aoe')) && castRange > 0 && castRange <= HIDE) { GL.circle(P.x, P.z, castRange, 'range'); shapes.push(`Range r=${castRange} (vfx_aim)`); }
    if (slot === 'W' && P.def?.id === 'XinZhao') { const c = simAlsoCone(P, slot); if (c) { const R = c.range; if (c.angleFull >= 179.9) this.decal(G.circle).set(h, P.x, P.z, dx, dz, R, 0, R, (a, b) => [Math.abs(a * 2 - 1), b]); /* 180°：用圆形贴图的前半（同 Range 圈的四象限镜像取法） */ else { const hw = R * Math.tan(c.angleFull / 2 * Math.PI / 180); this.decal(G.cone).set(h, P.x, P.z, dx, dz, hw, 0, R, (a, b) => [a, 1 - b]); } shapes.push(`Cone ${c.angleFull}° r=${c.range} (also)`); } } // round3 R3-S-P2-2：赵信 W 扫击段（模拟层 cfg.also 180° 锥，coneRange）补画，指示器 = 判定
    if (slot === 'W' && P.def?.id === 'Sejuani') { const l = simAlsoLine(P, slot); if (l) { const A = l.width, bodyL = Math.max(0, l.range - A); if (GL) GL.line(P.x, P.z, dx, dz, l.width, l.range, A); else { if (bodyL > 1) this.decal(G.lineBase).set(h, P.x, P.z, dx, dz, l.width / 2, 0, bodyL, (a, b) => [a, 1 - b]); this.decal(G.lineTarget).set(h, P.x, P.z, dx, dz, l.width / 2, bodyL, l.range, (a, b) => [a, 1 - b]); } shapes.push(`Line w=${l.width} L=${Math.round(l.range)} (also)`); } } // round3 R3-S-P2-4：瑟庄妮 W 第二段（模拟层 cfg.also 直线，沿原朝向从施法结束位置打出）补画，宽 / 长取模拟层真值
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].hide();
    GL?.end();
    this.last = { slot, shapes }; this.lastDims = indicatorDims(P, slot, s, this.d.world().time);
  }
}
