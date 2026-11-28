import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CombatUnit, Team } from '../types/combat';
import type { JungleCampKind, MapTheme } from '../types/game';
import {
  instantiateLolSkinnedTemplate,
  preloadLolSkinnedTemplate,
  type LolSkeletalDriver,
  type LolSkinnedTemplate,
} from './LolModelLoader';
import {
  createMinionModel,
  createTibbersModel,
  createTurretModel,
  createZedShadowModel,
} from './ProceduralModels';
import { vfxTextureBank } from './VfxTextureBank';

export type MinionKind = 'melee' | 'caster' | 'siege' | 'super';

export interface MinionVisualHandle {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  isOfficial: boolean;
  setHitFlash: (amount: number) => void;
}

export interface TurretVisualHandle {
  root: THREE.Group;
  crystal: THREE.Object3D;
  isOfficial: boolean;
  /** 0 = intact (Base), 1 = cracked (Stage1), 2 = heavy damage (Stage2), 3 = destroyed (Rubble) */
  setDamageStage: (stage: 0 | 1 | 2 | 3) => void;
  setHitFlash: (amount: number) => void;
}

export interface TibbersVisualHandle {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  isOfficial: boolean;
}

export interface JungleMonsterVisualHandle {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  driver: LolSkeletalDriver | null;
  setHitFlash: (amount: number) => void;
}

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

const glbTemplateCache = new Map<string, THREE.Group | null>();
const textureCache = new Map<string, THREE.Texture | null>();
const monsterSkinnedCache = new Map<JungleCampKind, LolSkinnedTemplate | null>();
const loadedThemes = new Set<MapTheme>();

const ALL_MONSTER_KINDS: JungleCampKind[] = [
  'blue',
  'red',
  'gromp',
  'wolf',
  'raptor',
  'krug',
  'crab',
  'dragon',
  'herald',
  'baron',
];

