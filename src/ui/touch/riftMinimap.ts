/**
 * gap/rift_hud：峡谷手机小地图改成「英雄联盟手游」样式（牵手发的真机截图 wr_minimap_ref.png 2796×1290，只作参考，不进 git；量值见
 * /workspace/share/aram3d/gaps/rift_hud/wildrift/COMPARE.md）。只在 #tc-root.map11 的手机 HUD 里用；src/ui/minimap.ts（电脑 / 大乱斗共用）不动。
 * 做法：不再拷贝电脑版小地图 canvas，而是在手机小地图 canvas 上自己画——
 *   底图重新调色（墙深灰、地面蓝灰、河道青、基地浅灰 / 深灰）+ 战争迷雾（沿用 Minimap.fogCanvas）；
 *   只有左上大圆角、其余直角（第 4 轮），外缘只描一圈很细的黑边（参考图实测约 2 设备像素 = 0.67 CSS px）；
 *   塔 / 水晶 / 野怪 / 小兵 / 守卫用程序画的矢量占位图标（没有手游图标素材；清单见 PLACEHOLDERS.md），英雄 = 圆头像 + 队伍色描边环；
 *   镜头框：用 host.screenOf（世界→屏幕）拟合单应矩阵再反投影屏幕四角（电脑版 cameraFootprint 在 gameApp 里，拿不到）。
 * 只读 World / Minimap。数值全部是参考图量出来的（CSS px，换算 3.282 设备像素 / CSS px），推断的地方在注释里标「推断」。
 */
import type { World, Unit } from '../../game/sim/world';
import type { Minimap } from '../minimap';
import { loadWRTrace, renderWRTrace, drawFogAffine, wrWorldToNormTo, perf, type WRTrace } from './riftMinimapWR';

/** 参考图量值（CSS px，截图 2796 宽 → 852 逻辑宽，÷3.282） */
export const WR = {
  border: 0.67, borderInLT: 0.17, borderColor: '#000',            // 黑边：实测 2~2.5 设备像素
  rTL: 24, rBR: 0, rOther: 0,                   // 第 4 轮：参考图只有左上大圆角（约 80 设备像素），其余三角直角
  ring: 1.1, ringAlly: '#2a9edf', ringEnemy: '#dc2725', // 头像环宽（推断）与颜色（取样中位数 (42,158,223) / (220,39,37)）
  champD: 12.2, playerD: 12.2, ringMe: '#26b518', // 头像环外径 40 设备像素；自己 = 绿环（取样 (38,181,24)、外径约 11~12 CSS）
  towerW: 8.6, towerH: 10.2,                    // 塔座 28×33 设备像素
  towerAlly: '#19384a', towerEnemy: '#3c1716',  // 第 9 轮：对照场景逐塔取样，塔身更暗：蓝 (25,56,74) / 红 (60,23,22)（原 (41,81,99) / (129,33,25)）
  towerCapAlly: '#4892db', towerCapEnemy: '#8b2e2e', plateAlly: '#4b86ad', plateEnemy: '#8a3a36', // 圆帽亮色 (72,146,219) / (139,46,46)；盾形牌描边（推断）
  tw: { ally: { cap: '#458dd4', brim: '#2f6697', rim: '#204a68', bar: '#3a6f92', inner: '#0a1a22', base: '#0d2a35', digit: '#cfdde8' }, enemy: { cap: '#872d2d', brim: '#6c2625', rim: '#3b1312', bar: '#7a2c2a', inner: '#0d0809', base: '#220a0a', digit: '#e8d6d6' } }, // 第 10 轮：塔各部分按参考 18 座塔逐点取样（中位数）
  plateAll: true, // 第 10 轮：参考图所有塔（含二塔 / 高地塔）都写「5」→ 全部写（第 4 轮德邦定的「只画外塔」被这一轮的「塔上的 5」替代；镀层真实数据等 gameplay1）
  nexusD: 11, inhD: 7,                          // 水晶 36 设备像素；兵营（参考图无独立图标）按 0.64 倍（推断）
  campOrange: '#de8113', campSmall: 2.9, campBuff: 3.4, campEpic: 4.4, campColor: '#e3a028', campAlpha: 0.85, // 第 4 轮：参考图营地是很小的橙黄菱形（约 8 设备像素）
  minionD: 2.8, minionAlly: '#0098df', minionEnemy: '#dc2725', // 第 9 轮：小兵点取样 (0,152,223)、宽 8~9 设备像素
  nexusAlly: '#1d86b2', nexusOffB: [0, 0.33], cryBow: 0, twBaseY: 5.55, cryRing: 3.45, cryDia: 2.35, towerOffB: [0.33, 0.33], /* 第 11 轮：蓝方半场描图网格有约 1 设备像素的误差（蓝方塔 / 水晶都偏左上），蓝方塔右挪 0.33、二塔 / 高地塔再下挪 0.33（外塔不下挪，参考里外塔偏上）CSS */ nexusOffR: [-0.33, 0], nexusEnemy: '#962a2a', wardAlly: '#2bb5cf', // 第 9 轮：水晶 / 守卫（眼睛图标）按参考取样（推断：参考水晶色受底图透出影响）
  minionDOld: 3, wall: [17, 17, 17], ground: [59, 62, 66], river: [64, 120, 130], baseLight: [179, 182, 186], baseDark: [72, 74, 78], // 第 4 轮取样中位数：墙 17、地面 (59,62,66)、河道 (77,143,155)、浅灰 (179,182,186)
};

