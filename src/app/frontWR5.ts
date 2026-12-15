/**
 * gap/wr_ui batch4b：峡谷手机端「任务 / 学院任务 / 诺克萨斯兄弟会活动任务 / 教程列表 / 教程加载页」按 Interface In Game 的 Wild Rift 截图重排
 * （参考 18_missions / 02_academy-missions / 19_noxian-brotherhood-missions / 23_tutorials / 22_tutorial-loading；第三方截图只用于对照，不进 git、不进包）。
 * 只有峡谷 + 触屏横屏走这里：入口在 wrHome（底栏「任务」/ 顶栏任务图标 → 任务；左侧「活动」→ 诺克萨斯兄弟会；左侧「学院」→ 学院任务；
 * 任务页「目标锁定」/ 标题旁「?」→ 教程列表 → 点卡片 → 教程加载页）。wrHome 只在峡谷手机端建；front.ts 的 showMissions / showEvent / showTutorials / showTLoad
 * 在 !classic 或不是手机布局时退回主页（主页再退回原大厅），大乱斗与桌面一行不走。
 * 坐标：同 frontWR.ts 的 wrMap（参考空间 698.7×393，左右各留 59 安全区）。参考图 3840 宽 → 先按 1024 预览量，再 ×0.6823 换到参考空间。
 * 图形：人物只用我们已有的原版原画（/riot/frontend/champ/<id>/splash.jpg）；宝箱罐、积分徽、精萃、魄罗币、徽记、菱形、教程图标、奖杯等一律内联 SVG 自绘。
 * 数据：任务 / 活动进度是本地示意数据（单机游戏没有任务服务器）；教程完成状态只记在内存（本次会话），不写 localStorage。
 * 教程本身没有关卡：加载到 100% 后把该教程记为完成，回到教程列表。
 */
import { Panel, Icon, Screen } from '../ui/ui';
import { wrMap, wt, hitW, box, P, svg, svgR, icon, ring, ICON, setT, mt } from './frontWR';
import { hexP, hex, MetalText, glow, radial, EnergyRing, Dust, metalBorder, pageEnter, goldLine, onTick } from '../ui/touch/wrStyle'; // polish1
import { wrLottie } from '../ui/touch/wrLottie'; // polish4：海克斯金青 Lottie（按需加载）

type F = any;
const CH = '/riot/frontend/champ/', RF = '/riot/frontend/';
const G = '#c8aa6e', GH = '#f0e6d2';
const s = (c: string, w: number) => `stroke="${c}" stroke-width="${w}"`;

