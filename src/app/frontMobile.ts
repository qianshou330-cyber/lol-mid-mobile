/**
 * 手机版 M3：前端各页的「手机横屏铺满」布局（登录/大厅/匹配/确认/选英雄/加载在本文件；商城/藏品在 store.ts / collection.ts 的 mobile 分支。只在触屏、横屏时由 FrontFlow 调；桌面永远走 front.ts 里原来的排版，一行没改）。
 *
 * 界面坐标 = 可见安全区的 CSS 像素（src/ui/touch/frontView.ts 的 prepare / sync 定好视窗，缩放 1:1），w × h 就是这块区域：
 *  iPhone 14 带工具栏 ≈ 750×303、iPhone SE 带工具栏 ≈ 667×309、Pixel 7 ≈ 839×344（扣掉刘海 / Home 条）。
 * 背景用 ui.fullRect() 铺满整块画布（含刘海、Home 条区域）；按钮和文字只排在 (0,0)–(w,h) 里。
 * 规则：正文字号 ≥ 12 CSS px，按钮触控区 ≥ 44×44 CSS px（tools/shots/m3_scan.ts 自动检查）。
 *
 * 每个 build 函数只负责「按当前尺寸把这页画出来」，生成的句柄（H.*）和桌面版同名同结构，
 * 所以 front.ts 里刷新 / 更新逻辑（refreshSelect、updateLobby、updateLoading…）不用改。
 * 尺寸变了（转屏、Safari 工具栏伸缩）由 FrontFlow.relayout → mRelayout 重建当前页，状态（匹配进度、选英雄、加载进度）保留。
 */
import { Panel, Label, Button, Icon, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM, BLUE, RED } from '../ui/ui';
import { ROLE_LABEL } from '../game/roles';
import { FRONT_TEX, RIFT_TEX } from './front';
import { STORE_TEX, lobbyEssenceText } from './store';
import { COL_TEX } from './collection';
import { peek, selectedSkin } from './wallet';
import { champLoadTex, SKIN_RED } from './champLoadTex';
import { SITE, NO_RIFT } from './site';
import { loadChampion } from '../data/ddragon'; // 峡谷手机版 B3：选人页右侧技能图标

/** FrontFlow 实例（私有成员按名字访问：这些函数是 FrontFlow 排版的一部分，拆出来只是为了不把 front.ts 撑得更大） */
type F = any;
const POS_ALL = ['top', 'jungle', 'mid', 'bot', 'support', 'fill'] as const;
const CROP: [number, number, number, number] = [0, 0.09, 0.66, 1]; // = FrontFlow.GAMEFLOW_CROP
/** 估算一行字的宽度（CJK 按 1 个字号，拉丁 / 数字按 0.6） */
export function textW(s: string, size: number) { let n = 0; for (const ch of s) n += /[\u0000-\u024f]/.test(ch) ? 0.6 : 1; return n * size; }
/** Data Dragon 技能说明里的 HTML（<br> / <font> 等）收成纯文本，给峡谷选人页浮层用 */
export function plainText(s: string) { return String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim(); }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ================= 登录 =================
export function mLogin(f: F) {
  const ui = f.ui; const { w, h } = f;
  f.bg(FRONT_TEX.loginBg, 1, -10, CROP);
  new Panel(ui, ui.fullRect(), { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.25, z: -9 });
  let y = h * 0.2;
  if (!SITE) { const lh = Math.min(120, h * 0.26), lw = lh * 420 / 158; new Icon(ui, { x: w / 2 - lw / 2, y: h * 0.07, w: lw, h: lh }, FRONT_TEX.logo, 2); y = h * 0.07 + lh + 6; }
  new Label(ui, w / 2, y, f.classic ? "SUMMONER'S RIFT · 召唤师峡谷" : 'HOWLING ABYSS · 极地大乱斗', { font: FONT_TITLE, size: 22, color: GOLD, anchorX: 'center' });
  new Label(ui, w / 2, y + 32, '本地单机演示 · 5v5 电脑对局', { size: 15, color: TEXT, anchorX: 'center' });
  const bw = 240, bh = 56; const foot = SITE ? 0 : 20; const by = clamp(h * 0.56, y + 62, h - bh - 34 - foot);
  new Button(ui, { x: w / 2 - bw / 2, y: by, w: bw, h: bh }, '游客', () => f.guest(), { snd: 'gold', size: 24, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver }, z: 10 });
  new Label(ui, w / 2, by + bh + 10, '以游客身份进入：名字在本机随机生成，不需要也不收集任何账号信息', { size: 13, color: TEXT_DIM, anchorX: 'center' });
  if (!SITE) new Label(ui, w / 2, h - 16, '仅在本机运行，不联网', { size: 12, color: TEXT_DIM, anchorX: 'center' });
}

