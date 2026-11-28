import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HeroConfig } from '../types/hero';
import type { MapTheme } from '../types/game';
import { loadLolModelFromSources, type LolSkeletalDriver } from './LolModelLoader';
import { createProceduralHeroRig, type ProceduralRigRefs } from './ProceduralModels';
import { buildOfficialBattlefieldMap, type BuiltBattlefieldMap } from './BattlefieldMapBuilder';
import { hasLocalAsset, isLocalManifestLoaded } from './AssetManager';

export type ModelBackendKind = 'glb' | 'lmesh' | 'procedural';

export interface LoadedHeroModel {
  kind: ModelBackendKind;
  root: THREE.Group;
  /** Present when kind === 'glb' */
  glbClips?: THREE.AnimationClip[];
  /** Present when kind === 'lmesh' */
  lolDriver?: LolSkeletalDriver;
  /** Present when kind === 'procedural' */
  proceduralRig?: ProceduralRigRefs;
  sourcePath: string;
}

export interface MapCalibration {
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  yawOffset?: number;
}

const gltfLoader = new GLTFLoader();

/**
 * Recursively frees every non-shared GPU BufferGeometry, Material, and Texture attached to an Object3D.
 * Respects `userData.shared === true` so cached minion/turret/VFX assets remain valid for other instances.
 */
export function disposeObject3D(obj: THREE.Object3D | null | undefined): void {
  if (!obj) return;
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) disposeMaterial(m);
    } else if (mat) {
      disposeMaterial(mat);
    }
  });
}

function disposeMaterial(mat: THREE.Material): void {
  if (mat.userData?.shared) return;
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
    const tex = rec[key] as THREE.Texture | undefined;
    if (tex && typeof tex.dispose === 'function' && !tex.userData?.shared) {
      tex.dispose();
    }
  }
  mat.dispose();
}

/**
 * Fetches a local .glb safely, checking magic bytes "glTF" (0x46546C67) before parsing.
 * Completely eliminates Vite SPA HTML fallback errors and uncaught 404 exceptions.
 */
async function tryLoadGlb(url: string, timeoutMs = 2200): Promise<{
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
} | null> {
  if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) {
    return null;
  }
  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (!isDev && isLocalManifestLoaded() && !hasLocalAsset(url)) {
    return null;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) return null;

    const buf = await res.arrayBuffer();
    if (buf.byteLength < 12) return null;

    // Verify binary glTF magic header "glTF"
    const magic = new DataView(buf).getUint32(0, true);
    if (magic !== 0x46546c67) return null;

    return await new Promise((resolve) => {
      gltfLoader.parse(
        buf,
        '',
        (gltf) => resolve({ scene: gltf.scene, animations: gltf.animations ?? [] }),
        () => resolve(null),
      );
    });
  } catch {
    return null;
  }
}

function normalizeAndWrap(
  scene: THREE.Object3D,
  targetHeight: number,
  yawOffset: number,
): THREE.Group {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = Number.isFinite(size.y) && size.y > 0.01 ? size.y : 1.8;
  const scale = targetHeight / height;

  const wrapper = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(scene);
  scene.position.set(-center.x, -box.min.y, -center.z);
  inner.scale.setScalar(scale);
  inner.rotation.y = yawOffset;
  wrapper.add(inner);

  wrapper.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return wrapper;
}

/**
 * 3-Tier On-Demand Hero 3D Model Loader:
 * 1) Local client-extracted .glb override (./assets/models/<id>.glb or skin glbPath)
 * 2) Native tengge1/lol-model-viewer .lmesh/.lanim/.png skeletal mesh (local ./assets/lol_models -> CDN)
 * 3) Zero-error articulated procedural 3D champion rig
 */
