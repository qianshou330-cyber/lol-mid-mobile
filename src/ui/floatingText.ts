import * as THREE from 'three';
import { Text } from 'troika-three-text';
import { Icon, type UiLayer, type Screen } from './ui';

/**
 * 通用飘字层（gap #1，从 M5 金币飘字 src/ui/goldText.ts 抽出）：按原版 UI.wad `ux/floatingtext` 的 FloatTextFormattingData（运动 / 淡出 / 合并 / 图标）
 * 和 `ux/fonts` 的 GameFontDescription（字体 / 字号 / 描边 / 阴影 / 颜色）配置每种类型。类型表见 config/floating_text.json（含原版读数与推断说明）。
 * 只做表现，不改模拟；随机初速用本层自己的伪随机数（不碰 Math.random，浏览器 ?seed 对局不受影响）。
 *
 * 公共约定（与金币飘字相同，推断项见 README）：
 *  - 颜色：bin 里按 BGRA 存，配置里已换成显示 RGB。
 *  - continualForce 当作与初速相反的「重力」：y = startY + vy·t − ½·forceY·t²（屏幕向上为正）；x 同理（alternateRightLeft 时左右交替）。
 *  - 可合并（combinable）：同一类型、同一 key、仍在 decayDelay 内的飘字与新数值相加并刷新计时。
 *  - 不忽略队列（ignoreQueue=false）的类型：同一 key 的相邻两条至少间隔 mAnimatedTextQueueDelay（0.2s）出现。
 */
/** additive：加法混合（wad 里 mColor 的 alpha=0；图自带黑色底，推断是按加法叠）。只有暴击图标用 */
export interface FtIcon { url: string; w: number; h: number; ox: number; oy: number; additive?: boolean }
export interface FtType {
  font: string; fontCjk?: string; size: number; outline: number; shadow: [number, number]; color: number; outlineColor: number;
  /** 显示格式：@Value0@ 换成数值（stringtable，缺省 = 纯数字） */
  format?: string; negFormat?: string;
  vx?: [number, number]; vy: [number, number]; startX?: number; startY?: number; forceX?: number; forceY?: number;
  decayDelay: number; decay: number; scale?: number; shrinkTime?: number; shrinkScale?: number;
  alternate?: boolean; combinable?: boolean; ignoreQueue?: boolean; icon?: FtIcon; priority?: number;
  /** 同一类型同时最多几条（原版 mMaxFloatingTextItems=20 是全局上限；这里按类型各 20，保证金币飘字行为不变，见 README） */
  max?: number; z?: number;
  /** gameplay1 A1（手机峡谷伤害飘字，非 wad）：同一类型、同一 key，在第一条出现后 merge 秒内的新数值并进那一条（不刷新计时）；原版类型不设 */
  merge?: number;
  /** gameplay1 A1：同一 key 在 0.5 s 内连续出现的新条目在最近 3 条之上再错开 stagger（≈字高）像素，不叠在一起（非 wad，仅手机峡谷伤害） */
  stagger?: number;
  /** gameplay1 A6：wad followSource —— 飘字跟着来源单位走（push 时传 src；不传 = 原地） */
  follow?: boolean;
}
const NON_LATIN = /[^\u0000-\u024f\u2000-\u206f]/;
export const FT_QUEUE_DELAY = 0.2; // UX/FloatingText/Config mAnimatedTextQueueDelay

interface Item {
  type: FtType; tname: string; key: string | number; amount: number;
  wx: number; wz: number; wy: number; t0: number; born: number; stack: number; vx: number; vy: number;
  group: THREE.Group; main: any; shadow: any; icon: Icon | null; src?: { x: number; z: number };
  /** 审查 P1-4：从池里取出来的条目，等 troika 把新文字排版完（textRenderInfo 换成新对象）再显示，避免闪一帧上一条的旧数字 */
  wait?: { main: unknown; shadow: unknown } | null;
}
/** 审查 P1-4：飘字空闲池条目（按 tname 分池；type 对象不同的不复用） */
interface Pooled { type: FtType; group: THREE.Group; main: any; shadow: any; icon: Icon | null }

