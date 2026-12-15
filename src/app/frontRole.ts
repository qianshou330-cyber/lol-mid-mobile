/**
 * T-24 gap/lobby ④ 峡谷手机端「位置偏好」弹窗（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 原版：牵手真机图 ref_07（2796×1290 = 852×393 @3.282，港台服），直接按真机图坐标做（homeMap：整块画布，不按安全区缩放）。
 *
 * 做法（tools/lobby/crop_role_assets.py，素材不进 git，运行时 /ref/role/…）：
 *   底图 bg_role.jpg = ref_07 整屏（弹窗 + 被模糊压暗的房间背景；弹窗框 / 金线 / ? / ✕ / 卡片框 / 菱形 / 分隔线 / 头像环 / 复选框 / 储存键框 / 信息键都烤在里面），
 *   只抹动态内容：标题 / 列标题 / 小标 / 卡内位置名 / 「任何位置」 / 「储存」 文字、卡内位置徽记、头像里的英雄；
 *   程序画：文字（国服叫法）、5 个位置徽记（图里只有上路 / 中路是大的，下路 / 辅助 / 打野是小的，另一尺寸 = 缩放，推断）、3×5 个常用英雄头像（我们自己的头像）、勾、点击区。
 * 和 front.ts / frontParty.ts 的接口：H.lobby.pm（all / draft / any）、openPos(f)、H.lobby.paintPos2()（储存后刷新旗子上的位置）。
 * 文案：港台服繁体 → 国服叫法，查不到的都是「推测」（见 04_role/README.md §6）。
 */
import { Panel, Icon, Button } from '../ui/ui';
import { champTex } from './front';
import { ROLE_LABEL, type Role } from '../game/roles';
import { homeMap, refImg, txt, FONT_CJK_BOLD } from './frontHome';
import { roleChamps } from './frontMobileRift';

type F = any;
type Pos = Role | 'fill';
const RD = '/ref/role/';
export const ROLE_TXT = {
  title: '设定你的位置偏好', h1: '偏好位置', h1s: '最高概率', h2: '次要位置', h2s: '高概率', h3: '填补位置', lv: '等级1', any: '任何位置', save: '保存',
};
/** 卡内顺序（ref_07：巴龍 / 中路 / 飛龍 / 輔助 / 打野 = 上路 / 中路 / 下路 / 辅助 / 打野，推测）：前两张是偏好 / 次要，后三张是剩下的填补 */
export const ROLE_ORDER: Role[] = ['top', 'mid', 'bot', 'support', 'jungle'];
/** 852 坐标（来自 ref_07 逐像素测量，crop_role_assets.py 的 meta.json） */
const CARDS: [number, number][] = [[169.1, 271.8], [303.5, 405.4], [436.0, 514.7], [520.8, 599.4], [606.4, 683.0]]; const CARD_Y: [number, number] = [138, 290];
const CIRC: [number[], number, number][] = [[[189.0, 220.4, 252.0], 271.1, 11.7], [[322.85, 354.6, 385.6], 271.1, 11.9], [[453.0, 475.3, 497.6], 269.2, 8.3], [[538.4, 560.0, 582.0], 269.2, 8.3], [[622.1, 644.0, 666.0], 269.2, 8.3]];
const DCY = { L: 192.9, S: 182.7 };
/** 徽记 [w, h, dx, dy]：相对（卡片中线, 菱形中心）；L = 大卡，S = 小卡 */
const PLACE: Record<Role, { L: number[]; S: number[] }> = {
  top: { L: [49.67, 58.81, 0.02, -1.38], S: [33.92, 40.17, 0.01, -0.94] }, mid: { L: [49.97, 51.8, -0.36, 3.95], S: [34.13, 35.38, -0.25, 2.7] },
  bot: { S: [32.3, 34.13, 0.01, 10.8], L: [47.29, 49.97, 0.02, 15.81] }, support: { S: [38.09, 33.21, 0.13, 11.25], L: [55.77, 48.63, 0.19, 16.48] }, jungle: { S: [31.69, 35.35, -1.13, 10.49], L: [46.4, 51.76, -1.65, 15.36] },
};
/** 位置名 / 小标 / 键字的颜色（ref_07 取色） */
const NAME_COL = [0xfdeabd, 0x8f9eac, 0x848484, 0x848484, 0x848484];
const svgTick = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 16 16"><path d="M3 8.5l3.3 3.2L13 4.6" fill="none" stroke="#e9dbbd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
const fillRoles = (d: [Role, Role]) => ROLE_ORDER.filter(r => r !== d[0] && r !== d[1]);
/** 绕过 Label.set（它会把非 Noto 字体的中文换回 Noto）：直接改字 */
const setBold = (f: F, l: any, s: string) => { if (l.text.text !== s) { l.text.text = s; f.ui.sync(l.text); } };

