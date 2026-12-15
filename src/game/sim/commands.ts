/**
 * 联机第 ② 步：玩家指令（可 JSON 序列化），以及在模拟里执行指令的唯一入口。
 *
 * 规则：
 *  - 真人玩家的所有操作都先变成指令 { tick, seat, seq, type, args }，由 CommandQueue（match.ts）在该 tick 开头执行；
 *    界面 / 输入层只读模拟状态、只发指令，不再直接调 World 的修改方法。电脑 AI 照旧在 step() 里本地思考（各端结果相同）。
 *  - 指令里只放「数」：目标单位用编号（Unit.id），召唤师技能 / 技能用槽位字母，坐标取整（1 个游戏单位，肉眼看不出）。
 *  - 执行函数 execCommand 的逻辑和改造前 gameApp / playerControls 里的写法逐条对应（见每个 case 的注释），玩法不变。
 *  - 指令只对「真人座位」生效（u.controlled）；座位上是电脑或没有人时直接丢弃。
 */
import type { World, Unit, BuyResult } from './world';
import { SLOTS, type Slot } from './data';
import { tryCast } from './spells';
import type { SumSlot } from './summoners';
import { WARD_CFG } from './wards';
import { cmdUseHexgate, onHexgateOrder } from './hexgates';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

/** 指令类型和参数（args 全部是 JSON 原生类型） */
export interface CmdArgs {
  /** 右键 / 小地图右键 / 攻击移动走位。am = 1：攻击移动发出的走位（原来不触发传送门引导打断，保持原样） */
  move: { x: number; z: number; am?: 1; joy?: 1 }; // joy = 1：峡谷手机摇杆发的走位（空气墙修复 #1，只在峡谷才带；大乱斗 / 桌面不带，指令不变）
  /** 普攻目标。am 同上 */
  attack: { target: number; am?: 1 };
  /** S 停止 */
  stop: Record<string, never>;
  /** J 原地不动：on = true 停下并保持原地；false 解除 */
  hold: { on: boolean };
  /** Q/W/E/R 施法：落点 + 可选目标单位编号 */
  cast: { slot: Slot; x: number; z: number; target: number | null };
  /** D/F 召唤师技能。gap B1：x/z = 落点（闪现 / 雪球方向，取整），可省略（旧指令照常 = 目标或自身位置） */
  summoner: { slot: SumSlot; target: number | null; x?: number; z?: number };
  /** 加点：0–3 = Q/W/E/R */
  rank: { i: number };
  /** 局内商店买（差价购买，含合成） */
  buy: { item: string };
  /** 卖背包第 idx 格 */
  sell: { idx: number };
  /** 撤销上一次买卖 */
  undo: Record<string, never>;
  /** 主动装备 / 消耗品：背包第 slot 格；需要点地面的带 x/z */
  useItem: { slot: number; x?: number; z?: number };
  /** 插眼（峡谷）：trinket = 饰品（黄 / 蓝按当时的饰品）；control = 控制守卫。落点超出放置距离按距离边缘放 */
  ward: { kind: 'trinket' | 'control'; x: number; z: number };
  /** 扫描透镜（峡谷） */
  oracle: Record<string, never>;
  /** B 回城（峡谷） */
  recall: Record<string, never>;
  /** 右键传送门：gate = World.hexgates.entrances 的下标 */
  hexgate: { gate: number };
  /** 联机第 ③ 步（系统指令，只由房主排程）：on = true 掉线 → 电脑接管这个座位；false 重连追上 → 交还玩家。不受「只对真人座位生效」限制 */
  bot: { on: boolean };
  /** gaps B9 第 2 阶段：峡谷海克斯门（只峡谷、海克斯科技地形生效后）：gate = World.riftTerrain.fx.gates 的下标 */
  riftgate: { gate: number };
}
export type CmdType = keyof CmdArgs;
export const CMD_TYPES: CmdType[] = ['move', 'attack', 'stop', 'hold', 'cast', 'summoner', 'rank', 'buy', 'sell', 'undo', 'useItem', 'ward', 'oracle', 'recall', 'hexgate', 'bot', 'riftgate'];

/** 一条指令（JSON 原样可传）。seq = 到达顺序（同一 tick、同一座位按 seq 先后执行） */
export interface Command<T extends CmdType = CmdType> { tick: number; seat: number; seq: number; type: T; args: CmdArgs[T] }

/** 执行结果（给发指令的本地界面做提示用；联机时只有本机座位关心） */
export type CmdResult = boolean | 'move' | BuyResult | string | { kind: 'buy' | 'sell'; id: string } | null | undefined;

/** 坐标取整（指令里的坐标统一过一遍，单机立即执行和回放执行的是同一个值） */
export const q = (v: number) => Math.round(v);

/** 座位号：蓝方 slot 0–4，红方 5 + slot */
export const seatOf = (u: Unit) => (u.team === 100 ? 0 : 5) + u.slot;

