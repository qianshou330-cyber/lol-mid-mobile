/**
 * 局内商店 第 4 批：推荐页的数据与取法（纯函数，不碰界面、不碰模拟，不影响哈希）。
 * 数据：config/shop_recommend.json（tools/convert/itemshop_rec.py 从 wad 转出，只含装备编号）：
 *   - Map12 Modes/ARAM → mItemShopData {3aa66e1b}（ItemShopGameModeData）：消费品 / 鞋子快速购买列表、推荐回退（RecFallbackMapId 12 / RecFallbackModeName "HA"）；
 *   - 英雄 bin 的 ItemRecommendationOverrideSet 里 mMapID=12、mModeNameStringId="ARAM" 的那条：StartingItemBundles（起始组合）+ mRecItemRanges（按顺序的推荐档，档上可有 MaxCompletedItems）。
 * wad 里没有写「客户端怎么从这些档里挑出当前三张卡」的算法，下面的取法是**我们的解读，未核实**：
 *   1. 背包为空（没有任何装备）→ 三张卡 = StartingItemBundles（最多 3 个）；
 *   2. 否则按档的顺序走：某档设了 MaxCompletedItems 而「已成型装备数」超过它 → 跳过；背包里已有该档里的任意一件 → 视为这一档已完成，跳过；
 *      最后一档当作兜底池：不因为持有其中一件就整档跳过，只去掉已持有的件；
 *      第一个没跳过的档的前 3 件（去掉已持有的）= 三张卡；
 *   3. 「常规配装」一行 = 之后没跳过的档里的装备（去重、去掉已持有，最多 9 件）；起始阶段则是所有没跳过的档的装备。
 *   「已成型装备」同样是我们的定义（未核实）：配方里有部件（from 非空）且不再合成别的（into 为空）。
 * 没有 ARAM 覆盖的英雄（wad 里就没有）→ 空页，不补数据。
 * 提交 C：峡谷（map11 / CLASSIC）同一套取法、同一个数据格式（config/shop_recommend.json 的 map11 段）：只取没有 mPosition 的覆盖；
 * 只有分路覆盖的英雄（Amumu）、没有覆盖的英雄、有两条分不清的英雄（Zed）都留空。
 */
import REC from '../../config/shop_recommend.json';

export interface RecCard { items: { id: string; n: number }[] }
export interface RecResult {
  /** start = 背包为空，用起始组合；ranges = 按档推荐；empty = 这个英雄 wad 里没有 ARAM 推荐；off = 这张图没有推荐数据 */
  stage: 'start' | 'ranges' | 'empty' | 'off';
  cards: RecCard[]; row: string[];
  /** empty 时的原因：none = 没有这张图 / 模式的覆盖；ambiguous = 有两条覆盖，分不清哪条（未核实）；position = 只有分路覆盖（峡谷 Amumu），不替玩家挑分路；done = 所有档都走完了 */
  why?: 'none' | 'ambiguous' | 'done' | 'position';
}
interface Range { max: number | null; items: string[] }
interface ChampRec { set: string; starting: string[][]; ranges: Range[] }
interface MapRec { champions: Record<string, ChampRec>; noAramOverride: string[]; ambiguous: Record<string, string[]>; positionOnly?: string[]; boots: QuickBuy; consumables: QuickBuy }
export interface QuickBuy { items: string[]; rows: number | null; defaultIndex: number | null; sortPopularToFront: boolean }
const MAPS: Record<string, MapRec | undefined> = { map12: (REC as any).map12, map11: (REC as any).map11 };
const M12 = MAPS.map12!;

export const hasRecData = (mapId: string) => !!MAPS[mapId];
export const quickBuy = (mapId: string): { boots: string[]; consumables: string[] } | null => { const m = MAPS[mapId]; return m ? { boots: m.boots.items, consumables: m.consumables.items } : null; };
export const recChampions = (mapId = 'map12') => Object.keys(MAPS[mapId]?.champions ?? {});
export const recMissing = (mapId = 'map12') => { const m = MAPS[mapId]!; return { none: m.noAramOverride.slice(), ambiguous: Object.keys(m.ambiguous), positionOnly: (m.positionOnly ?? []).slice() }; };

