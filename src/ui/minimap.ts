/** M5 小地图（峡谷 / 嚎哭深渊同一套）：原版底图 + 原版金色边框 + 原版小地图图标，画在一张 2D canvas 上作为 HUD 贴图。
 *  资源与尺寸：assets_riot/public/riot/minimap/minimap.json（tools/fetch/fetch_minimap.py + tools/convert/minimap_png.ts 从
 *  gameplay.lolminimap.bin MinimapData / lolminimap/uibase / map1x.bin MinimapBackgroundConfig 抽出；不进 git）。
 *  布局单位 = 原版 UI 单位（SourceResolution 1600×1200）：边框 310×311，内容区 283×283（偏移 15,14）。
 *  朝向：底图不翻转——LoL 世界坐标 x 向右、z 向上（蓝方/Order 基地在左下，红方/Chaos 在右上）；
 *  图标颜色按「相对阵营」：自己这边蓝、对面红（原版 mRelativeTeams），所以玩家在红方时右上角是蓝色图标。
 *  战争迷雾：fogCanvas 为与场景同一份 FoW 缓冲画成的 overlay 遮罩（M5.4）；仍保留 fogVisible 钩子。 */

export interface MmIconDef { image: string; size: number[]; scale: number }
export interface MmData { maps: Record<string, { image: string; x0: number; z0: number; x1: number; z1: number }>; layout: Record<string, { pos: number[]; size: number[]; uv?: number[] }>; icons: Record<string, MmIconDef> }
export type RGB = [number, number, number];
/** 相对阵营色：取自用户给的原版小地图截图里图标最亮处（README 说明） */
export const MM_ALLY: RGB = [54, 151, 184], MM_ENEMY: RGB = [182, 49, 50], MM_PLAYER: RGB = [236, 196, 84];
const FRAME = { w: 310, h: 311 }, CONTENT = { x: 15, y: 14, s: 283 };
const ICON_UNIT = 1; // 原版图标尺寸（mSize × 默认比例 mMinScale）直接按 UI 单位画

export interface MmState {
  T: number; playerTeam: number;
  structures: { x: number; z: number; kind: 'turret' | 'inhibitor' | 'nexus'; ally: boolean; alive: boolean; hpPct: number }[];
  camps: { x: number; z: number; icon: string; type?: string; up: boolean; nextAt: number | null; epic: boolean; gone?: boolean }[];
  minions: { x: number; z: number; ally: boolean }[];
  wards?: { x: number; z: number; ally: boolean; typ: 'yellow' | 'control' | 'blue'; hpPct: number }[];
  champions: { x: number; z: number; ally: boolean; player: boolean; icon: string; alive: boolean }[];
  /** A11（只峡谷）：阵亡的己方英雄 = 死亡点上画 champion_dead（minimap.json 里原版 Champion_Dead 图标；摆在死亡点是推测，原版摆法未核实）。没给 = 不画 */
  dead?: { x: number; z: number }[];
  frustum: [number, number][] | null;
}

