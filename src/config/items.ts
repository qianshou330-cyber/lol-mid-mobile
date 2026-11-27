import type { HeroId } from '../types/hero';
import type { ItemCategory, ItemConfig } from '../types/game';

export const ITEM_CATEGORY_LABELS: Record<'all' | ItemCategory, string> = {
  all: '推荐/全部',
  physical: '物理',
  magic: '法术',
  defense: '防御',
  boots: '鞋子',
};

/**
 * 22 Authentic Official Riot Items across 4 Wild Rift Categories with real
 * Component -> Completed Item build trees, automatic gold discounting & 70% sell refund!
 */
export const SHOP_ITEMS: ItemConfig[] = [
  // ===== Tier 1 Starter & Component Items =====
  {
    id: 'long_sword',
    name: '长剑',
    cost: 350,
    category: 'physical',
    tier: 1,
    ddragonItemId: '1036',
    localIconPath: './assets/ui/items/1036.png',
    shortStats: '+12 攻击力',
    bonusAd: 12,
  },
  {
    id: 'dagger',
    name: '短剑',
    cost: 300,
    category: 'physical',
    tier: 1,
    ddragonItemId: '1042',
    localIconPath: './assets/ui/items/1042.png',
    shortStats: '+12% 攻击速度',
    bonusAttackSpeed: 0.12,
  },
  {
    id: 'amp_tome',
    name: '增幅典籍',
    cost: 400,
    category: 'magic',
    tier: 1,
    ddragonItemId: '1052',
    localIconPath: './assets/ui/items/1052.png',
    shortStats: '+22 法术强度',
    bonusAp: 22,
  },
  {
    id: 'ruby_crystal',
    name: '红水晶',
    cost: 400,
    category: 'defense',
    tier: 1,
    ddragonItemId: '1028',
    localIconPath: './assets/ui/items/1028.png',
    shortStats: '+160 最大生命',
    bonusHp: 160,
  },
  {
    id: 'cloth_armor',
    name: '布甲',
    cost: 300,
    category: 'defense',
    tier: 1,
    ddragonItemId: '1029',
    localIconPath: './assets/ui/items/1029.png',
    shortStats: '+16 护甲',
    bonusArmor: 16,
  },
  {
    id: 'null_magic',
    name: '抗魔斗篷',
    cost: 400,
    category: 'defense',
    tier: 1,
    ddragonItemId: '1033',
    localIconPath: './assets/ui/items/1033.png',
    shortStats: '+22 魔法抗性',
    bonusMr: 22,
  },
  {
    id: 'boots_speed',
    name: '速度之靴',
    cost: 400,
    category: 'boots',
    tier: 1,
    ddragonItemId: '1001',
    localIconPath: './assets/ui/items/1001.png',
    shortStats: '+0.45 移动速度',
    bonusMoveSpeed: 0.45,
  },
  {
    id: 'dorans_blade',
    name: '多兰之刃',
    cost: 450,
    category: 'physical',
    tier: 1,
    ddragonItemId: '1055',
    localIconPath: './assets/ui/items/1055.png',
    shortStats: '+14 攻击力 · +90 生命',
    bonusAd: 14,
    bonusHp: 90,
  },
  {
    id: 'dorans_ring',
    name: '多兰之戒',
    cost: 400,
    category: 'magic',
    tier: 1,
    ddragonItemId: '1056',
    localIconPath: './assets/ui/items/1056.png',
    shortStats: '+24 法强 · +80 生命',
    bonusAp: 24,
    bonusHp: 80,
  },

  // ===== Tier 2 Boots =====
  {
    id: 'berserkers_greaves',
    name: '狂战士胫甲',
    cost: 900,
    category: 'boots',
    tier: 2,
    buildsFrom: ['boots_speed', 'dagger'],
    ddragonItemId: '3006',
    localIconPath: './assets/ui/items/3006.png',
    shortStats: '+0.85 移速 · +28% 攻速',
    bonusMoveSpeed: 0.85,
    bonusAttackSpeed: 0.28,
  },
  {
    id: 'sorcerers_shoes',
    name: '法师之靴',
    cost: 900,
    category: 'boots',
    tier: 2,
    buildsFrom: ['boots_speed', 'amp_tome'],
    ddragonItemId: '3020',
    localIconPath: './assets/ui/items/3020.png',
    shortStats: '+0.85 移速 · +32 法强',
    bonusMoveSpeed: 0.85,
    bonusAp: 32,
  },
  {
    id: 'plated_steelcaps',
    name: '铁板靴',
    cost: 900,
    category: 'boots',
    tier: 2,
    buildsFrom: ['boots_speed', 'cloth_armor'],
    ddragonItemId: '3047',
    localIconPath: './assets/ui/items/3047.png',
    shortStats: '+0.85 移速 · +32 护甲 · +80 生命',
    bonusMoveSpeed: 0.85,
    bonusArmor: 32,
    bonusHp: 80,
  },

  // ===== Tier 2 Physical Core Items =====
  {
    id: 'black_cleaver',
    name: '黑色切割者',
    cost: 1450,
    category: 'physical',
    tier: 2,
    buildsFrom: ['long_sword', 'ruby_crystal'],
    ddragonItemId: '3071',
    localIconPath: './assets/ui/items/3071.png',
    shortStats: '+42 攻击力 · +320 生命 · +18 护甲',
    bonusAd: 42,
    bonusHp: 320,
    bonusArmor: 18,
  },
  {
    id: 'blade_ruined_king',
    name: '破败王者之刃',
    cost: 1550,
    category: 'physical',
    tier: 2,
    buildsFrom: ['long_sword', 'dagger'],
    ddragonItemId: '3153',
    localIconPath: './assets/ui/items/3153.png',
    shortStats: '+44 攻击力 · +32% 攻速 · +120 生命',
    bonusAd: 44,
    bonusAttackSpeed: 0.32,
    bonusHp: 120,
  },
  {
    id: 'infinity_edge',
    name: '无尽之刃',
    cost: 1650,
    category: 'physical',
    tier: 2,
    buildsFrom: ['long_sword', 'long_sword'],
    ddragonItemId: '3031',
    localIconPath: './assets/ui/items/3031.png',
    shortStats: '+72 攻击力 · +18% 攻速',
    bonusAd: 72,
    bonusAttackSpeed: 0.18,
  },
  {
    id: 'trinity_force',
    name: '三相之力',
    cost: 1700,
    category: 'physical',
    tier: 2,
    buildsFrom: ['long_sword', 'dagger', 'ruby_crystal'],
    ddragonItemId: '3078',
    localIconPath: './assets/ui/items/3078.png',
    shortStats: '+40 攻击力 · +25% 攻速 · +280 生命 · +0.4 移速',
    bonusAd: 40,
    bonusAttackSpeed: 0.25,
    bonusHp: 280,
    bonusMoveSpeed: 0.4,
  },

  // ===== Tier 2 Magic Core Items =====
  {
    id: 'ludens_echo',
    name: '卢登的回声',
    cost: 1500,
    category: 'magic',
    tier: 2,
    buildsFrom: ['amp_tome', 'amp_tome'],
    ddragonItemId: '6655',
    localIconPath: './assets/ui/items/6655.png',
    shortStats: '+86 法术强度 · +140 生命',
    bonusAp: 86,
    bonusHp: 140,
  },
  {
    id: 'zhonyas_hourglass',
    name: '中娅沙漏',
    cost: 1500,
    category: 'magic',
    tier: 2,
    buildsFrom: ['amp_tome', 'cloth_armor'],
    ddragonItemId: '3157',
    localIconPath: './assets/ui/items/3157.png',
    shortStats: '+74 法强 · +45 护甲',
    bonusAp: 74,
    bonusArmor: 45,
  },
  {
    id: 'rabadons_deathcap',
    name: '灭世者的死亡之帽',
    cost: 1750,
    category: 'magic',
    tier: 2,
    buildsFrom: ['amp_tome', 'amp_tome'],
    ddragonItemId: '3089',
    localIconPath: './assets/ui/items/3089.png',
    shortStats: '+138 法术强度',
    bonusAp: 138,
  },

  // ===== Tier 2 Defense Core Items =====
  {
    id: 'sunfire_aegis',
    name: '日炎圣盾',
    cost: 1450,
    category: 'defense',
    tier: 2,
    buildsFrom: ['ruby_crystal', 'cloth_armor'],
    ddragonItemId: '3068',
    localIconPath: './assets/ui/items/3068.png',
    shortStats: '+440 生命 · +50 护甲',
    bonusHp: 440,
    bonusArmor: 50,
  },
  {
    id: 'randuins_omen',
    name: '兰顿之兆',
    cost: 1500,
    category: 'defense',
    tier: 2,
    buildsFrom: ['ruby_crystal', 'cloth_armor'],
    ddragonItemId: '3143',
    localIconPath: './assets/ui/items/3143.png',
    shortStats: '+380 生命 · +62 护甲',
    bonusHp: 380,
    bonusArmor: 62,
  },
  {
    id: 'spirit_visage',
    name: '振奋盔甲',
    cost: 1450,
    category: 'defense',
    tier: 2,
    buildsFrom: ['ruby_crystal', 'null_magic'],
    ddragonItemId: '3065',
    localIconPath: './assets/ui/items/3065.png',
    shortStats: '+420 生命 · +56 魔抗',
    bonusHp: 420,
    bonusMr: 56,
  },
];

