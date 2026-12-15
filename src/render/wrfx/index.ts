import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { World, Unit, GameEvent, Projectile } from '../../game/sim/world';
import { Pool } from './pool';
import { fxTag, fxHidden, fxMat, cloneMat, rgb255, type FxMat } from './mats';
import { num, vec, lerpCurve, type Timeline } from './timeline';
import TL_RECALL from './timelines/recall.json';
import TL_TURRET from './timelines/turret_core.json';
import TL_SHIELD from './timelines/shield.json';
import TL_ASHE_R from './timelines/ashe_r.json';
/**
 * gap/vfx_ingame：局内 4 类 WR（英雄联盟手游）风格特效，独立模块，只读模拟（World.units / projectiles / events），不改模拟、不改触控 HUD / 镜头。
 *   1. 回城法阵（recall 事件）          2. 防御塔水晶发光核心（塔单位常驻）
 *   3. 护盾球（拉克丝 W 护盾 buff）      4. 大招弹道：艾希 R 魔法水晶箭（弹体 + 拖尾 + 枪口闪光 + 定向受击 + 受击闪白）
 * 每个特效按五段时间轴（timelines/*.json，毫秒，逐项注明出处）驱动；所有实例走对象池（pool.ts）。
 * 开关：?wrfx=0 关掉整个模块（= 15808bb 原表现，改前录屏用）。打开时，原有的对应端游粒子（TeleportHome / Lux_W_tar_shield / Ashe_R_mis / Ashe_R_Tar）
 * 由 gameApp 通过 champFx.skip / recallFx.hideFx 隐藏，声音照旧。
 */
export const WRFX_ON = typeof location === 'undefined' || !/(?:^|[?&])wrfx=0(?:&|$)/.test(location.search);
export const TIMELINES: Record<string, Timeline> = { recall: TL_RECALL as unknown as Timeline, turret: TL_TURRET as unknown as Timeline, shield: TL_SHIELD as unknown as Timeline, asheR: TL_ASHE_R as unknown as Timeline };
/** 由 gameApp 接线：取单位的蒙皮网格 / 包围高度（只读） */
export interface WrHost { root: THREE.Object3D; ground: (x: number, z: number) => number; meshOf: (u: Unit) => THREE.SkinnedMesh | null; heightOf: (u: Unit) => number; visible: (u: Unit) => boolean; camera: THREE.Camera }
type LogE = { t: number; kind: string; [k: string]: unknown };
/** 世界组 world3 是 x 镜像（scale.x = -1）：镜像空间里的公告板朝向 = 相机旋转的镜像共轭 (x, -y, -z, w)，再左乘父级旋转的逆 */
const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion();
function billboard(m: THREE.Object3D, cam: THREE.Camera, parent: THREE.Quaternion | null) {
  const c = cam.quaternion; _q.set(c.x, -c.y, -c.z, c.w);
  if (parent) { _qp.copy(parent).invert(); m.quaternion.copy(_qp).multiply(_q); } else m.quaternion.copy(_q);
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };

// ---------- 资源 ----------
class Assets {
  tex = new Map<string, THREE.Texture>(); geo = new Map<string, THREE.BufferGeometry>(); ready: Promise<void>;
  private tl = new THREE.TextureLoader();
  /** 第六轮 P1：瘦身站点把经 assets.json 加载的 vfx 贴图转成了无损 webp，只留 .webp；wrfx 原来直接按写死的 .png 路径加载，
   *  skybeam / windswirl01 在生产包 404。这里先读同包的 assets.json（与原版粒子运行时同一张映射表），按文件名找到实际文件再加载；
   *  代码里仍保留完整 .png 字面量路径，asset_manifest 规则 A 照常收集。找不到映射时退回原路径。 */
  private packs = new Map<string, Promise<Map<string, string>>>();
  texLog: { key: string; want: string; got: string }[] = [];
  private packMap(pack: string) {
    let p = this.packs.get(pack);
    if (!p) {
      p = fetch(`/riot/vfx/${pack}/assets.json`).then(r => (r.ok ? r.json() : null)).then((j: { tex?: Record<string, string> } | null) => {
        const m = new Map<string, string>();
        for (const v of Object.values(j?.tex ?? {})) { const b = v.split('/').pop()!; m.set(b.replace(/\.(png|webp|jpg)$/i, ''), v); }
        return m;
      }).catch(() => new Map<string, string>());
      this.packs.set(pack, p);
    }
    return p;
  }
  private async resolveTex(url: string) {
    const m = /^\/riot\/vfx\/([^/]+)\/tex\/([^/]+)\.(png|webp)$/.exec(url);
    if (!m) return url;
    const hit = (await this.packMap(m[1])).get(m[2]);
    return hit ? `/riot/vfx/${m[1]}/${hit}` : url;
  }
  constructor() {
    const texs: Record<string, string> = {
      ring: '/riot/vfx/recall/tex/shared__particles__global_summoner_recall_ring.png', ringglow: '/riot/vfx/recall/tex/shared__particles__global_summoner_recall_ringglow.png',
      glow: '/riot/vfx/recall/tex/shared__particles__glow-soft.png', star: '/riot/vfx/champions/tex/characters__lux__skins__base__particles__lux_base_w_star_flash.png',
      ice: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__ashe_r_ice.png', iceTrail: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__ashe_r_ice_trail.png',
      frozen: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__ashe_base_ground_frozen.png',
      mist: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__ashe_base_r_smoke_trail.png', pulse: '/riot/vfx/recall/tex/shared__particles__global_summoner_recall_pulsering.png',
      // 第二轮：Blender 5.3 生成（tools/blender/wrfx_textures.py），不进 git
      runes: '/riot/wrfx/wr_recall_runes.png', skybeam: '/riot/vfx/recall/tex/shared__particles__global_summoner_recall_skybeam.png', windswirl: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__ashe_base_w_windswirl01.png', rground: '/riot/wrfx/wr_recall_ground.png',
      // 第六轮：塔爆烟尘 / 碎石、艾希 R 命中霜雾——都是 wad 原版贴图（塔 Shatter_03_Left/Right 的 DarkDustring / LightBlueDust / Rubble；艾希 Ashe_Base_R_tar 的 frost_smoke / flat_top2）
      tdust: '/riot/vfx/structures/tex/characters__turret__skins__skin28__particles__turret_skin28_smoke_01.png', ticedust: '/riot/vfx/structures/tex/characters__turret__skins__skin28__particles__turret_skin28_shield_ice_smoke.png', trock: '/riot/vfx/structures/tex/characters__aurelionsol__skins__skin11__particles__aurelionsol_skin11_r_rocks_2x2.png',
      frostcloud: '/riot/vfx/champions/tex/characters__ashe__skins__base__particles__common_frost_cloud_01.png', skylight: '/riot/vfx/recall/tex/shared__particles__global_summoner_recall_skybeamglow.png', swirl: '/riot/wrfx/wr_shield_swirl.png',
    };
    // 完整字面量路径：tools/deploy/asset_manifest.py 只收代码里写死的 /riot/... 字符串（规则 A），拼接路径会被生产包漏掉
    const glbs: Record<string, string> = { wr_sphere: '/riot/wrfx/wr_sphere.glb', wr_crystal: '/riot/wrfx/wr_crystal.glb', wr_hitfan: '/riot/wrfx/wr_hitfan.glb', wr_ring: '/riot/wrfx/wr_ring.glb', wr_shard: '/riot/wrfx/wr_shard.glb' };
    const gl = new GLTFLoader();
    this.ready = Promise.all([
      ...Object.entries(texs).map(([k, p]) => this.resolveTex(p).then(u => { this.texLog.push({ key: k, want: p, got: u }); return this.tl.loadAsync(u); }).then(t => { t.colorSpace = THREE.NoColorSpace; if (k === 'swirl') t.wrapS = t.wrapT = THREE.RepeatWrapping; this.tex.set(k, t); }).catch(() => undefined)),
      ...Object.entries(glbs).map(([n, url]) => gl.loadAsync(url).then(g => { let geo: THREE.BufferGeometry | null = null; g.scene.traverse(o => { if (!geo && (o as THREE.Mesh).isMesh) geo = (o as THREE.Mesh).geometry; }); if (geo) this.geo.set(n, geo); }).catch(() => undefined)),
      // 原版艾希 R 箭身网格（wad：ASSETS/Characters/Ashe/Skins/Base/Particles/ashe_base_r_arrow.scb → .pmesh，格式见 tools/convert/convert_vfx.ts）
      fetch('/riot/vfx/champions/mesh/characters__ashe__skins__base__particles__ashe_base_r_arrow.pmesh').then(r => r.ok ? r.arrayBuffer() : null).then(async buf => {
        if (!buf) return; const u8 = new Uint8Array(buf); if (u8[0] === 0x1f && u8[1] === 0x8b) { const ds = new DecompressionStream('gzip'); buf = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer(); }
        const h = new Uint32Array(buf, 0, 4); const n = h[2]; const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf.slice(16, 16 + n * 12)), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf.slice(16 + n * 12, 16 + n * 20)), 2));
        g.computeVertexNormals(); g.computeBoundingBox(); this.geo.set('arrow', g);
      }).catch(() => undefined),
    ]).then(() => undefined);
  }
  t(k: string) { return this.tex.get(k) ?? null; }
  g(k: string) { return this.geo.get(k) ?? null; }
}
const QUAD = new THREE.PlaneGeometry(1, 1);
// 第五轮：塔爆碎片三角形（与 riftObjFx SHARD_GEO 同形；长度约 1，和 wr_shard.glb 的 y 跨度 1.0 同量级）
const BOOM_SHARD_GEO = (() => { const g = new THREE.BufferGeometry(); const k = 1 / 58; g.setAttribute('position', new THREE.Float32BufferAttribute([0, 34 * k, 0, -15 * k, -24 * k, 0, 21 * k, -14 * k, 0, 0, 34 * k, 0, 21 * k, -14 * k, 0, -15 * k, -24 * k, 0], 3)); g.computeVertexNormals(); return g; })();
// 第六轮：三角形碎片原来没有 uv，着色器取到的 uv 恒为 (0,0)，贴图只采到一个纹素 → 看起来是纯白无纹理。补上平面 uv。
BOOM_SHARD_GEO.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 1, 0, 0, 1, 0.15, 0.5, 1, 1, 0.15, 0, 0], 2));
// 第六轮：2×2 图集只取左上一格的面片（烟尘 / 碎石贴图是 2×2 图集）
const cellQuad = (cx: number, cy: number) => { const g = new THREE.PlaneGeometry(1, 1); const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, cx * 0.5 + uv.getX(i) * 0.5, cy * 0.5 + uv.getY(i) * 0.5); return g; };
// 第七轮：原来 cellQuad(0, 0.5) 取的是 v∈[0.25,0.75]——跨在图集上下两格的接缝上，烟尘面片出现被裁出的直边（审片 00:17–00:20 的大三角形雾）；改成严格的四格
const ATLAS_CELLS = [cellQuad(0, 1), cellQuad(1, 1), cellQuad(0, 0), cellQuad(1, 0)];