export class Minimap {
  canvas = document.createElement('canvas'); ctx: CanvasRenderingContext2D;
  data: MmData | null = null; ready = false;
  private imgs = new Map<string, HTMLImageElement>(); private tinted = new Map<string, HTMLCanvasElement>(); private tintedBy = new Map<string, Map<RGB | null, HTMLCanvasElement>>(); private pu = 0; private pv = 0; private round = new Map<string, HTMLCanvasElement>();
  /** 屏幕上的位置（UI 像素）：边框左上角 + 缩放（UI 像素 / 原版 UI 单位） */
  x = 0; y = 0; k = 1; res = 2;
  /** M5.4：战争迷雾接口——返回某世界点对本方的可见度 0~1；null = 不画迷雾 */
  fogVisible: ((x: number, z: number) => number) | null = null;
  /** M5.4：与场景同一份 FoW + fogofwaroverlay 画好的遮罩 */
  fogCanvas: HTMLCanvasElement | null = null;
  constructor(public mapId: string, public base = '/riot/minimap/') { this.ctx = this.canvas.getContext('2d')!; }
  async load() {
    this.data = await (await fetch(this.base + 'minimap.json')).json();
    try { const f = new FontFace('BeaufortMM', 'url(/riot/fonts/beaufortforlol-bold.otf)'); await f.load(); document.fonts.add(f); } catch { /* 字体拿不到就用衬线体 */ }
    const urls = new Set<string>([this.data!.maps[this.mapId].image, 'frame.png', 'timerframe.png', ...Object.values(this.data!.icons).map(i => i.image)]);
    await Promise.all([...urls].map(u => this.img(this.base + u)));
    this.ready = true; return this;
  }
  img(url: string) {
    let im = this.imgs.get(url); if (im) return im.complete ? Promise.resolve(im) : new Promise<HTMLImageElement>(r => im!.addEventListener('load', () => r(im!), { once: true }));
    im = new Image(); this.imgs.set(url, im); const I = im;
    return new Promise<HTMLImageElement>(r => { I.onload = () => r(I); I.onerror = () => { console.warn('[minimap] 贴图拿不到', url); r(I); }; I.src = url; });
  }
  /** 布局：right/bottom 为边框右下角在 UI 中的位置，k = UI 像素 / 原版单位 */
  place(right: number, bottom: number, k: number, res = 2) {
    this.k = k; this.res = res; this.x = right - FRAME.w * k; this.y = bottom - FRAME.h * k;
    this.canvas.width = Math.round(FRAME.w * k * res); this.canvas.height = Math.round(FRAME.h * k * res);
  }
  get rect() { return { x: this.x, y: this.y, w: FRAME.w * this.k, h: FRAME.h * this.k }; }
  /** 内容区（底图）在 UI 中的位置 */
  get content() { return { x: this.x + CONTENT.x * this.k, y: this.y + CONTENT.y * this.k, s: CONTENT.s * this.k }; }
  private get M() { return this.data!.maps[this.mapId]; }
  /** 世界坐标 → 内容区内的原版单位坐标（0~283） */
  private w2c(x: number, z: number): [number, number] { const m = this.M; return [(x - m.x0) / (m.x1 - m.x0) * CONTENT.s, (1 - (z - m.z0) / (m.z1 - m.z0)) * CONTENT.s]; }
  /** r3_aram_alloc：draw 热路径用——同 w2c 的公式，结果写进 this.pu / this.pv，不建数组 */
  private pw(x: number, z: number) { const m = this.M; this.pu = (x - m.x0) / (m.x1 - m.x0) * CONTENT.s; this.pv = (1 - (z - m.z0) / (m.z1 - m.z0)) * CONTENT.s; }
  lolToUi(x: number, z: number): [number, number] { const [u, v] = this.w2c(x, z); const c = this.content; return [c.x + u * this.k, c.y + v * this.k]; }
  uiToLol(px: number, py: number): [number, number] { const m = this.M, c = this.content; const u = (px - c.x) / c.s, v = (py - c.y) / c.s; return [m.x0 + u * (m.x1 - m.x0), m.z0 + (1 - v) * (m.z1 - m.z0)]; }
  inside(px: number, py: number) { const c = this.content; return px >= c.x && px <= c.x + c.s && py >= c.y && py <= c.y + c.s; }

