import LISTS from '../../../config/shop_itemlists.json'; // gap 商店过滤：wad 里原版商店的物品清单（只含编号）
import WAD from '../../../config/items_wad.json';
/** 游戏逻辑层 · 简版商店：Data Dragon item.json（只取 Map12 可买、有基础属性的装备；不做合成/被动/主动，整件购买）。 */
export interface ItemStats { hp: number; mp: number; ad: number; ap: number; armor: number; mr: number; as: number; ms: number; msPct: number; hpRegen: number; lifesteal: number; crit: number }
export interface ShopItem { id: string; name: string; price: number; icon: string; stats: ItemStats; tags: string[]; depth: number }
const ZERO: ItemStats = { hp: 0, mp: 0, ad: 0, ap: 0, armor: 0, mr: 0, as: 0, ms: 0, msPct: 0, hpRegen: 0, lifesteal: 0, crit: 0 };
/** DD 打了 GoldPer 标签、但其实是普通属性件的（风暴狂涌：wad 是 90 法强 / 6% 移速 / 15 固定法穿；核实见 gaps/itemshop/2/README.md 的过滤提交一节） */
const GOLDPER_OK = new Set(['4646']);
/** 第 5 批：饮品 / 合剂 / 控制守卫 / 饰品。它们价格低于 300、带 Consumable / Trinket / Vision 标签、属性为空，会被下面的通用过滤挡掉，所以单独放行。
 *  'both' = 两张图都卖；'rift' = 只有峡谷（大乱斗没有 World.wards，原版大乱斗商店也没有控制守卫 / 侦察守卫 / 神谕透镜）。
 *  不放行：2141 帽子饮品（没有可核实的效果出处）、2033 腐败药水（DD 里不可购买、仅峡谷、inStore=false）——见 gaps/itemshop/5/README.md 缺口清单。 */
const SPECIAL: Record<string, 'both' | 'rift'> = { '2003': 'both', '2031': 'both', '2138': 'both', '2139': 'both', '2140': 'both', '2055': 'rift', '3340': 'rift', '3363': 'rift', '3364': 'rift' };
/** 大乱斗商店收紧例外：6 件 771 基础件（长剑 / 短剑 / 格斗手套 / 多兰之盾 / 多兰之刃 / 多兰之戒）。
 *  wad 的 ARAM itemLists 用的是常规编号（1036 / 1042 等），没有这 6 个 771 编号；但常规件或带 Lane、或价格低于 300，且价格与 771 套对不上（1036=350 vs 771036=400，1042=250 vs 771042=400）。
 *  程序裁定：商店不能缺基础件，没有依据换编号就保持 771 套，标「未核实」。详见 gaps/itemshop/tighten/README.md。 */
export const ARAM_KEEP_BASICS = new Set(['771036', '771042', '771051', '771054', '771055', '771056']);
export const zeroStats = (): ItemStats => ({ ...ZERO });
/** mapId：'map12'（大乱斗，默认，行为不变）或 'map11'（峡谷）。峡谷按 DD maps['11'] 过滤，并排除 6 位及以上编号（金铲铲 / 玉等非原版峡谷商店的件，程序 plan.md §8 裁定；这些件的 tags 为空，只能按编号认）。 */
export async function loadShop(version: string, mapId: string = 'map12'): Promise<ShopItem[]> {
  const mk = mapId.replace(/^map/, '');
  const rift = mk === '11';
  const base = `/riot/ddragon/${version}`;
  const d = (await (await fetch(`${base}/data/zh_CN/item.json`)).json()).data as Record<string, any>;
  const out: ShopItem[] = []; const listed = new Set<string>(((LISTS as any)[mapId]?.ids as string[]) ?? []);
  for (const [id, it] of Object.entries(d)) {
    const sp = SPECIAL[id];
    if (sp) {
      if ((sp === 'rift' && !rift) || !it.maps?.[mk] || !it.gold?.purchasable || out.some(o => o.name === it.name)) continue;
      out.push({ id, name: it.name, price: it.gold.total, icon: `${base}/img/item/${it.image.full}`, stats: { ...ZERO }, tags: it.tags ?? [], depth: it.depth ?? 1 }); continue;
    }
    if (!it.maps?.[mk] || !it.gold?.purchasable || it.gold.total < 300) continue;
    if (rift && id.length >= 6) continue;
    // 收紧提交：大乱斗以 wad 的 Map12/Modes/ARAM.itemLists 为允许清单。不在清单里的件默认不进商店（含原先靠 DD maps.453 放行的 77xxxx，以及 5 位的 3039）。
    // 例外只有 ARAM_KEEP_BASICS。itemLists 不是「商店可见目录」——里面还有 inStore 缺省 / 不可购买的变形装和旧编号（如 3117），那些仍走下面的 purchasable / inStore 规则，不因在清单里就强行放行。
    if (!rift && !listed.has(id) && !ARAM_KEEP_BASICS.has(id)) continue;
    if ((it.tags ?? []).some((t: string) => (t !== 'GoldPer' || !GOLDPER_OK.has(id)) && ['Consumable', 'Trinket', 'Jungle', 'Lane', 'GoldPer', 'Vision'].includes(t))) continue;
    if (it.requiredChampion || it.requiredAlly || it.inStore === false || it.hideFromAll) continue;
    const s = it.stats ?? {}; const st: ItemStats = {
      hp: s.FlatHPPoolMod ?? 0, mp: s.FlatMPPoolMod ?? 0, ad: s.FlatPhysicalDamageMod ?? 0, ap: s.FlatMagicDamageMod ?? 0, armor: s.FlatArmorMod ?? 0, mr: s.FlatSpellBlockMod ?? 0,
      as: s.PercentAttackSpeedMod ?? 0, ms: s.FlatMovementSpeedMod ?? 0, msPct: s.PercentMovementSpeedMod ?? 0, hpRegen: s.FlatHPRegenMod ?? 0, lifesteal: s.PercentLifeStealMod ?? 0, crit: s.FlatCritChanceMod ?? 0,
    };
    // DD 的 stats 为空、但 wad 有属性且在原版清单里的 5 位以下编号件（治疗宝珠 / 耀光 / 禁忌雕像）：收进来（ShopItem.stats 仍是 0，属性走 items.ts 读 wad）
    if (!Object.values(st).some(v => v) && !(id.length < 6 && listed.has(id) && Object.values((WAD as any).items[id]?.stats ?? {}).some(v => v))) continue;
    if (out.some(o => o.name === it.name)) continue;
    out.push({ id, name: it.name, price: it.gold.total, icon: `${base}/img/item/${it.image.full}`, stats: st, tags: it.tags ?? [], depth: it.depth ?? 1 });
  }
  return out.sort((a, b) => a.price - b.price);
}
/**
 * 出售系数（gap 商店第 3 批）。
 * wad 的 ItemData.sellBackModifier 有字段的按 wad（137 件 0.4、119 件 0.5、24 件 1.0、38 件 0.0 等，见 config/items_wad.json）。
 * 没有字段的件：在 wad 的 Map11 / Map12 地图常量（GameplayConstants {a6506f8a}）和物品商店数据里没有找到全局默认系数
 * （只有 mItemSellQueueTime = 0.25，语义未核实，不使用），所以回退到 0.7。0.7 是「非 wad 读数」：
 * 出处 = 英雄联盟 Wiki「Shop」页 Selling 一节（多数装备按总价 70% 出售）+ Data Dragon item.json 的 gold.sell（自检里逐件对过）。
 */
