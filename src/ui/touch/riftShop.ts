import { hudSound } from '../../audio/hudSound'; // gameplay1 A2
/**
 * T-33 P-B1（牵手 12-05 13:2x：「局内商店以录屏 kf_t0233_00 / 0240_00 / 0247_00 为准」）：峡谷手机商店（DOM，只在 mapId() === 'map11' 时由 MobileShop 转给它；大乱斗仍是 MobileShop 原版面）。
 * 参考：现行版真机录屏 ref_video_1205/keyframes/kf_t0233_00（推荐页 + 合成树）、kf_t0240_00（属性页）、kf_t0247_00（选部件后的合成树 + 差价）；IIG recommended-item.png / store.png 只作补充。
 *   左：竖分类 推荐 / 战士 / 刺客 / 射手 / 法术 / 防御 / 辅助 / 鞋子（当前项金字 + 金色右边条）。分类没有原版数据，按 Data Dragon tags 推断（见 CAT），消耗品 / 饰品放进「辅助」第一组
 *   中：分组标题 + 装备格（图标上直接写价格 = 差价 RecipeBook.plan().cost；已拥有 = 右上绿勾；买不起 = 图标变暗 + 中间锁徽，不写价格，同录屏）；推荐页另有「推荐核心装备」卡（图标 + 价格 + 名字 + 一句简介）
 *       底栏：金币、背包 6 格（点一格 = 选中它，可出售）、撤销
 *   右：两个标签（属性 / 合成树）+ 关闭 ✕；合成树 =「可合成」一排（各自差价）+「合成路线」两层树（已持有的部件打勾不标价）；属性 = 名字 + 属性行 + 原版提示文本（tips.zh_CN.json，读不到只显示属性）
 *       最下：购买键（金币图标 + 差价）；选中背包格时换成「出售」
 * 买 / 卖 / 撤销都走 touchCommands → ItemShopHost.tryBuy / sell / undo（内部 order('buy'|'sell'|'undo') 进现有指令队列），界面不判断能不能买、不改 sim。
 * 跳过（见 ui_pages/PLAN.md）：「出装方案」键与分享、核心装备卡的「克制英雄」头像（无数据）、预购（PRE-ORDER）、图标下方类型小徽章（N / 循环箭头）。
 */
import type { ShopItem } from '../../game/sim/shop';
import type { BuyResult } from '../itemShop';
import { recommend } from '../itemShopRec';
import { renderTip, type TipData } from '../itemShopTip';
import WAD from '../../../config/items_wad.json';
import { touchShop, touchBuy, touchSell, touchUndo, type TouchCmdHost } from './touchCommands';
import { STAT } from './mobileShop';
import { hexBtnCss, metalTile, SHEEN_KF, GOLD_TEXT, SERIF_FAMILY, ensureSerifP3 } from './wrPolish3'; // polish3：商店 1:1 精修（金属格 / 合成线 / 海克斯键）

