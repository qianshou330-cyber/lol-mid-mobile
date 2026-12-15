/**
 * gameplay1 B2 手游符文 WR4：选人界面的符文页 → 开局配置（纯函数 + localStorage 记住上次选择，同 sumLoadout.ts 的做法）。
 * - 每个模式（大乱斗 / 峡谷）存一页；null = 「推荐页」= 跟随所选英雄的默认页（config/runes_wr.json，wildriftalpha 第三方，推测）。
 * - 开局装配：只有真人自己选了自定义页的座位进 RuneSetup；其他座位（含电脑）在模拟里用默认页（Runes.page 的回退）。
 * - 不进模拟随机，只在开局前算一次，经 World.runes.configure(RuneSetup) 交给模拟（界面不直接改世界）。
 */
import WR_JSON from '../../config/runes_wr.json';
import { validRunePage, type RunePage } from '../game/sim/runeCatalog';
import { presetForChamp, classOfPage } from '../game/sim/runePresets';
import type { RuneSetup } from '../game/sim/runes';

export const WR_VERSION = (WR_JSON as unknown as { version: string }).version;
/** 英雄的推荐页 = 他定位的预设页（定位表见 config/runes_wr.json classes；没有定位 = null → 模拟里不带符文） */
export function defaultPageFor(champ: string | undefined | null, tags?: string[] | string | null): RunePage | null { const p = presetForChamp(champ, tags); return p ? strip(p) : null; }
/** 只留页本身的 5 个字段（默认页 json 里还带 source） */
export function strip(p: RunePage): RunePage { return { keystone: p.keystone, primary: p.primary, minors: [p.minors[0], p.minors[1], p.minors[2]] as RunePage['minors'], secondary: p.secondary, secMinor: p.secMinor }; }
const KEY = (classic: boolean) => `aram3d.runes.${classic ? 'classic' : 'aram'}`;
/** 读上次选择；没存过 / 不合法 / 存的是推荐页 → null */
export function loadRunePage(classic: boolean): RunePage | null {
  try { const v = JSON.parse(globalThis.localStorage?.getItem(KEY(classic)) ?? 'null'); if (validRunePage(v) && classOfPage(v)) return strip(v); } catch { /* 没存过 */ }
  return null;
}
export function saveRunePage(classic: boolean, p: RunePage | null) { try { if (p) globalThis.localStorage?.setItem(KEY(classic), JSON.stringify(strip(p))); else globalThis.localStorage?.removeItem(KEY(classic)); } catch { /* 隐私模式等 */ } }
/** 开局配置：seats = 座位号 → 自定义页（没有 / 不合法的座位不进配置 = 用默认页）。没有任何自定义页 → null（不调 configure，同旧行为） */
export function buildRuneSetup(picks: Record<number, unknown>): RuneSetup | null {
  const pages: Record<number, RunePage> = {}; for (const [k, p] of Object.entries(picks)) if (validRunePage(p) && +k >= 0 && +k <= 9) pages[+k] = strip(p);
  return Object.keys(pages).length ? { pages } : null;
}
