// gap #1 补：治疗 / 回蓝飘字（Heal / ManaHeal）录屏。索拉卡 W（给友方治疗）、R（全体治疗）、玩家吃大乱斗血包（回血 + 回蓝）。
// 演示需要：开场把附近友方英雄 / 玩家的血蓝调低、直接给技能点和经验（只为演示，代码里不存在这段逻辑）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_heal_text.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/combat_text/heal'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&champ=Soraka&map=map12&fog=0&seed=1', '/tmp/gap_heal_frames');
const { G, p } = R;
await G(`(() => { const w = G.world; const o = w.restoreEvt.bind(w); window.__heal = []; w.restoreEvt = (u, h0, src, kind, m0) => { const r = o(u, h0, src, kind, m0); if (u === G.player || src === G.player) window.__heal.push({ t: +w.time.toFixed(2), u: u.name ?? u.kind, src: src?.name ?? null, kind, hp: +(u.hp - h0).toFixed(1), mp: m0 === undefined ? null : +(u.mp - m0).toFixed(1) }); return r; }; })()`);
await G('G.ff(25)'); // 开局后友方还在一起往前走、都活着（ff 太久会撞上首轮团战，玩家 / 友方阵亡）
const ally = `(() => { const P = G.player; return G.world.units.filter(u => u.alive && u.kind === 'champion' && u.team === P.team && u !== P).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
for (let k = 0; k < 6; k++) { // 选最近的活着的友方并走过去；ff 期间友方可能阵亡，走到后再确认一次
  for (let i = 0; i < 80; i++) { const d = await G(`(() => { const P = G.player, a = ${ally}; if (!a) return 1e9; G.world.cmdMove(P, a.x - 150, a.z - 150); return Math.hypot(a.x - P.x, a.z - P.z); })()`); if (d < 350) break; await G('G.ff(0.25)'); }
  if (await G(`(() => { const a = ${ally}; return !!a && Math.hypot(a.x - G.player.x, a.z - G.player.z) < 450; })()`)) break;
}
await G('G.world.cmdStop(G.player)'); await G('G.lookAt(G.player.x, G.player.z)');
await G(`(() => { const P = G.player, w = G.world; w.rankUp(P, 1); for (const u of w.units) if (u.alive && u.kind === 'champion' && u.team === P.team && u !== P && Math.hypot(u.x - P.x, u.z - P.z) < 1200) u.hp = u.maxHp * 0.4; P.mp = P.maxMp; })()`);
await p.mouse.move(640, 330); await R.hold(0.5);
R.cap('索拉卡 W 星之灌注：给友方治疗 → 友方头顶 Heal 绿字（24px，+@Value0@）', 2.4);
await p.keyboard.press('w'); await R.hold(0.45); await R.snap(`${OUT}/keyframes/01_soraka_w_ally_heal.png`); await R.hold(2.0);
await G(`(() => { const P = G.player, w = G.world; const req = w.rules.xpCurve.mExperienceRequiredPerLevel; w.addXp(P, req[5 - 1] - P.xp + 1); w.rankUp(P, 3); for (const u of w.units) if (u.alive && u.kind === 'champion' && u.team === P.team) u.hp = u.maxHp * 0.5; P.mp = P.maxMp; })()`);
R.cap('索拉卡 R 祈愿：全体友方治疗（屏幕内的友方各出一个；玩家自己也出）', 2.6);
await p.keyboard.press('r'); await R.hold(0.45); await R.snap(`${OUT}/keyframes/02_soraka_r_team_heal.png`); await R.hold(2.2);
// 血包：走到最近的、已经刷新的血包附近（逻辑快进），血蓝调低后走上去
const relic = `(() => { const P = G.player, w = G.world; return w.relics.map((r, i) => ({ ...r, i })).filter(r => r.up || r.availableAt < w.time + 30).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
for (let i = 0; i < 160; i++) { const d = await G(`(() => { const P = G.player, r = ${relic}; if (!r) return 1e9; G.world.cmdMove(P, r.x, r.z); return r.up ? Math.hypot(r.x - P.x, r.z - P.z) : 1e9; })()`); if (d < 420) break; await G('G.ff(0.25)'); }
await G(`(() => { const P = G.player, r = ${relic}; G.world.cmdStop(P); P.hp = P.maxHp * 0.35; P.mp = P.maxMp * 0.2; G.lookAt(P.x, P.z); })()`);
await R.hold(0.3);
const pre = await G('window.__heal.splice(0)'); // 血包前的记录先取走，下面只等血包这一条
R.cap('吃大乱斗血包：回血 Heal（绿）+ 回蓝 ManaHeal（蓝，9px，原地淡出）', 3.0);
await G(`(() => { const P = G.player, r = ${relic}; G.world.cmdMove(P, r.x, r.z); })()`);
let snapped = false;
for (let i = 0; i < 90; i++) { await R.frame(); if (!snapped && (await G('window.__heal.some(h => h.kind === "relic")'))) { await R.hold(0.25); await R.snap(`${OUT}/keyframes/03_relic_heal_mana.png`); snapped = true; await R.hold(1.6); break; } }
const log = [...pre, ...(await G('window.__heal'))];
const r = await R.finish(`${OUT}/heal_text.mp4`);
writeFileSync(`${OUT}/heal_text.log.json`, JSON.stringify({ restoreEvents: log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log));
