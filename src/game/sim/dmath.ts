/**
 * 联机第 ③ 步 A：模拟专用的确定性数学函数。
 *
 * 为什么要有：Math.sin / cos / atan2 / exp / log / pow / hypot 的结果，ECMAScript 只要求「近似」，
 * 不同 JS 引擎（node 的 V8 与 Chrome、Firefox、Safari）最后一位可能不同（实测 node vs Chrome：atan2 20 万个输入里 35454 个不同）。
 * 联机 lockstep 要求所有客户端每一步算出完全相同的位，所以模拟（src/game/sim、src/game/nav.ts）一律改用这里的函数。
 *
 * 做法：移植 fdlibm / FreeBSD msun 的算法（k_sin / k_cos / e_rem_pio2 / s_atan / e_atan2 / e_exp / e_log），
 * 只用 + − × ÷ 和 Math.sqrt / floor / round / abs（IEEE 754 规定结果唯一），以及 Float64Array 读写指数位（位操作也唯一）。
 * JS 没有 FMA 收缩、全程双精度，所以同一段代码在任何引擎里位都一样。精度：和 Math.* 相比误差 ≤ 1–2 ulp（tools/sim/dmath_check.ts 实测）。
 *
 * 规则：src/game/sim 和 nav.ts 里禁止再出现 Math.sin/cos/tan/atan/atan2/exp/log/pow/hypot/cbrt 和 ** 运算符（tools/sim/dmath_check.ts 会查）。
 * 渲染 / 音效 / 界面不受限制。
 */

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer); // 小端：u32[1] 是高 32 位（各主流引擎 / 平台都是小端；dmath_check 启动时校验）

// ---------------- sin / cos ----------------
const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
  S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
  C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

/** fdlibm __kernel_sin：|x| ≤ π/4，y = x 的尾数补偿 */
function kSin(x: number, y: number, iy: number): number {
  const z = x * x, w = z * z, r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6), v = z * x;
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}
/** FreeBSD __kernel_cos */
function kCos(x: number, y: number): number {
  const z = x * x, w0 = z * z, r = z * (C1 + z * (C2 + z * C3)) + w0 * w0 * (C4 + z * (C5 + z * C6)), hz = 0.5 * z, w = 1.0 - hz;
  return w + (((1.0 - w) - hz) + (z * r - x * y));
}

const INVPIO2 = 6.36619772367581382433e-01, PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11,
  PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;
const PIO4 = 7.85398163397448278999e-01;
let rY0 = 0, rY1 = 0;
/** x = n·π/2 + (rY0 + rY1)，返回 n。中等大小的归约（Cody–Waite 两段，同 e_rem_pio2.c 第二轮），|x| < 约 1e9 精度好；更大仍确定但不准（模拟里角度不会这么大） */
function remPio2(x: number): number {
  const fn = Math.round(x * INVPIO2);
  let r = x - fn * PIO2_1, w = fn * PIO2_1T;
  const t = r; w = fn * PIO2_2; r = t - w; w = fn * PIO2_2T - ((t - r) - w);
  rY0 = r - w; rY1 = (r - rY0) - w;
  return fn;
}

export function dsin(x: number): number {
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= PIO4) return kSin(x, 0, 0);
  const n = remPio2(x) & 3;
  return n === 0 ? kSin(rY0, rY1, 1) : n === 1 ? kCos(rY0, rY1) : n === 2 ? -kSin(rY0, rY1, 1) : -kCos(rY0, rY1);
}
export function dcos(x: number): number {
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= PIO4) return kCos(x, 0);
  const n = remPio2(x) & 3;
  return n === 0 ? kCos(rY0, rY1) : n === 1 ? -kSin(rY0, rY1, 1) : n === 2 ? -kCos(rY0, rY1) : kSin(rY0, rY1, 1);
}

// ---------------- atan / atan2 ----------------
const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02];

/** fdlibm s_atan.c */
export function datan(x0: number): number {
  if (x0 !== x0) return NaN;
  const neg = x0 < 0; let x = Math.abs(x0); let id: number;
  if (x >= 7.378697629483821e19) return neg ? -(ATANHI[3] + ATANLO[3]) : ATANHI[3] + ATANLO[3]; // 2^66
  if (x < 0.4375) { if (x < 7.450580596923828e-9) return x0; id = -1; } // 2^-27
  else if (x < 1.1875) { if (x < 0.6875) { id = 0; x = (2.0 * x - 1.0) / (2.0 + x); } else { id = 1; x = (x - 1.0) / (x + 1.0); } }
  else if (x < 2.4375) { id = 2; x = (x - 1.5) / (1.0 + 1.5 * x); }
  else { id = 3; x = -1.0 / x; }
  const z = x * x, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) { const r = x - x * (s1 + s2); return neg ? -r : r; }
  const r = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
  return neg ? -r : r;
}

const PI = 3.1415926535897931160e+00, PI_LO = 1.2246467991473531772e-16, PI_O_2 = 1.5707963267948965580e+00, PI_O_4 = 7.8539816339744827900e-01;
const isNeg = (v: number) => v < 0 || (v === 0 && 1 / v < 0);
/** 高 32 位里的指数（含偏置），用来按 fdlibm 的方式判断 |y/x| 的量级 */
function hiExp(v: number): number { f64[0] = v; return (u32[1] >>> 20) & 0x7ff; }

