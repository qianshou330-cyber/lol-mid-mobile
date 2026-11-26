import * as THREE from 'three';
import type { SkillConfig } from '../types/hero';

const NORMAL_COLOR = 0x0ac8b9;
const CANCEL_COLOR = 0xef4444;

/**
 * Renders 3D ground-projected skill aiming indicators (line arrow, cone sector,
 * circle landing zone + outer max range ring, self AoE ring) and switches cleanly
 * to crimson when hovering the top-left Cancel Cast Zone.
 */
export class CastIndicator3D {
  private readonly root = new THREE.Group();
  private readonly rangeRing: THREE.Mesh;
  private readonly rangeMat: THREE.MeshBasicMaterial;

  private readonly lineGroup = new THREE.Group();
  private readonly lineBody: THREE.Mesh;
  private readonly lineArrow: THREE.Mesh;
  private readonly lineMat: THREE.MeshBasicMaterial;

  private readonly circleFill: THREE.Mesh;
  private readonly circleBorder: THREE.Mesh;
  private readonly circleMat: THREE.MeshBasicMaterial;

  private coneMesh: THREE.Mesh | null = null;
  private readonly coneMat: THREE.MeshBasicMaterial;

  private active = false;

  constructor(scene: THREE.Scene) {
    this.root.visible = false;
    this.root.position.y = 0.08;

    this.rangeMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.0, 48), this.rangeMat);
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.root.add(this.rangeRing);

    // Line arrow
    this.lineMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.lineBody = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.lineMat);
    this.lineBody.rotation.x = -Math.PI / 2;
    this.lineArrow = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.4, 3), this.lineMat);
    this.lineArrow.rotation.x = Math.PI / 2;
    this.lineArrow.scale.y = 0.08;
    this.lineGroup.add(this.lineBody, this.lineArrow);
    this.root.add(this.lineGroup);

    // Circle landing indicator
    this.circleMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.circleFill = new THREE.Mesh(new THREE.CircleGeometry(1, 32), this.circleMat);
    this.circleFill.rotation.x = -Math.PI / 2;
    this.circleBorder = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.0, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf0e6d2,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.circleBorder.rotation.x = -Math.PI / 2;
    this.circleBorder.position.y = 0.01;
    this.circleFill.add(this.circleBorder);
    this.root.add(this.circleFill);

    this.coneMat = new THREE.MeshBasicMaterial({
      color: NORMAL_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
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
    this.root.position.set(origin.x, 0.09, origin.z);

    const color = isCancelling ? CANCEL_COLOR : NORMAL_COLOR;
    this.rangeMat.color.setHex(color);
    this.lineMat.color.setHex(color);
    this.circleMat.color.setHex(color);
    this.coneMat.color.setHex(color);

    const range = Math.max(skill.range, 2.2);
    this.rangeRing.visible = true;
    this.rangeRing.scale.set(range, range, 1);

    this.lineGroup.visible = false;
    this.circleFill.visible = false;
    if (this.coneMesh) this.coneMesh.visible = false;

    const yaw = Math.atan2(dirX, dirZ);

    if (skill.indicatorType === 'line') {
      const width = skill.indicatorWidth ?? 1.3;
      const bodyLen = Math.max(1.0, range - 1.1);
      this.lineGroup.visible = true;
      this.lineGroup.rotation.y = yaw;
      this.lineBody.scale.set(width, bodyLen, 1);
      this.lineBody.position.set(0, 0.01, bodyLen * 0.5);
      this.lineArrow.scale.set(width * 0.85, 0.06, 1.0);
      this.lineArrow.position.set(0, 0.02, bodyLen + 0.65);
    } else if (skill.indicatorType === 'cone') {
      const angle = skill.indicatorAngle ?? Math.PI * 0.38;
      if (this.coneMesh) {
        this.root.remove(this.coneMesh);
        this.coneMesh.geometry.dispose();
      }
      this.coneMesh = new THREE.Mesh(
        new THREE.CircleGeometry(range, 22, -angle / 2, angle),
        this.coneMat,
      );
      this.coneMesh.rotation.x = -Math.PI / 2;
      this.coneMesh.rotation.z = yaw - Math.PI / 2;
      this.coneMesh.position.y = 0.01;
      this.root.add(this.coneMesh);
    } else if (skill.indicatorType === 'circle') {
      const r = skill.indicatorRadius ?? 2.4;
      this.circleFill.visible = true;
      this.circleFill.scale.set(r, r, 1);
      this.circleFill.position.set(targetX - origin.x, 0.02, targetZ - origin.z);
    } else {
      // self or target ring
      const r = skill.indicatorRadius ?? range;
      this.circleFill.visible = true;
      this.circleFill.scale.set(r, r, 1);
      this.circleFill.position.set(0, 0.02, 0);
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
