/** gap #9 胜负横幅（原版对局结束 VICTORY / DEFEAT）。
 *  原版结构：UI.wad clientstates/gameplay/ux/endofgame/uibase —— EndOfGameMainScene（Layer 1000，SceneTransitionIn 0.5 s）里
 *  EOG_VictoryGroup / EOG_DefeatGroup 各一个 UiElementParticleSystemData（1600×1200 源分辨率，Anchor (0.5,0.5) 屏幕中心，IgnoreGlobalScale），
 *  播 UI.wad gameplay.endofgame.bin 的 VFX 系统 EoG_Victory_VFX / EoG_Defeat_VFX（16 个发射器）→ config/end_banner_vfx.json（tools/convert/endbanner_vfx.py 生成）。
 *  这里按原版发射器数据逐个播：单粒子、发射时刻 timeBeforeFirstEmission、寿命 particleLifetime（-1 = 一直在）、emitOffset、birthScale × scale 曲线、
 *  birthColor × Color 曲线、alphaErosionDefinition 溶解（驱动曲线 + 溶解图通道 + feather，公式和 src/render/vfx 一致）、pass 排序。
 *  只在本文件自绘 blendMode 1 且不用 paletteTexture / flipbook 的 6 个发射器：底板（Erode → Intro_GreyPack3）、字样（溶解出现 → Intro_GreyPack5）、全屏压暗（Avatar / Avatar1）。
 *  其余 10 个（Erode1 / Intro_GreyPack6 调色板发光，Intro_GreyPack / 1 / 2 / 7–11 flipbook 烟雾）走 src/render/vfx/uiSpace.ts，与这 6 个共用同一 VFX 时钟和像素映射。?eog=0 关掉这 10 个，用于对照录屏。
 *  贴图：中文客户端 UI.zh_CN.wad 的「胜利」「失败」字样 + UI.wad 底板 / 溶解图（tools/convert/endbanner_png.ts 解码，不进 git）。
 *  音效：原版 Play_sfx_Env_SRUAP_Victory_Banner / Play_sfx_Evn_SRUAP_Defeat_Banner + 播音员 + 胜负音乐，本来就由 gameSound 在 OUTRO.slowDur 播（'end' 事件），这里不重复播。
 *  只用 ui.ts 的 UiNode / UiLayer；不碰 H.banner、announcementBanner.ts。
 */
import * as THREE from 'three';
import { UiNode, type UiLayer, type Screen } from './ui';
import { UiVfx } from '../render/vfx/uiSpace';
import V from '../../config/end_banner_vfx.json';
import CFG from '../../config/end_banner.json';

/** ?eog=0：只播原来的 6 个发射器，用于对照录屏。默认把其余 10 个也接上。 */
const EXTRA = typeof location === 'undefined' || !/(?:^|[?&])eog=0(?:&|$)/.test(location.search);