export async function loadHeroModelOnDemand(
  hero: HeroConfig,
  opts?: {
    skinId?: string;
    onProgress?: (label: string) => void;
  },
): Promise<LoadedHeroModel> {
  const skin = hero.skins?.find((s) => s.id === opts?.skinId);
  const glbPath = skin?.glbPath ?? hero.modelPath;

  // Tier 1: Local .glb (Obsidian / CDTB + lol2gltf drop-in)
  opts?.onProgress?.(`检查本地原版模型 ${glbPath}...`);
  const glb = await tryLoadGlb(glbPath);
  if (glb) {
    const root = normalizeAndWrap(glb.scene, hero.targetHeight, hero.modelYawOffset);
    console.groupCollapsed(
      `[ModelLoader] 已加载原版 .glb 模型: ${hero.name} (${glbPath}) | 动画轨道数: ${glb.animations.length}`,
    );
    console.table(
      glb.animations.map((clip, i) => ({
        index: i,
        name: clip.name,
        durationSec: Number(clip.duration.toFixed(2)),
      })),
    );
    console.groupEnd();

    return {
      kind: 'glb',
      root,
      glbClips: glb.animations,
      sourcePath: glbPath,
    };
  }

  // Tier 2: Native tengge1/lol-model-viewer (.lmesh + .lanim + .png, with optional official alternate skin texture!)
  const skinIdx = skin?.lolSkinIndex ?? 0;
  const lolResult = await loadLolModelFromSources(
    hero.championKey,
    skinIdx,
    hero.targetHeight,
    hero.modelYawOffset,
    opts?.onProgress,
    skin?.texturePath,
  );
  if (lolResult) {
    console.groupCollapsed(
      `[ModelLoader] 已加载真实 LoL 模型 (.lmesh/.lanim): ${hero.name} (ID ${hero.championKey}_${skinIdx}${skin?.id ? `/${skin.id}` : ''}) | 动画轨道数: ${lolResult.driver.clips.length}`,
    );
    console.info('模型来源:', lolResult.sourceBase);
    console.info('全部骨骼动画轨道:', lolResult.driver.clipNames.join(', '));
    console.info(`提示: 如需使用自定义/原计划皮肤 .glb，直接放入 public/assets/models/${hero.id}.glb 即可优先覆盖。`);
    console.groupEnd();

    return {
      kind: 'lmesh',
      root: lolResult.root,
      lolDriver: lolResult.driver,
      sourcePath: `${lolResult.sourceBase}models/${hero.championKey}_${skinIdx}.lmesh`,
    };
  }

  // Tier 3: Procedural 3D rig fallback
  console.info(
    `[ModelLoader] ${hero.name} 未检测到本地 ${glbPath} 且外链不可达，已启用零报错程序化 3D 模型兜底。`,
  );
  const rig = createProceduralHeroRig(hero);
  return {
    kind: 'procedural',
    root: rig.root,
    proceduralRig: rig,
    sourcePath: `procedural://${hero.id}`,
  };
}

/**
 * Loads ./assets/models/map_mid.glb (or map_aram.glb) with automatic scaling & optional calibration,
 * falling back seamlessly to our official-textured Summoner's Rift SRX / Howling Abyss ARAM arena.
 */
export async function loadBattlefieldMap(
  theme: MapTheme,
  calibration?: MapCalibration,
): Promise<BuiltBattlefieldMap> {
  const path = theme === 'aram' ? './assets/models/map_aram.glb' : './assets/models/map_mid.glb';
  const glb = await tryLoadGlb(path, 2500);
  if (glb) {
    glb.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(glb.scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHoriz = Math.max(size.x, size.z, 1);
    const scale = calibration?.scale ?? 82 / maxHoriz;

    const root = new THREE.Group();
    glb.scene.position.set(-center.x, -box.min.y, -center.z);
    const inner = new THREE.Group();
    inner.add(glb.scene);
    inner.scale.setScalar(scale);
    inner.rotation.y = calibration?.yawOffset ?? 0;
    inner.position.set(
      calibration?.offsetX ?? 0,
      calibration?.offsetY ?? 0,
      calibration?.offsetZ ?? 0,
    );
    root.add(inner);

    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.receiveShadow = true;
      }
    });
    console.info(`[ModelLoader] 已加载自定义地形 .glb: ${path}`);
    return { root, isCustomGlb: true };
  }

  return buildOfficialBattlefieldMap(theme);
}
