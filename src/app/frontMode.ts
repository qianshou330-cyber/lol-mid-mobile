/**
 * T-24 gap/lobby ② 峡谷手机端「选择模式」页（只有峡谷 + 触屏横屏走这里；大乱斗 / 桌面一行不走）。
 * 原版：牵手真机图 ref_05（2796×1290 = 852×393 @3.282，港台服），**直接按真机图坐标做**（不是视频换算，不标「待真机校准」）。
 *
 * 做法：底图 /ref/mode/bg_mode2.jpg = 真机图只抹掉文字（tools/lobby/crop_mode_assets.py）；圆形模式徽章 / 金色双弧 / 奖励卡 / 头像 / 返回箭头 / 问号 / 锁 / 信息键
 * 这些图形原样烤在底图里（没有拆成独立素材 → 交美术清单见 02_mode/README.md）；文字、点击区由程序放。
 * 坐标：852×393 屏幕坐标直摆（同大厅主页的 homeMap），其他机型按比例拉伸。缺底图（/ref/ 404）时退回旧的极光底图 + 空页面，不会白块。
 * 功能：点中央徽章 → 派对房间；「‹」→ 大厅主页。其余（左侧两个置灰模式、奖励卡、底部页签、信息键、问号）只有外观。
 * 大乱斗入口已经在大厅主页右下入口条，这一页不再放。
 * 文案：港台服繁体 → 国服叫法，查不到的都是「推测」（见 README §8）。
 */
import { Icon, Screen } from '../ui/ui';
import { FLOW_TEX } from './frontMobileRift';
import { homeMap, refImg, txt, hit, FONT_CJK_BOLD } from './frontHome';

type F = any;
export const MODE_TXT = {
  title: '选择模式', center: '匹配模式', locked: '峡谷之巅', lockedSub: '达到大师III解锁', rank: '排位赛', pvp: '匹配模式',
  hint1: '再进行两场对战可获得', hint2: '英雄积分保护卡', reward: '再进行2场游戏', count: '0/9,066', tab1: '主要模式：S23', tab2: '冒险模式', tab3: '自定义',
};
export function mRiftMode2(f: F) {
  const ui = f.ui; const { fr, R, k } = homeMap(f); const H = f.H.mode = {} as any; const el: Record<string, any> = H.el = {};
  const T = MODE_TXT;
  el.bg = refImg(ui, fr, '/ref/mode/bg_mode2.jpg', -10, () => { el.bg.setUrl(FLOW_TEX.bgAurora); el.bg.setVisible(true); }, { fit: 'cover' });
  // 左上：返回 + 标题（箭头 / 问号烤在底图里）
  el.title = txt(f, 89.5, 17.2, T.title, 12.3, 0xede7d7, { font: FONT_CJK_BOLD });
  H.back = hit(f, 82, 22, 26, 26, () => f.showHome(), '返回', 'quit', { round: true });
  // 中央标题
  el.center = txt(f, 425.5, 60.5, T.center, 12, 0xfff8e8, { anchorX: 'center', font: FONT_CJK_BOLD });
  // 左侧模式列表（圆徽章烤在底图）：两项置灰 + 选中项
  el.locked = txt(f, 107, 129.7, T.locked, 10.5, 0x5e5d58, { font: FONT_CJK_BOLD });
  el.lockedSub = txt(f, 107, 143.8, T.lockedSub, 8.6, 0x4a4f69);
  el.rank = txt(f, 107, 197, T.rank, 10.5, 0x5e5d58, { font: FONT_CJK_BOLD });
  el.pvp = txt(f, 106.6, 257.8, T.pvp, 10.8, 0xfef7e7, { font: FONT_CJK_BOLD });
  // 提示行（白字 + 金字，? 烤在底图）
  el.hint1 = txt(f, 329.2, 296, T.hint1, 10.4, 0xe9e5ee);
  el.hint2 = txt(f, 434.5, 296, T.hint2, 10.4, 0xeec96b);
  // 右侧奖励卡 + 进度条
  el.reward = txt(f, 672, 206.5, T.reward, 9.4, 0xc3c0b8);
  el.count = txt(f, 723.5, 236.2, T.count, 11, 0xeee4d0, { anchorX: 'center', ls: -0.1 });
  // 底部页签
  el.tab1 = txt(f, 115.6, 372.5, T.tab1, 12.4, 0xfbf8f2, { font: FONT_CJK_BOLD });
  el.tab2 = txt(f, 454.5, 372.5, T.tab2, 12, 0xa8a292, { anchorX: 'center', font: FONT_CJK_BOLD });
  el.tab3 = txt(f, 722.5, 372.5, T.tab3, 12, 0xa8a292, { anchorX: 'center', font: FONT_CJK_BOLD });
  // 点徽章进派对房间（徽章中心 (426,176)，金弧外沿 r≈100）
  H.enter = hit(f, 426, 176, 150, 150, () => f.enterParty(), '进入房间', 'gold', { round: true });
}
export function buildMode2(f: F) { const s: Screen = f.scr.mode ?? (f.scr.mode = new Screen(f.ui, 'f_mode')); s.clear(); s.build(() => mRiftMode2(f)); }