// ================= 大厅 / 匹配 / 确认 =================
export function mLobby(f: F, tip: string) {
  const ui = f.ui; const { w, h } = f; const H = f.H.lobby; const classic = f.classic; const fr = ui.fullRect();
  f.bg(classic ? RIFT_TEX.lobbyBg : FRONT_TEX.lobbyBg); f.bg(FRONT_TEX.vignette, 1, -9);
  // 顶栏（底色横向铺满整块画布，内容在安全区里）
  const T = 52;
  new Panel(ui, { x: fr.x, y: fr.y, w: fr.w, h: T - fr.y }, { radius: 0, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 0, alpha: 0.9, z: 0 });
  new Panel(ui, { x: fr.x, y: T - 1, w: fr.w, h: 1 }, { radius: 0, top: GOLD_DIM, bottom: GOLD_DIM, border: GOLD_DIM, borderW: 0, alpha: 0.8, z: 1 });
  let x = 2; // 手机版顶栏不放 LoL 字标（dev 才有，生产版本来就不显示），位置留给模式切换
  H.play = new Icon(ui, { x, y: 8, w: 92, h: 36 }, FRONT_TEX.playHover, 2);
  new Label(ui, x + 46, 15, '大厅', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 3 }); x += 100;
  const modeTxt = classic ? '召唤师峡谷 · 匹配模式' : '极地大乱斗';
  new Label(ui, x, 17, modeTxt, { size: 14, color: GOLD, z: 3 }); x += textW(modeTxt, 14) + 12;
  // dev：模式切换（生产版只有大乱斗，不显示）：顶栏里两个文字按钮
  H.modes = NO_RIFT || !f.c.switchMode ? [] : ([['aram', '大乱斗'], ['classic', '峡谷']] as const).map(([m, nm]) => {
    const cur = (m === 'classic') === classic; const bw = 58;
    const b = new Button(ui, { x, y: 4, w: bw, h: 44 }, nm, () => { if (!cur && f.stage === 'lobby') f.c.switchMode?.(m); }, { snd: cur ? null : 'gold', size: 13, color: cur ? GOLD : undefined, z: 10 }); x += bw + 4;
    return b;
  });
  // 右侧（从右往左）：名字 / 头像 / 藏品 / 商城 / 余额
  let rx = w - 2; const nameW = Math.max(textW(f.name, 13), textW('游客 · 本地', 12)); rx -= nameW;
  new Label(ui, rx, 8, f.name, { size: 13, color: TEXT, z: 3 }); new Label(ui, rx, 28, '游客 · 本地', { size: 12, color: TEXT_DIM, z: 3 }); rx -= 6;
  new Icon(ui, { x: rx - 40, y: 6, w: 40, h: 40 }, FRONT_TEX.profile, 3, { round: true }); new Icon(ui, { x: rx - 45, y: 1, w: 50, h: 50 }, FRONT_TEX.iconRing, 4); rx -= 52;
  rx -= 60; new Button(ui, { x: rx, y: 4, w: 60, h: 44 }, '藏品', () => f.openCollection(), { snd: 'grid', size: 14, z: 10 }); rx -= 6;
  rx -= 60; new Button(ui, { x: rx, y: 4, w: 60, h: 44 }, '商城', () => f.openStore(), { snd: 'gold', size: 14, z: 10 }); rx -= 10;
  const beTxt = lobbyEssenceText();
  if (beTxt) {
    const oe = (peek()?.oe ?? 0).toLocaleString('zh-CN');
    if (rx - textW(beTxt, 15) - 34 < x) rx = x + textW(beTxt, 15) + 34; // 窄屏：余额贴着左边内容（不会盖住按钮）
    rx -= textW(beTxt, 15); H.be = new Label(ui, rx, 16, beTxt, { font: FONT_TITLE, size: 15, color: GOLD, z: 3 }); new Icon(ui, { x: rx - 30, y: 12, w: 28, h: 28 }, STORE_TEX.be, 3); rx -= 38;
    if (rx - textW(oe, 15) - 30 > x) { rx -= textW(oe, 15); H.oe = new Label(ui, rx, 16, oe, { font: FONT_TITLE, size: 15, color: GOLD, z: 3 }); new Icon(ui, { x: rx - 28, y: 13, w: 26, h: 26 }, COL_TEX.oe, 3); }
  }
  // 左栏：模式卡片 + 规则
  const LC = clamp(w * 0.22, 146, 196);
  const pw = LC - 8, ph = Math.min(pw * 202 / 222, 150);
  new Icon(ui, { x: 6, y: T + 8, w: pw, h: ph }, FRONT_TEX.modePanel, 1);
  const ic = Math.min(64, ph - 52); new Icon(ui, { x: 6 + pw / 2 - ic / 2, y: T + 14, w: ic, h: ic }, classic ? RIFT_TEX.modeIconHover : FRONT_TEX.modeIconHover, 2);
  new Label(ui, 6 + pw / 2, T + 18 + ic, classic ? '召唤师峡谷' : '极地大乱斗', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 3 });
  new Label(ui, 6 + pw / 2, T + 40 + ic, classic ? '匹配 · 5v5 · 电脑对手' : '嚎哭深渊 · 5v5 · 电脑', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
  const rules = classic ? '三条兵线 · 先选分路再自选英雄\n匹配到 9 名电脑玩家（电脑补位）\n玩家按 B 回城 · 电脑会在安全时回城买装备' : '单一路线 · 随机分到 9 名电脑玩家\n不能回城 · 泉水外不能购买\n不提供排位模式';
  const ry = T + 14 + ph; new Label(ui, 8, ry, rules, { size: 12, color: TEXT_DIM, lineHeight: 1.45, maxWidth: LC - 12, z: 3 });
  // 中间：5 个队伍横幅；下：寻找对局
  const rx0 = LC + 10, rx1 = w - 6, RW = rx1 - rx0, rcx = (rx0 + rx1) / 2;
  const fbw = 200, fbh = 52, fby = h - fbh - 2;
  const hintY = fby - 18 - (classic ? 4 : 0);
  let gap = 12; let bh = Math.min(217, hintY - 4 - (T + 10) - (classic ? 22 : 0)); let bw = bh * 150 / 217;
  if (5 * bw + 4 * gap > RW) { bw = (RW - 4 * gap) / 5; bh = bw * 217 / 150; }
  const x0 = rcx - (5 * bw + 4 * gap) / 2, y0 = T + 10;
  H.banners = [] as any[];
  for (let i = 0; i < 5; i++) {
    const bx = x0 + i * (bw + gap), filled = i === 0;
    const ban = new Icon(ui, { x: bx, y: y0, w: bw, h: bh }, filled ? FRONT_TEX.bannerFilled : FRONT_TEX.bannerEmpty, 1);
    const isz = bh * 0.35; const ic2 = new Icon(ui, { x: bx + bw / 2 - isz / 2, y: y0 + bh * 0.21, w: isz, h: isz }, filled ? FRONT_TEX.profile : null, 2, { round: true }); ic2.setVisible(filled);
    const fsz = isz * 88 / 76; const frm = new Icon(ui, { x: bx + bw / 2 - fsz / 2, y: y0 + bh * 0.21 - (fsz - isz) / 2, w: fsz, h: fsz }, FRONT_TEX.iconFrame, 3); frm.setVisible(filled);
    const nm = new Label(ui, bx + bw / 2, y0 + bh * 0.63, filled ? f.name : '', { size: 12, color: TEXT, anchorX: 'center', z: 4 });
    const sub = new Label(ui, bx + bw / 2, y0 + bh * 0.63 + 17, filled ? '你 · 队长' : '空位', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 4 });
    const py = y0 + bh - 24;
    const p1 = classic ? new Button(ui, { x: bx + bw / 2 - 46, y: py, w: 44, h: 44 }, '', () => { if (i === 0) f.openTray(0); }, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('primary', i === 0 ? f.pos[0] : null) } }) : null;
    const p2 = classic ? new Button(ui, { x: bx + bw / 2 + 2, y: py, w: 44, h: 44 }, '', () => { if (i === 0) f.openTray(1); }, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('secondary', i === 0 ? f.pos[1] : null) } }) : null;
    [p1, p2].forEach(b => { if (b) { b.panel.mesh.visible = false; b.setVisible(i === 0); } });
    H.banners.push({ ban, ic: ic2, fr: frm, nm, sub, p1, p2 });
  }
  if (classic) {
    const tw = 6 * 50 + 20, tx = clamp(x0, rx0, rx1 - tw), ty = T + 8; H.tray = {} as any;
    H.tray.bg = new Panel(ui, { x: tx, y: ty, w: tw, h: 92 }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD_DIM, borderW: 1.5, alpha: 0.96, z: 30 });
    H.tray.title = new Label(ui, tx + 10, ty + 6, '', { size: 13, color: GOLD, z: 32 });
    H.tray.btns = POS_ALL.map((p, k) => { const b = new Button(ui, { x: tx + 10 + k * 50, y: ty + 26, w: 44, h: 44 }, '', () => f.pickPos(p), { snd: 'grid', z: 33, skin: { normal: RIFT_TEX.pos(p), hover: RIFT_TEX.pos(p, '-hover') } }); b.panel.mesh.visible = false; return b; });
    H.tray.names = POS_ALL.map((p, k) => new Label(ui, tx + 32 + k * 50, ty + 72, ROLE_LABEL[p as keyof typeof ROLE_LABEL] ?? '补位', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 32 }));
    H.trayAll = [H.tray.bg, H.tray.title, ...H.tray.btns, ...H.tray.names];
    H.posTip = new Label(ui, x0 + bw / 2, y0 + bh + 22, '', { size: 12, color: 0xffd36b, anchorX: 'center', z: 3 });
  }
  new Label(ui, classic ? rcx + bw : rcx, hintY, '空位会在匹配时由电脑玩家补齐', { size: 12, color: TEXT_DIM, anchorX: 'center' });
  const fbx = rcx - fbw / 2;
  H.find = new Button(ui, { x: fbx, y: fby, w: fbw, h: fbh }, '寻找对局', () => f.findMatch(), { snd: 'find', size: 19, skin: { normal: FRONT_TEX.find, hover: FRONT_TEX.findOver, disabled: FRONT_TEX.findOff }, z: 10 });
  if (f.c.openNet && !classic) H.net = new Button(ui, { x: fbx + fbw + 12, y: fby + 4, w: Math.min(128, rx1 - fbx - fbw - 12), h: 44 }, '联机房间', () => { if (f.stage === 'lobby') f.c.openNet(); }, { snd: 'gold', size: 15, z: 10 });
  H.tip = new Label(ui, fbx - 10, fby + 18, tip, { size: 13, color: 0xffd36b, anchorX: 'right' });
  // 匹配面板（横幅上方居中，排队循环视频做底）
  H.q = {} as any; const qw = Math.min(380, RW), qh = 84, qx = rcx - qw / 2, qy = T + 6;
  H.q.bg = new Icon(ui, { x: qx, y: qy, w: qw, h: qh }, FRONT_TEX.queueStatic, 5, { fit: 'cover' });
  H.q.vid = new Icon(ui, { x: qx, y: qy, w: qw, h: qh }, null, 5.5, { fit: 'cover' }); H.q.vid.mat.visible = false;
  H.q.frame = new Panel(ui, { x: qx, y: qy, w: qw, h: qh }, { radius: 2, top: 0x000000, bottom: 0x000000, border: GOLD, borderW: 1.5, alpha: 0.5, z: 6 });
  H.q.title = new Label(ui, qx + 12, qy + 8, '正在寻找对局', { font: FONT_TITLE, size: 16, color: TEXT, z: 8 });
  H.q.time = new Label(ui, qx + qw - 12, qy + 8, '00:00', { font: FONT_TITLE, size: 16, color: GOLD, anchorX: 'right', z: 8 });
  H.q.found = new Label(ui, qx + 12, qy + 34, '', { size: 12, color: TEXT, maxWidth: qw - 104, z: 8 });
  H.q.spin = new Icon(ui, { x: qx + 12 + textW('正在寻找对局', 16) + 8, y: qy + 8, w: 20, h: 20 }, FRONT_TEX.spinner, 8);
  H.q.cancel = new Button(ui, { x: qx + qw - 84, y: qy + 34, w: 72, h: 44 }, '取消', () => f.cancelQueue(), { snd: 'quit', size: 14, z: 9 });
  H.qAll = [H.q.vid, H.q.bg, H.q.frame, H.q.title, H.q.time, H.q.found, H.q.cancel, H.q.spin];
  // 对局确认（Ready Check）：原版圆框按高度缩放，文字 / 按钮按手机最小尺寸
  H.rc = {} as any; const S = Math.min(h - 6, 340), cx = w / 2, cy = h / 2; const k = S / 414;
  H.rc.dim = new Panel(ui, fr, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.6, z: 20 });
  H.rc.bg = new Icon(ui, { x: cx - 160 * k, y: cy - 160 * k, w: 320 * k, h: 320 * k }, classic ? RIFT_TEX.rcBg : FRONT_TEX.rcBg, 21, { round: true });
  H.rc.frame = new Icon(ui, { x: cx - S / 2, y: cy - S / 2, w: S, h: S }, FRONT_TEX.rcFrame, 23);
  H.rc.title = new Label(ui, cx, cy - S * 0.27, '已找到对局！', { font: FONT_TITLE, size: 20, color: TEXT, anchorX: 'center', z: 24 });
  H.rc.sub = new Label(ui, cx, cy - S * 0.27 + 28, classic ? '召唤师峡谷 · 匹配模式' : '极地大乱斗 · 嚎哭深渊', { size: 13, color: GOLD, anchorX: 'center', z: 24 });
  H.rc.count = new Label(ui, cx, cy - S * 0.27 + 50, '', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 24 });
  const aw = 170, ah = 50, ay = cy + S * 0.04;
  H.rc.accept = new Button(ui, { x: cx - aw / 2, y: ay, w: aw, h: ah }, '接受！', () => f.accept(), { snd: 'gold', size: 20, skin: { normal: FRONT_TEX.accept, hover: FRONT_TEX.acceptHover }, z: 25 });
  const dx = cx + S / 2 + 8 + 88 <= w ? cx + S / 2 + 8 : cx + aw / 2 + 10;
  H.rc.decline = new Button(ui, { x: dx, y: ay + 3, w: 88, h: 44 }, '拒绝', () => f.decline(), { snd: 'quit', size: 14, z: 25 });
  H.rcAll = Object.values(H.rc);
}