const roundedPath = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number) => {
  g.beginPath(); g.moveTo(x + tl, y); g.lineTo(x + w - tr, y); g.arcTo(x + w, y, x + w, y + tr, tr); g.lineTo(x + w, y + h - br); g.arcTo(x + w, y + h, x + w - br, y + h, br);
  g.lineTo(x + bl, y + h); g.arcTo(x, y + h, x, y + h - bl, bl); g.lineTo(x, y + tl); g.arcTo(x, y, x + tl, y, tl); g.closePath();
};

/** r3_aram_alloc：小地图每帧热路径的零分配辅助（行为不变）。 */
const NO_CAMPS: never[] = [];
const PLATE_STR = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15'];
const plateStr = (n: number) => (Number.isInteger(n) && n >= 0 && n < 16 ? PLATE_STR[n] : String(n));
const anyAlive = (a: Unit[]) => { for (let i = 0; i < a.length; i++) if (a[i].alive) return true; return false; };
class Cat { a = ''; b = ''; v = ''; get(a: string, b: string) { if (a !== this.a || b !== this.b) { this.a = a; this.b = b; this.v = a + b; } return this.v; } } // 缓存 base+path 拼接，免每帧拼串
let dragonPetals: Path2D[] | null = null;
const getDragonPetals = () => dragonPetals ??= [new Path2D('M-0.4 3.5 C-2.6 -2 -5.4 -8 -5.2 -11.5 C-5 -15.6 4.4 -15.6 4.5 -11.5 C4.6 -8 1.8 -2 -0.4 3.5 Z'),
  new Path2D('M-11 -6.5 C-14.5 -2 -14 5.5 -9.5 9.5 L-3.3 13.6 C-4.2 8 -5.8 1.5 -8 -5.5 Q-9.5 -8.2 -11 -6.5 Z'), new Path2D('M10.4 -6.5 C13.9 -2 13.4 5.5 8.9 9.5 L2.7 13.6 C3.6 8 5.2 1.5 7.4 -5.5 Q8.9 -8.2 10.4 -6.5 Z')];

