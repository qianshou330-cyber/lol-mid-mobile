/**
 * 桌面性能：画质档（高 / 中 / 低）。只改渲染层的用法（分辨率、抗锯齿、扭曲后处理、粒子密度、小地图刷新率），不换任何原版素材，不碰模拟。
 *
 * 三档设置（数值见 TIERS）：
 *   高：像素比上限 1.5、开抗锯齿、开热浪扭曲、粒子 100%、小地图 30 次/秒 —— 除了像素比上限（原来是 2），和改动前画面一致
 *   中：像素比上限 1.25、开抗锯齿、开热浪扭曲、粒子 100%、小地图 20 次/秒
 *   低：像素比上限 1、关抗锯齿（刷新后生效）、关热浪扭曲、持续发射的粒子 60%（一次性爆发的不减）、小地图 10 次/秒
 *
 * 默认「自动」：先按 GPU 字符串 / CPU 核数 / 内存猜一档（guessLevel），进对局后再用实测帧时间回退（AutoMonitor）：
 *   开局（或换档）后先等 3 秒（预热、首帧编译不算），再看 4 秒平均帧时间，超过 22ms（不到约 45 fps）就降一档，最多降到低；
 *   降档结果按 GPU 字符串存进 localStorage，下次直接从这一档开始（换了显卡会重新猜）。
 * 玩家手动选的档（设置面板 / localStorage aram3d.quality）优先，不自动降。URL ?q=high|mid|low 可临时指定（不保存，测量用）。
 *
 * 手机（perf/mobile）：触屏设备（wantTouchUi()，含 ?touch=1）改用 MOBILE_TIERS 这套档位表，档名同样是 高/中/低/自动，桌面 TIERS 数值一个不动。
 *   手机三档都关抗锯齿、关热浪扭曲；像素比上限 1.5 / 1.25 / 1；持续发射粒子 80% / 60% / 40%；低档单发射器粒子上限 256 → 96。
 *   默认「自动」，起点一律手机低（德邦/牵手：手机默认降像素比、关抗锯齿、减粒子），实测够快再往上升；自动档在手机上能升能降（见 Quality.frame），桌面自动档仍只降。
 *   判定手机：触屏（wantTouchUi）或 GPU 字符串是安卓移动 GPU（Mali / Adreno / PowerVR）。不按 "Apple GPU" 判，因为 Mac 上的 Safari 也报这个，会把桌面改掉。
 *   手机三档贴图最大边长 512（textures.ts：BC 贴图跳过 2048/1024 两级 mip，显存约 1/16；见 INTERFACE.md）。
 *   URL：?quality=high|mid|low|auto 与 ?q= 同义（quality 优先），不保存；auto 表示忽略已保存的手动档。
 * 给其他模块读档位：getQuality() / onQualityChange() / window 事件 'aram3d:quality'（接口说明见 /workspace/share/aram3d/gaps/mobile_perf/INTERFACE.md）。
 */
import { wantTouchUi } from '../ui/touch/touchDetect';
export type QLevel = 'high' | 'mid' | 'low';
export type QChoice = QLevel | 'auto';
export interface QTier {
  name: string; pixelRatioCap: number; antialias: boolean; distortion: boolean; particleRate: number; minimapMs: number;
  /** 单个发射器同时存在的粒子上限（vfx/runtime.ts 的 vfxPerf.maxPerEmitter）；桌面三档都是原来的 256 */
  maxPerEmitter: number;
  /** 是否手机档表 */
  mobile: boolean;
  /** ctex 贴图最大边长（textures.ts 按它跳过大的 mip 级；0 = 不限，桌面三档都是 0）。只在贴图创建时读，换档不重载已建好的贴图 */
  maxTextureSize: number;
  /** 审查 P1-1：选择性泛光（bloom.ts）。桌面三档 true（与改动前默认开启一致）；手机三档 false（泛光要把特效层再画一遍 + 16 个半精度全屏 pass，手机填充率扛不住）。URL ?bloom=1/0 可强开 / 强关 */
  bloom: boolean;
}
export const TIERS: Record<QLevel, QTier> = {
  high: { name: '高', pixelRatioCap: 1.5, antialias: true, distortion: true, particleRate: 1, minimapMs: 33, maxPerEmitter: 256, mobile: false, maxTextureSize: 0, bloom: true },
  mid: { name: '中', pixelRatioCap: 1.25, antialias: true, distortion: true, particleRate: 1, minimapMs: 50, maxPerEmitter: 256, mobile: false, maxTextureSize: 0, bloom: true },
  low: { name: '低', pixelRatioCap: 1, antialias: false, distortion: false, particleRate: 0.6, minimapMs: 100, maxPerEmitter: 256, mobile: false, maxTextureSize: 0, bloom: true },
};
/** 手机档表。横屏 844×390 CSS × DPR3 原生 ≈ 2.96MP；1.5 → 0.74MP、1.25 → 0.51MP、1 → 0.33MP（手机 GPU 主要卡填充率，推断） */
export const MOBILE_TIERS: Record<QLevel, QTier> = {
  high: { name: '高', pixelRatioCap: 1.5, antialias: false, distortion: false, particleRate: 0.8, minimapMs: 66, maxPerEmitter: 256, mobile: true, maxTextureSize: 512, bloom: false },
  mid: { name: '中', pixelRatioCap: 1.25, antialias: false, distortion: false, particleRate: 0.6, minimapMs: 100, maxPerEmitter: 256, mobile: true, maxTextureSize: 512, bloom: false },
  low: { name: '低', pixelRatioCap: 1, antialias: false, distortion: false, particleRate: 0.4, minimapMs: 150, maxPerEmitter: 96, mobile: true, maxTextureSize: 512, bloom: false },
};
/** 手机内存预算（MB，推断，依据见 INTERFACE.md §4：WebKit bug 277848 / 190518）。给素材加载做约束用，运行时不强制 */
export const MOBILE_BUDGET = { safeMB: 600, hardMB: 1000, maxParallelChunks: 5, maxChunkMB: 24 } as const;
const ORDER: QLevel[] = ['high', 'mid', 'low'];
const KEY = 'aram3d.quality', AUTO_KEY = 'aram3d.quality.auto', AUTO_KEY_M = 'aram3d.quality.auto.m';
const isLevel = (s: unknown): s is QLevel => s === 'high' || s === 'mid' || s === 'low';

