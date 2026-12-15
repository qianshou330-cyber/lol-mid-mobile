import type { World, Unit } from '../../game/sim/world';
import { isTraveling, alliedEntrance } from '../../game/sim/hexgates';
import { spellInfo } from '../../game/sim/spells';
import { q, type CmdArgs, type CmdType, type CmdResult } from '../../game/sim/commands';
import { SLOTS, type Slot } from '../../game/sim/data';
import type { SumSlot } from '../../game/sim/summoners';
import { sumFailTip, sumFailWhy } from '../summonerAim';
import type { ShopItem } from '../../game/sim/shop';
import type { ItemShopHost, BuyResult } from '../itemShop';

/**
 * 手机版 M1：触控 → 模拟指令的适配层。触控界面（touchHud.ts）只通过这里下指令。下面是各指令最终执行的入口（联机第 ② 步起由 commands.ts execCommand 在 tick 开头调用，这里只发指令）：
 *   移动      World.cmdMove     （同 gameApp 右键地面 / 小地图右键，先 onHexgateOrder('move')）
 *   停止      World.cmdStop     （同 S 键）
 *   普攻      World.cmdAttack   （同右键敌方单位，先 onHexgateOrder('attack')）
 *   施法      spells.tryCast    （同 gameApp castSlot，先 onHexgateOrder('spell')；失败提示同 castSlot）
 *   召唤师    Summoners.cast    （同 gameApp castSummoner，先 onHexgateOrder('spell')）
 *   加点      World.rankUp      （同 LevelUpButtons / Ctrl+QWER）
 *   传送门    hexgates.cmdUseHexgate（同右键传送门入口；目标 = alliedEntrance，同 __game.useHexgate）
 *   回城      gameApp tryRecall （同 B 键 / HUD 回城按钮）
 *   商店      gameApp toggleShop（同 P 键）
 *   ── 手机版 M2 新增 ──
 *   装备主动  order('useItem', { slot, x?, z? })（同物品栏点击 / 数字键 gameApp useItemP；execCommand：onHexgateOrder('item') + World.useItem + 成功清撤销栈）
 *   饰品 / 眼 order('ward', { kind, x, z })（同 gameApp placeWardAt；落点夹到放置距离在 execCommand 里）
 *   扫描透镜  order('oracle', {})（同 4 键 pressWard）
 *   商店买 / 卖 / 撤销  ItemShopHost.tryBuy / sell / undo（同电脑版商店界面；它们内部已走 order('buy'|'sell'|'undo')）
 *   纯界面动作（不进指令队列）：镜头锁定 toggleCamLock（Y 键）、计分板（Tab）、小地图看（小地图左键：解锁镜头 + lookAt）
 * 每种指令一个函数，参数都是「谁、对谁、在哪」这种可以序列化的值。
 * 联机第 ② 步：这一层已改为只发指令（host.order → gameApp order() → Match 指令队列，和键鼠同一条路），
 * 不再直接调 World.cmdMove / cmdAttack / cmdStop / rankUp、tryCast、Summoners.cast、cmdUseHexgate、onHexgateOrder；
 * 这些调用连同 onHexgateOrder 都在 commands.ts 的 execCommand 里（逐条对应原写法）。单机延迟 0：立即执行、结果同步返回，行为不变。
 * 这里只读模拟状态做前置判断，不改 src/game/sim 的任何东西，也不读写渲染状态。
 */
export interface TouchCmdHost {
  world(): World | undefined;
  player(): Unit | undefined;
  /** gameApp tryRecall（B 键同一路径） */
  recall(): void;
  /** gameApp toggleShop（P 键同一路径） */
  toggleShop(): void;
  /** gameApp flashTip：底部提示 */
  tip(s: string): void;
  /** hudSound.spellFail（gap #3 施法失败音） */
  spellFail(u: Unit, i: number, cost: number): void;
  /** 联机第 ② 步：gameApp order()（本机座位发指令；单机延迟 0 立即执行并返回结果，联机延迟 > 0 返回 undefined） */
  order<T extends CmdType>(type: T, args: CmdArgs[T]): CmdResult;
  /** M2（纯界面）：gameApp toggleCamLock（Y 键同一路径） */
  toggleCamLock(): void;
  /** M2（纯界面）：计分板开关（Tab 同一路径：state.scoreboard + 打开音效） */
  scoreboard(on: boolean): void;
  /** M2（纯界面）：小地图左键同一路径（解锁镜头 + lookAt） */
  lookAt(x: number, z: number): void;
  /** M2：电脑版商店用的同一个 ItemShopHost（买 / 卖 / 撤销都走它，它内部发 order） */
  shop: ItemShopHost;
  /** M2：商店界面事件音效（同 ItemShopUI.onEvent → SHOP_EVENT_SFX） */
  shopSfx(type: 'open' | 'close' | 'buy' | 'sell' | 'undo' | 'insufficient', item?: ShopItem): void;
}

