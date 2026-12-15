// r3_sim_swallow ①：src/game/sim/plants.ts onHit —— 植物被普攻打掉后，应清掉其它单位指向它的 target 和 windup
// （原提交 ea284db 写了这句，但被同一行前面的行尾注释吞掉）。无浏览器。
// 运行：cd <worktree> && nice -n 19 node_modules/.bin/tsx tools/sim/plantDestroyClearsTargets.test.ts [--base=<仓库>]
import { buildWorld, addChamp, place, DT } from './p2fix_kit';
let fail = 0; const ok = (n: string, c: boolean, d = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${d ? '  ' + d : ''}`); if (!c) fail++; };
const w = buildWorld('map11'); const P = w.plants!;
const a = addChamp(w, 'Garen', 100, 0, true), b = addChamp(w, 'Darius', 200, 0, true), c = addChamp(w, 'Lux', 100, 1, true);
// 长出植物：推进植物系统到内圈爆炸果长成（花苞 60 秒无敌）
const step = (sec: number) => { const n = Math.round(sec / DT); for (let i = 0; i < n; i++) { w.time += DT; P.step(DT); } };
// 用净化果：爆炸果打掉会击飞 325 内的单位并清掉它们的 windup，会掩盖本 bug 对 windup 的影响
step(211); step(61);
const pl = P.plants.find((p: any) => p.alive && !p.invuln && p.ai.plant === 'scryer');
if (!pl) { console.log('FAIL 没有可用的已长成植物'); process.exit(1); }
console.log('植物', pl.name, pl.ai.spot, Math.round(pl.x), Math.round(pl.z));
for (const x of w.champions()) place(x, 0, 0);
place(a, pl.x - 150, pl.z); place(b, pl.x + 150, pl.z); place(c, pl.x, pl.z + 150);
// b、c 正瞄着植物，b 在普攻前摇中
b.target = pl; b.windup = { t: 0.2, target: pl }; c.target = pl; c.windup = null; a.target = b;
w.damage(a, pl, 5, 'physical', true);
ok('普攻 1 下打掉植物', !pl.alive);
ok('指向植物的 b：target 被清', b.target === null, 'b.target=' + (b.target ? b.target.id : null));
ok('指向植物的 b：windup 被清', b.windup === null, 'b.windup=' + JSON.stringify(b.windup && { t: b.windup.t, target: b.windup.target.id }));
ok('指向植物的 c：target 被清', c.target === null, 'c.target=' + (c.target ? c.target.id : null));
ok('没指向植物的 a：target 不变（仍是 b）', a.target === b);
console.log(fail ? `结果 FAIL（${fail} 项）` : '结果 PASS');
process.exit(fail ? 1 : 0);
