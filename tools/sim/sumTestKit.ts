/** gap 召唤师技能 B3 起的自检公用件（node / tsx，只给 tools/sim/summoners_*_check.ts 用）：建图、竞技场、指令、计数。 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { type SumSlot, type SumSetup, type SumLoadout } from '../../src/game/sim/summoners';
import { execCommand } from '../../src/game/sim/commands';
import { loadSummonerRules } from './sumSetup';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
const PUB = 'assets_riot/public';
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
export const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
}).filter(d => d.rules);
export const EXT = loadSummonerRules()!;
export function build(map: 'map11' | 'map12', seed = 1) {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); rules.summoners = loadSummonerRules();
  return new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid, seed);
}
let fails = 0, oks = 0;
export const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (c) oks++; else fails++; };
export const done = () => { console.log(fails ? `\n${fails} 项失败（${oks} 项通过）` : `\n全部通过（${oks} 项）`); process.exit(fails ? 1 : 0); };
export const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e;
export const noop = () => {};
export const def = (id: string) => pool.find(d => d.id === id)!;
export const hpPct = (u: Unit) => u.hp / u.maxHp;
/** 大乱斗：蓝 0 = me（D/F 由参数给），蓝 1 = 友军 ally，红 0 = 敌人 foe（再加 extraFoe 个）；不刷兵；三人放在中路 0.5 处 */
export function arena(D: string | null, F: string | null, opts: { ai?: boolean; meHuman?: boolean; foeLoadout?: [string | null, string | null]; map?: 'map11' | 'map12' } = {}) {
  const w = build(opts.map ?? 'map12'); w.nextWaveAt = 1e9; w.spawnQueue = [];
  const me = w.addChampion(def('Garen'), 100, 0, opts.meHuman !== false); const ally = w.addChampion(def('Lux'), 100, 1); const foe = w.addChampion(def('Darius'), 200, 0);
  const lo: SumLoadout = { 0: [D, F] }; if (opts.foeLoadout) lo[5] = opts.foeLoadout; const setup: SumSetup = { loadout: lo, ai: opts.ai ?? false };
  w.configureSummoners(setup); w.step(1 / 30, noop);
  const [x, z] = w.lanePoint(0.5, 100); for (const u of [me, ally, foe]) { u.x = u.px = x; u.z = u.pz = z; u.path = []; u.target = null; u.dest = null; }
  ally.x = ally.px = x + 300; foe.x = foe.px = x + 2500; w.events.length = 0;
  return { w, me, ally, foe, S: w.summoners!, x, z };
}
export const cmd = (w: World, u: Unit, slot: SumSlot, target: Unit | null, x?: number, z?: number) => execCommand(w, u, { tick: 0, seat: 0, seq: 0, type: 'summoner', args: x === undefined ? { slot, target: target?.id ?? null } : { slot, target: target?.id ?? null, x, z } });
export const run = (w: World, sec: number) => { for (let i = 0; i < Math.round(sec * 30); i++) w.step(1 / 30, noop); };
/** 冻住一个单位（测试用：不让电脑走位 / 普攻干扰读数） */
export const freeze = (u: Unit) => { u.controlled = true; u.path = []; u.target = null; u.dest = null; };
