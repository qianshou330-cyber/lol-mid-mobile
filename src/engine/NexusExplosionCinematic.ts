import * as THREE from 'three';
import { disposeObject3D } from '../assets/ModelLoader';
import { worldModelBank } from '../assets/WorldModelBank';
import type { Team } from '../types/combat';

interface FlyingShard {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  bounced: boolean;
}

interface AnimatedSprite {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
  spin: number;
  billboard: boolean;
}

export interface NexusExplosionCallbacks {
  onDetonate: () => void;
  onRevealCrest: () => void;
  onShowDashboard: () => void;
  onCameraShake: (intensity: number, durationSec: number) => void;
  onScreenFlash: (color: string) => void;
  onPlaySfx: (sfx: 'eog_nexus_boom' | 'eog_victory_burst' | 'eog_edge_flare') => void;
}

const texLoader = new THREE.TextureLoader();
const nexusTexCache = new Map<string, THREE.Texture>();

function loadNexusTex(rel: string, repeatX = 1): THREE.Texture {
  const key = `${rel}|rx:${repeatX}`;
  const cached = nexusTexCache.get(key);
  if (cached) return cached;
  const tex = texLoader.load(rel);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  if (repeatX > 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeatX, 1);
  }
  nexusTexCache.set(key, tex);
  return tex;
}

/**
 * 1:1 League of Legends 4.2-second multi-stage 3D Nexus Explosion Cinematic:
 *  - Stage 0 (0.0s -> 0.9s): 360° cylinder-wrapped runebinding collar + rising energy crackglow pillar +
 *                    dark NormalBlending gravitational blackhole singularity + luminous core buildup
 *  - Stage 1 (0.9s): DETONATION -> swap Nexus to official Destroyed.obj crater ruins + scorch crater +
 *                    22 flying official 3D crystal shards (sruap_ordernexus_crystalpieces) +
 *                    3 expanding shockwave rings + blinding supernova flash + 360° erupting smoke collars +
 *                    24 glowing sparks + 14 single-orb 2x2-sliced bokeh particles + camera shake + screen flash
 *  - Stage 2 (1.85s): Official Victory / Defeat animated crest reveals over smoking crater
 *  - Stage 3 (3.75s): Transitions cleanly into the 10-player MVP/SVP EoG Dashboard
 */
export class NexusExplosionCinematic {
  private readonly scene: THREE.Scene;
  private root: THREE.Group | null = null;
  private active = false;
  private elapsed = 0;
  private origin = new THREE.Vector3();
  private team: Team = 'red';
  private callbacks: NexusExplosionCallbacks | null = null;

  private detonated = false;
  private crestShown = false;
  private dashboardShown = false;

  // Stage 0 actors
  private runeCollar: THREE.Mesh | null = null;
  private crackPillar: THREE.Mesh | null = null;
  private blackhole: THREE.Mesh | null = null;
  private coreFlare: THREE.Mesh | null = null;

  // Stage 1 actors
  private shards: FlyingShard[] = [];
  private sprites: AnimatedSprite[] = [];
  private scorchDecal: THREE.Mesh | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public isActive(): boolean {
    return this.active;
  }

