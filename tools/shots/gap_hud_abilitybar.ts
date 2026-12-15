// gap 第 6 项第 1 批：技能栏录屏（冷却、耗蓝不足、升级后出现「+」并点击加点、提示框）
// 用法：npx tsx tools/shots/gap_hud_abilitybar.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/1_abilitybar';
mkdirSync(`${OUT}/keyframes`, { recursive: true });

const K = 56 / 64;
const qOff = 12 + 84 + 8 + 48 * K + 8 * K; // abilityMetrics().qX
const afterR = qOff + 3 * 74 * K + 56;
const extraW = afterR - (112 + 3 * 66 + 56);
const W = 1280, H = 720;
const bx = W / 2 - (620 + extraW) / 2, by = H - 138 - 8;
const qX = bx + qOff, qY = by + 12;
const pX = qX - 56 * K, pY = qY;
const iconC = (i: number) => ({ x: qX + i * 74 * K + 28, y: qY + 28 });
const DX = (547 - 545) * K, GAP = (1054 - (995 + 56)) * K, BTN_W = 58 * K, BTN_H = 56 * K;
const btnC = (i: number) => ({ x: qX + i * 74 * K + DX + BTN_W / 2, y: qY - GAP - BTN_H / 2 });

const st = (G: (s: string) => Promise<any>) => G(`(() => { const P = G.player; return { level: P.level, points: P.points, ranks: P.spells.map(s => s.rank), mp: Math.round(P.mp), cds: P.spells.map(s => +s.cd.toFixed(2)) }; })()`);

const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_ab_frames');
const { G, p } = R;
await G(`(() => { const P = G.player; G.world.cmdStop(P); })()`);
await p.mouse.move(640, 300);

R.cap('开局（大乱斗 3 级）：被动格、未加点技能的原版边框和遮罩、技能点上方的「+」按钮', 2.4);
await R.hold(0.8); await R.snap(`${OUT}/after_aram.png`); await R.snap(`${OUT}/keyframes/01_start.png`); await R.hold(1.6);
console.log('start', JSON.stringify(await st(G)));

const q = iconC(0);
R.cap('鼠标悬停 Q：提示框（技能名、耗蓝、冷却，说明来自本地 Data Dragon 中文）', 2.4);
await p.mouse.move(q.x, q.y); await R.hold(0.8); await R.snap(`${OUT}/keyframes/02_tooltip_q.png`); await R.hold(1.6);

const b0 = btnC(0);
R.cap('点击 Q 上方「+」：接入已有手动加点（World.rankUp），出现耗蓝数字和等级小格', 2.2);
await p.mouse.move(b0.x, b0.y); await R.hold(0.4); await R.snap(`${OUT}/keyframes/03_plus_hover.png`);
await p.mouse.down(); await R.hold(0.1); await p.mouse.up(); await R.hold(1.2);
console.log('ranked Q', JSON.stringify(await st(G)));
await p.mouse.move(640, 300); await R.hold(0.5); await R.snap(`${OUT}/keyframes/04_q_ranked.png`);

R.cap('Q 进入冷却：原版径向冷却遮罩、冷却数字和右上角冷却宝石', 2.4);
await G(`(() => { const s = G.player.spells[0]; s.cd = 6.4; s.maxCd = 8; })()`);
await R.hold(0.6); await R.snap(`${OUT}/keyframes/05_cooldown.png`);
// 让数字往下走一点
await G(`(() => { const s = G.player.spells[0]; s.cd = 3.2; })()`);
await R.hold(1.0);
await G(`(() => { const s = G.player.spells[0]; s.cd = 0; })()`);

R.cap('耗蓝不足：原版 IconOom 水滴叠在已加点的 Q 上', 2.2);
await G(`(() => { G.player.mp = 0; })()`);
await p.mouse.move(q.x, q.y); await R.hold(0.8); await R.snap(`${OUT}/keyframes/06_oom.png`); await R.hold(1.4);

R.cap('鼠标悬停被动格：提示框（被动名和说明）', 2.0);
await G(`(() => { G.player.mp = G.player.maxMp; })()`);
await p.mouse.move(pX + 48 * K / 2, pY + 48 * K / 2); await R.hold(0.8); await R.snap(`${OUT}/keyframes/07_tooltip_passive.png`); await R.hold(1.2);

const r = await R.finish(`${OUT}/abilitybar.mp4`);
writeFileSync(`${OUT}/abilitybar.log.json`, JSON.stringify({ steps: await st(G), frames: r.frames, mix: r.mix }, null, 1));
await R.b.close();
console.log('aram video ok', r.frames);

const B = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_ab_rift');
await B.G('G.world.cmdStop(G.player)');
await B.hold(0.5);
await B.snap(`${OUT}/after_rift.png`);
await B.snap(`${OUT}/keyframes/08_rift.png`);
await B.b.close();
console.log('rift snap ok');