export const ITEM_BY_ID = new Map<string, ItemConfig>(SHOP_ITEMS.map((it) => [it.id, it]));

/** Hero-tailored Wild Rift recommended core build paths */
export const HERO_RECOMMENDED_BUILDS: Record<HeroId, string[]> = {
  yasuo: ['long_sword', 'boots_speed', 'berserkers_greaves', 'blade_ruined_king', 'infinity_edge', 'black_cleaver', 'randuins_omen'],
  lee_sin: ['long_sword', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'trinity_force', 'sunfire_aegis', 'spirit_visage'],
  ezreal: ['long_sword', 'boots_speed', 'berserkers_greaves', 'trinity_force', 'blade_ruined_king', 'infinity_edge', 'zhonyas_hourglass'],
  garen: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'sunfire_aegis', 'trinity_force', 'spirit_visage'],
  annie: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'rabadons_deathcap', 'zhonyas_hourglass', 'spirit_visage'],
  lux: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'rabadons_deathcap', 'zhonyas_hourglass', 'spirit_visage'],
  zed: ['long_sword', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'infinity_edge', 'blade_ruined_king', 'randuins_omen'],
  riven: ['long_sword', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'trinity_force', 'infinity_edge', 'spirit_visage'],
  darius: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'black_cleaver', 'randuins_omen', 'spirit_visage'],
  vayne: ['dagger', 'boots_speed', 'berserkers_greaves', 'blade_ruined_king', 'infinity_edge', 'trinity_force', 'randuins_omen'],
  // Top (+4)
  malphite: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'sunfire_aegis', 'randuins_omen', 'spirit_visage', 'zhonyas_hourglass'],
  fiora: ['long_sword', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'blade_ruined_king', 'black_cleaver', 'spirit_visage'],
  jax: ['dagger', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'blade_ruined_king', 'randuins_omen', 'spirit_visage'],
  nasus: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'sunfire_aegis', 'spirit_visage', 'randuins_omen'],
  // Mid (+4)
  ahri: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'rabadons_deathcap', 'zhonyas_hourglass', 'spirit_visage'],
  akali: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'zhonyas_hourglass', 'rabadons_deathcap', 'spirit_visage'],
  katarina: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'rabadons_deathcap', 'zhonyas_hourglass', 'blade_ruined_king'],
  fizz: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'zhonyas_hourglass', 'rabadons_deathcap', 'spirit_visage'],
  // Jungle (+6)
  master_yi: ['dagger', 'boots_speed', 'berserkers_greaves', 'blade_ruined_king', 'infinity_edge', 'trinity_force', 'randuins_omen'],
  vi: ['long_sword', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'black_cleaver', 'sunfire_aegis', 'spirit_visage'],
  amumu: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'sunfire_aegis', 'zhonyas_hourglass', 'randuins_omen', 'spirit_visage'],
  khazix: ['long_sword', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'infinity_edge', 'blade_ruined_king', 'randuins_omen'],
  xin_zhao: ['long_sword', 'boots_speed', 'plated_steelcaps', 'trinity_force', 'blade_ruined_king', 'black_cleaver', 'randuins_omen'],
  jarvan_iv: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'black_cleaver', 'sunfire_aegis', 'randuins_omen', 'spirit_visage'],
  // ADC (+5)
  jinx: ['dagger', 'boots_speed', 'berserkers_greaves', 'infinity_edge', 'blade_ruined_king', 'trinity_force', 'randuins_omen'],
  ashe: ['dagger', 'boots_speed', 'berserkers_greaves', 'blade_ruined_king', 'infinity_edge', 'trinity_force', 'randuins_omen'],
  caitlyn: ['long_sword', 'boots_speed', 'berserkers_greaves', 'infinity_edge', 'blade_ruined_king', 'trinity_force', 'randuins_omen'],
  miss_fortune: ['long_sword', 'boots_speed', 'berserkers_greaves', 'infinity_edge', 'black_cleaver', 'blade_ruined_king', 'randuins_omen'],
  lucian: ['long_sword', 'boots_speed', 'berserkers_greaves', 'trinity_force', 'infinity_edge', 'blade_ruined_king', 'black_cleaver'],
  // Support (+6)
  blitzcrank: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'sunfire_aegis', 'randuins_omen', 'spirit_visage', 'zhonyas_hourglass'],
  thresh: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'sunfire_aegis', 'randuins_omen', 'spirit_visage', 'zhonyas_hourglass'],
  leona: ['ruby_crystal', 'boots_speed', 'plated_steelcaps', 'sunfire_aegis', 'randuins_omen', 'spirit_visage', 'black_cleaver'],
  nami: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'zhonyas_hourglass', 'rabadons_deathcap', 'spirit_visage'],
  lulu: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'zhonyas_hourglass', 'rabadons_deathcap', 'spirit_visage'],
  soraka: ['amp_tome', 'boots_speed', 'sorcerers_shoes', 'ludens_echo', 'zhonyas_hourglass', 'rabadons_deathcap', 'spirit_visage'],
};

