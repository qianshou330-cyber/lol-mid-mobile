import * as THREE from 'three';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { SkillConfig } from '../types/hero';

const NORMAL_TINT = 0xffffff; // Official Riot overlays are already authored in iconic Hextech cyan!
const CANCEL_TINT = 0xff3b4e;

const TEX_RANGE_CIRCLE = './assets/vfx/indicators/range_circle.webp';
const TEX_LINE_BODY = './assets/vfx/indicators/line_body.webp';
const TEX_LINE_TIP = './assets/vfx/indicators/line_tip.webp';
const TEX_AOE_RING = './assets/vfx/indicators/aoe_ring.webp';
const TEX_AOE_RETICLE = './assets/vfx/indicators/aoe_reticle.webp';
const TEX_CONE_OVERLAY = './assets/vfx/indicators/cone_overlay.webp';

/**
 * 100% Official Riot Games ground-projected skill aiming indicators:
 * - Outer range circle: directionalcircle.png (range_circle.webp)
 * - Skillshot corridor & arrowhead tip: locallinemissilebase.png + locallinemissiletarget.png
 * - AoE landing reticle: base_aoe_ring.png + base_cas_aoering_01.png
 * - Cone sector: sru_plant_dandelion_cone.png (cone_overlay.webp)
 */
export class CastIndicator3D {
  private readonly root = new THREE.Group();

  private readonly rangeGroup = new THREE.Group();
  private readonly rangeRing: THREE.Mesh;
  private readonly rangeMat: THREE.MeshBasicMaterial;

  private readonly lineGroup = new THREE.Group();
  private readonly lineBodyMesh: THREE.Mesh;
  private readonly lineBodyMat: THREE.MeshBasicMaterial;
  private readonly lineTipMesh: THREE.Mesh;
  private readonly lineTipMat: THREE.MeshBasicMaterial;

  private readonly circleGroup = new THREE.Group();
  private readonly circleRingMesh: THREE.Mesh;
  private readonly circleRingMat: THREE.MeshBasicMaterial;
  private readonly circleInnerMesh: THREE.Mesh;
  private readonly circleInnerMat: THREE.MeshBasicMaterial;

  private readonly coneGroup = new THREE.Group();
  private readonly coneMesh: THREE.Mesh;
  private readonly coneMat: THREE.MeshBasicMaterial;
  private readonly coneEdgeLeft: THREE.Mesh;
  private readonly coneEdgeRight: THREE.Mesh;
  private readonly coneEdgeMat: THREE.MeshBasicMaterial;

  private active = false;
  private texBound = false;

  constructor(scene: THREE.Scene) {
    this.root.visible = false;
    this.root.position.y = 0.095;

    // 1. Official Riot Directional Range Circle (directionalcircle.png)
    this.rangeMat = new THREE.MeshBasicMaterial({
      color: NORMAL_TINT,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rangeRing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.rangeMat);
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeGroup.add(this.rangeRing);
    this.root.add(this.rangeGroup);

    // 2. Official Riot Two-Piece Linear Skillshot (locallinemissilebase + locallinemissiletarget)
    // Note: PlaneGeometry rotated -PI/2 on X maps texture TOP (v=1, arrowhead tip) to local -Z.
    // Rotating lineGroup by (yaw + PI) aligns local -Z exactly with aim direction (dirX, dirZ)!
    this.lineBodyMat = new THREE.MeshBasicMaterial({
      color: NORMAL_TINT,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lineBodyMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.lineBodyMat);
    this.lineBodyMesh.rotation.x = -Math.PI / 2;

    this.lineTipMat = new THREE.MeshBasicMaterial({
      color: NORMAL_TINT,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lineTipMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.lineTipMat);
    this.lineTipMesh.rotation.x = -Math.PI / 2;

    this.lineGroup.add(this.lineBodyMesh, this.lineTipMesh);
    this.root.add(this.lineGroup);

    // 3. Official Riot AoE Target Reticle (base_aoe_ring + base_cas_aoering_01)
    this.circleRingMat = new THREE.MeshBasicMaterial({
      color: NORMAL_TINT,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.circleRingMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.circleRingMat);
    this.circleRingMesh.rotation.x = -Math.PI / 2;

    this.circleInnerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.circleInnerMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 1.85), this.circleInnerMat);
    this.circleInnerMesh.rotation.x = -Math.PI / 2;
    this.circleInnerMesh.position.y = -0.004;

    this.circleGroup.add(this.circleRingMesh, this.circleInnerMesh);
    this.root.add(this.circleGroup);

    // 4. Official Riot Cone Sector (sru_plant_dandelion_cone + crisp etched edge rays)
    this.coneMat = new THREE.MeshBasicMaterial({
      color: NORMAL_TINT,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coneMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.coneMat);
    this.coneMesh.rotation.x = -Math.PI / 2;

    this.coneEdgeMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coneEdgeLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 1), this.coneEdgeMat);
    this.coneEdgeLeft.rotation.x = -Math.PI / 2;
    this.coneEdgeRight = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 1), this.coneEdgeMat);
    this.coneEdgeRight.rotation.x = -Math.PI / 2;

    this.coneGroup.add(this.coneMesh, this.coneEdgeLeft, this.coneEdgeRight);
    this.root.add(this.coneGroup);

