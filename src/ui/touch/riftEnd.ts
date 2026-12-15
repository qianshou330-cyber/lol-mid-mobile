/**
 * T-33 P-A1（牵手 12-05 12:32「Interface In Game … 用来做还没做的新页面」）：峡谷结算「对局总结」页，照 Wild Rift 参考图
 * league-of-legends-wild-rift-game-summary.png 排版，再按手机横屏安全区（FrontView.safeRect，画布 CSS 坐标）缩放。
 *   顶栏：横幅底（/ref/pages/end/header.jpg，美术修补版；失败用 header_defeat.jpg；缺图 → 程序画的深蓝条）+ 正中官方 EoG 牌匾「胜利 / 失败」（UI.wad 底板 + UI.zh_CN.wad 字样）
 *         + 两队击杀数 + 左上模式 / 用时
 *   列头：蓝方 / 红方两条色带 + K / D / A / 金币图标（/ref/pages/end/col_*.png，缺图 → 文字）
 *   两队各 5 行：头像 + 等级角标、名字、召唤师技能（参考图这里是称号条，本作没有称号 → 换成召唤师技能）、K / D / A、金币、6 格装备 + 饰品、MVP / SVP 徽章
 *   底栏：本局奖励（只来自 GrantSummary）+ 主按钮（≥ 44px）。参考图的「再来一局」本作没有重新匹配入口 → 只留一个按钮（跳过项见 ui_pages/README.md）
 * MVP / SVP 是前端评分（不改 sim）：score = 3k + 1.5a − 1.2d + 伤害/1000 + 金币/1500；胜方最高 = MVP，败方最高 = SVP。
 * 只读传进来的行数据（gameApp 从 world 只读取），只在峡谷（W.classic）由 gameApp.buildEndTouch 调；大乱斗仍走 mobileEnd.ts。
 */
import { wrLottie } from './wrLottie'; // polish4
import * as THREE from 'three';
import { Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT, TEXT_DIM, type UiLayer, type Screen } from '../ui';
import { audio } from '../../audio/audio';
import { STORE_TEX, toastLines, toastRewardFromGrant } from '../../app/store';
import type { GrantSummary } from '../../app/wallet';
import { peek as peekWalletData, xpToNext } from '../../app/wallet';
import { champLoadTex } from '../../app/champLoadTex';
import { hex, hexP, MetalText, SheenIcon, glow, radial, Dust, pageEnter, goldLine } from './wrStyle'; // polish1：海克斯控件 / 金属字 / 光效（只在峡谷结算用）
import { WRStage } from '../../app/wrStage3d'; // pixel_fix_v3 P0-1：MVP 投票 5 人 3D 全身模型
import { onTick } from './wrStyle';
import { VictoryFx, drawPlaque, serifFace } from './victoryFx';
import { V7_ON } from './victory3d'; // aram3d v7 // polish_victory：胜利 / 失败演出（金属牌匾 + 能量羽翼 Shader + 时间轴）

export interface RiftEndRow { champ: string; icon: string; name: string; me: boolean; blue: boolean; level: number; k: number; d: number; a: number; gold: number; dmg: number; items: string[]; trinket: string; spells: string[] }
export interface RiftEndOpts {
  ui: UiLayer; scr: Screen; cw: number; ch: number; rect: { x: number; y: number; w: number; h: number };
  win: boolean; time: string; rows: RiftEndRow[]; summary: GrantSummary | null;
  button: { label: string; onClick: () => void; /** full_playtest_v4：「返回主页」专用出口（回大厅首页）；不传 = 同 onClick */ home?: () => void };
  /** 同一局结算的键（gameApp 传 outro 对象）：横竖屏 / 尺寸变化重建时停在当前步骤，新的一局从「胜利」开始 */
  key: object;
}
type Stage = 'victory' | 'received' | 'vote' | 'summary';
const STAGE = new WeakMap<object, Stage>();
const LIKED = new WeakMap<object, number>();
const VREF = '/ref/pages/vote/';
const REF = '/ref/pages/end/';
const EOG = '/riot/ux/endofgame/assets_ux_endofgame_';
const okMap = new Map<string, Promise<boolean>>();
/** 参考图裁图先探测：能加载才建 Icon，加载不了走回退（不出白块） */
export function probeRef(url: string) { let p = okMap.get(url); if (!p) { p = new Promise<boolean>(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; }); okMap.set(url, p); } return p; }
export const mvpScore = (r: { k: number; d: number; a: number; dmg: number; gold: number }) => 3 * r.k + 1.5 * r.a - 1.2 * r.d + r.dmg / 1000 + r.gold / 1500;
const GEN = new WeakMap<Screen, number>();
const BLUE_NAME = 0xb4d2f0, RED_NAME = 0xf0b4b4, ME_NAME = 0xf0d58c, BLUE_GOLD = 0x6fb4ff, RED_GOLD = 0xff7b8a;

/** 结算三步（照参考图顺序）：胜利 / 失败（牌匾 + 本局奖励 + 继续）→ MVP 投票（我方 5 人立绘 + 点赞）→ 对局总结 */
export function buildRiftEnd(o: RiftEndOpts) {
  const { scr } = o;
  const show = (st: Stage) => {
    STAGE.set(o.key, st); scr.clear(); const gen = (GEN.get(scr) ?? 0) + 1; GEN.set(scr, gen);
    /** 裁图探测完再建（回调里重新进 scr.build，挂到本页根节点；页面已重建 / 清空 → 丢弃） */
    const later = (url: string, ok: () => void, fail?: () => void) => void probeRef(url).then(v => { if (GEN.get(scr) !== gen || !scr.root.children.length) return; scr.build(() => (v ? ok() : fail?.())); });
    const go = (n: Stage) => () => setTimeout(() => show(n), 0); // 点击回调里不直接清屏（按钮表还在遍历）
    scr.build(() => (st === 'victory' ? victory(o, later, go(rewardSlots(o).length ? 'received' : 'vote')) : st === 'received' ? received(o, go('vote')) : st === 'vote' ? vote(o, later, go('summary')) : summary(o, later)));
    if (st !== 'victory') pageEnter(o.ui, scr.root, 'end_' + st); // polish1：结算各步切页入场（胜利 / 失败页有自己的入场时间轴，不叠切页遮罩）
  };
  show(STAGE.get(o.key) ?? 'victory');
}
type Later = (url: string, ok: () => void, fail?: () => void) => void;
const wfx = glow; // polish1：加色光效节点（光晕 / 光翼 / 光柱）
function bg(o: RiftEndOpts, alpha: number) { new Panel(o.ui, { x: 0, y: 0, w: o.cw, h: o.ch }, { radius: 0, top: 0x0a1624, bottom: 0x050b14, border: 0, borderW: 0, alpha, z: -10 }); }
function plaque(o: RiftEndOpts, cx: number, y: number, w: number, z = 6) {
  new Icon(o.ui, { x: cx - w / 2, y, w, h: w / 2 }, EOG + (o.win ? 'eog_base.png' : 'eog_defeat_base.png'), z);
  new Icon(o.ui, { x: cx - w / 2, y, w, h: w / 2 }, EOG + (o.win ? 'en_us_victory.png' : 'en_us_defeat.png'), z + 1);
  // polish1：牌匾金属反光（按牌匾自身 alpha 遮罩扫过的亮带，加色）
  new SheenIcon(o.ui, { x: cx - w / 2, y, w, h: w / 2 }, EOG + (o.win ? 'eog_base.png' : 'eog_defeat_base.png'), { z: z + 2, opacity: 0.75 });
}
/** P-A3 胜利 / 失败：以现行版录屏 ref_video_1205 kf_t0009_00 为准（场景压暗约 60%、正中牌匾约占屏宽 42%、底部一整条奖励栏竖线分隔），
 *  IIG victory.png 补「继续」键（视频这一段没拍到怎么离开）。奖励栏只放 GrantSummary 里有的：经验 / 蓝色精萃 / 橙色精萃 / 皮肤碎片；
 *  视频里的 英雄分数、活动点数、经验进度条、精萃总数 本作没有对应数据 → 跳过 */
