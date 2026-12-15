/**
 * batch2 B7：厄塔汗 / 血玫瑰表现层（只峡谷；只读 GameEvent 与 World，不改模拟）。
 * 【占位】本机没有 SRU_Atakhan / SRU_Plant_Demon 模型、贴图、粒子（缺素材清单见 gaps/gameplay1/batch2/B7/README.md），
 * 这里一律用项目里的通用占位：地面圆圈（three.js RingGeometry，与范围圈同类）+ 野怪通用血条（bars.unit，gameApp 画）。
 * 颜色：渴血 = 暗红、灭尽 = 紫红（推测，未核实）；玫瑰花苞 = 灰、长好 = 红；大玫瑰圈更大。
 */
import * as THREE from 'three';
import type { World, Unit, GameEvent } from '../game/sim/world';

type Mark = { u: Unit; g: THREE.Group; kind: 'boss' | 'rose'; grown?: boolean; mat: THREE.MeshBasicMaterial[] };
const COL = { voracious: 0xb3122e, ruinous: 0xc0207a, bud: 0x8a8a8a, rose: 0xe0263c, pit: 0x9a1030 } as const;

export class AtakhanFx {
  private marks = new Map<number, Mark>();
  private pit: THREE.Group | null = null;
  private waves: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; r: number }[] = [];
  readonly root = new THREE.Group();
  constructor(scene: THREE.Scene, private ground: (x: number, z: number) => number) { this.root.name = 'atakhanFx(占位)'; scene.add(this.root); }

  private ring(r0: number, r1: number, color: number, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 64), mat); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; return { m, mat };
  }
  private disc(r: number, color: number, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; return { m, mat };
  }
  /** gameApp 的 spawn 分支：厄塔汗 / 玫瑰不走 addView（没模型），返回 true 表示已接管 */
  claim(u: Unit): boolean {
    if (!u.ai?.atk && !u.ai?.rose) return false;
    const g = new THREE.Group(); const mats: THREE.MeshBasicMaterial[] = [];
    if (u.ai.atk) {
      const c = COL[u.ai.atk as 'voracious' | 'ruinous'] ?? COL.voracious;
      const a = this.ring(u.radius - 24, u.radius, c, 0.9), b = this.disc(u.radius - 24, c, 0.28), k = this.ring(u.radius * 0.35, u.radius * 0.45, c, 0.8);
      g.add(a.m, b.m, k.m); mats.push(a.mat, b.mat, k.mat);
    } else {
      const r = u.radius + (u.ai.large ? 30 : 20); const a = this.ring(r - 10, r, COL.bud, 0.9), b = this.disc(r - 10, COL.bud, 0.35);
      g.add(a.m, b.m); mats.push(a.mat, b.mat);
    }
    g.position.set(-u.x, this.ground(u.x, u.z) + 4, u.z); this.root.add(g);
    this.marks.set(u.id, { u, g, kind: u.ai.atk ? 'boss' : 'rose', grown: false, mat: mats }); return true;
  }
  /** 有占位的单位（gameApp updateHud 给它们画通用血条） */
  barUnits(): { u: Unit; y: number; pos: THREE.Vector3 }[] {
    const out: { u: Unit; y: number; pos: THREE.Vector3 }[] = [];
    for (const m of this.marks.values()) if (m.u.alive && m.g.visible && !m.u.invuln) out.push({ u: m.u, y: m.kind === 'boss' ? 420 : 90, pos: m.g.position });
    return out;
  }
  onEvent(e: GameEvent, W: World) {
    if (e.t !== 'atakhan') return; const now = W.time;
    if (e.ev === 'lock' && e.x !== undefined && e.z !== undefined) {
      this.pit?.removeFromParent(); const g = new THREE.Group(); const a = this.ring(560, 600, COL.pit, 0.55); g.add(a.m);
      g.position.set(-e.x, this.ground(e.x, e.z) + 3, e.z); this.root.add(g); this.pit = g;
    }
    if (e.ev === 'slain') { this.pit?.removeFromParent(); this.pit = null; }
    if ((e.ev === 'ring' || e.ev === 'aura') && e.u && e.r) { // 灭尽收缩圆环 / 渴血吸血圈：一闪而过的圆圈（占位）
      const c = e.ev === 'ring' ? COL.ruinous : COL.voracious; const w = e.ev === 'ring' ? 75 : 20; const s = this.ring(Math.max(1, e.r - w), e.r + w, c, 0.6);
      const p = e.u.ai?.home ?? [e.u.x, e.u.z]; s.m.position.set(-p[0], this.ground(p[0], p[1]) + 6, p[1]); this.root.add(s.m); this.waves.push({ m: s.m, mat: s.mat, t: now, dur: 0.35, r: e.r });
    }
  }
  update(W: World, see: (u: Unit) => boolean) {
    const now = W.time;
    for (const [id, m] of this.marks) {
      const u = m.u; if (!u.alive) { m.g.removeFromParent(); for (const x of m.mat) x.dispose(); this.marks.delete(id); continue; }
      m.g.visible = see(u); m.g.position.set(-u.x, this.ground(u.x, u.z) + 4, u.z);
      if (m.kind === 'rose' && !m.grown && !u.invuln) { m.grown = true; for (const x of m.mat) x.color.setHex(COL.rose); }
    }
    this.waves = this.waves.filter(w => { const k = (now - w.t) / w.dur; if (k >= 1 || k < 0) { w.m.removeFromParent(); w.mat.dispose(); return false; } w.mat.opacity = 0.6 * (1 - k); return true; });
  }
  clear() { for (const m of this.marks.values()) m.g.removeFromParent(); this.marks.clear(); this.pit?.removeFromParent(); this.pit = null; for (const w of this.waves) w.m.removeFromParent(); this.waves = []; }
}

/** 公告 / 队伍消息文案：zh_CN lol.stringtable 原文 */
export const ATK_TXT = {
  spawned: (form: string, side: string) => `${form === 'ruinous' ? '灭尽' : '渴血'}厄塔汗已生成在${side === 'top' ? '上' : '下'}路！`,
  slain: (form: string, mine: boolean, steal: boolean) => `${mine ? '我方' : '敌方'}${steal ? '抢到' : '击杀'}了${form === 'ruinous' ? '灭尽' : '渴血'}厄塔汗！`,
  /** 14:00 锁定：Ruinous/Voracious Intervention 说明首句 */
  lock: (form: string, side: string) => `${form === 'ruinous' ? '灭尽' : '渴血'}厄塔汗将在${side === 'top' ? '上' : '下'}路生成。`,
  reward: (form: string) => (form === 'ruinous' ? '厄塔汗：杀戮之冠' : '厄塔汗：伪造生命'),
};