/** 玩家当前能不能接受指令（同 gameApp 各入口的前置判断） */
function ready(h: TouchCmdHost): { W: World; P: Unit } | null {
  const W = h.world(), P = h.player(); if (!W || !P || !P.alive || !P.controlled) return null; return { W, P };
}

/** 移动到 (x, z)。摇杆每 1/30 秒调一次。传送门飞行中不能改指令（同右键）。 */
export function touchMove(h: TouchCmdHost, x: number, z: number): boolean {
  const r = ready(h); if (!r || isTraveling(r.W, r.P)) return false;
  h.order('move', r.W.classic ? { x: q(x), z: q(z), joy: 1 } : { x: q(x), z: q(z) }); return true; // = onHexgateOrder('move') + cmdMove（execCommand）；空气墙修复 #1：只峡谷带 joy（摇杆朝向贴墙滑），大乱斗指令原样
}

/** 停止（摇杆松开）。 */
export function touchStop(h: TouchCmdHost): boolean {
  const r = ready(h); if (!r || isTraveling(r.W, r.P)) return false;
  h.order('stop', {}); return true;
}

/** 普攻目标 t。 */
export function touchAttack(h: TouchCmdHost, t: Unit): boolean {
  const r = ready(h); if (!r || isTraveling(r.W, r.P)) return false;
  if (!t.alive || t.team === r.P.team || t.targetable === false || (t.isStructure && !t.targetable)) return false;
  h.order('attack', { target: t.id }); return true; // = onHexgateOrder('attack') + cmdAttack（execCommand）
}

/** 施放技能 slot，落点 (x, z)，单位目标 unit（可空）。返回 tryCast 的结果。失败时同 castSlot：失败音 + 提示。 */
export function touchCast(h: TouchCmdHost, slot: Slot, x: number, z: number, unit: Unit | null): boolean | 'move' {
  const r = ready(h); if (!r) return false;
  const info = spellInfo(r.P, slot);
  const res = (h.order('cast', { slot, x: q(x), z: q(z), target: unit ? unit.id : null }) ?? true) as boolean | 'move'; // = onHexgateOrder('spell') + tryCast；联机延迟 > 0 时结果未知，先不提示（同 castSlot）
  if (!res) {
    h.spellFail(r.P, SLOTS.indexOf(slot), info.cost);
    h.tip(r.P.spells[SLOTS.indexOf(slot)].rank === 0 ? '技能未学习' : r.P.mp < info.cost ? '法力不足' : info.cfg?.target === 'unit' ? '需要指向敌方目标' : '技能冷却中');
  }
  return res;
}

/** 施放召唤师技能（World.summoners = null 时直接返回 false）。gap B6：x / z = 落点 / 方向类（闪现、雪球）的落点，走指令队列（order 会量化）。 */
export function touchSummoner(h: TouchCmdHost, slot: SumSlot, target: Unit | null, x?: number, z?: number): boolean {
  const r = ready(h); const S = r?.W.summoners; if (!r || !S) return false;
  const st = S.get(r.P, slot); if (!st) return false;
  const args: { slot: SumSlot; target: number | null; x?: number; z?: number } = { slot, target: target ? target.id : null }; if (x !== undefined && z !== undefined) { args.x = x; args.z = z; }
  if (h.order('summoner', args) ?? true) return true; // = onHexgateOrder('spell') + Summoners.cast
  h.tip(sumFailTip(st, sumFailWhy(r.W, r.P, st, target))); // round3 P2：目标在射程外 = 「目标太远」，不是「需要指向…」
  return false;
}

