/**
 * gap/wr_ui batch4a：峡谷手机端「英雄详情 / 英雄姿势 / 英雄排行榜」按 Interface In Game 的 Wild Rift 截图重排
 * （参考 03_amumu-champion / 05_braum-champion / 07_champion-pose / 06_champion-leaderboard；第三方截图只用于对照，不进 git、不进包）。
 * 只有峡谷 + 触屏横屏走这里：入口是 wrHome 底栏「藏品」→ 英雄详情、「排行」→ 排行榜（wrHome 只在峡谷手机端建）；front.ts 的 showChamp / showPose / showBoard
 * 在 !classic 或不是手机布局时退回原藏品页 / 主页，大乱斗与桌面一行不走。
 * 坐标：同 frontWR.ts 的 wrMap（参考空间 698.7×393，左右各留 59 安全区）。参考图 3840 宽 → 先按 1024 预览量，再 ×0.6823 换到参考空间。
 * 图形：人物只用我们已有的原版原画（/riot/frontend/champ/<id>/splash.jpg、load_red.jpg）和 Data Dragon 技能图标；3D 模型展示改为原画；
 * 职业 / 圆环 / 传送门框 / 勾 / 心形等一律内联 SVG 自绘。排行榜「本服第一」是本地示意数据（单机游戏没有服务器榜）。
 */
import { Panel, Icon, Screen } from '../ui/ui';
import { loadChampion, type ChampionData } from '../data/ddragon';
import storeCfg from '../../config/store.json';
import { COL_TEX } from './collection';
import { RIFT_TEX } from './front';
import { owns, selectedSkin, allSkinRows, skinName } from './wallet';
import { positionsOf } from '../game/roles';
import { wrMap, wt, hitW, box, P, svg, svgR, icon, topBar, ring, rawRound, ICON, mt, hb } from './frontWR';
import { stage3d } from './wrStage3d';
import { hexP, hex, MetalText, glow, radial, EnergyRing, Dust, metalBorder, blurInto, pageEnter, goldLine } from '../ui/touch/wrStyle'; // polish1

type F = any;
const CH = '/riot/frontend/champ/';
type CRow = { id: string; nameZh: string; be: number; rp: number };
const CHAMPS: CRow[] = (storeCfg as any).champions;
/** Data Dragon 16.22.1 tags + CDragon champ.json playstyleInfo（damage / durability / utility，1–3）+ tacticalInfo.difficulty（1–3）；本地文件读出来抄在这里，免得每页多拉 25 个 json */
const META: Record<string, [string[], number, number, number, number]> = {
  Ahri: [['Mage', 'Assassin'], 3, 1, 1, 2], Amumu: [['Tank', 'Support'], 2, 3, 1, 1], Annie: [['Mage', 'Support'], 3, 1, 2, 1], Ashe: [['Marksman', 'Support'], 2, 1, 2, 1],
  Braum: [['Tank', 'Support'], 1, 2, 2, 2], Caitlyn: [['Marksman'], 3, 1, 1, 1], Darius: [['Fighter', 'Tank'], 3, 2, 1, 2], Ezreal: [['Marksman', 'Mage'], 1, 1, 1, 3],
  Garen: [['Fighter', 'Tank'], 2, 3, 1, 1], Jinx: [['Marksman'], 3, 1, 1, 2], Katarina: [['Assassin', 'Mage'], 3, 1, 1, 3], LeeSin: [['Fighter', 'Assassin'], 3, 2, 1, 3],
  Lucian: [['Marksman', 'Assassin'], 3, 1, 1, 2], Lux: [['Mage', 'Support'], 3, 1, 2, 1], Malphite: [['Tank', 'Mage'], 1, 3, 1, 1], MasterYi: [['Fighter', 'Assassin'], 3, 1, 1, 1],
  Morgana: [['Support', 'Mage'], 2, 1, 2, 1], Sejuani: [['Tank'], 2, 2, 1, 2], Soraka: [['Support', 'Mage'], 1, 1, 3, 1], Teemo: [['Marksman', 'Mage'], 3, 1, 2, 1],
  Thresh: [['Support', 'Tank'], 1, 2, 3, 3], Vayne: [['Marksman', 'Assassin'], 3, 1, 1, 2], XinZhao: [['Fighter', 'Tank'], 2, 2, 1, 1], Yasuo: [['Fighter', 'Assassin'], 3, 1, 2, 3],
  Zed: [['Assassin'], 3, 1, 1, 3],
};
/** 详情页左右翻页顺序（参考图：阿木木 → 布隆 相邻；其余按商城表） */
export const WR_CHAMP_ORDER = ['Amumu', 'Braum', ...CHAMPS.map(c => c.id).filter(id => id !== 'Amumu' && id !== 'Braum' && META[id])];
const zh = (id: string) => CHAMPS.find(c => c.id === id)?.nameZh ?? id;

