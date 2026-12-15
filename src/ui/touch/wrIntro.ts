/**
 * gap/wr_ui batch2：峡谷手机端开局「目标说明」（Wild Rift destroy-the-enemy-nexus 参考图的排版）。DOM 浮层，只由 TouchHud 在峡谷局内（world().classic）第一次进对局时显示；大乱斗 / 桌面不建。
 * 参考图中间是 3D 地图渲染，这里换成自绘的示意地图（SVG：圆角岛 + 三条路 + 河道 + 两边基地 / 塔 / 水晶，CSS 透视倾斜），只借排版：
 *   左「路线」「泉水平台」、右「水晶」「防御塔」四段说明 + 指向地图的细线（我方蓝绿、敌方红），底部「确认」键。852×393 下按参考图等比 0.682、以屏幕中线对齐量出。
 * 什么时候显示：每台设备第一次进峡谷对局显示一次（localStorage aram3d.wrNexusIntro），?wrintro=1 强制显示，?wrintro=0 或 capture 截图模式不自动显示。点「确认」收起。只是界面，不暂停、不改 sim。
 */
import { hexBtnCss, SHEEN_KF, GOLD_TEXT, PLAT_TEXT, SERIF_FAMILY, ensureSerifP3 } from './wrPolish3'; // polish3：开局目标 1:1 精修
const MM = '/riot/minimap/map11.png'; // polish3：峡谷小地图底图（仓库外 assets_riot 已有素材，同 riftMinimap 用的那张），铺在立体岛面上再叠发光路线
export const WR_INTRO_CSS = `
#wr-intro{position:fixed;inset:0;z-index:40;display:none;touch-action:none;-webkit-user-select:none;user-select:none;overflow:hidden;
  background:radial-gradient(ellipse 60% 55% at 50% 48%,rgba(40,70,80,.55),rgba(6,14,20,0) 70%),radial-gradient(ellipse 40% 40% at 28% 10%,rgba(160,180,190,.16),transparent 70%),linear-gradient(#0c171d,#091116 60%,#060b0f);
  font-family:system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;color:#e8e6df}
#wr-intro.on{display:block}
#wr-intro .map{position:absolute;left:calc(50% - 172px);top:58px;width:344px;height:262px;perspective:560px}
#wr-intro .map svg{width:100%;height:100%;transform:rotateX(38deg) rotateZ(-2deg);transform-origin:50% 60%;filter:drop-shadow(0 18px 22px rgba(0,0,0,.6))}
#wr-intro .lb{position:absolute;width:170px}
#wr-intro .lb b{display:block;font-size:12px;font-weight:800;color:#f3f1ec;letter-spacing:.5px}
#wr-intro .lb p{margin:6px 0 0;font-size:9.5px;line-height:1.65;color:#a9b0b2}
#wr-intro .ln{position:absolute;height:1.2px;background:#4fd6d2;box-shadow:0 0 4px #4fd6d2}
#wr-intro .ln.r{background:#e24a4a;box-shadow:0 0 4px #e24a4a}
#wr-intro .ln:after{content:"";position:absolute;right:-3px;top:-2.4px;width:6px;height:6px;border-radius:50%;background:inherit}
#wr-intro .ok{position:absolute;left:calc(50% - 50px);top:343px;width:100px;height:44px;display:flex;align-items:center;justify-content:center}
#wr-intro .ok b{display:flex;align-items:center;justify-content:center;width:100px;height:27px;border:1.5px solid #a88c55;background:rgba(10,14,18,.82);box-sizing:border-box;font-size:11.5px;font-weight:800;letter-spacing:3px;color:#ecdcb8}
`
/* polish3：1:1 精修 —— 雾气山谷底（青灰雾团 + 左上斜射光柱 + 四周暗角）；中间 = 立体峡谷岛（小地图底图调成暖土路 / 深绿林 + 石质厚边框 + 岛下崖壁 + 地光），
   叠发光路线箭头（我方青色双线 + 外辉、敌方水晶红色光环 + 光柱）；顶部鎏金衬线标题 + 两侧金线菱形饰与淡青光翼；
   四段说明 = 白金粗标题 + 发光指示线（线端圆点 + 标签端菱形）；「确认」= 暗蓝金边海克斯键 + 流光 */ + `
${SHEEN_KF}
#wr-intro{background:radial-gradient(ellipse 22% 60% at 24% 0%,rgba(190,215,220,.20),transparent 70%),radial-gradient(ellipse 55% 48% at 50% 50%,rgba(52,92,100,.55),rgba(14,30,36,0) 72%),radial-gradient(ellipse 40% 30% at 82% 60%,rgba(60,96,104,.35),transparent 70%),radial-gradient(ellipse 35% 30% at 14% 72%,rgba(60,96,104,.3),transparent 70%),radial-gradient(ellipse 120% 90% at 50% 50%,transparent 55%,rgba(0,0,0,.6)),linear-gradient(#13232a,#0b171c 60%,#071014)}
#wr-intro .beam{position:absolute;left:12%;top:-30px;width:90px;height:330px;transform:rotate(-24deg);transform-origin:50% 0;background:linear-gradient(180deg,rgba(210,230,235,.20),rgba(210,230,235,.05) 70%,transparent);clip-path:polygon(35% 0,65% 0,100% 100%,0 100%);pointer-events:none}
#wr-intro .map{left:calc(50% - 178px);top:62px;width:356px;height:250px;perspective:620px}
#wr-intro .map .gl{position:absolute;left:4%;right:4%;top:44%;height:62%;background:radial-gradient(closest-side,rgba(60,200,220,.22),transparent);pointer-events:none}
#wr-intro .bd{position:absolute;left:28px;top:-42px;width:300px;height:300px;transform:rotateX(52deg);transform-origin:50% 60%;transform-style:preserve-3d}
#wr-intro .bd .wall{position:absolute;left:10px;right:10px;bottom:0;height:34px;transform-origin:50% 100%;transform:rotateX(90deg);background:linear-gradient(180deg,#3a4247,#1a2024 55%,#0b0f12);border-radius:0 0 10px 10px}
#wr-intro .bd .wall:before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(0,0,0,.35) 0 2px,transparent 2px 22px)}
#wr-intro .bd .fr{position:absolute;inset:0;border-radius:30px;background:linear-gradient(140deg,#8a949a,#4a5358 40%,#2a3034 70%,#6a747a);padding:7px;box-sizing:border-box}
#wr-intro .bd .fo{position:absolute;inset:7px;border-radius:24px;overflow:hidden;background:radial-gradient(circle at 30% 35%,#2e4a2a 0 6%,transparent 7%) 0 0/26px 26px,radial-gradient(circle at 70% 70%,#284224 0 7%,transparent 8%) 0 0/19px 19px,linear-gradient(135deg,#21381f,#17291a 60%,#1e3320)}
#wr-intro .bd .fo img{position:absolute;inset:-3%;width:106%;height:106%;filter:sepia(.55) saturate(1.35) hue-rotate(-8deg) brightness(.74) contrast(1.15)}
#wr-intro .bd .fo:after{content:"";position:absolute;inset:0;background:radial-gradient(ellipse 70% 70% at 50% 50%,rgba(70,120,60,.55),rgba(40,80,40,.35));mix-blend-mode:multiply}
#wr-intro .bd .fo:before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(160deg,rgba(255,240,200,.10),transparent 40%,rgba(0,0,0,.25))}
#wr-intro .bd svg.ov{transform:none;filter:none;position:absolute;inset:7px;width:calc(100% - 14px);height:calc(100% - 14px);overflow:visible}
#wr-intro .map svg.old{display:none}
#wr-intro .ttl{position:absolute;left:50%;top:13px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;white-space:nowrap;pointer-events:none}
#wr-intro .ttl b{font-family:${SERIF_FAMILY};font-size:19px;font-weight:900;letter-spacing:4px;${GOLD_TEXT}}
#wr-intro .ttl i{position:relative;display:block;width:96px;height:12px}
#wr-intro .ttl i:before{content:"";position:absolute;left:0;right:8px;top:5.5px;height:1px;background:linear-gradient(90deg,transparent,#c8aa6e 60%,#fff0c0)}
#wr-intro .ttl i:after{content:"";position:absolute;right:0;top:2px;width:7px;height:7px;transform:rotate(45deg);background:linear-gradient(135deg,#fff0c0,#b08a40);border:1px solid #5e4620}
#wr-intro .ttl i.r{transform:scaleX(-1)}
#wr-intro .ttl:before{content:"";position:absolute;left:-40px;right:-40px;top:-6px;bottom:-8px;z-index:-1;background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(110,210,240,.18),transparent 70%)}
#wr-intro .sub{position:absolute;left:50%;top:40px;transform:translateX(-50%);font-size:9px;letter-spacing:2px;color:#8fb2bc;white-space:nowrap}
#wr-intro .beam{display:none!important} /* pixel_fix_v3 P2-3：原版没有左上斜向白光束 */
#wr-intro .lb b{font-family:${SERIF_FAMILY};font-size:11.7px;font-weight:900;letter-spacing:1px;${PLAT_TEXT}}
#wr-intro .lb p{color:#b3bec2;font-size:8.6px}
#wr-intro .ln{height:1.5px;box-shadow:none;background:linear-gradient(90deg,rgba(79,214,210,.4),#7ff4ee)}
#wr-intro .ln.r{box-shadow:none;background:linear-gradient(90deg,#ff7070,rgba(226,74,74,.45))}
#wr-intro .ln:before{content:"";position:absolute;left:-2px;top:-2.2px;width:5px;height:5px;transform:rotate(45deg);background:inherit}
#wr-intro .ln.r:before{left:auto;right:-2px}
#wr-intro .ln:after{width:7px;height:7px;top:-2.8px;background:radial-gradient(circle,#ffffff 0 30%,#7ff4ee 45%,rgba(127,244,238,0) 72%)}
#wr-intro .ln.r:after{right:auto;left:-4px;background:radial-gradient(circle,#ffffff 0 30%,#ff7070 45%,rgba(255,112,112,0) 72%)}
#wr-intro .ln i{position:absolute;left:0;right:0;top:-2px;height:5.5px;background:inherit;opacity:.22}
#wr-intro .ok{left:calc(50% - 50px);width:100px;top:338px;height:44px}
${hexBtnCss('#wr-intro .ok b', 'dark', 6)}
#wr-intro .ok b{width:112px;height:29px;font-family:${SERIF_FAMILY};font-weight:900;font-size:14px;letter-spacing:6px;padding-left:6px;color:#f3dc9c}
`;
/** polish3：立体岛上的发光路线 / 塔点 / 基地 / 水晶（400×400，坐标对齐 /riot/minimap/map11.png：蓝方左下、红方右上） */
const OV_SVG = `<svg class="ov" viewBox="0 0 400 400">
<defs><radialGradient id="wp-n"><stop offset="0" stop-color="#ffb0b0"/><stop offset=".35" stop-color="#ff3838" stop-opacity=".85"/><stop offset="1" stop-color="#c81e1e" stop-opacity="0"/></radialGradient>
<radialGradient id="wp-b"><stop offset="0" stop-color="#d8ffff"/><stop offset=".4" stop-color="#4fe0f0" stop-opacity=".8"/><stop offset="1" stop-color="#2fb6c8" stop-opacity="0"/></radialGradient></defs>
<g fill="none" stroke-linejoin="round">
<g stroke="#5ff0e6" stroke-width="11" opacity=".16"><path d="M34 300V64"/><path d="M104 366H330"/><path d="M118 282L262 138"/></g>
<g stroke="#9ffcf4" stroke-width="2.2"><path d="M28 300V78l6-12 6 12v222z"/><path d="M104 360h214l14 6-14 6H104z"/><path d="M114 278l134-134 12-3-3 12L123 287z"/></g>
</g>
<g fill="#aef7ff"><circle cx="34" cy="250" r="5"/><circle cx="34" cy="160" r="5"/><circle cx="150" cy="366" r="5"/><circle cx="240" cy="366" r="5"/><circle cx="150" cy="250" r="5"/><circle cx="178" cy="222" r="5"/></g>
<g fill="#ff7a7a"><circle cx="366" cy="150" r="5"/><circle cx="366" cy="240" r="5"/><circle cx="250" cy="34" r="5"/><circle cx="160" cy="34" r="5"/><circle cx="250" cy="150" r="5"/><circle cx="222" cy="178" r="5"/></g>
<circle cx="48" cy="352" r="40" fill="url(#wp-b)"/><circle cx="48" cy="352" r="11" fill="#e6ffff"/>
<circle cx="352" cy="48" r="52" fill="url(#wp-n)"/><circle cx="352" cy="48" r="22" fill="none" stroke="#ff5a5a" stroke-width="3"/><circle cx="352" cy="48" r="30" fill="none" stroke="#ff8a8a" stroke-width="1.2" opacity=".7"/><path d="M346 52l6-26 6 26z" fill="#ffe0e0"/>
</svg>`;
// polish3：原 batch2 自绘示意地图（400×300 SVG）已换成上面的立体岛（小地图底图 + OV_SVG 发光路线）
/** polish4 收官：高精度悬空 3D 微缩峡谷岛原画（运行时素材 /ref/wr/miniature_rift_island.jpg，不进 git；缺图时保持上面的立体岛）。SVG 坐标 = 原画 1024×576 */
const ISL = '/ref/wr/miniature_rift_island.jpg';
export const ISL_CSS = `
#wr-intro .isl{display:none;position:absolute;left:-106.5px;top:-27.5px;width:553.85px;height:311.54px;pointer-events:none}
#wr-intro .map.has-isl .isl{display:block}
#wr-intro .map.has-isl .bd,#wr-intro .map.has-isl .gl{display:none}
#wr-intro .isl .pic{position:absolute;inset:0;width:100%;height:100%;-webkit-mask-image:radial-gradient(ellipse 47% 50% at 48% 49%,#000 64%,rgba(0,0,0,.55) 82%,transparent 99%);mask-image:radial-gradient(ellipse 47% 50% at 48% 49%,#000 64%,rgba(0,0,0,.55) 82%,transparent 99%);filter:saturate(1.05) brightness(1.04)}
#wr-intro .isl svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;transform:none;filter:none} /* nexus v2：不受 .map svg 的透视倾斜影响，与原画 1:1 */
/* 开局目标整屏静止（牵手 12-13：分路图为什么要抖动）：原来的 wrIslFloat 悬浮（±3px + 1.2% 缩放）/ wrIslFlow 流动虚线 / wrIslBlue·Red 呼吸缩放 / wrIslDot 闪烁 / SMIL 水晶涟漪全部删除；下面再兜底一条，整个浮层不允许有任何动画 / 过渡 */
#wr-intro,#wr-intro *,#wr-intro *::before,#wr-intro *::after{animation:none !important;transition:none !important}
#wr-intro .ln .elb{display:none}
#wr-intro .ln.isl-on .elb{display:block;position:absolute;right:-0.7px;top:0;width:1.5px;height:13px;background:linear-gradient(#7ff4ee,rgba(127,244,238,.7))}
#wr-intro .ln.isl-on .elb:after{content:"";position:absolute;left:-2.8px;bottom:-3px;width:7px;height:7px;border-radius:50%;background:radial-gradient(circle,#ffffff 0 30%,#7ff4ee 45%,rgba(127,244,238,0) 72%)}
/* nexus v2：「确认」= 原版同款细金边直角矩形（css 376..476 × 350..370），去掉切角与流光 */
#wr-intro .ok b{width:99.6px;height:20.1px;clip-path:none !important;border:1px solid #b39a62 !important;background:rgba(12,16,18,.55) !important;box-shadow:inset 0 0 0 .5px rgba(60,48,26,.6),0 0 3px rgba(200,170,100,.18);font-size:11px;letter-spacing:2.5px;padding-left:2.5px;color:#d8c69a;font-family:system-ui,"Noto Sans CJK SC","PingFang SC",sans-serif;font-weight:600}
#wr-intro .ok b::before{clip-path:none !important;inset:0 !important;background:none !important}
#wr-intro .ok b::after{display:none}
`;
// nexus v2：坐标 = v2 原画 1280×720 像素（v2 → 原版参考：ref = 2.3782·v2 + (356.2, 189.5)；参考 → 852×393：按高缩放 393/2160、水平居中）
/** 兵线箭头 1:1 重做：按原版参考逐像素测绘（截图 1704×786 像素换算到 v2 原画 1280×720）。每条 = 笔直细亮箭杆 + 杆端小空心菱形 + 高亮圆点节点 + 锐利直线空心矛头（内部通透）；去掉旧版胶囊描边、内环、虚线流动与移动小箭头 */
const ARROWS_SVG = '<g filter="url(#ag)"><g fill="none" stroke="#2ef2c8" stroke-width="9.360000000000001" opacity="0.55" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><polygon points="389.1,213.0 397.3,223.3 384.3,273.1 361.1,274.8 374.6,224.2"/><polygon points="653.2,321.6 640.2,322.1 602.3,342.0 608.2,362.4 647.1,337.4"/><polygon points="819.9,510.1 897.9,509.4 917.0,519.0 899.0,527.3 823.1,527.9 817.3,520.1"/><path d="M341.2 391.7L363.5 304.1"/><path d="M471.1 434.8L592.2 366.3"/><path d="M511.3 522.3L792.7 520.0"/><polygon points="365.8,295.6 369.0,299.5 363.8,303.7 361.1,299.3"/><polygon points="596.3,359.1 601.6,363.5 595.8,368.9 590.7,364.5"/><polygon points="800.6,515.4 804.3,520.0 800.2,524.6 793.9,520.2"/></g></g><g fill="none" stroke="#3ef0ff" stroke-width="6.48" opacity="0.35" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><polygon points="389.1,213.0 397.3,223.3 384.3,273.1 361.1,274.8 374.6,224.2"/><polygon points="653.2,321.6 640.2,322.1 602.3,342.0 608.2,362.4 647.1,337.4"/><polygon points="819.9,510.1 897.9,509.4 917.0,519.0 899.0,527.3 823.1,527.9 817.3,520.1"/><path d="M341.2 391.7L363.5 304.1"/><path d="M471.1 434.8L592.2 366.3"/><path d="M511.3 522.3L792.7 520.0"/><polygon points="365.8,295.6 369.0,299.5 363.8,303.7 361.1,299.3"/><polygon points="596.3,359.1 601.6,363.5 595.8,368.9 590.7,364.5"/><polygon points="800.6,515.4 804.3,520.0 800.2,524.6 793.9,520.2"/></g><g fill="none" stroke="#9efeff" stroke-width="3.6" opacity="0.95" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><polygon points="389.1,213.0 397.3,223.3 384.3,273.1 361.1,274.8 374.6,224.2"/><polygon points="653.2,321.6 640.2,322.1 602.3,342.0 608.2,362.4 647.1,337.4"/><polygon points="819.9,510.1 897.9,509.4 917.0,519.0 899.0,527.3 823.1,527.9 817.3,520.1"/><polygon points="365.8,295.6 369.0,299.5 363.8,303.7 361.1,299.3"/><polygon points="596.3,359.1 601.6,363.5 595.8,368.9 590.7,364.5"/><polygon points="800.6,515.4 804.3,520.0 800.2,524.6 793.9,520.2"/></g><g fill="none" stroke="#e8ffff" stroke-width="1.62" opacity="0.9" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><polygon points="389.1,213.0 397.3,223.3 384.3,273.1 361.1,274.8 374.6,224.2"/><polygon points="653.2,321.6 640.2,322.1 602.3,342.0 608.2,362.4 647.1,337.4"/><polygon points="819.9,510.1 897.9,509.4 917.0,519.0 899.0,527.3 823.1,527.9 817.3,520.1"/><polygon points="365.8,295.6 369.0,299.5 363.8,303.7 361.1,299.3"/><polygon points="596.3,359.1 601.6,363.5 595.8,368.9 590.7,364.5"/><polygon points="800.6,515.4 804.3,520.0 800.2,524.6 793.9,520.2"/></g><g fill="none" stroke="#bffcff" stroke-width="3.42" opacity="0.95" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><path d="M341.2 391.7L363.5 304.1"/><path d="M471.1 434.8L592.2 366.3"/><path d="M511.3 522.3L792.7 520.0"/></g><g fill="none" stroke="#f2ffff" stroke-width="1.62" opacity="0.95" stroke-linejoin="miter" stroke-miterlimit="6" stroke-linecap="round"><path d="M341.2 391.7L363.5 304.1"/><path d="M471.1 434.8L592.2 366.3"/><path d="M511.3 522.3L792.7 520.0"/></g><g filter="url(#ag)"><g fill="#3ef0ff" opacity="0.8"><circle cx="370.0" cy="285.2" r="3.8"/><circle cx="606.7" cy="357.1" r="3.8"/><circle cx="807.1" cy="520.0" r="3.8"/><circle cx="341.2" cy="391.7" r="3.0"/><circle cx="471.1" cy="434.8" r="3.0"/></g></g><g fill="#f4ffff" opacity="1"><circle cx="370.0" cy="285.2" r="3.8"/><circle cx="606.7" cy="357.1" r="3.8"/><circle cx="807.1" cy="520.0" r="3.8"/></g><g fill="#e8ffff" opacity="1"><circle cx="341.2" cy="391.7" r="3.0"/><circle cx="471.1" cy="434.8" r="3.0"/></g>';
// 静止版：原来是 3 段 <animate> 循环扩散的涟漪（rx / ry / opacity 每帧变），现在只画一圈固定的细环
const RIP = (cx: number, cy: number, c: string, w: number, rx: number, ry: number, rx2: number, ry2: number, _dur: number, begin: number) => begin !== 0 ? '' : '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + (rx + rx2) / 2 + '" ry="' + (ry + ry2) / 2 + '" fill="none" stroke="' + c + '" stroke-width="' + w + '" opacity=".45"/>';
const ISL_SVG = '<svg viewBox="0 0 1280 720" preserveAspectRatio="none">'
+ '<defs><filter id="ag" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.2"/></filter><radialGradient id="ib"><stop offset="0" stop-color="#e8ffff" stop-opacity=".75"/><stop offset=".4" stop-color="#38c6f4" stop-opacity=".42"/><stop offset="1" stop-color="#38c6f4" stop-opacity="0"/></radialGradient>'
+ '<radialGradient id="ir"><stop offset="0" stop-color="#ffd0d0" stop-opacity=".55"/><stop offset=".45" stop-color="#ff3a3a" stop-opacity=".32"/><stop offset="1" stop-color="#ff3a3a" stop-opacity="0"/></radialGradient></defs>'
+ ARROWS_SVG
+ '<ellipse class="bl" cx="343" cy="446" rx="62" ry="56" fill="url(#ib)"/><ellipse class="bl" cx="312" cy="530" rx="100" ry="62" fill="url(#ib)" opacity=".7"/>' + RIP(343, 470, '#7ff4ff', 2.2, 40, 24, 80, 48, 2.6, 0)
+ '<ellipse class="rd" cx="816" cy="206" rx="92" ry="66" fill="url(#ir)"/><ellipse class="rd" cx="816" cy="206" rx="50" ry="33" fill="none" stroke="#ff6a6a" stroke-width="3" opacity=".85"/>' + RIP(816, 206, '#ff5a5a', 3, 52, 32, 120, 74, 2.2, 0) + RIP(816, 206, '#ff9a9a', 2, 52, 32, 120, 74, 2.2, -1.1)
+ '</svg>';
// 微缩岛模式的指示线：[左端 x（相对中线）, y, 长度]（路线 → 左路径 / 泉水平台 → 水晶泉台阶 / 水晶 → 红水晶基座 / 防御塔 → 红方外塔）
const ISL_LNS: [number, number, number][] = [[-244, 157, 130], [-213, 224, 58], [118, 116, 60], [114, 182.5, 64]]; // nexus v2：泉水平台线为折线，横段到 x=271 再向下到 y=237
type Lb = { x: number; y: number; t: string; p: string };
const LBS: Lb[] = [
  { x: -293, y: 156, t: '路线', p: '守住己方防御塔，<br>沿着兵线向敌方推进。' },
  { x: -293, y: 224, t: '泉水平台', p: '在这里回复状态、用金币<br>购买装备，让自己变得<br>更强。' },
  { x: 186, y: 115, t: '水晶', p: '摧毁敌方水晶<br>即可取得胜利！' },
  { x: 186, y: 182, t: '防御塔', p: '摧毁防御塔可获得金币，<br>并打开通往敌方水晶的路。' },
];
// 指示线：[左端 x（相对中线）, y, 长度, 红?]
const LNS: [number, number, number, boolean][] = [[-244, 157, 126, false], [-213, 225, 86, false], [72, 115, 106, true], [116, 183, 62, true]]; // polish3：水晶线拉长到立体岛右上水晶
export class WrNexusIntro {
  root: HTMLElement; shown = false; ready: Promise<void>; onClose?: () => void;
  constructor(onClose?: () => void) {
    this.onClose = onClose;
    ensureSerifP3(); const st = document.createElement('style'); st.textContent = WR_INTRO_CSS + ISL_CSS; document.head.appendChild(st);
    const r = this.root = document.createElement('div'); r.id = 'wr-intro';
    r.innerHTML = '<div class="beam"></div>' // nexus v2：去掉原版没有的顶部「摧毁敌方水晶」标题与两侧金括线菱形饰
      + `<div class="map"><div class="isl"><img class="pic" src="${ISL}" alt="" draggable="false">${ISL_SVG}</div><div class="gl"></div><div class="bd"><div class="wall"></div><div class="fr"></div><div class="fo"><img src="${MM}" alt="" draggable="false"></div>${OV_SVG}</div></div>`
      + LNS.map(([x, y, w, red], i) => `<div class="ln${red ? ' r' : ''}" style="left:calc(50% + ${x}px);top:${y}px;width:${w}px" data-isl="${ISL_LNS[i].join(',')}"><i></i>${i === 1 ? '<u class="elb"></u>' : ''}</div>`).join('')
      + LBS.map(l => `<div class="lb" style="left:calc(50% + ${l.x}px);top:${l.y - 8}px"><b>${l.t}</b><p>${l.p}</p></div>`).join('')
      + '<div class="ok" data-act="ok"><b>确认</b></div>';
    document.body.appendChild(r);
    // 微缩岛原画：加载成功才启用（缺图 → 保持原立体岛 + 原指示线）；启用后四条指示线改指向原画上的路线 / 泉水平台 / 水晶 / 防御塔
    const im = r.querySelector('.isl .pic') as HTMLImageElement;
    const apply = () => { r.querySelector('.map')!.classList.add('has-isl'); r.querySelectorAll<HTMLElement>('.ln').forEach(l => { const [x, y, w] = l.dataset.isl!.split(',').map(Number); l.style.left = `calc(50% + ${x}px)`; l.style.top = `${y}px`; l.style.width = `${w}px`; l.classList.add('isl-on'); }); };
    // 静止修复：之前 load 事件才 apply()，指示线先画在旧位置、图一到就整体跳到新位置（也是「抖」的一种）。现在 show() 等图 load / error 后才显示，显示前就已 apply 完
    this.ready = new Promise<void>(res => { const done = () => res(); if (im.complete && im.naturalWidth) { apply(); done(); } else { im.addEventListener('load', () => { apply(); done(); }); im.addEventListener('error', done); setTimeout(done, 2500); } });
    r.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    r.addEventListener('pointerup', e => { e.preventDefault(); e.stopPropagation(); const t = (e.target as HTMLElement).closest('[data-act="ok"]'); if (t) this.hide(); });
  }
  show() { this.shown = true; void this.ready.then(() => { if (this.shown) this.root.classList.add('on'); }); }
  hide() { if (!this.shown) return; this.root.classList.remove('on'); this.shown = false; try { localStorage.setItem('aram3d.wrNexusIntro', '1'); } catch { /* 隐私模式 */ } this.onClose?.(); }
  /** 自动显示条件（见文件头） */
  static want(): boolean {
    const q = new URLSearchParams(location.search); const f = q.get('wrintro');
    if (f === '1') return true; if (f === '0' || q.has('capture')) return false;
    try { return localStorage.getItem('aram3d.wrNexusIntro') !== '1'; } catch { return false; }
  }
}

/** 全局唯一一份：匹配确认后（选英雄前，front.ts）与截图钩子（TouchHud.wrIntro）共用，DOM / <style> 只建一次 */
let shared: WrNexusIntro | null = null;
export const wrIntroShared = () => (shared ??= new WrNexusIntro());
