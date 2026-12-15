/**
 * gap/rift_hud 第 5 步：峡谷手机小地图底图换成「英雄联盟手游」地图形状。
 *  - 底图 = 按参考图描出的矢量多边形（墙 / 地面 / 路 / 河 / 基地），数据在 /riot/ui/rift_minimap_wr.json
 *    （Riot 衍生数据，gitignore，不进 git；由 tools/wr_trace.py 生成）。加载失败 → 返回 null，调用方回退到原来的调色底图，并 console.warn。
 *  - 世界坐标 → 小地图：用两边泉水、三路外塔、大龙 / 小龙坑做锚点最小二乘拟合的仿射变换（tools/wr_align.py）：
 *      u = a·x + b·z + c，v = d·x + e·z + f（u、v 是小地图内框里的归一化坐标 0..1）。
 *    描图数据本身就是在参考图内框里描的，所以底图按内框直接铺；英雄 / 小兵 / 塔 / 营地按真实世界坐标经这个仿射画。
 *    点击小地图（挪镜头 / 发信号）用逆变换。
 *  - 第 6 轮：改成分区域映射——描图 JSON 里带 warp（世界三角网 → 归一化，tools/rift_hud/wr_warp.py：塔 / 水晶 / 营地 / 大小龙坑 / 泉水做控制点，
 *    外圈用全局仿射延伸），逐三角形仿射；三角网在两个空间里都无翻折，所以逆变换逐三角形精确可逆。没有 warp 字段时退回上面的全局仿射。
 *    英雄 / 小兵 / 塔 / 营地图标、镜头框、信号标记、迷雾、点击反投影都走同一个 wrWorldToNorm / wrNormToWorld。
 */
export interface WRTraceLayer { name: string; color: [number, number, number]; polys: { hole: boolean; pts: [number, number][] }[] }
/** 第 6 轮：分区域映射（分片仿射）。w = 世界 (x,z) 控制点，n = 内框归一化 (u,v)，t = 三角形（world 三角网，Delaunay；tools/rift_hud/wr_warp.py） */
export interface WRWarp { w: [number, number][]; n: [number, number][]; t: [number, number, number][] }
export interface WRTrace { layers: WRTraceLayer[]; warp?: WRWarp }
export const WR_TRACE_URL = '/riot/ui/rift_minimap_wr.json';
/** 世界 → 内框归一化（tools/wr_align.py，9 个锚点，rms ≈ 4.3 CSS px） */
export const WR_AFFINE = { a: 6.56469493e-5, b: -1.10148137e-5, c: 0.0888422841, d: 9.46546489e-6, e: -6.5498758e-5, f: 0.91201375 };
/** 原来的轴对齐映射（世界 0..14850 铺满内容区）写成归一化，给迷雾用：迷雾缓冲和小地图内容区同一坐标 */