const bundle = (ids: string[]): RecCard => { const m = new Map<string, number>(); for (const i of ids) m.set(i, (m.get(i) ?? 0) + 1); return { items: [...m].map(([id, n]) => ({ id, n })) }; };

/**
 * @param champ 英雄编号（"Annie"）；@param owned 背包装备编号；@param completed 已成型装备数（由调用方按配方算）
 */
export function recommend(mapId: string, champ: string, owned: string[], completed: number): RecResult {
  if (!hasRecData(mapId)) return { stage: 'off', cards: [], row: [] };
  const M = MAPS[mapId]!; const c = M.champions[champ];
  if (!c) return { stage: 'empty', cards: [], row: [], why: M.ambiguous[champ] ? 'ambiguous' : M.positionOnly?.includes(champ) ? 'position' : 'none' };
  const own = new Set(owned);
  const last = c.ranges.length - 1; // 最后一档当作「兜底池」：不因为持有其中一件就整档跳过，只去掉已持有的件（未核实）
  const live = c.ranges.filter((r, k) => (r.max == null || completed <= r.max) && (k === last || !r.items.some(i => own.has(i))));
  const rest = (from: number) => { const seen = new Set<string>(); const out: string[] = []; for (const r of live.slice(from)) for (const i of r.items) if (!own.has(i) && !seen.has(i)) { seen.add(i); out.push(i); } return out.slice(0, 9); };
  if (!owned.length) return { stage: 'start', cards: c.starting.slice(0, 3).map(bundle), row: rest(0) };
  if (!live.length) return { stage: 'empty', cards: [], row: [], why: 'done' };
  return { stage: 'ranges', cards: live[0].items.filter(i => !own.has(i)).slice(0, 3).map(i => bundle([i])), row: rest(1) };
}

/** 推荐栏下一件该买什么（T-31 hud_fix2）。
 *  recommend() 只按出装档给出成品编号，不管金币 —— 这是局内推荐条显示「卢登的回声 2750」而玩家只有 100 金的原因。
 *  这里在成品配方树里选：买得起成品就推荐成品；否则推荐买得起的最贵部件；都买不起就推荐最便宜的那件部件（作为下一件目标，按钮仍是 .no）。
 *  差价只读调用方传入的 plan（即 RecipeBook.plan：已有部件计入，根节点自身不并入）。不在商店里的部件跳过（例如价格 < 300 被商店过滤掉的荧尘）。
 */
export function nextAffordable(
  goalIds: string[],
  gold: number,
  items: { id: string; name: string; price: number }[],
  recipes: { node(id: string): { name: string; from: string[] } | undefined } | null,
  plan: (id: string) => { cost: number } | null,
): string | null {
  const find = (id: string) => items.find(i => i.id === id) ?? items.find(i => recipes?.node(id)?.name === i.name);
  const partsOf = (id: string) => {
    const out: string[] = [];
    const walk = (x: string) => { const n = recipes?.node(x); if (!n) return; for (const f of n.from) { if (!out.includes(f)) out.push(f); walk(f); } };
    walk(id); return out;
  };
  for (const goal of goalIds) {
    const g = find(goal); if (!g) continue;
    const gc = plan(g.id)?.cost ?? g.price;
    if (gc <= gold) return g.id;
    const priced = partsOf(g.id).map(id => {
      const it = find(id); if (!it) return null;
      const cost = plan(it.id)?.cost ?? it.price;
      return cost > 0 ? { id: it.id, cost } : null;
    }).filter((x): x is { id: string; cost: number } => !!x);
    const aff = priced.filter(p => p.cost <= gold);
    if (aff.length) return aff.sort((a, b) => b.cost - a.cost || a.id.localeCompare(b.id))[0].id;
    if (priced.length) return priced.sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id))[0].id;
    return g.id;
  }
  return null;
}
