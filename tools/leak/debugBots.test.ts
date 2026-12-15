// r3 leakfix：?bots= 固定电脑英雄的纯逻辑单测。运行：npx tsx tools/leak/debugBots.test.ts
import assert from 'node:assert/strict';
import { applyDebugBots, type SeatLike } from '../../src/app/debugBots';

const mk = (ids: string[]): SeatLike[] => ids.map(champ => ({ champ }));
const playable = ['Ahri', 'Ashe', 'Garen', 'Annie', 'Lux', 'Jinx', 'Ezreal', 'Caitlyn', 'Amumu', 'Darius'];
const ids = (s: SeatLike[]) => s.map(x => x.champ);
const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);

t('9 个全给：玩家座位不动，蓝方其余 4 个按序，再红方 5 个', () => {
  const blue = mk(['A', 'Ahri', 'B', 'C', 'D']), red = mk(['E', 'F', 'G', 'H', 'I']);
  const r = applyDebugBots(blue, red, 1, 'Ashe,Garen,Annie,Lux,Jinx,Ezreal,Caitlyn,Amumu,Darius', playable);
  assert.deepEqual(ids(blue), ['Ashe', 'Ahri', 'Garen', 'Annie', 'Lux']); assert.deepEqual(ids(red), ['Jinx', 'Ezreal', 'Caitlyn', 'Amumu', 'Darius']);
  assert.equal(r.changed, 9); assert.equal(r.applied.length, 9); assert.equal(r.unknown.length, 0);
});
t('大小写不敏感，写回规范 id；空白被忽略', () => {
  const blue = mk(['Ahri', 'x', 'x', 'x', 'x']), red = mk(['x', 'x', 'x', 'x', 'x']); applyDebugBots(blue, red, 0, ' ashe , GAREN ', playable);
  assert.deepEqual(ids(blue).slice(0, 3), ['Ahri', 'Ashe', 'Garen']);
});
t('同一份 spec 每局结果相同（与选人页原来的随机结果无关）', () => {
  const spec = 'Ashe,Garen,Annie,Lux,Jinx,Ezreal,Caitlyn,Amumu,Darius'; const runs: string[] = [];
  for (const rnd of [['a', 'b', 'c', 'd'], ['w', 'x', 'y', 'z']]) { const blue = mk(['Ahri', ...rnd]), red = mk(['1', '2', '3', '4', '5']); applyDebugBots(blue, red, 0, spec, playable); runs.push(JSON.stringify([ids(blue), ids(red)])); }
  assert.equal(runs[0], runs[1]);
});
t('不认识的 id / 空位：该座位保留原结果，记进 unknown', () => {
  const blue = mk(['Ahri', 'b1', 'b2', 'b3', 'b4']), red = mk(['r1', 'r2', 'r3', 'r4', 'r5']); const r = applyDebugBots(blue, red, 0, 'Ashe,Nope,,Lux', playable);
  assert.deepEqual(ids(blue), ['Ahri', 'Ashe', 'b2', 'b3', 'Lux']); assert.deepEqual(r.unknown, ['Nope']); assert.equal(blue[2].champ, 'b2');
});
t('给得少：多出来的座位保留原结果；给得多：多余的忽略', () => {
  const blue = mk(['Ahri', 'b1', 'b2', 'b3', 'b4']), red = mk(['r1', 'r2', 'r3', 'r4', 'r5']); applyDebugBots(blue, red, 0, 'Ashe', playable);
  assert.deepEqual(ids(blue), ['Ahri', 'Ashe', 'b2', 'b3', 'b4']); assert.deepEqual(ids(red), ['r1', 'r2', 'r3', 'r4', 'r5']);
  const b2 = mk(['Ahri', 'x', 'x', 'x', 'x']), r2 = mk(['x', 'x', 'x', 'x', 'x']); const r = applyDebugBots(b2, r2, 0, Array(12).fill('Lux').join(','), playable); assert.equal(r.applied.length, 9);
});
t('没有 ?bots=（null / 空串）：什么都不改', () => {
  const blue = mk(['Ahri', 'b1', 'b2', 'b3', 'b4']), red = mk(['r1', 'r2', 'r3', 'r4', 'r5']); const before = JSON.stringify([blue, red]);
  for (const spec of [null, undefined, '']) { const r = applyDebugBots(blue, red, 0, spec, playable); assert.equal(r.changed, 0); }
  assert.equal(JSON.stringify([blue, red]), before);
});
t('玩家座位索引 -1（没有真人座位）：蓝方 5 个全按序', () => {
  const blue = mk(['a', 'b', 'c', 'd', 'e']), red = mk(['f', 'g', 'h', 'i', 'j']); applyDebugBots(blue, red, -1, 'Ashe,Garen,Annie,Lux,Jinx,Ezreal', playable);
  assert.deepEqual(ids(blue), ['Ashe', 'Garen', 'Annie', 'Lux', 'Jinx']); assert.equal(red[0].champ, 'Ezreal');
});

let fail = 0;
for (const [n, f] of tests) { try { f(); console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e); } }
console.log(fail ? `${fail} 个失败` : `ALL OK (${tests.length})`); if (fail) process.exit(1);
