import * as THREE from 'three';
import type { UiLayer } from './ui';
import { Label } from './ui';
import { XpRingBatch } from './xpRing';
import type { Unit } from '../game/sim/world';
import LAYOUT from '../../config/healthbars_layout.json';
import CFG from '../../config/healthbars.json';

/**
 * 头顶血条（gap：原版贴图）。按 UI.wad lolfloatinginfobars 的布局画：底框、血条（PerPixelUvsX = 按血量裁切贴图而不是拉伸）、护盾段、
 * 刻度、资源条、等级块、名字。贴图是 floatinghealthbars/spotlighthealthbaratlas.tex 整张转出的 png（tools/convert/healthbars_png.ts）。
 * 元素数据：config/healthbars_layout.json（wad 读数）；可改参数和非 wad 读数：config/healthbars.json。
 *
 * 对外接口：
 *  - HealthBars.begin() / unit(...) / end()：每帧画一遍（gameApp updateHud 里挂接）
 *  - setVisibilityFn((unitId) => boolean)：默认全 true；返回 false 时该单位的血条和名字一起隐藏（迷雾 / 回城 / 隐身由主线在外面调）
 *  - barAnchorY(u, modelTop) / getBarAnchorY(unitId)：血条挂点高度（世界单位，从脚底算）；跟随特效、战斗飘字按这个对齐
 *  - PlayerResourceBars：底部状态栏的血条 / 蓝条（playerframe/uibase PlayerResourceBars 的原版贴图）
 */
type El = { type: string; pos?: number[]; size?: number[]; uv?: number[]; tex?: string; layer?: number; perPixelUvsX?: boolean };
type Style = { class: string; roles: Record<string, string>; microTicksPerStandardTick?: [number, number][]; LevelTextColorAlly?: number[]; LevelTextColorEnemy?: number[]; LevelTextColorSelfColorblind?: number[] };
const ELS = (LAYOUT as any).elements as Record<string, El>;
const PF = (LAYOUT as any).playerFrame as Record<string, El>;
const STY = (LAYOUT as any).styles as Record<string, Style>;
const HUDC = (LAYOUT as any).hudColors as Record<string, number[]>;
const C: any = CFG;
const ATLAS_SIZE: Record<string, [number, number]> = { spotlighthealthbaratlas: [512, 512], clarity_hudatlas: [1024, 1024] };
const rgb = (a: number[]) => (a[0] << 16) | (a[1] << 8) | a[2];
const bgr = (a?: number[]) => (a ? (a[2] << 16) | (a[1] << 8) | a[0] : 0xffffff); // bin 的 RGBA 字段实际按 B,G,R 存（见 healthbars_layout.py）

// ---- 血条挂点（可见性 / 高度对外接口） ----
let visFn: (unitId: number) => boolean = () => true;
/** 迷雾 / 回城 / 隐身：返回 false 时隐藏该单位的血条和名字。默认全部返回 true */
export function setVisibilityFn(fn: ((unitId: number) => boolean) | null) { visFn = fn ?? (() => true); }
const anchors = new Map<number, number>();
const anchorCfg = (u: Unit) => C.anchor[u.kind === 'champion' ? 'champion' : u.kind === 'minion' ? 'minion' : u.kind === 'monster' ? 'monster' : 'structure'];
/** 计算并登记单位的血条挂点高度（世界单位，从脚底算）：max(minHeight, 模型顶 + aboveModelTop)，见 config/healthbars.json anchor（非 wad 读数） */
export function barAnchorY(u: Unit, modelTop: number) { const a = anchorCfg(u); const y = Math.max(a.minHeight, modelTop + a.aboveModelTop); anchors.set(u.id, y); return y; }
/** 查询血条挂点高度（没登记过返回 undefined） */
export function getBarAnchorY(unitId: number) { return anchors.get(unitId); }

// ---- 贴图批：一个图集一个 InstancedMesh，实例 = 屏幕矩形 + 图集 UV + 乘色 ----
const VS = `
attribute vec4 aRect; attribute vec4 aUv; attribute vec4 aTint;
varying vec2 vUv; varying vec4 vTint;
void main(){ vTint = aTint; vUv = vec2(mix(aUv.x, aUv.z, uv.x), mix(aUv.w, aUv.y, uv.y));
  vec2 p = aRect.xy + vec2(uv.x, 1.0 - uv.y) * aRect.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0); }`;
