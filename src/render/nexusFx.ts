import * as THREE from 'three';
import { cloneShared } from './texClone';

/**
 * 渲染层 · 建筑摧毁特效（M3）：水晶爆炸 / 防御塔倒塌。
 * 只用 CommunityDragon characters/nexus/skins/base/particles 下的原版贴图（本机 /riot/vfx/nexus/，tools/data/fetch_nexus_vfx.py 拉取），
 * 粒子逻辑自写（发射时间轴 + 速度/重力/缩放/淡入淡出），不解析 Riot VFX 系统定义。
 * 位置用 three 坐标（LoL x 取反）。时间用外部传入的 dt（慢放时传缩放后的 dt）。
 */
type Blend = 'add' | 'alpha';
interface Emit {
  tex: string; at: number; n?: number; life: number; size: [number, number]; blend?: Blend; ground?: boolean;
  y?: number; spread?: number; speed?: [number, number]; up?: [number, number]; gravity?: number; spin?: number;
  color?: number; alpha?: number; frames?: [number, number]; fadeIn?: number; keep?: boolean; drag?: number; rot?: number;
}
const EDGY = /wispies|cloudsuck|sparklesmult|crackglow|inhibitorsuck|runebinding|cloud_explosion_mult/;
interface P { obj: THREE.Object3D; mat: THREE.SpriteMaterial | THREE.MeshBasicMaterial; t: number; e: Emit; v: THREE.Vector3; spin: number; size0: number; size1: number; floor: number }

const BASE = '/riot/vfx/nexus/';
export class StructureFx {
  root = new THREE.Group();
  private tex = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();
  private plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private parts: P[] = [];
  private queue: { at: number; e: Emit; pos: THREE.Vector3 }[] = [];
  private time = 0;
  missing = new Set<string>();
  constructor(scene: THREE.Scene) { scene.add(this.root); }
  preload(names: string[]) { names.forEach(n => this.texture(n)); }
  private texture(n: string) {
    let t = this.tex.get(n);
    if (!t) { t = this.loader.load(BASE + n + '.png', undefined, undefined, () => this.missing.add(n)); t.colorSpace = THREE.NoColorSpace; this.tex.set(n, t); }
    return t;
  }
  private spawn(e: Emit, pos: THREE.Vector3) {
    for (let i = 0; i < (e.n ?? 1); i++) {
      let map = this.texture(e.tex);
      if (e.frames) { const [fx, fy] = e.frames; const k = Math.floor(Math.random() * fx * fy); map = cloneShared(map); map.repeat.set(1 / fx, 1 / fy); map.offset.set((k % fx) / fx, 1 - (Math.floor(k / fx) + 1) / fy); } // 审查复测 M-2：offset/repeat 只进 uvTransform，克隆不重传共享源图（同 texClone.ts）
      const blending = e.blend === 'alpha' ? THREE.NormalBlending : THREE.AdditiveBlending;
      const common = { map, transparent: true, blending, depthWrite: false, color: e.color ?? 0xffffff, toneMapped: false, opacity: 0 };
      let obj: THREE.Object3D, mat: P['mat'];
      if (e.ground) { mat = new THREE.MeshBasicMaterial(common); const m = new THREE.Mesh(this.plane, mat); m.rotation.y = e.rot ?? Math.random() * 6.28; obj = m; }
      else { mat = new THREE.SpriteMaterial({ ...common, rotation: e.rot ?? Math.random() * 6.28 }); obj = new THREE.Sprite(mat); }
      // 部分原版贴图边缘不透明（原本贴在网格上用），当成面片用时会露出方框：边缘渐隐
      if (EDGY.test(e.tex)) mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{ vec2 q = abs(vMapUv - 0.5); diffuseColor *= smoothstep(0.5, 0.3, max(q.x, q.y)) * smoothstep(0.5, 0.42, length(vMapUv - 0.5) * 0.75); }'); };
      const a = Math.random() * Math.PI * 2, r = (e.spread ?? 0) * Math.sqrt(Math.random());
      obj.position.set(pos.x + Math.cos(a) * r, pos.y + (e.y ?? 0) + (e.ground ? 8 + i * 0.5 : 0), pos.z + Math.sin(a) * r);
      const sp = e.speed ? e.speed[0] + Math.random() * (e.speed[1] - e.speed[0]) : 0; const up = e.up ? e.up[0] + Math.random() * (e.up[1] - e.up[0]) : 0;
      const v = new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp);
      const j = 0.8 + Math.random() * 0.4;
      obj.renderOrder = e.ground ? 9 : 12; this.root.add(obj);
      this.parts.push({ obj, mat, t: 0, e, v, spin: (e.spin ?? 0) * (Math.random() - 0.5) * 2, size0: e.size[0] * j, size1: e.size[1] * j, floor: pos.y + 15 });
    }
  }
  /** 按时间轴发射一组效果 */
  play(list: Emit[], pos: THREE.Vector3) { for (const e of list) this.queue.push({ at: this.time + e.at, e, pos: pos.clone() }); }
  private dueQ: { at: number; e: Emit; pos: THREE.Vector3 }[] = [];
  update(dt: number) {
    this.time += dt;
    // r3_aram_alloc：队列原地压缩（保留 at > time，顺序不变；NaN 与原来一样丢弃），到期项先进复用缓冲再按序 spawn
    if (this.queue.length) {
      const qs = this.queue, d = this.dueQ; d.length = 0; let w = 0;
      for (let i = 0; i < qs.length; i++) { const q = qs[i]; if (q.at <= this.time) d.push(q); else if (q.at > this.time) qs[w++] = q; }
      qs.length = w; for (let i = 0; i < d.length; i++) this.spawn(d[i].e, d[i].pos); d.length = 0;
    }
    for (const p of this.parts) {
      const e = p.e; p.t += dt; const k = Math.min(1, p.t / e.life);
      p.v.y -= (e.gravity ?? 0) * dt; if (e.drag) p.v.multiplyScalar(Math.max(0, 1 - e.drag * dt));
      p.obj.position.addScaledVector(p.v, dt);
      if (e.gravity && p.obj.position.y < p.floor) { p.obj.position.y = p.floor; p.v.set(p.v.x * 0.3, Math.abs(p.v.y) * 0.25, p.v.z * 0.3); }
      const ease = 1 - (1 - k) * (1 - k);
      const s = p.size0 + (p.size1 - p.size0) * ease; p.obj.scale.set(s, s, s);
      const fi = e.fadeIn ?? 0.08; const a = (e.alpha ?? 1) * Math.min(1, k / fi) * (e.keep ? 1 : 1 - Math.pow(k, 2.2));
      p.mat.opacity = a;
      if (p.obj instanceof THREE.Sprite) (p.mat as THREE.SpriteMaterial).rotation += p.spin * dt; else p.obj.rotation.y += p.spin * dt;
    }
    { const ps = this.parts; let w = 0; for (let i = 0; i < ps.length; i++) { const p = ps[i]; if (p.t >= p.e.life && !p.e.keep) { p.obj.removeFromParent(); p.mat.dispose(); } else ps[w++] = p; } ps.length = w; } // 单遍：死的释放、活的原地压缩（原 filter + forEach + includes 过滤）
  }
  clear() { this.parts.forEach(p => { p.obj.removeFromParent(); p.mat.dispose(); }); this.parts = []; this.queue = []; }
  get count() { return this.parts.length; }
}