/**
 * Computes component consumption & effective upgrade cost when buying a Tier 2 item!
 * If the hero already owns components listed in `item.buildsFrom`, those slots are
 * consumed cleanly and their cost is subtracted from the completed item's price.
 */
export function resolveItemPurchase(
  item: ItemConfig,
  ownedItemIds: readonly string[],
): { effectiveCost: number; consumedIndices: number[]; finalSlotCount: number } {
  const consumedIndices: number[] = [];
  let discount = 0;

  if (item.buildsFrom && item.buildsFrom.length > 0) {
    const used = new Set<number>();
    for (const compId of item.buildsFrom) {
      const idx = ownedItemIds.findIndex((id, i) => id === compId && !used.has(i));
      if (idx >= 0) {
        used.add(idx);
        consumedIndices.push(idx);
        discount += ITEM_BY_ID.get(compId)?.cost ?? 0;
      }
    }
  }

  return {
    effectiveCost: Math.max(0, item.cost - discount),
    consumedIndices,
    finalSlotCount: ownedItemIds.length - consumedIndices.length + 1,
  };
}

export function getItemSellRefund(item: ItemConfig): number {
  return Math.round(item.cost * 0.7);
}

export interface ItemGoldEfficiencyInfo {
  statValueGold: number;
  efficiencyPct: number;
  grade: 'S' | 'A' | 'B';
  breakdown: string[];
}

