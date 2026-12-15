// gap #8 死亡回放录屏 + 关键帧：玩家冲进敌方英雄堆里被打死 → 精简视图（Overview + Condensed）→ 点面板切到详细视图（DRDetailed）。
// 演示需要：开局快进 60 秒到对线；把玩家挪到最近的敌方英雄旁边并下攻击指令（只为尽快打起来，模拟数值不动）。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_death_recap.ts [输出目录] [英雄]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/death_recap'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const CH = process.argv[3] ?? 'Garen';
const R = await open(`capture=1&champ=${CH}&map=map12&fog=0&seed=1`, '/tmp/gap_dr'); const { G, p } = R;
await G('G.ff(70)');
const go = async () => G(`(() => { const P = G.player; const es = G.world.units.filter(u => u.alive && u.kind === 'champion' && u.team !== P.team).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const e = es[0]; if (!e) return null;
  P.x = P.px = e.x + (P.team === 100 ? -250 : 250); P.z = P.pz = e.z + (P.team === 100 ? -250 : 250); G.world.cmdAttack(P, e); G.lookAt(P.x, P.z); return e.def.id; })()`);
console.log('target', await go());
R.cap(`${CH} 冲进敌方英雄堆（录屏演示：只挪位置、下攻击指令）`, 3);
let t = 0; while (await G('G.player.alive') && t < 40) { await R.hold(0.5, 'G.lookAt(G.player.x, G.player.z)'); t += 0.5; if (t % 4 === 0) await G(`(() => { const P = G.player; const e = G.world.units.filter(u => u.alive && u.kind === 'champion' && u.team !== P.team).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; if (e) G.world.cmdAttack(P, e); })()`); }
const dead = !(await G('G.player.alive')); console.log('dead', dead, 't', t);
const snap = await G(`(() => { const d = G.recap.last; if (!d) return null; return { ...d, sources: d.sources.map(s => ({ key: s.key, unit: s.unit ? (s.unit.def?.id ?? s.unit.name ?? s.unit.kind) : null, kind: s.unit?.kind ?? null, minions: s.minions, total: Math.round(s.total), byType: Object.fromEntries(Object.entries(s.byType).map(([k, v]) => [k, Math.round(v)])), abilities: s.abilities.map(a => ({ id: a.id, total: Math.round(a.total) })), killer: s.killer })) }; })()`);
writeFileSync(`${OUT}/recap.log.json`, JSON.stringify(snap, null, 1));
R.cap('阵亡：原版死亡回放（精简视图：伤害饼图 / 战斗时长 / 控制时长 / 前 5 个来源，击杀者红圈）', 3.5);
await R.hold(1.2); await R.snap(`${OUT}/keyframes/dr01_condensed.png`); await R.hold(2.3);
const hit = await G(`(() => { const w = G.ui?.width ?? innerWidth, h = G.ui?.height ?? innerHeight; const s = h / 1200; return [w / 2 + (605 + 253 - 800) * s, (70 + 54) * s]; })()`);
await p.mouse.move(hit[0], hit[1]); await p.mouse.down(); await p.mouse.up(); await p.mouse.move(hit[0], hit[1] + 400);
R.cap('点面板：切到详细视图（每个来源的物理 / 魔法 / 真实伤害条 + 技能分项）', 4);
await R.hold(1.2); await R.snap(`${OUT}/keyframes/dr02_detailed.png`); await R.hold(3);
await p.mouse.move(hit[0], hit[1]); await p.mouse.down(); await p.mouse.up(); await p.mouse.move(hit[0], hit[1] + 400);
R.cap('再点一次：收回精简视图；复活后面板消失', 3);
await R.hold(1.5);
await G('G.ff(Math.max(0, G.player.respawnAt - G.world.time) + 0.2)'); await R.hold(1.5); await R.snap(`${OUT}/keyframes/dr03_respawned.png`);
const res = await R.finish(`${OUT}/death_recap.mp4`, true);
writeFileSync(`${OUT}/death_recap.audio.json`, JSON.stringify({ frames: res.frames, mix: res.mix, plays: res.audioLog?.length }, null, 1));
console.log('done', res.frames, res.audioLog?.length); await R.b.close();