/** 水晶爆炸时间轴（秒，按特效时钟；慢放时整体变慢）。side = 被摧毁的一方：order=蓝 / chaos=红 */
export function nexusExplosion(side: 'order' | 'chaos'): Emit[] {
  const s = side; const tint = side === 'order' ? 0x9fd8ff : 0xffb090;
  return [
    // 1) 蓄力：裂纹发光 + 能量回吸 + 黑洞收缩
    { tex: `sru_${s}_softglow`, at: 0.0, n: 2, life: 0.7, size: [400, 900], y: 300, fadeIn: 0.35 },
    { tex: 'sru_cloudsuck', at: 0.0, n: 2, life: 0.6, size: [1400, 300], ground: true, fadeIn: 0.25, spin: 1.5, alpha: 0.7, color: tint },
    { tex: `sru_${s}_wispies`, at: 0.025, n: 2, life: 1.0, size: [1300, 300], ground: true, spin: 2.0, alpha: 0.8 },
    { tex: 'sru_ordernexus_eog_blackhole', at: 0.125, life: 0.75, size: [900, 120], blend: 'alpha', y: 260, fadeIn: 0.2, alpha: 0.95 },
    { tex: `sru_${s}_brightspikes_3x1`, at: 0.15, n: 5, life: 0.6, size: [500, 700], frames: [3, 1], y: 300, spread: 120, rot: 0 },
    // 2) 爆炸：闪光 + 冲击波环 + 火花 + 碎石 + 烟云
    { tex: `sru_${s}_flash`, at: 0.5, life: 0.7, size: [900, 3200], y: 260, fadeIn: 0.02 },
    { tex: 'sru_spawn_readyflash', at: 0.5, life: 0.5, size: [600, 2200], y: 220, fadeIn: 0.02, color: tint },
    { tex: `sru_${s}_ringtexture`, at: 0.53, life: 1.1, size: [300, 3400], ground: true, fadeIn: 0.02, alpha: 1 },
    { tex: `sru_${s}_ringtexture`, at: 0.7, life: 1.2, size: [200, 2400], ground: true, fadeIn: 0.02, alpha: 0.8 },
    { tex: `sru_${s}_softglow`, at: 0.5, n: 2, life: 1.0, size: [700, 1400], y: 400, fadeIn: 0.03 },
    { tex: `sru_${s}_brightsparks`, at: 0.52, n: 46, life: 1.5, size: [90, 30], y: 250, speed: [500, 1700], up: [200, 1300], gravity: 1600, drag: 0.6 },
    { tex: `sru_chaos_turret1_rockdebris`, at: 0.52, n: 26, life: 2.2, size: [90, 70], frames: [3, 1], blend: 'alpha', y: 200, speed: [300, 1200], up: [500, 1500], gravity: 2200, spin: 6 },
    { tex: `sru_${s}_explosion_smoke`, at: 0.55, n: 7, life: 2.0, size: [350, 850], blend: 'alpha', y: 220, spread: 220, speed: [60, 300], up: [80, 260], drag: 0.8, alpha: 0.55, fadeIn: 0.05 },
    { tex: 'sru_cloud_explosion', at: 0.6, n: 5, life: 1.8, size: [400, 950], frames: [2, 1], blend: 'alpha', y: 150, spread: 260, speed: [80, 260], up: [40, 160], drag: 0.7, alpha: 0.45, color: 0x9aa4b4 },
    { tex: `sru_${s}nexus_bokeh_dots_1_4x4`, at: 0.55, n: 30, life: 2.0, size: [80, 40], frames: [2, 2], y: 300, spread: 200, speed: [100, 600], up: [100, 600], drag: 0.9 },
    { tex: `sru_${s}_brightspikes_3x1`, at: 0.55, n: 6, life: 0.9, size: [700, 1100], frames: [3, 1], y: 380, spread: 200, rot: 0 },
    // 3) 余波：焦痕留在地上，冷光慢慢散去
    { tex: 'sru_order_groundscorch', at: 0.55, life: 3.0, size: [900, 1500], ground: true, blend: 'alpha', alpha: 0.85, keep: true, fadeIn: 0.1 },
    { tex: 'sru_order_sparklesmult', at: 0.75, n: 4, life: 2.2, size: [400, 900], y: 250, spread: 200, up: [30, 120], alpha: 0.5, color: tint },
  ];
}
/** 防御塔 / 水晶枢纽倒塌（小规模） */
export function towerCollapse(side: 'order' | 'chaos'): Emit[] {
  const s = side;
  return [
    { tex: `sru_${s}_flash`, at: 0, life: 0.45, size: [400, 1400], y: 300, fadeIn: 0.02 },
    { tex: `sru_${s}_ringtexture`, at: 0.02, life: 0.7, size: [200, 1400], ground: true, fadeIn: 0.02, alpha: 0.8 },
    { tex: 'sru_chaos_turret1_rockdebris', at: 0.02, n: 16, life: 1.7, size: [80, 60], frames: [3, 1], blend: 'alpha', y: 300, speed: [200, 700], up: [300, 1000], gravity: 2200, spin: 6 },
    { tex: `sru_${s}_brightsparks`, at: 0.02, n: 20, life: 1.0, size: [70, 20], y: 300, speed: [300, 900], up: [200, 900], gravity: 1600, drag: 0.6 },
    { tex: `sru_${s}_explosion_smoke`, at: 0.05, n: 6, life: 2.0, size: [300, 800], blend: 'alpha', y: 200, spread: 150, speed: [40, 200], up: [40, 160], drag: 0.8, alpha: 0.8 },
    { tex: 'sru_order_groundscorch', at: 0.05, life: 2, size: [500, 800], ground: true, blend: 'alpha', alpha: 0.7, keep: true },
  ];
}
export const NEXUS_FX_TEX = [...new Set([...nexusExplosion('order'), ...nexusExplosion('chaos'), ...towerCollapse('order'), ...towerCollapse('chaos')].map(e => e.tex))];
