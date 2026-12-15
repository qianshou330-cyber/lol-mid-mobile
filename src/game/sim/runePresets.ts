/**
 * gameplay1 B2 手游符文预设：6 个定位（手游同款：射手 / 战士 / 法师 / 坦克 / 刺客 / 辅助）各一页完整符文，英雄按定位自动套用。
 * 数据在 config/runes_wr.json（presets / classes）；页出自 wildriftalpha 英雄页（第三方，非官方，推测，未核实）；定位 = Data Dragon tags[0]。
 * 没有随机、没有数学函数；模拟里（Runes.page）和界面共用。
 */
import WR_JSON from '../../../config/runes_wr.json';
import { validRunePage, RUNE_INFO, type RunePage } from './runeCatalog';

export type RuneClass = 'Marksman' | 'Fighter' | 'Mage' | 'Tank' | 'Assassin' | 'Support';
export const RUNE_CLASSES: RuneClass[] = ['Marksman', 'Fighter', 'Mage', 'Tank', 'Assassin', 'Support'];
export const CLASS_ZH: Record<RuneClass, string> = { Marksman: '射手', Fighter: '战士', Mage: '法师', Tank: '坦克', Assassin: '刺客', Support: '辅助' };
const J = WR_JSON as unknown as { presets: Record<RuneClass, RunePage>; classes: Record<string, RuneClass> };
const clone = (p: RunePage): RunePage => ({ keystone: p.keystone, primary: p.primary, minors: [p.minors[0], p.minors[1], p.minors[2]] as RunePage['minors'], secondary: p.secondary, secMinor: p.secMinor });
/** 某定位的预设页（副本；不含 source） */
export function presetPage(c: RuneClass): RunePage { return clone(J.presets[c]); }
/** 预设里所有符文 id（自检：必须都已实现） */
export function presetRuneIds(c: RuneClass): string[] { const p = J.presets[c]; return [p.keystone, ...p.minors, p.secMinor]; }
export const presetValid = (c: RuneClass) => validRunePage(J.presets[c]) && presetRuneIds(c).every(id => RUNE_INFO[id]?.impl);
/** 英雄的定位：先查 config 表，没有再看 Data Dragon tags[0]（tags 可能是数组或逗号分隔字符串），都没有 = null */
export function classOfChamp(champ: string | undefined | null, tags?: string[] | string | null): RuneClass | null {
  if (champ && J.classes[champ]) return J.classes[champ];
  const t = Array.isArray(tags) ? tags[0] : typeof tags === 'string' ? tags.split(',')[0]?.trim() : undefined;
  return t && (RUNE_CLASSES as string[]).includes(t) ? t as RuneClass : null;
}
/** 英雄的推荐页 = 他定位的预设页 */
const REF = new Map<RuneClass, RunePage>(); // 共享只读副本（模拟里每次伤害都会查页，不要每次新建）
export function presetForChamp(champ: string | undefined | null, tags?: string[] | string | null): RunePage | null { const c = classOfChamp(champ, tags); if (!c) return null; let p = REF.get(c); if (!p) REF.set(c, p = Object.freeze(clone(J.presets[c])) as RunePage); return p; }
/** 页恰好等于哪个定位的预设（界面用：显示选的是哪个定位）；不等于任何预设 = null */
export function classOfPage(p: RunePage | null | undefined): RuneClass | null {
  if (!p) return null; const k = JSON.stringify(clone(p));
  return RUNE_CLASSES.find(c => JSON.stringify(clone(J.presets[c])) === k) ?? null;
}
