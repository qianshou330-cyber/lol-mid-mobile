import * as THREE from 'three';
import { loadMap, loadTexture, type LoadedMap } from '../assets/loader';
import type { MapMaterialDef } from '../assets/model';
import { toThreeTexture } from './textures';

/**
 * 渲染层：地图。自写着色器：漫反射 × 烘焙光照贴图（Texcoord7 已在离线阶段套好 scale/bias）；
 * 没有光照贴图的地图（峡谷 Base_SRX，光照烘在漫反射图集里）直接出漫反射。
 * 地图保持 LoL 坐标，挂在父节点（X 取反的 world 组）下。
 */
export const MAP_LIGHT = { lightmapScale: { value: 2.4 }, noLightmap: { value: new THREE.Color(0.55, 0.6, 0.7) } };
/** 导航格调试叠加（全部材质共享） */
export const NAV_OVERLAY = { navTex: { value: null as THREE.Texture | null }, navHeight: { value: null as THREE.Texture | null }, navMin: { value: new THREE.Vector2() }, navSize: { value: new THREE.Vector2(1, 1) }, navOverlay: { value: 0 } };

/** 战争迷雾（M2 / M5.4）：可见度贴图（R 0..1）覆盖导航格范围；M5.4 叠加原版 fogofwaroverlay */
export const FOG = {
  fogTex: { value: null as THREE.Texture | null }, fogOn: { value: 0 }, fogDark: { value: 0.42 },
  fogOverlay: { value: null as THREE.Texture | null }, hasOverlay: { value: 0 },
  edgeTintPoint: { value: 0.5 }, fadeStart: { value: 100 }, fadeFinish: { value: 15000 },
  /** 审查 audit_1 A-P1-4：迷雾贴图覆盖的世界尺寸 = (fogW, fogH) × cellSize × 2（模拟 world.ts fogW = ceil(navW / 2)）。默认 = navSize（大乱斗保持原样）；峡谷由 fogView 设成真实值 */
  fogSize: { value: new THREE.Vector2(1, 1) },
};

