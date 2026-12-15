/** gap 召唤师技能 B1 自检（node / tsx）：框架装配、大乱斗按需建、模式覆盖（虚弱 ARAM 290）、开放模式过滤、指令落点 x/z、ai 开关（惩戒例外）、
 *  系统指令 bot 接管后电脑替该座位放、MatchSetup 带 / 不带装配。B1 还没注册新技能的效果，这里用测试专用 handler（只在本脚本里注册）。
 *  用法：npx tsx tools/sim/summoners_b1_check.ts   —— 全部通过才退出 0 */
import fs from 'node:fs';
import { NavGrid } from '../../src/game/nav';
import { World, type Unit } from '../../src/game/sim/world';
import { SPELLS, type ChampDef } from '../../src/game/sim/data';
import { registerSummoner, SUMMONER_CFG, LEGACY_AI } from '../../src/game/sim/summoners';
import { execCommand } from '../../src/game/sim/commands';
import { Match } from '../../src/game/sim/match';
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
function build(map: 'map11' | 'map12', withRules = true) {
  const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/${map}/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/${map}/${m.navgrid.file}`);
  const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
  const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
  const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/${map}.json`, 'utf8')); if (withRules) rules.summoners = loadSummonerRules();
  return new World(nav, rules, m.placements, (maps as any).maps[map].lanes.mid);
}
let fails = 0; const ok = (c: boolean, msg: string) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const def = (id: string) => pool.find(d => d.id === id)!; const noop = () => {};
// 测试专用 handler：记录落点，电脑逻辑每次可放就放
const casts: { u: Unit; x: number; z: number; id: string }[] = []; let aiCalls = 0;
registerSummoner('__test', { cast(c, _t, x, z) { casts.push({ u: c.u, x, z, id: c.s.id }); }, ai(c) { aiCalls++; c.sys.cast(c.u, c.s.slot, null, c.u.x + 100, c.u.z); } });
for (const id of ['SummonerFlash', 'SummonerExhaust', 'SummonerSnowball', 'SummonerHeal']) SUMMONER_CFG.spells[id] = { ...SUMMONER_CFG.spells[id], handler: '__test' };
const ten = (w: World) => { const us: Unit[] = []; for (let i = 0; i < 5; i++) { us.push(w.addChampion(def(pool[i].id), 100, i)); us.push(w.addChampion(def(pool[5 + i].id), 200, i)); } return us; };

// 1 大乱斗：不装配 / 全空装配 → World.summoners 仍是 null
{ const w = build('map12'); ten(w); ok(w.summoners === null, '大乱斗不调用 configureSummoners：World.summoners = null');
  w.configureSummoners(null); ok(w.summoners === null, 'configureSummoners(null)：仍是 null');
  w.configureSummoners({ loadout: { 0: [null, null], 5: [null, null] } }); ok(w.summoners === null, '全空装配：仍是 null（不建对象）'); }
{ const w = build('map12', false); ten(w); w.configureSummoners({ loadout: { 0: ['SummonerFlash', null] } }); ok(w.summoners === null, '没有规则（rules.summoners 缺失）：不建'); }
// 2 大乱斗装配：模式覆盖 + 开放模式过滤
{ const w = build('map12'); const us = ten(w); const lo: any = {}; for (let s = 0; s < 10; s++) lo[s] = ['SummonerExhaust', 'SummonerSmite']; lo[1] = ['SummonerSnowball', 'SummonerSnowball'];
  w.configureSummoners({ loadout: lo, ai: false }); ok(!!w.summoners && w.summoners.mode === 'ARAM', '大乱斗有装配：建 Summoners，mode = ARAM');
  w.step(1 / 30, noop); const S = w.summoners!; const blue0 = us[0];
  const ex = S.get(blue0, 'D'); ok(!!ex && S.baseCd(ex.rule) === 290 && Math.abs(ex.maxCd - 290 * 100 / 170) < 1e-9, `虚弱在大乱斗基础冷却 = ${ex ? S.baseCd(ex.rule) : '?'}（bin CooldownTimeModeOverride.ARAM = 290），计入 B3 的大乱斗光环 +70 召唤师急速后 ${ex?.maxCd.toFixed(2)}`);
  ok(S.get(blue0, 'F') === null, '惩戒不在大乱斗开放模式（bin mGameModes 无 ARAM）：F 格空');
  const b1 = us.find(u => u.team === 100 && u.slot === 1)!; ok(S.slots(b1).length === 1, '同一技能带两格：只装配一个'); }
