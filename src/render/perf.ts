import * as THREE from 'three';
/**
 * 性能打点（只读渲染层，不碰 src/game/sim 的状态）。
 * - ?fps：左上角显示 fps / 帧时间 / draw calls / 三角形 / 画质档（设置里也能打开，存 localStorage）。
 * - ?perf：额外把滚动统计挂到 window.__aramPerf（给 tools/perf 的测量脚本读；不带 ?perf 时不挂）。
 *   ?perf=sync：每段渲染后 gl.finish()，把 GPU（本机是 SwiftShader 软件光栅）时间算进对应分段——只用于测量，会拖慢帧率。
 * 分段：sim（W.step + 事件）、ai（thinkChampion，属于 sim 的一部分）、views（单位同步 + 骨骼动画）、fx（特效更新）、fog、hud（血条 / HUD / 小地图）、
 *       r3d（主场景 render）、post（泛光 / 扭曲 / 描边）、ui（WebGL UI render）。
 */
export const PERF_SECTIONS = ['sim', 'ai', 'views', 'fx', 'fog', 'hud', 'r3d', 'post', 'ui'] as const;
export type PerfSection = typeof PERF_SECTIONS[number];
const params = new URLSearchParams(location.search);
const PROBE = params.has('perf');
const SYNC = params.get('perf') === 'sync';
const FPS_KEY = 'aram3d.showFps';

