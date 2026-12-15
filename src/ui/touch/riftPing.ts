import { hudSound } from '../../audio/hudSound'; // gameplay1 A2
/**
 * T-33 V1：峡谷手机版信号（撤退 / 危险）——只做视觉和交互。
 *  - 信号状态只放在这个前端对象里：不进指令队列、不碰 sim、电脑队友不响应、不进哈希。
 *  - 参考录屏 kf_t0408_00 / hud_crops/toast_ping_chat.png / tl_ping_danger.png：
 *    屏幕上方提示条（左圆头像 + 右红渐变 + 粉红细边，居中文字）、小地图红色「!」圈、地面红圈 + 红「!」。
 *  - 交互（推断，录屏看不出具体手势）：点信号键 = 在自己脚下发信号；键亮着的 3 秒内点小地图 = 把这条信号改标到点的位置。
 *  - 只在 #tc-root.map11 创建；大乱斗不建任何节点。
 */
import type { World, Unit } from '../../game/sim/world';

export type PingKind = 'retreat' | 'danger' | 'attack' | 'omw'; // release_full P1-2：右侧竖排小圆键加「进攻」「正在路上」两种（同一套前端信号，不碰 sim）
interface Ping { kind: PingKind; x: number; z: number; t0: number; icon: string; ground: HTMLElement; sx?: number; sy?: number; }
interface Toast { e: HTMLElement; t0: number; }
const TEXT: Record<PingKind, string> = { retreat: '撤退!', danger: '危险!', attack: '进攻!', omw: '正在路上!' }; // 文案按牵手 14:08「撤退和危险」；录屏为英文客户端 Retreat! / Danger!
const LIFE = 4, TOAST_LIFE = 3, ARM = 3, MIN_GAP = 0.6, MAX_TOASTS = 3;

