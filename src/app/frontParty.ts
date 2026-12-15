/**
 * T-24 gap/lobby ③ 峡谷手机端「组队房间 + 匹配中」（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 原版：牵手真机图 ref_08（房间，右上开着「房间代码」弹窗）+ ref_06（匹配中）（2796×1290 = 852×393 @3.282，港台服），**直接按真机图坐标做**。
 *
 * 做法（tools/lobby/crop_room_assets.py，素材不进 git，运行时 /ref/room/…）：
 *   底图 bg_party2.jpg = 房间状态整屏（旗子 / 旗底徽章 / 好友栏外壳 / 睡着的 Poro / 底部图标等图形烤在里面，只抹掉文字和头像里的内容）；
 *   匹配中 = 在底图上叠几块「亮」的覆盖块（左上深色条、顶部标签、四个光帘、灰「取消」键、变暗的第三个小键），随匹配状态淡入淡出 → 都是单独裁的，没有烤进底图；
 *   动态内容全部程序画：标签文字 / 计时 / 预计等候、左上提示、头像（我们自己的）、昵称、聊天行、0/100、位置图标、大键文字。
 * 和 front.ts 的接口：句柄名同旧 mRiftParty（H.lobby.q / banners / tip / find / posTip / big …），共享逻辑（findMatch / cancelQueue / refreshPos / 接受弹窗）不用改。
 * 弹窗：「房间代码」弹窗（二维码 + 房号）没做（多人房间功能不存在）→ 右上角二维码键只有外观；位置偏好弹窗（④，frontRole.ts）/ 接受对战弹窗（⑤，frontAccept.ts）已按真机图 ref_07 / ref_04 重做。
 * 文案：港台服繁体 → 国服叫法，查不到的都是「推测」（见 03_room/README.md §8）。
 */
import { Screen, Panel, Icon, Label } from '../ui/ui';
import { FRONT_TEX, RIFT_TEX } from './front';
import { FLOW_TEX, stub } from './frontMobileRift';
import { posModal2, openPos } from './frontRole';
import { wrReadyModal as readyModal2, wrReadyTick as readyTick2 } from './frontWR'; // gap/wr_ui batch1a：匹配确认照 Wild Rift match-found（旧 frontAccept 保留未删）
import { homeMap, refImg, txt, hit, FONT_CJK_BOLD } from './frontHome';
import { textW } from './frontMobile';
import { ROLE_LABEL } from '../game/roles';

type F = any;
const RD = '/ref/room/';
export const PARTY_TXT = {
  title: '匹配模式', sub: '召唤师峡谷', hot: '热门位置可能需要较长的匹配时间', est: (n: number) => `预计等候${n}秒`,
  all: '全部', allCnt: '全部(0/0)', invite: '邀请好友一起赢得胜利！', start: '开始匹配', cancel: '取消', joined: '成功进入房间', posHint: '',
};
/** 覆盖块 / 光帘（852 坐标，和 crop_room_assets.py 的 meta.json 一致） */
const PATCH: Record<string, [number, number, number, number]> = {
  q_strip: [0, 0, 300, 64], q_tag: [330, 0, 532, 56], q_tr: [532, 0, 601, 56], q_btn: [600, 338, 800, 388], q_key: [556, 346, 602, 392],
  q_lit_1: [94, 64, 186, 298], q_lit_2: [193, 64, 285, 298], q_lit_3: [409, 56, 501, 298], q_lit_4: [507, 56, 599, 298],
};
const POS_ICON: [number, number, number, number] = [334.28, 270.29, 360.18, 296.19]; // 旗底位置默认图标（RGBA 圆）
const FLAG = { cx: 347.23, cy: 157.08, r: 36.2 }, PILL = { cx: 580.34, cy: 309.14, r: 15.8 }, POSC = { cx: 347.23, cy: 283.24 };

