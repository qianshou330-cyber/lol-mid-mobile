/** M5.5 第 2 批自检（node / tsx）：玩家回城（引导时长、到达、各种打断、最后 0.1 秒伤害不打断、护盾吸收不打断、大乱斗没有回城）。
 *  用法：npx tsx tools/sim/recall_b2_check.ts   —— 全部通过才退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { RECALL_CFG } from '../../src/game/sim/recall';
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
const def = (id: string) => pool.find(d => d.id === id)!; const noop = () => {};
const C = RECALL_CFG.cast; const TOTAL = C.castTime + C.channelTime;
const aram = build('map12'); ok(aram.recall === null, '大乱斗没有 Recall 对象（World.recall = null）');
const w = build('map11'); const lux = w.addChampion(def('Lux'), 100, 0, true); const foe = w.addChampion(def('Garen'), 200, 0); foe.alive = true;
const [fx, fz] = w.lanePoint(0.5, 100); const R = w.recall!;
w.nextWaveAt = 1e9; w.spawnQueue = [];
const reset = () => { w.units = w.units.filter(u => u.kind !== 'minion' && u.kind !== 'monster'); R.cancel(lux, 'move'); w.events.length = 0; lux.alive = true; lux.hp = lux.maxHp; lux.buffs = []; lux.x = lux.px = fx; lux.z = lux.pz = fz; lux.castLock = 0; lux.windup = null; lux.dash = null; lux.target = null; lux.path = []; foe.x = fx + 300; foe.z = fz; foe.hp = foe.maxHp; };
const evs = () => w.events.filter(e => e.t === 'recall').map(e => (e as any).ev + ((e as any).reason ? ':' + (e as any).reason : ''));
const run = (sec: number) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { w.step(1 / 30, noop); lux.hp = Math.min(lux.maxHp, lux.hp); } };
ok(C.castTime === 0.5 && C.channelTime === 8, `配置 起手 ${C.castTime}s + 引导 ${C.channelTime}s（Wiki，非 wad 读数）`);
// 1 完整回城
reset(); const t0 = w.time; ok(R.start(lux) === 'ok', '站在中路能开始回城'); ok(R.start(lux) === 'active', '回城中重复按键：无操作（active）');
run(0.4); ok(R.state(lux)?.phase === 'cast', '0.4s 仍在起手'); run(0.2); ok(R.state(lux)?.phase === 'channel', '0.6s 进入引导（channel 事件）');
run(C.channelTime - 0.3); ok(!!R.state(lux) && Math.hypot(lux.x - fx, lux.z - fz) < 1, '引导中位置不变、没到达');
let tArr = -1; for (let i = 0; i < 90 && tArr < 0; i++) { w.step(1 / 30, noop); if (w.events.some(e => e.t === 'recall' && (e as any).ev === 'arrive')) tArr = w.time - t0; }
const arrive = w.events.find(e => e.t === 'recall' && (e as any).ev === 'arrive') as any;
ok(!!arrive && !R.state(lux), `到达：${evs().join(',')}（用时 ${tArr.toFixed(2)}s，期望 ≈ ${TOTAL}s）`);
ok(Math.abs(tArr - TOTAL) < 0.05, '总时长 = 起手 + 引导');
ok(Math.hypot(lux.x - lux.spawn[0], lux.z - lux.spawn[1]) < 1 && w.canShop(lux), '落在出生点，canShop = true');
// 2 各种打断（引导阶段）
type Case = [string, () => void, string];
const cases: Case[] = [
  ['下达移动命令', () => w.cmdMove(lux, fx + 500, fz), 'move'], ['下达攻击命令', () => w.cmdAttack(lux, foe), 'attack'],
  ['受到伤害', () => { w.damage(foe, lux, 50, 'physical'); }, 'damage'],
  ['眩晕', () => w.addBuff(lux, { kind: 'stun', until: w.time + 1, amount: 0 }), 'stun'], ['击飞', () => w.addBuff(lux, { kind: 'knockup', until: w.time + 1, amount: 0 }), 'stun'],
  ['定身', () => w.addBuff(lux, { kind: 'root', until: w.time + 1, amount: 0 }), 'root'], ['沉默', () => w.addBuff(lux, { kind: 'silence', until: w.time + 1, amount: 0 }), 'silence'],
  ['施法后摇（castLock）', () => { lux.castLock = 0.3; }, 'spell'], ['被位移（dash）', () => { lux.dash = { tx: fx + 100, tz: fz, speed: 1000 }; }, 'dash'],
  ['阵亡', () => { w.kill(lux, foe); }, 'death'],
  ['用主动装备（九头蛇 3074）', () => R.onItem(lux, '3074'), 'item'], ['打断类召唤师技能（闪现）', () => R.onSummoner(lux, 'SummonerFlash'), 'summoner'],
];
for (const [name, act, reason] of cases) {
  for (const phase of ['cast', 'channel'] as const) {
    reset(); R.start(lux); run(phase === 'cast' ? 0.2 : 2); act(); run(0.05);
    const e = evs(); const got = e.find(x => x.startsWith('interrupt'));
    const exp = reason === 'stun' && name === '击飞' ? 'interrupt:knockup' : 'interrupt:' + reason;
    ok(!R.state(lux) && got === exp, `${phase === 'cast' ? '起手' : '引导'}中 ${name} → ${got ?? '没打断'}（期望 ${exp}）`);
    ok(!e.includes('arrive'), `   打断后不会到达`);
  }
}
// 3 不打断的情况
const keeps: [string, () => void][] = [
  ['用 Youmuu（3142）', () => R.onItem(lux, '3142')], ['用 Shurelya（2065）', () => R.onItem(lux, '2065')], ['用 Randuin（3143）', () => R.onItem(lux, '3143')],
  ['放惩戒（允许）', () => R.onSummoner(lux, 'SummonerSmite')], ['停止命令 cmdStop', () => w.cmdStop(lux)],
  ['致盲', () => w.addBuff(lux, { kind: 'blind', until: w.time + 1, amount: 0 })], ['减速', () => w.addBuff(lux, { kind: 'slow', until: w.time + 1, amount: 0.3 })],
  ['打在护盾上的伤害', () => { w.addBuff(lux, { kind: 'shield', until: w.time + 5, amount: 500 }); w.damage(foe, lux, 100, 'magic'); }],
  ['0 伤害', () => { w.damage(foe, lux, 0, 'true'); }],
];
for (const [name, act] of keeps) { reset(); R.start(lux); run(2); act(); run(0.05); ok(!!R.state(lux), `引导中 ${name} → 不打断`); }
// 4 最后 0.1 秒伤害不打断
reset(); R.start(lux); run(TOTAL - 0.2); w.damage(foe, lux, 30, 'physical'); ok(!R.state(lux) && evs().includes('interrupt:damage'), '剩 0.2s 受伤 → 打断');
reset(); R.start(lux); run(TOTAL - 0.2); const left = R.state(lux)!.endAt - w.time; w.damage(foe, lux, 30, 'physical'); ok(left > 0.1 && !R.state(lux), `剩 ${left.toFixed(3)}s（> 0.1）受伤 → 打断`);
reset(); R.start(lux); run(TOTAL - 0.07); const l2 = R.state(lux)!.endAt - w.time; w.damage(foe, lux, 30, 'physical'); ok(l2 <= 0.1 && !!R.state(lux), `剩 ${l2.toFixed(3)}s（≤ 0.1）受伤 → 不打断`); run(0.2); ok(evs().includes('arrive'), '   然后到达');
// 5 起手失败条件
reset(); lux.buffs.push({ kind: 'root', until: w.time + 5, amount: 0 }); ok(R.start(lux) === 'rooted', '被定身时不能开始回城（wad cantCastWhileRooted）');
reset(); lux.buffs.push({ kind: 'stun', until: w.time + 5, amount: 0 }); ok(R.start(lux) === 'stunned', '被眩晕时不能开始回城');
reset(); lux.alive = false; ok(R.start(lux) === 'dead', '死亡时不能回城'); lux.alive = true;
reset(); lux.stealthed = true; R.start(lux); ok(!lux.stealthed, '开始回城破隐身（wad mCastingBreaksStealth）');
console.log(fails ? `FAILED ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
