import * as THREE from 'three';
import { evictUnit, loadTexture, loadUnit, type LoadedUnit } from '../assets/loader';
import type { ClipData, LogicalClip } from '../assets/model';
import { toThreeTexture } from './textures';
import { MatTable } from './matTable'; // r3 leakfix 候选 2
import { FOG, NAV_OVERLAY } from './mapView';

/**
 * 审查 audit_1 A-P1-2 / A-P1-5（只峡谷：gameApp 设 UnitView.riftLook = true；大乱斗 / 查看器 false → 材质、shader、缓存键与原来逐字相同）。
 * 单位材质 onBeforeCompile 注入：① 视角相关 Fresnel 边缘光 × 受光遮罩（主光 directionalLights[0] 的 N·L，受光侧才亮）；
 * ② 迷雾压暗：按片元世界 XZ 采样 FOG.fogTex（与地图同一组 uniform 对象 + fogSize），rgb *= mix(1, mix(0.45, 1, v), fogK)。
 * 强度按「外观类」分：英雄边缘光最强、小兵次之、建筑很弱、道具 0；迷雾只压建筑 / 道具（英雄小兵进迷雾整个隐藏，不需要）。
 * 数值是自己定的（非 wad 读数，原版没有对应参数），待截图 A/B。所有打了补丁的材质同一段代码 → 只多 1 个 program，不每帧重编译。
 */
export type UnitLook = 'hero' | 'minion' | 'building' | 'prop';
export const UNIT_LOOK = {
  rimColor: new THREE.Color(0.72, 0.84, 1.0),
  k: { hero: { rim: 0.22, fog: 0 }, minion: { rim: 0.12, fog: 0 }, building: { rim: 0.05, fog: 1 }, prop: { rim: 0, fog: 1 } } as Record<UnitLook, { rim: number; fog: number }>,
  /** A-P1-1 金身：原版没有可用的金身材质素材，按审查建议的颜色（非 wad 读数） */
  stasis: { color: 0xffd27a, emissive: 0x5a3c00, rim: 0.35, rimColor: new THREE.Color(1.0, 0.85, 0.45) },
};
const LOOK_UNI = { uLookFogTex: FOG.fogTex, uLookFogOn: FOG.fogOn, uLookNavMin: NAV_OVERLAY.navMin, uLookFogSize: FOG.fogSize };
function patchLook(m: THREE.MeshLambertMaterial, rim: number, fog: number, rimColor: THREE.Color) {
  const own = { uLookRimK: { value: rim }, uLookFogK: { value: fog }, uLookRimColor: { value: rimColor } };
  m.userData.look = own;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, LOOK_UNI, own);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLookXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  { vec4 lw = modelMatrix * vec4(transformed, 1.0); vLookXZ = vec2(-lw.x, lw.z); }'); // three X = -LoL X
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLookXZ;\nuniform float uLookRimK; uniform float uLookFogK; uniform vec3 uLookRimColor;\nuniform sampler2D uLookFogTex; uniform float uLookFogOn; uniform vec2 uLookNavMin; uniform vec2 uLookFogSize;')
      .replace('#include <dithering_fragment>', `{
    float lookFr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
    #if NUM_DIR_LIGHTS > 0
    float lookM = smoothstep(-0.2, 0.6, dot(normal, directionalLights[0].direction));
    #else
    float lookM = 1.0;
    #endif
    gl_FragColor.rgb += uLookRimColor * (lookFr * mix(0.35, 1.0, lookM) * uLookRimK);
    if (uLookFogK > 0.0 && uLookFogOn > 0.0) { float lv = texture2D(uLookFogTex, clamp((vLookXZ - uLookNavMin) / uLookFogSize, 0.0, 1.0)).r; gl_FragColor.rgb *= mix(1.0, mix(0.45, 1.0, lv), uLookFogK * uLookFogOn); }
  }
  #include <dithering_fragment>`);
  };
  m.customProgramCacheKey = () => 'unitLook1';
  return m;
}
/**
 * 审查复测 M-5（1672052 测试报告）：非单位材质（MeshBasic 之类，例如峡谷防御塔底座的镀层金片 / 堡垒金环，riftObjFx.ts）按与 patchLook 完全相同的口径受雾压暗：
 * 片元世界 XZ（three X = -LoL X）按 FOG.fogSize 采样共享 FOG.fogTex，rgb *= mix(1, mix(0.45, 1, v), k × fogOn)。与上面 building 外观（fog k = 1）同一组 uniform 对象、同一个公式 →
 * 迷雾里塔身和底座金片一起压暗。fogOn = 0（大乱斗 / 关迷雾）时整段乘 1，像素不变。所有打了这个补丁的材质共用一个 program（customProgramCacheKey 'fogDim1'）。
 */