// 3 峡谷：不给装配 = 按分路表（打野惩戒）；给了覆盖；雪球在峡谷不开放；虚弱冷却 240
{ const w = build('map11'); const us = ten(w); us.forEach(u => (u.ai.role = ['top', 'jungle', 'mid', 'bot', 'support'][u.slot])); w.step(1 / 30, noop);
  const S = w.summoners!; const jg = us.find(u => u.team === 100 && u.slot === 1)!; ok(S.get(jg, 'F')?.id === 'SummonerSmite' && S.get(jg, 'D') === null && S.explicit === null, '峡谷不装配：打野 F = 惩戒、D 空（与 M5.3b 相同）');
  const w2 = build('map11'); const us2 = ten(w2); us2.forEach(u => (u.ai.role = ['top', 'jungle', 'mid', 'bot', 'support'][u.slot]));
  w2.configureSummoners({ loadout: { 0: ['SummonerExhaust', 'SummonerSnowball'], 1: ['SummonerFlash', 'SummonerSmite'] }, ai: false }); w2.step(1 / 30, noop); const S2 = w2.summoners!;
  const top = us2.find(u => u.team === 100 && u.slot === 0)!, jg2 = us2.find(u => u.team === 100 && u.slot === 1)!, mid = us2.find(u => u.team === 100 && u.slot === 2)!;
  ok(S2.get(top, 'D')?.maxCd === 240 && S2.get(top, 'F') === null, `峡谷虚弱冷却 ${S2.get(top, 'D')?.maxCd}（无 CLASSIC 覆盖 = 240）；雪球不在峡谷开放 → F 空`);
  ok(S2.get(jg2, 'D')?.id === 'SummonerFlash' && S2.get(jg2, 'F')?.id === 'SummonerSmite', '给了装配的打野：D 闪现 + F 惩戒');
  ok(S2.get(mid, 'F') === null && S2.get(mid, 'D') === null, '没给装配的座位：照分路表（中路空）');
  ok(!S2.aiAllowed(S2.get(top, 'D')!) && S2.aiAllowed(S2.get(jg2, 'F')!) && LEGACY_AI.has('SummonerSmite'), 'ai:false 时新技能不放、惩戒仍放（LEGACY_AI）'); }
// 4 指令落点 x/z + bot 接管 + ai 开关
{ const w = build('map12'); const us = ten(w); const me = us[0]; me.controlled = true; const lo: any = {}; for (let s = 0; s < 10; s++) lo[s] = ['SummonerFlash', null];
  w.configureSummoners({ loadout: lo, ai: false }); const M = new Match(w, { delay: 0, hashEvery: 0 }); M.step(); casts.length = 0;
  const r = execCommand(w, me, { tick: 1, seat: 0, seq: 0, type: 'summoner', args: { slot: 'D', target: null, x: me.x + 333.4, z: me.z - 120.6 } });
  ok(r === true && casts.length === 1 && casts[0].x === Math.round(me.x + 333.4) && casts[0].z === Math.round(me.z - 120.6), `指令带落点：handler 收到 (${casts[0]?.x}, ${casts[0]?.z})（已取整）`);
  const r2 = execCommand(w, me, { tick: 1, seat: 0, seq: 1, type: 'summoner', args: { slot: 'D', target: null } }); ok(r2 === false && w.events.some(e => e.t === 'summonerFail' && (e as any).reason === 'cooldown'), '冷却中再放：失败 summonerFail:cooldown');
  aiCalls = 0; for (let i = 0; i < 30; i++) M.step(); ok(aiCalls === 0, 'ai:false：30 tick 内电脑一次都没调用 handler.ai');
  const w3 = build('map12'); const us3 = ten(w3); const me3 = us3[0]; me3.controlled = true; w3.configureSummoners({ loadout: { 0: ['SummonerHeal', null] }, ai: true }); const M3 = new Match(w3, { delay: 0, hashEvery: 0 });
  aiCalls = 0; for (let i = 0; i < 30; i++) M3.step(); ok(aiCalls === 0, '真人座位（controlled）：电脑不替他放');
  me3.ai.sumAi = { x: 1 }; execCommand(w3, me3, { tick: M3.tick, seat: 0, seq: 0, type: 'bot', args: { on: true } }); ok(!me3.controlled && me3.ai.sumAi === undefined, 'bot{on:true}：交给电脑，onControlChange 清掉电脑临时记忆');
  casts.length = 0; for (let i = 0; i < 3; i++) M3.step(); ok(casts.some(c => c.u === me3 && c.id === 'SummonerHeal'), '掉线接管后：电脑替该座位放召唤师技能');
  execCommand(w3, me3, { tick: M3.tick, seat: 0, seq: 1, type: 'bot', args: { on: false } }); ok(me3.controlled, 'bot{on:false}：交还玩家');
  ok(JSON.stringify(M3.setup('map12').summoners) === JSON.stringify({ loadout: { 0: ['SummonerHeal', null] }, ai: true }), 'MatchSetup.setup() 带上装配');
  const w4 = build('map12'); ten(w4); const M4 = new Match(w4, { delay: 0, hashEvery: 0 }); ok(!('summoners' in M4.setup('map12')), '没装配的对局：MatchSetup 没有 summoners 字段（旧格式）'); }
console.log(fails ? `\n${fails} 项失败` : '\n全部通过'); process.exit(fails ? 1 : 0);