// ================= 大乱斗选英雄 =================
export function mSelect(f: F) {
  const ui = f.ui; const { w, h } = f; const H = f.H.sel = {} as any; const fr = ui.fullRect(); const meI = f.meI;
  f.bg(FRONT_TEX.darkBg, 1, -10, CROP);
  H.splash = new Icon(ui, fr, null, -9, { fit: 'cover', opacity: 0.6 });
  const gw = 350 * fr.h / 720;
  new Icon(ui, { x: fr.x, y: fr.y, w: gw, h: fr.h }, FRONT_TEX.backBlue, -8, { opacity: 0.9 });
  const rb = new Icon(ui, { x: fr.x + fr.w - gw, y: fr.y, w: gw, h: fr.h }, FRONT_TEX.backRed, -8, { opacity: 0.9 }); rb.mesh.scale.x *= -1;
  new Icon(ui, { x: fr.x, y: fr.y, w: fr.w, h: 70 - fr.y }, FRONT_TEX.topDark, -7);
  // 两侧座位：每人一行，行高 = h / 5
  const RH = h / 5; const AW = clamp(w * 0.31, 220, 262), EW = clamp(w * 0.17, 114, 160);
  const R = Math.min(56, RH - 4), R2 = Math.min(46, RH - 10);
  H.ally = f.blue.map((st: any, i: number) => {
    const y = i * RH, me = i === meI;
    const ring = new Icon(ui, { x: 0, y: y + (RH - R) / 2, w: R, h: R }, FRONT_TEX.objBlue, 2);
    const ic = new Icon(ui, { x: R * 0.143, y: y + (RH - R) / 2 + R * 0.143, w: R * 0.714, h: R * 0.714 }, null, 1, { round: true }); ic.setVisible(false);
    const nm = new Label(ui, R + 6, y + RH / 2 - 16, st.name + (me ? '（你）' : st.bot ? '（电脑）' : ''), { size: 12, color: me ? GOLD : TEXT, z: 3 });
    const sub = new Label(ui, R + 6, y + RH / 2 + 2, '', { size: 12, color: TEXT_DIM, z: 3 });
    return { ring, ic, nm, sub, champ: '' };
  });
  H.trade = f.blue.map((_st: any, i: number) => i === meI ? null : new Button(ui, { x: AW - 44, y: i * RH + (RH - 44) / 2, w: 44, h: 44 }, '', () => f.askTrade(i), { snd: 'trade', z: 10, skin: { normal: FRONT_TEX.trade, hover: FRONT_TEX.tradeHover, pressed: FRONT_TEX.tradeClick, disabled: FRONT_TEX.tradeOff } }));
  H.enemy = f.red.map((st: any, i: number) => {
    const y = i * RH;
    const ring = new Icon(ui, { x: w - R2, y: y + (RH - R2) / 2, w: R2, h: R2 }, FRONT_TEX.objRed, 2);
    const ic = new Icon(ui, { x: w - R2 + R2 * 0.143, y: y + (RH - R2) / 2 + R2 * 0.143, w: R2 * 0.714, h: R2 * 0.714 }, null, 1, { round: true }); ic.setVisible(false);
    const nm = new Label(ui, w - R2 - 6, y + RH / 2 - 16, st.name, { size: 12, color: TEXT_DIM, anchorX: 'right', z: 3 });
    const sub = new Label(ui, w - R2 - 6, y + RH / 2 + 2, '对方玩家', { size: 12, color: TEXT_DIM, anchorX: 'right', z: 3 });
    return { ring, ic, nm, sub, champ: '' };
  });
  // 中间一栏
  const c0 = AW + 8, c1 = w - EW - 8, CW = c1 - c0, cx = (c0 + c1) / 2;
  const tpw = Math.min(CW, 330);
  new Panel(ui, { x: cx - tpw / 2, y: 0, w: tpw, h: 48 }, { radius: 6, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.5, z: -6 });
  H.title = new Label(ui, cx - 6, 5, '极地大乱斗 · 随机英雄', { font: FONT_TITLE, size: 15, color: TEXT, anchorX: 'right', z: 3 });
  H.timer = new Label(ui, cx + 6, 0, '30', { font: FONT_TITLE, size: 26, color: GOLD, z: 3 });
  H.phase = new Label(ui, cx, 31, '可以重随、从「可用」里换英雄，或和队友交换', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
  // 替补席（可用）：2 行 × 5 格，每格 44
  const BS = 44, BG = 4, LBW = 34; const bx = cx - (5 * (BS + BG) - BG + LBW) / 2 + LBW, by = 52;
  new Panel(ui, { x: bx - LBW - 4, y: by - 4, w: 5 * (BS + BG) - BG + LBW + 8, h: 2 * (BS + BG) - BG + 8 }, { radius: 4, top: 0x010a13, bottom: 0x010a13, border: GOLD_DIM, borderW: 1, alpha: 0.75, z: -5 });
  new Label(ui, bx - LBW / 2 - 2, by + BS - 10, '可用', { font: FONT_TITLE, size: 14, color: GOLD, anchorX: 'center', z: 3 });
  H.bench = Array.from({ length: 10 }, (_v, k) => {
    const x = bx + (k % 5) * (BS + BG), y = by + Math.floor(k / 5) * (BS + BG);
    new Panel(ui, { x, y, w: BS, h: BS }, { radius: 2, top: 0x0a1428, bottom: 0x0a1428, border: 0x3c3c41, borderW: 1, alpha: 0.9, z: 0 });
    const btn = new Button(ui, { x, y, w: BS, h: BS }, '', () => f.takeBench(k), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false;
    const ic = new Icon(ui, { x: x + 2, y: y + 2, w: BS - 4, h: BS - 4 }, null, 12); ic.setVisible(false);
    return { btn, ic, id: '' };
  });
  new Panel(ui, { x: c0, y: by + 2 * (BS + BG), w: CW, h: h - by - 2 * (BS + BG) }, { radius: 8, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.5, z: -5 }); // 压暗：文字在原画上可读
  const tipTxt = '重新随机的英雄会在这里显示。点击其中一个来替换你的选择。'; const tipLines = Math.ceil(textW(tipTxt, 12) / CW);
  let y = by + 2 * (BS + BG) + 2; const bottom = h - 64;
  const showTip = bottom - (y + tipLines * 15) >= 44 + 15;
  H.benchTip = new Label(ui, cx, y, tipTxt, { size: 12, color: TEXT_DIM, anchorX: 'center', maxWidth: CW, z: 3 }); H.benchTip.text.textAlign = 'center';
  if (showTip) y += tipLines * 15 + 4; else H.benchTip.setVisible(false);
  // 自己的英雄名 + 事件记录（行数按剩余高度）
  H.pickName = new Label(ui, cx, y, '', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 3 });
  H.pickSub = new Label(ui, cx, y + 28, '', { size: 13, color: GOLD, anchorX: 'center', z: 3 });
  y += 46; const nLog = clamp(Math.floor((bottom - y) / 15), 1, 4);
  H.log = Array.from({ length: nLog }, (_v, k) => new Label(ui, cx, y + k * 15, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 }));
  // 下：骰子（重随）+ 锁定
  const SS = 44, sw = 2 * SS + 4 + 8; // gap B7：锁定右边的召唤师技能两格（触控区 ≥ 44）
  const dw = 60, lw = Math.max(110, Math.min(150, CW - dw - 8 - sw)), gx = cx - (dw + 8 + lw + sw) / 2, gy = h - 48;
  H.dice = new Button(ui, { x: gx, y: gy, w: dw, h: 48 }, '', () => f.rerollMe(), { snd: 'reroll', z: 10, skin: { normal: FRONT_TEX.dice, hover: FRONT_TEX.diceHover, pressed: FRONT_TEX.diceClick, disabled: FRONT_TEX.diceOff } });
  H.diceN = new Label(ui, gx + dw / 2, gy - 15, '', { font: FONT_TITLE, size: 12, color: GOLD, anchorX: 'center', z: 3 });
  H.lock = new Button(ui, { x: gx + dw + 8, y: gy, w: lw, h: 48 }, '锁定', () => f.lockIn(), { snd: 'lock', size: 20, font: FONT_TITLE, skin: { normal: FRONT_TEX.lock, hover: FRONT_TEX.lockHover, pressed: FRONT_TEX.lockClick, disabled: FRONT_TEX.lockOff }, z: 10 });
  H.ptsTip = new Label(ui, gx + dw + 8 + lw / 2, gy - 15, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
  { const x = gx + dw + 8 + lw + 8, pw = 5 * (SS + 6) + 10; f.mkSumPicker(x, gy + 4, SS, 4, { x: clamp(x + sw / 2 - pw / 2, c0, c1 - pw), y: gy - 8 - (2 * (SS + 6) + 34), s: SS, cols: 5 }, false); } // gap B7
  // 交换请求弹窗（电脑向你发起）
  const aw = Math.min(420, w - 16), ah = 172, px = w / 2 - aw / 2, py = h / 2 - ah / 2; H.ask = {} as any;
  H.ask.bg = new Panel(ui, { x: px, y: py, w: aw, h: ah }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.96, z: 30 });
  H.ask.title = new Label(ui, w / 2, py + 10, '', { size: 14, color: TEXT, anchorX: 'center', maxWidth: aw - 70, z: 32 });
  H.ask.a = new Icon(ui, { x: w / 2 - 110, y: py + 44, w: 56, h: 56 }, null, 32);
  H.ask.b = new Icon(ui, { x: w / 2 + 54, y: py + 44, w: 56, h: 56 }, null, 32);
  H.ask.arrow = new Icon(ui, { x: w / 2 - 20, y: py + 52, w: 40, h: 40 }, FRONT_TEX.trade, 32);
  H.ask.ok = new Button(ui, { x: w / 2 - 136, y: py + 116, w: 124, h: 44 }, '接受', () => f.answer(true), { snd: 'gold', size: 15, z: 33 });
  H.ask.no = new Button(ui, { x: w / 2 + 12, y: py + 116, w: 124, h: 44 }, '拒绝', () => f.answer(false), { snd: 'quit', size: 15, z: 33 });
  H.ask.time = new Label(ui, px + aw - 10, py + 8, '', { font: FONT_TITLE, size: 14, color: GOLD, anchorX: 'right', z: 32 });
  H.askAll = Object.values(H.ask);
}