export function patchFogDim<T extends THREE.Material>(m: T, k = 1): T {
  const own = { uLookFogK: { value: k } };
  m.userData.fogDim = own;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, LOOK_UNI, own);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLookXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  { vec4 lw = modelMatrix * vec4(transformed, 1.0); vLookXZ = vec2(-lw.x, lw.z); }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLookXZ;\nuniform float uLookFogK;\nuniform sampler2D uLookFogTex; uniform float uLookFogOn; uniform vec2 uLookNavMin; uniform vec2 uLookFogSize;')
      .replace('#include <dithering_fragment>', `{
    if (uLookFogK > 0.0 && uLookFogOn > 0.0) { float lv = texture2D(uLookFogTex, clamp((vLookXZ - uLookNavMin) / uLookFogSize, 0.0, 1.0)).r; gl_FragColor.rgb *= mix(1.0, mix(0.45, 1.0, lv), uLookFogK * uLookFogOn); }
  }
  #include <dithering_fragment>`);
  };
  m.customProgramCacheKey = () => 'fogDim1';
  return m;
}
const goldCache = new WeakMap<THREE.Material, THREE.Material>();
function goldOf(m: THREE.Material): THREE.Material {
  if (m === UnitView.HIDDEN) return m; let g = goldCache.get(m);
  if (!g) {
    const S = UNIT_LOOK.stasis; const src = m as THREE.MeshLambertMaterial; const lk = src.userData?.look;
    const gm = new THREE.MeshLambertMaterial({ map: src.map ?? null, color: S.color, emissive: S.emissive, alphaTest: src.alphaTest, side: src.side });
    gm.name = 'stasisGold'; gm.userData.stasisGold = true;
    g = patchLook(gm, S.rim, lk ? lk.uLookFogK.value : 0, S.rimColor); goldCache.set(m, g);
  }
  return g;
}

/** 渲染层：把中间格式 unit 变成 three 的 SkinnedMesh，并按关节哈希播放烘焙动作。
 *  LoL 是左手系：根节点 X 取反（three 会因行列式为负自动翻转正面）。 */
export class UnitView {
  readonly root = new THREE.Group();
  mesh!: THREE.SkinnedMesh;
  bones: THREE.Bone[] = [];
  data!: LoadedUnit;
  clipName: LogicalClip | null = null;
  clip: ClipData | null = null;
  time = 0;
  speed = 1;
  loop = true;
  paused = false;
  private trackToBone: Int32Array = new Int32Array(0);
  /** 绑定姿态（每骨骼 10 个数：位置 3 / 四元数 4 / 缩放 3）。r3 alloc_p2：同一单位 ID 的所有实例共用一份只读 Float64Array（原来每个实例每骨骼 clone 3 个向量 / 四元数 + 1 个对象，sample 每次还 forEach 闭包）；
   *  数值就是第一个实例建完骨骼那一刻的 position / quaternion(已 normalize) / scale，与原来每个实例各自 clone 的值相同 */
  private rest: Float64Array = new Float64Array(0);
  /** 同一单位 ID 的实例共用的只读骨架数据：绑定姿态 + 逆绑定矩阵（Skeleton.boneInverses 只读，three 里没人改它）。evictUnused 时随 ID 一起释放 */
  private static skel = new Map<string, { rest: Float64Array; inv: THREE.Matrix4[] }>();