const FS = `
uniform sampler2D uTex; varying vec2 vUv; varying vec4 vTint;
void main(){ vec4 c = texture2D(uTex, vUv); gl_FragColor = vec4(c.rgb * vTint.rgb, c.a * vTint.a); }`;
class SpriteBatch {
  mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; rect: Float32Array; uvs: Float32Array; tint: Float32Array; n = 0; W: number; H: number;
  constructor(ui: UiLayer, atlas: string, order: number, public max = 4096) {
    [this.W, this.H] = ATLAS_SIZE[atlas];
    const g = this.geo = new THREE.InstancedBufferGeometry(); const pg = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
    g.index = pg.index; g.setAttribute('position', pg.getAttribute('position')); g.setAttribute('uv', pg.getAttribute('uv'));
    this.rect = new Float32Array(max * 4); this.uvs = new Float32Array(max * 4); this.tint = new Float32Array(max * 4);
    g.setAttribute('aRect', new THREE.InstancedBufferAttribute(this.rect, 4)); g.setAttribute('aUv', new THREE.InstancedBufferAttribute(this.uvs, 4)); g.setAttribute('aTint', new THREE.InstancedBufferAttribute(this.tint, 4));
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTex: { value: null } } });
    ui.tex(C.atlasUrl + atlas + '.png', t => { t.flipY = true; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; m.uniforms.uTex.value = t; });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; (ui.parent ?? ui.root).add(this.mesh);
    g.instanceCount = 0;
  }
  /** 审查 audit_1 P1-3（只峡谷，HealthBars.snapPR 设）：> 0 时把矩形左上角吸附到 1/pr 像素网格（pr = renderer.getPixelRatio()）；0 = 原样（大乱斗） */
  pr = 0;
  begin() { this.n = 0; }
  /** 屏幕矩形 (x,y,w,h) ← 图集像素 UV (u0,v0,u1,v1)，tint=0xRRGGBB */
  push(x: number, y: number, w: number, h: number, uv: number[], tint = 0xffffff, alpha = 1) {
    if (this.n >= this.max || w <= 0 || h <= 0) return; const i = this.n++;
    const pr = this.pr; if (pr > 0) { x = Math.round(x * pr) / pr; y = Math.round(y * pr) / pr; }
    const o = i * 4, R = this.rect, U = this.uvs, T = this.tint; // 审查复测 M-1（audit_4 P2-4）：直接按下标写，不再每个元素建 3 个临时数组
    R[o] = x; R[o + 1] = y; R[o + 2] = w; R[o + 3] = h;
    U[o] = uv[0] / this.W; U[o + 1] = 1 - uv[1] / this.H; U[o + 2] = uv[2] / this.W; U[o + 3] = 1 - uv[3] / this.H;
    T[o] = ((tint >> 16) & 255) / 255; T[o + 1] = ((tint >> 8) & 255) / 255; T[o + 2] = (tint & 255) / 255; T[o + 3] = alpha;
  }
  end() { // 审查复测 M-1（audit_4 P2-4）：只上传本帧用到的 n 个实例（原来每帧整块 4096 容量 × 3 个缓冲 bufferSubData）；n = 0 时不画也不传
    const g = this.geo; g.instanceCount = this.n; if (!this.n) return;
    for (const k of SpriteBatch.ATTRS) { const a = g.getAttribute(k) as THREE.InstancedBufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
  }
  private static readonly ATTRS = ['aRect', 'aUv', 'aTint'] as const;
}

/** 审查复测 M-1：裁切条的临时 UV（push 内立即拷进实例缓冲，可复用） */
const UV_TMP = [0, 0, 0, 0];
/** 一个元素按挂点画到屏幕：pos/size 是布局像素，anchor 是 AnchorBase 的位置；frac<1 时按 PerPixelUvsX 从左往右裁切（f0..f1 区间） */
function drawEl(b: SpriteBatch, e: El | undefined, ax: number, ay: number, sx: number, sy: number, s: number, tint = 0xffffff, f0 = 0, f1 = 1, uvOverride?: number[]) {
  const uv = uvOverride ?? e?.uv; if (!e?.pos || !e.size || !uv) return;
  const x = sx + (e.pos[0] - ax) * s, y = sy + (e.pos[1] - ay) * s, w = e.size[0] * s, h = e.size[1] * s;
  if (f0 <= 0 && f1 >= 1) { b.push(x, y, w, h, uv, tint); return; }
  const a = Math.max(0, f0), c = Math.min(1, f1); if (c <= a) return;
  const du = uv[2] - uv[0];
  const q = UV_TMP; q[0] = uv[0] + du * a; q[1] = uv[1]; q[2] = uv[0] + du * c; q[3] = uv[3]; b.push(x + w * a, y, w * (c - a), h, q, tint); // 审查复测 M-1：push 立刻拷走，临时 UV 复用
}
const el = (scene: string, role: string) => { const n = STY[scene]?.roles[role]; return n ? ELS[n] : undefined; };
const elN = (name: string) => ELS[name];

