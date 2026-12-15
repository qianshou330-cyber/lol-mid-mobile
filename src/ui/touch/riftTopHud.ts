/**
 * release_full P0-2 / P1-2：峡谷手机局内顶部补齐（只 #tc-root.map11 创建；大乱斗不建任何节点）。
 *  - 顶部中间：头像 + 血条（数字 cur/max）+ 一行核心属性（攻击力 / 法术强度 / 护甲 / 魔抗），按 12_first-turret-destroyed 量位
 *    （参考 698.7×393 坐标：底板 x 276..393、y 0..14.5；头像圆心 283.8,10.9 直径 17；血条 x 291..380、y 4.4..12.4；属性行 y≈19.5，
 *    四项 x≈296 / 318 / 345 / 371）。居中类元素整体按屏幕中线平移（852 宽 +76.6）。
 *    默认显示自己（绿条）；自己的普攻目标是敌方英雄时切到目标（红条，手游原版这一栏就是「选中目标」信息）。只读 Unit，不改模拟。
 *  - 右上：菜单「≡」（点 = 打开峡谷设置页，同齿轮）+ 聊天键（点 = 弹出快捷信号面板）。
 *  - 右侧竖排 3 个小圆键：交叉剑（进攻）/「!」（危险）/「↓」（正在路上），走 riftPing 的同一套信号（提示条 + 地面标记 + 小地图），
 *    只是前端视觉，不进指令队列、不碰 sim、不进哈希。参考圆心距右缘 17.7、y 53.9 / 95.4 / 136.5、直径 24（参考 css）。
 */
import type { World, Unit } from '../../game/sim/world';
import type { PingKind } from './riftPing';