const MONSTER_TARGET_HEIGHT: Record<JungleCampKind, number> = {
  blue: 2.35,
  red: 2.42,
  gromp: 1.55,
  wolf: 1.42,
  raptor: 1.48,
  krug: 1.48,
  crab: 1.05,
  dragon: 3.35,
  herald: 2.85,
  baron: 4.35,
};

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
        for (const k of ['map', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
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
 * Optionally clones only the lightweight MeshStandardMaterial shell for per-unit hit flash
 * or ARAM snow texture override.
 */
function instantiateTemplate(
  template: THREE.Group,
  opts?: {
    cloneMaterial?: boolean;
    overrideMap?: THREE.Texture | null;
    castShadow?: boolean;
    receiveShadow?: boolean;
    emissiveHex?: number;
    emissiveIntensity?: number;
  },
): { group: THREE.Group; clonedMaterials: THREE.MeshStandardMaterial[] } {
  const clone = template.clone(true);
  const clonedMaterials: THREE.MeshStandardMaterial[] = [];
  const castShadow = opts?.castShadow ?? true;
  const receiveShadow = opts?.receiveShadow ?? true;

  clone.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if (opts?.cloneMaterial || opts?.overrideMap || opts?.emissiveHex !== undefined) {
      const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (srcMat && (srcMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const mat = (srcMat as THREE.MeshStandardMaterial).clone();
        mat.userData = { shared: false };
        if (opts.overrideMap) {
          mat.map = opts.overrideMap;
          mat.needsUpdate = true;
        }
        if (opts.emissiveHex !== undefined) {
          mat.emissive.setHex(opts.emissiveHex);
          mat.emissiveIntensity = opts.emissiveIntensity ?? 0.55;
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
    if (loadedThemes.has(theme)) return;

    onProgress?.('加载官方小兵（含炮车/超级兵）、三路防御塔、水晶与主枢纽模型...');
    const jobs: Promise<unknown>[] = [
      loadWorldGlb('./assets/world/minion_blue_melee.glb'),
      loadWorldGlb('./assets/world/minion_blue_caster.glb'),
      loadWorldGlb('./assets/world/minion_blue_siege.glb'),
      loadWorldGlb('./assets/world/minion_blue_super.glb'),
      loadWorldGlb('./assets/world/minion_red_melee.glb'),
      loadWorldGlb('./assets/world/minion_red_caster.glb'),
      loadWorldGlb('./assets/world/minion_red_siege.glb'),
      loadWorldGlb('./assets/world/minion_red_super.glb'),
      loadWorldGlb('./assets/world/tibbers.glb'),
      loadWorldGlb('./assets/world/turret_crystal_blue.glb'),
      loadWorldGlb('./assets/world/turret_crystal_red.glb'),
      loadWorldGlb('./assets/world/fountain_blue.glb'),
      loadWorldGlb('./assets/world/fountain_red.glb'),
      loadWorldGlb('./assets/world/nexus_blue.glb'),
      loadWorldGlb('./assets/world/nexus_red.glb'),
      loadWorldGlb('./assets/world/nexus_blue_destroyed.glb'),
      loadWorldGlb('./assets/world/nexus_red_destroyed.glb'),
      loadWorldGlb('./assets/world/nexus_crystal_shards.glb'),
    ];

    if (theme === 'aram') {
      jobs.push(
        loadWorldGlb('./assets/world/turret_aram_base.glb'),
        loadWorldGlb('./assets/world/turret_aram_stage1.glb'),
        loadWorldGlb('./assets/world/turret_aram_stage2.glb'),
        loadWorldGlb('./assets/world/turret_aram_rubble.glb'),
        loadWorldGlb('./assets/world/poro.glb'),
        loadWorldGlb('./assets/world/aram_statue.glb'),
        loadWorldGlb('./assets/world/ha_chains.glb'),
        loadWorldGlb('./assets/world/ha_cutaway.glb'),
        loadSharedTexture('./assets/world/map/turret_aram_blue.webp'),
        loadSharedTexture('./assets/world/map/turret_aram_red.webp'),
      );
    } else {
      jobs.push(
        loadWorldGlb('./assets/world/turret_blue_base.glb'),
        loadWorldGlb('./assets/world/turret_blue_stage1.glb'),
        loadWorldGlb('./assets/world/turret_blue_stage2.glb'),
        loadWorldGlb('./assets/world/turret_blue_rubble.glb'),
        loadWorldGlb('./assets/world/turret_red_base.glb'),
        loadWorldGlb('./assets/world/turret_red_stage1.glb'),
        loadWorldGlb('./assets/world/turret_red_stage2.glb'),
        loadWorldGlb('./assets/world/turret_red_rubble.glb'),
        loadWorldGlb('./assets/world/inhibitor_blue.glb'),
        loadWorldGlb('./assets/world/inhibitor_red.glb'),
        loadWorldGlb('./assets/world/inhibitor_blue_destroyed.glb'),
        loadWorldGlb('./assets/world/inhibitor_red_destroyed.glb'),
        loadWorldGlb('./assets/world/sru_red.glb'),
        loadWorldGlb('./assets/world/sru_blue.glb'),
        loadWorldGlb('./assets/world/sru_crab.glb'),
        loadWorldGlb('./assets/world/sru_dragon.glb'),
        loadWorldGlb('./assets/world/sru_baron.glb'),
        loadWorldGlb('./assets/world/sru_gromp.glb'),
        loadWorldGlb('./assets/world/sru_wolf.glb'),
        loadWorldGlb('./assets/world/sru_raptor.glb'),
        loadWorldGlb('./assets/world/sru_krug.glb'),
        loadWorldGlb('./assets/world/shopkeeper_blue.glb'),
        loadWorldGlb('./assets/world/shopkeeper_red.glb'),
        loadWorldGlb('./assets/world/plant_honeyfruit.glb'),
        loadWorldGlb('./assets/world/plant_blastcone.glb'),
        loadWorldGlb('./assets/world/plant_scryer.glb'),
        loadWorldGlb('./assets/world/banner_order.glb'),
        loadWorldGlb('./assets/world/banner_chaos.glb'),
        loadWorldGlb('./assets/world/basedoor_order.glb'),
        loadWorldGlb('./assets/world/basedoor_chaos.glb'),
        loadWorldGlb('./assets/world/sru_gromp_prop.glb'),
        loadWorldGlb('./assets/world/sru_herald.glb'),
        loadWorldGlb('./assets/world/sightward.glb'),
        loadWorldGlb('./assets/world/sr_official_mapgeo.glb'),
        ...ALL_MONSTER_KINDS.map(async (mk) => {
          if (monsterSkinnedCache.has(mk)) return;
          const tpl = await preloadLolSkinnedTemplate(
            `./assets/world/monsters/${mk}.lmesh`,
            `./assets/world/monsters/${mk}.lanim`,
            `./assets/world/monsters/${mk}.png`,
          );
          monsterSkinnedCache.set(mk, tpl);
        }),
      );
    }

    await Promise.all(jobs);
    loadedThemes.add(theme);
  }

  public createMinionVisual(team: Team, minionKind: MinionKind): MinionVisualHandle {
    const key = `./assets/world/minion_${team}_${minionKind}.glb`;
    const tpl = glbTemplateCache.get(key) ?? glbTemplateCache.get(`./assets/world/minion_${team}_melee.glb`);
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    if (tpl) {
      const { group, clonedMaterials } = instantiateTemplate(tpl, {
        cloneMaterial: true,
        castShadow: false,
        receiveShadow: true,
      });
      bodyPivot.add(group);

      const hitColor = new THREE.Color(0xfff0cc);
      const zeroColor = new THREE.Color(0x000000);
      for (const mat of clonedMaterials) {
        mat.emissive.copy(zeroColor);
        mat.emissiveIntensity = 0;
      }
      return {
        root,
        bodyPivot,
        isOfficial: true,
        setHitFlash: (amount: number) => {
          for (const mat of clonedMaterials) {
            mat.emissive.copy(amount > 0.01 ? hitColor : zeroColor);
            mat.emissiveIntensity = amount * 0.48;
          }
        },
      };
    }

    const fallback = createMinionModel(team, minionKind === 'caster');
    if (minionKind === 'siege') fallback.scale.setScalar(1.35);
    else if (minionKind === 'super') fallback.scale.setScalar(1.65);
    bodyPivot.add(fallback);
    return {
      root,
      bodyPivot,
      isOfficial: false,
      setHitFlash: () => {},
    };
  }

  public createTurretVisual(team: Team, theme: MapTheme, customYaw?: number): TurretVisualHandle {
    const prefix = theme === 'aram' ? 'aram' : team;
    const baseTpl = glbTemplateCache.get(`./assets/world/turret_${prefix}_base.glb`);
    const s1Tpl = glbTemplateCache.get(`./assets/world/turret_${prefix}_stage1.glb`);
    const s2Tpl = glbTemplateCache.get(`./assets/world/turret_${prefix}_stage2.glb`);
    const rubbleTpl = glbTemplateCache.get(`./assets/world/turret_${prefix}_rubble.glb`);
    const crystalTpl = glbTemplateCache.get(`./assets/world/turret_crystal_${team}.glb`);

    if (baseTpl) {
      const root = new THREE.Group();
      const aramMap =
        theme === 'aram'
          ? textureCache.get(`./assets/world/map/turret_aram_${team}.webp`) ?? null
          : null;

      // Orient turret statue straight down its assigned lane toward approaching enemies!
      const modelGroup = new THREE.Group();
      modelGroup.rotation.y = customYaw ?? (team === 'blue' ? Math.PI * 0.75 : -Math.PI * 0.25);
      root.add(modelGroup);

      const stageNodes: THREE.Group[] = [];
      const hitMaterials: THREE.MeshStandardMaterial[] = [];
      const templates = [baseTpl, s1Tpl ?? baseTpl, s2Tpl ?? s1Tpl ?? baseTpl, rubbleTpl ?? baseTpl];
      for (let i = 0; i < templates.length; i++) {
        const useAramOverride = aramMap && i < 3 ? aramMap : null;
        const { group, clonedMaterials } = instantiateTemplate(templates[i], {
          cloneMaterial: i < 3,
          overrideMap: useAramOverride,
        });
        if (i < 3) hitMaterials.push(...clonedMaterials);
        group.visible = i === 0;
        modelGroup.add(group);
        stageNodes.push(group);
      }

      const accent = team === 'blue' ? 0x38bdf8 : 0xef4444;
      let crystal: THREE.Object3D;
      if (crystalTpl) {
        const { group: cGroup } = instantiateTemplate(crystalTpl, {
          castShadow: false,
          receiveShadow: false,
          emissiveHex: accent,
          emissiveIntensity: 0.75,
        });
        cGroup.position.y = theme === 'aram' ? 5.25 : 4.95;
        cGroup.scale.set(1.18, 0.92, 1.18);
        crystal = cGroup;
      } else {
        const fallbackCrystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.54, 0),
          new THREE.MeshStandardMaterial({
            color: accent,
            emissive: accent,
            emissiveIntensity: 1.6,
            roughness: 0.14,
          }),
        );
        fallbackCrystal.position.y = 5.45;
        crystal = fallbackCrystal;
      }
      root.add(crystal);

      const hitColor = new THREE.Color(0xfff2cc);
      const zeroColor = new THREE.Color(0x000000);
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
          crystal.visible = stage < 3;
        },
        setHitFlash: (amount: number) => {
          const active = amount > 0.01;
          for (const mat of hitMaterials) {
            mat.emissive.copy(active ? hitColor : zeroColor);
            mat.emissiveIntensity = amount * 0.72;
          }
        },
      };
    }

    const proc = createTurretModel(team);
    return {
      root: proc.root,
      crystal: proc.crystal,
      isOfficial: false,
      setDamageStage: (stage) => {
        if (stage === 3) proc.root.visible = false;
      },
      setHitFlash: () => {},
    };
  }

  /** Official Riot Nexus/Fountain Obelisk Tower (sruap_turret_order5 blue/red) */
  public createFountainObeliskVisual(team: Team): THREE.Group | null {
    const tpl = glbTemplateCache.get(`./assets/world/fountain_${team}.glb`);
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, { castShadow: false, receiveShadow: true });
    return group;
  }

  /** Official Howling Abyss Poro 3D easter egg */
  public createPoroVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/poro.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, { castShadow: false, receiveShadow: true });
    return group;
  }

  /** Official Riot 3D Blue/Red Inhibitor structure with intact mesh, glowing crystal, and official destroyed crater ruins */
  public createInhibitorVisual(team: Team): {
    root: THREE.Group;
    intactGroup: THREE.Group;
    destroyedGroup: THREE.Group;
    crystal: THREE.Object3D;
    setHitFlash: (amount: number) => void;
  } {
    const root = new THREE.Group();
    const intactGroup = new THREE.Group();
    const destroyedGroup = new THREE.Group();
    destroyedGroup.visible = false;
    root.add(intactGroup, destroyedGroup);

    const accent = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const hitMaterials: THREE.MeshStandardMaterial[] = [];
    const tpl = glbTemplateCache.get(`./assets/world/inhibitor_${team}.glb`);
    if (tpl) {
      const { group, clonedMaterials } = instantiateTemplate(tpl, {
        cloneMaterial: true,
        castShadow: false,
        receiveShadow: true,
      });
      hitMaterials.push(...clonedMaterials);
      // Official Riot Inhibitor OBJ includes a ~2.0u underground pit shaft; sink shaft cleanly beneath Rift floor
      group.scale.setScalar(1.65);
      group.position.y = -3.16;
      intactGroup.add(group);
    } else {
      const mat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
      hitMaterials.push(mat);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.7, 2.0, 1.1, 8),
        mat,
      );
      base.position.y = 0.55;
      intactGroup.add(base);
    }

    const ruinedTpl = glbTemplateCache.get(`./assets/world/inhibitor_${team}_destroyed.glb`);
    if (ruinedTpl) {
      const { group } = instantiateTemplate(ruinedTpl, { castShadow: false, receiveShadow: true });
      // Official Destroyed.obj crater rim sits at y=4.0u in model space; scale 0.86 matches intact footprint flush on y=0
      group.scale.setScalar(0.86);
      group.position.y = -3.38;
      destroyedGroup.add(group);
    }

    const crystalTpl = glbTemplateCache.get(`./assets/world/turret_crystal_${team}.glb`);
    let crystal: THREE.Object3D;
    if (crystalTpl) {
      const { group: cGroup } = instantiateTemplate(crystalTpl, {
        castShadow: false,
        receiveShadow: false,
        emissiveHex: accent,
        emissiveIntensity: 0.95,
      });
      cGroup.position.y = 1.72;
      cGroup.scale.set(0.92, 0.85, 0.92);
      crystal = cGroup;
    } else {
      const fallback = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.68, 0),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.35, roughness: 0.16 }),
      );
      fallback.position.y = 1.72;
      crystal = fallback;
    }
    intactGroup.add(crystal);
    const hitColor = new THREE.Color(0xfff6dd);
    const zeroColor = new THREE.Color(0x000000);
    return {
      root,
      intactGroup,
      destroyedGroup,
      crystal,
      setHitFlash: (amount: number) => {
        const active = amount > 0.01;
        for (const mat of hitMaterials) {
          mat.emissive.copy(active ? hitColor : zeroColor);
          mat.emissiveIntensity = amount * 0.78;
        }
      },
    };
  }

  /** Official Riot 3D Blue/Red Nexus Core with intact crystal crown and official destroyed crater ruins */
  public createNexusVisual(team: Team): {
    root: THREE.Group;
    intactGroup: THREE.Group;
    destroyedGroup: THREE.Group;
    crystal: THREE.Object3D;
    setHitFlash: (amount: number) => void;
  } {
    const root = new THREE.Group();
    const intactGroup = new THREE.Group();
    const destroyedGroup = new THREE.Group();
    destroyedGroup.visible = false;
    root.add(intactGroup, destroyedGroup);

    const accent = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const hitMaterials: THREE.MeshStandardMaterial[] = [];
    const tpl = glbTemplateCache.get(`./assets/world/nexus_${team}.glb`);
    if (tpl) {
      const { group, clonedMaterials } = instantiateTemplate(tpl, {
        cloneMaterial: true,
        castShadow: false,
        receiveShadow: true,
      });
      hitMaterials.push(...clonedMaterials);
      // Official Riot Nexus OBJ stone ring sits at y=3.5u above a deep underground shaft; seat crown flush on y=0
      group.scale.setScalar(1.65);
      group.position.y = -5.68;
      intactGroup.add(group);
    } else {
      const mat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 });
      hitMaterials.push(mat);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(2.4, 2.8, 1.5, 8),
        mat,
      );
      base.position.y = 0.75;
      intactGroup.add(base);
    }

    const ruinedTpl = glbTemplateCache.get(`./assets/world/nexus_${team}_destroyed.glb`);
    if (ruinedTpl) {
      const { group } = instantiateTemplate(ruinedTpl, { castShadow: false, receiveShadow: true });
      // Official Destroyed.obj crater rim sits at y=6.05u; scale 0.96 matches intact Nexus pad flush on y=0
      group.scale.setScalar(0.96);
      group.position.y = -5.74;
      destroyedGroup.add(group);
    }

    const crystalTpl = glbTemplateCache.get(`./assets/world/turret_crystal_${team}.glb`);
    let crystal: THREE.Object3D;
    if (crystalTpl) {
      const { group: cGroup } = instantiateTemplate(crystalTpl, {
        castShadow: false,
        receiveShadow: false,
        emissiveHex: accent,
        emissiveIntensity: 1.15,
      });
      cGroup.position.y = 2.65;
      cGroup.scale.set(0.76, 0.82, 0.76);
      crystal = cGroup;
    } else {
      const fallback = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.05, 0),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.55, roughness: 0.12 }),
      );
      fallback.position.y = 2.65;
      fallback.scale.set(0.85, 1.45, 0.85);
      crystal = fallback;
    }
    intactGroup.add(crystal);
    const hitColor = new THREE.Color(0xfff6dd);
    const zeroColor = new THREE.Color(0x000000);
    return {
      root,
      intactGroup,
      destroyedGroup,
      crystal,
      setHitFlash: (amount: number) => {
        const active = amount > 0.01;
        for (const mat of hitMaterials) {
          mat.emissive.copy(active ? hitColor : zeroColor);
          mat.emissiveIntensity = amount * 0.78;
        }
      },
    };
  }

  /** Official Riot 3D shattering crystal chunk (sruap_ordernexus_crystalpieces) tinted by team */
  public createNexusCrystalShardMesh(team: Team): THREE.Object3D {
    const accent = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const tpl = glbTemplateCache.get('./assets/world/nexus_crystal_shards.glb');
    if (tpl) {
      const { group } = instantiateTemplate(tpl, {
        cloneMaterial: true,
        castShadow: false,
        receiveShadow: false,
        emissiveHex: accent,
        emissiveIntensity: 0.9,
      });
      return group;
    }
    return new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.2, roughness: 0.2 }),
    );
  }

  /** Official 3D Howling Abyss Bridge Lane Guardian Statue */
  public createAramStatueVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/aram_statue.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, { castShadow: false, receiveShadow: true });
    return group;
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
   * Builds Zed's Living Shadow (W / R) directly from Zed's live 3D ninja pose
   * (baking current GPU skeletal pose once via LolSkeletalDriver.bakeCurrentPoseGeometry)
   * with dark-obsidian + crimson Fresnel rim shader + official ground shadow decal!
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
    const lolDriver = mesh.userData?.lolDriver as LolSkeletalDriver | undefined;
    const clonedGeo = lolDriver ? lolDriver.bakeCurrentPoseGeometry() : mesh.geometry.clone();
    clonedGeo.userData = { shared: false };

    const shadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      uniforms: {
        uCoreColor: { value: new THREE.Color(0x0b0d17) },
        uRimColor: { value: new THREE.Color(0xef4444) },
        uOpacity: { value: 0.86 },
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
          float rim = pow(1.0 - ndv, 2.0);
          vec3 col = mix(uCoreColor, uRimColor, rim * 1.2);
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
    });

    const shadowMesh = new THREE.Mesh(clonedGeo, shadowMat);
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

  /** Official Riot 3D Fountain Shopkeeper NPC (shopkeeper_blue.glb / shopkeeper_red.glb) */
  public createShopkeeperVisual(team: Team): THREE.Group | null {
    const path = team === 'blue' ? './assets/world/shopkeeper_blue.glb' : './assets/world/shopkeeper_red.glb';
    const tpl = glbTemplateCache.get(path);
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, { castShadow: false, receiveShadow: true });
    return group;
  }

  /** Official Riot 3D River Honeyfruit Plant (plant_honeyfruit.glb) with subtle healing aura ring */
  public createHoneyfruitVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/plant_honeyfruit.glb');
    const root = new THREE.Group();
    if (tpl) {
      const { group } = instantiateTemplate(tpl, { castShadow: false, receiveShadow: true });
      root.add(group);
    } else {
      const pod = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.58, 0),
        new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x15803d, emissiveIntensity: 0.45 }),
      );
      pod.position.y = 0.65;
      root.add(pod);
    }
    const fruitTex = vfxTextureBank.get('./assets/vfx/indicators/scuttle_shrine_sigil.webp')
      ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.2),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        map: fruitTex ?? undefined,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    root.add(ring);
    return root;
  }

  /** Official Riot 3D Blast Cone Plant (plant_blastcone.glb) with official fiery blastcone_indicator.webp ring */
  public createBlastConeVisual(): THREE.Group {
    const tpl = glbTemplateCache.get('./assets/world/plant_blastcone.glb');
    const root = new THREE.Group();
    if (tpl) {
      const { group } = instantiateTemplate(tpl, {
        castShadow: false,
        receiveShadow: true,
        emissiveHex: 0xf97316,
        emissiveIntensity: 0.22,
      });
      root.add(group);
    } else {
      const cone = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.6 }),
      );
      cone.position.y = 0.68;
      root.add(cone);
    }
    const blastTex = vfxTextureBank.get('./assets/vfx/indicators/blastcone_indicator.webp')
      ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        map: blastTex ?? undefined,
        transparent: true,
        opacity: 0.66,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    root.add(ring);
    return root;
  }

  /** Official Riot 3D Scryer's Bloom Plant (plant_scryer.glb) with luminous cyan vision reveal ring */
  public createScryerBloomVisual(): THREE.Group {
    const tpl = glbTemplateCache.get('./assets/world/plant_scryer.glb');
    const root = new THREE.Group();
    if (tpl) {
      const { group } = instantiateTemplate(tpl, {
        castShadow: false,
        receiveShadow: true,
        emissiveHex: 0x38bdf8,
        emissiveIntensity: 0.28,
      });
      root.add(group);
    } else {
      const bloom = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.58, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.65 }),
      );
      bloom.position.y = 0.72;
      root.add(bloom);
    }
    const scryTex = vfxTextureBank.get('./assets/vfx/indicators/scuttle_shrine_sigil.webp')
      ?? vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 2.6),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: scryTex ?? undefined,
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    root.add(ring);
    return root;
  }

  public createJunglePlantVisual(kind: 'honeyfruit' | 'blastcone' | 'scryer'): THREE.Group {
    if (kind === 'blastcone') return this.createBlastConeVisual();
    if (kind === 'scryer') return this.createScryerBloomVisual();
    return this.createHoneyfruitVisual()!;
  }

  /** Official Riot 3D Summoner's Rift Base Order/Chaos Victory Banner (banner_order.glb / banner_chaos.glb) */
  public createBaseBannerVisual(team: Team): THREE.Group | null {
    const path = team === 'blue' ? './assets/world/banner_order.glb' : './assets/world/banner_chaos.glb';
    const tpl = glbTemplateCache.get(path);
    if (!tpl) return null;
    const { group, clonedMaterials } = instantiateTemplate(tpl, {
      cloneMaterial: true,
      castShadow: false,
      receiveShadow: true,
      emissiveHex: team === 'blue' ? 0x1e40af : 0x991b1b,
      emissiveIntensity: 0.28,
    });
    for (const mat of clonedMaterials) {
      mat.color.setHex(team === 'blue' ? 0x93c5fd : 0xf43f5e);
    }
    group.scale.setScalar(0.72);
    return group;
  }

  /** Official Riot 3D Summoner's Rift Base Energy Gate (SRUAP_Order_BaseDoor_RG / SRUAP_Chaos_BaseDoor_RG) */
  public createBaseDoorVisual(team: Team): THREE.Group | null {
    const key = team === 'blue' ? './assets/world/basedoor_order.glb' : './assets/world/basedoor_chaos.glb';
    const tpl = glbTemplateCache.get(key);
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, {
      castShadow: false,
      receiveShadow: true,
    });
    return group;
  }

  /** Official Riot 3D Gromp Jungle Cave Rock Alcove Prop (sru_gromp_prop.glb) */
  public createGrompPropVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/sru_gromp_prop.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, {
      castShadow: true,
      receiveShadow: true,
    });
    return group;
  }

  /** Official Riot 3D Howling Abyss Suspension Chains (ha_ap_chains) */
  public createAramChainsVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/ha_chains.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, {
      castShadow: false,
      receiveShadow: true,
    });
    return group;
  }

  /** Official Riot 3D Howling Abyss Bridge Chasm Cutaway Support (ha_ap_cutaway) */
  public createAramCutawayVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/ha_cutaway.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, {
      castShadow: false,
      receiveShadow: true,
    });
    return group;
  }

  /** Official Riot 3D Jungle Monster (v2.7.0 GPU Skeletal Animated .lmesh/.lanim with GLB fallback) */
  public createJungleMonsterVisual(kind: JungleCampKind): JungleMonsterVisualHandle {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const addHeraldAura = () => {
      if (kind !== 'herald') return;
      const ringTex = vfxTextureBank.get('./assets/vfx/indicators/baron_spawn_wave.webp');
      const aura = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 4.4),
        new THREE.MeshBasicMaterial({
          color: 0xc084fc,
          map: ringTex ?? undefined,
          transparent: true,
          opacity: 0.58,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.06;
      root.add(aura);
    };

    const skinnedTpl = monsterSkinnedCache.get(kind);
    if (skinnedTpl) {
      const inst = instantiateLolSkinnedTemplate(skinnedTpl, MONSTER_TARGET_HEIGHT[kind], 0);
      if (inst) {
        addHeraldAura();
        bodyPivot.add(inst.root);
        return {
          root,
          bodyPivot,
          driver: inst.driver,
          setHitFlash: inst.setHitFlash,
        };
      }
    }

    const pathByKind: Record<JungleCampKind, string> = {
      red: './assets/world/sru_red.glb',
      blue: './assets/world/sru_blue.glb',
      crab: './assets/world/sru_crab.glb',
      dragon: './assets/world/sru_dragon.glb',
      herald: './assets/world/sru_herald.glb',
      baron: './assets/world/sru_baron.glb',
      gromp: './assets/world/sru_gromp.glb',
      wolf: './assets/world/sru_wolf.glb',
      raptor: './assets/world/sru_raptor.glb',
      krug: './assets/world/sru_krug.glb',
    };
    const tpl = glbTemplateCache.get(pathByKind[kind]);
    if (tpl) {
      const { group, clonedMaterials } = instantiateTemplate(tpl, {
        cloneMaterial: true,
        castShadow: false,
        receiveShadow: true,
      });
      addHeraldAura();
      bodyPivot.add(group);
      const hitColor = new THREE.Color(0xfff0cc);
      const zeroColor = new THREE.Color(0x000000);
      return {
        root,
        bodyPivot,
        driver: null,
        setHitFlash: (amount: number) => {
          for (const mat of clonedMaterials) {
            mat.emissive.copy(amount > 0.01 ? hitColor : zeroColor);
            mat.emissiveIntensity = amount * 0.48;
          }
        },
      };
    }

    // Offline fallback body if both skinned & GLB missing
    const colorMap: Record<JungleCampKind, number> = {
      red: 0xef4444,
      blue: 0x38bdf8,
      crab: 0x4ade80,
      dragon: 0xf97316,
      herald: 0xc084fc,
      baron: 0xa855f7,
      gromp: 0x22c55e,
      wolf: 0x64748b,
      raptor: 0xf59e0b,
      krug: 0xa8a29e,
    };
    const fallback = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.9, kind === 'baron' ? 3.5 : kind === 'dragon' || kind === 'herald' ? 2.6 : 1.7, 8),
      new THREE.MeshStandardMaterial({ color: colorMap[kind], roughness: 0.7 }),
    );
    fallback.position.y = kind === 'baron' ? 1.75 : 1.0;
    bodyPivot.add(fallback);
    return { root, bodyPivot, driver: null, setHitFlash: () => {} };
  }

  /** Official Riot 3D Allied Rift Herald summoned via Eye of the Herald to siege enemy turrets */
  public createAlliedHeraldVisual(team: Team): JungleMonsterVisualHandle {
    const vis = this.createJungleMonsterVisual('herald');
    const accent = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const ringTex = vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const teamRing = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 4.8),
      new THREE.MeshBasicMaterial({
        color: accent,
        map: ringTex ?? undefined,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    teamRing.rotation.x = -Math.PI / 2;
    teamRing.position.y = 0.08;
    vis.root.add(teamRing);
    return vis;
  }

  /** Official Riot 3D Stealth Ward (sightward.glb) with official Riot indicator vision boundary ring */
  public createWardVisual(team: Team, visionRadius: number): THREE.Group {
    const root = new THREE.Group();
    const accent = team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    const tpl = glbTemplateCache.get('./assets/world/sightward.glb');
    if (tpl) {
      const { group } = instantiateTemplate(tpl, {
        castShadow: false,
        receiveShadow: false,
        emissiveHex: accent,
        emissiveIntensity: 0.35,
      });
      root.add(group);
    } else {
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.16, 1.1, 6),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.6 }),
      );
      stick.position.y = 0.55;
      root.add(stick);
    }

    // Official Riot textured ground beacon & subtle vision boundary ring
    const aoeTex = vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const innerRing = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({
        color: accent,
        map: aoeTex ?? undefined,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.05;
    root.add(innerRing);

    if (team === 'blue') {
      const outerRing = new THREE.Mesh(
        new THREE.PlaneGeometry(visionRadius * 2, visionRadius * 2),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          map: aoeTex ?? undefined,
          transparent: true,
          opacity: 0.24,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      outerRing.rotation.x = -Math.PI / 2;
      outerRing.position.y = 0.04;
      root.add(outerRing);
    }
    return root;
  }

  /**
   * Instantiates the genuine Riot Patch 16.23 official 3D Summoner's Rift `Map11 base.mapgeo`
   * (87 official hand-painted chunks packed into 6 RGBA WebP mega-atlases, 8 draw calls total):
   * all jungle rock walls, Dragon/Baron pit caves, Blue/Red base fortresses, outer cliff precipices,
   * waterfalls, pines, and distant canyon horizon.
   */
  public createOfficialMapgeoVisual(): THREE.Group | null {
    const tpl = glbTemplateCache.get('./assets/world/sr_official_mapgeo.glb');
    if (!tpl) return null;
    const { group } = instantiateTemplate(tpl, {
      castShadow: false,
      receiveShadow: true,
    });
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.frustumCulled = true;
      const isHorizon = mesh.name.includes('SR_Horizon') || Boolean(mesh.parent?.name.includes('SR_Horizon'));
      if (isHorizon) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = m as THREE.MeshStandardMaterial;
          sm.alphaTest = 0.44;
          sm.transparent = false;
          sm.side = THREE.DoubleSide;
          sm.roughness = 0.90;
          sm.metalness = 0.03;
          if (sm.map) {
            sm.map.anisotropy = 4;
          }
        }
      }
    });
    return group;
  }
}

export const worldModelBank = new WorldModelBankImpl();