export type Rel = 'self' | 'ally' | 'enemy' | 'neutral';
export class HealthBars {
  /** gameplay1 xp_ring（只峡谷，gameApp 设）：英雄头顶血条左边的等级位画成圆圈 + 外圈经验环。null = 原版方块等级块（大乱斗 / 默认）。fill 返回 0..1 */
  private ringFill: ((u: Unit) => number) | null = null; private rings: XpRingBatch | null = null;
  enableXpRing(fill: (u: Unit) => number) { this.ringFill = fill; if (!this.rings) this.rings = this.build(() => new XpRingBatch(this.ui, 2, { light: C.xpRing.light, dark: C.xpRing.dark, track: C.xpRing.track, discAlpha: C.xpRing.discAlpha, clockwise: C.xpRing.clockwise })); }
  b: SpriteBatch; names: Label[] = []; levels: Label[] = []; nT = 0;
  get n() { return this.b.n; } get geo() { return this.b.geo; } get mesh() { return this.b.mesh; } get rect() { return this.b.rect; } get val() { return this.b.uvs; }
  constructor(public ui: UiLayer, private build: <T>(fn: () => T) => T = f => f()) { this.b = new SpriteBatch(ui, 'spotlighthealthbaratlas', 1); }
  /** release_full P1-1：英雄头顶血条整体缩放（默认 1 = 原样；gameApp 只在峡谷手机 map11 + 触屏设 0.54 → 血条身 105×0.54 = 56.7 px（A19），原 bars.ts 的 0.54 上限已删，对齐手游参考）。名字 / 等级字号同步收敛但有下限，保证清晰 */
  champScale = 1;
  /** 审查 audit_1 P1-3：峡谷由 gameApp 每帧给 renderer.getPixelRatio()（0 = 关，大乱斗 / 桌面旧行为逐字不变）。开时：坐标吸附像素网格、刻度宽下限 1/pr、刻度 UV 取 texel 中心 */
  snapPR: () => number = () => 0;
  /** 测试钩子 H8（只读）：本帧所有贴图实例的屏幕矩形 [x, y, w, h, …]（UI 像素） */
  rectAll() { return Array.from(this.b.rect.subarray(0, this.b.n * 4)); }
  /** 刻度 UV：吸附开时取 texel 中心（u 两端都收到 u0 + 0.5，v 各收 0.5），双线性不采到邻近像素 */
  private static TICK_UV_C: number[] = (() => { const t = C.ticks.tickUv as number[]; return [t[0] + 0.5, t[1] + 0.5, t[0] + 0.5, t[3] - 0.5]; })();
  private tickUv(): number[] { return this.b.pr > 0 ? HealthBars.TICK_UV_C : C.ticks.tickUv; }
  private fontK() { return this.champScale < 1 ? Math.max(0.74, this.champScale) : 1; }
  begin() { this.b.begin(); this.b.pr = this.snapPR(); this.nT = 0; this.rings?.begin(); }
  /** 该单位此帧是否显示血条（可见性接口） */
  visible(u: Unit) { return visFn(u.id); }
  private label(arr: Label[], i: number, font: string, size: number) {
    let l = arr[i]; if (!l) { l = this.build(() => new Label(this.ui, 0, 0, '', { font, size, color: 0xffffff, anchorX: 'center', z: 3 })); arr[i] = l; } return l;
  }
  styleOf(u: Unit): string {
    const S = C.styleFor;
    if (u.kind === 'champion') return S.champion;
    if (u.kind === 'minion') return S.minion[u.sub] ?? S.minion.melee;
    if (u.kind === 'monster') { const s = u.sub ?? ''; if (rx(S.monsterEpic.match).test(s)) return S.monsterEpic.style; if (rx(S.monsterObj.match).test(s)) return S.monsterObj.style; if (rx(S.monsterSmall.match).test(s)) return S.monsterSmall.style; return S.monsterLarge; } // r3_aram_alloc：正则按模式缓存，不再每个野怪每帧 new RegExp（同一模式同一结果）
    return S[u.kind] ?? 'FHBStructure';
  }
  /** 画一个单位：(sx, sy) = 挂点投到屏幕上的像素位置（布局里 AnchorBase 对齐到这里） */
  unit(u: Unit, sx: number, sy: number, rel: Rel) {
    if (!this.visible(u)) return;
    const scene = this.styleOf(u); const st = STY[scene]; if (!st) return;
    const anc = el(scene, 'Anchor'); const ax = anc?.pos?.[0] ?? 0, ay = anc?.pos?.[1] ?? 0; const s = C.scale.value * (scene === C.styleFor.champion ? this.champScale : 1); // release_full P1-1：英雄血条按 champScale 绕挂点缩放（只峡谷手机设 < 1）
    const hp = Math.max(0, u.hp), sh = Math.max(0, u.shield ?? 0), tot = Math.max(u.maxHp, hp + sh) || 1;
    if (scene === C.styleFor.champion) return this.champ(u, st, scene, ax, ay, sx, sy, s, rel, hp / tot, sh / tot, tot);
    const T = C.tint; const key = u.kind === 'minion' ? 'minion' : u.kind === 'monster' ? 'monster' : 'structure';
    const tint = bgrName(T[key][rel] ?? T[key].enemy ?? T[key].neutral);
    drawEl(this.b, el(scene, 'border'), ax, ay, sx, sy, s);
    drawEl(this.b, el(scene, 'bar_DefaultBar') ?? el(scene, 'DefaultBar'), ax, ay, sx, sy, s, tint, 0, hp / tot);
    if (sh > 0) drawEl(this.b, el(scene, 'AllShieldBar'), ax, ay, sx, sy, s, 0xffffff, hp / tot, (hp + sh) / tot);
    // gameplay1 R2（B4）：外塔镀层分隔线（u.ai.plates 只由峡谷 Plating 设置；大乱斗塔没有这个字段 → 不画，像素不变）。
    // 原版镀层在血条上的样式没有本地素材，借用英雄血条刻度的贴图（C.ticks.tickUv）画 4 条分隔；真机未核实
    const plates = u.ai?.plates as number | undefined;
    if (plates && plates > 0) {
      const bar = el(scene, 'bar_DefaultBar') ?? el(scene, 'DefaultBar');
      if (bar?.pos && bar.size) { const bw = bar.size[0] * s, bh = bar.size[1] * s, bx = sx + (bar.pos[0] - ax) * s, by = sy + (bar.pos[1] - ay) * s; const n = 5; for (let k = 1; k < n; k++) { const f = k / n; if (f < hp / tot) this.b.push(bx + bw * f - s, by, 2 * s, bh, this.tickUv(), 0xffffff); } }
    }
  }
  private champ(u: Unit, st: Style, scene: string, ax: number, ay: number, sx: number, sy: number, s: number, rel: Rel, fh: number, fs: number, tot: number) {
    const r = rel === 'neutral' ? 'enemy' : rel;
    const E = champEls(scene, r); // r3_aram_alloc：布局元素缓存（见 champEls）
    const ringOn = !!(this.ringFill && this.rings); const bd = E.bd;
    if (ringOn && bd?.pos && bd.size && bd.uv) { // xpRing：不画方块等级块；底框去掉左边的方块槽（cropBorderX 个布局像素），那里画圆圈
      const X = C.xpRing.cropBorderX as number; const k = X / bd.size[0]; const uv = E.cropUv ??= [bd.uv[0] + (bd.uv[2] - bd.uv[0]) * k, bd.uv[1], bd.uv[2], bd.uv[3]]; // push 立刻拷进实例缓冲，裁切 UV 只算一次
      this.b.push(sx + (bd.pos[0] + X - ax) * s, sy + (bd.pos[1] - ay) * s, (bd.size[0] - X) * s, bd.size[1] * s, uv, 0xffffff);
    } else {
      drawEl(this.b, E.lvBox, ax, ay, sx, sy, s);
      drawEl(this.b, bd, ax, ay, sx, sy, s);
    }
    if (u.maxMp > 0) {
      const par = u.parType === 'energy' ? (C.parType.energy ?? 'Yellow') : C.parType.mana;
      if (par) drawEl(this.b, parEl(E, scene, par), ax, ay, sx, sy, s, 0xffffff, 0, u.mp / u.maxMp);
    }
    const bar = E.bar;
    drawEl(this.b, bar, ax, ay, sx, sy, s, 0xffffff, 0, fh);
    if (fs > 0) drawEl(this.b, E.shield, ax, ay, sx, sy, s, 0xffffff, fh, fh + fs);
    // 刻度：每 standardHp 一条粗刻度，中间细刻度（条数按 bin 表）
    const tk = E.tk, mk = E.mk; const uv = this.tickUv(); const minW = this.b.pr > 0 ? 1 / this.b.pr : 0;
    if (bar?.pos && bar.size && tk?.size && mk?.size) {
      const per = C.ticks.standardHp; let micro = C.ticks.microBelow3000; const mt = st.microTicksPerStandardTick; if (mt) for (let q = 0; q < mt.length; q++) if (u.maxHp >= mt[q][0]) micro = mt[q][1];
      const bw = bar.size[0] * s, bx = sx + (bar.pos[0] - ax) * s, by = sy + (bar.pos[1] - ay) * s; const lim = Math.min(1, fh + fs);
      for (let k = 1; k * per / (micro + 1) < tot; k++) {
        const f = k * per / (micro + 1) / tot; if (f >= lim) break; const major = k % (micro + 1) === 0; const e = major ? tk : mk;
        this.b.push(bx + bw * f - (major ? 1 : 0.5) * s, by, Math.max(e.size![0] * s, minW), e.size![1] * s, uv, 0xffffff); // P1-3：刻度宽下限 1/pr（手机 0.6 倍时细刻度不再 0.6 像素）
      }
    }
    // 等级 / 名字
    const lt = E.lt, nt = E.nt; const A = C.anchor.champion; const i = this.nT++;
    if (lt?.pos && lt.size) {
      const lfs = Math.round(C.fonts.level.size * this.fontK() * 2) / 2; const L = this.label(this.levels, i, C.fonts.level.url, lfs); L.setVisible(true);
      const col = r === 'self' ? 0xf7f7f7 : bgr(r === 'ally' ? st.LevelTextColorAlly : st.LevelTextColorEnemy);
      L.setColor(col); L.set(String(u.level)); L.move(sx + ((ringOn ? C.xpRing.center[0] : lt.pos[0] + lt.size[0] / 2) - ax) * s, sy + (lt.pos[1] - ay) * s + (lt.size[1] * s - lfs) / 2 + A.levelOffsetY + (ringOn ? (C.xpRing.center[1] - (lt.pos[1] + lt.size[1] / 2)) * s : 0));
      if (ringOn) { const R = C.xpRing; const maxed = u.level >= R.maxLevel; this.rings!.push(sx + (R.center[0] - ax) * s, sy + (R.center[1] - ay) * s, maxed ? 1 : Math.max(0, Math.min(1, this.ringFill!(u))), R.rDisc * s, R.rIn * s, R.rOut * s, R.disc[r === 'enemy' ? 'enemy' : r === 'self' ? 'self' : 'ally'], maxed); }
    }
    if (nt?.pos && nt.size && C.showText.name) {
      const nfs = Math.round(C.fonts.name.size * this.fontK() * 2) / 2; const N = this.label(this.names, i, C.fonts.name.url, nfs); N.setVisible(true); N.setColor(rgb(C.fonts.name.color)); N.set(u.name ?? '');
      N.move(sx + (nt.pos[0] + nt.size[0] / 2 - ax) * s, sy + (nt.pos[1] - ay) * s + (nt.size[1] * s - nfs) / 2 + A.nameOffsetY);
    }
  }
  end() { this.b.end(); this.rings?.end(); for (let i = this.nT; i < this.levels.length; i++) this.levels[i]?.setVisible(false); for (let i = this.nT; i < this.names.length; i++) this.names[i]?.setVisible(false); }
  /** 回大厅等：全部清掉 */
  clear() { this.begin(); this.end(); }
}
/** r3_aram_alloc：RegExp 缓存（模式串 → 已编译正则；非 g / y 标志，test 无状态） */
const RX = new Map<string, RegExp>();
function rx(p: string): RegExp { let r = RX.get(p); if (!r) { r = new RegExp(p); RX.set(p, r); } return r; }
/** r3_aram_alloc：英雄血条用到的布局元素按 (scene, 相对阵营) 缓存。ELS / STY / C 都是只读 JSON，名字只由 scene、r、parType 决定，
 *  原来每个英雄每帧拼 8–10 个模板字符串再查表；现在第一次查完就复用（结果是同一批对象引用）。 */