/**
 * Calibrated Wild Rift Gold Efficiency calculator (methodology from `changchiyou/wildrift-gold-efficiency`),
 * anchored directly to our in-game Tier-1 base components so every pure base component scores exactly 100.0%:
 * AD: 350/12 (29.17G), AP: 400/22 (18.18G), HP: 400/160 (2.50G),
 * Armor: 300/16 (18.75G), MR: 400/22 (18.18G), AS: 300/12 (25.00G/%), MS: 400/0.45 (888.89G/unit).
 */
export function computeItemGoldEfficiency(item: ItemConfig): ItemGoldEfficiencyInfo {
  const breakdown: string[] = [];
  let goldVal = 0;

  if (item.bonusAd) {
    const v = item.bonusAd * (350 / 12);
    goldVal += v;
    breakdown.push(`攻击力 +${item.bonusAd} (${Math.round(v)}G)`);
  }
  if (item.bonusAp) {
    const v = item.bonusAp * (400 / 22);
    goldVal += v;
    breakdown.push(`法强 +${item.bonusAp} (${Math.round(v)}G)`);
  }
  if (item.bonusHp) {
    const v = item.bonusHp * (400 / 160);
    goldVal += v;
    breakdown.push(`生命 +${item.bonusHp} (${Math.round(v)}G)`);
  }
  if (item.bonusArmor) {
    const v = item.bonusArmor * (300 / 16);
    goldVal += v;
    breakdown.push(`护甲 +${item.bonusArmor} (${Math.round(v)}G)`);
  }
  if (item.bonusMr) {
    const v = item.bonusMr * (400 / 22);
    goldVal += v;
    breakdown.push(`魔抗 +${item.bonusMr} (${Math.round(v)}G)`);
  }
  if (item.bonusAttackSpeed) {
    const pct = Math.round(item.bonusAttackSpeed * 100);
    const v = pct * (300 / 12);
    goldVal += v;
    breakdown.push(`攻速 +${pct}% (${Math.round(v)}G)`);
  }
  if (item.bonusMoveSpeed) {
    const v = item.bonusMoveSpeed * (400 / 0.45);
    goldVal += v;
    breakdown.push(`移速 +${item.bonusMoveSpeed.toFixed(2)} (${Math.round(v)}G)`);
  }

  const statValueGold = Math.round(goldVal);
  const efficiencyPct = item.cost > 0 ? Math.round((statValueGold / item.cost) * 1000) / 10 : 100;
  const grade: 'S' | 'A' | 'B' = efficiencyPct >= 150 ? 'S' : efficiencyPct >= 115 ? 'A' : 'B';
  return { statValueGold, efficiencyPct, grade, breakdown };
}

