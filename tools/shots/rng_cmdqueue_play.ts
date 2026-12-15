// 联机第 ② 步：浏览器试玩（本地 dev，端口见 GAP_PORT）。真实键鼠事件操作玩家英雄：开商店买装备、Ctrl+Q 加点、右键走位、Shift+Q 快速施法、右键普攻，
// 跑满对局开头 2 分钟，截图；最后导出开局参数 + 指令表 + 逐秒哈希，交给 tools/sim/replay_check.ts replay 在 node 里重放对比。
// 用法：GAP_PORT=4250 npx tsx tools/shots/rng_cmdqueue_play.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/deploy/2_rng_cmdqueue'; mkdirSync(`${OUT}/shots`, { recursive: true });
const R = await open('champ=Ezreal&map=map12&fog=0&seed=7', '/tmp/rng_cmdq_frames');
const { G, p } = R; const log: any[] = [];
const st = async (k: string) => { const s = await G(`(() => { const P = G.player; return { k: ${JSON.stringify(k)}, t: +G.world.time.toFixed(2), tick: G.match.tick, x: Math.round(P.x), z: Math.round(P.z), dest: P.dest ? P.dest.map(Math.round) : null, target: P.target ? P.target.kind + '#' + P.target.id : null, hp: Math.round(P.hp), mp: Math.round(P.mp), gold: Math.round(P.gold), items: [...P.items], ranks: P.spells.map(s => s.rank), cds: P.spells.map(s => +s.cd.toFixed(1)), cmds: G.match.queue.log.length }; })()`); log.push(s); console.log(JSON.stringify(s)); return s; };
const run = (sec: number) => G(`(() => { for (let i = 0; i < ${Math.round(sec * 30)}; i++) G.step(1/30); })()`);
const scr = (expr: string) => G(`(() => { const u = ${expr}; return u ? window.__gap7.screenOf(u) : null; })()`) as Promise<[number, number] | null>;
const nearEnemy = `(() => { const P = G.player; return G.world.units.filter(u => u.alive && u.team !== P.team && (u.kind === 'minion' || u.kind === 'champion') && G.world.isVisibleTo(u, P.team)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
const dist = () => G(`(() => { const P = G.player, m = ${nearEnemy}; return m ? Math.hypot(m.x - P.x, m.z - P.z) : 1e9; })()`) as Promise<number>;
const t0 = Date.now();
await run(0.5); await st('start');
// 1) 商店：P 键打开 → 截图 → 用商店界面同一条路径（itemShop.buy → shopHost.tryBuy → 指令 buy）买一件攻击装（长剑 1036 等）和一件小件
await p.keyboard.press('p'); await run(0.3); await R.snap(`${OUT}/shots/01_shop_open.png`);
const pick = (ids: string[]) => `(() => { const sh = G.shopHost.shop(); const it = ${JSON.stringify(ids)}.map(id => sh.find(s => s.id === id)).find(Boolean) ?? sh.find(s => s.price >= 300 && s.price <= 1300); return [it.id, G.itemShop.buy(it)]; })()`;
const b1 = await G(pick(['1036', '1055', '1037'])); const b2 = await G(pick(['2003', '1001']));
await run(0.3); await R.snap(`${OUT}/shots/02_shop_bought.png`); await st(`buy 1036=${b1} 2003=${b2}`);
await p.keyboard.press('p'); await run(0.2);
// 2) 加点：Ctrl+Q、Ctrl+W、Ctrl+E（大乱斗开局 3 级 3 点，手动加点）
for (const k of ['q', 'w', 'e']) { await p.keyboard.down('Control'); await p.keyboard.press(k); await p.keyboard.up('Control'); }
await run(0.1); await st('rank Q W E');
// 3) 右键往前走（屏幕上半部 = 朝敌方），每 3 秒点一次，直到看见敌人在 900 内或 100 秒
for (let i = 0; i < 40; i++) {
  if (await dist() < 900) break;
  const me = (await scr('G.player'))!; await p.mouse.move(me[0] + 120, me[1] - 160); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' });
  await run(0.1); if (i === 0) { await st('right-click move'); } await run(2.9); await G('G.lookAt(G.player.x, G.player.z)');
}
await st('reached lane');
// 4) 交战到 2 分钟：Shift+Q 快速施法（鼠标指向最近敌人）、右键普攻
let shot = 0;
while ((await G('G.world.time')) < 125) {
  const s = await scr(nearEnemy); await G('G.lookAt(G.player.x, G.player.z)');
  if (s) {
    await p.mouse.move(s[0], s[1]);
    await p.keyboard.down('Shift'); await p.keyboard.press('q'); await p.keyboard.up('Shift'); await run(0.1); await st('Shift+Q');
    if (shot === 0) { await R.snap(`${OUT}/shots/03_cast_q.png`); shot++; }
    const s2 = await scr(nearEnemy); if (s2) { await p.mouse.move(s2[0], s2[1]); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); }
    await run(0.1); await st('right-click attack');
    if (shot === 1 && (await G('G.world.time')) > 100) { await R.snap(`${OUT}/shots/04_fight.png`); shot++; }
    await run(1.3);
  } else { const me = (await scr('G.player'))!; await p.mouse.move(me[0] + 100, me[1] - 150); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await run(1.5); }
}
await R.snap(`${OUT}/shots/05_two_minutes.png`); await st('end 2min');
// 5) 导出：开局参数 + 指令表 + 逐秒哈希 + 结束 tick 的哈希
const rec = await G(`(() => ({ setup: G.setup(), delay: 0, commands: G.cmdLog(), hashes: G.hashes(), final: G.hash(), finalTick: G.match.tick, winner: G.world.winner, seconds: Math.round(G.world.time) }))()`);
writeFileSync(`${OUT}/browser_play_record.json`, JSON.stringify(rec));
const types: Record<string, number> = {}; for (const c of rec.commands) types[c.type] = (types[c.type] ?? 0) + 1;
writeFileSync(`${OUT}/browser_play_log.json`, JSON.stringify({ steps: log, commandTypes: types, wallSeconds: (Date.now() - t0) / 1000 }, null, 1));
console.log('指令', types, '哈希', rec.hashes.length, '耗时', (Date.now() - t0) / 1000);
await R.b.close();