// ================= 峡谷自选英雄（峡谷手机版 B3） =================
/**
 * 手机横屏版峡谷选人。布局照牵手发来的手游端选人截图（B3/ref_mobile，只放本地）：
 *   左：我方 5 行（头像圆框 + 分路角标、分路名 + 玩家名，自己那行金色高亮）；
 *   中上：「选择你的英雄！」+ 倒计时；下面一行筛选（全部 + 5 个分路图标）；再下英雄网格（头像 + 名字，放不下分页 ▲▼）；
 *   右：悬停英雄的名字 / 称号 / 常用位置 + 被动和 4 个技能图标（Data Dragon 已有图）；
 *   底中：锁定（原版 lock 按钮皮肤）；右下：召唤师技能两格（gap B7 SumPicker）。
 * 手游端没有对方列；这里对方 5 人只保留句柄（refreshRift 会写状态字），不画，见 README 缺口。
 * 句柄与桌面 showRiftSelect 同名同结构（再加 H.onPick / H.pageUp / H.pageDn），refreshRift / riftFilter / updateRiftSelect 共用。
 * 所有图标 / 皮肤都来自已有素材（FRONT_TEX / RIFT_TEX / Data Dragon）；尺寸非 wad 读数（触控区 ≥ 44、字号 ≥ 12）。
 */
