/** gap 召唤师技能：stateHash / NetSetup 兼容自检（node / tsx）。
 *  ① 不配置 / 空装配 {} / 全 null 装配：逐秒 stateHash 完全相同（= 旧哈希）；② 非空装配：哈希包含召唤师技能状态（与 ① 不同），两次同参数运行逐位一致；
 *  ③ NetSetup.summoners：没带 / 版本不认识 → null；JSON 往返不丢；旧格式开局参数照常解析。全部通过退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { stateHash } from '../../src/game/sim/stateHash';
import { netSumSetup, type NetSetup } from '../../src/net/lockstep';
import type { SumSetup } from '../../src/game/sim/summoners';
import { loadSummonerRules } from './sumSetup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
const PUB = 'assets_riot/public';
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
}).filter(d => d.rules);
let fails = 0; const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
function hashes(map: 'map12' | 'map11', setup: SumSetup | null | 'none', sec = 20) {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); if (setup !== 'none' || map === 'map11') rules.summoners = loadSummonerRules();
  const w = new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid, 7); const roles = ['top', 'jungle', 'mid', 'bot', 'support'];
  for (let i = 0; i < 5; i++) { w.addChampion(pool[i], 100, i).ai.role = roles[i]; w.addChampion(pool[10 + i], 200, i).ai.role = roles[i]; }
  if (setup !== 'none') w.configureSummoners(setup);
  const out: string[] = []; for (let t = 1; t <= sec * 30; t++) { w.step(1 / 30, () => {}); if (t % 30 === 0) out.push(stateHash(w)); }
  return { out, sm: w.summoners };
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const allNull: SumSetup = { loadout: Object.fromEntries(Array.from({ length: 10 }, (_v, i) => [i, [null, null]])) as any };
const full: SumSetup = { loadout: Object.fromEntries(Array.from({ length: 10 }, (_v, i) => [i, ['SummonerFlash', 'SummonerHeal']])) as any, ai: false };
for (const map of ['map12', 'map11'] as const) {
  // 峡谷的「全 null 装配」= 明确不带任何技能（打野没有惩戒），玩法本身就不同，不在这里比；峡谷只比 不配置 vs 空装配 {}（{} = 全按分路表）
  const base = hashes(map, 'none'); const e1 = hashes(map, { loadout: {} }); const e2 = map === 'map12' ? hashes(map, allNull) : e1;
  ok(same(base.out, e1.out) && same(base.out, e2.out), `${map}：不配置 / 空装配${map === 'map12' ? ' / 全 null 装配' : ''} → 20 秒逐秒哈希全同（${base.out[19]}）`);
  if (map === 'map12') ok(base.sm === null && e1.sm === null && e2.sm === null, 'map12：三种情况 World.summoners 都是 null');
  const f1 = hashes(map, full), f2 = hashes(map, full);
  ok(same(f1.out, f2.out), `${map}：非空装配两次运行逐位一致（${f1.out[19]}）`);
  ok(!same(f1.out, base.out), `${map}：非空装配的哈希包含召唤师技能状态（与旧哈希不同，ai:false 时其余状态不变）`);
}
const old: NetSetup = JSON.parse(JSON.stringify({ seed: 5, blue: ['Garen'], red: ['Lux'], humans: [], delay: 3 }));
ok(netSumSetup(old) === null && old.seed === 5 && old.delay === 3, '旧格式开局参数（没有 summoners）：照常解析、装配 = null');
const nw: NetSetup = JSON.parse(JSON.stringify({ ...old, summoners: { v: 1, loadout: { 0: ['SummonerFlash', 'SummonerHeal'] }, ai: true } }));
const g = netSumSetup(nw); ok(!!g && g.loadout[0][0] === 'SummonerFlash' && g.loadout[0][1] === 'SummonerHeal' && g.ai === true, '新字段 JSON 往返后不丢');
ok(netSumSetup({ ...old, summoners: { v: 2, loadout: {} } as any }) === null, '不认识的版本号 v=2 → 当作没带');
console.log(fails ? `\n${fails} 项失败` : '\n全部通过'); process.exit(fails ? 1 : 0);
