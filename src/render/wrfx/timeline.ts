/** gap/vfx_ingame：五段时间轴（前摇 → 脱手/起势 → 飞行/持续 → 命中/峰值 → 消散）。
 *  每个特效一份 JSON（src/render/wrfx/timelines/*.json），毫秒为单位；每个数值都带 src（wad 路径 / 官方录屏文件名@帧号 / 模拟配置）。
 *  "dyn" 的段长由模拟事件决定（例：回城引导 8000ms 来自 config/recall.json，弹道飞行时长 = 距离 / 速度），JSON 里写明默认值和出处。 */
export type PhaseId = 'anticipation' | 'release' | 'sustain' | 'impact' | 'dissipation';
export interface Num { v: number; src: string }
export interface Phase { id: PhaseId; label: string; ms: number | 'dyn'; defaultMs?: number; src: string; layers?: string[] }
export interface Timeline { effect: string; name: string; phases: Phase[]; params: Record<string, Num | { v: number[]; src: string } | { v: string; src: string }> }
export const PHASES: PhaseId[] = ['anticipation', 'release', 'sustain', 'impact', 'dissipation'];
/** 第九轮：?wrp=<effect>.<key>=<值>;… 调试覆盖（一次录屏里试多组参数；默认空，不影响正常表现） */
const OV: Record<string, number> = {}; if (typeof location !== 'undefined') for (const kv of (new URLSearchParams(location.search).get('wrp') ?? '').split(';')) { const [kk, vv] = kv.split('='); if (kk && vv !== undefined && isFinite(+vv)) OV[kk] = +vv; }
export function num(tl: Timeline, k: string): number { const o = OV[tl.effect + '.' + k]; if (o !== undefined) return o; const p = tl.params[k]; if (!p || typeof p.v !== 'number') throw new Error('wrfx timeline 缺参数 ' + tl.effect + '.' + k); return p.v; }
export function vec(tl: Timeline, k: string): number[] { const p = tl.params[k]; if (!p || !Array.isArray(p.v)) throw new Error('wrfx timeline 缺参数 ' + tl.effect + '.' + k); return p.v; }
export function phaseMs(tl: Timeline, id: PhaseId): number { const p = tl.phases.find(x => x.id === id); if (!p) return 0; return p.ms === 'dyn' ? (p.defaultMs ?? 0) : p.ms; }
/** 分段线性：xs 升序（毫秒或 0–1），ys 同长 */
export function lerpCurve(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0]; const n = xs.length; if (x >= xs[n - 1]) return ys[n - 1];
  for (let i = 1; i < n; i++) if (x <= xs[i]) { const k = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return ys[i - 1] + (ys[i] - ys[i - 1]) * k; }
  return ys[n - 1];
}