// ---------------- 自绘图标 ----------------
const G = '#c8aa6e', GH = '#f0e6d2', BL = '#cdd6e0';
const s = (c: string, w: number) => `stroke="${c}" stroke-width="${w}"`;
/** 职业图标（金色线框，自己画）：c = 颜色 */
export const CLASS_ICON = (k: string, c = G) => svg(({
  all: `<path d="M12 12h11v11H12zM27 12h11v11H27zM42 12h10v11H42zM12 27h11v11H12zM27 27h11v11H27zM42 27h10v11H42zM12 42h11v10H12zM27 42h11v10H27zM42 42h10v10H42z" fill="${c}"/>`,
  Fighter: `<path d="M14 50L44 14M44 14h6v6M50 50L20 14M20 14h-6v6" ${s(c, 4.5)}/><path d="M18 40l6 6M46 40l-6 6" ${s(c, 4)}/>`,
  Tank: `<path d="M32 8l20 7v15c0 13-9 21-20 26C21 51 12 43 12 30V15z" ${s(c, 4)}/><path d="M22 26h20M32 18v26" ${s(c, 3.5)}/>`,
  Assassin: `<path d="M32 6l7 30-7 8-7-8z" ${s(c, 4)}/><path d="M22 44h20M32 44v12" ${s(c, 4)}/>`,
  Mage: `<path d="M32 8l5 15 15 2-11 10 3 16-12-8-12 8 3-16-11-10 15-2z" ${s(c, 3.6)}/><circle cx="32" cy="30" r="4" fill="${c}"/>`,
  Marksman: `<circle cx="32" cy="32" r="18" ${s(c, 4)}/><path d="M32 6v14M32 44v14M6 32h14M44 32h14" ${s(c, 4)}/><circle cx="32" cy="32" r="3" fill="${c}"/>`,
  Support: `<path d="M32 22c-6-10-16-12-24-8 2 12 10 20 20 22M32 22c6-10 16-12 24-8-2 12-10 20-20 22" ${s(c, 3.8)}/><path d="M32 22v34M24 48l8 8 8-8" ${s(c, 3.8)}/>`,
} as Record<string, string>)[k] ?? '');
const CLASS_ZH: Record<string, string> = { Fighter: '战士', Tank: '坦克', Assassin: '刺客', Mage: '法师', Marksman: '射手', Support: '辅助' };
const IC = {
  chevL: svg(`<path d="M44 6L16 32l28 26" ${s(G, 3)}/><path d="M50 14L30 32l20 18" ${s('#8a7240', 2)}/>`),
  chevR: svg(`<path d="M20 6l28 26-28 26" ${s(G, 3)}/><path d="M14 14l20 18-20 18" ${s('#8a7240', 2)}/>`),
  heart: svg(`<path d="M32 52C16 41 9 33 9 24a11 11 0 0 1 23-5a11 11 0 0 1 23 5c0 9-7 17-23 28z" fill="${GH}"/>`),
  heartO: svg(`<path d="M32 52C16 41 9 33 9 24a11 11 0 0 1 23-5a11 11 0 0 1 23 5c0 9-7 17-23 28z" ${s(GH, 4)}/>`),
  disc: svgR(`<circle cx="50" cy="50" r="47" fill="#0a1018" fill-opacity="0.78" stroke="#3a4656" stroke-width="2.5"/>`, '0 0 100 100'),
  d2: svg(`<path d="M14 22c2-6 14-7 14 1 0 6-14 13-14 19h15M35 20v24h7c7 0 11-5 11-12s-4-12-11-12z" ${s(GH, 4.2)}/>`),
  pic: svg(`<rect x="10" y="14" width="44" height="36" rx="3" ${s(GH, 3.6)}/><path d="M16 44l11-13 8 9 5-5 9 9" ${s(GH, 3.2)}/>`),
  pose: svg(`<circle cx="30" cy="12" r="6" ${s(GH, 3.6)}/><path d="M30 20v18l-8 18M30 38l9 18M18 26l12 4 14-10" ${s(GH, 3.6)}/><path d="M44 36h10v18H44z" ${s(GH, 3.2)}/>`),
  pad: svg(`<rect x="8" y="18" width="48" height="28" rx="6" ${s(GH, 3.6)}/><path d="M18 32h10M23 27v10" ${s(GH, 3.4)}/><circle cx="42" cy="29" r="2.5" fill="${GH}"/><circle cx="47" cy="35" r="2.5" fill="${GH}"/>`),
  check: svgR(`<circle cx="50" cy="50" r="44" fill="#21b46a"/><path d="M29 51l14 14 28-29" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`, '0 0 100 100'),
  gem: svg(`<path d="M32 6l22 13v26L32 58 10 45V19z" fill="#2fbf5a" stroke="#0e4a22" stroke-width="3"/><path d="M32 6v52M10 19l22 13 22-13" stroke="#9cf2b4" stroke-opacity="0.6" stroke-width="2"/>`),
  lockS: svg(`<rect x="16" y="28" width="32" height="26" rx="3" ${s('#b9b3a4', 4)}/><path d="M22 28v-7a10 10 0 0 1 20 0v7" ${s('#b9b3a4', 4)}/>`),
  emblem: svg(`<path d="M32 6l22 8v16c0 14-9 22-22 28C19 52 10 44 10 30V14z" fill="#1a1408" ${s(G, 3.5)}/><path d="M20 22h24l-4 8H24zM26 34h12v10l-6 4-6-4z" fill="${G}"/>`),
  help: svgR(`<circle cx="50" cy="50" r="44" stroke="${G}" stroke-width="5"/><path d="M37 38c0-8 6-13 13-13s13 5 13 12c0 10-13 10-13 20" stroke="${GH}" stroke-width="7" fill="none"/><circle cx="50" cy="72" r="4.5" fill="${GH}"/>`, '0 0 100 100'),
  rp: svg(`<circle cx="32" cy="32" r="22" ${s('#e8c66a', 4.5)}/><circle cx="32" cy="32" r="11" ${s('#e8c66a', 4)}/>`),
};
/** 左边压暗：从左到右 不透明 → 透明（横向渐变 Panel 做不了，用 SVG） */
const leftFade = (c: string, a0: number, stops: [number, number][]) => svg(`<defs><linearGradient id="l" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="${a0}"/>${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient></defs><rect width="100" height="100" fill="url(#l)"/>`, '0 0 100 100', 256, 16);
const vFade = (c: string, a0: number, a1: number) => svg(`<defs><linearGradient id="v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${a0}"/><stop offset="1" stop-color="${c}" stop-opacity="${a1}"/></linearGradient></defs><rect width="100" height="100" fill="url(#v)"/>`, '0 0 100 100', 16, 128);
const strip = (h: string) => h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

// ---------------- 数据（Data Dragon 中文名 / 称号 / 技能，异步，到了重建一次） ----------------
const DD: Record<string, ChampionData> = {};
function dd(f: F, id: string, rebuild: () => void): ChampionData | null {
  if (DD[id]) return DD[id];
  void loadChampion(id).then(d => { DD[id] = d; rebuild(); }).catch(() => {});
  return null;
}
const skinsOf = (id: string) => [0, ...allSkinRows().filter(r => r.champ === id).map(r => r.id)];
/** polish1：3D 舞台单位 ID（assets_riot/public/riot/units/<id>_skin<N>；没有这款皮肤的模型时舞台退回 skin0） */
const unitOf = (id: string, k: number) => `${id.toLowerCase()}_skin${k}`;
const skinArt = (id: string, k: number) => k ? `${CH}${id}/load_red.jpg` : `${CH}${id}/splash.jpg`;

