/**
 * 渲染层：峡谷装饰广告牌。纯表现，不进模拟 / 碰撞 / 导航格 / 视野 / 迷雾 / 小地图。
 * 框体是简单几何体，表面贴 map11 已有的原版 ctex（路径和 UV 见 config/billboard.json）。
 * 定稿方案（variants.final）为嵌进岩壁的石板：无立柱、无底座，按岩面法线朝向，框体贴邻近岩石同一张原版贴图。
 * 开关：config.enabled，或 URL ?billboard=final|stone|wood|glow（?billboard=off 关闭）。
 */
import * as THREE from 'three';
import { loadTexture } from '../assets/loader';
import { toThreeTexture } from './textures';
import CFG from '../../config/billboard.json';

export type UvRect = [number, number, number, number];
export interface TexSpec { path: string; uv: UvRect; src?: string }
export interface FrameSpec {
  thickness: number; depth: number; recess: number;
  postWidth: number; postDepth: number; postExtend: number;
  baseWidth: number; baseHeight: number; trimSize: number;
  embed?: number;
}
export interface PlaqueSpec {
  id: string;
  label?: string;
  position: number[];
  yawDeg: number;
  pitchDeg?: number;
  width?: number;
  logoMode?: 'direct' | 'glow';
  mount?: 'posts' | 'inset';
  embed?: number;
  useTrim?: boolean;
  frame?: Partial<FrameSpec>;
  textures?: { frame: TexSpec; trim?: TexSpec; post?: TexSpec };
}
export interface Variant {
  label: string; blurb?: string;
  position?: number[]; yawDeg?: number; width: number;
  logoMode: 'direct' | 'glow';
  mount?: 'posts' | 'inset';
  useTrim?: boolean;
  plaques?: PlaqueSpec[];
  frame: FrameSpec;
  textures: { frame: TexSpec; trim: TexSpec; post: TexSpec };
}

const VS = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** 与地图 baked 路径一致：漫反射 × tint × 2（地图材质 tint 0.5 为中性） */
const FS_BAKED = /* glsl */`
uniform sampler2D map; uniform vec3 tint;
varying vec2 vUv;
void main() {
  vec4 d = texture2D(map, vUv);
  gl_FragColor = vec4(d.rgb * tint * 2.0, 1.0);
}`;
const FS_LOGO = /* glsl */`
uniform sampler2D map;
varying vec2 vUv;
void main() {
  vec4 d = texture2D(map, vUv);
  gl_FragColor = vec4(d.rgb, 1.0);
}`;
/** 用 logo 亮度做 alpha 的加色微光；不改 logo 像素内容 */
const FS_GLOW = /* glsl */`
uniform sampler2D map; uniform float strength;
varying vec2 vUv;
void main() {
  vec4 d = texture2D(map, vUv);
  float l = max(max(d.r, d.g), d.b);
  if (l < 0.12) discard;
  gl_FragColor = vec4(d.rgb * 1.15, l * strength);
}`;

export function variantKeys(): string[] { return Object.keys(CFG.variants); }

/** 当前应显示的方案名；关闭时返回 null */
export function selectedVariant(mapId?: string): string | null {
  if (mapId && CFG.map && mapId !== CFG.map) return null;
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('billboard');
  if (q === '0' || q === 'off' || q === 'false') return null;
  const keys = variantKeys();
  if (q && keys.includes(q)) return q;
  if (!CFG.enabled && q == null) return null;
  return CFG.defaultVariant;
}

