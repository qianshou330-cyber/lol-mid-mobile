/**
 * gap/wr_ui polish4：海克斯金青 Lottie 动效数据（标准 Lottie / Bodymovin 5.7 JSON，程序生成，无外部素材）。
 * 配色只用 海克斯金 #d9b771 + 青蓝 #38c6f4 + 象牙白高光 #fff4dc（+ 深金 #a07a36 做底）。30fps。
 *   reveal    获得物品揭晓：中心光晕 + 金 / 青双环扩散 + 12 星环旋转 + 星光爆发（1.8s）
 *   claim     任务领奖：金环描边 → 象牙白打钩 → 青环冲击 + 星光爆发（1.6s）
 *   chestIdle 积分宝箱可领取：呼吸光环 + 8 点星环慢转 + 3 颗闪烁星（2s 循环，可无缝 loop）
 *   chestOpen 点击开箱：白金闪光 + 8 道金青光束 + 双环冲击 + 16 粒星尘四散（1.8s）
 */
type V = number | number[];
type C4 = [number, number, number, number];
const GOLD: C4 = [0.851, 0.718, 0.443, 1], CYAN: C4 = [0.22, 0.776, 0.957, 1], IVORY: C4 = [1, 0.957, 0.863, 1], DEEP: C4 = [0.627, 0.478, 0.212, 1];
const st = (k: V | object) => ({ a: 0, k });
const EO = { i: { x: [0.22], y: [1] }, o: { x: [0.33], y: [0] } };
const EIO = { i: { x: [0.45], y: [1] }, o: { x: [0.55], y: [0] } };
/** 关键帧：[帧, 值][]，最后一帧不带缓动 */
const kf = (k: [number, V][], e = EO) => ({ a: 1, k: k.map(([t, s], i) => (i < k.length - 1 ? { t, s: Array.isArray(s) ? s : [s], ...e } : { t, s: Array.isArray(s) ? s : [s] })) });
const tr = () => ({ ty: 'tr', p: st([0, 0]), a: st([0, 0]), s: st([100, 100]), r: st(0), o: st(100) });
const ell = (d: number, p: [number, number] = [0, 0]) => ({ ty: 'el', p: st(p), s: st([d, d]) });
const stroke = (c: C4, w: number, op = 100) => ({ ty: 'st', c: st(c), o: st(op), w: st(w), lc: 2, lj: 2 });
const fill = (c: C4, op = 100) => ({ ty: 'fl', c: st(c), o: st(op), r: 1 });
/** 径向渐变填充（中心实、边缘透明） */
const glowFill = (c: C4, r: number, mid = 0.4) => ({ ty: 'gf', o: st(100), r: 1, t: 2, s: st([0, 0]), e: st([r, 0]), h: st(0), a: st(0), g: { p: 3, k: st([0, ...c.slice(0, 3), mid, ...c.slice(0, 3), 1, ...c.slice(0, 3), 0, 1, mid, 0.45, 1, 0]) } });
const path = (v: number[][], c = true) => ({ ty: 'sh', ks: st({ i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), v, c }) });
/** 四芒星（R 外半径，r 内半径），可平移 */
const star = (R: number, r: number, dx = 0, dy = 0) => path([[0, -R], [r, -r], [R, 0], [r, r], [0, R], [-r, r], [-R, 0], [-r, -r]].map(([x, y]) => [x + dx, y + dy]));
const gr = (...it: any[]) => ({ ty: 'gr', it: [...it, tr()] });
let IND = 0;
function layer(W: number, H: number, nm: string, shapes: any[], ks: { o?: any; r?: any; p?: any; s?: any }, ip: number, op: number) {
  return { ddd: 0, ind: ++IND, ty: 4, nm, sr: 1, ks: { o: ks.o ?? st(100), r: ks.r ?? st(0), p: ks.p ?? st([W / 2, H / 2, 0]), a: st([0, 0, 0]), s: ks.s ?? st([100, 100, 100]) }, ao: 0, shapes, ip, op, st: 0, bm: 0 };
}
const comp = (nm: string, W: number, H: number, op: number, layers: any[]) => ({ v: '5.7.4', fr: 30, ip: 0, op, w: W, h: H, nm, ddd: 0, assets: [], layers });
const S3 = (v: number) => [v, v, 100];
/** 确定性伪随机 */
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** 星光爆发粒子：n 粒，从中心飞到半径 d0–d1，t0 起飞、t1 消失 */
function burst(W: number, H: number, n: number, d0: number, d1: number, t0: number, t1: number, seed: number, size = 7) {
  const R = rng(seed); const out: any[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.5, d = d0 + (d1 - d0) * R(), s0 = t0 + Math.round(R() * 3), e = t1 - Math.round(R() * 8);
    const c = [GOLD, IVORY, CYAN][i % 3], sz = size * (0.6 + R() * 0.7);
    const p0 = [W / 2, H / 2, 0], p1 = [W / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d, 0];
    out.push(layer(W, H, 'spark' + i, [gr(star(sz, sz * 0.22), fill(c))], {
      p: kf([[s0, p0], [e, p1]]), s: kf([[s0, S3(0)], [s0 + 5, S3(120)], [e, S3(35)]]), o: kf([[s0, 0], [s0 + 2, 100], [e - 6, 90], [e, 0]]), r: kf([[s0, 0], [e, (R() > 0.5 ? 1 : -1) * 90]]),
    }, s0, e + 1));
  }
  return out;
}
const ring = (W: number, H: number, nm: string, c: C4, w: number, t0: number, t1: number, s0: number, s1: number, op0 = 100) =>
  layer(W, H, nm, [gr(ell(100), stroke(c, w))], { s: kf([[t0, S3(s0)], [t1, S3(s1)]]), o: kf([[t0, op0], [t1, 0]]) }, t0, t1 + 1);

