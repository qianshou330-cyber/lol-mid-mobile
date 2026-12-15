/**
 * 对局阵容（M4）：从「可上场英雄池」里按 URL ?blue=Garen,Ahri,…&red=… 选两边各 5 人（任意 25 人，大小写不敏感，可重复）。
 * 不给参数时保持 M2 行为：两边都用池里前 5 个（红方换皮肤）。指定了玩家英雄但不在蓝方里时，把它放到蓝方第 1 位。
 * 纯逻辑，不 import three；无界面模拟同样使用。
 */
import type { ChampDef } from './sim/data';

export interface Lineup { blue: ChampDef[]; red: ChampDef[] }
export function pickLineup(pool: ChampDef[], params: URLSearchParams | { get(k: string): string | null; has(k: string): boolean }, player?: string, n = 5): Lineup {
  const byId = (id: string) => pool.find(d => d.id.toLowerCase() === id.trim().toLowerCase());
  const base = pool.slice(0, n);
  const parse = (k: string) => (params.get(k) ?? '').split(',').map(byId).filter((d): d is ChampDef => !!d);
  const fill = (list: ChampDef[]) => { const out = list.slice(0, n); for (const d of base) { if (out.length >= n) break; if (!out.includes(d)) out.push(d); } for (const d of pool) { if (out.length >= n) break; if (!out.includes(d)) out.push(d); } return out; };
  let blue = params.has('blue') ? fill(parse('blue')) : base.slice();
  const red = params.has('red') ? fill(parse('red')) : params.has('blue') ? fill(parse('blue')) : base.slice();
  const p = player ? byId(player) : undefined;
  if (p && !blue.includes(p)) blue = [p, ...blue.slice(0, n - 1)];
  return { blue, red };
}