// ---------- 受击闪白：每个单位一个叠加白色蒙皮副本（共享骨骼 / 几何，按单位缓存复用） ----------
class HitFlash {
  private by = new Map<number, { m: THREE.SkinnedMesh; mat: THREE.MeshBasicMaterial; t0: number; dur: number; src: THREE.SkinnedMesh }>();
  created = 0; active = 0;
  /** 第八轮：闪色（默认白）。艾希命中时由时间线 hitflash_rgb 设成偏青的白，避免把命中颜色（measure_cap 取亮度前 50%）顶成纯白 */
  readonly color = new THREE.Color(1, 1, 1);
  trigger(u: Unit, src: THREE.SkinnedMesh | null, now: number, dur: number) {
    if (!src || fxHidden('hitflash')) return false; let e = this.by.get(u.id);
    if (!e || e.src !== src) {
      if (e) e.m.removeFromParent();
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthFunc: THREE.LessEqualDepth });
      const mats = (Array.isArray(src.material) ? src.material : [src.material]).map(x => (x.visible === false ? x : mat)); // 隐藏的子网格（废墟 / 备用部件）保持隐藏
      const m = new THREE.SkinnedMesh(src.geometry, mats.length === 1 ? mats[0] : mats); m.bind(src.skeleton, src.bindMatrix); m.frustumCulled = false; m.renderOrder = 5; m.name = 'wrfx_hitflash';
      src.add(m); e = { m, mat, t0: now, dur, src }; this.by.set(u.id, e); this.created++;
    }
    e.t0 = now; e.dur = dur; e.m.visible = true; return true;
  }
  /** 返回本帧仍在闪的单位数；uHitFlash 等价：命中帧 = 1.0，在 dur 内平滑降到 0 */
  update(now: number, log?: (u: number, v: number) => void) {
    let n = 0;
    for (const [id, e] of this.by) {
      if (!e.m.visible) continue; const k = (now - e.t0) / e.dur;
      if (k >= 1) { e.mat.opacity = 0; e.m.visible = false; continue; }
      const v = 1 - smooth(k); e.mat.color.copy(this.color); e.mat.opacity = v * 0.85; n++; log?.(id, v);
    }
    this.active = n; return n;
  }
  value(u: Unit, now: number) { const e = this.by.get(u.id); if (!e || !e.m.visible) return 0; return 1 - smooth((now - e.t0) / e.dur); }
  clear() { for (const e of this.by.values()) { e.m.removeFromParent(); e.mat.dispose(); } this.by.clear(); }
}

// ---------- 1. 回城法阵 ----------
interface RecallInst { beam: THREE.Mesh; mBeam: FxMat; g: THREE.Group; ring2: THREE.Mesh; mRing2: FxMat; ring: THREE.Mesh; sweep: THREE.Mesh; under: THREE.Mesh; runes: THREE.Mesh; ground: THREE.Mesh; tint: THREE.Mesh; mRing: FxMat; mSweep: FxMat; mUnder: FxMat; mRunes: FxMat; mGround: FxMat; mTint: FxMat; u: Unit | null; tCh: number; tEnd: number; endKind: '' | 'arrive' | 'interrupt'; x: number; z: number }
// ---------- 2. 塔核心 ----------
interface CoreInst { g: THREE.Group; core: THREE.Mesh; halo: THREE.Mesh; under: THREE.Mesh; mCore: FxMat; mHalo: FxMat; mUnder: FxMat; u: Unit | null; tOn: number; tAtk: number; tDie: number; y: number; h: number }
// ---------- 3. 护盾球 ----------
interface ShieldInst { bubble: THREE.Mesh; mBubble: FxMat; g: THREE.Group; shell: THREE.Mesh; inner: THREE.Mesh; swirl: THREE.Mesh; mShell: FxMat; mInner: FxMat; mSwirl: FxMat; u: Unit | null; buff: unknown; t0: number; tPulse: number; tEnd: number; r: number; cy: number }
// ---------- 4. 艾希 R ----------
const TRAIL_N = 40;
interface TrailInst { h: number; mesh: THREE.Mesh; under: THREE.Mesh; geo: THREE.BufferGeometry; pos: Float32Array; m: FxMat; mU: FxMat; pts: Float32Array; n: number; head: number; detachedAt: number; alive: boolean }
interface MistInst { hit?: boolean; m: THREE.Mesh; mat: FxMat; t0: number; x: number; y: number; z: number; vx: number; vz: number; size: number; rot: number }
interface ArriveInst { g: THREE.Group; ring: THREE.Mesh; glow: THREE.Mesh; beam: THREE.Mesh; light: THREE.Mesh; mRing: FxMat; mGlow: FxMat; mBeam: FxMat; mLight: FxMat; t0: number; x: number; z: number }
interface BoomInst { shardTex: THREE.Mesh[]; dust: THREE.Mesh[]; mShardTex: FxMat; mDust: FxMat; mDust2: FxMat; g: THREE.Group; shock: THREE.Mesh; shock2: THREE.Mesh; under: THREE.Mesh; flash: THREE.Mesh; shards: THREE.Mesh[]; mShock: FxMat; mShock2: FxMat; mUnder: FxMat; mFlash: FxMat; mShard: FxMat; vel: Float32Array; spin: Float32Array; t0: number; H: number; gy: number }
interface ArrowInst { spiral: THREE.Mesh[]; mSpiral: FxMat; lmx: number; lmz: number; g: THREE.Group; body: THREE.Mesh; glow: THREE.Mesh; mBody: FxMat; mGlow: FxMat; trail: TrailInst | null; p: Projectile | null; owner: Unit | null; born: number; lx: number; lz: number; dx: number; dz: number }
interface BurstInst { g: THREE.Group; pad: THREE.Mesh; mPad: FxMat; flash: THREE.Mesh; star: THREE.Mesh; fan: THREE.Mesh; ring: THREE.Mesh; frost: THREE.Mesh; mFlash: FxMat; mStar: FxMat; mFan: FxMat; mRing: FxMat; mFrost: FxMat; t0: number; kind: 'muzzle' | 'impact'; dur: number; size: number }

export class WrIngameFx {
  A = new Assets(); ready: Promise<void>;
  log: LogE[] = []; time = 0; frame = 0;
  private root = new THREE.Group();
  readonly hit = new HitFlash();
  private recalls: RecallInst[] = []; private cores = new Map<number, CoreInst>(); private shields: ShieldInst[] = []; private arrows: ArrowInst[] = []; private bursts: BurstInst[] = []; private trails: TrailInst[] = []; private mists: MistInst[] = []; private booms: BoomInst[] = [];
  readonly pools: Record<string, Pool<any>>;
  /** 回城到达：'wad' = 原版 teleportarrive 粒子（recallFx 播，颜色来自 wad 的 color_bluefade 查找贴图）；'wr' = wrfx 用 wad 贴图重建的蓝白到达；'off' = 都不画。URL ?wrarrive= 可切换 */
  arriveMode: 'wad' | 'wr' | 'off' = 'wad'; private arrives: ArriveInst[] = [];
  private lastRCast = new Map<number, number>(); private lastDmg = new Map<number, { u: Unit; t: number; o: Unit }>(); private lastWCast = new Map<number, number>();
  private seenProj = new Set<number>();
  private tl = TIMELINES;
  constructor(public host: WrHost) {
    this.root.name = 'wrfx'; host.root.add(this.root);
    this.pools = {
      recall: new Pool<RecallInst>('recall', () => this.mkRecall(), i => { i.g.visible = false; i.u = null; i.endKind = ''; }),
      core: new Pool<CoreInst>('core', () => this.mkCore(), i => { i.g.visible = false; i.u = null; }),
      shield: new Pool<ShieldInst>('shield', () => this.mkShield(), i => { i.g.visible = false; i.u = null; i.buff = null; }),
      arrow: new Pool<ArrowInst>('arrow', () => this.mkArrow(), i => { i.g.visible = false; i.p = null; i.owner = null; i.trail = null; }),
      trail: new Pool<TrailInst>('trail', () => this.mkTrail(), i => { i.mesh.visible = false; i.under.visible = false; i.n = 0; i.alive = false; i.detachedAt = -1; }),
      burst: new Pool<BurstInst>('burst', () => this.mkBurst(), i => { i.g.visible = false; }),
      mist: new Pool<MistInst>('mist', () => this.mkMist(), i => { i.m.visible = false; }),
      boom: new Pool<BoomInst>('boom', () => this.mkBoom(), i => { i.g.visible = false; }),
      arrive: new Pool<ArriveInst>('arrive', () => this.mkArrive(), i => { i.g.visible = false; }),
    };
    this.ready = this.A.ready.then(() => { this.pools.arrow.warm(1); this.pools.trail.warm(2); this.pools.burst.warm(3); this.pools.recall.warm(1); this.pools.shield.warm(2); this.pools.mist.warm(24); this.pools.boom.warm(1); });
  }
  private _cv = new THREE.Vector3(); private _fa = new THREE.Vector3(); private _fb = new THREE.Vector3(); private _fr = new THREE.Vector3();
  /** 屏幕透视换算：官方比例都是「屏幕像素 / 角色屏幕身高」。角色身高是竖直量、在俯视镜头里被压扁，
   *  水平摆放 / 朝向镜头的东西没有被压扁，所以按世界身高 H 直接乘比例会大约 2 倍。这里返回 k = 竖直 100 单位的屏幕长 / 镜头水平 100 单位的屏幕长，
   *  水平量 = 比例 × H × k，竖直量 = 比例 × H。 */
  fk(x: number, y: number, z: number) {
    const cam = this.host.camera as THREE.PerspectiveCamera; const asp = (cam as any).aspect ?? 1;
    const p0 = this.root.localToWorld(this._fa.set(x, y, z));
    this._fr.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(100).add(p0);
    const up = this._fb.copy(p0); up.y += 100;
    p0.project(cam); up.project(cam); const rt = this._fr.project(cam);
    const du = Math.hypot((up.x - p0.x) * asp, up.y - p0.y), dr = Math.hypot((rt.x - p0.x) * asp, rt.y - p0.y);
    return dr > 1e-6 ? Math.min(1.2, Math.max(0.2, du / dr)) : 0.5;
  }
  private L(kind: string, o: Record<string, unknown> = {}) { if (this.log.length < 4000) this.log.push({ t: +this.time.toFixed(4), f: this.frame, kind, ...o }); }
  private mesh(geo: THREE.BufferGeometry | null, m: FxMat, order: number) { const x = new THREE.Mesh(geo ?? QUAD, m); x.renderOrder = order; x.frustumCulled = false; return x; }

