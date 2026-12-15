import atlasUrl from './art/hud_atlas.png';
import attackUrl from './art/attack.png';
import skillRingUrl from './art/skillring.png';
import joyBaseUrl from './art/joybase.png';
import mmFrameUrl from './art/mmframe.png';
import mmMaskUrl from './art/mmmask.png';
import ATLAS from './art/hud_atlas.json';
import CFG from '../../../config/touch_controls.json';

/**
 * T-31 第二阶段：手机战斗 HUD 美术（美术交付 gap hud_arc/art/，tools/ui/build_hud_atlas.py 压缩合图 → ./art/，进 git）。
 * 小图合成一张 hud_atlas.png（CSS 按百分比取图，和显示尺寸无关），大图（普攻键 / 技能环 / 摇杆底盘 / 小地图框 + 遮罩）各一个文件，全部经 vite 打包（不走 Riot 素材清单）。
 * 只有回城图标用 Riot 解包图 /riot/hud/recall/teleporthome.png（已在 no-RIFT 素材清单里；不进 git）。
 * 替换美术：覆盖美术目录同名 png → 重跑 build_hud_atlas.py；形状 / 比例不变就不用改代码。
 */
type R = [number, number, number, number];
const A = ATLAS as unknown as { atlas: [number, number]; sprites: Record<string, R> };
const [AW, AH] = A.atlas;
/** 取合图里的一张：background-size / position 都用百分比，元素按图的比例显示即可（元素盒 = 图的显示尺寸） */
const sp = (k: string) => { const [x, y, w, h] = A.sprites[k]; return `background-image:url(${atlasUrl});background-repeat:no-repeat;background-size:${(AW / w * 100).toFixed(3)}% ${(AH / h * 100).toFixed(3)}%;background-position:${(AW > w ? x / (AW - w) * 100 : 0).toFixed(3)}% ${(AH > h ? y / (AH - h) * 100 : 0).toFixed(3)}%`; };
const one = (u: string) => `background-image:url(${u});background-repeat:no-repeat;background-size:100% 100%;background-position:center`;
const gold = (CFG as any).arc.levelupStyle !== 'cyan';

