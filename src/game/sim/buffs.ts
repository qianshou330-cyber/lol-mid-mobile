/** round3 sim_alloc：buff 数组的无分配清理（叶子模块，不依赖 world 的值，避免循环引用）。 */
import type { Buff } from './world';

/** round3 sim_alloc：u.buffs = u.buffs.filter(keep) 的无分配版——没有任何 buff 要被丢掉时不新建数组（内容与 filter 结果相同；每 tick 对每个英雄调用的装备 / 被动清理都走这里）。keep 对每个元素的调用顺序与 filter 相同（只是发现第一个要丢的之后整体交给 filter 重走一遍，keep 无副作用） */
export function pruneBuffs(u: { buffs: Buff[] }, keep: (b: Buff) => boolean): void {
  const bs = u.buffs;
  for (let i = 0; i < bs.length; i++) if (!keep(bs[i])) { u.buffs = bs.filter(keep); return; }
}
