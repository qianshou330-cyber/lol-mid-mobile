import * as THREE from 'three';
import type { Unit, Team } from '../game/sim/world';
import { GroundMesh, type HFn } from './riftVfx/aimGlow';

/**
 * 审查 audit_1 A-P1-7：英雄脚底圈（只峡谷 map11，gameApp 只在峡谷 new；大乱斗不建任何对象 → 像素差 0）。纯表现层。
 * - 半径：(u as any).gameplayRadius ?? u.radius（策划 / 程序拍板：合入程序的 Unit.gameplayRadius 后自动对齐 65 / 55 / 80 受击半径，合入前兼容 u.radius）
 * - 颜色：自己 绿 / 友军 蓝 / 敌军 红（细环 + 很淡的内发光，不抢视野；颜色自定，非原版素材）
 * - 只画英雄（审查：自己 + 队友 + 敌人的队伍色圈）；跟随渲染插值后的 root 位置，root.visible = false（迷雾 / 草丛 / 死亡隐藏）时不画
 * - 贴地网格（每顶点 nav.heightVis），depthTest + polygonOffset(-2,-4)，depthWrite off，renderOrder 4（压在技能指示器下面）
 * 测试钩子 H4：根组 'footRing'，每个圈 mesh 名 'footRing'，userData.unitId / radius；stats 只读。
 */
const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform float uR, uOpacity, uPad; uniform vec3 uColor;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * (uR + uPad); float r = length(p); float d = abs(r - uR);
  float line = 1.0 - smoothstep(1.2, 3.2, d);
  float inner = r < uR ? exp(-(uR - r) / 9.0) * 0.22 : 0.0;
  float a = (line * 0.9 + inner) * uOpacity; if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * a, a);
}`;
export const FOOT_RING = { self: new THREE.Color(0.35, 1.0, 0.45), ally: new THREE.Color(0.3, 0.72, 1.0), enemy: new THREE.Color(1.0, 0.3, 0.25), opSelf: 0.9, opOther: 0.6, PAD: 6, STEP: 24 };
type Entry = { u: Unit; view: { root: THREE.Object3D } };
export class FootRingFx {
  readonly root = new THREE.Group(); private pool: GroundMesh[] = [];
  stats = { n: 0, rings: [] as { id: number; r: number; rel: 'self' | 'ally' | 'enemy' }[] };
  constructor(parent: THREE.Object3D, private h: HFn) { this.root.name = 'footRing'; parent.add(this.root); }
  private mesh(i: number) {
    let g = this.pool[i];
    if (!g) {
      const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uR: { value: 65 }, uOpacity: { value: 1 }, uPad: { value: FOOT_RING.PAD }, uColor: { value: FOOT_RING.self } },
        transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false });
      g = new GroundMesh(this.root, mat, 'footRing', FOOT_RING.STEP); g.mesh.renderOrder = 4; this.pool[i] = g;
    }
    return g;
  }
  update(views: Iterable<Entry>, P: Unit | null | undefined, team: Team) {
    let n = 0; const rings: FootRingFx['stats']['rings'] = [];
    for (const v of views) {
      const u = v.u; if (u.kind !== 'champion' || !u.alive || !v.view.root.visible) continue;
      const r = ((u as any).gameplayRadius as number | undefined) ?? u.radius; if (!(r > 0)) continue;
      const rel = u === P ? 'self' : u.team === team ? 'ally' : 'enemy';
      const g = this.mesh(n++); const un = g.mat.uniforms; un.uR.value = r; un.uColor.value = FOOT_RING[rel]; un.uOpacity.value = rel === 'self' ? FOOT_RING.opSelf : FOOT_RING.opOther;
      const x = -v.view.root.position.x, z = v.view.root.position.z; const e = r + FOOT_RING.PAD; // root 在 three 坐标（X 取反），网格按 LoL 坐标
      g.set(this.h, x, z, 0, 1, e, -e, e); g.mesh.userData.unitId = u.id; g.mesh.userData.radius = r; rings.push({ id: u.id, r, rel });
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i].hide();
    this.stats = { n, rings };
  }
  hide() { for (const g of this.pool) g.hide(); this.stats = { n: 0, rings: [] }; }
}
