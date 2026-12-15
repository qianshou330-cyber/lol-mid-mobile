/**
 * gap 召唤师技能 B7 自检（node / tsx）：
 *  ① 选人 → 装配（src/app/sumLoadout.ts）：可选技能按模式、两格互换、记住上次选择、开局装配（真人 = 自选，电脑 = 默认表）。
 *  ② 联机开局参数：NetSetup.summoners 往返（JSON）→ netSumSetup → 和房主同一份装配。
 *  ③ 真锁步（直接驱动 src/net/lockstep.ts 的 NetGame，内存假服务器转发，消息延迟 1–2 帧；不改 src/net）：
 *     大乱斗，3 个真人座位（0 / 1 / 2，各自选的两格），电脑按默认表，装配非空（stateHash 带召唤师技能状态）。
 *     - 座位 1 第 60 秒掉线 → 房主排 bot{on:true}，电脑接管期间替该座位放召唤师技能；
 *     - 第 120 秒「刷新页面」重连：新 NetGame（needSync）→ 房主发开局参数 + 全部指令 → 从 tick 0 快进追上 → live → bot{on:false} 交还；
 *     - 每秒哈希：房主、一直在线的座位 2、重连的座位 1，逐秒全部一致；desyncs 为 0。
 *  ④ 离线重放（同进程 + 另开进程）：房主的开局参数 + 指令表重放，逐秒哈希一致。
 *  ⑤ 反例：重连端不认 summoners 字段（= 旧客户端）→ 必须分叉（证明哈希覆盖召唤师技能状态；房主写字段前要靠能力位判断全房是新客户端，不能靠这个兜底）。
 * 用法：npx tsx tools/sim/summoners_b7_check.ts [sec=200]   ——全部通过退出 0
 *       npx tsx tools/sim/summoners_b7_check.ts replay <file.json>（子进程用）
 */
import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { ok, done, pool, build as buildWorld } from './sumTestKit';
import { thinkChampion } from '../../src/game/sim/ai';
import { applyAramChampDef, SLOTS } from '../../src/game/sim/data';
import { loadShop } from '../../src/game/sim/shop';
import { loadRecipes } from '../../src/game/sim/recipes';
import { Match } from '../../src/game/sim/match';
import { parseCommand, q, type Command } from '../../src/game/sim/commands';
import { stateHash } from '../../src/game/sim/stateHash';
import { lcg } from '../../src/game/sim/rng';
import { SUM_SLOTS, defaultLoadoutFor } from '../../src/game/sim/summoners';
import { NetGame, NET, netSumSetup, type NetSetup, type NetHuman } from '../../src/net/lockstep';
import type { NetClient, ServerMsg, Member } from '../../src/net/netClient';
import { sumChoices, validPick, pickSlot, loadSumPick, saveSumPick, firstPick, buildLoadout, type SumPick } from '../../src/app/sumLoadout';
import { EXT } from './sumTestKit';

