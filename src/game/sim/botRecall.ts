/**
 * M5.5 第 3 批：峡谷电脑（bot）回城。只在 Map11（World.recall 非空）；大乱斗 World.recall = null，这里第一行就返回 false，
 * ARAM 的模拟 / 随机数 / 哈希完全不受影响。由 ai.ts 的 thinkRole（只有峡谷分路电脑会走到）每 0.2 秒调一次。
 *
 * 触发（任一）：生命 < hpBelow / 法力 < mpBelow（有法力条的英雄）/ 金币 ≥ goldAtLeast 且 AI 出装表有东西可买（pickPurchase）。
 * 条件：安全（视野内附近没有敌方英雄 / 小兵 / 防御塔射程、没有野怪或小兵打自己、最近几秒没掉血）；已经在泉水商店范围里不回。
 * 引导中：附近出现敌方英雄就自己取消（Recall.cancel('ai')）；被打断（受伤 / 控制 / 技能）后几秒内不再试。
 * 到达泉水：World.aiShop（每秒一次，canShop 时）自动买；这里原地停 shopStay 秒，再交给原来的「回满血蓝再出门」逻辑（ai.home）。
 * 所有阈值在 config/botRecall.json，全部标「推断」（原版 bot 的回城时机不在 wad，Wiki 也没写阈值）。
 */
import type { World, Unit } from './world';
import { pickPurchase } from './shop';
import { isEnergy } from './energy';
import cfgJson from '../../../config/botRecall.json';
import { dhypot } from './dmath'; // 联机第 ③ 步 A：确定性数学（跨引擎位一致）

export const BOT_RECALL_CFG = cfgJson as unknown as {
  enabled: boolean; hpBelow: number; mpBelow: number; goldAtLeast: number; goldMinGap: number; minTime: number;
  safe: { enemyChampRange: number; enemyMinionRange: number; enemyTurretExtra: number; noHurtSeconds: number };
  abort: { enemyChampRange: number; noAbortLeft: number; retryAfterAbort: number; retryAfterInterrupt: number };
  shopStay: number;
};

interface RcState { hp: number; hurtAt: number; retryAt: number; active: boolean; lastRecallAt: number; lastGoldAt: number; stayUntil: number; why: string }
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => dhypot(a.x - b.x, a.z - b.z);

/** 电脑想回城的原因（没有 = ''）。 */
export function recallWhy(w: World, u: Unit, rc?: Pick<RcState, 'lastGoldAt'>): string {
  const C = BOT_RECALL_CFG; const T = w.time;
  if (u.hp / u.maxHp < C.hpBelow) return 'hp';
  if (u.maxMp > 0 && !isEnergy(u) && u.mp / u.maxMp < C.mpBelow) return 'mana';
  if (u.items.length < 6 && u.gold >= C.goldAtLeast && T - (rc?.lastGoldAt ?? -1e9) >= C.goldMinGap && pickPurchase(w.shop, u.items, u.gold, u.def!.dd.tags[0])) return 'gold';
  return '';
}
/** 这个位置现在安全吗（只用己方视野里看得到的敌人）。 */
export function isSafe(w: World, u: Unit, rc: Pick<RcState, 'hurtAt'>): boolean {
  const S = BOT_RECALL_CFG.safe; const T = w.time;
  if (T - rc.hurtAt < S.noHurtSeconds) return false;
  for (let _i1 = 0, _a1 = w.units; _i1 < _a1.length; _i1++) { const o = _a1[_i1];
    if (!o.alive || o.team === u.team) { continue; }
    if (o.kind === 'champion') { if (w.isVisibleTo(o, u.team) && dist(o, u) < S.enemyChampRange) return false; }
    else if (o.kind === 'minion') { if (o.target === u || (w.isVisibleTo(o, u.team) && dist(o, u) < S.enemyMinionRange)) return false; }
    else if (o.kind === 'turret') { if (o.targetable && w.isVisibleTo(o, u.team) && dist(o, u) < o.range + S.enemyTurretExtra) return false; }
    else if (o.kind === 'monster') { if (o.target === u) return false; }
  }
  return true;
}

/** 返回 true = 这一次思考已被回城占用（正在回城 / 刚开始回城 / 在泉水停留买装备），ai.ts 不再下别的命令。 */
export function botRecall(w: World, u: Unit): boolean {
  const R = w.recall; const C = BOT_RECALL_CFG; if (!R || !C.enabled) return false;
  const T = w.time; const ai = u.ai;
  const rc: RcState = (ai.rc ??= { hp: u.hp, hurtAt: -1e9, retryAt: 0, active: false, lastRecallAt: -1e9, lastGoldAt: -1e9, stayUntil: 0, why: '' });
  if (u.hp < rc.hp - 0.5) rc.hurtAt = T; rc.hp = u.hp;
  const st = R.state(u);
  if (st) { // 引导中：附近出现敌方英雄就取消，否则原地等
    const near = w.units.some(o => o.alive && o.team !== u.team && o.kind === 'champion' && o.targetable && w.isVisibleTo(o, u.team) && dist(o, u) < C.abort.enemyChampRange);
    if (near && st.endAt - T > C.abort.noAbortLeft) { R.cancel(u, 'ai'); rc.active = false; rc.retryAt = T + C.abort.retryAfterAbort; return false; }
    return true;
  }
  if (rc.active) { // 刚才在回城，现在没有了：到达（在出生点）或被打断
    rc.active = false;
    if (dist(u, { x: u.spawn[0], z: u.spawn[1] }) < 60) { rc.stayUntil = T + C.shopStay; ai.home = true; ai.retreat = 0; u.target = null; }
    else rc.retryAt = T + C.abort.retryAfterInterrupt;
  }
  if (rc.stayUntil > T) return true; // 到泉水后先停几秒让 aiShop 买完
  if (T < C.minTime || T < rc.retryAt || !u.alive || w.canShop(u)) return false;
  const why = recallWhy(w, u, rc); if (!why || !isSafe(w, u, rc)) return false;
  if (R.start(u) !== 'ok') return false;
  rc.active = true; rc.why = why; rc.lastRecallAt = T; if (why === 'gold') rc.lastGoldAt = T;
  return true;
}
