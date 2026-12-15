/**
 * r3 泄漏 leakfix 候选 1 + 3：gameApp.addView 的生命周期核心，抽成不依赖 three / DOM 的纯函数，方便 node 单元测试（tools/leak/addViewCore.test.ts）。
 *
 * 保证（任何路径，view 都恰好 dispose 一次、不会留在 views 表里）：
 *  - create 之后任何一步抛错（build / views.set / afterSet）→ 从 views 表摘掉自己登记的条目，view.dispose()（UnitView.dispose 会 removeFromParent，即从场景拿掉）
 *  - 回大厅后才加载完（代数 gen 变了）→ dispose，不入表
 *  - 候选 3：同 id 已有视图时：同一个 Unit 对象 → 丢弃新的（旧的动画 / 状态在用）；不同 Unit 对象（上一局残留的同 id）→ 先 dispose 旧的再登记新的
 */
export interface Disposable { dispose(): void }
export interface ViewTable<T> { get(id: number): T | undefined; set(id: number, v: T): unknown; delete(id: number): unknown }

export async function addViewCore<U extends { id: number }, V extends Disposable, T extends { u: U; view: V }>(o: {
  u: U;
  /** 调用 addView 时的代数（viewGen），回大厅 +1 */
  gen: number;
  curGen: () => number;
  create: () => Promise<V>;
  /** 把 view 放进场景并建 View 记录（scene.add / worldBox / Animator 等，可能抛错） */
  build: (view: V) => T;
  views: ViewTable<T>;
  /** 登记进 views 之后的收尾（syncView 等，可能抛错） */
  afterSet?: (t: T) => void;
  onError: (e: unknown) => void;
}): Promise<T | null> {
  const { u, views } = o;
  let view: V | undefined; let reg: T | undefined;
  /** 释放本次创建的 view：先摘表（只摘自己登记的，不误删别人的），再 dispose；置空保证只释放一次 */
  const drop = () => {
    if (reg && views.get(u.id) === reg) views.delete(u.id);
    reg = undefined;
    const v = view; view = undefined; v?.dispose();
  };
  try {
    view = await o.create();
    if (o.curGen() !== o.gen) { drop(); return null; }
    const prev = views.get(u.id);
    if (prev) {
      if (prev.u === u) { drop(); return null; } // 同一个单位重复 addView：保留旧的，丢弃新的
      views.delete(u.id); prev.view.dispose(); // 上一局残留的同 id 旧视图：释放，由新的接替
    }
    const t = o.build(view);
    views.set(u.id, t); reg = t;
    o.afterSet?.(t);
    return t;
  } catch (e) {
    try { drop(); } catch (e2) { o.onError(e2); }
    o.onError(e);
    return null;
  }
}