  public start(pos: THREE.Vector3, explodedTeam: Team, callbacks: NexusExplosionCallbacks): void {
    this.dispose();
    this.active = true;
    this.elapsed = 0;
    this.detonated = false;
    this.crestShown = false;
    this.dashboardShown = false;
    this.origin.copy(pos);
    this.team = explodedTeam;
    this.callbacks = callbacks;

    this.root = new THREE.Group();
    this.root.position.set(pos.x, 0, pos.z);
    this.scene.add(this.root);

    const side = explodedTeam === 'blue' ? 'order' : 'chaos';
    const tint = explodedTeam === 'blue' ? 0x67e8f9 : 0xfb7185;

    // 1. Official 360° Cylinder-Wrapped Rune Binding Energy Band around the Nexus base
    const runeMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_runebinding.png`, 3),
      color: tint,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.runeCollar = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.85, 2.2, 32, 1, true), runeMat);
    this.runeCollar.position.y = 1.15;
    this.root.add(this.runeCollar);

    // 2. Official 360° Vertical Rising Energy Crack-Glow Pillar around the shattering crystal
    const cgMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_crackglow.png`, 2),
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.crackPillar = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.55, 5.4, 28, 1, true), cgMat);
    this.crackPillar.position.y = 2.6;
    this.root.add(this.crackPillar);

    // 3. Official Dark Implosion Blackhole Singularity (NormalBlending dark orb!)
    const bhMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex('./assets/vfx/nexus/eog_blackhole.png'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.blackhole = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), bhMat);
    this.blackhole.position.y = 2.75;
    this.root.add(this.blackhole);

    // 4. Luminous Star Core Flare building up behind the singularity
    const flareMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_flash.png`),
      color: tint,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.coreFlare = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), flareMat);
    this.coreFlare.position.y = 2.75;
    this.root.add(this.coreFlare);

    callbacks.onPlaySfx('eog_edge_flare');
  }

  private spawnDetonationBurst(): void {
    if (!this.root) return;
    const side = this.team === 'blue' ? 'order' : 'chaos';
    const primaryTint = this.team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const coreTint = this.team === 'blue' ? 0xe0f2fe : 0xffe4e6;

    // Hide Stage 0 implosion overlays cleanly
    if (this.blackhole) this.blackhole.visible = false;
    if (this.crackPillar) this.crackPillar.visible = false;
    if (this.coreFlare) this.coreFlare.visible = false;

    // 1. Official Circular Burnt Crater Ground Scorch Decal
    const scorchMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex('./assets/vfx/nexus/ground_scorch.png'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.scorchDecal = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 13.2), scorchMat);
    this.scorchDecal.rotation.x = -Math.PI / 2;
    this.scorchDecal.position.y = 0.08;
    this.root.add(this.scorchDecal);

    // 2. Launch 22 official 3D shattering Nexus crystal shards (sruap_ordernexus_crystalpieces)
    for (let i = 0; i < 22; i++) {
      const shard = worldModelBank.createNexusCrystalShardMesh(this.team);
      const angle = (i / 22) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = 5.2 + Math.random() * 8.8;
      const scale = 0.55 + Math.random() * 0.78;
      shard.scale.setScalar(scale);
      shard.position.set(Math.cos(angle) * 0.9, 1.6 + Math.random() * 2.0, Math.sin(angle) * 0.9);
      shard.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.root.add(shard);
      this.shards.push({
        mesh: shard,
        vel: new THREE.Vector3(Math.cos(angle) * speed, 7.2 + Math.random() * 7.8, Math.sin(angle) * speed),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11),
        bounced: false,
      });
    }

    const addSprite = (opts: {
      tex: string;
      color: number;
      pos: THREE.Vector3;
      vel: THREE.Vector3;
      life: number;
      startScale: number;
      endScale: number;
      maxOpacity: number;
      spin?: number;
      billboard?: boolean;
      additive?: boolean;
      geometry?: THREE.BufferGeometry;
      uvQuad?: number; // 0..3 for 2x2 spritesheets like bokeh_4x4
      repeatX?: number;
    }) => {
      if (!this.root) return;
      const baseTex = loadNexusTex(opts.tex, opts.repeatX ?? 1);
      const geo = opts.geometry ?? new THREE.PlaneGeometry(1, 1);
      if (opts.uvQuad !== undefined && !opts.geometry) {
        const qx = (opts.uvQuad % 2) * 0.5;
        const qy = Math.floor(opts.uvQuad / 2) * 0.5;
        const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < uvAttr.count; k++) {
          uvAttr.setXY(k, qx + uvAttr.getX(k) * 0.5, qy + uvAttr.getY(k) * 0.5);
        }
        uvAttr.needsUpdate = true;
      }
      const mat = new THREE.MeshBasicMaterial({
        map: baseTex,
        color: opts.color,
        transparent: true,
        opacity: opts.maxOpacity,
        blending: opts.additive !== false ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(opts.pos);
      if (!opts.billboard && !opts.geometry) mesh.rotation.x = -Math.PI / 2;
      mesh.scale.setScalar(opts.startScale);
      this.root.add(mesh);
      this.sprites.push({
        mesh,
        mat,
        vel: opts.vel,
        age: 0,
        life: opts.life,
        startScale: opts.startScale,
        endScale: opts.endScale,
        maxOpacity: opts.maxOpacity,
        spin: opts.spin ?? 0,
        billboard: opts.billboard ?? false,
      });
    };

    // 3. 3 Layered Official Shockwave Rings (Ground fast wave + Wide ground echo + Angled energy halo)
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: coreTint,
      pos: new THREE.Vector3(0, 0.32, 0),
      vel: new THREE.Vector3(),
      life: 1.0,
      startScale: 2.8,
      endScale: 26.0,
      maxOpacity: 1.0,
      spin: 1.4,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: primaryTint,
      pos: new THREE.Vector3(0, 0.55, 0),
      vel: new THREE.Vector3(),
      life: 1.45,
      startScale: 2.0,
      endScale: 32.0,
      maxOpacity: 0.92,
      spin: -1.1,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: 0xffffff,
      pos: new THREE.Vector3(0, 2.4, 0),
      vel: new THREE.Vector3(0, 0.9, 0),
      life: 0.95,
      startScale: 2.4,
      endScale: 19.0,
      maxOpacity: 0.95,
      billboard: true,
    });

    // 4. Blinding Supernova Core Flash Burst
    addSprite({
      tex: `./assets/vfx/nexus/${side}_flash.png`,
      color: 0xffffff,
      pos: new THREE.Vector3(0, 2.8, 0),
      vel: new THREE.Vector3(0, 0.5, 0),
      life: 0.72,
      startScale: 5.5,
      endScale: 22.0,
      maxOpacity: 1.0,
      billboard: true,
    });

    // 5. 360° Expanding Cylinder-Wrapped Official Eruption Smoke & Shock Collars
    addSprite({
      tex: `./assets/vfx/nexus/${side}_smoke.png`,
      color: primaryTint,
      pos: new THREE.Vector3(0, 1.8, 0),
      vel: new THREE.Vector3(0, 0.7, 0),
      life: 1.55,
      startScale: 1.1,
      endScale: 4.2,
      maxOpacity: 0.88,
      geometry: new THREE.CylinderGeometry(2.6, 1.4, 3.0, 28, 1, true),
      repeatX: 2,
      additive: true,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_smoke.png`,
      color: this.team === 'blue' ? 0xbae6fd : 0xfecdd3,
      pos: new THREE.Vector3(0, 1.2, 0),
      vel: new THREE.Vector3(0, 0.35, 0),
      life: 2.1,
      startScale: 1.3,
      endScale: 5.2,
      maxOpacity: 0.58,
      geometry: new THREE.CylinderGeometry(3.2, 1.9, 2.4, 28, 1, true),
      repeatX: 3,
      additive: false,
    });

    // 6. 24 High-Speed Official Glowing Sparks + 14 Single-Orb 2x2-Sliced Bokeh Particles
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4.2 + Math.random() * 8.2;
      addSprite({
        tex: `./assets/vfx/nexus/${side}_sparks.png`,
        color: coreTint,
        pos: new THREE.Vector3(Math.cos(a) * 0.9, 1.8 + Math.random() * 1.6, Math.sin(a) * 0.9),
        vel: new THREE.Vector3(Math.cos(a) * spd, 3.8 + Math.random() * 5.8, Math.sin(a) * spd),
        life: 1.15 + Math.random() * 0.85,
        startScale: 1.6,
        endScale: 3.4,
        maxOpacity: 0.96,
        billboard: true,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.6 + Math.random() * 4.4;
      addSprite({
        tex: `./assets/vfx/nexus/${side}_bokeh_4x4.png`,
        color: i % 2 === 0 ? primaryTint : coreTint,
        pos: new THREE.Vector3(Math.cos(a) * 1.9, 1.0 + Math.random() * 2.0, Math.sin(a) * 1.9),
        vel: new THREE.Vector3(Math.cos(a) * spd, 2.2 + Math.random() * 2.8, Math.sin(a) * spd),
        life: 2.0 + Math.random() * 0.9,
        startScale: 0.65,
        endScale: 1.75,
        maxOpacity: 0.62,
        billboard: true,
        uvQuad: i % 4,
      });
    }

    this.callbacks?.onDetonate();
    this.callbacks?.onCameraShake(0.95, 0.82);
    this.callbacks?.onScreenFlash(this.team === 'blue' ? 'rgba(186, 230, 253, 0.84)' : 'rgba(254, 205, 211, 0.84)');
    this.callbacks?.onPlaySfx('eog_nexus_boom');
  }

  public update(dt: number, camera: THREE.Camera): void {
    if (!this.active || !this.root) return;
    this.elapsed += dt;

    // Stage 0: Pre-detonation 360° rune cylinder + rising crack pillar + gravitational blackhole implosion (0.0s -> 0.9s)
    if (!this.detonated) {
      const t = Math.min(1, this.elapsed / 0.9);
      if (this.runeCollar) {
        this.runeCollar.rotation.y += dt * (1.8 + t * 5.2);
        const s = 0.85 + t * 0.45;
        this.runeCollar.scale.set(s, 0.9 + t * 0.4, s);
        (this.runeCollar.material as THREE.MeshBasicMaterial).opacity = Math.min(0.95, t * 1.5);
      }
      if (this.crackPillar) {
        this.crackPillar.rotation.y -= dt * (2.6 + t * 6.0);
        const pulse = 0.82 + Math.sin(this.elapsed * 30) * 0.18;
        this.crackPillar.scale.set(0.85 + t * 0.55, 0.75 + t * 0.65, 0.85 + t * 0.55);
        (this.crackPillar.material as THREE.MeshBasicMaterial).opacity = Math.min(0.96, t * 1.35) * pulse;
      }
      if (this.blackhole) {
        this.blackhole.quaternion.copy(camera.quaternion);
        const s = 1.55 - t * 1.05; // Dramatic inward implosion pull!
        this.blackhole.scale.setScalar(Math.max(0.28, s));
        (this.blackhole.material as THREE.MeshBasicMaterial).opacity = Math.min(0.88, t * 1.4);
      }
      if (this.coreFlare) {
        this.coreFlare.quaternion.copy(camera.quaternion);
        this.coreFlare.scale.setScalar(0.55 + t * 1.45);
        (this.coreFlare.material as THREE.MeshBasicMaterial).opacity = Math.min(1.0, t * 1.35);
      }
      if (this.elapsed >= 0.9) {
        this.detonated = true;
        this.spawnDetonationBurst();
      }
      return;
    }

    // Fade rune collar smoothly after detonation
    if (this.runeCollar) {
      this.runeCollar.rotation.y += dt * 3.5;
      const m = this.runeCollar.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, m.opacity - dt * 1.35);
    }

    // Physics step for 22 flying 3D official crystal shards
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      s.vel.y -= 17.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
      if (s.mesh.position.y < 0.28) {
        s.mesh.position.y = 0.28;
        if (!s.bounced) {
          s.bounced = true;
          s.vel.y = Math.abs(s.vel.y) * 0.34;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.rotVel.multiplyScalar(0.5);
        } else {
          s.vel.multiplyScalar(0.82);
          s.rotVel.multiplyScalar(0.82);
        }
      }
    }

    // Step expanding shockwaves, smoke collars, sparks & bokeh
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const sp = this.sprites[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        this.root.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mat.dispose();
        this.sprites.splice(i, 1);
        continue;
      }
      const p = sp.age / sp.life;
      const easeOut = 1 - (1 - p) * (1 - p);
      sp.mesh.position.addScaledVector(sp.vel, dt * (1 - p * 0.5));
      const sc = sp.startScale + (sp.endScale - sp.startScale) * easeOut;
      sp.mesh.scale.setScalar(sc);
      if (sp.billboard) {
        sp.mesh.quaternion.copy(camera.quaternion);
      } else if (sp.spin !== 0) {
        sp.mesh.rotation.z += sp.spin * dt;
      } else {
        sp.mesh.rotation.y += dt * 1.1;
      }
      const fadeIn = Math.min(1, p * 6);
      const fadeOut = p > 0.3 ? Math.max(0, 1 - (p - 0.3) / 0.7) : 1;
      sp.mat.opacity = sp.maxOpacity * fadeIn * fadeOut;
    }

    // Stage 2 (1.85s): Reveal animated official Victory / Defeat crest over smoking ruins
    if (!this.crestShown && this.elapsed >= 1.85) {
      this.crestShown = true;
      this.callbacks?.onPlaySfx('eog_victory_burst');
      this.callbacks?.onRevealCrest();
    }

    // Stage 3 (3.75s): Smoothly reveal 10-player MVP/SVP Post-Match Dashboard
    if (!this.dashboardShown && this.elapsed >= 3.75) {
      this.dashboardShown = true;
      this.callbacks?.onShowDashboard();
    }
  }

  public dispose(): void {
    this.active = false;
    this.shards = [];
    this.sprites = [];
    this.runeCollar = null;
    this.crackPillar = null;
    this.blackhole = null;
    this.coreFlare = null;
    this.scorchDecal = null;
    this.callbacks = null;
    if (this.root) {
      this.scene.remove(this.root);
      disposeObject3D(this.root);
      this.root = null;
    }
  }
}
