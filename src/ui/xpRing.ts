import * as THREE from 'three';
import type { UiLayer } from './ui';

/**
 * gameplay1 xp_ring（只峡谷）：英雄头顶血条左边的「等级圈」：圈里是等级数字（Label，bars.ts 画），圈外一圈经验进度环，沿圆周填满。
 * 一个实例化四边形批，片元着色器里画圆盘 + 环（不用贴图）。屏幕像素坐标，和 bars.ts 的 SpriteBatch 同一套（1 屏幕像素 = 1 布局像素）。
 * 参数来源：见 config/healthbars.json 的 xpRing（wad 能给的：经验弧颜色 / 渐变取自 clarity_hudatlas PlayerExp_BarTexture 的贴图像素，圆盘底色取自
 * ChampFHB_LevelBox_Default 贴图像素；头顶血条布局本身在 wad 里没有经验元素，环半径 / 线宽 / 起点 / 方向 / 满级样式都是推测，未核实）。
 */
const VS = `
attribute vec4 aRect; attribute vec4 aA; attribute vec4 aB;
varying vec2 vP; varying vec4 vA; varying vec4 vB;
void main(){ vA = aA; vB = aB; vec2 q = vec2(uv.x, 1.0 - uv.y); vP = (q - 0.5) * aRect.zw;
  vec2 p = aRect.xy + q * aRect.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0); }`;
// aA = (fill 0..1, 盘半径, 环内半径, 环外半径)；aB = (盘底色 rgb, 满级 0/1)
const FS = `
uniform vec3 uLight; uniform vec3 uDark; uniform vec4 uTrack; uniform float uDiscA; uniform float uCw;
varying vec2 vP; varying vec4 vA; varying vec4 vB;
void main(){
  float d = length(vP); float fill = vA.x, rDisc = vA.y, rIn = vA.z, rOut = vA.w;
  float disc = 1.0 - smoothstep(rDisc - 0.5, rDisc + 0.5, d);
  float ring = smoothstep(rIn - 0.5, rIn + 0.5, d) * (1.0 - smoothstep(rOut - 0.5, rOut + 0.5, d));
  float t = atan(vP.x * uCw, -vP.y); if (t < 0.0) t += 6.2831853; float f = t / 6.2831853;
  float on = (vB.w > 0.5 || f < fill) ? 1.0 : 0.0;
  vec3 g = mix(uLight, uDark, clamp(vP.y / rOut * 0.5 + 0.5, 0.0, 1.0));
  if (vB.w > 0.5) g = uLight; // 满级：整圈亮色
  vec4 rc = on > 0.5 ? vec4(g, 1.0) : uTrack;
  vec4 c = vec4(vB.rgb, uDiscA * disc);
  float ra = rc.a * ring; c.rgb = mix(c.rgb, rc.rgb, ra / max(ra + c.a * (1.0 - ra), 1e-4)); c.a = ra + c.a * (1.0 - ra);
  if (c.a <= 0.003) discard; gl_FragColor = c;
}`;
export interface RingStyle { light: number[]; dark: number[]; track: number[]; discAlpha: number; clockwise: boolean }
export class XpRingBatch {
  mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; rect: Float32Array; a: Float32Array; b: Float32Array; n = 0;
  constructor(ui: UiLayer, order: number, st: RingStyle, public max = 64) {
    const g = this.geo = new THREE.InstancedBufferGeometry(); const pg = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
    g.index = pg.index; g.setAttribute('position', pg.getAttribute('position')); g.setAttribute('uv', pg.getAttribute('uv'));
    this.rect = new Float32Array(max * 4); this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4);
    g.setAttribute('aRect', new THREE.InstancedBufferAttribute(this.rect, 4)); g.setAttribute('aA', new THREE.InstancedBufferAttribute(this.a, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(this.b, 4));
    const c3 = (v: number[]) => new THREE.Vector3(v[0] / 255, v[1] / 255, v[2] / 255);
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uLight: { value: c3(st.light) }, uDark: { value: c3(st.dark) }, uTrack: { value: new THREE.Vector4(st.track[0] / 255, st.track[1] / 255, st.track[2] / 255, st.track[3]) }, uDiscA: { value: st.discAlpha }, uCw: { value: st.clockwise ? 1 : -1 } } });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; (ui.parent ?? ui.root).add(this.mesh); g.instanceCount = 0;
  }
  begin() { this.n = 0; }
  /** (cx, cy) 圆心屏幕像素；rDisc 盘半径；rIn / rOut 环内外半径；disc = 盘底色 0..255 */
  push(cx: number, cy: number, fill: number, rDisc: number, rIn: number, rOut: number, disc: number[], maxed: boolean) {
    if (this.n >= this.max) return; const i = this.n++; const R = rOut + 1;
    const o = i * 4, Rc = this.rect, A = this.a, B = this.b; // r3_aram_alloc：按下标直接写，不再每个环建 3 个临时数组（写入值与顺序同原来）
    Rc[o] = cx - R; Rc[o + 1] = cy - R; Rc[o + 2] = 2 * R; Rc[o + 3] = 2 * R; A[o] = fill; A[o + 1] = rDisc; A[o + 2] = rIn; A[o + 3] = rOut; B[o] = disc[0] / 255; B[o + 1] = disc[1] / 255; B[o + 2] = disc[2] / 255; B[o + 3] = maxed ? 1 : 0;
  }
  end() { const g = this.geo; g.instanceCount = this.n; for (const k of XpRingBatch.ATTRS) (g.getAttribute(k) as THREE.InstancedBufferAttribute).needsUpdate = true; } // r3_aram_alloc：数组字面量 + forEach 闭包改静态数组循环
  private static readonly ATTRS = ['aRect', 'aA', 'aB'] as const;
}
