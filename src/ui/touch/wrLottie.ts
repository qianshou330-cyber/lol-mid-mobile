/**
 * gap/wr_ui polish4：海克斯金青 Lottie 小动效（获得物品揭晓 / 任务领奖 / 积分宝箱待领与开箱）。
 * 运行时 = lottie-web 5.13 的 lottie_light（只有 SVG 渲染器，MIT，src/vendor/），只在峡谷手机端用到时才动态 import（独立分包，不进首包、大乱斗不加载）。
 * 渲染：在 UI 坐标 (cx, cy) 处叠一个 position:fixed 的 DOM 方块（pointer-events:none、contain:strict），画在 WebGL 画布之上；
 * anchor（Three 节点）脱离 UI 场景或不可见时自动销毁，非循环动画播完自毁。不用 box-shadow / backdrop-filter / will-change。
 */
import type * as THREE from 'three';
import type { UiLayer } from '../ui';
import { onTick } from './wrStyle';
import { LOTTIE, type LottieKind } from './wrLottieData';

let lib: Promise<any> | null = null;
/** 按需加载 lottie_light（UMD，加载后挂在 globalThis.lottie） */
export const lottieLib = () => (lib ??= import('../../vendor/lottie_light.min.js').then(() => (globalThis as any).lottie));
const cache = new Map<LottieKind, any>();
const data = (k: LottieKind) => { let d = cache.get(k); if (!d) cache.set(k, (d = LOTTIE[k]())); return JSON.parse(JSON.stringify(d)); };
const vis = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
/** 录屏用的手动时钟（只有录屏脚本设了 window.__wrLottieManual 才生效）：__wrLottieStep(dt) 推进所有动画 */
type Man = { t: number; list: { anim: any; t0: number; loop: boolean; kill: () => void; dead: () => boolean }[] };
const MANUAL = (): Man | null => { const w = globalThis as any; if (!w.__wrLottieManual) return null; if (!w.__wrLottieMan) { const m: Man = (w.__wrLottieMan = { t: 0, list: [] });
  w.__wrLottieStep = (dt: number) => { m.t += dt; m.list = m.list.filter(e => { if (e.dead()) return false; const fr = (m.t - e.t0) * 30, op = e.anim.totalFrames; if (!e.loop && fr >= op) { e.kill(); return false; } e.anim.goToAndStop(e.loop ? fr % op : fr, true); return true; }); return m.list.length; }; }
  return w.__wrLottieMan; };
export interface LottieHandle { kill(): void; el: HTMLDivElement; ready: Promise<void> }
/** 播放一个 Lottie：cx / cy / size 都是 UI 坐标；loop = 循环（宝箱待领）；anchor = 跟随其生命周期的节点 */
export function wrLottie(ui: UiLayer, kind: LottieKind, cx: number, cy: number, size: number, o: { loop?: boolean; anchor?: THREE.Object3D; z?: number; onDone?: () => void } = {}): LottieHandle {
  const el = document.createElement('div'); el.className = 'wr-lottie'; el.dataset.kind = kind;
  const [x0, y0] = ui.uiToClient(cx - size / 2, cy - size / 2), [x1] = ui.uiToClient(cx + size / 2, cy);
  const w = x1 - x0;
  el.style.cssText = `position:fixed;left:${x0}px;top:${y0}px;width:${w}px;height:${w}px;pointer-events:none;z-index:${o.z ?? 60};contain:strict`;
  document.body.appendChild(el);
  let anim: any = null, dead = false;
  const kill = () => { if (dead) return; dead = true; try { anim?.destroy(); } catch { /* 已销毁 */ } el.remove(); };
  const ready = lottieLib().then(L => {
    if (dead || !L) return;
    const man = MANUAL();
    anim = L.loadAnimation({ container: el, renderer: 'svg', loop: !!o.loop, autoplay: !man, animationData: data(kind), rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: false } });
    if (!o.loop) anim.addEventListener('complete', () => { o.onDone?.(); kill(); });
    if (man) man.list.push({ anim, t0: man.t, loop: !!o.loop, kill: () => { o.onDone?.(); kill(); }, dead: () => dead });
  }).catch(() => kill());
  if (o.anchor) onTick(ui, o.anchor, () => { if (!vis(o.anchor!)) kill(); }, true, kill);
  return { kill, el, ready };
}
