/**
 * T-32 峡谷手机端大厅流程「照参考图 1:1」布局（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 参考图：/workspace/share/aram3d/gaps/rift_online/B3/ref_mobile/ref_05/06/07/04/01/03/10/02（第三方手游截图，只用于对照，不进仓库）。
 *
 * 坐标：参考图按 852×393 读的（目测估算，±4 px，不是像素级测量）。参考机（2796×1290 = 932×430@3x）横屏安全区按 左右 59 / 下 21 推断，
 * 换算到 852 宽 ≈ 左右 54 / 下 19；所以「参考图安全区 (54,0)–(798,374)」线性映射到「我们的安全区 (0,0)–(w,h)」：
 *   X(sx) = (sx − 54) × w / 744，Y(sy) = sy × h / 374，尺寸 K(v) = v × min(w/744, h/374)。
 * 满屏背景（极光 / 地图）按整块画布 fullRect 摆。按钮命中区 ≥ 44×44（参考图里 31–37 高的键：视觉照图、命中区放大到 44）。
 * 真机未核实（只在 Chrome 模拟 iPhone 16 852×393 上看过）。
 *
 * 和 front.ts 的接口：句柄名（H.lobby.q / rc / banners / find / tip / posTip，H.sel.*）与 frontMobile.ts 同名同结构，
 * front.ts 里共享的 findMatch / cancelQueue / accept / decline / refreshPos / refreshRift / updateRiftSelect 不用改；
 * 参考图里没有的旧元素用 stub()（空操作句柄）占位，例如排队视频、「已找到 n/10」文字。
 * 峡谷独有的新逻辑（电脑自动接受计数、位置偏好弹窗、準備開戰页）在本文件，由 front.ts 里 `if (this.m && this.classic)` 的分支调用。
 *
 * 缺美术的地方用程序自绘占位图 src/app/art_flow/*.png（tools/ui/build_flow_placeholders.py 生成）：美术出图后同名覆盖即可，不用改代码。
 */
import { Screen, Panel, Label, Button, Icon, FONT_TITLE, GOLD, GOLD_DIM, TEXT, TEXT_DIM, BLUE } from '../ui/ui';
import { ROLES, ROLE_LABEL, type Role } from '../game/roles';
import rolesCfg from '../../config/roles.json';
import { defaultLoadoutFor } from '../game/sim/summoners';
import { FRONT_TEX, RIFT_TEX, SELECT, champTex } from './front';
import { sumChoices } from './sumLoadout';
import { NO_RIFT } from './site';
import { loadChampion } from '../data/ddragon';
import { plainText, textW } from './frontMobile';
import bgAurora from './art_flow/bg_aurora.png';
import bannerMe from './art_flow/banner_me.png';
import bannerGhost from './art_flow/banner_ghost.png';
import modeRing from './art_flow/mode_ring.png';