/** 技能加点 i = 0..3（Q/W/E/R）。 */
export function touchRankUp(h: TouchCmdHost, i: number): boolean {
  const W = h.world(), P = h.player(); if (!W || !P || !P.manualLevel) return false; return !!h.order('rank', { i }); // = World.rankUp
}

/** 回城。 */
export function touchRecall(h: TouchCmdHost): void { if (ready(h)) h.recall(); }

/** 打开 / 关闭商店。 */
export function touchShop(h: TouchCmdHost): void { h.toggleShop(); }

/** 使用己方最近的传送门入口（大乱斗；太远会先走过去，同右键入口）。 */
export function touchHexgate(h: TouchCmdHost): string {
  const r = ready(h); if (!r || isTraveling(r.W, r.P)) return 'denied';
  const g = alliedEntrance(r.W, r.P); if (!g) return 'denied';
  return (h.order('hexgate', { gate: r.W.hexgates!.entrances.indexOf(g) }) ?? 'queued') as string; // = cmdUseHexgate
}

// ---------------- 手机版 M2 ----------------

/** 装备主动：背包第 slot 格（0..5）。at = 落点（要点地面的装备用）。走 order('useItem')。
 *  返回：单机（延迟 0）时用指令结果；联机延迟 > 0 时 order 返回 undefined，按「已发出」算 true。 */
export function touchUseItem(h: TouchCmdHost, slot: number, at?: { x: number; z: number }): boolean {
  const r = ready(h); if (!r || !r.P.items[slot]) return false;
  const res = h.order('useItem', at ? { slot, x: q(at.x), z: q(at.z) } : { slot }); return res === undefined ? true : !!res;
}

/** 饰品 / 控制守卫。扫描透镜 → order('oracle')；眼 / 控制守卫 → order('ward')（落点超出放置距离在 execCommand 里取在边缘）。只有峡谷有（大乱斗 World.wards = null）。提示文字同 gameApp pressWard / placeWardAt。 */
export function touchWard(h: TouchCmdHost, kind: 'trinket' | 'control', x: number, z: number): boolean {
  const r = ready(h); const ws = r?.W.wards; if (!r || !ws) return false;
  const st = ws.trinketState(r.P);
  if (kind === 'trinket' && st.slot === 'oracle') { const res = h.order('oracle', {}); if (res === false) h.tip('扫描透镜还在冷却或没有层数'); return res !== false; }
  const res = h.order('ward', { kind, x: q(x), z: q(z) });
  if (res === false) h.tip(kind === 'control' ? '没有控制守卫（或冷却中）' : '饰品没有层数或冷却中'); return res !== false;
}

/** 镜头锁定 / 解锁（纯界面）。 */
export function touchCamLock(h: TouchCmdHost): void { h.toggleCamLock(); }

/** 计分板开 / 关（纯界面）。 */
export function touchScoreboard(h: TouchCmdHost, on: boolean): void { h.scoreboard(on); }

/** 小地图点按 / 拖动：镜头看 (x, z)（纯界面：解锁镜头，同电脑版小地图左键）。 */
export function touchMinimapLook(h: TouchCmdHost, x: number, z: number): void { h.lookAt(x, z); }

/** 商店买一件（判断都在 world 里；ItemShopHost.tryBuy 内部走 order('buy')）。 */
export function touchBuy(h: TouchCmdHost, it: ShopItem): BuyResult {
  const r = h.shop.tryBuy(it); h.shopSfx(r === 'ok' ? 'buy' : 'insufficient', it); return r;
}

/** 商店卖掉背包第 idx 格（ItemShopHost.sell → order('sell')）。 */
export function touchSell(h: TouchCmdHost, idx: number): string | null {
  const r = h.shop.sell?.(idx) ?? null; if (r) h.shopSfx('sell'); return r;
}

/** 商店撤销最近一笔买 / 卖（ItemShopHost.undo → order('undo')）。 */
export function touchUndo(h: TouchCmdHost): { kind: 'buy' | 'sell'; id: string } | null {
  const r = h.shop.undo?.() ?? null; if (r) h.shopSfx('undo'); return r;
}