export class FloatingTextLayer {
  private items: Item[] = [];
  /** 审查 P1-4：按 tname 的空闲池（remove 回池，dispose 才真正释放） */
  private pool = new Map<string, Pooled[]>();
  /** 只读统计（__game.perf()）：新建 / 复用次数 */
  private stats = { created: 0, reused: 0 };
  poolStats() { let free = 0; for (const a of this.pool.values()) free += a.length; return { live: this.items.length, free, created: this.stats.created, reused: this.stats.reused }; }
  private tmp = new THREE.Vector3();
  private seed = 12345; private side = new Map<string | number, number>(); private lastAt = new Map<string, number>();
  /** M5.4：迷雾可见性。返回 false 则本条不出现 / 立刻隐藏（例如目标走进草丛） */
  canShow: ((key: string | number) => boolean) | null = null;
  constructor(private ui: UiLayer, private screen: Screen, warm: { font: string; size: number }[] = []) {
    // 预热字体，避免第一帧文字还没 SDF 好
    for (const w of warm) { const t = new Text(); t.font = w.font; t.fontSize = w.size; t.text = '+0123456789'; t.visible = false; this.screen.root.add(t); this.ui.sync(t); }
  }
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  private range(r: [number, number] | undefined) { if (!r) return 0; return r[0] === r[1] ? r[0] : r[0] + (r[1] - r[0]) * this.rnd(); }
  static format(t: FtType, n: number) { const f = n < 0 && t.negFormat ? t.negFormat : t.format; return f ? f.replace('@Value0@', String(n)) : String(n); }

  /** 新增一条（或合并进已有的一条）。key：合并 / 排队 / 左右交替的分组（例如目标单位 id） */
  push(tname: string, type: FtType, amount: number, x: number, z: number, y: number, now: number, key: string | number = 0, src?: { x: number; z: number }) {
    if (amount === 0) return;
    if (this.canShow && !this.canShow(key)) return;
    if (type.merge) {
      let live: Item | undefined; { const its = this.items, mg = type.merge!; for (let i = 0; i < its.length; i++) { const it = its[i]; if (it.tname === tname && it.key === key && now - it.born < mg && now >= it.born) { live = it; break; } } } // r3 alloc_p2：下标循环代替 find 闭包（首个匹配，语义同）
      if (live) { live.amount += amount; this.setText(live, FloatingTextLayer.format(type, live.amount)); return; }
    }
    if (type.combinable) {
      let live: Item | undefined; { const its = this.items, dd = type.decayDelay; for (let i = 0; i < its.length; i++) { const it = its[i]; if (it.tname === tname && it.key === key && now - it.t0 < dd) { live = it; break; } } }
      if (live) { live.amount += amount; live.wx = x; live.wz = z; live.wy = y; live.t0 = now; this.setText(live, FloatingTextLayer.format(type, live.amount)); return; }
    }
    let t0 = now;
    if (!type.ignoreQueue) { const qk = tname + ':' + key; const last = this.lastAt.get(qk); if (last !== undefined && last + FT_QUEUE_DELAY > now) t0 = last + FT_QUEUE_DELAY; if (t0 - now > 1) return; this.lastAt.set(qk, t0); }
    const max = type.max ?? 20; let same = 0; for (const it of this.items) if (it.tname === tname) same++; // 审查 P1-4：不再 filter / slice 建数组
    while (same >= max) { let i = -1; const its = this.items; for (let j = 0; j < its.length; j++) if (its[j].tname === tname) { i = j; break; } if (i < 0) break; this.remove(its[i]); same--; } // 仍按出现顺序淘汰最老的同类
    let stack = 0; if (type.stagger) { let n = 0; for (const it of this.items) if (it.key === key && it.type.stagger && it.born <= now && now - it.born < 0.5 && n++ < 3) stack = Math.max(stack, it.stack + it.type.stagger); }
    let vx = this.range(type.vx); if (type.alternate && vx) { const s = (this.side.get(key) ?? -1) * -1; this.side.set(key, s); vx *= s; }
    const vy = this.range(type.vy);
    const str = FloatingTextLayer.format(type, amount);
    const free = this.pool.get(tname); let pi = -1; if (free) for (let i = free.length - 1; i >= 0; i--) if (free[i].type === type) { pi = i; break; }
    if (pi >= 0) { // 审查 P1-4：从池里取（同 tname、同 type 对象）：换文字 / 复位，挂回本层屏幕
      const fr = free!; const P = fr[pi]; for (let j = pi; j < fr.length - 1; j++) fr[j] = fr[j + 1]; fr.length--; this.stats.reused++; // 取出并保持其余顺序（原来 splice(pi, 1)[0] 每次建一个 1 元素数组）
      const { group, main, shadow, icon } = P; this.screen.root.add(group); group.visible = false;
      const font = NON_LATIN.test(str) && type.fontCjk ? type.fontCjk : type.font;
      const changed = main.text !== str || main.font !== font || shadow.text !== str || shadow.font !== font;
      const it: Item = { type, tname, key, amount, wx: x, wz: z, wy: y, t0, born: now, stack, vx, vy, group, main, shadow, icon, src: type.follow ? src : undefined, wait: changed ? { main: main.textRenderInfo, shadow: shadow.textRenderInfo } : null };
      if (changed) { main.font = font; shadow.font = font; main.text = str; shadow.text = str; }
      this.items.push(it); this.ui.sync(main); this.ui.sync(shadow);
      return;
    }
    this.screen.build(() => {
      const group = new THREE.Group();
      const shadow = this.makeText(type, str, true); const main = this.makeText(type, str, false);
      const icon = type.icon ? new Icon(this.ui, { x: 0, y: 0, w: type.icon.w, h: type.icon.h }, type.icon.url, type.z ?? 16) : null;
      if (icon && type.icon?.additive) icon.mat.blending = THREE.AdditiveBlending;
      group.add(shadow); group.add(main); if (icon) group.add(icon.obj);
      this.screen.root.add(group); this.stats.created++;
      this.items.push({ type, tname, key, amount, wx: x, wz: z, wy: y, t0, born: now, stack, vx, vy, group, main, shadow, icon, src: type.follow ? src : undefined });
      this.ui.sync(main); this.ui.sync(shadow);
      if (t0 > now) group.visible = false;
    });
  }