const PUB = 'assets_riot/public';
const ver = JSON.parse(fs.readFileSync(`${PUB}/riot/ddragon/current.json`, 'utf8')).version;
(globalThis as any).fetch = async (url: string) => { const b = fs.readFileSync(PUB + url); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const shop = await loadShop(ver); const recipes = await loadRecipes(ver);
Math.random = () => { throw new Error('模拟 / 锁步里不该调用 Math.random'); };

/** 按联机开局参数建一局（和 gameApp.startGame 联机分支同样的步骤：蓝 0–4 再红 0–4 加英雄 → ai.off → 真人座位玩家控制 + 手动加点 → 装配 → Match） */
function buildMatch(setup: NetSetup, o: { ignoreSum?: boolean } = {}) {
  const w = buildWorld('map12', setup.seed); w.shop = shop; w.recipes = recipes;
  const def = (id: string) => { const d = pool.find(x => x.id === id); if (!d) throw new Error('英雄不在池里 ' + id); return applyAramChampDef(d); };
  setup.blue.forEach((id, i) => { const a = w.addChampion(def(id), 100, i, false); a.ai.off = (i - 2) * 110; });
  setup.red.forEach((id, i) => { const b = w.addChampion(def(id), 200, i); b.ai.off = (i - 2) * 110; });
  for (const h of setup.humans) { const u = w.champions().find(x => x.team === 100 && x.slot === h.seat); if (u) { u.controlled = true; w.setManualLevel(u, true, true); } }
  const ss = o.ignoreSum ? null : netSumSetup(setup); if (ss) w.configureSummoners(ss);
  return new Match(w, { delay: setup.delay, hashEvery: 30 });
}

// ---------------- ① 选人 → 装配 ----------------
const store = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
function part1() {
  console.log('— ① 选人 → 装配 —');
  const A = sumChoices(false, EXT).map(c => c.id), C = sumChoices(true, EXT).map(c => c.id), A0 = sumChoices(false).map(c => c.id), C0 = sumChoices(true).map(c => c.id);
  ok(A.length === 8 && A.includes('SummonerSnowball') && !A.includes('SummonerSmite') && !A.includes('SummonerTeleport'), `大乱斗可选 8 个（含标记，无惩戒 / 传送）：${A.join(' ')}`);
  ok(C.length === 9 && C.includes('SummonerSmite') && C.includes('SummonerTeleport') && !C.includes('SummonerSnowball'), `峡谷可选 9 个（含惩戒 / 传送，无标记）：${C.join(' ')}`);
  ok(JSON.stringify(A) === JSON.stringify(A0) && JSON.stringify(C) === JSON.stringify(C0), '规则没加载时的后备表和 bin mGameModes 一致');
  ok(sumChoices(false, EXT).find(c => c.id === 'SummonerSnowball')?.name === '标记' && sumChoices(true, EXT).find(c => c.id === 'SummonerDot')?.name === '引燃', '中文名取 bin zh.name（标记 / 引燃）');
  ok(sumChoices(false, EXT).every(c => c.icon.startsWith('/riot/hud/summoners/')), '每个都有图标（config icons 0 档）');
  ok(validPick(false, ['SummonerFlash', 'SummonerHeal']) && !validPick(false, ['SummonerFlash', 'SummonerFlash']) && !validPick(false, ['SummonerSmite', 'SummonerFlash']) && !validPick(true, ['SummonerSnowball', 'SummonerFlash']) && !validPick(false, 'x'), '合法性：不能重复、不能选本模式没有的、类型不对拒绝');
  const p: SumPick = ['SummonerFlash', 'SummonerSnowball'];
  ok(JSON.stringify(pickSlot(p, 1, 'SummonerHeal')) === '["SummonerFlash","SummonerHeal"]', '选 F = 治疗 → [闪现, 治疗]');
  ok(JSON.stringify(pickSlot(p, 0, 'SummonerSnowball')) === '["SummonerSnowball","SummonerFlash"]', 'D 选了 F 已有的标记 → 两格互换（同原版）');
  ok(JSON.stringify(firstPick(false)) === '["SummonerFlash","SummonerSnowball"]' && JSON.stringify(firstPick(true, 'jungle')) === '["SummonerFlash","SummonerSmite"]' && JSON.stringify(firstPick(true, 'top')) === '["SummonerFlash","SummonerTeleport"]', '首次默认：大乱斗闪现 + 标记；峡谷按分路（打野惩戒、上路传送）');
  store.clear(); ok(JSON.stringify(loadSumPick(false)) === JSON.stringify(firstPick(false)), '没存过 → 默认');
  saveSumPick(false, ['SummonerHeal', 'SummonerDot']); saveSumPick(true, ['SummonerSmite', 'SummonerFlash']);
  ok(JSON.stringify(loadSumPick(false)) === '["SummonerHeal","SummonerDot"]' && JSON.stringify(loadSumPick(true, 'mid')) === '["SummonerSmite","SummonerFlash"]', '记住上次选择（大乱斗 / 峡谷分开存）');
  store.set('aram3d.summoners.aram', '["SummonerSmite","SummonerFlash"]'); ok(JSON.stringify(loadSumPick(false)) === JSON.stringify(firstPick(false)), '存的不合法（大乱斗存了惩戒）→ 回默认');
  store.set('aram3d.summoners.aram', '{坏json'); ok(JSON.stringify(loadSumPick(false)) === JSON.stringify(firstPick(false)), '存的是坏 JSON → 回默认，不抛');
  const champs = pool.slice(0, 10);
  const lo = buildLoadout(false, champs.map((d, i) => ({ seat: i, tags: d.dd.tags, pick: i === 0 ? ['SummonerHeal', 'SummonerExhaust'] : i === 1 ? ['SummonerSmite', 'SummonerFlash'] : undefined })));
  ok(JSON.stringify(lo[0]) === '["SummonerHeal","SummonerExhaust"]', '开局装配：真人座位 = 自己选的');
  ok(JSON.stringify(lo[1]) === JSON.stringify(defaultLoadoutFor(false, undefined, champs[1].dd.tags)), '选的不合法（大乱斗惩戒）→ 按默认表');
  ok(champs.every((d, i) => i < 2 || JSON.stringify(lo[i]) === JSON.stringify(defaultLoadoutFor(false, undefined, d.dd.tags))) && Object.keys(lo).length === 10, '电脑 8 个座位按默认表（英雄第一个标签），10 个座位都有');
  const lr = buildLoadout(true, ['top', 'jungle', 'mid', 'bot', 'support'].map((r, i) => ({ seat: i, role: r, pick: i === 2 ? ['SummonerTeleport', 'SummonerDot'] : undefined })));
  ok(JSON.stringify(lr[2]) === '["SummonerTeleport","SummonerDot"]' && JSON.stringify(lr[1]) === '["SummonerFlash","SummonerSmite"]', '峡谷：中路自选传送 + 引燃，电脑打野默认惩戒');
}

// ---------------- 锁步：每个客户端一个 worker 线程（各自一份模块状态，同浏览器里各端各一个页面；
// 模拟里的单位编号计数器是模块级的，几个 World 放同一线程会互相串号），主线程当房间服务器转发，消息延迟 1–2 帧 ----------------
type Out = { to: string; d: any };
/** worker 端：一个客户端（NetGame + 本机 Match + 假玩家） */
function clientWorker() {
  console.warn = () => {}; // 锁步分叉警告：只计数（desyncs），不刷屏
  let ng: NetGame | null = null, M: Match | null = null, rnd = lcg(1), seat = -1, cid = '', members: Member[] = [], out: Out[] = [], ffTicks = 0, aiSum = 0, humanSum = 0;
  const client = () => ({ cid, get isHost() { return cid === 'h0'; }, get members() { return members; }, rtt: 0, sentBytes: 0,
    toHost(d: any) { out.push({ to: 'h0', d }); }, toAll(d: any) { out.push({ to: '*', d }); }, to(o: string, d: any) { out.push({ to: o, d }); } }) as unknown as NetClient;
  parentPort!.on('message', (m: any) => {
    if (m.k === 'init') {
      cid = m.cid; seat = m.seat; rnd = lcg(seat * 977 + 5); members = m.members; ng = new NetGame(client(), m.setup, seat); ng.log = () => {}; ng.tip = () => {};
      const attach = (st: NetSetup) => { M = buildMatch(st, { ignoreSum: !!m.ignoreSum }); ng!.attach(M); ng!.loadedLocal(); };
      if (m.setup) attach(m.setup); else { ng.needSync = true; ng.wantLive = true; ng.onSetup = st => attach(st); }
    } else if (m.k === 'frame') {
      members = m.members; for (const x of m.msgs as ServerMsg[]) ng!.onServer(x);
      if (M && ng) {
        ng.frame(); playerOrders(M, seat, rnd, (t, a) => ng!.order(t, a));
        let steps = 0; const max = cid === 'h0' ? 1 : (ng.behind() > ng.delay + NET.batch ? NET.maxCatchUp : 1); // 同 gameApp：落后了一帧多跑几步（重连快进）
        while (steps < max && ng.beforeStep()) {
          M.step(thinkChampion); ng.afterStep(); steps++;
          for (const e of M.w.events as any[]) if (e.t === 'summoner' && e.u?.kind === 'champion' && e.u.team === 100 && e.u.slot <= 2) { if (e.u.controlled) humanSum++; else if (e.u.slot === 1) aiSum++; }
          M.w.events.length = 0;
        }
        if (steps > 1) ffTicks += steps;
      }
      parentPort!.postMessage({ out, tick: M?.tick ?? -1 }); out = [];
    } else if (m.k === 'end') {
      const w = M!.w; parentPort!.postMessage({ hashes: M!.hashes, all: ng!.all, desyncs: ng!.desyncs.length, final: stateHash(w), hasLoadout: !!w.summoners?.hasLoadout(), seat1Controlled: !!M!.seats[1]?.controlled, ffTicks, aiSum, humanSum, tick: M!.tick });
    }
  });
}

/** 假玩家（只读本机模拟状态 + 自己的随机数）：走位 / 普攻 / 施法 / 加点 / 召唤师技能 */
function playerOrders(M: Match, seat: number, rnd: () => number, order: (type: any, args: any) => void) {
  const w = M.w; const u = M.seats[seat]; if (!u || !u.controlled || (M.tick + seat) % 6 !== 0) return;
  if (u.manualLevel && u.points > 0) order('rank', { i: Math.floor(rnd() * 4) });
  if (!u.alive) return;
  const foes = w.units.filter(e => e.alive && e.team !== u.team && e.kind === 'champion' && w.isVisibleTo(e, u.team) && Math.hypot(e.x - u.x, e.z - u.z) < 1100).sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
  const r = rnd();
  if (foes.length && r < 0.06) { const t = foes[0]; order('summoner', { slot: SUM_SLOTS[Math.floor(rnd() * 2)], target: rnd() < 0.5 ? t.id : (rnd() < 0.5 ? u.id : null), x: q(t.x), z: q(t.z) }); }
  else if (foes.length && r < 0.3) { const t = foes[0]; order('cast', { slot: SLOTS[Math.floor(rnd() * 4)], x: q(t.x), z: q(t.z), target: rnd() < 0.7 ? t.id : null }); }
  else if (foes.length && r < 0.7) order('attack', { target: foes[0].id });
  else { const n = w.nexus[u.team === 100 ? 200 : 100]; const k = 0.15 + rnd() * 0.4; order('move', { x: q(u.x + (n.x - u.x) * k + (rnd() - 0.5) * 500), z: q(u.z + (n.z - u.z) * k + (rnd() - 0.5) * 500) }); }
}

class WClient {
  w: Worker; private res: ((v: any) => void) | null = null;
  constructor() { this.w = new Worker(new URL(import.meta.url), { execArgv: ['--import', 'tsx'], workerData: { role: 'client' } }); this.w.on('message', m => { const r = this.res; this.res = null; r?.(m); }); this.w.on('error', e => { console.error('worker', e); process.exit(2); }); }
  ask(m: any): Promise<any> { return new Promise(r => { this.res = r; this.w.postMessage(m); }); }
}
async function netRun(sec: number, o: { oldRejoiner?: boolean } = {}) {
  const blue = pool.slice(0, 5).map(d => d.id), red = pool.slice(5, 10).map(d => d.id);
  const humans: NetHuman[] = [0, 1, 2].map(s => ({ seat: s, cid: (s === 0 ? 'h' : 'g') + s, name: 'p' + s }));
  const picks: Record<number, SumPick> = { 0: ['SummonerFlash', 'SummonerSnowball'], 1: ['SummonerHeal', 'SummonerDot'], 2: ['SummonerBarrier', 'SummonerExhaust'] };
  const loadout = buildLoadout(false, [...blue, ...red].map((id, i) => ({ seat: i, tags: pool.find(d => d.id === id)!.dd.tags, pick: picks[i] })), EXT);
  const setup: NetSetup = JSON.parse(JSON.stringify({ seed: 4242, blue, red, humans, delay: 3, summoners: process.env.B7_NOSUM ? undefined : { v: 1, loadout, ai: true } }));
  const online = new Map<string, boolean>(); const cl = new Map<string, WClient>(); let q: { at: number; to: string; m: ServerMsg }[] = []; let frame = 0, bytes = 0;
  const members = (): Member[] => humans.map(h => ({ cid: h.cid, name: h.name, seat: h.seat, online: !!online.get(h.cid) }));
  const start = async (cid: string, seat: number, st: NetSetup | null, ignoreSum = false) => { const c = cl.get(cid) ?? new WClient(); cl.set(cid, c); online.set(cid, true); c.w.postMessage({ k: 'init', cid, seat, setup: st, ignoreSum, members: members() }); };
  for (const h of humans) await start(h.cid, h.seat, setup);
  const T = sec * 30, DROP = 60 * 30, BACK = 120 * 30; let hostTick = 0; const old = new Map<string, WClient>();
  for (let guard = 0; hostTick < T + 3 && guard < T * 4; guard++) {
    frame++;
    if (hostTick >= DROP && online.get('g1') && hostTick < BACK) { online.set('g1', false); q.push({ at: frame + 1, to: 'h0', m: { t: 'peer', ev: 'leave', cid: 'g1' } }); old.set('g1', cl.get('g1')!); cl.delete('g1'); }
    if (hostTick >= BACK && !online.get('g1')) { await start('g1', 1, null, !!o.oldRejoiner); q.push({ at: frame + 1, to: 'h0', m: { t: 'peer', ev: 'rejoin', cid: 'g1' } }); } // 「刷新页面」：新 worker = 新页面，从零建局
    const due = q.filter(p => p.at <= frame); q = q.filter(p => p.at > frame);
    const res = await Promise.all([...cl].filter(([cid]) => online.get(cid)).map(async ([cid, c]) => [cid, await c.ask({ k: 'frame', members: members(), msgs: due.filter(p => p.to === cid).map(p => p.m) })] as const));
    for (const [cid, r] of res) {
      if (cid === 'h0') hostTick = r.tick;
      for (const x of r.out as Out[]) { const s = JSON.stringify(x.d); for (const to of x.to === '*' ? humans.map(h => h.cid).filter(t => t !== cid) : [x.to]) { if (!online.get(to)) continue; bytes += s.length; q.push({ at: frame + 1 + (frame + to.length) % 2, to, m: { t: 'msg', from: cid, d: JSON.parse(s) } }); } }
    }
  }
  // 收尾：队友把剩下的已定稿 tick 跑完（房主不再往前）
  const fin = async (cid: string) => (await cl.get(cid)!.ask({ k: 'end' }));
  const host = await fin('h0');
  for (let k = 0; k < 30; k++) { frame++; const due = q.filter(p => p.at <= frame); q = q.filter(p => p.at > frame); for (const cid of ['g1', 'g2']) { const r = await cl.get(cid)!.ask({ k: 'frame', members: members(), msgs: due.filter(p => p.to === cid).map(p => p.m) }); for (const x of r.out as Out[]) if (x.to !== 'h0') { /* 队友 → 队友：无 */ } } }
  const g1 = await fin('g1'), g2 = await fin('g2');
  for (const c of [...cl.values(), ...old.values()]) await c.w.terminate();
  // 只比到房主停下的 tick（队友最多比房主少跑 delay 个 tick）
  let botOnAt = -1, botOffAt = -1; for (const cmd of host.all as Command[]) if (cmd.type === 'bot' && cmd.seat === 1) { if ((cmd.args as any).on && botOnAt < 0) botOnAt = cmd.tick; if (!(cmd.args as any).on && botOffAt < 0) botOffAt = cmd.tick; }
  return { setup, host, g1, g2, botOnAt, botOffAt, bytes };
}
const cmpH = (a: [number, string][], b: [number, string][]) => { const n = Math.min(a.length, b.length); /* 队友比房主最多少跑几个 tick：按共同的秒数比，且要求共同秒数覆盖房主全部（差 ≤ 1） */ for (let i = 0; i < n; i++) if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return { same: false, n, first: a[i][0] }; return { same: Math.abs(a.length - b.length) <= 1 && n > 0, n, first: -1 }; };

function replayFile(rec: { setup: NetSetup; commands: Command[]; hashes: [number, string][] }) {
  const M = buildMatch(rec.setup); for (const raw of rec.commands) { const c = parseCommand(JSON.parse(JSON.stringify(raw))); if (c) M.queue.receive(c); }
  const last = rec.hashes[rec.hashes.length - 1][0]; while (M.tick < last) { M.step(thinkChampion); M.w.events.length = 0; }
  return cmpH(rec.hashes, M.hashes);
}

if (!isMainThread && workerData?.role === 'client') clientWorker();
else if (process.argv[2] === 'replay') { const r = replayFile(JSON.parse(fs.readFileSync(process.argv[3], 'utf8'))); console.log(JSON.stringify(r)); process.exit(r.same ? 0 : 1); }
async function main() {
const SEC = Number((process.argv.find(a => a.startsWith('sec=')) ?? 'sec=200').slice(4));
part1();

console.log('— ② 联机开局参数 —');
{ const lo = buildLoadout(false, pool.slice(0, 10).map((d, i) => ({ seat: i, tags: d.dd.tags, pick: i === 0 ? ['SummonerHeal', 'SummonerBoost'] : undefined })));
  const s: NetSetup = JSON.parse(JSON.stringify({ seed: 1, blue: [], red: [], humans: [], delay: 3, summoners: { v: 1, loadout: lo, ai: true } }));
  const back = netSumSetup(s); ok(!!back && JSON.stringify(back.loadout) === JSON.stringify(lo) && back.ai === true, 'NetSetup.summoners JSON 往返 → netSumSetup 拿回同一份装配（座位键变字符串也一样用）');
  const M = buildMatch({ ...s, seed: 3, blue: pool.slice(0, 5).map(d => d.id), red: pool.slice(5, 10).map(d => d.id), humans: [{ seat: 0, cid: 'h0', name: 'a' }] });
  const me = M.w.champions().find(u => u.team === 100 && u.slot === 0)!; M.step(thinkChampion);
  ok(M.w.summoners!.hasLoadout() && M.w.summoners!.slots(me).map(x => x.id).join(',') === 'SummonerHeal,SummonerBoost', '按开局参数建局：座位 0 装上治疗 + 净化，hasLoadout = true（哈希带召唤师技能状态）'); }

console.log(`— ③ 真锁步（NetGame × 3，${SEC} 秒；座位 1 第 60 秒掉线、第 120 秒刷新重连）—`);
const t0 = Date.now(); const R = await netRun(SEC);
const hH: [number, string][] = R.host.hashes, h1: [number, string][] = R.g1.hashes, h2: [number, string][] = R.g2.hashes;
console.log(`    房主 ${hH.length} 个逐秒哈希，${R.host.all.length} 条指令，消息 ${(R.bytes / 1024).toFixed(0)} KB，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
ok(hH.length >= SEC - 1, `房主跑满 ${SEC} 秒（${hH.length} 个哈希）`);
const c2 = cmpH(hH, h2); ok(c2.same, `一直在线的座位 2：逐秒哈希 ${c2.n} 个全部一致${c2.first >= 0 ? `（首个不同 tick ${c2.first}）` : ''}`);
const c1 = cmpH(hH, h1); ok(c1.same, `刷新重连的座位 1：从 tick 0 快进后，逐秒哈希 ${c1.n} 个全部一致${c1.first >= 0 ? `（首个不同 tick ${c1.first}）` : ''}`);
ok(R.g1.ffTicks >= 120 * 30 - 200, `重连快进：新页面从 tick 0 起一帧多步（每帧最多 ${NET.maxCatchUp}）追了 ${R.g1.ffTicks} tick`);
ok(R.host.desyncs === 0 && R.g1.desyncs === 0 && R.g2.desyncs === 0, `锁步自带的哈希比对：三端 desyncs 都是 0`);
ok(R.botOnAt >= 60 * 30 && R.botOnAt <= 60 * 30 + 10 && R.botOffAt > 120 * 30 && R.botOffAt < 130 * 30, `掉线接管 bot{on} 在 tick ${R.botOnAt}，重连交还 bot{off} 在 tick ${R.botOffAt}`);
ok(R.host.aiSum > 0, `电脑接管期间替座位 1 放了 ${R.host.aiSum} 次召唤师技能（治疗 / 引燃）`);
ok(R.host.humanSum > 0, `真人座位通过指令放了 ${R.host.humanSum} 次召唤师技能`);
ok(R.host.seat1Controlled && R.g1.seat1Controlled && R.g2.seat1Controlled, '交还后座位 1 三端都回到玩家控制');
ok(R.host.hasLoadout && R.g1.hasLoadout && R.g2.hasLoadout, '三端 hasLoadout = true（逐秒哈希里带召唤师技能状态）');

console.log('— ④ 离线重放（开局参数 + 指令表）—');
{ const rec = { setup: R.setup, commands: [...R.host.all as Command[]].sort((a, b) => a.seq - b.seq), hashes: hH };
  const a = replayFile(rec); ok(a.same, `同进程重放：逐秒 ${a.n} 个一致`);
  const f = '/tmp/summoners_b7_rec.json'; fs.writeFileSync(f, JSON.stringify(rec));
  const b = spawnSync('npx', ['tsx', 'tools/sim/summoners_b7_check.ts', 'replay', f], { encoding: 'utf8' }); const br = (() => { try { return JSON.parse(b.stdout.trim().split('\n').pop()!); } catch { return null; } })();
  ok(b.status === 0 && !!br?.same, `另开进程重放：${br ? `逐秒 ${br.n} 个一致` : b.stderr.slice(0, 300)}`);
  const k = rec.commands.findIndex(c => c.type === 'summoner' && c.tick > 30 * 30); const bad = JSON.parse(JSON.stringify(rec)); bad.commands[k].args.slot = bad.commands[k].args.slot === 'D' ? 'F' : 'D';
  const c = replayFile(bad); ok(!c.same, `反例：把 1 条召唤师技能指令（tick ${rec.commands[k]?.tick}）的 D/F 对调 → 检出分叉（tick ${c.first}）`); }

console.log('— ⑤ 反例：重连端是旧客户端（不认 summoners 字段）—');
{ const R2 = await netRun(130, { oldRejoiner: true }); const c = cmpH(R2.host.hashes, R2.g1.hashes);
  ok(!c.same && R2.g1.desyncs > 0, `旧客户端快进出来的哈希从 tick ${c.first} 起就不同，desyncs ${R2.g1.desyncs}：混房时只能事后报分叉 → 房主写 summoners 前必须先确认全房都报了能力位`); }
done();
}
if (isMainThread && process.argv[2] !== 'replay') await main();