export async function createBillboard(
  renderer: THREE.WebGLRenderer,
  opts?: { mapId?: string; variant?: string | null },
): Promise<THREE.Group | null> {
  const key = opts && 'variant' in opts ? opts.variant ?? null : selectedVariant(opts?.mapId);
  if (!key) return null;
  const v = (CFG.variants as unknown as Record<string, Variant>)[key];
  if (!v) return null;

  const plaques: PlaqueSpec[] = v.plaques?.length
    ? v.plaques
    : [{
        id: key,
        position: v.position ?? [0, 0, 0],
        yawDeg: v.yawDeg ?? 0,
        width: v.width,
        logoMode: v.logoMode,
        mount: v.mount ?? 'posts',
        useTrim: v.useTrim,
        textures: v.textures,
      }];

  const texCache = new Map<string, Promise<THREE.Texture>>();
  const loadCtex = (rel: string) => {
    if (!texCache.has(rel)) {
      texCache.set(rel, loadTexture(rel).then(t => {
        const tex = toThreeTexture(renderer, t);
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.NoColorSpace;
        return tex;
      }));
    }
    return texCache.get(rel)!;
  };
  const loadLogo = async () => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('logo 贴图加载失败：' + CFG.image));
      i.src = CFG.image;
    });
    const tex = new THREE.Texture(img);
    // 普通 PNG 原点在左上；本项目 GL 不翻转 ctex，这里对 PNG 设 flipY=true 以免倒置
    tex.flipY = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const paths = new Set<string>();
  for (const p of plaques) {
    const tx = p.textures ?? v.textures;
    if (tx.frame?.path) paths.add(tx.frame.path);
    if (tx.trim?.path) paths.add(tx.trim.path);
    if (tx.post?.path) paths.add(tx.post.path);
  }
  const [logoTex] = await Promise.all([loadLogo(), ...[...paths].map(loadCtex)]);

  const baked = (map: THREE.Texture) => new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS_BAKED,
    uniforms: { map: { value: map }, tint: { value: new THREE.Color(0.5, 0.5, 0.5) } },
  });
  const matLogo = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS_LOGO,
    uniforms: { map: { value: logoTex } },
    side: THREE.DoubleSide,
  });
  const matGlow = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS_GLOW,
    uniforms: { map: { value: logoTex }, strength: { value: 0.65 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const matByPath = new Map<string, THREE.ShaderMaterial>();
  for (const rel of paths) matByPath.set(rel, baked(await loadCtex(rel)));

  const root = new THREE.Group();
  root.name = 'billboard';
  root.userData = { decorative: true, variant: key, collision: false, vision: false, nav: false, minimap: false };

  for (const p of plaques) {
    root.add(buildPlaque(v, p, matByPath, matLogo, matGlow));
  }
  return root;
}

function buildPlaque(
  v: Variant,
  p: PlaqueSpec,
  matByPath: Map<string, THREE.ShaderMaterial>,
  matLogo: THREE.ShaderMaterial,
  matGlow: THREE.ShaderMaterial,
): THREE.Group {
  const [logoW, logoH] = CFG.logoSize as [number, number];
  const innerW = p.width ?? v.width;
  const innerH = innerW * (logoH / logoW);
  const F: FrameSpec = { ...v.frame, ...(p.frame ?? {}) };
  const T = F.thickness, D = F.depth;
  const mount = p.mount ?? v.mount ?? 'posts';
  const inset = mount === 'inset';
  const useTrim = p.useTrim ?? v.useTrim ?? !inset;
  const tx = p.textures ?? v.textures;
  const matFrame = matByPath.get(tx.frame.path)!;
  const matTrim = tx.trim?.path ? matByPath.get(tx.trim.path)! : matFrame;
  const matPost = tx.post?.path ? matByPath.get(tx.post.path)! : matFrame;
  const uvFrame = tx.frame.uv;
  const uvTrim = tx.trim?.uv ?? uvFrame;
  const uvPost = tx.post?.uv ?? uvFrame;

  const box = (w: number, h: number, d: number, mat: THREE.Material, uv: UvRect, rx = 1, ry = 1) => {
    const g = new THREE.BoxGeometry(w, h, d);
    applyUv(g, uv, rx, ry);
    return new THREE.Mesh(g, mat);
  };

  const g = new THREE.Group();
  g.name = 'billboard_' + p.id;
  g.userData = { decorative: true, plaque: p.id, mount };

  // 立柱方案：牌面中心抬到立柱之上；嵌岩方案：以击中点为中心，再沿法线沉进岩体
  const midY = inset ? 0 : F.postExtend + F.baseHeight + T + innerH / 2;

  const back = box(innerW + T * 2, innerH + T * 2, 2, matFrame, uvFrame, 1, 1);
  back.position.set(0, midY, -D / 2 + 1);
  g.add(back);

  const barZ = 0;
  const top = box(innerW + T * 2, T, D, matFrame, uvFrame, 2.2, 0.35);
  top.position.set(0, midY + innerH / 2 + T / 2, barZ);
  const bot = box(innerW + T * 2, T, D, matFrame, uvFrame, 2.2, 0.35);
  bot.position.set(0, midY - innerH / 2 - T / 2, barZ);
  const left = box(T, innerH, D, matFrame, uvFrame, 0.35, 1.4);
  left.position.set(-innerW / 2 - T / 2, midY, barZ);
  const right = box(T, innerH, D, matFrame, uvFrame, 0.35, 1.4);
  right.position.set(innerW / 2 + T / 2, midY, barZ);
  g.add(top, bot, left, right);

  if (useTrim) {
    const ts = F.trimSize, tz = D / 2 + ts / 2 + 0.2;
    const innerTrim = [
      box(innerW + ts * 2, ts, ts, matTrim, uvTrim, 3, 0.2),
      box(innerW + ts * 2, ts, ts, matTrim, uvTrim, 3, 0.2),
      box(ts, innerH, ts, matTrim, uvTrim, 0.2, 2),
      box(ts, innerH, ts, matTrim, uvTrim, 0.2, 2),
    ];
    innerTrim[0].position.set(0, midY + innerH / 2 + ts / 2, tz);
    innerTrim[1].position.set(0, midY - innerH / 2 - ts / 2, tz);
    innerTrim[2].position.set(-innerW / 2 - ts / 2, midY, tz);
    innerTrim[3].position.set(innerW / 2 + ts / 2, midY, tz);
    const ow = innerW + T * 2, oh = innerH + T * 2;
    const outerTrim = [
      box(ow + ts * 0.4, ts, ts, matTrim, uvTrim, 3, 0.2),
      box(ow + ts * 0.4, ts, ts, matTrim, uvTrim, 3, 0.2),
      box(ts, oh, ts, matTrim, uvTrim, 0.2, 2),
      box(ts, oh, ts, matTrim, uvTrim, 0.2, 2),
    ];
    outerTrim[0].position.set(0, midY + oh / 2 - ts / 2, tz);
    outerTrim[1].position.set(0, midY - oh / 2 + ts / 2, tz);
    outerTrim[2].position.set(-ow / 2 + ts / 2, midY, tz);
    outerTrim[3].position.set(ow / 2 - ts / 2, midY, tz);
    const cap = ts * 1.8;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const c = box(cap, cap, cap, matTrim, uvTrim);
      c.position.set(sx * (ow / 2 - cap / 3), midY + sy * (oh / 2 - cap / 3), tz);
      g.add(c);
    }
    g.add(...innerTrim, ...outerTrim);
  }

  // Logo：嵌岩只贴朝外一面（背面在岩体里），版面靠近石板外表面，以免沉进岩体后被挡住。
  // 立柱方案正反两面，红方从北往南也能看到。
  // world 组 X 取反会左右镜像，这里把平面 U 反过来，字方向与原图一致。
  const logoMode = p.logoMode ?? v.logoMode;
  const logoZ = inset ? (D / 2 - F.recess) : (-F.recess + 1.2);
  const logoFront = new THREE.Mesh(flipU(plane(innerW, innerH)), matLogo);
  logoFront.position.set(0, midY, logoZ);
  g.add(logoFront);
  if (!inset) {
    const logoBack = new THREE.Mesh(flipU(plane(innerW, innerH)), matLogo);
    logoBack.position.set(0, midY, -D / 2 - 0.6);
    logoBack.rotation.y = Math.PI;
    g.add(logoBack);
  }
  if (logoMode === 'glow') {
    const g1 = new THREE.Mesh(flipU(plane(innerW * 1.02, innerH * 1.04)), matGlow);
    g1.position.set(0, midY, logoZ + 0.8);
    g.add(g1);
    if (!inset) {
      const g2 = new THREE.Mesh(flipU(plane(innerW * 1.02, innerH * 1.04)), matGlow);
      g2.position.set(0, midY, -D / 2 - 1.2);
      g2.rotation.y = Math.PI;
      g.add(g2);
    }
  }

  if (!inset) {
    const postH = midY - innerH / 2 - T + F.postExtend;
    const px = innerW / 2 + T / 2;
    for (const s of [-1, 1]) {
      const post = box(F.postWidth, postH, F.postDepth, matPost, uvPost, 0.4, 1.6);
      post.position.set(s * px, postH / 2, 0);
      const base = box(F.baseWidth, F.baseHeight, F.baseWidth, matTrim, uvTrim, 1, 1);
      base.position.set(s * px, F.baseHeight / 2, 0);
      g.add(post, base);
    }
  }

  const [x, y, z] = p.position;
  g.position.set(x, y, z);
  g.rotation.order = 'YXZ';
  g.rotation.y = THREE.MathUtils.degToRad(p.yawDeg);
  g.rotation.x = THREE.MathUtils.degToRad(p.pitchDeg ?? 0);
  if (inset) {
    const embed = p.embed ?? F.embed ?? (D / 2 + 8);
    g.translateZ(-embed);
    g.userData.embed = embed;
  }
  return g;
}

function plane(w: number, h: number) {
  return new THREE.PlaneGeometry(w, h);
}
function flipU(geo: THREE.BufferGeometry) {
  const a = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) a.setX(i, 1 - a.getX(i));
  a.needsUpdate = true;
  return geo;
}

function applyUv(geo: THREE.BufferGeometry, uv: UvRect, repeatX = 1, repeatY = 1) {
  const [u0, v0, u1, v1] = uv;
  const a = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const u = a.getX(i) * repeatX;
    const v = a.getY(i) * repeatY;
    // 重复时在子矩形内折返，避免越出选定区域
    const fu = u - Math.floor(u), fv = v - Math.floor(v);
    a.setXY(i, u0 + fu * (u1 - u0), v0 + fv * (v1 - v0));
  }
  a.needsUpdate = true;
}