// ================= ① 英雄详情（amumu-champion / braum-champion） =================
/** polish4：城邦氛围底图（生成的原创背景，worktree 外 /ref/wr/，登记 ASSETS_MANIFEST.md）+ 3D 舞台打光主题 */
const CITY_BG: Record<string, { url: string; sun: [number, number]; sunC: string; halo: string; shade: string; d1: number; d2: number; stage: { light: 'sun' | 'ice'; a: number; b: number; rim: number } }> = {
  Amumu: { url: '/ref/wr/wr_bg_shurima.jpg', sun: [250, 60], sunC: '#ffd890', halo: '#ffcf7a', shade: '#2a1a08', d1: 0xfff0c0, d2: 0xffc060, stage: { light: 'sun', a: 0xf0c060, b: 0xfff0c8, rim: 0xffd27a } },
  Braum: { url: '/ref/wr/wr_bg_freljord.jpg', sun: [470, 70], sunC: '#d8f0ff', halo: '#8fd4ff', shade: '#06121f', d1: 0xffffff, d2: 0x9fe0ff, stage: { light: 'ice', a: 0x6fd0ff, b: 0xe8f6ff, rim: 0x9fe4ff } },
};
export function wrChamp(f: F) {
  const ui = f.ui; const { fr, X, Y, R, Q, K, k } = wrMap(f); const H = f.H.champ = {} as any; const el: Record<string, any> = H.el = {};
  const id: string = f.wrChamp = META[f.wrChamp] ? f.wrChamp : 'Amumu'; const meta = META[id];
  const d = H.dd = dd(f, id, () => { if (f.stage === 'champ' && f.wrChamp === id && !f.H.champ?.dd) f.showChamp(); });
  const skins = skinsOf(id); const sk = f.wrSkin?.[id] ?? selectedSkin(id) ?? 0; H.skin = skins.includes(sk) ? sk : 0;
  // 底图：原画铺右侧（人物落在画面右半，同参考图 3D 模型的位置）+ 左侧压暗渐变；底下垫深色，防止原画没覆盖到的左缘露底
  el.base = hexP(ui, fr, { radius: 0, top: 0x0b121b, bottom: 0x06090e, border: 0, borderW: 0, alpha: 1, z: -12 });
  const art = { x: fr.x + fr.w * 0.14, y: fr.y, w: fr.w, h: fr.h };
  // polish1：原画退成景深虚化的氛围层（不再当主角），主角 = 3D 模型站在海克斯能量台上（同参考图 3D 展示位：画面右半）
  // polish4：阿木木 / 布隆 = 明亮城邦氛围底图（恕瑞玛暖沙金阳光 / 弗雷尔卓德冰原蓝白光晕；/ref/wr/ 按需单张，不进 git；缺图退回下层虚化原画）+ 同色 3D 打光；其余英雄仍是虚化原画
  const th = CITY_BG[id];
  el.bg = blurInto(new Icon(ui, art, null, -10.5, { fit: 'cover', crop: [0, 0, 1, 0.84], noSkel: true }), `${CH}${id}/splash.jpg`, 7, th ? 'saturate(1) brightness(0.9)' : 'saturate(0.9) brightness(0.62)', 'champ');
  if (th) {
    el.city = new Icon(ui, fr, th.url, -10, { fit: 'cover', noSkel: true });
    el.sun = glow(ui, Q(th.sun[0], th.sun[1], 300), radial(th.sunC, [[0, 0.55], [0.3, 0.22], [1, 0]]), { z: -9.6, opacity: 0.85, pulse: [6, 0.04] });
    el.dust = new Dust(ui, { x: fr.x + fr.w * 0.25, y: fr.y + fr.h * 0.08, w: fr.w * 0.7, h: fr.h * 0.8 }, { n: 36, z: -8, size: 5, opacity: 0.8, c: th.d1, c2: th.d2, seed: id === 'Braum' ? 53 : 41 });
  }
  el.atmo = glow(ui, Q(468, 200, 330), radial(th ? th.halo : '#3a9ce8', [[0, 0.5], [0.45, 0.18], [1, 0]]), { z: -8.5, opacity: th ? 0.5 : 0.9, pulse: [5, 0.03] });
  // pixel_fix_v3 P0-4 / P1-8：照官方 03 / 05 量 —— 布隆从 y≈28 顶到 y≈364（约 0.86 画面高、中心 x≈440），阿木木 y≈143–364（约 0.56、中心 x≈470）；
  //   脚下不再画发光能量环 / 脚底金色光斑（官方只有地面投影），也不要身后光柱
  const FRAME: Record<string, { cx: number; foot: number; h: number }> = { Braum: { cx: 440, foot: 368, h: 0.9 }, Amumu: { cx: 470, foot: 336, h: 0.58 } };
  const fm = FRAME[id] ?? { cx: 455, foot: 362, h: 0.76 };
  el.hero = stage3d(f, R(fm.cx - 200, 0, fm.cx + 200, 393), { unit: unitOf(id, H.skin), fallback: unitOf(id, 0), cx: 0.5, foot: fm.foot / 393, height: fm.h, yaw: -0.35, sway: 0.2, z: -7, ringR: 0.85, ...(th ? th.stage : {}), ring: false, back: false });
  el.fadeL = icon(f, fr, th ? leftFade(th.shade, 0.8, [[0.16, 0.64], [0.36, 0.3], [0.55, 0]]) : leftFade('#070b11', 1, [[0.16, 1], [0.38, 0.72], [0.62, 0]]), -9);
  el.fadeT = icon(f, { x: fr.x, y: fr.y, w: fr.w, h: Y(52) - fr.y }, vFade('#05080c', th ? 0.42 : 0.6, 0), -9);
  el.fadeB = icon(f, { x: fr.x, y: Y(300), w: fr.w, h: fr.y + fr.h - Y(300) }, vFade(th ? th.shade : '#05080c', 0, th ? 0.55 : 0.7), -9);
  // 顶栏：‹ 英雄；货币 + 任务 / 聊天 / 好友
  el.back = icon(f, Q(26, 16, 15), ICON.back);
  el.title = mt(f, 44, 16.5, '英雄', 13.5, { pal: 'white', ls: 0.08 }); // pixel_fix_v5：原版 CHAMPIONS 白字、无金线 // polish1：页眉标题 = 鎏金字 + 中心展开金线
  H.back = hitW(f, 46, 16, 60, 26, () => (f.wrChampFrom === 'board' ? f.showBoard() : f.showHome()), '返回', 'quit');
  el.top = topBar(f, [431, 497, 537], [[ICON.tasks, 592], [ICON.chat, 635], [ICON.friends, 677]]);
  // 左栏：名字 / 称号
  el.name = mt(f, 47, 99, zh(id), 25, { ls: 0.06, pal: 'white', stroke: 0.06 }); // pixel_fix_v5：原版英雄名 AMUMU / BRAUM 是白色粗体，不是鎏金 // polish1：英雄名 = 鎏金渐变大字
  el.nameLine = goldLine(ui, R(45, 131, 236, 132.4), 6);
  el.sub = wt(f, 47.5, 121.5, d ? (d.title === zh(id) ? d.name : d.title) : '', 10.5, 0xb9a77c, { ls: 0.06 });
  // 属性 4 项 × 3 格
  const stats: [string, number, number, number, number][] = [['伤害', meta[1], 45.7, 143.3, 0], ['耐久', meta[2], 145.3, 143.3, 0], ['功能', meta[3], 45.7, 165.8, 0], ['难度', meta[4], 145.3, 165.8, 1]];
  el.stats = stats.map(([t, v, x, y, diff]) => {
    const lb = wt(f, x, y, t, 8.4, 0xd8d2c4);
    const bars = [0, 1, 2].map(i => { const x0 = x + i * 29.5; return hexP(ui, R(x0, y + 8.6, x0 + 27, y + 11.2), { radius: 0, top: i < v ? (diff ? 0xf0b93a : 0x34c8f0) : 0x3a4048, bottom: i < v ? (diff ? 0xc98f1c : 0x1898c8) : 0x2c3138, border: 0, borderW: 0, alpha: i < v ? 1 : 0.8, z: 5 }); });
    return { lb, bars };
  });
  // 技能 5 个（被动 + Q W E R），点一下在右边弹说明，再点收起
  const sp = d ? [{ name: d.passive.name, image: d.passive.image, description: d.passive.description, key: '被动' }, ...d.spells.map((x, i) => ({ ...x, key: 'QWER'[i] }))] : [];
  el.abil = [61.4, 99.6, 138.5, 176.7, 215.6].map((x, i) => {
    const r = Q(x, 203.3, 29.5);
    const bg = hexP(ui, r, { radius: 0, top: 0x0b0f14, bottom: 0x0b0f14, border: 0, borderW: 0, alpha: 0.9, z: 4 });
    const ic = sp[i] ? new Icon(ui, { x: r.x + K(1), y: r.y + K(1), w: r.w - K(2), h: r.h - K(2) }, sp[i].image, 5) : null;
    const fr2 = box(ui, r, f.wrAbil === i ? 0xf0e6d2 : 0x6c5a34, f.wrAbil === i ? Math.max(1.5, 1.6 * k) : Math.max(1, k), 6);
    hitW(f, x, 203.3, 34, 34, () => { if (f.stage !== 'champ') return; f.wrAbil = f.wrAbil === i ? -1 : i; f.showChamp(); }, '技能' + i);
    return { bg, ic, fr2 };
  });
  if (f.wrAbil >= 0 && sp[f.wrAbil]) {
    const a = sp[f.wrAbil];
    const desc = strip(a.description), body = desc.length > 96 ? desc.slice(0, 96) + '…' : desc, lines = Math.max(1, Math.ceil(body.length * 7.4 / 166));
    el.tipBg = hexP(ui, R(236, 186, 420, 206 + lines * 10 + 6), { radius: K(2), top: 0x0d141d, bottom: 0x070b10, border: 0x6c5a34, borderW: 1, alpha: 0.94, z: 20 });
    el.tipK = wt(f, 244, 197, a.key, 8, 0xc8aa6e, { z: 21 });
    el.tipN = wt(f, 262, 197, a.name, 10, 0xf4f0e6, { z: 21, maxWidth: K(150) });
    el.tipD = wt(f, 244, 210, body, 7.4, 0xb8b2a4, { z: 21, maxWidth: K(168), lineHeight: 1.35 });
  }
  // 职业 + 分路图标（参考图：圆形职业徽 | 分路 | 定位）
  const row: ([string, string] | null)[] = [...meta[0].map(t => [CLASS_ICON(t), CLASS_ZH[t]] as [string, string]), null, ...positionsOf(id).slice(0, 1).map(p => [RIFT_TEX.pos(p as any), p] as [string, string])];
  let cx = 54; el.roles = row.map(it => {
    if (!it) { const sep = P(ui, R(cx - 11.4, 233, cx - 10.6, 254), 0x5b5240, 0x5b5240, 1, 4); cx += 10; return sep; }
    const ring2 = icon(f, Q(cx, 243.6, 22), ring('#8a7240', 3.5), 4); const ic2 = it[0].startsWith('data:') ? icon(f, Q(cx, 243.6, 13), it[0], 5) : new Icon(ui, Q(cx, 243.6, 17), it[0], 5, { noSkel: true });
    cx += 31; return [ring2, ic2];
  });
  // 左右翻页
  const order = WR_CHAMP_ORDER; const at = Math.max(0, order.indexOf(id));
  const go = (dlt: number) => { if (f.stage !== 'champ') return; f.wrChamp = order[(at + dlt + order.length) % order.length]; f.wrAbil = -1; f.showChamp(); };
  el.prev = icon(f, { x: X(28.7) - K(14), y: Y(290) - K(22), w: K(28), h: K(44) }, IC.chevL, 6);
  el.next = icon(f, { x: X(668.7) - K(14), y: Y(290) - K(22), w: K(28), h: K(44) }, IC.chevR, 6);
  H.prev = hitW(f, 28.7, 290, 40, 54, () => go(-1), '上一个英雄'); H.next = hitW(f, 668.7, 290, 40, 54, () => go(1), '下一个英雄');
  // 右侧竖排：2D / 原画 / 姿势 / 试玩
  const rc: [string, number, () => void][] = [[IC.d2, 51.2, () => {}], [IC.pic, 88.7, () => {}], [IC.pose, 124.9, () => f.showPose()], [IC.pad, 161.7, () => {}]];
  el.rc = rc.map(([u, y, fn], i) => { const a = icon(f, Q(666.6, y, 23), IC.disc, 5); const b = icon(f, Q(666.6, y, 14), u, 6); hitW(f, 666.6, y, 30, 30, fn, ['2D', '原画', '姿势', '试玩'][i], i === 2 ? 'gold' : 'grid', true); return [a, b]; });
  H.pose = el.rc[2];
  // 皮肤条：选中的在中间放大，其他左右；点小图切换，点选中的进原藏品页
  const sel = H.skin; const others = skins.filter(x => x !== sel);
  const slots: [number, number, number, number, number | undefined][] = [[47.8, 334.3, 96.9, 368.4, others[0]], [97.6, 327.5, 182.2, 375.3, sel], [182.2, 334.3, 232, 368.4, others[1]]];
  el.skins = slots.filter(sl => sl[4] !== undefined).map(([x0, y0, x1, y1, kk]) => {
    const r = R(x0, y0, x1, y1); const big = kk === sel;
    const img = new Icon(ui, r, skinArt(id, kk!), 3, { fit: 'cover', crop: kk ? [0, 0.1, 1, 0.5] : [0.25, 0.05, 0.75, 0.6] });
    const dim = hexP(ui, r, { radius: 0, top: 0x05080c, bottom: 0x05080c, border: 0, borderW: 0, alpha: big ? 0.15 : 0.45, z: 4 });
    const fr3 = box(ui, r, big ? 0xc8aa6e : 0x4a4434, big ? Math.max(1.2, 1.4 * k) : 1, 5);
    const ownS = !kk ? owns(id) : false; // 非默认皮肤：本地只有碎片 / 购买，展示为锁
    const lk = ownS ? null : new Icon(ui, Q((x0 + x1) / 2, (y0 + y1) / 2, big ? 21 : 15), COL_TEX.lock, 6, { noSkel: true });
    hitW(f, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, () => { if (f.stage !== 'champ') return; if (big) { f.openCollection(); return; } (f.wrSkin ??= {})[id] = kk; f.showChamp(); }, '皮肤' + kk);
    return { img, dim, fr3, lk };
  });
  // 右下：心愿 + 价格（已拥有 → 已拥有；点进原商城）
  el.heartBg = P(ui, R(492.6, 346, 522.6, 376), 0x14181e, 0x0b0e12, 0.9, 4, { border: 0x5b5240, borderW: 1 });
  el.heart = icon(f, Q(507.6, 361, 15), f.wrWish?.[id] ? IC.heart : IC.heartO, 6);
  H.wish = hitW(f, 507.6, 361, 30, 30, () => { if (f.stage !== 'champ') return; (f.wrWish ??= {})[id] = !f.wrWish[id]; f.showChamp(); }, '心愿单');
  const ownedNow = owns(id) && H.skin === 0; el.priceBg = hb(f, 534.2, 346, 680.3, 376, ownedNow ? 'ghost' : 'primary', { z: 4 }); // polish1：海克斯按钮
  const row0 = CHAMPS.find(c => c.id === id); const has = owns(id) && skins.length > 0 && H.skin === 0;
  if (has) el.price = mt(f, 607.3, 361, H.skin ? skinName(id, H.skin) : '已拥有', 12, { anchorX: 'center', pal: 'platinum', ls: 0.1, z: 6 });
  else {
    const rp = H.skin ? (allSkinRows().find(r => r.champ === id && r.id === H.skin)?.rp ?? 0) : row0?.rp ?? 0;
    if (!H.skin) { el.beIc = new Icon(ui, Q(560, 361, 13), COL_TEX.beSmall, 6, {}); el.be = wt(f, 568.5, 361, (row0?.be ?? 0).toLocaleString('en-US'), 11.5, 0xf0e6d2); }
    el.rpIc = icon(f, Q(H.skin ? 585 : 617, 361, 11), IC.rp, 6); el.rp = wt(f, H.skin ? 593 : 625, 361, rp.toLocaleString('en-US'), 11.5, 0xf0e6d2);
  }
  H.buy = hitW(f, 607.3, 361, 146, 30, () => f.openStore(), '购买', 'gold');
}
export function buildWRChamp(f: F) { const sc: Screen = f.scr.champ ?? (f.scr.champ = new Screen(f.ui, 'f_champ')); sc.clear(); sc.build(() => { wrChamp(f); pageEnter(f.ui, sc.root, 'champ'); }); }