export class RiftMinimapView {
  // r3_aram_alloc：每帧状态放成员（原来 draw 里的 toPx / vis 闭包 + 每点返回的 [x,y] 元组都去掉）
  private px = 0; private py = 0; private no: [number, number] = [0, 0];
  private fWr: WRTrace | null = null; private fBw = 0; private fIsize = 0; private fSize = 0; private fM: Minimap | null = null; private fC: Minimap['content'] | null = null;
  private fogOn = false; private fW: World | null = null; private fP: Unit | null = null; private chBuf: Unit[] = [];
  private wk0 = NaN; private wk1 = NaN; private wk2 = NaN; private wallS = ''; private catBase = new Cat(); private catDead = new Cat();
  private fPts = new Float64Array(8); private fSu = new Float64Array(8); private fA = new Float64Array(64); private fBv = new Float64Array(8); private fH = new Float64Array(8); private fOut = new Float64Array(8);
  private tp(x: number, z: number) {
    if (this.fWr) { const o = this.no; wrWorldToNormTo(x, z, o); this.px = this.fBw + o[0] * this.fIsize; this.py = this.fBw + o[1] * this.fIsize; }
    else { const [uu, vv] = this.fM!.lolToUi(x, z); const c = this.fC!; this.px = (uu - c.x) / c.s * this.fSize; this.py = (vv - c.y) / c.s * this.fSize; }
  }
  private vis(x: Unit) { return x.team === this.fP!.team || !this.fogOn || this.fW!.isVisibleTo(x, this.fP!.team); }
  private wallStr() { const w = WR.wall; if (w[0] !== this.wk0 || w[1] !== this.wk1 || w[2] !== this.wk2) { this.wk0 = w[0]; this.wk1 = w[1]; this.wk2 = w[2]; this.wallS = 'rgb(' + w.join(',') + ')'; } return this.wallS; }
  private base: HTMLCanvasElement | null = null; private baseKey = ''; private baseWait = false;
  private portraits = new Map<string, HTMLImageElement | null>();
  private wr: WRTrace | null = null; private wrTried = false; private wrCanvas: HTMLCanvasElement | null = null; private wrWall: HTMLCanvasElement | null = null; private wrSize = 0;
  /** 手游描图底图：异步加载一次；失败 wr 保持 null → 用原来的调色底图 */
  wrActive() { return !!this.wr; }
  private ensureWR() { if (this.wrTried) return; this.wrTried = true; void loadWRTrace().then(t => { this.wr = t; this.wrCanvas = null; }); }
  /** 重新调色：按像素分类（透明 = 墙；偏蓝绿 = 河道；偏冷灰 = 基地；其余 = 地面），亮度只做小幅起伏 */
  private tone(im: HTMLImageElement) {
    const w = im.naturalWidth || 512, h = im.naturalHeight || 512; const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, w, h); const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], gg = p[i + 1], b = p[i + 2], a = p[i + 3] / 255; const px = (i / 4) % w, py = ((i / 4) / w) | 0; const L = (r + gg + b) / 3 / 150;
      let t: number[];
      if (b > r + 40 && gg > r + 50) t = WR.river.map(v => v * (0.85 + 0.35 * Math.min(1.2, L)));
      else if (gg >= r + 12 && Math.abs(b - gg) < 20 && r < 150) t = px < py ? WR.baseLight : WR.baseDark; // 基地：左下浅灰、右上深灰（蓝方在左下，推断）
      else t = WR.ground.map(v => v * (0.9 + 0.2 * Math.min(1.2, L)));
      p[i] = WR.wall[0] + (t[0] - WR.wall[0]) * a; p[i + 1] = WR.wall[1] + (t[1] - WR.wall[1]) * a; p[i + 2] = WR.wall[2] + (t[2] - WR.wall[2]) * a; p[i + 3] = 255;
    }
    g.putImageData(d, 0, 0); return c;
  }
  private ensureBase(M: Minimap) {
    const url = M.data ? this.catBase.get(M.base, M.data.maps[M.mapId].image) : ''; if (!url || this.baseKey === url || this.baseWait) return; this.baseWait = true;
    void M.img(url).then(im => { this.base = this.tone(im); this.baseKey = url; this.baseWait = false; });
  }
  /** integ1 T-MM1：原版 champion_dead 图标（minimap.json 的 icons.champion_dead，Minimap 已加载的同一张图） */
  private deadIcon(M: Minimap) { const d = M.data?.icons.champion_dead; return d ? this.portrait(M, this.catDead.get(M.base, d.image)) : null; }
  private portrait(M: Minimap, url: string) {
    if (!url) return null; if (this.portraits.has(url)) return this.portraits.get(url)!; this.portraits.set(url, null);
    void M.img(url).then(im => { if (im.complete && im.naturalWidth) this.portraits.set(url, im); }); return null;
  }
  private twCap(g: CanvasRenderingContext2D) { g.beginPath(); g.moveTo(-1.3, -2.95); g.lineTo(-1.25, -4.3); g.quadraticCurveTo(0, -5.9, 1.25, -4.3); g.lineTo(1.3, -2.95); g.closePath(); }
  private twBrim(g: CanvasRenderingContext2D) { g.beginPath(); g.rect(-3.2, -2.95, 6.4, 0.62); }
  private twShield(g: CanvasRenderingContext2D, e: number) { g.beginPath(); g.moveTo(-3.1 - e, -1.95 - e); g.lineTo(3.1 + e, -1.95 - e); g.lineTo(3.1 + e, 1.2); g.quadraticCurveTo(2.9 + e, 2.2 + e, 0, 3.05 + e); g.quadraticCurveTo(-2.9 - e, 2.2 + e, -3.1 - e, 1.2); g.closePath(); }
  private twBase(g: CanvasRenderingContext2D) { g.beginPath(); g.moveTo(-1.2, 3.45); g.lineTo(1.2, 3.45); g.lineTo(2.3, WR.twBaseY); g.lineTo(-2.3, WR.twBaseY); g.closePath(); }
  /** 塔（第 10 轮按参考图原尺寸逐像素重画，CSS px，相对塔心）：
   *  上 = 子弹形圆帽（亮队伍色）+ 一条横向帽檐；中 = 盾形牌（队伍色描边、暗色牌心、牌里写镀层数）；下 = 外撇底座；三块之间留黑缝，整体一圈黑描边。
   *  参考塔整体约 6.7 宽 × 10.4 高（原来 8.6 × 10.2），「5」字高约 2.8（原来 3.7）。 */
  private tower(g: CanvasRenderingContext2D, x: number, y: number, u: number, col: string, dim: number, plates?: string) {
    const ally = col === WR.towerAlly; const T = ally ? WR.tw.ally : WR.tw.enemy;
    g.save(); g.translate(x - 0.33 * u, y); g.scale(u, u); g.globalAlpha = dim; g.lineJoin = 'round'; // 18 座塔逐座平移拟合（rift_r10/shiftfit.py）中位数：我方比参考右 1、上下 0（3x 设备像素）→ 左移 0.33 CSS
    // 第 12 轮塔比例试验（塔元素，HUD 总数）：底座下沿 4.85→5.55 2796→2687（6.0 反而 2747）；帽更窄更高 2748 变差；盾 3.3/顶-2.15 2851 变差；盾半宽 3.1 2671（3.0 2704）→保留 5.55 + 3.1
    // 黑描边：参考的黑边比原来厚（逐档试 1.4 / 1.9 / 2.2 / 2.5 / 2.8 / 3.2：塔元素 4246→3900(1.4+偏移)→3204→3032→3052→3162→3376，HUD 总数 2.5 最低），线宽 2.5 = 每边约 1.25 CSS
    g.strokeStyle = '#05070a'; g.fillStyle = '#05070a'; g.lineWidth = 2.5;
    this.twCap(g); g.fill(); g.stroke(); this.twBrim(g); g.fill(); g.stroke(); this.twShield(g, 0); g.fill(); g.stroke(); this.twBase(g); g.fill(); g.stroke();
    g.fillStyle = T.cap; this.twCap(g); g.fill(); g.fillStyle = T.brim; this.twBrim(g); g.fill();
    g.fillStyle = T.rim; this.twShield(g, 0); g.fill(); g.fillStyle = T.inner; this.twShield(g, -0.62); g.fill();
        g.fillStyle = T.base; this.twBase(g); g.fill();
    if (plates !== undefined) { g.fillStyle = T.digit; g.font = '700 3.4px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(plates, 0.1, -0.2); }
    g.restore();
  }
  private cryShape(g: CanvasRenderingContext2D, b: number, lc: number, lr: number, bw2: number, e: number) { const q = b + e, c = q - 2 * bw2; g.beginPath(); g.moveTo(-q, -q); g.quadraticCurveTo(0, -c, q, -q); g.quadraticCurveTo(c, 0, q, q); g.quadraticCurveTo(0, c, -q, q); g.quadraticCurveTo(-c, 0, -q, -q); g.closePath(); /* 第 12 轮：参考四边中点向内凹（星形 / 枕形），凹 cryBow CSS */ for (let k = 0; k < 4; k++) { const cx = k === 0 || k === 3 ? -lc : lc, cy = k < 2 ? -lc : lc; g.moveTo(cx + lr + e, cy); g.arc(cx, cy, lr + e, 0, 6.2832); } }
  /** 水晶 / 兵营：参考图 = 队伍色四角凸起方块 + 黑色菱形环 + 队伍色菱形心（代码画） */
  private crystal(g: CanvasRenderingContext2D, x: number, y: number, d: number, u: number, col: string, alive: boolean) {
    g.save(); g.translate(x, y); g.globalAlpha = alive ? 1 : 0.5; const s = d * u; g.fillStyle = col; g.strokeStyle = '#06080a'; g.lineWidth = Math.max(1, s * 0.07);
    // 第 12 轮试验（水晶元素 1142→871）：方块半边 4.3→4.2、圆瓣 lc 3.7→3.6 / lr 1.15→1.35、黑外描边 0.45→0.85、黑环半径 3.25→3.45、菱形半对角 2.25→2.35；四边内凹（0.4 +120、0.15 +38）和外凸 0.15（−6）都没采用，边保持直线；
    // 第 10 轮：按参考原尺寸重画（CSS px）：方块半边 4.3、四角小圆瓣（半径 1.1，只外凸约 0.6）、外圈黑描边 0.45；
    // 中间改成黑色圆环（外半径 3.25）+ 队伍色菱形心（半对角 2.25）——参考的黑环是圆的；整体约 10 CSS 宽（原来约 11.2）。d 参数保留（兵营不再画）
    void s; g.scale(u, u); const b = 4.2, lc = 3.6, lr = 1.35, e0 = 0.85;
    const bw2 = WR.cryBow;
    g.fillStyle = '#06080a'; this.cryShape(g, b, lc, lr, bw2, e0); g.fill('nonzero'); const gg = g.createLinearGradient(0, -b, 0, b); const topA = col === '#1d86b2'; gg.addColorStop(0, topA ? '#2fa0cf' : '#a22a2a'); gg.addColorStop(1, topA ? '#15749a' : '#7a2222'); g.fillStyle = gg; this.cryShape(g, b, lc, lr, bw2, 0); g.fill('nonzero'); /* 第 11 轮：参考水晶上亮下暗 */
    g.beginPath(); g.arc(0, 0, WR.cryRing, 0, 6.2832); g.fillStyle = '#080a0d'; g.fill(); g.beginPath(); g.moveTo(0, -WR.cryDia); g.lineTo(WR.cryDia, 0); g.lineTo(0, WR.cryDia); g.lineTo(-WR.cryDia, 0); g.closePath(); g.fillStyle = col === '#1d86b2' ? '#1f98c4' : col; g.fill(); g.restore();
  }
  private camp(g: CanvasRenderingContext2D, x: number, y: number, kind: string, u: number) {
    // 第 4 轮：全部画成小橙黄菱形（参考图营地 ≈ 8 设备像素的小方块转 45°），大小按营地档位区分，略透明；河蟹用青色
    if (kind === 'blueBuff') { // 第 10 轮：参考蓝 buff（21×17 设备像素 ≈ 6.4×5.2 CSS）= 橙色 (222,129,19) 圆角方块，中间挖一个大圆洞（半径约 2.55，上下刚好开口、洞里是深色底）+ 橙色椭圆心
      // 第 11 轮：参考方块 19×16 设备像素 ≈ 6.3×5.35 CSS，上深下亮的橙渐变；洞是蓝灰色 (38,45,52) 不是棕色，半径 2.45
      g.save(); g.translate(x - 0.22 * u, y + 0.0 * u); g.scale(u, u); const gr = g.createLinearGradient(0, -2.7, 0, 2.7); gr.addColorStop(0, '#d8780f'); gr.addColorStop(1, '#f39a1c'); g.fillStyle = gr; roundedPath(g, -3.0, -2.68, 6.0, 5.35, 0.5, 0.5, 0.5, 0.5); g.fill();
      g.beginPath(); g.arc(0, 0, 2.45, 0, 6.2832); g.fillStyle = '#262e34'; g.fill(); g.beginPath(); g.ellipse(0, 0.05, 1.4, 1.1, 0, 0, 6.2832); g.fillStyle = WR.campOrange; g.fill(); g.restore(); return;
    }
    if (kind === 'dragon') { // 第 11 轮：参考小龙坑图标是「莲花」形——中间一片泪滴 + 左右两片弯瓣，三片之间是深青色 V 缝；整体约 23×26 设备像素（比原来的圆盘大一圈），坐标按设备像素量（1 CSS = 3 px）
      g.save(); g.translate(x - 0.22 * u, y + 0.0 * u); g.scale(u / 3, u / 3); g.lineJoin = 'round'; g.strokeStyle = 'rgba(16,30,34,.9)'; g.lineWidth = 1.6; g.fillStyle = '#949494';
      const petals = getDragonPetals();
      for (let i = 0; i < 3; i++) { const p = petals[i]; g.stroke(p); g.fill(p); } g.restore(); return;
    }
    g.save(); g.translate(x, y); g.globalAlpha = WR.campAlpha; g.globalAlpha = kind === 'small' ? 1 : WR.campAlpha; g.fillStyle = kind === 'crab' ? '#3fc0d0' : kind === 'small' ? WR.campOrange : WR.campColor; // 第 10 轮：小营地按参考 (200~222,123~129,19)、不透明、对角约 2.9 CSS
     g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 0.4 * u; g.rotate(Math.PI / 4);
    const s = (kind === 'small' || kind === 'crab' ? WR.campSmall : kind === 'buff' ? WR.campBuff : WR.campEpic) * u / Math.SQRT2; g.fillRect(-s / 2, -s / 2, s, s); g.strokeRect(-s / 2, -s / 2, s, s);
    g.restore();
  }
  /** 第 9 轮：守卫 = 青色眼睛图标（参考图约 25×15 设备像素 ≈ 7.6×4.6 CSS：杏仁形眼眶 + 圆瞳孔，中心深色） */
  private ward(g: CanvasRenderingContext2D, x: number, y: number, u: number, col: string) {
    const w = 3.8 * u, h = 2.3 * u; g.save(); g.translate(x, y); g.lineWidth = 0.75 * u; g.strokeStyle = col;
    g.beginPath(); g.moveTo(-w, 0); g.quadraticCurveTo(0, -h * 1.6, w, 0); g.quadraticCurveTo(0, h * 1.6, -w, 0); g.closePath(); g.fillStyle = 'rgba(10,30,36,.55)'; g.fill(); g.stroke();
    g.beginPath(); g.arc(0, 0, h * 0.62, 0, 6.2832); g.fillStyle = col; g.fill(); g.beginPath(); g.arc(0, 0, h * 0.28, 0, 6.2832); g.fillStyle = '#0b1d22'; g.fill(); g.restore();
  }
  private champ(g: CanvasRenderingContext2D, M: Minimap, x: number, y: number, c: Unit, ally: boolean, me: boolean, u: number, dirX: number, dirY: number) {
    const D = (me ? WR.playerD : WR.champD) * u, r = D / 2, rw = WR.ring * u; const col = me ? WR.ringMe : ally ? WR.ringAlly : WR.ringEnemy; const im = this.portrait(M, c.def?.dd.icon ?? '');
    g.save(); g.beginPath(); g.arc(x, y, r - rw * .5, 0, 6.2832); g.clip(); g.fillStyle = '#10161c'; g.fillRect(x - r, y - r, D, D);
    if (im) g.drawImage(im, x - r + rw * .6, y - r + rw * .6, D - rw * 1.2, D - rw * 1.2); g.restore();
    g.beginPath(); g.arc(x, y, r - rw * .5, 0, 6.2832); g.lineWidth = rw; g.strokeStyle = col; g.stroke();
    g.beginPath(); g.arc(x, y, r + 0.2 * u, 0, 6.2832); g.lineWidth = 0.6 * u; g.strokeStyle = 'rgba(0,0,0,.85)'; g.stroke();
    // 第 9 轮：参考图头像环外侧有一个同色小三角（朝向指示，推断 = 英雄面朝方向）；小地图上 x 向右、z 向上
    const L = Math.hypot(dirX, dirY) || 1; const dx = dirX / L, dy = dirY / L; const px = -dy, py = dx;
    const r0 = r + 0.1 * u, r1 = r + 2.0 * u, hw = 1.5 * u; g.beginPath(); g.moveTo(x + dx * r1, y + dy * r1); g.lineTo(x + dx * r0 + px * hw, y + dy * r0 + py * hw); g.lineTo(x + dx * r0 - px * hw, y + dy * r0 - py * hw); g.closePath(); g.fillStyle = col; g.fill();
  }
  /** 镜头框：用 screenOf（世界→屏幕）在玩家附近取 4 点拟合单应，再把屏幕四角反投影到地面（推断：screenOf 返回 CSS px、与 innerWidth/Height 同系） */
  private frustum(P: Unit, screenOf: (x: number, z: number) => { x: number; y: number }): boolean {
    const o = 1200, pts = this.fPts, su = this.fSu, A = this.fA, bv = this.fBv, h = this.fH;
    pts[0] = P.x - o; pts[1] = P.z - o; pts[2] = P.x + o; pts[3] = P.z - o; pts[4] = P.x + o; pts[5] = P.z + o; pts[6] = P.x - o; pts[7] = P.z + o;
    for (let i = 0; i < 4; i++) { const q = screenOf(pts[2 * i], pts[2 * i + 1]); su[2 * i] = q.x; su[2 * i + 1] = q.y; }
    for (let i = 0; i < 8; i++) if (!isFinite(su[i])) return false;
    // 解 8 元线性方程（屏幕 = H·世界）；A 为 8×8 行主序
    A.fill(0);
    for (let i = 0; i < 4; i++) { const x = pts[2 * i], z = pts[2 * i + 1], u = su[2 * i], v = su[2 * i + 1]; let r = 16 * i;
      A[r] = x; A[r + 1] = z; A[r + 2] = 1; A[r + 6] = -u * x; A[r + 7] = -u * z; bv[2 * i] = u;
      r += 8; A[r + 3] = x; A[r + 4] = z; A[r + 5] = 1; A[r + 6] = -v * x; A[r + 7] = -v * z; bv[2 * i + 1] = v; }
    const n = 8; for (let i = 0; i < n; i++) { let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r * 8 + i]) > Math.abs(A[m * 8 + i])) m = r;
      if (m !== i) { for (let c = 0; c < n; c++) { const t = A[i * 8 + c]; A[i * 8 + c] = A[m * 8 + c]; A[m * 8 + c] = t; } const tb = bv[i]; bv[i] = bv[m]; bv[m] = tb; }
      if (Math.abs(A[i * 8 + i]) < 1e-12) return false;
      for (let r = i + 1; r < n; r++) { const f = A[r * 8 + i] / A[i * 8 + i]; for (let c = i; c < n; c++) A[r * 8 + c] -= f * A[i * 8 + c]; bv[r] -= f * bv[i]; } }
    h.fill(0); for (let i = n - 1; i >= 0; i--) { let t = bv[i]; for (let c = i + 1; c < n; c++) t -= A[i * 8 + c] * h[c]; h[i] = t / A[i * 8 + i]; }
    const a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], gg = h[6], hh = h[7]; const det = a * (e - f * hh) - b * (d - f * gg) + c * (d * hh - e * gg); if (Math.abs(det) < 1e-18) return false;
    // 逆：世界 = H⁻¹·屏幕（齐次）；H = [a,b,c,d,e,f,gg,hh,1]
    const i0 = e - f * hh, i1 = c * hh - b, i2 = b * f - c * e, i3 = f * gg - d, i4 = a - c * gg, i5 = c * d - a * f, i6 = d * hh - e * gg, i7 = b * gg - a * hh, i8 = a * e - b * d;
    const vw = window.innerWidth, vh = window.innerHeight; const out = this.fOut;
    for (let k = 0; k < 4; k++) { const sx = k === 1 || k === 2 ? vw : 0, sy = k >= 2 ? vh : 0; const X = i0 * sx + i1 * sy + i2, Z = i3 * sx + i4 * sy + i5, Wd = i6 * sx + i7 * sy + i8; if (Math.abs(Wd) < 1e-12) return false; out[2 * k] = X / Wd; out[2 * k + 1] = Z / Wd; }
    return true;
  }
  /** 画一帧：g = mmC 的 2D 上下文；size = 画布边长（像素）；u = 画布像素 / CSS px */
  draw(g: CanvasRenderingContext2D, M: Minimap, W: World, P: Unit, size: number, u: number, screenOf?: (x: number, z: number) => { x: number; y: number }) {
    const __t0 = performance.now();
    this.ensureBase(M); this.ensureWR(); const c = M.content; if (!M.ready || !c.s) return;
    const bw = WR.border * u; const isize = size - 2 * bw; // 内框（描边内侧），描图数据归一化坐标以它为准
    const wr = this.wr;
    this.fWr = wr; this.fBw = bw; this.fIsize = isize; this.fSize = size; this.fM = M; this.fC = c; // r3_aram_alloc：toPx 闭包 → this.tp（结果写 this.px / this.py）
    g.clearRect(0, 0, size, size); g.save(); roundedPath(g, 0, 0, size, size, WR.rTL * u, WR.rOther * u, WR.rBR * u, WR.rOther * u); g.clip();
    g.fillStyle = this.wallStr(); g.fillRect(0, 0, size, size); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    if (wr) {
      if (!this.wrCanvas || this.wrSize !== Math.round(isize)) { this.wrCanvas = renderWRTrace(wr, isize, 'rest'); this.wrWall = renderWRTrace(wr, isize, 'wall'); this.wrSize = Math.round(isize); }
      g.drawImage(this.wrCanvas, bw, bw, isize, isize);
      if (M.fogCanvas) drawFogAffine(g, M.fogCanvas, bw, bw, isize);
      if (this.wrWall) g.drawImage(this.wrWall, bw, bw, isize, isize); // 第 9 轮：墙在迷雾之后画
    } else { if (this.base) g.drawImage(this.base, 0, 0, size, size); if (M.fogCanvas) g.drawImage(M.fogCanvas, 0, 0, size, size); }
    this.fogOn = !!M.fogCanvas; this.fW = W; this.fP = P;
    // 建筑
    for (const s of W.units) {
      if (!s.isStructure || s.sub === 'shrine') continue; this.tp(s.x, s.z); const x = this.px, y = this.py; const ally = s.team === P.team; const col = ally ? WR.towerAlly : WR.towerEnemy; const ringCol = ally ? WR.ringAlly : WR.ringEnemy;
      if (s.kind === 'turret') { if (!s.alive || s.sub === 'nexus') continue; /* 第 9 轮：参考图基地里只有 3 座高地塔 + 水晶，没有门牙塔图标（推断：手游小地图不画门牙塔） */ const hp = s.hp / s.maxHp; this.tower(g, x + (s.team === 100 ? WR.towerOffB[0] * u : 0), y + (s.team === 100 && s.sub !== 'outer' ? WR.towerOffB[1] * u : 0), u, col, hp > 0.66 ? 1 : hp > 0.33 ? 0.82 : 0.65, (s.sub === 'outer' || s.sub === 'inner' || s.sub === 'inhibitor') && s.ai?.plates !== undefined && s.ai.plates > 0 ? plateStr(s.ai.plates) : undefined); } // integ1（MINIMAP_PLATES_NOTE，德邦定）：外塔(outer) / 内塔(inner) / 高地塔(inhibitor) 写剩余镀层块数 u.ai.plates（gameplay1 plating.ts），0 块不写；门牙塔上面已跳过 // 德邦第 4 轮后定：护盾「5」只画外塔（gameplay1 plating.ts：u.kind === 'turret' && u.sub === 'outer'），内塔 / 高地塔 / 门牙塔不画；镀层真实数据等 gameplay1 合入
      else if (s.kind === 'inhibitor') continue; // 第 9 轮：参考图没有兵营水晶图标（推断：手游小地图不画兵营水晶）
      else if (s.alive) this.crystal(g, x + (s.team === 100 ? 0 : WR.nexusOffR[0] * u), y + (s.team === 100 ? WR.nexusOffB[1] * u : WR.nexusOffR[1] * u), WR.nexusD, u, ally ? WR.nexusAlly : WR.nexusEnemy, true); /* 第 11 轮：描图网格在水晶处有约 1 设备像素的误差，按参考对位：蓝方水晶下移 0.33、红方左移 0.33（CSS） */
    }
    // 野怪营地：只画营地图标（活着 / 没刷新 / 被清都画；牵手定去掉倒计时数字，riftStatus.drawMinimap 在峡谷手机不再叠加）
    for (const cp of W.jungle?.camps ?? NO_CAMPS) { if (cp.gone) continue; if ((cp.def.kind === 'baron' || cp.def.kind === 'herald' || cp.def.kind === 'horde' || cp.def.kind === 'atakhan') && !(cp.up && anyAlive(cp.units))) continue; /* 第 11 轮（德邦定）：男爵 / 峡谷先锋 / 虚空巢虫这类只在刷出来时存在的史诗怪，没刷新或被清掉就不显示图标；小龙坑和普通野怪营地照旧一直画 */ /* 牵手：营地不写倒计时，只显示营地图标 → 没刷新 / 被清的营地也画图标（gone = 先锋 / 虚空巢虫已离开） */ this.tp(cp.def.position[0], cp.def.position[1]); const x = this.px, y = this.py; this.camp(g, x, y, cp.def.kind === 'small' ? 'small' : cp.def.kind === 'buff' ? (cp.def.key === 'blue' ? 'blueBuff' : 'small') : cp.def.kind === 'crab' ? 'crab' : cp.def.kind === 'dragon' ? 'dragon' : 'epic', u); } // 第 9 轮：参考图蓝 buff = 橙色方块图标，红 buff 和小野怪一样是小菱形
    // 小兵 / 守卫
    for (const m of W.units) {
      if (m.kind === 'minion' && m.alive && this.vis(m)) { this.tp(m.x, m.z); const x = this.px, y = this.py; g.fillStyle = m.team === P.team ? WR.minionAlly : WR.minionEnemy; g.beginPath(); g.arc(x, y, WR.minionD * u / 2, 0, 6.2832); g.fill(); } // 第 9 轮：参考图小兵点约 9 设备像素、纯色无描边
      else if (m.kind === 'ward' && m.alive && this.vis(m)) { this.tp(m.x, m.z); const x = this.px, y = this.py; this.ward(g, x, y, u, m.team === P.team ? WR.wardAlly : '#e05a5a'); }
    }
    // 镜头框
    if (screenOf && this.frustum(P, screenOf)) { const fr = this.fOut; g.beginPath(); for (let k = 0; k < 4; k++) { this.tp(fr[2 * k], fr[2 * k + 1]); k ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py); } g.closePath(); g.lineWidth = 0.8 * u; g.strokeStyle = 'rgba(255,255,255,.85)'; g.stroke(); }
    // integ1 T-MM1：补回 A11 阵亡图标（minimap.ts 同款：己方阵亡英雄停在死亡点画 champion_dead，直到复活；摆在死亡点是推测，原版摆法未核实）。
    // 尺寸按原版两个图标的比例：champion_dead 106×0.30 / mapcircle 80×0.33 ≈ 1.20 倍头像环外径（推断：手游参考图里没有阵亡图标可量）
    const deadIm = this.deadIcon(M);
    if (deadIm) { const D = WR.champD * u * (106 * 0.3) / (80 * 0.33); for (const x of W.units) if (x.kind === 'champion' && !x.alive && x.team === P.team) { this.tp(x.x, x.z); const px = this.px, py = this.py; g.drawImage(deadIm, px - D / 2, py - D / 2, D, D); } }
    // 英雄：自己最后画
    const ch = this.chBuf; ch.length = 0; let meU: Unit | null = null; { const us = W.units; for (let i = 0; i < us.length; i++) { const x = us[i]; if (x.kind === 'champion' && x.alive && this.vis(x)) { if (x === P) meU = x; else ch.push(x); } } } if (meU) ch.push(meU); // 原 filter + sort(自己最后)：稳定排序 → 其他英雄原序、自己放末尾
    for (const x of ch) {
      this.tp(x.x, x.z); const px = this.px, py = this.py;
      // 第 11 轮：朝向小三角的方向 = 把「英雄面朝的世界方向」(x = sin face、z = cos face，和模型 / 技能 / 移动同一个 face) 沿小地图的世界→画布映射送过去再取差，而不是直接当 (sin, −cos) 画：小地图底图相对世界轴有约 8°~9.5° 的旋转（WR_AFFINE），直接画会偏
      this.tp(x.x + Math.sin(x.face) * 200, x.z + Math.cos(x.face) * 200); const qx = this.px, qy = this.py;
      this.champ(g, M, px, py, x, x.team === P.team, x === P, u, qx - px, qy - py);
    }
    g.restore();
    // 黑边（描在圆角路径内缘）
    g.save(); roundedPath(g, bw / 2, bw / 2, size - bw, size - bw, WR.rTL * u, WR.rOther * u, WR.rBR * u, WR.rOther * u); g.lineWidth = bw; g.strokeStyle = WR.borderColor; g.stroke(); g.restore();
    // 第 11 轮：左 / 上黑边参考是 1.0 CSS、我们 0.67——只在框内侧（描边内缘）再描一圈 borderInLT 宽的线，用剪裁只保留左 / 上两条边的那段，右 / 下已经是 1.0 不动；颜色取参考略偏蓝 (8,11,14)
    if (WR.borderInLT > 0) { const e = WR.borderInLT * u; g.save(); g.beginPath(); g.rect(0, 0, bw + e + 0.5, size); g.rect(0, 0, size, bw + e + 0.5); g.clip(); roundedPath(g, bw + e / 2, bw + e / 2, size - 2 * bw - e, size - 2 * bw - e, Math.max(0, WR.rTL * u - bw), Math.max(0, WR.rOther * u - bw), Math.max(0, WR.rBR * u - bw), Math.max(0, WR.rOther * u - bw)); g.lineWidth = e; g.strokeStyle = 'rgb(8,11,14)'; g.stroke(); g.restore(); }
    { const P = perf(); if (P) P.frame.push(performance.now() - __t0); }
  }
}