type F = any;
type Pos = Role | 'fill';
export const FLOW_TEX = { bgAurora, bannerMe, bannerGhost, modeRing };
const MODE_NAME = '峡谷 5v5';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** 参考图坐标（852×393，目测）→ 界面坐标 */
function refMap(f: F) { const w = f.w, h = f.h; const kx = w / 744, ky = h / 374, k = Math.min(kx, ky); return { X: (sx: number) => (sx - 54) * kx, Y: (sy: number) => sy * ky, K: (v: number) => v * k, k }; }
/** 参考图里没有的旧元素：空操作句柄（front.ts 共享逻辑照常调用，不显示任何东西） */
export function stub(o: any = {}): any { const s: any = { on: true, visible: false, obj: { visible: false }, mat: { visible: false, map: null }, mesh: { rotation: { z: 0 }, visible: false }, video: null, opts: { skin: { normal: '' } }, label: { set() {} }, setVisible: () => s, set: () => s, setColor: () => s, setUrl: () => s, setEnabled: () => s, setVideo: () => s, setGray: () => s, setOpacity: () => s, dispose() {}, refresh() {}, ...o }; return s; }
const dark = (ui: any, r: any, o: any = {}) => new Panel(ui, r, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.55, z: 20, ...o });
/** 看不见的整屏挡板：弹窗打开时挡住下面的按钮（布局检查按 _blocker 排除） */
function blocker(ui: any, fr: any, z: number, onTap = () => {}) { const b: any = new Button(ui, fr, '', onTap, { snd: null, z }); b.panel.mesh.visible = false; b._blocker = true; return b; }
/** 文字键：透明底 + 文字（命中区 ≥ 44） */
export function textBtn(ui: any, r: any, t: string, fn: () => void, o: any = {}) { const b = new Button(ui, r, t, fn, { snd: 'grid', size: 13, z: 10, ...o }); b.panel.mesh.visible = false; return b; }
/** 内联 SVG 图标（data: URL，不请求外网）：⌂ / ✕ 这类字体里没有的字形，troika 会去 cdn.jsdelivr.net 拉回退字体 → 改成自绘矢量图 */
export const svgUrl = (body: string, color: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`);
const SVG_HOUSE = '<path d="M10 30 L32 11 L54 30"/><path d="M17 26 V53 H47 V26"/><path d="M27 53 V39 H37 V53"/>';
const SVG_CLOSE = '<path d="M16 16 L48 48 M48 16 L16 48"/>';
const SVG_CHECK = '<path d="M13 33 L27 47 L52 18"/>'; // 「任何位置」勾（✓ U+2713 也不在字体里）
/** 位置卡里的菱形框（ref_07：位置图标外的双线菱形；描边程序画，美术 M-13 出卡图后可不用） */
const svgDiamond = (c: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none" stroke="${c}"><path d="M64 4 L124 64 L64 124 L4 64 Z" stroke-width="2.5" fill="rgba(8,12,20,0.55)"/><path d="M64 15 L113 64 L64 113 L15 64 Z" stroke-width="1.2" opacity="0.6"/></svg>`);
const svgGem = (c: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M16 3 L29 16 L16 29 L3 16 Z" fill="${c}"/></svg>`);
/** 图标键：textBtn（空字）+ 居中 SVG 图标挂在键上（显隐跟键走） */
function iconBtn(ui: any, r: any, svg: string, color: string, s: number, fn: () => void, o: any = {}) {
  const b: any = textBtn(ui, r, '', fn, o); b._name = o.name ?? 'icon';
  const ic = new Icon(ui, { x: r.x + r.w / 2 - s / 2, y: r.y + r.h / 2 - s / 2, w: s, h: s }, svgUrl(svg, color), (o.z ?? 10) + 2); b.obj.add(ic.obj); return b;
}
/**
 * T-32 P2（牵手 12-05 11:14「直接裁参考截图来用最好了」）：参考截图裁图走运行时 /ref/lobby/…（assets_ref/public/ref，不进 git，tools/ui/crop_ref_assets.py 生成；美术补好的同名覆盖）。
 * 先显示占位图（art_flow/*.png），探测到裁图能加载再换上；没有裁图（404）就一直用占位，不会白块。
 */
const REF = '/ref/lobby/';
const ROUTE_GOLD = 0xe2b652, ROUTE_CYAN = 0x5adff0; // ref_02 取色（我 = 金、队友 = 青）
/** 路线裁边偏移表 /ref/lobby/routes.json（缺文件 / 不是 json → null → 按满屏图摆） */
let routeMetaP: Promise<Record<string, { x: number; y: number; w: number; h: number; W: number; H: number }> | null> | null = null;
function routeMeta() { return routeMetaP ??= fetch(REF + 'routes.json').then(r => (r.ok ? r.json() : null)).catch(() => null); }
/** 路线白芯层：在 Icon 原有着色器后把 alpha 重映射成 smoothstep(0.78, 0.98, 贴图 α)，只剩线芯（只给準備開戰页路线用，独立的着色器缓存键） */
const ROUTE_CORE_A = 0.6;
function routeCore(ic: Icon) {
  const prev = ic.mat.onBeforeCompile;
  ic.mat.onBeforeCompile = (sh, r) => {
    prev.call(ic.mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n        diffuseColor.a = opacity * smoothstep(0.78, 0.98, diffuseColor.a / max(opacity, 1e-4));');
  };
  ic.mat.customProgramCacheKey = () => 'uiicon-routecore';
}
const refProbe = new Map<string, Promise<boolean>>();
function probeRef(url: string) { let p = refProbe.get(url); if (!p) { p = new Promise<boolean>(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; }); refProbe.set(url, p); } return p; }
/** 有 WebP 版的裁图（12-05 德邦定：背景 / 竖旗 / 双弧转有损 WebP q85，crop_ref_assets.py 生成，原 jpg / png 留作回退）：先试 .webp，失败试原图，再失败保持占位 */
const REF_WEBP = new Set(['bg_mode.jpg', 'bg_party.jpg', 'banner_me.png', 'mode_ring.png']);
function refIcon(ic: Icon, url: string, then?: () => void) {
  const name = url.slice(url.lastIndexOf('/') + 1);
  const urls = REF_WEBP.has(name) ? [url.replace(/\.(png|jpg)$/, '.webp'), url] : [url];
  void (async () => { for (const u of urls) if (await probeRef(u)) { ic.setUrl(u); then?.(); return; } })();
  return ic;
}
/** 3 个常用英雄：config/roles.json 里主位置 = 该路的前 3 个（只读配置，不是战绩） */
export function roleChamps(r: Role) { return Object.entries((rolesCfg as any).positions as Record<string, string[]>).filter(([, p]) => p[0] === r).slice(0, 3).map(([id]) => id); }

// ================= ① 选择模式（ref_05，stage = 'mode'） =================
export function mRiftMode(f: F) {
  const ui = f.ui; const { X, Y, K } = refMap(f); const fr = ui.fullRect(); const H = f.H.mode = {} as any;
  refIcon(new Icon(ui, fr, FLOW_TEX.bgAurora, -10, { fit: 'cover' }), REF + 'bg_mode.jpg'); // 裁 ref_05（占位 M-02）
  // 左上：返回 + 标题（参考图：箭头 (73,17)、标题左缘 89）
  textBtn(ui, { x: X(73) - 18, y: 0, w: 44, h: 44 }, '‹', () => f.showHome(), { size: 26, color: GOLD, snd: 'quit' }); // T-24：返回大厅主页（原来回登录页）
  new Label(ui, X(89) + 8, Y(17) - 9, '选择模式', { font: FONT_TITLE, size: 15, color: TEXT, z: 3 });
  // 左侧模式列表（参考图三个圆点 y≈133/197/255，选中的在最下面）：只放我们真有的两个模式，大乱斗 = 小字入口（点了换模式重新载入）
  const node = (sy: number, label: string, on: boolean, icon: string, fn: (() => void) | null) => {
    const cx = X(87), cy = Y(sy), r = K(18);
    new Panel(ui, { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r }, { radius: r, top: on ? 0x1d4f9a : 0x1a2038, bottom: on ? 0x0e2f66 : 0x10142a, border: on ? 0x5fb4ff : 0x4a5578, borderW: on ? 2 : 1, alpha: on ? 1 : 0.8, z: 2 });
    new Icon(ui, { x: cx - r * 0.72, y: cy - r * 0.72, w: r * 1.44, h: r * 1.44 }, icon, 3, { opacity: on ? 1 : 0.7 }); // 官方徽章：峡谷（选中）= RIFT_TEX.modeActive，大乱斗（未选）= 大乱斗自己的 default 徽章
    new Label(ui, X(106) + 4, cy - 8, label, { size: 13, color: on ? TEXT : TEXT_DIM, z: 3 });
    if (fn) textBtn(ui, { x: cx - 22, y: cy - 22, w: Math.max(44, X(106) + 8 + textW(label, 13) - (cx - 22)), h: 44 }, '', fn);
  };
  if (!NO_RIFT && f.c.switchMode) node(197, '极地大乱斗', false, FRONT_TEX.modeIcon, () => { if (f.stage === 'mode') f.c.switchMode('aram'); });
  node(255, MODE_NAME, true, RIFT_TEX.modeActive, () => f.enterParty());
  // 中：模式名 + 大徽章（圆心 (431,166)、外环半径≈98）
  new Label(ui, X(431), Y(60) - 9, MODE_NAME, { font: FONT_TITLE, size: 15, color: TEXT, anchorX: 'center', z: 3 });
  const cx = X(426), cy = Y(176), R = K(204) / 2; // P2 放大核对 ref_05：环心 = 徽章中心 (1398,578)px → 852 坐标 (426,176)，裁图 668px → 204
  refIcon(new Icon(ui, { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R }, FLOW_TEX.modeRing, 1), REF + 'mode_ring.png'); // 裁 ref_05（占位 M-01）
  const e = K(70); new Icon(ui, { x: cx - e / 2, y: cy - e / 2, w: e, h: e }, RIFT_TEX.modeActive, 3);
  H.enter = textBtn(ui, { x: cx - K(70), y: cy - K(70), w: K(140), h: K(140) }, '', () => f.enterParty(), { snd: 'gold' });
  new Label(ui, X(424), Y(295) - 8, '点徽章进入派对房间 · 本地单机，队友和对手由电脑补位', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
}

// ================= ② 派对房间 / 匹配中 / ⑤ 接受对战（ref_06 / ref_04；stage = lobby / queue / ready） =================
export function mRiftParty(f: F, tip: string) {
  const ui = f.ui; const { X, Y, K } = refMap(f); const { w, h } = f; const fr = ui.fullRect(); const H = f.H.lobby;
  // 空位：4 道半透明光帘（中心 x≈141/225/453/541，宽≈83，y 28–238）；我：居中竖旗（裁图范围 x 286.6–410、y 0–350.6）
  const ghosts = [141, 225, 453, 541].map(c => new Icon(ui, { x: X(c) - K(42), y: Y(28), w: K(83), h: K(210) }, FLOW_TEX.bannerGhost, -8)); // 占位 M-03
  refIcon(new Icon(ui, fr, FLOW_TEX.bgAurora, -10, { fit: 'cover' }), REF + 'bg_party.jpg', () => ghosts.forEach(g => g.setVisible(false))); // 裁 ref_06（光帘已在背景里 → 不再叠占位光帘）
  refIcon(new Icon(ui, { x: X(286.6), y: fr.y, w: X(410) - X(286.6), h: Y(350.6) - fr.y }, FLOW_TEX.bannerMe, -7), REF + 'banner_me.png'); // 裁 ref_06（占位 M-04）
  const ar = K(37), ax = X(347), ay = Y(154);
  new Icon(ui, { x: ax - ar, y: ay - ar, w: 2 * ar, h: 2 * ar }, FRONT_TEX.profile, 2, { round: true });
  const fz = 2 * ar * 88 / 76; new Icon(ui, { x: ax - fz / 2, y: ay - fz / 2, w: fz, h: fz }, FRONT_TEX.iconFrame, 3);
  new Label(ui, ax, Y(227) - 8, f.name, { size: 13, color: GOLD, anchorX: 'center', z: 3, maxWidth: K(110) });
  // 旗底位置图标 (347,283)：点开位置偏好弹窗（取代旧的主 / 副托盘）
  // P2：储存后在旗上显示所选位置——主（左）+ 次（右）两个旗标，勾「任何位置」= 居中一个补位旗标；上面一行字「上路 / 打野」。点任何一个都重新打开弹窗
  const open = () => { if (f.stage === 'lobby') openPos(f); }, py = Y(283) - 22;
  H.posBtn = new Button(ui, { x: ax - 46, y: py, w: 44, h: 44 }, '', open, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('primary', f.pos[0]) } });
  H.posBtn2 = new Button(ui, { x: ax + 2, y: py, w: 44, h: 44 }, '', open, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('secondary', f.pos[1]) } });
  H.posFill = new Button(ui, { x: ax - 22, y: py, w: 44, h: 44 }, '', open, { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.banner('primary', 'fill') } });
  H.posLabel = new Label(ui, ax, Y(252) - 7, '', { size: 12, color: GOLD, anchorX: 'center', z: 3, maxWidth: K(110) });
  H.posKey = '';
  // front.ts 共享逻辑要用的句柄：banners[0] = 我（p1 = 位置图标），1–4 空位（参考图匹配中不显示队友，stub）
  H.banners = [{ ban: stub(), ic: stub(), fr: stub(), nm: stub(), sub: stub(), p1: H.posBtn, p2: H.posBtn2 }, ...[1, 2, 3, 4].map(() => ({ ban: stub(), ic: stub(), fr: stub(), nm: stub(), sub: stub(), p1: null, p2: null, on: true }))];
  // 左上：返回（回选模式页；匹配中先取消匹配）+ 提示字（参考图「熱門位置可能需要較長的配對時間」的位置；我们放取消 / 拒绝 / 超时提示）
  textBtn(ui, { x: X(73) - 18, y: 2, w: 44, h: 44 }, '‹', () => { if (f.stage === 'queue') f.cancelQueue(); if (f.stage === 'lobby') f.showMode(); }, { size: 26, color: TEXT, snd: 'quit' });
  H.tip = new Label(ui, X(85) + 6, Y(17), tip, { size: 12, color: TEXT, z: 3, maxWidth: X(320) - X(85), lineHeight: 1.2 });
  H.posTip = stub(); H.find = stub();
  // 顶部居中蓝色标签（x 337–526，y 0–42）：空闲 = 模式名；匹配中 = 房子 + 计时 + 预计等候 + ✕
  const tx0 = X(337), tx1 = X(526), tcx = (tx0 + tx1) / 2, tb = Y(42);
  new Panel(ui, { x: tx0, y: fr.y - 8, w: tx1 - tx0, h: tb - fr.y + 8 }, { radius: 8, top: 0x2a6fc4, bottom: 0x16437f, border: 0x5aa8ff, borderW: 1, alpha: 0.95, z: 4 });
  H.idle = [new Label(ui, tcx, Y(8), MODE_NAME, { font: FONT_TITLE, size: 14, color: TEXT, anchorX: 'center', z: 6 }), new Label(ui, tcx, Y(25), '召唤师峡谷 · 电脑补位', { size: 12, color: 0xbcd6ff, anchorX: 'center', z: 6 })];
  H.q = {} as any;
  H.q.vid = stub({ video: { play: () => Promise.resolve(), pause() {} } }); H.q.bg = stub(); H.q.frame = stub(); H.q.title = stub(); H.q.found = stub(); H.q.spin = stub();
  { const hs = K(18); H.q.house = new Icon(ui, { x: X(355) - hs / 2, y: Y(22) - hs / 2, w: hs, h: hs }, svgUrl(SVG_HOUSE, '#f0e6d2'), 6); } // 参考图房子图标：不接功能（内联 SVG，原 ⌂ 字形会触发外网字体请求）
  H.q.time = new Label(ui, tcx, Y(5), '00:00', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 6 });
  H.q.est = new Label(ui, tcx, Y(26), '', { size: 12, color: 0xbcd6ff, anchorX: 'center', z: 6 });
  H.q.cancel = iconBtn(ui, { x: X(498) - 22, y: 0, w: 44, h: 44 }, SVG_CLOSE, '#f0e6d2', 14, () => f.cancelQueue(), { snd: 'quit', name: '关闭' }); // 内联 SVG ✕
  H.qAll = [H.q.house, H.q.time, H.q.est, H.q.cancel];
  // 右上两个小图标位（参考图 (562,21)(586,21) 排行 / 二维码，我们不做）→ 放 商城 / 藏品 小字入口（参考图没有，保留功能）
  textBtn(ui, { x: X(556) - 22, y: 0, w: 44, h: 44 }, '商城', () => f.openStore(), { size: 12, color: TEXT_DIM, snd: 'gold' });
  textBtn(ui, { x: X(556) + 24, y: 0, w: 44, h: 44 }, '藏品', () => f.openCollection(), { size: 12, color: TEXT_DIM });
  // 右侧面板（x 601–799，y 8–383）：好友栏外观；没有好友系统 → 不画下拉 / 搜索，只放说明
  const px0 = X(601), px1 = X(799), pcx = (px0 + px1) / 2;
  new Panel(ui, { x: px0, y: Y(8), w: px1 - px0, h: Math.max(h, Y(383)) - Y(8) }, { radius: 4, top: 0x141a2c, bottom: 0x0c1020, border: 0x2a3552, borderW: 1, alpha: 0.88, z: 1 });
  new Label(ui, pcx, Y(226), '单机模式', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
  new Label(ui, pcx, Y(245), '队友和对手由电脑补位', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
  // 右下大键（参考图 y 346–383，高≈37）：命中区 44，底边贴安全区；空闲 = 开始配对（蓝），匹配中 = 取消（灰）
  const bh = 44, by = Math.min(Y(346), h - bh);
  H.bigBg = new Panel(ui, { x: px0, y: by, w: px1 - px0, h: bh }, { radius: 2, top: 0x2f86e6, bottom: 0x145bb5, border: 0x7cc0ff, borderW: 1, alpha: 1, z: 8 });
  H.big = new Button(ui, { x: px0, y: by, w: px1 - px0, h: bh }, '开始配对', () => { if (f.stage === 'queue') f.cancelQueue(); else if (f.stage === 'lobby') { if (f.posReady()) f.findMatch(); else openPos(f); } }, { snd: 'find', size: 16, font: FONT_TITLE, z: 10 });
  H.big.panel.mesh.visible = false;
  // 左下系统消息（参考图「XX: 成功進入房間」(133,339)；聊天 / 语音键不做）
  new Label(ui, X(66), Y(332), `${f.name}：成功进入房间`, { size: 12, color: TEXT, z: 3, maxWidth: X(290) - X(66) });
  posModal(f);
  readyModal(f);
  H.riftTick = (_dt: number) => partyTick(f);
  H.riftReady = (dt: number, left: number) => readyTick(f, dt, left);
  partyTick(f); paintPartyPos(f);
}
function partyTick(f: F) {
  const H = f.H.lobby; if (!H?.big) return; const q = f.stage === 'queue' || f.stage === 'ready';
  H.idle.forEach((n: any) => n.setVisible(!q));
  if (f.stage === 'queue') { f.rcBots = null; H.q.est.set(`预计等候 ${Math.ceil(f.queue.dur)} 秒`); }
  const pk = JSON.stringify(f.pos); if (H.posKey !== pk) { H.posKey = pk; paintPartyPos(f); }
  const lb = q ? '取消' : '开始配对';
  if (H.big.label?.text.text !== lb) { H.big.label?.set(lb); if (q) H.bigBg.setColors(0x4a505c, 0x30343d, 0x6a707c); else H.bigBg.setColors(0x2f86e6, 0x145bb5, 0x7cc0ff); }
}

/** 派对房间旗上的位置显示（主 / 次 或 任何位置）；位置只存前端 localStorage，分路仍走 roles.ts assignRole（不改） */
function paintPartyPos(f: F) {
  const H = f.H.lobby; if (H?.paintPos2) { H.paintPos2(); return; } // ③ 新派对房间（frontParty.ts）自己画位置
  if (!H?.posLabel) return; H.posKey = JSON.stringify(f.pos); const [a, b] = f.pos as [Pos | null, Pos | null]; const fill = a === 'fill';
  H.posBtn.setVisible(!fill); H.posBtn2.setVisible(!fill); H.posFill.setVisible(fill);
  H.posLabel.set(fill ? '任何位置' : a && b ? `${ROLE_LABEL[a]} / ${ROLE_LABEL[b]}` : '点下方旗标设定位置');
  H.posLabel.setColor(fill || (a && b) ? GOLD : TEXT_DIM);
}

// ---------- ⑤ 接受对战（ref_04）：圆形弹窗 + 「已接受：n/10」，电脑在几秒内随机自动接受 ----------
export function readyModal(f: F) {
  const ui = f.ui; const { X, Y, K } = refMap(f); const fr = ui.fullRect(); const H = f.H.lobby;
  const cx = X(426), cy = Y(200), R = K(133);
  const rc: any = H.rc = {};
  rc.dim = dark(ui, fr, { z: 20 });
  rc.bg = new Icon(ui, { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R }, RIFT_TEX.rcBg, 21, { round: true, fit: 'cover' });
  rc.frame = new Icon(ui, { x: cx - K(168), y: cy - K(168), w: K(336), h: K(336) }, FRONT_TEX.rcFrame, 23);
  const N = 72, rr = K(141); rc.dots = Array.from({ length: N }, (_v, i) => { const a = -Math.PI / 2 + (i / N) * Math.PI * 2; return new Panel(ui, { x: cx + rr * Math.cos(a) - 2.5, y: cy + rr * Math.sin(a) - 2.5, w: 5, h: 5 }, { radius: 2.5, top: 0x3f9dff, bottom: 0x3f9dff, border: 0, borderW: 0, alpha: 1, z: 24 }); });
  const ic = K(62); rc.icon = new Icon(ui, { x: cx - ic / 2, y: Y(145) - ic / 2, w: ic, h: ic }, RIFT_TEX.modeActive, 24);
  rc.head = new Label(ui, cx, Y(210) - 10, '进入对战', { font: FONT_TITLE, size: 17, color: TEXT, anchorX: 'center', z: 25 });
  rc.sub = new Label(ui, cx, Y(230) - 7, `召唤师峡谷 · ${MODE_NAME} · 电脑补位`, { size: 12, color: TEXT_DIM, anchorX: 'center', z: 25 });
  rc.count = new Label(ui, cx, Y(248) - 7, '已接受：0/10', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 25 });
  rc.title = stub();
  const aw = K(130), ah = 44, ay = Math.min(Y(313) - ah / 2, f.h - ah);
  rc.accBg = new Panel(ui, { x: cx - aw / 2, y: ay + 4, w: aw, h: ah - 8 }, { radius: 4, top: 0x2f86e6, bottom: 0x1250a8, border: GOLD, borderW: 1, alpha: 1, z: 25 });
  rc.accept = new Button(ui, { x: cx - aw / 2, y: ay, w: aw, h: ah }, '接受', () => f.accept(), { snd: 'gold', size: 16, font: FONT_TITLE, z: 26 }); rc.accept.panel.mesh.visible = false;
  rc.decline = textBtn(ui, { x: cx + aw / 2 + 6, y: ay, w: 52, h: ah }, '拒绝', () => f.decline(), { size: 12, color: TEXT_DIM, snd: 'quit', z: 26 }); // 参考图没有拒绝键：保留为小字
  H.rcAll = Object.values(rc).flatMap((v: any) => Array.isArray(v) ? v : [v]);
  H.rcAll.forEach((n: any) => n.setVisible(f.stage === 'ready'));
}
export function readyTick(f: F, dt: number, left: number) {
  const H = f.H.lobby; const rc = H.rc; const t = f.rcT;
  if (!f.rcBots) f.rcBots = Array.from({ length: 9 }, () => 0.6 + Math.random() * 3.4); // 9 个电脑：0.6–4 秒内各自随机接受（单机补位，不影响对局）
  const n = (f.accepted ? 1 : 0) + f.rcBots.filter((x: number) => x <= t).length;
  rc.count.set(`已接受：${n}/10`);
  const frac = left / SELECT.readyTime; rc.dots.forEach((d: any, i: number) => d.setVisible(i / rc.dots.length < frac));
  rc.accept.label?.set(f.accepted ? '已接受' : '接受');
  if (f.accepted && n >= 10) { f.acceptedAt += dt; if (f.acceptedAt > 0.8) void f.showSelect(); }
  else if (!f.accepted && left <= 0) f.showLobby('未在规定时间内接受对局');
}

