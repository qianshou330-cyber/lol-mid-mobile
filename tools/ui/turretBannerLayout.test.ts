// r3 turret_banner：峡谷触屏摧塔横幅位置离线测试（node，不开浏览器）。
// 在几种典型尺寸（含刘海安全区）下算：横幅矩形（含上方光翼 -9px、下方外辉 +2px）与顶部 HUD 各块矩形
//（比分栏、比分栏下 FPS 行、队友头像行、敌方死亡小头像行、顶部中间目标信息栏），断言不相交且横幅整体在这些块下方。
// 顶部 HUD 矩形直接调用真 MobileHud / RiftTopHud 的 layout 读 rects（最小 DOM mock），不复用被测公式。
// 运行：npx tsx tools/ui/turretBannerLayout.test.ts [riftAnnounce.ts 路径]   —— 可指向修前版本出前后对比
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------- 最小 DOM mock ----------
const mkEl = (depth = 0): any => {
  const e: any = { style: { setProperty(k: string, v: string) { (this as any)[k] = v; } }, dataset: {}, children: [] as any[], classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c: any) { e.children.push(c); return c; }, querySelector: () => mkEl(depth + 1), addEventListener() {}, setAttribute() {}, getContext: () => null, clientWidth: 100,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }), remove() {} };
  if (depth < 2) { e.firstChild = mkEl(depth + 1); e.lastChild = mkEl(depth + 1); } return e;
};
(globalThis as any).document = { createElement: () => mkEl(), createElementNS: () => mkEl(), getElementById: () => null, head: mkEl(), body: mkEl(), documentElement: mkEl(), fonts: { add() {} } };
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 2, innerWidth: 852, innerHeight: 393 };
(globalThis as any).location ??= { search: '' };
(globalThis as any).navigator ??= {};
(globalThis as any).Image = class { set src(_v: string) {} };

const file = path.resolve(process.argv[2] ?? 'src/ui/touch/riftAnnounce.ts');
const RA: any = await import(pathToFileURL(file).href);
const MH: any = await import('../../src/ui/touch/mobileHud');
const TH: any = await import('../../src/ui/touch/riftTopHud');
const fixed = typeof RA.turretBannerTop === 'function';

const BAN_H = 38, WING_UP = 9, GLOW_DOWN = 2, BAN_W = 362; // 横幅高 38（CSS）；光翼 top:-9；底部外辉 bottom:-6 高 8 → 到 +2；宽 ≈362（r7 录屏 960×540 实测 x 300..661，含两侧光翼）
type R = [number, number, number, number]; // x, y, w, h
const inter = (a: R, b: R) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

function hudRects(W: number, H: number, s: { l: number; r: number; t: number; b: number }) {
  const root = mkEl(); root.classList = { ...root.classList, contains: (c: string) => c === 'map11' || c === 'rift' };
  const host: any = new Proxy({}, { get: () => () => false });
  const mh = new MH.MobileHud(root, host, () => {});
  mh.layout(W, H, s, Math.min(H, W * 0.5));
  const top = new TH.RiftTopHud(mkEl(), { signal() {}, menu() {} }, () => {});
  top.layout(W, H, s, Math.min(W / 852, H / 393));
  const R = mh.rects, out: Record<string, R> = {};
  if (R.score) out['比分栏'] = R.score;
  if (R.team) out['队友头像行'] = R.team;
  // 比分栏下 FPS 行（riftStatus.layout）：top = y + h + 1，height = fs + 4
  if (R.score) { const fm = Math.max(12, Math.round(11 * MH.arcScale(W, H).ks)); const fs = Math.max(12, fm); out['FPS行'] = [R.score[0] - 60, R.score[1] + R.score[3] + 1, R.score[2] + 60, fs + 4]; }
  // 敌方死亡小头像行：从 ehLay 读不到，按公式（mobileHud：y = ht + hr + 27k − er，半径 er = 0.85hr）——这里用队友行推出
  if (top.rects.topPanel) out['顶部中间目标栏'] = top.rects.topPanel;
  if (top.rects.topStats) out['顶部中间属性行'] = top.rects.topStats;
  return { out, mh };
}

const sizes: [number, number, string][] = [[852, 393, '参考尺寸'], [960, 540, 'r7 录屏 16:9'], [1280, 720, '720p'], [1920, 1080, '1080p'], [2532, 1170, 'iPhone 横屏'], [667, 375, '窄横屏'], [1170, 2532, '竖屏（游戏提示横屏，仍检查）']];
const safes = [{ l: 0, r: 0, t: 0, b: 0 }, { l: 59, r: 59, t: 0, b: 21 }, { l: 0, r: 0, t: 47, b: 34 }];
let fail = 0, n = 0;
const rows: string[] = [];
for (const [W, H, name] of sizes) for (const s of safes) {
  const top = fixed ? RA.turretBannerTop(W, H, s) : 79 + s.t;
  const ban: R = [W / 2 - BAN_W / 2, top - WING_UP, BAN_W, WING_UP + BAN_H + GLOW_DOWN];
  const { out, mh } = hudRects(W, H, s);
  // 敌方死亡行底边：队友行 rect = [hx0, ht, w, 2hr+1+hb] → 反推
  if (mh.rects.team) {
    const k = MH.arcScale(W, H).ks; const hr = 8.2; const er = hr * 0.85; const [, ht] = mh.rects.team;
    const ebot = ht + hr + 27 * k + er; const [hx0, , tw] = mh.rects.team;
    out['敌方死亡头像行'] = [hx0, ht + hr + 27 * k - er, tw, 2 * er];
    void ebot;
  }
  const probs: string[] = [];
  for (const [k, r] of Object.entries(out)) {
    n++;
    if (inter(ban, r)) { probs.push(`与${k}相交`); fail++; }
    if (ban[1] < r[1] + r[3]) { probs.push(`不在${k}下方`); fail++; } // 不论横向是否重叠，横幅（含光翼）顶边都要低于该块底边
  }
  rows.push(`${W}×${H} ${name} 安全区 l${s.l}/t${s.t}：横幅顶边 ${top.toFixed(1)}（${(top / H).toFixed(3)} 屏高），含光翼 ${(top - WING_UP).toFixed(1)}；HUD 底边 ` +
    Object.entries(out).map(([k, r]) => `${k} ${(r[1] + r[3]).toFixed(1)}`).join('，') + `；${probs.length ? 'FAIL ' + probs.join('/') : 'PASS'}`);
}
console.log(rows.join('\n'));
console.log(`版本：${fixed ? '修后（turretBannerTop）' : '修前（固定 79px）'}；断言 ${n} 项，失败 ${fail}`);
console.log(fail ? 'FAIL' : 'ALL PASS');
process.exit(fail ? 1 : 0);
