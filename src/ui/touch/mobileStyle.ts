/** 手机版 M2：对局 HUD / 计分板 / 商店样式（只在触屏设备上注入；CSS 自己画的面板、圆、条，没有图片素材。装备 / 英雄图标复用包里已有的 Data Dragon 图） */
export const MOBILE_CSS = `
#tc-root .mh{position:absolute;pointer-events:none;box-sizing:border-box}
#tc-root .mh-panel{background:linear-gradient(180deg,rgba(10,20,40,.82),rgba(1,10,19,.82));border:1px solid rgba(200,170,110,.55);border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.6)}
#tc-root .tc-tap{pointer-events:auto}
#tc-root .mh-mm{border:2px solid #785a28;border-radius:4px;background:#010a13;overflow:hidden;pointer-events:auto}
#tc-root .mh-mm canvas{width:100%;height:100%;display:block}
.perf-fps{left:var(--mh-fps-x,6px)!important;top:var(--mh-fps-y,34px)!important;font-size:11px!important}
#tc-root .mh-pf{border-radius:50%;border:2px solid #c8aa6e;background:#0a1420 center/cover no-repeat;box-shadow:0 0 0 2px rgba(0,0,0,.5)}
#tc-root .mh-pf.dead{filter:grayscale(1) brightness(.6)}
#tc-root .mh-lv{border-radius:50%;background:#010a13;border:1px solid #c8aa6e;color:#f0e6d2;font-weight:700;display:flex;align-items:center;justify-content:center}
#tc-root .mh-dt{color:#ff6b6b;font-weight:800;text-shadow:0 0 3px #000,0 0 2px #000;display:flex;align-items:center;justify-content:center}
#tc-root .mh-bar{background:rgba(0,0,0,.7);border:1px solid rgba(200,170,110,.6);border-radius:3px;overflow:hidden}
#tc-root .mh-bar i{display:block;height:100%;width:0}
#tc-root .mh-hp i{background:linear-gradient(180deg,#5fd35f,#1e8f24)}
#tc-root .mh-mp i{background:linear-gradient(180deg,#5fa8ff,#1d5cc0)}
#tc-root .mh-mp.en i{background:linear-gradient(180deg,#ffe27a,#c79a1c)}
#tc-root .mh-bar b{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;text-shadow:0 0 2px #000,0 0 2px #000;line-height:1}
#tc-root .mh-head{border-radius:50%;border:1px solid #785a28;background:#0a1420 center/cover no-repeat}
#tc-root .mh-head.dead{filter:grayscale(1) brightness(.5)}
#tc-root .mh-hhp{background:rgba(0,0,0,.7);border-radius:2px;overflow:hidden}
#tc-root .mh-hhp i{display:block;height:100%;background:#3fbf3f}
#tc-root .mh-gold{display:flex;align-items:center;gap:4px;padding:0 8px;color:#f0d38a;font-weight:800;pointer-events:auto}
#tc-root .mh-coin{width:1em;height:1em;border-radius:50%;background:radial-gradient(circle at 35% 35%,#ffe9a8,#c8962c 70%);border:1px solid #7a5a1e;flex:none}
#tc-root .mh-gold small{color:#cdbe91;font-weight:600;margin-left:auto}
#tc-root .mh-qb{display:flex;align-items:center;gap:4px;padding:0 4px;pointer-events:auto;color:#f0d38a;font-weight:700}
#tc-root .mh-qb .mh-ic{flex:none;border:1px solid #785a28;border-radius:3px;background:#0a1420 center/cover no-repeat}
#tc-root .mh-qb.no{opacity:.45}
#tc-root .mh-score{display:flex;align-items:center;justify-content:space-around;color:#f0e6d2;font-weight:700;white-space:nowrap}
#tc-root .mh-score .b{color:#4fc3f7}#tc-root .mh-score .r{color:#ff6b6b}#tc-root .mh-score .t{color:#cdbe91}
#tc-root .mh-btn{display:flex;align-items:center;justify-content:center;color:#cdbe91;font-weight:700;pointer-events:auto;background:linear-gradient(180deg,#0f1a26,#050b12);border:1px solid #785a28;border-radius:4px}
#tc-root .mh-btn.on{border-color:#c8aa6e;color:#f0e6d2;background:linear-gradient(180deg,#1e3a4a,#0a1e28);box-shadow:0 0 6px rgba(200,170,110,.5)}
#tc-root .tc-item{background-color:#0a1420}
#tc-root .tc-item .tc-badge{position:absolute;right:2px;bottom:0;font-size:12px;font-weight:800;color:#fff;text-shadow:0 0 3px #000}
#tc-root .tc-item.off{filter:grayscale(1) brightness(.55)}
#tc-root .tc-item{display:none}#tc-root .tc-item.on{display:flex}
#tc-root .mh-sb{display:none;pointer-events:auto;padding:6px 10px;color:#f0e6d2;overflow:hidden}
#tc-root .mh-sb.on{display:block}
#tc-root .mh-sb h3{margin:0 0 4px;font-size:15px;color:#c8aa6e;text-align:center;font-weight:700}
#tc-root .mh-sb table{width:100%;border-collapse:collapse;font-size:13px}
#tc-root .mh-sb td{padding:1px 4px;white-space:nowrap}
#tc-root .mh-sb tr.me td{background:rgba(200,170,110,.18)}
#tc-root .mh-sb tr.sep td{height:6px;padding:0}
#tc-root .mh-sb .ic{width:22px;height:22px;border-radius:3px;background:#0a1420 center/cover no-repeat;display:inline-block;vertical-align:middle;border:1px solid #3c3c41}
#tc-root .mh-sb .bl{color:#4fc3f7}#tc-root .mh-sb .rd{color:#ff6b6b}#tc-root .mh-sb .dim{color:#a09b8c}
#tc-root .mh-sb .stats{margin-top:4px;font-size:12px;color:#cdbe91;text-align:center}
#tc-root.sb .tc-ctl,#tc-root.sb .tc-plus,#tc-root.panel .tc-ctl,#tc-root.panel .tc-plus,#tc-root.panel .tc-item,#tc-root.sb .tc-item{visibility:hidden}
#tc-root.shop .mh:not(.mh-keep){display:none}
#mh-shop{position:fixed;inset:0;z-index:30;display:none;background:rgba(1,10,19,.96);color:#f0e6d2;font:600 13px/1.25 system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;touch-action:none;-webkit-user-select:none;user-select:none;
  padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}
#mh-shop.on{display:flex;flex-direction:column}
#mh-shop .hd{display:flex;align-items:center;gap:10px;height:44px;padding:0 10px;border-bottom:1px solid rgba(200,170,110,.4);flex:none}
#mh-shop .hd h2{margin:0;font-size:17px;color:#c8aa6e}
#mh-shop .gold{display:flex;align-items:center;gap:5px;color:#f0d38a;font-size:16px;font-weight:800}
#mh-shop .coin{width:15px;height:15px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#ffe9a8,#c8962c 70%);border:1px solid #7a5a1e}
#mh-shop .msg{flex:1;color:#ffd36b;font-size:13px;text-align:center;white-space:nowrap;overflow:hidden}
#mh-shop .bt{min-width:64px;height:34px;padding:0 10px;display:flex;align-items:center;justify-content:center;border:1px solid #785a28;border-radius:4px;background:linear-gradient(180deg,#0f1a26,#050b12);color:#cdbe91;font-weight:700;font-size:14px}
#mh-shop .bt.dis{opacity:.4}
#mh-shop .bt.x{min-width:44px;font-size:20px;color:#f0e6d2}
#mh-shop .bt.buy{height:44px;font-size:16px;color:#1b1206;background:linear-gradient(180deg,#f3d98e,#b8913f);border-color:#fff3c4}
#mh-shop .bt.buy.dis{color:#3a2e14}
#mh-shop .bd{flex:1;display:flex;min-height:0}
#mh-shop .tabs{flex:none;width:66px;display:flex;flex-direction:column;border-right:1px solid rgba(200,170,110,.3)}
#mh-shop .tab{height:40px;display:flex;align-items:center;justify-content:center;color:#a09b8c;font-size:14px;border-bottom:1px solid rgba(255,255,255,.05)}
#mh-shop .tab.on{color:#f0e6d2;background:rgba(200,170,110,.18);box-shadow:inset 3px 0 0 #c8aa6e}
#mh-shop .list{flex:1;overflow:hidden;position:relative;min-width:0}
#mh-shop .grid{display:flex;flex-wrap:wrap;align-content:flex-start;padding:6px;gap:6px;will-change:transform}
#mh-shop .tile{width:56px;height:70px;display:flex;flex-direction:column;align-items:center;gap:2px;border-radius:4px;border:1px solid transparent}
#mh-shop .tile.sel{border-color:#c8aa6e;background:rgba(200,170,110,.15)}
#mh-shop .tile .ic{width:44px;height:44px;border-radius:4px;border:1px solid #785a28;background:#0a1420 center/cover no-repeat}
#mh-shop .tile.own .ic{box-shadow:0 0 0 2px #4fc3f7}
#mh-shop .tile .pr{font-size:12px;color:#f0d38a}
#mh-shop .tile.poor .pr{color:#8a8574}
#mh-shop .sec{width:100%;font-size:12px;color:#c8aa6e;padding:2px 0 0}
#mh-shop .bar{position:absolute;right:2px;width:4px;border-radius:2px;background:rgba(200,170,110,.6)}
#mh-shop .dt{flex:none;width:250px;display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-left:1px solid rgba(200,170,110,.3);min-height:0}
#mh-shop .dt .top{display:flex;gap:8px;align-items:center}
#mh-shop .dt .ic{width:52px;height:52px;border-radius:4px;border:1px solid #c8aa6e;background:#0a1420 center/cover no-repeat;flex:none}
#mh-shop .dt .nm{font-size:15px;color:#f0e6d2}
#mh-shop .dt .pr{font-size:14px;color:#f0d38a}
#mh-shop .dt .st{font-size:13px;color:#cdbe91;flex:1;overflow:hidden;white-space:pre-line}
#mh-shop .dt .parts{display:flex;gap:4px;flex-wrap:wrap}
#mh-shop .dt .parts i{width:26px;height:26px;border-radius:3px;border:1px solid #785a28;background:#0a1420 center/cover no-repeat}
#mh-shop .dt .parts i.own{box-shadow:0 0 0 2px #4fc3f7}
#mh-shop .inv{display:flex;gap:4px;align-items:center}
#mh-shop .inv .sl{width:34px;height:34px;border-radius:3px;border:1px solid #785a28;background:#0a1420 center/cover no-repeat}
#mh-shop .inv .sl.sel{border-color:#ff6b6b;box-shadow:0 0 0 2px #ff6b6b}
#mh-shop .row{display:flex;gap:6px}
/* T-31（gap hud_arc）：参考图复刻第一阶段——只改位置 / 尺寸 / 显示隐藏，细节（图标 / 材质）第二阶段 */
#tc-root .mh-gone{display:none!important}
#tc-root.arc-nobars .mh-hp,#tc-root.arc-nobars .mh-mp,#tc-root.arc-nobars .mh-lv,#tc-root.arc-nobars .mh-pdt{display:none}
#tc-root.arc .mh-pf{border-width:1.5px;box-shadow:none;border-color:#3fbf3f}
#tc-root.arc .mh-head{border:1.5px solid #3b8ed6;box-shadow:none}
#tc-root.arc .mh-gold{flex-direction:column;justify-content:center;gap:0;padding:0;border:1.5px solid #c8aa6e;border-radius:3px;background:rgba(10,16,26,.82)}
#tc-root.arc .mh-gold .mh-coin{width:1.3em;height:1.3em}
#tc-root.arc .mh-gold .v{line-height:1.1}
#tc-root.arc .mh-qb{flex-direction:column;justify-content:center;gap:0;padding:0;border:1.5px solid #785a28;border-radius:3px;background:rgba(10,16,26,.82)}
#tc-root.arc .mh-qb .v{line-height:1.15}
#tc-root.arc .mh-qb .mh-ic{border:0;border-radius:2px}
#tc-root.arc .mh-qbn{display:flex;flex-direction:column;justify-content:center;gap:2px;padding:0 4px;background:rgba(6,12,20,.6);border-radius:0 3px 3px 0;overflow:hidden;white-space:nowrap}
#tc-root.arc .mh-qbn b{color:#e8d28a;font-weight:700;line-height:1.1;overflow:hidden;text-overflow:ellipsis}
#tc-root.arc .mh-qbn i{color:#8fb59a;font-style:normal;font-weight:600;line-height:1.1}
#tc-root.arc .mh-score{pointer-events:auto;background:rgba(6,12,20,.62);border:0;border-radius:0 0 4px 4px;box-shadow:none;justify-content:space-between;padding:0 6px}
#tc-root.arc .mh-follow{background:linear-gradient(180deg,#1e3a4a,#0a1e28);border-color:#c8aa6e;color:#f0e6d2;box-shadow:0 0 6px rgba(200,170,110,.5)}
#tc-root.arc .mh-score.narrow .cs{display:none}
#tc-root.arc .mh-score{gap:4px}
/* T-31 第二阶段：顶栏两行（比分 + 时间 / 盾牌 KDA + 补刀）、金币图标、设置齿轮 + 切换键、小地图框 */
#tc-root.arc .mh-score{padding:0 7px;gap:8px;line-height:1.1}
#tc-root.arc .mh-score .sl,#tc-root.arc .mh-score .sr{display:flex;flex-direction:column;justify-content:center;gap:2px;min-width:0}
#tc-root.arc .mh-score .sr{align-items:flex-end}
#tc-root.arc .mh-score .sc{display:flex;align-items:baseline;gap:5px}
#tc-root.arc .mh-score b{font-weight:800}
#tc-root.arc .mh-score i{font-style:normal;font-size:.78em;color:#a99763;letter-spacing:.5px}
#tc-root.arc .mh-score em{font-style:normal;color:#cdbe91;font-weight:600;font-size:.92em}
#tc-root.arc .mh-score .sk{display:flex;align-items:center;gap:4px}
#tc-root.arc .mh-score .sh{width:.95em;height:1.1em;flex:none;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 24'%3E%3Cpath d='M10 1 L18 4 V12 Q18 19 10 23 Q2 19 2 12 V4 Z' fill='%23132434' stroke='%23c8aa6e' stroke-width='2'/%3E%3Cpath d='M6 9 L10 13 L14 9' fill='none' stroke='%235fd0e8' stroke-width='2'/%3E%3C/svg%3E") center/contain no-repeat}
#tc-root.arc .mh-score .k{font-weight:700}
#tc-root.arc .mh-coin{background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ccircle cx='9' cy='15' r='7.5' fill='%23c8962c' stroke='%237a5a1e' stroke-width='1.5'/%3E%3Ccircle cx='9' cy='15' r='4.2' fill='none' stroke='%23ffe9a8' stroke-width='1.3'/%3E%3Ccircle cx='15' cy='9' r='7.5' fill='%23f0c75a' stroke='%237a5a1e' stroke-width='1.5'/%3E%3Ccircle cx='15' cy='9' r='4.2' fill='none' stroke='%23fff3c8' stroke-width='1.3'/%3E%3C/svg%3E") center/contain no-repeat;border:0;border-radius:0}
#tc-root.arc .mh-coin.art{background-size:contain}
#tc-root .mh-gear{border-radius:50%;box-sizing:border-box;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,#101c2a,#050b12);border:1.5px solid #785a28;box-shadow:0 0 0 1px rgba(0,0,0,.55)}
#tc-root .mh-gear svg{width:68%;height:68%;display:block}
#tc-root .mh-gear.on{border-color:#c8aa6e;box-shadow:0 0 6px rgba(200,170,110,.6)}
#tc-root .mh-gear.art{background-size:cover;border:0}
#tc-root .mh-gear.art svg{display:none}
#tc-root .mh-stab{display:none;font-size:12px}
#tc-root.panel .mh-stab{display:flex}
#tc-root.panel .mh-follow{display:none!important}
#tc-root.arc .mh-mm{border:2px solid #8d8466;border-radius:10px;box-shadow:0 0 0 1px rgba(0,0,0,.65),inset 0 0 0 1px rgba(255,255,255,.12)}
`;
