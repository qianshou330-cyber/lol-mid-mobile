/**
 * T-33 V2：峡谷触屏的击杀 / 多杀 / 目标横幅（手游样式，DOM）。参考：现行版录屏 kf_t0100_00（DOUBLE KILL!：左右圆头像夹文字、上下细光线 + 正中两道竖条饰、下方金币 + 赏金）、
 * kf_t0000_50（Killing Spree!）、kf_t0300_00（Elder Dragon has spawned：图标在文字上方）。
 * 排队 / 优先级 / 文案 / 头像仍由 AnnouncementBanner 决定（zh_CN 官方 stringtable，如「双杀！」——录屏是英文客户端，这里不改成英文）；本文件只管画。
 *   two：左头像（击杀者）| 文字 + 赏金 | 右头像（被击杀 / 目标图标）；one：头像在文字上方；text：只有文字。头像圈色 = 友方蓝 / 敌方红；线条色 = 我方事件蓝 / 敌方事件红。
 *   普通击杀（原版没有中间文案）：只画左右头像 + 中间饰线 + 赏金。
 * T-33 镜头 B：镜头拉远到 1800 后自己的血条在屏幕 y≈120–135（852×393），原来 top:14.5%（57px）的横幅（单头像竖排约 112px 高）会盖住它 → 横排（两头像）上移到 30px（左上头像行下方），
 *   竖排（单头像 / 只有文字）上移到 2px（宽约 200px，在左上头像行和右上战绩之间，不重叠）。见 ui_pages/compare/pv2_after_cam.png。
 * 跳过：Killing Spree 下方那排小头像（录屏里含义未核实）、多杀专用背景图（原 WebGL 版的 bg_double_* 等不搬）。
 */
import type { BannerAnn } from '../announcementBanner';
import { SERIF_FAMILY, SHEEN_KF, ensureSerifP3 } from './wrPolish3'; // polish3：防御塔播报金属横幅
import CFG from '../../../config/touch_controls.json'; // r3 turret_banner：顶部 HUD 底边按 mobileHud.layout 同一套公式算
const ARC = (CFG as any).arc;
/**
 * r3 turret_banner（P1）：峡谷触屏摧塔横幅（#ra-ban.wl）原来固定 top 79px，只在参考尺寸 852×393 附近对；屏越高，79px 占屏高的比例越小
 *（r7 摧塔录屏 960×540 里横幅顶边 ≈0.146 屏高），比官方高，贴近顶部 HUD。
 * 官方（interfaceingame first-turret-destroyed，3840×2160）：横幅左圆章顶边 y=435 → 0.2014 屏高。79 / 393 = 0.2010，所以按 79 × H / 393 随屏高等比放大；
 * 参考尺寸 852×393 下仍是 79px，位置不变。
 * 另外不低于「顶部 HUD 底边 + 间距」：顶部 HUD 底边 = 比分栏下的 FPS 行、队友头像行、敌方死亡小头像行、顶部中间目标信息栏（含属性行）的最大底边，
 * 公式照抄 mobileHud.layout / riftStatus.layout / riftTopHud.layout（峡谷 map11）。间距 6px。
 * 安全区：顶部 HUD 的 y 从 max(safeTop, …) 起算，这里同样整体加 safeTop。
 */