const CSS = `
#tc-root.map11 .rp-btn{box-sizing:border-box;border-radius:50%;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(28,44,62,.85) 0,rgba(10,18,28,.85) 66%,rgba(10,18,28,0) 71%);border:1px solid rgba(120,90,40,.75)}
#tc-root.map11 .rp-btn::after{content:"";position:absolute;left:50%;top:50%;width:max(44px,100%);height:max(44px,100%);transform:translate(-50%,-50%);border-radius:50%;background:transparent}
#tc-root.map11 .rp-btn svg{width:62%;height:62%;display:block;pointer-events:none}
#tc-root.map11 .rp-btn.armed{border-color:#ff4a3a;box-shadow:0 0 8px rgba(255,60,40,.8);background:radial-gradient(circle,rgba(90,20,18,.9) 0,rgba(30,8,8,.85) 66%,rgba(30,8,8,0) 71%)}
#rp-toasts{position:fixed;left:50%;top:6.5%;transform:translateX(-50%);display:flex;flex-direction:column;gap:6px;pointer-events:none;z-index:40}
#rp-toasts .rp-t{position:relative;display:flex;align-items:center;height:var(--rp-h,34px);width:var(--rp-w,250px);transition:opacity .35s}
#rp-toasts .rp-t .bar{position:absolute;left:calc(var(--rp-h,34px)*.5);right:0;top:8%;bottom:8%;border-radius:999px;border:1.5px solid rgba(255,140,140,.85);background:linear-gradient(90deg,rgba(40,14,22,.82) 0,rgba(110,30,36,.8) 60%,rgba(190,60,60,.72) 100%);box-shadow:inset 0 0 6px rgba(0,0,0,.6)}
#rp-toasts .rp-t .pf{position:relative;width:var(--rp-h,34px);height:var(--rp-h,34px);border-radius:50%;box-sizing:border-box;border:2px solid #3f8fd6;background:#111 center/cover no-repeat;flex:none;z-index:1}
#rp-toasts .rp-t .tx{position:relative;flex:1;text-align:center;color:#f4ece6;font:500 var(--rp-fs,14px)/1 system-ui,"Noto Sans CJK SC",sans-serif;text-shadow:0 1px 2px #000;z-index:1;padding-right:8%}
#rp-ground{position:fixed;inset:0;pointer-events:none;z-index:6;overflow:hidden}
#rp-ground .rp-g{position:absolute;left:0;top:0;width:0;height:0;transition:opacity .4s}
#rp-ground .rp-g .mark{position:absolute;left:-40px;top:-58px;width:80px;height:76px;animation:rpDrop .35s ease-out}
#rp-ground .rp-g .mark svg{width:100%;height:100%;filter:drop-shadow(0 0 4px rgba(255,40,30,.75));animation:rpPulse 1.2s ease-in-out infinite}
/* T-33：美术 ping 图（/ref/pages/ping/，缺图保持上面的自绘 SVG / CSS）。按钮图 96×96 已含圆底，换图后去掉程序圆边。 */
#tc-root.map11 .rp-btn.art{background:center/100% 100% no-repeat;border:none}
#tc-root.map11 .rp-btn.art.armed{background-color:transparent;border:none;box-shadow:0 0 8px rgba(255,60,40,.9);filter:brightness(1.2)}
#tc-root.map11 .rp-btn.art svg{display:none}
#rp-ground .rp-g.art .mark{background:center/100% 100% no-repeat;filter:drop-shadow(0 0 4px rgba(255,40,30,.75))}
#rp-ground .rp-g.art .mark svg{display:none}
/* 提示条九宫格：源图 750×100，边距 L126/R56/T8/B8（牵手/德邦指定，非 wad 读数）。左边 126px 含空头像圆（源图像素圆心约 51,50，内径约 76），不拉伸；中间条可拉宽。边框宽度按显示高度 / 100 缩放。 */
#rp-toasts.art .rp-t .bar{left:0;right:0;top:0;bottom:0;border-radius:0;border-style:solid;border-color:transparent;background:none;box-shadow:none;
  border-width:calc(var(--rp-h,34px)*8/100) calc(var(--rp-h,34px)*56/100) calc(var(--rp-h,34px)*8/100) calc(var(--rp-h,34px)*126/100);
  border-image-source:url(/ref/pages/ping/toast_bar.png);border-image-slice:8 56 8 126 fill;border-image-repeat:stretch;
  border-image-width:calc(var(--rp-h,34px)*8/100) calc(var(--rp-h,34px)*56/100) calc(var(--rp-h,34px)*8/100) calc(var(--rp-h,34px)*126/100)}
#rp-toasts.art .rp-t .pf{position:absolute;left:calc(var(--rp-h,34px)*14/100);top:calc(var(--rp-h,34px)*12/100);width:calc(var(--rp-h,34px)*76/100);height:calc(var(--rp-h,34px)*76/100);border:none;box-shadow:none}
#rp-toasts.art .rp-t .tx{padding-left:calc(var(--rp-h,34px)*110/100);padding-right:calc(var(--rp-h,34px)*40/100)}
/* 第 10 轮：峡谷第一颗（撤退）外观改成参考图齿轮下那颗灰色圆钮——放在参考键位（齿轮下 26.5），半透明深蓝底 + 细灰边 + 灰色图标（参考取样：底 (24~40,36~50,58~66)、图标 (85~89,86~89,83~87)）。
   功能仍是撤退。命中区 = 圆钮本身（减去和齿轮命中圆重叠的那一小块）∪ 原来的半径 22 命中圆（::after 用 --hx/--hy 平移回原圆心）：撤退命中面积只增不减，齿轮不变。 */
#tc-root.map11 .rp-btn.wr-key{background:rgba(31,42,64,.82)!important;border:.8px solid rgba(52,62,80,.7)!important;box-shadow:none!important;filter:none!important;background-image:none!important}
#tc-root.map11 .rp-btn.wr-key svg{display:block!important;width:56%;height:56%}
#tc-root.map11 .rp-btn.wr-key svg path{fill:#8a8b88;stroke:none}
#tc-root.map11 .rp-btn.wr-key::after{transform:translate(calc(-50% + var(--hx,0px)),calc(-50% + var(--hy,0px)))}
#tc-root.map11:has(.rp-btn.wr-key) .mh-gear{z-index:1} /* 圆钮上缘压进齿轮的 44 命中圆约 7 CSS：重叠处仍归齿轮（齿轮命中面积不变） */
#tc-root.map11 .rp-btn.wr-key.armed{border-color:#ff4a3a!important;box-shadow:0 0 8px rgba(255,60,40,.8)!important}
@keyframes rpPulse{0%,100%{opacity:1}50%{opacity:.7}}
@keyframes rpDrop{0%{transform:translateY(-24px);opacity:0}100%{transform:none;opacity:1}}
`;
// 信号键图标（自绘 SVG，非 Riot 素材）：撤退 = 向后的折返箭头；危险 = 「!」
const SVG_RETREAT = '<svg viewBox="0 0 24 24"><path d="M9 5 3 11l6 6v-4h6a4 4 0 0 1 0 8h-2v3h2a7 7 0 0 0 0-14H9z" fill="#ff5a4a" stroke="#2a0606" stroke-width=".8"/></svg>';
const SVG_DANGER = '<svg viewBox="0 0 24 24"><path d="M12 2 23 21H1z" fill="#ff4a3a" stroke="#2a0606" stroke-width=".8"/><rect x="10.8" y="8" width="2.4" height="7" rx="1" fill="#fff"/><circle cx="12" cy="17.6" r="1.4" fill="#fff"/></svg>';
// 地面标记（录屏 kf_t0408_00 左侧：贴地的红色描边梯形底座 + 竖起的「!」；自绘 SVG）。底座压扁画成贴地的样子；撤退把「!」换成折返箭头
const MARK_COL: Record<PingKind, string> = { retreat: '#e8322a', danger: '#e8322a', attack: '#e8322a', omw: '#2fa8ff' };
const SVG_MARK = (k: PingKind) => k === 'attack' || k === 'omw' ? `<svg viewBox="0 0 80 76"><path d="M6 70 26 44h28l20 26z" fill="${k === 'omw' ? 'rgba(40,150,255,.16)' : 'rgba(255,40,30,.16)'}" stroke="${MARK_COL[k]}" stroke-width="5" stroke-linejoin="round"/>${k === 'attack'
  ? '<path d="M20 4h7l26 26-4 4zM60 4h-7L27 30l4 4z" fill="#e8322a"/>'
  : '<rect x="35" y="4" width="10" height="22" fill="#2fa8ff"/><path d="M24 24h32L40 42z" fill="#2fa8ff"/>'}</svg>` : `<svg viewBox="0 0 80 76"><path d="M6 70 26 44h28l20 26z" fill="rgba(255,40,30,.16)" stroke="#e8322a" stroke-width="5" stroke-linejoin="round"/>${k === 'danger'
  ? '<rect x="34" y="4" width="12" height="34" fill="#e8322a"/><rect x="34" y="47" width="12" height="11" fill="#e8322a"/>'
  : '<path d="M33 6 18 21l15 15v-9h13a7 7 0 0 1 0 14h-6v9h6a16 16 0 0 0 0-32H33z" fill="#e8322a"/>'}</svg>`;