interface ChampEls { lvBox: El | undefined; bd: El | undefined; bar: El | undefined; shield: El | undefined; tk: El | undefined; mk: El | undefined; lt: El | undefined; nt: El | undefined; par: Record<string, El | undefined>; cropUv: number[] | null }
const CHAMP_ELS = new Map<string, ChampEls>();
function champEls(scene: string, r: Rel): ChampEls {
  const key = scene + '|' + r; let c = CHAMP_ELS.get(key); if (c) return c;
  c = { lvBox: elN(`${scene}/Borders/ChampFHB_LevelBox_Default_${C.levelBox[r]}`), bd: el(scene, 'border') ?? elN(`${scene}/Borders/ChampFHB_Border_Default`), bar: elN(`${scene}/Meters/ChampHP_BarTexture${C.champBarType[r]}`),
    shield: elN(`${scene}/Meters/ChampHP_AShieldBarTexture`), tk: elN(`${scene}/TicksTips/ChampHP_Tick`), mk: elN(`${scene}/TicksTips/ChampHP_MicroTick`),
    lt: elN(`${scene}/Text/ChampFHB_Text_Level`), nt: elN(`${scene}/Text/ChampFHB_Text_Name`), par: {}, cropUv: null };
  CHAMP_ELS.set(key, c); return c;
}
function parEl(c: ChampEls, scene: string, par: string): El | undefined { if (par in c.par) return c.par[par]; return (c.par[par] = elN(`${scene}/ParTypeData/ChampPAR_BarTexture${par}`)); }
function bgrName(k: string) { const a = HUDC[k]; return a ? rgb(a) : 0xffffff; } // hudColors 在 layout 里已经转成 RGB