type Slot = { icon?: string; lv?: number; title: string; val: string };
function rewardSlots(o: RiftEndOpts): Slot[] {
  const sm = o.summary, slots: Slot[] = [];
  if (sm && sm.xpGained > 0) slots.push({ lv: sm.newLevel, title: '经验', val: `+${sm.xpGained}` });
  for (const ln of sm ? toastLines(toastRewardFromGrant(sm)) : []) { const m = ln.text.match(/^\+(\S+)\s+(.+)$/); slots.push({ icon: ln.icon, title: (m ? m[2] : ln.text).replace(/[（(]非原版[^）)]*[）)]/g, '').trim(), val: m ? `+${m[1]}` : '' }); } // polish_victory：去掉调试用「（非原版）」括注
  return slots;
}
const FONT_CJK_BOLD = '/riot/fonts/fzdhtk.ttf'; // 同 app/frontHome（不 import，免得改模块加载顺序）
/** 经验徽章（自绘 SVG：金边菱形 + 蓝宝石；本作没有原版经验图标） */
const XP_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><path d="M32 4L52 18V44L32 60L12 44V18Z" fill="#b8913f" stroke="#f3d68a" stroke-width="2"/><path d="M32 14L44 24V40L32 50L20 40V24Z" fill="#1f5f8f"/><path d="M32 20L40 30L32 44L24 30Z" fill="#62d2ff"/><path d="M32 20L40 30H24Z" fill="#b6f0ff" opacity=".8"/></svg>');
const VIEW_BARS = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><path d="M4 20h16" stroke="#f0d595" stroke-width="2"/><rect x="6" y="11" width="3" height="7" fill="#f0d595"/><rect x="10.5" y="6" width="3" height="12" fill="#f0d595"/><rect x="15" y="9" width="3" height="9" fill="#f0d595"/></svg>');
const VIEW_GRAPH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#c8d2dc" stroke-width="1.8"><path d="M4 19h16"/><path d="M5 15l5-5 4 3 5-6"/><circle cx="10" cy="10" r="1.6" fill="#c8d2dc"/><circle cx="14" cy="13" r="1.6" fill="#c8d2dc"/></svg>');
/** pixel_fix_v3 P1-2：对局总结 —— 自己那行的暖金渐变（左亮右淡）/ 加好友「+人」/ 右上 举报 · 加好友 · 点赞 图标（自绘 SVG） */
const ME_ROW = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="16" viewBox="0 0 256 16" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#8a7448" stop-opacity="0.85"/><stop offset="0.5" stop-color="#5a4c34" stop-opacity="0.55"/><stop offset="1" stop-color="#3a3428" stop-opacity="0.35"/></linearGradient></defs><rect width="256" height="16" fill="url(#g)"/></svg>');
const ADD_FRIEND = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="#c8d2dc"><circle cx="9" cy="8" r="4"/><path d="M1.5 20c0-4.2 3.4-7 7.5-7s7.5 2.8 7.5 7z"/><path d="M18 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z"/></svg>');
const IC_WARN = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><path d="M12 2 23 21H1z" fill="#c8d2dc"/><path d="M11 9h2v6h-2zM11 17h2v2h-2z" fill="#1a2430"/></svg>');
const IC_SMILE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#c8d2dc"/><circle cx="8.5" cy="10" r="1.4" fill="#1a2430"/><circle cx="15.5" cy="10" r="1.4" fill="#1a2430"/><path d="M7.5 14.5c2.4 2.6 6.6 2.6 9 0" stroke="#1a2430" stroke-width="1.8" fill="none"/></svg>');
/** polish3：「你获得了」夜空横带用的程序贴图（SVG data URL，加色）：流云光带 / 点状弧 / 射线 / 标题金线菱形饰 */
const svgU = (vb: string, w: number, h: number, body: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}" fill="none">${body}</svg>`);
const STREAK = svgU('0 0 400 40', 1024, 102, '<defs><linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#3fa8ff" stop-opacity="0"/><stop offset=".3" stop-color="#5fc0ff" stop-opacity=".7"/><stop offset=".55" stop-color="#9fe0ff" stop-opacity=".55"/><stop offset="1" stop-color="#3fa8ff" stop-opacity="0"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="2.2"/></filter></defs><g filter="url(#b)"><path d="M0 26 C 80 8, 150 34, 230 18 S 340 10, 400 22" stroke="url(#s)" stroke-width="5"/><path d="M0 30 C 90 18, 170 38, 250 26 S 350 20, 400 28" stroke="url(#s)" stroke-width="2.5" opacity=".7"/></g>');
const ARC = svgU('0 0 100 140', 200, 280, '<g stroke-linecap="round"><path d="M92 4 A 120 120 0 0 0 92 136" stroke="#9fd8ff" stroke-width="2.2" stroke-dasharray="1 6" opacity=".8"/><path d="M70 14 A 100 100 0 0 0 70 126" stroke="#7fc0f0" stroke-width="1.6" stroke-dasharray="1 7" opacity=".5"/></g>');
const RAYS = svgU('-100 -100 200 200', 512, 512, '<defs><radialGradient id="r"><stop offset="0" stop-color="#bfefff" stop-opacity=".8"/><stop offset=".6" stop-color="#5fc0ff" stop-opacity=".18"/><stop offset="1" stop-color="#5fc0ff" stop-opacity="0"/></radialGradient></defs><g fill="url(#r)">' + Array.from({ length: 16 }, (_, i) => `<path d="M0 0 L ${(100 * Math.cos((i * 22.5 - 2.2) * Math.PI / 180)).toFixed(1)} ${(100 * Math.sin((i * 22.5 - 2.2) * Math.PI / 180)).toFixed(1)} L ${(100 * Math.cos((i * 22.5 + 2.2) * Math.PI / 180)).toFixed(1)} ${(100 * Math.sin((i * 22.5 + 2.2) * Math.PI / 180)).toFixed(1)} Z" opacity="${i % 2 ? 0.55 : 1}"/>`).join('') + '</g>');
const ORN = svgU('0 0 92 10', 368, 40, '<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#c8aa6e" stop-opacity="0"/><stop offset=".7" stop-color="#c8aa6e"/><stop offset="1" stop-color="#fff0c0"/></linearGradient></defs><path d="M0 5 H 80" stroke="url(#g)" stroke-width="1"/><path d="M86 1.2 L 89.8 5 L 86 8.8 L 82.2 5 Z" fill="#f0d595" stroke="#5e4620" stroke-width=".6"/>');
/** gap/wr_ui batch2：「你获得了」弹窗（Wild Rift items-received 参考图）：胜利页「继续」之后、MVP 投票之前；只有 GrantSummary 里有东西才出。
 *  参考图量（3840×2160 → 按画布高等比，横向以中线对齐）：顶栏标题 y 51、上下金线 y 74 / 317、三格 72×72（中心 −89 / 0 / +89，y 151–223）右下数量、底部「点击屏幕继续」y 353。
 *  中间那条夜空底图没有对应素材 → 用深蓝渐变 + 两道浅色横带代替；两侧虚线弧跳过。 */