const CSS = `
#tc-root.map11 .rth-self{position:absolute;pointer-events:none;z-index:3;display:none} /* round3 P2（spec §10-12 R3-V-Q-3）：手机局内默认隐藏自身面板（参考图 03 没有）；只在选中敌方英雄时显示（.tgt，参考图 12 的目标信息栏） */
#tc-root.map11 .rth-self.tgt{display:block}
#tc-root.map11 .rth-self .pn{position:absolute;background:linear-gradient(180deg,rgba(6,10,16,.78),rgba(6,10,16,.55));border-bottom-left-radius:2px;border-bottom-right-radius:2px}
#tc-root.map11 .rth-self .pf{position:absolute;border-radius:50%;box-sizing:border-box;border:1px solid #9a7a3a;background:#111 center/cover no-repeat;box-shadow:0 0 0 .6px rgba(0,0,0,.8)}
#tc-root.map11 .rth-self.tgt .pf{border-color:#c0392b}
#tc-root.map11 .rth-self .bar{position:absolute;box-sizing:border-box;background:rgba(20,8,8,.85);border:.6px solid rgba(0,0,0,.9);overflow:hidden}
#tc-root.map11 .rth-self .bar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(180deg,#5fd35a,#2f9a2e);transition:width .12s linear}
#tc-root.map11 .rth-self.tgt .bar i{background:linear-gradient(180deg,#d8443a,#a3231c)}
#tc-root.map11 .rth-self .bar b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#f4ece0;font-weight:600;letter-spacing:.1px;text-shadow:0 0 1.5px #000,0 0 1px #000;white-space:nowrap}
#tc-root.map11 .rth-self .st{position:absolute;display:flex;align-items:center;gap:1.5px;color:#e8e2d6;font-weight:600;text-shadow:0 0 1.5px #000;white-space:nowrap;transform:translateY(-50%)}
#tc-root.map11 .rth-self .st svg{display:block}
#tc-root.map11 .rth-btn{position:absolute;box-sizing:border-box;pointer-events:auto;display:flex;align-items:center;justify-content:center}
#tc-root.map11 .rth-btn::after{content:"";position:absolute;left:50%;top:50%;width:max(40px,100%);height:max(40px,100%);transform:translate(-50%,-50%);border-radius:50%}
#tc-root.map11 .rth-btn svg{display:block;width:62%;height:62%;pointer-events:none}
#tc-root.map11 .rth-sig{border-radius:50%;background:radial-gradient(circle,rgba(26,34,44,.78) 0,rgba(10,15,22,.78) 70%);border:1px solid rgba(70,78,88,.85);box-shadow:0 0 0 .6px rgba(0,0,0,.6)}
#tc-root.map11 .rth-sig.on{border-color:#e8c46a;box-shadow:0 0 6px rgba(240,200,110,.8)}
#tc-root.map11 .rth-menu svg,#tc-root.map11 .rth-chat svg{width:100%;height:100%}
#tc-root.map11 .rth-btn.press{filter:brightness(1.35)}
#tc-root.map11 .rth-qc{position:absolute;pointer-events:auto;display:none;flex-direction:column;gap:4px;padding:6px;background:rgba(8,14,22,.9);border:1px solid rgba(160,130,70,.7);border-radius:3px;z-index:30}
#tc-root.map11 .rth-qc.on{display:flex}
#tc-root.map11 .rth-qc div{padding:6px 12px;color:#f0e6d2;font-weight:600;background:rgba(30,44,60,.8);border:1px solid rgba(90,110,130,.6);border-radius:2px;white-space:nowrap}
`;
const I = {
  ad: '<svg viewBox="0 0 12 12"><path d="M2 10 7 1.5l1.3.6L3.4 10.6zM5.2 10.6 9.6 3l1.2.6-4.2 7.6z" fill="#e8a23a"/></svg>',
  ap: '<svg viewBox="0 0 12 12"><path d="M6 1C4.6 3.6 2.8 5.4 2.8 7.6a3.2 3.2 0 0 0 6.4 0C9.2 5.4 7.4 3.6 6 1z" fill="#5ab8ff"/></svg>',
  ar: '<svg viewBox="0 0 12 12"><path d="M6 1.2 10.2 2.6v3.2c0 2.6-1.8 4.2-4.2 5-2.4-.8-4.2-2.4-4.2-5V2.6z" fill="none" stroke="#e0574a" stroke-width="1.6"/><path d="M4 5h4" stroke="#e0574a" stroke-width="1.3"/></svg>',
  mr: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="#b48ee8" stroke-width="1.7"/><circle cx="6" cy="6" r="1.4" fill="#b48ee8"/></svg>',
};
const SWORDS = '<svg viewBox="0 0 24 24"><g stroke="#d9b45c" stroke-linecap="round" fill="none"><path d="M4.5 4 17 16.5M19.5 4 7 16.5" stroke-width="3"/><path d="M14 19.6 19.6 14M4.4 14l5.6 5.6" stroke-width="2.4"/><path d="m18 18 2.6 2.6M6 18l-2.6 2.6" stroke-width="2.8"/></g></svg>';
const BANG = '<svg viewBox="0 0 24 24"><rect x="10.2" y="3" width="3.6" height="12" rx="1" fill="#e2443a"/><rect x="10.2" y="17.4" width="3.6" height="3.6" rx="1" fill="#e2443a"/></svg>';
const DOWN = '<svg viewBox="0 0 24 24"><rect x="10.3" y="2.5" width="3.4" height="11" fill="#3ab4f0"/><path d="M5 12.5h14L12 21.5z" fill="#3ab4f0"/></svg>';
const MENU = '<svg viewBox="0 0 24 20"><g fill="#c9a24e"><rect x="1" y="2" width="4" height="3"/><rect x="7" y="2" width="16" height="3"/><rect x="1" y="8.5" width="4" height="3"/><rect x="7" y="8.5" width="16" height="3"/><rect x="1" y="15" width="4" height="3"/><rect x="7" y="15" width="16" height="3"/></g></svg>';
const CHAT = '<svg viewBox="0 0 26 20"><path d="M1.5 1.5h23v13H11l-5 4v-4H1.5z" fill="#c9a24e"/></svg>';