  /** 灰度图标 × 阵营色（原版图标是灰白底 + 黑描边，客户端按队伍上色）：最亮处对到目标色 */
  private tint(url: string, c: RGB | null) {
    // r3_aram_alloc：先按 (url, 颜色数组引用) 两级 Map 命中（MM_ALLY / MM_ENEMY / MM_PLAYER 是模块常量，icon() 每帧每个图标都走这里），
    // 命中就不拼 url + '|' + join(',') 字符串；未命中（首次 / 传了新数组）走原来的字符串键路径，所以颜色相同的不同数组仍共用同一张画布。
    let by = this.tintedBy.get(url); if (!by) { by = new Map(); this.tintedBy.set(url, by); }
    let t0 = by.get(c); if (t0) return t0;
    t0 = this.tintSlow(url, c); by.set(c, t0); return t0;
  }
  private tintSlow(url: string, c: RGB | null) {
    const key = url + '|' + (c ? c.join(',') : '-'); let t = this.tinted.get(key); if (t) return t;
    const im = this.imgs.get(this.base + url)!; t = document.createElement('canvas'); t.width = im.naturalWidth || 1; t.height = im.naturalHeight || 1;
    const g = t.getContext('2d')!;
    if (!c) g.drawImage(im, 0, 0);
    else {
      // 桌面性能：像素运算放在 CPU 画布上做（willReadFrequently：getImageData 不用等 GPU 回读），算完 putImageData 到 t，结果与原来逐像素相同
      const cpu = document.createElement('canvas'); cpu.width = t.width; cpu.height = t.height; const cg = cpu.getContext('2d', { willReadFrequently: true })!; cg.drawImage(im, 0, 0);
      const d = cg.getImageData(0, 0, t.width, t.height); const p = d.data; let mx = 1;
      for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) mx = Math.max(mx, (p[i] + p[i + 1] + p[i + 2]) / 3);
      for (let i = 0; i < p.length; i += 4) { const l = (p[i] + p[i + 1] + p[i + 2]) / 3 / mx; p[i] = Math.min(255, c[0] * l); p[i + 1] = Math.min(255, c[1] * l); p[i + 2] = Math.min(255, c[2] * l); }
      g.putImageData(d, 0, 0);
    }
    this.tinted.set(key, t); return t;
  }
  /** 英雄头像（Data Dragon 方形图标）裁成圆 */
  private portrait(url: string) {
    let t = this.round.get(url); if (t) return t;
    const im = this.imgs.get(url); if (!im) { void this.img(url); return null; } if (!im.complete || !im.naturalWidth) return null;
    t = document.createElement('canvas'); t.width = t.height = 96; const g = t.getContext('2d')!;
    g.beginPath(); g.arc(48, 48, 48, 0, Math.PI * 2); g.clip(); g.drawImage(im, -6, -6, 108, 108); // 方图四角留白裁掉一点，与原版圆头像取景接近
    this.round.set(url, t); return t;
  }
  private icon(name: string, u: number, v: number, c: RGB | null, mul = 1, alpha = 1) {
    const d = this.data!.icons[name]; if (!d) return 0; const s = d.size[0] * d.scale * ICON_UNIT * mul, s2 = (d.size[1] ?? d.size[0]) * d.scale * ICON_UNIT * mul;
    const g = this.ctx; g.globalAlpha = alpha; g.drawImage(this.tint(d.image, c), u - s / 2, v - s2 / 2, s, s2); g.globalAlpha = 1; return s;
  }
  private timerText(u: number, v: number, rem: number, imminent: boolean, frame: boolean) {
    const g = this.ctx; const s = Math.ceil(rem); const txt = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}`;
    if (frame) { const fr = this.imgs.get(this.base + 'timerframe.png')!; g.globalAlpha = 0.5; g.drawImage(fr, u - 16, v + 5, 32, 16); g.globalAlpha = 1; }
    g.font = `bold 9px "BeaufortMM", serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 2.2; g.strokeStyle = 'rgba(0,0,0,0.9)'; g.strokeText(txt, u, v + 13); g.fillStyle = imminent ? '#f0d36a' : '#e8e4d8'; g.fillText(txt, u, v + 13);
  }

  draw(st: MmState) {
    if (!this.ready) return; const g = this.ctx, k = this.k * this.res;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(k, 0, 0, k, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    // 内容区：底图（峡谷底图的墙体是透明的，衬原版 HUD 的深色底）
    g.save(); g.translate(CONTENT.x, CONTENT.y); g.beginPath(); g.rect(0, 0, CONTENT.s, CONTENT.s); g.clip();
    g.fillStyle = 'rgb(9,14,15)'; g.fillRect(0, 0, CONTENT.s, CONTENT.s);
    g.drawImage(this.imgs.get(this.base + this.M.image)!, 0, 0, CONTENT.s, CONTENT.s);
    if (this.fogCanvas) { g.imageSmoothingEnabled = true; g.drawImage(this.fogCanvas, 0, 0, CONTENT.s, CONTENT.s); }
    else if (this.fogVisible) {
      // 退路：按格采样 fogVisible（低频）。优先走 fogCanvas。
    }
    // 建筑：塔（按血量换 v2 塔图标的满/中/低）、水晶、枢纽
    for (const s of st.structures) {
      this.pw(s.x, s.z); const u = this.pu, v = this.pv; const c = s.ally ? MM_ALLY : MM_ENEMY;
      if (s.kind === 'turret') { if (!s.alive) continue; this.icon(s.hpPct > 0.66 ? 'turret' : s.hpPct > 0.33 ? 'turret_med' : 'turret_low', u, v, c); }
      else if (s.kind === 'inhibitor') this.icon('inhibitor', u, v, s.alive ? c : null, 1, s.alive ? 1 : 0.6); // 被摧毁：原版 #4 不带队伍色
      else if (s.alive) this.icon('nexus', u, v, c);
    }
    // 野怪营地：活着画营地图标；没刷 / 死了在倒计时窗口里画原版计时沙漏 + 秒数（MinimapTimerGroup：小营地 59/10 秒，史诗 179/30/10 秒）
    for (const cp of st.camps) {
      this.pw(cp.x, cp.z); const u = this.pu, v = this.pv;
      if (cp.up) { const nm = cp.icon === 'Dragon' && cp.type && this.data!.icons[cp.type] ? cp.type : cp.icon; this.icon(nm, u, v, null); continue; }
      if (cp.gone || cp.nextAt == null) continue; const rem = cp.nextAt - st.T; if (rem <= 0) continue;
      if (cp.epic) { if (rem > 179) continue; if (rem <= 30) this.icon(rem <= 10 ? 'timer_imminent_epic' : 'timer_soon_epic', u, v, null); this.timerText(u, v, rem, rem <= 10, true); }
      else { if (rem > 59) continue; this.icon(rem <= 10 ? 'timer_imminent' : 'timer_soon', u, v, null); this.timerText(u, v, rem, rem <= 10, false); }
    }
    for (const m of st.minions) { this.pw(m.x, m.z); this.icon('minion', this.pu, this.pv, m.ally ? MM_ALLY : MM_ENEMY); }
    // M5.4：原版守卫图标（预着色，不再套队伍色）。黄眼残血切 green_low（MinimapData {d016da57}）。
    if (st.wards) for (const w of st.wards) {
      this.pw(w.x, w.z); const u = this.pu, v = this.pv;
      let ic = 'ward_green';
      if (w.typ === 'control') ic = w.ally ? 'jammer' : 'jammer_enemy';
      else if (w.typ === 'blue') ic = w.ally ? 'ward_blue' : 'ward_green_enemy';
      else ic = w.ally ? (w.hpPct <= 1 / 3 ? 'ward_green_low' : 'ward_green') : 'ward_green_enemy';
      this.icon(ic, u, v, null);
    }
    // 当前镜头框（视锥在地面上的四边形，白线）
    if (st.frustum) { g.beginPath(); const fr = st.frustum; for (let i = 0; i < fr.length; i++) { this.pw(fr[i][0], fr[i][1]); if (i) g.lineTo(this.pu, this.pv); else g.moveTo(this.pu, this.pv); } g.closePath(); g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.stroke(); }
    if (st.dead) for (const d of st.dead) { this.pw(d.x, d.z); this.icon('champion_dead', this.pu, this.pv, null); } // A11
    // 英雄：圆头像 + 阵营色描边（原版 #0 mapcircle 80×0.33）；自己画在最上面、金色描边
    // r3_aram_alloc：原来 [...champions].filter(alive).sort(player 靠后)——稳定排序等价于「非自己按原序」再「自己」两遍，不建数组
    for (let pass = 0; pass < 2; pass++) for (let ci = 0; ci < st.champions.length; ci++) {
      const c = st.champions[ci]; if (!c.alive || Number(c.player) !== pass) continue;
      this.pw(c.x, c.z); const u = this.pu, v = this.pv; const D = this.icon('champion', u, v, c.player ? MM_PLAYER : c.ally ? MM_ALLY : MM_ENEMY, c.player ? 1.08 : 1);
      const pt = this.portrait(c.icon); const r = D / 2 - (c.player ? 2.0 : 1.6); if (pt) g.drawImage(pt, u - r, v - r, r * 2, r * 2);
    }
    g.restore();
    g.drawImage(this.imgs.get(this.base + 'frame.png')!, 0, 0, FRAME.w, FRAME.h);
  }
}