function received(o: RiftEndOpts, next: () => void) {
  const { ui } = o; const cx = o.cw / 2, k = o.ch / 393, Y = (y: number) => y * k, L = (v: number) => v * k;
  // polish3：1:1 精修 —— 夜空横带（深海蓝渐变 + 两侧蓝色云团 + 两道发光蓝色流云）+ 两侧虚线弧（参考图的点状弧）+ 中心光晕爆发 / 慢转射线 + 光尘；
  //   上下金线从中心展开（goldLine）+ 细暗金底线；标题 = 鎏金金属字 + 两侧金线菱形饰；奖励格 = 海克斯玻璃底 + 鎏金倒角框 + 身后蓝光；底部湛蓝金框海克斯「继续」键（整屏点击照旧继续）
  new Panel(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, { radius: 0, top: 0x0b1622, bottom: 0x070d14, border: 0, borderW: 0, alpha: 0.97, z: -10 });
  new Panel(ui, { x: 0, y: Y(74), w: o.cw, h: Y(243) }, { radius: 0, top: 0x173a5c, bottom: 0x0b1d30, border: 0, borderW: 0, alpha: 1, z: -9 });
  wfx(ui, { x: -L(120), y: Y(70), w: L(420), h: Y(250) }, radial('#3f8fd8', [[0, 0.45], [0.6, 0.12], [1, 0]]), { z: -8, opacity: 0.8 });
  wfx(ui, { x: o.cw - L(300), y: Y(70), w: L(420), h: Y(250) }, radial('#3f8fd8', [[0, 0.45], [0.6, 0.12], [1, 0]]), { z: -8, opacity: 0.8 });
  wfx(ui, { x: 0, y: Y(150), w: o.cw, h: Y(80) }, STREAK, { z: -8, opacity: 0.75 });
  wfx(ui, { x: 0, y: Y(196), w: o.cw, h: Y(60) }, STREAK, { z: -8, opacity: 0.45, flipX: true });
  wfx(ui, { x: cx - L(330), y: Y(92), w: L(150), h: Y(206) }, ARC, { z: -7, opacity: 0.7 });
  wfx(ui, { x: cx + L(180), y: Y(92), w: L(150), h: Y(206) }, ARC, { z: -7, opacity: 0.7, flipX: true });
  // pixel_fix_v3 P1-3：原版没有放射光芒 / 中央强光 / 标题金饰 / 物品名 / 继续键 —— 只留夜空横带 + 两侧点状弧 + 上下细金线 + 白色小标题 + 3 个细边方块 + 底部一行提示
  void RAYS; void ORN;
  if (false as boolean) wfx(ui, { x: cx - L(230), y: Y(187) - L(110), w: L(460), h: L(220) }, radial('#8fe0ff', [[0, 0.7], [0.35, 0.28], [1, 0]]), { z: -6, opacity: 0.8, pulse: [3.2, 0.04] });
  new Dust(ui, { x: 0, y: Y(78), w: o.cw, h: Y(236) }, { n: 34, z: -5, size: 5, opacity: 0.85 });
  new Panel(ui, { x: 0, y: Y(73.5), w: o.cw, h: 1.2 }, { radius: 0, top: 0x8a744a, bottom: 0x8a744a, border: 0, borderW: 0, alpha: 0.7, z: -7 });
  new Panel(ui, { x: 0, y: Y(316.5), w: o.cw, h: 1.2 }, { radius: 0, top: 0x8a744a, bottom: 0x8a744a, border: 0, borderW: 0, alpha: 0.7, z: -7 });
  goldLine(ui, { x: 0, y: Y(73.5) - L(2), w: o.cw, h: L(5) }, 6); goldLine(ui, { x: 0, y: Y(316.5) - L(2), w: o.cw, h: L(5) }, 6);
  new Panel(ui, { x: cx - Y(285), y: Y(319.5), w: Y(570), h: 1 }, { radius: 0, top: 0x7a6a44, bottom: 0x7a6a44, border: 0, borderW: 0, alpha: 0.8, z: -7 });
  { const t = new Label(ui, cx, Y(51) - L(13.5) * 0.625, '你获得了', { size: L(13.5), color: 0xf4f0e8, anchorX: 'center', z: 6 }); t.font = FONT_CJK_BOLD; t.text.font = FONT_CJK_BOLD; t.text.letterSpacing = 0.12; ui.sync(t.text); } // pixel_fix_v5：原版 YOU RECEIVED 白色粗体、字号约 13.5（原 11 偏小偏灰）
  const sl = rewardSlots(o).slice(0, 3); const S = 72 * k, gap = 89.5 * k, x0 = cx - (gap * (sl.length - 1)) / 2;
  sl.forEach((r, i) => {
    const x = x0 + i * gap - S / 2, y = Y(151);
    if (false as boolean) wfx(ui, { x: x - S * 0.45, y: y - S * 0.45, w: S * 1.9, h: S * 1.9 }, radial('#6fd0ff', [[0, 0.55], [0.5, 0.15], [1, 0]]), { z: 1, opacity: 0.75, pulse: [2.8 + i * 0.3, 0.05] });
    new Panel(ui, { x, y, w: S, h: S }, { radius: 0, top: 0x16304a, bottom: 0x0e2236, border: 0x6c7e8e, borderW: Math.max(1, 1.2 * k), alpha: 0.95, z: 2 }); // 细边方块
    const ic = new Icon(ui, { x: x + S * 0.19, y: y + S * 0.13, w: S * 0.62, h: S * 0.62 }, null, 3, { fit: 'contain', noSkel: true }); ic.mesh.visible = false; // 贴图到了再显示（没贴图的 Icon 是白块）
    const url = r.icon ?? XP_SVG; ui.tex(url, () => { ic.setUrl(url); ic.mesh.visible = true; });
    new Label(ui, x + S - 4 * k, y + S - L(13) * 0.625 - 6 * k, r.val.replace(/^\+/, ''), { font: FONT_TITLE, size: L(13), color: 0xffffff, anchorX: 'right', z: 4, outlineWidth: '6%', outlineColor: 0x000000 });
  });
  new Label(ui, cx, Y(352) - 9 * k * 0.625, '点击屏幕继续', { size: 9 * k, color: 0x8a98a6, anchorX: 'center', z: 6 });
  const b = new Button(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, '', next, { z: 12 }); b.panel.mesh.visible = false;
  // polish4：物品揭晓 = 海克斯金青星环闪耀 + 爆发光点 Lottie（按需加载 lottie_light，逐格错开 0.12s）
  if (false as boolean) sl.forEach((_r, i) => { const x = x0 + i * gap; setTimeout(() => { if (b.obj.parent) wrLottie(ui, 'reveal', x, Y(150) + S / 2, S * 2.6, { anchor: b.obj, z: 30 }); }, 60 + i * 120); });
  audio.play(STORE_TEX.toastSfx, { bus: 'ui', db: -2 });
}
/** gap/wr_ui batch3：胜利 / 失败页按 Wild Rift victory.png 1:1 量（3840×2160 按画布高缩放、横向以中线对齐；下面坐标是 393 高下、中线 = 426 的 CSS 像素）：
 *  牌匾（官方 EoG 底板 + 中文字样）x 302.5–549.5、y 86.5–210；身后一团蓝光 + 两侧青色光翼（自绘 SVG，参考图那套特效没有素材）；
 *  「继续」键 x 367.7–484.3、y 267.4–294.8（蓝底银边；点击区上下各扩到 44px）；
 *  底栏三格（图标中心 x 204.6 / 393.2 / 581.8、y 348.8，直径 42；竖线 x 356 / 546）：标题 + 数值 + 进度条（只有经验有进度：取 wallet.xp / xpToNext）。
 *  三格内容只放 GrantSummary 有的：经验 / 蓝色精萃 / 橙色精萃 / 皮肤碎片；参考图的英雄熟练度本作没有 → 跳过。 */
