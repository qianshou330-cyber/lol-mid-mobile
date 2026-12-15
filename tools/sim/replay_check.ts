/**
 * 联机第 ② 步：回放校验工具。验证「同一种子 + 同一份指令表」重放出来的对局逐秒哈希完全一致。
 *
 * 用法：
 *   npx tsx tools/sim/replay_check.ts                 全套自检（下面 1–4），任何一项不一致退出码 1
 *   npx tsx tools/sim/replay_check.ts record <out.json> [seed=1] [delay=2] [seats=0,1,5] [min=20]
 *   npx tsx tools/sim/replay_check.ts replay <in.json> 按文件里的开局参数 + 指令表重放，逐秒对比哈希
 *
 * 全套自检：
 *   1. 录制：大乱斗，3 个真人座位（蓝 0、蓝 1、红 5，座位 0 手动加点）由脚本「假玩家」生成指令（走位 / 普攻 / 施法 / 加点 /
 *      买卖 / 撤销 / 停止 / 原地不动 / 主动装备，外加故意指向不存在单位的坏指令），输入延迟 2 tick（模拟以后的锁步）；同一 tick 内各座位乱序提交。
 *   2. 同进程重放：新建 World（单位编号归零），按 tick 开头执行指令，逐秒哈希对比。
 *   3. 另开进程重放（tsx 子进程读同一个 JSON），逐秒哈希对比。
 *   （另有两条反例：改 1 条指令的坐标、改种子，必须检出不一致，证明检查灵敏）
 *   4. 单机路径：延迟 0（指令在两次 step 之间立即执行，和浏览器单机一样）录一局，再用「tick 开头执行」的方式重放，逐秒对比，
 *      证明单机立即执行和锁步执行结果逐位相同。
 * 假玩家只读模拟状态、自己的随机数（lcg，不碰 w.rng）；它生成的指令被原样记进文件，重放时不再运行它。
 * 文件格式：{ setup: MatchSetup, delay, commands: Command[], hashes: [tick, 哈希][], final: 结束时哈希, finalTick, winner, seconds }
 * 浏览器导出的文件（window.__game.setup() / cmdLog() / hashes()）用同一个 replay 子命令重放。
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { NavGrid } from '../../src/game/nav';
import { World, type Team, type Unit } from '../../src/game/sim/world';
import { thinkChampion } from '../../src/game/sim/ai';
import { SPELLS, SLOTS, applyAramChampDef, type ChampDef } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { loadRecipes } from '../../src/game/sim/recipes';
import { pickLineup } from '../../src/game/lineup';
import { Match, type MatchSetup } from '../../src/game/sim/match';
import { loadSummonerRules } from './sumSetup'; // gap 召唤师技能 B1
import { parseCommand, q, type Command, type CmdArgs, type CmdType } from '../../src/game/sim/commands';
import { stateHash } from '../../src/game/sim/stateHash';
import { lcg } from '../../src/game/sim/rng';
import champs from '../../config/champions.json';
import maps from '../../config/maps.json';

const PUB = 'assets_riot/public';
(globalThis as any).fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
Math.random = () => { throw new Error('联机第 ② 步：模拟里不该再调用 Math.random（改用 w.rng）'); };

const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
const m = JSON.parse(fs.readFileSync(`${PUB}/riot/map/map12/map.json`, 'utf8')); const nb = fs.readFileSync(`${PUB}/riot/map/map12/${m.navgrid.file}`);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/map12.json`, 'utf8'));
const pool: ChampDef[] = champs.champions.filter(c => SPELLS[c.id] && fs.existsSync(`${PUB}/riot/rules/champions/${c.id}.json`)).map(c => {
  const dd = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/${ver}/data/zh_CN/champion/${c.id}.json`, 'utf8')).data[c.id];
  const r = JSON.parse(fs.readFileSync(`${PUB}/riot/rules/champions/${c.id}.json`, 'utf8'));
  return { id: c.id, key: c.id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[c.id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c.red } as ChampDef;
}).filter(d => d.rules);
const shop = await loadShop(ver); const recipes = await loadRecipes(ver);

/** 按开局参数建一局（和 gameApp.startGame 的大乱斗分支同样的步骤：加英雄 → ai.off → 手动加点退点 → Match） */
function build(setup: MatchSetup, delay: number) {
  if (setup.map !== 'map12') throw new Error('回放工具目前只支持大乱斗 map12');
  const w = new World(nav, rules, m.placements, (maps as any).maps.map12.lanes.mid, setup.seed); w.shop = shop; w.recipes = recipes;
  for (const [seat, id] of setup.order) {
    const def = pool.find(d => d.id === id); if (!def) throw new Error(`英雄 ${id} 不在池里`);
    const team: Team = seat < 5 ? 100 : 200, slot = seat % 5;
    const u = w.addChampion(applyAramChampDef(def), team, slot, setup.humans.includes(seat)); u.ai.off = (slot - 2) * 110;
  }
  for (const u of w.champions()) if (setup.manualLevel.includes((u.team === 100 ? 0 : 5) + u.slot)) w.setManualLevel(u, true, true);
  if (setup.summoners) { w.rules.summoners = loadSummonerRules(); w.configureSummoners(setup.summoners); } // gap 召唤师技能 B1：开局参数里的装配（旧回放没有这个字段 = 不装配）
  return new Match(w, { delay, hashEvery: 30 });
}
/** 默认开局参数：和 headless.ts 一样的阵容与加入顺序（蓝 i、红 i 交替） */
function defaultSetup(seed: number, humans: number[]): MatchSetup {
  const LU = pickLineup(pool, { get: () => null, has: () => false });
  const order: [number, string][] = []; for (let i = 0; i < 5; i++) { order.push([i, LU.blue[i].id]); order.push([5 + i, LU.red[i].id]); }
  return { seed, map: 'map12', order, humans, manualLevel: humans.includes(0) ? [0] : [] };
}