const BASE = '/riot/ux/endofgame/';
const url = (p: string) => BASE + p.toLowerCase().replace(/\.tex$/, '').replace(/\//g, '_') + '.png';
type Curve = { c?: number[]; times?: number[]; values?: number[][] } | null | undefined;
/** ValueFloat / Vector / Color：有动态曲线按 times 线性插值（k = 粒子年龄 / 寿命），否则常量 */
function curve(v: Curve, k: number, def: number[]): number[] {
  if (!v) return def;
  if (v.times && v.values && v.values.length) {
    const T = v.times, X = v.values; if (k <= T[0]) return X[0]; if (k >= T[T.length - 1]) return X[X.length - 1];
    for (let i = 1; i < T.length; i++) if (k <= T[i]) { const f = (k - T[i - 1]) / Math.max(1e-6, T[i] - T[i - 1]); return X[i].map((x, j) => X[i - 1][j] + (x - X[i - 1][j]) * f); }
  }
  return v.c ?? def;
}
type Em = (typeof V)['victory']['emitters'][number] & { erosion?: any };
/** nexus_v3：峡谷结算演出里全屏黑色压暗层的 alpha 乘数（非 wad 读数，按参考帧边缘亮度量出，README） */
const RIFT_DIM: Record<string, number> = { Avatar: 0, Avatar1: 0 }; // video_pixel_1to1_v6：峡谷手机端去掉横幅周围那团不规则黑色压暗（官方 WR 是整屏均匀压暗，改由 gameApp stepOutro 的全屏 dim 做）
export const playable = (e: Em) => e.blendMode === 1 && !e.palette && !e.texDiv;

class Particle extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh;
  constructor(ui: UiLayer, public e: Em, z: number) {
    super(ui);
    const er = e.erosion; const ch = (er?.mixer ?? [0, 0, 0, 1]) as number[];
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { map: { value: null }, ero: { value: null }, uHasEro: { value: er ? 1 : 0 }, uCh: { value: new THREE.Vector4(ch[0], ch[1], ch[2], ch[3]) },
        uFeather: { value: new THREE.Vector2(er?.featherIn ?? CFG.erosionFeatherDefault.value, er?.featherOut ?? CFG.erosionFeatherDefault.value) }, uDrive: { value: 0 }, uColor: { value: new THREE.Vector4(1, 1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D map; uniform sampler2D ero; uniform float uHasEro; uniform vec4 uCh; uniform vec2 uFeather; uniform float uDrive; uniform vec4 uColor; varying vec2 vUv;
        void main(){ vec4 c = texture2D(map, vUv) * uColor;
          if (uHasEro > 0.5) { float e = dot(texture2D(ero, vUv), uCh); c.a *= smoothstep(uDrive - uFeather.x, uDrive + uFeather.y, e); } // 同 src/render/vfx/shaders.ts 的溶解口径
          if (c.a <= 0.001) discard; gl_FragColor = c; }`,
    });
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    if (e.texture) ui.tex(url(e.texture), t => { this.mat.uniforms.map.value = t; });
    if (er?.map) ui.tex(url(er.map), t => { this.mat.uniforms.ero.value = t; });
    this.setVisible(false);
  }
}

/** 一局一个：buildOutro 时 new，stepOutro 每帧 update */
export class EndBanner {
  readonly kind: 'victory' | 'defeat'; readonly emitters: Em[]; readonly skipped: string[];
  private parts: Particle[] = []; private extra: UiVfx | null = null; private t = -1;
  /** layout：可选，按屏幕宽高给出横幅中心和 1 粒子单位对应的界面像素（不给 = 原版：屏幕正中、按高度 1600×1200 缩放；大乱斗走这条，不变） */
  constructor(private ui: UiLayer, screen: Screen, win: boolean, private layout?: (w: number, h: number) => { cx: number; cy: number; s: number }) {
    this.kind = win ? 'victory' : 'defeat';
    const all = (V as any)[this.kind].emitters as Em[];
    this.emitters = all.filter(playable); this.skipped = all.filter(e => !playable(e)).map(e => e.name);
    const zOf = (e: { pass?: number }) => 2 + ((e.pass ?? 0) - 9900) / 100; // pass 9900…9999 → z 2…3（在原来排字 4–6 之下，排字已隐藏）
    const order = [...this.emitters].sort((a, b) => a.pass - b.pass);
    screen.build(() => {
      for (const e of order) this.parts.push(new Particle(ui, e, zOf(e)));
      if (EXTRA) this.extra = new UiVfx(ui, this.skipped.map(n => all.find(e => e.name === n)!).filter(e => !(layout && /Subtract/i.test((e as any).texture ?? ''))), zOf); // video_pixel_1to1_v6：峡谷手机端不播 EoG_FB_Subtract 减色烟（录屏里是一块块黑斑；官方 WR 是棕红烟环 + 冰蓝碎晶）
    });
  }
  /** 隐藏原来的排字横幅（Beaufort「VICTORY」+ 胜负图标 + 副标题 + 半透明条）；H.outro.black（转场黑场）保留 */
  hideLegacy(o: any) { for (const k of ['dim', 'icon', 'word', 'glow', 'sub']) o?.[k]?.setVisible?.(false); }
  /** outroT = 结束演出已过的真实秒数；slowDur = OUTRO.slowDur。VFX 时间 = outroT − slowDur + syncAt */
  update(outroT: number, slowDur: number) {
    const t = outroT - slowDur + CFG.syncAt.value; this.t = t;
    const w = this.ui.width, h = this.ui.height; const el = (V as any)[this.kind].element; const L = this.layout?.(w, h);
    const s = L ? L.s : h / el.srcRes[1] * CFG.unitsPerSrcPx.value;
    const cx = L ? L.cx : w / 2, cy = L ? L.cy : h / 2; // 原版：Anchor (0.5, 0.5)，Size 1600×1200 → 元素中心 = 屏幕中心
    const scene = Math.max(0, Math.min(1, t / (V as any).scene.transitionIn)); // EndOfGameMainScene SceneTransitionIn 0.5 s
    for (const p of this.parts) {
      const e = p.e; const age = t - e.t0; const life = e.life ?? -1;
      const alive = age >= 0 && (life < 0 || age <= life); p.setVisible(alive); if (!alive) continue;
      const k = life > 0 ? age / life : 0;
      const bs = curve(e.birthScale, 0, [1, 1, 1]); const sc = curve(e.scale, k, [1, 1, 1]);
      const sx = bs[0] * sc[0], sy = (e.uniformScale ? bs[0] * sc[0] : bs[1] * sc[1]);
      const pos = curve(e.emitterPosition, 0, [0, 0, 0]); const off = e.offset ?? [0, 0, 0];
      const x = cx + (pos[0] + off[0]) * s, y = cy - (pos[1] + off[1]) * s; // 粒子 y 向上
      p.mesh.scale.set(2 * sx * s, 2 * sy * s, 1); p.mesh.position.set(x, -y, 0);
      const bc = curve(e.birthColor, 0, [1, 1, 1, 1]); const c = curve(e.color, k, [1, 1, 1, 1]);
      const dim = L ? RIFT_DIM[e.name] ?? 1 : 1; // nexus_v3：只峡谷，全屏黑色压暗层（Avatar / Avatar1）的 alpha 乘数；大乱斗不变
      p.mat.uniforms.uColor.value.set(bc[0] * c[0], bc[1] * c[1], bc[2] * c[2], bc[3] * c[3] * scene * dim);
      if (e.erosion) p.mat.uniforms.uDrive.value = curve(e.erosion.drive, k, [0])[0];
    }
    if (this.extra) this.extra.setTime(t, { cx, cy, s, fade: scene, upright: !!L }); // upright：只峡谷（有 layout）修正非 flipbook 贴图上下颠倒，见 uiSpace.ts
  }
  /** 调试 / 录屏日志 */
  get state() {
    return { kind: this.kind, t: this.t, visible: this.parts.filter(p => p.visible).map(p => p.e.name), extra: this.extra?.visible ?? [], skipped: EXTRA ? [] : this.skipped };
  }
}