// ---------- ③ 位置偏好弹窗（ref_07） ----------
export function posModal(f: F) {
  const ui = f.ui; const { X, Y, K } = refMap(f); const fr = ui.fullRect(); const H = f.H.lobby;
  const pm: any = H.pm = { all: [] as any[], draft: null as null | [Pos, Pos | null], any: false };
  const add = <T>(n: T) => { pm.all.push(n); return n; };
  add(dark(ui, fr, { z: 40 })); add(blocker(ui, fr, 40));
  const x0 = X(123), x1 = X(729), y0 = Y(38), y1 = Y(354), mcx = (x0 + x1) / 2;
  add(new Panel(ui, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, { radius: 3, top: 0x1a1f2b, bottom: 0x0e1119, border: 0x5a5040, borderW: 1, alpha: 0.98, z: 41 }));
  add(new Label(ui, mcx, Y(62) - 9, '设定你的位置偏好', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 43 }));
  add(iconBtn(ui, { x: X(706) - 22, y: Y(62) - 22, w: 44, h: 44 }, SVG_CLOSE, '#c8aa6e', 14, () => closePos(f), { snd: 'quit', z: 44, name: '关闭' })); // 内联 SVG ✕（金色同 GOLD）
  add(new Panel(ui, { x: X(140), y: Y(84), w: X(712) - X(140), h: 1 }, { radius: 0, top: 0x3a3a3a, bottom: 0x3a3a3a, border: 0, borderW: 0, alpha: 1, z: 42 }));
  add(new Label(ui, X(221), Y(104) - 8, '偏好位置', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 43 }));
  add(new Label(ui, X(221), Y(122) - 6, '约 75% 分到', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 43 })); // roles.ts assignRole：主位置 75% / 次要 25%
  add(new Label(ui, X(354), Y(104) - 8, '次要位置', { font: FONT_TITLE, size: 13, color: TEXT, anchorX: 'center', z: 43 }));
  add(new Label(ui, X(354), Y(122) - 6, '约 25% 分到', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 43 }));
  add(new Label(ui, X(559), Y(104) - 8, '填补位置', { font: FONT_TITLE, size: 13, color: TEXT_DIM, anchorX: 'center', z: 43 }));
  // 5 张卡：0 主 / 1 次 / 2–4 填补（其余三路，纯展示；点一下 = 设为次要位置）
  const cards: [number, number][] = [[171, 271], [304, 405], [437, 514], [522, 599], [606, 682]];
  // 卡三态（ref_07）：0 偏好 = 金色发光；1 次要 = 蓝灰；2–4 填补 = 暗。卡内：菱形框 + 位置图标、位置名、分隔线（中间小菱形）、3 个常用英雄头像（金 / 灰圆环）
  const ST = [
    { top: 0x5a4520, bottom: 0x241b0c, border: GOLD, bw: 1.5, dia: '#c8aa6e', ring: GOLD, name: GOLD },
    { top: 0x2e3b50, bottom: 0x151c28, border: 0x7d8ea8, bw: 1, dia: '#9fb0c8', ring: 0x9fb0c8, name: TEXT },
    { top: 0x1e2634, bottom: 0x10151f, border: 0x46546a, bw: 1, dia: '#5d6b80', ring: 0x5d6b80, name: TEXT_DIM },
  ];
  pm.ST = ST;
  pm.cards = cards.map(([a, b], k) => {
    const x = X(a), cw = X(b) - X(a), y = Y(138), ch = Y(289) - Y(138), big = k < 2, st = ST[Math.min(k, 2)], ccx = x + cw / 2;
    const glow = k === 0 ? add(new Panel(ui, { x: x - 3, y: y - 3, w: cw + 6, h: ch + 6 }, { radius: 5, top: GOLD, bottom: 0x785a28, border: 0, borderW: 0, alpha: 0.28, z: 41 })) : null;
    const bg = add(new Panel(ui, { x, y, w: cw, h: ch }, { radius: 3, top: st.top, bottom: st.bottom, border: st.border, borderW: st.bw, alpha: 1, z: 42 }));
    const dsz = K(big ? 74 : 58), dcy = Y(big ? 186 : 190);
    const dia = add(new Icon(ui, { x: ccx - dsz / 2, y: dcy - dsz / 2, w: dsz, h: dsz }, svgDiamond(st.dia), 43));
    const isz = K(big ? 50 : 38); const icon = add(new Icon(ui, { x: ccx - isz / 2, y: dcy - isz / 2, w: isz, h: isz }, null, 44));
    const name = add(new Label(ui, ccx, Y(241) - 7, '', { size: 12, color: st.name, anchorX: 'center', z: 44, font: FONT_TITLE }));
    const lw = cw * 0.72; add(new Panel(ui, { x: ccx - lw / 2, y: Y(250), w: lw, h: 1 }, { radius: 0, top: st.border, bottom: st.border, border: 0, borderW: 0, alpha: 0.7, z: 43 }));
    const gs = 6; add(new Icon(ui, { x: ccx - gs / 2, y: Y(250) + 0.5 - gs / 2, w: gs, h: gs }, svgGem(st.dia), 44));
    const cs = K(big ? 24 : 18), gap = K(big ? 30 : 23), rg = cs + 4;
    const rings = [0, 1, 2].map(j => add(new Panel(ui, { x: ccx + (j - 1) * gap - rg / 2, y: Y(270) - rg / 2, w: rg, h: rg }, { radius: rg / 2, top: 0x0a0e16, bottom: 0x0a0e16, border: st.ring, borderW: 1.5, alpha: 1, z: 43 })));
    const champs = [0, 1, 2].map(j => add(new Icon(ui, { x: ccx + (j - 1) * gap - cs / 2, y: Y(270) - cs / 2, w: cs, h: cs }, null, 44, { round: true })));
    const btn = add(new Button(ui, { x, y, w: cw, h: ch }, '', () => tapCard(f, k), { snd: 'grid', z: 45 })); btn.panel.mesh.visible = false;
    return { bg, glow, dia, icon, name, rings, champs, btn, st };
  });
  pm.check = add(textBtn(ui, { x: X(166), y: Y(318) - 22, w: K(110), h: 44 }, '', () => { pm.any = !pm.any; paintPos(f); }, { z: 44 }));
  pm.box = add(new Panel(ui, { x: X(170), y: Y(318) - 7, w: 14, h: 14 }, { radius: 2, top: 0x05080c, bottom: 0x05080c, border: 0x6a6a6a, borderW: 1, alpha: 1, z: 43 }));
  pm.tick = add(new Icon(ui, { x: X(170) - 1, y: Y(318) - 8, w: 16, h: 16 }, svgUrl(SVG_CHECK, '#c8aa6e'), 44)); // 内联 SVG 勾
  add(new Label(ui, X(187) + 4, Y(318) - 8, '任何位置', { size: 12, color: TEXT_DIM, z: 43 }));
  const sw = Math.max(K(72), 72);
  add(new Panel(ui, { x: mcx - sw / 2, y: Y(318) - 15, w: sw, h: 30 }, { radius: 2, top: 0x1e2328, bottom: 0x101418, border: GOLD, borderW: 1.5, alpha: 1, z: 43 }));
  pm.save = add(new Button(ui, { x: mcx - sw / 2, y: Y(318) - 22, w: sw, h: 44 }, '储存', () => savePos(f), { snd: 'gold', size: 15, font: FONT_TITLE, z: 44 })); pm.save.panel.mesh.visible = false;
  pm.all.forEach((n: any) => n.setVisible(false));
}
export function openPos(f: F) {
  const pm = f.H.lobby.pm; const p = f.pos as [Pos | null, Pos | null];
  pm.any = p[0] === 'fill'; pm.draft = p[0] && p[0] !== 'fill' && p[1] && p[1] !== 'fill' ? [p[0], p[1]] : ['top', 'jungle']; // 没设过：按 上路 / 打野 预填（点储存才生效）
  pm.all.forEach((n: any) => n.setVisible(true)); paintPos(f);
}
function closePos(f: F) { f.H.lobby.pm.all.forEach((n: any) => n.setVisible(false)); }
function tapCard(f: F, k: number) {
  const pm = f.H.lobby.pm; if (pm.any) return; const [a, b] = pm.draft;
  if (k <= 1) pm.draft = [b, a]; // 点主 / 次：互换
  else pm.draft = [a, fillRoles(pm.draft)[k - 2]]; // 点填补：设为次要位置
  paintPos(f);
}
const fillRoles = (d: [Pos, Pos | null]) => ROLES.filter(r => r !== d[0] && r !== d[1]);
function paintPos(f: F) {
  const pm = f.H.lobby.pm; const d = pm.draft as [Role, Role]; const list = [d[0], d[1], ...fillRoles(d)];
  pm.cards.forEach((c: any, k: number) => {
    const r = list[k]; const st = pm.any ? pm.ST[2] : c.st; // 勾了「任何位置」：五张卡都按填补态压暗，不能点
    c.icon.setUrl(RIFT_TEX.pos(r, k === 0 && !pm.any ? '-hover' : '')); c.icon.setGray(pm.any); c.dia.setGray(pm.any); c.name.set(ROLE_LABEL[r]); c.name.setColor(st.name);
    c.bg.setColors(st.top, st.bottom, st.border); c.glow?.setVisible(!pm.any);
    roleChamps(r).forEach((id, j) => { c.champs[j].setUrl(champTex(id, 'icon')).setGray(pm.any); }); c.btn.setEnabled(!pm.any);
  });
  pm.tick.setVisible(pm.any);
}
function savePos(f: F) {
  const pm = f.H.lobby.pm; f.pos = pm.any ? ['fill', null] : [pm.draft[0], pm.draft[1]];
  try { localStorage.setItem('aram3d.positions', JSON.stringify(f.pos)); } catch { /* 忽略 */ }
  closePos(f); f.refreshPos(); paintPartyPos(f); // 储存 → 关弹窗回派对房间，旗上立即显示所选位置
}