function victory(o: RiftEndOpts, _later: Later, next: () => void) {
  const { ui } = o; const cx = o.cw / 2, k = o.ch / 393, X = (x: number) => cx + (x - 426) * k, Y = (y: number) => y * k;
  bg(o, 0.62); // video_pixel_1to1_v6：官方 WR VICTORY 背景是压暗约 60% 的对局画面（不是近乎不透明的深蓝底），和爆炸后的整屏压暗衔接
  // polish_victory：推倒重做 —— 金属盾形牌匾（离屏 Canvas 精绘 + 厚重衬线字）+ 能量羽翼 / 光柱 / 冲击波（同场景 ShaderMaterial）+ 光尘 + 入场时间轴（见 victoryFx.ts）
  const fx = new VictoryFx(ui, { win: o.win, cx, cy: Y(163), /* release_full P1-6：牌匾中心下移约 13 px 对齐原版（y≈131 视觉中心） */ unit: 100 * k, plateW: 322 * k, full: { x: 0, y: 0, w: o.cw, h: o.ch }, z: 3, v7: o.win && V7_ON });
  const grp = (from: number) => { const g = new THREE.Group(); const kids = ui.parent!.children.slice(from); for (const c of kids) g.add(c); ui.parent!.add(g); return g; };
  // 继续键：蓝底金边海克斯斜角键；可视区 116.6×27.4，点击区 44 高。0.90s 起淡入上浮
  let n0 = ui.parent!.children.length;
  const bx = X(367.7), bw = 116.6 * k, byy = Y(267.4), bh = 27.4 * k;
  // pixel_fix_v5：原版 CONTINUE = 直角蓝色实底 + 1px 浅蓝细边（无海克斯切角 / 金框 / 流光外辉）
  new Panel(ui, { x: bx, y: byy, w: bw, h: bh }, { radius: 1.5 * k, top: 0x2f68a8, bottom: 0x1c4a80, border: 0x8cc0ec, borderW: Math.max(1, 1.1 * k), alpha: 1, z: 10 }); void hex;
  new MetalText(ui, cx, byy + bh / 2, '继续', { size: 12.5 * k, pal: 'white', anchorX: 'center', z: 11, ls: 0.2 });
  fx.fadeIn(grp(n0), 0.9, 0.32, 8 * k);
  const btn = new Button(ui, { x: bx - 10 * k, y: byy + bh / 2 - 22 * k, w: bw + 20 * k, h: 44 * k }, '', next, { z: 12 }); btn.panel.mesh.visible = false;
  const slots = rewardSlots(o);
  n0 = ui.parent!.children.length;
  if (!slots.length) { new Label(ui, cx, Y(342), '本局无奖励（未登录存档 / 自定义对局）', { size: 11 * k, color: TEXT_DIM, anchorX: 'center', z: 5 }); fx.fadeIn(grp(n0), 1.0, 0.35, 6 * k); return; }
  audio.play(STORE_TEX.toastSfx, { bus: 'ui', db: -2 });
  const wd = peekWalletData();
  [356, 546].slice(0, Math.min(3, slots.length) - 1).forEach(x => new Panel(ui, { x: X(x), y: Y(330), w: Math.max(1, k), h: 38 * k }, { radius: 0, top: 0x4a555c, bottom: 0x4a555c, border: 0, borderW: 0, alpha: 0.9, z: 4 }));
  fx.fadeIn(grp(n0), 1.0, 0.4, 0);
  slots.slice(0, 3).forEach((sl, i) => {
    n0 = ui.parent!.children.length;
    const icx = X(204.6 + i * 188.6), icy = Y(348.8), d = 42 * k;
    new Panel(ui, { x: icx - d / 2, y: icy - d / 2, w: d, h: d }, { radius: d / 2, top: 0x173048, bottom: 0x0a1624, border: sl.lv !== undefined ? 0xc8a45a : 0x7cc4e8, borderW: 1.6 * k, alpha: 1, z: 4 });
    const url = sl.icon ?? XP_SVG, s = d * (sl.icon ? 0.7 : 0.62);
    const ic = new Icon(ui, { x: icx - s / 2, y: icy - s / 2 - (sl.icon ? 0 : 3 * k), w: s, h: s }, null, 5, { fit: 'contain', noSkel: true }); ic.mesh.visible = false;
    ui.tex(url, () => { ic.setUrl(url); ic.mesh.visible = true; });
    if (sl.lv !== undefined) { // 等级角标（参考图图标底部的数字小牌）
      new Panel(ui, { x: icx - 8 * k, y: icy + d / 2 - 10 * k, w: 16 * k, h: 12 * k }, { radius: 3 * k, top: 0x1c2630, bottom: 0x0b1118, border: 0xc8a45a, borderW: 1, alpha: 1, z: 6 });
      new Label(ui, icx, icy + d / 2 - 10 * k, String(sl.lv), { font: FONT_TITLE, size: 9 * k, color: 0xffffff, anchorX: 'center', z: 7 });
    }
    const tx = icx + 26.7 * k;
    new Label(ui, tx, Y(332.2), sl.title, { size: 9.5 * k, color: 0xaab4ba, maxWidth: 150 * k, z: 5 });
    new Label(ui, tx, Y(345.2), sl.val, { font: FONT_TITLE, size: 11 * k, color: 0xffffff, z: 5 });
    if (sl.lv !== undefined) {
      const need = xpToNext(sl.lv), frac = wd && need > 0 ? Math.min(1, Math.max(0, wd.xp / need)) : 0;
      const bw2 = 107.7 * k, bh2 = 4.4 * k, by2 = Y(359);
      new Panel(ui, { x: tx, y: by2, w: bw2, h: bh2 }, { radius: bh2 / 2, top: 0x34404a, bottom: 0x242e36, border: 0, borderW: 0, alpha: 1, z: 5 });
      if (frac > 0) new Panel(ui, { x: tx, y: by2, w: Math.max(bh2, bw2 * frac), h: bh2 }, { radius: bh2 / 2, top: 0x49c46a, bottom: 0x2c9a4c, border: 0, borderW: 0, alpha: 1, z: 6 });
    }
    fx.fadeIn(grp(n0), 1.0 + i * 0.1, 0.2, 7 * k); // 三项奖励 1.0 / 1.1 / 1.2s 依次淡入上浮（1.4s 全部到位）
  });
}
/** pixel_fix_v3 P0-1 MVP 投票：照 IIG vote-for-mvp.png 1:1 重做 —— 夜色峡谷石台（/ref/wr/wr_mvp_night.jpg，官方夜景去 UI，运行时素材不进 git）上，
 *  我方 5 人 3D 全身模型横排站立（自己居中、最大，左右各两人；复用备战页 / 英雄详情的 WRStage 离屏 3D 管线，每人一个独立舞台），
 *  脚下点赞圆钮 + 名字（自己金色），右下「继续」青边暗底键；不再放 5 张扁平立绘卡 / 标题 / MVP 徽章（原版这一页没有）。
 *  模型就绪前（或缺模型）先显示原版载入图立绘，就绪后藏掉立绘。只能给队友点一个赞（自己的圆钮只显示、不可点）；点赞只在前端记着。
 *  参考坐标（原图按画布高缩放到 698.7×393、横向以中线对齐 → 852 坐标 = 参考 x + 76.7）：名字 y≈315，点赞钮 y≈282（自己 y≈282），
 *  人物中心 x 80 / 206 / 347 / 484 / 617，脚底 y≈300（自己 y≈322），身高约 0.42 / 0.56 画面高；继续键 x 549–679、y 353–377。 */