export function posModal2(f: F) {
  const ui = f.ui; const { fr, A, B, R, kx, ky, k } = homeMap(f); const H = f.H.lobby;
  const pm: any = H.pm = { all: [] as any[], draft: ['top', 'mid'] as [Role, Role], any: false, cards: [] as any[] };
  const add = <T>(n: T) => { pm.all.push(n); return n; };
  // 底图（没有裁图时退回一块暗底板，不会白块）
  add(refImg(ui, fr, RD + 'bg_role.jpg', 40, () => { pm.fb = add(new Panel(ui, R(123, 38, 729, 354), { radius: 3, top: 0x141a25, bottom: 0x141a25, border: 0xd3bd86, borderW: 1, alpha: 1, z: 40 })); pm.fb.setVisible(pm.open); }, { gate: () => pm.open }));
  const blk: any = add(new Button(ui, fr, '', () => {}, { snd: null, z: 40.5 })); blk.panel.mesh.visible = false; // 弹窗外的点击不穿透到房间
  // 文字
  const T = ROLE_TXT; const lab = (sx: number, sy: number, s: string, size: number, color: number, o: any = {}) => add(txt(f, sx, sy, s, size, color, { anchorX: 'center', z: 43, ...o }));
  const el: Record<string, any> = pm.el = {}; // 命名句柄（截图脚本量外框用）
  el.title = lab(425.5, 62.2, T.title, 15.7, 0xf0e6d2, { font: FONT_CJK_BOLD });
  el.h1 = lab(222.0, 104.2, T.h1, 13, 0xf0e6d2, { font: FONT_CJK_BOLD }); el.h1s = lab(220.0, 122.0, T.h1s, 9.2, 0xb3aea4);
  el.h2 = lab(353.9, 104.2, T.h2, 13, 0xf0e6d2, { font: FONT_CJK_BOLD }); el.h2s = lab(353.6, 122.0, T.h2s, 9.2, 0xb3aea4);
  el.h3 = lab(559.9, 103.8, T.h3, 13, 0x888888, { font: FONT_CJK_BOLD });
  pm.names = CARDS.map(([a, b], i) => { const l = add(txt(f, (a + b) / 2 - 0.6, i < 2 ? 241.3 : 241.1, '', i < 2 ? 10.0 : 9.9, NAME_COL[i], { anchorX: 'center', font: FONT_CJK_BOLD, z: 43 })); return l; });
  el.any = add(txt(f, 206.5, 318.3, T.any, 10.5, 0xbfb9ab, { z: 43, anchorX: 'center' }));
  el.save = pm.saveT = lab(425.5, 318.4, T.save, 14.5, 0xe9dbbd, { font: FONT_CJK_BOLD });
  pm.names.forEach((l: any, i: number) => (el['n' + i] = l));
  // 卡：徽记 + 3 个头像 + 「任何位置」时的压暗
  pm.cards = CARDS.map(([a, b], i) => {
    const big = i < 2, cx = (a + b) / 2, sz = big ? 'L' : 'S';
    const emb = add(new Icon(ui, R(0, 0, 1, 1), null, 42)); const [cxs, cy, cr] = CIRC[i];
    const champs = cxs.map(x => add(new Icon(ui, R(x - cr, cy - cr, x + cr, cy + cr), null, 42, { round: true })));
    const dim = add(new Panel(ui, R(a, CARD_Y[0], b, CARD_Y[1]), { radius: 3 * k, top: 0x0b1019, bottom: 0x0b1019, border: 0, borderW: 0, alpha: 0.55, z: 42.5 })); dim.setVisible(false);
    return { emb, champs, dim, cx, sz };
  });
  // 复选框的勾（框烤在底图里：x 170–182，y 312–324）
  pm.tick = add(new Icon(ui, R(169.5, 311.5, 183.5, 325.5), svgTick, 43)); pm.tick.setVisible(false);
  // 点击区（命中 ≥ 44；hit() 的按下压暗放在弹窗层上面）
  const hz = (cx: number, cy: number, w: number, h: number, fn: () => void, name: string, snd: string | null, round = false) => {
    const W = Math.max(44, w * kx), Hh = Math.max(44, h * ky), pw = w * kx, ph = h * ky;
    const press: any = new Panel(ui, { x: A(cx) - pw / 2, y: B(cy) - ph / 2, w: pw, h: ph }, { radius: round ? Math.min(pw, ph) / 2 : 3 * k, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.3, z: 46 }); press.setVisible(false); (pm.presses ??= []).push(press); let tm: any = 0;
    const b: any = add(new Button(ui, { x: A(cx) - W / 2, y: B(cy) - Hh / 2, w: W, h: Hh }, '', () => { press.setVisible(true); clearTimeout(tm); tm = setTimeout(() => press.setVisible(false), 140); fn(); }, { snd, z: 44 })); b.panel.mesh.visible = false; b._name = name; b._press = press; return b;
  };
  pm.closeHit = hz(706.5, 62, 20, 20, () => closePos(f), '关闭', 'quit', true);
  CARDS.forEach(([a, b], i) => { pm.cards[i].hit = hz((a + b) / 2, (CARD_Y[0] + CARD_Y[1]) / 2, b - a, CARD_Y[1] - CARD_Y[0], () => tapCard(f, i), '位置卡' + i, 'grid'); });
  pm.checkHit = hz(206, 318, 66, 22, () => { pm.any = !pm.any; paintPos(f); }, '任何位置', 'grid');
  pm.saveHit = hz(425.5, 318.4, 70, 30, () => savePos(f), '保存', 'gold');
  pm.open = false; pm.all.forEach((n: any) => n.setVisible(false));
}
export function openPos(f: F) {
  const pm = f.H.lobby.pm; const p = f.pos as [Pos | null, Pos | null]; pm.open = true;
  pm.any = p[0] === 'fill'; pm.draft = p[0] && p[0] !== 'fill' && p[1] && p[1] !== 'fill' ? [p[0], p[1]] : ['top', 'mid']; // 没设过：按 上路 / 中路 预填（和 ref_07 一样；点保存才生效）
  pm.all.forEach((n: any) => n.setVisible(true)); pm.fb?.setVisible(true); pm.cards.forEach((c: any) => c.dim.setVisible(pm.any)); paintPos(f);
}
export function closePos(f: F) { const pm = f.H.lobby.pm; pm.open = false; pm.all.forEach((n: any) => n.setVisible(false)); pm.presses.forEach((n: any) => n.setVisible(false)); }
function tapCard(f: F, i: number) {
  const pm = f.H.lobby.pm; if (pm.any) return; const [a, b] = pm.draft;
  if (i <= 1) pm.draft = [b, a]; // 点偏好 / 次要：互换
  else pm.draft = [a, fillRoles(pm.draft)[i - 2]]; // 点填补：设为次要位置
  paintPos(f);
}
function paintPos(f: F) {
  const { A, B, R } = homeMap(f); const pm = f.H.lobby.pm; const d = pm.draft as [Role, Role]; const list = [d[0], d[1], ...fillRoles(d)];
  pm.cards.forEach((c: any, i: number) => {
    const r = list[i], pl = PLACE[r][c.sz as 'L' | 'S'], cy = DCY[c.sz as 'L' | 'S'];
    const x = c.cx + pl[2], y = cy + pl[3]; c.emb.layout(R(x - pl[0] / 2, y - pl[1] / 2, x + pl[0] / 2, y + pl[1] / 2)); c.emb.setUrl(`${RD}emb_${r}_${c.sz}.png`); c.emb.setGray(pm.any);
    setBold(f, pm.names[i], ROLE_LABEL[r] + ROLE_TXT.lv);
    roleChamps(r).forEach((id, j) => c.champs[j].setUrl(champTex(id, 'icon')).setGray(pm.any));
    c.dim.setVisible(pm.any); c.hit.setEnabled(!pm.any);
  });
  pm.tick.setVisible(pm.any); void A; void B;
}
function savePos(f: F) {
  const pm = f.H.lobby.pm; f.pos = pm.any ? ['fill', null] : [pm.draft[0], pm.draft[1]];
  try { localStorage.setItem('aram3d.positions', JSON.stringify(f.pos)); } catch { /* 忽略 */ }
  closePos(f); f.refreshPos(); f.H.lobby.paintPos2?.(); // 保存 → 关弹窗回派对房间，旗上立即显示所选位置
}