/** 一个三角形：正向（世界 → 归一化）、反向（归一化 → 世界）两个仿射 [a,b,c,d,e,f]：u = a·x + b·z + c，v = d·x + e·z + f */
interface Tri { w: [number, number][]; n: [number, number][]; fw: number[]; bw: number[] }
let mesh: Tri[] | null = null;
function affine3(P: [number, number][], Q: [number, number][]): number[] {
  const [p0, p1, p2] = P, [q0, q1, q2] = Q; const x1 = p1[0] - p0[0], z1 = p1[1] - p0[1], x2 = p2[0] - p0[0], z2 = p2[1] - p0[1]; const det = x1 * z2 - x2 * z1;
  const ua = ((q1[0] - q0[0]) * z2 - (q2[0] - q0[0]) * z1) / det, ub = ((q2[0] - q0[0]) * x1 - (q1[0] - q0[0]) * x2) / det;
  const va = ((q1[1] - q0[1]) * z2 - (q2[1] - q0[1]) * z1) / det, vb = ((q2[1] - q0[1]) * x1 - (q1[1] - q0[1]) * x2) / det;
  return [ua, ub, q0[0] - ua * p0[0] - ub * p0[1], va, vb, q0[1] - va * p0[0] - vb * p0[1]];
}
/** 点在三角形内（含边，容差 eps）：用重心坐标 */
function inTri(T: [number, number][], x: number, z: number, eps = 1e-9): boolean {
  const a = T[0], b = T[1], c = T[2]; const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); // r3_aram_alloc：免数组解构
  const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d, l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d;
  return l1 >= -eps && l2 >= -eps && 1 - l1 - l2 >= -eps;
}
function setWarp(W?: WRWarp) {
  if (!W || !Array.isArray(W.t) || !W.t.length) { mesh = null; return; }
  mesh = W.t.map(([i, j, k]) => { const w = [W.w[i], W.w[j], W.w[k]], n = [W.n[i], W.n[j], W.n[k]]; return { w, n, fw: affine3(w, n), bw: affine3(n, w) }; });
}
const ap = (A: number[], x: number, z: number): [number, number] => [A[0] * x + A[1] * z + A[2], A[3] * x + A[4] * z + A[5]];
/** 世界 → 内框归一化：有三角网就用所在三角形的仿射（网外 / 没网 → 全局仿射 WR_AFFINE） */
export function wrWorldToNorm(x: number, z: number): [number, number] { return wrWorldToNormTo(x, z, [0, 0]); }
/** r3_aram_alloc：同 wrWorldToNorm，但结果写进调用方给的 o（每帧热路径复用，不再每点 new 元组 / 迭代三角网）；算式与原来逐字一致 */
export function wrWorldToNormTo(x: number, z: number, o: [number, number]): [number, number] {
  if (mesh) for (let i = 0; i < mesh.length; i++) { const T = mesh[i]; if (inTri(T.w, x, z)) { const A = T.fw; o[0] = A[0] * x + A[1] * z + A[2]; o[1] = A[3] * x + A[4] * z + A[5]; return o; } }
  const A = WR_AFFINE; o[0] = A.a * x + A.b * z + A.c; o[1] = A.d * x + A.e * z + A.f; return o;
}
/** 归一化 → 世界（点击反投影）：三角网在归一化空间里无翻折（wr_warp.py 检查过），逐三角形反仿射，所以是精确逆 */
export function wrNormToWorld(u: number, v: number): [number, number] {
  if (mesh) for (const T of mesh) if (inTri(T.n, u, v)) return ap(T.bw, u, v);
  const A = WR_AFFINE, det = A.a * A.e - A.b * A.d; const uu = u - A.c, vv = v - A.f;
  return [(A.e * uu - A.b * vv) / det, (-A.d * uu + A.a * vv) / det];
}
/**
 * 迷雾：fog 是按原轴对齐映射生成的内容区图（s = x/14850，t = 1 − z/14850）。
 * 轴对齐 (s,t) → 世界 → 仿射归一化 (u,v) → 内框像素：
 *   u = aK·s − bK·t + (bK + c)，v = dK·s − eK·t + (eK + f)，像素 = 内框原点 + isize·(u,v)
 * drawImage(fog, 0, 0, 1, 1) 把整张迷雾放进用户坐标单位方块，再用 setTransform 映射。
 */
/** 性能采样（只在 ?mmperf=1 时记录，默认 null，不记录） */
export interface MMPerf { fog: number[]; frame: number[] }
let perfObj: MMPerf | null | undefined;
export function perf(): MMPerf | null {
  if (perfObj === undefined) perfObj = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('mmperf') === '1') ? { fog: [], frame: [] } : null;
  if (perfObj && typeof window !== 'undefined') (window as unknown as { __mmPerf?: MMPerf }).__mmPerf = perfObj;
  return perfObj;
}
/** 第 8 轮性能对比开关：?mmwarp=0 → 迷雾不按三角形分块，按全局仿射整块贴一次（旧做法）；默认分块。只影响迷雾画法，图标 / 点击的映射不变。 */
let fogPieceFlag: boolean | null = null;
export function fogPieces(): boolean {
  if (fogPieceFlag === null) fogPieceFlag = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('mmwarp') === '0');
  return fogPieceFlag;
}
/** 性能对比用：运行时切换迷雾画法（不改 URL）；null = 恢复按 URL 判断 */
export function setFogPieces(on: boolean | null) { fogPieceFlag = on; }
/** 第 9 轮：迷雾按参考图的「视野亮、迷雾暗」画法 —— 底图画的是有视野时的颜色（WR_VIS），迷雾处统一压暗到约 1/3（参考图取样：
 *  地面 有视野 (176,179,182) / 迷雾 (59,62,65)，河道 (93,159,168) / (30,51,55)，两者比值都约 0.335）。
 *  迷雾 canvas（fogView 生成，颜色 / 透明度来自迷雾贴图）在这里先归一成纯黑遮罩（透明度 = 未见程度 × FOG_DARK），
 *  做成不透明灰度图，逐三角形贴到离屏画布（三角形外扩的重叠处后画的直接盖住 → 去掉三角形接缝细线），最后用正片叠底整块贴到小地图上。 */