const VOTE_SLOTS = [
  // full_playtest_v4 R2：v3 身高 ×1.28（1.55 倍时艾希头顶触顶、阿木木 / 艾希 / 劫挤在一起），两侧人物各外移约 12，脚底下移 4
  // pixel_fix_v5：实测渲染身高只有设定的 ~0.73（金克丝 0.54 画面高，原版 cherwood 0.75）→ 再 ×1.15，舞台加宽免得裁到武器；两侧人物再外移约 8
  { x: 58, foot: 312, h: 0.68, yaw: 0.5, w: 210 }, { x: 194, foot: 306, h: 0.62, yaw: 0.35, w: 200 },
  { x: 347, foot: 330, h: 0.85, yaw: 0.05, w: 230 },
  { x: 500, foot: 306, h: 0.62, yaw: -0.35, w: 200 }, { x: 638, foot: 312, h: 0.68, yaw: -0.5, w: 210 },
];
const THUMB = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><path d="M7 10v10H4V10zM9 20h8.2a2 2 0 0 0 2-1.6l1.2-6A2 2 0 0 0 18.4 10H14l.8-3.6A1.8 1.8 0 0 0 13 4.2L9 10z" fill="#e8eef4"/></svg>');
function vote(o: RiftEndOpts, _later: Later, next: () => void) {
  const { ui } = o; const cx = o.cw / 2, k = o.ch / 393, X = (x: number) => cx + (x - 349.35) * k, Y = (y: number) => y * k, L = (v: number) => v * k;
  // 底：夜色峡谷石台（参考空间 1:1），两侧超出参考宽的条用同图 cover 暗化补，接缝渐隐
  new Panel(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, { radius: 0, top: 0x0a1422, bottom: 0x05080e, border: 0, borderW: 0, alpha: 1, z: -12 });
  // pixel_fix_v5：两侧 0.5 暗化补条在 852 宽屏上形成两道竖直接缝（x≈95 / 930）→ 整屏按宽铺满、上下按屏比裁（保留下方石台），无接缝
  { const a = o.cw / o.ch, hh = Math.min(1, (1920 / 1080) / a), y0 = Math.max(0, (1 - hh) * 0.7); new Icon(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, '/ref/wr/wr_mvp_night.jpg', -11, { fit: 'stretch', crop: [0, y0, 1, y0 + hh], noSkel: true }); }
  // 石台地面：底部暖灰石板渐变 + 自己脚下的金色光（原版 cherwood 脚下的暖光）
  wfx(ui, { x: 0, y: Y(250), w: o.cw, h: Y(143) }, radial('#3a4a52', [[0, 0.55], [1, 0]]), { z: -10, opacity: 0.6 });
  wfx(ui, { x: X(347) - L(90), y: Y(290), w: L(180), h: L(60) }, radial('#ffc860', [[0, 0.75], [0.45, 0.25], [1, 0]]), { z: -9, opacity: 0.85 });
  const me = o.rows.find(r => r.me); const team0 = o.rows.filter(r => r.blue === (me?.blue ?? true)).slice(0, 5);
  // 同一英雄只出现一次（调试参数 / 默认阵容撞车时，后来的重复行顺延，不会出现两个金克丝）
  const seen = new Set<string>(); const team = team0.filter(r => (r.me || !seen.has(r.champ)) && (seen.add(r.champ), true));
  const others = team.filter(r => !r.me); const order: (RiftEndRow | undefined)[] = [others[0], others[1], me ?? team[0], others[2], others[3]];
  const likes: { b: Button; ring: Panel }[] = []; const lk = (j: number) => likes.forEach((l, i) => { l.ring.setColors?.(i === j ? 0x3a5a7a : 0x1a2430, i === j ? 0x22384c : 0x0c1218, i === j ? 0xc8e4ff : 0x8a98a6); });
  const par = (ui as any).parent; const stages: WRStage[] = ((ui as any)._mvpStages ??= []);
  order.forEach((r, i) => {
    if (!r) return; const S = VOTE_SLOTS[i];
    // 3D 全身模型（离屏舞台）+ 加载中 / 缺模型兜底的原版立绘
    const card = new Icon(ui, { x: X(S.x) - L(46), y: Y(S.foot) - L(S.h * 393), w: L(92), h: L(S.h * 393) }, champLoadTex(r.champ, 0), -8, { fit: 'cover', crop: [0, 0, 1, 0.8], opacity: 0.85 });
    const st = (stages[i] ??= new WRStage(ui)); const unit = String(r.champ).toLowerCase() + '_skin0';
    // pixel_fix_v5：个别模型 manifest 包围盒远高于身体（锤石的灯笼 / 锁链），按包围盒缩放后只有队友一半高 → 按实测补偿
    const hMul = ({ Thresh: 1.75 } as Record<string, number>)[String(r.champ)] ?? 1;
    const prev = (ui as any).parent; (ui as any).parent = par;
    try {
      const ic = st.mount({ x: X(S.x) - L(S.w / 2), y: 0, w: L(S.w), h: o.ch }, { unit, fallback: unit, cx: 0.5, foot: S.foot / 393, height: S.h * hMul, yaw: S.yaw, sway: 0.08, z: -7 + (i === 2 ? 0.3 : 0), floor: true, ring: false, back: false, drag: false, pose: 'idle', light: i === 2 ? 'sun' : undefined, a: 0x4fb8ff, b: 0xe8c46a });
      onTick(ui, ic.obj, () => { if (st.ready && st.view && st.disp === ic && card.obj.visible) card.setVisible(false); });
    } catch (e) { console.warn('[vote] 3D 舞台失败，保留立绘', e); } finally { (ui as any).parent = prev; }
    // 点赞圆钮（暗底灰边 + 白色竖拇指）；自己只显示
    const d = L(27), bx = X(S.x) - d / 2, by = Y(282) - d / 2;
    const ring = new Panel(ui, { x: bx, y: by, w: d, h: d }, { radius: d / 2, top: r.me ? 0x2a3a4a : 0x1a2430, bottom: r.me ? 0x1a2836 : 0x0c1218, border: r.me ? 0xd8e4ee : 0x8a98a6, borderW: Math.max(1, 1.2 * k), alpha: 0.92, z: 12 });
    new Icon(ui, { x: bx + d * 0.22, y: by + d * 0.2, w: d * 0.56, h: d * 0.56 }, THUMB, 13, { noSkel: true });
    if (!r.me) {
      const idx = likes.length;
      const b = new Button(ui, { x: X(S.x) - L(24), y: Y(282) - L(24), w: L(48), h: L(48) }, '', () => { const cur = LIKED.get(o.key) === idx ? -1 : idx; LIKED.set(o.key, cur); lk(cur); }, { z: 14 }); b.panel.mesh.visible = false;
      likes.push({ b, ring });
    }
    new Label(ui, X(S.x), Y(315) - L(10.5) * 0.625, r.me ? myName() || r.name : r.name, { size: L(10.5), color: r.me ? 0xf0c860 : 0xf0f2f4, anchorX: 'center', maxWidth: L(130), z: 12 });
  });
  lk(LIKED.get(o.key) ?? -1);
  // 右下「继续」：暗青底 + 青色细边（原版 CONTINUE）
  const bx = X(549), bw = L(130), by = Y(353), bh = L(24.5);
  new Panel(ui, { x: bx, y: by, w: bw, h: bh }, { radius: L(1.5), top: 0x15384a, bottom: 0x0c2433, border: 0x3fa8c8, borderW: Math.max(1, 1.3 * k), alpha: 0.95, z: 10 });
  new MetalText(ui, bx + bw / 2, by + bh / 2, '继续', { size: L(12.5), pal: 'platinum', anchorX: 'center', z: 11, ls: 0.3 });
  const b = new Button(ui, { x: bx, y: by + bh / 2 - L(22), w: bw, h: L(44) }, '', next, { z: 12 }); b.panel.mesh.visible = false; (b as any)._name = '继续';
}
/** gap/wr_ui batch3：对局总结按 Wild Rift game-summary.png 1:1 量（3840×2160 按画布高缩放、横向以中线对齐；坐标是 393 高下、中线 = 426 的 CSS 像素）：
 *  顶栏 y 0–60：横幅底（/ref/pages/end/header.jpg，只铺参考图宽 x 76.7–775.3，两侧用同色底补）+ 牌匾（x 338–514）+ 两队击杀（x 310 / 537.7）+ 左上模式 / 用时（x 121.6）
 *  列头 y 60–69：左蓝右红两条色带 + 击杀 / 死亡 / 助攻 / 金币图标（左 271.7 / 292.3 / 314.3 / 352.6，右 596 / 616.6 / 637 / 675.5）
 *  两队各 5 行（行顶 69 + 53.5·i）：头像（中心 x 142.9 / 465.8，直径 40）+ 等级小牌、名字（x 166.9 / 489.8）+ 下面一条称号框（本作没有称号 → 放召唤师技能）、
 *  K / D / A、金币（蓝队蓝字 / 红队红字）、装备 6 格 + 饰品、MVP / SVP 徽章（x 399 / 718.5）
 *  底栏 y 351–377：参考是「返回主页」金边 + 「再来一局」青边两键；本作同一时间只有一个出口（有大厅 → 返回大厅；直开对局 → 再来一局），按出口放在对应的那个位置
 *  跳过：右上 举报 / 加好友 / 点赞 三键、行首加好友键、左下两枚视图切换键（本作没有社交 / 数据图表）、底栏本局奖励（已在胜利页和「你获得了」页出过）。 */
