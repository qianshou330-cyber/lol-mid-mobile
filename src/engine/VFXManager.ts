import * as THREE from 'three';
import { disposeObject3D } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { DamagePopup, DamageType } from '../types/combat';

interface TimedEffect {
  obj: THREE.Object3D;
  age: number;
  duration: number;
  update?: (t: number, dt: number) => void;
  disposeOnEnd: boolean;
}

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  baseScale: number;
  spin: number;
}

export class VFXManager {
  private readonly scene: THREE.Scene;
  private readonly timedEffects: TimedEffect[] = [];
  private readonly particles: Particle[] = [];
  private readonly spritePool: THREE.Sprite[] = [];
  private readonly popups: DamagePopup[] = [];
  private readonly sharedUnitQuad: THREE.PlaneGeometry;
  private readonly sharedUnitRing: THREE.RingGeometry;
  private popupSeq = 1;
  private maxParticles = 110;
  private cullCenter: THREE.Vector3 | null = null;
  private cullDistSq = 36 * 36;

  private readonly lockRing: THREE.Mesh;
  private readonly targetAimLine: THREE.Line;
  private readonly targetAimPos: Float32Array;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.sharedUnitQuad = new THREE.PlaneGeometry(2, 2);
    this.sharedUnitQuad.userData = { shared: true };
    this.sharedUnitRing = new THREE.RingGeometry(0.72, 1.0, 24);
    this.sharedUnitRing.userData = { shared: true };