export const VS = /* glsl */`
attribute vec2 lmuv; attribute vec4 color;
varying vec2 vUv; varying vec2 vLm; varying vec4 vColor; varying float vDepth; varying vec3 vPos;
void main() {
  vPos = position; vUv = uv; vLm = lmuv; vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
export const FS = /* glsl */`
uniform sampler2D map; uniform sampler2D lightmap; uniform bool hasMap; uniform bool hasLightmap; uniform bool glow;
uniform vec4 tint; uniform float alphaTest; uniform float lightmapScale; uniform vec3 noLightmap; uniform bool blend; uniform bool baked;
uniform sampler2D grassTex; uniform bool grass; uniform vec3 grassRect;
uniform sampler2D navTex; uniform sampler2D navHeight; uniform vec2 navMin; uniform vec2 navSize; uniform float navOverlay;
uniform sampler2D fogTex; uniform float fogOn; uniform float fogDark; uniform vec2 fogSize;
uniform sampler2D fogOverlay; uniform float hasOverlay; uniform float edgeTintPoint; uniform float fadeStart; uniform float fadeFinish;
varying vec2 vUv; varying vec2 vLm; varying vec4 vColor; varying float vDepth; varying vec3 vPos;
void main() {
  vec4 d = hasMap ? texture2D(map, vUv) : vec4(1.0);
  if (alphaTest > 0.0 && d.a < alphaTest) discard;
  // baked：光照已烘进漫反射图集（峡谷 Base_SRX），直接出图
  vec3 light = baked ? vec3(1.0) : hasLightmap ? texture2D(lightmap, vLm).rgb * lightmapScale : noLightmap;
  vec3 c = d.rgb * tint.rgb * 2.0 * light;
  if (glow) c = d.rgb * tint.rgb * 2.0;
  // 峡谷草丛：灰白草叶 × 地图草色贴图（按世界 XZ 取色）
  if (grass) c = d.rgb * texture2D(grassTex, vec2((vPos.x - grassRect.x) / grassRect.z, 1.0 - (vPos.z - grassRect.y) / grassRect.z)).rgb * 2.0;
  if (navOverlay > 0.0) {
    vec2 g = (vPos.xz - navMin) / navSize;
    if (g.x >= 0.0 && g.y >= 0.0 && g.x <= 1.0 && g.y <= 1.0 && abs(vPos.y - texture2D(navHeight, g).r) < 70.0) { vec4 n = texture2D(navTex, g); c = mix(c, n.rgb, n.a * navOverlay); }
  }
  if (fogOn > 0.0) {
    vec2 fg = clamp((vPos.xz - navMin) / fogSize, 0.0, 1.0); // A-P1-4：迷雾 UV 用 fogSize（峡谷东侧原来最多偏 47 单位）
    float v = texture2D(fogTex, fg).r;
    float unseen = 1.0 - v;
    // FadeStart/Finish 为 wad 读数（负值），这里用相机距离的绝对值；远景略加强遮罩（推断，无 HLSL 源码）
    float fade = fadeFinish > fadeStart ? smoothstep(fadeStart, fadeFinish, vDepth) : 0.0;
    if (hasOverlay > 0.0) {
      vec4 ov = texture2D(fogOverlay, clamp((vPos.xz - navMin) / navSize, 0.0, 1.0)); // 原版 overlay 图按导航格范围铺（与小地图同口径），不跟 fogSize
      c = mix(c, ov.rgb, ov.a * unseen * fogOn * mix(0.9, 1.0, fade));
    } else {
      c *= mix(fogDark, 1.0, mix(1.0, v, fogOn));
      c = mix(c, c * vec3(0.8, 0.88, 1.05), unseen * fogOn * 0.5);
    }
  }
  float a = blend ? d.a * vColor.a : 1.0;
  gl_FragColor = vec4(c, a);
}`;

export class MapView {
  readonly root = new THREE.Group();
  data!: LoadedMap;
  meshes: THREE.Mesh[] = [];

  static async create(renderer: THREE.WebGLRenderer, id = 'map12') { const v = new MapView(); await v.init(renderer, id); return v; }

  private async init(renderer: THREE.WebGLRenderer, id: string) {
    const d = this.data = await loadMap(id); const m = d.manifest;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(d.uvs, 2));
    geo.setAttribute('lmuv', new THREE.BufferAttribute(d.lmuvs, 2, true));
    geo.setAttribute('color', new THREE.BufferAttribute(d.colors, 4, true));
    geo.setIndex(new THREE.BufferAttribute(d.indices, 1));
    const texCache = new Map<string, Promise<THREE.Texture>>();
    const tex = (rel: string) => { if (!texCache.has(rel)) texCache.set(rel, loadTexture(rel).then(t => toThreeTexture(renderer, t))); return texCache.get(rel)!; };
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
    const gt = m.grassTint ? await tex(m.grassTint.texture) : null;
    const grassRect = new THREE.Vector3(m.grassTint?.min[0] ?? 0, m.grassTint?.min[1] ?? 0, m.grassTint?.size ?? 1);
    const mats = await Promise.all(m.materials.map(async (md: MapMaterialDef) => {
      const map = md.diffuse ? await tex(md.diffuse) : null;
      return (lm: THREE.Texture | null) => new THREE.ShaderMaterial({
        vertexShader: VS, fragmentShader: FS,
        uniforms: {
          map: { value: map ?? white }, hasMap: { value: !!map }, lightmap: { value: lm ?? white }, hasLightmap: { value: !!lm },
          tint: { value: new THREE.Vector4(...md.tint) }, alphaTest: { value: md.kind === 'alphatest' ? md.alphaTest || 0.3 : 0 },
          glow: { value: md.kind === 'glow' }, baked: { value: m.lightmaps.length === 0 }, grass: { value: !!(gt && md.grassTint) }, grassTex: { value: gt ?? white }, grassRect: { value: grassRect }, blend: { value: md.blend || md.kind === 'glow' },
          lightmapScale: MAP_LIGHT.lightmapScale, noLightmap: MAP_LIGHT.noLightmap, ...NAV_OVERLAY, ...FOG,
        },
        transparent: md.blend || md.kind === 'glow', depthWrite: !(md.blend || md.kind === 'glow'),
        blending: md.kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: md.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
    }));
    // 导航格叠加贴图：可走=绿，草丛=黄绿，墙=红（半透明）
    const ng = m.navgrid; const px = new Uint8Array(ng.width * ng.height * 4);
    for (let i = 0; i < ng.width * ng.height; i++) { const f = d.navFlags[i]; const c = f & 1 ? [170, 255, 40, 230] : f & 2 ? [220, 40, 40, 110] : [40, 220, 120, 150]; px.set(c, i * 4); }
    const nt = new THREE.DataTexture(px, ng.width, ng.height); nt.magFilter = nt.minFilter = THREE.NearestFilter; nt.needsUpdate = true;
    // 叠加只画在地面附近（格子高度 ±70），不染到悬崖、深渊和高处的装饰
    const hd = new Float32Array(ng.width * ng.height); for (let i = 0; i < hd.length; i++) hd[i] = d.navFlags[i] & 2 ? -1e5 : d.navHeights[i];
    const ht = new THREE.DataTexture(hd, ng.width, ng.height, THREE.RedFormat, THREE.FloatType); ht.magFilter = ht.minFilter = THREE.NearestFilter; ht.needsUpdate = true;
    NAV_OVERLAY.navHeight.value = ht;
    if (!FOG.fogTex.value) { const ft = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); ft.needsUpdate = true; FOG.fogTex.value = ft; }
    if (!FOG.fogOverlay.value) { const ot = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); ot.needsUpdate = true; FOG.fogOverlay.value = ot; }
    NAV_OVERLAY.navTex.value = nt; NAV_OVERLAY.navMin.value.set(ng.min[0], ng.min[2]); NAV_OVERLAY.navSize.value.set(ng.width * ng.cellSize, ng.height * ng.cellSize); FOG.fogSize.value.copy(NAV_OVERLAY.navSize.value);
    const lms = await Promise.all(m.lightmaps.map(async rel => { const t = await tex(rel); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; return t; }));
    for (const b of m.batches) {
      const g = new THREE.BufferGeometry(); // 共享同一份顶点 attribute，只拆索引
      for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.getAttribute(k));
      g.setIndex(new THREE.BufferAttribute(d.indices.subarray(b.start, b.start + b.count), 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...b.center), b.radius);
      const mesh = new THREE.Mesh(g, mats[b.material](b.lightmap >= 0 ? lms[b.lightmap] : null));
      mesh.name = m.materials[b.material].name.split('/').pop()!;
      mesh.renderOrder = m.materials[b.material].blend ? 1 : 0;
      this.root.add(mesh); this.meshes.push(mesh);
    }
  }

  /** 导航格查询（LoL 坐标） */
  cellAt(x: number, z: number) {
    const n = this.data.manifest.navgrid; const cx = Math.floor((x - n.min[0]) / n.cellSize), cz = Math.floor((z - n.min[2]) / n.cellSize);
    if (cx < 0 || cz < 0 || cx >= n.width || cz >= n.height) return -1; return cz * n.width + cx;
  }
  heightAt(x: number, z: number) { const i = this.cellAt(x, z); return i < 0 ? 0 : this.data.navHeights[i]; }
  walkable(x: number, z: number) { const i = this.cellAt(x, z); return i >= 0 && !(this.data.navFlags[i] & 2); }
}
