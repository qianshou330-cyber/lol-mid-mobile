/**
 * T-24 gap/lobby ① 峡谷手机端「大厅主页」（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 原版：国服 7.2 主界面（官方视频开发版录屏，1836×868，见 /workspace/share/aram3d/gaps/lobby_match_ref/REPORT.md §3），**待真机校准**。
 *
 * 坐标：直接用 REPORT §3 的 852×393 屏幕坐标（整块画布，不按安全区缩放），这样 iPhone 16 横屏 852×393 截图能和原版逐像素叠图。
 *   A(sx) = 画布左缘 + sx × 画布宽 / 852，B(sy) = 画布上缘 + sy × 画布高 / 393（其他机型按比例拉伸）。
 *   原版录屏机的左右安全区比 iPhone 16 小（开始键离右边 36），所以左上头像（x 43）、右缘圆键（x 807）落在我们约定的 59 安全区外：
 *   视觉照原版摆，可点区域（≥44）也照原版；布局检查里这几项记「安全区外（按原版）」。
 * 素材：/ref/home/…（tools/lobby/crop_home_assets.py 从原版截图裁，不进 git）；缺图时退回程序画的底板 / 占位，不会白块。
 * 不裁、不画：头像里的角色、「风驰觉醒」英雄头像、「符文大乱斗」卡牌人物、全屏 3D 英雄展示 → 用我们自己的头像 / 模式徽章 / 色场底图，列给美术。
 * 功能：开始 → 选模式；右下入口条 → 切到极地大乱斗；底部 商城 / 藏品 → 原有商城 / 藏品页；其余（邮件 / 活动 / 好友栏 / 宝典 / 大会员 / 招募 / 背包 / 备战 / 传奇图集 / 排行）只有外观，点了没反应。
 */
import { Screen, Panel, Label, Button, Icon, FONT_TITLE } from '../ui/ui';
/** 方正大黑（原版手游中文粗体最接近的本地字体，assets_riot 里本来就有）。不改 ui.ts（改了会让大乱斗局内名字的字形图集顺序变、像素不再 0），在这里直接给 troika 设字体 */
export const FONT_CJK_BOLD = '/riot/fonts/fzdhtk.ttf';
import { FRONT_TEX, RIFT_TEX } from './front';
import { load as loadWallet, ensure } from './wallet';
import { NO_RIFT } from './site';

