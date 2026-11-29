import * as THREE from 'three';
import { disposeObject3D } from '../assets/ModelLoader';
import { worldModelBank } from '../assets/WorldModelBank';
import type { Team } from '../types/combat';
import type { NexusPostFXParams, NexusPostFXPass } from './NexusPostFXPass';
import type { RenderEngine } from './RenderEngine';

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
  scaleYMult?: number;
}

interface VortexDustParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  arm: number;
  phase: number;
  startRadius: number;
  startY: number;
  speed: number;
  baseScale: number;
}

export type NexusCinematicPhase =
  | 'idle'
  | 'vortex_buildup'
  | 'singularity_collapse'
  | 'hitstop'
  | 'detonation'
  | 'crest_reveal'
  | 'finished';

export interface NexusCinematicDiagnostics {
  active: boolean;
  elapsed: number;
  phase: NexusCinematicPhase;
  detonated: boolean;
  crestShown: boolean;
  dashboardShown: boolean;
  canTapSkip: boolean;
  airflowRibbonCount: number;
  vortexDustCount: number;
  shardCount: number;
}

export interface NexusExplosionCallbacks {
  onDetonate: () => void;
  onRevealCrest: () => void;
  onShowDashboard: () => void;
  onCameraShake: (intensity: number, durationSec: number) => void;
  onScreenFlash: (color: string) => void;
  onPlaySfx: (sfx: 'eog_nexus_boom' | 'eog_victory_burst' | 'eog_edge_flare') => void;
  /** Optional v2.8.0 cinematic camera control (zoom, fovOffsetDeg, orbitYawRad) */
  onCameraState?: (zoom: number, fovOffsetDeg: number, orbitYawRad: number) => void;
  /** Optional v2.8.0 fullscreen WebGL post-FX callback (null => dispose RenderTarget immediately) */
  onPostFX?: (params: NexusPostFXParams | null) => void;
  /** Optional notification once post-detonation tap-to-skip becomes active (t >= 1.65s) */
  onTapSkipReady?: () => void;
}

const STAGE0_COLLAPSE_START = 1.15;
const DETONATE_TIME = 1.55;
const HITSTOP_END_TIME = 1.61;
const TAP_SKIP_TIME = 1.65;
const WAVE1_START = 1.58;
const WAVE1_DURATION = 0.68;
const WAVE2_START = 1.80;
const WAVE2_DURATION = 0.72;
const CREST_REVEAL_TIME = 2.65;
const DASHBOARD_TIME = 4.50;

const AIRFLOW_RIBBON_COUNT = 18;
const VORTEX_DUST_COUNT = 48;
const CRYSTAL_SHARD_COUNT = 36;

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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

/** Deterministic PRNG so crystal shards and vortex dust are visually rich and reproducible across seekTo() */
function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const AIRFLOW_RIBBON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AIRFLOW_RIBBON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uSpeed;
  uniform float uPhase;
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  varying vec2 vUv;

  void main() {
    // Taper smoothly at outer tail (x=0) and inner singularity tip (x=1)
    float lengthFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    // Soft luminous tube core along circumference
    float crossCore = pow(sin(vUv.y * 3.14159265), 1.35);
    // Rapidly inward-scrolling energy wind streaks
    float flowCoord = vUv.x * 5.2 - uTime * uSpeed + uPhase;
    float streak1 = pow(0.5 + 0.5 * sin(flowCoord * 6.2831853), 2.8);
    float streak2 = pow(0.5 + 0.5 * sin(flowCoord * 11.3 + uPhase * 1.7), 3.4);
    float energy = 0.22 + 0.52 * streak1 + 0.34 * streak2;
    // Rich team-tinted aerodynamic stream brightening smoothly near core
    float hotMix = clamp(vUv.x * 0.42 + uProgress * 0.25 + streak2 * 0.32, 0.0, 0.85);
    vec3 col = mix(uColor, uCoreColor, hotMix) * (0.92 + uProgress * 0.42);
    float alpha = clamp(lengthFade * crossCore * energy * uOpacity, 0.0, 0.72);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const FIREBALL_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FIREBALL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAgeFrac;
  uniform vec3 uPrimaryColor;
  uniform vec3 uCoreColor;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec2 vUv;

  void main() {
    float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 1.6);
    float turb = 0.5 + 0.5 * sin(vUv.x * 18.0 + uTime * 9.0) * cos(vUv.y * 14.0 - uTime * 7.5);
    vec3 col = mix(uPrimaryColor, uCoreColor, clamp(ndv * 0.55 + (1.0 - uAgeFrac) * 0.38 + turb * 0.22, 0.0, 0.88));
    float fade = (1.0 - smoothstep(0.18, 1.0, uAgeFrac)) * (0.35 + 0.65 * (fresnel * 0.85 + ndv * 0.38)) * 0.74;
    if (fade < 0.01) discard;
    gl_FragColor = vec4(col * 1.08, clamp(fade, 0.0, 0.78));
  }
