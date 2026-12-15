// 只读测试工具：按 headless.ts / headless_rift.ts 的同一套方式建 World（不改 src）
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
import { ROOT } from './nav_load';
process.chdir(ROOT);
const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
Math.random = () => { throw new Error('no Math.random'); };
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
export type MapId = 'map11' | 'map12';
export function loadNav(map: MapId) {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  return { m, nav: new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N)) };
}
const defCache = new Map<string, ChampDef>();
export function champDef(id: string, aram: boolean): ChampDef {
  const k = id + aram; if (defCache.has(k)) return defCache.get(k)!;
  const c = (champs as any).champions.find((c: any) => c.id === id);
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${id}.json`, 'utf8')).data[id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${id}.json`, 'utf8'));
  let d: ChampDef = { id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red } as any;
  if (aram) d = applyAramChampDef(d); defCache.set(k, d); return d;
}
export function makeWorld(map: MapId, seed = 1, noVision = true) {
  const { m, nav } = loadNav(map);
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8'));
  if (map === 'map11') rules.summoners = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8'));
  const w = new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid, seed);
  if (noVision) (w as any).updateVision = () => {}; // 测试提速：视野不影响移动 / 碰撞（只在测试实例上替换，不改 src）
  return { w, nav, m };
}
export function addHero(w: World, id: string, map: MapId, team: Team = 100): Unit {
  const u = w.addChampion(champDef(id, map === 'map12'), team, 2, true); return u;
}
export type { World, Unit };
