/**
 * 原版 VfxSystemDefinitionData 运行时（建筑爆炸 / 塔攻击 / 英雄技能用到的字段子集）。
 * 数据包：/riot/vfx/<包>/defs.json（建筑：tools/convert/vfx_def.py；英雄技能：tools/convert/vfx_champ.py）+ assets.json（tools/convert/vfx_assets.ts 转换的贴图/网格）。
 * 默认包 structures 开局就加载；其它包用 StructureVfx.loadPack(名字) 加载，playSystem / attach 按系统路径在所有已加载的包里找。
 * 跟随单位挂载（attach）：见文件末尾 AttachTarget / AttachOpts / Attachment 的说明。
 * 坐标：每个系统一个 group，放在建筑位置、朝向与建筑模型一致，scale.x = -1（LoL 左手系 → three 右手系，与 UnitView 一致）；
 * 粒子在 LoL 本地坐标里模拟。字段语义与近似见 /workspace/share/aram3d/M5/explosions/README.md。
 */
import { onQualityChange } from '../quality';
import * as THREE from 'three';
import { curve, curveInto, birth, birthInto, fromRaw, table, type Val } from './value';
import { QUAD_VS, MESH_VS, MESH_SKIN_VS, FS, DIST_FS, STRIP_VS } from './shaders';
import { UnitView } from '../unitView';
import { maybeGunzip } from '../../assets/gunzip';

const VFX_ROOT = '/riot/vfx/';
const DEG = Math.PI / 180;
const MAX_LIFE = 30;
/** ?mesh=0：关闭网格粒子改进（UV 翻转、贴地抬高）和 VfxPrimitiveAttachedMesh，用于对照录屏。默认开。 */
const MESH_ON = typeof location === 'undefined' || !/(?:^|[?&])mesh=0(?:&|$)/.test(location.search);
/** vfx/faithful：按 bin 字段原义（LTK meta-wiki 的 VfxEmitterDefinitionData 文档）修正的运行时缺口。默认开；
 *  ?vfxf=0 全部关掉、回到 b0fb5e9 的行为（同种子前后对照录屏用）。逐项说明见 /workspace/share/aram3d/M5/skill_vfx_faithful/README.md。 */
export const VFXF = typeof location === 'undefined' || !/(?:^|[?&])vfxf=0(?:&|$)/.test(location.search);
/** 真正写了 defs.vfxf.json 且有条目的包（目前只有 tools/convert/vfx_extra.py 生成的英雄包）。
 *  其它包（structures / fountain / recall / controls …）没有这份文件，请求会 404，生产验证会把控制台错误判失败。
 *  只对这些包发请求：?vfxf=0 仍然整段跳过；有补充文件的包合并逻辑不变。若以后给别的包写了补充文件，加进这个集合即可。 */
const VFXF_PACKS: ReadonlySet<string> = new Set(['champions']);
/** 每个发射器同时存活的粒子上限（防御塔 lingeringshadow 这类永不结束的发射器：原版 5/秒 × 寿命 10 秒 ≈ 50） */
export const MAX_PER_EMITTER = 256;
/** 桌面性能：画质档的粒子密度（持续发射的发射器按这个比例少发；一次性爆发的不减）。只影响画面，不碰模拟。 */
/** T-33（峡谷水晶爆炸蓝方块）：画布是 alpha:true + 预乘合成，叠加 / 减法混合的 alpha 也按 One,One 算——减法（blendMode 2）把目标 alpha 减到 ≈0，
 *  浏览器合成时这块等于「颜色 + 页面背景」（手机页背景 rgb(10,26,40) 偏蓝 → 半透明蓝方块；桌面背景 #05080d 近黑，只是隐约一块）。
 *  keepCanvasAlpha = true：叠加 / 减法只改颜色，alpha 保持目标值（blendSrcAlpha=0、blendDstAlpha=1）。只由 gameApp 在峡谷（map11）打开，大乱斗保持 false、材质与原来逐字相同。 */
export const vfxBlend = { keepCanvasAlpha: false };
/** 给叠加 / 减法材质套上「alpha 不变」（keepCanvasAlpha 关时什么都不做） */
export function keepDstAlpha(m: THREE.Material) { if (!vfxBlend.keepCanvasAlpha) return; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; m.blendEquationAlpha = THREE.AddEquation; }
export const vfxPerf = { rateScale: 1, /** 画质档：单发射器粒子上限（桌面 = MAX_PER_EMITTER；手机低档 96） */ maxPerEmitter: MAX_PER_EMITTER, /** 测量用：贴图 alpha 实际回读次数（缓存未命中） */ uvAlphaReads: 0, /** r3 alloc_p3：粒子池取用 / 其中复用次数（测量用） */ pTake: 0, pReuse: 0 };
// 手机档：单发射器粒子上限跟画质档走（桌面三档都是 MAX_PER_EMITTER，行为不变）。gameApp 的 onApply 之后由 quality.apply() 通知
onQualityChange(t => { vfxPerf.maxPerEmitter = t.maxPerEmitter; });
type Def = Record<string, any>;
export interface Defs { structures: Record<string, any>; systems: Record<string, Def>; turretAttack?: any; /** 英雄包：英雄 → { keys: 特效键 → 系统路径, … } */ champions?: Record<string, any> }
interface Assets { tex: Record<string, string>; mesh: Record<string, string>; skinned: Record<string, string>; /** 子粒子载体（无动作蒙皮网格）：skn → 关节绑定位置 */ carrier?: Record<string, { skl: string; joints: Record<string, number[]> }> }

/** 混合模式：1 = 透明混合；3 = alpha 测试（不透明）；其余（0/4/缺省）= 叠加。见 README。
 *  blendMode 2 在 UI 空间（uiSpace.ts）按减法处理（EoG_FB_Subtract：预乘后 dst−src）。
 *  世界粒子仍把 2 当叠加，与 M5 技能特效基线一致——Yasuo Q 的 sword_sub / shadow 等若改成减法，刀光会被吃成黑块；
 *  没有原版对局画面可核对世界侧 2 的本意，所以暂不接到世界发射器。applyBlend 仍保留 sub 分支。 */
function blendOf(e: Def): 'alpha' | 'add' | 'cutout' | 'sub' {
  const b = e.blendMode ?? 0; return b === 1 ? 'alpha' : b === 3 ? 'cutout' : 'add';
}
function palOf(e: Def): { tex: string; mix: number[]; sel: number[]; count: number } | null {
  const p = e.paletteDefinition ?? e.palette; if (!p) return null;
  if (typeof p === 'string') return { tex: p, mix: [0, 0, 0, 0], sel: [0, 0, 0], count: 1 };
  const tex = p.texture ?? p.paletteTexture; if (!tex) return null;
  return { tex, mix: p.mix ?? p.srcMix ?? [0, 0, 0, 0], sel: p.selector ?? [0, 0, 0], count: p.count ?? p.paletteCount ?? 1 };
}