// ---------------- 自绘图标 ----------------
const IC = {
  /** 蓝色精萃（青色晶簇） */
  crystal: svg(`<path d="M32 4l9 22-9 34-9-34z" fill="#48d8ec"/><path d="M32 4l9 22-9 34z" fill="#1fa8c4"/><path d="M13 26l9-4 6 22zM51 26l-9-4-6 22z" fill="#2bbcd6"/>`),
  /** 魄罗币（金色菱形 + 尖角） */
  coin: svg(`<path d="M32 8l24 24-24 24L8 32z" fill="#c99a44"/><path d="M32 8l24 24-24 24z" fill="#a8792c"/><path d="M20 38l12-12 12 12" stroke="#4a3210" stroke-width="5.5" fill="none"/>`),
  /** 任务积分徽（青色） */
  point: svg(`<path d="M32 4l13 13-13 13-13-13z" fill="#3cc9c9"/><path d="M10 24l22 22 22-22v13L32 60 10 37z" fill="#1d9aa2"/><path d="M32 4l13 13-13 13z" fill="#27aeb0"/>`),
  /** 箭头按钮里的「·›」 */
  go: svg(`<circle cx="18" cy="32" r="4.5" fill="${GH}"/><path d="M28 18l14 14-14 14" stroke="${GH}" stroke-width="6.5" fill="none"/>`),
  close: svg(`<path d="M16 16l32 32M48 16L16 48" stroke="${GH}" stroke-width="5.5"/>`),
  help: svgR(`<circle cx="50" cy="50" r="44" stroke="#9aa4ae" stroke-width="5"/><path d="M37 38c0-8 6-13 13-13s13 5 13 12c0 10-13 10-13 20" stroke="#d6dde4" stroke-width="7" fill="none"/><circle cx="50" cy="72" r="4.5" fill="#d6dde4"/>`, '0 0 100 100'),
  helpW: svgR(`<circle cx="50" cy="50" r="44" fill="#6b6f76"/><path d="M37 38c0-8 6-13 13-13s13 5 13 12c0 10-13 10-13 20" stroke="#fff" stroke-width="8" fill="none"/><circle cx="50" cy="73" r="5" fill="#fff"/>`, '0 0 100 100'),
  chalTab: svg(`<path d="M32 10l22 22-22 22-22-22z" ${s('#9aa4ae', 4)}/><circle cx="32" cy="32" r="5" fill="#9aa4ae"/>`),
  /** 诺克萨斯徽记（红底方牌 + 头盔） */
  token: svg(`<rect x="8" y="6" width="48" height="52" rx="5" fill="#9b2a22" stroke="#e0a07a" stroke-width="2.5"/><path d="M20 22c4-6 20-6 24 0v14l-6 8H26l-6-8z" fill="#2a0f0c" stroke="#f0c8a0" stroke-width="2.5"/><path d="M24 30h16M32 26v16M14 18l8 6M50 18l-8 6" stroke="#f0c8a0" stroke-width="2.5"/>`),
  thumb: svg(`<rect x="6" y="6" width="52" height="52" rx="4" fill="#3a2a1a"/><path d="M18 30h8v22h-8zM26 32l8-16c4 0 6 3 5 8l-2 6h12c4 0 5 4 4 7l-4 13c-1 2-3 3-5 3H26" fill="#f2a64a" stroke="#7a3a10" stroke-width="2.5"/><path d="M10 48c6-4 10-4 14 0" stroke="#d04a3a" stroke-width="3"/>`),
};
/** 宝箱罐（海克斯能量罐，颜色 c：内容光；剪影自绘） */
const capsule = (c: string, c2: string) => svg(`<defs><radialGradient id="g" cx="50%" cy="55%" r="55%"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
<path d="M30 3c-5 4 4 6 0 10M34 3c5 4-4 6 0 10" stroke="${c}" stroke-width="2.5"/>
<rect x="17" y="13" width="30" height="9" rx="2" fill="#5a4320" stroke="#e2c47c" stroke-width="2"/>
<rect x="19" y="21" width="26" height="30" rx="4" fill="url(#g)" stroke="#d8b46a" stroke-width="2.4"/>
<path d="M32 25l7 9-7 13-7-13z" fill="#ffffff" fill-opacity="0.55"/><path d="M19 30h-4v14h4M45 30h4v14h-4" stroke="#d8b46a" stroke-width="2.4"/>
<rect x="17" y="50" width="30" height="9" rx="2" fill="#5a4320" stroke="#e2c47c" stroke-width="2"/>`);
/** 宝箱底座：深色碗形托 + 双圈 */
const bowl = svgR(`<defs><radialGradient id="b" cx="50%" cy="45%" r="55%"><stop offset="0" stop-color="#1c3550"/><stop offset="1" stop-color="#091523"/></radialGradient></defs><circle cx="50" cy="50" r="44" fill="url(#b)" stroke="#2f4a66" stroke-width="2.5"/><circle cx="50" cy="50" r="36" stroke="#c8aa6e" stroke-opacity="0.7" stroke-width="2"/>`, '0 0 100 100');
/** 菱形（天数）：on = 选中（亮金描边 + 浅底），done = 已完成 */
const diamond = (on: boolean) => svgR(`<path d="M50 6l44 44-44 44L6 50z" fill="${on ? '#3a3a30' : '#0b0f14'}" stroke="${on ? '#f0e6d2' : '#6a6450'}" stroke-width="${on ? 5 : 4}"/><path d="M50 16l34 34-34 34-34-34z" stroke="${on ? '#c8aa6e' : '#2a2a24'}" stroke-width="2.5" fill="none"/>`, '0 0 100 100');
/** 线末的小菱形 */
const tipD = svg(`<path d="M32 18l14 14-14 14-14-14z" stroke="${G}" stroke-width="5" fill="#0b0f14"/>`);
/** 教程卡顶上的宝石：done = 小青菱形；否则大发光晶体 */
const gemS = svg(`<path d="M32 10l18 22-18 22-18-22z" fill="#2fa6e0" stroke="#0e2a40" stroke-width="3"/><path d="M32 10l18 22-18 22z" fill="#1b7bb8"/>`);
const gemL = svg(`<defs><radialGradient id="q" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#7fe6ff" stop-opacity="0.8"/><stop offset="1" stop-color="#7fe6ff" stop-opacity="0"/></radialGradient></defs><circle cx="32" cy="32" r="30" fill="url(#q)"/><path d="M32 6l13 26-13 26-13-26z" fill="#47c8ff"/><path d="M32 6l13 26-13 26z" fill="#1d8fd6"/><path d="M32 6l-13 26h26z" fill="#a8ecff" fill-opacity="0.6"/>`);
const tick = svg(`<path d="M14 34l12 12 24-26" stroke="#3ec8ff" stroke-width="7" fill="none"/>`);
/** polish5：已完成勾徽章（金边青底圆 + 白勾 + 高光） */
const tickB = svgR(`<defs><linearGradient id="tb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset="0.5" stop-color="#d9b771"/><stop offset="1" stop-color="#7a5a22"/></linearGradient><radialGradient id="tf" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#7fe6ff"/><stop offset="1" stop-color="#127ab0"/></radialGradient></defs><circle cx="50" cy="50" r="46" fill="url(#tb)"/><circle cx="50" cy="50" r="38" fill="url(#tf)"/><path d="M28 52l16 16 30-34" stroke="#ffffff" stroke-width="10" fill="none"/><path d="M20 38a34 34 0 0 1 60-8" stroke="#ffffff" stroke-opacity="0.45" stroke-width="4" fill="none"/>`, '0 0 100 100');
/** 教程图标（9 个，白金线框；自绘） */
const TUT_IC: string[] = [
  `<path d="M14 52C14 30 26 14 52 10c-2 24-14 40-38 42zM14 52l22-24" stroke="#f2b06a" stroke-width="4.5" fill="#7a3a14" fill-opacity="0.65"/>`,
  `<rect x="12" y="12" width="40" height="40" rx="9" stroke="#e8c48a" stroke-width="5" fill="#5a3418" fill-opacity="0.6"/><path d="M22 42l20-20" stroke="#f4e2c0" stroke-width="5"/>`,
  `<path d="M18 30c0-10 6-16 14-16s14 6 14 16v8l-6 6H24l-6-6z" stroke="#eef2f6" stroke-width="4.5"/><path d="M32 14v30M24 30h16" stroke="#eef2f6" stroke-width="3.5"/><circle cx="32" cy="32" r="22" stroke="#eef2f6" stroke-width="3" stroke-dasharray="8 6"/>`,
  `<path d="M18 46V26l14-10 14 10v20z" stroke="#eef2f6" stroke-width="4.5"/><path d="M26 46V34h12v12M14 50h36" stroke="#eef2f6" stroke-width="4"/>`,
  `<circle cx="32" cy="22" r="8" stroke="#eef2f6" stroke-width="4.5"/><path d="M18 50c0-10 6-16 14-16s14 6 14 16" stroke="#eef2f6" stroke-width="4.5"/><circle cx="32" cy="34" r="24" stroke="#eef2f6" stroke-width="3" stroke-dasharray="8 6"/>`,
  `<path d="M20 50V30l12-14 12 14v20M14 30h36M26 50V38h12v12" stroke="#eef2f6" stroke-width="4.5"/>`,
  `<path d="M14 50L44 16M44 16h6v6M22 36l8 8M12 52l6-6" stroke="#eef2f6" stroke-width="4.5"/>`,
  `<path d="M36 6L18 36h14l-4 22 20-32H34z" stroke="#eef2f6" stroke-width="4.5"/>`,
  `<path d="M32 10v40M18 24l14-14 14 14M20 52h24" stroke="#eef2f6" stroke-width="4.5"/>`,
];
const tutIc = (i: number) => svg(TUT_IC[i]);
const tutDia = (i: number, done: boolean) => svgR(`<defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${done ? '#fff0b8' : '#d8c28a'}"/><stop offset="0.5" stop-color="${done ? '#c8aa6e' : '#8a7648'}"/><stop offset="1" stop-color="${done ? '#7a5a22' : '#4a3c20'}"/></linearGradient><linearGradient id="df" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c4660"/><stop offset="1" stop-color="#0f1c2a"/></linearGradient></defs><path d="M50 3l47 47-47 47L3 50z" fill="url(#dg)"/><path d="M50 9l41 41-41 41L9 50z" fill="#0b141e"/><path d="M50 13l37 37-37 37-37-37z" fill="url(#df)" stroke="${done ? '#5ad8ff' : '#3a4a5a'}" stroke-opacity="${done ? 0.85 : 1}" stroke-width="2"/><path d="M50 13l37 37H13z" fill="#ffffff" fill-opacity="0.12"/><path d="M50 5l8 8h-16zM95 50l-8 8V42z" fill="#fff6d8" fill-opacity="0.7"/><g transform="translate(27 27) scale(0.72)">${TUT_IC[i]}</g>`, '0 0 100 100');
const trophy = svgR(`<path d="M100 4l96 96-96 96L4 100z" stroke="#8a7240" stroke-width="3" fill="#0e1822" fill-opacity="0.7"/><path d="M100 22l78 78-78 78-78-78z" stroke="#c8aa6e" stroke-width="2.5" fill="none"/>
<defs><radialGradient id="t" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#8a5ae0"/><stop offset="1" stop-color="#2a1260"/></radialGradient></defs>
<circle cx="100" cy="92" r="46" fill="url(#t)" stroke="#e0b860" stroke-width="4"/><path d="M76 82c0-16 10-26 24-26s24 10 24 26v12l-8 10H84l-8-10z" fill="#e8b44a" stroke="#7a4a10" stroke-width="3"/><path d="M100 56v48M88 80h24" stroke="#7a4a10" stroke-width="4"/>
<path d="M86 138h28l6 18H80z" fill="#c8963c" stroke="#7a4a10" stroke-width="3"/><path d="M96 124h8v14h-8z" fill="#c8963c"/>`, '0 0 200 200');
const vOrn = svg(`<path d="M4 8h20l8 14 8-14h20" stroke="#8a7240" stroke-width="2.5" fill="none"/><path d="M14 4h14l4 7 4-7h14" stroke="#c8aa6e" stroke-width="2" fill="none"/>`, '0 0 64 26', 256, 104);
const vFade = (c: string, a0: number, a1: number) => svg(`<defs><linearGradient id="v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${a0}"/><stop offset="1" stop-color="${c}" stop-opacity="${a1}"/></linearGradient></defs><rect width="100" height="100" fill="url(#v)"/>`, '0 0 100 100', 16, 128);
const hFade = (c: string, stops: [number, number][]) => svg(`<defs><linearGradient id="h" x1="0" x2="1" y1="0" y2="0">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient></defs><rect width="100" height="100" fill="url(#h)"/>`, '0 0 100 100', 256, 16);
/** 多边形底板（视口 w×h，点列） */
const poly = (w: number, h: number, pts: number[][], c0: string, c1: string, a: number, stroke = '') => svg(`<defs><linearGradient id="p" x1="0" x2="0.3" y1="0" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient></defs><path d="M${pts.map(p => p.join(' ')).join('L')}z" fill="url(#p)" fill-opacity="${a}" ${stroke}/>`, `0 0 ${w} ${h}`, 512, Math.round(512 * h / w));

