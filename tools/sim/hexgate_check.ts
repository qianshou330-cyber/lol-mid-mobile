/** 第 9 项第 3 批：大乱斗传送门自检。用法：npx tsx tools/sim/hexgate_check.ts */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World } from '../../src/game/sim/world';
import { SPELLS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { cmdUseHexgate, onHexgateOrder, wantHexgate, alliedEntrance, activeExit, isChanneling, isTraveling, isHexgateEntrance, HEXGATE_CFG } from '../../src/game/sim/hexgates';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(nb(b), nb(b) + b.byteLength) }; };
function nb(b: Buffer) { return b.byteOffset; }

function nearly(a: number, b: number, eps = 1.2) { return Math.abs(a - b) < eps; }

async function main() {
  const ok: string[] = [], bad: string[] = [];
  const check = (n: string, c: boolean, e = '') => { (c ? ok : bad).push(`${c ? 'OK' : 'FAIL'} ${n}${e ? ' ' + e : ''}`); };

  const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
  const load = (map: 'map12' | 'map11') => {
    const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8'));
    const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
    const N = m.navgrid.width * m.navgrid.height;
    const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
    const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
    const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8'));
    const w = new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
    return { w, m };
  };

  const { w, m } = load('map12');
  const ents = (m.placements as any[]).filter((p: any) => isHexgateEntrance(p));
  const all = (m.placements as any[]).filter((p: any) => String(p.record ?? p.unit ?? '').toLowerCase().includes('ha_hexgate'));
  check('map.json 有 2 个入口、4 个出口', ents.length === 2 && all.length === 6, `ent=${ents.length} all=${all.length}`);
  check('构造收下入口和出口', !!w.hexgates && w.hexgates.entrances.length === 2 && w.hexgates.exits.length === 4, `H=${!!w.hexgates}`);
  const teams = w.hexgates?.entrances.map(g => g.team).sort().join(',') ?? '';
  check('两个入口分属蓝红', teams === '100,200', teams);
  const bo = w.hexgates?.exits.filter(e => e.team === 100 && e.kind === 'outer').length;
  const bi = w.hexgates?.exits.filter(e => e.team === 100 && e.kind === 'inhib').length;
  const ro = w.hexgates?.exits.filter(e => e.team === 200 && e.kind === 'outer').length;
  const ri = w.hexgates?.exits.filter(e => e.team === 200 && e.kind === 'inhib').length;
  check('每边一个 outer 出口、一个 inhib 出口', bo === 1 && bi === 1 && ro === 1 && ri === 1, `b ${bo}/${bi} r ${ro}/${ri}`);

  const { w: rift } = load('map11');
  check('峡谷没有传送门状态', rift.hexgates === null || (rift.hexgates.entrances.length === 0), `h=${rift.hexgates && rift.hexgates.entrances.length}`);

  const pool: ChampDef[] = (champs as any).champions.filter((c: any) => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map((c: any) => {
    const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
    const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
    return applyAramChampDef({ id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red });
  });
  const a = w.addChampion(pool.find(d => d.id === 'Annie')!, 100, 0);
  const g = alliedEntrance(w, a)!;
  a.x = a.px = g.x; a.z = a.pz = g.z;
  const r0 = cmdUseHexgate(w, a, g);
  check('15 秒前只能走近、不能引导', r0 === 'walk' && !isChanneling(w, a), `r=${r0} ch=${isChanneling(w, a)}`);
  w.hexgates!.users.delete(a.id);

  while (w.time < 15) w.step(1 / 30);
  a.x = a.px = g.x; a.z = a.pz = g.z; a.castLock = 0; a.gateUntargetable = false;
  const r1 = cmdUseHexgate(w, a, g);
  check('15 秒后在距离内开始引导', r1 === 'channel' && isChanneling(w, a), `r=${r1}`);

  const until = w.time + HEXGATE_CFG.wad.channelDuration;
  while (w.time < until + 0.02) w.step(1 / 30);
  check('引导 0.75 秒后进入飞行', isTraveling(w, a) && a.gateUntargetable && !a.targetable, `travel=${isTraveling(w, a)} tgt=${a.targetable} t=${w.time.toFixed(3)}`);

  const ex = activeExit(w, 100)!;
  const landAt = w.time + HEXGATE_CFG.wad.oneWayTravel;
  while (w.time < landAt + 0.05) w.step(1 / 30);
  const dLand = Math.hypot(a.x - ex.x, a.z - ex.z);
  check('2.25 秒后落到外塔前出口附近', dLand < 80 && !isTraveling(w, a) && a.targetable, `d=${dLand.toFixed(1)} travel=${isTraveling(w, a)} tgt=${a.targetable} t=${w.time.toFixed(2)}`);

  a.x = a.px = g.x; a.z = a.pz = g.z;
  const rCd = cmdUseHexgate(w, a, g);
  check('成功使用后 15 秒冷却', rCd === 'cd', `r=${rCd}`);

  // 冷却结束后再测打断与出口切换。快进 15 秒（人在门口）。
  while (w.time < 15 + 0.75 + 2.25 + 15 + 0.05) w.step(1 / 30);
  a.x = a.px = g.x; a.z = a.pz = g.z; a.hp = a.maxHp;
  const r2 = cmdUseHexgate(w, a, g);
  check('冷却结束后可再次引导', r2 === 'channel', `r=${r2}`);
  a.hp = a.maxHp * 0.5;
  w.step(1 / 30);
  check('引导期间掉血会打断，并锁 1.5 秒', !isChanneling(w, a) && !isTraveling(w, a), `ch=${isChanneling(w, a)}`);
  a.hp = a.maxHp; a.x = a.px = g.x; a.z = a.pz = g.z;
  const rLock = cmdUseHexgate(w, a, g);
  check('打断后立刻再用是 cd/denied（1.5 秒锁闭）', rLock === 'cd' || rLock === 'denied', `r=${rLock}`);

  while (w.time < (w.hexgates!.readyAt.values().next().value ?? w.time) + 0.05) w.step(1 / 30);
  a.x = a.px = g.x; a.z = a.pz = g.z; a.hp = a.maxHp;
  const r3 = cmdUseHexgate(w, a, g);
  check('锁闭结束后可再引导（用于测 Stop 不打断）', r3 === 'channel', `r=${r3}`);
  w.cmdStop(a);
  onHexgateOrder(w, a, 'stop');
  w.step(1 / 30);
  check('cmdStop / Hold 不打断引导（Wiki）', isChanneling(w, a), `ch=${isChanneling(w, a)}`);
  // wad mChannelIsInterruptedByDisables=false：控制不打断已开始的引导
  for (const kind of ['stun', 'root', 'silence', 'knockup'] as const) {
    w.addBuff(a, { kind, until: w.time + 2, amount: 0 });
  }
  w.step(1 / 30);
  check('被控时引导不被打断（wad mChannelIsInterruptedByDisables=false）', isChanneling(w, a), `ch=${isChanneling(w, a)} stun=${a.stunned} root=${a.rooted} sil=${a.silenced}`);
  a.buffs = a.buffs.filter(b => b.kind !== 'stun' && b.kind !== 'root' && b.kind !== 'silence' && b.kind !== 'knockup');
  onHexgateOrder(w, a, 'move');
  w.step(1 / 30);
  check('移动指令打断引导', !isChanneling(w, a), `ch=${isChanneling(w, a)}`);

  while (w.time < (w.hexgates!.readyAt.get(`${a.id}:${g.id}`) ?? w.time) + 0.05) w.step(1 / 30);
  const outer = w.units.find(u => u.kind === 'turret' && u.team === 100 && u.sub === 'outer')!;
  outer.alive = false; outer.hp = 0;
  const ex2 = activeExit(w, 100)!;
  check('外塔倒下后出口改到高地塔前', ex2.kind === 'inhib', `kind=${ex2.kind} id=${ex2.id}`);
  a.x = a.px = g.x; a.z = a.pz = g.z; a.hp = a.maxHp; a.alive = true;
  cmdUseHexgate(w, a, g);
  const chEnd = w.time + HEXGATE_CFG.wad.channelDuration + HEXGATE_CFG.wad.oneWayTravel + 0.1;
  while (w.time < chEnd) w.step(1 / 30);
  const dInh = Math.hypot(a.x - ex2.x, a.z - ex2.z);
  check('外塔倒下后落到 inhib 出口附近', dInh < 80, `d=${dInh.toFixed(1)}`);

  // 电脑条件：泉水出门
  const w2 = load('map12').w;
  const b = w2.addChampion(pool.find(d => d.id === 'Annie')!, 100, 0);
  const g2 = alliedEntrance(w2, b)!;
  const shrine = w2.shrine[100];
  b.x = b.px = shrine.x; b.z = b.pz = shrine.z;
  while (w2.time < 15) w2.step(1 / 30);
  b.x = b.px = shrine.x; b.z = b.pz = shrine.z; b.alive = true; b.hp = b.maxHp;
  check('泉水里、15 秒后 wantHexgate 为真', wantHexgate(w2, b) === true, `want=${wantHexgate(w2, b)} shop=${w2.canShop(b)}`);
  // 走到很前面
  b.x = b.px = 7000; b.z = b.pz = 7000;
  check('已经过了入口往前线走时 wantHexgate 为假', wantHexgate(w2, b) === false, `want=${wantHexgate(w2, b)}`);

  const wadCd = HEXGATE_CFG.wad.oneWayCd, wikiLock = HEXGATE_CFG.wiki.interruptLockout;
  check('配置对照 wad 15 / 0.75 / 350 / 2.25，Wiki 锁闭 1.5，控制不打断', wadCd === 15 && HEXGATE_CFG.wad.channelDuration === 0.75 && HEXGATE_CFG.wad.castRange === 350 && HEXGATE_CFG.wad.oneWayTravel === 2.25 && wikiLock === 1.5 && HEXGATE_CFG.wad.channelInterruptedByDisables === false);

  if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
  for (const s of ok) console.log(s);
  console.log('ALL OK');
}
main().catch(e => { console.error(e); process.exit(1); });
