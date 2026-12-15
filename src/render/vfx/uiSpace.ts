/** UI / 屏幕空间 VFX：挂到 UiLayer，用绝对时间 setTime(t) 驱动。
 *  着色与世界粒子共用 shaders.FS（paletteTexture、溶解、flipbook UV、减法/叠加/透明混合）。
 *  坐标与 EndBanner 的 6 个发射器一致：1 粒子单位 = 1 源像素（unitsPerSrcPx，非 wad 读数），粒子 y 向上，
 *  画面位置 = 屏幕中心 + (emitterPosition + emitOffset) × s，面片边长 = 2 × scale × s。
 *  结束演出慢放时由调用方把 VFX 时间算好再传入（EndBanner：t = outroT − slowDur + syncAt）。
 */
import * as THREE from 'three';
import { MESH_VS, FS } from './shaders';
import { keepDstAlpha } from './runtime';
import { UiNode, type UiLayer } from '../../ui/ui';
import CFG from '../../../config/end_banner.json';

const BASE = '/riot/ux/endofgame/';
const urlOf = (p: string) => BASE + p.toLowerCase().replace(/\.tex$/, '').replace(/\//g, '_') + '.png';

type Curve = { c?: number[]; times?: number[]; values?: number[][] } | null | undefined;
function curve(v: Curve, k: number, def: number[]): number[] {
  if (!v) return def;
  if (v.times && v.values && v.values.length) {
    const T = v.times, X = v.values; if (k <= T[0]) return X[0]; if (k >= T[T.length - 1]) return X[X.length - 1];
    for (let i = 1; i < T.length; i++) if (k <= T[i]) { const f = (k - T[i - 1]) / Math.max(1e-6, T[i] - T[i - 1]); return X[i].map((x, j) => X[i - 1][j] + (x - X[i - 1][j]) * f); }
  }
  return v.c ?? def;
}

export type UiEm = {
  name: string; t0: number; life?: number | null; blendMode?: number; pass?: number;
  offset?: number[]; birthScale?: Curve; scale?: Curve; birthColor?: Curve; color?: Curve;
  emitterPosition?: Curve; texture?: string | null; texDiv?: number[] | null;
  frameRate?: number | null; numFrames?: number | null; birthFrameRate?: Curve; startFrame?: number | null;
  uniformScale?: boolean; erosion?: { drive?: Curve; featherIn?: number | null; featherOut?: number | null; map?: string; mixer?: number[] | null };
  palette?: { texture: string; mix?: number[] | null; selector?: number[] | null; count?: number } | string | null;
};

function palOf(e: UiEm) {
  const p = e.palette; if (!p) return null;
  if (typeof p === 'string') return { texture: p, mix: [0, 0, 0, 0], selector: [0, 0, 0], count: 1 };
  return { texture: p.texture, mix: p.mix ?? [0, 0, 0, 0], selector: p.selector ?? [0, 0, 0], count: p.count ?? 1 };
}

function applyBlend(m: THREE.ShaderMaterial, mode: number) {
  m.transparent = true; m.depthTest = false; m.depthWrite = false; m.side = THREE.DoubleSide;
  if (mode === 1) m.blending = THREE.NormalBlending;
  else if (mode === 2) {
    // 推断：blendMode 2 = 预乘后 dst − src（One, One, ReverseSubtract）
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.ReverseSubtractEquation;
  } else {
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  }
  if (mode !== 1) keepDstAlpha(m); // T-33：峡谷的胜负横幅烟雾（Intro_GreyPack8 等减法面片 600×500 源像素）不再把画布 alpha 减成 0（蓝方块根因，见 runtime.ts vfxBlend）
}

class UiParticle extends UiNode {
  mat: THREE.ShaderMaterial; mesh: THREE.Mesh;
  cols: number; rows: number; nFrames: number; flipbook = false;
  constructor(ui: UiLayer, public e: UiEm, z: number) {
    super(ui);
    const er = e.erosion; const ch = (er?.mixer ?? [0, 0, 0, 1]) as number[];
    const pal = palOf(e);
    const [cols, rows] = (e.texDiv ?? [1, 1]).map(x => Math.max(1, Math.round(x)));
    this.cols = cols; this.rows = rows;
    this.nFrames = Math.max(1, Math.round(e.numFrames ?? cols * rows));
    const mode = e.blendMode ?? 0;
    const pre = mode === 1 ? 1 : 0; // 叠加 / 减法预乘
    this.mat = new THREE.ShaderMaterial({
      vertexShader: MESH_VS, fragmentShader: FS,
      uniforms: {
        uTex: { value: null }, uMult: { value: null }, uColorTex: { value: null }, uErosion: { value: null }, uPalette: { value: null },
        uHasMult: { value: 0 }, uHasColorTex: { value: 0 }, uHasErosion: { value: er ? 1 : 0 }, uHasPalette: { value: pal ? 1 : 0 },
        uAlphaRef: { value: 0 },
        uErosionCh: { value: new THREE.Vector4(ch[0], ch[1], ch[2], ch[3] ?? 0) },
        uErosionFeather: { value: new THREE.Vector2(er?.featherIn ?? CFG.erosionFeatherDefault.value, er?.featherOut ?? CFG.erosionFeatherDefault.value) },
        uAlphaBlend: { value: pre },
        uPaletteMix: { value: new THREE.Vector4(...(pal?.mix ?? [0, 0, 0, 0]) as [number, number, number, number]) },
        uPaletteSel: { value: new THREE.Vector3(...(pal?.selector ?? [0, 0, 0]) as [number, number, number]) },
        uPaletteCount: { value: pal?.count ?? 1 },
        uUV: { value: new THREE.Vector4(0, 0, 1, 1) }, uUVm: { value: new THREE.Vector4(0, 0, 1, 1) },
        uColor: { value: new THREE.Vector4(1, 1, 1, 1) }, uMisc: { value: new THREE.Vector4(0, 0.5, 0, 0) },
      },
    });
    applyBlend(this.mat, mode);
    this.mesh = new THREE.Mesh(ui.unitPlane, this.mat); this.mesh.renderOrder = z; this.obj.add(this.mesh);
    const flipbook = !!e.texDiv; this.flipbook = flipbook;
    if (e.texture) ui.tex(urlOf(e.texture), t => {
      if (flipbook) { t.flipY = false; t.needsUpdate = true; } // flipbook 用世界 VFX 的 UV（V=0 为贴图顶行）；底板/字与已播的 6 个一样保持 flipY 默认
      this.mat.uniforms.uTex.value = t;
    });
    if (er?.map) ui.tex(urlOf(er.map), t => { this.mat.uniforms.uErosion.value = t; });
    if (pal) ui.tex(urlOf(pal.texture), t => {
      t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; // 调色板 atlas：V=0 顶行，(row+0.5)/count 取第 row 条
      this.mat.uniforms.uPalette.value = t;
    });
    this.setVisible(false);
  }
  eval(t: number, cx: number, cy: number, s: number, fade: number, upright = false) {
    const e = this.e; const age = t - e.t0; const life = e.life ?? -1;
    const alive = age >= 0 && (life < 0 || age <= life); this.setVisible(alive); if (!alive) return;
    const k = life > 0 ? age / life : 0;
    const bs = curve(e.birthScale, 0, [1, 1, 1]); const sc = curve(e.scale, k, [1, 1, 1]);
    const sx = bs[0] * sc[0], sy = (e.uniformScale ? bs[0] * sc[0] : bs[1] * sc[1]);
    const pos = curve(e.emitterPosition, 0, [0, 0, 0]); const off = e.offset ?? [0, 0, 0];
    const x = cx + (pos[0] + off[0]) * s, y = cy - (pos[1] + off[1]) * s;
    this.mesh.scale.set(2 * sx * s, 2 * sy * s, 1); this.mesh.position.set(x, -y, 0);
    const bc = curve(e.birthColor, 0, [1, 1, 1, 1]); const c = curve(e.color, k, [1, 1, 1, 1]);
    this.mat.uniforms.uColor.value.set(bc[0] * c[0], bc[1] * c[1], bc[2] * c[2], bc[3] * c[3] * fade);
    const er = e.erosion ? curve(e.erosion.drive, k, [0])[0] : 0;
    this.mat.uniforms.uMisc.value.set(k, 0.5, er, 0);
    const fr = e.frameRate ?? e.birthFrameRate?.c?.[0];
    let frame = e.startFrame ?? 0;
    if (fr) frame = Math.floor(frame + age * fr) % this.nFrames;
    const cw = 1 / this.cols, ch = 1 / this.rows;
    // MESH_VS：vUv = uUV.xy + uv * uUV.zw，PlaneGeometry 的 uv.y=0 在面片底边；
    // 世界粒子 QUAD_VS 把 V=0 放在面片顶边，与 flipY=false（V=0 为贴图顶行）对齐。
    // 格子高度取负，让底边采到格子底行（否则每一格上下颠倒）。
    const row = Math.floor(frame / this.cols);
    // nexus_v2：非 flipbook 的贴图（Erode1 底板调色板光、Intro_GreyPack6 字样调色板光）保持 flipY 默认，上面这套取负会上下颠倒（峡谷横幅放大后看得出「胜利」倒着叠在正字上）。
    // upright = true 时按 EndBanner 自绘 6 个的口径（vUv = uv）。只峡谷传 true；大乱斗不传，像素不变（大乱斗同一问题待定）
    if (upright && !this.flipbook) { this.mat.uniforms.uUV.value.set(0, 0, 1, 1); return; }
    this.mat.uniforms.uUV.value.set((frame % this.cols) * cw, (row + 1) * ch, cw, -ch);
  }
}

/** 一组 UI 空间发射器（胜负横幅里未由 EndBanner 自绘的 10 个） */
export class UiVfx {
  parts: UiParticle[] = [];
  constructor(ui: UiLayer, emitters: UiEm[], zOf: (e: UiEm) => number) {
    const order = [...emitters].sort((a, b) => (a.pass ?? 0) - (b.pass ?? 0));
    for (const e of order) this.parts.push(new UiParticle(ui, e, zOf(e)));
  }
  setTime(t: number, o: { cx: number; cy: number; s: number; fade: number; upright?: boolean }) {
    for (const p of this.parts) p.eval(t, o.cx, o.cy, o.s, o.fade, !!o.upright);
  }
  get visible() { return this.parts.filter(p => p.visible).map(p => p.e.name); }
}
