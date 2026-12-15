import * as THREE from 'three';
import { UnitView } from './unitView';
import type { World } from '../game/sim/world';
import { RIFT_EL_CFG } from '../game/sim/riftElements';

/**
 * gaps B9 第 2 阶段：元素峡谷玩法的显示（只峡谷；只读模拟状态，不改模拟）。
 * - 云端风带：占位——地面半透明旋涡圈（原版风带地面网格 SRX_*Windbuff_Terrain_*.scb 和风粒子本机没有转换，先用程序生成的圈，半径 = 模拟用的推断半径）。
 * - 海克斯门：本机只有大乱斗传送门模型 ha_hexgate / ha_hexgate_exit（峡谷 Hexgate 角色本机没有）→ 代用；只转了 idle 动作，
 *   出现动画（spawn.anm 3.67 秒，本机素材时长）用「从地下升起 + 放大」占位；门对之间画一条淡蓝连线占位（原版 Hexgate_Base_LinkingBeam 粒子未接）。
 * - 正在引导 / 飞行的英雄：只读模拟坐标（模拟按直线插值移动）。
 */
export class RiftElementsView {
  readonly root = new THREE.Group();
  private w: World | null = null;
  private zonesBuilt = false; private gatesBuilt = false;
  private gateViews: { v: UnitView | null; g: { x: number; z: number }; y: number }[] = [];
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private t = 0;
  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, private toThree: (x: number, y: number, z: number) => THREE.Vector3, private height: (x: number, z: number) => number) { scene.add(this.root); this.root.name = 'riftElements'; }

  /** r3 回大厅泄漏（M-6）：原来 clear 只摘节点——云带圈的 CircleGeometry ×N、门连线 BufferGeometry、旋涡 CanvasTexture（ringMat.map）、两种材质、
   *  每扇门 UnitView 的骨骼贴图（boneTexture，每实例一张）全部留在 GPU。换局 / 回大厅时统一释放。gen 用来丢弃 clear 之前发起、之后才回来的门模型。 */
  private gen = 0; private released: World | null = null; private lineMat: THREE.LineDashedMaterial | null = null;
  private clear() {
    this.gen++;
    for (const s of this.gateViews) s.v?.dispose(); // 摘节点 + 骨骼贴图
    for (const c of [...this.root.children]) { this.root.remove(c); c.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); } // 门模型的几何体是 UnitView.shared 共享的，不在 root 的这批子树里（门 root 已被上面 dispose 摘走）
    this.ringMat?.map?.dispose(); this.ringMat?.dispose(); this.ringMat = null; this.lineMat?.dispose(); this.lineMat = null;
    this.gateViews = []; this.zonesBuilt = this.gatesBuilt = false;
  }
  /** 回大厅：立刻释放这一局的元素视图；同一个 World 之后不再重建（update 直接返回），下一局换新 World 时照常重建 */
  release() { this.released = this.w; this.clear(); }

  private ringTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(128, 128, 20, 128, 128, 128); grd.addColorStop(0, 'rgba(190,235,255,0.0)'); grd.addColorStop(0.7, 'rgba(190,235,255,0.18)'); grd.addColorStop(0.95, 'rgba(220,245,255,0.55)'); grd.addColorStop(1, 'rgba(220,245,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(235,250,255,0.5)'; g.lineWidth = 5; // 旋涡条纹（占位）
    for (let k = 0; k < 6; k++) { g.beginPath(); for (let i = 0; i <= 40; i++) { const a = k * Math.PI / 3 + i * 0.05, r = 30 + i * 2.2; const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  private buildZones(W: World) {
    this.zonesBuilt = true; const F = W.riftTerrain!.fx;
    this.ringMat = new THREE.MeshBasicMaterial({ map: this.ringTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    for (const z of F.zones) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(z.r, 48), this.ringMat); m.rotation.x = -Math.PI / 2;
      m.position.copy(this.toThree(z.x, this.height(z.x, z.z) + 12, z.z)); m.renderOrder = 2; m.name = 'cloudZone_' + z.id; this.root.add(m);
    }
  }

  private buildGates(W: World) {
    this.gatesBuilt = true; const F = W.riftTerrain!.fx;
    const lineMat = this.lineMat = new THREE.LineDashedMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.55, dashSize: 60, gapSize: 40 }); const gen = this.gen;
    for (const g of F.gates) {
      const exitOnly = g.kind === 'base' && g.idx % 2 === 1; const id = exitOnly ? 'ha_hexgate_exit_skin0' : 'ha_hexgate_skin0';
      const y = this.height(g.x, g.z); const slot = { v: null as UnitView | null, g, y }; this.gateViews.push(slot);
      UnitView.create(this.renderer, id).then(v => { if (gen !== this.gen) { v.dispose(); return; } v.root.position.copy(this.toThree(g.x, y, g.z)); v.play('idle', { loop: true }); v.root.name = 'riftGate_' + g.idx; this.root.add(v.root); slot.v = v; }).catch(e => console.warn('[riftGate] 模型拿不到', id, e));
      if (g.idx % 2 === 0) { const d = F.gates[g.to]; const geo = new THREE.BufferGeometry().setFromPoints([this.toThree(g.x, y + 60, g.z), this.toThree(d.x, this.height(d.x, d.z) + 60, d.z)]); const l = new THREE.Line(geo, lineMat); l.computeLineDistances(); l.name = 'riftGateLink_' + g.pair; this.root.add(l); }
    }
  }

  update(W: World, dt: number) {
    if (W === this.released) return;
    if (W !== this.w) { this.clear(); this.w = W; this.released = null; }
    const F = W.riftTerrain?.fx; if (!F) return; this.t += dt;
    if (F.zones.length && !this.zonesBuilt) this.buildZones(W);
    if (F.gates.length && !this.gatesBuilt) this.buildGates(W);
    if (this.ringMat?.map) { this.ringMat.map.center.set(0.5, 0.5); this.ringMat.map.rotation = -this.t * 0.6; }
    if (this.gateViews.length) {
      const k = Math.min(1, Math.max(0, 1 - (F.gatesOpenAt - W.time) / RIFT_EL_CFG.hexgate.spawnAnim.v)); const e = k * k * (3 - 2 * k);
      for (const s of this.gateViews) if (s.v) { s.v.root.position.y = s.y - 160 * (1 - e); const sc = s.v.manifest.skinScale || 1; s.v.root.scale.set(-sc * (0.3 + 0.7 * e), sc * (0.3 + 0.7 * e), sc * (0.3 + 0.7 * e)); s.v.update(dt); }
    }
  }
  stats() { const F = this.w?.riftTerrain?.fx; return { zones: F?.zones.length ?? 0, gates: F?.gates.length ?? 0, gateModels: this.gateViews.filter(s => s.v).length, openAt: F?.gatesOpenAt ?? -1 }; }
}