/** 金框暗底箭头按钮（参考图每行右侧） */
function goBtn(f: F, cx: number, cy: number, w: number, h: number, fn: () => void, name: string, label = '') {
  const { R, Q, k } = wrMap(f);
  // polish4：暗蓝海克斯金属键（金渐变倒角框 + 顶部高光 + 切角）替换平底金框
  // pixel_fix_v5：原版任务「→」键 = 近黑平底 + 1px 暗金细边、直角（不是暗蓝海克斯倒角键）
  const bg = P(f.ui, R(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2), 0x11151b, 0x0a0d12, 0.96, 4, { border: 0xa38a58, borderW: Math.max(1, 1.1 * k) }); void hex;
  const fr = null;
  const ic = icon(f, Q(label ? cx + w / 2 - 14 : cx, cy, 13), IC.go, 6);
  const lb = label ? wt(f, cx - 8, cy, label, 9.6, 0xf0e6d2, { anchorX: 'center', ls: 0.08, z: 7 }) : null;
  const hit = hitW(f, cx, cy, w, h, fn, name, 'gold');
  return { bg, fr, ic, lb, hit };
}
/** 底栏页签（总览 / 进度 / 任务）：tabs = [名字, 中心 x][]，seps 分隔线 x，cur 选中 */
function bottomTabs(f: F, tabs: [string, number][], seps: number[], cur: number, onTab: (i: number) => void) {
  const ui = f.ui; const { fr, X, Y, R, Q, FX } = wrMap(f); const el: any = {};
  el.bar = P(ui, FX(351, 393), 0x0b1219, 0x060a0f, 0.97, 6);
  el.line = P(ui, FX(350.6, 351.6), 0x8a7240, 0x8a7240, 1, 7);
  const edges = [-1, ...seps, -2];
  const x0 = edges[cur] === -1 ? fr.x : X(edges[cur]), x1 = edges[cur + 1] === -2 ? fr.x + fr.w : X(edges[cur + 1]);
  el.hi = hexP(ui, { x: x0, y: Y(351.6), w: x1 - x0, h: fr.y + fr.h - Y(351.6) }, { radius: 0, top: 0x2e2914, bottom: 0x0b1219, border: 0, borderW: 0, alpha: 0.9, z: 6 });
  el.glow = icon(f, { x: X(tabs[cur][1]) - (x1 - x0) * 0.35, y: Y(351.6), w: (x1 - x0) * 0.7, h: Y(362) - Y(351.6) }, vFade('#e8c46a', 0.28, 0), 7);
  el.chev = icon(f, Q(tabs[cur][1], 354.5, 12), ICON.chev, 8);
  el.seps = seps.map(x => P(ui, R(x - 0.4, 362, x + 0.4, 384), 0x4a4434, 0x4a4434, 1, 7));
  el.tabs = tabs.map(([t, x], i) => { const l = wt(f, x, 373, t, 11.5, i === cur ? 0xf4efe2 : 0x9d978a, { anchorX: 'center', ls: 0.12, z: 8 }); hitW(f, x, 373, 120, 36, () => { if (i !== cur) onTab(i); }, t, i === cur ? null : 'grid'); return l; });
  return el;
}
function header(f: F, title: string, back: () => void, help = false) {
  const { Q } = wrMap(f); const el: any = {};
  el.back = icon(f, Q(26, 17, 15), ICON.back);
  el.title = mt(f, 44, 17.5, title, 13.5, { pal: 'white', ls: 0.08 }); // pixel_fix_v5：原版 MISSIONS / TUTORIALS 页眉白字、无金线 // polish1：页眉标题 = 鎏金字 + 中心展开金线
  el.hit = hitW(f, 46, 17, 60, 26, back, '返回', 'quit');
  if (help) el.help = icon(f, Q(130, 17, 15), IC.help, 6);
  el.right = [[ICON.tasks, 592], [ICON.chat, 635], [ICON.friends, 677]].map(([u, x]) => icon(f, Q(x as number, 18, 20), u as string));
  return el;
}

// ---------------- 数据（本地示意） ----------------
type Mis = { p: string; t: string; b?: number; g?: number; d: string; pts: number; reset?: string; go: 'play' | 'tuts' };
const TUTS: { t: string; art: string; crop: [number, number, number, number] }[] = [
  { t: '基础教程', art: CH + 'Jinx/splash.jpg', crop: [0.3, 0, 0.62, 1] },
  { t: '峡谷入门', art: RF + 'rift/champ-select-planning-intro.jpg', crop: [0.32, 0.05, 0.62, 0.95] },
  { t: '目标锁定', art: CH + 'Garen/splash.jpg', crop: [0.18, 0, 0.5, 1] },
  { t: '小兵与防御塔|按键', art: CH + 'Morgana/splash.jpg', crop: [0.34, 0, 0.66, 1] },
  { t: '头像锁定|功能', art: CH + 'Caitlyn/splash.jpg', crop: [0.44, 0, 0.76, 1] },
  { t: '补刀', art: CH + 'Ashe/splash.jpg', crop: [0.4, 0, 0.72, 1] },
  { t: '装备购买', art: CH + 'Lux/splash.jpg', crop: [0.3, 0, 0.62, 1] },
  { t: '召唤师技能', art: CH + 'Ezreal/splash.jpg', crop: [0.36, 0, 0.68, 1] },
  { t: '技能升级', art: CH + 'Ahri/splash.jpg', crop: [0.6, 0, 0.92, 1] },
];
const tutDone = (f: F): Set<number> => (f.wrTutDone ??= new Set([0, 1]));
function missionsOf(f: F, tab: number): Mis[] {
  const done = tutDone(f);
  return tab === 0 ? [
    { p: '2/3', t: '点赞队友', b: 30, g: 125, d: '在 3 局对局结束时为至少 1 名玩家点赞', pts: 40, reset: '5 天后重置', go: 'play' },
    { p: '0/3', t: '使用表情', b: 30, g: 125, d: '在 3 局对局中使用表情', pts: 40, reset: '5 天后重置', go: 'play' },
    { p: done.has(2) ? '1/1' : '0/1', t: '目标锁定', d: '完成目标锁定教程', pts: 20, go: 'tuts' },
  ] : [
    { p: '0/1', t: '首胜', b: 50, g: 200, d: '赢得 1 场匹配或人机对局', pts: 60, reset: '1 天后重置', go: 'play' },
    { p: '0/5', t: '补刀能手', b: 40, g: 150, d: '在 1 局对局中击杀 50 个小兵', pts: 40, reset: '6 天后重置', go: 'play' },
    { p: `${done.size}/9`, t: '学无止境', d: '完成全部 9 个教程', pts: 40, go: 'tuts' },
  ];
}

