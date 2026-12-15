// r3_sim_swallow ②：src/game/sim/spells.ts 李青 Q1 标记后 Q2 再按 —— 应发一次 anim 事件（clip = Q），
// 被动系统在 step 末尾扫 anim 事件触发 onCast → 李青「疾风骤雨」按施放重新触发（原提交 8380745 写了这句，注释「再按也算一次施放」；
// b2d21cd 加空气墙注释时被同一行前面的行尾注释吞掉）。无浏览器。
// 运行：cd <worktree> && nice -n 19 node_modules/.bin/tsx tools/sim/leeQ2AnimEvent.test.ts [--base=<仓库>]
import { buildWorld, addChamp, place, findSafeOpen, DT } from './p2fix_kit';
const { tryCast } = await import('../../src/game/sim/spells');
let fail = 0; const ok = (n: string, c: boolean, d = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${d ? '  ' + d : ''}`); if (!c) fail++; };
const w = buildWorld('map12'); const O = findSafeOpen(w, 8, 6);
const a = addChamp(w, 'LeeSin', 100, 0, true), t = addChamp(w, 'Garen', 200, 0, true);
place(a, O.x, O.z); place(t, O.x + 500, O.z);
const anims: string[] = [], flurry: string[] = [];
const collect = (tag: string) => { for (const e of w.events as any[]) { if (e.t === 'anim' && e.u === a && e.clip !== 'attack') anims.push(tag + ':' + e.clip); if (e.t === 'passive' && e.key === 'LeeSin.flurry' && e.on && e.stacks === 2) flurry.push(tag); } w.events.length = 0; };
ok('Q1 施放', tryCast(w, a, 'Q', { x: O.x + 1000, z: O.z }) === true);
let k = 0; for (; k < 60 && !a.recast; k++) { w.step(DT); collect('Q1'); }
ok('Q1 命中后进入再按窗口（recast）', !!a.recast, 'tick=' + k);
ok('Q1 施放发出 anim:Q', anims.includes('Q1:Q'), anims.join(','));
ok('Q1 施放触发疾风骤雨（stacks=2）', flurry.includes('Q1'));
anims.length = 0; flurry.length = 0;
ok('Q2 再按', tryCast(w, a, 'Q', { x: t.x, z: t.z }) === true);
const hp0 = t.hp; let arrived = -1;
for (let j = 0; j < 30; j++) { w.step(DT); collect('Q2'); if (arrived < 0 && t.hp < hp0 - 1) arrived = j; }
ok('Q2 冲到目标并造成 Q2 伤害', arrived >= 0, 'tick=' + arrived);
ok('Q2 再按发出 anim:Q（再按也算一次施放）', anims.includes('Q2:Q'), 'Q2 期间 anim=' + (anims.join(',') || '无'));
ok('Q2 再按重新触发疾风骤雨（stacks=2）', flurry.includes('Q2'), 'Q2 期间 flurry=' + (flurry.join(',') || '无'));
console.log(fail ? `结果 FAIL（${fail} 项）` : '结果 PASS');
process.exit(fail ? 1 : 0);
