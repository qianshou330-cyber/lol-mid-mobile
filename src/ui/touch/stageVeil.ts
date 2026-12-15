/**
 * video_pixel_1to1_v6：峡谷手机端切页过渡（照 Wild Rift 官方录像 17_match-found-2 / 15_loading-transition 的节奏）。
 * 只是表现层：一个 pointer-events:none 的全屏 DOM 层（盖住 WebGL 画布和局内 DOM HUD），每帧由 gameApp.frame(dt) 推进（录屏 ?capture 按虚拟时间，真机按真实帧时间）。
 *   ready  ：匹配成功 → 白青光爆 0.10 s 冲到顶，0.38 s 收掉（官方：蓝色流光 → 白闪 → 圆环落定）
 *   fade   ：进 5v5 房间 / 备战（最终阶段）→ 深藏青 0.85 → 0，0.32 s（同 pageEnter 的 --hex-ease-out）
 *   portal ：备战 → 加载页 → 传送门中心白青光爆 0.14 s 铺满，0.6 s 内透出加载页（官方：传送门白闪 → 绿色隧道 → 加载卡片淡入）
 *   game   ：加载页 → 局内 → 黑场 1 → 0，0.55 s（遮住加载页与 HUD 同帧混叠）
 * 不改任何流程 / 模拟；分路图（#wr-intro）不受影响，保持静止。
 */
type Kind = 'ready' | 'fade' | 'portal' | 'game';
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
export class StageVeil {
  private el: HTMLDivElement; private t = 0; private kind: Kind | null = null; private dur = 0;
  constructor() {
    const d = this.el = document.createElement('div'); d.id = 'wr-veil';
    d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147480000;opacity:0;display:none';
    document.body.appendChild(d);
  }
  play(kind: Kind) {
    this.kind = kind; this.t = 0; const s = this.el.style; s.display = 'block';
    this.dur = kind === 'ready' ? 0.48 : kind === 'fade' ? 0.32 : kind === 'portal' ? 0.74 : 0.55;
    s.background = kind === 'ready' ? 'radial-gradient(circle at 50% 45%, rgba(255,255,255,1) 0%, rgba(214,246,255,.95) 18%, rgba(120,210,255,.55) 38%, rgba(10,40,70,.0) 70%)'
      : kind === 'portal' ? 'radial-gradient(circle at 50% 42%, #ffffff 0%, #d8fbff 22%, #7fe0e8 42%, #1d6a6a 70%, #0a2a2c 100%)'
      : kind === 'game' ? '#000' : '#060d18';
    this.apply();
  }
  private apply() {
    const s = this.el.style, k = this.kind; if (!k) return; const t = this.t;
    let a = 0;
    if (k === 'ready') a = t < 0.1 ? ease(t / 0.1) : 1 - ease((t - 0.1) / 0.38);
    else if (k === 'fade') a = 0.85 * (1 - ease(t / 0.32));
    else if (k === 'portal') a = t < 0.14 ? ease(t / 0.14) : 1 - ease((t - 0.14) / 0.6);
    else a = 1 - ease(t / 0.55);
    s.opacity = String(Math.max(0, a));
    if (k === 'ready' || k === 'portal') s.transform = 'scale(' + (1 + 0.25 * Math.min(1, t / this.dur)) + ')';
    else s.transform = '';
    if (t >= this.dur) { this.kind = null; s.display = 'none'; s.opacity = '0'; }
  }
  tick(dt: number) { if (!this.kind) return; this.t += Math.min(dt, 0.1); this.apply(); }
  get active() { return this.kind; }
}