export const WL_TOP_REF = 79, WL_REF_H = 393, WL_GAP = 6;
export const WL_TOP_RATIO = WL_TOP_REF / WL_REF_H;
export interface SafeInset { l?: number; r?: number; t?: number; b?: number }
/** 峡谷触屏顶部 HUD 各块的底边（CSS px，视口坐标）；公式与 mobileHud.ts layout（wr = map11 分支）一致 */
export function riftTopHudBottoms(W: number, H: number, s: SafeInset = {}) {
  const st = s.t ?? 0;
  const ky = H / ARC.ref[1], kx = Math.min(ky, W / ARC.ref[0]), k = Math.min(ky, kx * 1.08); // arcScale
  const kw = Math.min(W / 852, H / 393);
  const y0 = Math.max(4.6 * kw, st);
  // 队友头像行（含头像下血条）
  const hd = { ...ARC.heads, y: 4 + (12.4 - 4.6) / k, r: 8.2 / k, barH: 2 / k };
  const hr = hd.r * k, ht = Math.max(st, y0 + (hd.y - ARC.mm[1]) * k - hr), hb = Math.max(2, Math.round(hd.barH * k));
  const team = ht + 2 * hr + 1 + hb;
  // 敌方死亡小头像行
  const er = hr * 0.85, enemyDead = ht + hr + 27 * k + er;
  // 比分栏 + 下面一行 FPS（riftStatus：top = y + h + 1，height = fs + 4，fs = max(12, fm)，fm = max(fontMin, round(11k))，峡谷 fontMin ≥ 12）
  const sTop = Math.max(st, ARC.score.top * ky), rh = Math.round(ARC.score.h * k);
  const fm = Math.max(12, Math.round(11 * k)), fs = Math.max(12, fm);
  const score = sTop + rh, fpsRow = score + 1 + fs + 4;
  // 顶部中间目标信息栏（底板 + 属性行）
  const topStats = Math.max(st, 0) + 24 * kw;
  return { team, enemyDead, score, fpsRow, topStats, bottom: Math.max(team, enemyDead, fpsRow, topStats) };
}
/** 摧塔横幅元素顶边（CSS px） */
export function turretBannerTop(W: number, H: number, s: SafeInset = {}) {
  const st = s.t ?? 0;
  const byRatio = st + WL_TOP_REF * Math.max(1, H / WL_REF_H); // 屏高不足 393 时不往上挪（保持原 79px）
  const byHud = riftTopHudBottoms(W, H, s).bottom + WL_GAP + 9; // +9：横幅上方光翼 top:-9px
  return Math.max(byRatio, byHud);
}