const REF = '/ref/pages/ping/';
const ART = { retreat: 'btn_retreat.png', danger: 'btn_danger.png', groundRetreat: 'ground_retreat.png', groundDanger: 'ground_danger.png', toast: 'toast_bar.png' } as const;
const probe = (url: string) => new Promise<boolean>(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; });

export interface RiftPingHost { screenOf(x: number, z: number): { x: number; y: number }; }

export class RiftPing {
  readonly btns: Record<'retreat' | 'danger', HTMLElement> & Partial<Record<PingKind, HTMLElement>>;
  private pings: Ping[] = []; private toasts: Toast[] = [];
  private tbox: HTMLElement; private gbox: HTMLElement;
  private armed: { kind: PingKind; until: number; ping: Ping } | null = null; private lastT = -99;
  private W: World | null = null; private P: Unit | null = null;
  /** 美术图是否加载成功（缺图走自绘 SVG / CSS）。截图脚本可读。 */
  readonly art = { retreat: false, danger: false, groundRetreat: false, groundDanger: false, toast: false };
  /** 只读：截图 / 检查脚本用 */
  get state() { return { pings: this.pings.map(p => ({ kind: p.kind, x: Math.round(p.x), z: Math.round(p.z), age: +(this.now() - p.t0).toFixed(2) })), toasts: this.toasts.length, armed: this.armed?.kind ?? null, art: { ...this.art } }; }
  constructor(root: HTMLElement, private h: RiftPingHost, tap: (e: HTMLElement, fn: () => void) => void) {
    if (!document.getElementById('rp-css')) { const s = document.createElement('style'); s.id = 'rp-css'; s.textContent = CSS; document.head.appendChild(s); }
    const mk = (k: PingKind, svg: string) => { const e = document.createElement('div'); e.className = 'mh rp-btn tc-tap'; e.dataset.ping = k; e.innerHTML = svg; root.appendChild(e); tap(e, () => this.press(k)); return e; };
    this.btns = { retreat: mk('retreat', SVG_RETREAT), danger: mk('danger', SVG_DANGER) };
    this.tbox = document.getElementById('rp-toasts') ?? Object.assign(document.createElement('div'), { id: 'rp-toasts' }); document.body.appendChild(this.tbox);
    this.gbox = document.getElementById('rp-ground') ?? Object.assign(document.createElement('div'), { id: 'rp-ground' }); document.body.appendChild(this.gbox);
    // 先按自绘占位建好节点，图到了再换（大乱斗不创建本对象，不会请求这些图）
    const use = (k: keyof RiftPing['art'], url: string, apply: () => void) => void probe(url).then(v => { if (v) { this.art[k] = true; apply(); } });
    use('retreat', REF + ART.retreat, () => { this.btns.retreat.classList.add('art'); this.btns.retreat.style.backgroundImage = `url('${REF + ART.retreat}')`; });
    use('danger', REF + ART.danger, () => { this.btns.danger.classList.add('art'); this.btns.danger.style.backgroundImage = `url('${REF + ART.danger}')`; });
    use('toast', REF + ART.toast, () => this.tbox.classList.add('art'));
    use('groundRetreat', REF + ART.groundRetreat, () => this.restyleGround());
    use('groundDanger', REF + ART.groundDanger, () => this.restyleGround());
  }
  private restyleGround() {
    for (const p of this.pings) this.styleGround(p);
  }
  private styleGround(p: Ping) {
    const ok = p.kind === 'retreat' ? this.art.groundRetreat : p.kind === 'danger' ? this.art.groundDanger : false; // 进攻 / 正在路上没有美术图，走自绘 SVG
    p.ground.classList.toggle('art', ok);
    const m = p.ground.querySelector('.mark') as HTMLElement | null;
    if (m) m.style.backgroundImage = ok ? `url('${REF}${p.kind === 'retreat' ? ART.groundRetreat : ART.groundDanger}')` : '';
  }
  /** 截图专用：设了就把信号时钟停在这个值（截图很慢，不停的话提示条会在截完前淡出）；游戏代码不设 */
  freeze: number | null = null;
  private now() { return this.freeze ?? performance.now() / 1000; } // 前端时钟（不用 W.time：信号不属于模拟）
  /** 排版：齿轮下面竖排两个（录屏齿轮下两颗圆键的位置）；中心距 ≥ 46 让 44 的命中区不重叠 */
  layout(box: (e: HTMLElement, x: number, y: number, w: number, h: number, name?: string) => void, gcx: number, gcy: number, gr: number, fs: number, H: number, key?: [number, number]) {
    const step = Math.max(46, Math.round(gr * 2.9)); (['retreat', 'danger'] as const).forEach((k, i) => box(this.btns[k], gcx - gr, gcy + step * (i + 1) - gr, 2 * gr, 2 * gr, 'ping_' + k));
    // 第 10 轮（峡谷）：key = 参考图齿轮下圆钮的圆心 → 撤退画在那里，命中圆仍留在原位（--hx/--hy = 原圆心 − 新圆心）
    const R = this.btns.retreat; R.classList.toggle('wr-key', !!key);
    if (key) { const ox = gcx, oy = gcy + step; box(R, key[0] - gr, key[1] - gr, 2 * gr, 2 * gr, 'ping_retreat'); R.style.setProperty('--hx', `${ox - key[0]}px`); R.style.setProperty('--hy', `${oy - key[1]}px`); }
    else { R.style.removeProperty('--hx'); R.style.removeProperty('--hy'); }
    const th = Math.max(30, Math.round(H * 0.085)); this.tbox.style.setProperty('--rp-h', `${th}px`); this.tbox.style.setProperty('--rp-w', `${Math.round(th * 7.4)}px`); this.tbox.style.setProperty('--rp-fs', `${Math.max(13, fs + 2)}px`);
  }
  /** release_full P1-2：右侧竖排键 / 聊天快捷面板发信号（同按键路径；没有对应按钮的种类不亮键） */
  signal(k: PingKind) { this.press(k); }
  private press(k: PingKind) {
    const P = this.P; if (!P) return; const t = this.now();
    if (this.armed && this.armed.kind === k && t < this.armed.until) { this.disarm(); return; } // 再点同一个键 = 取消选点（信号已在脚下发出）
    if (t - this.lastT < MIN_GAP) return; this.lastT = t;
    const p = this.add(k, P.x, P.z, P.def?.dd.icon ?? ''); this.disarm(); this.armed = { kind: k, until: t + ARM, ping: p }; this.btns[k]?.classList.add('armed'); hudSound.riftPlay(k === 'danger' || k === 'attack' ? 'pingDanger' : 'pingRetreat'); // gameplay1 A2：信号音
  }
  private disarm() { if (this.armed) this.btns[this.armed.kind]?.classList.remove('armed'); this.armed = null; }
  /** 小地图点击：信号键亮着时把刚发的信号改标到这里并返回 true（不移动镜头）；否则 false */
  minimapTap(x: number, z: number): boolean {
    const a = this.armed; if (!a || this.now() > a.until) { this.disarm(); return false; }
    a.ping.x = x; a.ping.z = z; a.ping.t0 = this.now(); const m = a.ping.ground.querySelector('.mark') as HTMLElement; m.style.animation = 'none'; void m.offsetWidth; m.style.animation = ''; this.disarm(); return true;
  }
  /** 调试 / 截图：直接在某处发一条（同一路径） */
  add(kind: PingKind, x: number, z: number, icon: string): Ping {
    const t = this.now(); const g = document.createElement('div'); g.className = 'rp-g'; g.innerHTML = `<div class="mark">${SVG_MARK(kind)}</div>`; this.gbox.appendChild(g);
    const p: Ping = { kind, x, z, t0: t, icon, ground: g }; this.styleGround(p); this.pings.push(p); while (this.pings.length > 4) this.pings.shift()!.ground.remove();
    const e = document.createElement('div'); e.className = 'rp-t'; e.innerHTML = `<div class="bar"></div><div class="pf" style="background-image:${icon ? `url('${icon}')` : 'none'}"></div><div class="tx">${TEXT[kind]}</div>`; this.tbox.appendChild(e);
    this.toasts.push({ e, t0: t }); while (this.toasts.length > MAX_TOASTS) this.toasts.shift()!.e.remove();
    return p;
  }
  update(W: World, P: Unit) {
    this.W = W; this.P = P; const t = this.now();
    if (this.armed && t > this.armed.until) this.disarm();
    // r3 分配：原来每帧 toasts.filter / pings.filter 各建一个新数组 + 闭包（没有信号时也建）；改成原地压缩（顺序、移除时机、样式写入都不变）。
    // 地面标记的 transform 字符串只在屏幕坐标变了才重拼（原来每帧每个信号 2 次 toFixed + 模板串）
    { const ts = this.toasts; let w = 0; for (let i = 0; i < ts.length; i++) { const o = ts[i]; const a = t - o.t0; if (a > TOAST_LIFE + 0.4) { o.e.remove(); continue; } o.e.style.opacity = a > TOAST_LIFE ? '0' : '1'; ts[w++] = o; } ts.length = w; }
    { const ps = this.pings; let w = 0; for (let i = 0; i < ps.length; i++) {
      const p = ps[i]; const a = t - p.t0; if (a > LIFE + 0.5) { p.ground.remove(); continue; }
      const s = this.h.screenOf(p.x, p.z); if (s.x !== p.sx || s.y !== p.sy) { p.sx = s.x; p.sy = s.y; p.ground.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`; } p.ground.style.opacity = a > LIFE ? '0' : '1'; ps[w++] = p;
    } ps.length = w; }
    void W;
  }
  /** 小地图：红色「!」圈（录屏 tl_ping_danger：半透明红圈 + 中间红「!」） */
  drawMinimap(g: CanvasRenderingContext2D, toPx: (x: number, z: number) => [number, number], dpr: number, size: number) {
    const t = this.now(); if (!this.pings.length) return; g.save();
    for (const p of this.pings) {
      const a = t - p.t0; if (a > LIFE) continue; const [x, y] = toPx(p.x, p.z); const r = size * 0.16, pulse = 1 + 0.25 * ((a * 1.4) % 1);
      const blue = p.kind === 'omw'; g.globalAlpha = 0.9; g.lineWidth = 2 * dpr; g.strokeStyle = blue ? 'rgba(70,170,255,.9)' : 'rgba(255,90,70,.9)'; g.fillStyle = blue ? 'rgba(40,150,255,.22)' : 'rgba(255,60,40,.22)';
      g.beginPath(); g.arc(x, y, r * pulse, 0, Math.PI * 2); g.fill(); g.stroke();
      g.globalAlpha = 1; g.font = `900 ${Math.round(r * 1.25)}px system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(40,0,0,.9)';
      const s = p.kind === 'danger' ? '!' : p.kind === 'attack' ? '⚔' : p.kind === 'omw' ? '↓' : '↩'; g.strokeText(s, x, y); g.fillStyle = blue ? '#4ab4ff' : '#ff4a3a'; g.fillText(s, x, y);
    }
    g.restore();
  }
}
