import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CombatUnit, Team } from '../types/combat';
import type { MapTheme } from '../types/game';
import {
  createMinionModel,
  createTibbersModel,
  createTurretModel,
  createZedShadowModel,
} from './ProceduralModels';
import { vfxTextureBank } from './VfxTextureBank';

export interface MinionVisualHandle {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  isOfficial: boolean;
  setHitFlash: (amount: number) => void;
}

export interface TurretVisualHandle {
  root: THREE.Group;
  crystal: THREE.Mesh;
  isOfficial: boolean;
  /** 0 = intact (Base), 1 = cracked (Stage1), 2 = heavy damage (Stage2), 3 = destroyed (Rubble) */
  setDamageStage: (stage: 0 | 1 | 2 | 3) => void;
}

export interface TibbersVisualHandle {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  isOfficial: boolean;
}

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

const glbTemplateCache = new Map<string, THREE.Group | null>();
const textureCache = new Map<string, THREE.Texture | null>();
let preloadedTheme: MapTheme | null = null;

function markShared(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.geometry) {
        mesh.geometry.userData = { ...(mesh.geometry.userData ?? {}), shared: true };
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        m.userData = { ...(m.userData ?? {}), shared: true };
        const rec = m as unknown as Record<string, unknown>;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
          const t = rec[k] as THREE.Texture | undefined;
          if (t && typeof t.dispose === 'function') {
            t.userData = { ...(t.userData ?? {}), shared: true };
          }
        }
      }
    }
  });
}

async function loadWorldGlb(relPath: string): Promise<THREE.Group | null> {
  if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) return null;
  if (glbTemplateCache.has(relPath)) return glbTemplateCache.get(relPath) ?? null;

  try {
    const res = await fetch(relPath);
    if (!res.ok) {
      glbTemplateCache.set(relPath, null);
      return null;
    }
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) {
      glbTemplateCache.set(relPath, null);
      return null;
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 12 || new DataView(buf).getUint32(0, true) !== 0x46546c67) {
      glbTemplateCache.set(relPath, null);
      return null;
    }

    const scene = await new Promise<THREE.Group | null>((resolve) => {
      gltfLoader.parse(
        buf,
        '',
        (gltf) => resolve(gltf.scene),
        () => resolve(null),
      );
    });
    if (scene) {
      markShared(scene);
    }
    glbTemplateCache.set(relPath, scene);
    return scene;
  } catch {
    glbTemplateCache.set(relPath, null);
    return null;
  }
}