// ================= ① 任务（missions） =================
export function wrMissions(f: F) {
  const ui = f.ui; const { fr, X, Y, R, Q, FX, K } = wrMap(f); const H = f.H.missions = {} as any; const el: Record<string, any> = H.el = {};
  const tab = H.tab = f.wrMisTab ?? 0;
  el.bg = new Icon(ui, fr, RF + 'rift/gameflow-background-dark.jpg', -12, { fit: 'cover' });
  el.dim = hexP(ui, fr, { radius: 0, top: 0x10243a, bottom: 0x0b1a2a, border: 0, borderW: 0, alpha: 0.74, z: -11 });
  el.hd = header(f, '任务', () => f.showHome(), true);
  H.help = hitW(f, 130, 17, 26, 26, () => { if (f.stage === 'missions') { f.wrTutFrom = 'missions'; f.showTutorials(); } }, '帮助');
  // 积分 + 进度条 + 3 个宝箱罐（120 / 240 / 400）
  const pts: number = f.wrMisPts ?? 20; const claimed: Set<string> = (f.wrMisClaimed ??= new Set()); const opened: Set<number> = (f.wrChestOpen ??= new Set());
  // polish4：背景提亮（压暗层 0.86 → 0.74）+ 顶部冷蓝光晕
  el.top = glow(ui, { x: fr.x, y: fr.y - K(60), w: fr.w, h: K(200) }, radial('#3f8fd8', [[0, 0.5], [0.6, 0.14], [1, 0]]), { z: -10, opacity: 0.6 });
  el.ptIc = icon(f, Q(31, 68, 17), IC.point, 6); el.ptT = wt(f, 44, 68.5, String(pts), 10.5, 0xe8eef2);
  el.track = hexP(ui, R(101, 62.5, 679, 73.5), { radius: K(5.5), top: 0x07111c, bottom: 0x0d1a28, border: 0x2e4660, borderW: 1.2, alpha: 0.95, z: 3 });
  const fx1 = 103 + 574 * Math.min(1, pts / 400);
  el.fill = hexP(ui, R(103, 65, fx1, 71), { radius: K(3), top: 0x7fe0ff, bottom: 0x1d8fd0, border: 0, borderW: 0, alpha: 1, z: 4 });
  // polish4：进度条青蓝流光（头部光团呼吸 + 一道沿填充段来回扫的亮带）
  el.fillHead = glow(ui, Q(fx1, 68, 26), radial('#9ff0ff', [[0, 0.95], [0.35, 0.4], [1, 0]]), { z: 5, opacity: 0.9, pulse: [1.6, 0.12] });
  { const sw = K(26), x0 = X(103), x1 = X(fx1); const sh = glow(ui, { x: x0, y: Y(64.5), w: sw, h: Y(71.5) - Y(64.5) }, radial('#e8fbff', [[0, 0.8], [1, 0]], 128, 32), { z: 5, opacity: 0.8 }); el.fillSheen = sh;
    if (x1 - x0 > sw) onTick(ui, sh.obj, (_d, t) => { sh.obj.position.x = ((t * 0.45) % 1) * (x1 - x0 - sw); }); else sh.obj.visible = false; }
  el.band = icon(f, FX(74, 120), vFade('#1d3550', 0.55, 0), -6);
  const caps: [number, number, string, string][] = [[192.4, 120, '#7fe86a', '#1f6a2a'], [389.6, 240, '#7fe0ff', '#1a5a8a'], [586.8, 400, '#e07fff', '#5a1a8a']];
  // polish4：积分宝箱 = 可领取态（积分够、未开）持续轻抖 + 海克斯金青光环 Lottie（循环）；点一下播开箱光爆 Lottie，记为已开（压暗 + 金勾）
  el.caps = caps.map(([x, n, c1, c2]) => {
    const can = pts >= n && !opened.has(n), done = opened.has(n);
    const b = icon(f, Q(x, 68, 50), bowl, 5), c = icon(f, Q(x, 66, 38), capsule(c1, c2), 6);
    const t = wt(f, x, 94.5, String(n), 11, can ? 0xffe6a8 : 0xf4f0e6, { anchorX: 'center', z: 7, outlineWidth: '6%', outlineColor: 0x000000 });
    if (done) { (c as any).mat && ((c as any).mat.opacity = 0.45); icon(f, Q(x + 13, 80, 14), svg(`<circle cx="32" cy="32" r="26" fill="#0d1a28" stroke="${G}" stroke-width="5"/><path d="M19 33l9 9 17-19" stroke="#fff4dc" stroke-width="7" fill="none"/>`), 8); }
    if (can) {
      onTick(ui, c.obj, (_d, tt) => { const ph = tt % 1.6; const a = ph < 0.5 ? Math.sin(ph * 40) * (1 - ph / 0.5) : 0; c.obj.rotation.z = a * 0.09; c.obj.position.y = -Math.abs(a) * K(1.5); });
      const fire = () => wrLottie(ui, 'chestIdle', X(x), Y(68), K(84), { loop: true, anchor: c.obj, z: 55 }); requestAnimationFrame(fire);
      hitW(f, x, 68, 56, 56, () => { if (f.stage !== 'missions' || opened.has(n)) return; opened.add(n); wrLottie(ui, 'chestOpen', X(x), Y(68), K(150), { z: 61 }); f.showMissions(); }, '宝箱' + n, 'gold');
    }
    return [b, c, t];
  });
  // 页签：常规 | 挑战
  el.tab0 = wt(f, 24, 132, '常规', 12, tab === 0 ? 0xf0e6d2 : 0x8d96a0, { ls: 0.12 });
  el.tab1i = icon(f, Q(130, 132, 11), IC.chalTab, 6); el.tab1 = wt(f, 140, 132, '挑战', 12, tab === 1 ? 0xf0e6d2 : 0x8d96a0, { ls: 0.12 });
  el.tabLine = P(ui, FX(147, 147.9), 0x2e4660, 0x2e4660, 1, 3);
  const ux0 = tab === 0 ? X(0) - K(59) : X(118), ux1 = tab === 0 ? X(116) : X(214);
  el.under = hexP(ui, { x: Math.max(fr.x, ux0), y: Y(146.4), w: ux1 - Math.max(fr.x, ux0), h: Y(148.2) - Y(146.4) }, { radius: 0, top: 0xc8aa6e, bottom: 0xc8aa6e, border: 0, borderW: 0, alpha: 1, z: 4 });
  el.underC = icon(f, Q(tab === 0 ? 58 : 166, 145, 9), svg(`<path d="M18 40l14-14 14 14z" fill="${G}"/>`), 5);
  hitW(f, 46, 132, 80, 30, () => { if (f.stage === 'missions' && f.wrMisTab !== 0) { f.wrMisTab = 0; f.showMissions(); } }, '常规');
  hitW(f, 158, 132, 80, 30, () => { if (f.stage === 'missions' && f.wrMisTab !== 1) { f.wrMisTab = 1; f.showMissions(); } }, '挑战');
  // 任务行（第 3 行露一半，同参考图）
  const go = (m: Mis) => () => { if (f.stage !== 'missions') return; if (m.go === 'tuts') { f.wrTutFrom = 'missions'; f.showTutorials(); } else f.showMode(); };
  H.rows = missionsOf(f, tab).map((m, i) => {
    const cy = [194.5, 280, 366][i]; const o: any = {};
    o.band = P(ui, FX(cy - 40.5, cy + 40.5), 0x1c3a58, 0x163250, 0.64, 1); // pixel_fix_v3 P2-6：行底提亮约 10%
    if (i) o.sep = P(ui, FX(cy - 42.6, cy - 41.6), 0x2a4560, 0x2a4560, 1, 2);
    o.ring = icon(f, Q(44, cy, 52), ring('#4f6578', 2.2, false, 47), 3);
    o.p = wt(f, 44, cy, m.p, 10, 0xe6eaee, { anchorX: 'center' });
    const two = m.b != null;
    o.t = wt(f, 102, two ? cy - 20.5 : cy - 9, m.t, 12.5, 0xf2ece0, { ls: 0.08 });
    if (two) { o.bi = icon(f, Q(107, cy, 10), IC.crystal, 5); o.bt = wt(f, 115.5, cy + 0.3, String(m.b), 9.6, 0xc4ccd4); o.gi = icon(f, Q(145, cy, 10), IC.coin, 5); o.gt = wt(f, 153.5, cy + 0.3, String(m.g), 9.6, 0xc4ccd4); }
    o.d = wt(f, 102, two ? cy + 17 : cy + 6.5, m.d, 8.2, 0x9aa8b6);
    o.box = P(ui, R(471, cy - 28.5, 508, cy + 17), 0x0e1c2b, 0x0a1622, 0.9, 3); o.boxF = box(ui, R(471, cy - 28.5, 508, cy + 17), 0x5f7a8e, 1, 4);
    o.pi = icon(f, Q(489.5, cy - 11, 21), IC.point, 5); o.pt = wt(f, 489.5, cy + 8, String(m.pts), 9.6, 0xeef2f4, { anchorX: 'center' });
    if (m.reset) o.reset = wt(f, 587.4, cy - 30.5, m.reset, 8.2, 0xa8b2bc, { anchorX: 'center' });
    const [a0, a1] = m.p.split('/').map(Number); const full = a0 >= a1;
    if (full && claimed.has(m.t)) { o.got = wt(f, 587.4, cy - 5.5, '已领取', 10, 0x8fa0b0, { anchorX: 'center', ls: 0.12 }); }
    else if (full) {
      // polish4：可领取 = 鎏金海克斯键「领取」+ 金光；点一下播打钩 + 金青星光爆发 Lottie，积分入账（本地示意数据）
      const bx = 587.4, by = cy - 5.5, bw = 103.7, bh = 26;
      o.cg = glow(ui, Q(bx, by, 150), radial('#f0c868', [[0, 0.5], [0.5, 0.15], [1, 0]]), { z: 3, opacity: 0.7, pulse: [1.8, 0.06] });
      o.cb = hex(ui, R(bx - bw / 2, by - bh / 2, bx + bw / 2, by + bh / 2), 'gold', { z: 4, cut: 5 * K(1) });
      o.cl = mt(f, bx, by, '领取', 11.5, { anchorX: 'center', pal: 'white', ls: 0.3, z: 7 });
      hitW(f, bx, by, bw, bh, () => { if (f.stage !== 'missions' || claimed.has(m.t)) return; claimed.add(m.t); f.wrMisPts = pts + m.pts; wrLottie(ui, 'claim', X(bx), Y(by), K(110), { z: 61 }); f.showMissions(); }, '领取' + i, 'gold');
    } else o.go = goBtn(f, 587.4, cy - 5.5, 103.7, 26, go(m), '前往' + i);
    return o;
  });
}
export function buildWRMissions(f: F) { const sc: Screen = f.scr.missions ?? (f.scr.missions = new Screen(f.ui, 'f_missions')); sc.clear(); sc.build(() => { wrMissions(f); pageEnter(f.ui, sc.root, 'missions'); }); }

