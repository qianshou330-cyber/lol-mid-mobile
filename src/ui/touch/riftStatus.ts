/**
 * T-33 V4：峡谷小地图 + 右上补全（录屏 kf_t0054_00 / kf_t0300_00；hud_crops/tl_minimap_portraits.png、tr_scoreboard_ward.png）。只在 #tc-root.map11 时由 MobileHud 创建；只读 World。
 *  - 小地图：没刷新的野怪营地写刷新倒计时秒数（录屏 48、23、78…；≤ 120 s 才写，更远的不写——上限是推断）。字号 6（×dpr）、描边 1.5（×dpr）（原 12 / 3，按要求缩小 50%）。
 *    左上角「塔 蓝 : 红」剩余塔数已按要求去掉。
 *  - 右上：比分框左边 = 自己身上的男爵 / 远古龙增益图标 + 剩余时间（没有就不显示）；比分框下面一行 = 网络 / 电池 / FPS：
 *    网络：单机没有延迟数据 → 不显示；电池：navigator.getBattery 读不到（iOS Safari 没有）→ 不显示；FPS：PerfMon.fps（每 0.5 s 更新）。
 */
import type { World, Unit } from '../../game/sim/world';
import type { PerfMon } from '../../render/perf';
const CAPTURE_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('capture');
const BUFF = { baron: '/riot/hud/buffs/exaltedwithbaron.png', elder: '/riot/hud/buffs/dragonbuff_final.png' } as Record<string, string>;
export const RIFT_STATUS_CSS = `
/* gap/rift_hud：峡谷小地图手游样式（riftMinimap.ts 自己画圆角 + 细黑边，这里把原来的金属框 / 遮罩去掉；金币框 / 物品格 / 齿轮按参考图取样色） */
#tc-root.outro{visibility:hidden!important}
#tc-root.sb-open :is(.tc-joybase,.tc-joyknob,.tc-btn,.tc-ctl,.tc-skill,.tc-plus,.rth-btn,.rp-btn,.mh-gear,.mh-qbn),#tc-root.shop-open :is(.tc-joybase,.tc-joyknob,.tc-btn,.tc-ctl,.tc-skill,.tc-plus,.rth-btn,.rp-btn,.mh-gear,.mh-qbn){visibility:hidden!important} /* full_playtest_v4：计分板 / 商店打开时摇杆、技能键不再从底下透出 */ /* full_playtest_v4：水晶爆炸演出 / 胜利 / 结算时摇杆、技能键残影不再透在结算页上 */
#tc-root.map11 .mh-mm::after{display:none!important}
#tc-root.map11 .mh-mm canvas{-webkit-mask:none!important;mask:none!important;border-radius:0!important}
#tc-root.map11 .mh-mm{background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important}
#tc-root.map11.arc .mh-gold{background:rgba(27,41,68,.88)!important;border:1px solid #a2803d!important;border-radius:0!important}
#tc-root.map11.arc .mh-qb{background:#0a0a0c!important;border:1px solid #7c838e!important;border-radius:0!important}
#tc-root.map11 .mh-gear{background:rgba(33,45,66,.82)!important;border:0!important;box-shadow:none!important}
/* 第 4 轮：齿轮图标用代码画（黄色 (208,187,120)，参考图图标占圆直径约 48%）；合图 clarity_hudatlas.png 本机没有，不再依赖 */
#tc-root.map11 .mh-gear::before{inset:26%!important;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23d0bb78' fill-rule='evenodd' d='M10.3 1.5h3.4l.5 2.9 1.6.7 2.4-1.7 2.4 2.4-1.7 2.4.7 1.6 2.9.5v3.4l-2.9.5-.7 1.6 1.7 2.4-2.4 2.4-2.4-1.7-1.6.7-.5 2.9h-3.4l-.5-2.9-1.6-.7-2.4 1.7-2.4-2.4 1.7-2.4-.7-1.6-2.9-.5v-3.4l2.9-.5.7-1.6-1.7-2.4 2.4-2.4 2.4 1.7 1.6-.7zM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 1 0 0-7.6z'/%3E%3C/svg%3E") center/contain no-repeat!important}
/* 物品格右边的说明条参考图没有 → 峡谷藏掉；自己的小头像徽标参考图也没有（自己 = 小地图上绿环头像）→ 藏掉 */
#tc-root.map11 .mh-qbn.wr-off,#tc-root.map11.arc .mh-pf{display:none!important}
/* round3 P2（spec §10-12 R3-V-Q-5 / R3-V-P2-1）：商店推荐装备只留图标（参考图 03），名称 + 属性药丸去掉（2px 文字溢出一并关闭）；比分栏去掉补刀数（R3-V-Q-4） */
#tc-root.map11 .mh-qbn,#tc-root.map11.arc .mh-score .cs{display:none!important}
/* pixel_fix_v3 P1-11：峡谷推荐物品名片 = 暗底细边横条，名称白、属性绿 */
#tc-root.map11 .mh-qbn{background:rgba(8,12,18,.62);border:1px solid rgba(120,110,80,.45);border-left:none;border-radius:0 3px 3px 0;padding:0 5px}
#tc-root.map11 .mh-qbn b{color:#f0ece2}#tc-root.map11 .mh-qbn i{color:#7fd08a}
/* pixel_fix_v3 P2-13：镜头解锁后的「回到英雄」原版只有圆键（无文字条） */
#tc-root.map11 .mh-follow{width:30px!important;height:30px!important;border-radius:50%!important;font-size:0!important;color:transparent!important;padding:0!important;background:radial-gradient(circle at 45% 40%,#1e4a62,#0a1e28 78%)!important;border:1.5px solid #c8aa6e!important;box-shadow:0 0 0 1px rgba(0,0,0,.6)!important}
#tc-root.map11 .mh-follow::after{content:"";position:absolute;left:50%;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border:2px solid #f0e6d2;border-radius:50%;box-sizing:border-box;box-shadow:0 0 0 3px rgba(240,230,210,.0)}
#tc-root.arc.map11 .mh-gold .mh-coin{width:2.2em!important;height:1.55em!important;border:0!important;border-radius:0!important;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 28'%3E%3Cg stroke='%237a5512' stroke-width='1.4'%3E%3Ccircle cx='13' cy='14' r='11.5' fill='%23e2b13c'/%3E%3Ccircle cx='27' cy='16' r='10.5' fill='%23f0c64e'/%3E%3C/g%3E%3Cg fill='none' stroke='%238a6114' stroke-width='2'%3E%3Cpath d='M10 8v11h6'/%3E%3Cpath d='M25 11v9h5'/%3E%3C/g%3E%3C/svg%3E") center/contain no-repeat!important}

/* 第 9 轮（对照场景逐元素对齐参考图）：
 *  金币框：数字改成参考图的米白色 (231,220,204)、字高约 6.4 CSS（字号约 0.78em）；金币图标改成参考图的「大币在左上、小币在右下」两枚立体金币（大币半径约 6.8、小币约 4.2 CSS）；边框加粗到 1.3 px。
 *  物品格：参考图装备图标铺满格子、不写价格 → 峡谷图标铺满、价格藏掉（推断：手游一键购买格不显示价格）。
 *  队友头像：参考图 = 头像（半径约 8.2）外一圈黑环（约 1 CSS）+ 外圈蓝环（约 1.3 CSS，(64,114,165)）+ 正上方一个灰色小圆钮；血条 2 CSS 高、(0,164,77)、深色底，在头像下方约 2 CSS。 */
#tc-root.map11.arc .mh-gold{border:1.3px solid #b48c3c!important}
#tc-root.map11.arc .mh-qb{border-color:#6f7787!important}
#tc-root.map11.arc .mh-gold .mh-coin{position:relative;top:4.3px;left:.67px}#tc-root.map11.arc .mh-gold .v{position:relative;top:.97px;left:.33px} /* 第 10 轮：金币图标放大 1.16 倍、数字 .78→.87em 后按参考逐像素平移拟合的偏移 */
#tc-root.map11.arc .mh-gold .v{color:#e7dccc!important;font-size:.87em!important;line-height:1.05!important;margin-top:.15em}
#tc-root.arc.map11 .mh-gold .mh-coin{width:24.5px!important;height:18px!important;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 42 31'%3E%3Cdefs%3E%3CradialGradient id='a' cx='.38' cy='.32' r='.75'%3E%3Cstop offset='0' stop-color='%23ffe27a'/%3E%3Cstop offset='.55' stop-color='%23d9a72c'/%3E%3Cstop offset='1' stop-color='%23845a0e'/%3E%3C/radialGradient%3E%3C/defs%3E%3Ccircle cx='13.6' cy='13.8' r='13.2' fill='url(%23a)' stroke='%236b4708' stroke-width='1'/%3E%3Ccircle cx='13.6' cy='13.8' r='9.6' fill='none' stroke='%239c6c12' stroke-width='1.6'/%3E%3Cpath d='M10.4 7.6v11.6h7.4' fill='none' stroke='%23fff0a6' stroke-width='2.6'/%3E%3Ccircle cx='33.4' cy='22.6' r='8.2' fill='url(%23a)' stroke='%236b4708' stroke-width='1'/%3E%3Ccircle cx='33.4' cy='22.6' r='5.8' fill='none' stroke='%239c6c12' stroke-width='1.2'/%3E%3Cpath d='M31.4 18.8v7.2h4.6' fill='none' stroke='%23fff0a6' stroke-width='1.8'/%3E%3C/svg%3E") center/contain no-repeat!important}
#tc-root.map11.arc .mh-qb .mh-ic{position:absolute!important;left:0!important;top:0!important;width:100%!important;height:100%!important;border-radius:0!important;background-size:cover!important}
#tc-root.map11.arc .mh-qb .v{display:none!important}
#tc-root.map11.arc .mh-qb{position:absolute;overflow:hidden}
#tc-root.map11.arc .mh-head{border:0!important;box-shadow:0 0 0 1px rgb(0,10,20),0 0 0 2.3px rgb(64,114,165),0 0 0 2.8px rgba(10,16,26,.6)!important;overflow:visible}
#tc-root.map11.arc .mh-head::after{display:none!important}
#tc-root.map11.arc .mh-head::before{content:"";position:absolute;left:50%;top:-2.3px;width:3.4px;height:3.4px;margin-left:-2.5px;border-radius:50%;background:#444;border:.8px solid #111;pointer-events:none}
#tc-root.map11.arc .mh-hhp{background:rgba(2,8,12,.9)!important;border-radius:0!important;overflow:hidden!important;padding:0!important}
#tc-root.map11.arc .mh-hhp i{background:#00a44d!important;height:100%!important;margin:0!important} /* 第 10 轮：去掉大乱斗皮肤给的 1px 左右内缩（参考绿条从框左缘起） */
/* 第 10 轮：金币框边 = 参考的渐变金线（上亮 (208,167,82) → 侧 (188,150,72) → 下暗 (103,80,36)，约 0.65 CSS）+ 内侧约 1.2 CSS 的金色内晕（不是暗线：参考边线往里依次 (138,116,69)→(97,88,66)→(69,68,63)）；框内底 (43,51,62)。
   物品格边 = 灰线（上亮 (129,135,146) → 侧 (108,115,127) → 下 (63,74,79)，约 0.65）+ 内侧一道暗线（(48,56,69)→(18,21,28)），格内 (10,10,12)。 */
#tc-root.map11.arc .mh-gold{border:.65px solid transparent!important;border-image:linear-gradient(#d0a752,#bc9648 45%,#9c7a3c 80%,#67502a) 1!important;box-shadow:inset 0 0 1.3px .55px rgba(150,122,66,.75)!important;background:rgb(43,51,62)!important}
#tc-root.map11.arc .mh-qb{border:.65px solid transparent!important;border-image:linear-gradient(#81879a,#6c7380 45%,#5c6670 80%,#3f4a4f) 1!important;background:#0a0a0c!important}
#tc-root.map11.arc .mh-qb::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 .5px rgba(48,56,69,.95),inset 0 0 0 1px rgba(18,21,28,.85)}

#tc-root .mh-rst{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-weight:700;color:#3fd16a;text-shadow:0 1px 2px #000;white-space:nowrap}
#tc-root .mh-rst .bt{display:flex;align-items:center;gap:3px}
#tc-root .mh-rst .bt i{position:relative;width:20px;height:10px;border:1.5px solid #3fd16a;border-radius:2px;box-sizing:border-box}
#tc-root .mh-rst .bt i:after{content:"";position:absolute;right:-4px;top:2px;width:2px;height:4px;background:#3fd16a;border-radius:0 1px 1px 0}
#tc-root .mh-rst .bt b{position:absolute;left:1px;top:1px;bottom:1px;background:#3fd16a}
#tc-root .mh-rst .bt.low{color:#ff6b6b}#tc-root .mh-rst .bt.low i{border-color:#ff6b6b}#tc-root .mh-rst .bt.low b{background:#ff6b6b}
/* T-33：美术电池图 72×36（/ref/pages/status/battery.png，3 倍图显示 24×12）。缺图保持上面的 CSS 电池。图本身是满格绿，未充电部分用半透明黑遮住（留出右侧极柱）；低电量整图标偏红。 */
#tc-root .mh-rst.art .bt i{width:24px;height:12px;border:none;border-radius:0;background:url(/ref/pages/status/battery.png) left center/contain no-repeat}
#tc-root .mh-rst.art .bt i:after{display:none}
#tc-root .mh-rst.art .bt b{left:var(--lvl,100%);top:2px;bottom:2px;right:22%;width:auto;background:rgba(0,0,0,.55);border-radius:1px}
#tc-root .mh-rst.art .bt.low i{filter:hue-rotate(-80deg) saturate(1.35);border:none}
#tc-root .mh-rst.art .bt.low b{background:rgba(40,0,0,.45)}
#tc-root .mh-rbuff{display:flex;flex-direction:column;align-items:center;gap:1px;font-weight:700;color:#e8dcff;text-shadow:0 1px 2px #000}
#tc-root .mh-rbuff i{width:26px;height:26px;border-radius:50%;background:#1a0f2a center/cover no-repeat;box-shadow:0 0 0 1.5px #a070e0,0 0 6px rgba(160,112,224,.7)}
`;
const el = (cls: string, parent: HTMLElement, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; parent.appendChild(e); return e; };
const EPIC = new Set(['dragon', 'baron', 'herald', 'horde']);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export class RiftStatus {
  st: HTMLElement; buff: HTMLElement; private bat: { level: number; charging: boolean } | null = null; private kf = NaN; private kb = -2; private bType = ''; private bCeil = 0; // r3 分配：原来 key / bkey 是每帧拼的字符串，改成数值比较（语义相同）
  /** 美术电池图是否加载成功（缺图走 CSS 电池）。截图脚本可读。 */
  artBat = false;
  constructor(root: HTMLElement, private perf: PerfMon | undefined) {
    const s = document.createElement('style'); s.textContent = RIFT_STATUS_CSS; document.head.appendChild(s);
    this.st = el('mh mh-rst', root); this.buff = el('mh mh-rbuff', root, '<i></i><span></span>'); this.buff.style.display = 'none';
    const nb = navigator as any; if (typeof nb.getBattery === 'function') nb.getBattery().then((b: any) => { const f = () => (this.bat = { level: b.level, charging: b.charging }); f(); b.addEventListener?.('levelchange', f); b.addEventListener?.('chargingchange', f); }).catch(() => {});
    const im = new Image(); im.onload = () => { this.artBat = true; this.st.classList.add('art'); this.kf = NaN; }; im.onerror = () => {}; im.src = '/ref/pages/status/battery.png';
  }
  /** score = 比分框 [x, y, w, h]（CSS px），fs = 字号 */
  layout(score: number[], fs: number) {
    const [x, y, w, h] = score; Object.assign(this.st.style, { left: `${x - 60}px`, top: `${y + h + 1}px`, width: `${w + 60}px`, height: `${fs + 4}px`, fontSize: `${fs}px` });
    Object.assign(this.buff.style, { left: `${x - 40}px`, top: `${y + 1}px`, width: '36px', height: `${h}px`, fontSize: `${fs}px` });
  }
  update(W: World, P: Unit) {
    const fps = this.perf && !CAPTURE_MODE ? Math.round(this.perf.fps) : 0; /* full_playtest_v4：?capture 逐帧录屏下真实帧率无意义（显示 FPS: 5），不显示 */ const b = null as { level: number; charging: boolean } | null; /* round3 P2（spec §10-12 R3-V-Q-4）：比分栏下不显示电量（参考图 03 没有），只留 FPS */
    const bl = b ? Math.round(b.level * 100) : -1;
    if (fps !== this.kf || bl !== this.kb) { this.kf = fps; this.kb = bl; this.st.innerHTML = (b ? `<span class="bt${b.level < 0.2 && !b.charging ? ' low' : ''}"><i><b style="${this.artBat ? `--lvl:${Math.round(b.level * 100)}%` : `width:calc(${Math.round(b.level * 100)}% - 2px)`}"></b></i></span>` : '') + (fps > 0 ? `<span>FPS: ${fps}</span>` : ''); }
    let best: { type: string; left: number } | null = null;
    for (const bf of P.buffs) if (bf.kind === 'monster' && BUFF[bf.data?.type]) { const left = bf.until - W.time; if (left > 0 && (!best || left > best.left)) best = { type: bf.data.type, left }; }
    const bt = best ? best.type : '', bc = best ? Math.ceil(best.left) : 0;
    if (bt !== this.bType || bc !== this.bCeil) { this.bType = bt; this.bCeil = bc; this.buff.style.display = best ? '' : 'none'; if (best) { (this.buff.firstChild as HTMLElement).style.backgroundImage = `url("${BUFF[best.type]}")`; (this.buff.lastChild as HTMLElement).textContent = mmss(Math.ceil(best.left)); } }
  }
  /** 小地图画布上加数字：g = mmC 的 2D 上下文；toPx = 世界坐标 → 画布像素；dpr = 画布像素 / CSS px */
  drawMinimap(g: CanvasRenderingContext2D, W: World, toPx: (x: number, z: number) => [number, number], dpr: number, size: number, off = 0) {
    const fs = 6 * dpr; g.save(); g.font = `800 ${fs}px system-ui,"Noto Sans CJK SC",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const txt = (s: string, x: number, y: number, c: string) => { g.lineWidth = 1.5 * dpr; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
    // 电脑版小地图本来就在营地下方 13 单位处写小字倒计时（普通营地 ≤ 59 s、大型目标 ≤ 179 s 带底框，minimap.ts timerText）；手机上那行字太小：
    // 普通营地这里用大字写在同一位置盖住它（≤ 120 s，上限推断），大型目标（龙 / 男爵 / 先锋 / 虚空巢虫）保留电脑版带框的写法不重复画
    for (const c of W.jungle?.camps ?? []) {
      if (c.up || c.gone || c.nextAt == null || EPIC.has(c.def.kind)) continue; const left = Math.ceil(c.nextAt - W.time); if (left <= 0 || left > 120) continue;
      const [x, y] = toPx(c.def.position[0], c.def.position[1]); txt(String(left), x, y + off, '#f0f0f0');
    }
    g.restore();
  }
}