export interface RiftTopHost { signal(k: PingKind): void; menu(): void; }
export class RiftTopHud {
  private self: HTMLElement; private pn: HTMLElement; private pf: HTMLElement; private bar: HTMLElement; private fill: HTMLElement; private txt: HTMLElement;
  private st: { e: HTMLElement; v: HTMLElement }[] = []; private sig: HTMLElement[] = []; private menuB: HTMLElement; private chatB: HTMLElement; private qc: HTMLElement;
  private lk = new Float64Array(7); private lkSet = false; private url = ''; private k = 1; // r3 分配：lk = 上次显示的 7 个输入值（原来每帧拼一个数组 + join 成字符串当键）
  /** 自测 / 截图：最近一次排版的矩形（client px） */
  rects: Record<string, [number, number, number, number]> = {};
  constructor(private root: HTMLElement, private h: RiftTopHost, tap: (e: HTMLElement, fn: () => void) => void) {
    if (!document.getElementById('rth-css')) { const s = document.createElement('style'); s.id = 'rth-css'; s.textContent = CSS; document.head.appendChild(s); }
    const el = (tag: string, cls: string, p: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; p.appendChild(e); return e; };
    this.self = el('div', 'rth-self', root); this.pn = el('div', 'pn', this.self); this.bar = el('div', 'bar', this.self, '<i></i><b></b>'); this.pf = el('div', 'pf', this.self);
    this.fill = this.bar.firstChild as HTMLElement; this.txt = this.bar.lastChild as HTMLElement;
    for (const ic of [I.ad, I.ap, I.ar, I.mr]) { const e = el('div', 'st', this.self, ic + '<span>0</span>'); this.st.push({ e, v: e.lastChild as HTMLElement }); }
    const kinds: PingKind[] = ['attack', 'danger', 'omw'];
    [SWORDS, BANG, DOWN].forEach((svg, i) => { const e = el('div', 'rth-btn rth-sig tc-tap', root, svg); e.dataset.sig = kinds[i]; this.sig.push(e); tap(e, () => { this.flash(e); this.h.signal(kinds[i]); }); });
    this.menuB = el('div', 'rth-btn rth-menu tc-tap', root, MENU); tap(this.menuB, () => { this.flash(this.menuB); this.qc.classList.remove('on'); this.h.menu(); });
    this.chatB = el('div', 'rth-btn rth-chat tc-tap', root, CHAT); tap(this.chatB, () => { this.flash(this.chatB); this.qc.classList.toggle('on'); });
    this.qc = el('div', 'rth-qc tc-tap', root);
    ([['attack', '进攻！'], ['danger', '危险！'], ['omw', '正在路上！'], ['retreat', '撤退！']] as [PingKind, string][]).forEach(([k, t]) => { const e = el('div', 'tc-tap', this.qc, t); tap(e, () => { this.qc.classList.remove('on'); this.h.signal(k); }); });
  }
  private flash(e: HTMLElement) { e.classList.add('press'); setTimeout(() => e.classList.remove('press'), 160); }
  private box(e: HTMLElement, x: number, y: number, w: number, hh: number, name?: string) { Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' }); if (name) this.rects[name] = [Math.round(x), Math.round(y), Math.round(w), Math.round(hh)]; }
  /** W/H = 视口；s = 安全区；kw = min(W/852, H/393) */
  layout(W: number, H: number, s: { l: number; r: number; t: number; b: number }, kw: number) {
    this.k = kw; const cx = W / 2, REFC = 349.35; const X = (xr: number) => cx + (xr - REFC) * kw, Y = (yr: number) => Math.max(s.t, 0) + yr * kw;
    // 自己放在 self 容器里，容器铺整个顶栏宽、子元素用绝对坐标（容器 left/top = 0）
    this.box(this.self, 0, 0, 0, 0);
    this.box(this.pn, X(276), Y(0), 117 * kw, 14.6 * kw, 'topPanel');
    this.box(this.pf, X(283.8) - 8.5 * kw, Y(10.9) - 8.5 * kw, 17 * kw, 17 * kw, 'topPortrait');
    this.box(this.bar, X(291), Y(4.4), 89 * kw, 8 * kw, 'topHp'); this.txt.style.fontSize = (7 * kw).toFixed(2) + 'px';
    [296, 318.5, 345, 371].forEach((xr, i) => { const e = this.st[i].e; e.style.left = X(xr) - 3.2 * kw + 'px'; e.style.top = Y(19.6) + 'px'; e.style.fontSize = (6.8 * kw).toFixed(2) + 'px'; const sv = e.firstChild as SVGElement; sv.setAttribute('width', String(6.6 * kw)); sv.setAttribute('height', String(6.6 * kw)); });
    this.rects.topStats = [Math.round(X(292)), Math.round(Y(15)), Math.round(95 * kw), Math.round(9 * kw)];
    // 右上 / 右侧：参考按右缘对齐（参考宽 698.7，无安全区）→ 我方 = 视口右缘 − 右安全区 − 参考到右缘距离
    const RX = (dr: number) => W - s.r - dr * kw; const d = 24 * kw;
    [53.9, 95.4, 136.5].forEach((yr, i) => this.box(this.sig[i], RX(17.7) - d / 2, Y(yr) - d / 2, d, d, 'sig_' + this.sig[i].dataset.sig));
    /* round3 §10-15：菜单键「≡」按参考图 03 实测——图 03 右上只有一个金色气泡图标（参考空间 x 743.1–758.1、y 5.9–19.0，中心 750.6 / 12.45），与 A16 比分栏右缘 758 重合，照搬会压住比分栏。
       比分栏右缘 scoreR 右侧还放得下「菜单 + 聊天」（默认 852×393：菜单 791.6、聊天 825.3）就放在右侧；放不下（右安全区 62 时右侧只剩 1.4px，聊天气泡会压住 KDA）就把两个键并排移到比分栏左缘（参考 x 600）的左侧，仍在安全区内、不碰比分栏和下方的 FPS 行 */
    {
      const mw = 17 * kw, mh = 14 * kw, cw = 18 * kw, kx = Math.min(H / 378, W / 819);
      const scoreR = Math.min(W - (819 - 758) * kx, W - s.r), scoreL = W - (819 - 600) * kx;
      const chatX = RX(17.7) - 9 * kw, menuX = scoreR + 3 * kw, rightOk = chatX >= scoreR + 1 && menuX + mw <= chatX - 1 && menuX + mw <= W - s.r;
      const chatXL = rightOk ? chatX : scoreL - 3 * kw - cw, menuXL = rightOk ? menuX : chatXL - 3 * kw - mw;
      this.box(this.menuB, menuXL, Y(12.45) - mh / 2, mw, mh, 'menu');
      this.box(this.chatB, chatXL, Y(13.8) - 7.2 * kw, cw, 14.4 * kw, 'chat');
    }
    this.qc.style.right = (s.r + 34 * kw) + 'px'; this.qc.style.top = Y(26) + 'px'; this.qc.style.left = 'auto'; this.qc.style.fontSize = Math.max(12, 12 * kw) + 'px';
  }
  update(W: World, P: Unit) {
    const t = P.target; const tgt = !!(t && t.alive && t.kind === 'champion' && t.team !== P.team && W.isVisibleTo(t, P.team));
    const u = tgt ? t! : P;
    const url = u.def?.dd.icon ?? ''; if (url !== this.url) { this.url = url; this.pf.style.backgroundImage = url ? 'url("' + url + '")' : ''; }
    const ar = Math.round(u.armor + (u.bonusArmor || 0) + (u.itemBonusArmor || 0)), mr = Math.round(u.mr + (u.bonusMr || 0) + (u.itemBonusMr || 0));
    const lk = this.lk, k0 = tgt ? 1 : 0, k1 = Math.ceil(Math.max(0, u.hp)), k2 = Math.round(u.maxHp), k3 = Math.round(u.ad), k4 = Math.round(u.ap || 0);
    if (this.lkSet && lk[0] === k0 && lk[1] === k1 && lk[2] === k2 && lk[3] === k3 && lk[4] === k4 && lk[5] === ar && lk[6] === mr) return; // 与原来的 join 键等价（同一组 7 个数）
    lk[0] = k0; lk[1] = k1; lk[2] = k2; lk[3] = k3; lk[4] = k4; lk[5] = ar; lk[6] = mr; this.lkSet = true;
    this.self.classList.toggle('tgt', tgt);
    this.fill.style.width = (u.maxHp > 0 ? Math.max(0, Math.min(100, u.hp / u.maxHp * 100)) : 0) + '%';
    this.txt.textContent = Math.ceil(Math.max(0, u.hp)) + '/' + Math.round(u.maxHp);
    [Math.round(u.ad), Math.round(u.ap || 0), ar, mr].forEach((v, i) => { this.st[i].v.textContent = String(v); });
  }
  /** 截图 / 自测：当前显示的是谁 */
  get state() { return { target: this.self.classList.contains('tgt'), hp: this.txt.textContent, stats: this.st.map(x => x.v.textContent), qc: this.qc.classList.contains('on') }; }
}
