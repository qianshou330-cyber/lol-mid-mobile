import cfg from '../../config/champions.json';

/** 英雄名单（数据层）：来自 config/champions.json，按需加载，不在代码里写死。 */
export interface RosterEntry { id: string; key: string; red: number; lolking?: number; playable?: boolean }
export const ROSTER: RosterEntry[] = (cfg.champions as { id: string; red: number; lolking?: number; playable?: boolean }[]).map(c => ({ ...c, key: c.id.toLowerCase() }));
/** M3 选英雄：config/champions.json 里有「playable」标记就按标记；还没有任何标记时默认首期 5 人可玩（M4 接入 20 英雄后由配置打开） */
const LEGACY_PLAYABLE = ['Annie', 'Ashe', 'Ezreal', 'Darius', 'Malphite'];
export function isPlayable(r: RosterEntry) { return ROSTER.some(c => c.playable !== undefined) ? !!r.playable : LEGACY_PLAYABLE.includes(r.id); }
export function rosterEntry(id: string): RosterEntry {
  return ROSTER.find(c => c.id.toLowerCase() === id.toLowerCase()) ?? { id, key: id.toLowerCase(), red: 1 };
}
/** 阵容：URL ?blue=Annie,Ashe,...&red=... 指定；缺省时两方都用名单前 5 个（红方用换色皮肤）。 */
export function lineup(params: URLSearchParams, n = 5): { blue: RosterEntry[]; red: RosterEntry[] } {
  const pick = (k: string) => (params.get(k)?.split(',').filter(Boolean).map(rosterEntry) ?? ROSTER).slice(0, n);
  const blue = pick('blue'); const red = params.has('red') ? pick('red') : blue;
  return { blue, red };
}