// ================= ② 英雄姿势（champion-pose） =================
const PORTAL_FRAME = svg(`<defs><radialGradient id="h" cx="50%" cy="50%" r="50%"><stop offset="0.55" stop-color="#4fb8ff" stop-opacity="0"/><stop offset="0.66" stop-color="#4fb8ff" stop-opacity="0.55"/><stop offset="0.72" stop-color="#1f5d9c" stop-opacity="0"/></radialGradient></defs>
<circle cx="150" cy="150" r="140" fill="url(#h)"/>
<circle cx="150" cy="150" r="118" stroke="#0d1621" stroke-width="22"/><circle cx="150" cy="150" r="129" stroke="#3b546e" stroke-width="2.4"/><circle cx="150" cy="150" r="107" stroke="#2b3f55" stroke-width="2"/>
<circle cx="150" cy="150" r="99" stroke="#9fe0ff" stroke-width="2.6"/><circle cx="150" cy="150" r="99" stroke="#59bfff" stroke-opacity="0.45" stroke-width="9"/>
<path d="M30 112a124 124 0 0 1 32-50M270 112a124 124 0 0 0-32-50" stroke="#5d7a98" stroke-width="5"/>
<g transform="rotate(-42 150 150)"><rect x="138" y="22" width="24" height="14" rx="2" fill="#0d1621" stroke="#7aa6d6" stroke-width="2"/><rect x="142" y="25" width="16" height="8" fill="#1f6fe0"/></g>
<g transform="rotate(42 150 150)"><rect x="138" y="22" width="24" height="14" rx="2" fill="#0d1621" stroke="#7aa6d6" stroke-width="2"/><rect x="142" y="25" width="16" height="8" fill="#1f6fe0"/></g>`, '0 0 300 300', 768, 768);
/** 门两侧的立柱 + 台阶 + 地面光（视口 400×200 → 参考空间 R(259.2, 100, 659.2, 300)，自绘） */
const PILLARS = svg(`<path d="M27 200V40l14-22h18v182z" fill="#0f1823" stroke="#2f465e" stroke-width="1.6"/><path d="M45 200V46l8-12" stroke="#4a6886" stroke-width="1.6"/>
<path d="M373 200V40l-14-22h-18v182z" fill="#0f1823" stroke="#2f465e" stroke-width="1.6"/><path d="M355 200V46l-8-12" stroke="#4a6886" stroke-width="1.6"/>
<path d="M62 200v-50l14-12h44l12 12v50zM338 200v-50l-14-12h-44l-12 12v50z" fill="#0c141d" stroke="#2a3f55" stroke-width="1.4"/>
<path d="M0 199h400" stroke="#4f7fb0" stroke-width="1.4"/>`, '0 0 400 200', 1200, 600);
const FLOOR = svg(`<defs><radialGradient id="f" cx="50%" cy="0%" r="60%"><stop offset="0" stop-color="#3fa6ff" stop-opacity="0.32"/><stop offset="1" stop-color="#3fa6ff" stop-opacity="0"/></radialGradient></defs><rect width="100" height="100" fill="url(#f)"/><path d="M0 0.6h100" stroke="#3a6a98" stroke-width="0.8"/>`, '0 0 100 100', 512, 128);
export function wrPose(f: F) {
  const ui = f.ui; const { fr, Y, R, Q, K, k } = wrMap(f); const H = f.H.pose = {} as any; const el: Record<string, any> = H.el = {};
  const id: string = META[f.wrChamp] ? f.wrChamp : 'Amumu'; const skins = skinsOf(id);
  const skin = f.wrSkin?.[id] ?? selectedSkin(id) ?? skins[1] ?? 0; const sel = H.sel = f.wrPoseSel ?? 0;
  el.bg = new Icon(ui, fr, '/riot/frontend/rift/gameflow-background-dark.jpg', -12.5, { fit: 'cover' });
  el.hall = new Icon(ui, fr, '/ref/wr/wr_bg_pose_c.jpg', -12, { fit: 'cover', noSkel: true }); // polish4：明亮海克斯展厅底图（原创生成，缺图退回暗底）
  el.hallDust = new Dust(ui, { x: fr.x + fr.w * 0.3, y: fr.y + fr.h * 0.1, w: fr.w * 0.6, h: fr.h * 0.8 }, { n: 26, z: -6, size: 4.5, opacity: 0.7, c: 0xe8f8ff, c2: 0x5fd0ff, seed: 61 });
  el.dim = hexP(ui, fr, { radius: 0, top: 0x07111c, bottom: 0x03060a, border: 0, borderW: 0, alpha: 0.28, z: -11 }); // polish4：0.82 → 0.28，让明亮展厅透出来
  // 传送门：底座 + 立柱（自绘）→ 圆窗里放皮肤原画 → 门框光环
  // pixel_fix_v5：官方 07 的传送门 / 英雄在画面正中，原来放在参考 x 459 → 英雄压住右下「前往魄罗商店获取」键；整组左移到 x 345，底图换成传送门居中重构版 wr_bg_pose_c.jpg（右缘镜像补齐，运行时素材不进 git）
  el.pillars = icon(f, R(145, 100, 545, 300), PILLARS, -8, { opacity: 0.6 });
  el.floor = icon(f, { x: fr.x, y: Y(300), w: fr.w, h: fr.y + fr.h - Y(300) }, FLOOR, -9);
  const win = Q(345, 191, 196);
  // polish1：圆窗里不再放 2D 原画，改成传送门能量漩涡（多层径向光 + 旋转能量环 + 光尘），3D 英雄站在门前
  el.vortex = glow(ui, win, radial('#2a7fe0', [[0, 0.75], [0.55, 0.42], [0.8, 0.2], [1, 0]]), { z: -7, opacity: 0.5, pulse: [3.2, 0.04] });
  el.vortex2 = new EnergyRing(ui, Q(345, 191, 200), { z: -6.8, a: 0x5fc8ff, b: 0x9fe8ff, opacity: 0.75, spin: -0.6, seg: 72 });
  el.outerHalo = glow(ui, Q(345, 191, 330), radial('#3fa6ff', [[0.5, 0], [0.62, 0.35], [0.72, 0.08], [1, 0]]), { z: -7.2, opacity: 0.9, pulse: [4, 0.02] });
  el.hero = stage3d(f, R(195, 0, 495, 393), { unit: unitOf(id, skin), fallback: unitOf(id, 0), cx: 0.5, foot: 356 / 393, height: 0.55, yaw: -0.2, sway: 0.15, z: -4.5, ringR: 0.9, back: false, ring: false, pose: sel ? 'aggressive' : 'idle', a: 0x4fb8ff, b: 0xe8c46a }); // pixel_fix_v3 P0-4：照官方 07 量（y≈140–356，约 0.55 画面高），去掉脚下蓝色能量环
  el.frame = icon(f, Q(345, 191, 300), PORTAL_FRAME, -5);
  // 顶栏
  el.back = icon(f, Q(26, 16, 15), ICON.back);
  el.title = mt(f, 44, 16.5, '姿势', 13.5, { pal: 'white', ls: 0.08 }); // pixel_fix_v5：原版 POSE 白字、无金线 // polish1：页眉标题 = 鎏金字 + 中心展开金线
  H.back = hitW(f, 46, 16, 60, 26, () => f.showChamp(), '返回', 'quit');
  // 左：皮肤名 + 两种姿势
  el.emb = icon(f, Q(56.6, 63.5, 19), IC.emblem, 6);
  el.skin = mt(f, 71.6, 63.5, skin ? skinName(id, skin) : zh(id), 15, { ls: 0.05, pal: 'white', maxW: 170 }); // pixel_fix_v5：原版 INFERNAL AMUMU 白字
  el.skinLine = goldLine(ui, R(46.4, 79, 228.5, 80.4), 6);
  const rows: [string, number, boolean][] = [['默认', 112.6, true], ['激进', 161.7, false]];
  el.rows = rows.map(([t, cy], i) => {
    const on = i === sel; const r = R(46.4, cy - 23.3, 228.5, cy + 23.3);
    // pixel_fix_v3 P2-14：官方选中行 = 暗底 + 细边（不是粗金框 + 外辉）
    const bg = hexP(ui, r, { radius: 0, top: on ? 0x1a2028 : 0x10151b, bottom: on ? 0x12171d : 0x0b0f14, border: on ? 0x8c8470 : 0x2c333c, borderW: 1, alpha: 0.88, z: 3 });
    const edge = on ? hexP(ui, { x: r.x, y: r.y, w: K(2), h: r.h }, { radius: 0, top: 0xc8aa6e, bottom: 0xc8aa6e, border: 0, borderW: 0, alpha: 0.9, z: 4 }) : null;
    const gem = icon(f, Q(60.7, cy, 8.5), IC.gem, 5);
    const lb = wt(f, 73.7, cy, t, 11, on ? 0xf0e6d2 : 0x9aa3ad, { ls: 0.08 });
    const mk = icon(f, Q(73.7 + 22 + 10, cy, i === 0 ? 11 : 10), i === 0 ? IC.check : IC.lockS, 5);
    hitW(f, 137.5, cy, 182, 46, () => { if (f.stage !== 'pose' || f.wrPoseSel === i) return; f.wrPoseSel = i; f.showPose(); }, t);
    return { bg, edge, gem, lb, mk };
  });
  el.tip = wt(f, 46.4, 358.7, '选择的姿势会在选英雄时展示给队友', 7.6, 0x8d96a0);
  // 右下：锁定姿势 → 去魄罗商店；默认 → 使用中
  el.btnBg = hb(f, 458.3, 343.2, 680.3, 373.9, sel ? 'gold' : 'ghost', { z: 4 }); // polish1：海克斯按钮（主按钮鎏金 + 流光）
  el.btn = mt(f, 569.3, 358.5, sel ? '前往魄罗商店获取' : '使用中', 12, { anchorX: 'center', ls: 0.06, pal: sel ? 'platinum' : 'white', z: 6 });
  H.btn = hitW(f, 569.3, 358.5, 222, 31, () => { if (sel) f.openStore(); }, sel ? '魄罗商店' : '使用中', sel ? 'gold' : null);
}
export function buildWRPose(f: F) { const sc: Screen = f.scr.pose ?? (f.scr.pose = new Screen(f.ui, 'f_pose')); sc.clear(); sc.build(() => { wrPose(f); pageEnter(f.ui, sc.root, 'pose'); }); }

