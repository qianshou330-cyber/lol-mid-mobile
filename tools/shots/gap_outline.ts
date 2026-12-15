// gap #7 悬停 / 选中描边录屏（带声）+ 关键帧 + 每帧耗时：悬停自己 / 友方 / 敌方（英雄、小兵、塔），左键选中，右键攻击的交互脉冲，没有目标时零开销。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_outline.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/controls_feedback/outline'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_ol_frames');
const { G, p } = R; const log: any[] = [];
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()'; // 演示：站在兵线里会被打死，每帧回满血（代码里没有这段逻辑）
const pick = (cond: string) => `(() => { const P = G.player; return G.world.units.filter(u => u.alive && u !== P && G.world.isVisibleTo(u, P.team) && (${cond})).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0] ?? null; })()`;
const st = (k: string) => G(`(() => { const O = window.__gap7.outline, S = window.__gap7.selIn; return { k: ${JSON.stringify(k)}, t: +G.world.time.toFixed(2), drawn: O.drawn, ms: +O.lastMs.toFixed(3), hover: S.hover ? S.hover.kind + '#' + S.hover.id : null, selected: S.selected ? S.selected.kind + '#' + S.selected.id : null }; })()`).then(s => { log.push(s); console.log(JSON.stringify(s)); return s; });
const at = async (expr: string) => { const s = await G(`(() => { const u = ${expr}; return u ? window.__gap7.screenOf(u) : null; })()`); if (s) await p.mouse.move(s[0], s[1]); return s; };
// 悬停某类单位：按距离挨个试，镜头解锁后对准该单位，指针放到它身上，下一帧确认 selIn.hover 就是它
let unlocked = false;
const hoverOn = async (cond: string, look = true): Promise<number | null> => {
  await G('(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()'); // 演示：站在兵线里会被打死，拍之前回满血（代码里没有这段逻辑）
  const ids: number[] = await G(`(() => { const P = G.player; return G.world.units.filter(u => u.alive && G.world.isVisibleTo(u, P.team) && (${cond})).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)).slice(0, 6).map(u => u.id); })()`);
  for (const id of ids) {
    const U = `G.world.units.find(u => u.id === ${id})`;
    if (look) { if (!unlocked) { await G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))'); unlocked = true; } await G(`(() => { const u = ${U}; G.lookAt(u.x, u.z); })()`); await G(HEAL + ';G.step(1/30)'); }
    for (let k = 0; k < 3; k++) { const sc = await G(`window.__gap7.screenOf(${U})`); if (!sc) break; await p.mouse.move(sc[0], sc[1]); await G(HEAL + ';G.step(1/30)'); if (await G(`window.__gap7.selIn.hover?.id === ${id}`)) return id; }
  }
  return null;
};
const follow = (id: number) => `(() => { const s = window.__gap7.screenOf(G.world.units.find(u => u.id === ${id})); return s; })()`;
await G('G.ff(65)');
for (let i = 0; i < 80; i++) { const d = await G(`(() => { const P = G.player, m = ${pick("u.kind === 'minion' && u.team !== G.player.team")}; if (!m) { const e = G.world.units.find(u => u.alive && u.kind === 'minion' && u.team !== P.team); if (e) G.world.cmdMove(P, e.x, e.z); return 1e9; } G.world.cmdMove(P, m.x, m.z); return Math.hypot(m.x - P.x, m.z - P.z); })()`); if (d < 750) break; await G('G.ff(0.25)'); }
await G('G.world.cmdStop(G.player)'); await G('G.lookAt(G.player.x, G.player.z)');
// 每帧耗时（profile：前后 gl.finish，swiftshader 软件渲染下的数，真机 GPU 会小得多）
const perf = async (k: string, n = 30, id: number | null = null) => { await G('window.__gap7.outline.profile = true'); const ms: number[] = []; for (let i = 0; i < n; i++) { if (id !== null) { const sc = await G(follow(id)); if (sc) await p.mouse.move(sc[0], sc[1]); } await G(HEAL + ';G.step(1/30)'); ms.push(await G('window.__gap7.outline.lastMs')); } await G('window.__gap7.outline.profile = false'); ms.sort((a, b) => a - b); const r = { k, n, median: +ms[n >> 1].toFixed(3), max: +ms[n - 1].toFixed(3), drawn: await G('window.__gap7.outline.drawn') }; log.push({ perf: r }); console.log(JSON.stringify(r)); return r; };
await p.mouse.move(1000, 200); await R.hold(0.2, HEAL);
R.cap('没有悬停 / 选中目标：描边 pass 直接返回（不建缓冲、不画）', 1.6); await R.hold(0.5, HEAL); await st('none'); await R.snap(`${OUT}/keyframes/o01_none.png`); await R.hold(1.1, HEAL);
await perf('none');
const shots: [string, string, string][] = [
  ['u === G.player', 'o02_hover_self', '悬停自己：mSelfColor（金色）'],
  ["u.kind === 'champion' && u.team === G.player.team && u !== G.player", 'o03_hover_ally_champ', '悬停友方英雄：mAllyColor（蓝色）'],
  ["u.kind === 'minion' && u.team === G.player.team", 'o04_hover_ally_minion', '悬停友方小兵：mAllyColor'],
  ["u.kind === 'minion' && u.team !== G.player.team", 'o05_hover_enemy_minion', '悬停敌方小兵：mEnemyColor（红色）'],
  ["u.kind === 'turret' && u.team !== G.player.team", 'o06_hover_enemy_turret', '悬停敌方防御塔：mEnemyColor'],
];
for (const [cond, name, cap] of shots) {
  const id = await hoverOn(cond); if (id === null) { log.push({ name, missing: cond }); console.log('缺', name); continue; }
  R.cap(cap, 1.6); for (let i = 0; i < 15; i++) { const sc = await G(follow(id)); if (sc) await p.mouse.move(sc[0], sc[1]); await R.frame(HEAL); }
  await st(name); await R.snap(`${OUT}/keyframes/${name}.png`); for (let i = 0; i < 33; i++) { const sc = await G(follow(id)); if (sc) await p.mouse.move(sc[0], sc[1]); await R.frame(HEAL); }
  if (name === 'o05_hover_enemy_minion') await perf('hover 1', 30, id);
}
await G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))'); await G('G.lookAt(G.player.x, G.player.z)'); await R.hold(0.2, HEAL);
// 左键选中敌方小兵，指针挪开：只剩选中描边（mSelectedSize 2、mSelectedColorFactor 0.85）
let sid = await hoverOn("u.kind === 'minion' && u.team !== G.player.team"); let s: any = null;
if (sid !== null) { await p.mouse.down(); await p.mouse.up(); await p.mouse.move(1100, 160); }
R.cap('左键点敌方小兵 = 选中：mSelectedSize 2 × mSelectedColorFactor 0.85（指针已挪开）', 2.0); await R.hold(0.6, HEAL); await st('selected'); await R.snap(`${OUT}/keyframes/o07_selected.png`); await R.hold(1.4, HEAL);
// 选中 + 悬停另一个：两个目标
const hid = await hoverOn("u.kind === 'minion' && u.team === G.player.team", false) ?? await hoverOn("u.kind === 'minion' && u.team === G.player.team");
R.cap('选中 + 悬停另一个单位：两个目标同时描边', 1.6); for (let i = 0; i < 15; i++) { if (hid !== null) { const sc = await G(follow(hid)); if (sc) await p.mouse.move(sc[0], sc[1]); } await R.frame(HEAL); }
await st('selected+hover'); await R.snap(`${OUT}/keyframes/o08_selected_plus_hover.png`); await R.hold(0.5, HEAL);
await perf('selected + hover', 30, hid);
// 右键攻击敌方小兵：交互脉冲 mInteractionTimes 0 / 0.13 / 0.25 / 0.69、mInteractionSizes -1 / 9 / 4 / -1
await p.mouse.move(1100, 160); await R.hold(0.1, HEAL); const aid = (sid !== null ? await hoverOn("u.id === " + sid, false) ?? await hoverOn("u.id === " + sid) : null) ?? await hoverOn("u.kind === 'minion' && u.team !== G.player.team"); // 右键攻击选中的那个小兵
if (aid !== null) { await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await p.mouse.move(1100, 160); }
R.cap('右键攻击：交互脉冲（mInteractionSizes 9 → 4，0.69 秒）', 2.0);
for (const [f, nm] of [[4, 'o09_pulse_0.13s'], [4, 'o10_pulse_0.27s'], [12, 'o11_pulse_0.67s']] as const) { await R.hold(f / 30, HEAL); await st(nm); await R.snap(`${OUT}/keyframes/${nm}.png`); }
await R.hold(1.2, HEAL); await st('after pulse');
writeFileSync(`${OUT}/outline.log.json`, JSON.stringify(log, null, 1));
const r = await R.finish(`${OUT}/outline.mp4`, true); writeFileSync(`${OUT}/outline.audio.json`, JSON.stringify(r, null, 1)); await R.b.close();
console.log('done', r.frames);