// ================= ⑥ 选英雄（ref_01 / 03 / 10）+ ⑦ 準備開戰（ref_02，stage = final 的显示） =================
export function mRiftSelectRef(f: F) {
  const ui = f.ui; const { X, Y, K } = refMap(f); const { w, h } = f; const H = f.H.sel; const fr = ui.fullRect();
  new Icon(ui, fr, RIFT_TEX.darkBg, -10, { fit: 'cover', crop: [0, 0.09, 0.66, 1] });
  new Panel(ui, fr, { radius: 0, top: 0x0a1a3a, bottom: 0x0a1428, border: 0, borderW: 0, alpha: 0.55, z: -9.5 });
  H.splash = new Icon(ui, fr, null, -9, { fit: 'cover', opacity: 0.18 });
  // 左：我方 5 行（参考图 x 54–200，行心 y≈75/125/180/232/285，行高≈52）
  const rows = [75, 128, 180, 232, 285], RX0 = X(54), RX1 = X(205);
  const choices = new Map<string, string>(sumChoices(true, f.sumRules?.()).map((c: any) => [c.id, c.icon]));
  H.sumIcons = [] as any[];
  H.ally = f.blue.map((st: any, i: number) => {
    const me = !st.bot, cy = Y(rows[i]), rh = K(50), y = cy - rh / 2;
    new Panel(ui, { x: RX0, y, w: (me ? X(235) : RX1) - RX0, h: rh }, { radius: 0, top: me ? 0x6a5420 : 0x16305a, bottom: me ? 0x2a2008 : 0x0c1a34, border: 0, borderW: 0, alpha: me ? 0.85 : 0.6, z: -5 });
    new Panel(ui, { x: RX0, y, w: 3, h: rh }, { radius: 0, top: me ? GOLD : BLUE, bottom: me ? GOLD : BLUE, border: 0, borderW: 0, alpha: 1, z: -4 });
    const ss = K(18); const lo = me ? f.sumPick : defaultLoadoutFor(true, st.role, undefined);
    const d = new Icon(ui, { x: X(74) - ss / 2, y: cy - ss - 1, w: ss, h: ss }, choices.get(lo[0] ?? '') ?? null, 2);
    const fx = new Icon(ui, { x: X(74) - ss / 2, y: cy + 1, w: ss, h: ss }, choices.get(lo[1] ?? '') ?? null, 2);
    if (me) H.sumIcons = [d, fx];
    const R = K(40), ax = X(112);
    const ring = new Icon(ui, { x: ax - R / 2 - K(3), y: cy - R / 2 - K(3), w: R + K(6), h: R + K(6) }, FRONT_TEX.objBlue, 2);
    const ic = new Icon(ui, { x: ax - R / 2, y: cy - R / 2, w: R, h: R }, null, 1, { round: true }); ic.setVisible(false);
    const pb = K(16); const pos = new Icon(ui, { x: ax - pb / 2, y: cy + R / 2 - pb * 0.6, w: pb, h: pb }, RIFT_TEX.pos(st.role, '-blue'), 3);
    const role = new Label(ui, X(143), cy - 15, ROLE_LABEL[st.role as Role] ?? '', { size: 12, color: me ? GOLD : TEXT, z: 3, font: FONT_TITLE });
    new Label(ui, X(143), cy + 1, st.name, { size: 12, color: me ? GOLD : TEXT_DIM, z: 3, maxWidth: (me ? X(235) : RX1) - X(143) - 4 });
    return { ring, ic, pos, nm: null, sub: stub(), ptr: null, champ: '', role };
  });
  H.enemy = f.red.map(() => ({ sub: stub() }));
  // 上：标题 + 倒计时（(426,11) / (426,31)）
  H.title = new Label(ui, X(426), Y(11) - 7, '选择你的英雄！', { size: 12, color: TEXT, anchorX: 'center', z: 3 });
  H.timer = new Label(ui, X(426), Y(31) - 11, String(SELECT.time), { font: FONT_TITLE, size: 18, color: TEXT, anchorX: 'center', z: 3 });
  H.phase = stub();
  // 筛选行（y≈53，x 287 起）：全部 + 5 路；参考图间距≈42，命中区要 44 → 间距 44（搜索键不做）
  const roles = ['all', 'top', 'jungle', 'mid', 'bot', 'support'] as const; const FB = 44, fx0 = X(287) - FB / 2;
  const fy = Math.min(Y(53) - FB / 2, Y(100) - K(6) - Math.max(44, K(48)) / 2 - FB); // 不和第一行英雄格的命中区（高 max(44, K48)）重叠（参考图图标中心 y≈53，这里约上移 5px）
  H.filters = roles.map((r, k) => {
    const x = fx0 + k * FB;
    const b = r === 'all' ? new Button(ui, { x, y: fy, w: FB, h: FB }, '▦', () => f.riftFilter(r), { snd: 'grid', size: 16, z: 10 }) : new Button(ui, { x, y: fy, w: FB, h: FB }, '', () => f.riftFilter(r), { snd: 'grid', z: 10, skin: { normal: RIFT_TEX.pos(r), hover: RIFT_TEX.pos(r, '-hover'), pressed: RIFT_TEX.pos(r, '-blue') } });
    b.panel.mesh.visible = false; if (b.skinIcon) { const s = K(22); b.skinIcon.layout?.({ x: x + FB / 2 - s / 2, y: fy + FB / 2 - s / 2, w: s, h: s }); }
    return { b, r };
  });
  H.filterName = stub();
  // 英雄格：5 列（列心 x≈306/368/431/493/556），4 行（行心 y≈100/165/231/296），头像≈48，名字在下
  const colX = [306, 368, 431, 493, 556], rowY = [100, 165, 231, 296], CS = K(48);
  H.grid = Array.from({ length: 20 }, (_v, k) => {
    const cx = X(colX[k % 5]), cy = Y(rowY[Math.floor(k / 5)]), x = cx - CS / 2, y = cy - CS / 2 - K(6);
    const frm = new Panel(ui, { x: x - 1, y: y - 1, w: CS + 2, h: CS + 2 }, { radius: 2, top: 0x010a13, bottom: 0x010a13, border: 0x3c4a64, borderW: 1.5, alpha: 1, z: 0 });
    const ic = new Icon(ui, { x, y, w: CS, h: CS }, null, 1);
    const bs = Math.max(44, CS); const btn = new Button(ui, { x: cx - bs / 2, y: y + CS / 2 - bs / 2, w: bs, h: bs }, '', () => f.riftHover(H.grid[k].id), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false;
    const nm = new Label(ui, cx, y + CS + 2, '', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 3 });
    return { fr: frm, ic, btn, nm, id: '' };
  });
  // 翻页（参考图是上下滑动；这里两个 44 键，放在网格右侧）
  H.pageUp = new Button(ui, { x: X(590), y: Y(100) - 22, w: 44, h: 44 }, '▲', () => f.riftPage(-1), { snd: 'grid', size: 14, z: 10 });
  H.pageDn = new Button(ui, { x: X(590), y: Y(165) - 22, w: 44, h: 44 }, '▼', () => f.riftPage(1), { snd: 'grid', size: 14, z: 10 });
  // 右：英雄名 + 技能（名字 (640,53)；技能两行，第一行 x 657/708/758 y≈108，第二行 y≈152，参考图行距 42 → 46 保证命中区不重叠）
  H.pickName = new Label(ui, X(640), Y(53) - 10, '', { font: FONT_TITLE, size: 15, color: TEXT, z: 3, maxWidth: w - X(640) });
  H.pickSub = stub(); H.pickPos = stub();
  const SI = K(32), sx = [657, 708, 758, 657, 708], sy = [108, 108, 108, 154, 154];
  H.spells = sx.map((x, k) => {
    const cx = X(x), cy = Y(sy[k]);
    const ic = new Icon(ui, { x: cx - SI / 2, y: cy - SI / 2, w: SI, h: SI }, null, 2, { round: true }); ic.setVisible(false);
    const btn = new Button(ui, { x: cx - 22, y: cy - 22, w: 44, h: 44 }, '', () => H.showSpell(k), { snd: 'grid', z: 10 }); btn.panel.mesh.visible = false; btn.setVisible(false);
    return { ic, btn };
  });
  const tipW = Math.min(K(300), w - 16), tipH = K(150), tipX = clamp(w - tipW, 8, w - tipW), tipY = Y(180);
  H.spellTipBg = new Panel(ui, { x: tipX, y: tipY, w: tipW, h: tipH }, { radius: 4, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1, alpha: 0.96, z: 30 });
  H.spellTipTitle = new Label(ui, tipX + 8, tipY + 6, '', { font: FONT_TITLE, size: 14, color: GOLD, z: 32, maxWidth: tipW - 16 });
  H.spellTipBody = new Label(ui, tipX + 8, tipY + 26, '', { size: 12, color: TEXT, z: 32, maxWidth: tipW - 56, lineHeight: 1.35 });
  H.spellTipClose = new Button(ui, { x: tipX + tipW - 48, y: tipY + tipH - 48, w: 44, h: 44 }, '关闭', () => H.showSpell(-1), { snd: 'quit', size: 12, z: 33 });
  const tipAll = () => [H.spellTipBg, H.spellTipTitle, H.spellTipBody, H.spellTipClose];
  tipAll().forEach(n => n.setVisible(false));
  // 首次提示「按一下英雄技能，便能确认其技能」（ref_10：框 x 175–397、y 150–197，贴着我这一行）
  const meI = f.blue.findIndex((st: any) => !st.bot); const hy = Y(rows[Math.max(0, meI)]);
  H.hint = [new Panel(ui, { x: X(175), y: hy - K(24), w: X(397) - X(175), h: K(47) }, { radius: 3, top: 0x14161c, bottom: 0x0c0e12, border: GOLD, borderW: 1, alpha: 0.95, z: 28 }),
    new Label(ui, (X(175) + X(397)) / 2, hy - 8, '按一下英雄技能，便能确认其技能', { size: 12, color: TEXT, anchorX: 'center', z: 29, maxWidth: X(397) - X(175) - 8 })];
  const showHint = (v: boolean) => H.hint.forEach((n: any) => n.setVisible(v)); showHint(false);
  H.showSpell = (k: number) => {
    const info = H.spellInfo?.[k]; if (k >= 0) { f.rs.hintSeen = true; showHint(false); }
    if (k < 0 || !info) { tipAll().forEach(n => n.setVisible(false)); return; }
    H.spellTipTitle.set(info.name); H.spellTipBody.set(info.body); tipAll().forEach(n => n.setVisible(true));
  };
  H.onPick = (id: string) => {
    H.spells.forEach((s: any) => { s.ic.setVisible(false); s.btn.setVisible(false); }); tipAll().forEach(n => n.setVisible(false)); showHint(false); H.spellInfo = []; if (!id) return;
    void loadChampion(id).then(d => {
      if (H !== f.H.sel || f.rs?.shown !== id) return;
      const list = [{ name: `被动 · ${d.passive.name}`, image: d.passive.image, body: plainText(d.passive.description) }, ...d.spells.map(sp => ({ name: sp.name, image: sp.image, body: plainText(sp.description) }))].slice(0, 5);
      H.spellInfo = list; list.forEach((sp, k) => { H.spells[k].ic.setUrl(sp.image); H.spells[k].ic.setVisible(true); H.spells[k].btn.setVisible(true); });
      if (!f.rs.hintSeen && f.stage === 'select') showHint(true);
    }).catch(() => {});
  };
  // 下：锁定（中心 (426,363)，宽≈170；命中区 44，底边贴安全区）+ 召唤师两格（右下，参考图 (738,370)/(775,370)）
  const lw = K(170), lby = Math.min(Y(363) - 22, h - 44);
  H.lock = new Button(ui, { x: X(426) - lw / 2, y: lby, w: lw, h: 44 }, '锁定', () => f.riftLock(), { snd: 'lock', size: 17, font: FONT_TITLE, skin: { normal: FRONT_TEX.lock, hover: FRONT_TEX.lockHover, pressed: FRONT_TEX.lockClick, disabled: FRONT_TEX.lockOff }, z: 10 });
  { const SS = 44, g = 4, x = Math.min(X(720), w - 2 * SS - g), pw = 5 * (SS + 6) + 10, ph = 2 * (SS + 18) + 34; f.mkSumPicker(x, h - SS, SS, g, { x: w - pw, y: Math.max(0, h - SS - 10 - ph), s: SS, cols: 5 }, true); }
  planPage(f);
  H.tick = () => selTick(f);
}
function selTick(f: F) {
  const H = f.H.sel; if (!H?.sumIcons) return;
  const k = f.sumPick.join(','); if (H.sumShown !== k) { H.sumShown = k; const m = new Map<string, string>(sumChoices(true, f.sumRules?.()).map((c: any) => [c.id, c.icon])); H.sumIcons.forEach((ic: any, i: number) => ic.setUrl(m.get(f.sumPick[i]) ?? null)); }
  if (f.stage === 'final') { if (!H.planOn) { H.planOn = true; H.plan.all.forEach((n: any) => n.setVisible(true)); H.plan.fix?.(); } H.plan.timer.set(String(Math.max(0, Math.ceil(SELECT.final - f.rs.finalT)))); }
}