export class PerfMon {
  private gl: WebGLRenderingContext | WebGL2RenderingContext;
  private cur: Record<string, number> = {};
  private t0: Record<string, number> = {};
  /** 滚动窗口（最多 600 帧）：每帧 { ms, 各段 ms, calls, tris } */
  private hist: { ms: number; calls: number; tris: number; sec: Record<string, number> }[] = [];
  private lastFrameAt = 0;
  private el: HTMLDivElement | null = null;
  private elT = 0; private fpsN = 0; private fpsT = 0; private fpsV = 0; private msV = 0;
  calls = 0; tris = 0; passes = 0;
  /** 测量用：额外计数（gameApp 提供） */
  extra: (() => Record<string, number>) | null = null;
  /** 上一帧的帧时间（毫秒） */
  lastMs = 16.7;
  /** 开局 shader 预热耗时（毫秒，-1 = 没做） */
  prewarmMs = -1;
  progsAtPrewarm: string[] = [];
  /** 画质档名字（由 quality.ts 写进来，只用于显示） */
  label = '';
  constructor(private renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext();
    renderer.info.autoReset = false; // 一帧里有多次 render（主场景 / 泛光 / 扭曲 / 描边 / UI），帧开始时手动清零，统计整帧
    this.show(params.has('fps') || localStorage.getItem(FPS_KEY) === '1');
    if (PROBE) (window as any).__aramPerf = this;
  }
  get shown() { return !!this.el; }
  /** 打开 / 关闭帧率显示（保存到 localStorage） */
  show(on: boolean, save = false) {
    if (save) localStorage.setItem(FPS_KEY, on ? '1' : '0');
    if (on && !this.el) {
      const d = this.el = document.createElement('div');
      d.className = 'perf-fps'; // 手机版 M2 后续：只给触屏样式（src/ui/touch/mobileStyle.ts）挪位置用；桌面没有这条样式，位置不变
      d.style.cssText = 'position:fixed;left:6px;top:34px;z-index:50;font:12px/1.35 ui-monospace,Consolas,monospace;color:#d8f0c0;background:rgba(0,0,0,.55);padding:3px 6px;border-radius:3px;pointer-events:none;white-space:pre';
      document.body.appendChild(d);
    } else if (!on && this.el) { this.el.remove(); this.el = null; }
  }
  frameStart() {
    this.renderer.info.reset(); this.cur = {}; this.passes = 0;
  }
  begin(s: PerfSection) { this.t0[s] = performance.now(); }
  end(s: PerfSection, gpu = false) {
    if (gpu && SYNC) this.gl.finish();
    this.cur[s] = (this.cur[s] ?? 0) + performance.now() - this.t0[s];
  }
  /** 计一次 render pass（主场景 / 泛光 / 扭曲 / 描边 / UI 各算一次） */
  pass() { this.passes++; }
  frameEnd(inGame: boolean) {
    const now = performance.now(); const ms = this.lastFrameAt ? now - this.lastFrameAt : 16.7; this.lastFrameAt = now; this.lastMs = ms;
    const info = this.renderer.info; this.calls = info.render.calls; this.tris = info.render.triangles;
    if (inGame) { this.hist.push({ ms, calls: this.calls, tris: this.tris, sec: this.cur }); if (this.hist.length > 600) this.hist.shift(); }
    this.fpsN++; this.fpsT += ms;
    if (this.fpsT >= 500) { this.fpsV = this.fpsN * 1000 / this.fpsT; this.msV = this.fpsT / this.fpsN; this.fpsN = 0; this.fpsT = 0; }
    if (this.el && now - this.elT > 250) {
      this.elT = now;
      this.el.textContent = `${this.fpsV.toFixed(0)} fps  ${this.msV.toFixed(1)} ms\n${this.calls} draw calls  ${(this.tris / 1000).toFixed(0)}k 三角形${this.label ? `\n画质：${this.label}` : ''}`;
    }
  }
  /** 测量脚本用：由 gameApp 提供的只读探针（游戏内时间、屏幕内英雄数） */
  probe: { time(): number; onScreenChamps(): number } | null = null;
  /** 测量脚本用：场景里可见对象的分类计数（只读遍历） */
  scene: THREE.Object3D | null = null;
  sceneStats() {
    const c = { visibleMeshes: 0, skinned: 0, instanced: 0, points: 0, sprites: 0, lines: 0, lights: 0, objects: 0 };
    const walk = (o: THREE.Object3D) => { if (!o.visible) return; c.objects++;
      if ((o as any).isSkinnedMesh) c.skinned++; else if ((o as any).isInstancedMesh) c.instanced++; else if ((o as any).isSprite) c.sprites++; else if ((o as any).isPoints) c.points++; else if ((o as any).isLine) c.lines++; else if ((o as any).isMesh) c.visibleMeshes++; else if ((o as any).isLight) c.lights++;
      for (const ch of o.children) walk(ch); };
    if (this.scene) walk(this.scene); return c;
  }
  /** 手机内存预算测量（只读遍历，?perf 下给测量脚本用）：主场景里（含隐藏的）去重后的几何字节、贴图估算字节。
   *  贴图：压缩贴图按各级 mip 数据实际长度；其他按 宽×高×每像素字节（Float 16 / HalfFloat 8 / 其余 4）×（生成 mip 时 4/3）。都是估算，不是驱动实际占用 */
  memStats() {
    const geos = new Set<THREE.BufferGeometry>(), texs = new Set<THREE.Texture>();
    const walk = (o: THREE.Object3D) => {
      const g = (o as any).geometry; if (g?.isBufferGeometry) geos.add(g);
      const m = (o as any).material; for (const mm of Array.isArray(m) ? m : m ? [m] : []) for (const k in mm) { const v = (mm as any)[k]; if (v?.isTexture) texs.add(v); }
      if (mm2(o)) for (const v of Object.values((o as any).material?.uniforms ?? {})) { const t = (v as any)?.value; if (t?.isTexture) texs.add(t); }
      for (const ch of o.children) walk(ch);
    };
    const mm2 = (o: any) => !!o.material?.uniforms;
    if (this.scene) walk(this.scene);
    // 按底层 ArrayBuffer 去重：地图 132 个批次共享同一份顶点 attribute、索引是同一个 buffer 的 subarray
    const bufs = new Set<ArrayBufferLike>(); const addArr = (a: any) => { const b = a?.array?.buffer; if (b) bufs.add(b); };
    for (const g of geos) { for (const a of Object.values(g.attributes)) addArr((a as any).isInterleavedBufferAttribute ? (a as any).data : a); addArr(g.index); }
    let geoB = 0; for (const b of bufs) geoB += b.byteLength;
    let texB = 0; let texN = 0;
    for (const t of texs) {
      const img: any = (t as any).image; texN++;
      if ((t as any).isCompressedTexture) { for (const mp of (t as any).mipmaps ?? []) texB += mp?.data?.byteLength ?? 0; continue; }
      const w = img?.width ?? img?.videoWidth ?? 0, h = img?.height ?? img?.videoHeight ?? 0; const d = img?.depth ?? 1;
      const bpp = t.type === THREE.FloatType ? 16 : t.type === THREE.HalfFloatType ? 8 : 4;
      texB += w * h * d * bpp * (t.generateMipmaps && t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter ? 4 / 3 : 1);
    }
    const sz = this.renderer.getDrawingBufferSize(new THREE.Vector2()); const fbB = sz.x * sz.y * 8; // 颜色 + 深度模板，不含 MSAA 倍数（手机档不开抗锯齿）
    const MB = (b: number) => Math.round(b / 1048576 * 10) / 10;
    return { geometries: geos.size, geometryMB: MB(geoB), textures: texN, textureMB: MB(texB), framebufferMB: MB(fbB),
      heapMB: (performance as any).memory ? MB((performance as any).memory.usedJSHeapSize) : null, heapTotalMB: (performance as any).memory ? MB((performance as any).memory.totalJSHeapSize) : null,
      rendererGeometries: this.renderer.info.memory.geometries, rendererTextures: this.renderer.info.memory.textures };
  }
  /** 测量用：已编译的 shader 程序（名字 + 缓存键摘要），查哪些没被预热覆盖 */
  programList() { return (this.renderer.info.programs ?? []).map((p: any) => `${p.name} | ${String(p.cacheKey).replace(/\s+/g, ' ').slice(0, 400)}`); }
  /** 当前 fps（0.5 秒平均） */
  get fps() { return this.fpsV; }
  /** 测量脚本用：取窗口统计（平均 / p50 / p95 / 最大）后清空窗口 */
  snapshot(reset = true) {
    const h = this.hist; const n = h.length || 1;
    const ms = h.map(f => f.ms).sort((a, b) => a - b); const q = (p: number) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] ?? 0;
    const sec: Record<string, number> = {}; for (const s of PERF_SECTIONS) sec[s] = h.reduce((a, f) => a + (f.sec[s] ?? 0), 0) / n;
    const avg = ms.reduce((a, b) => a + b, 0) / n;
    const info = this.renderer.info;
    const out = { frames: h.length, avgMs: avg, fps: 1000 / avg, p50: q(0.5), p95: q(0.95), max: ms[ms.length - 1] ?? 0, longFrames50: ms.filter(m => m > 50).length,
      calls: h.reduce((a, f) => a + f.calls, 0) / n, tris: h.reduce((a, f) => a + f.tris, 0) / n, passes: this.passes, sec,
      geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
      heapMB: (performance as any).memory ? (performance as any).memory.usedJSHeapSize / 1048576 : null,
      pixelRatio: this.renderer.getPixelRatio(), prewarmMs: this.prewarmMs, extra: this.extra?.() ?? null, size: this.renderer.getDrawingBufferSize(new THREE.Vector2()).toArray() };
    if (reset) this.hist = [];
    return out;
  }
}