    this.bindOfficialTextures();
    scene.add(this.root);
  }

  private bindOfficialTextures(): void {
    const tRange = vfxTextureBank.get(TEX_RANGE_CIRCLE);
    const tBody = vfxTextureBank.get(TEX_LINE_BODY);
    const tTip = vfxTextureBank.get(TEX_LINE_TIP);
    const tAoe = vfxTextureBank.get(TEX_AOE_RING);
    const tRet = vfxTextureBank.get(TEX_AOE_RETICLE);
    const tCone = vfxTextureBank.get(TEX_CONE_OVERLAY);

    if (tRange && this.rangeMat.map !== tRange) {
      this.rangeMat.map = tRange;
      this.rangeMat.needsUpdate = true;
    }
    if (tBody && this.lineBodyMat.map !== tBody) {
      this.lineBodyMat.map = tBody;
      this.lineBodyMat.needsUpdate = true;
    }
    if (tTip && this.lineTipMat.map !== tTip) {
      this.lineTipMat.map = tTip;
      this.lineTipMat.needsUpdate = true;
    }
    if (tAoe && this.circleRingMat.map !== tAoe) {
      this.circleRingMat.map = tAoe;
      this.circleRingMat.needsUpdate = true;
    }
    if (tRet && this.circleInnerMat.map !== tRet) {
      this.circleInnerMat.map = tRet;
      this.circleInnerMat.needsUpdate = true;
    }
    if (tCone && this.coneMat.map !== tCone) {
      this.coneMat.map = tCone;
      this.coneMat.needsUpdate = true;
    }
    this.texBound = Boolean(tRange && tBody && tTip && tAoe && tRet && tCone);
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
    if (!this.texBound) this.bindOfficialTextures();

    this.active = true;
    this.root.visible = true;
    this.root.position.set(origin.x, 0.095, origin.z);

    const tint = isCancelling ? CANCEL_TINT : NORMAL_TINT;
    this.rangeMat.color.setHex(tint);
    this.lineBodyMat.color.setHex(tint);
    this.lineTipMat.color.setHex(tint);
    this.circleRingMat.color.setHex(tint);
    this.circleInnerMat.color.setHex(isCancelling ? CANCEL_TINT : 0x38bdf8);
    this.coneMat.color.setHex(tint);
    this.coneEdgeMat.color.setHex(isCancelling ? CANCEL_TINT : 0x38e8ff);

    const yaw = Math.atan2(dirX, dirZ);
    const range = Math.max(skill.range, 2.2);

    // Outer official Riot directional range circle (chevron aligned to aim yaw!)
    this.rangeGroup.visible = true;
    this.rangeGroup.rotation.y = yaw + Math.PI;
    this.rangeRing.scale.set(range * 1.12, range * 1.12, 1);

    this.lineGroup.visible = false;
    this.circleGroup.visible = false;
    this.coneGroup.visible = false;

    if (skill.indicatorType === 'line') {
      const width = Math.max(1.2, skill.indicatorWidth ?? 1.45);
      const tipLen = Math.min(range * 0.42, Math.max(1.4, width * 1.35));
      const bodyLen = Math.max(0.6, range - tipLen * 0.65);

      this.lineGroup.visible = true;
      this.lineGroup.rotation.y = yaw + Math.PI;

      this.lineBodyMesh.scale.set(width, bodyLen, 1);
      this.lineBodyMesh.position.set(0, 0.014, -bodyLen * 0.5);

      this.lineTipMesh.scale.set(width * 1.18, tipLen, 1);
      this.lineTipMesh.position.set(0, 0.018, -(range - tipLen * 0.5));
    } else if (skill.indicatorType === 'cone') {
      const angle = skill.indicatorAngle ?? Math.PI * 0.4;
      const half = angle * 0.5;
      // sru_plant_dandelion_cone.png places the apex near v=0.05 and the fan edge near v=0.58
      const coneWidth = Math.max(3.2, 2 * range * Math.tan(half) * 1.65);

      this.coneGroup.visible = true;
      this.coneGroup.rotation.y = yaw + Math.PI;

      this.coneMesh.scale.set(coneWidth, range * 1.85, 1);
      this.coneMesh.position.set(0, 0.016, -range * 0.82);

      // Pair of glowing flank boundary rails starting cleanly at caster (0,0,0) and flaring outward at ±half
      const railHalfLen = range * 0.5;
      this.coneEdgeLeft.scale.set(1, range, 1);
      this.coneEdgeLeft.rotation.set(-Math.PI / 2, 0, half);
      this.coneEdgeLeft.position.set(-Math.sin(half) * railHalfLen, 0.02, -Math.cos(half) * railHalfLen);

      this.coneEdgeRight.scale.set(1, range, 1);
      this.coneEdgeRight.rotation.set(-Math.PI / 2, 0, -half);
      this.coneEdgeRight.position.set(Math.sin(half) * railHalfLen, 0.02, -Math.cos(half) * railHalfLen);
    } else if (skill.indicatorType === 'circle') {
      const r = skill.indicatorRadius ?? 2.4;
      this.circleGroup.visible = true;
      this.circleGroup.position.set(targetX - origin.x, 0.02, targetZ - origin.z);
      this.circleGroup.scale.set(r * 1.06, 1, r * 1.06);
      this.circleInnerMesh.rotation.z = performance.now() * 0.0014;
    } else {
      const r = skill.indicatorRadius ?? range;
      this.circleGroup.visible = true;
      this.circleGroup.position.set(0, 0.02, 0);
      this.circleGroup.scale.set(r * 1.04, 1, r * 1.04);
      this.circleInnerMesh.rotation.z = performance.now() * 0.0014;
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