// ================= ②③ 活动任务：学院（academy-missions）/ 诺克萨斯兄弟会（noxian-brotherhood-missions） =================
const ACAD_DAYS: Mis[][] = [
  [{ p: '0/2', t: '使用召唤师技能', g: 120, b: 35, d: '使用召唤师技能 2 次', pts: 0, go: 'play' }, { p: '0/3', t: '释放终极技能', g: 120, b: 35, d: '释放终极技能 3 次', pts: 0, go: 'play' }, { p: '0/1', t: '补刀入门', g: 120, b: 35, d: '在 1 局对局中击杀 20 个小兵', pts: 0, go: 'play' }],
  [{ p: '0/1', t: '摧毁防御塔', g: 120, b: 35, d: '摧毁 1 座防御塔', pts: 0, go: 'play' }, { p: '0/2', t: '购买装备', g: 120, b: 35, d: '在对局中购买 2 件装备', pts: 0, go: 'play' }, { p: '0/1', t: '目标锁定', g: 120, b: 35, d: '完成目标锁定教程', pts: 0, go: 'tuts' }],
  [{ p: '0/3', t: '参与击杀', g: 150, b: 40, d: '参与击杀 3 次', pts: 0, go: 'play' }, { p: '0/1', t: '团队胜利', g: 150, b: 40, d: '赢得 1 场对局', pts: 0, go: 'play' }, { p: '0/2', t: '回城补给', g: 150, b: 40, d: '回城 2 次', pts: 0, go: 'play' }],
  [{ p: '0/5', t: '击杀野怪', g: 150, b: 40, d: '击杀 5 组野怪', pts: 0, go: 'play' }, { p: '0/1', t: '插眼', g: 150, b: 40, d: '放置 1 个守卫', pts: 0, go: 'play' }, { p: '0/1', t: '头像锁定', g: 150, b: 40, d: '完成头像锁定教程', pts: 0, go: 'tuts' }],
  [{ p: '0/1', t: '学院毕业', g: 200, b: 50, d: '完成 1 场匹配对局', pts: 0, go: 'play' }, { p: '0/3', t: '连续出战', g: 200, b: 50, d: '完成 3 场对局', pts: 0, go: 'play' }, { p: '0/1', t: '击杀峡谷先锋', g: 200, b: 50, d: '与队友击杀 1 次峡谷先锋', pts: 0, go: 'play' }],
];
const NOX_MIS: { t: string; d: string; d2: string }[] = [
  { t: '兄弟同心', d: '与队友合计获得 200,000 金币', d2: '获得 40,000 金币' },
  { t: '斩草除根', d: '与队友合计击杀 500 个小兵', d2: '击杀 150 个小兵' },
];
export function wrEvent(f: F) {
  const ui = f.ui; const { fr, X, Y, R, Q, FX, K, k } = wrMap(f); const H = f.H.event = {} as any; const el: Record<string, any> = H.el = {};
  const nox = (H.key = f.wrEvKey === 'noxian' ? 'noxian' : 'academy') === 'noxian';
  const tabs: [string, number][] = nox ? [['总览', 118.7], ['进度', 354], ['任务', 584]] : [['总览', 174], ['任务', 524]];
  const tab = H.tab = Math.min(f.wrEvTab ?? tabs.length - 1, tabs.length - 1); const misTab = tab === tabs.length - 1;
  const stage = () => f.stage === 'event';
  // 底：纯色渐变 + 右侧斜切大底板 + 左侧人物原画（左缘压暗）
  const BC = nox ? '#1e0e11' : '#0b1526', bc = nox ? 0x1e0e11 : 0x0b1526; // 底色纯色，和原画右缘 / 下缘渐隐同色，避免接缝
  el.base = hexP(ui, fr, { radius: 0, top: bc, bottom: bc, border: 0, borderW: 0, alpha: 1, z: -12 });
  // pixel_fix_v5：学院主图（加宽版）已自带官方斜向光带；自绘斜带伸进左侧安全区会露出一块偏亮的竖条 → 不再画
  if (false as boolean) el.stripe = icon(f, R(-60, 40, 330, 351), poly(390, 311, [[230, 0], [330, 0], [100, 311], [0, 311]], '#1d3f72', '#0e2240', 0.75), -11);
  el.slab = icon(f, R(nox ? 190 : 200, nox ? 61 : 58, 760, 351), nox ? poly(570, 290, [[110, 0], [570, 0], [570, 290], [0, 290]], '#5e2830', '#2c1216', 0.72) : poly(560, 293, [[120.7, 0], [560, 0], [560, 293], [25, 293]], '#2e4c78', '#1a2f50', 0.9), -10);
  const art = nox ? { url: '/ref/wr/wr_noxian_duo.jpg', r: R(0, 0, 304, 351), crop: [0, 0, 1, 1] as [number, number, number, number] } : { url: CH + 'Ashe/splash.jpg', r: R(-50, 0, 330, 351), crop: [0.36, 0, 0.92, 1] as [number, number, number, number] };
  // pixel_fix_v3 P1-6：诺克萨斯 = 官方德莱厄斯 + 德莱文双人主图（官方 19 去字，/ref/wr/wr_noxian_duo.jpg，运行时素材不进 git），按参考空间 1:1 铺在 R(0,0,304,351)；
  //   左侧超出参考宽的条用暗底色补（原图左缘本来就是暗底）；缺图时 Icon 回退骨架 → 下层仍是纯色底
  if (nox) el.art0 = new Icon(ui, { x: fr.x, y: art.r.y, w: art.r.x + art.r.w - fr.x, h: art.r.h }, CH + 'Darius/splash.jpg', -9.5, { fit: 'cover', crop: [0.08, 0, 0.66, 1], opacity: 0.25 });
  el.art = nox ? new Icon(ui, art.r, art.url, -9, { fit: 'stretch' }) : new Icon(ui, { x: fr.x, y: art.r.y, w: art.r.x + art.r.w - fr.x, h: art.r.h }, art.url, -9, { fit: 'cover', crop: art.crop, opacity: 0.05 }); // pixel_fix_v5：0.35 → 0.05（学院主图已加宽；原画在左侧安全区透出一条偏亮竖条，只留极淡兜底）
  // pixel_fix_v3：学院 = 官方掠夺者艾希主图（官方 02 去字，/ref/wr/wr_academy_art.jpg，不进 git），按参考空间 1:1 铺；下层默认艾希原画只作缺图兜底
  // pixel_fix_v5：主图加宽到 R(0,0,272,351)（官方 02 去字，含整把弓和右臂），右缘 200→272 / 下缘 300→351 自带透明渐隐（PNG alpha，运行时素材不进 git），
  //   不再在 215 处硬切出一条竖直接缝；下层默认艾希原画压到 0.12（只作缺图兜底），左侧安全区不再透出一条偏亮的竖条
  if (!nox) { el.artRef = new Icon(ui, R(0, 0, 272, 351), '/ref/wr/wr_academy_art_wide.png', -8.8, { fit: 'stretch', noSkel: true }); el.safeL = icon(f, { x: fr.x, y: fr.y, w: X(10) - fr.x, h: Y(351) - fr.y }, hFade(BC, [[0, 1], [0.82, 0.9], [1, 0]]), -8.6); }
  el.artFadeR = icon(f, nox ? R(262, 0, 305, 351) : R(250, 0, 345, 351), hFade(BC, nox ? [[0, 0], [1, 0.9]] : [[0, 0], [0.75, 0.85], [1, 1]]), -8);
  el.artFadeB = icon(f, { x: fr.x, y: Y(nox ? 300 : 230), w: X(nox ? 305 : 345) - fr.x, h: Y(351) - Y(nox ? 300 : 230) }, vFade(BC, 0, nox ? 0.5 : 0.92), -8);
  el.artFadeL = icon(f, { x: fr.x, y: fr.y, w: X(60) - fr.x, h: Y(351) - fr.y }, hFade(BC, [[0, 0.6], [1, 0]]), -8);
  // 右上关闭
  el.close = icon(f, Q(658.4, 30.7, 15), IC.close, 8);
  H.close = hitW(f, 658.4, 30.7, 30, 30, () => f.showHome(), '关闭', 'quit');
  // 左下：标题 / 活动时间 / 说明 / 奖励
  if (nox) {
    // pixel_fix_v3 P1-6：标题 = 米白斜体衬线感（原版 NOXIAN BROTHERHOOD 白色斜体），不再是金色粗黑体
    // pixel_fix_v5：原版 NOXIAN BROTHERHOOD 字高约 27 px（参考空间）且更宽 → 字号 27 → 30.5，行距跟着拉开
    el.t1 = mt(f, 266, 196, '诺克萨斯', 30.5, { anchorX: 'right', ls: 0.08, pal: 'cream', italic: true, stroke: 0.04, shadow: 1.4 });
    el.t2 = mt(f, 266, 233.5, '兄弟会', 30.5, { anchorX: 'right', ls: 0.08, pal: 'cream', italic: true, stroke: 0.04, shadow: 1.4 });
    el.help = icon(f, Q(281, 240, 11), IC.helpW, 7);
    el.when = wt(f, 261.3, 267.5, '活动时间 12/10 - 12/23', 10.2, 0xf0e6d2, { anchorX: 'right', ls: 0.04 });
    el.line = P(ui, R(106, 284.6, 263, 285.5), 0x8a7240, 0x8a7240, 1, 6); el.lineD = icon(f, Q(265.5, 285, 9), tipD, 7);
    el.d1 = wt(f, 213, 307, '完成任务即可解锁诺克萨斯活动饰品，', 7.6, 0xd8cfc0, { anchorX: 'right' });
    el.d2 = wt(f, 213, 318.6, '并可免费获得德莱厄斯！', 7.6, 0xd8cfc0, { anchorX: 'right' });
    el.tk = icon(f, Q(230.6, 313.8, 25), IC.token, 7); el.tkN = wt(f, 248, 314, '0', 13, 0xf4f0e6);
  } else {
    el.t1 = mt(f, 300, 266, '掠夺者 艾希', 30, { anchorX: 'right', ls: 0.06, pal: 'ice', italic: true, stroke: 0.05, shadow: 1.3 }); // pixel_fix_v5：原版 MARAUDER ASHE 是冰蓝→白渐变、字更大（26.5 → 30） // pixel_fix_v3 P2-10：放大约 20% + 斜体衬线感（原版 MARAUDER ASHE）
    el.line = P(ui, R(92, 289.6, 297, 290.5), 0x8a7240, 0x8a7240, 1, 6); el.lineD = icon(f, Q(299.5, 290, 9), tipD, 7);
    const day = f.wrEvDay ?? 0;
    el.d0 = wt(f, 201, 307, `第 ${day + 1} 天奖励`, 10, 0xf0ece4, { anchorX: 'right' });
    el.d1 = wt(f, 201, 320, '完成全部任务后点击领取：', 7.4, 0xa8b0bc, { anchorX: 'right' });
    el.r1 = [P(ui, R(220.4, 302, 255.9, 337.7), 0x1a1410, 0x0c0a08, 0.95, 6, { border: 0x9a8350, borderW: 1 }), icon(f, R(222, 303.6, 254.3, 336.1), IC.thumb, 7)];
    el.r2 = [P(ui, R(262.7, 302, 298.2, 337.7), 0x0c1a26, 0x08121c, 0.95, 6, { border: 0x9a8350, borderW: 1 }), icon(f, Q(280.4, 317, 24), IC.crystal, 7), wt(f, 296.5, 332.5, String(200 + day * 50), 7.4, 0xffffff, { anchorX: 'right', z: 8, outlineWidth: '8%', outlineColor: 0x000000 })];
  }
  // 右侧内容
  const go = (m: { go: string }) => () => { if (!stage()) return; if (m.go === 'tuts') { f.wrTutFrom = 'event'; f.showTutorials(); } else f.showMode(); };
  H.rows = [];
  if (misTab && !nox) {
    const day = H.day = f.wrEvDay ?? 0;
    el.dayT = wt(f, 341, 99.5, '天数', 13, 0xd8c08a, { ls: 0.1 });
    const xs = [406, 468.7, 531.5, 594.3, 657];
    el.dayLine = xs.slice(1).map((x, i) => P(ui, R(xs[i] + 15, 98.4, x - 15, 100.2), 0x6a6450, 0x5a5444, 1, 4));
    el.days = xs.map((x, i) => { const d = icon(f, Q(x, 99, 36), diamond(i === day), 5); const n = wt(f, x, 99.5, String(i + 1), 12, i === day ? 0xf4f0e6 : 0x8a8a80, { anchorX: 'center', z: 7 }); hitW(f, x, 99, 40, 40, () => { if (stage() && f.wrEvDay !== i) { f.wrEvDay = i; f.showEvent(); } }, `第${i + 1}天`); return [d, n]; });
    el.sub = wt(f, 327.5, 138, day === 0 ? '完成下列任务，解锁今日奖励' : `第 ${day + 1} 天的任务会在前一天完成后开放`, 8.2, 0xb8c4d2);
    H.rows = ACAD_DAYS[day].map((m, i) => {
      const c = [181.2, 250.8, 317.3][i], hh = i === 2 ? 30.7 : 32.4; const o: any = {};
      o.bg = P(ui, R(327.5, c - hh, 687, c + hh), 0x1f3150, 0x1a2a45, 0.94, 2); // pixel_fix_v5：原版任务行比大底板更暗（#22304e），不是更亮
      o.ring = icon(f, Q(356, c, 37), ring('#6a80a0', 2.4, false, 47), 3); o.p = wt(f, 356, c, m.p, 9.6, 0xe8ecf2, { anchorX: 'center' });
      o.t = wt(f, 383.5, c - 15.3, m.t, 12, 0xf2eee6, { ls: 0.06 });
      o.gi = icon(f, Q(389, c + 1.7, 10), IC.coin, 5); o.gt = wt(f, 397.5, c + 2, String(m.g), 9.6, 0xd8dee6);
      o.bi = icon(f, Q(451.7, c + 1.7, 10), IC.crystal, 5); o.bt = wt(f, 460, c + 2, String(m.b), 9.6, 0xd8dee6);
      o.d = wt(f, 383.5, c + 15.3, m.d, 7.4, 0xa8b4c4);
      if (i !== 1) o.help = icon(f, Q(390 + m.d.length * 7.3 + 6, c + 15.3, 9), IC.helpW, 5);
      o.go = goBtn(f, 646.85, c - 0.25, 58.7, 24.5, go(m), '前往' + i);
      return o;
    });
  } else if (misTab && nox) {
    H.rows = NOX_MIS.map((m, i) => {
      const t = [87.3, 209.5][i]; const o: any = {};
      o.bg = new Panel(ui, R(320.7, t, 685.7, t + 115.3), { radius: 0, top: 0x3c1a20, bottom: 0x301418, border: 0x4a2a2e, borderW: 1, alpha: 0.8, z: 2 }); // pixel_fix_v3 P1-6：暗红低饱和细边（去亮粉金属框）
      o.r1 = icon(f, Q(352.7, t + 32.1, 35), ring('#9a7070', 2.4, false, 47), 3); o.p1 = wt(f, 352.7, t + 32.1, '0%', 9.6, 0xf0e6e0, { anchorX: 'center' });
      o.t = wt(f, 380.7, t + 16.4, m.t, 11.5, 0xf4ece2, { ls: 0.06 });
      o.ti = icon(f, Q(386, t + 34.1, 10.5), IC.token, 5); o.tt = wt(f, 394, t + 34.4, '1', 9, 0xe8dcd4);
      o.bi = icon(f, Q(418, t + 34.1, 10), IC.crystal, 5); o.bt = wt(f, 426, t + 34.4, '225', 9, 0xe8dcd4);
      o.d = wt(f, 380.7, t + 47.1, m.d, 7.4, 0xc4b0a8);
      o.orL = P(ui, R(382, t + 65.1, 539, t + 65.9), 0x8a6262, 0x8a6262, 0.9, 3);
      o.orB = hexP(ui, R(383, t + 61.2, 398, t + 69.8), { radius: K(4.3), top: 0x6a5050, bottom: 0x4a3838, border: 0x9a7a7a, borderW: 1, alpha: 1, z: 4 });
      o.orT = wt(f, 390.5, t + 65.6, '或', 6.2, 0xf0e6e0, { anchorX: 'center', z: 5 });
      o.r2 = icon(f, Q(352.7, t + 86, 35), ring('#9a7070', 2.4, false, 47), 3); o.p2 = wt(f, 352.7, t + 86, '0%', 9.6, 0xf0e6e0, { anchorX: 'center' });
      o.d2 = wt(f, 380.7, t + 87.4, m.d2, 7.6, 0xc4b0a8);
      o.go = goBtn(f, 645, t + 58.4, 58, 24, go({ go: 'play' }), '前往' + i);
      return o;
    });
  } else if (nox && tab === 1) {
    // 进度：徽记里程碑（1 / 3 / 5 / 8 / 10）
    el.pT = wt(f, 340, 98, '活动进度', 13, 0xf0e6d2, { ls: 0.1 });
    el.pS = wt(f, 340, 116, '收集诺克萨斯徽记，解锁下列奖励', 8.2, 0xc8b4ac);
    el.track = hexP(ui, R(350, 196, 668, 202), { radius: K(3), top: 0x1a0a0c, bottom: 0x2a1214, border: 0x6e3a40, borderW: 1, alpha: 1, z: 3 });
    const ms: [number, string][] = [[1, '饰品 · 头像框'], [3, '表情 · 怒吼'], [5, '德莱厄斯'], [8, '守卫皮肤'], [10, '饰品 · 战旗']];
    H.miles = ms.map(([n, t], i) => { const x = 370 + i * 72; return [P(ui, R(x - 22, 136, x + 22, 180), 0x3a171c, 0x24100f, 0.95, 4, { border: 0x9a6a50, borderW: 1 }), i === 2 ? new Icon(ui, R(x - 21, 137, x + 21, 179), CH + 'Darius/icon.png', 5, {}) : icon(f, Q(x, 158, 26), i % 2 ? IC.thumb : IC.token, 5), icon(f, Q(x, 199, 12), tipD, 5), wt(f, x, 216, `${n} 徽记`, 8.4, 0xf0e6d2, { anchorX: 'center' }), wt(f, x, 230, t, 7, 0xb8a8a0, { anchorX: 'center' })]; });
    el.pNow = wt(f, 340, 262, '当前：0 徽记', 9.6, 0xe9c47c);
    el.pGo = goBtn(f, 610, 262, 120, 26, () => { if (stage()) { f.wrEvTab = 2; f.showEvent(); } }, '去做任务', '去做任务');
  } else {
    // 总览
    el.oT = wt(f, 340, 98, nox ? '诺克萨斯兄弟会' : '新手学院', 15, nox ? 0xe9c47c : 0xdce8f4, { ls: 0.1 });
    el.oS = wt(f, 340, 120, nox ? '与队友并肩作战，完成活动任务收集徽记，兑换诺克萨斯活动奖励。' : '连续 5 天完成每日任务，领取每日奖励，第 5 天解锁寒冰射手 艾希。', 8.2, nox ? 0xd8c4bc : 0xb8c4d2, { maxWidth: K(330), lineHeight: 1.4 });
    H.over = [0, 1, 2, 3, 4].map(i => { const x = 372 + i * 70; const c = nox ? 0x3a171c : 0x1c3150; return [P(ui, R(x - 26, 150, x + 26, 210), c, c, 0.95, 4, { border: 0x9a8350, borderW: 1 }), i === 4 ? new Icon(ui, R(x - 25, 151, x + 25, 209), nox ? CH + 'Darius/icon.png' : CH + 'Ashe/icon.png', 5, { fit: 'cover' }) : icon(f, Q(x, 180, 30), i % 2 ? IC.crystal : nox ? IC.token : IC.thumb, 5), wt(f, x, 222, nox ? ['1 徽记', '3 徽记', '5 徽记', '8 徽记', '10 徽记'][i] : `第 ${i + 1} 天`, 8.4, 0xe8e2d6, { anchorX: 'center' })]; });
    el.oGo = goBtn(f, 610, 262, 120, 26, () => { if (stage()) { f.wrEvTab = tabs.length - 1; f.showEvent(); } }, '查看任务', '查看任务');
  }
  el.tabs = bottomTabs(f, tabs, nox ? [237.4, 469.4] : [349.3], tab, i => { if (stage()) { f.wrEvTab = i; f.showEvent(); } });
  void k;
}
export function buildWREvent(f: F) { const sc: Screen = f.scr.event ?? (f.scr.event = new Screen(f.ui, 'f_event')); sc.clear(); sc.build(() => { wrEvent(f); pageEnter(f.ui, sc.root, 'event' + (f.wrEvKey ?? '')); }); }

