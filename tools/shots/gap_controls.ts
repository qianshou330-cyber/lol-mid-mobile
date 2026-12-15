// gap #7 操作手感录屏：原版鼠标指针（普通 / 悬停敌方 / 悬停友方 / 攻击移动选择 / 选择敌方）、A 攻击移动（左键点地、途中自动攻击）、
// Shift+右键攻击移动、J 原地不动（只打攻击距离内、不追击；按住期间不索敌）、右键取消。
// 录屏（?capture）时浏览器截图里没有系统指针，GameCursor 自动改为页面自绘同一张原版贴图。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_controls.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/controls_cursor_amove'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_ctl_frames');
const { G, p } = R;
const log: any[] = [];
const st = (k: string) => G(`(() => { const P = G.player, C = window.__gap7; return { k: ${JSON.stringify(k)}, t: +G.world.time.toFixed(2), x: Math.round(P.x), z: Math.round(P.z), target: P.target ? (P.target.kind + '#' + P.target.id) : null, mode: C.ctl.mode, cursor: C.cursorFx.state, hp: Math.round(P.hp) }; })()`).then(s => { log.push(s); console.log(JSON.stringify(s)); return s; });
const near = (enemy: boolean, kind = 'minion') => `(() => { const P = G.player; return G.world.units.filter(u => u.alive && (u.team !== P.team) === ${enemy} && u.kind === '${kind}' && u !== P && G.world.isVisibleTo(u, P.team)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
const scr = async (expr: string) => G(`(() => { const u = ${expr}; return u ? window.__gap7.screenOf(u) : null; })()`) as Promise<[number, number] | null>;
await G('G.ff(65)'); // 不用 ?t=：那条快进会丢掉出生事件，第一波小兵没有模型
// 先走到兵线附近（逻辑快进，不录）：朝最近的敌方小兵走，直到看得见的敌方小兵进入 900 以内
const anyEnemy = `(() => { const P = G.player; return G.world.units.filter(u => u.alive && u.team !== P.team && u.kind === 'minion').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
for (let i = 0; i < 80; i++) {
  const d = await G(`(() => { const P = G.player, m = ${near(true)}; return m ? Math.hypot(m.x - P.x, m.z - P.z) : 1e9; })()`); if (d < 900) break;
  await G(`(() => { const P = G.player; const m = ${anyEnemy}; if (m) G.world.cmdMove(P, m.x, m.z); })()`); await G('G.ff(0.25)');
}
await G('G.world.cmdStop(G.player)'); await G('G.lookAt(G.player.x, G.player.z)');
await p.mouse.move(640, 560); await R.hold(0.3);
R.cap('原版指针 Hand1（UX/HUD/Globals/CursorConfig 普通状态）', 1.6); await R.hold(0.6); await st('normal'); await R.snap(`${OUT}/keyframes/01_cursor_normal.png`); await R.hold(1.0);
let s = await scr(near(true)); if (s) await p.mouse.move(s[0], s[1]);
R.cap('悬停敌方单位 → HoverEnemy', 1.6); await R.hold(0.6); await st('hover enemy'); await R.snap(`${OUT}/keyframes/02_cursor_hover_enemy.png`); await R.hold(1.0);
s = await scr(near(false)); if (s) await p.mouse.move(s[0], s[1]);
R.cap('悬停友方单位 → HoverFriendly', 1.6); await R.hold(0.6); await st('hover friendly'); await R.snap(`${OUT}/keyframes/03_cursor_hover_friendly.png`); await R.hold(1.0);
await p.mouse.move(640, 560);
R.cap('按 A（aram.bin evtPlayerAttackMove = A / X）→ 选择指针 SingleTarget', 1.8); await p.keyboard.press('a'); await R.hold(0.6); await st('A armed'); await R.snap(`${OUT}/keyframes/04_amove_armed.png`); await R.hold(1.2);
s = await scr(near(true)); if (s) await p.mouse.move(s[0], s[1]);
R.cap('选择状态下悬停敌方 → SingleTargetEnemy', 1.6); await R.hold(0.6); await st('A armed hover enemy'); await R.snap(`${OUT}/keyframes/05_amove_hover_enemy.png`); await R.hold(1.0);
// 左键点到敌方后面的地面：走过去，途中自动攻击进入索敌范围的最近敌人
const me = (await scr('G.player'))!; const en = (await scr(near(true)))!; let gx = 0, gy = 0;
// 点地面：取「英雄→最近敌兵」方向上、指针下没有单位的一点（否则会变成直接攻击该单位）
for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 1.6, 2]) { gx = me[0] + (en[0] - me[0]) * f; gy = me[1] + (en[1] - me[1]) * f; if (!(await G(`!!window.__gap7.ctl.d.unitAt(${gx}, ${gy}, false)`))) break; }
await p.mouse.move(gx, gy);
R.cap('A 后左键点地面：走向该点，途中自动攻击索敌范围（英雄 bin acquisitionRange，伊泽瑞尔 550）内最近的敌人', 4.0);
await p.mouse.down(); await p.mouse.up(); await st('A click ground'); 
for (let i = 0; i < 8; i++) { await R.hold(0.5); await st('amove ' + i); if (i === 4) await R.snap(`${OUT}/keyframes/06_amove_attacking.png`); }
R.cap('右键移动取消攻击移动', 1.6); await p.mouse.move(640, 560); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await R.hold(1.6); await st('right click cancel');
R.cap('Shift+右键（evtPlayerAttackMoveClick）= 以指针位置直接攻击移动', 2.6); await p.mouse.move(gx, gy); await p.keyboard.down('Shift'); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await p.keyboard.up('Shift');
for (let i = 0; i < 5; i++) { await R.hold(0.5); await st('shift-rclick ' + i); }
R.cap('按 J（aram.bin evtPlayerHoldPosition = J）：原地不动，只打攻击距离内的敌人，不追击', 4.0); await p.keyboard.press('j'); await st('J');
for (let i = 0; i < 8; i++) { await R.hold(0.5); await st('hold ' + i); if (i === 5) await R.snap(`${OUT}/keyframes/07_hold_position.png`); }
R.cap('按住 J 期间不自动索敌（League Wiki）', 2.0); await p.keyboard.down('j'); for (let i = 0; i < 4; i++) { await R.hold(0.5); await st('J held ' + i); } await p.keyboard.up('j');
R.cap('松开 J：仍原地守候，攻击距离内有敌人就打', 2.0); for (let i = 0; i < 4; i++) { await R.hold(0.5); await st('J released ' + i); }
const r = await R.finish(`${OUT}/controls_cursor_amove.mp4`);
writeFileSync(`${OUT}/controls_cursor_amove.log.json`, JSON.stringify({ steps: log, frames: r.frames }, null, 1));
await R.b.close();