/** 在模拟里执行一条指令。只在 CommandQueue（tick 开头）里调用。 */
export function execCommand(w: World, u: Unit, c: Command): CmdResult {
  const a = c.args as any;
  w.riftTerrain?.fx.onOrder(u, c.type); // gaps B9 第 2 阶段：峡谷海克斯门——别的指令取消走路 / 打断引导（大乱斗没有 riftTerrain，不执行）
  switch (c.type) {
    case 'move': // 原 gameApp.rightClick / 小地图右键：onHexgateOrder('move') + cmdMove；攻击移动（playerControls.move）只有 cmdMove
      if (!a.am) onHexgateOrder(w, u, 'move'); if (a.joy && w.classic) w.cmdMove(u, a.x, a.z, true); else w.cmdMove(u, a.x, a.z); return true;
    case 'attack': { // 原 gameApp.rightClick：onHexgateOrder('attack') + cmdAttack；攻击移动只有 cmdAttack
      const t = w.unitById(a.target); if (!t) return false;
      if (!a.am) onHexgateOrder(w, u, 'attack'); w.cmdAttack(u, t); return true;
    }
    case 'stop': w.cmdStop(u); return true; // 原 gameApp 键 S
    case 'hold': if (a.on) { w.cmdStop(u); u.holdPos = true; } else u.holdPos = false; return true; // 原 playerControls：J / cancel()
    case 'cast': { // 原 gameApp.castSlot
      if (!SLOTS.includes(a.slot)) return false;
      onHexgateOrder(w, u, 'spell'); return tryCast(w, u, a.slot, { x: a.x, z: a.z, unit: w.unitById(a.target) });
    }
    case 'summoner': { // 原 gameApp.castSummoner
      const S = w.summoners; const st = S?.get(u, a.slot); if (!S || !st) return false;
      onHexgateOrder(w, u, 'spell'); const t = w.unitById(a.target);
      return typeof a.x === 'number' && typeof a.z === 'number' ? S.cast(u, a.slot, t, q(a.x), q(a.z)) : S.cast(u, a.slot, t); // gap B1：带落点的走落点
    }
    case 'rank': return w.rankUp(u, a.i); // 原 LevelUpButtons → World.rankUp
    case 'buy': { const it = w.shop.find(s => s.id === a.item); if (!it) return 'limit'; return w.buyRecipe(u, it); } // 原 shopHost.tryBuy
    case 'sell': { const id = u.items[a.idx]; if (!id) return null; return w.sell(u, a.idx) ? id : null; } // 原 shopHost.sell：返回卖掉的物品编号
    case 'undo': return w.undo(u); // 原 shopHost.undo
    case 'useItem': { // 原 gameApp.useItemP：成功后清撤销栈
      onHexgateOrder(w, u, 'item'); const ok = w.useItem(u, a.slot, a.x !== undefined ? { x: a.x, z: a.z } : undefined); if (ok) w.hist.clear(u); return ok;
    }
    case 'ward': { // 原 gameApp.placeWardAt（距离夹到放置距离的那一步挪到这里，按执行时英雄位置算）
      const ws = w.wards; if (!ws) return false; const st = ws.trinketState(u);
      const type = a.kind === 'control' ? 'control' : st.slot === 'blue' ? 'blue' : 'yellow'; const C = type === 'yellow' ? WARD_CFG.yellow : type === 'control' ? WARD_CFG.control : WARD_CFG.blue;
      const d = dhypot(a.x - u.x, a.z - u.z), k = d > C.placeRange ? C.placeRange / d : 1;
      return !!ws.placeWard(u, type, u.x + (a.x - u.x) * k, u.z + (a.z - u.z) * k);
    }
    case 'oracle': return w.wards ? w.wards.startOracle(u) : false; // 原 gameApp.pressWard（扫描）
    case 'recall': return w.recall ? w.recall.start(u) : 'off'; // 原 gameApp.tryRecall
    case 'bot': // 交给电脑：停下当前指令、改自动加点（把攒着的技能点按电脑规则加掉）；交还：恢复手动加点（不退点）
      if (a.on) { u.controlled = false; u.holdPos = false; w.setManualLevel(u, false); } else { u.controlled = true; w.cmdStop(u); w.setManualLevel(u, true, false); }
      w.summoners?.onControlChange(u, !!a.on); // gap 召唤师技能 B1：接管后电脑按 !u.controlled 替该座位放召唤师技能；这里清掉电脑临时记忆
      return true;
    case 'riftgate': return w.riftTerrain ? w.riftTerrain.fx.use(u, a.gate) : 'denied'; // gaps B9 第 2 阶段
    case 'hexgate': { const g = w.hexgates?.entrances[a.gate]; return g ? cmdUseHexgate(w, u, g) : 'denied'; } // 原 gameApp.rightClick 传送门
  }
  return undefined;
}

/** 校验从网络 / 文件读进来的指令形状（防止坏数据把模拟搞崩；不合法返回 null） */
export function parseCommand(o: any): Command | null {
  if (!o || typeof o !== 'object') return null;
  if (!Number.isInteger(o.tick) || o.tick < 0 || !Number.isInteger(o.seat) || o.seat < 0 || o.seat > 9 || !Number.isInteger(o.seq)) return null;
  if (!CMD_TYPES.includes(o.type) || !o.args || typeof o.args !== 'object') return null;
  return { tick: o.tick, seat: o.seat, seq: o.seq, type: o.type, args: o.args };
}
