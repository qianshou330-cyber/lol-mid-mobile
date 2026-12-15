import cfg from '../../config/maps.json';

/** 地图配置（游戏层）：按地图 ID 参数化（map12 嚎哭深渊 / map11 召唤师峡谷 …），来自 config/maps.json。 */
export type CamSpec = [number, number, number, number, number];
export interface MapConfig {
  id: string; title: string; titleEn: string; mode: string; variant: string;
  minionPrefix: string; skipUnits: string[];
  lanes: Record<string, [[number, number], [number, number]]>; showcaseLane: string;
  center: [number, number];
  views: Record<string, { label: string; cam: CamSpec | 'brush' }>;
  defaultView: string;
  /** false = 只看静态地图，不摆 5v5 英雄和小兵（M5.1 峡谷） */
  showcase?: boolean;
}
const MAPS = (cfg as unknown as { maps: Record<string, Omit<MapConfig, 'id'>> }).maps;
export const MAP_IDS = Object.keys(MAPS);
export function mapConfig(id: string): MapConfig {
  const m = MAPS[id]; if (!m) throw new Error(`未配置的地图 ${id}（config/maps.json）`);
  return { id, ...m };
}