export function mRiftSelect(f: F) {
  const ui = f.ui; const { w, h } = f; const H = f.H.sel; const fr = ui.fullRect();
  f.bg(FRONT_TEX.darkBg, 1, -10, CROP);
  H.splash = new Icon(ui, fr, null, -9, { fit: 'cover', opacity: 0.22 });
  // 左：我方
  const AW = clamp(w * 0.29, 200, 250), RH = h / 5 - 2, R = Math.min(48, RH - 10), PB = 20;
  new Panel(ui, { x: 0, y: 0, w: AW, h: 5 * (RH + 2) - 2 }, { radius: 2, top: 0x0a1428, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.55, z: -6 });
  H.ally = f.blue.map((st: any, i: number) => {
    const y = i * (RH + 2), me = !st.bot;
    if (me) new Panel(ui, { x: 0, y, w: AW, h: RH }, { radius: 2, top: 0x5a4618, bottom: 0x1e1608, border: GOLD, borderW: 1, alpha: 0.75, z: -5 });
    new Panel(ui, { x: 0, y, w: 3, h: RH }, { radius: 0, top: me ? GOLD : BLUE, bottom: me ? GOLD : BLUE, border: 0, borderW: 0, alpha: 1, z: -4 });
    const rx = 10, ry = y + (RH - R) / 2;
    const ring = new Icon(ui, { x: rx, y: ry, w: R, h: R }, FRONT_TEX.objBlue, 2);
    const ic = new Icon(ui, { x: rx + R * 0.143, y: ry + R * 0.143, w: R * 0.714, h: R * 0.714 }, null, 1, { round: true }); ic.setVisible(false);
    const pos = new Icon(ui, { x: rx + R - PB * 0.75, y: ry + R - PB * 0.75, w: PB, h: PB }, RIFT_TEX.pos(st.role, '-blue'), 3);
    const tx = rx + R + 10, tw = AW - tx - 6;
    const nm = new Label(ui, tx, y + RH / 2 - 17, ROLE_LABEL[st.role as keyof typeof ROLE_LABEL] ?? '', { size: 13, color: me ? GOLD : TEXT, z: 3, maxWidth: tw });
    const sub = new Label(ui, tx, y + RH / 2 + 2, '', { size: 12, color: TEXT_DIM, z: 3, maxWidth: tw });
    new Label(ui, AW - 6, y + RH / 2 - 17, st.name + (me ? '（你）' : st.bot ? '（电脑）' : ''), { size: 12, color: me ? GOLD : TEXT_DIM, anchorX: 'right', z: 3 });
    return { ring, ic, pos, nm: null, sub, ptr: null, champ: '', role: nm };
  });
  H.enemy = f.red.map(() => { const sub = new Label(ui, 0, 0, '', { size: 12, color: TEXT_DIM, z: 3 }); sub.setVisible(false); return { sub }; });
  // 右：悬停英雄 + 技能图标
  const RW = clamp(w * 0.2, 140, 170), r0 = w - RW;
  H.pickName = new Label(ui, r0, 8, '', { font: FONT_TITLE, size: 17, color: TEXT, z: 3, maxWidth: RW });
  H.pickSub = new Label(ui, r0, 32, '', { size: 12, color: GOLD, z: 3, maxWidth: RW });
  H.pickPos = new Label(ui, r0, 50, '', { size: 12, color: TEXT_DIM, z: 3, maxWidth: RW });
  const SI = 44, SG = 6; H.spells = Array.from({ length: 5 }, (_v, k) => {
    const x = r0 + (k % 3) * (SI + SG), y = 74 + Math.floor(k / 3) * (SI + SG);
    const ic = new Icon(ui, { x, y, w: SI, h: SI }, null, 2, { round: true }); ic.setVisible(false);
    const btn = new Button(ui, { x, y, w: SI, h: SI }, '', () => H.showSpell(k), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false; btn.setVisible(false);
    return { ic, btn };
  });
  // 纯文字技能说明（数据 = Data Dragon zh_CN：loadChampion → /riot/ddragon/.../champion/<id>.json 的 passive / spells 的 name + description；去 HTML 标签。没有单独的美术浮层。）
  const tipW = Math.min(300, w - 16), tipH = 150, tipX = clamp(r0 + RW - tipW, 8, w - tipW - 8), tipY = 74 + 2 * (SI + SG) + 6;
  H.spellTipBg = new Panel(ui, { x: tipX, y: tipY, w: tipW, h: tipH }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1, alpha: 0.96, z: 30 });
  H.spellTipTitle = new Label(ui, tipX + 8, tipY + 6, '', { font: FONT_TITLE, size: 14, color: GOLD, z: 32, maxWidth: tipW - 16 });
  H.spellTipBody = new Label(ui, tipX + 8, tipY + 26, '', { size: 12, color: TEXT, z: 32, maxWidth: tipW - 16, lineHeight: 1.35 });
  H.spellTipClose = new Button(ui, { x: tipX + tipW - 48, y: tipY + tipH - 48, w: 44, h: 44 }, '关闭', () => H.showSpell(-1), { snd: 'quit', size: 12, z: 33 });
  const hideTip = () => { [H.spellTipBg, H.spellTipTitle, H.spellTipBody, H.spellTipClose].forEach((n: any) => n.setVisible(false)); };
  hideTip();
  H.showSpell = (k: number) => {
    const info = H.spellInfo?.[k]; if (k < 0 || !info) { hideTip(); return; }
    H.spellTipTitle.set(info.name); H.spellTipBody.set(info.body);
    [H.spellTipBg, H.spellTipTitle, H.spellTipBody, H.spellTipClose].forEach((n: any) => n.setVisible(true));
  };
  H.onPick = (id: string) => {
    H.spells.forEach((s: any) => { s.ic.setVisible(false); s.btn.setVisible(false); }); hideTip(); H.spellInfo = []; if (!id) return;
    void loadChampion(id).then(d => {
      if (H !== f.H.sel || f.rs?.shown !== id) return;
      const list = [{ name: `被动 · ${d.passive.name}`, image: d.passive.image, body: plainText(d.passive.description) }, ...d.spells.map(sp => ({ name: sp.name, image: sp.image, body: plainText(sp.description) }))].slice(0, 5);
      H.spellInfo = list;
      list.forEach((sp, k) => { H.spells[k].ic.setUrl(sp.image); H.spells[k].ic.setVisible(true); H.spells[k].btn.setVisible(true); });
    }).catch(() => {});
  };
  // 中：标题 / 倒计时 / 筛选 / 网格
  const c0 = AW + 10, c1 = r0 - 10, CW = c1 - c0, cx = (c0 + c1) / 2;
  H.title = new Label(ui, cx, 2, '选择你的英雄！', { size: 13, color: TEXT, anchorX: 'center', z: 3 });
  H.timer = new Label(ui, cx, 18, '30', { font: FONT_TITLE, size: 22, color: TEXT, anchorX: 'center', z: 3 });
  H.phase = new Label(ui, 0, 0, '', { size: 12, color: TEXT_DIM, z: 3 }); H.phase.setVisible(false); // 手游端没有这行；句柄保留（最终阶段文字写到 title）
  const FB = 44, fy = 46, roles = ['all', 'top', 'jungle', 'mid', 'bot', 'support'] as const;
  const fstep = Math.min(FB + 6, CW / roles.length), fx0 = cx - (roles.length * fstep) / 2 + (fstep - FB) / 2;
  H.filters = roles.map((r, k) => {
    const x = fx0 + k * fstep;
    const b = new Button(ui, { x, y: fy, w: FB, h: FB }, r === 'all' ? '全部' : '', () => f.riftFilter(r), r === 'all' ? { snd: 'grid', size: 12, z: 10 } : { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.pos(r), hover: RIFT_TEX.pos(r, '-hover'), pressed: RIFT_TEX.pos(r, '-blue') } });
    if (r !== 'all') b.panel.mesh.visible = false; return { b, r };
  });
  H.filterName = new Label(ui, 0, 0, '', { size: 12, color: GOLD, z: 3 }); H.filterName.setVisible(false);
  const CS = 44, NM = 15, PGW = 44, gy = fy + FB + 6, bottomH = 52;
  const gw = CW - PGW - 4, cols = clamp(Math.floor((gw + 8) / (CS + 12)), 3, 6), colW = gw / cols;
  const rows = Math.max(1, Math.floor((h - bottomH - gy) / (CS + NM + 3)));
  H.grid = Array.from({ length: rows * cols }, (_v, k) => {
    const x = c0 + (k % cols) * colW + (colW - CS) / 2, y = gy + Math.floor(k / cols) * (CS + NM + 3);
    const frm = new Panel(ui, { x: x - 1, y: y - 1, w: CS + 2, h: CS + 2 }, { radius: 2, top: 0x010a13, bottom: 0x010a13, border: 0x3c3c41, borderW: 1.5, alpha: 1, z: 0 });
    const ic = new Icon(ui, { x, y, w: CS, h: CS }, null, 1);
    const btn = new Button(ui, { x, y, w: CS, h: CS }, '', () => f.riftHover(H.grid[k].id), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false;
    const nm = new Label(ui, x + CS / 2, y + CS + 1, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
    return { fr: frm, ic, btn, nm, id: '' };
  });
  const px = c1 - PGW; // 分页（手游端是上下滑动；这里用两个 44 键代替，见 README）
  H.pageUp = new Button(ui, { x: px, y: gy, w: PGW, h: 44 }, '▲', () => f.riftPage(-1), { snd: 'grid', size: 14, z: 10 });
  H.pageDn = new Button(ui, { x: px, y: gy + 50, w: PGW, h: 44 }, '▼', () => f.riftPage(1), { snd: 'grid', size: 14, z: 10 });
  // 底部：锁定（中）+ 召唤师两格（右下）
  const lw = clamp(CW * 0.6, 150, 220), by = h - 48;
  H.lock = new Button(ui, { x: cx - lw / 2, y: by, w: lw, h: 48 }, '锁定', () => f.riftLock(), { snd: 'lock', size: 18, font: FONT_TITLE, skin: { normal: FRONT_TEX.lock, hover: FRONT_TEX.lockHover, pressed: FRONT_TEX.lockClick, disabled: FRONT_TEX.lockOff }, z: 10 });
  { const SS = 44, sw = 2 * SS + 6, x = w - sw, pw = 5 * (SS + 6) + 10, ph = 2 * (SS + 18) + 34; f.mkSumPicker(x, h - SS - 2, SS, 6, { x: w - pw, y: Math.max(0, h - SS - 10 - ph), s: SS, cols: 5 }, true); } // gap B7：召唤师技能（峡谷可选惩戒 / 传送）
}

// ================= 加载 =================
export function mLoading(f: F, meI: number) {
  const ui = f.ui; const { w, h } = f; const H = f.H.load = {} as any; const fr = ui.fullRect();
  const all = [...f.blue, ...f.red];
  new Panel(ui, fr, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 1, z: -11 });
  const so = ui.skelOn; ui.skelOn = undefined; f.bg(FRONT_TEX.loadBg); ui.skelOn = so; // gap/rift_only ②：加载页只给英雄卡片画骨架（底图 / 进度条 / 中间转圈照旧）
  const MID = 40, gap = 8; const cw = Math.min(150, (w - 4 * gap) / 5), ch = Math.min(272, (h - MID - 8) / 2);
  const x0 = w / 2 - (5 * cw + 4 * gap) / 2;
  // 原版加载立绘是竖图（308×560）：卡片比它扁，只取上半身（脸）那一截
  const frac = Math.min(0.96, (ch / cw) * (308 / 560)); const crop: [number, number, number, number] = [0, 0.03, 1, 0.03 + frac];
  H.cards = all.map((st: any, i: number) => {
    const row = i < 5 ? 0 : 1, x = x0 + (i % 5) * (cw + gap), y = row === 0 ? 3 : h - ch - 3;
    const id = st.champ!;
    new Panel(ui, { x: x - 3, y: y - 3, w: cw + 6, h: ch + 6 }, { radius: 2, top: 0x010a13, bottom: 0x010a13, border: row === 0 ? 0x0a96aa : 0xa03030, borderW: 1.5, alpha: 1, z: 0 });
    const me = !st.bot && i === meI;
    const skin = me ? (selectedSkin(id) ?? 0) : (row === 0 ? 0 : (SKIN_RED[id] ?? 0));
    const loadUrl = champLoadTex(id, skin);
    new Icon(ui, { x, y, w: cw, h: ch }, loadUrl, 1, { fit: 'cover', crop });
    new Panel(ui, { x, y: y + ch - 40, w: cw, h: 40 }, { radius: 0, top: 0x010a13, bottom: 0x010a13, border: 0, borderW: 0, alpha: 0.78, z: 2 });
    new Label(ui, x + cw / 2, y + ch - 39, f.names[id]?.hero ?? id, { size: 13, color: GOLD, anchorX: 'center', z: 3 });
    new Label(ui, x + cw / 2, y + ch - 22, st.name + (i === meI ? '（你）' : '') + (st.role ? ` · ${ROLE_LABEL[st.role as keyof typeof ROLE_LABEL]}` : ''), { size: 12, color: i === meI ? TEXT : TEXT_DIM, anchorX: 'center', z: 3 });
    new Panel(ui, { x: x + 6, y: y + ch - 6, w: cw - 12, h: 4 }, { radius: 1, top: 0x1e2328, bottom: 0x1e2328, border: 0, borderW: 0, alpha: 1, z: 3 });
    const bar = new Panel(ui, { x: x + 6, y: y + ch - 6, w: 1, h: 4 }, { radius: 1, top: row === 0 ? BLUE : RED, bottom: row === 0 ? BLUE : RED, border: 0, borderW: 0, alpha: 1, z: 4 });
    const pct = new Label(ui, x + cw - 5, y + 4, '0%', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'right', outlineWidth: 1, outlineColor: 0x000000, z: 4 });
    return { bar, pct, x: x + 6, y: y + ch - 6, w: cw - 12, url: loadUrl, champ: id, skin };
  });
  const cy = h / 2; const r = 17;
  H.dash = new Icon(ui, { x: w / 2 - r, y: cy - r, w: 2 * r, h: 2 * r }, FRONT_TEX.dashes, 2, { noSkel: true });
  new Label(ui, w / 2 - r - 10, cy - 11, f.classic ? '匹配模式' : '极地大乱斗', { font: FONT_TITLE, size: 18, color: TEXT, anchorX: 'right', z: 3 });
  new Label(ui, w / 2 + r + 10, cy - 11, f.classic ? '召唤师峡谷' : '嚎哭深渊', { font: FONT_TITLE, size: 18, color: TEXT, z: 3 });
  H.status = new Label(ui, w - 4, cy - 8, '正在加载…', { size: 12, color: TEXT_DIM, anchorX: 'right', z: 3 });
}