`;

/**
 * 1:1 Official Wild Rift / League of Legends 4.50-second multi-stage 3D Nexus Explosion Cinematic:
 *  - Stage 0 (0.00s -> 1.55s): 18 true 3D helical airflow ribbons + 48 dual-helix inward vortex dust particles +
 *                              2 counter-rotating ground rune rings + rising crackglow pillar +
 *                              gravitational swirl & radial disc bokeh DoF + blackhole singularity collapse (1.15s->1.55s)
 *  - Stage 1 (1.55s -> 2.65s): 0.06s impact hitstop -> official Destroyed.obj crater ruins + ground_scorch.png +
 *                              dual fullscreen refraction shockwaves (distort_shockwave.png Wave 1 @ 1.58s, Wave 2 @ 1.80s) +
 *                              36 official 3D crystal shards + supernova plasma fireball + skyward energy beam +
 *                              4 layered impact rings + smoke collars + 32 sparks + 18 bokeh embers + FOV punch (41°->50°->42°)
 *  - Stage 2-3 (2.65s -> 4.50s): Official Victory / Defeat animated crest over shallow-DoF smoking ruins & embers ->
 *                              auto-advances to EoG Dashboard at 4.50s (or tap-to-skip once elapsed >= 1.65s) &
 *                              IMMEDIATELY disposes the NexusPostFXPass WebGLRenderTarget.
 */
export class NexusExplosionCinematic {
  private readonly scene: THREE.Scene;
  private postFx: NexusPostFXPass | null;
  private attachedRenderEngine: RenderEngine | null = null;

  private root: THREE.Group | null = null;
  private active = false;
  private elapsed = 0;
  private origin = new THREE.Vector3();
  private team: Team = 'red';
  private callbacks: NexusExplosionCallbacks | null = null;

  private detonated = false;
  private tapSkipNotified = false;
  private crestShown = false;
  private dashboardShown = false;
  private autoDashboardCancelled = false;

  // Stage 0 actors
  private airflowGroup: THREE.Group | null = null;
  private airflowRibbons: THREE.Mesh[] = [];
  private airflowMaterials: THREE.ShaderMaterial[] = [];
  private vortexDustGroup: THREE.Group | null = null;
  private vortexDust: VortexDustParticle[] = [];
  private runeCollar: THREE.Mesh | null = null;
  private runeRing2: THREE.Mesh | null = null;
  private crackPillar: THREE.Mesh | null = null;
  private blackhole: THREE.Mesh | null = null;
  private coreFlare: THREE.Mesh | null = null;

  // Stage 1-3 actors
  private shards: FlyingShard[] = [];
  private sprites: AnimatedSprite[] = [];
  private scorchDecal: THREE.Mesh | null = null;
  private fireballMesh: THREE.Mesh | null = null;
  private fireballMat: THREE.ShaderMaterial | null = null;
  private fireballAge = 0;

  private readonly projVec = new THREE.Vector3();
  private readonly teamColorObj = new THREE.Color(0x38bdf8);

  constructor(scene: THREE.Scene, postFx?: NexusPostFXPass) {
    this.scene = scene;
    this.postFx = postFx ?? null;
  }

  public attachRenderEngine(renderEngine: RenderEngine | null): void {
    this.attachedRenderEngine = renderEngine;
    if (renderEngine) {
      this.postFx = renderEngine.getNexusPostFX();
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public canTapSkip(): boolean {
    return this.active && this.elapsed >= TAP_SKIP_TIME;
  }

  /** Prevents the 4.50s timer from clobbering LevelUp if the player already tapped the Crest button */
  public cancelAutoDashboard(): void {
    this.autoDashboardCancelled = true;
    this.active = false;
    this.clearPostFX();
    this.emitCameraState(0.82, 0, 0);
  }

  public getPhase(): NexusCinematicPhase {
    if (this.dashboardShown) return 'finished';
    if (!this.active) return 'idle';
    if (this.elapsed < STAGE0_COLLAPSE_START) return 'vortex_buildup';
    if (this.elapsed < DETONATE_TIME) return 'singularity_collapse';
    if (this.elapsed < HITSTOP_END_TIME) return 'hitstop';
    if (this.elapsed < CREST_REVEAL_TIME) return 'detonation';
    return 'crest_reveal';
  }

  public getDiagnostics(): NexusCinematicDiagnostics {
    return {
      active: this.active,
      elapsed: Number(this.elapsed.toFixed(4)),
      phase: this.getPhase(),
      detonated: this.detonated,
      crestShown: this.crestShown,
      dashboardShown: this.dashboardShown,
      canTapSkip: this.canTapSkip(),
      airflowRibbonCount: this.airflowRibbons.length,
      vortexDustCount: this.vortexDust.length,
      shardCount: this.shards.length,
    };
  }

  private emitCameraState(zoom: number, fovOffsetDeg: number, orbitYawRad: number): void {
    if (this.callbacks?.onCameraState) {
      this.callbacks.onCameraState(zoom, fovOffsetDeg, orbitYawRad);
    } else if (this.attachedRenderEngine) {
      this.attachedRenderEngine.setCinematicCameraState(zoom, fovOffsetDeg, orbitYawRad);
    }
  }

  private emitPostFX(params: NexusPostFXParams | null): void {
    if (this.callbacks?.onPostFX) {
      this.callbacks.onPostFX(params);
      return;
    }
    if (this.attachedRenderEngine) {
      if (params) this.attachedRenderEngine.setNexusPostFXParams(params);
      else this.attachedRenderEngine.disposeNexusPostFX();
      return;
    }
    if (this.postFx) {
      this.postFx.setParams(params);
    }
  }

  private clearPostFX(): void {
    this.callbacks?.onPostFX?.(null);
    this.attachedRenderEngine?.disposeNexusPostFX();
    this.postFx?.deactivateAndDispose();
  }

  public start(pos: THREE.Vector3, explodedTeam: Team, callbacks: NexusExplosionCallbacks): void {
    this.dispose();
    this.active = true;
    this.elapsed = 0;
    this.detonated = false;
    this.tapSkipNotified = false;
    this.crestShown = false;
    this.dashboardShown = false;
    this.autoDashboardCancelled = false;
    this.fireballAge = 0;
    this.origin.copy(pos);
    this.team = explodedTeam;
    this.callbacks = callbacks;
    this.teamColorObj.setHex(explodedTeam === 'blue' ? 0x38bdf8 : 0xf43f5e);

    this.root = new THREE.Group();
    this.root.name = 'nexus_explosion_cinematic_root';
    this.root.position.set(pos.x, 0, pos.z);
    this.scene.add(this.root);

    const side = explodedTeam === 'blue' ? 'order' : 'chaos';
    const primaryHex = explodedTeam === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const tint = explodedTeam === 'blue' ? 0x67e8f9 : 0xfb7185;
    const coreHex = explodedTeam === 'blue' ? 0xe0f9ff : 0xffe8ec;
    const rng = makeSeededRng(explodedTeam === 'blue' ? 0x280b10e : 0x280c4a0);

    // 1. 18 True 3D Helical Airflow Ribbons spiraling inward into the Nexus crystal singularity!
    this.airflowGroup = new THREE.Group();
    this.airflowGroup.name = 'nexus_airflow_ribbons';
    this.root.add(this.airflowGroup);

    for (let i = 0; i < AIRFLOW_RIBBON_COUNT; i++) {
      const baseAngle = (i / AIRFLOW_RIBBON_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const startR = 8.4 + rng() * 2.6;
      const startY = 0.35 + (i % 6) * 0.72 + rng() * 0.45;
      const turns = 1.45 + rng() * 0.45;
      const pts: THREE.Vector3[] = [];
      const segs = 24;
      for (let k = 0; k <= segs; k++) {
        const u = k / segs;
        // Logarithmic-like inward spiral tightening rapidly toward (0, 2.75, 0)
        const r = startR * Math.pow(1 - u, 1.35) + 0.42 * u;
        const theta = baseAngle + u * Math.PI * 2 * turns;
        const archLift = Math.sin(u * Math.PI) * (0.65 + (i % 3) * 0.35);
        const y = startY * (1 - u) + 2.75 * u + archLift;
        pts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeRadius = i % 3 === 0 ? 0.064 : 0.042;
      const geo = new THREE.TubeGeometry(curve, 56, tubeRadius, 6, false);
      const mat = new THREE.ShaderMaterial({
        vertexShader: AIRFLOW_RIBBON_VERT,
        fragmentShader: AIRFLOW_RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uProgress: { value: 0 },
          uSpeed: { value: 1.5 + rng() * 0.85 },
          uPhase: { value: rng() * 6.283 },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(i % 2 === 0 ? primaryHex : tint) },
          uCoreColor: { value: new THREE.Color(coreHex) },
        },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.nexusActor = 'airflow_ribbon';
      this.airflowGroup.add(mesh);
      this.airflowRibbons.push(mesh);
      this.airflowMaterials.push(mat);
    }

    // 2. 48 Dual-Helix Inward Vortex Dust Particles rushing into the core
    this.vortexDustGroup = new THREE.Group();
    this.vortexDustGroup.name = 'nexus_vortex_dust';
    this.root.add(this.vortexDustGroup);
    const dustSparkTex = loadNexusTex(`./assets/vfx/nexus/${side}_sparks.png`);
    const dustBokehTex = loadNexusTex(`./assets/vfx/nexus/${side}_bokeh_4x4.png`);

    for (let i = 0; i < VORTEX_DUST_COUNT; i++) {
      const useSpark = i % 3 !== 0;
      const mat = new THREE.MeshBasicMaterial({
        map: useSpark ? dustSparkTex : dustBokehTex,
        color: i % 4 === 0 ? coreHex : tint,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const geo = new THREE.PlaneGeometry(1, 1);
      if (!useSpark) {
        const q = i % 4;
        const qx = (q % 2) * 0.5;
        const qy = Math.floor(q / 2) * 0.5;
        const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < uvAttr.count; k++) {
          uvAttr.setXY(k, qx + uvAttr.getX(k) * 0.5, qy + uvAttr.getY(k) * 0.5);
        }
        uvAttr.needsUpdate = true;
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.nexusActor = 'vortex_dust';
      this.vortexDustGroup.add(mesh);
      this.vortexDust.push({
        mesh,
        mat,
        arm: i % 2,
        phase: (i / VORTEX_DUST_COUNT) + rng() * 0.12,
        startRadius: 5.5 + rng() * 5.2,
        startY: 0.4 + rng() * 4.8,
        speed: 0.58 + rng() * 0.42,
        baseScale: useSpark ? 0.65 + rng() * 0.55 : 0.48 + rng() * 0.42,
      });
    }

    // 3. 2 Counter-Rotating Official Ground Rune Rings
    const runeMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_runebinding.png`, 3),
      color: tint,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.runeCollar = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.9, 2.3, 32, 1, true), runeMat);
    this.runeCollar.position.y = 1.18;
    this.root.add(this.runeCollar);

    const runeRing2Mat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_ring.png`),
      color: primaryHex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.runeRing2 = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 11.4), runeRing2Mat);
    this.runeRing2.rotation.x = -Math.PI / 2;
    this.runeRing2.position.y = 0.14;
    this.root.add(this.runeRing2);

    // 4. Official 360° Vertical Rising Energy Crack-Glow Pillar
    const cgMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_crackglow.png`, 2),
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.crackPillar = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.6, 5.6, 28, 1, true), cgMat);
    this.crackPillar.position.y = 2.65;
    this.root.add(this.crackPillar);

    // 5. Official Dark Implosion Blackhole Singularity (NormalBlending dark orb)
    const bhMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex('./assets/vfx/nexus/eog_blackhole.png'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.blackhole = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 6.0), bhMat);
    this.blackhole.position.y = 2.75;
    this.root.add(this.blackhole);

    // 6. Luminous Star Core Flare building up behind the singularity
    const flareMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex(`./assets/vfx/nexus/${side}_flash.png`),
      color: tint,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.coreFlare = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 7.8), flareMat);
    this.coreFlare.position.y = 2.75;
    this.root.add(this.coreFlare);

    this.emitCameraState(0.78, 0, 0);
    callbacks.onPlaySfx('eog_edge_flare');
  }

  private spawnDetonationBurst(): void {
    if (!this.root) return;
    const side = this.team === 'blue' ? 'order' : 'chaos';
    const primaryTint = this.team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const coreTint = this.team === 'blue' ? 0xe0f2fe : 0xffe4e6;
    const rng = makeSeededRng(this.team === 'blue' ? 0x54a8d01 : 0x54a8d02);

    // Hide Stage 0 implosion overlays cleanly
    if (this.airflowGroup) this.airflowGroup.visible = false;
    if (this.vortexDustGroup) this.vortexDustGroup.visible = false;
    if (this.blackhole) this.blackhole.visible = false;
    if (this.crackPillar) this.crackPillar.visible = false;
    if (this.coreFlare) this.coreFlare.visible = false;

    // 1. Official Circular Burnt Crater Ground Scorch Decal
    const scorchMat = new THREE.MeshBasicMaterial({
      map: loadNexusTex('./assets/vfx/nexus/ground_scorch.png'),
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.scorchDecal = new THREE.Mesh(new THREE.PlaneGeometry(14.4, 14.4), scorchMat);
    this.scorchDecal.rotation.x = -Math.PI / 2;
    this.scorchDecal.position.y = 0.08;
    this.root.add(this.scorchDecal);

    // 2. Launch 36 official 3D shattering Nexus crystal shards (2 velocity tiers: fast shrapnel + heavy bouncing chunks)
    for (let i = 0; i < CRYSTAL_SHARD_COUNT; i++) {
      const shard = worldModelBank.createNexusCrystalShardMesh(this.team);
      const isFastTier = i < 18;
      const angle = (i / CRYSTAL_SHARD_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const speed = isFastTier ? 8.2 + rng() * 7.8 : 4.0 + rng() * 5.2;
      const upVel = isFastTier ? 9.5 + rng() * 7.5 : 5.8 + rng() * 5.4;
      const scale = isFastTier ? 0.45 + rng() * 0.55 : 0.72 + rng() * 0.72;
      shard.scale.setScalar(scale);
      shard.position.set(Math.cos(angle) * 0.85, 1.5 + rng() * 2.1, Math.sin(angle) * 0.85);
      shard.rotation.set(rng() * 6.28, rng() * 6.28, rng() * 6.28);
      shard.userData.nexusActor = 'crystal_shard';
      this.root.add(shard);
      this.shards.push({
        mesh: shard,
        vel: new THREE.Vector3(Math.cos(angle) * speed, upVel, Math.sin(angle) * speed),
        rotVel: new THREE.Vector3((rng() - 0.5) * 13, (rng() - 0.5) * 13, (rng() - 0.5) * 13),
        bounced: false,
      });
    }

    // 3. 3D Supernova Fireball Core Sphere (expanding Fresnel plasma shell)
    this.fireballMat = new THREE.ShaderMaterial({
      vertexShader: FIREBALL_VERT,
      fragmentShader: FIREBALL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uAgeFrac: { value: 0 },
        uPrimaryColor: { value: new THREE.Color(primaryTint) },
        uCoreColor: { value: new THREE.Color(coreTint) },
      },
    });
    this.fireballMesh = new THREE.Mesh(new THREE.SphereGeometry(1.5, 22, 16), this.fireballMat);
    this.fireballMesh.position.y = 2.6;
    this.root.add(this.fireballMesh);
    this.fireballAge = 0;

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
      uvQuad?: number;
      repeatX?: number;
      scaleYMult?: number;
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
      mesh.scale.set(opts.startScale, opts.startScale * (opts.scaleYMult ?? 1), opts.startScale);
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
        scaleYMult: opts.scaleYMult,
      });
    };

    // 4. Skyward Supernova Energy Beam Pillar
    addSprite({
      tex: `./assets/vfx/nexus/${side}_crackglow.png`,
      color: coreTint,
      pos: new THREE.Vector3(0, 8.8, 0),
      vel: new THREE.Vector3(0, 1.4, 0),
      life: 0.95,
      startScale: 1.5,
      endScale: 0.35,
      maxOpacity: 0.96,
      geometry: new THREE.CylinderGeometry(1.15, 2.45, 20.0, 24, 1, true),
      repeatX: 2,
      additive: true,
      scaleYMult: 1.25,
    });

    // 5. 4 Layered Official Impact Shockwave Rings
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: 0xffffff,
      pos: new THREE.Vector3(0, 0.28, 0),
      vel: new THREE.Vector3(),
      life: 0.85,
      startScale: 2.6,
      endScale: 28.0,
      maxOpacity: 1.0,
      spin: 1.8,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: primaryTint,
      pos: new THREE.Vector3(0, 0.52, 0),
      vel: new THREE.Vector3(),
      life: 1.35,
      startScale: 2.2,
      endScale: 34.0,
      maxOpacity: 0.94,
      spin: -1.3,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: coreTint,
      pos: new THREE.Vector3(0, 0.78, 0),
      vel: new THREE.Vector3(),
      life: 1.65,
      startScale: 1.4,
      endScale: 38.0,
      maxOpacity: 0.72,
      spin: 0.85,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_ring.png`,
      color: 0xffffff,
      pos: new THREE.Vector3(0, 2.5, 0),
      vel: new THREE.Vector3(0, 0.9, 0),
      life: 0.98,
      startScale: 2.4,
      endScale: 21.0,
      maxOpacity: 0.95,
      billboard: true,
    });

    // 6. Blinding Supernova Core Flash Burst
    addSprite({
      tex: `./assets/vfx/nexus/${side}_flash.png`,
      color: 0xffffff,
      pos: new THREE.Vector3(0, 2.8, 0),
      vel: new THREE.Vector3(0, 0.55, 0),
      life: 0.76,
      startScale: 6.2,
      endScale: 24.5,
      maxOpacity: 1.0,
      billboard: true,
    });

    // 7. 360° Expanding Cylinder-Wrapped Official Eruption Smoke & Shock Collars
    addSprite({
      tex: `./assets/vfx/nexus/${side}_smoke.png`,
      color: primaryTint,
      pos: new THREE.Vector3(0, 1.9, 0),
      vel: new THREE.Vector3(0, 0.75, 0),
      life: 1.65,
      startScale: 1.15,
      endScale: 4.5,
      maxOpacity: 0.88,
      geometry: new THREE.CylinderGeometry(2.7, 1.45, 3.2, 28, 1, true),
      repeatX: 2,
      additive: true,
    });
    addSprite({
      tex: `./assets/vfx/nexus/${side}_smoke.png`,
      color: this.team === 'blue' ? 0xbae6fd : 0xfecdd3,
      pos: new THREE.Vector3(0, 1.25, 0),
      vel: new THREE.Vector3(0, 0.35, 0),
      life: 2.45,
      startScale: 1.35,
      endScale: 5.5,
      maxOpacity: 0.56,
      geometry: new THREE.CylinderGeometry(3.3, 1.95, 2.5, 28, 1, true),
      repeatX: 3,
      additive: false,
    });

    // 8. 32 High-Speed Official Glowing Sparks + 18 Single-Orb 2x2-Sliced Bokeh Embers
    for (let i = 0; i < 32; i++) {
      const a = rng() * Math.PI * 2;
      const spd = 4.6 + rng() * 9.0;
      addSprite({
        tex: `./assets/vfx/nexus/${side}_sparks.png`,
        color: i % 3 === 0 ? 0xffffff : coreTint,
        pos: new THREE.Vector3(Math.cos(a) * 0.9, 1.8 + rng() * 1.8, Math.sin(a) * 0.9),
        vel: new THREE.Vector3(Math.cos(a) * spd, 4.2 + rng() * 6.2, Math.sin(a) * spd),
        life: 1.2 + rng() * 0.95,
        startScale: 1.65,
        endScale: 3.6,
        maxOpacity: 0.96,
        billboard: true,
      });
    }
    for (let i = 0; i < 18; i++) {
      const a = rng() * Math.PI * 2;
      const spd = 1.6 + rng() * 3.8;
      addSprite({
        tex: `./assets/vfx/nexus/${side}_bokeh_4x4.png`,
        color: i % 2 === 0 ? primaryTint : coreTint,
        pos: new THREE.Vector3(Math.cos(a) * (1.4 + rng() * 2.2), 0.7 + rng() * 2.2, Math.sin(a) * (1.4 + rng() * 2.2)),
        vel: new THREE.Vector3(Math.cos(a) * spd, 1.5 + rng() * 2.6, Math.sin(a) * spd),
        life: 2.55 + rng() * 0.85,
        startScale: 0.65,
        endScale: 1.85,
        maxOpacity: 0.68,
        billboard: true,
        uvQuad: i % 4,
      });
    }

    this.callbacks?.onDetonate();
    this.callbacks?.onCameraShake(1.15, 0.88);
    this.callbacks?.onScreenFlash(this.team === 'blue' ? 'rgba(204, 244, 255, 0.88)' : 'rgba(255, 214, 222, 0.88)');
    this.callbacks?.onPlaySfx('eog_nexus_boom');
  }

  private updateCameraAndPostFX(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.projVec.set(this.origin.x, 2.75, this.origin.z).project(camera);
    const centerX = Math.max(0.1, Math.min(0.9, this.projVec.x * 0.5 + 0.5));
    const centerY = Math.max(0.1, Math.min(0.9, this.projVec.y * 0.5 + 0.5));

    const t = this.elapsed;
    let swirlPull = 0;
    let swirlTwist = 0;
    let dofBlur = 0;
    let shockRadius = 0;
    let shockAmp = 0;
    let shock2Radius = 0;
    let shock2Amp = 0;
    let chromatic = 0;
    let flash = 0;
    let vignette = 0;

    let zoom = 0.78;
    let fovOffset = 0;
    let orbitYaw = 0;

    if (t < DETONATE_TIME) {
      // Stage 0: Airflow convergence (0.00 -> 1.15s) + Blackhole singularity collapse (1.15 -> 1.55s)
      const p0 = smoothstep01(t / STAGE0_COLLAPSE_START);
      const pCol = smoothstep01((t - STAGE0_COLLAPSE_START) / (DETONATE_TIME - STAGE0_COLLAPSE_START));
      const pStage0 = smoothstep01(t / DETONATE_TIME);

      if (t <= STAGE0_COLLAPSE_START) {
        swirlPull = 0.55 * p0;
        swirlTwist = 0.95 * p0;
        dofBlur = 0.45 * p0;
        chromatic = 0.007 * p0;
        zoom = 0.78 - 0.10 * p0;
      } else {
        swirlPull = 0.55 + 0.45 * pCol;
        swirlTwist = 0.95 + 0.90 * pCol;
        dofBlur = 0.45 + 0.43 * pCol;
        chromatic = 0.007 + 0.013 * pCol;
        zoom = 0.68 - 0.06 * pCol;
        if (pCol > 0.7) {
          flash = ((pCol - 0.7) / 0.3) * 0.30;
        }
      }
      vignette = 0.14 + 0.38 * pStage0;
      orbitYaw = 0.11 * pStage0;
      fovOffset = -2.0 * pStage0;
    } else if (t < CREST_REVEAL_TIME) {
      // Stage 1: 0.06s Hitstop (1.55 -> 1.61s) + Supernova Detonation & Dual Shockwaves (1.61 -> 2.65s)
      if (t < HITSTOP_END_TIME) {
        flash = 0.95;
        chromatic = 0.032;
        dofBlur = 0.22;
        vignette = 0.42;
        zoom = 0.62;
        fovOffset = 4.0;
        orbitYaw = 0.11;
      } else {
        const afterHit = t - HITSTOP_END_TIME;
        flash = 0.76 * Math.pow(1 - clamp01(afterHit / 0.21), 2.3);
        chromatic = 0.032 * Math.pow(1 - clamp01(afterHit / 0.85), 1.6) + 0.003;
        dofBlur = 0.22 + 0.12 * smoothstep01(afterHit / (CREST_REVEAL_TIME - HITSTOP_END_TIME));
        vignette = 0.42 - 0.06 * clamp01(afterHit / 1.0);

        // FOV punch: +4° -> +9° (50° peak @ ~1.72-1.74s) -> settles to +1° (42°) by 2.35s
        if (t < 1.74) {
          const punchT = smoothstep01((t - HITSTOP_END_TIME) / (1.74 - HITSTOP_END_TIME));
          fovOffset = 4.0 + 5.0 * punchT;
          zoom = 0.62 + 0.05 * punchT;
        } else {
          const settleT = smoothstep01((t - 1.74) / (2.35 - 1.74));
          fovOffset = 9.0 - 8.0 * settleT;
          zoom = 0.67 + 0.11 * settleT;
        }
        orbitYaw = 0.11 - 0.06 * smoothstep01(afterHit / 0.9);
      }

      // Dual fullscreen refraction shockwaves (Wave 1 @ 1.58s, Wave 2 aftershock @ 1.80s)
      if (t >= WAVE1_START && t < WAVE1_START + WAVE1_DURATION) {
        const p1 = clamp01((t - WAVE1_START) / WAVE1_DURATION);
        shockRadius = 0.04 + 1.44 * (1 - Math.pow(1 - p1, 1.55));
        shockAmp = 0.088 * Math.pow(1 - p1, 1.3);
      }
      if (t >= WAVE2_START && t < WAVE2_START + WAVE2_DURATION) {
        const p2 = clamp01((t - WAVE2_START) / WAVE2_DURATION);
        shock2Radius = 0.04 + 1.34 * (1 - Math.pow(1 - p2, 1.45));
        shock2Amp = 0.055 * Math.pow(1 - p2, 1.4);
      }
    } else {
      // Stage 2-3 (2.65s -> 4.50s): Shallow-DoF smoking ruins & Victory/Defeat crest
      const pEnd = smoothstep01((t - CREST_REVEAL_TIME) / (DASHBOARD_TIME - CREST_REVEAL_TIME));
      dofBlur = 0.34 - 0.10 * pEnd;
      vignette = 0.36 - 0.08 * pEnd;
      chromatic = 0.003 * (1 - pEnd);
      zoom = 0.78 + 0.04 * pEnd;
      fovOffset = 1.0 * (1 - pEnd);
      orbitYaw = 0.05 * (1 - pEnd);
    }

    this.emitCameraState(zoom, fovOffset, orbitYaw);
    this.emitPostFX({
      centerX,
      centerY,
      swirlPull,
      swirlTwist,
      dofBlur,
      shockRadius,
      shockAmp,
      shock2Radius,
      shock2Amp,
      chromatic,
      flash,
      vignette,
      teamColor: this.teamColorObj,
    });
  }

  public update(dt: number, camera: THREE.Camera): void {
    if (!this.active || !this.root) return;
    this.elapsed += dt;

    // Stage 0: Airflow Vortex Convergence & Blackhole Singularity Collapse (0.00s -> 1.55s)
    if (!this.detonated) {
      const stage0T = clamp01(this.elapsed / DETONATE_TIME);
      const collapseT = clamp01((this.elapsed - STAGE0_COLLAPSE_START) / (DETONATE_TIME - STAGE0_COLLAPSE_START));
      const collapseEase = collapseT * collapseT;

      // 18 Helical 3D Airflow Ribbons tightening & accelerating inward
      if (this.airflowGroup) {
        this.airflowGroup.rotation.y += dt * (1.45 + stage0T * 3.1 + collapseEase * 2.4);
        const radialScale = (1.16 - stage0T * 0.42) * (1.0 - collapseEase * 0.62);
        const yScale = 1.06 - collapseEase * 0.38;
        this.airflowGroup.scale.set(radialScale, yScale, radialScale);
        const ribbonOpacity = Math.min(0.56, this.elapsed * 1.45) * (1.0 - collapseEase * 0.18);
        for (let i = 0; i < this.airflowMaterials.length; i++) {
          const u = this.airflowMaterials[i].uniforms;
          u.uTime.value = this.elapsed;
          u.uProgress.value = stage0T;
          u.uOpacity.value = ribbonOpacity;
        }
      }

      // 48 Dual-Helix Vortex Dust Particles streaming into the Nexus core
      for (let i = 0; i < this.vortexDust.length; i++) {
        const p = this.vortexDust[i];
        let cycle = (p.phase + this.elapsed * p.speed) % 1.0;
        if (collapseT > 0) {
          // Pull every particle tightly into singularity during final 0.40s collapse
          cycle = Math.min(0.98, cycle + collapseEase * (1 - cycle) * 0.85);
        }
        const r = p.startRadius * Math.pow(1 - cycle, 1.28) + 0.35 * cycle;
        const armOffset = p.arm * Math.PI;
        const angle = armOffset + p.phase * Math.PI * 4 + cycle * Math.PI * 3.4 + this.elapsed * (1.6 + stage0T * 2.2);
        const y = p.startY * (1 - cycle) + 2.75 * cycle + Math.sin(cycle * Math.PI) * 0.55;
        p.mesh.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
        p.mesh.quaternion.copy(camera.quaternion);
        const sc = p.baseScale * (0.65 + (1 - cycle) * 0.65) * (1 + collapseEase * 0.35);
        p.mesh.scale.setScalar(sc);
        const fadeIn = Math.min(1, cycle * 5.0);
        const fadeCore = Math.min(1, (1 - cycle) * 4.5);
        p.mat.opacity = Math.min(0.95, this.elapsed * 2.5) * fadeIn * fadeCore * 0.88;
      }

      // Counter-rotating rune collar + ground ring
      if (this.runeCollar) {
        this.runeCollar.rotation.y += dt * (1.9 + stage0T * 5.6);
        const s = (0.85 + stage0T * 0.42) * (1 - collapseEase * 0.42);
        this.runeCollar.scale.set(s, 0.9 + stage0T * 0.38, s);
        (this.runeCollar.material as THREE.MeshBasicMaterial).opacity = Math.min(0.95, stage0T * 1.65);
      }
      if (this.runeRing2) {
        this.runeRing2.rotation.z -= dt * (1.6 + stage0T * 4.4);
        const s2 = 1.15 - stage0T * 0.35 - collapseEase * 0.45;
        this.runeRing2.scale.setScalar(Math.max(0.25, s2));
        (this.runeRing2.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, stage0T * 1.45);
      }
      if (this.crackPillar) {
        this.crackPillar.rotation.y -= dt * (2.6 + stage0T * 6.4);
        const pulse = 0.82 + Math.sin(this.elapsed * 32) * 0.18;
        const rad = (0.85 + stage0T * 0.48) * (1 - collapseEase * 0.55);
        this.crackPillar.scale.set(rad, 0.78 + stage0T * 0.68, rad);
        (this.crackPillar.material as THREE.MeshBasicMaterial).opacity = Math.min(0.98, stage0T * 1.4) * pulse;
      }
      if (this.blackhole) {
        this.blackhole.quaternion.copy(camera.quaternion);
        const s = 1.55 - stage0T * 0.75 - collapseEase * 0.58;
        this.blackhole.scale.setScalar(Math.max(0.2, s));
        (this.blackhole.material as THREE.MeshBasicMaterial).opacity = Math.min(0.92, stage0T * 1.55);
      }
      if (this.coreFlare) {
        this.coreFlare.quaternion.copy(camera.quaternion);
        const flareScale = 0.55 + stage0T * 1.35 + collapseEase * 0.95;
        this.coreFlare.scale.setScalar(flareScale);
        (this.coreFlare.material as THREE.MeshBasicMaterial).opacity = Math.min(1.0, stage0T * 1.35 + collapseEase * 0.4);
      }

      if (this.elapsed >= DETONATE_TIME) {
        this.detonated = true;
        this.spawnDetonationBurst();
      }
      this.updateCameraAndPostFX(camera);
      return;
    }

    // 0.06s Impact Hitstop (1.55s -> 1.61s): momentary frozen frame right on supernova burst
    const physDt = this.elapsed < HITSTOP_END_TIME ? 0 : dt;

    // Fade rune collar & rune ring smoothly after detonation
    if (this.runeCollar && physDt > 0) {
      this.runeCollar.rotation.y += physDt * 3.5;
      const m = this.runeCollar.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, m.opacity - physDt * 1.4);
    }
    if (this.runeRing2 && physDt > 0) {
      this.runeRing2.rotation.z -= physDt * 2.5;
      const m = this.runeRing2.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, m.opacity - physDt * 1.5);
    }

    // Step Supernova 3D Fireball Core
    if (this.fireballMesh && this.fireballMat && physDt > 0) {
      this.fireballAge += physDt;
      const life = 0.78;
      if (this.fireballAge >= life) {
        this.root.remove(this.fireballMesh);
        this.fireballMesh.geometry.dispose();
        this.fireballMat.dispose();
        this.fireballMesh = null;
        this.fireballMat = null;
      } else {
        const p = this.fireballAge / life;
        const ease = 1 - Math.pow(1 - p, 2.2);
        this.fireballMesh.scale.setScalar(0.85 + ease * 5.8);
        this.fireballMesh.rotation.y += physDt * 2.4;
        this.fireballMat.uniforms.uTime.value = this.elapsed;
        this.fireballMat.uniforms.uAgeFrac.value = p;
      }
    }

    // Physics step for 36 flying 3D official crystal shards
    if (physDt > 0) {
      for (let i = 0; i < this.shards.length; i++) {
        const s = this.shards[i];
        s.vel.y -= 18.2 * physDt;
        s.mesh.position.addScaledVector(s.vel, physDt);
        s.mesh.rotation.x += s.rotVel.x * physDt;
        s.mesh.rotation.y += s.rotVel.y * physDt;
        s.mesh.rotation.z += s.rotVel.z * physDt;
        if (s.mesh.position.y < 0.28) {
          s.mesh.position.y = 0.28;
          if (!s.bounced) {
            s.bounced = true;
            s.vel.y = Math.abs(s.vel.y) * 0.34;
            s.vel.x *= 0.54;
            s.vel.z *= 0.54;
            s.rotVel.multiplyScalar(0.5);
          } else {
            s.vel.multiplyScalar(0.82);
            s.rotVel.multiplyScalar(0.82);
          }
        }
      }
    }

    // Step expanding shockwaves, beam, smoke collars, sparks & bokeh embers
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const sp = this.sprites[i];
      sp.age += physDt;
      if (sp.age >= sp.life) {
        this.root.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mat.dispose();
        this.sprites.splice(i, 1);
        continue;
      }
      const p = sp.age / sp.life;
      const easeOut = 1 - (1 - p) * (1 - p);
      if (physDt > 0) {
        sp.mesh.position.addScaledVector(sp.vel, physDt * (1 - p * 0.5));
      }
      const sc = sp.startScale + (sp.endScale - sp.startScale) * easeOut;
      sp.mesh.scale.set(sc, sc * (sp.scaleYMult ?? 1), sc);
      if (sp.billboard) {
        sp.mesh.quaternion.copy(camera.quaternion);
      } else if (sp.spin !== 0) {
        sp.mesh.rotation.z += sp.spin * physDt;
      } else {
        sp.mesh.rotation.y += physDt * 1.1;
      }
      const fadeIn = Math.min(1, p * 6 + 0.15);
      const fadeOut = p > 0.3 ? Math.max(0, 1 - (p - 0.3) / 0.7) : 1;
      sp.mat.opacity = sp.maxOpacity * fadeIn * fadeOut;
    }

    // Enable post-detonation tap-to-skip at 1.65s
    if (!this.tapSkipNotified && this.elapsed >= TAP_SKIP_TIME) {
      this.tapSkipNotified = true;
      this.callbacks?.onTapSkipReady?.();
    }

    // Stage 2 (2.65s): Reveal animated official Victory / Defeat crest over shallow-DoF smoking ruins
    if (!this.crestShown && this.elapsed >= CREST_REVEAL_TIME) {
      this.crestShown = true;
      this.callbacks?.onPlaySfx('eog_victory_burst');
      this.callbacks?.onRevealCrest();
    }

    // Stage 3 (4.50s): Dispose post-FX RenderTarget immediately & auto-advance to EoG Dashboard
    if (!this.dashboardShown && this.elapsed >= DASHBOARD_TIME) {
      this.dashboardShown = true;
      this.active = false;
      this.clearPostFX();
      this.emitCameraState(0.82, 0, 0);
      if (!this.autoDashboardCancelled) {
        this.callbacks?.onShowDashboard();
      }
      return;
    }

    this.updateCameraAndPostFX(camera);
  }

  /**
   * Deterministically advances the cinematic to `targetSec` in fixed 0.02s increments
   * for reproducible keyframe inspection and automated CDP testing.
   */
  public seekTo(targetSec: number, camera: THREE.Camera, stepCore?: (dt: number) => void): void {
    if (!this.active) return;
    if (targetSec <= this.elapsed) {
      this.updateCameraAndPostFX(camera);
      return;
    }
    const fixedStep = 0.02;
    let guard = 0;
    while (this.active && this.elapsed < targetSec - 1e-4 && guard < 1000) {
      const dt = Math.min(fixedStep, targetSec - this.elapsed);
      stepCore?.(dt);
      this.update(dt, camera);
      guard++;
    }
  }

  public dispose(): void {
    this.clearPostFX();
    this.active = false;
    this.airflowRibbons = [];
    this.airflowMaterials = [];
    this.airflowGroup = null;
    this.vortexDust = [];
    this.vortexDustGroup = null;
    this.shards = [];
    this.sprites = [];
    this.runeCollar = null;
    this.runeRing2 = null;
    this.crackPillar = null;
    this.blackhole = null;
    this.coreFlare = null;
    this.scorchDecal = null;
    this.fireballMesh = null;
    this.fireballMat = null;
    this.callbacks = null;
    if (this.root) {
      this.scene.remove(this.root);
      disposeObject3D(this.root);
      this.root = null;
    }
  }
}