/** 底部状态栏血条 / 蓝条：原版 playerframe/uibase PlayerResourceBars（clarity_hudatlas）。只换这两条的外观，位置沿用现有 HUD 布局 */
export class PlayerResourceBars {
  b: SpriteBatch;
  constructor(ui: UiLayer, public hp: { x: number; y: number; w: number; h: number }, public mp: { x: number; y: number; w: number; h: number }) { this.b = new SpriteBatch(ui, 'clarity_hudatlas', 3, 16); }
  private meter(r: { x: number; y: number; w: number; h: number }, pre: string, bar: string, f: number, skin = false) {
    const base = `PlayerResourceBars/${pre}Meter`;
    const skins = `PlayerResourceBars/${pre}MeterSkins`;
    const g = (n: string) => (skin ? PF[`${skins}/${n}`] : undefined) ?? PF[`${base}/${n}`] ?? PF[`${skins}/${n}`];
    const bd = g(`${pre === 'PlayerHP' ? 'PlayerHP' : 'PlayerPar'}_Backdrop`), bt = g(bar), bl = g(`${pre === 'PlayerHP' ? 'PlayerHP' : 'PlayerPar'}_BookendLeft`), br = g(`${pre === 'PlayerHP' ? 'PlayerHP' : 'PlayerPar'}_BookendRight`);
    if (!bd?.uv || !bt?.uv) return;
    const k = r.h / (bd.size?.[1] ?? 18); // 高度对齐现有 HUD 行高，宽度按现有布局拉
    this.b.push(r.x, r.y, r.w, r.h, bd.uv);
    const c = Math.max(0, Math.min(1, f)); if (c > 0) { const du = bt.uv[2] - bt.uv[0]; const q = UV_TMP; q[0] = bt.uv[0]; q[1] = bt.uv[1]; q[2] = bt.uv[0] + du * c; q[3] = bt.uv[3]; this.b.push(r.x, r.y, r.w * c, r.h, q); }
    if (bl?.uv && bl.size) this.b.push(r.x - bl.size[0] * k, r.y, bl.size[0] * k, r.h, bl.uv);
    if (br?.uv && br.size) this.b.push(r.x + r.w, r.y, br.size[0] * k, r.h, br.uv);
  }
  update(P: Unit) {
    this.b.begin();
    this.meter(this.hp, 'PlayerHP', 'PlayerHP_BarTextureGreen', P.hp / Math.max(1, P.maxHp));
    if (P.maxMp > 0) {
      const energy = P.parType === 'energy';
      const bar = energy ? 'PlayerPar_BarTextureYellow' : 'PlayerPar_BarTextureBlue';
      this.meter(this.mp, 'PlayerPAR', bar, P.mp / P.maxMp, energy);
    }
    this.b.end();
  }
}