export function mRiftParty2(f: F, tip: string) {
  const ui = f.ui; const { fr, A, B, R, kx, ky, k } = homeMap(f); const H = f.H.lobby; const T = PARTY_TXT; const el: Record<string, any> = H.el = {};
  // ---------- 底图 + 匹配中覆盖块 ----------
  el.bg = refImg(ui, fr, RD + 'bg_party2.jpg', -10, () => { el.bg.setUrl(FLOW_TEX.bgAurora); el.bg.setVisible(true); }, { fit: 'cover' });
  const patches: Icon[] = []; for (const [n, r] of Object.entries(PATCH)) { const ic = refImg(ui, R(...r), RD + n + '.jpg', -9, undefined, { opacity: 0 }); el[n] = ic; patches.push(ic); }
  // ---------- 旗子：头像（我们自己的）+ 昵称 + 位置 ----------
  el.avatar = new Icon(ui, R(FLAG.cx - FLAG.r, FLAG.cy - FLAG.r, FLAG.cx + FLAG.r, FLAG.cy + FLAG.r), FRONT_TEX.profile, -5, { round: true });
  el.name = txt(f, 347.1, 227.9, f.name, 11, 0xd5b36f, { anchorX: 'center', maxWidth: 110 * kx, font: FONT_CJK_BOLD, z: -4 });
  el.posDef = refImg(ui, R(...POS_ICON), RD + 'pos_default.png', -4);
  const pr = 13; // 选了具体位置：主 / 次两个旗标（和旧页一致的素材），默认图标隐藏
  el.pos1 = new Icon(ui, R(POSC.cx - 2 * pr + 1, POSC.cy - pr, POSC.cx + 1, POSC.cy + pr), RIFT_TEX.banner('primary', f.pos[0]), -3);
  el.pos2 = new Icon(ui, R(POSC.cx - 1, POSC.cy - pr, POSC.cx + 2 * pr - 1, POSC.cy + pr), RIFT_TEX.banner('secondary', f.pos[1]), -3);
  el.posLabel = txt(f, POSC.cx, 254, '', 10.5, 0xd5b36f, { anchorX: 'center', maxWidth: 110 * kx, z: -4 });
  H.posHit = hit(f, POSC.cx, POSC.cy, 30, 30, () => { if (f.stage === 'lobby') openPos(f); }, '位置', 'grid', { round: true });
  // 前端共享逻辑要用的句柄（refreshPos 会改 banners[0].p1 / p2）：旗子上的位置不走这两个键，给空操作句柄
  H.banners = [{ ban: stub(), ic: stub(), fr: stub(), nm: stub(), sub: stub(), p1: stub(), p2: stub() }, ...[1, 2, 3, 4].map(() => ({ ban: stub(), ic: stub(), fr: stub(), nm: stub(), sub: stub(), p1: null, p2: null, on: true }))];
  H.posTip = stub(); H.find = stub();
  // ---------- 顶部标签：房间 = 模式名；匹配中 = 房子 + 计时 + 预计等候 + ✕（房子 / ✕ 图形烤在底图里，点击区程序放） ----------
  el.title = txt(f, 426.9, 22.5, T.title, 13.5, 0xf0e6d2, { anchorX: 'center', font: FONT_CJK_BOLD, z: 6 });
  el.sub = txt(f, 427.2, 37, T.sub, 9.2, 0x489fd4, { anchorX: 'center', z: 6 });
  H.q = {} as any;
  H.q.vid = stub({ video: { play: () => Promise.resolve(), pause() {} } }); H.q.bg = stub(); H.q.frame = stub(); H.q.title = stub(); H.q.found = stub(); H.q.spin = stub();
  H.q.time = txt(f, 425.7, 22.5, '00:00', 13, 0xe7ffff, { anchorX: 'center', font: FONT_CJK_BOLD, ls: 0.09, z: 6 }); H.q.time.setVisible(false);
  H.q.est = txt(f, 425.5, 37, T.est(0), 9.2, 0x5ac3fe, { anchorX: 'center', z: 6 }); H.q.est.setVisible(false);
  H.q.cancel = stub(); H.q.house = stub(); H.qAll = [];
  H.houseHit = hit(f, 355, 22, 26, 26, () => { if (f.stage === 'lobby') f.showHome(); }, '主页', 'quit', { round: true });
  H.closeHit = hit(f, 498, 22, 26, 26, () => { if (f.stage === 'queue') f.cancelQueue(); else if (f.stage === 'lobby') f.showMode(); }, '关闭', 'quit', { round: true });
  // 左上提示条文字（匹配中固定文案；其他时候放 取消 / 拒绝 / 超时提示）；‹ 烤在覆盖块里，点击区程序放
  const LH = 1.16; H.tip = txt(f, 83.5, 24.9 + 10.4 * (0.625 - LH / 2), tip, 10.4, 0x888d98, { maxWidth: 150 * kx, lineHeight: LH, z: 6 });
  H.backHit = hit(f, 72, 27, 18, 24, () => { if (f.stage === 'queue') f.cancelQueue(); }, '返回', 'quit');
  // 右上两个小图标（排行 / 二维码，只有外观，不放点击区）
  // ---------- 右侧好友栏文字（外壳 / 睡着的 Poro / 图标在底图里） ----------
  el.dd = txt(f, 645, 27.4, T.all, 10.4, 0xbdbab5, { z: 6 });
  el.srch = txt(f, 625.0, 52.5, T.allCnt, 10.3, 0xc1bab0, { z: 6 });
  el.invite = txt(f, 700.1, 245.3, T.invite, 11.6, 0x8588a6, { anchorX: 'center', z: 6 });
  // ---------- 大键：房间 = 开始匹配（蓝，烤在底图里）；匹配中 = 取消（灰覆盖块）。文字程序画 ----------
  H.bigT = txt(f, 700, 364.2, T.start, 15.3, 0xdcfbfd, { anchorX: 'center', font: FONT_CJK_BOLD, z: 8 });
  H.big = hit(f, 700, 364.5, 198, 37, () => { if (f.stage === 'queue') f.cancelQueue(); else if (f.stage === 'lobby') { if (f.posReady()) f.findMatch(); else openPos(f); } }, '开始匹配', 'find');
  // ---------- 左下聊天行 + 右下 0/100 + 头像 ----------
  const nm = `${f.name}:`; el.chatN = txt(f, 66.4, 339, nm, 10.4, 0xcf9f16, { z: 6 });
  el.chatM = txt(f, 66.4 + textW(nm, 10.4) / (k || 1) + 3, 339, T.joined, 10.4, 0xcac4bf, { z: 6 });
  el.pillT = txt(f, 547.5, 308.7, '0/100', 8.3, 0xc4b4af, { anchorX: 'center', ls: 0.1, z: 6 });
  el.pillAv = new Icon(ui, R(PILL.cx - PILL.r, PILL.cy - PILL.r, PILL.cx + PILL.r, PILL.cy + PILL.r), FRONT_TEX.profile, -5, { round: true });
  // ---------- 弹窗（④ 位置偏好 frontRole.ts / ⑤ 接受对战 frontAccept.ts） ----------
  posModal2(f); readyModal2(f);
  H.qa = 0; H.paintPos2 = () => paintPos2(f);
  H.riftTick = (dt: number) => tick(f, dt, patches);
  H.riftReady = (dt: number, left: number) => readyTick2(f, dt, left);
  tick(f, 1, patches); paintPos2(f);
}
function tick(f: F, dt: number, patches: Icon[]) {
  const H = f.H.lobby; if (!H?.big) return; const q = f.stage === 'queue' || f.stage === 'ready'; const T = PARTY_TXT;
  // 淡入淡出（0.25s）；截图脚本直接 qa=1 / 0
  const to = q ? 1 : 0; H.qa = H.qa + Math.sign(to - H.qa) * Math.min(Math.abs(to - H.qa), dt / 0.25);
  patches.forEach(p => { p.setOpacity(H.qa); p.setVisible(H.qa > 0.001); });
  const show = (n: any, v: boolean) => n.setVisible(v); H.backHit.setVisible(q); // ‹ 只在匹配中有（烤在覆盖块里）
  show(H.el.title, !q); show(H.el.sub, !q); show(H.q.time, q); show(H.q.est, q);
  if (q && f.queue) H.q.est.set(T.est(Math.ceil(f.queue.dur)));
  const want = q ? T.hot : (f.tip ?? ''); if (H.tip.text.text !== want) H.tip.set(want);
  const lb = q ? T.cancel : T.start; if (H.bigT.text.text !== lb) { H.bigT.set(lb); H.bigT.setColor(q ? 0x92adba : 0xdcfbfd); }
  const pk = JSON.stringify(f.pos); if (H.posKey !== pk) paintPos2(f);
}
function paintPos2(f: F) {
  const H = f.H.lobby; if (!H?.el) return; const e = H.el; H.posKey = JSON.stringify(f.pos); const [a, b] = f.pos as [any, any]; const some = !!a && a !== 'fill';
  e.posDef.setVisible(!some); e.pos1.setVisible(some); e.pos2.setVisible(some && !!b);
  if (some) { e.pos1.setUrl(RIFT_TEX.banner('primary', a)); if (b) e.pos2.setUrl(RIFT_TEX.banner('secondary', b)); }
  e.posLabel.set(some ? (b ? `${ROLE_LABEL[a as keyof typeof ROLE_LABEL]} / ${ROLE_LABEL[b as keyof typeof ROLE_LABEL]}` : ROLE_LABEL[a as keyof typeof ROLE_LABEL]) : ''); // 没选 / 任何位置：不显示文字（原版也没有）
}