export interface RiftShopHost extends TouchCmdHost { shopOpen(): boolean; phase(): string }
const WI = (WAD as any).items as Record<string, any>;
const REF = '/ref/pages/shop/';
const GOLD_ICON = '/riot/ux/floatingtext/goldicon.png';
/** 分类：Data Dragon tags 推断（手游分类表没有数据） */
const CAT: [string, string, (t: Set<string>) => boolean][] = [
  ['rec', '推荐', () => false],
  ['physical', '物理', t => t.has('Damage') || t.has('CriticalStrike') || t.has('AttackSpeed') || t.has('OnHit') || t.has('ArmorPenetration') || t.has('LifeSteal')],
  ['magic', '魔法', t => t.has('SpellDamage') || t.has('MagicPenetration') || (t.has('Mana') && !t.has('Damage'))],
  ['defense', '防御', t => ((t.has('Health') || t.has('Armor') || t.has('SpellBlock') || t.has('HealthRegen')) && !t.has('Damage') && !t.has('SpellDamage')) || t.has('GoldPer') || t.has('Aura') || t.has('Consumable') || t.has('Trinket') || t.has('Vision')],
  ['boots', '鞋子', t => t.has('Boots')],
]; // gap/wr_ui batch2：分类照 Wild Rift boots-item 参考图（推荐 / 物理 / 魔法 / 防御 / 鞋子）；原「辅助」里的消耗品 / 饰品 / 金币装并进「防御」（参考图没有辅助页，推断）
/** 一件装备进哪些分类：先按 CAT 规则，一条都不中再按主属性兜底（长剑 / 十字镐这类只有 Damage 的基础件 → 战士 + 刺客） */
function catsOf(tags: string[]) {
  const t = new Set(tags); const out = new Set(CAT.slice(1).filter(c => c[2](t)).map(c => c[0]));
  if (!out.size) {
    if (t.has('Damage') || t.has('AttackSpeed') || t.has('CriticalStrike')) out.add('physical');
    else if (t.has('SpellDamage') || t.has('Mana')) out.add('magic');
    else out.add('defense');
  }
  return out;
}
const WHY: Record<string, string> = { far: '只能在泉水附近或阵亡时购买', full: '装备栏已满', gold: '金币不足', limit: '已达持有上限', level: '等级不够（需要 9 级）' };
const UNDO_SVG = '<svg viewBox="0 0 24 24"><path d="M9 7H4v5" stroke="#e8eef4" stroke-width="2.2" fill="none"/><path d="M4.5 11.5Q8 6 13.5 7.5T19 15q-1 4-6 4.5" stroke="#e8eef4" stroke-width="2.2" fill="none"/></svg>';
const T_DETAIL = '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="16" rx="1.5" fill="none" stroke="#c8d2dc" stroke-width="2"/><path d="M8 9h8M8 13h8M8 17h5" stroke="#c8d2dc" stroke-width="2"/></svg>';
const V_LIST = '<svg viewBox="0 0 12 12"><path d="M1 2h10M1 6h10M1 10h10" stroke="#e8eef4" stroke-width="1.8"/></svg>';
const V_GRID = '<svg viewBox="0 0 12 12"><rect x="1" y="1" width="4" height="4" fill="#c8d2dc"/><rect x="7" y="1" width="4" height="4" fill="#c8d2dc"/><rect x="1" y="7" width="4" height="4" fill="#c8d2dc"/><rect x="7" y="7" width="4" height="4" fill="#c8d2dc"/></svg>';
const T_TREE = '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="5" fill="#c8d2dc"/><rect x="3" y="16" width="6" height="5" fill="#c8d2dc"/><rect x="15" y="16" width="6" height="5" fill="#c8d2dc"/><path d="M12 8v4M6 16v-4h12v4" stroke="#c8d2dc" stroke-width="2" fill="none"/></svg>';
export const RIFT_SHOP_CSS = `
#rs-shop{position:fixed;left:0;right:0;top:17px;bottom:0;z-index:30;display:none;background:rgba(11,16,23,.94);color:#e8e2d4;font:600 12px/1.25 system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;touch-action:none;-webkit-user-select:none;user-select:none;
  padding:0 env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);box-sizing:border-box;border-top:1px solid #2b3540}
#rs-shop.on{display:flex}
#rs-shop .lm{flex:1;min-width:0;display:flex;flex-direction:column;border-right:1px solid #33404c}
#rs-shop .up{flex:1;min-height:0;display:flex}
#rs-shop .cat{flex:none;width:103px;display:flex;flex-direction:column;padding-top:0;background:rgba(5,8,12,.55);border-right:1px solid #2a3440;position:relative}
#rs-shop .cat div[data-act^="tab:"]{height:52px;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:700;color:#c9ccd0;letter-spacing:1.5px;border-right:3px solid transparent;box-sizing:border-box}
#rs-shop .cat div[data-act^="tab:"].on{color:#e3b54b;border-right-color:#c8aa6e;background:linear-gradient(90deg,rgba(60,70,80,.25),rgba(120,120,110,.28))}
#rs-shop .cat .vw{position:absolute;left:20px;top:276px;width:61px;height:44px;display:flex;align-items:center}
#rs-shop .cat .vw .pill{display:flex;width:61px;height:21px;border:1.5px solid #5a8fb8;border-radius:11px;overflow:hidden;box-sizing:border-box;background:#0b1620}
#rs-shop .cat .vw .pill span{flex:1;display:flex;align-items:center;justify-content:center}
#rs-shop .cat .vw .pill span.on{background:#2d5f86}
#rs-shop .cat .vw svg{width:11px;height:11px}
#rs-shop .mid{flex:1;min-width:0;display:flex;flex-direction:column}
#rs-shop .list{flex:1;position:relative;overflow:hidden}
#rs-shop .grid{padding:20px 4px 10px 10px}
#rs-shop .grid.lv{column-count:2;column-gap:15px;column-rule:1px solid #2a3440}
#rs-shop .sb{break-inside:avoid;margin-bottom:4px}
#rs-shop .sec{height:12.5px;display:flex;align-items:center;padding-left:8px;margin:0 0 9px;font-size:10px;color:#a9b1b9;letter-spacing:1.5px;background:linear-gradient(90deg,rgba(70,82,96,.55),rgba(70,82,96,.08))}
#rs-shop .row{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px}
#rs-shop .it{display:flex;align-items:center;gap:7px;height:44px;margin-bottom:26px}
#rs-shop .it .tx2{min-width:0}
#rs-shop .it .nm{font-size:10.5px;font-weight:700;color:#f2f0ea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
#rs-shop .it .sub{margin-top:4px;font-size:9px;color:#aab2ba;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
#rs-shop .tile{position:relative;flex:none;width:44px;height:44px;border:1.5px solid #45525f;background:#0a121c center/cover no-repeat;box-sizing:border-box}
#rs-shop .tile.sel{border-color:#e8d9a8;box-shadow:0 0 0 1px #c8aa6e}
#rs-shop .tile .pr{position:absolute;left:0;right:0;bottom:0;text-align:center;font-size:10px;font-weight:800;color:#fff;text-shadow:0 0 2px #000,0 1px 2px #000}
#rs-shop .tile.poor .pr{color:#9aa0a8}
#rs-shop .tile.poor:before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.45)}
#rs-shop .tile .lk{position:absolute;left:50%;top:50%;width:20px;height:20px;transform:translate(-50%,-50%);background:url(${REF}lock.png) center/100% 100% no-repeat}
#rs-shop .tile .ok{position:absolute;right:-5px;top:-5px;width:12px;height:12px;border-radius:50%;background:#2e9b3a url(${REF}owned.png) center/100% 100% no-repeat;box-shadow:0 0 0 1px #0b1017}
#rs-shop .bot{flex:none;height:44px;display:flex;align-items:center;gap:0;padding:0;border-top:1px solid #33404c;background:rgba(6,9,13,.7)}
#rs-shop .gd{flex:none;display:flex;align-items:center;gap:4px;width:103px;padding-left:16px;box-sizing:border-box;font-size:13px;font-weight:800;color:#f0ece2}
#rs-shop .gd i{width:15px;height:13px;background:url(${GOLD_ICON}) center/100% 100% no-repeat}
#rs-shop .sl{flex:none;width:38px;height:36px;margin-right:5px;border:1px solid #4a5662;background:#0d141c center/cover no-repeat;box-sizing:border-box}
#rs-shop .sl:first-of-type{margin-left:4px}
#rs-shop .sl.sel{border:2px solid #e8d9a8}
#rs-shop .ud{margin-left:auto;margin-right:6px;width:80px;height:44px;display:flex;align-items:center;justify-content:center}
#rs-shop .ud b{display:flex;align-items:center;justify-content:center;width:80px;height:29px;border:1.5px solid #a08a5c;background:linear-gradient(#141c24,#0b1118);box-sizing:border-box}
#rs-shop .ud svg{width:17px;height:17px}#rs-shop .ud.dis{opacity:.4}
#rs-shop .rt{flex:none;width:185px;display:flex;flex-direction:column;background:rgba(8,12,17,.6)}
#rs-shop .tb{flex:none;display:flex;height:44px;margin-top:7px;border-bottom:1px solid #2a3440}
#rs-shop .tb div{flex:1;display:flex;align-items:center;justify-content:center}
#rs-shop .tb div.on{background:linear-gradient(rgba(140,150,160,.06),rgba(140,150,160,.24));border-bottom:2px solid #c8aa6e}
#rs-shop .tb svg{width:15px;height:15px}#rs-shop .tb .x{font-size:18px;color:#e8eef4}
#rs-shop .pn{flex:1;overflow:hidden;padding:6px 8px;position:relative}
#rs-shop .pn h4{margin:4px 0;font-size:10px;color:#aeb6bf;font-weight:600}
#rs-shop .pn .emp{position:absolute;left:0;right:0;top:100px;text-align:center;font-size:9px;font-weight:500;color:#aab2ba}
#rs-shop .into{display:flex;gap:4px}
#rs-shop .nd{position:relative;width:36px;height:36px;border:1.5px solid #4c5866;background:#0a121c center/cover no-repeat;box-sizing:border-box;flex:none}
#rs-shop .nd .pr{position:absolute;left:-4px;right:-4px;bottom:0;text-align:center;font-size:10px;color:#fff;text-shadow:0 0 2px #000,0 1px 2px #000}
#rs-shop .nd.sel{border-color:#e8d9a8}
#rs-shop .nd .ok{position:absolute;right:-5px;top:-5px;width:12px;height:12px;border-radius:50%;background:#2e9b3a url(${REF}owned.png) center/100% 100% no-repeat}
#rs-shop .tree{display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:4px}
#rs-shop .tr{display:flex;gap:4px;justify-content:center;position:relative;padding-top:8px}
#rs-shop .col{display:flex;flex-direction:column;align-items:center;gap:8px}#rs-shop .tr.wrap{flex-wrap:wrap}
#rs-shop .tr.k:before{content:"";position:absolute;top:0;left:18px;right:18px;height:1px;background:#7a8592}
#rs-shop .dn{font-size:12px;color:#fff;margin-bottom:4px}#rs-shop .st{font-size:10px;color:#7fe08a;white-space:pre-line}
#rs-shop .tx{font-size:10px;color:#c8ccd2;white-space:pre-line;margin-top:6px;line-height:1.35}
#rs-shop .buy{flex:none;height:32px;margin:6px 10px;border:1.5px solid #a08a5c;display:flex;align-items:center;justify-content:center;gap:6px;font-size:13px;color:#f0e6d2;background:linear-gradient(#172330,#0d151e)}
#rs-shop .buy i{width:16px;height:14px;background:url(${GOLD_ICON}) center/100% 100% no-repeat}
#rs-shop .buy.dis{opacity:.45}
#rs-shop .buy.none{visibility:hidden}
#rs-shop .msg{position:absolute;left:50%;top:4px;transform:translateX(-50%);padding:3px 10px;background:rgba(0,0,0,.78);border:1px solid #c8aa6e;font-size:11px;color:#ffd36b;white-space:nowrap;display:none;z-index:2}
#rs-shop .hint{font-size:10px;color:#ffd36b;padding:0 8px 2px}
`
/* polish3：1:1 精修 —— 底板 = 深海蓝金属渐变 + 极淡斜纹 + 顶部 / 分栏金线；分类 = 当前项鎏金字 + 金色发光右边条 + 暖光底；
   分组标题 = 左侧金色竖饰 + 金渐变底条；装备格 = 暗金外框 + 亮金内描边（outline），选中 = 亮金框 + 背后金色光晕 + 青色内线；
   合成树 = 金色发光连线（竖线 + 横线 + 节点圆点）；右栏标签选中暖金底 + 金色下划线；购买 = 湛蓝海克斯金属键（切角 + 金框 + 流光），撤销 = 暗蓝金边键 */ + `
${SHEEN_KF}
#rs-shop{background:repeating-linear-gradient(135deg,rgba(120,160,200,.025) 0 1px,transparent 1px 7px),radial-gradient(ellipse 60% 70% at 40% 30%,rgba(28,48,70,.5),transparent 70%),linear-gradient(180deg,rgba(14,24,36,.96),rgba(7,12,19,.97));border-top:1px solid #6e5a32}
#rs-shop:after{content:"";position:absolute;left:0;right:0;top:-17px;height:17px;background:rgba(8,12,18,.9);pointer-events:none} /* pixel_fix_v3 P2-1：顶部 17px 条也压暗，局内血条不再透出 */
#rs-shop:before{content:"";position:absolute;left:0;right:0;top:-1px;height:1px;background:linear-gradient(90deg,transparent,#c8aa6e 20%,#fff0c0 50%,#c8aa6e 80%,transparent);pointer-events:none;z-index:1}
#rs-shop .lm{border-right:1px solid #5e4c28}
#rs-shop .cat{background:linear-gradient(90deg,rgba(4,8,13,.75),rgba(10,16,24,.55));border-right:1px solid #4a3c20}
#rs-shop .cat div[data-act^="tab:"]{position:relative;color:#b9bec4;border-right:none;font-family:${SERIF_FAMILY};font-weight:900;font-size:13px}
#rs-shop .cat div[data-act^="tab:"]:after{content:"";position:absolute;left:14px;right:14px;bottom:0;height:1px;background:linear-gradient(90deg,transparent,rgba(120,110,80,.35),transparent)}
#rs-shop .cat div[data-act^="tab:"].on{color:#f6d88a;background:radial-gradient(ellipse 80% 70% at 100% 50%,rgba(240,200,110,.22),transparent 70%),linear-gradient(90deg,rgba(40,48,58,.2),rgba(110,96,64,.32))}
#rs-shop .cat div[data-act^="tab:"].on:before{content:"";position:absolute;right:0;top:4px;bottom:4px;width:3px;background:linear-gradient(180deg,transparent,#fff0c0 30%,#e0b860 70%,transparent)}
#rs-shop .cat .vw .pill{border-color:#c8aa6e;background:linear-gradient(#0e1a26,#08111a)}
#rs-shop .cat .vw .pill span.on{background:linear-gradient(#3a86b8,#1a4e78)}
#rs-shop .grid.lv{column-rule:1px solid rgba(120,100,60,.35)}
#rs-shop .sec{position:relative;height:14px;padding-left:12px;color:#e8d6a6;font-weight:700;background:linear-gradient(90deg,rgba(120,100,60,.45),rgba(70,82,96,.18) 55%,transparent)}
#rs-shop .sec:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(#fff0c0,#c8a25a)}
#rs-shop .sec:after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;background:linear-gradient(90deg,rgba(200,170,110,.6),transparent 70%)}
${metalTile('#rs-shop .tile')}
#rs-shop .tile.sel{border-color:#fff0c0 !important;outline:1.5px solid rgba(110,230,255,.85);outline-offset:-3.5px}
#rs-shop .tile.sel:after{content:"";position:absolute;inset:-9px;z-index:-1;background:radial-gradient(closest-side,rgba(255,214,120,.55),rgba(255,214,120,.18) 60%,transparent)}
#rs-shop .it{position:relative;isolation:isolate}
#rs-shop .it:has(.tile.sel){background:linear-gradient(90deg,rgba(200,170,110,.16),transparent 80%)}
#rs-shop .it:has(.tile.sel) .nm{color:#fff2c4}
#rs-shop .tile .ok{background-color:#33b345}
${metalTile('#rs-shop .sl', 'rgba(255,226,160,.16)')}
#rs-shop .sl{background-color:#0a121b}
#rs-shop .sl.sel{border-color:#fff0c0 !important;outline:1.5px solid rgba(110,230,255,.85)}
#rs-shop .bot{border-top:1px solid #5e4c28;background:linear-gradient(180deg,rgba(14,22,32,.85),rgba(5,8,12,.9))}
#rs-shop .gd{font-family:${SERIF_FAMILY};font-size:14px;color:#f6e7b8}
${hexBtnCss('#rs-shop .ud b', 'dark', 6)}
#rs-shop .rt{background:linear-gradient(180deg,rgba(12,20,30,.75),rgba(6,10,15,.8));border-left:1px solid #4a3c20}
#rs-shop .tb{border-bottom:1px solid #5e4c28}
#rs-shop .tb div{position:relative}
#rs-shop .tb div.on{background:radial-gradient(ellipse 70% 90% at 50% 100%,rgba(240,200,110,.28),transparent 75%),linear-gradient(rgba(140,150,160,.04),rgba(140,150,160,.16));border-bottom:2px solid #e8c878}
#rs-shop .pn h4{position:relative;margin:6px 0 5px;padding-bottom:3px;color:#e8d6a6;font-weight:700;letter-spacing:1px}
#rs-shop .pn h4:after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,#c8aa6e,rgba(200,170,110,.25) 60%,transparent)}
${metalTile('#rs-shop .nd')}
#rs-shop .nd.sel{border-color:#fff0c0 !important;outline:1.5px solid rgba(110,230,255,.85);outline-offset:-3.5px}
#rs-shop .tree{position:relative}
#rs-shop .tree>.tr:first-child{padding-top:2px}
#rs-shop .tree>.tr:first-child:has(+.tr)>.nd:after{content:"";position:absolute;left:50%;top:100%;width:1.5px;height:10px;margin-left:-.75px;background:linear-gradient(#ffe2a0,#c8a25a)}
#rs-shop .tr.k:before{left:18px;right:18px;height:1.5px;background:linear-gradient(90deg,#c8a25a,#ffe8b0 50%,#c8a25a)}
#rs-shop .tr.k>.nd:before,#rs-shop .tr.k>.col>.nd:before{content:"";position:absolute;left:50%;top:-9.5px;width:1.5px;height:8px;margin-left:-.75px;background:linear-gradient(#ffe8b0,#c8a25a)}
#rs-shop .tr.wrap>.nd:before{display:none}
#rs-shop .col>.nd:has(+.tr):after{content:"";position:absolute;left:50%;top:100%;width:1.5px;height:9px;margin-left:-.75px;background:linear-gradient(#ffe2a0,#c8a25a)}
#rs-shop .dn{font-family:${SERIF_FAMILY};font-weight:900;font-size:13px;${GOLD_TEXT}}
${hexBtnCss('#rs-shop .buy', 'cyan', 7)}
#rs-shop .buy{color:#ffffff;font-family:${SERIF_FAMILY};font-weight:900;font-size:14px;letter-spacing:1px}
#rs-shop .buy.dis{opacity:.55;filter:grayscale(.6)}
#rs-shop .msg{background:linear-gradient(#1a2634,#0b121a);border-color:#e8c878}
`;
const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class RiftShop {
  root: HTMLElement; private vw!: HTMLElement; view: 'list' | 'grid' = 'list'; private cat: HTMLElement; private list: HTMLElement; private grid: HTMLElement; private bot: HTMLElement; private tb: HTMLElement; private pn: HTMLElement; private buyB: HTMLElement; private hint: HTMLElement; private msgE: HTMLElement;
  tab = 'rec'; side: 'tree' | 'detail' = 'tree'; sel: string | null = null; selInv: number | null = null; scroll = 0; private maxScroll = 0; private key = ''; private open = false; private msgUntil = 0;
  private tips: TipData | null = null; private tipsTried = false;
  log: string[] = [];
  private drag: { id: number; y0: number; s0: number; moved: boolean; t: HTMLElement | null; inList: boolean } | null = null;
  constructor(private h: RiftShopHost) {
    ensureSerifP3(); const st = document.createElement('style'); st.textContent = RIFT_SHOP_CSS; document.head.appendChild(st);
    const r = this.root = el('div', '', document.body); r.id = 'rs-shop';
    // gap/wr_ui batch2：左 + 中上下分（上 = 分类 | 列表，下 = 金币 + 背包 + 撤销横跨两栏），右 = 标签 + 面板（boots-item 参考图）
    const lm = el('div', 'lm', r), upE = el('div', 'up', lm);
    this.cat = el('div', 'cat', upE); for (const [k, n] of CAT) { const d = el('div', '', this.cat, n); d.dataset.act = 'tab:' + k; }
    this.vw = el('div', 'vw', this.cat); this.vw.dataset.act = 'view';
    const mid = el('div', 'mid', upE); this.list = el('div', 'list', mid); this.grid = el('div', 'grid', this.list); this.msgE = el('div', 'msg', this.list); this.bot = el('div', 'bot', lm);
    const rt = el('div', 'rt', r); this.tb = el('div', 'tb', rt, `<div data-act="side:detail">${T_DETAIL}</div><div data-act="side:tree">${T_TREE}</div><div class="x" data-act="close">✕</div>`);
    this.pn = el('div', 'pn', rt); this.hint = el('div', 'hint', rt); this.buyB = el('div', 'buy', rt);
    r.addEventListener('pointerdown', e => { e.preventDefault(); if (this.drag) return; try { r.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ } const tg = e.target as HTMLElement; this.drag = { id: e.pointerId, y0: e.clientY, s0: this.scroll, moved: false, t: tg.closest('[data-act]') as HTMLElement | null, inList: this.list.contains(tg) }; });
    r.addEventListener('pointermove', e => { const d = this.drag; if (!d || d.id !== e.pointerId) return; const dy = e.clientY - d.y0; if (Math.abs(dy) > 8) d.moved = true; if (d.moved && d.inList) this.setScroll(d.s0 - dy); });
    const up = (e: PointerEvent, cancel: boolean) => { const d = this.drag; if (!d || d.id !== e.pointerId) return; this.drag = null; if (cancel || d.moved || !d.t) return; const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-act]'); if (hit === d.t) this.act(d.t.dataset.act!); };
    r.addEventListener('pointerup', e => up(e, false)); r.addEventListener('pointercancel', e => up(e, true));
  }
  private setScroll(v: number) { const H = this.list.clientHeight, T = this.grid.scrollHeight; this.maxScroll = Math.max(0, T - H); this.scroll = Math.max(0, Math.min(this.maxScroll, v)); this.grid.style.transform = `translateY(${-this.scroll}px)`; }
  private msg(s: string) { this.msgE.textContent = s; this.msgE.style.display = 'block'; this.msgUntil = performance.now() + 2500; }
  private note(s: string) { this.log.push(s); if (this.log.length > 100) this.log.shift(); }
  private item(id: string) { return this.h.shop.shop().find(i => i.id === id) ?? null; }
  private price(it: ShopItem) { return this.h.shop.plan?.(it)?.cost ?? it.price; }
  private loadTips() { if (this.tipsTried) return; this.tipsTried = true; fetch('/riot/itemshop/tips.zh_CN.json').then(r => (r.ok ? r.json() : null)).then(j => { if (j?.items) { this.tips = j; this.key = ''; } }).catch(() => {}); }
  private tip(id: string) { const it = this.item(id); return this.tips ? renderTip(id, this.tips, WI[id], { price: it?.price ?? 0, aram: false }) : null; }
  act(a: string) {
    const [k, v] = a.split(':');
    if (k === 'tab' || k === 'side') hudSound.riftPlay('storeTab'); else if (k === 'item' || k === 'part' || k === 'inv') hudSound.riftPlay('storeSelect'); // gameplay1 A2：商店点选 / 切分类音
    if (k === 'close') { touchShop(this.h); this.note('关闭'); return; }
    if (k === 'tab') { this.tab = v; this.setScroll(0); this.key = ''; return; }
    if (k === 'side') { this.side = v as 'tree' | 'detail'; this.key = ''; return; }
    if (k === 'view') { this.view = this.view === 'list' ? 'grid' : 'list'; this.setScroll(0); this.key = ''; return; }
    if (k === 'item' || k === 'part') { this.sel = v; this.selInv = null; this.key = ''; return; }
    if (k === 'inv') { const i = Number(v); this.selInv = this.selInv === i ? null : i; const id = this.h.shop.ownedIds()[i]; if (id && this.selInv !== null) this.sel = id; this.key = ''; return; }
    if (k === 'buy') { const it = this.sel ? this.item(this.sel) : null; if (!it) return; const r: BuyResult = touchBuy(this.h, it); this.note(`购买 ${it.id} → ${r}`); this.msg(r === 'ok' ? `已购买 ${it.name}` : WHY[r] ?? r); this.key = ''; return; }
    if (k === 'sell') { if (this.selInv === null) return; const id = touchSell(this.h, this.selInv); this.note(`出售 ${this.selInv} → ${id}`); this.msg(id ? `已出售 ${this.item(id)?.name ?? id}` : '只能在泉水附近或阵亡时出售'); this.selInv = null; this.key = ''; return; }
    if (k === 'undo') { const r = touchUndo(this.h); this.note(`撤销 → ${r ? r.kind + ':' + r.id : null}`); if (r) this.msg(`已撤销${r.kind === 'buy' ? '购买' : '出售'}`); this.key = ''; return; }
  }
  private sections(): { title: string; ids: string[]; core?: string }[] {
    const S = this.h.shop, items = S.shop(); const has = (id: string) => items.some(i => i.id === id);
    if (this.tab === 'rec') {
      const R = S.recipes?.() ?? null; const done = R ? S.ownedIds().filter(id => { const n = R.node(id); return !!n && n.from.length > 0 && n.into.length === 0; }).length : 0;
      const r = recommend(S.mapId(), S.champion?.() ?? '', S.ownedIds(), done);
      const cards = [...new Set(r.cards.flatMap(c => c.items.map(i => i.id)))].filter(has);
      // 录屏只有一排（出装名 + 一排 8 格）+ 核心装备卡：这里把三张卡 + 常规配装并成一排，最多 7 格（434 宽一排放得下，卡片不被挤出屏）
      let ids = [...new Set([...cards, ...r.row.filter(has)])].slice(0, 7);
      if (!ids.length && S.mapId() === 'map11') ids = ['1055', '1056', '1054', '1028', '1036', '1052', '1001', '2003'].filter(has).slice(0, 7); // full_playtest_v4：峡谷无出装数据的英雄（索拉卡 / 金克丝等）推荐页不再整页空白 + 标题折行，兜底通用起始件（同推荐名片 P1-11）
      const out: { title: string; ids: string[]; core?: string }[] = ids.length ? [{ title: r.stage === 'start' ? '起始装备 / 推荐出装' : '推荐出装', ids }] : [];
      const core = r.row.filter(has).find(id => !S.ownedIds().includes(id)) ?? cards[0];
      if (core) out.push({ title: '推荐核心装备', ids: [], core });
      return out.length ? out : [{ title: '这个英雄没有推荐数据，请看其他分类', ids: [] }];
    }
    const pick = items.filter(i => catsOf(i.tags).has(this.tab)).sort((a, b) => a.price - b.price);
    const cons = this.tab === 'defense' ? pick.filter(i => i.tags.some(t => t === 'Consumable' || t === 'Trinket' || t === 'Vision')).map(i => i.id) : [];
    const rest = pick.filter(i => !cons.includes(i.id)); const by = (d: (n: number) => boolean) => rest.filter(i => d(i.depth ?? 1)).map(i => i.id);
    return [{ title: '基础', ids: by(n => n <= 1) }, { title: '进阶', ids: by(n => n === 2) }, { title: '传说', ids: by(n => n >= 3) }, { title: '消耗品 / 饰品', ids: cons }].filter(s => s.ids.length);
  }
  private tile(id: string, gold: number, own: Set<string>, cls = 'tile', act = 'item') {
    const it = this.item(id); if (!it) return '';
    const p = this.price(it), owned = own.has(id), poor = !owned && gold < p;
    return `<div class="${cls}${id === this.sel ? ' sel' : ''}${poor ? ' poor' : ''}" data-act="${act}:${id}" style="background-image:url('${it.icon}')">${owned ? '<i class="ok"></i>' : poor && cls === 'tile' ? '<i class="lk"></i>' : `<div class="pr">${p}</div>`}</div>`;
  }
  /** 列表行（boots-item）：图标（价格 / 已拥有勾 / 买不起锁）+ 名字 + 一句简介（原版提示的 brief，没有就用前两条属性） */
  private rowItem(id: string, gold: number, own: Set<string>) {
    const it = this.item(id); if (!it) return '';
    const tp = this.tips ? this.tip(id) : null; const brief = tp?.brief || STAT.filter(([k]) => it.stats[k]).slice(0, 2).map(([k, n, m, u]) => `+${Math.round(it.stats[k] * m * 10) / 10}${u} ${n}`).join(' ');
    return `<div class="it" data-act="item:${id}">${this.tile(id, gold, own).replace(/ data-act="[^"]*"/, '')}<div class="tx2"><div class="nm">${esc(it.name)}</div><div class="sub">${esc(brief)}</div></div></div>`;
  }
  private render() {
    const S = this.h.shop, gold = Math.floor(S.gold()), owned = S.ownedIds(); const own = new Set(owned);
    this.cat.querySelectorAll('div').forEach(t => t.classList.toggle('on', (t as HTMLElement).dataset.act === 'tab:' + this.tab));
    const secs = this.sections(); // pixel_fix_v3 P2-1：原版打开商店不默认选中，右栏显示「选择一件装备查看合成路线」
    const LV = this.view === 'list'; this.grid.classList.toggle('lv', LV);
    this.vw.innerHTML = `<div class="pill"><span${LV ? ' class="on"' : ''}>${V_LIST}</span><span${LV ? '' : ' class="on"'}>${V_GRID}</span></div>`;
    if (LV) this.grid.innerHTML = secs.map(s => `<div class="sb"><div class="sec">${s.title}</div>${(s.core ? [s.core] : s.ids).map(id => this.rowItem(id, gold, own)).join('')}</div>`).join('');
    else this.grid.innerHTML = secs.map(s => {
      if (s.core) { const it = this.item(s.core); if (!it) return ''; const tp = this.tip(s.core); const brief = tp?.brief || STAT.filter(([k]) => it.stats[k]).slice(0, 2).map(([k, n, m, u]) => `+${Math.round(it.stats[k] * m * 10) / 10}${u} ${n}`).join(' '); return `<div class="sec">${s.title}</div><div class="core">${this.tile(s.core, gold, own)}<div><div class="nm">${esc(it.name)}</div><div class="br">${esc(brief)}</div></div></div>`; }
      return `<div class="sec">${s.title}</div><div class="row">${s.ids.map(id => this.tile(id, gold, own)).join('')}</div>`;
    }).join('');
    // 底栏：金币 + 背包 6 格 + 撤销
    this.bot.innerHTML = `<div class="gd"><i></i>${gold}</div>` + [0, 1, 2, 3, 4, 5].map(i => { const id = owned[i]; const ic = id ? this.item(id)?.icon ?? '' : ''; return `<div class="sl${this.selInv === i ? ' sel' : ''}" ${id ? `data-act="inv:${i}"` : ''} style="background-image:${ic ? `url('${ic}')` : 'none'}"></div>`; }).join('')
      + `<div class="ud${S.canUndo?.() ? '' : ' dis'}" data-act="undo"><b>${UNDO_SVG}</b></div>`;
    // 右：标签 + 面板
    this.tb.querySelectorAll('[data-act^="side:"]').forEach(t => t.classList.toggle('on', (t as HTMLElement).dataset.act === 'side:' + this.side));
    const it = this.sel ? this.item(this.sel) : null; const can = S.canShop();
    let html = '';
    if (it && this.side === 'tree') {
      const R = S.recipes?.() ?? null; const node = R?.node(it.id); const plan = S.plan?.(it); const ownedPaths = plan?.owned ?? new Set<string>();
      const into = (node?.into ?? []).filter(x => this.item(x)).slice(0, 4);
      if (into.length) html += `<h4>可合成</h4><div class="into">${into.map(x => this.tile(x, gold, own, 'nd', 'part')).join('')}</div>`;
      const nd = (id: string, path: string) => { const pi = this.item(id); const icon = pi?.icon ?? R?.node(id)?.icon ?? ''; const ok = ownedPaths.has(path) || (path === '0' && own.has(id)); const p = pi ? this.price(pi) : R?.node(id)?.total ?? 0; return `<div class="nd${id === this.sel ? ' sel' : ''}" ${pi ? `data-act="part:${id}"` : ''} style="background-image:url('${icon}')">${ok ? '<i class="ok"></i>' : `<div class="pr">${p}</div>`}</div>`; };
      const kids = node?.from ?? []; const grand = kids.flatMap((k, i) => (R?.node(k)?.from ?? []).map((g, j) => ({ g, path: `0.${i}.${j}` })));
      html += `<h4>合成路线</h4><div class="tree"><div class="tr">${nd(it.id, '0')}</div>`;
      // 第二层每个部件一列，它自己的部件挂在正下方（同录屏 kf_t0233 / 0247）；底层总数 > 4 放不下 212 宽 → 退回两排平铺（换行）
      const sub = (i: number) => grand.filter(x => x.path.startsWith(`0.${i}.`));
      const cols = kids.reduce((n, _k, i) => n + Math.max(1, sub(i).length), 0);
      if (kids.length && cols <= 4) html += `<div class="tr k">${kids.map((k, i) => `<div class="col">${nd(k, `0.${i}`)}${sub(i).length ? `<div class="tr k">${sub(i).map(x => nd(x.g, x.path)).join('')}</div>` : ''}</div>`).join('')}</div>`;
      else {
        if (kids.length) html += `<div class="tr k">${kids.map((k, i) => nd(k, `0.${i}`)).join('')}</div>`;
        if (grand.length) html += `<div class="tr k wrap">${grand.map(x => nd(x.g, x.path)).join('')}</div>`;
      }
      html += '</div>';
    } else if (it) {
      this.loadTips(); const tp = this.tip(it.id);
      const st = STAT.filter(([k]) => it.stats[k]).map(([k, n, m, u]) => `+${Math.round(it.stats[k] * m * 10) / 10}${u} ${n}`).join('\n');
      html += `<div class="dn">${esc(it.name)}</div>${tp?.text ? `<div class="tx">${esc(tp.text)}</div>` : `<div class="st">${esc(st || '（没有基础属性）')}</div>`}`; // 原版提示文本里已含属性行；读不到提示才用 STAT 表
    } else html += '<div class="emp">选择一件装备查看合成路线</div>';
    this.pn.innerHTML = html;
    this.hint.textContent = can ? '' : '只能在泉水附近或阵亡时购买 / 出售';
    if (this.selInv !== null) { this.buyB.dataset.act = 'sell'; this.buyB.className = `buy${can ? '' : ' dis'}`; this.buyB.innerHTML = '出售'; }
    else { const p = it ? this.price(it) : 0; this.buyB.dataset.act = 'buy'; this.buyB.className = `buy${!it || !can || gold < p ? ' dis' : ''}`; this.buyB.innerHTML = it ? `<i></i>${p}` : '购买'; }
    requestAnimationFrame(() => this.setScroll(this.scroll));
  }
  update() {
    const on = this.h.phase() === 'game' && this.h.shopOpen();
    if (on !== this.open) { this.open = on; this.root.classList.toggle('on', on); this.h.shopSfx(on ? 'open' : 'close'); this.key = ''; if (!on) { this.drag = null; this.selInv = null; } else { this.sel = null; this.loadTips(); } }
    if (!on) return;
    if (this.msgUntil && performance.now() > this.msgUntil) { this.msgUntil = 0; this.msgE.style.display = 'none'; }
    const S = this.h.shop; const k = `${this.tab}|${this.side}|${Math.floor(S.gold())}|${S.ownedIds().join(',')}|${this.sel}|${this.selInv}|${S.canShop()}|${S.canUndo?.() ?? false}|${!!this.tips}`;
    if (k !== this.key) { this.key = k; this.render(); }
  }
  /** 自测：格子 / 按钮的屏幕坐标 */
  pos(act: string) { const e = this.root.querySelector(`[data-act="${act}"]`) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, vis: r.bottom > 0 && r.top < innerHeight }; }
}