// ================= ④ 教程列表（tutorials） =================
export function wrTutorials(f: F) {
  const ui = f.ui; const { fr, R, Q, K, k, Y } = wrMap(f); const H = f.H.tuts = {} as any; const el: Record<string, any> = H.el = {};
  const done = tutDone(f); const curI = [0, 1, 2, 3, 4, 5, 6, 7, 8].find(n => !done.has(n)) ?? -1; const off = H.off = Math.max(0, Math.min(TUTS.length - 5, f.wrTutOff ?? 0));
  el.bg = new Icon(ui, fr, RF + 'rift/gameflow-background-dark.jpg', -12, { fit: 'cover' });
  el.dim = hexP(ui, fr, { radius: 0, top: 0x1a4668, bottom: 0x0f2c48, border: 0, borderW: 0, alpha: 0.62, z: -11 });
  el.lightC = glow(ui, { x: fr.x, y: Y(0), w: fr.w, h: Y(300) - Y(0) }, radial('#38c6f4', [[0, 0.34], [0.6, 0.1], [1, 0]]), { z: -10, opacity: 0.8 }); // polish5：提亮底板（冷青 + 暖金）
  el.lightG = glow(ui, { x: fr.x, y: Y(230), w: fr.w, h: Y(430) - Y(230) }, radial('#d9b771', [[0, 0.2], [0.6, 0.05], [1, 0]]), { z: -10, opacity: 0.8 });
  el.hd = header(f, '教程', () => (f.wrTutFrom === 'event' ? f.showEvent() : f.wrTutFrom === 'home' ? f.showHome() : f.showMissions()));
  const xs = [47.8, 180.8, 313.9, 446.9, 580], cw = 107.8;
  H.cards = xs.map((x0, j) => {
    const i = off + j, T = TUTS[i], dn = done.has(i), cx = x0 + cw / 2; const o: any = { i };
    o.bg = P(ui, R(x0, 64.8, x0 + cw, 240.2), 0x0b141e, 0x070d14, 0.98, 2);
    o.art = new Icon(ui, R(x0 + 2.5, 67.5, x0 + cw - 2.5, 237.5), T.art, 3, { fit: 'cover', crop: T.crop, ...(dn ? { opacity: 0.62 } : {}) });
    // pixel_fix_v3：前 5 张卡面 = 官方卡面（官方 23 去图标 / 字，/ref/wr/tut_card_i.jpg，已含完成态的青色压暗），盖在原卡面上；缺图时保持原卡面
    const refArt = i < 5 ? new Icon(ui, R(x0 + 2.5, 67.5, x0 + cw - 2.5, 237.5), '/ref/wr/tut_card_' + i + '.jpg', 3.5, { fit: 'stretch', noSkel: true }) : null; void refArt;
    if (dn && i >= 5) o.tint = P(ui, R(x0 + 2.5, 67.5, x0 + cw - 2.5, 237.5), 0x1a6a8a, 0x0e3048, 0.3, 4);
    o.fadeB = icon(f, R(x0 + 2.5, 150, x0 + cw - 2.5, 237.5), vFade('#07101a', 0, 0.72), 4);
    o.lit = i < 5 ? null : glow(ui, R(x0 + 2.5, 67.5, x0 + cw - 2.5, 160), radial(dn ? '#7fd8f0' : '#cfe8ff', [[0, 0.28], [1, 0]]), { z: 4, opacity: 0.8 }); // polish5：卡面提亮（官方卡面不再叠）
    const cur = i === curI;
    // pixel_fix_v3 P2-9：原版当前卡没有金色外发光，只是边框亮一档
    // pixel_fix_v5：当前卡仍带金色外辉 + 青色内线（box 亮色自动走 frameSel）→ 改 noGlow，只把边框提亮一档
    o.fr = box(ui, R(x0, 64.8, x0 + cw, 240.2), dn ? 0x8a7440 : cur ? 0xe6c98a : 0xa88a50, Math.max(1, (cur ? 1.5 : 1.3) * k), 5, true);
    o.fr2 = box(ui, R(x0 + 3.5, 68.3, x0 + cw - 3.5, 236.7), 0x3a3424, Math.max(0.6, 0.7 * k), 5);
    o.gemTop = icon(f, Q(cx, 63.5, 11), gemS, 6);
    o.mark = dn ? icon(f, Q(cx, 86, 21), tickB, 6) : icon(f, Q(cx, 87, 30), gemL, 6);
    o.ic = icon(f, Q(cx, 176, 27), tutIc(i), 6);
    const [a, b = ''] = T.t.split('|'); const two = !!b;
    o.t = wt(f, cx, two ? 197 : 203.3, a, 10, 0xf2eee6, { anchorX: 'center', ls: 0.06, outlineWidth: '5%', outlineColor: 0x000000 });
    if (b) o.t2 = wt(f, cx, 211, b, 10, 0xf2eee6, { anchorX: 'center', ls: 0.06, outlineWidth: '5%', outlineColor: 0x000000 });
    o.orn = [P(ui, R(x0 + 18, 223, x0 + cw - 18, 223.8), 0x8a7240, 0x8a7240, 0.9, 6), icon(f, Q(cx, 226, 9), ICON.chev, 6, { opacity: 0.8 })];
    o.hit = hitW(f, cx, 152.5, cw, 175, () => { if (f.stage !== 'tuts') return; f.wrTut = i; f.wrTLoadP = 0; f.showTLoad(); }, T.t.replace('|', ''), 'gold');
    return o;
  });
  // 下排 9 个教程图标 + 奖杯 + 完成数
  const ix = [78.5, 131, 182.9, 235.4, 287.2, 339.8, 392.3, 444.9, 496.7];
  const dMax = Math.max(-1, ...[...done].filter(n => n < ix.length)); const ly = 310.4;
  el.pTrack = P(ui, R(ix[0], ly - 0.9, ix[8], ly + 0.9), 0x2a4a62, 0x1a2c40, 1, 2); // polish5：节点连线 + 已完成段青蓝发光
  if (dMax >= 0) { el.pFill = P(ui, R(ix[0], ly - 1.1, ix[dMax], ly + 1.1), 0x7fe6ff, 0x38c6f4, 1, 3); el.pGlow = glow(ui, R(ix[0] - 6, ly - 7, ix[dMax] + 6, ly + 7), radial('#38c6f4', [[0, 0.9], [0.5, 0.35], [1, 0]], 256, 32), { z: 3, opacity: 0.9, pulse: [2.2, 0.05] }); }
  el.pTail = P(ui, R(ix[8] + 24, ly - 0.7, 555, ly + 0.7), 0x6a5a36, 0x6a5a36, 0.8, 2);
  el.tGlow = glow(ui, Q(603.8, 310.4, 130), radial('#ffcf70', [[0, 0.3], [0.5, 0.1], [1, 0]]), { z: 4, opacity: 0.6 }); el.tDust = new Dust(ui, R(570, 268, 638, 350), { n: 14, z: 8, size: 6, c: 0xfff2c8, c2: 0xd9b771, opacity: 0.9, seed: 11 }); // pixel_fix_v3 P2-9：终点徽章光晕减弱
  H.icons = ix.map((x, i) => { const d = icon(f, Q(x, 310.4, 40), tutDia(i, done.has(i)), 4, i >= off && i < off + 5 ? {} : { opacity: 0.7 }); hitW(f, x, 310.4, 44, 44, () => { if (f.stage !== 'tuts') return; const o2 = Math.max(0, Math.min(TUTS.length - 5, i - 2)); if (o2 !== f.wrTutOff) { f.wrTutOff = o2; f.showTutorials(); } }, '图标' + i); return d; });
  el.line = P(ui, R(47.8, 340.6, 641.4, 341.4), 0x6a5a36, 0x6a5a36, 1, 3);
  el.trophy = icon(f, Q(603.8, 310.4, 92), trophy, 5);
  el.cT = wt(f, 501.5, 355.5, '完成', 9.6, 0xe8e2d6, { ls: 0.1 });
  el.cN = wt(f, 526, 355.8, `${done.size}/9`, 10, 0xc8aa6e, { ls: 0.05 });
  void K;
}
export function buildWRTutorials(f: F) { const sc: Screen = f.scr.tuts ?? (f.scr.tuts = new Screen(f.ui, 'f_tuts')); sc.clear(); sc.build(() => { wrTutorials(f); pageEnter(f.ui, sc.root, 'tutorials'); }); }

