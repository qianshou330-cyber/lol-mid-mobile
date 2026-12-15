/**
 * M5.2 峡谷分路（纯逻辑，不 import three；无界面模拟同样使用）。
 * 阵容数组下标 = 分路顺序：0 上路 · 1 打野 · 2 中路 · 3 下路 · 4 辅助（和原版选人页、计分板的排序一致）。
 */
import cfg from '../../config/roles.json';
import type { ChampDef } from './sim/data';

export const ROLES = ['top', 'jungle', 'mid', 'bot', 'support'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role | 'fill', string> = { top: '上路', jungle: '打野', mid: '中路', bot: '下路', support: '辅助', fill: '补位' };
const POS = (cfg as { positions: Record<string, Role[]> }).positions;
export const positionsOf = (id: string): Role[] => POS[id] ?? ['mid'];

/** 匹配分路：主位置优先，主位置是补位时随机；副位置在主位置“排队太久”时才用（这里按 25% 概率模拟） */
export function assignRole(primary: Role | 'fill', secondary: Role | 'fill', rnd = Math.random): Role {
  const any = () => ROLES[Math.floor(rnd() * ROLES.length)];
  if (primary === 'fill') return any();
  if (secondary !== 'fill' && secondary !== primary && rnd() < 0.25) return secondary;
  return primary;
}
/** 电脑补位：按分路挑会玩这个位置的英雄（主位置优先），一局里不重复 */
export function botPick(pool: ChampDef[], role: Role, taken: Set<string>, rnd = Math.random): ChampDef {
  const free = pool.filter(d => !taken.has(d.id));
  const main = free.filter(d => positionsOf(d.id)[0] === role), sub = free.filter(d => positionsOf(d.id).includes(role));
  const list = main.length ? main : sub.length ? sub : free; const d = list[Math.floor(rnd() * list.length)]; taken.add(d.id); return d;
}
export interface ClassicLineup { blue: ChampDef[]; red: ChampDef[] }
/** 一局峡谷阵容：给定的英雄按分路放进去（ids[i] 对应 ROLES[i]，空串 = 电脑补），其余电脑补 */
export function classicLineup(pool: ChampDef[], blueIds: (string | undefined)[] = [], redIds: (string | undefined)[] = [], rnd = Math.random): ClassicLineup {
  const byId = (id?: string) => (id ? pool.find(d => d.id.toLowerCase() === id.toLowerCase()) : undefined);
  const taken = new Set<string>([...blueIds, ...redIds].map(i => byId(i)?.id).filter((x): x is string => !!x));
  const team = (ids: (string | undefined)[]) => ROLES.map((r, i) => (ids[i] && byId(ids[i])) || botPick(pool, r, taken, rnd));
  return { blue: team(blueIds), red: team(redIds) };
}