    // Wild Rift bright golden-orange ground target lock ring under active enemy target
    this.lockRing = new THREE.Mesh(
      this.sharedUnitQuad,
      new THREE.MeshBasicMaterial({
        color: 0xff8c24,
        map: vfxTextureBank.get('./assets/vfx/indicators/target_lock.webp') ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.lockRing.rotation.x = -Math.PI / 2;
    this.lockRing.position.y = 0.085;
    this.lockRing.visible = false;
    this.scene.add(this.lockRing);

    // Wild Rift ultra-thin translucent golden-orange target aim tether line (player -> locked target)
    this.targetAimPos = new Float32Array(6);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.targetAimPos, 3));
    this.targetAimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({
        color: 0xffa43b,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
    );
    this.targetAimLine.visible = false;
    this.targetAimLine.frustumCulled = false;
    this.scene.add(this.targetAimLine);
  }

  public setCullCenter(pos: THREE.Vector3 | null, maxDist = 36): void {
    this.cullCenter = pos;
    this.cullDistSq = maxDist * maxDist;
  }

  private isCulled(pos: THREE.Vector3): boolean {
    if (!this.cullCenter) return false;
    const dx = pos.x - this.cullCenter.x;
    const dz = pos.z - this.cullCenter.z;
    return dx * dx + dz * dz > this.cullDistSq;
  }

  public setParticleBudget(budget: number): void {
    this.maxParticles = budget;
  }

  public setTargetLockRing(pos: THREE.Vector3 | null, radius = 0.9, sourcePos?: THREE.Vector3 | null): void {
    if (!pos) {
      this.lockRing.visible = false;
      this.targetAimLine.visible = false;
      return;
    }
    const mat = this.lockRing.material as THREE.MeshBasicMaterial;
    if (!mat.map) {
      const tex = vfxTextureBank.get('./assets/vfx/indicators/target_lock.webp');
      if (tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
    }
    this.lockRing.visible = true;
    this.lockRing.position.set(pos.x, 0.085, pos.z);
    const s = Math.max(0.88, radius * 1.28);
    this.lockRing.scale.set(s, s, 1);
    this.lockRing.rotation.z = performance.now() * 0.0022;

    if (sourcePos && sourcePos.distanceToSquared(pos) > 0.4) {
      this.targetAimPos[0] = sourcePos.x;
      this.targetAimPos[1] = 0.14;
      this.targetAimPos[2] = sourcePos.z;
      this.targetAimPos[3] = pos.x;
      this.targetAimPos[4] = 0.14;
      this.targetAimPos[5] = pos.z;
      (this.targetAimLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.targetAimLine.visible = true;
    } else {
      this.targetAimLine.visible = false;
    }
  }

  public isTargetAimLineVisible(): boolean {
    return this.targetAimLine.visible;
  }

  public getPopups(): readonly DamagePopup[] {
    return this.popups;
  }

  public spawnPopup(
    worldPos: THREE.Vector3,
    text: string,
    type: DamageType | 'heal' | 'gold' | 'status',
    isCrit = false,
  ): void {
    if (this.isCulled(worldPos)) return;
    this.popups.push({
      id: this.popupSeq++,
      text,
      worldPos: worldPos.clone().add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.8,
          1.8 + Math.random() * 0.4,
          (Math.random() - 0.5) * 0.8,
        ),
      ),
      type,
      isCrit,
      age: 0,
      maxAge: type === 'status' ? 1.15 : isCrit ? 1.05 : 0.9,
    });
    if (this.popups.length > 32) {
      this.popups.shift();
    }
  }

  private acquireSprite(color: number, tex: THREE.Texture | null, alphaMap: THREE.Texture | undefined): THREE.Sprite {
    const recycled = this.spritePool.pop();
    if (recycled) {
      const mat = recycled.material as THREE.SpriteMaterial;
      mat.color.setHex(color);
      if (mat.map !== tex || mat.alphaMap !== (alphaMap ?? null)) {
        mat.map = tex;
        mat.alphaMap = alphaMap ?? null;
        mat.needsUpdate = true;
      }
      mat.opacity = 0.95;
      mat.rotation = 0;
      recycled.visible = true;
      return recycled;
    }
    const mat = new THREE.SpriteMaterial({
      color,
      map: tex ?? undefined,
      alphaMap,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    this.scene.add(sprite);
    return sprite;
  }

  /**
   * Spawns pooled camera-facing additive billboard particles textured with official Riot VFX sprites
   * (with Wild Rift hot white-core + colored glow punch on impacts!).
   */
  public spawnBurst(
    pos: THREE.Vector3,
    color: number,
    count = 10,
    speed = 5.5,
    texPath = './assets/vfx/common/spark.webp',
  ): void {
    if (this.isCulled(pos)) return;
    const allowed = Math.min(count, Math.max(0, this.maxParticles - this.particles.length));
    if (allowed <= 0) return;

    const tex = vfxTextureBank.get(texPath) ?? vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

    // Hot white impact core flash for Wild Rift-grade combat punch (1 pooled sprite!)
    if (allowed >= 6 && glowTex && this.particles.length + 1 < this.maxParticles) {
      const core = this.acquireSprite(0xfffbe6, glowTex, radialAlpha);
      core.position.set(pos.x, Math.max(0.45, pos.y + 0.75), pos.z);
      const coreScale = 0.95 + Math.min(0.9, count * 0.045);
      core.scale.setScalar(coreScale);
      this.particles.push({
        sprite: core,
        vel: new THREE.Vector3(0, 0.4, 0),
        age: 0,
        maxAge: 0.16,
        gravity: 0,
        baseScale: coreScale,
        spin: 0,
      });
    }

    for (let i = 0; i < allowed; i++) {
      const sprite = this.acquireSprite(i % 5 === 0 ? 0xffffff : color, tex, radialAlpha);
      sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.35,
        Math.max(0.35, pos.y + 0.55 + Math.random() * 0.45),
        pos.z + (Math.random() - 0.5) * 0.35,
      );
      const baseScale = 0.48 + Math.random() * 0.48;
      sprite.scale.setScalar(baseScale);

      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      const vel = new THREE.Vector3(
        Math.cos(ang) * spd,
        1.6 + Math.random() * 3.4,
        Math.sin(ang) * spd,
      );
      this.particles.push({
        sprite,
        vel,
        age: 0,
        maxAge: 0.32 + Math.random() * 0.32,
        gravity: 9.5,
        baseScale,
        spin: (Math.random() - 0.5) * 8,
      });
    }
  }

  /**
   * Unified v2.5.0 Wild Rift combat impact bus across all units (melee/ranged AA, crit, physical/magic/true skill,
   * turret heavy blast, and tower/inhibitor/nexus stone-chip & reinforced-shield sparks).
   */
  public spawnCombatImpact(
    pos: THREE.Vector3,
    kind:
      | 'aa_melee'
      | 'aa_ranged'
      | 'crit'
      | 'skill_phys'
      | 'skill_magic'
      | 'skill_true'
      | 'turret_hit'
      | 'structure_hit'
      | 'structure_shielded',
    opts?: { color?: number; targetRadius?: number },
  ): void {
    if (this.isCulled(pos)) return;
    const impactPos = new THREE.Vector3(pos.x, Math.max(0.55, pos.y + 0.55), pos.z);
    const rad = opts?.targetRadius ?? 0.7;

    switch (kind) {
      case 'aa_melee': {
        this.spawnBurst(impactPos, opts?.color ?? 0xfde68a, 6, 4.4, './assets/vfx/common/hit_phys.webp');
        break;
      }
      case 'aa_ranged': {
        this.spawnBurst(impactPos, opts?.color ?? 0xbae6fd, 6, 4.8, './assets/vfx/common/hit_phys.webp');
        break;
      }
      case 'crit': {
        this.spawnBurst(impactPos, opts?.color ?? 0xfb923c, 10, 6.2, './assets/vfx/common/hit_phys.webp');
        this.spawnRing(pos, 0.28, Math.max(1.55, rad * 1.9), 0xfef08a, 0.22, './assets/vfx/common/shockwave.webp');
        break;
      }
      case 'skill_phys': {
        this.spawnBurst(impactPos, opts?.color ?? 0xfdba74, 7, 5.2, './assets/vfx/common/hit_phys.webp');
        break;
      }
      case 'skill_magic': {
        this.spawnBurst(impactPos, opts?.color ?? 0x93c5fd, 7, 5.2, './assets/vfx/common/hit_magic.webp');
        break;
      }
      case 'skill_true': {
        this.spawnBurst(impactPos, opts?.color ?? 0xf8fafc, 8, 5.8, './assets/vfx/common/glow.webp');
        this.spawnRing(pos, 0.25, Math.max(1.35, rad * 1.6), 0xf8fafc, 0.2, './assets/vfx/common/ring.webp');
        break;
      }
      case 'turret_hit': {
        const chest = new THREE.Vector3(pos.x, 1.15, pos.z);
        const col = opts?.color ?? 0xf97316;
        this.spawnBurst(chest, col, 12, 6.8, './assets/vfx/common/hit_turret.webp');
        this.spawnRing(pos, 0.35, 2.35, col, 0.3, './assets/vfx/common/hit_turret.webp');
        break;
      }
      case 'structure_hit': {
        const stonePos = new THREE.Vector3(pos.x, 1.55, pos.z);
        this.spawnBurst(stonePos, opts?.color ?? 0xfde68a, 9, 5.6, './assets/vfx/common/hit_turret.webp');
        this.spawnRing(pos, Math.max(0.5, rad * 0.45), Math.max(1.9, rad * 1.15), 0xfef08a, 0.24, './assets/vfx/common/shockwave.webp');
        break;
      }
      case 'structure_shielded': {
        const shieldPos = new THREE.Vector3(pos.x, 1.65, pos.z);
        this.spawnBurst(shieldPos, 0x38bdf8, 8, 5.0, './assets/vfx/common/hit_magic.webp');
        this.spawnRing(pos, Math.max(0.6, rad * 0.55), Math.max(2.35, rad * 1.3), 0x7dd3fc, 0.28, './assets/vfx/common/ring.webp');
        break;
      }
    }
  }

  /**
   * Spawns an expanding textured ground shockwave / aura ring using official Riot decals.
   */
  public spawnRing(
    pos: THREE.Vector3,
    startRadius: number,
    endRadius: number,
    color: number,
    duration = 0.35,
    texPath = './assets/vfx/common/shockwave.webp',
  ): void {
    if (this.isCulled(pos)) return;
    const tex = vfxTextureBank.get(texPath) ?? vfxTextureBank.get('./assets/vfx/common/ring.webp');

    if (tex) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        map: tex,
        alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedUnitQuad, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, 0.09, pos.z);
      mesh.scale.setScalar(Math.max(0.05, startRadius));
      this.scene.add(mesh);

      this.timedEffects.push({
        obj: mesh,
        age: 0,
        duration,
        disposeOnEnd: true,
        update: (t, dt) => {
          const eased = 1 - (1 - t) * (1 - t);
          const s = startRadius + (endRadius - startRadius) * eased;
          mesh.scale.setScalar(Math.max(0.05, s));
          mesh.rotation.z += dt * 2.2;
          mat.opacity = 0.92 * (1 - t);
        },
      });
      return;
    }

    // Fallback ring if texture not yet loaded (uses pre-allocated sharedUnitRing — zero geometry GC!)
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sharedUnitRing, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.08, pos.z);
    mesh.scale.setScalar(startRadius);
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        const s = startRadius + (endRadius - startRadius) * t;
        mesh.scale.setScalar(Math.max(0.05, s));
        mat.opacity = 0.85 * (1 - t);
      },
    });
  }

  /**
   * Spawns a rotating official ground seal / mark / crater decal (e.g. Garen R seal,
   * Riven W runes / Q3 cracks, Lee Sin E dragon, Zed R mark, Vayne R ground).
   */
  public spawnGroundDecal(
    pos: THREE.Vector3,
    radius: number,
    color: number,
    duration: number,
    texPath: string,
    opts?: { spinSpeed?: number; additive?: boolean; pulseScale?: boolean },
  ): void {
    if (this.isCulled(pos)) return;
    const tex = vfxTextureBank.get(texPath);
    const mat = new THREE.MeshBasicMaterial({
      color,
      map: tex ?? undefined,
      alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: opts?.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sharedUnitQuad, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(radius);
    mesh.position.set(pos.x, 0.095, pos.z);
    this.scene.add(mesh);

    const spin = opts?.spinSpeed ?? 1.4;
    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t, dt) => {
        mesh.rotation.z += dt * spin;
        if (opts?.pulseScale) {
          const s = 0.85 + Math.sin(t * Math.PI) * 0.25;
          mesh.scale.setScalar(s);
        }
        mat.opacity = t < 0.7 ? 0.92 : 0.92 * (1 - (t - 0.7) / 0.3);
      },
    });
  }

  public spawnConeFlash(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    range: number,
    angle: number,
    color: number,
    duration = 0.32,
    texPath = './assets/vfx/annie/w_decal.webp',
  ): void {
    if (this.isCulled(origin)) return;
    const tex = vfxTextureBank.get(texPath);
    const group = new THREE.Group();
    const geo = new THREE.CircleGeometry(range, 24, -angle / 2, angle);
    const mat = new THREE.MeshBasicMaterial({
      color,
      map: tex ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: tex ? 0.9 : 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const yaw = Math.atan2(dirX, dirZ);
    mesh.rotation.z = yaw - Math.PI / 2;
    mesh.position.set(origin.x, 0.11, origin.z);
    group.add(mesh);
    this.scene.add(group);

    this.timedEffects.push({
      obj: group,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        const sc = 0.82 + t * 0.26;
        mesh.scale.set(sc, sc, 1);
        mat.opacity = (tex ? 0.92 : 0.65) * (1 - t);
      },
    });
  }

  /**
   * Multi-layered glowing energy beam (used for Lux R Final Spark, telegraph beam, and Yasuo Q steel thrust).
   */
  public spawnBeam(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    length: number,
    width: number,
    color: number,
    duration = 0.45,
    texPath?: string,
  ): void {
    if (this.isCulled(origin)) return;
    const group = new THREE.Group();
    const yaw = Math.atan2(dirX, dirZ);
    group.position.set(
      origin.x + dirX * (length * 0.5),
      0.88,
      origin.z + dirZ * (length * 0.5),
    );
    group.rotation.y = yaw;

    const tex = texPath
      ? vfxTextureBank.get(texPath)
      : width > 1.2
        ? vfxTextureBank.get('./assets/vfx/lux/r_beam.webp')
        : vfxTextureBank.get('./assets/vfx/yasuo/weapon_trail.webp');

    const outerMat = new THREE.MeshBasicMaterial({
      color,
      map: tex ?? undefined,
      alphaMap: vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Horizontal ribbon + crossed vertical ribbon so beam reads crisply from top-down isometric camera
    const planeGeo = new THREE.PlaneGeometry(width, length);
    const hMesh = new THREE.Mesh(planeGeo, outerMat);
    hMesh.rotation.x = -Math.PI / 2;
    const vMesh = new THREE.Mesh(planeGeo.clone(), outerMat);
    vMesh.rotation.x = -Math.PI / 2;
    vMesh.rotation.y = Math.PI * 0.38;

    // Bright white-hot inner core with feathered edges (zero rectangular cutoffs)
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      alphaMap: vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.34, length), coreMat);
    coreMesh.rotation.x = -Math.PI / 2;
    coreMesh.position.y = 0.04;

    group.add(hMesh, vMesh, coreMesh);
    this.scene.add(group);

    this.timedEffects.push({
      obj: group,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        const fade = t < 0.2 ? 1 : 1 - (t - 0.2) / 0.8;
        outerMat.opacity = 0.94 * fade;
        coreMat.opacity = 0.88 * fade;
        const wScale = 0.85 + Math.sin(t * Math.PI) * 0.45;
        group.scale.set(wScale, 1, 1);
      },
    });
  }

  /**
   * Upgraded Garen R (Demacian Justice) / Darius R (Noxian Guillotine) sky pillar + ground seal impact!
   */
  public spawnSkySword(
    targetPos: THREE.Vector3,
    color: number,
    duration = 0.75,
    style: 'garen' | 'darius' = 'garen',
  ): void {
    if (this.isCulled(targetPos)) return;
    const group = new THREE.Group();
    group.position.set(targetPos.x, 0, targetPos.z);

    if (style === 'garen') {
      // Official Demacian Justice golden sky pillar + ground seal + luminous greatsword
      const lightbarTex = vfxTextureBank.get('./assets/vfx/garen/r_lightbar.webp');
      const sealTex = vfxTextureBank.get('./assets/vfx/garen/r_decal.webp');

      const pillarMat = new THREE.MeshBasicMaterial({
        color,
        map: lightbarTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 9.5, 16, 1, true), pillarMat);
      pillar.position.y = 4.75;
      group.add(pillar);

      const sealMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        map: sealTex ?? undefined,
        alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const seal = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), sealMat);
      seal.rotation.x = -Math.PI / 2;
      seal.position.y = 0.1;
      group.add(seal);

      // Official Riot crossed Demacian radiant light-blade planes (zero primitive Cone/Box!)
      const swordGroup = new THREE.Group();
      const bladeMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        map: lightbarTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const bladePlaneA = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 6.2), bladeMat);
      bladePlaneA.position.y = 3.1;
      const bladePlaneB = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 6.2), bladeMat);
      bladePlaneB.position.y = 3.1;
      bladePlaneB.rotation.y = Math.PI * 0.5;
      const crossGuard = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.15), bladeMat);
      crossGuard.position.y = 5.1;
      crossGuard.rotation.z = Math.PI * 0.5;
      swordGroup.add(bladePlaneA, bladePlaneB, crossGuard);
      swordGroup.position.y = 7.2;
      group.add(swordGroup);

      this.scene.add(group);
      this.timedEffects.push({
        obj: group,
        age: 0,
        duration,
        disposeOnEnd: true,
        update: (t, dt) => {
          const drop = Math.min(1, t * 3.4);
          swordGroup.position.y = 7.2 * (1 - drop) + 0.15;
          seal.rotation.z += dt * 1.6;
          pillar.rotation.y += dt * 2.8;
          const fade = t > 0.55 ? 1 - (t - 0.55) / 0.45 : 1;
          pillarMat.opacity = 0.95 * fade;
          sealMat.opacity = 0.95 * fade;
          swordGroup.traverse((c) => {
            const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
            if (m) m.opacity = 0.95 * fade;
          });
        },
      });
    } else {
      // Darius R Noxian Guillotine crimson slam + blood splash decals
      const swipeTex = vfxTextureBank.get('./assets/vfx/darius/r_swipe.webp');
      const bloodTex = vfxTextureBank.get('./assets/vfx/darius/blood_splat.webp');
      const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

      const splatMat = new THREE.MeshBasicMaterial({
        color: 0xdc2626,
        map: bloodTex ?? undefined,
        alphaMap: radialAlpha,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const splat = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 5.4), splatMat);
      splat.rotation.x = -Math.PI / 2;
      splat.position.y = 0.1;
      group.add(splat);

      const arcMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        map: swipeTex ?? undefined,
        alphaMap: radialAlpha,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), arcMat);
      arc.position.y = 1.8;
      group.add(arc);

      this.scene.add(group);
      this.timedEffects.push({
        obj: group,
        age: 0,
        duration,
        disposeOnEnd: true,
        update: (t, dt) => {
          arc.rotation.z -= dt * 8;
          const s = 0.7 + Math.min(1, t * 2.5) * 0.55;
          splat.scale.setScalar(s);
          const fade = 1 - t;
          splatMat.opacity = 0.95 * fade;
          arcMat.opacity = 0.96 * fade;
        },
      });
    }
  }

  /**
   * Textured sweeping weapon slash arc using official Riot trail/slash textures.
   */
  public spawnSlashArc(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    radius: number,
    color: number,
    duration = 0.26,
    texPath = './assets/vfx/yasuo/weapon_trail.webp',
  ): void {
    if (this.isCulled(origin)) return;
    const tex = vfxTextureBank.get(texPath);
    const geo = new THREE.RingGeometry(radius * 0.42, radius * 1.08, 24, 1, -Math.PI * 0.52, Math.PI * 1.04);
    const mat = new THREE.MeshBasicMaterial({
      color,
      map: tex ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const baseYaw = Math.atan2(dirX, dirZ) - Math.PI / 2;
    mesh.rotation.z = baseYaw - 0.35;
    mesh.position.set(origin.x, 0.92, origin.z);
    this.scene.add(mesh);

    this.timedEffects.push({
      obj: mesh,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => {
        mesh.scale.setScalar(0.86 + t * 0.42);
        mesh.rotation.z = baseYaw - 0.35 + t * 0.7;
        mat.opacity = 0.92 * (1 - t);
      },
    });
  }

  /**
   * Live 3D glowing tether / chain / bandage / laser connecting unitA <-> unitB every frame.
   * Used for Blitzcrank Q, Thresh Q1/Q2, Amumu Q, Leona E, and Caitlyn R sniper lock!
   */
  public spawnDynamicTether(
    unitA: { position: THREE.Vector3; alive?: boolean },
    unitB: { position: THREE.Vector3; alive?: boolean },
    color: number,
    width = 0.36,
    duration = 0.5,
    texPath = './assets/vfx/common/glow.webp',
  ): void {
    if (this.isCulled(unitA.position) && this.isCulled(unitB.position)) return;
    const tex = vfxTextureBank.get(texPath) ?? vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const edgeAlpha = vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined;

    const group = new THREE.Group();
    group.userData.isDynamicTether = true;

    const outerMat = new THREE.MeshBasicMaterial({
      color,
      map: tex ?? undefined,
      alphaMap: edgeAlpha,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      alphaMap: edgeAlpha,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const planeGeo = new THREE.PlaneGeometry(width, 1);
    const hRibbon = new THREE.Mesh(planeGeo, outerMat);
    hRibbon.rotation.x = -Math.PI / 2;

    const vRibbon = new THREE.Mesh(planeGeo.clone(), outerMat);
    vRibbon.rotation.x = -Math.PI / 2;
    vRibbon.rotation.y = Math.PI * 0.42;

    const coreRibbon = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.35, 1), coreMat);
    coreRibbon.rotation.x = -Math.PI / 2;
    coreRibbon.position.y = 0.03;

    group.add(hRibbon, vRibbon, coreRibbon);

    const syncEndpoints = (t: number) => {
      if (unitA.alive === false || unitB.alive === false) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const ax = unitA.position.x;
      const az = unitA.position.z;
      const bx = unitB.position.x;
      const bz = unitB.position.z;
      const dx = bx - ax;
      const dz = bz - az;
      const dist = Math.hypot(dx, dz);
      const ay = Math.max(0.95, unitA.position.y + 0.95);
      const by = Math.max(0.95, unitB.position.y + 0.95);
      group.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
      group.rotation.y = dist > 0.001 ? Math.atan2(dx, dz) : 0;
      const pulseW = 0.9 + Math.sin(t * Math.PI * 6) * 0.14;
      group.scale.set(pulseW, 1, Math.max(0.08, dist));
      const fade = t > 0.78 ? Math.max(0, 1 - (t - 0.78) / 0.22) : 1;
      outerMat.opacity = 0.94 * fade;
      coreMat.opacity = 0.85 * fade;
    };

    syncEndpoints(0);
    this.scene.add(group);
    this.timedEffects.push({
      obj: group,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t) => syncEndpoints(t),
    });
  }

  public getActiveTetherCount(): number {
    let count = 0;
    for (let i = 0; i < this.timedEffects.length; i++) {
      if (this.timedEffects[i].obj.userData?.isDynamicTether) count++;
    }
    return count;
  }

  /**
   * 3D Parabolic lob projectile visual for delayed landing AoE skills (Nami Q Aqua Prison, Soraka Q Starcall).
   */
  public spawnParabolicLob(
    startPos: THREE.Vector3,
    endPos: THREE.Vector3,
    arcHeight = 3.6,
    duration = 0.5,
    color = 0x38bdf8,
    texPath = './assets/vfx/common/glow.webp',
  ): void {
    if (this.isCulled(startPos) && this.isCulled(endPos)) return;
    const tex = vfxTextureBank.get(texPath) ?? vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

    const group = new THREE.Group();
    const outerMat = new THREE.SpriteMaterial({
      color,
      map: tex ?? glowTex ?? undefined,
      alphaMap: radialAlpha,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outer = new THREE.Sprite(outerMat);
    outer.scale.setScalar(1.65);

    const coreMat = new THREE.SpriteMaterial({
      color: 0xffffff,
      map: glowTex ?? undefined,
      alphaMap: radialAlpha,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Sprite(coreMat);
    core.scale.setScalar(0.85);

    group.add(outer, core);
    const sx = startPos.x;
    const sy = Math.max(1.05, startPos.y);
    const sz = startPos.z;
    const ex = endPos.x;
    const ey = 0.28;
    const ez = endPos.z;
    group.position.set(sx, sy, sz);
    this.scene.add(group);

    this.timedEffects.push({
      obj: group,
      age: 0,
      duration,
      disposeOnEnd: true,
      update: (t, dt) => {
        const x = sx + (ex - sx) * t;
        const z = sz + (ez - sz) * t;
        const y = sy + (ey - sy) * t + 4 * arcHeight * t * (1 - t);
        group.position.set(x, y, z);
        outerMat.rotation += dt * 7.5;
        const sc = 0.85 + Math.sin(t * Math.PI) * 0.45;
        group.scale.setScalar(sc);
      },
    });
  }

  /**
   * Directional impact spark shower flying along the strike vector (dirX, dirZ) for punchy MOBA hit-feel!
   */
  public spawnDirectionalHitSparks(
    pos: THREE.Vector3,
    dirX: number,
    dirZ: number,
    color: number,
    heavy = false,
  ): void {
    if (this.isCulled(pos)) return;
    const desired = heavy ? 12 : 7;
    const allowed = Math.min(desired, Math.max(0, this.maxParticles - this.particles.length));
    if (allowed <= 0) return;

    const len = Math.hypot(dirX, dirZ);
    const baseYaw = len > 0.001 ? Math.atan2(dirZ / len, dirX / len) : Math.random() * Math.PI * 2;
    const sparkTex = vfxTextureBank.get('./assets/vfx/common/spark.webp') ?? vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const glowTex = vfxTextureBank.get('./assets/vfx/common/glow.webp');
    const radialAlpha = vfxTextureBank.getRadialAlphaMap() ?? undefined;

    if (glowTex && this.particles.length + 1 < this.maxParticles) {
      const flash = this.acquireSprite(0xfffbe6, glowTex, radialAlpha);
      flash.position.set(pos.x, Math.max(0.65, pos.y + 0.85), pos.z);
      const flashScale = heavy ? 1.55 : 1.05;
      flash.scale.setScalar(flashScale);
      this.particles.push({
        sprite: flash,
        vel: new THREE.Vector3(0, 0.35, 0),
        age: 0,
        maxAge: heavy ? 0.16 : 0.11,
        gravity: 0,
        baseScale: flashScale,
        spin: 0,
      });
    }

    const baseSpeed = heavy ? 8.8 : 6.2;
    for (let i = 0; i < allowed; i++) {
      const sprite = this.acquireSprite(i % 3 === 0 ? 0xffffff : color, sparkTex, radialAlpha);
      sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.28,
        Math.max(0.5, pos.y + 0.72 + (Math.random() - 0.5) * 0.3),
        pos.z + (Math.random() - 0.5) * 0.28,
      );
      const baseScale = (heavy ? 0.56 : 0.42) + Math.random() * 0.38;
      sprite.scale.setScalar(baseScale);

      const spread = (Math.random() - 0.5) * 1.25;
      const ang = baseYaw + spread;
      const spd = baseSpeed * (0.55 + Math.random() * 0.75);
      const vel = new THREE.Vector3(
        Math.cos(ang) * spd,
        1.4 + Math.random() * (heavy ? 3.8 : 2.5),
        Math.sin(ang) * spd,
      );
      this.particles.push({
        sprite,
        vel,
        age: 0,
        maxAge: (heavy ? 0.34 : 0.24) + Math.random() * 0.18,
        gravity: 11.5,
        baseScale,
        spin: (Math.random() - 0.5) * 10,
      });
    }
  }

  public addCustomTimedEffect(
    obj: THREE.Object3D,
    duration: number,
    update?: (t: number, dt: number) => void,
  ): void {
    this.scene.add(obj);
    this.timedEffects.push({ obj, age: 0, duration, update, disposeOnEnd: true });
  }

  public update(dt: number): void {
    if (this.lockRing.visible) {
      this.lockRing.rotation.z += dt * 1.8;
    }

    for (let i = this.timedEffects.length - 1; i >= 0; i--) {
      const fx = this.timedEffects[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / Math.max(fx.duration, 0.01));
      fx.update?.(t, dt);
      if (fx.age >= fx.duration) {
        this.scene.remove(fx.obj);
        if (fx.disposeOnEnd) {
          disposeObject3D(fx.obj);
        }
        this.timedEffects.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      if (p.sprite.position.y < 0.14) {
        p.sprite.position.y = 0.14;
        p.vel.y *= -0.3;
      }
      const life = Math.max(0, 1 - p.age / p.maxAge);
      p.sprite.scale.setScalar(Math.max(0.05, p.baseScale * (0.35 + life * 0.95)));
      p.sprite.material.rotation += p.spin * dt;
      p.sprite.material.opacity = life * 0.95;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        this.spritePool.push(p.sprite);
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.worldPos.y += dt * 1.65;
      if (pop.age >= pop.maxAge) {
        this.popups.splice(i, 1);
      }
    }
  }

  /** Clears active timed VFX, popups, and returns active particles back to pool on match reset */
  public clearAll(): void {
    this.lockRing.visible = false;
    for (const fx of this.timedEffects) {
      this.scene.remove(fx.obj);
      if (fx.disposeOnEnd) {
        disposeObject3D(fx.obj);
      }
    }
    this.timedEffects.length = 0;

    for (const p of this.particles) {
      p.sprite.visible = false;
      this.spritePool.push(p.sprite);
    }
    this.particles.length = 0;
    this.popups.length = 0;
  }
}
