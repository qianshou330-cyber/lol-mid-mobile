/** M5.5 第 1 批自检（node / tsx）：商店半径（峡谷 map11 / 大乱斗 map12 分开）、canShop 边沿事件、泉水回复（法力 / 能量）。
 *  用法：npx tsx tools/sim/fountain_b1_check.ts   —— 全部通过才退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, FOUNTAIN_CFG, type Team, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';
const PUB = 'assets_riot/public';
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red };
}).filter(d => d.rules);
function build(map: 'map11' | 'map12') {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); rules.summoners = map === 'map11' ? JSON.parse(fs.readFileSync(`${PUB}/riot/rules/summoners.json`, 'utf8')) : undefined;
  return new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
}
let fails = 0; const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const def = (id: string) => pool.find(d => d.id === id)!;
for (const map of ['map11', 'map12'] as const) {
  const w = build(map); const exp = map === 'map11' ? FOUNTAIN_CFG.shop.radius.map11 : FOUNTAIN_CFG.shop.radius.map12;
  const zed = w.addChampion(def('Zed'), 100, 0), lux = w.addChampion(def('Lux'), 100, 1); w.addChampion(def('Garen'), 200, 0);
  const sh = w.shrine[100];
  ok(w.shopRadius() === exp, `${map} shopRadius = config (${exp})`);
  if (map === 'map12') ok(exp === 1400, 'map12 商店半径保持 1400（用户定）');
  const put = (u: Unit, d: number) => { u.x = u.px = sh.x + d; u.z = u.pz = sh.z; u.path = []; };
  put(lux, exp - 5); ok(w.canShop(lux), `${map} 半径内 -5 可买`); put(lux, exp + 5); ok(!w.canShop(lux), `${map} 半径外 +5 不可买`);
  lux.alive = false; ok(w.canShop(lux), `${map} 阵亡时可买`); lux.alive = true;
  // 边沿事件：钉在泉水里 → 走出去 → 阵亡 → 复活（respawn 在泉水）
  const ev = () => { const r = w.events.filter(e => e.t === 'shop' && e.u === lux).map(e => (e as any).value); w.events.length = 0; return r; };
  put(lux, 100); const noop = () => {}; w.step(1 / 30, noop); ev(); put(lux, exp + 200); w.step(1 / 30, noop);
  const out = ev(); ok(out.length === 1 && out[0] === false, `${map} 出半径发一次 canShop=false（得到 ${JSON.stringify(out)}）`);
  w.step(1 / 30, noop); ok(ev().length === 0, `${map} 之后不重复发`);
  put(lux, 100); w.step(1 / 30, noop); const back = ev(); ok(back.length === 1 && back[0] === true, `${map} 回泉水发一次 true（得到 ${JSON.stringify(back)}）`);
  // 泉水回复（只峡谷）
  for (const u of [zed, lux]) { put(u, 100); u.hp = u.maxHp * 0.5; u.mp = 0; }
  const hp0 = [zed.hp, lux.hp]; w.step(0.25, noop);
  const C = w.rules.constants;
  if (map === 'map11') {
    const k = 1; const E = FOUNTAIN_CFG.regen.energy;
    ok(zed.parType === 'energy' && Math.abs(zed.mp - Math.min(zed.maxMp, E.flat + zed.maxMp * E.maxPct + zed.mpRegen * 0.25)) < 1e-6, `map11 能量英雄 0.25s 回 ${zed.mp.toFixed(1)} 能量（配置 ${E.flat} + ${E.maxPct * 100}% × ${zed.maxMp} + 自然回复 ${zed.mpRegen * 0.25}）`);
    ok(Math.abs(lux.mp - lux.maxMp * (C.sp_ManaRegenPercent ?? 0) * k) < lux.mpRegen * 0.25 + 1e-6 + 0.01 * lux.maxMp, `map11 法力英雄 0.25s 回 ${lux.mp.toFixed(1)} 法力（≈ ${C.sp_ManaRegenPercent * 100}% × ${lux.maxMp} + 自然回复）`);
    ok(zed.hp > hp0[0] && lux.hp > hp0[1], 'map11 生命在回');
  } else ok(lux.hp - hp0[1] < lux.maxHp * 0.01 && lux.mp < lux.maxMp * 0.01, 'map12 没有泉水回复（只有自然回复）');
}
console.log(fails ? `FAILED ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