export function reveal() {
  IND = 0; const W = 200, H = 200, OP = 54;
  const starRing = gr(...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return star(i % 2 ? 4 : 6.5, i % 2 ? 1 : 1.4, Math.cos(a) * 72, Math.sin(a) * 72); }), fill(GOLD));
  const dots = gr(...Array.from({ length: 12 }, (_, i) => { const a = ((i + 0.5) / 12) * Math.PI * 2; return ell(3, [Math.cos(a) * 72, Math.sin(a) * 72]); }), fill(CYAN));
  return comp('wr_reveal', W, H, OP, [
    layer(W, H, 'core', [gr(star(46, 5), fill(IVORY))], { s: kf([[0, S3(0)], [8, S3(115)], [24, S3(0)]]), r: kf([[0, 0], [24, 45]]) }, 0, 25),
    ...burst(W, H, 12, 58, 92, 3, 46, 7, 8),
    layer(W, H, 'starRing', [starRing, dots], { r: kf([[0, -20], [OP, 50]], EIO), s: kf([[0, S3(55)], [14, S3(100)]]), o: kf([[0, 0], [8, 100], [36, 100], [OP, 0]]) }, 0, OP),
    ring(W, H, 'ringG', GOLD, 3, 2, 26, 25, 170), ring(W, H, 'ringC', CYAN, 2, 7, 33, 25, 190, 90),
    layer(W, H, 'glowC', [gr(ell(120), glowFill(CYAN, 60, 0.3))], { s: kf([[0, S3(20)], [12, S3(120)], [OP, S3(95)]]), o: kf([[0, 0], [6, 70], [OP, 0]]) }, 0, OP),
    layer(W, H, 'glowG', [gr(ell(200), glowFill(GOLD, 100, 0.35))], { s: kf([[0, S3(15)], [10, S3(105)], [OP, S3(90)]]), o: kf([[0, 0], [6, 90], [OP, 0]]) }, 0, OP),
  ]);
}
export function claim() {
  IND = 0; const W = 160, H = 160, OP = 48;
  const trimE = (a: number, b: number) => ({ ty: 'tm', s: st(0), e: kf([[a, 0], [b, 100]]), o: st(0), m: 1 });
  const chk = [[-24, 1], [-8, 17], [25, -17]];
  return comp('wr_claim', W, H, OP, [
    layer(W, H, 'check', [gr(path(chk, false), trimE(8, 20), stroke(IVORY, 8))], { s: kf([[8, S3(80)], [20, S3(110)], [26, S3(100)]]), o: kf([[38, 100], [OP, 0]]) }, 8, OP),
    layer(W, H, 'checkU', [gr(path(chk, false), trimE(8, 20), stroke(DEEP, 13, 90))], { s: kf([[8, S3(80)], [20, S3(110)], [26, S3(100)]]), o: kf([[38, 100], [OP, 0]]) }, 8, OP),
    ...burst(W, H, 10, 44, 68, 16, 46, 23, 6.5),
    layer(W, H, 'circle', [gr(ell(78), trimE(0, 12), stroke(GOLD, 4))], { r: st(-90), s: kf([[0, S3(85)], [12, S3(100)], [20, S3(106)], [26, S3(100)]]), o: kf([[36, 100], [OP, 0]]) }, 0, OP),
    layer(W, H, 'disc', [gr(ell(70), fill([0.05, 0.12, 0.2, 1], 70))], { s: kf([[0, S3(60)], [12, S3(100)]]), o: kf([[0, 0], [6, 100], [36, 100], [OP, 0]]) }, 0, OP),
    ring(W, H, 'ringC', CYAN, 3, 16, 36, 70, 175), ring(W, H, 'ringG', GOLD, 2, 20, 40, 70, 160, 85),
    layer(W, H, 'glow', [gr(ell(160), glowFill(GOLD, 80, 0.3))], { s: kf([[0, S3(40)], [18, S3(110)], [OP, S3(90)]]), o: kf([[0, 0], [16, 85], [OP, 0]]) }, 0, OP),
  ]);
}
export function chestIdle() {
  IND = 0; const W = 160, H = 160, OP = 60;
  const dots = gr(...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return star(i % 2 ? 3.2 : 5, i % 2 ? 0.9 : 1.2, Math.cos(a) * 58, Math.sin(a) * 58); }), fill(GOLD));
  const tw = (dx: number, dy: number, t: number, c: C4) => layer(W, H, 'tw', [gr(star(7, 1.4), fill(c))], { p: st([W / 2 + dx, H / 2 + dy, 0]), s: kf([[t, S3(0)], [t + 9, S3(100)], [t + 18, S3(0)]], EIO), r: kf([[t, 0], [t + 18, 60]]) }, t, t + 19);
  return comp('wr_chest_idle', W, H, OP, [
    tw(-34, -40, 4, IVORY), tw(40, -22, 24, CYAN), tw(-6, 44, 42, GOLD),
    layer(W, H, 'dots', [dots], { r: kf([[0, 0], [OP, 45]], { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } } as any) }, 0, OP),
    layer(W, H, 'ringC', [gr(ell(104), stroke(CYAN, 1.6, 70))], { s: kf([[0, S3(96)], [30, S3(104)], [OP, S3(96)]], EIO), o: kf([[0, 55], [30, 95], [OP, 55]], EIO) }, 0, OP),
    layer(W, H, 'halo', [gr(ell(150), glowFill(GOLD, 75, 0.35))], { s: kf([[0, S3(88)], [30, S3(104)], [OP, S3(88)]], EIO), o: kf([[0, 50], [30, 90], [OP, 50]], EIO) }, 0, OP),
  ]);
}
export function chestOpen() {
  IND = 0; const W = 200, H = 200, OP = 54;
  const rays = (c: C4, off: number) => gr(...Array.from({ length: 4 }, (_, i) => { const a = ((i + off) / 4) * Math.PI * 2, b = 0.06; return path([[Math.cos(a - b) * 14, Math.sin(a - b) * 14], [Math.cos(a) * 96, Math.sin(a) * 96], [Math.cos(a + b) * 14, Math.sin(a + b) * 14]]); }), fill(c, 85));
  return comp('wr_chest_open', W, H, OP, [
    ...burst(W, H, 16, 52, 96, 4, 50, 41, 7.5),
    layer(W, H, 'flash', [gr(star(54, 6), fill(IVORY))], { s: kf([[0, S3(0)], [6, S3(120)], [20, S3(0)]]), r: kf([[0, 0], [20, -45]]) }, 0, 21),
    ring(W, H, 'ringG', GOLD, 3.5, 2, 24, 20, 180), ring(W, H, 'ringC', CYAN, 2.2, 6, 30, 20, 200, 90),
    layer(W, H, 'rays', [rays(GOLD, 0), rays(CYAN, 0.5)], { r: kf([[0, 0], [OP, 35]], EIO), s: kf([[0, S3(0)], [10, S3(110)], [OP, S3(95)]]), o: kf([[0, 0], [4, 100], [14, 90], [42, 0]]) }, 0, 43),
    layer(W, H, 'glowW', [gr(ell(120), glowFill(IVORY, 60, 0.25))], { s: kf([[0, S3(10)], [8, S3(130)], [40, S3(100)]]), o: kf([[0, 100], [8, 100], [40, 0]]) }, 0, 41),
    layer(W, H, 'glowG', [gr(ell(200), glowFill(GOLD, 100, 0.35))], { s: kf([[0, S3(20)], [10, S3(110)], [OP, S3(90)]]), o: kf([[0, 0], [5, 95], [OP, 0]]) }, 0, OP),
  ]);
}
export const LOTTIE = { reveal, claim, chestIdle, chestOpen };
export type LottieKind = keyof typeof LOTTIE;
