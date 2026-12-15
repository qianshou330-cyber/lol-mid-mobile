/**
 * 原版 VFX 数值（ValueFloat / ValueVector2 / ValueVector3 / ValueColor）求值。数据由 tools/convert/vfx_def.py 归一化：
 *   { c: 常量, t: 关键帧时间(0..1), v: 关键帧值, rnd: 每个分量一张概率表 [keyTimes, keyValues] }
 * 规则（按原版数据推断，见 docs/README）：
 *   - 有 t/v 时按分段线性插值，否则取常量 c；
 *   - birth* 字段在发射时求值，x = 发射器归一化年龄；随机表用 [0,1) 均匀随机数查表（keyTimes→keyValues 线性插值），结果按分量**相乘**；
 *   - 随粒子寿命变化的字段（Color、scale0 等）x = 粒子归一化年龄，与 birth 值相乘。
 */
export interface Val { c?: number | number[]; t?: number[]; v?: (number | number[])[]; rnd?: ([number[], number[]] | null)[]; integrated?: boolean; type?: string }
const A = (x: number | number[] | undefined, n: number, def: number[]): number[] => {
  if (x === undefined || x === null) return def.slice(0, n);
  const a = Array.isArray(x) ? x : [x]; const o = new Array(n); for (let i = 0; i < n; i++) o[i] = a[i] ?? a[0] ?? def[i] ?? 0; return o;
};
export function curve(v: Val | undefined, x: number, def: number[]): number[] {
  return curveInto(v, x, def, new Array<number>(def.length)); // r3 alloc_p2：原来 A() 两次 + map 建 3 个数组；curveInto 与它逐值相同（分支、y + (b − y)·k 运算顺序一致），只建返回的这一个
}
/** 审查 P1-3：A() 的单个分量（与 A(x, n, def)[i] 逐值相同，不建数组） */
function aAt(x: number | number[] | undefined, i: number, def: ArrayLike<number>): number {
  if (x === undefined || x === null) return def[i];
  if (Array.isArray(x)) return x[i] ?? x[0] ?? def[i] ?? 0;
  return x;
}
/**
 * 审查 P1-3（audit_4_perf.md）：curve() 的零分配版——结果写进 out（长度 = def.length），返回 out。
 * 数值与 curve(v, x, def) 逐分量完全相同（同样的分支、同样的 y + (b − y)·k 运算顺序）；def 只读不改。热路径（每粒子每帧）用它，其它地方仍可用 curve()。
 */
export function curveInto<T extends { [i: number]: number }>(v: Val | undefined, x: number, def: ArrayLike<number>, out: T): T {
  const n = def.length;
  if (!v) { for (let i = 0; i < n; i++) out[i] = def[i]; return out; }
  if (!v.t || !v.v || !v.v.length) { for (let i = 0; i < n; i++) out[i] = aAt(v.c, i, def); return out; }
  const t = v.t, vs = v.v;
  if (x <= t[0] || vs.length === 1) { for (let i = 0; i < n; i++) out[i] = aAt(vs[0], i, def); return out; }
  for (let s = 1; s < t.length; s++) if (x <= t[s]) {
    const dd = t[s] - t[s - 1]; const k = (x - t[s - 1]) / (dd > 1e-6 || dd !== dd ? dd : 1e-6); const va = vs[s - 1], vb = vs[s];
    for (let i = 0; i < n; i++) { const y = aAt(va, i, def); out[i] = y + (aAt(vb, i, def) - y) * k; }
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = aAt(vs[vs.length - 1], i, def); return out;
}
export function table(tb: [number[], number[]], u: number) {
  const ks = tb[0], vs = tb[1]; if (!ks.length) return 1; // r3 alloc_p2：直接取下标（数组解构走迭代器），Math.max(1e-6, d) 内联（NaN 语义不变）
  if (u <= ks[0]) return vs[0];
  for (let i = 1; i < ks.length; i++) if (u <= ks[i]) { const d = ks[i] - ks[i - 1]; const k = (u - ks[i - 1]) / (d > 1e-6 || d !== d ? d : 1e-6); return vs[i - 1] + (vs[i] - vs[i - 1]) * k; }
  return vs[vs.length - 1];
}
export function birth(v: Val | undefined, x: number, def: number[], rand = Math.random): number[] {
  const o = curve(v, x, def);
  const rn = v?.rnd; if (rn) for (let i = 0; i < rn.length; i++) { const tb = rn[i]; if (tb && i < o.length) o[i] *= table(tb, rand()); } // r3 alloc_p2：for 代替 forEach 闭包（概率表数组无空洞，顺序与调用次数同原来）
  return o;
}
/** r3 alloc_p3：birth() 的写入版（粒子池复用的数组）。out.length 置为 def.length，数值、rand 的调用次数与顺序都与 birth(v, x, def, rand) 逐一相同 */
export function birthInto(v: Val | undefined, x: number, def: number[], rand: () => number, out: number[]): number[] {
  if (out.length !== def.length) out.length = def.length;
  curveInto(v, x, def, out);
  const rn = v?.rnd; if (rn) for (let i = 0; i < rn.length; i++) { const tb = rn[i]; if (tb && i < out.length) out[i] *= table(tb, rand()); }
  return out;
}
/** bin 里未归一化的 ValueFloat（形如 {constantValue, dynamics:{times,values,probabilityTables}}）→ Val */
export function fromRaw(r: any): Val | undefined {
  if (r === undefined || r === null) return undefined;
  if (typeof r === 'number' || Array.isArray(r)) return { c: r };
  const o: Val = {}; if ('constantValue' in r) o.c = r.constantValue; else if ('c' in r) return r as Val;
  const d = r.dynamics; if (d) { if (d.times) { o.t = d.times; o.v = d.values; } if (d.probabilityTables) o.rnd = d.probabilityTables.map((p: any) => (p?.keyTimes ? [p.keyTimes, p.keyValues] : null)); }
  return o;
}