export const SELL_DEFAULT = 0.7;
export function sellRatio(id: string): { ratio: number; wad: boolean } {
  const m = (WAD as any).items[id]?.sellBackModifier;
  return typeof m === 'number' ? { ratio: m, wad: true } : { ratio: SELL_DEFAULT, wad: false };
}
/** 出售价 = 总价 × 系数，四舍五入（加 1e-6 防 350*0.7 = 244.99999999999997 这类浮点误差；对 Data Dragon gold.sell 逐件核对，商店 215 件全部一致（自检 itemshop_b3_check）） */
export function sellValue(id: string, total: number): number { return Math.round(total * sellRatio(id).ratio + 1e-6); }
export function addStats(a: ItemStats, b: ItemStats) { for (const k of Object.keys(a) as (keyof ItemStats)[]) a[k] += b[k]; }

/** AI 出装：按英雄定位给属性打分（性价比），只买成装（depth≥3）和鞋，钱不够买成装时买最划算的小件 */
const W: Record<string, Partial<ItemStats>> = {
  Mage: { ap: 2.2, mp: 0.08, hp: 0.12, mr: 0.6 },
  Marksman: { ad: 2.0, as: 90, lifesteal: 30, ms: 0.3 },
  Fighter: { ad: 1.8, hp: 0.3, armor: 1.0, as: 25 },
  Tank: { hp: 0.4, armor: 2.0, mr: 2.0, ap: 0.6 },
};
export function scoreItem(it: ShopItem, role: string) {
  const w = W[role] ?? W.Fighter; let s = 0;
  for (const [k, v] of Object.entries(w)) s += (it.stats[k as keyof ItemStats] ?? 0) * (v ?? 0);
  return s;
}
export function pickPurchase(items: ShopItem[], owned: string[], gold: number, role: string): ShopItem | null {
  if (owned.length >= 6) return null;
  const hasBoots = owned.some(id => items.find(i => i.id === id)?.tags.includes('Boots'));
  const cand = items.filter(i => !i.tags.includes('Consumable') && !i.tags.includes('Trinket') && !i.tags.includes('Vision') && !owned.includes(i.id) && i.price <= gold && (!i.tags.includes('Boots') || (!hasBoots && i.depth >= 2)));
  const finished = cand.filter(i => i.depth >= 3 || i.tags.includes('Boots'));
  const pool = finished.length ? finished : owned.length < 3 ? cand : []; // 小件最多 3 件，之后攒钱买成装
  let best: ShopItem | null = null, bs = 0;
  for (const it of pool) { const s = scoreItem(it, role) / Math.sqrt(it.price) * (it.depth >= 3 ? 1.6 : 1); if (s > bs) { bs = s; best = it; } }
  return best;
}