  static shared = new Map<string, Promise<{ g: THREE.BufferGeometry; mats: MatTable<THREE.Material> }>>();
  /** r3 leakfix 候选 2：与 shared 同步登记的材质表，evictUnused 要同步把它标记为 dead（shared 的 Promise 要等下一个微任务才能拿到 mats） */
  private static tables = new Map<string, MatTable<THREE.Material>>();
  /** 默认隐藏的子网格（建筑废墟 / 碎石等）用的空材质：three 遇到 visible=false 的材质会跳过这个分组 */
  static HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
  /** 审查 P1-2：剔除用包围球 = bounds 外接球 × 2（攻击 / 死亡动作伸出绑定姿态外也不误剔） */
  static CULL_SPHERE_SCALE = 2;
  /** 审查 P1-2：离屏（gameApp 按视锥判定后设置）。为 true 时 update() 只推进时间与显隐事件，不做逐骨骼采样；变回 false 的下一次 update 立刻采样 */
  offscreen = false;
  /** 统计（只读）：骨骼姿态采样次数 / 因离屏跳过次数 */
  static poseStats = { applied: 0, skipped: 0 };
  private renderer!: THREE.WebGLRenderer;
  /** 每个实例自己的「子网格 → 材质」表（几何体共享，显隐按实例切换） */
  subMats: THREE.Material[] = [];
  static async create(renderer: THREE.WebGLRenderer, id: string, look?: UnitLook) {
    const v = new UnitView(); v.look = UnitView.riftLook ? look : undefined; await v.init(renderer, id); return v;
  }
  /** 审查 audit_1 A-P1-2/5：只峡谷由 gameApp 置 true（要在建第一个 UnitView 之前）。false 时 look 参数被忽略，材质与原来逐字相同 */
  static riftLook = false;
  /** 外观类（只峡谷有值）；材质缓存键 = 贴图 + 外观类 */
  look: UnitLook | undefined;
  /** A-P1-1：金身中（只读标记，测试钩子 H5）；进入时换共享金身材质（name = 'stasisGold'，userData.stasisGold）并暂停动作，结束恢复 subMats 和原 paused */
  stasis = false; private pausedBeforeStasis = false;
  setStasis(on: boolean) {
    if (!this.mesh || on === this.stasis) return; this.stasis = on;
    if (on) { this.pausedBeforeStasis = this.paused; this.paused = true; this.mesh.material = this.subMats.map(goldOf); }
    else { this.paused = this.pausedBeforeStasis; this.mesh.material = this.subMats; }
  }