export const FOG_DARK = 0.3; // release_full P0-1：原版小地图整体是深灰暗岩底（参考取样地面 48~64、墙 16~32、只有泉水基地圆是浅灰 ~160），迷雾只再压暗约 30%（原 0.665 配合近白底图，关迷雾 / 视野内整片发白）
let fogMask: HTMLCanvasElement | null = null; let fogWarp: HTMLCanvasElement | null = null;
function maskOf(fog: HTMLCanvasElement): HTMLCanvasElement {
  const w = fog.width, h = fog.height; if (!fogMask) fogMask = document.createElement('canvas');
  if (fogMask.width !== w || fogMask.height !== h) { fogMask.width = w; fogMask.height = h; }
  const src = fog.getContext('2d', { willReadFrequently: true }); const g = fogMask.getContext('2d')!;
  if (!src) { g.clearRect(0, 0, w, h); g.drawImage(fog, 0, 0); return fogMask; }
  // 迷雾贴图的透明度 = 贴图自带透明度 × 未见程度，贴图本身有起伏（完全未见处实测 64~160，集中在 64~96）→ 取非零透明度的 30 分位当「完全未见」（过渡带像素很少，30 分位落在完全未见的最低档，之上都按完全未见压暗）
  const im = src.getImageData(0, 0, w, h); const d = im.data; const hist = new Uint32Array(256); let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 8) { hist[d[i]]++; n++; }
  let aref = 0; for (let a = 0, c = 0; a < 256; a++) { c += hist[a]; if (c >= n * 0.3) { aref = a; break; } }
  const k = aref > 0 ? FOG_DARK * 255 / aref : 0;
  for (let i = 0; i < d.length; i += 4) { const v = 255 - Math.min(Math.round(FOG_DARK * 255), Math.round(d[i + 3] * k)); /* 第 10 轮：封顶在 FOG_DARK——原来 alpha 超过 30 分位的格子会一路压到纯黑（基地角落黑色拖影、红方基地偏暗 25%），参考图迷雾是统一的约 1/3 亮度 */ d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } 
  g.putImageData(im, 0, 0); return fogMask;
}
/** r3_aram_alloc：原来 drawFogAffine 里的 put 闭包（每帧新建一次）→ 模块级函数；A[0..5] = a,b,c,d,e,f，setTransform 参数算式不变 */
function putAff(o: CanvasRenderingContext2D, a: number, b: number, c: number, d: number, e: number, f: number, K: number, S: number) { o.setTransform(a * K * S, d * K * S, -b * K * S, -e * K * S, (b * K + c) * S, (e * K + f) * S); }
export function drawFogAffine(g: CanvasRenderingContext2D, fog: HTMLCanvasElement, ix: number, iy: number, isize: number) {
  const __t0 = performance.now();
  const K = 14850; const mask = maskOf(fog);
  const S = Math.max(1, Math.round(isize)); if (!fogWarp) fogWarp = document.createElement('canvas');
  if (fogWarp.width !== S || fogWarp.height !== S) { fogWarp.width = S; fogWarp.height = S; }
  const o = fogWarp.getContext('2d')!; o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.fillStyle = '#fff'; o.fillRect(0, 0, S, S); o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
  // 迷雾的 (s,t) 单位方块 → 世界：x = K·s，z = K·(1 − t)；再 → 归一化（仿射 A）→ 离屏画布像素（边长 S）
  if (mesh && fogPieces()) {
    // 分片仿射：每个三角形各自裁剪 + 各自的仿射贴一次（三角形外扩 0.6 px 盖住缝；遮罩是不透明灰度，重叠处后画的直接盖住，不会叠暗出细线）
    for (const T of mesh) {
      const n0 = T.n[0], n1 = T.n[1], n2 = T.n[2]; const cx = (n0[0] * S + n1[0] * S + n2[0] * S) / 3, cy = (n0[1] * S + n1[1] * S + n2[1] * S) / 3; // r3_aram_alloc：不再 map 出 P / forEach 闭包 / put 闭包；算式不变
      o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.beginPath(); for (let i = 0; i < 3; i++) { const nv = T.n[i]; const x = nv[0] * S, y = nv[1] * S; const dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy) || 1; const X = x + dx / L * 0.6, Y = y + dy / L * 0.6; i ? o.lineTo(X, Y) : o.moveTo(X, Y); } o.closePath(); o.clip();
      putAff(o, T.fw[0], T.fw[1], T.fw[2], T.fw[3], T.fw[4], T.fw[5], K, S); o.drawImage(mask, 0, 0, 1, 1); o.restore();
    }
  } else {
    const A = WR_AFFINE; putAff(o, A.a, A.b, A.c, A.d, A.e, A.f, K, S); o.drawImage(mask, 0, 0, 1, 1);
  }
  o.setTransform(1, 0, 0, 1, 0, 0);
  g.save(); g.beginPath(); g.rect(ix, iy, isize, isize); g.clip(); g.globalCompositeOperation = 'multiply'; g.drawImage(fogWarp, ix, iy, isize, isize); g.restore(); // 正片叠底：底图 × 灰度 = 迷雾处压暗到约 1/3
  { const P = perf(); if (P) P.fog.push(performance.now() - __t0); }
}

