// 第 6 项第 4 批：左侧队友头像改后静帧 + 关键帧。大乱斗 / 峡谷同一开局。
import { mkdirSync } from 'node:fs';
import { open, type Rec } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/4_allies';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';

async function startView(R: Rec) {
  await R.G('G.world.cmdStop(G.player)');
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.G('G.lookAt(G.player.x, G.player.z)');
  await R.hold(0.35, HEAL);
}

async function aram() {
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_allies_after_aram');
  const { G, p } = R;
  await startView(R);
  await R.snap(`${OUT}/after_aram.png`);
  await R.snap(`${OUT}/keyframes/01_aram_start.png`);
  // 点第一个队友头像（源坐标区域 x≈2,y≈180，720p 约 1,108；槽中心大约 x=22,y=136）
  await p.mouse.click(36, 140);
  await p.mouse.move(720, 360);
  await R.hold(0.35, HEAL);
  await R.snap(`${OUT}/keyframes/02_aram_click_ally.png`);
  // 给一个队友扣血、大招进冷却，演示血条和冷却扫
  await G(`(() => {
    const P = G.player;
    const a = G.world.champions(P.team).filter(u => u !== P)[0];
    if (a) { a.hp = Math.max(1, a.maxHp * 0.35); const r = a.spells[3]; if (r) { if (r.rank < 1) r.rank = 1; r.maxCd = 20; r.cd = 14; } }
  })()`);
  await R.hold(0.3, HEAL);
  await R.snap(`${OUT}/keyframes/03_aram_hp_ultcd.png`);
  // 死亡倒计时（只改展示用的存活/复活时刻，不走战斗流程）
  await G(`(() => {
    const P = G.player;
    const a = G.world.champions(P.team).filter(u => u !== P)[1];
    if (a) { a.alive = false; a.hp = 0; a.deadAt = G.world.time; a.respawnAt = G.world.time + 12; }
  })()`);
  await R.hold(0.3, HEAL);
  await R.snap(`${OUT}/keyframes/04_aram_dead_timer.png`);
  console.log('aram stills ok');
  await R.b.close();
}

async function rift() {
  const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_allies_after_rift');
  await startView(R);
  await R.snap(`${OUT}/after_rift.png`);
  await R.snap(`${OUT}/keyframes/05_rift_start.png`);
  await R.p.mouse.click(36, 140);
  await R.p.mouse.move(720, 360);
  await R.hold(0.35, HEAL);
  await R.snap(`${OUT}/keyframes/06_rift_click_ally.png`);
  await R.G(`(() => {
    const P = G.player;
    const a = G.world.champions(P.team).filter(u => u !== P)[0];
    if (a) { a.hp = Math.max(1, a.maxHp * 0.4); const r = a.spells[3]; if (r) { if (r.rank < 1) r.rank = 1; r.maxCd = 20; r.cd = 9; } }
    const b = G.world.champions(P.team).filter(u => u !== P)[2];
    if (b) { b.alive = false; b.hp = 0; b.deadAt = G.world.time; b.respawnAt = G.world.time + 8; }
  })()`);
  await R.hold(0.3, HEAL);
  await R.snap(`${OUT}/keyframes/07_rift_hp_dead.png`);
  console.log('rift stills ok');
  await R.b.close();
}

await aram();
await rift();