type F = any;
const REF = '/ref/home/';
const probe = new Map<string, Promise<boolean>>();
function has(url: string) { let p = probe.get(url); if (!p) { p = new Promise<boolean>(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; }); probe.set(url, p); } return p; }
/** 裁图能加载就显示，否则调 fallback（程序占位） */
export function refImg(ui: any, r: any, file: string, z: number, fallback?: () => void, o: any = {}) {
  const ic = new Icon(ui, r, null, z, o); ic.setVisible(false); const url = file.startsWith('/') ? file : REF + file; // 绝对路径（如 /ref/mode/…）原样用
  const sk = !o.gate && !!ui.skelOn?.(); if (sk) ic.skelStart().setVisible(true); // gap/rift_only ②：探测期间先画骨架（弹窗类图不画）
  void has(url).then(ok => { if (ok) { ic.setUrl(url); ic.setVisible(o.gate ? o.gate() : true); } else { if (sk) ic.skelStop().setVisible(false); fallback?.(); } }); // o.gate：弹窗类图（弹窗没打开时加载完也不能冒出来）
  return ic;
}
/** 内联 SVG（data: URL，不请求外网）：头像金属圈 / 卡片细框 */
const svg = (vb: string, body: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="${vb}" preserveAspectRatio="none">${body}</svg>`);
const svgRing = (c: string, c2: string) => svg('0 0 52 52', `<circle cx="26" cy="26" r="24.6" fill="none" stroke="${c2}" stroke-width="2.6"/><circle cx="26" cy="26" r="24.2" fill="none" stroke="${c}" stroke-width="1.6"/>`);
const svgFrame = (c: string) => svg('0 0 136 129', `<rect x="0.5" y="0.5" width="135" height="128" rx="3" fill="none" stroke="${c}" stroke-width="1"/>`);
/** 852×393 屏幕坐标 → 界面坐标 */
export function homeMap(f: F) {
  const fr = f.ui.fullRect(); const kx = fr.w / 852, ky = fr.h / 393;
  const A = (sx: number) => fr.x + sx * kx, B = (sy: number) => fr.y + sy * ky;
  const R = (x0: number, y0: number, x1: number, y1: number) => ({ x: A(x0), y: B(y0), w: (x1 - x0) * kx, h: (y1 - y0) * ky });
  return { fr, A, B, R, kx, ky, k: Math.min(kx, ky) };
}
/** 文字：给「字形竖直中心 sy」和字号，换成 troika 的顶边（行高 1.25：顶边 = 中心 − 0.625 × 字号） */
export function txt(f: F, sx: number, sy: number, s: string, size: number, color: number, o: any = {}) {
  const { A, B, k } = homeMap(f); const fs = size * k;
  const { font, ...oo } = o;
  const l = new Label(f.ui, A(sx), B(sy) - fs * 0.625, s, { size: fs, color, z: 6, ...oo, font: font === FONT_CJK_BOLD ? undefined : font });
  if (font === FONT_CJK_BOLD) { l.font = font; l.text.font = font; f.ui.sync(l.text); } // Label.set 会把非 Noto 的中文换回 Noto，这里绕开（这些字建好后不再 set）
  if (o.ls) l.text.letterSpacing = o.ls;
  return l;
}
/** 透明可点区（命中区 ≥ 44，以 (cx, cy) 为中心） */
export function hit(f: F, cx: number, cy: number, w: number, h: number, fn: () => void, name: string, snd: string | null = 'grid', o: { round?: boolean } = {}) {
  const { A, B, kx, ky, k } = homeMap(f); const W = Math.max(44, w * kx), Hh = Math.max(44, h * ky);
  // 按下态（程序做，12-07 德邦定）：按下时在「声明的可见范围」上压一层半透明黑，140ms 后撤掉；平时 visible=false，不进静态截图
  const pw = w * kx, ph = h * ky, press = new Panel(f.ui, { x: A(cx) - pw / 2, y: B(cy) - ph / 2, w: pw, h: ph }, { radius: o.round ? Math.min(pw, ph) / 2 : 3 * k, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.3, z: 12 });
  press.setVisible(false); let tm: any = 0;
  const flash = () => { press.setVisible(true); clearTimeout(tm); tm = setTimeout(() => press.setVisible(false), 140); };
  const b: any = new Button(f.ui, { x: A(cx) - W / 2, y: B(cy) - Hh / 2, w: W, h: Hh }, '', () => { flash(); fn(); }, { snd, z: 10 }); b.panel.mesh.visible = false; b._name = name; b._press = press; return b;
}

export function mRiftHome(f: F) {
  const ui = f.ui; const { fr, A, B, R, k } = homeMap(f); const H = f.H.home = {} as any; const el: Record<string, any> = H.el = {};
  if (f.playableIds) ensure({ playable: f.playableIds() }); const W = loadWallet(); // 同派对房间：没有钱包先建（新手钱包）
  // 底图：裁图色场（3D 英雄展示大厅未做）；没有裁图用 parties 底图
  el.bg = refImg(ui, fr, 'bg_home.jpg', -10, () => { el.bg.setUrl(RIFT_TEX.lobbyBg); el.bg.setVisible(true); }, { fit: 'cover' });
  // 底部压暗（原版导航栏下方的暗带，取点 y 360–393 ≈ #141416 → 透明）
  new Panel(ui, R(0, 352, 852, 393), { radius: 0, top: 0x0d0d0f, bottom: 0x0d0d0f, border: 0, borderW: 0, alpha: 0.35, z: -6 });

  // ① 左上：头像 + 等级 + 昵称 + 身份图标
  el.avatar = new Icon(ui, R(46, 10, 92, 56), FRONT_TEX.profile, 2, { round: true });
  el.avatarRing = new Icon(ui, R(43, 7, 95, 59), svgRing('#b0915a', '#5e4a2a'), 3); // 金属边框（程序画；原版边框和猫头像一体，不裁）
  el.lvPlate = new Panel(ui, R(58, 53, 80, 63), { radius: 2 * k, top: 0x1a1f26, bottom: 0x1a1f26, border: 0x9d824f, borderW: 1, alpha: 0.95, z: 4 });
  el.lv = txt(f, 68.5, 57.6, String(W?.level ?? 1), 13.5, 0xd4d3c8, { anchorX: 'center', font: FONT_TITLE, z: 7 });
  el.name = txt(f, 106, 24.6, f.name, 13.5, 0xfef9ec, { font: FONT_CJK_BOLD, maxWidth: 200 * k });
  el.idBadge = refImg(ui, R(107, 35, 121, 49), 'id_badge.png', 4);
  H.profile = hit(f, 69, 33, 52, 52, () => {}, '头像', 'grid', { round: true });

  // ② 顶部：邮件条 + 两种货币 + 「+」「菱形」+ 网络 / 电量
  el.mailPill = new Panel(ui, R(451, 5, 557, 25), { radius: 10 * k, top: 0x101317, bottom: 0x101317, border: 0x101317, borderW: 0, alpha: 0.9, z: 2 });
  el.mailIcon = refImg(ui, R(454, 8, 470, 23), 'mail.png', 4);
  el.mailBar = new Panel(ui, R(473, 10, 474.2, 21), { radius: 0, top: 0xcececa, bottom: 0xcececa, border: 0, borderW: 0, alpha: 0.9, z: 4 });
  el.mail = txt(f, 476.5, 14.6, '0条未读消息', 13, 0xcececa);
  H.mail = hit(f, 504, 15, 106, 20, () => {}, '邮件');
  el.cur1Icon = refImg(ui, R(580, 9, 594, 25), 'cur_blue.png', 4);
  el.cur1 = txt(f, 599, 16.4, String(W?.be ?? 0), 13, 0xeae7da, { font: FONT_CJK_BOLD });
  el.cur2Icon = refImg(ui, R(648, 9, 662, 25), 'cur_coin.png', 4);
  el.cur2 = txt(f, 668, 16.4, String(W?.oe ?? 0), 13, 0xeae7da, { font: FONT_CJK_BOLD });
  el.plus = refImg(ui, R(728, 9, 742, 25), 'plus.png', 4);
  el.gem = refImg(ui, R(759, 9, 773, 25), 'gem.png', 4);
  el.sep = new Panel(ui, R(790.5, 6, 791.5, 28), { radius: 0, top: 0x6b6b6b, bottom: 0x6b6b6b, border: 0, borderW: 0, alpha: 0.8, z: 4 });
  el.net = refImg(ui, R(803, 1, 822, 29), 'net.png', 4);

  // ③ 右上活动图标行 + 提示气泡
  const acts: [string, number, string | null, number][] = [['回归签到', 654, 'act_return.png', 10.8], ['风驰觉醒', 708, null, 10.3], ['金辉凯歌', 760, 'act_glory.png', 10.3], ['首充', 810, 'act_first.png', 10.8]]; // 字号按原版字宽逐个对（方正大黑字宽和原版字体不完全一样）
  el.acts = acts.map(([t, cx, file, fs]) => {
    const r = R(cx - 17, 45, cx + 17, 73);
    const ic = file ? refImg(ui, r, file, 4) : new Panel(ui, R(cx - 11, 47, cx + 11, 71), { radius: 3 * k, top: 0x2b3a5c, bottom: 0x141b2e, border: 0xc8aa6e, borderW: 1.2, alpha: 1, z: 4 }); // 风驰觉醒：英雄头像不裁，程序占位（交美术）
    const lb = txt(f, cx, 79.2, t, fs, 0xece6ba, { anchorX: 'center', font: FONT_CJK_BOLD });
    hit(f, cx, 64, 40, 40, () => {}, t);
    return { ic, lb };
  });
  // 「完成首场对局可领取自选皮肤」提示气泡（原 el.tip / el.tipBg）：牵手 12-07 决定去掉

  // ④ 右缘：好友栏折叠态（3 个圆键 + 群组 + ◀ 页签）
  el.side = [121, 153, 182].map((cy, i) => refImg(ui, R(794, cy - 13, 820, cy + 13), `side_${i}.png`, 4, undefined, {}));
  el.sideGroup = refImg(ui, R(793, 204, 821, 232), 'side_group.png', 4);
  el.sideTab = refImg(ui, R(777, 144, 790, 167), 'side_tab.png', 4);
  H.friends = hit(f, 795, 170, 40, 120, () => {}, '好友栏');

  // ⑤ 左侧：大宣传卡（原版打了马赛克，用我们的峡谷底图）+ 宝典 / 大会员 + 活动进行中
  el.promoImg = new Icon(ui, R(43, 79, 179, 208), RIFT_TEX.lobbyBg, 2, { fit: 'cover' });
  el.promoFrame = new Icon(ui, R(43, 79, 179, 208), svgFrame('#8a7550'), 3);
  el.codex = refImg(ui, R(46, 210, 102, 248), 'card_codex.png', 3);
  el.codexT = txt(f, 74, 240, '峡谷宝典', 11, 0xffffff, { anchorX: 'center', font: FONT_CJK_BOLD });
  el.vip = refImg(ui, R(107, 210, 167, 248), 'card_vip.png', 3);
  el.vipT = txt(f, 137, 240, '大会员', 11, 0xffffff, { anchorX: 'center', font: FONT_CJK_BOLD });
  el.event = refImg(ui, R(46, 254, 165, 293), 'card_event.png', 3);
  el.eventT = txt(f, 106, 288, '活动进行中', 11, 0xffffff, { anchorX: 'center', font: FONT_CJK_BOLD });
  hit(f, 74, 229, 56, 44, () => {}, '峡谷宝典'); hit(f, 137, 229, 60, 44, () => {}, '大会员'); hit(f, 105.5, 273.5, 119, 39, () => {}, '活动进行中');

  // ⑥ 左下：招募 + 系统频道聊天条
  el.chatBg = new Panel(ui, R(43, 330, 273, 357), { radius: 0, top: 0x10131c, bottom: 0x10131c, border: 0, borderW: 0, alpha: 0.6, z: 2 });
  el.recruit = refImg(ui, R(50, 329, 67, 350), 'recruit.png', 4);
  el.recruitT = txt(f, 69.7, 347.9, '招募', 11.5, 0xa6a59e);
  el.badge = new Panel(ui, R(91, 329, 107, 340), { radius: 2 * k, top: 0xe3c27a, bottom: 0xb48a43, border: 0x5a4320, borderW: 0.8, alpha: 1, z: 4 });
  el.badgeT = txt(f, 99, 334.5, '10+', 8, 0x3a2a10, { anchorX: 'center', font: FONT_CJK_BOLD, z: 7 });
  el.sys = txt(f, 107.6, 348.2, '系统', 11.5, 0xb58f39);
  el.chatSep = new Panel(ui, R(139, 339, 140, 354), { radius: 0, top: 0x6a6860, bottom: 0x6a6860, border: 0, borderW: 0, alpha: 0.9, z: 4 });
  el.chat = txt(f, 143.8, 347.6, '已加入综合频道', 11.5, 0xb4b3ab);
  H.chat = hit(f, 158, 340, 230, 27, () => {}, '聊天'); // 命中区 318–362，和底部导航（362–406）不重叠

  // ⑦ 底部导航 6 项 + 竖线
  const nav: [string, number, (() => void) | null][] = [['商城', 97, () => f.openStore()], ['藏品', 163.2, () => f.openCollection()], ['背包', 228, null], ['备战', 292.8, null], ['传奇图集', 374, null], ['排行', 453.6, null]];
  el.navSep = [44, 130, 196, 261, 327, 420, 486].map(x => new Panel(ui, R(x - 0.75, 373, x + 0.75, 383), { radius: 0, top: 0xb5b0a3, bottom: 0xb5b0a3, border: 0, borderW: 0, alpha: 0.85, z: 4 }));
  el.nav = nav.map(([t, cx, fn]) => { const l = txt(f, cx, 378, t, 14, 0xf3edd9, { anchorX: 'center', font: FONT_CJK_BOLD }); hit(f, cx, 384, 60, 30, fn ?? (() => {}), t, fn ? 'gold' : 'grid'); return l; });

  // ⑧ 右下：开始键（「首场对局奖励」标签：牵手 12-07 决定去掉）
  el.start = refImg(ui, R(714, 283, 826, 393), 'start.png', 5, () => {
    // 没有裁图：金边 + 蓝色玻璃（#165c7b → #46d4fe，上深下亮）程序画
    new Panel(ui, R(723.5, 293.5, 816.5, 386.5), { radius: 46.5 * k, top: 0x8a6f3c, bottom: 0xd6b56e, border: 0xe9cf8b, borderW: 1.5, alpha: 1, z: 5 });
    new Panel(ui, R(729.5, 299.5, 810.5, 380.5), { radius: 40.5 * k, top: 0x165c7b, bottom: 0x46d4fe, border: 0x9fe6ff, borderW: 1, alpha: 1, z: 6 });
  });
  el.startT = txt(f, 768.8, 346.6, '开始', 17, 0xf7fffe, { anchorX: 'center', font: FONT_CJK_BOLD, z: 8, ls: 0.12 });
  H.start = hit(f, 770, 340, 93, 93, () => { if (f.stage === 'home') f.showMode(); }, '开始', 'find', { round: true });

  // ⑨ 新模式入口条（原版「新符文 / 符文大乱斗」位置）→ 极地大乱斗（切模式重新载入）
  if (!NO_RIFT && f.c.switchMode) { // gap/rift_only ①：峡谷里 switchMode 不再给（大乱斗隐藏），这一条不画
    el.modeBar = refImg(ui, R(586, 357, 666, 388), 'mode_bar.png', 4, () => { new Panel(ui, R(588, 358, 664, 385), { radius: 4 * k, top: 0x8c2b32, bottom: 0x4f1b1e, border: 0xc79a5a, borderW: 1, alpha: 1, z: 4 }); });
    el.modeTag = txt(f, 588, 357.6, '新模式', 9.6, 0xe8a563, { font: FONT_CJK_BOLD });
    el.modeT = txt(f, 626, 372, '极地大乱斗', 12, 0xf8e0d2, { anchorX: 'center', font: FONT_CJK_BOLD });
    el.modeCard = new Panel(ui, R(666, 349, 706, 387), { radius: 3 * k, top: 0xe6b84a, bottom: 0xa8741f, border: 0xf4e2a8, borderW: 1, alpha: 1, z: 4 }); // 卡牌（原版人物脸不画）：金卡 + 我们的大乱斗徽章
    el.modeIcon = new Icon(ui, R(670, 352, 702, 384), FRONT_TEX.modeIcon, 5);
    H.aram = hit(f, 647, 370, 122, 38, () => { if (f.stage === 'home') f.c.switchMode('aram'); }, '极地大乱斗', 'gold');
  }
}

/** 建 / 显示大厅主页（front.ts showHome 调） */
export function buildHome(f: F) { const s: Screen = f.scr.home ?? (f.scr.home = new Screen(f.ui, 'f_home')); s.clear(); s.build(() => mRiftHome(f)); }