/** 按圆裁剪（圆心 / 半径用矩形内像素坐标给；圆可以比矩形大、只露一段弧），边缘 1px 抗锯齿；独立着色器缓存键 */
function circleClip(ic: Icon, cx: number, cy: number, r: number, w: number, h: number) {
  const prev = ic.mat.onBeforeCompile;
  ic.mat.onBeforeCompile = (sh, rr) => {
    prev.call(ic.mat, sh, rr);
    sh.uniforms.uCC = { value: [cx, cy, r, 0] }; sh.uniforms.uWH = { value: [w, h] };
    sh.vertexShader = 'varying vec2 vRawUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vRawUv = uv;');
    sh.fragmentShader = 'varying vec2 vRawUv; uniform vec4 uCC; uniform vec2 uWH;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { vec2 pp = vec2(vRawUv.x * uWH.x, (1.0 - vRawUv.y) * uWH.y) - uCC.xy; float dd = length(pp); if (dd > uCC.z) discard; diffuseColor.a *= clamp(uCC.z - dd, 0.0, 1.0); }');
  };
  ic.mat.customProgramCacheKey = () => 'uiicon-circclip';
}
// ================= ③ 英雄排行榜（champion-leaderboard） =================
const NAMES = ['峡谷之巅', '高树点', '无名小卒', '夜雨听风', '蓝色药水', '北境之心', '冰霜布隆', '暮光之眼', '一刀一个', '不会补刀', '辅助之神', '野区霸主'];
const TABS = ['all', 'Fighter', 'Tank', 'Assassin', 'Mage', 'Support', 'Marksman'];
const hash = (t: string) => { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
/** polish5：金 / 银 / 铜立体排名徽章（六边盾 + 渐变金属 + 高光 + 小飘带；数字另用文字叠） */
const medal = (a: string, b: string, c: string, rim: string) => svgR(`<defs><linearGradient id="m" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient><linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${rim}"/><stop offset="1" stop-color="#2a1c08"/></linearGradient></defs>
<path d="M36 70L28 98l22-9 22 9-8-28z" fill="#1d5a82" stroke="#0c2a40" stroke-width="3"/><path d="M50 4l40 22v40L50 90 10 66V26z" fill="url(#r)"/><path d="M50 11l33 18v34L50 83 17 63V29z" fill="url(#m)" stroke="#fff6d8" stroke-opacity="0.7" stroke-width="2"/><path d="M50 11l33 18-33 12-33-12z" fill="#ffffff" fill-opacity="0.38"/><path d="M24 34l26 12" stroke="#ffffff" stroke-opacity="0.3" stroke-width="3"/>`, '0 0 100 100');
const MEDALS = [medal('#fff0b0', '#e2b84a', '#94651a', '#fff2c0'), medal('#fafcff', '#b4c2d2', '#6a7a8e', '#eef4ff'), medal('#ffd8b0', '#c9803c', '#7a4318', '#f4cfa0')];
const hFadeB = (c: string, stops: [number, number][]) => svg(`<defs><linearGradient id="h" x1="0" x2="1" y1="0" y2="0">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient></defs><rect width="100" height="100" fill="url(#h)"/>`, '0 0 100 100', 256, 16);
export function wrBoard(f: F) {
  const ui = f.ui; const { fr, X, Y, R, Q, FX, K, k } = wrMap(f); const H = f.H.board = {} as any; const el: Record<string, any> = H.el = {};
  const tab = H.tab = f.wrBoardTab ?? 0;
  el.bg = new Icon(ui, fr, '/riot/frontend/rift/gameflow-background-dark.jpg', -12, { fit: 'cover' });
  el.dim = hexP(ui, fr, { radius: 0, top: 0x15426a, bottom: 0x0b2a46, border: 0, borderW: 0, alpha: 0.7, z: -11 });
  el.lightR = glow(ui, { x: X(380), y: Y(-60), w: X(760) - X(380), h: Y(250) - Y(-60) }, radial('#38c6f4', [[0, 0.42], [0.55, 0.14], [1, 0]]), { z: -10, opacity: 0.8 }); // polish5：通透蓝金榜单底（右上冷青亮区）
  el.lightB = glow(ui, { x: fr.x, y: Y(250), w: fr.w, h: Y(430) - Y(250) }, radial('#d9b771', [[0, 0.22], [0.6, 0.06], [1, 0]]), { z: -10, opacity: 0.8 });
  // 左：大圆窗原画（阿狸，蓝色调接近参考图），右缘金色弧
  const c = Q(-41, 191, 566);
  el.haloC = glow(ui, Q(-41, 191, 700), radial('#38c6f4', [[0, 0], [0.7, 0], [0.8, 0.5], [0.9, 0.16], [1, 0]]), { z: -9, opacity: 1, pulse: [3.2, 0.03] }); // polish5：金青能量外圈光晕
  el.haloG = glow(ui, Q(-41, 191, 640), radial('#d9b771', [[0, 0], [0.76, 0], [0.86, 0.5], [1, 0]]), { z: -8, opacity: 0.85 });
  el.artGlow = icon(f, Q(-41, 191, 584), ring('#47b6ff', 2.2, true, 47), -9, { opacity: 0.85 });
  const ar = { x: fr.x, y: fr.y, w: c.x + c.w - fr.x, h: Y(360) - fr.y }; // 只铺看得见的那块（圆的右侧），原画按整张高度放，人物不会被放得太大
  el.art = new Icon(ui, ar, CH + 'Ahri/splash.jpg', -8, { fit: 'cover', crop: [0.2, 0, 1, 1] }); circleClip(el.art, c.x + c.w / 2 - ar.x, c.y + c.h / 2 - ar.y, c.w / 2, ar.w, ar.h);
  // pixel_fix_v3 P1-13：左侧换成官方同款亚索 / 金克丝群像圆窗（官方 06 去字，/ref/wr/wr_board_art.jpg，运行时素材不进 git），按参考空间 1:1 铺；缺图时下层阿狸圆窗兜底
  el.artRef = new Icon(ui, R(0, 0, 252, 393), '/ref/wr/wr_board_art.jpg', -6.5, { fit: 'stretch', noSkel: true });
  el.artRefL = icon(f, { x: fr.x, y: fr.y, w: X(0) - fr.x + K(6), h: fr.h }, vFade('#06121e', 1, 1), -6.4);
  el.artRefR = icon(f, R(236, 0, 253, 393), hFadeB('#0d2238', [[0, 0], [1, 0.95]]), -6.4);
  el.artLit = glow(ui, Q(-41, 191, 520), radial('#9fdcff', [[0, 0.3], [0.7, 0.1], [1, 0]]), { z: -6, opacity: 0.8 }); // polish5：提亮左侧英雄圆框
  el.artTop = icon(f, { x: fr.x, y: fr.y, w: X(250) - fr.x, h: Y(40) - fr.y }, vFade('#04080d', 0.55, 0), -7); // 标题压在原画上：顶上压暗一层保字清楚
  el.artRing = icon(f, c, ring('#d8b46a', 1.1, false, 49.6), -7);
  // 顶栏
  el.back = icon(f, Q(26, 16, 15), ICON.back);
  el.title = mt(f, 44, 16.5, '排行榜', 13.5, { pal: 'white', ls: 0.08 }); // pixel_fix_v5：原版 LEADERBOARD 白字、无光晕无金线 // polish1：页眉标题 = 鎏金字 + 中心展开金线
  el.help = icon(f, Q(98, 17, 13), IC.help, 6);
  H.back = hitW(f, 46, 16, 60, 26, () => f.showHome(), '返回', 'quit');
  el.right = [[ICON.tasks, 592], [ICON.chat, 635], [ICON.friends, 677]].map(([u, x]) => icon(f, Q(x as number, 18, 20), u as string));
  // 职业页签
  el.tabs = TABS.map((t, i) => { const x = [271.6, 315.2, 359.6, 402.6, 447, 490, 535.6][i]; const ic = icon(f, Q(x, 49, 16), CLASS_ICON(t, i === tab ? '#ffffff' : '#9a8f76'), 6); hitW(f, x, 49, 40, 30, () => { if (f.stage !== 'board' || f.wrBoardTab === i) return; f.wrBoardTab = i; f.showBoard(); }, t === 'all' ? '全部' : CLASS_ZH[t]); return ic; });
  el.tabLine = P(ui, R(255.9, 64.4, 687, 65.2), 0x2c3e52, 0x2c3e52, 1, 3);
  el.panel = hexP(ui, { x: X(255.9), y: Y(99), w: X(687) - X(255.9), h: Y(351) - Y(99) }, { radius: 0, top: 0x174468, bottom: 0x0e2c48, border: 0, borderW: 0, alpha: 0.5, z: 1 });
  el.h1 = wt(f, 264.7, 81.2, '英雄', 8.6, 0xa9b6c2, { ls: 0.1 }); el.h2 = wt(f, 433.3, 81.2, '本服第一', 8.6, 0xa9b6c2, { ls: 0.1 }); el.h3 = wt(f, 632.5, 81.2, '评分', 8.6, 0xa9b6c2, { ls: 0.1, anchorX: 'right' });
  const list = CHAMPS.filter(r => META[r.id] && (TABS[tab] === 'all' || META[r.id][0].includes(TABS[tab]))).map(r => ({ id: r.id, rating: 1400 + hash(r.id) % 400, who: NAMES[hash(r.id + 'n') % NAMES.length], av: CHAMPS[hash(r.id + 'a') % CHAMPS.length].id }));
  const order = ['Garen', 'Lux', 'Amumu', 'Vayne', 'Ahri']; // 「全部」页前 5 行与参考图同序（盖伦 / 拉克丝 / 阿木木 / 薇恩 / 奥莉安娜→我们没有奥莉安娜，用阿狸）
  list.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99) || b.rating - a.rating);
  H.rows = list.slice(0, 5).map((r, i) => {
    const cy = [124.9, 177.4, 230.6, 283.8, 337][i]; const fade = i === 4; const tc = fade ? 0x6f7882 : 0xe6e2d8;
    // pixel_fix_v3 P1-13：官方所有行同一样式 = 无框暗透明行 + 底部细分隔线；首行不再金框高亮，行首不放名次徽章
    const rowF = new Panel(ui, R(257.5, cy - 25.6, 685.5, cy + 25.6), { radius: 0, top: 0x0c1e30, bottom: 0x0a1a2a, border: 0, borderW: 0, alpha: fade ? 0.22 : 0.38, z: 2 });
    const rowHi = [new Panel(ui, R(257.5, cy + 25.6, 685.5, cy + 26.3), { radius: 0, top: 0x2a4258, bottom: 0x2a4258, border: 0, borderW: 0, alpha: 0.8, z: 3 })];
    const rk: any[] = [];
    const ic = new Icon(ui, Q(284.5, cy, 31), CH + r.id + '/icon.png', 4, fade ? { opacity: 0.45 } : {});
    const fb = box(ui, Q(284.5, cy, 33), fade ? 0x5b4a28 : 0xb48a43, Math.max(1, 1.2 * k), 5);
    const nm = wt(f, 308.4, cy, zh(r.id), 10, tc);
    const av = new Icon(ui, Q(453, cy, 30), CH + r.av + '/icon.png', 4, { round: true, ...(fade ? { opacity: 0.45 } : {}) });
    const avR = icon(f, Q(453, cy, 37), ring(fade ? '#6a5a36' : '#d4af62', 4), 5); const avR2 = icon(f, Q(453, cy, 33), ring('#2a1e0a', 3), 5);
    const who = wt(f, 479, cy, r.who, 9.6, tc);
    const rt = wt(f, 632.5, cy - 1, r.rating.toLocaleString('en-US'), 10.5, tc, { anchorX: 'right' });
    const ch = icon(f, Q(659.8, cy, 10), IC.chevR, 5, { opacity: fade ? 0.4 : 1 });
    const hit = i < 4 ? hitW(f, 471, cy, 430, 50, () => { if (f.stage !== 'board') return; f.wrChamp = r.id; f.wrChampFrom = 'board'; f.wrAbil = -1; f.showChamp(); }, zh(r.id), 'gold') : null;
    return { id: r.id, ic, fb, nm, av, avR, avR2, who, rt, ch, hit, rowF, rowHi, rk };
  });
  // 底栏：排位 | 英雄（英雄高亮 + ﹀）
  el.bar = P(ui, FX(351, 393), 0x0b1219, 0x060a0f, 0.96, 6);
  el.barLine = P(ui, FX(350.6, 351.6), 0x8a7240, 0x8a7240, 1, 7);
  el.barHi = hexP(ui, { x: X(341), y: Y(351.6), w: fr.x + fr.w - X(341), h: fr.y + fr.h - Y(351.6) }, { radius: 0, top: 0x52411a, bottom: 0x0e1620, border: 0, borderW: 0, alpha: 0.92, z: 6 });
  el.barGlow = glow(ui, { x: X(380), y: Y(351.6), w: X(660) - X(380), h: Y(366) - Y(351.6) }, radial('#ffd98a', [[0, 0.5], [1, 0]], 256, 24), { z: 7, opacity: 0.85 });
  el.barChev = icon(f, Q(520.6, 354.5, 12), ICON.chev, 8);
  el.barSep = P(ui, R(340.6, 362, 341.4, 384), 0x4a4434, 0x4a4434, 1, 7);
  el.tRank = wt(f, 170.6, 374, '排位', 11.5, 0x9d978a, { anchorX: 'center', ls: 0.1, z: 8 });
  el.tChamp = wt(f, 520.6, 374, '英雄', 12, 0xffdf9a, { anchorX: 'center', ls: 0.1, z: 8 });
  hitW(f, 170.6, 374, 120, 36, () => {}, '排位');
}
export function buildWRBoard(f: F) { const sc: Screen = f.scr.board ?? (f.scr.board = new Screen(f.ui, 'f_board')); sc.clear(); sc.build(() => { wrBoard(f); pageEnter(f.ui, sc.root, 'board'); }); }