  private async init(renderer: THREE.WebGLRenderer, id: string) {
    this.renderer = renderer; this.sid = id; UnitView.use(id, 'pending', 1);
    try { await this.init0(id); UnitView.use(id, 'live', 1); } finally { UnitView.use(id, 'pending', -1); }
  }
  private async init0(id: string) {
    const d = this.data = await loadUnit(id); const m = d.manifest;
    // 几何体和材质按单位 ID 共享（小兵、同皮肤英雄多实例时不重复上传），骨骼每个实例独立。
    // 每个子网格一个分组（含默认隐藏的废墟子网格），隐藏子网格的贴图在第一次显示时才加载。
    let shared = UnitView.shared.get(id);
    if (!shared) { const mats = new MatTable<THREE.Material>(); UnitView.tables.set(id, mats); shared = UnitView.shared.set(id, (async () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(d.uvs, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.joints, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(d.weights, 4));
      g.setIndex(new THREE.BufferAttribute(d.indices, 1));
      m.submeshes.forEach((s, i) => g.addGroup(s.start, s.count, i));
      return { g, mats };
    })()).get(id)!; }
    const { g, mats } = await shared;
    this.sharedMats = mats;
    this.subMats = await Promise.all(m.submeshes.map(s => (s.visible ? this.material(s.texture ?? '') : Promise.resolve(UnitView.HIDDEN))));
    this.bones = m.joints.map(j => { const b = new THREE.Bone(); b.name = j.name; b.position.fromArray(j.t); b.quaternion.fromArray(j.r).normalize(); b.scale.fromArray(j.s); return b; });
    let sk = UnitView.skel.get(id);
    if (!sk) {
      const rest = new Float64Array(this.bones.length * 10);
      for (let i = 0; i < this.bones.length; i++) { const b = this.bones[i], o = i * 10; rest[o] = b.position.x; rest[o + 1] = b.position.y; rest[o + 2] = b.position.z; rest[o + 3] = b.quaternion.x; rest[o + 4] = b.quaternion.y; rest[o + 5] = b.quaternion.z; rest[o + 6] = b.quaternion.w; rest[o + 7] = b.scale.x; rest[o + 8] = b.scale.y; rest[o + 9] = b.scale.z; }
      UnitView.skel.set(id, sk = { rest, inv: m.joints.map(j => new THREE.Matrix4().fromArray(j.inverseBind)) });
    }
    this.rest = sk.rest;
    const mesh = this.mesh = new THREE.SkinnedMesh(g, this.subMats);
    m.joints.forEach((j, i) => { if (j.parent >= 0) this.bones[j.parent].add(this.bones[i]); else mesh.add(this.bones[i]); });
    mesh.bind(new THREE.Skeleton(this.bones, sk.inv), new THREE.Matrix4());
    // 审查 P1-2：开视锥剔除。SkinnedMesh 默认按当前姿态逐顶点算包围球（贵，且动作幅度大时不准），这里直接给一个按 manifest bounds
    // （绑定姿态包围盒，mesh 本地坐标，worldBox 同口径）放大 CULL_SPHERE_SCALE 倍的包围球：three 的 Frustum.intersectsObject 直接用它，动作再大也不会误剔
    { const b = m.bounds; const c = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      const r = 0.5 * Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      if (isFinite(r) && r > 0) { mesh.boundingSphere = new THREE.Sphere(c, r * UnitView.CULL_SPHERE_SCALE); mesh.frustumCulled = true; } else mesh.frustumCulled = false; }
    const s = m.skinScale || 1;
    this.root.scale.set(-s, s, s);
    this.root.add(mesh);
    this.root.name = id;
  }

  private sharedMats!: MatTable<THREE.Material>;
  private material(k: string) {
    const look = this.look; const key = look ? `${k}|${look}` : k; // 大乱斗 look = undefined → 键与原来相同
    const r = this.renderer;
    // r3 leakfix 候选 2：共享条目已被 evictUnused 释放（表 dead）→ 不再创建 / 写表，返回隐藏材质；evict 时已在创建中的材质由 MatTable.evict 在创建完后释放
    const p = this.sharedMats.get(key, async () => { const m = new THREE.MeshLambertMaterial({ map: k ? toThreeTexture(r, await loadTexture(k)) : null, alphaTest: 0.3, side: THREE.FrontSide }); if (look) { const c = UNIT_LOOK.k[look]; patchLook(m, c.rim, c.fog, UNIT_LOOK.rimColor); } return m; }, UnitView.HIDDEN);
    // 原版英雄贴图带烘焙光感，用 Lambert + 高环境光接近游戏里的观感
    return p;
  }
  /** 按名字切换子网格显隐（例：建筑被摧毁后显示原版废墟子网格 Khai_destroyed / Destroyed / *Rubble*） */
  async setSubmeshes(rule: (name: string, visibleByDefault: boolean) => boolean) {
    if (this.disposed) return; // r3 leakfix 候选 2：已 dispose 的实例不再请求材质（否则会给已被 evict 的共享条目建没人释放的贴图）
    const subs = this.manifest.submeshes;
    const next = await Promise.all(subs.map(s => (rule(s.name, s.visible) ? this.material(s.texture ?? '') : Promise.resolve(UnitView.HIDDEN))));
    if (this.disposed) return; // 晚到：实例已 dispose，不写 subMats
    next.forEach((mm, i) => (this.subMats[i] = mm));
  }
  submeshNames() { return this.manifest.submeshes.map(s => s.name); }

  get manifest() { return this.data.manifest; }
  get clipNames() { return Object.keys(this.data.clips) as LogicalClip[]; }

  /**
   * 播放动作。fade>0 时与当前姿态交叉淡入淡出（状态机切换用），speed 为播放倍率（跑步与移速同步）。
   */
  play(name: LogicalClip, opts: { loop?: boolean; time?: number; fade?: number; speed?: number } = {}) {
    const c = this.data.clips[name]; if (!c) return false;
    const fade = opts.fade ?? 0;
    if (fade > 0 && this.clip) { this.prev = { clip: this.clip, map: this.trackToBone, time: this.time, loop: this.loop, speed: this.speed }; this.fadeDur = fade; this.fadeT = 0; }
    else this.prev = null;
    this.clipName = name; this.clip = c; this.time = opts.time ?? 0; this.loop = opts.loop ?? true; this.speed = opts.speed ?? 1;
    this.trackToBone = this.trackMap(c);
    // 原版动作里的子网格显隐事件（SubmeshVisibilityEventData，转换时记在 unit.json clips[*].submeshEvents）
    this.events = ((this.manifest.clips as any)[name]?.submeshEvents ?? []).slice().sort((a: any, b: any) => a.frame - b.frame); this.evFired = 0;
    this.apply(); this.fireEvents();
    return true;
  }
  /** 当前动作是否已播完（非循环） */
  get finished() { return !!this.clip && !this.loop && this.time >= this.clip.duration - 1e-4; }

  private mapCache = new Map<ClipData, Int32Array>();
  private trackMap(c: ClipData) {
    let m = this.mapCache.get(c);
    if (!m) { const index = new Map<number, number>(); this.manifest.joints.forEach((j, i) => index.set(j.hash >>> 0, i)); m = Int32Array.from(c.hashes, h => index.get(h >>> 0) ?? -1); this.mapCache.set(c, m); }
    return m;
  }

  private prev: { clip: ClipData; map: Int32Array; time: number; loop: boolean; speed: number } | null = null;
  private fadeT = 0; private fadeDur = 0;

  update(dt: number) {
    if (!this.clip) return;
    const adv = (t: number, c: ClipData, loop: boolean, speed: number) => {
      if (!this.paused) t += dt * speed; const d = c.duration;
      return loop ? (d > 0 ? ((t % d) + d) % d : 0) : Math.min(t, d);
    };
    this.time = adv(this.time, this.clip, this.loop, this.speed);
    if (this.prev) { this.prev.time = adv(this.prev.time, this.prev.clip, this.prev.loop, this.prev.speed); if (!this.paused) this.fadeT += dt; if (this.fadeT >= this.fadeDur) this.prev = null; }
    if (this.offscreen) UnitView.poseStats.skipped++; else this.apply(); // 审查 P1-2：离屏不采样骨骼（时间照走，进屏立刻按当前时间采样）
    this.fireEvents();
  }
  /** 审查 P1-2：只推进时间（不采样骨骼），等同 offscreen 时的 update */
  advance(dt: number) { const o = this.offscreen; this.offscreen = true; this.update(dt); this.offscreen = o; }
  private events: { frame: number; show: string[]; hide: string[] }[] = []; private evFired = 0;
  /** 按帧触发显隐事件：例如水晶 Death 第 0 帧 show Khai_destroyed / hide SRUAP_OrderNexus_Mat */
  private fireEvents() {
    if (!this.clip) return; const f = this.time * this.clip.fps;
    while (this.evFired < this.events.length && this.events[this.evFired].frame <= f + 1e-3) {
      const e = this.events[this.evFired++]; const show = new Set(e.show.map(n => n.toLowerCase())), hide = new Set(e.hide.map(n => n.toLowerCase()));
      const cur = this.manifest.submeshes.map((sm, i) => this.subMats[i] !== UnitView.HIDDEN);
      void this.setSubmeshes((n, _d) => { const k = n.toLowerCase(); const i = this.manifest.submeshes.findIndex(sm => sm.name === n); return show.has(k) ? true : hide.has(k) ? false : cur[i]; });
    }
  }

  private poseA = new Float32Array(0); private poseB = new Float32Array(0);
  /** 采样一个动作到 pose（每骨骼 10 float），未被动作覆盖的骨骼保持绑定姿态 */
  private sample(c: ClipData, map: Int32Array, time: number, out: Float32Array) {
    out.set(this.rest); // r3 alloc_p2：整段拷贝（Float64 → Float32 的转换与原来逐个赋值相同），不再 forEach 闭包
    const n = c.hashes.length; const fpos = Math.min(c.frameCount - 1, Math.max(0, time * c.fps));
    const f0 = Math.floor(fpos), f1 = Math.min(c.frameCount - 1, f0 + 1), a = fpos - f0; const D = c.data;
    for (let j = 0; j < n; j++) {
      const bi = map[j]; if (bi < 0) continue; const o = bi * 10, o0 = (f0 * n + j) * 10, o1 = (f1 * n + j) * 10;
      for (let k = 0; k < 3; k++) out[o + k] = D[o0 + k] + (D[o1 + k] - D[o0 + k]) * a;
      this.qa.set(D[o0 + 3], D[o0 + 4], D[o0 + 5], D[o0 + 6]); this.qb.set(D[o1 + 3], D[o1 + 4], D[o1 + 5], D[o1 + 6]); this.qa.slerp(this.qb, a);
      out[o + 3] = this.qa.x; out[o + 4] = this.qa.y; out[o + 5] = this.qa.z; out[o + 6] = this.qa.w;
      for (let k = 7; k < 10; k++) out[o + k] = D[o0 + k] + (D[o1 + k] - D[o0 + k]) * a;
    }
  }

  private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion();
  private apply() {
    UnitView.poseStats.applied++;
    const nb = this.bones.length; if (this.poseA.length !== nb * 10) { this.poseA = new Float32Array(nb * 10); this.poseB = new Float32Array(nb * 10); }
    this.sample(this.clip!, this.trackToBone, this.time, this.poseA);
    const A = this.poseA, B = this.poseB;
    let w = 1; // 当前动作权重
    if (this.prev) { this.sample(this.prev.clip, this.prev.map, this.prev.time, B); const x = Math.min(1, this.fadeT / this.fadeDur); w = x * x * (3 - 2 * x); }
    for (let i = 0; i < nb; i++) {
      const b = this.bones[i]; const o = i * 10;
      if (w >= 1) { b.position.set(A[o], A[o + 1], A[o + 2]); b.quaternion.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]); b.scale.set(A[o + 7], A[o + 8], A[o + 9]); continue; }
      b.position.set(B[o] + (A[o] - B[o]) * w, B[o + 1] + (A[o + 1] - B[o + 1]) * w, B[o + 2] + (A[o + 2] - B[o + 2]) * w);
      this.qa.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]); this.qb.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]); b.quaternion.slerpQuaternions(this.qa, this.qb, w);
      b.scale.set(B[o + 7] + (A[o + 7] - B[o + 7]) * w, B[o + 8] + (A[o + 8] - B[o + 8]) * w, B[o + 9] + (A[o + 9] - B[o + 9]) * w);
    }
  }

  /** 世界空间包围盒（按当前姿态的骨骼位置估计） */
  worldBox(): THREE.Box3 {
    this.root.updateMatrixWorld(true);
    const b = this.data.manifest.bounds; const s = this.root.scale;
    const box = new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
    box.applyMatrix4(new THREE.Matrix4().makeScale(s.x, s.y, s.z));
    return box;
  }

  /** r3 整局回大厅泄漏（gpu_fullmatch）：共享几何 / 材质按单位 ID 记「活着的实例数」和「还在 init 的个数」，回大厅时 evictUnused 只释放两者都为 0 的 ID */
  private sid = ''; private disposed = false;
  private static uses = new Map<string, { live: number; pending: number }>();
  private static use(id: string, k: 'live' | 'pending', d: number) { let u = UnitView.uses.get(id); if (!u) UnitView.uses.set(id, u = { live: 0, pending: 0 }); u[k] = Math.max(0, u[k] + d); }
  /**
   * 回大厅（backToLobby，所有局内单位视图已 dispose 之后）调用：没有实例在用、也没在加载的单位 ID，释放它的共享几何体、材质和材质贴图，并从缓存删掉。
   * 局内阵容每局随机（电脑选英雄），不清的话每局新英雄的模型 / 贴图一直留在 GPU（整局 +~115 贴图 / +~39 几何的主要来源之一）。下一局用到时按原路重新上传（CPU 侧解码数据仍在 loader 缓存里）。
   * 大厅 3D 展示台（wrStage3d）正在用的 ID live > 0，不动。返回释放的 ID 个数。
   */
  static evictUnused(): number {
    let n = 0;
    for (const [id, p] of [...UnitView.shared]) {
      const u = UnitView.uses.get(id); if (u && (u.live > 0 || u.pending > 0)) continue;
      UnitView.shared.delete(id); UnitView.uses.delete(id); UnitView.skel.delete(id); evictUnit(id); n++;
      UnitView.tables.get(id)?.evict(UnitView.HIDDEN); UnitView.tables.delete(id); // 同步标记 dead，之后的 material() 不再往旧表写
      p.then(({ g }) => g.dispose()).catch(() => undefined);
    }
    return n;
  }
  dispose() {
    if (!this.disposed && this.sid && this.mesh) UnitView.use(this.sid, 'live', -1); this.disposed = true;
    // 几何体/材质是共享的（UnitView.shared），这里只摘掉实例
    this.root.removeFromParent();
    // r3 回大厅泄漏（M-6）：骨骼按实例独立，Skeleton.boneTexture 是每实例一张 DataTexture（首次渲染时建，GPU 贴图 +1），摘出场景不会释放；
    // 局内小兵 / 野怪死亡摘掉、回大厅摘掉全部单位、svfx 的 Avatar 蒙皮粒子 kill 都走这里。dispose 之后若还被渲染，three 会在 setProgram 里按需重建，不影响画面
    this.mesh?.skeleton?.dispose();
  }
}
