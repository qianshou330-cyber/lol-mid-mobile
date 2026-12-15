// 第 6 项第 4 批：左侧队友头像短录像（大乱斗开局 + 扣血 / 冷却 / 复活倒计时）。
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/4_allies';
mkdirSync(OUT, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';
const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_allies_rec');
const { G, p } = R;
await G('G.world.cmdStop(G.player)');
await G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
await G('G.lookAt(G.player.x, G.player.z)');
R.cap('左侧队友头像（大乱斗开局）', 3);
await R.hold(2.0, HEAL);
R.cap('点击头像选中队友', 2.5);
await p.mouse.click(36, 140);
await p.mouse.move(720, 360);
await R.hold(2.0, HEAL);
R.cap('血量与大招冷却', 3);
await G(`(() => {
  const P = G.player;
  const a = G.world.champions(P.team).filter(u => u !== P)[0];
  if (a) { a.hp = Math.max(1, a.maxHp * 0.35); const r = a.spells[3]; if (r) { if (r.rank < 1) r.rank = 1; r.maxCd = 16; r.cd = 12; } }
})()`);
await R.hold(2.5, HEAL);
R.cap('死亡框与复活倒计时', 3);
await G(`(() => {
  const P = G.player;
  const a = G.world.champions(P.team).filter(u => u !== P)[1];
  if (a) { a.alive = false; a.hp = 0; a.deadAt = G.world.time; a.respawnAt = G.world.time + 10; }
})()`);
await R.hold(3.0, HEAL);
const r = await R.finish(`${OUT}/allies_rec.mp4`, true);
console.log('rec done', r);
await R.b.close();
