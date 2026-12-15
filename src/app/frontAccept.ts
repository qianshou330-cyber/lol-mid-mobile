/**
 * T-24 gap/lobby ⑤ 峡谷手机端「接受对战」弹窗（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 原版：牵手真机图 ref_04（2796×1290 = 852×393 @3.282，港台服，「已接受：3/10」），直接按真机图坐标做（homeMap：整块画布）。
 *
 * 做法（tools/lobby/crop_accept_assets.py，素材不进 git，运行时 /ref/accept/…）：
 *   底图 bg_accept.jpg = ref_04 整屏（被模糊压暗的匹配中房间 + 大圆面板：夜景山谷图 / 金线 / 外圈刻度环 / 模式徽章 / 梯形键 都烤在里面），
 *     抹掉文字（进入对战 / 副标 / 已接受：n/10 / 接受），蓝色进度环抹成「空轨道」；
 *   ring.png = 进度环沿圆周展开成长条（RGBA，over 合成后精确还原原图），着色器（arcRing）按剩余时间只画前 L° 弧、环头（末段 47° 发白部分）贴在弧尾；
 *   btn_dim.png = 梯形键压暗层：按下时闪一下，「已接受」后一直盖着。
 *   程序画：文字（国服叫法）、进度环弧、点击区。
 * 和 front.ts 的接口：H.lobby.rc.{accept, title, decline, count, …}（accept() / decline() / setReadyVisible 共享逻辑不用改）、H.lobby.rcAll、readyTick(f, dt, left)（frontParty 绑到 H.riftReady）。
 * 原图没有「拒绝」键：保留原有功能，做成键右边的小字（不在原图里，对比时不比这块）。
 * 文案：港台服繁体 → 国服叫法，查不到的都是「推测」（见 05_accept/README.md §6）。
 */
import { Panel, Icon, Button } from '../ui/ui';
import { SELECT } from './front';
import { homeMap, refImg, txt, FONT_CJK_BOLD } from './frontHome';

type F = any;
const RD = '/ref/accept/';
export const ACCEPT_TXT = {
  head: '进入对战', sub: '召唤师峡谷 · 玩家 vs 玩家 · 5V5', count: (n: number) => `已接受：${n}/10`, accept: '接受', accepted: '已接受', decline: '拒绝',
};
/** 环的几何（852 坐标；crop_accept_assets.py 的 meta.json）：圆心、展开的半径范围、原图里环头所在弧长 Lref（从底部起逆时针，°）、发白环头长度 TAIL */
const RING = { cx: 427.95, cy: 197.5, r0: 127.2, r1: 138.0, lref: 309.24, tail: 47.0 };
const BTN = { x0: 363.5, y0: 291.0, x1: 495.2, y1: 332.8 };
const setBold = (f: F, l: any, s: string) => { if (l.text.text !== s) { l.text.text = s; f.ui.sync(l.text); } };
const stub = (o: any = {}) => ({ setVisible() { return this; }, set() { return this; }, setEnabled() { return this; }, label: { set() {} }, ...o });

/** 给 Icon 加「按剩余弧长画环」的着色器：uniform uL（要画的弧长 °），其余常量。必须在贴图设上之前调用（USE_MAP 才有 map） */
function arcRing(ic: Icon) {
  const u: any = ic.uni; u.uL = { value: 360 }; u.uLref = { value: RING.lref }; u.uTail = { value: RING.tail }; u.uR = { value: [RING.r0, RING.r1] };
  const prev = ic.mat.onBeforeCompile;
  ic.mat.onBeforeCompile = (sh, r) => {
    prev.call(ic.mat, sh, r);
    sh.fragmentShader = 'uniform float uL; uniform float uLref; uniform float uTail; uniform vec2 uR;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
      { vec2 pp = vMapUv - 0.5; float rr = length(pp) * 2.0 * uR.y; float v = (rr - uR.x) / (uR.y - uR.x);
        float s = mod(180.0 - degrees(atan(pp.x, pp.y)), 360.0);
        if (v < 0.0 || v > 1.0 || s > uL) discard;
        float uu = s < uL - uTail ? min(s, uLref - uTail) : s + (uLref - uL);
        vec4 sd = texture2D(map, vec2(clamp(uu, 0.0, 360.0) / 360.0, v)); diffuseColor = vec4(sd.rgb, sd.a * opacity); }
      #endif`);
  };
  ic.mat.customProgramCacheKey = () => 'uiicon-arcring';
}

