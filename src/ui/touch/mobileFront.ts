/**
 * 手机版 M3：前端（首页 / 大厅 / 联机浮层…）的触屏专用样式。只在触屏设备上由 FrontView 注入；桌面不注入，页面和原来一样。
 *  1. 根背景色：iOS 26 Safari 横屏带工具栏时，顶部约 62px 是 Safari 工具栏所在的遮挡区（画布只从它下面开始），页面停在 scrollY = 0、body overflow:hidden 时，
 *     Safari 在这条里填的是 html/body 的背景色（推断，依据见 m3_mobile_landscape/README §1）。原来是近黑的 #05080d，看上去就是「顶部一大条黑边」。
 *     换成和前端背景图边缘接近的深蓝 #0a1a28：真机上那条即使还在，也不再是一条黑带。
 *  2. 联机浮层（src/net/roomUi.ts）横屏：铺满安全区、左右两栏、按钮 / 输入框 ≥44px，字号 ≥12px。
 *  3. ?iosfill=1（默认关，只在 iOS 上生效）：按 WebKit 社区的做法给页面留 62px 可滚动的「跑道」并滚过去、画布往上多铺 62px，
 *     让 Safari 在顶部遮挡区后面合成真实画面。模拟器里验证不了，默认不开；请在真 iPhone 上用 ?iosfill=1 对比（README §5）。
 */
export const ROOT_BG = '#0a1a28';
export const MOBILE_FRONT_CSS = `
html,body{background:${ROOT_BG}}
@media (orientation:landscape){
 .nr-root{align-items:stretch;justify-content:stretch;padding:max(6px,env(safe-area-inset-top,0px)) max(8px,env(safe-area-inset-right,0px)) max(6px,env(safe-area-inset-bottom,0px)) max(8px,env(safe-area-inset-left,0px))}
 .nr-box{width:100%;max-width:none;max-height:none;height:100%;padding:10px 16px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-auto-rows:min-content;column-gap:18px;align-content:start}
 .nr-box>*{grid-column:1}
 .nr-box h2{font-size:18px;margin:0 0 2px}
 .nr-sub{margin-bottom:6px}
 .nr-row{margin:5px 0;gap:8px}
 .nr-btn{min-height:44px;min-width:44px;padding:0 16px;box-sizing:border-box}
 .nr-root input{min-height:44px;box-sizing:border-box;font-size:16px}
 .nr-box>.nr-row:has(+.nr-list){grid-column:2;grid-row:1;margin-top:0}
 .nr-box>.nr-list{grid-column:2;grid-row:2 / span 8;max-height:none;min-height:0;align-self:stretch}
 .nr-item{padding:0 10px;min-height:48px}
 .nr-empty{padding:16px}
 .nr-box>.nr-seats{grid-column:2;grid-row:1 / span 8;margin:0;align-content:start}
 .nr-seat{padding:6px 10px;min-height:36px;box-sizing:border-box}
 .nr-link{font-size:12px}
}
html.m3-iosfill{height:auto;overflow-y:scroll}
html.m3-iosfill body{height:auto;min-height:calc(100vh + 62px);min-height:calc(100lvh + 62px);overflow:visible}
html.m3-iosfill body[data-phase=front] canvas#gl{top:-62px;height:calc(100% + 62px)}
`;
export function installMobileFront() {
  if (document.getElementById('m3-front-css')) return;
  const st = document.createElement('style'); st.id = 'm3-front-css'; st.textContent = MOBILE_FRONT_CSS; document.head.appendChild(st);
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && new URLSearchParams(location.search).get('iosfill') === '1') {
    document.documentElement.classList.add('m3-iosfill');
    const RUN = 62; const go = () => { if (window.scrollY < RUN - 1) window.scrollTo(0, RUN); };
    window.addEventListener('scroll', go, { passive: true }); window.addEventListener('load', go); setTimeout(go, 300); go();
  }
}