/** Returns up to 2 Wild Rift quick-buy recommended items for the top-left HUD popup! */
export function getRecommendedNextItems(
  heroId: HeroId,
  ownedItemIds: readonly string[],
  gold: number,
): string[] {
  const build = HERO_RECOMMENDED_BUILDS[heroId] ?? HERO_RECOMMENDED_BUILDS.yasuo;
  const ownedCounts = new Map<string, number>();
  for (const id of ownedItemIds) ownedCounts.set(id, (ownedCounts.get(id) ?? 0) + 1);

  const candidates: string[] = [];
  for (const itemId of build) {
    const item = ITEM_BY_ID.get(itemId);
    if (!item) continue;
    // Skip already owned completed items (or Tier 1 if we already own the Tier 2 that builds from it)
    if (item.tier === 2 && (ownedCounts.get(itemId) ?? 0) > 0) continue;
    if (item.tier === 1) {
      if ((ownedCounts.get(itemId) ?? 0) > 0) continue;
      // Don't recommend starter component if player already owns a completed Tier 2 item from the build using it
      const upgradedOwned = build.some((bid) => {
        const bItem = ITEM_BY_ID.get(bid);
        return bItem?.tier === 2 && (ownedCounts.get(bid) ?? 0) > 0 && bItem.buildsFrom?.includes(itemId);
      });
      if (upgradedOwned) continue;
    }

    const plan = resolveItemPurchase(item, ownedItemIds);
    if (plan.finalSlotCount <= 6) {
      candidates.push(itemId);
    }
  }

  // Prioritize currently affordable items first, then next upcoming build step
  candidates.sort((a, b) => {
    const ia = ITEM_BY_ID.get(a)!;
    const ib = ITEM_BY_ID.get(b)!;
    const ca = resolveItemPurchase(ia, ownedItemIds).effectiveCost;
    const cb = resolveItemPurchase(ib, ownedItemIds).effectiveCost;
    const affordA = gold >= ca ? 0 : 1;
    const affordB = gold >= cb ? 0 : 1;
    if (affordA !== affordB) return affordA - affordB;
    return ia.tier === ib.tier ? ca - cb : ib.tier - ia.tier;
  });

  return candidates.slice(0, 2);
}