// ---------- ⑦ 準備開戰 / 位置展示（ref_02）：选完全员锁定后的 5 秒（final），地图 + 我方 5 人的位置图钉 ----------
/** 原版 map-south.png（1280×720，我方蓝色基地在左下：叠图看过，单机我方恒为蓝方）里各路落点（像素，目测）：基地 / 上 / 野 / 中 / 下 / 辅 */
const MAP_PT: Record<string, [number, number]> = { base: [370, 456], top: [410, 216], jungle: [510, 280], mid: [600, 330], bot: [790, 456], support: [740, 456] };
function planPage(f: F) {
  const ui = f.ui; const fr = ui.fullRect(); const H = f.H.sel; const { K } = refMap(f);
  const P: any = H.plan = { all: [] as any[], dots: [] as any[][] }; const add = <T>(n: T) => { P.all.push(n); return n; };
  // 屏幕坐标（852×393 的参考图坐标）→ 界面坐标：满屏元素按整块画布摆
  const sx = fr.w / 852, sy = fr.h / 393; const S = (x: number, y: number) => [fr.x + x * sx, fr.y + y * sy] as const;
  add(new Panel(ui, fr, { radius: 0, top: 0x05080c, bottom: 0x05080c, border: 0, borderW: 0, alpha: 1, z: 60 }));
  add(blocker(ui, fr, 60));
  // 地图：参考图里棋盘约 x 255–640；map-south 的棋盘在原图 x≈390–880 → 缩放 0.786、左移 51、上移 45（目测对齐）
  const myRed = false; // 单机我方恒为蓝方（f.blue）；红方视角要换 map-north 并把落点镜像，现在用不到（未做落点镜像）
  const ms = 0.786, [mx, my] = S(-51, -45); const toS = (p: [number, number]) => S(-51 + p[0] * ms, -45 + p[1] * ms);
  add(new Icon(ui, { x: mx, y: my, w: 1280 * ms * sx, h: 720 * ms * sy }, (myRed ? RIFT_TEX.mapNorth : RIFT_TEX.mapSouth), 61));
  add(new Label(ui, ...S(424, 12 - 7), '准备开战', { size: 12, color: TEXT_DIM, anchorX: 'center', z: 66 }));
  P.timer = add(new Label(ui, ...S(424, 32 - 11), String(SELECT.final), { font: FONT_TITLE, size: 18, color: TEXT, anchorX: 'center', z: 66 }));
  const [bx, by] = toS(MAP_PT.base);
  const meI = f.blue.findIndex((st: any) => !st.bot);
  f.blue.forEach((st: any, i: number) => {
    const me = i === meI, [tx, ty] = toS(MAP_PT[st.role] ?? MAP_PT.mid), col = me ? 0xf0c860 : 0x4fd8ff;
    // 路线：基地 → 落点的点线（参考图是发光线条，缺素材 M-11：先用程序画的点代替）
    const d = Math.hypot(tx - bx, ty - by), n = Math.max(2, Math.floor(d / 6)); const dots: any[] = (P.dots[i] = []);
    for (let j = 0; j <= n; j++) { const t = j / n; dots.push(new Panel(ui, { x: bx + (tx - bx) * t - 1.5, y: by + (ty - by) * t - 1.5, w: 3, h: 3 }, { radius: 1.5, top: col, bottom: col, border: 0, borderW: 0, alpha: 0.9, z: 62 })); } dots.forEach(n => add(n));
    // 图钉：圆头 + 位置图标（我 = 大金钉 pin_me + 信息条「上路 / 你的位置」）
    if (me) {
      const pw = K(46), ph = pw * 116 / 66; add(new Icon(ui, { x: tx - pw / 2, y: ty - ph, w: pw, h: ph }, RIFT_TEX.pinMe, 64));
      const is = pw * 0.6; add(new Icon(ui, { x: tx - is / 2, y: ty - ph + pw * 0.2, w: is, h: is }, RIFT_TEX.pos(st.role), 65));
      const ix = tx + pw / 2 + 4, iy = ty - ph + 4; add(new Panel(ui, { x: ix, y: iy, w: K(100), h: K(46) }, { radius: 2, top: 0x12161e, bottom: 0x0a0c10, border: GOLD_DIM, borderW: 1, alpha: 0.92, z: 64 }));
      add(new Label(ui, ix + 8, iy + 4, ROLE_LABEL[st.role as Role] ?? '', { font: FONT_TITLE, size: 14, color: GOLD, z: 65 }));
      add(new Label(ui, ix + 8, iy + 24, '你的位置', { size: 12, color: TEXT_DIM, z: 65 }));
    } else {
      const r = K(15), hy = ty - K(26);
      add(new Panel(ui, { x: tx - 1, y: hy, w: 2, h: ty - hy }, { radius: 0, top: 0xd0d8e0, bottom: 0xd0d8e0, border: 0, borderW: 0, alpha: 0.9, z: 63 }));
      add(new Panel(ui, { x: tx - r, y: hy - r, w: 2 * r, h: 2 * r }, { radius: r, top: 0x1a1e26, bottom: 0x0c0e12, border: 0xd8dee6, borderW: 1.5, alpha: 1, z: 64 }));
      const is = r * 1.3; add(new Icon(ui, { x: tx - is / 2, y: hy - is / 2, w: is, h: is }, RIFT_TEX.pos(st.role), 65));
    }
  });
  // P2 发光路线（裁 ref_02，M-11）：上 / 中 / 下三张白色亮度图，按 我 = 金、队友 = 青 上色叠满屏（参考图坐标 = 整块画布）；打野参考图没有线 → 不画。
  // 裁图能加载才显示并藏掉程序画的全部点线（参考图打野也没有线）；加载不了继续用点线
  const LANE: Record<string, string> = { top: 'top', mid: 'mid', bot: 'bot', support: 'bot' };
  // 美术 R6 交付白色 + alpha，颜色在这里上（材质颜色 × 贴图 = 运行时着色，不烘进图）；取色：ref_02 上路线 / 下路线高饱和像素中位数（S>150、V>220：金 #e3b752，青 #59e2f1，取整）
  const lanes = new Map<string, boolean>(); f.blue.forEach((st: any, i: number) => { const l = LANE[st.role]; if (l) lanes.set(l, lanes.get(l) || i === meI); });
  P.routes = [] as any[]; P.routeOk = false;
  // 路线图已按 alpha 外接框无损裁边（crop_ref_assets.py 写 routes.json：在 2796×1290 参考画布里的 x/y/w/h）→ 按偏移摆；没有 json 当满屏图
  for (const [l, mine] of lanes) {
    const file = `route_${l}.png`;
    const ic = add(new Icon(ui, fr, null, 62)); ic.mat.color.set(mine ? ROUTE_GOLD : ROUTE_CYAN); ic.setVisible(false); P.routes.push(ic);
    // 白芯（12-05 授权）：同一张图再叠一层白色、透明度 0.6，只留 alpha 高的线芯（美术图线芯 α=255 宽约 6px，辉光 ≤ 约 210）→ 线芯比辉光亮，接近 ref_02
    const core = add(new Icon(ui, fr, null, 62, { opacity: ROUTE_CORE_A })); routeCore(core); core.setVisible(false); P.routes.push(core);
    void routeMeta().then(m => {
      const o = m?.[file]; if (o?.W && o?.H) { const r = { x: fr.x + o.x / o.W * fr.w, y: fr.y + o.y / o.H * fr.h, w: o.w / o.W * fr.w, h: o.h / o.H * fr.h }; ic.layout(r); core.layout(r); }
      refIcon(ic, REF + file, () => { core.setUrl(REF + file); P.routeOk = true; P.fix(); });
    });
  }
  P.fix = () => { if (!H.planOn) { P.all.forEach((n: any) => n.setVisible(false)); return; } P.routes.forEach((r: any) => r.setVisible(P.routeOk && !!r.url)); P.dots.forEach((ds: any[], i: number) => ds?.forEach(d => d.setVisible(!P.routeOk))); };
  const on = f.stage === 'final'; H.planOn = on; P.all.forEach((n: any) => n.setVisible(on));
}

/** 建 / 显示选模式页（front.ts showMode 调） */
export function buildMode(f: F) { const s: Screen = f.scr.mode ?? (f.scr.mode = new Screen(f.ui, 'f_mode')); s.clear(); s.build(() => mRiftMode(f)); }
