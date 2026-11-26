import * as THREE from 'three';
import type { SkillConfig } from '../types/hero';

const NORMAL_COLOR = 0x0ac8b9;
const CANCEL_COLOR = 0xef4444;

function makeRangeRingTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const r = size * 0.47;

  // Soft outer rim glow
  const grad = ctx.createRadialGradient(cx, cx, r * 0.86, cx, cx, r * 1.02);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.22)');
  grad.addColorStop(0.92, 'rgba(255,255,255,0.92)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Crisp LoL-style outer dashed compass ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cx, r * 0.965, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    const inner = i % 6 === 0 ? r * 0.89 : r * 0.93;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * inner, cx + Math.sin(ang) * inner);
    ctx.lineTo(cx + Math.cos(ang) * (r * 0.965), cx + Math.sin(ang) * (r * 0.965));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLineIndicatorTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Gradient corridor fill (bright toward tip)
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.34)');
  grad.addColorStop(1, 'rgba(255,255,255,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(26, 76, w - 52, h - 76);

  // Side rail borders
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(22, 86, 6, h - 86);
  ctx.fillRect(w - 28, 86, 6, h - 86);

  // Subtle internal chevrons pointing forward
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 5;
  for (const y of [170, 270, 370]) {
    ctx.beginPath();
    ctx.moveTo(56, y + 36);
    ctx.lineTo(w / 2, y);
    ctx.lineTo(w - 56, y + 36);
    ctx.stroke();
  }

  // Crisp arrowhead tip
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.beginPath();
  ctx.moveTo(w / 2, 10);
  ctx.lineTo(w - 14, 96);
  ctx.lineTo(w - 36, 96);
  ctx.lineTo(w / 2, 34);
  ctx.lineTo(36, 96);
  ctx.lineTo(14, 96);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCircleZoneTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const r = size * 0.45;

  const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, r);
  grad.addColorStop(0, 'rgba(255,255,255,0.42)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.18)');
  grad.addColorStop(0.92, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Crosshair reticle + crisp ring
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cx, r * 0.94, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cx, r * 0.16, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Renders LoL/Wild-Rift style Hextech ground-projected skill aiming indicators
 * (etched corridor arrow, AoE reticle, cone sector, and compass-ticked outer range ring).
 */
export class CastIndicator3D {
  private readonly root = new THREE.Group();
  private readonly rangeRing: THREE.Mesh;
  private readonly rangeMat: THREE.MeshBasicMaterial;

  private readonly lineGroup = new THREE.Group();
  private readonly lineMesh: THREE.Mesh;
  private readonly lineMat: THREE.MeshBasicMaterial;

  private readonly circleMesh: THREE.Mesh;
  private readonly circleMat: THREE.MeshBasicMaterial;

  private coneMesh: THREE.Mesh | null = null;
  private readonly coneMat: THREE.MeshBasicMaterial;

  private active = false;

  constructor(scene: THREE.Scene) {
    this.root.visible = false;
    this.root.position.y = 0.085;

    const rangeTex = makeRangeRingTexture();
    this.rangeMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      map: rangeTex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rangeRing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.rangeMat);
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.root.add(this.rangeRing);

    const lineTex = makeLineIndicatorTexture();
    this.lineMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      map: lineTex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lineMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.lineMat);
    this.lineMesh.rotation.x = -Math.PI / 2;
    this.lineGroup.add(this.lineMesh);
    this.root.add(this.lineGroup);

    const circleTex = makeCircleZoneTexture();
    this.circleMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      map: circleTex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.circleMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.circleMat);
    this.circleMesh.rotation.x = -Math.PI / 2;
    this.root.add(this.circleMesh);

    this.coneMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    scene.add(this.root);
  }

  public show(
    origin: THREE.Vector3,
    skill: SkillConfig,
    dirX: number,
    dirZ: number,
    targetX: number,
    targetZ: number,
    isCancelling: boolean,
  ): void {
    this.active = true;
    this.root.visible = true;
    this.root.position.set(origin.x, 0.095, origin.z);

    const color = isCancelling ? CANCEL_COLOR : NORMAL_COLOR;
    this.rangeMat.color.setHex(color);
    this.lineMat.color.setHex(color);
    this.circleMat.color.setHex(color);
    this.coneMat.color.setHex(color);

    const range = Math.max(skill.range, 2.2);
    this.rangeRing.visible = true;
    this.rangeRing.scale.set(range, range, 1);

    this.lineGroup.visible = false;
    this.circleMesh.visible = false;
    if (this.coneMesh) this.coneMesh.visible = false;

    const yaw = Math.atan2(dirX, dirZ);

    if (skill.indicatorType === 'line') {
      const width = Math.max(1.1, skill.indicatorWidth ?? 1.35);
      this.lineGroup.visible = true;
      this.lineGroup.rotation.y = yaw;
      this.lineMesh.scale.set(width, range, 1);
      this.lineMesh.position.set(0, 0.015, range * 0.5);
    } else if (skill.indicatorType === 'cone') {
      const angle = skill.indicatorAngle ?? Math.PI * 0.38;
      if (this.coneMesh) {
        this.root.remove(this.coneMesh);
        this.coneMesh.geometry.dispose();
      }
      this.coneMesh = new THREE.Mesh(
        new THREE.CircleGeometry(range, 24, -angle / 2, angle),
        this.coneMat,
      );
      this.coneMesh.rotation.x = -Math.PI / 2;
      this.coneMesh.rotation.z = yaw - Math.PI / 2;
      this.coneMesh.position.y = 0.015;
      this.root.add(this.coneMesh);
    } else if (skill.indicatorType === 'circle') {
      const r = skill.indicatorRadius ?? 2.4;
      this.circleMesh.visible = true;
      this.circleMesh.scale.set(r, r, 1);
      this.circleMesh.position.set(targetX - origin.x, 0.02, targetZ - origin.z);
    } else {
      const r = skill.indicatorRadius ?? range;
      this.circleMesh.visible = true;
      this.circleMesh.scale.set(r, r, 1);
      this.circleMesh.position.set(0, 0.02, 0);
    }
  }

  public hide(): void {
    if (!this.active) return;
    this.active = false;
    this.root.visible = false;
  }

  public dispose(): void {
    this.root.traverse((c) => {
      const m = c as THREE.Mesh;
      m.geometry?.dispose();
      if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
      else m.material?.dispose();
    });
  }
}