/** vfx/faithful：tools/convert/vfx_extra.py 生成的补充字段（defs.vfxf.json：系统路径 → 发射器下标 → 字段），按下标合并；没有这个文件就跳过 */
async function mergeExtra(BASE: string, d: Defs) {
  try {
    const r = await fetch(BASE + 'defs.vfxf.json'); if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
    const x = await r.json() as { systems?: Record<string, { emitters: Record<string, Record<string, unknown>> }> };
    for (const [path, s] of Object.entries(x.systems ?? {})) { const sys = d.systems[path]; if (!sys?.emitters) continue; for (const [i, f] of Object.entries(s.emitters)) if (sys.emitters[+i]) Object.assign(sys.emitters[+i], f); }
  } catch { /* 补充文件缺失或损坏：按原 defs 渲染 */ }
}
/** 三角形汤（每 3 个顶点一个面）→ 按位置合并的平滑法线（同一位置的面法线累加），给 fresnel 掠射角项用 */
function smoothNormals(pos: Float32Array): Float32Array {
  const nrm = new Float32Array(pos.length), acc = new Map<string, number[]>(), key = (i: number) => `${Math.round(pos[i] * 100)},${Math.round(pos[i + 1] * 100)},${Math.round(pos[i + 2] * 100)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 8 < pos.length; i += 9) {
    a.fromArray(pos, i); b.fromArray(pos, i + 3); c.fromArray(pos, i + 6); c.sub(b); b.sub(a); b.cross(c);
    for (let k = 0; k < 9; k += 3) { const kk = key(i + k); const v = acc.get(kk); if (v) { v[0] += b.x; v[1] += b.y; v[2] += b.z; } else acc.set(kk, [b.x, b.y, b.z]); }
  }
  for (let i = 0; i + 2 < pos.length; i += 3) { const v = acc.get(key(i)); if (!v) continue; const l = Math.hypot(v[0], v[1], v[2]) || 1; nrm[i] = v[0] / l; nrm[i + 1] = v[1] / l; nrm[i + 2] = v[2] / l; }
  return nrm;
}

class AssetCache {
  defs!: Defs; assets!: Assets;
  private BASE: string;
  private tex = new Map<string, THREE.Texture>(); private meshes = new Map<string, Promise<{ g: THREE.BufferGeometry; pos: Float32Array } | null>>();
  private loader = new THREE.TextureLoader();
  ready: Promise<void>;
  constructor(public pack = 'structures', public missing = new Set<string>()) {
    const BASE = this.BASE = VFX_ROOT + pack + '/';
    this.ready = (async () => {
      const [d, a] = await Promise.all([fetch(BASE + 'defs.json').then(r => r.json()), fetch(BASE + 'assets.json').then(r => r.json())]);
      // 部署第 ① 步：生产包把大的 defs.json（英雄包 24MB）按英雄拆成 defs.<英雄>.json，索引里 split 列出分片；这里全部取回再合并，和未拆时内容一致
      if (Array.isArray(d.split)) { const parts = await Promise.all((d.split as string[]).map(f => fetch(BASE + f).then(r => r.json()))); for (const p of parts) Object.assign(d.systems, p.systems); delete d.split; }
      if (VFXF && VFXF_PACKS.has(pack)) await mergeExtra(BASE, d);
      this.defs = d; this.assets = a;
    })();
  }
  texture(path: string | undefined, clamp = false, nearest = false): THREE.Texture | null {
    if (!path) return null; const k = path.toLowerCase() + (clamp ? '#c' : '') + (nearest ? '#n' : '');
    let t = this.tex.get(k); if (t) return t;
    const url = this.assets.tex[path.toLowerCase()]; if (!url) { this.missing.add(path); return null; }
    t = this.loader.load(this.BASE + url, undefined, undefined, () => this.missing.add(path));
    t.colorSpace = THREE.NoColorSpace; t.flipY = false;
    t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapNearestFilter; }
    this.tex.set(k, t); return t;
  }
  private meshDone = new Map<string, { g: THREE.BufferGeometry; pos: Float32Array } | null>();
  mesh(path: string) {
    const k = path.toLowerCase(); let p = this.meshes.get(k); if (p) return p;
    const url = this.assets.mesh[k];
    p = !url ? (this.missing.add(path), this.meshDone.set(k, null), Promise.resolve(null)) : fetch(this.BASE + url).then(r => r.arrayBuffer()).then(maybeGunzip).then(buf => {
      const h = new Uint32Array(buf, 0, 4); const n = h[2], hasC = h[3];
      const pos = new Float32Array(buf, 16, n * 3); const uv = new Float32Array(buf, 16 + n * 12, n * 2);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (hasC) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buf, 16 + n * 20, n * 4), 4, true));
      if (VFXF) g.setAttribute('normal', new THREE.BufferAttribute(smoothNormals(pos), 3)); // fresnel 用（reflectionDefinition）
      g.computeBoundingSphere(); const data = { g, pos }; this.meshDone.set(k, data); return data;
    }).catch(() => (this.missing.add(path), this.meshDone.set(k, null), null));
    this.meshes.set(k, p); return p;
  }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：释放已加载的贴图 / 网格的 GPU 资源（dispose）。缓存条目、图片和顶点数组留着，下一局用到时 three 自动重新上传。返回 [贴图, 网格] 个数 */
  unload(): [number, number] {
    let t = 0, m = 0;
    for (const x of this.tex.values()) { x.dispose(); t++; }
    for (const d of this.meshDone.values()) if (d) { d.g.dispose(); m++; }
    return [t, m];
  }
  /** 同步取已完成的网格（预热后可立刻用，避免 .then 微任务把单粒子晚一帧才出生） */
  meshIfReady(path: string): { g: THREE.BufferGeometry; pos: Float32Array } | null | undefined {
    const k = path.toLowerCase(); if (this.meshDone.has(k)) return this.meshDone.get(k);
    this.mesh(path); return undefined;
  }
  skinnedId(skn: string, anm: string) { return this.assets.skinned[`${skn.toLowerCase()}|${anm.toLowerCase()}`]; }
}

interface P {
  age: number; life: number; pos: THREE.Vector3; vel: THREE.Vector3; acc: THREE.Vector3; drag: number[];
  size: number[]; rot: number[]; rotV: number[]; col: number[]; uvOff: number[]; uvRate: number[]; uvmOff: number[]; uvmRate: number[];
  frame: number; cv: number; origin: THREE.Vector3;
  /** M5 塔攻击：bindWeight（跟随移动发射器的比例）、出生时发射器朝向（particleIsLocalOrientation）、寿命 -1 = 跟发射器同生共死 */
  bind: number; q?: THREE.Quaternion; inf?: boolean;
  /** vfx/faithful：birthOrbitalVelocity（弧度/秒），整个粒子绕发射器原点按 速率×年龄 公转 */
  orb?: number[];
  /** vfx/faithful：worldAcceleration 积分出的速度（不受阻力 / 力场影响，单独积分后加到位置） */
  wv?: THREE.Vector3;
  obj?: THREE.Object3D; mat?: THREE.ShaderMaterial | THREE.MeshLambertMaterial; view?: UnitView; dead?: boolean; overlay?: boolean;
  /** r3 alloc_p3 粒子池：orb / wv 的备用存储（池里的粒子复用，p.orb / p.wv 本身每次出生照旧按原规则置为 undefined 或指向它们）；pooled = 正在池里（防重复归还） */
  orbS?: number[]; wvS?: THREE.Vector3; pooled?: boolean;
}
/** r3 alloc_p3：粒子对象池。原来每个粒子新建 1 个对象 + 9～10 个数组（drag / size / rot / rotV / col / uvOff / uvRate / uvmOff / uvmRate / orb）+ 4 个 Vector3（pos / vel / acc / origin），
 *  现在只给「死后没人再引用」的发射器用池：kind 为 quad / dist / trail / beam 且没有子粒子（子粒子的 follow 闭包会一直拿着 p 查 p.dead / p.pos；mesh / attached / skinned 每粒子有自己的网格材质、skinned 还有异步回调，都不进池）。
 *  出生时每个字段都按原来的求值顺序重新写一遍（数组用 birthInto 写满 def.length 个分量，向量 set / fromArray / copy），wv / obj / mat / view / dead / overlay 清回 undefined——与新建对象逐值相同（tools/leak/vfxPoolEquiv.test.ts 对拍）。
 *  归还时机：update 里死亡粒子 kill 之后、从 ps 压缩掉的同一刻；dispose（停止 / unload / killNow）时清空 ps 的同一刻。池上限 P_POOL_MAX 个，超出交给 GC。 */
const P_POOL: P[] = []; const P_POOL_MAX = 2048;
/** 池里粒子的数组用 new Array(n)（HOLEY 元素类型，与原来 curve() 的 new Array(def.length) 相同）。用 [0, 0, 0] 字面量（PACKED_SMI）时实测逐帧 update 多分配约 46 字节/粒子/帧（V8 元素类型不同导致读写取值装箱，见 README），抵掉了池的收益 */
function takeP(): P {
  const p = P_POOL.pop(); vfxPerf.pTake++;
  if (!p) return { age: 0, life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), drag: new Array<number>(3), size: new Array<number>(3), rot: new Array<number>(3), rotV: new Array<number>(3), col: new Array<number>(4), uvOff: new Array<number>(2), uvRate: new Array<number>(2), uvmOff: new Array<number>(2), uvmRate: new Array<number>(2),
    frame: 0, cv: 0, origin: new THREE.Vector3(), bind: 0, q: undefined, inf: false, orb: undefined, wv: undefined, obj: undefined, mat: undefined, view: undefined, dead: undefined, overlay: undefined, orbS: undefined, wvS: undefined, pooled: false };
  vfxPerf.pReuse++; p.pooled = false; p.wv = undefined; p.obj = undefined; p.mat = undefined; p.view = undefined; p.dead = undefined; p.overlay = undefined; p.pos.set(0, 0, 0); return p;
}
function giveP(p: P) { if (p.pooled || P_POOL.length >= P_POOL_MAX) return; p.pooled = true; p.q = undefined; p.orb = undefined; P_POOL.push(p); }

const QUAD = (() => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; })();
/** 审查 P1-3：state() 的输出（发射器级复用一份 scratch；需要同时保留多份状态的拖尾 / 光束用 newVState() 另建） */
interface VState { size: Float64Array; col: Float64Array; rot: Float64Array; uv: Float64Array; uva: Float64Array; um: Float64Array; er: number; k: number }
const newVState = (): VState => ({ size: new Float64Array(3), col: new Float64Array(4), rot: new Float64Array(3), uv: new Float64Array(4), uva: new Float64Array(4), um: new Float64Array(4), er: 0, k: 0 });
/** curveInto 的默认值（只读） */
const D11 = [1, 1], D111 = [1, 1, 1], D1111 = [1, 1, 1, 1], D00 = [0, 0], D000 = [0, 0, 0], D0 = [0], D1 = [1], ZERO2: readonly number[] = [0, 0];
/** 拖尾 / 光束条带的点（P1-7：池化复用，不再每帧新建对象） */
type StripPt = { p: THREE.Vector3; d: THREE.Vector3; w: number; c: ArrayLike<number>; u0: number; u1: number; v: number; mx: number; my: number };
/** 取实例化属性的数组（原来 write() 里每帧建一个闭包） */
const attrArr = (g: THREE.BufferGeometry, k: string) => (g.getAttribute(k) as THREE.BufferAttribute).array as Float32Array;
/** 审查 P1-3：write() 每帧原来 new 的三个临时对象，提成模块级（每次 write 开头按原初值重置） */
const _wq = new THREE.Quaternion(), _weu = new THREE.Euler(), _wax = new THREE.Vector3();
/** r3 alloc_p2：spawn / state / update 的临时量提成模块级（渲染层单线程，这些函数体内不互相重入；每次进函数先 set / 重置，用完不留引用）。
 *  共享的 scratch 数组 / 对象从「每个发射器一份」改成全局一份：发射器创建时少建约 15 个 Float64Array（见 README 微基准）。 */
const SH = { st: newVState(), sc: new Float64Array(3), cc: new Float64Array(4), pr: new Float64Array(2), t2: new Float64Array(2), t1: new Float64Array(1), wa: new Float64Array(3), pa: new Float64Array(3), ep3: new Float64Array(3), pr2: new Float64Array(2) };
const _s1 = new Float64Array(1), _s2 = new Float64Array(2), _epS = new Float64Array(3), _vS = new Float64Array(3), _oS = new Float64Array(3), _aS = new Float64Array(3);
const _sq = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _sqi = new THREE.Quaternion(), _sd = new THREE.Vector3(), _sax = new THREE.Vector3();
const _AX = new THREE.Vector3(1, 0, 0), _AY = new THREE.Vector3(0, 1, 0), _AZ = new THREE.Vector3(0, 0, 1);
const EMPTY_TM: Record<string, any> = Object.freeze({}); const EMPTY_ARR: any[] = [];
let _r0v = 0; const _ruFn = () => _r0v;
/** Math.max(0, v) 内联（NaN 仍得 NaN、-0 得 +0，与 Math.max 一致） */
const max0 = (v: number) => (v > 0 || v !== v ? v : 0);
const STRIP_KEYS = ['position', 'aDir', 'aSide', 'aColor', 'aUv', 'aMisc'];
const ATTRS: [string, number][] = [['iPos', 3], ['iSize', 2], ['iRot', 1], ['iColor', 4], ['iUV', 4], ['iUVm', 4], ['iAxis', 3], ['iQuat', 4], ['iMisc', 4], ['iUVa', 4]];

/** r3 alloc_p2：实例化缓冲的 Float32Array 池。发射器 dispose / 扩容时 geo.dispose()（GL 缓冲照旧释放），JS 数组还给池；下一个发射器 ensureBatch 取同 cap 的一套，不再每个发射器新建 10 个 Float32Array。
 *  write() 每次把 0..n-1 的每个槽的全部 10 个属性都重写、instanceCount = n，池里数组的旧内容只在 n 之外，不会被画出来。每档最多 6 套、cap ≤ 512（最大约 800KB），超出的照旧丢给 GC。 */
const ARR_POOL = new Map<number, Float32Array[][]>(); const ARR_POOL_MAX_CAP = 512, ARR_POOL_PER_CAP = 6;
function takeArrays(cap: number): Float32Array[] { const a = ARR_POOL.get(cap)?.pop(); return a ?? ATTRS.map(([, sz]) => new Float32Array(cap * sz)); }
function giveArrays(g: THREE.InstancedBufferGeometry | undefined, cap: number) {
  if (!g || cap > ARR_POOL_MAX_CAP) return; let l = ARR_POOL.get(cap); if (!l) ARR_POOL.set(cap, (l = [])); if (l.length >= ARR_POOL_PER_CAP) return;
  const set: Float32Array[] = []; for (let i = 0; i < ATTRS.length; i++) { const at = g.getAttribute(ATTRS[i][0]) as THREE.BufferAttribute | undefined; if (!at) return; set.push(at.array as Float32Array); } l.push(set);
}

function baseUniforms(c: AssetCache, e: Def, tex: THREE.Texture | null, rm: (p?: string) => string | undefined, mesh = false) {
  // vfx/faithful：isTexturePixelated = 主贴图和第二层贴图用点采样（调色板、溶解贴图不变，LTK meta-wiki）
  const px = VFXF && !!e.isTexturePixelated; if (px && tex) tex = c.texture(rm(e.tex), false, true);
  const mult = e.textureMult?.tex ? c.texture(rm(e.textureMult.tex), false, px) : null;
  // vfx/faithful：particleColorTexture 在有 alphaErosionDefinition、或网格图元绑了 textureMult 时不采样；面片 / 拖尾有 textureMult 时改按第二层的 UV 采样（LTK meta-wiki）
  const ctDrop = VFXF && (!!e.erosion || (mesh && !!e.textureMult?.tex));
  const ct = e.colorTex && !ctDrop ? c.texture(rm(e.colorTex), true) : null;
  const er = e.erosion; const erT = er ? c.texture(rm(er.map ?? e.tex)) : null;
  const ch = er?.channel ? (fromRaw(er.channel)?.c as number[] ?? [0, 0, 0, 1]) : [0, 0, 0, 1];
  const pal = palOf(e); const palT = pal ? c.texture(rm(pal.tex), true) : null;
  const b = blendOf(e);
  return {
    uTex: { value: tex }, uMult: { value: mult }, uColorTex: { value: ct }, uErosion: { value: erT }, uPalette: { value: palT },
    uHasMult: { value: mult ? 1 : 0 }, uHasColorTex: { value: ct ? 1 : 0 }, uHasErosion: { value: erT ? 1 : 0 }, uHasPalette: { value: palT ? 1 : 0 },
    uAlphaRef: { value: e.alphaRef != null ? e.alphaRef / 255 : b === 'cutout' ? 0.3 : 0.0 },
    uErosionCh: { value: new THREE.Vector4(...(ch.concat([0, 0, 0, 0]).slice(0, 4) as [number, number, number, number])) },
    uErosionFeather: { value: new THREE.Vector2(er?.featherIn ?? 0.1, er?.featherOut ?? 0.1) },
    uAlphaBlend: { value: (b === 'add' || b === 'sub') ? 0 : 1 },
    uPaletteMix: { value: new THREE.Vector4(...((pal?.mix ?? [0, 0, 0, 0]).concat([0, 0, 0, 0]).slice(0, 4) as [number, number, number, number])) },
    uPaletteSel: { value: new THREE.Vector3(...((pal?.sel ?? [0, 0, 0]).concat([0, 0, 0]).slice(0, 3) as [number, number, number])) },
    uPaletteCount: { value: pal?.count ?? 1 },
    // vfx/faithful：uvMode 2 = LockAlpha（alpha 按不滚动的 UV 取）
    uLockAlpha: { value: VFXF && e.uvMode === 2 ? 1 : 0 },
    uColorAtMult: { value: VFXF && !mesh && !!e.textureMult?.tex ? 1 : 0 },
    // vfx/faithful：reflectionDefinition 的 fresnel 边缘项（只有网格粒子有法线，其余 vFres = 0 不起作用；公式推断见 shaders.ts）
    uFresnel: { value: VFXF && e.reflection ? (e.reflection.fresnel ?? 1) : 0 },
    uFresColor: { value: new THREE.Vector4(...(((e.reflection?.fresnelColor ?? [0, 0, 0, 0]) as number[]).concat([0, 0, 0, 0]).slice(0, 4) as [number, number, number, number])) },
  };
}
function applyBlend(m: THREE.Material, e: Def) {
  const b = blendOf(e); m.transparent = b !== 'cutout'; m.depthWrite = b === 'cutout';
  // miscRenderFlags 第 0 位：按「不做深度测试」处理（大光晕面片不被地面切出硬边）——推断，见 README
  if ((e.miscRenderFlags ?? 0) & 1) m.depthTest = false;
  if (b === 'add') { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation; }
  else if (b === 'sub') { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.ReverseSubtractEquation; } // 推断：blendMode 2 = dst − src
  if (b === 'add' || b === 'sub') keepDstAlpha(m); // T-33：峡谷不让叠加 / 减法改画布 alpha（见 vfxBlend）
  else if (b === 'alpha') m.blending = THREE.NormalBlending;
  m.side = THREE.DoubleSide;
}


/**
 * 桌面性能：uvRegionAlpha 的结果缓存（贴图图像 × UV 属性 → 平均 alpha）。
 * 原来每个网格发射器实例第一次写入时都要建一张整图大小的 canvas、drawImage + getImageData（GPU→CPU 同步回读），
 * 团战里同一技能反复释放，一帧能回读几十次（实测团战主线程 26% 的时间花在这里）。结果只取决于图像和 UV，缓存后数值完全相同。
 */
const uvAlphaCache = new WeakMap<object, WeakMap<object, number>>();
/** 网格 UV 矩形在贴图里的平均 alpha（V=0 为贴图顶行，与 flipY=false 一致）。图未就绪返回 -1。 */
function uvRegionAlpha(tex: THREE.Texture | null, g: THREE.BufferGeometry): number {
  const img = tex?.image as { width?: number; height?: number; complete?: boolean } | undefined;
  if (!img?.width || !img.height || img.complete === false) return -1;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined; if (!uv) return 1;
  let byImg = uvAlphaCache.get(img); if (!byImg) uvAlphaCache.set(img, byImg = new WeakMap());
  const hit = byImg.get(uv.array); if (hit !== undefined) return hit;
  const r = uvRegionAlphaRead(img, uv); byImg.set(uv.array, r); return r;
}
/** 9×9 采样画布（CPU 端，willReadFrequently：getImageData 不走 GPU 回读），所有调用共用 */
let sampleCtx: CanvasRenderingContext2D | null | undefined;
function uvRegionAlphaRead(img: { width?: number; height?: number }, uv: THREE.BufferAttribute): number {
  if (!img.width || !img.height) return -1;
  vfxPerf.uvAlphaReads++;
  let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
  const a = uv.array as Float32Array;
  for (let i = 0; i < a.length; i += 2) { const u = a[i], v = a[i + 1]; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
  // 桌面性能：原来把整张贴图画进同尺寸 canvas 再整图 getImageData；实际只用 9×9 = 81 个像素的 alpha。
  // 现在逐个把这 81 个源像素 1:1 拷进 9×9 小画布（整数坐标、不缩放、关平滑 = 原像素原样复制），再读这 81 个像素，取到的 alpha 与原来完全相同。
  if (sampleCtx === undefined) { const cv = document.createElement('canvas'); cv.width = cv.height = 9; sampleCtx = cv.getContext('2d', { willReadFrequently: true }); if (sampleCtx) sampleCtx.imageSmoothingEnabled = false; }
  const ctx = sampleCtx; if (!ctx) return 1;
  ctx.clearRect(0, 0, 9, 9);
  for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) {
    const u = u0 + (u1 - u0) * i / 8, v = v0 + (v1 - v0) * j / 8;
    const x = Math.min(img.width - 1, Math.max(0, Math.floor(u * img.width)));
    const y = Math.min(img.height - 1, Math.max(0, Math.floor(v * img.height)));
    ctx.drawImage(img as CanvasImageSource, x, y, 1, 1, i, j, 1, 1);
  }
  const data = ctx.getImageData(0, 0, 9, 9).data;
  let sum = 0; for (let k = 3; k < data.length; k += 4) sum += data[k];
  return sum / (81 * 255);
}
/** 翻转网格 V：SCB 常见 V=0 在底部（DCC），贴图 V=0 在顶行。只克隆，不改缓存里的共享几何。 */
function flipGeomV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.clone(); const uv = c.getAttribute('uv') as THREE.BufferAttribute; const a = uv.array as Float32Array;
  for (let i = 1; i < a.length; i += 2) a[i] = 1 - a[i]; uv.needsUpdate = true; return c;
}

const _trv = new THREE.Vector3(); const _orbQ = new THREE.Quaternion(), _orbQi = new THREE.Quaternion(), _orbE = new THREE.Euler(), _orbO = new THREE.Vector3(), _orbP = new THREE.Vector3();
/** 一个发射器 */
class Emitter {
  t = 0; emitted = false; accum = 0; ps: P[] = []; done = false;
  start: number; life: number; single: boolean; plife?: Val;
  kind: 'quad' | 'mesh' | 'skinned' | 'attached' | 'dist' | 'trail' | 'beam'; mode = 0;
  /** 仍不支持的图元：不发射，记进 cache.missing */
  unsupported = false;
  /** 子粒子载体的关节（绑定姿势，LoL 局部坐标）；有它的发射器不渲染 */
  carrier: Record<string, number[]> | null = null;
  /** 停止（弹体命中 / 锁定目标丢失）时刻；之后只在 emitterLinger 内继续发射 */
  stopT = -1; strip?: THREE.Mesh; stripGeo?: THREE.BufferGeometry; stripCap = 0;
  batch?: THREE.Mesh; geo?: THREE.InstancedBufferGeometry; cap = 0; cols = 1; rows = 1; nFrames = 1;
  texPath?: string; meshData?: { g: THREE.BufferGeometry; pos: Float32Array } | null; meshPending = false; skinId?: string;
  constructor(public sys: SystemInstance, public e: Def) {
    // lifetime 按「从系统开始算的结束时刻」理解（数据里 lifetime 几乎都大于 timeBeforeFirstEmission，例：Explosion_Clumps 4.0→4.3 秒、250/秒），
    // 小于等于开始时刻时退回为「开始后持续多久」。见 README。
    // 没写 lifetime 的发射器：建筑爆炸按 MAX_LIFE；跟随弹体的系统（untilStopped）一直发射到 stop()
    this.start = e.timeBeforeFirstEmission ?? 0; const L = e.lifetime ?? (sys.untilStopped ? Infinity : MAX_LIFE);
    this.life = L === Infinity ? Infinity : Math.min(MAX_LIFE, L > this.start ? L - this.start : L);
    this.single = !!e.isSingleParticle; this.plife = e.particleLifetime;
    const pr = e.primitive; const c = sys.cache;
    this.texPath = sys.remap(e.tex);
    [this.cols, this.rows] = (e.texDiv ?? [1, 1]).map((x: number) => Math.max(1, Math.round(x)));
    this.nFrames = Math.max(1, Math.round(e.numFrames ?? this.cols * this.rows));
    const carrier = pr?.type === 'VfxPrimitiveMesh' && pr.skn && !pr.anm ? c.assets?.carrier?.[pr.skn.toLowerCase()] ?? c.assets?.carrier?.[pr.skn] : null;
    if (carrier) { this.kind = 'quad'; this.carrier = carrier.joints; } // 无动作的蒙皮网格 = 子粒子载体（贴图为空）：不画，只提供关节位置
    else if (pr?.type === 'VfxPrimitiveMesh' && pr.skn) { this.kind = 'skinned'; this.skinId = c.skinnedId(pr.skn, pr.anm); if (!this.skinId) c.missing.add(`${pr.skn}|${pr.anm}`); }
    else if (pr?.type === 'VfxPrimitiveMesh' && pr.mesh) { this.kind = 'mesh'; this.beginMesh(c, pr.mesh); }
    else if (pr?.type === 'VfxPrimitiveCameraTrail' || pr?.type === 'VfxPrimitiveArbitraryTrail') this.kind = 'trail'; // ArbitraryTrail 按相机朝向条带画（近似，README 推断项）
    else if (pr?.type === 'VfxPrimitiveAttachedMesh') {
      if (!MESH_ON) { this.kind = 'quad'; this.unsupported = true; c.missing.add('VfxPrimitiveAttachedMesh'); }
      else { this.kind = 'attached'; if (pr.mesh) this.beginMesh(c, pr.mesh); }
    }
    else if (pr?.type === 'VfxPrimitiveBeam') this.kind = 'beam';
    else {
      this.kind = e.distortion ? 'dist' : 'quad';
      this.mode = pr?.type === 'VfxPrimitiveRay' ? 1 : e.isDirectionOriented ? 2 : (pr?.type === 'VfxPrimitiveArbitraryQuad' || e.isGroundLayer) ? 3 : 0;
    }
    if (e.emissionMeshName) void c.mesh(e.emissionMeshName).then(m => (this.emitMesh = m?.pos ?? null));
    this.poolP = !e.children?.ids?.length && (this.kind === 'quad' || this.kind === 'dist' || this.kind === 'trail' || this.kind === 'beam');
  }
  /** r3 alloc_p3：本发射器的粒子死后能不能回池（见 P_POOL 的说明） */
  poolP = false;
  emitMesh: Float32Array | null = null;
  /** 审查 P1-3：state() / 热路径的发射器级 scratch（零分配） */
  private _st = SH.st; private _sc = SH.sc; private _cc = SH.cc; private _pr = SH.pr; private _t2 = SH.t2; private _t1 = SH.t1; private _wa = SH.wa; private _pa = SH.pa;
  /** 审查 P1-3：力场阻力（fieldDragDefinitions 的 radius / strength 都按 x = 0 取常量）在第一次用时解析缓存，原来每粒子每帧 fromRaw + curve */
  private _fd: { r: number; s: number }[] | null = null;
  private get fieldDrags() { return this._fd ?? (this._fd = ((this.e.fields?.fieldDragDefinitions ?? []) as any[]).map(f => ({ r: curve(fromRaw(f.radius), 0, [0])[0], s: curve(fromRaw(f.strength), 0, [0])[0] }))); }
  /** vfx/faithful：VfxPrimitiveArbitraryQuad 的 UV 是相机面片两轴互换（u = y+0.5、v = 0.5−x，LTK meta-wiki），原代码按相机面片映射 */
  private get arbUV() { return VFXF && this.e.primitive?.type === 'VfxPrimitiveArbitraryQuad' ? 1 : 0; }
  private meshPrepared = false; private meshFlat = false; private meshFlipped = false;
  private beginMesh(c: AssetCache, path: string) {
    const r = c.meshIfReady(path);
    if (r !== undefined) { this.meshData = r; this.meshPending = false; }
    else { this.meshPending = true; void c.mesh(path).then(m => { this.meshData = m; this.meshPending = false; }); }
  }
  private ensureBatch(n: number) {
    if (this.geo && n <= this.cap) return;
    const cap = Math.max(16, 1 << Math.ceil(Math.log2(n)));
    const g = new THREE.InstancedBufferGeometry(); g.index = QUAD.index; g.setAttribute('position', QUAD.getAttribute('position'));
    const arrs = takeArrays(cap); for (let i = 0; i < ATTRS.length; i++) g.setAttribute(ATTRS[i][0], new THREE.InstancedBufferAttribute(arrs[i], ATTRS[i][1]).setUsage(THREE.DynamicDrawUsage));
    if (this.geo) { this.geo.dispose(); giveArrays(this.geo, this.cap); } this.geo = g; this.cap = cap;
    if (!this.batch) {
      const c = this.sys.cache, e = this.e; const tex = c.texture(this.texPath);
      let m: THREE.ShaderMaterial;
      if (this.kind === 'dist') {
        m = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: DIST_FS, uniforms: {
          uMode: { value: this.mode }, uArbUV: { value: this.arbUV }, uTex: { value: tex }, uNormal: { value: c.texture(this.sys.remap(e.distortion.normalMap)) }, uColorTex: { value: e.colorTex ? c.texture(this.sys.remap(e.colorTex), true) : null },
          uHasColorTex: { value: e.colorTex ? 1 : 0 }, uStrength: { value: e.distortion.strength ?? 0.05 }, uGrab: this.sys.owner.grabUniform, uRes: this.sys.owner.resUniform } });
        m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide;
        if ((e.miscRenderFlags ?? 0) & 1) m.depthTest = false; // 与普通粒子同一规则（之前扭曲材质漏了：面片下半截被地面挡住，水晶前方完全没有扭曲）
      } else {
        m = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: FS, uniforms: { uMode: { value: this.mode }, uArbUV: { value: this.arbUV }, ...baseUniforms(c, e, tex, p => this.sys.remap(p)) } });
        applyBlend(m, e);
      }
      this.batch = new THREE.Mesh(g, m); this.batch.frustumCulled = false; this.batch.renderOrder = 20 + (e.pass ?? 0);
      (this.kind === 'dist' ? this.sys.distGroup : this.sys.group).add(this.batch);
    } else this.batch.geometry = g;
  }
  /** 发射一个粒子 */
  /** r3 alloc_p2：每个粒子原来 spawn 里新建 ~40 个临时对象（b() 的结果数组 + 默认值数组字面量 + Vector3 / Quaternion + forEach 闭包 + ru 闭包 + 加速度 IIFE）。
   *  现在：临时量全走模块级 scratch（bInto 写进 Float64Array）、默认值用模块常量；粒子自己保留的数组 / 向量（drag / size / rot / rotV / col / uv* / orb、pos / vel / acc / origin / q）照旧每粒子一份。
   *  rand 的调用次数和顺序、每个数值的运算顺序都和原来逐一相同（P 字段按原对象字面量的顺序求值）。 */
  private bInto(v: Val | undefined, x: number, def: ArrayLike<number>, out: Float64Array) {
    curveInto(v, x, def, out); const rn = v?.rnd;
    if (rn) for (let i = 0; i < rn.length; i++) { const tb = rn[i]; if (tb && i < out.length) out[i] *= table(tb, this.sys.rand()); }
    return out;
  }
  private _angV: (Val | undefined)[] | null = null;
  /** p.q（出生时的发射器朝向）只读；同一帧里连续发的粒子朝向相同，值相等就共用上一份快照（值不等照旧新 clone） */
  private _qs: THREE.Quaternion | null = null;
  private qSnap(Q: THREE.Quaternion) { const c = this._qs; if (c && c.x === Q.x && c.y === Q.y && c.z === Q.z && c.w === Q.w) return c; return (this._qs = Q.clone()); }
  private spawn(x: number, back = 0) {
    if (this.unsupported) return;
    if (this.ps.length >= vfxPerf.maxPerEmitter) return;
    const e = this.e, R = this.sys.rand;
    const pl = this.plife ? this.bInto(this.plife, x, D1, _s1)[0] : this.life; const inf = pl < 0 || pl === Infinity;
    const life = inf ? Infinity : Math.min(MAX_LIFE, pl);
    // vfx/faithful：EmitterPosition 的概率表每个粒子各抽一次（风墙 top_wind z = 280..310），原代码只取常量
    const ep = VFXF ? this.bInto(e.EmitterPosition, x, D000, _epS) : curveInto(e.EmitterPosition, x, D000, _epS);
    const p = takeP(); // r3 alloc_p3：从粒子池取（没有就新建）；下面每个字段按原求值顺序重写
    const pos = p.pos, vel = p.vel.fromArray(this.bInto(e.birthVelocity, x, D000, _vS));
    const sh = e.shape;
    const q = _sq.set(0, 0, 0, 1);
    if (sh?.type === 'VfxShapeLegacy' || !sh) {
      pos.fromArray(this.bInto(sh?.emitOffset, x, D000, _oS));
      const ang: any[] = sh?.emitRotationAngles ?? EMPTY_ARR, axes: number[][] = sh?.emitRotationAxes ?? EMPTY_ARR;
      if (ang.length) {
        const av = this._angV ?? (this._angV = ang.map(a => fromRaw(a))); // fromRaw 只读定义、结果不变：每个发射器算一次
        for (let i = 0; i < ang.length; i++) { const deg = this.bInto(av[i], x, D0, _s1)[0]; const ax = axes[i]; if (!ax) continue; q.premultiply(_sqi.setFromAxisAngle(_sax.set(ax[0], ax[1], ax[2]).normalize(), deg * DEG)); }
      }
      pos.applyQuaternion(q); vel.applyQuaternion(q);
    } else if (VFXF && (sh.type === 'VfxShapeBox' || sh.type === 'VfxShapeCylinder' || sh.type === 'VfxShapeSphere')) {
      // vfx/faithful：按 LTK meta-wiki 的形状定义；形状的旋转同样作用于出生速度和出生加速度（q 在下面也转 acc）
      const inner = ((sh.flags ?? 0) & 1) === 1;
      if (sh.type === 'VfxShapeBox') { // Size = 半边长；内部 = 实心盒均匀；表面 = +Z 面上取点，再绕 Y 转 0/90/180/270°、绕 Z 转 0/90°（±Z 面各 1/4，四个侧面各 1/8）
        const z = sh.size ?? sh.Size ?? [0, 0, 0];
        if (inner) pos.set((R() * 2 - 1) * z[0], (R() * 2 - 1) * z[1], (R() * 2 - 1) * z[2]);
        else { pos.set((R() * 2 - 1) * z[0], (R() * 2 - 1) * z[1], z[2]); q.setFromAxisAngle(_AY, Math.floor(R() * 4) * Math.PI / 2).premultiply(_sq2.setFromAxisAngle(_AZ, R() < 0.5 ? 0 : Math.PI / 2)); pos.applyQuaternion(q); vel.applyQuaternion(q); }
      } else if (sh.type === 'VfxShapeCylinder') { // (r, h, 0) 绕 Y 随机转；h ∈ [0, height]；表面 r = radius，内部 r ∈ [-radius, radius]
        const rr = sh.radius ?? 0; pos.set(inner ? (R() * 2 - 1) * rr : rr, R() * (sh.height ?? 0), 0); q.setFromAxisAngle(_AY, R() * Math.PI * 2); pos.applyQuaternion(q); vel.applyQuaternion(q);
      } else { // 球：(r, 0, 0) 先绕 Y 再绕 Z 随机转；表面 r = radius，内部 r ∈ [0, radius]
        const rr = sh.radius ?? 0; pos.set(inner ? R() * rr : rr, 0, 0); q.setFromAxisAngle(_AY, R() * Math.PI * 2).premultiply(_sq2.setFromAxisAngle(_AZ, R() * Math.PI * 2)); pos.applyQuaternion(q); vel.applyQuaternion(q);
      }
    } else if (sh.type === 'VfxShapeBox') {
      const s = sh.size ?? sh.Size ?? [0, 0, 0]; pos.set((R() - 0.5) * s[0], (R() - 0.5) * s[1], (R() - 0.5) * s[2]);
    } else if (sh.type === 'VfxShapeSphere') {
      const d = _sd.set(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1); if (d.lengthSq() < 1e-6) d.set(0, 1, 0); d.normalize();
      pos.copy(d).multiplyScalar(sh.radius ?? 0);
      if ((sh.flags ?? 0) & 1) { q.setFromUnitVectors(_AX, d); vel.applyQuaternion(q); }
    } else if (sh.type === 'VfxShapeCylinder') {
      // 圆柱：半径 radius 的圆周上均匀取角、高度 [0,height] 随机；flags&1 = 速度朝外（与球体同约定，推断）
      const a = R() * Math.PI * 2, r = sh.radius ?? 0, d = _sd.set(Math.cos(a), 0, Math.sin(a));
      pos.copy(d).multiplyScalar(r); pos.y = R() * (sh.height ?? 0);
      if ((sh.flags ?? 0) & 1) { q.setFromUnitVectors(_AX, d); vel.applyQuaternion(q); }
    } else if (Array.isArray(sh.emitOffset)) pos.fromArray(sh.emitOffset); // 未命名形状 {ee39916f}：emitOffset 是原始 vec3
    else pos.fromArray(this.bInto(sh.emitOffset, x, D000, _oS));
    if (this.emitMesh && this.emitMesh.length >= 3) { const i = Math.floor(R() * this.emitMesh.length / 3) * 3; const sc = curveInto(e.emissionMeshScale, x, D1, _s1)[0]; pos.add(_sd.set(this.emitMesh[i] * sc, this.emitMesh[i + 1] * sc, this.emitMesh[i + 2] * sc));
      // nexus_v3（峡谷水晶爆炸）：发射网格上的粒子，速度按「出生点相对网格中心的水平向外」来转（x = 水平向外，y = 向上，z = 切向）。原来把 birthVelocity (400,400,0) 当世界 +x/+y，整团烟只往一侧飘（参考是对称烟环）。推断，只在 SystemInstance.tune[name].radial 时启用，大乱斗不变
      if (this.sys.tune?.[e.name]?.radial) { const hx = this.emitMesh[i], hz = this.emitMesh[i + 2], hl = Math.hypot(hx, hz) || 1; const ox = hx / hl, oz = hz / hl; vel.set(ox * vel.x - oz * vel.z, vel.y, oz * vel.x + ox * vel.z); } }
    pos.add(_sd.set(ep[0], ep[1], ep[2]));
    // 跟随型系统（弹体 / 锁定线）：粒子在世界（LoL）坐标里模拟，出生位置 = 发射器当前位置 + 朝向旋转后的偏移
    const S = this.sys; if (S.moving) { pos.applyQuaternion(S.Q).add(S.P).addScaledVector(S.dP, -back); vel.applyQuaternion(S.Q); } // back：本帧内更早出生的粒子沿本帧位移往回放（帧内插值，拖尾不叠点）
    if (e.isGroundLayer || e.isFollowingTerrain) pos.y = this.groundY(pos);
    const size = this.bI(e.birthScale0, x, D111, p.size); if (e.isUniformScale) { size[1] = size[0]; size[2] = size[0]; }
    // vfx/faithful：birthUVOffset、birthUvScrollRate、isRandomStartFrame、colorLookUp 出生随机共用每个粒子同一个随机数（LTK meta-wiki probabilityTables）
    const r0 = VFXF ? R() : 0, ru = VFXF ? (_r0v = r0, _ruFn) : R;
    const startFrame = e.isRandomStartFrame ? Math.floor((VFXF ? r0 : R()) * this.nFrames) : (e.startFrame ?? 0);
    const tm = e.textureMult ?? EMPTY_TM;
    // 下面按原来 P 对象字面量的字段顺序逐个求值（rand 调用顺序不变）
    const bind = S.moving ? this.bInto(e.bindWeight, x, D0, _s1)[0] : 0, pq = S.moving ? this.qSnap(S.Q) : undefined, origin = p.origin.set(ep[0], ep[1], ep[2]);
    const acc = p.acc.fromArray(this.bInto(e.birthAcceleration, x, D000, _aS)); if (VFXF) acc.applyQuaternion(q); // vfx/faithful：形状旋转（Legacy 转角 / 盒子表面 / 圆柱 / 球）也作用于出生加速度；q 对其它形状是单位旋转
    this.bI(e.birthDrag, x, D000, p.drag); this.bI(e.birthRotation0, x, D000, p.rot); this.bI(e.birthRotationalVelocity0, x, D000, p.rotV);
    this.bI(e.birthColor, x, D1111, p.col); birthInto(e.birthUVOffset, x, D00, ru, p.uvOff); birthInto(e.birthUvScrollRate, x, D00, ru, p.uvRate);
    this.bI(tm.birthUVOffsetMult, x, D00, p.uvmOff); this.bI(tm.birthUvScrollRateMult, x, D00, p.uvmRate);
    p.orb = VFXF && e.birthOrbitalVelocity ? this.bI(e.birthOrbitalVelocity, x, D000, p.orbS ??= new Array<number>(3)) : undefined;
    // 原对象字面量里剩下的字段（pos / vel / origin / acc / size 上面已写进 p 自己的向量 / 数组）
    p.age = 0; p.life = Math.max(0.01, life); p.inf = inf; p.bind = bind; p.q = pq;
    p.frame = startFrame; p.cv = (e.colorLookUpTypeY === 3 ? ru() : 0.5) + (e.colorLookUpOffsets?.[1] ?? 0);
    void size; void origin; void acc;
    this.ps.push(p);
    if (e.children?.ids?.length && S.moving) this.spawnChildren(p);
    if (this.kind === 'mesh' && this.meshData) this.makeMesh(p);
    if (this.kind === 'attached') this.makeAttached(p);
    if (this.kind === 'skinned' && this.skinId) void this.makeSkinned(p);
  }
  /** isGroundLayer / isFollowingTerrain：贴地。建筑爆炸（组在建筑脚下，局部 y=0 是地面）照旧 max(y,1)；跟随型系统（LoL 世界坐标）投到地形高度 */
  private groundY(v: THREE.Vector3) { const g = this.sys.moving ? this.sys.opts.ground : undefined; return g ? g(v.x, v.z) + 1 : Math.max(v.y, 1); }
  /** uvScale（ValueVector2，取常量） */
  private _us: number[] | null = null;
  private get uvScale(): number[] { if (this._us) return this._us; const v = this.e.uvScale; return (this._us = v ? curve(v.constantValue !== undefined || v.__type ? fromRaw(v) : v, 0, [1, 1]) : [1, 1]); } // 审查 P1-3：常量，第一次求值后缓存（调用方只读）
  /** particleUVScrollRate（IntegratedValueVector2）：按粒子年龄积分，近似为 当前值×年龄 */
  /** 审查 P1-3：uvPR 的零分配版（写进 out） */
  private uvPRInto(k: number, age: number, out: Float64Array) { const v = this.e.particleUVScrollRate; if (!v) { out[0] = 0; out[1] = 0; return out; } const r = curveInto(v, k, D00, this._t2); out[0] = r[0] * age; out[1] = r[1] * age; return out; }
  private uvPR(k: number, age: number) { const v = this.e.particleUVScrollRate; if (!v) return [0, 0]; const r = curve(v, k, [0, 0]); return [r[0] * age, r[1] * age]; }
  private b(v: Val | undefined, x: number, d: number[]) { return birth(v, x, d, this.sys.rand); }
  /** r3 alloc_p3：b() 的写入版（写进粒子池里的数组） */
  private bI(v: Val | undefined, x: number, d: number[], out: number[]) { return birthInto(v, x, d, this.sys.rand, out); }
  /** 停止发射：已有粒子最多再留 particleLinger 秒（没写 = 立刻消失），寿命 -1 的同样处理 */
  stop(keep = false) {
    if (this.stopT >= 0) return; this.stopT = this.t; if (keep) return; // keep：淡出时已有粒子不截短寿命（由 fade 收掉）
    if (VFXF) { this.lingerPending = true; return; } // 等发射器真正结束（emitterLinger 按系统年龄）再按 particleLingerType 收尾，见 applyLinger
    const lg = this.e.particleLinger ?? 0;
    for (const p of this.ps) p.life = Math.min(p.life, p.age + lg), p.inf = false;
  }
  private lingerPending = false;
  /** vfx/faithful：particleLingerType（LTK meta-wiki）：0 = 寿命截到「出生起最多 L 秒」；1/2 = 当前年龄 + L（不延长原寿命，推断）；≥3 不变。
   *  particleLinger 没写按 0（文档「没写取上限」与「默认 0 立刻消失」自相矛盾，保留原运行时的 0）。 */
  private applyLinger() {
    this.lingerPending = false; const lg = this.e.particleLinger ?? 0, ty = this.e.particleLingerType ?? 0;
    if (ty >= 3) return;
    for (const p of this.ps) { p.life = ty === 0 ? Math.min(p.life, Math.max(lg, 0.0001)) : Math.min(p.life, p.age + lg); p.inf = false; }
  }
  private prepareMesh() {
    if (!this.meshData) return;
    if (!this.meshPrepared) {
      const pos = this.meshData.pos; let minY = Infinity, maxY = -Infinity;
      for (let i = 1; i < pos.length; i += 3) { if (pos[i] < minY) minY = pos[i]; if (pos[i] > maxY) maxY = pos[i]; }
      this.meshFlat = (maxY - minY) < 0.05;
    }
    if (this.meshPrepared || !MESH_ON) { this.meshPrepared = true; return; }
    const tex = this.sys.cache.texture(this.texPath);
    const a = uvRegionAlpha(tex, this.meshData.g);
    if (a < 0) return; // 贴图还没解码，下一帧再试
    this.meshPrepared = true;
    // 推断：UV 落在贴图全透明区域时翻转 V。Cursor_Moveto 的 movement_indicator4.scb UV 在上半（空），箭头画在贴图下半。
    if (a < 0.02) {
      const g = flipGeomV(this.meshData.g); this.meshData = { g, pos: this.meshData.pos }; this.meshFlipped = true;
      for (const q of this.ps) if (q.obj && (q.obj as THREE.Mesh).isMesh) (q.obj as THREE.Mesh).geometry = g;
    }
  }
  private makeMesh(p: P) {
    const c = this.sys.cache, e = this.e;
    this.prepareMesh();
    const hasC = !!this.meshData!.g.getAttribute('color');
    const m = new THREE.ShaderMaterial({ vertexShader: MESH_VS, fragmentShader: FS, defines: hasC ? { VCOLOR: 1 } : {}, uniforms: {
      ...baseUniforms(c, e, c.texture(this.texPath), q => this.sys.remap(q), true), uUV: { value: new THREE.Vector4() }, uUVm: { value: new THREE.Vector4() }, uColor: { value: new THREE.Vector4() }, uMisc: { value: new THREE.Vector4() }, uUVa: { value: new THREE.Vector4() } } });
    applyBlend(m, e); if (!e.disableBackfaceCull && blendOf(e) === 'cutout') m.side = THREE.FrontSide;
    if (this.meshFlat) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; } // 推断：贴地扁平网格防 z-fight
    const o = new THREE.Mesh(this.meshData!.g, m); o.frustumCulled = false; o.renderOrder = 20 + (e.pass ?? 0);
    p.obj = o; p.mat = m; this.sys.group.add(o);
  }
  /** VfxPrimitiveAttachedMesh：无 mesh 时叠单位 SkinnedMesh（Avatar）；有 mesh 时把 .scb 挂到单位根（或退回普通网格粒子）。 */
  private makeAttached(p: P) {
    const e = this.e, c = this.sys.cache, src = this.sys.skin;
    if (e.primitive?.mesh) {
      if (!this.meshData) return;
      this.makeMesh(p);
      if (src?.parent && p.obj) { src.parent.add(p.obj); p.obj.position.set(0, 0, 0); p.overlay = true; }
      return;
    }
    if (!src?.isSkinnedMesh || !src.skeleton || !src.parent) return;
    const m = new THREE.ShaderMaterial({ vertexShader: MESH_SKIN_VS, fragmentShader: FS, uniforms: {
      ...baseUniforms(c, e, c.texture(this.texPath), q => this.sys.remap(q), true), uUV: { value: new THREE.Vector4() }, uUVm: { value: new THREE.Vector4() }, uColor: { value: new THREE.Vector4() }, uMisc: { value: new THREE.Vector4() }, uUVa: { value: new THREE.Vector4() } } });
    applyBlend(m, e); if (!e.disableBackfaceCull && blendOf(e) === 'cutout') m.side = THREE.FrontSide;
    const o = new THREE.SkinnedMesh(src.geometry, m);
    // 审查复测（P4-P1-2 观察项「61 个 SkinnedMesh 有 2 个没开剔除」）：就是这里叠在单位身上的 Avatar 覆盖网格（挂在单位根节点下，测试按 view.root 遍历数到）。
    // 它和单位本体同几何、同骨骼、同父节点、本地变换为单位矩阵 → 直接共用本体的剔除包围球（unitView.ts P1-2：manifest bounds × CULL_SPHERE_SCALE），本体离屏时它一起离屏；本体没开剔除时照旧不剔
    o.frustumCulled = !!(src.frustumCulled && src.boundingSphere); if (o.frustumCulled) o.boundingSphere = src.boundingSphere; o.renderOrder = 20 + (e.pass ?? 0);
    o.bind(src.skeleton, src.bindMatrix); o.bindMode = src.bindMode;
    src.parent.add(o);
    p.obj = o; p.mat = m; p.overlay = true;
  }
  private async makeSkinned(p: P) {
    const v = await UnitView.create(this.sys.owner.renderer, this.skinId!); if (p.dead || this.sys.disposed) { v.dispose(); return; }
    const mat = new THREE.MeshLambertMaterial({ map: this.sys.cache.texture(this.texPath), transparent: blendOf(this.e) === 'alpha', alphaTest: blendOf(this.e) === 'cutout' ? 0.3 : 0, side: THREE.DoubleSide });
    v.mesh.material = mat; v.root.scale.set(1, 1, 1); v.play('death' as any, { loop: false, time: Math.min(p.age, 30) });
    p.view = v; p.mat = mat; p.obj = v.root; this.sys.group.add(v.root);
  }
  update(dt: number) {
    const e = this.e; this.t += dt; const local = this.t - this.start;
    // vfx/faithful：emitterLinger 是系统年龄（从系统开始算，不是从停止算），系统已比它老的发射器一停就结束
    const lingerOk = this.stopT < 0 || (VFXF ? this.t : this.t - this.stopT) < (this.e.emitterLinger ?? 0);
    if (this.lingerPending && !lingerOk) this.applyLinger();
    if (local >= 0 && !this.meshPending && lingerOk) {
      const x = this.life === Infinity ? 0 : Math.min(1, local / this.life);
      const waitSkin = this.kind === 'attached' && !this.e.primitive?.mesh && !this.sys.skin;
      if (this.single) { if (!this.emitted && !waitSkin) { this.emitted = true; const n = Math.max(1, Math.round(curveInto(e.rate, 0, D1, this._t1)[0])); for (let i = 0; i < n; i++) this.spawn(0); } }
      else if (local < this.life && !waitSkin) { const r = curveInto(e.rate, x, D0, this._t1)[0] * vfxPerf.rateScale; this.accum += r * dt; const n = Math.min(500, Math.floor(this.accum)); for (let i = 0; i < n; i++) { this.accum -= 1; this.spawn(x, this.sys.moving && r > 0 ? Math.min(1, (this.accum + (n - 1 - i)) / (r * dt)) : 0); } }
    }
    // 模拟
    const wa = curveInto(e.worldAcceleration, 0, D000, this._wa);
    const fd = this.fieldDrags; // 审查 P1-3：预解析缓存
    // 寿命 -1 的粒子：发射器到期后按 particleLinger 收尾。untilStopped 的持久挂载（如先锋之眼 Constant_Buff：
    // 发射器 lifetime=0.1、粒子寿命 -1）一直留到 stop()/fadeOut()，不在发射器到期时截短。
    if (local > this.life && this.stopT < 0 && this.sys.fadeRate <= 0 && !this.sys.untilStopped) { const ps0 = this.ps; for (let i = 0; i < ps0.length; i++) { const p = ps0[i]; if (p.inf) { p.inf = false; p.life = p.age + (this.e.particleLinger ?? 0); } } }
    const dP = this.sys.dP;
    const psU = this.ps; // r3 alloc_p2：下标循环（for-of 的迭代器结果对象在未内联时每粒子每帧一个），max0 / 内联代替 Math.max
    for (let pi = 0; pi < psU.length; pi++) {
      const p = psU[pi];
      p.age += dt; if (p.age >= p.life) { p.dead = true; continue; }
      if (p.bind) p.pos.addScaledVector(dP, p.bind);
      if (p.view) p.view.update(dt);
      if (VFXF && e.worldAcceleration) {
        // vfx/faithful：worldAcceleration 是积分值：按粒子归一化年龄取曲线、积分两次加到位置，阻力和力场不作用于它（LTK meta-wiki）
        const k = p.life === Infinity ? 0 : p.age / p.life, a = curveInto(e.worldAcceleration, k, D000, this._pa); const wv = p.wv ?? (p.wv = (p.wvS ??= new THREE.Vector3()).set(0, 0, 0)); // r3 alloc_p3：池里粒子复用备用向量（首次用时 = 新建的零向量）
        wv.x += a[0] * dt; wv.y += a[1] * dt; wv.z += a[2] * dt; p.pos.addScaledVector(wv, dt);
        p.vel.x += p.acc.x * dt; p.vel.y += p.acc.y * dt; p.vel.z += p.acc.z * dt;
      } else { p.vel.x += (wa[0] + p.acc.x) * dt; p.vel.y += (wa[1] + p.acc.y) * dt; p.vel.z += (wa[2] + p.acc.z) * dt; }
      if (p.drag[0] || p.drag[1] || p.drag[2]) { p.vel.x *= max0(1 - p.drag[0] * dt); p.vel.y *= max0(1 - p.drag[1] * dt); p.vel.z *= max0(1 - p.drag[2] * dt); }
      for (let fi = 0; fi < fd.length; fi++) { const r = fd[fi].r, s = fd[fi].s; if (!r || p.pos.distanceTo(p.origin) < r) p.vel.multiplyScalar(max0(1 - s * dt)); }
      p.pos.addScaledVector(p.vel, dt);
      if (e.isGroundLayer || e.isFollowingTerrain) p.pos.y = this.groundY(p.pos);
    }
    for (let pi = 0; pi < psU.length; pi++) if (psU[pi].dead) this.kill(psU[pi]);
    { const ps = this.ps, pool = this.poolP; let j = 0; for (let i = 0; i < ps.length; i++) { if (!ps[i].dead) ps[j++] = ps[i]; else if (pool) giveP(ps[i]); } ps.length = j; } // r3 alloc_p3：压缩掉的死亡粒子（已 kill）归还粒子池 // 审查 P1-3：原地压缩（顺序不变），不再每帧 filter 新数组
    this.write();
    if ((local > this.life || (this.stopT >= 0 && !lingerOk)) && (this.single ? this.emitted || this.stopT >= 0 : true) && !this.ps.length) { this.done = true; this.dispose(); } // 结束的发射器立刻释放（不留空的 draw call）
  }
  private kill(p: P) { if (p.obj) p.obj.removeFromParent(); if (p.view) { p.view.dispose(); p.mat?.dispose(); /* r3 泄漏 round2：makeSkinned 给蒙皮粒子新建的 MeshLambertMaterial（贴图是包缓存共享的，不动）原来没释放 */ } else if (p.mat) p.mat.dispose(); }
  /** 当前粒子状态 → 渲染数据 */
  /** 当前粒子状态 → 渲染数据。审查 P1-3：默认写进发射器级 scratch（this._st，下次调用会被覆盖，调用方用完即弃）；数值与原 curve()/map() 版逐值相同 */
  private state(p: P, o: VState = this._st): VState {
    const e = this.e, k = p.life === Infinity ? 0 : p.age / p.life;
    const sc = curveInto(e.scale0, k, D111, this._sc); const size = o.size;
    if (e.isUniformScale) { const s0 = p.size[0] * sc[0]; size[0] = s0; size[1] = s0; size[2] = s0; } else for (let i = 0; i < 3; i++) size[i] = p.size[i] * sc[i];
    const fd = this.sys.fade; const cc = curveInto(e.Color, k, D1111, this._cc); const col = o.col; const mf = e.modulationFactor; // fade：挂载淡出（1 = 不变）
    for (let i = 0; i < 4; i++) col[i] = cc[i] * p.col[i] * (mf?.[i] ?? 1) * fd;
    const tn = this.sys.tune?.[e.name]; // nexus_v3：峡谷水晶爆炸按发射器调参（只改 CPU 侧颜色 / 尺寸，不改混合方式）
    if (tn) { if (tn.rgb) for (let i = 0; i < 3; i++) col[i] *= tn.rgb[i]; if (tn.alpha !== undefined) col[3] *= tn.alpha; if (tn.scale) for (let i = 0; i < size.length; i++) size[i] *= tn.scale; }
    const rot = o.rot; for (let i = 0; i < 3; i++) rot[i] = p.rot[i] + p.rotV[i] * p.age;
    const fr = e.frameRate ?? e.birthFrameRate?.c; let frame = p.frame;
    if (fr) frame = Math.floor(p.frame + p.age * fr) % this.nFrames;
    let cw = 1 / this.cols, ch = 1 / this.rows;
    const pr = this.uvPRInto(k, p.age, this._pr);
    let u0 = (frame % this.cols) * cw + p.uvOff[0] + p.uvRate[0] * p.age + pr[0], v0 = Math.floor(frame / this.cols) * ch + p.uvOff[1] + p.uvRate[1] * p.age + pr[1];
    // uvScale：格子内 UV 缩放；TextureFlipU/V：格子内翻转（建筑爆炸用到的系统里都没有这些字段，行为不变）
    const us = this.uvScale; cw *= us[0]; ch *= us[1];
    if (e.TextureFlipU) { u0 += cw; cw = -cw; } if (e.TextureFlipV) { v0 += ch; ch = -ch; }
    if (e.uvScrollClamp) { u0 = Math.min(Math.max(u0, -1), 1); v0 = Math.min(Math.max(v0, -1), 1); }
    const tm = e.textureMult ?? EMPTY_TM; const md = tm.texDivMult ?? D11;
    const um = o.um; um[0] = p.uvmOff[0] + p.uvmRate[0] * p.age; um[1] = p.uvmOff[1] + p.uvmRate[1] * p.age; um[2] = 1 / md[0]; um[3] = 1 / md[1];
    o.er = e.erosion ? curveInto(e.erosion.drive ?? e.erosion.erosionDriveCurve, k, D0, this._t1)[0] : 0;
    // vfx/faithful LockAlpha：同一帧格、同样的 uvScale / 翻转，但不加 birthUVOffset、birthUvScrollRate、particleUVScrollRate
    let a0 = (frame % this.cols) / this.cols, b0 = Math.floor(frame / this.cols) / this.rows; const aw = cw, ah = ch;
    if (e.TextureFlipU) a0 += -cw; if (e.TextureFlipV) b0 += -ch;
    const uv = o.uv; uv[0] = u0; uv[1] = v0; uv[2] = cw; uv[3] = ch;
    const uva = o.uva; uva[0] = a0; uva[1] = b0; uva[2] = aw; uva[3] = ah;
    o.k = k; return o;
  }
  /**
   * 子粒子（childParticleSetDefinition）：每个新粒子按 ids[i] 的 effectKey 起一个子系统，跟随该粒子（boneToSpawnAt[i] 有值且本发射器是载体网格时
   * 跟随该关节：关节绑定位置 × 粒子尺寸，绕 Y 按粒子当前旋转转，再按系统朝向转）。粒子死亡 → 子系统停止发射。只在跟随型系统（LoL 世界坐标）里支持。
   */
  private spawnChildren(p: P) {
    const ch = this.e.children; const S = this.sys;
    ch.ids.forEach((id: any, i: number) => {
      const key = id?.effectKey; const path = key ? S.owner.resolveKey(key) : null; if (!path) { S.cache.missing.add(`child:${key ?? JSON.stringify(id)}`); return; }
      const j = this.carrier && ch.boneToSpawnAt?.[i] ? this.carrier[ch.boneToSpawnAt[i]] : null;
      const pos = new THREE.Vector3(), off = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0); const anc: Anchor = { pos, quat: undefined }; // P1-7：锚点对象复用，不再每帧新建（SystemInstance.update 只读 pos / quat / skin）
      S.owner.playSystem(path, false, { rand: S.rand, ground: S.opts.ground, untilStopped: true, follow: () => {
        if (p.dead || S.disposed) return null; pos.copy(p.pos);
        if (j) { const st = this.state(p); off.set(j[0] * st.size[0], j[1] * st.size[1], j[2] * st.size[2]).applyAxisAngle(Y, st.rot[1] * DEG); if (p.q) off.applyQuaternion(p.q); pos.add(off); }
        anc.quat = p.q ?? S.Q; return anc;
      } });
    });
  }
  private write() {
    if (this.carrier) return;
    if (this.kind === 'mesh' || this.kind === 'skinned' || this.kind === 'attached') {
      const t0 = performance.now();
      if (this.kind === 'mesh' || (this.kind === 'attached' && this.e.primitive?.mesh)) this.prepareMesh();
      const psM = this.ps;
      for (let pi = 0; pi < psM.length; pi++) {
        const p = psM[pi];
        if (!p.obj) { if (this.kind === 'attached') this.makeAttached(p); if (!p.obj) continue; }
        const s = this.state(p);
        if (!p.overlay) {
          p.obj.position.copy(this.orbPos(p, _orbP));
          // 推断：扁平贴地网格（无 isGroundLayer）抬 1 个单位，与 isGroundLayer 的 +1 同一惯例，避免圆环只闪一帧的 z-fight
          if (MESH_ON && this.meshFlat && this.sys.opts.ground) p.obj.position.y += 1;
          p.obj.rotation.set(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ');
          const oq = this.orbQ(p); if (oq) p.obj.quaternion.premultiply(oq);
          const lq = this.localQ(p); if (lq) p.obj.quaternion.premultiply(lq);
        }
        p.obj.scale.set(s.size[0], s.size[1] || s.size[0], s.size[2] || s.size[0]);
        if (this.kind === 'skinned' && !p.overlay) { const m = p.mat as THREE.MeshLambertMaterial; m.color.setRGB(s.col[0], s.col[1], s.col[2]); m.opacity = s.col[3]; }
        else if (p.mat && (p.mat as THREE.ShaderMaterial).uniforms) {
          const u = (p.mat as THREE.ShaderMaterial).uniforms; u.uUV.value.set(s.uv[0], s.uv[1], s.uv[2], s.uv[3]); u.uUVm.value.set(s.um[0], s.um[1], s.um[2], s.um[3]); u.uColor.value.set(s.col[0], s.col[1], s.col[2], s.col[3]); u.uMisc.value.set(s.k, p.cv, s.er, 0);
          if (u.uUVa) u.uUVa.value.set(s.uva[0], s.uva[1], s.uva[2], s.uva[3]);
        }
      }
      const st = this.sys.owner.frameStats; st.meshMs += performance.now() - t0; st.mesh += this.kind === 'attached' ? 0 : this.ps.length; st.attached += this.kind === 'attached' ? this.ps.length : 0;
      return;
    }
    if (this.kind === 'trail' || this.kind === 'beam') { this.writeStrip(); return; }
    const n = this.ps.length; if (!n && !this.geo) return;
    this.ensureBatch(Math.max(1, n));
    const g = this.geo!;
    const P = attrArr(g, 'iPos'), S = attrArr(g, 'iSize'), Ro = attrArr(g, 'iRot'), C = attrArr(g, 'iColor'), U = attrArr(g, 'iUV'), M = attrArr(g, 'iUVm'), X = attrArr(g, 'iAxis'), Q = attrArr(g, 'iQuat'), Mi = attrArr(g, 'iMisc'), Ua = attrArr(g, 'iUVa');
    const q = _wq.set(0, 0, 0, 1), eu = _weu, ax = _wax.set(0, 0, 0); // 审查 P1-3：模块级复用，初值同原来的 new（单位四元数 / 零向量），每次 write 只重置一次（与原来每次 write 新建一次等价）
    const e = this.e; const ps = this.ps;
    for (let i = 0; i < n; i++) { const p = ps[i];
      const s = this.state(p);
      const pp = this.orbPos(p, _orbP); P[i * 3] = pp.x; P[i * 3 + 1] = pp.y; P[i * 3 + 2] = pp.z;
      let sy = s.size[1] || s.size[0];
      if (this.mode === 2) { const tv = this.travel(p); const sp = tv.length(); sy *= VFXF ? this.dirStretch(sp) : Math.max(1, sp * (e.directionVelocityScale ?? 0)); ax.copy(tv).normalize(); if (sp < 1e-3) ax.set(0, 1, 0); }
      else if (this.mode === 1) {
        // 射线基准轴：跟随型系统里的局部朝向射线按 +Z（弹体 RayFront：rot (-90,0,0) 把 +Z 转到 +Y = 飞行方向，锚在头后 200、向前伸 260）；
        // 其余（建筑爆炸等）保持原来的 +Y 基准，不改爆炸效果（README：LightRays 的角度分布也更像 +Z 基准，未改）
        eu.set(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ'); const lq = this.localQ(p); ax.set(0, lq ? 0 : 1, lq ? 1 : 0).applyEuler(eu); if (lq) ax.applyQuaternion(lq); }
      else if (this.mode === 3) {
        if (e.primitive?.type === 'VfxPrimitiveArbitraryQuad') { eu.set(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ'); q.setFromEuler(eu); const oq = this.orbQ(p); if (oq) q.premultiply(oq); const lq = this.localQ(p); if (lq) q.premultiply(lq); }
        else { eu.set(-Math.PI / 2, 0, (VFXF ? s.rot[0] : s.rot[0] + s.rot[1] + s.rot[2]) * DEG, 'XYZ'); q.setFromEuler(eu); }
      }
      let sx = s.size[0];
      // vfx/faithful：directionVelocityScale 不需要 isDirectionOriented——广告牌拉伸 scale.y、任意朝向面片拉伸 scale.x（LTK meta-wiki）
      if (VFXF && this.mode !== 2 && this.dvs) { const f = this.dirStretch(this.travel(p).length()); if (e.primitive?.type === 'VfxPrimitiveArbitraryQuad') sx *= f; else if (this.mode === 0) sy *= f; }
      S[i * 2] = sx; S[i * 2 + 1] = sy; Ro[i] = (VFXF ? s.rot[0] : s.rot[0] + s.rot[2]) * DEG; // vfx/faithful：相机面片只读 X 分量当滚转（LTK meta-wiki birthRotation0）
      const i4 = i * 4, i3 = i * 3; const sc = s.col, su = s.uv, sm = s.um, sa = s.uva; // 审查 P1-3：直接按下标写，不建临时数组
      for (let j = 0; j < 4; j++) { C[i4 + j] = sc[j]; U[i4 + j] = su[j]; M[i4 + j] = sm[j]; Ua[i4 + j] = sa[j]; }
      X[i3] = ax.x; X[i3 + 1] = ax.y; X[i3 + 2] = ax.z; Q[i4] = q.x; Q[i4 + 1] = q.y; Q[i4 + 2] = q.z; Q[i4 + 3] = q.w; Mi[i4] = s.k; Mi[i4 + 1] = p.cv; Mi[i4 + 2] = s.er; Mi[i4 + 3] = 0;
    }
    for (let ai = 0; ai < ATTRS.length; ai++) (g.getAttribute(ATTRS[ai][0]) as THREE.InstancedBufferAttribute).needsUpdate = true;
    g.instanceCount = n;
  }
  /** 粒子实际移动速度 = 速度 + worldAcceleration 积分出的速度（朝向 / 拉伸按实际移动方向） */
  private travel(p: P): THREE.Vector3 { return p.wv ? _trv.copy(p.vel).add(p.wv) : p.vel; }
  /** directionVelocityScale / MinScale（数据里是 {c} 对象；原代码当数字乘 → NaN，粒子整个不见）：拉伸 = max(MinScale, 速度 × Scale)，MinScale 缺省 0 */
  private _dvs = NaN; private _dvm = NaN; // P1-7：两个都是发射器定义里的常量（x = 0 取值），第一次用时求值，原来每粒子每帧 curve() 新建数组
  private get dvs(): number { if (this._dvs === this._dvs) return this._dvs; const v = this.e.directionVelocityScale; return (this._dvs = typeof v === 'number' ? v : curve(v, 0, [0])[0]); }
  private dirStretch(sp: number) { if (this._dvm !== this._dvm) { const v = this.e.directionVelocityMinScale; this._dvm = typeof v === 'number' ? v : curve(v, 0, [0])[0]; } return this.dvs ? Math.max(this._dvm, sp * this.dvs) : 1; }
  /** birthOrbitalVelocity：粒子位置（及朝向）绕发射器原点（出生时的 EmitterPosition；跟随型系统再按系统当前位置/朝向）公转 速率×年龄 弧度。
   *  旋转顺序沿用 birthRotation0 的 Z→X→Y（文档未写公转的合成顺序，推断）。不产生速度（LTK meta-wiki）。 */
  private orbQ(p: P): THREE.Quaternion | null {
    const o = p.orb; if (!o || (!o[0] && !o[1] && !o[2])) return null;
    return _orbQ.setFromEuler(_orbE.set(o[0] * p.age, o[1] * p.age, o[2] * p.age, 'YXZ'));
  }
  private orbPos(p: P, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p.pos); const q = this.orbQ(p); if (!q) return out;
    const S = this.sys; const O = _orbO.copy(p.origin); if (S.moving) O.applyQuaternion(S.Q).add(S.P);
    out.sub(O); if (S.moving) out.applyQuaternion(_orbQi.copy(S.Q).invert());
    out.applyQuaternion(q); if (S.moving) out.applyQuaternion(S.Q); return out.add(O);
  }
  /** particleIsLocalOrientation / isLocalOrientation：粒子朝向跟发射器（弹体速度方向）；完全绑定的跟当前朝向，其余用出生时的 */
  private localQ(p: P): THREE.Quaternion | null {
    if (!this.sys.moving || !(this.e.particleIsLocalOrientation || this.e.isLocalOrientation)) return null;
    return p.bind >= 1 ? this.sys.Q : p.q ?? null;
  }
  /** 发射器当前位置（LoL 坐标） */
  private _ep3 = SH.ep3;
  private emitterPos(out: THREE.Vector3) { const ep = curveInto(this.e.EmitterPosition, 0, D000, this._ep3); return out.set(ep[0], ep[1], ep[2]).applyQuaternion(this.sys.Q).add(this.sys.P); }
  /**
   * 拖尾（VfxPrimitiveCameraTrail）/ 光束（VfxPrimitiveBeam）：按条带画，宽度方向始终朝相机。
   *  - 拖尾：按出生顺序把粒子连成带，头部接到发射器当前位置；宽 = size.x（与面片一样按半宽），颜色 = 每个粒子自己的 Color×birthColor；
   *    u 沿长度：离头部的距离 / mBirthTilingSize.x / texDiv 列数 + emitterUvScrollRate×时间（推断，见 README），v 横跨宽度。
   *  - 光束：从发射器（塔 joint2）到目标点，16 段；v 沿长度：距离 / mBirthTilingSize.y + birthUvScrollRate；u 横跨宽度、取 texDiv 第 startFrame 列；
   *    颜色渐变贴图 x = 沿长度比例 × colorLookUpScales.x、y = colorLookUpScales.y（推断）。
   */
  /** P1-7：条带写入的池化缓冲（点 / 每粒子状态 / 光束分段位置），原来每帧每个拖尾 / 光束发射器各新建一批对象、typed array 和临时数组 */
  private _spool: VState[] = []; private _lst: { p: THREE.Vector3; s: VState; a: number }[] = []; private _lstN = 0; private _pp: StripPt[] = []; private _bmP: THREE.Vector3[] = [];
  private _hd = new THREE.Vector3(); private _dd = new THREE.Vector3(); private _pr2 = SH.pr2; private _tileV: number[] | null = null; private _hdSt: VState | null = null;
  private stripPt(i: number): StripPt { return this._pp[i] ?? (this._pp[i] = { p: this._hd, d: new THREE.Vector3(), w: 0, c: this._st.col, u0: 0, u1: 0, v: 0, mx: 0, my: 0 }); }
  private writeStrip() {
    const e = this.e; const tm = this.sys.t;
    if (this.kind === 'trail') {
      const tile = (this._tileV ??= curve(e.primitive?.mTrail?.mBirthTilingSize ? fromRaw(e.primitive.mTrail.mBirthTilingSize) : undefined, 0, [0, 0, 0]))[0] || 100;
      const scr = e.emitterUvScrollRate ?? ZERO2;
      const ps = this.ps; const list = this._lst; let L = 0;
      for (let i = 0; i < ps.length; i++) { // 拖尾要同时保留每个粒子的状态：每粒子一份池化的 VState（不用 scratch）
        const st = this.state(ps[i], this._spool[i] ??= newVState()); const o = list[L]; if (o) { o.p = ps[i].pos; o.s = st; o.a = ps[i].age; } else list[L] = { p: ps[i].pos, s: st, a: ps[i].age }; L++;
      }
      if (L && this.stopT < 0 && this.t - this.start < this.life) { const h = this.emitterPos(this._hd); const o = list[L]; const ls = list[L - 1].s; if (o) { o.p = h; o.s = ls; o.a = 0; } else list[L] = { p: h, s: ls, a: 0 }; L++; }
      if (L < 2) { if (this.strip) this.strip.visible = false; return; }
      for (let i = L - 2; i >= 0; i--) if (list[i].p.distanceToSquared(list[i + 1].p) < 0.25) { const rm = list[i]; for (let j = i; j < L - 1; j++) list[j] = list[j + 1]; list[L - 1] = rm; L--; } // 重合点会让条带宽度方向乱转（原 splice，顺序语义相同）
      if (L < 2) { if (this.strip) this.strip.visible = false; return; }
      let dist = 0; const us = this.uvScale;
      for (let i = L - 1; i >= 0; i--) {
        if (i < L - 1) dist += list[i].p.distanceTo(list[i + 1].p);
        const a = list[Math.max(0, i - 1)].p, b = list[Math.min(L - 1, i + 1)].p; const q = this.stripPt(i); q.d.subVectors(b, a);
        const pr = this.uvPRInto(list[i].s.k, list[i].a, this._pr2);
        let u = (dist / tile / this.cols - scr[0] * tm) * us[0] + pr[0]; if (e.TextureFlipU) u = -u;
        // 横跨宽度：TextureFlipV 翻转，uvScale.y 缩放，particleUVScrollRate.y 平移（alongU 时第二个坐标 = 宽度方向，取 u0/u1）
        let w0 = pr[1], w1 = us[1] + pr[1]; if (e.TextureFlipV) { const t = w0; w0 = w1; w1 = t; }
        q.p = list[i].p; q.w = list[i].s.size[0]; q.c = list[i].s.col; q.u0 = w0; q.u1 = w1; q.v = u; q.mx = list[i].s.k; q.my = 0.5; // 拖尾：沿长度坐标放在 v，buildStrip 里转成 (u=长度, v=宽度)
      }
      this.buildStrip(this._pp, L, true);
    } else {
      const T = this.sys.T; const p = this.ps[0]; if (!T || !p) { if (this.strip) this.strip.visible = false; return; }
      const s = this.state(p, this._hdSt ??= newVState()); const S = this.emitterPos(this._hd); const D = this._dd.subVectors(T, S); const len = D.length();
      const tile = (this._tileV ??= curve(e.primitive?.mBeam?.mBirthTilingSize ? fromRaw(e.primitive.mBeam.mBirthTilingSize) : undefined, 0, [0, 0, 0]))[1] || len || 1;
      const fr = (p.frame % this.cols) / this.cols; const sc = e.colorLookUpScales ?? D11;
      for (let i = 0; i <= 16; i++) { const f = i / 16; const q = this.stripPt(i); q.p = (this._bmP[i] ??= new THREE.Vector3()).copy(S).addScaledVector(D, f); q.d = D; q.w = s.size[0]; q.c = s.col; q.u0 = fr + p.uvRate[0] * p.age; q.u1 = fr + 1 / this.cols + p.uvRate[0] * p.age; q.v = f * len / tile + p.uvRate[1] * p.age; q.mx = f * sc[0]; q.my = sc[1]; }
      this.buildStrip(this._pp, 17, false);
    }
  }
  private buildStrip(pts: StripPt[], n: number, alongU: boolean) {
    const nv = n * 2;
    if (!this.stripGeo || nv > this.stripCap) {
      const cap = Math.max(32, 1 << Math.ceil(Math.log2(nv))); const g = new THREE.BufferGeometry();
      for (const [k, sz] of [['position', 3], ['aDir', 3], ['aSide', 1], ['aColor', 4], ['aUv', 2], ['aMisc', 2]] as [string, number][]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(cap * sz), sz).setUsage(THREE.DynamicDrawUsage));
      const idx: number[] = []; for (let i = 0; i < cap / 2 - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx);
      this.stripGeo?.dispose(); this.stripGeo = g; this.stripCap = cap;
      if (!this.strip) {
        const c = this.sys.cache; const m = new THREE.ShaderMaterial({ vertexShader: STRIP_VS, fragmentShader: FS, uniforms: baseUniforms(c, this.e, c.texture(this.texPath), q => this.sys.remap(q)) });
        applyBlend(m, this.e); this.strip = new THREE.Mesh(g, m); this.strip.frustumCulled = false; this.strip.renderOrder = 20 + (this.e.pass ?? 0); this.sys.group.add(this.strip);
      } else this.strip.geometry = g;
    }
    const g = this.stripGeo!;
    const P = attrArr(g, 'position'), D = attrArr(g, 'aDir'), Sd = attrArr(g, 'aSide'), C = attrArr(g, 'aColor'), U = attrArr(g, 'aUv'), M = attrArr(g, 'aMisc');
    for (let i = 0; i < n; i++) {
      const q = pts[i]; const qc = q.c;
      for (let k = 0; k < 2; k++) { // 直接按下标写（原来每顶点建 5 个临时数组 + slice）
        const j = i * 2 + k, j3 = j * 3, j4 = j * 4, j2 = j * 2, w = k ? q.u1 : q.u0;
        P[j3] = q.p.x; P[j3 + 1] = q.p.y; P[j3 + 2] = q.p.z; D[j3] = q.d.x; D[j3 + 1] = q.d.y; D[j3 + 2] = q.d.z; Sd[j] = (k ? 1 : -1) * q.w;
        C[j4] = qc[0]; C[j4 + 1] = qc[1]; C[j4 + 2] = qc[2]; C[j4 + 3] = qc[3];
        if (alongU) { U[j2] = q.v; U[j2 + 1] = w; } else { U[j2] = w; U[j2 + 1] = q.v; }
        M[j2] = q.mx; M[j2 + 1] = q.my;
      }
    }
    for (let ai = 0; ai < STRIP_KEYS.length; ai++) (g.getAttribute(STRIP_KEYS[ai]) as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, Math.max(0, n - 1) * 6); this.strip!.visible = true;
  }
  dispose() { if (this.strip) { this.strip.removeFromParent(); (this.strip.material as THREE.Material).dispose(); this.stripGeo?.dispose(); this.strip = undefined; this.stripGeo = undefined; this.stripCap = 0; }
    for (const p of this.ps) { p.dead = true; this.kill(p); } if (this.poolP) for (const p of this.ps) giveP(p); this.ps = []; if (this.batch) { this.batch.removeFromParent(); (this.batch.material as THREE.Material).dispose(); this.batch = undefined; } if (this.geo) { this.geo.dispose(); giveArrays(this.geo, this.cap); } this.geo = undefined; this.cap = 0;
    if (this.meshFlipped && this.meshData) { this.meshData.g.dispose(); this.meshFlipped = false; } } // 补跑 4 局：flipGeomV 给每个发射器克隆了一份网格，之前从不 dispose（GPU 几何每局 +4）；克隆只归本发射器所有（共享的原网格不在这里释放）
  get count() { return this.ps.length; }
  /** 立即清空（弹体结束用，P2-3 / 策划第 19 条）：不走 particleLinger / fade，活粒子、条带、实例化网格当场释放，count = 0，下一次 render 不再有任何东西。 */
  killNow() { if (this.stopT < 0) this.stopT = this.t; this.dispose(); this.done = true; }
}

/** 跟随型系统的锚点（LoL 世界坐标；quat = 发射器朝向，+Z 朝前） */
export interface Anchor { pos: THREE.Vector3; quat?: THREE.Quaternion; skin?: THREE.SkinnedMesh | null }
export interface SysOpts {
  /** 每帧取锚点（弹体位置+速度朝向 / 塔 joint2 / 目标胸口）；返回 null = 锚点没了，系统 stop() */
  follow?: () => Anchor | null;
  /** 光束终点（LoL 坐标）；返回 null 时 stop() */
  target?: () => THREE.Vector3 | null;
  /** 没写 lifetime 的发射器一直发射到 stop()（弹体系统） */
  untilStopped?: boolean;
  /** 地形高度（LoL 坐标）：跟随型系统里 isGroundLayer 粒子投到地面 */
  ground?: (x: number, z: number) => number;
  /** 粒子随机数（塔攻击特效用独立随机数，不消耗模拟用的 Math.random） */
  rand?: () => number;
  /** 挂载：每帧问一次，返回 false 时按 end 结束（buff 到期 / 被驱散） */
  active?: () => boolean;
  /** 挂载：最长时长（秒），到点按 end 结束 */
  duration?: number;
  /** 结束方式：'stop' = 停止发射、已有粒子按 particleLinger 收尾（默认）；'fade' = fadeOut 秒内整体淡出后销毁 */
  end?: 'stop' | 'fade';
  fadeOut?: number;
  /** 单位蒙皮网格（Avatar 叠层）；follow() 返回的 skin 优先 */
  skin?: () => THREE.SkinnedMesh | null;
}
export class SystemInstance {
  group = new THREE.Group(); distGroup = new THREE.Group(); emitters: Emitter[] = []; disposed = false; t = 0;
  private remapT = new Map<string, string>();
  /** 跟随型：P/Q = 当前锚点，dP = 本帧位移（bindWeight 用），T = 光束终点 */
  moving: boolean; untilStopped: boolean; rand: () => number; P = new THREE.Vector3(); Q = new THREE.Quaternion(); dP = new THREE.Vector3(); T: THREE.Vector3 | null = null; stopped = false;
  /** 当前挂载单位的蒙皮网格（VfxPrimitiveAttachedMesh Avatar 用） */
  skin: THREE.SkinnedMesh | null = null;
  /** 整体透明度（挂载淡出用）；fadeRate > 0 时每秒减少 fadeRate，到 0 销毁 */
  fade = 1; fadeRate = 0;
  /** nexus_v2：true = 不受战争迷雾遮挡（峡谷水晶爆炸，fogView.hideFxRoots 跳过） */
  noFog = false;
  /** nexus_v3：峡谷水晶爆炸的按发射器调参（颜色乘数 / 缩放乘数，按发射器名）；不设 = 原版数值不变（大乱斗、其他系统都不设） */
  tune: Record<string, { rgb?: [number, number, number]; scale?: number; radial?: boolean; alpha?: number }> | null = null;
  constructor(public owner: StructureVfx, public cache: AssetCache, public def: Def, red: boolean, public clock: 'game' | 'nexus', public opts: SysOpts = {}) {
    if (red) for (const r of def.remap ?? []) this.remapT.set(r.from.toLowerCase(), r.to.toLowerCase());
    this.group.scale.set(-1, 1, 1); this.distGroup.scale.set(-1, 1, 1);
    this.moving = !!opts.follow; this.untilStopped = !!opts.untilStopped; this.rand = opts.rand ?? Math.random;
    if (opts.follow) { const a = opts.follow(); if (a) { this.P.copy(a.pos); if (a.quat) this.Q.copy(a.quat); this.skin = a.skin ?? this.opts.skin?.() ?? null; } }
    if (opts.target) this.T = opts.target()?.clone() ?? null;
    this.emitters = def.emitters.filter((e: Def) => !e.disabled).map((e: Def) => new Emitter(this, e)); // disabled 的发射器原版不播
  }
  remap(p?: string) { if (!p) return p; const k = p.toLowerCase(); return this.remapT.get(k) ?? k; }
  /** 停止发射（弹体命中、锁定目标丢失）：发射器按 emitterLinger / particleLinger 收尾 */
  stop() { if (this.stopped) return; this.stopped = true; this.emitters.forEach(e => e.stop()); }
  /** 淡出：sec 秒内整体透明度降到 0 后销毁（同时停止发射） */
  fadeOut(sec = 0.25) { if (!this.stopped) { this.stopped = true; this.emitters.forEach(e => e.stop(true)); } this.fadeRate = Math.max(this.fadeRate, 1 / Math.max(1e-3, sec)); }
  /** 立即移除（弹体结束，P2-3 / 策划第 19 条）：和 stop() 的区别是不留已发出的粒子拖尾——所有发射器当场释放（count = 0），group 当场摘出场景。
   *  只给「跟着弹体走」的系统用；命中爆炸、地面持续效果是另外的系统，不调这个，照旧 stop() / fadeOut() 收尾。幂等。 */
  kill() { if (this.disposed) return; this.stopped = true; this.fade = 0; for (const e of this.emitters) e.killNow(); this.dispose(); }
  /** 按 opts.end 结束（挂载的 buff 到期 / 目标没了） */
  end() { if (this.opts.end === 'fade') this.fadeOut(this.opts.fadeOut ?? 0.25); else this.stop(); }
  update(dt: number) {
    if (this.disposed) return;
    this.t += dt; this.dP.set(0, 0, 0);
    if (!this.stopped && ((this.opts.active && !this.opts.active()) || (this.opts.duration !== undefined && this.t >= this.opts.duration))) this.end();
    if (this.fadeRate > 0) { this.fade = Math.max(0, this.fade - this.fadeRate * dt); if (this.fade <= 0) { this.emitters.forEach(e => { e.dispose(); e.done = true; }); return; } }
    if (this.opts.follow && !this.stopped) { const a = this.opts.follow(); if (a) { this.dP.subVectors(a.pos, this.P); this.P.copy(a.pos); if (a.quat) this.Q.copy(a.quat); this.skin = a.skin ?? this.opts.skin?.() ?? this.skin; } else this.end(); }
    if (this.opts.target && !this.stopped) { const t = this.opts.target(); if (t) this.T = (this.T ?? new THREE.Vector3()).copy(t); else this.stop(); }
    for (const e of this.emitters) if (!e.done) e.update(dt);
  }
  get done() { const es = this.emitters; for (let i = 0; i < es.length; i++) if (!es[i].done) return false; return true; }
  get count() { let n = 0; const es = this.emitters; for (let i = 0; i < es.length; i++) n += es[i].count; return n; }
  get hasDistortion() { const es = this.emitters; for (let i = 0; i < es.length; i++) if (es[i].kind === 'dist' && es[i].count > 0) return true; return false; }
  dispose() { this.disposed = true; this.emitters.forEach(e => e.dispose()); this.group.removeFromParent(); this.distGroup.removeFromParent(); }
}

export type StructKind = 'nexus' | 'inhibitor' | 'turret';
/** 建筑 → 结构键、默认动作 */
const CLIP: Record<StructKind, string> = { nexus: 'Death', inhibitor: 'Death_Base', turret: 'Destroyed_seq_B' };

export class StructureVfx {
  cache = new AssetCache(); systems: SystemInstance[] = [];
  /** 其它数据包（英雄技能 champions 等），loadPack 加载；与 cache 共用 missing 集合 */
  packs = new Map<string, AssetCache>();
  distScene = new THREE.Scene();
  grabUniform = { value: null as THREE.FramebufferTexture | null }; resUniform = { value: new THREE.Vector2(1, 1) };
  log: { t: number; key: string; system: string; startAt: number }[] = [];
  /** 本帧网格 / 挂接网格耗时（ms）与粒子数，录屏用 */
  frameStats = { meshMs: 0, mesh: 0, attached: 0 };
  constructor(public scene: THREE.Scene, public renderer: THREE.WebGLRenderer) {}
  get ready() { return this.cache.ready; }
  get missing() { return this.cache.missing; }
  /** 预热贴图/网格（在开局时调用，避免死亡瞬间才加载） */
  async preload() {
    await this.ready; const a = this.cache.assets;
    for (const k of Object.keys(a.tex)) this.cache.texture(k);
    await Promise.all(Object.keys(a.mesh).map(k => this.cache.mesh(k)));
  }
  structKey(kind: StructKind, red: boolean) { return `${kind}_${red ? 'chaos' : 'order'}`; }
  /** 某建筑死亡动作里的事件（粒子/声音/子网格），含 extraTriggers */
  clipEvents(kind: StructKind, red: boolean, clip = CLIP[kind]) {
    const s = this.cache.defs?.structures[this.structKey(kind, red)]; if (!s) return [];
    const c = s.clips?.[clip]; const ev = (c?.events ?? []).slice();
    for (const x of s.extraTriggers ?? []) if (x.clip === clip) ev.push(x);
    return ev as any[];
  }
  /**
   * 在建筑处播放原版死亡特效。root：建筑 UnitView.root（取位置、朝向）；startAt：从系统时间 startAt 秒处开始（与跳过的动作片头对齐）。
   * clock='nexus'：由 update 的第二个 dt 驱动（与水晶死亡动作同一时钟）。
   */
  /** 第七轮：返回 true 的系统名不播（wrfx 接管塔爆时跳过原版 Shatter_03，它的碎片没贴图，画成纯白 / 黄色方块）。默认 null = 全播 */
  skipSystem: ((name: string) => boolean) | null = null;
  play(kind: StructKind, red: boolean, root: THREE.Object3D, opts: { startAt?: number; clip?: string; clock?: 'game' | 'nexus' } = {}) {
    if (!this.cache.defs) return [];
    const out: SystemInstance[] = [];
    const s = this.cache.defs.structures[this.structKey(kind, red)];
    for (const ev of this.clipEvents(kind, red, opts.clip ?? CLIP[kind])) {
      if (ev.type !== 'particle' || !ev.system) continue;
      if (this.skipSystem?.(ev.system)) continue;
      const def = this.cache.defs.systems[ev.system]; if (!def) { this.cache.missing.add(ev.system); continue; }
      const inst = new SystemInstance(this, this.cache, def, !!s?.remapRed || red, opts.clock ?? 'game');
      root.updateWorldMatrix(true, false);
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3(); root.matrixWorld.decompose(pos, quat, sc);
      for (const g of [inst.group, inst.distGroup]) { g.position.copy(pos); g.quaternion.copy(quat); }
      this.scene.add(inst.group); this.distScene.add(inst.distGroup);
      // 事件帧晚于 0 的：把开始时间往后推；startAt 跳过片头（按 1/30 步进预演）
      let pre = (opts.startAt ?? 0) - (ev.t ?? 0);
      if (pre < 0) inst.t = pre, inst.emitters.forEach(e => (e.t = pre)), pre = 0;
      while (pre > 1e-6) { const d = Math.min(1 / 30, pre); inst.update(d); pre -= d; }
      this.systems.push(inst); out.push(inst);
      this.log.push({ t: performance.now() / 1000, key: this.structKey(kind, red), system: def.name, startAt: opts.startAt ?? 0 });
    }
    return out;
  }
  /**
   * M5 塔攻击：按系统路径直接播放（不经建筑死亡动作）。跟随型（opts.follow）的组放在原点、粒子用 LoL 世界坐标；
   * 否则 at = 固定位置（LoL 坐标）。remap = 是否套用系统的 assetRemappingTable。
   */
  playSystem(path: string, remap: boolean, opts: SysOpts & { at?: THREE.Vector3 } = {}): SystemInstance | null {
    const f = this.findDef(path); if (!f) { this.cache.missing.add(path); return null; } const def = f.def;
    const at = opts.at; const fixed: Anchor | null = at ? { pos: at } : null; const o: SysOpts = fixed && !opts.follow ? { ...opts, follow: () => fixed } : opts; // P1-7：固定点锚点对象只建一次
    const inst = new SystemInstance(this, f.cache, def, remap, 'game', o);
    this.scene.add(inst.group); this.distScene.add(inst.distGroup); this.systems.push(inst);
    this.log.push({ t: performance.now() / 1000, key: 'attack', system: def.name, startAt: 0 });
    return inst;
  }
  get attackDefs() { return this.cache.defs?.turretAttack; }
  /** 加载数据包 /riot/vfx/<name>/（defs.json + assets.json）；重复调用返回同一个 */
  loadPack(name: string): Promise<AssetCache> {
    let c = this.packs.get(name); if (!c) { c = new AssetCache(name, this.cache.missing); this.packs.set(name, c); }
    const cc = c; return c.ready.then(() => cc);
  }
  /** 预热某个包的全部贴图/网格 */
  async preloadPack(name: string) { const c = await this.loadPack(name); for (const k of Object.keys(c.assets.tex)) c.texture(k); await Promise.all(Object.keys(c.assets.mesh).map(k => c.mesh(k))); }
  /** 子粒子 effectKey → 系统路径（各包 defs.champions.<英雄>.keys） */
  resolveKey(key: string): string | null {
    for (const c of [this.cache, ...this.packs.values()]) { const ch = c.defs?.champions; if (!ch) continue; for (const v of Object.values<any>(ch)) { const p = v?.keys?.[key]; if (p) return p; } }
    return null;
  }
  /** 按系统路径找定义（先建筑包，再其它已加载的包） */
  findDef(path: string): { def: Def; cache: AssetCache } | null {
    const d = this.cache.defs?.systems[path]; if (d) return { def: d, cache: this.cache };
    for (const c of this.packs.values()) { const x = c.defs?.systems[path]; if (x) return { def: x, cache: c }; }
    return null;
  }
  /**
   * 跟随单位挂载：系统跟随 target 的位置和朝向（粒子按各发射器的 bindWeight 跟随，0 = 留在原地拖尾，1 = 完全跟着走），
   * opts.active 返回 false / 到 opts.duration / target.pos 返回 false 时按 opts.end 结束：'stop'（默认，停止发射，粒子按 particleLinger 收尾）或 'fade'（fadeOut 秒淡出）。
   * 没写 lifetime 的发射器：给了 active / duration 时一直发射到结束（buff 光环），否则按一次性特效处理。
   * 用法见 README（/workspace/share/aram3d/M5/skill_vfx/README.md「跟随挂载接口」）。
   */
  attach(path: string, target: AttachTarget, opts: AttachOpts = {}): Attachment | null {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    let lost = false;
    const anc: Anchor = { pos, quat: q, skin: null }; // P1-7：锚点对象复用（SystemInstance.update 只读）
    const follow = () => {
      if (lost || !target.pos(pos)) { lost = true; return null; }
      if (opts.offset) pos.add(opts.offset);
      if (target.yaw && !opts.noRotate) q.setFromAxisAngle(Y, target.yaw());
      anc.skin = target.skinned?.() ?? null; return anc;
    };
    if (!follow()) return null;
    const inst = this.playSystem(path, !!opts.remap, { untilStopped: opts.untilStopped ?? (!!opts.active || opts.duration !== undefined), ...opts, follow });
    return inst ? new Attachment(inst) : null;
  }
  update(dt: number, dtNexus = dt) {
    this.frameStats.meshMs = 0; this.frameStats.mesh = 0; this.frameStats.attached = 0;
    for (const s of this.systems) s.update(s.clock === 'nexus' ? dtNexus : dt);
    for (const s of this.systems) if (s.done) s.dispose();
    { const a = this.systems; let j = 0; for (let i = 0; i < a.length; i++) if (!a[i].disposed) a[j++] = a[i]; a.length = j; } // P1-7：原地压缩（顺序不变），不再每帧 filter 新数组
  }
  private grab: THREE.FramebufferTexture | null = null;
  /** 主渲染之后调用：抓屏 → 画扭曲层 */
  renderDistortion(camera: THREE.Camera) {
    { let any = false; const a = this.systems; for (let i = 0; i < a.length; i++) if (a[i].hasDistortion) { any = true; break; } if (!any) return; }
    const r = this.renderer; const v = r.getDrawingBufferSize(new THREE.Vector2());
    if (!this.grab || this.grab.image.width !== v.x || this.grab.image.height !== v.y) { this.grab?.dispose(); this.grab = new THREE.FramebufferTexture(v.x, v.y); this.grab.minFilter = this.grab.magFilter = THREE.LinearFilter; }
    r.copyFramebufferToTexture(this.grab, new THREE.Vector2(0, 0));
    this.grabUniform.value = this.grab; this.resUniform.value.set(v.x, v.y);
    const ac = r.autoClear; r.autoClear = false; r.render(this.distScene, camera); r.autoClear = ac;
  }
  clear() { this.systems.forEach(s => s.dispose()); this.systems = []; }
  /** r3 整局回大厅泄漏（gpu_fullmatch）：回大厅（clear 之后）释放按英雄懒加载的包（默认 champions：技能特效贴图 / 网格随本局阵容累加）的 GPU 资源。开局预热的包（建筑、泉水、野怪、回城、守卫）不动 */
  unloadPacks(names?: string[]): [number, number] {
    let t = 0, m = 0; // 补跑 4 局（retest_only4）：开局预热的包（structures 主缓存 / summoners / recall / jungle 等）的贴图、网格也是「局内才上传、回大厅后没人引用」，之前不动 → 每局随新用到的特效累加（tex/ 粒子贴图 +20/局、网格 +4/局）；改为默认全部释放（缓存条目、图片留着，下一局用到时 three 自动重新上传，画面不变）
    for (const c of names ? names.map(n => this.packs.get(n)) : [this.cache, ...this.packs.values()]) { if (!c) continue; const [a, b] = c.unload(); t += a; m += b; }
    return [t, m];
  }
  get count() { return this.systems.reduce((a, s) => a + s.count, 0); }
}

/**
 * 跟随挂载的目标：渲染层把模拟单位包一层（不改模拟）。
 *  - pos(out)：把挂点世界位置（LoL 坐标：x 东、y 高、z 北；与模拟 Unit.x/z 同一坐标，y = 地面高度 + 骨骼高度）写进 out，返回 false = 目标没了（死亡 / 移除），系统按 end 结束；
 *  - yaw()：朝向（弧度，atan2(dx, dz)，与 Unit.face 相同）；不给 = 不转。
 */
export interface AttachTarget { pos(out: THREE.Vector3): boolean; yaw?(): number; /** 单位蒙皮网格（Avatar 叠层） */ skinned?(): THREE.SkinnedMesh | null }
export interface AttachOpts extends Omit<SysOpts, 'follow' | 'target'> {
  /** 是否套用系统的 assetRemappingTable（敌我换色等） */
  remap?: boolean;
  /** 挂点上再加的偏移（LoL 坐标，不随朝向转） */
  offset?: THREE.Vector3;
  /** 只跟位置、不跟朝向（地面光圈等） */
  noRotate?: boolean;
}
/** attach() 的返回值：stop() 停止发射（粒子按 particleLinger 收尾）、fadeOut(秒) 整体淡出、done = 已结束并销毁 */
export class Attachment {
  constructor(public inst: SystemInstance) {}
  stop() { this.inst.stop(); }
  fadeOut(sec = 0.25) { this.inst.fadeOut(sec); }
  end() { this.inst.end(); }
  get done() { return this.inst.disposed || this.inst.done; }
}