async function loadSharedTexture(relPath: string): Promise<THREE.Texture | null> {
  if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) return null;
  if (textureCache.has(relPath)) return textureCache.get(relPath) ?? null;
  try {
    const tex = await new Promise<THREE.Texture | null>((resolve) => {
      texLoader.load(
        relPath,
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.flipY = false;
          t.userData = { ...(t.userData ?? {}), shared: true };
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
    textureCache.set(relPath, tex);
    return tex;
  } catch {
    textureCache.set(relPath, null);
    return null;
  }
}

/**
 * Clones a cached template while sharing its GPU BufferGeometry and Textures.
 * Optionally clones only the lightweight MeshStandardMaterial shell so per-unit hit flash
 * works independently without duplicating textures or leaking VRAM.
 */
function instantiateTemplate(
  template: THREE.Group,
  opts?: { cloneMaterial?: boolean; overrideMap?: THREE.Texture | null },
): { group: THREE.Group; clonedMaterials: THREE.MeshStandardMaterial[] } {
  const clone = template.clone(true);
  const clonedMaterials: THREE.MeshStandardMaterial[] = [];

  clone.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (opts?.cloneMaterial || opts?.overrideMap) {
      const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (srcMat && (srcMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const mat = (srcMat as THREE.MeshStandardMaterial).clone();
        mat.userData = { shared: false };
        if (opts.overrideMap) {
          mat.map = opts.overrideMap;
          mat.needsUpdate = true;
        }
        mesh.material = mat;
        clonedMaterials.push(mat);
      }
    }
  });

  return { group: clone, clonedMaterials };
}

class WorldModelBankImpl {
  public async preload(theme: MapTheme, onProgress?: (label: string) => void): Promise<void> {
    if (preloadedTheme === theme && glbTemplateCache.size > 0) return;

    onProgress?.('加载官方小兵、多阶段防御塔与提伯斯 3D 模型...');
    const jobs: Promise<unknown>[] = [
      loadWorldGlb('./assets/world/minion_blue_melee.glb'),
      loadWorldGlb('./assets/world/minion_blue_caster.glb'),
      loadWorldGlb('./assets/world/minion_red_melee.glb'),
      loadWorldGlb('./assets/world/minion_red_caster.glb'),
      loadWorldGlb('./assets/world/tibbers.glb'),
      loadWorldGlb('./assets/world/turret_blue_base.glb'),
      loadWorldGlb('./assets/world/turret_blue_stage1.glb'),
      loadWorldGlb('./assets/world/turret_blue_stage2.glb'),
      loadWorldGlb('./assets/world/turret_blue_rubble.glb'),
      loadWorldGlb('./assets/world/turret_red_base.glb'),
      loadWorldGlb('./assets/world/turret_red_stage1.glb'),
      loadWorldGlb('./assets/world/turret_red_stage2.glb'),
      loadWorldGlb('./assets/world/turret_red_rubble.glb'),
    ];

    if (theme === 'aram') {
      jobs.push(
        loadSharedTexture('./assets/world/map/turret_aram_blue.webp'),
        loadSharedTexture('./assets/world/map/turret_aram_red.webp'),
      );
    }

    await Promise.all(jobs);
    preloadedTheme = theme;
  }

  public createMinionVisual(team: Team, isCaster: boolean): MinionVisualHandle {
    const key = `./assets/world/minion_${team}_${isCaster ? 'caster' : 'melee'}.glb`;
    const tpl = glbTemplateCache.get(key);
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    if (tpl) {
      const { group, clonedMaterials } = instantiateTemplate(tpl, { cloneMaterial: true });
      bodyPivot.add(group);

      // Subtle team readability ring under feet so blue vs red minions pop cleanly on mobile
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.38, 0.48, 18),
        new THREE.MeshBasicMaterial({
          color: team === 'blue' ? 0x38bdf8 : 0xef4444,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      root.add(ring);

      const hitColor = new THREE.Color(0xffffff);
      const zeroColor = new THREE.Color(0x000000);
      return {
        root,
        bodyPivot,
        isOfficial: true,
        setHitFlash: (amount: number) => {
          for (const mat of clonedMaterials) {
            mat.emissive.copy(amount > 0.01 ? hitColor : zeroColor);
            mat.emissiveIntensity = amount * 0.85;
          }
        },
      };
    }

    // Zero-error fallback
    const fallback = createMinionModel(team, isCaster);
    bodyPivot.add(fallback);
    return {
      root,
      bodyPivot,
      isOfficial: false,
      setHitFlash: () => {},
    };
  }

  public createTurretVisual(team: Team, theme: MapTheme): TurretVisualHandle {
    // On Howling Abyss (ARAM), both blue and red snow textures share the Order guardian statue UV layout
    const meshTeam: Team = theme === 'aram' ? 'blue' : team;
    const baseTpl = glbTemplateCache.get(`./assets/world/turret_${meshTeam}_base.glb`);
    const s1Tpl = glbTemplateCache.get(`./assets/world/turret_${meshTeam}_stage1.glb`);
    const s2Tpl = glbTemplateCache.get(`./assets/world/turret_${meshTeam}_stage2.glb`);
    const rubbleTpl = glbTemplateCache.get(`./assets/world/turret_${meshTeam}_rubble.glb`);

    if (baseTpl) {
      const root = new THREE.Group();
      const aramMap =
        theme === 'aram'
          ? textureCache.get(`./assets/world/map/turret_aram_${team}.webp`) ?? null
          : null;

      // Orient turret so statue faces down the mid lane toward enemy side
      const modelGroup = new THREE.Group();
      modelGroup.rotation.y = team === 'blue' ? Math.PI * 0.25 : -Math.PI * 0.75;
      root.add(modelGroup);

      const stageNodes: THREE.Group[] = [];
      const templates = [baseTpl, s1Tpl ?? baseTpl, s2Tpl ?? s1Tpl ?? baseTpl, rubbleTpl ?? baseTpl];
      for (let i = 0; i < templates.length; i++) {
        const useAramOverride = aramMap && i < 3 ? aramMap : null;
        const { group } = instantiateTemplate(templates[i], { overrideMap: useAramOverride });
        group.visible = i === 0;
        modelGroup.add(group);
        stageNodes.push(group);
      }

      // Floating glowing Hextech/Chaos crystal crown at turret muzzle (height ~5.45)
      const accent = team === 'blue' ? 0x38bdf8 : 0xef4444;
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.54, 0),
        new THREE.MeshStandardMaterial({
          color: accent,
          emissive: accent,
          emissiveIntensity: 1.85,
          roughness: 0.14,
          metalness: 0.22,
        }),
      );
      crystal.position.y = 5.45;
      root.add(crystal);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.76, 0.055, 8, 24),
        new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.78,
        }),
      );
      halo.rotation.x = Math.PI * 0.42;
      halo.position.y = 5.42;
      root.add(halo);

      let currentStage = 0;
      return {
        root,
        crystal,
        isOfficial: true,
        setDamageStage: (stage: 0 | 1 | 2 | 3) => {
          if (stage === currentStage) return;
          currentStage = stage;
          for (let i = 0; i < stageNodes.length; i++) {
            stageNodes[i].visible = i === stage;
          }
          const alive = stage < 3;
          crystal.visible = alive;
          halo.visible = alive;
        },
      };
    }

    // Zero-error procedural fallback
    const proc = createTurretModel(team);
    return {
      root: proc.root,
      crystal: proc.crystal,
      isOfficial: false,
      setDamageStage: (stage) => {
        if (stage === 3) proc.root.visible = false;
      },
    };
  }

  public createTibbersVisual(): TibbersVisualHandle {
    const tpl = glbTemplateCache.get('./assets/world/tibbers.glb');
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    if (tpl) {
      const { group } = instantiateTemplate(tpl);
      bodyPivot.add(group);

      // Fiery official ground aura beneath Tibbers
      const auraTex = vfxTextureBank.get('./assets/vfx/annie/e_circle.webp');
      const aura = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 3.2),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          map: auraTex ?? undefined,
          alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
          transparent: true,
          opacity: auraTex ? 0.85 : 0.48,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.06;
      root.add(aura);

      return { root, bodyPivot, isOfficial: true };
    }

    const fallback = createTibbersModel();
    bodyPivot.add(fallback);
    return { root, bodyPivot, isOfficial: false };
  }

  /**
   * Builds Zed's Living Shadow (W / R) directly from Zed's real 3D mesh silhouette
   * with a custom dark-obsidian + crimson Fresnel rim shader + official ground shadow decal!
   */
  public createZedShadowVisual(owner: CombatUnit): THREE.Group {
    const ownerRoot = owner.getRootObject();
    let sourceMesh: THREE.Mesh | null = null;
    let bestCount = 300;
    ownerRoot.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || !m.visible || !m.geometry?.attributes?.position) return;
      const count = m.geometry.attributes.position.count;
      if (count > bestCount) {
        bestCount = count;
        sourceMesh = m;
      }
    });

    if (!sourceMesh) {
      return createZedShadowModel();
    }

    const mesh = sourceMesh as THREE.Mesh;
    const root = new THREE.Group();
    const clonedGeo = mesh.geometry.clone();
    clonedGeo.userData = { shared: false };

    const shadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      uniforms: {
        uCoreColor: { value: new THREE.Color(0x0b0d17) },
        uRimColor: { value: new THREE.Color(0xef4444) },
        uOpacity: { value: 0.84 },
      },
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uCoreColor;
        uniform vec3 uRimColor;
        uniform float uOpacity;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 2.1);
          vec3 col = mix(uCoreColor, uRimColor, rim * 1.15);
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
    });

    const shadowMesh = new THREE.Mesh(clonedGeo, shadowMat);
    // Preserve Zed's exact normalization scale/position relative to hero root
    ownerRoot.updateMatrixWorld(true);
    const ownerInv = new THREE.Matrix4().copy(ownerRoot.matrixWorld).invert();
    const localMat = new THREE.Matrix4().multiplyMatrices(ownerInv, mesh.matrixWorld);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    localMat.decompose(p, q, s);
    shadowMesh.position.copy(p);
    shadowMesh.quaternion.copy(q);
    shadowMesh.scale.copy(s);
    shadowMesh.frustumCulled = false;
    root.add(shadowMesh);

    // Official Zed W ground shadow aura decal
    const groundTex = vfxTextureBank.get('./assets/vfx/zed/w_shadow.webp');
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshBasicMaterial({
        color: 0xdc2626,
        map: groundTex ?? undefined,
        alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
        transparent: true,
        opacity: groundTex ? 0.88 : 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.y = 0.06;
    root.add(decal);

    return root;
  }
}

export const worldModelBank = new WorldModelBankImpl();
