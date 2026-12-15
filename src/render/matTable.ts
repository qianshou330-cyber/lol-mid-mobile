/**
 * r3 泄漏 leakfix 候选 2：UnitView.shared 里「贴图键 → 材质 Promise」那张表。抽成不依赖 three 的小类，方便 node 单测。
 *
 * 问题：evictUnused 只释放「evict 那一刻表里已有」的材质；之后（单位 dispose 后才触发的 setSubmeshes、建筑 / 野怪的 submesh 显隐事件等）再调用 material()，
 * 会往已经 shared.delete 的旧表里写新材质 + 新贴图，没人能再找到它们 → 永久泄漏。
 * 做法：evict 同步把表标记为 dead 并释放表内所有材质（还在创建中的，创建完立刻释放）；dead 之后 get() 不再调用 make、不再写表，直接返回 fallback（隐藏材质）。
 */
export interface MatLike { dispose(): void; map?: { dispose(): void } | null }

export class MatTable<M extends MatLike> {
  private m = new Map<string, Promise<M>>();
  private _dead = false;
  get dead() { return this._dead; }
  get size() { return this.m.size; }
  get(key: string, make: () => Promise<M>, fallback: M): Promise<M> {
    if (this._dead) return Promise.resolve(fallback);
    let p = this.m.get(key);
    if (!p) { p = make(); this.m.set(key, p); }
    return p;
  }
  /** 同步标记 dead、清表；表内每个材质（含贴图）解析后释放一次。skip 是不该释放的共享占位材质 */
  evict(skip?: M) {
    if (this._dead) return; this._dead = true;
    const ps = [...this.m.values()]; this.m.clear();
    for (const p of ps) p.then(m => { if (m !== skip) { m.map?.dispose(); m.dispose(); } }).catch(() => undefined);
  }
}
