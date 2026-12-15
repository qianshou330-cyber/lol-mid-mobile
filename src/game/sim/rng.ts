/**
 * 联机第 ② 步：模拟专用的种子随机数（每个 World 一份，由比赛种子初始化）。
 *
 * 算法：Park–Miller「minimal standard」线性同余（s = s × 16807 mod 2³¹−1），和原来 tools/sim/headless.ts
 * 替换全局 Math.random 用的是同一个公式。全程整数运算（s × 16807 < 2⁴⁶，双精度可精确表示），
 * 所以不同浏览器 / node 结果逐位相同；状态只有一个整数，方便放进状态哈希、以后做重同步。
 *
 * 规则：模拟（src/game/sim）里所有随机都走 w.rng；渲染 / 音效 / 特效 / 界面的随机继续用 Math.random 或各自的独立随机数，
 * 不能读写 w.rng（否则各端渲染次数不同就会分叉）。
 */
export const RNG_MOD = 2147483647;

export class SimRng {
  /** 当前状态（1 … 2³¹−2）；可读写，状态哈希和以后的重同步用 */
  state: number;
  /** 已经取过多少次（只用于调试 / 报告，不参与结果） */
  calls = 0;
  constructor(seed: number) { this.state = SimRng.normSeed(seed); }
  /** 种子规范化：取整、落到 1 … 2³¹−2（0 会让 LCG 卡死在 0） */
  static normSeed(seed: number) { const s = Math.floor(Math.abs(Number(seed) || 0)) % RNG_MOD; return s === 0 ? 1 : s; }
  /** [0, 1) 之间的数（实际是 (0, 1)），用法同 Math.random() */
  next(): number { this.calls++; this.state = (this.state * 16807) % RNG_MOD; return this.state / RNG_MOD; }
}

/** 同一公式的独立随机函数（不是模拟状态）：headless 工具给阵容抽签之类的「开局前」随机用 */
export function lcg(seed: number): () => number { let s = SimRng.normSeed(seed); return () => ((s = (s * 16807) % RNG_MOD) / RNG_MOD); }