/** 玩家名：只读 localStorage（同 front.guestName 的键；不 import front、不碰随机数） */
function myName(): string { try { return localStorage.getItem('aram3d.guestName') ?? ''; } catch { return ''; } }
function summary(o: RiftEndOpts, later: Later) {
  const { ui } = o; const cx = o.cw / 2, k = o.ch / 393, X = (x: number) => cx + (x - 426) * k, Y = (y: number) => y * k, L = (v: number) => v * k;
  const P = (x: number, y: number, w: number, h: number, top: number, bottom = top, z = 1, extra: { border?: number; borderW?: number; radius?: number; alpha?: number } = {}) =>
    hexP(ui, { x, y, w, h }, { radius: extra.radius ?? 0, top, bottom, border: extra.border ?? 0, borderW: extra.borderW ?? 0, alpha: extra.alpha ?? 1, z }); // polish1：带框的块 = 海克斯面板（圆形 / 无框照旧）
  P(0, 0, o.cw, o.ch, 0x15263a, 0x0b1522, -10);
  // 顶栏
  P(0, 0, cx, Y(60), 0x0e1c27, 0x0c1820, -9); P(cx, 0, o.cw - cx, Y(60), 0x192b39, 0x192936, -9); // 两侧补色 = 横幅左 / 右边缘色
  const hdr = (u: string) => new Icon(ui, { x: X(76.7), y: 0, w: L(698.6), h: Y(60) }, u, -7, { fit: 'stretch' });
  if (o.win) later(REF + 'header.jpg', () => hdr(REF + 'header.jpg'));
  else later(REF + 'header_defeat.jpg', () => hdr(REF + 'header_defeat.jpg'), () => later(REF + 'header.jpg', () => hdr(REF + 'header.jpg')));
  // polish1：结算顶栏光影 = 牌匾身后金色核心光 + 两侧蓝 / 红队色光晕 + 顶栏下沿发光金线
  wfx(ui, { x: cx - L(150), y: -Y(40), w: L(300), h: Y(130) }, radial(o.win ? '#ffd47a' : '#ff8a6a', [[0, 0.6], [0.45, 0.2], [1, 0]]), { z: -6, opacity: 0.8, pulse: [3, 0.03] });
  wfx(ui, { x: X(200), y: -Y(30), w: L(260), h: Y(110) }, radial('#3a8cff', [[0, 0.45], [1, 0]]), { z: -6, opacity: 0.7 });
  wfx(ui, { x: X(390), y: -Y(30), w: L(260), h: Y(110) }, radial('#ff4a5a', [[0, 0.35], [1, 0]]), { z: -6, opacity: 0.7 });
  goldLine(ui, { x: X(76.7), y: Y(57.5), w: L(698.6), h: Y(5) }, 3); // 顶栏下沿金线：中心向两侧展开
  new Dust(ui, { x: cx - L(140), y: 0, w: L(280), h: Y(62) }, { n: 16, z: 9, size: 4.5, opacity: 0.8 });
  // polish3：顶部牌匾 = 胜利页同款离屏 Canvas 精绘盾形金属牌匾 + 思源宋体 Black「胜利 / 失败」（取代官方 EoG 底板 + 细字，和胜利演出一致）+ 反光扫过
  { const pw = L(200), ph = pw / 2, pr = { x: cx - pw / 2, y: Y(30) - ph * (280 / 512), w: pw, h: ph }; ui.pending++;
    void serifFace().then(fam => { const url = drawPlaque(o.win, fam).toDataURL('image/png'); later(url, () => { new Icon(ui, pr, url, 7, { fit: 'stretch', noSkel: true }); new SheenIcon(ui, pr, url, { z: 8, opacity: 0.7 }); }, () => plaque(o, cx, -Y(24), L(176))); }).finally(() => ui.pending--); }
  // polish3：两队半区底色光（蓝方冷蓝 / 红方暗红，通透不死黑）
  wfx(ui, { x: X(40), y: Y(70), w: L(420), h: Y(280) }, radial('#2f6fb8', [[0, 0.45], [1, 0]]), { z: -9, opacity: 0.45 });
  wfx(ui, { x: X(392), y: Y(70), w: L(420), h: Y(280) }, radial('#b83a4a', [[0, 0.4], [1, 0]]), { z: -9, opacity: 0.4 });
  const blue = o.rows.filter(r => r.blue), red = o.rows.filter(r => !r.blue);
  const kills = (rs: RiftEndRow[]) => String(rs.reduce((s, r) => s + r.k, 0));
  new MetalText(ui, X(310), Y(23), kills(blue), { font: 'title', size: L(23), pal: 'platinum', anchorX: 'center', z: 8, glow: 'rgba(80,160,255,0.7)' }); // polish1：大数字 = 白金渐变 + 队色辉光
  new MetalText(ui, X(537.7), Y(23), kills(red), { font: 'title', size: L(23), pal: 'platinum', anchorX: 'center', z: 8, glow: 'rgba(255,90,100,0.7)' });
  new MetalText(ui, X(121.6), Y(12.6), '人机对战', { size: L(12.5), pal: 'gold', z: 8 });
  new Label(ui, X(121.6), Y(22.5), `召唤师峡谷 · ${o.time}`, { size: L(8.5), color: 0x9aa8b4, z: 8 });
  // 列头
  const split = X(422.6), split2 = X(426);
  P(0, Y(60), split, Y(9), 0x24589a, 0x173f70, 2);
  P(split2, Y(60), o.cw - split2, Y(9), 0x8a4458, 0x66303f, 2);
  const COLS = [{ k: 271.7, d: 292.3, a: 314.3, gold: 352.6, av: 142.9, nm: 166.9, it: 264.9, mvp: 409, x0: 76.7, x1: 422.6 }, { k: 596, d: 616.6, a: 637, gold: 675.5, av: 465.8, nm: 489.8, it: 587.8, mvp: 742, x0: 426, x1: 775.3 }];
  COLS.forEach(C => (['k', 'd', 'a', 'gold'] as const).forEach(key => {
    const s = L(8), gx = X(C[key]);
    later(REF + `col_${key}.png`, () => new Icon(ui, { x: gx - s / 2, y: Y(60.5), w: s, h: s }, REF + `col_${key}.png`, 4, { fit: 'contain' }),
      () => new Label(ui, gx, Y(60.3), { k: '杀', d: '死', a: '助', gold: '金' }[key], { size: L(7), color: 0xffffff, anchorX: 'center', z: 4 }));
  }));
  P(split, Y(60), split2 - split, Y(336.5) - Y(60), 0x20344a, 0x20344a, 2);
  // 行
  const winRows = o.win ? (blue.some(r => r.me) ? blue : red) : (blue.some(r => r.me) ? red : blue);
  const best = (rs: RiftEndRow[]) => rs.reduce((b, r) => (mvpScore(r) > mvpScore(b) ? r : b), rs[0]);
  const mvp = winRows.length ? best(winRows) : null, loseRows = winRows === blue ? red : blue, svp = loseRows.length ? best(loseRows) : null;
  const fmt = (n: number) => n.toLocaleString('en-US');
  [blue, red].forEach((rs, t) => {
    const C = COLS[t];
    rs.slice(0, 5).forEach((r, i) => {
      const y = Y(69 + i * 53.5), rh = L(52.5), cy = y + L(24);
      // pixel_fix_v3 P1-2：原版每行 = 无框暗底 + 行间 1px 细分隔线（不再包粗边蓝 / 红海克斯卡片）；自己那行 = 左起暖金渐变高亮 + 左缘细金条
      new Panel(ui, { x: X(C.x0), y, w: L(C.x1 - C.x0), h: rh }, { radius: 0, top: r.blue ? 0x13233a : 0x18202e, bottom: r.blue ? 0x101e32 : 0x141b28, border: 0, borderW: 0, alpha: 0.92, z: 1 });
      new Panel(ui, { x: X(C.x0), y: y + rh, w: L(C.x1 - C.x0), h: Math.max(1, L(1)) }, { radius: 0, top: 0x060a10, bottom: 0x060a10, border: 0, borderW: 0, alpha: 0.9, z: 2 });
      if (r.me) { wfx(ui, { x: X(C.x0), y, w: L(C.x1 - C.x0), h: rh }, ME_ROW, { z: 1.5, additive: false, opacity: 0.9 }); new Panel(ui, { x: X(C.x0), y, w: L(2.2), h: rh }, { radius: 0, top: 0xe0b860, bottom: 0xb08838, border: 0, borderW: 0, alpha: 1, z: 2 }); }
      // 行首加好友键（原版：除自己外每行左侧一个「+人」图标）
      if (!r.me && !t) wfx(ui, { x: X(95.8) - L(8.5), y: cy - L(8.5), w: L(17), h: L(17) }, ADD_FRIEND, { z: 4, additive: false, opacity: 0.85 });

      const av = L(40), ax = X(C.av) - av / 2;
      P(ax - L(1.6), cy - av / 2 - L(1.6), av + L(3.2), av + L(3.2), 0x0a1018, 0x0a1018, 2, { radius: av / 2 + L(1.6), border: r.me ? GOLD : r.blue ? 0x4a8ac8 : 0xc84a50, borderW: L(1.6) });
      new Icon(ui, { x: ax, y: cy - av / 2, w: av, h: av }, r.icon, 3, { round: true });
      P(X(C.av) - L(8.5), cy + L(14.5), L(17), L(10.5), r.blue ? 0x2a5a96 : 0x962c36, r.blue ? 0x1a3c68 : 0x6a1c26, 4, { radius: L(2.5), border: r.blue ? 0x7ab0e0 : 0xe07a80, borderW: 1 });
      new Label(ui, X(C.av), cy + L(15), String(r.level), { font: FONT_TITLE, size: L(8.5), color: 0xffffff, anchorX: 'center', z: 5 });
      new Label(ui, X(C.nm), y + L(10.5), r.me ? myName() || r.name : `${r.name}（电脑）`, { size: L(10.5), color: r.me ? ME_NAME : r.blue ? 0x8cc4f0 : 0xe0606a, maxWidth: L(C.it - C.nm - 4), z: 4 });
      P(X(C.nm), y + L(29.5), L(74.7), L(11), 0x0a121a, 0x0a121a, 3, { radius: L(1.5), border: 0x3a4a5a, borderW: 1 });
      r.spells.slice(0, 2).forEach((u, j) => { if (u) new Icon(ui, { x: X(C.nm) + L(2 + j * 11.5), y: y + L(30.5), w: L(9), h: L(9) }, u, 4, { round: true }); });
      ([['k', r.k], ['d', r.d], ['a', r.a]] as const).forEach(([key, v]) => new Label(ui, X(C[key]), y + L(10), String(v), { font: FONT_TITLE, size: L(11), color: 0xffffff, anchorX: 'center', z: 4 }));
      new Label(ui, X(C.gold), y + L(10), fmt(r.gold), { font: FONT_TITLE, size: L(11), color: r.blue ? 0x64aae6 : 0xdc4a52, anchorX: 'center', z: 4 });
      const is = L(14), iy = y + L(27);
      [...Array.from({ length: 6 }, (_, j) => r.items[j] ?? ''), r.trinket].forEach((u, j) => {
        const ix = X(C.it) + j * L(15.4);
        P(ix, iy, is, is, 0x070d14, 0x070d14, 3, { radius: j === 6 ? is / 2 : L(1), border: j === 6 ? 0xb4bec8 : 0x9a8048, borderW: 1 }); // polish3：装备槽金边 / 饰品银边
        if (u) new Icon(ui, { x: ix + 1, y: iy + 1, w: is - 2, h: is - 2 }, u, 4, { round: j === 6 });
      });
      if (r === mvp || r === svp) {
        const f = r === mvp ? 'mvp.png' : 'svp.png', bh = L(60), /* pixel_fix_v3 P2-12：原版徽章在行尾外侧、更大 */ bw = bh * 235 / 275, bx = X(C.mvp); // polish3：徽章放大 + 光晕更亮
        later(REF + f, () => { const rr = { x: bx - bw / 2, y: y + L(26.5) - bh / 2, w: bw, h: bh }; wfx(ui, { x: bx - bh * 0.8, y: rr.y + bh / 2 - bh * 0.8, w: bh * 1.6, h: bh * 1.6 }, radial(r === mvp ? '#ffd47a' : '#bfe0ff', [[0, 0.7], [0.5, 0.2], [1, 0]]), { z: 5, opacity: 0.8, pulse: [2.6, 0.05] }); new Icon(ui, rr, REF + f, 6, { fit: 'contain' }); new SheenIcon(ui, rr, REF + f, { z: 7, opacity: 0.8 }); }, // polish1：MVP / SVP 金属徽章 = 光晕 + 反光扫过
          () => { P(bx - L(16), y + L(18), L(32), L(16), 0xe0b860, 0x8a6420, 6, { radius: L(3), border: 0xfff0c0, borderW: 1 }); new Label(ui, bx, y + L(19.5), r === mvp ? 'MVP' : 'SVP', { font: FONT_TITLE, size: L(10), color: 0x1a1206, anchorX: 'center', z: 7 }); });
      }
    });
  });
  // polish3：左下两枚视图切换键（参考图：数据总览 / 走势），本作只有总览 → 第一枚选中，第二枚只画外观
  [[108, 'sel'], [155.5, 'ghost']].forEach(([v, kd], j) => { const s = L(31), x = X(v as number) - s / 2, yy = Y(345); hex(ui, { x, y: yy, w: s, h: s }, kd as 'sel' | 'ghost', { z: 9, cut: L(4), glow: j ? 0 : 0.25 }); wfx(ui, { x: x + s * 0.2, y: yy + s * 0.2, w: s * 0.6, h: s * 0.6 }, j ? VIEW_GRAPH : VIEW_BARS, { z: 10, additive: false, opacity: j ? 0.75 : 1 }); });
  // 底栏：一个出口键，放在参考图对应的位置（返回大厅 = 左键金边，再来一局 = 右键青边）；可视 26 高，点击区 44 高
  // pixel_fix_v3 P1-2：底栏照原版两个键 —— 左「返回主页」暗底金细边、右「再来一局」暗青底青细边（x 455.6–614 / 624–764，y 351–376）。
  //   本作同一时间只有一个出口（gameApp 传进来的 o.button），两个键都走它；右上补 举报 / 加好友 / 点赞 三枚图标（只画外观，本作没有社交）
  [[677, IC_WARN], [717, ADD_FRIEND], [756, IC_SMILE]].forEach(([x, u]) => wfx(ui, { x: X(x as number) - L(9), y: Y(25) - L(9), w: L(18), h: L(18) }, u as string, { z: 9, additive: false, opacity: 0.9 }));
  ([[455.6, 158.4, '返回主页', 0xb8964e, 0x14181e, 0x0c0f13, 'gold'], [624, 140, '再来一局', 0x48b4d0, 0x12384a, 0x0a2230, 'platinum']] as const).forEach(([x, w, t, bc, top, bot, pal]) => {
    const bx = X(x), bw = L(w), by = Y(351), bh = L(25.5);
    new Panel(ui, { x: bx, y: by, w: bw, h: bh }, { radius: L(1.5), top, bottom: bot, border: bc, borderW: Math.max(1, 1.2 * k), alpha: 0.95, z: 9 });
    new MetalText(ui, bx + bw / 2, by + bh / 2, t, { size: L(12), pal, anchorX: 'center', z: 10, ls: 0.12 });
    const b = new Button(ui, { x: bx, y: by + bh / 2 - L(22), w: bw, h: L(44) }, '', t === '返回主页' ? (o.button.home ?? o.button.onClick) : o.button.onClick, { z: 12 }); b.panel.mesh.visible = false; (b as any)._name = t;
  });
}