export const ART_CSS = `
/* ---- 普攻键：整键图（底 + 金边 + 剑 + 环形箭头），元素直径 = 图宽 ---- */
#tc-root .tc-atk{${one(attackUrl)};border:0;box-shadow:none;background-color:transparent}
/* ---- 技能键：暗晕 + 灰环盖在技能图标上面（环内半径 = 图标圆） ---- */
#tc-root .tc-skill{border-color:transparent}
#tc-root .tc-skill::before{${one(skillRingUrl)};box-shadow:none}
/* ---- 加点键：金环（可加点高亮，config arc.levelupStyle='cyan' 切回青环） ---- */
#tc-root .tc-plus{${sp(gold ? 'lvgold' : 'lvcyan')};border:0;background-color:transparent;box-shadow:none}
#tc-root .tc-plus::before{display:none}
/* pixel_fix_v3 P1-12（峡谷）：原版普通技能（Q / W / E）加点键 = 蓝白描边圈，只有大招 R 是金圈；未学技能 = 灰暗圆 */
#tc-root.map11 .tc-plus:not([data-slot="R"]){${sp('lvcyan')};filter:saturate(.35) brightness(1.25)}
#tc-root.map11 .tc-plus[data-slot="R"]{${sp('lvgold')}}
#tc-root.map11 .tc-skill.off{filter:grayscale(1) brightness(.55)}
/* ---- 补刀 / 回城 ---- */
#tc-root .tc-cs{${sp('lasthit')};border:0;box-shadow:none;background-color:transparent}
#tc-root .tc-recall{background:url(/riot/hud/recall/teleporthome.png) center/74% no-repeat,radial-gradient(circle at 45% 40%,#17537f,#071827 78%);border:2px solid #c8aa6e;box-shadow:0 0 0 1px rgba(0,0,0,.6)}
/* ---- 主动装备 / 饰品 / 守卫：金边框盖在装备图上；叠层数角标 ---- */
#tc-root .tc-item{border:0;box-shadow:none}
#tc-root .tc-item.on{box-shadow:none}
#tc-root .tc-item::after{content:"";position:absolute;inset:0;border-radius:50%;pointer-events:none;${sp('itemframe')}}
#tc-root .tc-item .tc-badge{${sp('itembadge')};width:13px;height:13px;right:auto;left:50%;bottom:auto;top:-4px;margin-left:-6.5px;display:flex;align-items:center;justify-content:center;font-size:9px;text-shadow:none}
/* ---- 摇杆 ---- */
#tc-root .tc-joybase{${one(joyBaseUrl)};border:0;box-shadow:none;margin:0;opacity:.88}
#tc-root .tc-joybase.on{opacity:1}
#tc-root .tc-joyknob{${sp('joyknob')};border:0;box-shadow:none}
/* ---- 小地图：框盖在上面，内容用遮罩裁出右下缺角 ---- */
#tc-root.arc .mh-mm{border:0;border-radius:0;box-shadow:none;background:transparent;overflow:visible}
#tc-root.arc .mh-mm canvas{-webkit-mask:url(${mmMaskUrl}) center/100% 100% no-repeat;mask:url(${mmMaskUrl}) center/100% 100% no-repeat}
#tc-root.arc .mh-mm::after{content:"";position:absolute;inset:0;pointer-events:none;${one(mmFrameUrl)}}
/* ---- 金币 / 推荐装备条 / 顶栏 / 队友头像环 / 设置齿轮 ---- */
#tc-root.arc .mh-coin{${sp('coins')};border:0;border-radius:0}
#tc-root.arc .mh-gold{border:0;border-radius:0;box-shadow:none;${sp('goldbox')}}
#tc-root.arc .mh-qbn{${sp('recstrip')}}
#tc-root.arc .mh-score{border:0;border-radius:0;box-shadow:none;${sp('topbg')}}
#tc-root.arc .mh-score .sh{${sp('topshield')}}
#tc-root.arc .mh-score .sc i{display:inline-block;width:1.45em;height:.78em;${sp('topvs')}}
#tc-root .mh-head::after{content:"";position:absolute;inset:-1px;border-radius:50%;pointer-events:none;${sp('allyring')}}
#tc-root.arc .mh-head{border:0}
#tc-root.arc .mh-hhp{${sp('allybg')};background-color:transparent;border-radius:0;overflow:visible;padding:0}
#tc-root.arc .mh-hhp i{margin:.5px 1px;height:calc(100% - 1px);width:calc(100% - 2px)}
#tc-root .mh-gear{${sp('gear')};border:0;box-shadow:none;background-color:transparent}
#tc-root .mh-gear.on{filter:brightness(1.35) drop-shadow(0 0 3px #c8aa6e)}
/* ==== T-32 官方素材（只峡谷：#tc-root.map11 由 touchHud.layout 按 world.classic 挂；大乱斗不挂，上面的自绘样式不变）。Riot 图走运行时 /riot/… URL，不进 git ==== */
/* ① 金币：官方飘字金币 /riot/ux/floatingtext/goldicon.png（32×32 透明单币，飘字已在用；取代自绘 08_gold_coins 双币，L 不再烘进 png） */
#tc-root.arc.map11 .mh-coin{background:url(/riot/ux/floatingtext/goldicon.png) center/100% 100% no-repeat}
#tc-root.map11 ~ #mh-shop .coin{background:url(/riot/ux/floatingtext/goldicon.png) center/100% 100% no-repeat;border:0;border-radius:0}
/* ② 设置齿轮：官方 clarity_hudatlas.png（/riot/ux/lol/，UI.wad 解码，部署包 riot/ux/ 已整目录收）里的齿轮字形，像素扫描定位 (636,274)–(658,296) 22×22
   （REPORT 写的 (634,277)–(666,309) 偏下约 12px，会把齿轮切掉一截，已实测更正）；只取齿轮，外面的 PC 方框不要，圆形暗底 + 细金边是 CSS 画的 */
#tc-root.map11 .mh-gear{background:radial-gradient(circle,#1c2c3e 0,#0a121c 66%,rgba(10,18,28,.0) 71%);border:1px solid #785a28;border-radius:50%;box-shadow:none}
#tc-root.map11 .mh-gear svg{display:none}
/* T-33 V3（录屏 kf_t0054_00 / kf_t0100_00）：峡谷死亡头像——队友：头像灰、外圈灰、血条藏、红色复活秒数压在头像下沿；敌方：队友行下面另起一行，同样灰头像 + 灰圈 + 红秒数（大乱斗不加） */
#tc-root.map11 .mh-head.dead::after{filter:grayscale(1) brightness(.85)}
#tc-root.map11 .mh-hhp.dead{visibility:hidden}
#tc-root.map11 .mh-dt:not(.mh-pdt){z-index:3;align-items:flex-end;transform:translateY(42%);color:#ff2a2a;font-weight:900;text-shadow:0 0 2px #000,0 1px 2px #000,0 0 4px rgba(0,0,0,.8)}
#tc-root.map11 .mh-ehead{border-radius:50%;background:#0a1420 center/cover no-repeat;filter:grayscale(1) brightness(.55);box-shadow:0 0 0 1.5px #8a8f96,0 0 0 2.5px rgba(0,0,0,.6)}
#tc-root.map11 .mh-gear::after{content:"";position:absolute;left:50%;top:50%;width:max(44px,100%);height:max(44px,100%);transform:translate(calc(-50% + 7.5px),-50%);border-radius:50%;background:transparent} /* T-33（德邦 14:08）：峡谷齿轮命中区 ≥44（透明伪元素，图标 32px 不变；大乱斗不加） */ /* gap/rift_hud 第 6 轮：齿轮命中圆整体右移 7.5 CSS（图标不动，半径 22 的圆仍盖住 11.45 的图标），不再压进小地图右缘（原来压进 6.2） */
#tc-root.map11 .mh-gear::before{content:"";position:absolute;inset:17%;pointer-events:none;background:url(/riot/ux/lol/clarity_hudatlas.png) no-repeat;background-size:4654.545% 4654.545%;background-position:63.473% 27.345%}
/* ③ 顶栏 VS：不再用自绘 12_topbar_vs.png（Beaufort 烘进 png），改成官方字体 beaufortforlol-bold.otf（/riot/fonts/，部署包 riot/fonts/ 已整目录收）运行时排字 */
@font-face{font-family:"BeaufortHUD";src:url(/riot/fonts/beaufortforlol-bold.otf) format("opentype");font-display:swap}
#tc-root.arc.map11 .mh-score .sc i{background:none;width:auto;height:auto;font-family:"BeaufortHUD",serif;font-weight:700;font-size:.8em;color:#c8aa6e;letter-spacing:.3px}
#tc-root.arc.map11 .mh-score .sc i::before{content:"VS"}
/* ⑥ 官方字体：峡谷顶栏比分 / 计时、金币数字改用 Beaufort（同上 @font-face；只拉丁数字，中文仍回落 Noto）。自绘 08_gold_coins / 12_topbar_vs 里烘进去的 L / VS 在峡谷已不用（①③），
   这两张 png 仍给大乱斗用、没改（改了会动大乱斗像素） */
#tc-root.arc.map11 .mh-score .sc b,#tc-root.arc.map11 .mh-score em,#tc-root.arc.map11 .mh-gold .v{font-family:"BeaufortHUD","Noto Sans CJK SC",sans-serif}
/* ==== T-32 P2：峡谷局内 HUD 换参考截图裁图（牵手 12-05 11:14 同意直接裁用）。/ref/hud/…（assets_ref，不进 git）；refArt.ts 探测到图能加载才挂 ref-* 类，
   否则保持上面的图集。只认 .map11（峡谷），大乱斗不挂。裁图里键面图标（剑 / 菱形）已烘进图 → 藏掉元素里原来的 svg 图标 ==== */
#tc-root.map11.ref-atk .tc-atk{background:url(/ref/hud/attack.png) center/100% 100% no-repeat}
#tc-root.map11.ref-atk .tc-atk>svg{display:none}
#tc-root.map11.ref-cs .tc-cs{background:url(/ref/hud/lasthit.png) center/100% 100% no-repeat}
#tc-root.map11.ref-cs .tc-cs>svg{display:none}
#tc-root.map11.ref-skill .tc-skill::before{background-image:url(/ref/hud/skillring.png)}
#tc-root.map11.ref-joy .tc-joybase{background:url(/ref/hud/joybase.png) center/100% 100% no-repeat}
#tc-root.map11.ref-knob .tc-joyknob{background:url(/ref/hud/joyknob.png) center/100% 100% no-repeat}
/* 小地图框：美术 R12 交付 400×400 正方形（圆角 12px、边带 11px、中间透明）。.mh-mm 是 131×131 正方形 → contain 等比不拉伸；
   框没有原图集的缺角形状 → 地图 canvas 不再用图集遮罩，改成同比例圆角（12/400 = 3%），四角不从框外露出 */
#tc-root.map11.arc.ref-mm .mh-mm::after{background-image:url(/ref/hud/mmframe.png);background-size:contain}
#tc-root.map11.arc.ref-mm .mh-mm canvas{-webkit-mask:none;mask:none;border-radius:3%}
`;