export function readyModal2(f: F) {
  const ui = f.ui; const { fr, A, B, R, kx, ky, k } = homeMap(f); const H = f.H.lobby; const T = ACCEPT_TXT;
  const rc: any = H.rc = {};
  rc.bg = refImg(ui, fr, RD + 'bg_accept.jpg', 20, () => { rc.fb = new Panel(ui, fr, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.6, z: 20 }); rc.fb.setVisible(f.stage === 'ready'); }, { gate: () => f.stage === 'ready' });
  rc.ring = refImg(ui, R(RING.cx - RING.r1, RING.cy - RING.r1, RING.cx + RING.r1, RING.cy + RING.r1), RD + 'ring.png', 21, undefined, { gate: () => f.stage === 'ready' }); arcRing(rc.ring);
  const dimIc = refImg(ui, R(BTN.x0, BTN.y0, BTN.x1, BTN.y1), RD + 'btn_dim.png', 22, undefined, { gate: () => f.stage === 'ready' && f.accepted }); dimIc.setVisible(false); let flashT: any = 0; let flashing = false;
  rc.btnDim = { setVisible: (v: boolean) => { dimIc.setVisible(v && (f.accepted || flashing)); return rc.btnDim; } };
  rc.head = txt(f, 425.2, 210.0, T.head, 16.5, 0xffffff, { anchorX: 'center', font: FONT_CJK_BOLD, z: 23 });
  rc.sub = txt(f, 426.1, 230.5, T.sub, 10, 0x8a9fc0, { anchorX: 'center', z: 23 });
  rc.count = txt(f, 425.6, 248.9, T.count(0), 11.9, 0xf0e6d2, { anchorX: 'center', font: FONT_CJK_BOLD, z: 23 });
  rc.btnT = txt(f, 426.0, 314.3, T.accept, 15, 0xffffff, { anchorX: 'center', font: FONT_CJK_BOLD, z: 23 });
  rc.title = stub(); // 旧页的「已找到对局！/ 等待其他玩家…」大字：新弹窗没有这行
  // 点击区：接受（梯形键）/ 拒绝（键右边的小字，原图没有）
  const press = new Panel(ui, R(520, 303, 536, 324), { radius: 3 * k, top: 0, bottom: 0, border: 0, borderW: 0, alpha: 0.3, z: 25 }); press.setVisible(false);
  const mk = (cx: number, cy: number, w: number, h: number, fn: () => void, name: string, snd: string | null) => {
    const b: any = new Button(ui, { x: A(cx) - Math.max(44, w * kx) / 2, y: B(cy) - Math.max(44, h * ky) / 2, w: Math.max(44, w * kx), h: Math.max(44, h * ky) }, '', fn, { snd, z: 24 }); b.panel.mesh.visible = false; b._name = name; return b;
  };
  const acc: any = mk((BTN.x0 + BTN.x1) / 2, (BTN.y0 + BTN.y1) / 2 + 1, BTN.x1 - BTN.x0, BTN.y1 - BTN.y0, () => {
    if (f.accepted) return; flashing = true; dimIc.setVisible(true); dimIc.setOpacity(0.6); clearTimeout(flashT); flashT = setTimeout(() => { flashing = false; dimIc.setOpacity(1); dimIc.setVisible(f.accepted); }, 140); f.accept();
  }, '接受', 'gold');
  acc.label = { set: (s: string) => setBold(f, rc.btnT, s), text: rc.btnT.text, setColor() {} }; rc.accept = acc;
  rc.declineT = txt(f, 527.5, 313.5, T.decline, 10.5, 0x9a9fb0, { anchorX: 'center', z: 23 });
  rc.decline = mk(527.5, 313.5, 30, 22, () => { press.setVisible(true); f.decline(); }, '拒绝', 'quit'); rc.declineAll = [rc.declineT, rc.decline];
  const dv = rc.decline.setVisible.bind(rc.decline); rc.decline.setVisible = (v: boolean) => { dv(v); rc.declineT.setVisible(v); return rc.decline; };
  rc.press = press;
  H.rcAll = Object.values(rc).filter((v: any) => v && typeof v.setVisible === 'function' && v !== rc.press);
  rc.setL = (L: number) => { (rc.ring.uni as any).uL.value = L; };
  H.rcAll.forEach((n: any) => n.setVisible(f.stage === 'ready'));
}
export function readyTick2(f: F, dt: number, left: number) {
  const H = f.H.lobby; const rc = H.rc; const t = f.rcT;
  if (!f.rcBots) f.rcBots = Array.from({ length: 9 }, () => 0.6 + Math.random() * 3.4); // 9 个电脑：0.6–4 秒内各自随机接受（单机补位，不影响对局）
  const n = (f.accepted ? 1 : 0) + f.rcBots.filter((x: number) => x <= t).length;
  setBold(f, rc.count, ACCEPT_TXT.count(n));
  rc.setL(360 * Math.max(0, Math.min(1, left / SELECT.readyTime)));
  rc.btnDim.setVisible(true); setBold(f, rc.btnT, f.accepted ? ACCEPT_TXT.accepted : ACCEPT_TXT.accept);
  if (f.accepted && n >= 10) { f.acceptedAt += dt; if (f.acceptedAt > 0.8) void f.showSelect(); }
  else if (!f.accepted && left <= 0) f.showLobby('未在规定时间内接受对局');
}