  // ================= 1. 回城 =================
  private mkRecall(): RecallInst {
    const T = this.tl.recall; const A = this.A;
    const mRing = fxMat({ map: A.t('ring'), color: vec(T, 'add_rgb'), blend: 'add', decal: true, thin: num(T, 'ring_thin') }); // 第九轮：加色层改用 add_rgb（红通道压低），颜色由 mTint 的 rim_rgb 正常混合层给
    const mRing2 = fxMat({ map: A.t('ring'), color: vec(T, 'add_rgb'), blend: 'add', decal: true, thin: num(T, 'ring2_thin') }); // 第三轮：内圈细环，多一层层次
    const mSweep = fxMat({ map: A.t('ringglow'), color: vec(T, 'add_rgb'), blend: 'add', decal: true });
    const mUnder = fxMat({ map: A.t('glow'), color: vec(T, 'under_rgb'), blend: 'dark', decal: true });
    const mRunes = fxMat({ map: A.t('runes'), color: vec(T, 'add_rgb'), blend: 'add', decal: true, lumAlpha: 0 });
    const mGround = fxMat({ map: A.t('rground'), color: vec(T, 'ground_rgb'), blend: 'add', decal: true, lumAlpha: 0 });
    const mTint = fxMat({ map: A.t('ring'), color: vec(T, 'rim_rgb'), blend: 'dark', decal: true, thin: num(T, 'ring_thin') }); // 青色正常混合层：加法层在亮地面上会饱和发白（录屏 rim 188,255,252），这层把色相钉在官方 118,245,251
    fxTag('recall', { mRing, mRing2, mSweep, mUnder, mRunes, mGround, mTint });
    const g = new THREE.Group(); g.visible = false; g.userData.kind = "recall"; // E2E 打断残留检查用
    const under = this.mesh(QUAD, mUnder, 3), ground = this.mesh(QUAD, mGround, 3), tint = this.mesh(QUAD, mTint, 4), runes = this.mesh(QUAD, mRunes, 4), ring = this.mesh(QUAD, mRing, 4), ring2 = this.mesh(QUAD, mRing2, 4), sweep = this.mesh(QUAD, mSweep, 4);
    for (const m of [under, ground, tint, runes, ring, ring2, sweep]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    // 第五轮：中心光柱（wad skybeam 贴图，蓝色）。官方回城参考图里角色上方有一根细蓝色竖直光柱；原版 PC 的 TeleportHome / teleportarrive 光柱被 hideFx 隐藏
    const mBeam = fxMat({ map: A.t('skybeam'), color: vec(T, 'beam_rgb'), blend: 'add', lumAlpha: 1, depthTest: false });
    const beam = this.mesh(QUAD, mBeam, 6); g.add(beam);
    this.root.add(g); return { beam, mBeam, g, ring2, mRing2, ring, sweep, under, runes, ground, tint, mRing, mSweep, mUnder, mRunes, mGround, mTint, u: null, tCh: 0, tEnd: 0, endKind: '', x: 0, z: 0 };
  }
  private onRecall(e: Extract<GameEvent, { t: 'recall' }>) {
    const u = e.u;
    if (e.ev === 'channel') {
      for (const r of this.recalls) if (r.u === u && !r.endKind) { r.endKind = 'interrupt'; r.tEnd = this.time; }
      if (!this.host.visible(u)) return;
      const r = this.pools.recall.get() as RecallInst; r.u = u; r.tCh = this.time; r.tEnd = 0; r.endKind = ''; r.x = u.x; r.z = u.z; r.g.visible = true; this.recalls.push(r);
      this.L('recall:channel', { u: u.id });
    } else if (e.ev === 'interrupt' || e.ev === 'arrive') {
      for (const r of this.recalls) if (r.u === u && !r.endKind) { r.endKind = e.ev; r.tEnd = this.time; r.x = e.ev === 'arrive' && e.from ? e.from[0] : r.x; r.z = e.ev === 'arrive' && e.from ? e.from[1] : r.z; this.L('recall:' + e.ev, { u: u.id }); }
      if (e.ev === 'arrive' && this.arriveMode === 'wr' && this.host.visible(u)) this.spawnArrive((e as any).x ?? u.x, (e as any).z ?? u.z);
    }
  }

  // 第七轮：回城到达（重建版，arriveMode === 'wr'）。结构取 wad Shared/Particles/teleportarrive：RingsDescent（pulsering，直径 60→120，0.4s）、Skybeam（150×1900，宽度曲线 2→1.3→0.3→0.1→0，1.0s）、
  // Skylight（skybeamglow，190×1900，宽度 0→0.5→1）、GroundFlatGlow（glow-soft，350，缩放 0.2→1，1s）。原版这几层的颜色来自 color_bluefade / color-bellcurve 查找贴图；
  // 这里的 RGB、高度/宽度压缩系数、透明度都是「非 wad 读数」（推断），数值在 timelines/recall.json 的 arrive_* 里。
  private mkArrive(): ArriveInst {
    const T = this.tl.recall; const A = this.A;
    const mRing = fxMat({ map: A.t('pulse'), color: vec(T, 'arrive_rgb'), blend: 'add', decal: true });
    const mGlow = fxMat({ map: A.t('glow'), color: vec(T, 'arrive_rgb'), blend: 'add', decal: true, mask: 0.6 });
    const mBeam = fxMat({ map: A.t('skybeam'), color: vec(T, 'arrive_rgb'), blend: 'add', lumAlpha: 1, depthTest: false });
    const mLight = fxMat({ map: A.t('skylight'), color: vec(T, 'arrive_rgb'), blend: 'add', lumAlpha: 1, depthTest: false });
    const g = new THREE.Group(); g.visible = false;
    const glow = this.mesh(QUAD, mGlow, 3), ring = this.mesh(QUAD, mRing, 4); glow.rotation.x = ring.rotation.x = -Math.PI / 2;
    const light = this.mesh(QUAD, mLight, 6), beam = this.mesh(QUAD, mBeam, 6); g.add(glow, ring, light, beam);
    this.root.add(g); return { g, ring, glow, beam, light, mRing, mGlow, mBeam, mLight, t0: 0, x: 0, z: 0 };
  }
  private spawnArrive(x: number, z: number) {
    const a = this.pools.arrive.get() as ArriveInst; a.t0 = this.time; a.x = x; a.z = z; a.g.visible = true; this.arrives.push(a); this.L('arrive:spawn', { x: Math.round(x), z: Math.round(z) });
  }
  private stepArrive() {
    const T = this.tl.recall; const dur = num(T, 'arrive_ms') / 1000; const cam = this.host.camera;
    const bt = vec(T, 'arrive_beam_w_t'), bv = vec(T, 'arrive_beam_w_v'), lt = vec(T, 'arrive_light_w_t'), lv = vec(T, 'arrive_light_w_v');
    for (let i = this.arrives.length - 1; i >= 0; i--) {
      const a = this.arrives[i]; const t = this.time - a.t0; const k = t / dur; if (k >= 1) { this.pools.arrive.put(a); this.arrives.splice(i, 1); this.L('arrive:free'); continue; }
      const gy = this.host.ground(a.x, a.z); a.g.position.set(a.x, gy + 2, a.z);
      const kin = smooth(t / 0.08), fade = (1 - k) ** 1.2;
      // 地面脉冲环：直径 60→120 × arrive_ring_scale，前 0.4s
      const kr = clamp01(t / 0.4); a.ring.scale.setScalar(num(T, 'arrive_ring_scale') * (60 + 60 * kr)); a.mRing.uniforms.uAlpha.value = num(T, 'arrive_ring_alpha') * (1 - kr) ** 1.2 * kin;
      // 地面柔光：直径 350 × arrive_glow_scale，缩放 0.2→1
      a.glow.scale.setScalar(num(T, 'arrive_glow_scale') * 350 * (0.2 + 0.8 * clamp01(k))); a.mGlow.uniforms.uAlpha.value = num(T, 'arrive_glow_alpha') * kin * fade;
      // 光柱 / 光晕：绕竖直轴朝向镜头
      cam.getWorldPosition(this._fa); this.root.worldToLocal(this._fa); const yaw = Math.atan2(this._fa.x - a.g.position.x, this._fa.z - a.g.position.z);
      const bh = num(T, 'arrive_beam_h');
      const bw = num(T, 'arrive_beam_w') * lerpCurve(bt, bv, clamp01(k)); a.beam.scale.set(Math.max(0.01, bw), bh, 1); a.beam.position.set(0, bh / 2, 0); a.beam.rotation.set(0, yaw, 0); a.mBeam.uniforms.uAlpha.value = num(T, 'arrive_beam_alpha') * kin * fade;
      const lw = num(T, 'arrive_light_w') * lerpCurve(lt, lv, clamp01(k)); a.light.scale.set(Math.max(0.01, lw), bh, 1); a.light.position.set(0, bh / 2, 0); a.light.rotation.set(0, yaw, 0); a.mLight.uniforms.uAlpha.value = num(T, 'arrive_light_alpha') * kin * fade;
    }
  }
  /** 第十一轮：按模拟真值（W.recall.state(u)）硬核对账未收尾法阵，防漏事件 / 单位死亡 / 重开导致的孤儿残留（onStep 与 stepRecall 共用） */
  private reconcileRecalls(W: World) {
    for (let i = this.recalls.length - 1; i >= 0; i--) {
      const r = this.recalls[i];
      if (r.endKind) continue;
      const u = r.u;
      const st = u && W.recall ? W.recall.state(u) : null;
      if (!u || !u.alive || !st || st.phase !== 'channel') {
        r.endKind = 'interrupt'; r.tEnd = this.time;
        this.L('recall:reconcile', { u: u?.id ?? -1, alive: !!u?.alive, phase: st?.phase ?? 'none' });
      }
    }
  }
  private stepRecall(W: World) {
    this.reconcileRecalls(W);
    const T = this.tl.recall; const D = num(T, 'ring_world_diameter'); const rel = num(T, 'release_ms') / 1000;
    const st = vec(T, 'scale_curve_t'), sv = vec(T, 'scale_curve_v'), life = num(T, 'channel_ms') / 1000, s08 = num(T, 'scale_at_ref');
    const spin = num(T, 'sweep_deg_per_s') * Math.PI / 180, sweepA = num(T, 'sweep_alpha'), ringA = num(T, 'ring_alpha'), underA = num(T, 'under_alpha');
    for (let i = this.recalls.length - 1; i >= 0; i--) {
      const r = this.recalls[i]; const u = r.u;
      if (u && !r.endKind) { r.x = u.x; r.z = u.z; r.g.visible = this.host.visible(u); }
      const tc = this.time - r.tCh; const kIn = smooth(tc / rel);
      const sc = lerpCurve(st, sv, clamp01(tc / life)) / s08 * D;
      let erode = 0;
      if (r.endKind) { const dm = (r.endKind === 'arrive' ? num(T, 'dissolve_arrive_ms') : num(T, 'dissolve_interrupt_ms')) / 1000; const k = (this.time - r.tEnd) / dm; if (k >= 1) { this.pools.recall.put(r); this.recalls.splice(i, 1); this.L('recall:free'); continue; } erode = 0.02 + 0.98 * k; }
      r.g.position.set(r.x, this.host.ground(r.x, r.z) + 2, r.z); r.g.scale.setScalar(sc);
      r.mRing.uniforms.uAlpha.value = ringA * kIn; r.ring2.scale.setScalar(num(T, 'ring2_scale') * (1 + 0.025 * Math.sin(tc * 3.2))); r.mRing2.uniforms.uAlpha.value = num(T, 'ring2_alpha') * kIn * (0.75 + 0.25 * Math.sin(tc * 3.2 + 1)); r.mSweep.uniforms.uAlpha.value = sweepA * kIn; r.mUnder.uniforms.uAlpha.value = underA * kIn;
      r.sweep.rotation.z = tc * spin;
      const rs = num(T, 'runes_scale'); r.runes.scale.setScalar(rs); r.runes.rotation.z = -tc * num(T, 'runes_deg_per_s') * Math.PI / 180; r.ground.scale.setScalar(num(T, 'ground_scale'));
      const kr = smooth((tc - num(T, 'runes_delay_ms') / 1000) / rel); // 符文层比外环晚一点亮（层次）
      r.mRunes.uniforms.uAlpha.value = num(T, 'runes_alpha') * kr; r.mGround.uniforms.uAlpha.value = num(T, 'ground_alpha') * kr; r.mTint.uniforms.uAlpha.value = num(T, 'tint_alpha') * kIn;
      for (const m of [r.mRunes, r.mGround, r.mTint]) { m.uniforms.uErode.value = erode; m.uniforms.uEdgeColor.value.copy(m.uniforms.uColor.value).multiplyScalar(erode > 0 ? 1.5 : 0); }
      { // 第五轮：光柱。组本身按 sc 缩放，这里用 1/sc 抵消，宽高按英雄身高定；只绕竖直轴朝向镜头
        const u0 = r.u; const Hc = (u0 ? this.host.heightOf(u0) : 0) || 150; const cam = this.host.camera;
        const bw = Hc * num(T, 'beam_w_over_h'), bh = Hc * num(T, 'beam_h_over_h');
        r.beam.scale.set(bw / sc, bh / sc, 1); r.beam.position.set(0, bh / sc / 2, 0);
        cam.getWorldPosition(this._fa); this.root.worldToLocal(this._fa); r.beam.rotation.set(0, Math.atan2(this._fa.x - r.g.position.x, this._fa.z - r.g.position.z), 0);
        const kArr = r.endKind === 'arrive' ? 1 + num(T, 'beam_arrive_gain') : 1;
        r.mBeam.uniforms.uAlpha.value = num(T, 'beam_alpha') * kIn * kArr * (r.endKind ? Math.max(0, 1 - erode) : 1);
        r.mBeam.uniforms.uErode.value = erode;
      }
      for (const m of [r.mRing, r.mRing2, r.mSweep, r.mUnder]) { m.uniforms.uErode.value = erode; m.uniforms.uEdgeColor.value.copy(m.uniforms.uColor.value).multiplyScalar(erode > 0 ? 1.5 : 0); }
    }
  }

  // ================= 2. 塔核心 =================
  private mkCore(): CoreInst {
    const T = this.tl.turret; const A = this.A;
    const mCore = fxMat({ color: vec(T, 'core_rgb_ally'), blend: 'dark', fresnel: num(T, 'core_fresnel_pow'), fill: num(T, 'core_fill') }); // 第四轮：核心本体改正常混合（颜色不被加色叠成白），并恢复深度测试
    const mHalo = fxMat({ map: A.t('glow'), color: vec(T, 'core_rgb_ally'), blend: 'add' }); // 第四轮：核心 / 光晕都恢复深度测试，改为把整组沿视线往镜头方向前移 core_cam_offset（见 stepCores），既不被塔身挡住，也能被塔前的单位正常遮挡
    const mUnder = fxMat({ map: A.t('glow'), color: vec(T, 'under_rgb'), blend: 'dark' });
    fxTag('core', { mCore, mHalo, mUnder });
    const g = new THREE.Group(); g.visible = false;
    const under = this.mesh(QUAD, mUnder, 3), core = this.mesh(A.g('wr_crystal'), mCore, 5), halo = this.mesh(QUAD, mHalo, 6);
    g.add(under, core, halo); this.root.add(g);
    return { g, core, halo, under, mCore, mHalo, mUnder, u: null, tOn: 0, tAtk: -9, tDie: -1, y: 0, h: 0 };
  }
  private stepCores(W: World) {
    const T = this.tl.turret; const cam = this.host.camera;
    for (const u of W.units) {
      if (u.kind !== 'turret' || (u as any).sub === 'shrine') continue;
      let c = this.cores.get(u.id);
      if (!c && u.alive) {
        const h = this.host.heightOf(u); if (!(h > 0)) continue;
        c = this.pools.core.get() as CoreInst; c.u = u; c.tOn = this.time; c.tDie = -1; c.tAtk = -9; c.h = h; c.g.visible = true; this.cores.set(u.id, c);
        const col = rgb255(vec(T, u.team === 100 ? 'core_rgb_ally' : 'core_rgb_enemy'));
        c.mCore.uniforms.uColor.value.copy(col); c.mHalo.uniforms.uColor.value.copy(col);
        this.L('core:on', { u: u.id, h: +h.toFixed(1) });
      }
      if (!c) continue;
      if (!u.alive && c.tDie < 0) { c.tDie = this.time; this.L('core:die', { u: u.id }); const gy = this.host.ground(u.x, u.z); this.spawnBoom(u.x, gy + c.h * num(T, 'core_y_over_h'), u.z, c.h, gy); }
      const H = c.h; const y = this.host.ground(u.x, u.z) + H * num(T, 'core_y_over_h');
      c.g.position.set(u.x + num(T, 'core_dx'), y, u.z + num(T, 'core_dz'));
      { // 第四轮：沿「核心 → 镜头」方向前移 core_cam_offset（世界单位），让核心露在塔身网格之外；比它更靠近镜头的单位仍会挡住它
        const off = num(T, 'core_cam_offset'); if (off > 0) { cam.getWorldPosition(this._fa); this.root.worldToLocal(this._fa); this._fb.copy(this._fa).sub(c.g.position); const l = this._fb.length(); if (l > 1e-3) c.g.position.addScaledVector(this._fb.divideScalar(l), Math.min(off, l * 0.5)); } }
      const kf = this.fk(u.x, y, u.z); const coreH = H * num(T, 'core_len_over_h'); const cw = coreH * num(T, 'core_w_over_len') * kf; c.core.scale.set(cw, coreH, cw);
      const halo = H * kf * num(T, 'halo_d_over_h'); c.halo.scale.setScalar(halo); c.under.scale.setScalar(halo * 1.25);
      billboard(c.halo, cam, null); billboard(c.under, cam, null);
      const tOn = this.time - c.tOn; const kIn = smooth(tOn / (num(T, 'fadein_ms') / 1000));
      const kAtk = this.time - c.tAtk < num(T, 'atk_peak_ms') / 1000 ? 1 - smooth((this.time - c.tAtk) / (num(T, 'atk_peak_ms') / 1000)) : 0;
      let erode = 0;
      if (c.tDie >= 0) { const k = (this.time - c.tDie) / (num(T, 'dissolve_ms') / 1000); if (k >= 1) { this.pools.core.put(c); this.cores.delete(u.id); this.L('core:free', { u: u.id }); continue; } erode = 0.02 + 0.98 * k; }
      { // 屏外的塔不画（22 座塔 × 3 个大面片，软渲染 / 低端机上 draw call 与过绘都不白花）；溶解 / 回收逻辑已在上面跑完，不会因为屏外而泄漏
        this._cv.set(u.x, y, u.z); this.root.localToWorld(this._cv).project(this.host.camera); const on = this._cv.z < 1 && Math.abs(this._cv.x) < 1.5 && Math.abs(this._cv.y) < 1.5; c.g.visible = on; if (!on) continue;
      }
      c.mCore.uniforms.uAlpha.value = num(T, 'core_alpha') * kIn * (1 + num(T, 'atk_gain') * kAtk);
      c.mHalo.uniforms.uAlpha.value = num(T, 'halo_alpha') * kIn * (1 + num(T, 'atk_gain') * kAtk);
      c.mUnder.uniforms.uAlpha.value = num(T, 'under_alpha') * kIn;
      for (const m of [c.mCore, c.mHalo, c.mUnder]) { m.uniforms.uErode.value = erode; m.uniforms.uEdgeColor.value.copy(c.mCore.uniforms.uColor.value).multiplyScalar(erode > 0 ? 1.2 : 0); }
    }
  }

  // ================= 3. 护盾球 =================
  private mkShield(): ShieldInst {
    const T = this.tl.shield;
    const mShell = fxMat({ color: vec(T, 'rim_rgb'), blend: 'add', fresnel: num(T, 'rim_fresnel_pow'), fill: num(T, 'rim_fill'), rimEdge: num(T, 'rim_edge_feather'), side: THREE.FrontSide });
    const mInner = fxMat({ color: vec(T, 'inner_dark_rgb'), blend: 'dark', fresnel: 0, side: THREE.BackSide });
    const g = new THREE.Group(); g.visible = false;
    const mSwirl = fxMat({ map: this.A.t('swirl'), color: vec(T, 'swirl_rgb'), blend: 'add', fresnel: num(T, 'swirl_fresnel_pow'), fill: num(T, 'swirl_fill'), lumAlpha: 1, side: THREE.FrontSide });
    const inner = this.mesh(this.A.g('wr_sphere'), mInner, 3), shell = this.mesh(this.A.g('wr_sphere'), mShell, 6), swirl = this.mesh(this.A.g('wr_sphere'), mSwirl, 7);
    // 第五轮：正常混合的金色球面层，给盾一个半透明的体积底色（加色层只在边缘亮，看起来是扁平圆环）
    const mBubble = fxMat({ color: vec(T, 'bubble_rgb'), blend: 'dark', fresnel: 0.8, fill: 0.55, side: THREE.FrontSide });
    fxTag('shield', { mShell, mInner, mSwirl, mBubble });
    const bubble = this.mesh(this.A.g('wr_sphere'), mBubble, 4); bubble.scale.setScalar(0.99);
    g.add(inner, bubble, shell, swirl); this.root.add(g);
    return { bubble, mBubble, g, shell, inner, swirl, mShell, mInner, mSwirl, u: null, buff: null, t0: 0, tPulse: -9, tEnd: -1, r: 1, cy: 0 };
  }
  private stepShields(W: World) {
    const T = this.tl.shield;
    // 新护盾：拉克丝 W（模拟 spells.ts on.shield → buff kind 'shield'、无 data），按「同队拉克丝 1.5 秒内放过 W」认
    for (const u of W.units) {
      if (u.kind !== 'champion' || !u.alive) continue;
      for (const b of u.buffs) {
        if (b.kind !== 'shield' || (b as any).data) continue;
        if (this.shields.some(s => s.buff === b)) continue;
        let lux = false; for (const [id, t] of this.lastWCast) { const o = W.units.find(x => x.id === id); if (o && o.team === u.team && this.time - t < 1.5) lux = true; }
        if (!lux || !this.host.visible(u)) continue;
        const prev = this.shields.find(s => s.u === u && s.tEnd < 0);
        if (prev) { prev.buff = b; prev.tPulse = this.time; this.L('shield:pulse', { u: u.id }); continue; } // 同一单位再次套盾 = 峰值脉冲
        const s = this.pools.shield.get() as ShieldInst; s.u = u; s.buff = b; s.t0 = this.time; s.tPulse = -9; s.tEnd = -1;
        const H = this.host.heightOf(u); const Hr = num(T, 'ref_h'); s.cy = Hr * num(T, 'center_over_h'); s.r = Hr * this.fk(u.x, this.host.ground(u.x, u.z) + s.cy, u.z) * num(T, 'radius_over_h') * num(T, 'screen_calib'); s.g.visible = true; this.shields.push(s);
        this.L('shield:on', { u: u.id, r: +s.r.toFixed(1), H: +H.toFixed(1) });
      }
    }
    const pin = num(T, 'popin_ms') / 1000, pulse = num(T, 'pulse_ms') / 1000, dis = num(T, 'dissolve_ms') / 1000;
    const popRGB = rgb255(vec(T, 'pop_rgb')), rimRGB = rgb255(vec(T, 'rim_rgb'));
    const rimPow = num(T, 'rim_fresnel_pow'), rimEdge = num(T, 'rim_edge_feather');
    for (let i = this.shields.length - 1; i >= 0; i--) {
      const s = this.shields[i]; const u = s.u!;
      if (s.tEnd < 0 && (!u.alive || !u.buffs.includes(s.buff as any))) { s.tEnd = this.time; this.L('shield:off', { u: u.id, held: +(this.time - s.t0).toFixed(3) }); }
      const t = this.time - s.t0; const kIn = smooth(t / pin) ** num(T, 'popin_pow'); // 官方 #259→#268：150ms 加速上升
      const pop = t < pin * 2 ? 1 - smooth(Math.abs(t - pin) / pin) : 0;          // 起势白闪：在 popin 末尾到峰
      const kp = this.time - s.tPulse < pulse ? 1 - smooth((this.time - s.tPulse) / pulse) : 0; // 峰值脉冲
      let erode = 0;
      if (s.tEnd >= 0) { const k = (this.time - s.tEnd) / dis; if (k >= 1) { this.pools.shield.put(s); this.shields.splice(i, 1); this.L('shield:free'); continue; } erode = 0.02 + 0.98 * k; }
      s.g.position.set(u.x, this.host.ground(u.x, u.z) + s.cy, u.z);
      const sc = s.r * (num(T, 'popin_scale0') + (1 - num(T, 'popin_scale0')) * kIn) * (1 + 0.06 * kp); s.g.scale.setScalar(sc);
      s.mShell.uniforms.uColor.value.copy(rimRGB).lerp(popRGB, Math.max(pop, kp));
      s.mShell.uniforms.uAlpha.value = Math.min(1.5, num(T, 'rim_alpha') * kIn * (1 + num(T, 'pop_gain') * Math.max(pop, kp)));
      s.mShell.uniforms.uFill.value = num(T, 'rim_fill') + num(T, 'pop_fill') * Math.max(pop, kp);
      s.mShell.uniforms.uFresnel.value = rimPow;
      s.mShell.uniforms.uRimEdge.value = rimEdge;
      s.mInner.uniforms.uAlpha.value = num(T, 'inner_alpha') * kIn;
      s.mBubble.uniforms.uAlpha.value = num(T, 'bubble_alpha') * kIn;
      s.mSwirl.uniforms.uAlpha.value = num(T, 'swirl_alpha') * kIn; s.mSwirl.uniforms.uUvXf.value.set(2, 1, t * num(T, 'swirl_speed'), t * 0.03); s.swirl.scale.setScalar(1.005);
      for (const m of [s.mShell, s.mInner, s.mSwirl, s.mBubble]) { m.uniforms.uErode.value = erode; m.uniforms.uNoiseRep.value = 3; m.uniforms.uEdgeColor.value.copy(rimRGB).multiplyScalar(erode > 0 ? 1.4 : 0); }
    }
  }

  // ================= 4. 艾希 R =================
  private mkTrail(): TrailInst {
    const T = this.tl.asheR; const n = TRAIL_N;
    const geo = new THREE.BufferGeometry(); const pos = new Float32Array(n * 2 * 3); const uv = new Float32Array(n * 2 * 2); const idx: number[] = [];
    for (let i = 0; i < n; i++) { uv[i * 4] = i / (n - 1); uv[i * 4 + 1] = 0; uv[i * 4 + 2] = i / (n - 1); uv[i * 4 + 3] = 1; if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
    const m = fxMat({ map: this.A.t('iceTrail'), color: vec(T, 'trail_rgb'), blend: 'add', trail: true, lumAlpha: 0.35 });
    const mU = fxMat({ color: vec(T, 'trail_dark_rgb'), blend: 'dark', trail: true });
    const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false;
    const under = new THREE.Mesh(geo, mU); under.frustumCulled = false; under.renderOrder = 4; under.visible = false; under.scale.set(1, 1, 1);
    this.root.add(under, mesh);
    return { h: 150, mesh, under, geo, pos, m, mU, pts: new Float32Array(n * 3), n: 0, head: 0, detachedAt: -1, alive: false };
  }
  private mkArrow(): ArrowInst {
    const T = this.tl.asheR;
    const mBody = fxMat({ map: this.A.t('ice'), color: vec(T, 'arrow_rgb'), blend: 'add', lumAlpha: 0.6 });
    const mGlow = fxMat({ map: this.A.t('glow'), color: vec(T, 'trail_rgb'), blend: 'add' });
    const g = new THREE.Group(); g.visible = false;
    const body = this.mesh(this.A.g('arrow'), mBody, 6), glow = this.mesh(QUAD, mGlow, 6); g.add(body, glow);
    // 第五轮：螺旋冰效。原版 Ashe_Base_R_mis 的发射器 WindTunnel / WindTunnel1（贴图 ashe_base_w_windswirl01，4 帧，绕前进方向 500°/s 旋转）在 wrfx 接管时被 champFx.skip 隐藏，这里用同一张 wad 贴图补回：
    // 每个螺旋 = 两片互相垂直、沿前进方向（局部 +X）的面片，整体绕 X 轴转（十字交叉保证从俯视镜头看总有一片朝向镜头）
    const mSpiral = fxMat({ map: this.A.t('windswirl'), color: vec(T, 'spiral_rgb'), blend: 'add', lumAlpha: num(T, 'spiral_lum_alpha') });
    const spiral: THREE.Mesh[] = [];
    for (let i = 0; i < Math.round(num(T, 'spiral_n')); i++) {
      const h = new THREE.Group(); const q1 = this.mesh(QUAD, mSpiral, 6), q2 = this.mesh(QUAD, mSpiral, 6);
      q2.rotation.x = Math.PI / 2; // 面片本身在 XY 平面、长轴沿局部 X；第二片绕 X 转 90° 成 XZ 平面
      h.add(q1, q2); g.add(h); spiral.push(h as unknown as THREE.Mesh);
    }
    this.root.add(g);
    return { spiral, mSpiral, lmx: 0, lmz: 0, g, body, glow, mBody, mGlow, trail: null, p: null, owner: null, born: 0, lx: 0, lz: 0, dx: 1, dz: 0 };
  }
  private mkBurst(): BurstInst {
    const T = this.tl.asheR; const A = this.A;
    const mFlash = fxMat({ map: A.t('glow'), color: vec(T, 'impact_rgb'), blend: 'add', depthTest: false });
    const mStar = fxMat({ map: A.t('star'), color: vec(T, 'muzzle_rgb'), blend: 'add', depthTest: false });
    const mFan = fxMat({ map: null, color: vec(T, 'impact_rgb'), blend: 'add' });
    const mRing = fxMat({ map: A.t('ring'), color: vec(T, 'impact_rgb'), blend: 'add', decal: true });
    const mFrost = fxMat({ map: A.t('frozen'), color: vec(T, 'frost_rgb'), blend: 'dark', decal: true, lumAlpha: 1 });
    const mPad = fxMat({ map: A.t('glow'), color: vec(T, 'impact_pad_rgb'), blend: 'dark', depthTest: false }); // 第四轮：命中爆光的冰蓝「正常混合」垫层，铺在加色闪光下面，把色相钉在冰蓝而不是叠成白
    fxTag('burst', { mFlash, mStar, mFan, mRing, mFrost, mPad });
    const g = new THREE.Group(); g.visible = false;
    const frost = this.mesh(QUAD, mFrost, 3), ring = this.mesh(QUAD, mRing, 4), pad = this.mesh(QUAD, mPad, 5), fan = this.mesh(A.g('wr_hitfan'), mFan, 6), flash = this.mesh(QUAD, mFlash, 7), star = this.mesh(QUAD, mStar, 7);
    frost.rotation.x = ring.rotation.x = -Math.PI / 2; g.add(frost, ring, pad, fan, flash, star); this.root.add(g);
    return { g, pad, mPad, flash, star, fan, ring, frost, mFlash, mStar, mFan, mRing, mFrost, t0: 0, kind: 'muzzle', dur: 0, size: 1 };
  }
  /** 第七轮：wrfx 接管的弹体（艾希 R）。riftVfx 的通用弹道丝带对它跳过——丝带的白色热芯（alpha 1.45×hot）盖在 wrfx 冰蓝拖尾中央，把青色掩膜切成两条边，量出来的拖尾宽只剩 0.25H */
  owns(p: Projectile) { return this.isAsheR(p); }
  /** 第九轮：艾希 R 命中——wrfx 自己画命中爆光，通用 RiftCombatFx 的伤害爆光（frost 调色板的白热核放射星 + 白闪 flash）会在命中点叠一层近白放射光，把命中颜色顶成 199,247,253。 */
  ownsHit(src: Unit | null | undefined, slot: string | undefined) { if (slot !== 'R' || !src || src.kind !== 'champion' || src.def?.id !== 'Ashe') return false; const t = this.lastRCast.get(src.id); return t !== undefined && this.time - t < 3.0; }
  private isAsheR(p: Projectile) { const o = p.owner; if (o.kind !== 'champion' || o.def?.id !== 'Ashe') return false; const t = this.lastRCast.get(o.id); return t !== undefined && this.time - t < 1.0 && p.width >= 100; }
  private spawnBurst(kind: 'muzzle' | 'impact', x: number, y: number, z: number, dx: number, dz: number, H: number) {
    const T = this.tl.asheR; const b = this.pools.burst.get() as BurstInst; b.kind = kind; b.t0 = this.time; b.g.visible = true;
    b.dur = (kind === 'muzzle' ? num(T, 'muzzle_ms') : num(T, 'impact_ms') + num(T, 'dissipate_ms')) / 1000;
    b.size = H * (kind === 'muzzle' ? num(T, 'muzzle_r_over_h') : num(T, 'impact_r_over_h'));
    b.g.position.set(x, y, z); b.g.rotation.set(0, Math.atan2(-dz, dx), 0); // hitfan 沿 +X，世界组 x 镜像：yaw = atan2(-dz, dx)
    b.fan.visible = b.ring.visible = b.frost.visible = b.pad.visible = kind === 'impact'; b.star.visible = true; b.flash.visible = true;
    if (kind === 'impact') { b.ring.position.y = -y + this.host.ground(x, z) + 2 - 0; b.frost.position.y = b.ring.position.y; }
    this.bursts.push(b); return b;
  }
  // 艾希 R 冰雾：沿弹道撒的冰霜烟（wad 贴图 ashe_base_r_smoke_trail），正常混合，横向散开 + 淡出。
  // 第三轮修马赛克：这张贴图的 RGB 到边缘都是白色、形状全在 alpha 里；之前 lumAlpha:1 把亮度当 alpha，等于把整块方形面片当实心薄纱铺出去（0.25× 缩小后就是方块锯齿）。必须 lumAlpha:0 用贴图自带 alpha。
  private mkMist(): MistInst {
    const T = this.tl.asheR; const mat = fxMat({ map: this.A.t('mist'), color: vec(T, 'mist_rgb'), blend: 'dark', lumAlpha: 0, mask: 0.55 });
    const m = this.mesh(QUAD, mat, 4); m.visible = false; this.root.add(m); return { m, mat, t0: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, size: 1, rot: 0 };
  }
  private _rs = 0x2545f491;
  private rnd() { this._rs = (Math.imul(this._rs, 1664525) + 1013904223) >>> 0; return this._rs / 4294967296; } // 表现层自己的确定性随机，不碰模拟 rng
  private spawnMist(x: number, y: number, z: number, dx: number, dz: number, H: number) {
    const T = this.tl.asheR; const k = this.pools.mist.get() as MistInst; const side = this.rnd() < 0.5 ? -1 : 1; const sp = H * num(T, 'mist_drift_over_h') * (0.4 + 0.6 * this.rnd());
    k.t0 = this.time; k.x = x; k.y = y; k.z = z; k.vx = -dz * side * sp; k.vz = dx * side * sp; k.size = H * num(T, 'mist_size_over_h') * (0.7 + 0.6 * this.rnd()); k.rot = this.rnd() * 6.283; k.m.visible = true; k.hit = false; k.mat.uniforms.uLumAlpha.value = 0; k.mat.uniforms.uMap.value = this.A.t('mist'); k.mat.uniforms.uColor.value.copy(rgb255(vec(T, 'mist_rgb'))); this.mists.push(k);
  }
  /** 第六轮：艾希 R 命中的体积霜雾。原版 Ashe_Base_R_tar 有 frost_smoke（common_smoke_02）、smoke（ashe_base_e_wispysmoke01）、flat_top2 / Frozen_Ground（common_frost_cloud_01），
   *  但 wrfx 接管时 champFx.skip 跳过了 Ashe_R_Tar，命中处只剩爆光。这里在命中点周围撒一团霜雾（wad 贴图 common_frost_cloud_01 / common_smoke_02），向外扩散、上飘、淡出。 */
  private spawnHitMist(x: number, y: number, z: number, H: number) {
    const T = this.tl.asheR; const n = num(T, 'hitmist_n');
    for (let j = 0; j < n; j++) {
      const k = this.pools.mist.get() as MistInst; const a = this.rnd() * 6.283; const rr = H * num(T, 'hitmist_spread_over_h') * this.rnd();
      const sp = H * num(T, 'hitmist_drift_over_h') * (0.5 + 0.5 * this.rnd());
      k.t0 = this.time; k.x = x + Math.cos(a) * rr; k.z = z + Math.sin(a) * rr; k.y = y + (this.rnd() - 0.3) * H * 0.5; k.vx = Math.cos(a) * sp; k.vz = Math.sin(a) * sp;
      k.size = H * num(T, 'hitmist_size_over_h') * (0.7 + 0.6 * this.rnd()); k.rot = this.rnd() * 6.283; k.hit = true; k.m.visible = true;
      const tex = this.A.t('frostcloud'); if (tex) k.mat.uniforms.uMap.value = tex; k.mat.uniforms.uLumAlpha.value = 1; // common_frost_cloud_01 的 alpha 全为 255，形状在亮度里
      k.mat.uniforms.uColor.value.copy(rgb255(vec(T, 'hitmist_rgb'))); this.mists.push(k);
    }
    this.L('asheR:hitmist', { n });
  }
  private stepMist() {
    const T = this.tl.asheR; const life = num(T, 'mist_ms') / 1000; const cam = this.host.camera;
    for (let i = this.mists.length - 1; i >= 0; i--) {
      const k = this.mists[i]; const t = this.time - k.t0; const lf = k.hit ? num(T, 'hitmist_ms') / 1000 : life; const f = t / lf; if (f >= 1) { this.pools.mist.put(k); this.mists.splice(i, 1); continue; }
      k.m.position.set(k.x + k.vx * t, k.y + 10 * t, k.z + k.vz * t); k.m.scale.setScalar(k.size * (1 + 0.9 * f)); billboard(k.m, cam, null);
      k.mat.uniforms.uRot.value = k.rot + f * 0.6; k.mat.uniforms.uAlpha.value = num(T, k.hit ? 'hitmist_alpha' : 'mist_alpha') * smooth(f / 0.12) * (1 - f) ** 1.5;
    }
  }
  // 塔核爆炸：深蓝冲击波（wad pulsering 贴图，两层）+ 闪光 + 碎片（Blender wr_shard.glb）
  private mkBoom(): BoomInst {
    const T = this.tl.turret; const A = this.A;
    const mShock = fxMat({ map: A.t('pulse'), color: vec(T, 'boom_rgb'), blend: 'add', decal: true }); const mShock2 = fxMat({ map: A.t('ring'), color: vec(T, 'boom_rgb2'), blend: 'add', decal: true });
    const mUnder = fxMat({ map: A.t('glow'), color: vec(T, 'boom_dark_rgb'), blend: 'dark', decal: true }); const mFlash = fxMat({ map: A.t('glow'), color: vec(T, 'boom_rgb2'), blend: 'add', depthTest: false });
    const mShard = fxMat({ map: A.t('ice'), color: vec(T, 'boom_rgb2'), blend: 'add', fresnel: num(T, 'debris_fresnel'), fill: num(T, 'debris_fill'), lumAlpha: 1 });
    // 第六轮：三角形碎片再叠一层 wad 碎石贴图（Shatter_03 的 Rubble 用 aurelionsol_skin11_r_rocks_2x2），正常混合、保留三角形剪影，让碎片有石头纹理而不是纯白
    const mShardTex = fxMat({ map: A.t('trock'), color: vec(T, 'debris_rgb'), blend: 'dark', lumAlpha: 0, texCol: 1 }); // 第七轮：texCol=1 让碎石贴图的明暗进颜色（原来只用贴图 alpha，颜色是平色，所以「纹理没显出来」）
    // 第六轮：塔爆烟尘（wad Shatter_03_Left/Right：DarkDustring = turret_skin28_smoke_01 普通混合；LightBlueDust = turret_skin28_shield_ice_smoke）
    const mDust = fxMat({ map: A.t('tdust'), color: vec(T, 'dust_rgb'), blend: 'dark', lumAlpha: 0, texCol: 1, mask: num(T, 'dust_mask') });
    const mDust2 = fxMat({ map: A.t('ticedust'), color: vec(T, 'dust2_rgb'), blend: 'dark', lumAlpha: 0, texCol: 1, mask: num(T, 'dust_mask') });
    const g = new THREE.Group(); g.visible = false;
    const under = this.mesh(QUAD, mUnder, 3), shock = this.mesh(QUAD, mShock, 4), shock2 = this.mesh(QUAD, mShock2, 4), flash = this.mesh(QUAD, mFlash, 7);
    under.rotation.x = shock.rotation.x = shock2.rotation.x = -Math.PI / 2; g.add(under, shock, shock2, flash);
    const n = num(T, 'debris_n'); const shards: THREE.Mesh[] = []; const shardTex: THREE.Mesh[] = []; for (let i = 0; i < n; i++) { const sm = this.mesh(BOOM_SHARD_GEO, mShard, 6); g.add(sm); shards.push(sm); const st = this.mesh(BOOM_SHARD_GEO, mShardTex, 6); st.scale.setScalar(0.96); sm.add(st); shardTex.push(st); }
    const dust: THREE.Mesh[] = []; const dn = num(T, 'dust_n'); for (let i = 0; i < dn; i++) { const dm = this.mesh(ATLAS_CELLS[i % 4], i % 3 === 2 ? mDust2 : mDust, 5); g.add(dm); dust.push(dm); } // 第五轮：wr_shard.glb 是 6 顶点八面体，剪影是菱形/四边形（第四轮剩下的蓝白方块状碎片）；换成背靠背不规则三角形
    this.root.add(g); return { g, shock, shock2, under, flash, shards, shardTex, dust, mShardTex, mDust, mDust2, mShock, mShock2, mUnder, mFlash, mShard, vel: new Float32Array(n * 3), spin: new Float32Array(n * 3), t0: 0, H: 1, gy: 0 };
  }
  private spawnBoom(x: number, y: number, z: number, H: number, gy: number) {
    const T = this.tl.turret; const b = this.pools.boom.get() as BoomInst; b.t0 = this.time; b.H = H; b.gy = gy; b.g.position.set(x, y, z); b.g.visible = true;
    const sp = H * num(T, 'debris_speed_over_h');
    for (let i = 0; i < b.shards.length; i++) { const a = this.rnd() * 6.283, e = 0.35 + this.rnd() * 0.9, v = sp * (0.6 + 0.6 * this.rnd()); b.vel[i * 3] = Math.cos(a) * Math.cos(e) * v; b.vel[i * 3 + 1] = Math.sin(e) * v; b.vel[i * 3 + 2] = Math.sin(a) * Math.cos(e) * v; for (let j = 0; j < 3; j++) b.spin[i * 3 + j] = (this.rnd() - 0.5) * 12; b.shards[i].visible = true; b.shards[i].position.set(0, 0, 0); }
    this.booms.push(b); this.L('core:boom', { H: +H.toFixed(1) });
  }
  private stepBooms() {
    const T = this.tl.turret; const dur = num(T, 'boom_ms') / 1000, dd = num(T, 'debris_ms') / 1000, R = num(T, 'boom_r_over_h'), cam = this.host.camera; const G = num(T, 'debris_gravity_over_h');
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i]; const t = this.time - b.t0; if (t >= Math.max(dur, dd, num(T, 'dust_ms') / 1000)) { this.pools.boom.put(b); this.booms.splice(i, 1); this.L('core:boomFree'); continue; }
      const k = clamp01(t / dur); const ease = 1 - (1 - k) ** 3; const H = b.H; const lift = b.gy - b.g.position.y + 2;
      for (const m of [b.shock, b.shock2, b.under]) m.position.y = lift;
      b.shock.scale.setScalar(H * R * 2 * (0.15 + 0.85 * ease)); b.shock2.scale.setScalar(H * R * 1.4 * (0.1 + 0.9 * ease)); b.under.scale.setScalar(H * R * 2.2);
      b.mShock.uniforms.uAlpha.value = num(T, 'boom_alpha') * (1 - k) ** 1.2; b.mShock2.uniforms.uAlpha.value = num(T, 'boom_alpha') * 0.8 * (1 - k) ** 2; b.mUnder.uniforms.uAlpha.value = num(T, 'boom_dark_alpha') * (1 - k);
      const kf = clamp01(t / 0.12); b.flash.scale.setScalar(H * num(T, 'boom_flash_over_h') * (0.5 + 0.5 * kf)); billboard(b.flash, cam, null); b.mFlash.uniforms.uAlpha.value = t < 0.12 ? kf : Math.max(0, 1 - (t - 0.12) / 0.3);
      const kd = clamp01(t / dd); const er = kd > 0.55 ? (kd - 0.55) / 0.45 : 0; const sz = H * num(T, 'debris_size_over_h');
      for (let j = 0; j < b.shards.length; j++) { const sm = b.shards[j]; let py = b.vel[j * 3 + 1] * t - 0.5 * G * H * t * t; const floor = lift; if (py < floor) py = floor; sm.position.set(b.vel[j * 3] * t, py, b.vel[j * 3 + 2] * t); sm.rotation.set(b.spin[j * 3] * t, b.spin[j * 3 + 1] * t, b.spin[j * 3 + 2] * t); sm.scale.setScalar(sz * (0.6 + 0.4 * ((j * 37) % 10) / 10)); }
      const dbgNoDebris = typeof location !== 'undefined' && /[?&]wrdebris=off/.test(location.search) ? 0 : 1; // 调试开关：?wrdebris=off 隐藏碎片层（定位白/黄三角用）
      b.mShard.uniforms.uAlpha.value = num(T, 'debris_alpha') * (1 - kd * 0.5) * dbgNoDebris;
      b.mShardTex.uniforms.uAlpha.value = num(T, 'debris_tex_alpha') * (1 - kd) * (1 - er) * dbgNoDebris;
      { // 第六轮：烟尘团从爆心向外扩散、上升、变大、淡出（灰色普通混合烟 + 少量淡蓝冰尘）
        const dl = num(T, 'dust_ms') / 1000; const kdust = clamp01(t / dl); const gy2 = b.gy - b.g.position.y;
        for (let j = 0; j < b.dust.length; j++) { const dm = b.dust[j]; const a = (j / b.dust.length) * 6.283 + 0.7; const rr = H * num(T, 'dust_spread_over_h') * (0.25 + 0.75 * (1 - (1 - kdust) ** 2)) * (0.6 + 0.4 * ((j * 7) % 5) / 5);
          dm.position.set(Math.cos(a) * rr, gy2 + H * (0.25 + num(T, 'dust_rise_over_h') * kdust) + ((j * 13) % 7) / 7 * H * 0.3, Math.sin(a) * rr);
          dm.scale.setScalar(H * num(T, 'dust_size_over_h') * (0.6 + 1.1 * kdust) * (0.8 + 0.4 * ((j * 3) % 4) / 4)); billboard(dm, cam, null); dm.rotateZ(j * 1.7 + kdust * 0.4); }
        const da = smooth(kdust / 0.08) * (1 - kdust) ** 1.2;
        b.mDust.uniforms.uAlpha.value = num(T, 'dust_alpha') * da; b.mDust2.uniforms.uAlpha.value = num(T, 'dust2_alpha') * da;
      } b.mShard.uniforms.uErode.value = er; b.mShard.uniforms.uEdgeColor.value.copy(b.mShard.uniforms.uColor.value).multiplyScalar(er > 0 ? 1.4 : 0);
    }
  }
  private stepAshe(W: World) {
    const T = this.tl.asheR; const cam = this.host.camera;
    // 新弹体：同帧出现 = 脱手帧；枪口闪光在同一帧生成（误差 = 第一次看到时弹体已飞过的时间）
    for (const p of W.projectiles) {
      if (!p.alive || this.seenProj.has(p.id)) continue; this.seenProj.add(p.id);
      if (!this.isAsheR(p)) continue;
      const a = this.pools.arrow.get() as ArrowInst; a.p = p; a.owner = p.owner; a.born = this.time - p.travelled / Math.max(1, p.speed); a.lx = p.x; a.lz = p.z; a.lmx = p.x - p.dx / (Math.hypot(p.dx, p.dz) || 1) * p.travelled; a.lmz = p.z - p.dz / (Math.hypot(p.dx, p.dz) || 1) * p.travelled; const l = Math.hypot(p.dx, p.dz) || 1; a.dx = p.dx / l; a.dz = p.dz / l; a.g.visible = true;
      const tr = this.pools.trail.get() as TrailInst; tr.alive = true; tr.n = 0; tr.head = 0; tr.detachedAt = -1; tr.h = (this.host.heightOf(p.owner) || 150) * this.fk(p.x, this.host.ground(p.x, p.z) + num(T, 'height'), p.z); tr.mesh.visible = tr.under.visible = true; a.trail = tr; this.trails.push(tr);
      this.arrows.push(a);
      const hy = this.host.ground(p.x, p.z) + num(T, 'height'); const H = (this.host.heightOf(p.owner) || 150) * this.fk(p.x, hy, p.z);
      this.spawnBurst('muzzle', p.x - a.dx * p.travelled, hy, p.z - a.dz * p.travelled, a.dx, a.dz, H); // 回推到出生点（手部），弹体本帧已飞出 travelled
      this.L('asheR:release', { p: p.id, birth: +a.born.toFixed(4), flashAt: this.time, firstSeenFrame: this.frame, flashFrame: this.frame, errFrames: 0, simSubstepMs: +((this.time - a.born) * 1000).toFixed(2) }); // 闪光与弹体首次可见是同一渲染帧
    }
    // 飞行 / 命中
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i]; const p = a.p!; const H = a.trail ? a.trail.h : (this.host.heightOf(a.owner!) || 150) * 0.5;
      if (p.alive && W.projectiles.includes(p)) { a.lx = p.x; a.lz = p.z; const l = Math.hypot(p.dx, p.dz) || 1; a.dx = p.dx / l; a.dz = p.dz / l; }
      const y = this.host.ground(a.lx, a.lz) + num(T, 'height');
      const gone = !p.alive || !W.projectiles.includes(p);
      if (!gone) {
        a.g.position.set(a.lx, y, a.lz); a.g.rotation.set(0, Math.atan2(-a.dz, a.dx), 0);
        const bb = a.body.geometry.boundingBox; const len = bb ? Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1) : 1;
        a.body.scale.setScalar(H * num(T, 'arrow_len_over_h') / len); a.body.rotation.set(0, bb && (bb.max.z - bb.min.z) > (bb.max.x - bb.min.x) ? Math.PI / 2 : 0, 0);
        a.glow.scale.setScalar(H * num(T, 'head_glow_over_h')); billboard(a.glow, cam, a.g.quaternion);
        a.mBody.uniforms.uAlpha.value = num(T, 'arrow_alpha'); a.mGlow.uniforms.uAlpha.value = num(T, 'head_glow_alpha');
        { // 第五轮：螺旋冰效跟随弹头，沿弹道向后排开并绕前进轴旋转
          const age = this.time - a.born; const L = H * num(T, 'spiral_len_over_h'), Wd = H * num(T, 'spiral_w_over_h'); const spin = num(T, 'spiral_deg_per_s') * Math.PI / 180;
          a.mSpiral.uniforms.uAlpha.value = num(T, 'spiral_alpha') * smooth(age / 0.08);
          a.spiral.forEach((h, j) => { const f = (j + 0.5) / a.spiral.length; h.position.set(-L * f, 0, 0); h.scale.set(L / a.spiral.length * 1.3, Wd * (1 - 0.35 * f), Wd * (1 - 0.35 * f)); h.rotation.x = age * spin + j * 1.3; });
        }
        if (a.trail) this.pushTrail(a.trail, a.lx, y, a.lz);
        if (!this.quiet) { const step = H * num(T, 'mist_step_over_h'); const d = Math.hypot(a.lx - a.lmx, a.lz - a.lmz); if (d >= step) { const n = Math.min(4, Math.floor(d / step)); for (let q = 1; q <= n; q++) { const f = q / n; this.spawnMist(a.lmx + (a.lx - a.lmx) * f, y, a.lmz + (a.lz - a.lmz) * f, a.dx, a.dz, H); } a.lmx = a.lx; a.lmz = a.lz; } }
      } else {
        // 命中 / 到头：弹头立即隐藏；拖尾解绑独立淡出；受击特效按入射方向；目标受击闪白
        const d = this.lastDmg.get(a.owner!.id); const hit = d && this.time - d.t < 0.2 && d.t >= a.born - 1e-6 ? d : undefined; if (hit) this.lastDmg.delete(a.owner!.id);
        a.g.visible = false;
        if (a.trail) { a.trail.detachedAt = this.time; a.trail = null; }
        if (hit) {
          const tu = hit.u; const Hw = this.host.heightOf(tu) || 150; const iy = this.host.ground(tu.x, tu.z) + Hw * num(T, 'impact_y_over_h'); const Ht = Hw * this.fk(tu.x, iy, tu.z);
          this.spawnBurst('impact', tu.x, iy, tu.z, a.dx, a.dz, Ht); this.spawnHitMist(tu.x, iy, tu.z, Ht);
          this.hit.color.copy(rgb255(vec(T, 'hitflash_rgb'))); const ok = this.hit.trigger(tu, this.host.meshOf(tu), this.time, num(T, 'hitflash_ms') / 1000);
          this.L('asheR:hit', { p: p.id, u: tu.id, dir: [+a.dx.toFixed(4), +a.dz.toFixed(4)], headHidden: this.time, flash: ok });
        } else this.L('asheR:end', { p: p.id });
        this.pools.arrow.put(a); this.arrows.splice(i, 1);
      }
    }
    // 脱手即命中：目标贴脸（实测 ≤ 200 单位）时弹体在出生的同一模拟步里就撞上，W.projectiles 里从没出现过（tools/sim/ashe_r_probe.ts：80 / 200 单位的 R 在 t=0.267 同步出生同步命中）。
    // 这种情况只有伤害事件可用：按「施法者 → 目标」合成一次枪口闪光 + 受击特效，标 synth:true（不做飞行 / 拖尾，飞行时间 < 1 个模拟步）
    for (const [oid, d] of this.lastDmg) {
      if (this.time - d.t > 1.0) { this.lastDmg.delete(oid); continue; }
      if (this.time - d.t > 1e-4) continue;
      const rc = this.lastRCast.get(oid); if (rc === undefined || this.time - rc > 1.0) continue;
      if (this.arrows.some(a => a.owner && a.owner.id === oid && a.p && a.p.alive)) continue;
      this.lastDmg.delete(oid);
      const o = d.o, tu = d.u; const dx0 = tu.x - o.x, dz0 = tu.z - o.z; const l0 = Math.hypot(dx0, dz0) || 1; const dx = dx0 / l0, dz = dz0 / l0;
      const hy = this.host.ground(o.x, o.z) + num(T, 'height'); const H = (this.host.heightOf(o) || 150) * this.fk(o.x, hy, o.z);
      this.spawnBurst('muzzle', o.x, hy, o.z, dx, dz, H);
      this.L('asheR:release', { p: -1, synth: true, birth: +this.time.toFixed(4), flashAt: this.time, firstSeenFrame: this.frame, flashFrame: this.frame, errFrames: 0 });
      const Hw = this.host.heightOf(tu) || 150; const iy = this.host.ground(tu.x, tu.z) + Hw * num(T, 'impact_y_over_h'); const Ht = Hw * this.fk(tu.x, iy, tu.z);
      this.spawnBurst('impact', tu.x, iy, tu.z, dx, dz, Ht); this.spawnHitMist(tu.x, iy, tu.z, Ht);
      this.hit.color.copy(rgb255(vec(T, 'hitflash_rgb'))); const ok = this.hit.trigger(tu, this.host.meshOf(tu), this.time, num(T, 'hitflash_ms') / 1000);
      this.L('asheR:hit', { p: -1, synth: true, u: tu.id, dir: [+dx.toFixed(4), +dz.toFixed(4)], headHidden: this.time, flash: ok });
    }
    // 拖尾
    const fade = num(T, 'trail_fade_ms') / 1000; const w = num(T, 'trail_w_over_h');
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i]; let k = 1;
      if (tr.detachedAt >= 0) { const f = (this.time - tr.detachedAt) / fade; if (f >= 1) { this.L('asheR:trailGone', { after: +((this.time - tr.detachedAt) * 1000).toFixed(1) }); this.pools.trail.put(tr); this.trails.splice(i, 1); continue; } k = 1 - f; }
      this.buildTrail(tr, tr.h * w * num(T, 'trail_geo_calib'));
      tr.m.uniforms.uTrailSoft.value = num(T, 'trail_soft'); tr.mU.uniforms.uTrailSoft.value = num(T, 'trail_soft'); tr.m.uniforms.uAlpha.value = num(T, 'trail_alpha') * (tr.detachedAt >= 0 ? 1 : 1); tr.mU.uniforms.uAlpha.value = num(T, 'trail_dark_alpha');
      const er = tr.detachedAt >= 0 ? 0.02 + 0.98 * (1 - k) : 0; tr.m.uniforms.uErode.value = er; tr.mU.uniforms.uErode.value = er; tr.m.uniforms.uNoiseRep.value = 4; tr.m.uniforms.uNoiseOff.value.set(this.time * 0.7, 0);
      if (tr.detachedAt >= 0 && !this.quiet) this.L('asheR:trailFade', { k: +k.toFixed(3) });
    }
    // 闪光 / 受击
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]; const t = this.time - b.t0; if (t >= b.dur) { this.pools.burst.put(b); this.bursts.splice(i, 1); continue; }
      const face = (m: THREE.Mesh) => billboard(m, cam, b.g.quaternion);
      if (b.kind === 'muzzle') {
        const cv = vec(T, 'muzzle_curve'); const k = lerpCurve(cv.map((_, j) => j / (cv.length - 1)), cv, t / b.dur);
        b.flash.scale.setScalar(b.size * 2 * num(T, 'muzzle_quad_calib')); b.star.scale.setScalar(b.size * 2.6 * num(T, 'muzzle_quad_calib')); face(b.flash); face(b.star);
        b.mFlash.uniforms.uAlpha.value = k * num(T, 'muzzle_alpha'); b.mStar.uniforms.uAlpha.value = k;
        b.mFlash.uniforms.uColor.value.copy(rgb255(vec(T, 'muzzle_rgb'))); b.mStar.uniforms.uColor.value.copy(rgb255(vec(T, 'muzzle_rgb')));
      } else {
        const ti = num(T, 'impact_ms') / 1000; const cv = vec(T, 'impact_curve'); const kI = t < ti ? lerpCurve(cv.map((_, j) => j / (cv.length - 1)), cv, t / ti) : cv[cv.length - 1];
        const kd = t < ti ? 0 : (t - ti) / (b.dur - ti); const er = kd > 0 ? 0.02 + 0.98 * kd ** 1.6 : 0; // 官方 #433→#456 前慢后快
        b.mFlash.uniforms.uColor.value.copy(rgb255(vec(T, 'impact_rgb'))); b.mStar.uniforms.uColor.value.copy(rgb255(vec(T, 'impact_star_rgb'))); // 第三轮：burst 是池化的，muzzle 用过会把闪光色留成近白，命中爆光因此偏白，这里每次显式重设
        const qc = num(T, 'impact_quad_calib'); b.flash.scale.setScalar(b.size * 2 * qc * (0.6 + 0.4 * smooth(t / ti))); b.star.scale.setScalar(b.size * 1.6 * qc); face(b.flash); face(b.star);
        b.fan.scale.setScalar(b.size * qc * 0.6 * (0.6 + 0.6 * smooth(t / ti)));
        b.ring.scale.setScalar(b.size * 2 * (0.3 + 0.9 * smooth(t / ti)) * num(T, 'impact_ring_calib')); b.frost.scale.setScalar(b.size * 2.2);
        b.mFlash.uniforms.uAlpha.value = kI * num(T, 'impact_alpha') * num(T, 'impact_add_gain'); b.mStar.uniforms.uAlpha.value = kI * 0.8 * num(T, 'impact_add_gain'); b.mFan.uniforms.uAlpha.value = (kd > 0 ? 1 : kI) * num(T, 'fan_alpha') * num(T, 'impact_fan_gain');
        b.pad.scale.setScalar(b.size * 2 * qc * num(T, 'impact_pad_scale') * (0.6 + 0.4 * smooth(t / ti))); face(b.pad);
        b.mPad.uniforms.uAlpha.value = (kd > 0 ? 1 : kI) * num(T, 'impact_pad_alpha') * (1 - kd);
        b.mRing.uniforms.uAlpha.value = (1 - smooth(t / b.dur)) * num(T, 'ring_alpha'); b.mFrost.uniforms.uAlpha.value = num(T, 'frost_alpha') * smooth(t / 0.05);
        for (const m of [b.mFlash, b.mStar, b.mFan, b.mFrost, b.mPad]) { m.uniforms.uErode.value = er; m.uniforms.uEdgeColor.value.copy(b.mFlash.uniforms.uColor.value).multiplyScalar(er > 0 ? 1.2 : 0); }
      }
    }
  }
  private pushTrail(tr: TrailInst, x: number, y: number, z: number) {
    const n = TRAIL_N; const P = tr.pts;
    if (tr.n > 0) { const j = ((tr.head - 1 + n) % n) * 3; if (Math.hypot(P[j] - x, P[j + 2] - z) < 4) { P[j] = x; P[j + 1] = y; P[j + 2] = z; return; } }
    const j = tr.head * 3; P[j] = x; P[j + 1] = y; P[j + 2] = z; tr.head = (tr.head + 1) % n; if (tr.n < n) tr.n++;
  }
  private buildTrail(tr: TrailInst, width: number) {
    const T = this.tl.asheR; const n = TRAIL_N; const P = tr.pts; const pos = tr.pos; const maxLen = tr.h * num(T, 'trail_len_over_h') * num(T, 'trail_len_calib');
    // 从头往尾按长度截断（拖尾可见长度 = 官方量出的 trail_len_over_h × 身高）
    let acc = 0; let px = 0, py = 0, pz = 0; let ok = 0;
    for (let i = 0; i < n; i++) {
      const src = i < tr.n ? ((tr.head - 1 - i + n * 2) % n) * 3 : -1;
      let x: number, y: number, z: number; if (src >= 0) { x = P[src]; y = P[src + 1]; z = P[src + 2]; } else { x = px; y = py; z = pz; }
      if (i > 0) { acc += Math.hypot(x - px, z - pz); if (acc > maxLen) { const over = acc - maxLen; const l = Math.hypot(x - px, z - pz) || 1; x -= (x - px) * over / l; z -= (z - pz) * over / l; acc = maxLen; } }
      if (acc >= maxLen && i > 0 && ok) { x = px; y = py; z = pz; } else ok = 1;
      let dx = 1, dz = 0; if (i > 0) { dx = px - x; dz = pz - z; } else if (tr.n > 1) { const s = ((tr.head - 2 + n) % n) * 3; dx = x - P[s]; dz = z - P[s + 2]; }
      const l = Math.hypot(dx, dz) || 1; const nx = -dz / l * width * 0.5, nz = dx / l * width * 0.5;
      const k = (n - 1 - i); const o = k * 6; // uv.x：尾 0 → 头 1
      pos[o] = x + nx; pos[o + 1] = y; pos[o + 2] = z + nz; pos[o + 3] = x - nx; pos[o + 4] = y; pos[o + 5] = z - nz;
      px = x; py = y; pz = z;
    }
    (tr.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  // ================= 接线 =================
  onEvent(e: GameEvent, W: World) {
    this.time = W.time;
    if (e.t === 'recall') this.onRecall(e);
    else if (e.t === 'anim' && e.u.kind === 'champion') {
      if (e.clip === 'R' && e.u.def?.id === 'Ashe') { this.lastRCast.set(e.u.id, W.time); this.L('asheR:cast', { u: e.u.id }); }
      if (e.clip === 'W' && e.u.def?.id === 'Lux') { this.lastWCast.set(e.u.id, W.time); this.L('luxW:cast', { u: e.u.id }); }
    } else if (e.t === 'damage' && e.src && !e.atk && e.src.kind === 'champion' && e.src.def?.id === 'Ashe' && (e.slot === 'R' || e.slot === undefined)) { this.lastDmg.set(e.src.id, { u: e.u, t: W.time, o: e.src }); // processEvents 末尾会清空 W.events，命中只能在这里记
    } else if (e.t === 'anim' && e.u.kind === 'turret' && e.clip === 'attack') { const c = this.cores.get(e.u.id); if (c) { c.tAtk = W.time; this.L('core:atk', { u: e.u.id }); } }
  }
  /** 每个模拟步调一次（processEvents 末尾）：低帧率时弹体可能在两个渲染帧之间出生又命中，只在渲染帧里扫会漏掉脱手 / 命中（E2E 第 1 轮 20 发只见 2 发）。这里只做弹体逻辑，不记 trailFade 日志 */
  onStep(W: World) { this.time = W.time; this.quiet = true; try { this.reconcileRecalls(W); this.stepAshe(W); } finally { this.quiet = false; } }
  private quiet = false;
  update(W: World) {
    this.time = W.time; this.frame++;
    if (this.A.g('wr_crystal')) this.stepCores(W);
    this.stepRecall(W); this.stepArrive(); this.stepShields(W); this.stepAshe(W); this.stepMist(); this.stepBooms();
    this.hit.update(this.time, (id, v) => this.L('hitflash', { u: id, v: +v.toFixed(3) }));
    if (this.seenProj.size > 4096) { const alive = new Set(W.projectiles.map(p => p.id)); for (const id of this.seenProj) if (!alive.has(id)) this.seenProj.delete(id); }
  }
  stats() {
    const p: Record<string, unknown> = {}; for (const [k, v] of Object.entries(this.pools)) p[k] = v.stats();
    return { pools: p, live: { recall: this.recalls.length, cores: this.cores.size, shields: this.shields.length, arrows: this.arrows.length, trails: this.trails.length, bursts: this.bursts.length, mists: this.mists.length, booms: this.booms.length, arrives: this.arrives.length, hitflash: this.hit.active }, hitflashCreated: this.hit.created, tex: this.A.texLog, texLoaded: [...this.A.tex.keys()] };
  }
  /** QA：所有贴地层材质是否都开了 polygonOffset */
  decalAudit() { const out: { name: string; decal: boolean; polygonOffset: boolean; factor: number; units: number }[] = []; this.root.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && m.userData?.wrfx?.decal) out.push({ name: o.name || o.parent?.name || '?', decal: true, polygonOffset: m.polygonOffset, factor: m.polygonOffsetFactor, units: m.polygonOffsetUnits }); }); return out; }
  clear() { for (const r of this.recalls.splice(0)) this.pools.recall.put(r); for (const s of this.shields.splice(0)) this.pools.shield.put(s); for (const a of this.arrows.splice(0)) this.pools.arrow.put(a); for (const t of this.trails.splice(0)) this.pools.trail.put(t); for (const b of this.bursts.splice(0)) this.pools.burst.put(b); for (const k of this.mists.splice(0)) this.pools.mist.put(k); for (const b of this.booms.splice(0)) this.pools.boom.put(b); for (const a of this.arrives.splice(0)) this.pools.arrive.put(a); for (const [id, c] of this.cores) { this.pools.core.put(c); this.cores.delete(id); } this.hit.clear(); this.log.length = 0; this.lastRCast.clear(); this.lastWCast.clear(); this.lastDmg.clear(); this.seenProj.clear(); }
}
void cloneMat;