  update(now: number, camera: THREE.Camera, width: number, height: number) {
    // 审查 P1-4：原地压缩（保持出现顺序；到期的回池），不再每删一条整表 filter
    const items = this.items; let w = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; const T = it.type; const t = now - it.t0;
      if (t >= T.decayDelay + T.decay) { this.recycle(it); continue; }
      items[w++] = it;
      if (t < 0) { it.group.visible = false; continue; } // 排队中
      if (it.wait) { if (it.main.textRenderInfo === it.wait.main || it.shadow.textRenderInfo === it.wait.shadow) { it.group.visible = false; continue; } it.wait = null; } // 池里取出的：新文字还没排好
      const alpha = t < T.decayDelay ? 1 : Math.max(0, 1 - (t - T.decayDelay) / T.decay);
      // 屏幕向上为正：初速向上，continualForce 按重力（向下，推断，见文件头）
      const up = (T.startY ?? 0) + it.stack + it.vy * t - 0.5 * (T.forceY ?? 0) * t * t;
      const side = Math.sign(it.vx) || 1; const dx = (T.startX ?? 0) * side + it.vx * t - 0.5 * (T.forceX ?? 0) * side * t * t;
      if (it.src) { it.wx = it.src.x; it.wz = it.src.z; } // gameplay1 A6：followSource
      const p = this.tmp.set(-it.wx, it.wy, it.wz).project(camera);
      if (p.z > 1) { it.group.visible = false; continue; }
      if (this.canShow && !this.canShow(it.key)) { it.group.visible = false; continue; }
      it.group.visible = true;
      const sx = (p.x + 1) / 2 * width + dx, sy = (1 - p.y) / 2 * height - up;
      // shrinkTime 内从 (1+shrinkScale) 倍缩到 1 倍（推断，见 README）
      const sc = (T.scale ?? 1) * (T.shrinkTime && t < T.shrinkTime ? 1 + (T.shrinkScale ?? 0) * (1 - t / T.shrinkTime) : 1);
      this.layout(it, sx, sy, alpha, sc);
    }
    items.length = w;
  }

  clear() { while (this.items.length) this.remove(this.items[0]); this.side.clear(); this.lastAt.clear(); }
  /** 审查 P1-4：真正释放（清空在显示的 + 空闲池里的 troika Text / 图标）。回大厅用 clear()（留池，下局复用） */
  dispose() { this.clear(); for (const a of this.pool.values()) for (const P of a) this.destroy(P); this.pool.clear(); }
  count(tname?: string) { return tname ? this.items.filter(i => i.tname === tname).length : this.items.length; }

  private makeText(T: FtType, str: string, isShadow: boolean) {
    const t = new Text();
    t.font = NON_LATIN.test(str) && T.fontCjk ? T.fontCjk : T.font;
    t.fontSize = T.size;
    t.text = str;
    t.color = isShadow ? T.outlineColor : T.color;
    t.anchorX = 'left'; t.anchorY = 'middle';
    t.outlineWidth = isShadow ? 0 : T.outline;
    t.outlineColor = T.outlineColor;
    t.outlineOpacity = 1;
    t.fillOpacity = 1;
    const z = T.z ?? 16; t.renderOrder = isShadow ? z - 1 : z;
    (t.material as THREE.Material).depthTest = false;
    (t.material as THREE.Material).depthWrite = false;
    (t.material as THREE.Material).transparent = true;
    return t;
  }

  private setText(it: Item, str: string) {
    const font = NON_LATIN.test(str) && it.type.fontCjk ? it.type.fontCjk : it.type.font;
    it.main.font = font; it.shadow.font = font;
    it.main.text = str; it.shadow.text = str;
    this.ui.sync(it.main); this.ui.sync(it.shadow);
  }

  private layout(it: Item, sx: number, sy: number, alpha: number, sc: number) {
    const T = it.type; const ic = T.icon;
    const info = it.main.textRenderInfo;
    const tw = (info?.blockBounds ? (info.blockBounds[2] - info.blockBounds[0]) : T.size * Math.max(2, String(it.amount).length + 1) * 0.55) * sc;
    const iw = ic ? (ic.w + ic.ox) * sc : 0;
    const total = iw + tw;
    const left = sx - total / 2;
    const textX = left + iw;
    const textY = sy;
    it.main.position.set(textX, -textY, 0);
    it.shadow.position.set(textX + T.shadow[0] * sc, -(textY + T.shadow[1] * sc), 0);
    if (sc !== 1 || it.main.scale.x !== 1) { it.main.scale.setScalar(sc); it.shadow.scale.setScalar(sc); }
    if (it.icon && ic) it.icon.layout({ x: left, y: textY - ic.h * sc / 2 + ic.oy * sc, w: ic.w * sc, h: ic.h * sc });
    it.main.fillOpacity = it.main.outlineOpacity = alpha;
    it.shadow.fillOpacity = alpha;
    (it.main.material as THREE.Material).opacity = 1;
    (it.shadow.material as THREE.Material).opacity = 1;
    it.icon?.setOpacity(alpha);
  }

  /** 从 items 摘掉并回池（保持其它条目顺序） */
  private remove(it: Item) {
    const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1);
    this.recycle(it);
  }
  /** 审查 P1-4：隐藏并放回空闲池（不 dispose；同类池满 max 条后多出来的才真正释放） */
  private recycle(it: Item) {
    it.group.visible = false; it.wait = null;
    let a = this.pool.get(it.tname); if (!a) this.pool.set(it.tname, (a = []));
    const P: Pooled = { type: it.type, group: it.group, main: it.main, shadow: it.shadow, icon: it.icon };
    if (a.length >= (it.type.max ?? 20)) this.destroy(P); else a.push(P);
  }
  private destroy(P: Pooled) {
    P.main.dispose?.(); P.shadow.dispose?.();
    if (P.icon) { P.icon.remove(); P.icon.dispose(); } P.group.removeFromParent();
  }
}

import FT from '../../config/floating_text.json';
const hex = (s: string) => parseInt(s.replace('#', ''), 16);
/** config/floating_text.json → FtType（字体别名换成 URL、颜色字符串换成数值） */
export const FT_TYPES: Record<string, FtType> = Object.fromEntries(Object.entries((FT as any).types as Record<string, any>).map(([k, v]) => {
  const f = (FT as any).fonts as Record<string, string>;
  return [k, { ...v, font: f[v.font] ?? v.font, fontCjk: v.fontCjk ? f[v.fontCjk] ?? v.fontCjk : undefined, color: hex(v.color), outlineColor: hex(v.outlineColor) } as FtType];
}));
