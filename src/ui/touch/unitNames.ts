/**
 * 峡谷触屏目标信息框的单位显示名（德邦 15:28：防御塔显示被截断的内部名「Turret/CharacterRecords/…」）。
 * 名字全部来自原版 zh_CN lol.stringtable（assets_riot/raw/data/menu/en_us/lol.stringtable，zh_CN 包里放在 en_us 路径下），
 * key = 角色记录里写的 displayName（assets_riot/raw/cdragon/<角色>.bin.json 与 data/characters/turret/turret.bin 核对过对应关系）。
 * 只读 Unit.kind / sub / name，不改 sim 里的 name（日志 / 哈希不受影响）。
 */
import type { Unit } from '../../game/sim/world';

/** 防御塔：Turret/CharacterRecords/SR_<Outer|Inner|Inhibitor|Nexus> → turret.bin 里对应记录的 displayName */
const TURRET: Record<string, string> = {
  outer: '外防御塔', // game_character_displayname_TurretOuter
  inner: '内防御塔', // game_character_displayname_TurretInner
  inhibitor: '水晶防御塔', // game_character_displayname_TurretInhibitor
  nexus: '枢纽防御塔', // game_character_displayname_TurretNexus
  shrine: '节点尖塔', // 泉水塔 SRUAP_Turret_Order5 / SRUAP_MageCrystal：game_character_displayname_OrderTurretShrine / ChaosTurretShrine
};
/** 野怪：Unit.sub = 模型名去掉 _skinN（= 角色名）→ 该角色 bin 的 displayName */
const MONSTER: Record<string, string> = {
  sru_blue: '苍蓝雕纹魔像', // SRUBlue
  sru_red: '绯红印记树怪', // SRURed
  sru_gromp: '魔沼蛙', // Gromp
  sru_murkwolf: '大型暗影狼', // SRUMurkwolf
  sru_murkwolfmini: '暗影狼', // SRUMurkwolfMini
  sru_razorbeak: '深红锋喙鸟', // SRURazorbeak
  sru_razorbeakmini: '锋喙鸟', // SRURazorbeakMini
  sru_krug: '远古石甲虫', // SRUKrug
  sru_krugmini: '石甲虫', // SRUKrugMini
  sru_krugminimini: '小型石甲虫', // SRUKrugMiniMini
  sru_crab: '峡谷迅捷蟹', // Sru_Crab
  sru_baron: '纳什男爵', // Baron
  sru_riftherald: '峡谷先锋', // SRU_RiftHerald
  sru_riftherald_mercenary: '峡谷先锋', // SRU_RiftHerald
  sru_horde: '虚空巢虫', // SRU_Horde
  sru_dragon_air: '云霄亚龙', // SRUDragon_Air
  sru_dragon_chemtech: '炼金科技亚龙', // SRUDragon_Chemtech
  sru_dragon_earth: '山脉亚龙', // SRUDragon_Earth
  sru_dragon_elder: '远古巨龙', // SRUDragon_Elder
  sru_dragon_fire: '炼狱亚龙', // SRUDragon_Fire
  sru_dragon_hextech: '海克斯科技亚龙', // SRUDragon_Hextech
  sru_dragon_water: '海洋亚龙', // SRUDragon_Water
};

/** 目标信息框显示名：建筑 / 野怪按 stringtable；英雄、小兵（sim 里本来就是中文，不截断）照旧用 Unit.name */
export function riftUnitName(u: Unit): string {
  if (u.kind === 'turret') return TURRET[u.sub ?? ''] ?? '防御塔'; // 兜底 game_character_displayname_TurretNormal
  if (u.kind === 'inhibitor') return '召唤水晶'; // game_character_displayname_Inhibitor
  if (u.kind === 'nexus') return '水晶枢纽'; // game_character_displayname_Nexus
  if (u.kind === 'monster') return MONSTER[u.sub ?? ''] ?? u.name ?? '';
  return u.name || u.kind;
}
