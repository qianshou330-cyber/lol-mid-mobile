/** polish：平衡模拟批量跑 + 汇总。每局调 tools/sim/headless.ts（json= 输出），阵容按固定种子生成：
 *   A 组（N 局）：前一半局凯特琳上场、后一半金克丝上场（每局只上其中一个，蓝红轮换，对面不含她俩），其余从另外 23 人里随机；
 *   B 组（N 局）：25 人里纯随机 10 人（看其他英雄有没有明显异常）。
 *  汇总：每英雄出场、胜率、场均 K/D/A、场均对英雄伤害、每分钟伤害、伤害占己方比例 → <out>/summary.md + summary.json
 *  用法：npx tsx tools/sim/balance.ts <输出目录> [每组局数=10] [种子起点=100] */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import champs from '../../config/champions.json';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/polish/balance/baseline'; const N = Number(process.argv[3] ?? 10); const S0 = Number(process.argv[4] ?? 100);
fs.mkdirSync(join(OUT, 'games'), { recursive: true });
const ALL = champs.champions.map(c => c.id);
let rs = 777; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const games: { name: string; blue: string[]; red: string[]; seed: number }[] = [];
for (let g = 0; g < N; g++) { const rest = shuffle(ALL.filter(x => x !== 'Caitlyn' && x !== 'Jinx')); const who = g < N / 2 ? 'Caitlyn' : 'Jinx'; const team = [who, ...rest.slice(0, 4)], other = rest.slice(4, 9); games.push({ name: `A${String(g + 1).padStart(2, '0')}`, blue: g % 2 ? other : team, red: g % 2 ? team : other, seed: S0 + g }); }
for (let g = 0; g < N; g++) { const t = shuffle(ALL); games.push({ name: `B${String(g + 1).padStart(2, '0')}`, blue: t.slice(0, 5), red: t.slice(5, 10), seed: S0 + 50 + g }); }
type Row = { id: string; team: number; k: number; d: number; a: number; dmgToChamps: number; atkDmg?: number; level: number; gold: number };
const results: any[] = [];
for (const g of games) {
  const f = join(OUT, 'games', `${g.name}.json`);
  if (!fs.existsSync(f)) execFileSync('npx', ['tsx', 'tools/sim/headless.ts', '40', String(g.seed), `blue=${g.blue.join(',')}`, `red=${g.red.join(',')}`, `json=${f}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  const d = JSON.parse(fs.readFileSync(f, 'utf8')); results.push({ ...d, name: g.name }); console.log(g.name, d.winner, d.minutes, d.blue.join(','), 'vs', d.red.join(','));
}
const per: Record<string, { games: number; wins: number; k: number; d: number; a: number; dmg: number; dpm: number; share: number; atk: number }> = {};
for (const r of results) {
  const teamDmg = (t: number) => r.champions.filter((c: Row) => c.team === t).reduce((s: number, c: Row) => s + c.dmgToChamps, 0) || 1;
  for (const c of r.champions as Row[]) {
    const p = (per[c.id] ??= { games: 0, wins: 0, k: 0, d: 0, a: 0, dmg: 0, dpm: 0, share: 0, atk: 0 });
    p.games++; if (r.winner === c.team) p.wins++; p.k += c.k; p.d += c.d; p.a += c.a; p.dmg += c.dmgToChamps; p.dpm += c.dmgToChamps / Math.max(1, r.minutes); p.share += c.dmgToChamps / teamDmg(c.team); p.atk += c.atkDmg ?? 0;
  }
}
const rows = Object.entries(per).map(([id, p]) => ({ id, games: p.games, winRate: +(p.wins / p.games).toFixed(2), k: +(p.k / p.games).toFixed(1), d: +(p.d / p.games).toFixed(1), a: +(p.a / p.games).toFixed(1), kda: +((p.k + p.a) / Math.max(1, p.d)).toFixed(2), dmg: Math.round(p.dmg / p.games), dpm: Math.round(p.dpm / p.games), share: +(p.share / p.games).toFixed(3), atkPct: +(p.atk / Math.max(1, p.dmg)).toFixed(2) })).sort((a, b) => b.dpm - a.dpm);
const avgMin = results.reduce((s, r) => s + r.minutes, 0) / results.length; const blueW = results.filter(r => r.winner === 100).length;
fs.writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ games: results.map(r => ({ name: r.name, seed: r.seed, winner: r.winner, minutes: r.minutes, blue: r.blue, red: r.red })), perChampion: rows }, null, 1));
const md = [`# 平衡模拟汇总（${results.length} 局：A 组 ${N} 局凯特琳或金克丝单独上场、B 组 ${N} 局随机）`, '', `平均时长 ${avgMin.toFixed(1)} 分钟；蓝方胜 ${blueW}/${results.length}`, '',
  '| 英雄 | 出场 | 胜率 | 场均 K/D/A | KDA | 场均对英雄伤害 | 每分钟伤害 | 占己方伤害 | 普攻占比 |', '|---|---|---|---|---|---|---|---|---|',
  ...rows.map(r => `| ${r.id} | ${r.games} | ${(r.winRate * 100).toFixed(0)}% | ${r.k}/${r.d}/${r.a} | ${r.kda} | ${r.dmg} | ${r.dpm} | ${(r.share * 100).toFixed(1)}% | ${(r.atkPct * 100).toFixed(0)}% |`),
  '', '## 每局', '', '| 局 | 种子 | 胜方 | 分钟 | 蓝 | 红 |', '|---|---|---|---|---|---|', ...results.map(r => `| ${r.name} | ${r.seed} | ${r.winner === 100 ? '蓝' : r.winner === 200 ? '红' : '超时'} | ${r.minutes} | ${r.blue.join(' ')} | ${r.red.join(' ')} |`)].join('\n');
fs.writeFileSync(join(OUT, 'summary.md'), md + '\n'); console.log(md.split('\n').slice(0, 32).join('\n'));