// ================= ⑤ 教程加载页（tutorial-loading） =================
export function wrTLoad(f: F) {
  const ui = f.ui; const { fr, R, Q, FX, Y, X, K } = wrMap(f); const H = f.H.tload = {} as any; const el: Record<string, any> = H.el = {};
  const i = Math.max(0, Math.min(TUTS.length - 1, f.wrTut ?? 0));
  // pixel_fix_v3 P0-3：底图换成官方同款夜色峡谷 + 两座持戟石像（官方 22 去 UI，/ref/wr/wr_tload_night.jpg，运行时素材不进 git），按参考空间 1:1 铺；
  //   两侧超出参考宽的条用同图 cover 暗化补，左右边缘渐隐接缝；不再叠冷蓝 / 暖金光晕和光尘（原版没有）；缺图回退原来的登录底图
  el.bg0 = new Icon(ui, fr, RF + 'login/gameflow-background.jpg', -13, { fit: 'cover', crop: [0, 0.04, 0.8, 0.94], opacity: 0.5 });
  // pixel_fix_v5：两侧暗化补条 + 渐隐在 852 宽屏上仍是两道竖直接缝 → 改成整屏铺满（按屏宽铺、上下按屏比裁：保留下方石像底座与进度条区，裁掉顶部一截夜空），无接缝
  { const a = fr.w / fr.h, ia = 1920 / 1080, hh = Math.min(1, ia / a), y0 = Math.max(0, (1 - hh) * 0.62); el.bg = new Icon(ui, fr, '/ref/wr/wr_tload_night.jpg', -12, { fit: 'stretch', crop: [0, y0, 1, y0 + hh] }); }
  void X; void K;
  el.band = P(ui, FX(338, 393), 0x0a0c0f, 0x07080a, 0.55, -9);
  el.track = P(ui, R(34, 329.6, 600, 332.2), 0x05080c, 0x05080c, 0.95, 3);
  el.fill = hexP(ui, R(34, 329.6, 34.5, 332.2), { radius: 0, top: 0x9fb8cc, bottom: 0x4a6a8a, border: 0, borderW: 0, alpha: 1, z: 4 }); // 原版：灰蓝细条
  el.fillGlow = glow(ui, R(34, 325, 34.5, 337), radial('#7ab0d8', [[0, 0.5], [1, 0]], 256, 24), { z: 4, opacity: 0.35 }); el.fillHead = glow(ui, Q(34.5, 330.9, 22), radial('#e8fbff', [[0, 1], [0.3, 0.5], [1, 0]]), { z: 5, opacity: 0 }); el.fillHead.setVisible?.(false); // pixel_fix_v3 P2-8：原版进度条头部没有光点
  el.l1 = P(ui, R(34, 338.4, 662, 339.2), 0x8a7240, 0x8a7240, 1, 3); el.l2 = P(ui, R(34, 340.8, 662, 341.6), 0x5a4a28, 0x5a4a28, 1, 3);
  el.orn = icon(f, { ...R(600, 340, 656, 362), ...{} }, vOrn, 4);
  el.pct = wt(f, 631, 325, '0%', 19, 0xfff6dc, { anchorX: 'center', ls: 0.04, outlineWidth: '3%', outlineColor: 0x000000 });
  el.title = wt(f, 349.3, 356, TUTS[i].t.replace('|', ''), 10.5, 0xf0e6d2, { anchorX: 'center', ls: 0.12 });
  if (false as boolean) { const tt = TUTS[i].t.replace('|', ''); const hw = tt.length * 10.5 * 0.56 + 12; // pixel_fix_v3：原版标题两侧没有金括线 / 菱形饰 → 不建；polish5：标题两侧细金括线 + 菱形饰
    el.bkL = glow(ui, R(349.3 - hw - 120, 355.4, 349.3 - hw - 6, 356.6), hFade('#d9b771', [[0, 0], [1, 1]]), { z: 6, opacity: 0.95 }); el.bkR = glow(ui, R(349.3 + hw + 6, 355.4, 349.3 + hw + 120, 356.6), hFade('#d9b771', [[0, 1], [1, 0]]), { z: 6, opacity: 0.95 });
    el.dmL = icon(f, Q(349.3 - hw, 356, 7), tipD, 6); el.dmR = icon(f, Q(349.3 + hw, 356, 7), tipD, 6); }
  H.i = i; H.done = 0; void Q;
  setTLoad(f, f.wrTLoadP ?? 0);
}
function setTLoad(f: F, p: number) {
  const H = f.H.tload; if (!H) return; const { R } = wrMap(f);
  H.el.fill.layout(R(34, 329.6, 34 + 566 * Math.max(0.001, p), 332.2)); const hx = 34 + 566 * Math.max(0.001, p); const gr = R(34, 325, hx, 337), hq = wrMap(f).Q(hx, 330.9, 22); // 发光条 / 头部光点跟进度走
  H.el.fillGlow.mesh.position.set(gr.x + gr.w / 2, -(gr.y + gr.h / 2), 0); H.el.fillGlow.mesh.scale.set(gr.w, gr.h, 1); H.el.fillHead.mesh.position.set(hq.x + hq.w / 2, -(hq.y + hq.h / 2), 0);
  setT(f, H.el.pct, `${Math.floor(p * 100)}%`);
}
/** 每帧推进（front.ts update，只在 stage === 'tload'）。wrTLoadHold：截图脚本用来把进度停在某个值（例如 0.16 对齐参考图），清掉后继续 */
export function tickWRTLoad(f: F, dt: number) {
  const H = f.H.tload; if (!H) return;
  const cap = typeof f.wrTLoadHold === 'number' ? f.wrTLoadHold : 1;
  const p0 = f.wrTLoadP ?? 0; const p = Math.min(cap, p0 + dt / 4.2);
  if (p !== p0) { f.wrTLoadP = p; setTLoad(f, p); }
  if (p >= 1) { H.done += dt; if (H.done >= 0.5) { tutDone(f).add(H.i); f.wrTLoadP = 0; f.showTutorials(); } }
}
export function buildWRTLoad(f: F) { const sc: Screen = f.scr.tload ?? (f.scr.tload = new Screen(f.ui, 'f_tload')); sc.clear(); sc.build(() => { wrTLoad(f); pageEnter(f.ui, sc.root, 'tload'); }); }
