/** gap/vfx_ingame：通用对象池。所有 WR 特效实例（回城环 / 护盾球 / 弹头 / 拖尾 / 枪口闪光 / 受击特效）都从这里取，用完放回，不 new 不 dispose。
 *  created = 历史上真正 new 过的个数（连放 20 次后应保持不变 = 没有重复创建），inUse = 正在用的个数（全部结束后应回到 0 = 没有泄漏）。 */
export class Pool<T> {
  created = 0; inUse = 0; peak = 0; acquired = 0;
  private free: T[] = [];
  constructor(public readonly name: string, private make: () => T, private reset: (t: T) => void) {}
  get(): T {
    let t = this.free.pop();
    if (t === undefined) { t = this.make(); this.created++; }
    this.inUse++; this.acquired++; if (this.inUse > this.peak) this.peak = this.inUse; return t;
  }
  put(t: T) { this.reset(t); this.inUse--; this.free.push(t); }
  /** 预热：先建好 n 个放进空闲表（首次触发不卡顿） */
  warm(n: number) { const a: T[] = []; for (let i = 0; i < n; i++) a.push(this.get()); for (const t of a) this.put(t); }
  stats() { return { name: this.name, created: this.created, inUse: this.inUse, free: this.free.length, peak: this.peak, acquired: this.acquired }; }
}