const GOLD_ICON = '/riot/ux/floatingtext/goldicon.png';
export const RIFT_ANN_CSS = `
#ra-ban{position:fixed;left:50%;top:calc(30px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:20;display:none;align-items:center;gap:12px;pointer-events:none;font-family:system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif}
#ra-ban.on{display:flex}
#ra-ban .pt{flex:none;width:44px;height:44px;border-radius:50%;background:#0a1420 center/cover no-repeat;box-shadow:0 0 0 2px var(--ring),0 0 0 3.5px rgba(0,0,0,.55),0 0 10px rgba(0,0,0,.6)}
#ra-ban .mid{display:flex;flex-direction:column;align-items:center;min-width:120px;--ln:#a8dcef}
#ra-ban.red .mid{--ln:#f2a3a3}
#ra-ban .ln{position:relative;width:100%;min-width:200px;height:1.5px;background:linear-gradient(90deg,transparent,var(--ln) 22%,var(--ln) 78%,transparent);opacity:.9}
#ra-ban .ln:before,#ra-ban .ln:after{content:"";position:absolute;left:50%;width:4px;height:9px;background:var(--ln);opacity:.85}
#ra-ban .ln.t:before{transform:translateX(-6px);bottom:0;clip-path:polygon(0 100%,100% 100%,100% 0,0 30%)}
#ra-ban .ln.t:after{transform:translateX(2px);bottom:0;clip-path:polygon(0 100%,100% 100%,100% 30%,0 0)}
#ra-ban .ln.b:before{transform:translateX(-6px);top:0;clip-path:polygon(0 0,100% 0,100% 100%,0 70%)}
#ra-ban .ln.b:after{transform:translateX(2px);top:0;clip-path:polygon(0 0,100% 0,100% 70%,0 100%)}
#ra-ban .tx{padding:5px 14px 4px;font-size:21px;font-weight:800;letter-spacing:1.5px;color:#e8f6fb;text-shadow:0 0 6px rgba(80,170,220,.55),0 1px 2px #000;white-space:nowrap}
#ra-ban.red .tx{color:#fbe9e9;text-shadow:0 0 6px rgba(220,80,80,.55),0 1px 2px #000}
#ra-ban .tx.nt{padding:3px 0}
#ra-ban .mid.nt .ln{min-width:110px}
#ra-ban .gd{display:flex;align-items:center;gap:3px;margin-top:2px;font-size:13px;font-weight:700;color:#f3c84b;text-shadow:0 1px 2px #000}
#ra-ban .gd i{width:13px;height:13px;background:url(${GOLD_ICON}) center/100% 100% no-repeat}
#ra-ban.one{flex-direction:column;gap:6px;top:calc(2px + env(safe-area-inset-top,0px))}
#ra-ban.wl{top:var(--ra-wl-top,calc(79px + env(safe-area-inset-top,0px)));gap:0;padding:0 34px 0 8px;height:33px;background:linear-gradient(90deg,rgba(8,18,28,0),rgba(8,18,28,.62) 14%,rgba(8,18,28,.62) 82%,rgba(8,18,28,0))}
#ra-ban.wl:after{content:"";position:absolute;left:0;right:0;bottom:-3px;height:1.5px;background:linear-gradient(90deg,transparent,var(--wl) 18%,var(--wl) 70%,transparent);opacity:.85}
#ra-ban.wl{--wl:#5fb6dc}#ra-ban.wl.red{--wl:#e06a6a}
#ra-ban.wl .pt{width:31px;height:31px;margin-right:9px;box-shadow:0 0 0 1.5px var(--ring),0 0 0 3px rgba(0,0,0,.5)}
#ra-ban.wl .tw{flex:none;width:31px;height:31px;margin-right:9px;border-radius:50%;background:radial-gradient(#25384a,#0c1622);box-shadow:0 0 0 1.5px var(--ring),0 0 0 3px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center}
#ra-ban.wl .tw svg{width:19px;height:19px}
#ra-ban.wl .wt{font-size:20px;font-weight:800;letter-spacing:1px;color:#ebe4cf;white-space:nowrap;text-shadow:0 1px 2px #000,0 0 8px rgba(0,0,0,.6)}
`
/* polish3：防御塔播报 1:1 精修 —— 金属横幅：深蓝玻璃底（两端渐隐）+ 顶部细金线 + 底部队色能量线（亮芯 + 外辉带）+ 中段金色雕花菱形饰；
   两端光翼（队色斜向光羽，渐隐）+ 3.2s 周期扫光；左侧圆章 = 鎏金双环 + 队色内圈；标题 = 思源宋体 Black 子集厚重衬线 + 象牙金渐变 + 暗描边 */ + `
${SHEEN_KF}
#ra-ban.wl{height:38px;padding:0 44px 0 10px;overflow:visible;background:linear-gradient(90deg,rgba(6,14,24,0),rgba(8,20,32,.78) 12%,rgba(10,26,40,.82) 50%,rgba(8,20,32,.78) 84%,rgba(6,14,24,0)) center/100% 100% no-repeat}
#ra-ban.wl:before{content:"";position:absolute;left:6%;right:10%;top:0;height:1px;background:linear-gradient(90deg,transparent,#c8aa6e 20%,#fff0c0 48%,#c8aa6e 78%,transparent)}
#ra-ban.wl:after{left:2%;right:4%;bottom:-1px;height:2px;opacity:1;background:linear-gradient(90deg,transparent,var(--wl) 14%,var(--wh) 46%,var(--wl) 76%,transparent)}
#ra-ban.wl{--wl:#3aa8e0;--wh:#c8f4ff;--wg:rgba(70,180,240,.5)}#ra-ban.wl.red{--wl:#e04848;--wh:#ffd0c8;--wg:rgba(240,80,70,.5)}
#ra-ban.wl .bd2{position:absolute;left:4%;right:6%;bottom:-6px;height:8px;background:radial-gradient(ellipse 50% 50% at 50% 50%,var(--wg),transparent 70%);opacity:.7;pointer-events:none}
#ra-ban.wl .dm{position:absolute;left:50%;bottom:-4.5px;width:7px;height:7px;margin-left:-3.5px;transform:rotate(45deg);background:linear-gradient(135deg,#fff0c0,#b08a40);border:1px solid #4e3a18}
#ra-ban.wl .wg{position:absolute;top:-9px;width:64px;height:56px;pointer-events:none;background:linear-gradient(100deg,transparent 20%,var(--wg) 50%,transparent 80%) 0 0/100% 100% no-repeat;clip-path:polygon(0 50%,100% 0,78% 50%,100% 100%);opacity:.55}
#ra-ban.wl .wg.l{left:-46px}#ra-ban.wl .wg.r{right:-46px;transform:scaleX(-1)}
#ra-ban.wl .sh{position:absolute;inset:0;overflow:hidden;pointer-events:none}
#ra-ban.wl .sh:before{content:"";position:absolute;top:0;bottom:0;left:-30%;width:22%;background:linear-gradient(100deg,transparent,rgba(255,240,210,.16),transparent);animation:wrp3sheen 3.2s cubic-bezier(.22,1,.36,1) infinite}
#ra-ban.wl .pt,#ra-ban.wl .tw{position:relative;width:36px;height:36px;margin-right:10px;box-sizing:border-box;border:2.2px solid transparent;box-shadow:none;outline:1.5px solid var(--ring);outline-offset:-4.5px}
#ra-ban.wl .tw{background:radial-gradient(circle at 50% 38%,#34506a,#0c1622 72%) padding-box,linear-gradient(160deg,#fff1c4,#c8a25a 40%,#5e4620 75%,#e2c27a) border-box}
#ra-ban.wl .pt{background-origin:padding-box;background-clip:padding-box;border-color:#c8a25a}
#ra-ban.wl .tw svg{width:22px;height:22px}
#ra-ban.wl .wt{position:relative;font-family:${SERIF_FAMILY};font-size:21px;font-weight:900;letter-spacing:1.5px;text-shadow:none;background:linear-gradient(180deg,#fffdf2 0%,#f4e6bc 45%,#cfae6a 78%,#a88446 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;-webkit-text-stroke:.5px rgba(30,18,6,.55)}
`;
/** gap/wr_ui batch2：防御塔图标（自绘 SVG，击杀者不是英雄时用） */
const TOWER_SVG = '<svg viewBox="0 0 20 20"><path d="M6 18h8l-1-7h1.5V8.5H13V6l-3-3-3 3v2.5H5.5V11H7z" fill="#cfd8e0" stroke="#33485a" stroke-width=".8"/><circle cx="10" cy="6.4" r="1.3" fill="#5fb6dc"/></svg>';
export class RiftAnnounce {
  root: HTMLElement; last: { text: string; style: string; gold?: number; left?: string; right?: string; top?: string } | null = null;
  constructor() {
    ensureSerifP3(); const st = document.createElement('style'); st.textContent = RIFT_ANN_CSS; document.head.appendChild(st);
    this.root = document.createElement('div'); this.root.id = 'ra-ban'; document.body.appendChild(this.root);
    this.placeWl(); // r3 turret_banner
    if (typeof window !== 'undefined') { const kick = () => this.placeWl(); window.addEventListener('resize', kick); window.addEventListener('orientationchange', kick); window.visualViewport?.addEventListener('resize', kick); }
  }
  show(a: BannerAnn) {
    if (a.id.startsWith('turret:')) {
      // gap/wr_ui batch2：防御塔播报 = Wild Rift first-turret-destroyed 样式（左圆头像 + 一行大字 + 底边光线，屏幕上方偏中）
      this.placeWl(); // r3 turret_banner：每次显示前按当前视口重算顶边
      const esc2 = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
      const ring = (a.left?.ally ?? a.ally) ? '#3d9ae0' : '#e04848';
      this.root.className = `on wl${a.ally ? '' : ' red'}`; this.root.style.setProperty('--ring', ring);
      this.root.innerHTML = (a.left ? `<div class="pt" style="background-image:url('${a.left.url}');--ring:${ring}"></div>` : `<div class="tw">${TOWER_SVG}</div>`) + `<div class="wt">${esc2(a.text)}</div>` + '<i class="bd2"></i><i class="dm"></i><i class="wg l"></i><i class="wg r"></i><i class="sh"></i>'; // polish3：横幅饰件（外辉带 / 菱形 / 光翼 / 扫光）
      this.last = { text: a.text, style: 'wl', gold: a.gold, left: a.left?.url }; return;
    }
    const pt = (ic?: { url: string; ally: boolean }) => (ic ? `<div class="pt" style="background-image:url('${ic.url}');--ring:${ic.ally ? '#3d9ae0' : '#e04848'}"></div>` : '');
    const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const mid = `<div class="mid${a.text ? '' : ' nt'}"><div class="ln t"></div><div class="tx${a.text ? '' : ' nt'}">${esc(a.text)}</div><div class="ln b"></div>${a.gold ? `<div class="gd"><i></i>${Math.round(a.gold)}</div>` : ''}</div>`;
    this.root.className = `on${a.ally ? '' : ' red'}${a.style === 'one' ? ' one' : ''}`;
    this.root.innerHTML = a.style === 'two' ? pt(a.left) + mid + pt(a.right) : a.style === 'one' ? pt(a.top) + mid : mid;
    this.last = { text: a.text, style: a.style, gold: a.gold, left: a.left?.url, right: a.right?.url, top: a.top?.url };
  }
  /** r3 turret_banner：把摧塔横幅顶边写进 --ra-wl-top（只影响 #ra-ban.wl） */
  placeWl() {
    if (typeof window === 'undefined') return;
    const root = document.getElementById('tc-root');
    const cs = root && typeof getComputedStyle === 'function' ? getComputedStyle(root) : null;
    const st = cs ? parseFloat(cs.getPropertyValue('--st')) || 0 : 0;
    const top = turretBannerTop(window.innerWidth, window.innerHeight, { t: st });
    this.root.style.setProperty('--ra-wl-top', `${top.toFixed(2)}px`);
  }
  alpha(v: number) { this.root.style.opacity = String(v); }
  hide() { this.root.classList.remove('on'); }
}