let traceP: Promise<WRTrace | null> | null = null;
/** 加载描图数据；失败返回 null（只警告一次），调用方回退到原来的调色底图 */
export function loadWRTrace(): Promise<WRTrace | null> {
  if (traceP) return traceP;
  traceP = fetch(WR_TRACE_URL).then(async r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json() as WRTrace; if (!j || !Array.isArray(j.layers)) throw new Error('格式不对');
    setWarp(j.warp); ready = true; return j;
  }).catch((e: Error) => { console.warn(`[rift_minimap_wr] 手游小地图描图数据加载失败（${WR_TRACE_URL}：${e.message}），回退到原来的调色底图`); return null; });
  return traceP;
}
/** 第 9 轮：底图 = 有视野时的颜色（参考图亮区取样）；迷雾处由 drawFogAffine 统一压暗到约 0.335 倍。
 *  路：参考图迷雾里 (57,64,73) → 有视野约 (170,186,206)（推断：参考图亮区里路的样本太少，按迷雾色 ÷ 0.335 反推并压低一点）；
 *  红方基地：迷雾里 (82,72,75) → 有视野约 (240,214,222)（推断，同样反推）；墙：迷雾里 17 → 有视野约 50。 */
export const WR_VIS: Record<string, [number, number, number]> = { ground: [62, 65, 68], path: [80, 88, 98], river: [40, 70, 78] /* pixel_fix_v3 P1-1：按现行原版（用户 12-04 参考 HUD）取样压到暗青灰，和暗岩地面融在一起 */, base: [158, 161, 164], base_red: [150, 128, 134], wall: [18, 19, 20] }; // release_full P0-1：按 12_first-turret-destroyed 小地图直方图重取（深灰岩底 + 青河道 + 浅灰泉水圆），旧值（地面 176 近白）关迷雾时整图发白、墙成大黑斑
export const WR_WALL_EDGE = 'rgb(96,100,102)'; /* release_full P0-1：原版墙块是近黑岩块 + 一圈灰亮岩边（取样 ~90~110），不再是近黑描边 */ export const WALL_EDGE_CSS = 1.0; // 描边宽（CSS px；一半在墙块外）：参考图墙块暗区面积比我方大约 14%，加宽后补上
/** 在离屏 canvas 上画描图底图（内框铺满 size×size）：地面 → 路 → 河 → 基地 → 墙 */
/** only = 'wall'：只画墙层（第 9 轮：墙在迷雾之后再画，参考图的墙块不管有没有视野都是同样的近黑）；'rest'：除墙以外的层；缺省 = 全画 */
export function renderWRTrace(t: WRTrace, size: number, only?: 'wall' | 'rest'): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = Math.max(1, Math.round(size)); const g = c.getContext('2d')!;
  const order = ['ground', 'path', 'river', 'base', 'base_red', 'wall']; // 第 8 轮：红方基地单独一层 base_red（按参考取样调暗调粉）
  for (const L of [...t.layers].sort((p, q) => order.indexOf(p.name) - order.indexOf(q.name))) {
    if (only === 'wall' && L.name !== 'wall') continue; if (only === 'rest' && L.name === 'wall') continue;
    const col = WR_VIS[L.name] ?? L.color; g.fillStyle = `rgb(${col.join(',')})`; g.beginPath();
    for (const p of L.polys) { p.pts.forEach(([u, v], i) => { const x = u * c.width, y = v * c.height; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); }
    g.fill('evenodd');
    // 第 9 轮：参考图的墙块有一圈近黑描边（约 2 设备像素 ≈ 0.6 CSS px，取样 (9,10,10)）
    if (L.name === 'wall') { g.strokeStyle = WR_WALL_EDGE; g.lineWidth = c.width * WALL_EDGE_CSS / 130.3; g.lineJoin = 'round'; g.stroke(); }
  }
  return c;
}

let ready = false;
export function wrTraceReady() { return ready; }
