/**
 * gap 商店第 3 批：撤销栈（只给玩家用，挂在 World.hist 上，不进 later / step()，AI 不碰）。
 *
 * 规则出处：英雄联盟 Wiki「Shop」页 Undoing 一节（https://wiki.leagueoflegends.com/en-us/Shop）。
 *   - 买入、卖出都能撤销，无次数上限，按操作的相反顺序（新 → 旧）撤销，撤销不收手续费，退回花掉 / 赚到的金币。已做。
 *   - 离开商店范围就不能再撤销：监听 world 的只读事件 { t:'shop', kind:'canShop', value }，value 变 false 时清栈（程序裁定）。已做。
 *   - 进入战斗就不能再撤销：Wiki 没有给「战斗」的判定。**未核实**：这里用「该英雄造成或受到任何伤害事件」清栈（保守）。
 *   - 已使用主动 / 已消耗消耗品就不能再撤销：由 gameApp 在玩家 useItem 成功后调 clear。已做。
 *   - 不做（本项目里没有对应机制）：被分配进背包的物品（任务奖励）、神威 / 上路传送引导、装备变形。写在 3/README 的缺口里。
 *   - wad 里只有 mItemSellQueueTime = 0.25（Map11 / Map12 常量），语义没有出处，**未核实**，不当成撤销时限；也没有任何秒数时限。
 */
import type { Unit } from './world';

export interface ShopOp {
  kind: 'buy' | 'sell';
  /** 买入的是哪件 / 卖出的是哪件 */
  id: string;
  /** 操作前的背包快照（含顺序） */
  before: string[];
  /** buy = 花掉的金币；sell = 赚到的金币 */
  gold: number;
  /** 第 5 批：药水叠层 / 复用型药水层数快照（撤销时还原） */
  stacks?: Record<string, number>;
}

export class ShopHistory {
  private st = new Map<number, ShopOp[]>();
  push(u: Unit, op: ShopOp) { const a = this.st.get(u.id) ?? []; a.push(op); this.st.set(u.id, a); }
  pop(u: Unit): ShopOp | null { return this.st.get(u.id)?.pop() ?? null; }
  peek(u: Unit): ShopOp | null { const a = this.st.get(u.id); return a && a.length ? a[a.length - 1] : null; }
  size(u: Unit) { return this.st.get(u.id)?.length ?? 0; }
  clear(u: Unit) { this.st.delete(u.id); }
  /** 只读事件：{t:'shop',kind:'canShop',value:false} 清栈；伤害事件（造成或受到）清栈（未核实）。其它事件不管。 */
  onEvent(e: { t: string; [k: string]: any }) {
    if (!this.st.size) return;
    if (e.t === 'shop' && e.kind === 'canShop') { if (e.value === false && e.u) this.clear(e.u); return; }
    if (e.t === 'damage') { if (e.u) this.clear(e.u); if (e.src) this.clear(e.src); }
  }
}