/** fdlibm e_atan2.c */
export function datan2(y: number, x: number): number {
  if (x !== x || y !== y) return NaN;
  if (x === 1) return datan(y);
  const m = (isNeg(y) ? 1 : 0) | (isNeg(x) ? 2 : 0);
  if (y === 0) return m === 0 || m === 1 ? y : m === 2 ? PI : -PI;
  if (x === 0) return m & 1 ? -PI_O_2 : PI_O_2;
  if (x === Infinity || x === -Infinity) {
    if (y === Infinity || y === -Infinity) return m === 0 ? PI_O_4 : m === 1 ? -PI_O_4 : m === 2 ? 3.0 * PI_O_4 : -3.0 * PI_O_4;
    return m === 0 ? 0 : m === 1 ? -0 : m === 2 ? PI : -PI;
  }
  if (y === Infinity || y === -Infinity) return m & 1 ? -PI_O_2 : PI_O_2;
  const k = hiExp(y) - hiExp(x);
  let z: number;
  if (k > 60) z = PI_O_2 + 0.5 * PI_LO;
  else if ((m & 2) && k < -60) z = 0.0;
  else z = datan(Math.abs(y / x));
  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return PI - (z - PI_LO);
    default: return (z - PI_LO) - PI;
  }
}

// ---------------- exp / log / pow ----------------
const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INVLN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
  P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;

/** 2^k（k 为整数，−1022 ≤ k ≤ 1023），直接写指数位 */
function pow2i(k: number): number { u32[0] = 0; u32[1] = ((k + 1023) << 20) >>> 0; return f64[0]; }
/** y·2^k，分两步乘，避免中间溢出；乘 2 的整数次幂在 IEEE 下是精确的（落进非规格化数时舍入也唯一） */
function scalbn(y: number, k: number): number {
  if (k > 1023) { y *= pow2i(1023); k -= 1023; if (k > 1023) k = 1023; }
  else if (k < -1022) { y *= pow2i(-1022); k += 1022; if (k < -1022) { y *= pow2i(-1022); k += 1022; if (k < -1022) k = -1022; } }
  return y * pow2i(k);
}

/** fdlibm e_exp.c */
export function dexp(x: number): number {
  if (x !== x) return NaN;
  if (x > 7.09782712893383973096e+02) return Infinity;
  if (x < -7.45133219101941108420e+02) return 0;
  if (Math.abs(x) < 3.725290298461914e-9) return 1.0 + x; // 2^-28
  let k = 0, hi = x, lo = 0;
  if (Math.abs(x) > 0.5 * LN2_HI) { k = Math.round(x * INVLN2); hi = x - k * LN2_HI; lo = k * LN2_LO; }
  const r = hi - lo, t = r * r, c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1.0 - ((r * c) / (c - 2.0) - r);
  const y = 1.0 - ((lo - (r * c) / (2.0 - c)) - hi);
  return scalbn(y, k);
}

const LG1 = 6.666666666666735130e-01, LG2 = 3.999999999940941908e-01, LG3 = 2.857142874366239149e-01, LG4 = 2.222219843214978396e-01,
  LG5 = 1.818357216161805012e-01, LG6 = 1.531383769920937332e-01, LG7 = 1.479819860511658591e-01;
/** fdlibm e_log.c（简化：同一条主路径） */
export function dlog(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) { x *= 18014398509481984; k = -54; } // 非规格化数：先乘 2^54
  f64[0] = x; let hx = u32[1];
  k += ((hx >>> 20) & 0x7ff) - 1023; hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000; // 尾数 ≥ √2 时归到 [√2/2, √2)
  u32[1] = (hx | (i ^ 0x3ff00000)) >>> 0; k += i >> 20;
  const f = f64[0] - 1.0;
  const s = f / (2.0 + f), z = s * s, w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6)), t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7))), R = t2 + t1, hfsq = 0.5 * f * f;
  return k * LN2_HI - ((hfsq - (s * (hfsq + R) + k * LN2_LO)) - f);
}

/** x 的整数次幂（二分乘方），|n| ≤ 2^31 */
function powi(x: number, n: number): number {
  let r = 1, b = x, e = Math.abs(n);
  while (e > 0) { if (e % 2 === 1) r *= b; e = Math.floor(e / 2); if (e > 0) b *= b; }
  return n < 0 ? 1 / r : r;
}
/** x^y。y 拆成整数部分 n 和小数部分 f：x^n 用二分乘方，x^f = exp(f·log x)（f < 1，误差不被放大）。模拟里只有底数 > 0（金克丝被动衰减） */
export function dpow(x: number, y: number): number {
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  if (x === 1) return 1;
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (x < 0 && !Number.isInteger(y)) return NaN;
  const ax = Math.abs(x);
  if (Math.abs(y) > 2147483648) { const r = dexp(y * dlog(ax)); return x < 0 && Math.abs(y % 2) === 1 ? -r : r; }
  const n = Math.floor(y), f = y - n;
  let r = powi(ax, n); if (f !== 0) r *= dexp(f * dlog(ax));
  return x < 0 && Math.abs(n % 2) === 1 ? -r : r;
}

/** √(x² + y²)。Math.hypot 的算法各引擎不同（规范只要求近似），这里固定成 sqrt(x*x + y*y)：游戏坐标量级不会溢出 */
export function dhypot(x: number, y: number): number { return Math.sqrt(x * x + y * y); }

/** x²（替换 ** 2；** 运算符等同 Math.pow，不保证位一致） */
export function sq(x: number): number { return x * x; }

/** 启动自检：本机是小端（Float64Array 高低位顺序），否则 dlog / atan2 的位操作会错 */
export function dmathSelfCheck(): boolean { f64[0] = 1; return u32[1] === 0x3ff00000 && u32[0] === 0; }

/** r3_rift_alloc：datan2 的标量出入口——参数 / 返回值经 Float64Array 传递，避免非内联调用时 double 实参和返回值装箱（结果与 datan2 逐位相同） */
export const A2 = new Float64Array(3);
export function datan2A(): void { A2[2] = datan2(A2[0], A2[1]); }
