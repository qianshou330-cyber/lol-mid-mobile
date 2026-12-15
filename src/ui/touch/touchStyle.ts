/** 手机版 M1 触控层样式（只在触屏设备上注入；全部是 CSS 自己画的几何图形，没有图片素材） */
export const TOUCH_CSS = `
/* M2c：画布按可视区铺满（100vh 在 iOS Safari 里是工具栏收起时的高度，工具栏在时画布底部会被压住；和触控层用的 innerWidth/innerHeight 对齐） */
canvas#gl{position:fixed;left:0;top:0;width:100%;height:100%}
html,body,canvas{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;overscroll-behavior:none}
#tc-root{position:fixed;inset:0;z-index:20;display:none;pointer-events:none;font:600 12px/1 system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;color:#f0e6d2;
  --sl:env(safe-area-inset-left,0px);--sr:env(safe-area-inset-right,0px);--sb:env(safe-area-inset-bottom,0px);--st:env(safe-area-inset-top,0px)}
#tc-root.game{display:block}
#tc-root.outro{opacity:0;transition:opacity .35s;pointer-events:none}#tc-root.outro *{pointer-events:none!important}
#tc-root .tc-cap{position:absolute;inset:0;pointer-events:none}
#tc-root.shop .tc-cap,#tc-root.shop .tc-ctl:not(.tc-shop),#tc-root.shop .tc-joybase{display:none}
#tc-root.dead .tc-btn:not(.tc-shop){opacity:.35}
.tc-joyzone{position:absolute;pointer-events:auto}
.tc-joybase{position:absolute;border-radius:50%;border:2px solid rgba(200,170,110,.55);background:radial-gradient(circle,rgba(10,20,30,.15) 40%,rgba(10,20,30,.45));box-shadow:inset 0 0 0 6px rgba(200,170,110,.12);opacity:.55;pointer-events:none}
.tc-joybase.on{opacity:.95}
.tc-joyknob{position:absolute;border-radius:50%;background:radial-gradient(circle at 40% 35%,#d9c08a,#7a5c2a 70%);border:2px solid #f0e6d2;box-shadow:0 0 8px rgba(0,0,0,.6)}
.tc-btn{position:absolute;border-radius:50%;pointer-events:auto;box-sizing:border-box;border:2px solid #c8aa6e;background:#0a1420 center/cover no-repeat;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.6);overflow:hidden;display:flex;align-items:center;justify-content:center}
.tc-btn.down{transform:scale(.92);filter:brightness(1.25)}
.tc-atk{background:radial-gradient(circle at 45% 40%,#1d3a52,#08121c 75%);border:3px solid #c8aa6e}
.tc-atk svg{width:62%;height:62%}
.tc-small{background:radial-gradient(circle,#1a2a38,#08121c);font-size:11px;color:#e6d3a3}
.tc-cs{font-size:12px}
.tc-small b{font-weight:700;letter-spacing:1px}
.tc-small.off{opacity:.4}
.tc-gate{display:none}.tc-gate.on{display:flex}
.tc-skill .tc-key,.tc-sum .tc-key{position:absolute;right:4px;bottom:2px;color:#f0e6d2;text-shadow:0 0 3px #000}
.tc-skill .tc-key{font-size:12px}
.tc-sum .tc-key{font-size:11px}
.tc-skill.off{filter:grayscale(1) brightness(.55)}
.tc-skill.oom::after{content:"";position:absolute;inset:0;background:rgba(20,60,200,.45)}
.tc-sum.empty{opacity:.35;background:#0a1420}
.tc-cd{position:absolute;inset:0;border-radius:50%}
.tc-cdt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;color:#fff;text-shadow:0 0 3px #000,0 0 2px #000}
.tc-plus{position:absolute;display:none;border-radius:50%;pointer-events:auto;background:radial-gradient(circle,#f3d98e,#a07a32);border:1px solid #fff3c4;color:#1b1206;font-size:15px;font-weight:900;align-items:center;justify-content:center;box-shadow:0 0 6px #f3d98e}
.tc-plus.on{display:flex}
.tc-aimring{position:absolute;display:none;border-radius:50%;border:2px solid rgba(120,200,255,.6);background:rgba(40,110,170,.12);pointer-events:none}
.tc-aimring.on{display:block}
.tc-aimknob{position:absolute;border-radius:50%;background:radial-gradient(circle,#bfe6ff,#3d8ec4);border:2px solid #e8f6ff}
.tc-cancel{position:absolute;display:none;border-radius:50%;border:2px solid rgba(255,255,255,.5);background:rgba(30,30,30,.55);pointer-events:none;align-items:center;justify-content:center;font-size:13px}
.tc-cancel.on{display:flex}.tc-cancel.hot{background:rgba(200,40,40,.8);border-color:#fff}
#tc-rotate{position:fixed;inset:0;z-index:60;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#05080d;color:#f0e6d2;font:600 18px/1.4 system-ui,"Noto Sans CJK SC","PingFang SC",sans-serif;text-align:center}
#tc-rotate small{font-size:13px;color:#a09b8c}
#tc-rotate .tc-phone{width:46px;height:80px;border:3px solid #c8aa6e;border-radius:9px;animation:tc-rot 2s ease-in-out infinite}
@keyframes tc-rot{0%,25%{transform:rotate(0)}60%,100%{transform:rotate(-90deg)}}
@media (orientation: portrait){#tc-rotate{display:flex}}
/* 峡谷手机版 B3c：只在 !NO_RIFT（#tc-root.rift）下把 11px 字抬到 12；现网大乱斗包不挂 .rift，样式不变 */
#tc-root.rift .tc-sum .tc-key{font-size:12px}
#tc-root.rift .tc-small{font-size:12px}
/* T-31（gap hud_arc）：技能键 = 外圈暗色晕（命中区）+ 里面的图标圆；加点键 = 小圆环 + 向上的箭头 */
#tc-root .tc-skill{border-style:solid;border-color:rgba(6,8,12,.5);background-clip:padding-box;box-shadow:none}
#tc-root .tc-skill::before{content:"";position:absolute;inset:0;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(176,176,176,.65);pointer-events:none}
#tc-root .tc-plus{box-sizing:border-box;background:rgba(8,22,32,.72);border:2px solid #5fd0e8;color:transparent;font-size:0;box-shadow:0 0 6px rgba(95,208,232,.55)}
#tc-root .tc-plus::before{content:"";width:34%;height:34%;border-left:2.5px solid #5fd0e8;border-top:2.5px solid #5fd0e8;transform:translateY(22%) rotate(45deg)}
#tc-root .tc-small b{white-space:nowrap;letter-spacing:0}
#tc-root .tc-small{padding:0}
#tc-root .tc-joybase{margin:-2px 0 0 -2px} /* 底盘 2px 边框是 content-box，视觉中心比 dataset 偏 +2px；负边距挪回（里面的摇杆头按 padding 盒定位，不受影响） */
/* T-31 第二阶段：图标 / 材质（全是程序画的 SVG / CSS；美术 png 通过 config arc.icons 盖上来，见 README） */
#tc-root .tc-small svg{width:70%;height:70%;display:block}
#tc-root .tc-recall{background:radial-gradient(circle at 45% 40%,#17537f,#071827 78%);border-color:#8fb4c8}
#tc-root .tc-cs{background:radial-gradient(circle at 45% 40%,#174b63,#071a26 78%);border-color:#8fb4c8}
#tc-root .tc-atk{background:radial-gradient(circle at 45% 38%,#1f4a66,#08121c 78%);border:3px solid #cdb27a;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 2px 8px rgba(0,0,0,.65),inset 0 0 10px rgba(95,199,232,.25)}
#tc-root .art{background-size:cover;background-position:center;background-repeat:no-repeat}
#tc-root .art>svg,#tc-root .art>b{display:none}
#tc-root.arc-nokeys .tc-skill .tc-key,#tc-root.arc-nokeys .tc-sum .tc-key{display:none}
#tc-root .tc-joybase{background:radial-gradient(circle,rgba(74,26,20,.5) 0 52%,rgba(44,14,12,.42) 100%);border:2px solid rgba(214,182,118,.8);box-shadow:inset 0 0 0 9px rgba(0,0,0,0),inset 0 0 0 10px rgba(214,182,118,.32),0 0 0 1px rgba(0,0,0,.45);opacity:.8}
#tc-root .tc-joybase.on{opacity:1}
#tc-root .tc-joyknob{background:radial-gradient(circle at 42% 36%,#4a3a30,#140c09 78%);border:1.5px solid #a98a4e;box-shadow:inset 0 0 6px rgba(214,182,118,.3),0 0 6px rgba(0,0,0,.7)}
#tc-root .tc-joybase.art,#tc-root .tc-joyknob.art{background-size:cover;border:0;box-shadow:none}
#tc-root .tc-item{border-color:#9a8248}
#tc-root .tc-item.on{border-color:#e0c27a;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 7px rgba(224,194,122,.55)}
/* T-31 hud_fix2：主动道具键（药瓶等）整个去掉，饰品 / 控制守卫键留下 */
/* audit_2 P1-6 / P1-7：推塔键、敌方头像锁敌行（程序画，非原版素材） */
#tc-root .tc-tw{background:radial-gradient(circle at 45% 40%,#5a2a1c,#1c0a06 78%);border-color:#c8aa6e}
#tc-root .tc-lock{display:none;border:2px solid #b04030;background-color:#1a0a0a;background-size:cover;opacity:.95}
#tc-root .tc-lock.on{display:block}
#tc-root .tc-lock.dim{filter:grayscale(1) brightness(.5);opacity:.6}
#tc-root .tc-lock.sel{border-color:#ff5a3c;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 8px 2px rgba(255,90,60,.85)}
#tc-root.arc-noitems:not(.map11) .tc-item:not(.tc-ward){display:none!important;pointer-events:none}
`;