/** 假玩家：每个真人座位每 6 tick 想一次（按座位错开），只读状态 + 自己的随机数 */
function botOrders(M: Match, rnd: () => number): { seat: number; type: CmdType; args: any }[] {
  const w = M.w; const out: { seat: number; type: CmdType; args: any }[] = [];
  for (let seat = 0; seat < 10; seat++) {
    const u = M.seats[seat]; if (!u || !u.controlled || (M.tick + seat) % 6 !== 0) continue;
    const push = <T extends CmdType>(type: T, args: CmdArgs[T]) => out.push({ seat, type, args });
    if (u.manualLevel && u.points > 0) push('rank', { i: Math.floor(rnd() * 4) });
    if (w.canShop(u) && rnd() < 0.3) {
      const r = rnd();
      if (r < 0.6) { const can = w.shop.filter(it => it.price > 0 && it.price <= u.gold); if (can.length) push('buy', { item: can[Math.floor(rnd() * can.length)].id }); }
      else if (r < 0.75 && u.items.length) push('sell', { idx: Math.floor(rnd() * u.items.length) });
      else if (r < 0.9) push('undo', {});
    }
    if (!u.alive) continue;
    const foes = w.units.filter(e => e.alive && e.team !== u.team && e.targetable !== false && !e.invuln && w.isVisibleTo(e, u.team) && Math.hypot(e.x - u.x, e.z - u.z) < 1000)
      .sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
    const r = rnd();
    if (r < 0.01) push('attack', { target: 999999 }); // 坏指令：目标不存在
    else if (r < 0.02) push('stop', {});
    else if (r < 0.03) push('hold', { on: rnd() < 0.5 });
    else if (r < 0.04 && u.items.length) push('useItem', { slot: Math.floor(rnd() * u.items.length) });
    else if (foes.length && r < 0.30) { const t = foes[0]; push('cast', { slot: SLOTS[Math.floor(rnd() * 4)], x: q(t.x), z: q(t.z), target: rnd() < 0.7 ? t.id : null }); }
    else if (foes.length && r < 0.75) push('attack', { target: foes[Math.floor(rnd() * Math.min(3, foes.length))].id });
    else if (r < 0.9 || !foes.length) { const n = w.nexus[(u.team === 100 ? 200 : 100) as Team]; const k = 0.15 + rnd() * 0.5; push('move', { x: q(u.x + (n.x - u.x) * k + (rnd() - 0.5) * 600), z: q(u.z + (n.z - u.z) * k + (rnd() - 0.5) * 600) }); }
    else { const home = w.shrine[u.team]; push('move', { x: q(home.x), z: q(home.z), am: 1 }); }
  }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } // 同一 tick 内乱序提交，验证执行顺序只看座位号 + seq
  return out;
}

