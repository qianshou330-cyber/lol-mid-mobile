/**
 * gap 召唤师技能 B7：选人界面的召唤师技能选择 → 开局装配（纯函数 + localStorage 记住上次选择）。
 * - 可选技能 = config/summoners.json spells ∩ 本模式开放（rules.gameModes = bin mGameModes：大乱斗无惩戒 / 传送，峡谷无雪球）。
 *   规则还没加载时用下面的后备表（同一份 bin 读数：rules/summoners_ext.json + summoners.json 的 gameModes / zh.name）。
 * - 开局装配：真人座位 = 自己选的（不合法时按默认表）；电脑座位 = defaultLoadoutFor（大乱斗按英雄第一个标签，峡谷按分路，PLAN §7「推断」）。
 * - 不进模拟随机，只在开局前算一次，结果写进 MatchSetup.summoners / NetSetup.summoners。
 */
import { SUMMONER_CFG, defaultLoadoutFor, type SumLoadout, type SummonersRules } from '../game/sim/summoners';

export type SumPick = [string, string];
const FALLBACK: Record<string, { name: string; modes: ('ARAM' | 'CLASSIC')[] }> = {
  SummonerSmite: { name: '惩戒', modes: ['CLASSIC'] }, SummonerFlash: { name: '闪现', modes: ['ARAM', 'CLASSIC'] }, SummonerHeal: { name: '治疗术', modes: ['ARAM', 'CLASSIC'] },
  SummonerBarrier: { name: '屏障', modes: ['ARAM', 'CLASSIC'] }, SummonerBoost: { name: '净化', modes: ['ARAM', 'CLASSIC'] }, SummonerHaste: { name: '幽灵疾步', modes: ['ARAM', 'CLASSIC'] },
  SummonerDot: { name: '引燃', modes: ['ARAM', 'CLASSIC'] }, SummonerExhaust: { name: '虚弱', modes: ['ARAM', 'CLASSIC'] }, SummonerSnowball: { name: '标记', modes: ['ARAM'] },
  SummonerTeleport: { name: '传送', modes: ['CLASSIC'] },
};
const modeOf = (classic: boolean) => (classic ? 'CLASSIC' : 'ARAM');
/** 本模式可选的技能（按 config spells 顺序） */
export function sumChoices(classic: boolean, rules?: SummonersRules): { id: string; name: string; icon: string }[] {
  const mode = modeOf(classic); const out: { id: string; name: string; icon: string }[] = [];
  for (const [id, cfg] of Object.entries(SUMMONER_CFG.spells)) {
    const r = rules?.spells?.[id]; const fb = FALLBACK[id];
    const modes = r?.gameModes?.length ? r.gameModes : fb?.modes; if (!modes || !modes.includes(mode as any)) continue;
    out.push({ id, name: r?.zh?.name ?? fb?.name ?? id, icon: cfg.icons?.['0'] ?? '' });
  }
  return out;
}
/** 两格都在本模式可选、且不重复 */
export function validPick(classic: boolean, p: unknown, rules?: SummonersRules): p is SumPick {
  if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || typeof p[1] !== 'string' || p[0] === p[1]) return false;
  const ok = new Set(sumChoices(classic, rules).map(c => c.id)); return ok.has(p[0]) && ok.has(p[1]);
}
/** 首次（没存过）的默认选择：大乱斗 = 默认行（闪现 + 标记）；峡谷 = 自己分路那一行 */
export function firstPick(classic: boolean, role?: string, rules?: SummonersRules): SumPick {
  const d = defaultLoadoutFor(classic, role, undefined); if (validPick(classic, d, rules)) return d as SumPick;
  const c = sumChoices(classic, rules).map(x => x.id); return [c[0], c[1]];
}
const KEY = (classic: boolean) => `aram3d.summoners.${classic ? 'classic' : 'aram'}`;
/** 读上次选择（按模式分开存）；没有 / 不合法 → firstPick */
export function loadSumPick(classic: boolean, role?: string, rules?: SummonersRules): SumPick {
  try { const v = JSON.parse(globalThis.localStorage?.getItem(KEY(classic)) ?? 'null'); if (validPick(classic, v, rules)) return v; } catch { /* 没存过 */ }
  return firstPick(classic, role, rules);
}
export function saveSumPick(classic: boolean, p: SumPick) { try { globalThis.localStorage?.setItem(KEY(classic), JSON.stringify(p)); } catch { /* 隐私模式等 */ } }
/** 选一格：选了另一格已有的技能 = 两格互换（同原版客户端） */
export function pickSlot(p: SumPick, slot: 0 | 1, id: string): SumPick {
  const o = 1 - slot; if (p[o] === id) return slot === 0 ? [id, p[0]] : [p[1], id];
  const n: SumPick = [p[0], p[1]]; n[slot] = id; return n;
}
/** 开局装配：seats = 10 个座位（蓝 0–4，红 5–9）；pick 给了且合法用它，否则按默认表 */
export function buildLoadout(classic: boolean, seats: { seat: number; role?: string; tags?: string[]; pick?: unknown }[], rules?: SummonersRules): SumLoadout {
  const out: SumLoadout = {};
  for (const s of [...seats].sort((a, b) => a.seat - b.seat)) out[s.seat] = validPick(classic, s.pick, rules) ? [s.pick[0], s.pick[1]] : defaultLoadoutFor(classic, s.role, s.tags);
  return out;
}