/** 在建 WebGLRenderer 之前取 GPU 字符串（临时 canvas，用完释放上下文） */
export function gpuInfo(): { renderer: string; vendor: string } {
  try {
    const c = document.createElement('canvas'); const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return { renderer: '', vendor: '' };
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    const r = { renderer: String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''), vendor: String(gl.getParameter(e ? e.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? '') };
    gl.getExtension('WEBGL_lose_context')?.loseContext(); return r;
  } catch { return { renderer: '', vendor: '' }; }
}
/** 按硬件猜档（推断规则，见 REPORT.md）：软件渲染 → 低；核显 / 移动 GPU → 中；独显 / Apple M 系列 → 高；再按核数、内存封顶 */
export function guessLevel(gpu: string, cores = navigator.hardwareConcurrency || 4, memGB = (navigator as any).deviceMemory as number | undefined): QLevel {
  const g = gpu.toLowerCase(); let lv: QLevel = 'high';
  if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(g)) lv = 'low';
  else if (/intel/.test(g) && !/\barc\b/.test(g)) lv = 'mid'; // Intel HD / UHD / Iris 核显（Arc 独显除外）
  else if (/mali|adreno|powervr|apple gpu|videocore/.test(g)) lv = 'mid';
  else if (/radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|radeon r\d graphics/.test(g)) lv = 'mid'; // AMD APU 核显
  if (cores <= 2) lv = 'low';
  else if ((cores <= 4 || (memGB !== undefined && memGB <= 4)) && lv === 'high') lv = 'mid';
  return lv;
}

let current: Quality | null = null;
const listeners = new Set<(t: QTier, lv: QLevel) => void>();
/** 当前画质实例（gameApp 在建 renderer 前创建；之前返回 null） */
export function getQuality() { return current; }
/** 是否在用手机档表 */
export function isMobileQuality() { return current?.mobile ?? false; }
/** 订阅档位变化（手动切换、自动升降、首次 apply 都会通知）；返回取消订阅函数。只许影响渲染，别碰进 sim 的东西 */
export function onQualityChange(cb: (t: QTier, lv: QLevel) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }

export class Quality {
  choice: QChoice; level: QLevel; readonly gpu: string; readonly guessed: QLevel;
  /** 手机档表（触屏设备） */
  readonly mobile: boolean;
  /** 渲染器创建时用的抗锯齿（WebGL 上下文建好后改不了，换档后要刷新才生效） */
  readonly antialiasAtStart: boolean;
  /** 换档回调（gameApp 里把像素比、扭曲、粒子、小地图间隔套上去） */
  onApply: ((t: QTier, lv: QLevel) => void) | null = null;
  private readonly urlForced: boolean;
  constructor(mobile?: boolean) {
    const gi = gpuInfo(); this.gpu = gi.renderer || gi.vendor;
    this.mobile = mobile ?? (wantTouchUi() || /mali|adreno|powervr/i.test(this.gpu));
    this.guessed = this.mobile ? 'low' : guessLevel(this.gpu); // 手机起点一律低，靠实测往上升
    const sp = new URLSearchParams(location.search); const url = sp.get('quality') ?? sp.get('q');
    this.urlForced = isLevel(url) || url === 'auto';
    const saved = localStorage.getItem(KEY);
    this.choice = isLevel(url) ? url : url === 'auto' ? 'auto' : isLevel(saved) ? saved : 'auto';
    this.level = this.choice === 'auto' ? this.autoStart() : this.choice;
    this.antialiasAtStart = this.tiers[this.level].antialias;
    current = this;
  }
  private get tiers() { return this.mobile ? MOBILE_TIERS : TIERS; }
  private get autoKey() { return this.mobile ? AUTO_KEY_M : AUTO_KEY; }
  /** 自动档的起点：上次在同一块 GPU 上实测回退到的档，没有就用猜的档（手机可以记住升上去的档） */
  private autoStart(): QLevel {
    try { const a = JSON.parse(localStorage.getItem(this.autoKey) ?? 'null'); if (a && a.gpu === this.gpu && isLevel(a.level) && (this.mobile || ORDER.indexOf(a.level) >= ORDER.indexOf(this.guessed))) return a.level; } catch { /* 坏数据当没有 */ }
    return this.guessed;
  }
  get tier() { return this.tiers[this.level]; }
  /** 当前档的显示名，例如「中（自动）」 */
  get label() { return `${this.mobile ? '手机' : ''}${this.tier.name}${this.choice === 'auto' ? '（自动）' : ''}`; }
  /** 抗锯齿和当前档不一致（换档后没刷新） */
  get needsReload() { return this.tier.antialias !== this.antialiasAtStart; }
  apply() {
    this.onApply?.(this.tier, this.level);
    for (const cb of listeners) cb(this.tier, this.level);
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('aram3d:quality', { detail: { level: this.level, choice: this.choice, tier: this.tier, mobile: this.mobile } }));
  }
  /** 玩家手动选档（保存）；选「自动」时从猜的档重新开始 */
  choose(c: QChoice) {
    this.choice = c; localStorage.setItem(KEY, c);
    if (c === 'auto') { localStorage.removeItem(this.autoKey); this.level = this.guessed; this.noUp.clear(); } else this.level = c;
    this.mon.reset(); this.fastWins = 0; this.apply();
  }
  /** 自动档：每帧喂帧间隔（毫秒），只在对局里、选的是「自动」时生效 */
  private mon = new AutoMonitor();
  /** 手机：连续"快"窗口数；因为卡而降下来的档本局不再升回去（防来回抖） */
  private fastWins = 0; private noUp = new Set<QLevel>();
  frame(ms: number, inGame: boolean) {
    if (this.choice !== 'auto' || !inGame) { this.mon.reset(); this.fastWins = 0; return; }
    if (!this.mobile) { // 桌面：和原来完全一样，只降
      if (this.mon.feed(ms) && this.level !== 'low') this.step(+1);
      return;
    }
    const avg = this.mon.feedAvg(ms); if (avg === null) return;
    if (avg > AutoMonitor.MOBILE_DOWN_MS) { this.fastWins = 0; if (this.level !== 'low') { this.noUp.add(this.level); this.step(+1); } }
    else if (avg < AutoMonitor.MOBILE_UP_MS) {
      const up = ORDER[ORDER.indexOf(this.level) - 1];
      if (up && !this.noUp.has(up) && ++this.fastWins >= AutoMonitor.MOBILE_UP_WINS) { this.fastWins = 0; this.step(-1); }
    } else this.fastWins = 0;
  }
  private step(d: 1 | -1) {
    this.level = ORDER[ORDER.indexOf(this.level) + d];
    localStorage.setItem(this.autoKey, JSON.stringify({ gpu: this.gpu, level: this.level }));
    console.info(`[画质] 自动${d > 0 ? '降' : '升'}到「${this.tier.name}」（平均帧时间 ${this.mon.lastAvg.toFixed(1)}ms）`);
    this.mon.reset(); this.apply();
  }
}
/** 帧时间监视：先等 WARM 秒，再看 WIN 秒的平均帧时间；超过阈值返回 true */
class AutoMonitor {
  static WARM = 3000; static WIN = 4000; static LIMIT_MS = 22;
  /** 手机自动档：平均帧间隔 > 28ms（不到约 36fps）降一档；< 18.5ms（基本贴着 60Hz 垂直同步）连续 2 个窗口升一档 */
  static MOBILE_DOWN_MS = 28; static MOBILE_UP_MS = 18.5; static MOBILE_UP_WINS = 2;
  private t = 0; private sum = 0; private n = 0; lastAvg = 0;
  reset() { this.t = 0; this.sum = 0; this.n = 0; }
  feed(ms: number): boolean {
    if (ms > 250) return false; // 切到后台 / 断点：不算
    this.t += ms; if (this.t < AutoMonitor.WARM) return false;
    this.sum += ms; this.n++;
    if (this.sum < AutoMonitor.WIN) return false;
    this.lastAvg = this.sum / this.n; const slow = this.lastAvg > AutoMonitor.LIMIT_MS;
    this.t = AutoMonitor.WARM; this.sum = 0; this.n = 0; // 下一个窗口不用再等预热
    return slow;
  }
  /** 同一套窗口，但把平均值交出去（手机双向用）；窗口没满返回 null */
  feedAvg(ms: number): number | null {
    if (ms > 250) return null;
    this.t += ms; if (this.t < AutoMonitor.WARM) return null;
    this.sum += ms; this.n++;
    if (this.sum < AutoMonitor.WIN) return null;
    this.lastAvg = this.sum / this.n;
    this.t = AutoMonitor.WARM; this.sum = 0; this.n = 0;
    return this.lastAvg;
  }
}
/** 像素比：devicePixelRatio 和当前档上限取小 */
export function pixelRatioFor(t: QTier) { return Math.min(window.devicePixelRatio || 1, t.pixelRatioCap); }