interface Rec { setup: MatchSetup; delay: number; commands: Command[]; hashes: [number, string][]; final: string; finalTick?: number; winner: number | null; seconds: number; executed?: number }
function record(seed: number, delay: number, humans: number[], maxMin: number): Rec {
  const setup = defaultSetup(seed, humans); const M = build(setup, delay); const rnd = lcg(seed * 7919 + 13);
  while (!M.w.winner && M.w.time < maxMin * 60) {
    for (const o of botOrders(M, rnd)) M.queue.submit(o.seat, o.type, o.args);
    M.step(thinkChampion); M.w.events.length = 0;
  }
  // 录像里存的是「提交的指令」（延迟模式下包括已排队的），按 seq 排
  return { setup, delay, commands: [...M.queue.log].sort((a, b) => a.seq - b.seq), hashes: M.hashes, final: stateHash(M.w), finalTick: M.tick, winner: M.w.winner, seconds: Math.round(M.w.time), executed: M.queue.log.length };
}
function replay(rec: Rec) {
  const M = build(rec.setup, rec.delay); let bad = 0;
  for (const raw of rec.commands) { const c = parseCommand(JSON.parse(JSON.stringify(raw))); if (!c) { bad++; continue; } M.queue.receive(c); }
  const lastTick = Math.max(rec.finalTick ?? 0, rec.hashes.length ? rec.hashes[rec.hashes.length - 1][0] : 0); // 跑到录制结束的那个 tick（最终哈希也要对上）
  while (M.tick < lastTick) { M.step(thinkChampion); M.w.events.length = 0; }
  let firstDiff = -1; const n = Math.min(rec.hashes.length, M.hashes.length);
  for (let i = 0; i < n; i++) if (rec.hashes[i][0] !== M.hashes[i][0] || rec.hashes[i][1] !== M.hashes[i][1]) { firstDiff = i; break; }
  const same = firstDiff < 0 && M.hashes.length === rec.hashes.length;
  return { same, compared: n, firstDiff: firstDiff < 0 ? null : { tick: rec.hashes[firstDiff][0], want: rec.hashes[firstDiff][1], got: M.hashes[firstDiff]?.[1] }, badCmds: bad, late: M.queue.late, final: stateHash(M.w), winner: M.w.winner };
}
const kv = (args: string[]) => new Map(args.filter(a => a.includes('=')).map(a => a.split('=') as [string, string]));
const cmd = process.argv[2] ?? 'all';
if (cmd === 'record') {
  const o = kv(process.argv.slice(4)); const rec = record(Number(o.get('seed') ?? 1), Number(o.get('delay') ?? 2), (o.get('seats') ?? '0,1,5').split(',').map(Number), Number(o.get('min') ?? 20));
  fs.writeFileSync(process.argv[3], JSON.stringify(rec)); console.log(`已录制：${rec.commands.length} 条指令，${rec.hashes.length} 个逐秒哈希，${rec.seconds}s，结果 ${rec.winner ?? '未分胜负'}，最终 ${rec.final}`);
} else if (cmd === 'replay') {
  const rec = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) as Rec; const r = replay(rec);
  console.log(JSON.stringify({ file: process.argv[3], ...r }));
  process.exit(r.same ? 0 : 1);
} else {
  const dir = '/tmp/replay_check'; fs.mkdirSync(dir, { recursive: true }); let ok = true;
  const line = (name: string, pass: boolean, info: string) => { ok &&= pass; console.log(`${pass ? '一致  ' : '不一致'} ${name}：${info}`); };
  for (const [tag, seed, delay, humans] of [['lockstep', 1, 2, [0, 1, 5]], ['lockstep', 2, 3, [0, 6]], ['local', 1, 0, [0]], ['local', 3, 0, [0]]] as [string, number, number, number[]][]) {
    const t0 = Date.now(); const rec = record(seed, delay, humans, 20); const f = `${dir}/${tag}_s${seed}.json`; fs.writeFileSync(f, JSON.stringify(rec));
    const types: Record<string, number> = {}; for (const c of rec.commands) types[c.type] = (types[c.type] ?? 0) + 1;
    console.log(`\n== ${tag} 种子 ${seed}，延迟 ${delay} tick，真人座位 ${humans.join(',')}：${rec.commands.length} 条指令 ${JSON.stringify(types)}，${rec.hashes.length} 秒，结果 ${rec.winner ?? '未分胜负'}，录制 ${(Date.now() - t0) / 1000}s`);
    const a = replay(rec); line('同进程重放', a.same, `对比 ${a.compared} 个逐秒哈希${a.firstDiff ? `，首个不同在 tick ${a.firstDiff.tick}` : ''}，坏指令 ${a.badCmds}，迟到 ${a.late}，最终 ${a.final}`);
    const b = spawnSync('npx', ['tsx', 'tools/sim/replay_check.ts', 'replay', f], { encoding: 'utf8' }); const br = (() => { try { return JSON.parse(b.stdout.trim().split('\n').pop()!); } catch { return null; } })();
    line('另开进程重放', b.status === 0 && !!br?.same, br ? `对比 ${br.compared} 个，最终 ${br.final}` : `子进程失败：${b.stderr.slice(0, 300)}`);
    line('最终哈希', a.final === rec.final, `${rec.final} / ${a.final}`);
    if (tag === 'lockstep' && seed === 1) { // 反例：改掉一条指令（第 1000 条走位的 x 加 1），哈希必须在那之后变（证明检查是灵敏的）
      const k = rec.commands.findIndex((c, i) => i >= 1000 && c.type === 'move'); const bad = JSON.parse(JSON.stringify(rec)) as Rec; (bad.commands[k].args as any).x += 1;
      const c = replay(bad); line('反例（改 1 条指令坐标 +1）应当不一致', !c.same, c.firstDiff ? `从 tick ${c.firstDiff.tick} 起不同（该指令 tick ${rec.commands[k].tick}）` : '没有检出！');
      const d = replay({ ...rec, setup: { ...rec.setup, seed: rec.setup.seed + 1 } }); line('反例（种子 +1）应当不一致', !d.same, d.firstDiff ? `从 tick ${d.firstDiff.tick} 起不同` : '没有检出！');
    }
  }
  console.log(ok ? '\n全部一致' : '\n有不一致'); process.exit(ok ? 0 : 1);
}
