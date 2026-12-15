// 第 6 项第 3 批：目标框改后静帧 + 关键帧。大乱斗 / 峡谷同一开局，再分别悬停或选中英雄、小兵、塔、野怪。
import { mkdirSync } from 'node:fs';
import { open, type Rec } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/3_target';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';

async function unlockCam(R: Rec) {
  // Y：镜头解锁，随后 G.lookAt 才能对准目标（同 gap_outline）
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.G('G.step(1/30)');
}

async function hoverOn(R: Rec, cond: string, look = true): Promise<number | null> {
  const { G, p } = R;
  const ids: number[] = await G(`(() => { const P = G.player; return G.world.units.filter(u => u.alive && G.world.isVisibleTo(u, P.team) && (${cond})).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)).slice(0, 8).map(u => u.id); })()`);
  console.log('candidates', cond, ids);
  for (const id of ids) {
    const U = `G.world.units.find(u => u.id === ${id})`;
    if (look) { await G(`(() => { const u = ${U}; if (u) G.lookAt(u.x, u.z); })()`); await G(HEAL + ';G.step(1/30)'); }
    for (let k = 0; k < 6; k++) {
      const sc = await G(`(() => { const u = ${U}; return u ? window.__gap7.screenOf(u) : null; })()`) as [number, number] | null;
      if (!sc) break;
      await p.mouse.move(sc[0], sc[1]);
      await G(HEAL + ';G.step(1/30)');
      if (await G(`window.__gap7.selIn.hover?.id === ${id}`)) return id;
    }
  }
  return null;
}

async function holdHover(R: Rec, id: number | null, frames: number) {
  if (id == null) return;
  const { G, p } = R;
  const U = `G.world.units.find(u => u.id === ${id})`;
  for (let i = 0; i < frames; i++) {
    const sc = await G(`(() => { const u = ${U}; return u ? window.__gap7.screenOf(u) : null; })()`) as [number, number] | null;
    if (sc) await p.mouse.move(sc[0], sc[1]);
    await R.frame(HEAL);
  }
}

async function aram() {
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_target_after_aram');
  const { G, p } = R;
  await G('G.world.cmdStop(G.player)');
  await unlockCam(R);
  await G('G.lookAt(G.player.x, G.player.z)');
  await R.hold(0.25, HEAL);
  // 开局对照：队友还在出生点附近，悬停最近的友方英雄
  const id = await hoverOn(R, "u.kind === 'champion' && u.team === G.player.team && u !== G.player", false);
  await holdHover(R, id, 20);
  await R.snap(`${OUT}/after_aram.png`);
  if (id != null) await R.snap(`${OUT}/keyframes/01_aram_hover_ally.png`);
  if (id != null) { await p.mouse.down(); await p.mouse.up(); await p.mouse.move(1100, 80); await R.hold(0.4, HEAL); await R.snap(`${OUT}/keyframes/02_aram_select_ally.png`); }
  // 小兵：快进到线上
  for (let i = 0; i < 80; i++) {
    const d = await G(`(() => { const P = G.player, m = G.world.units.filter(u => u.alive && u.kind === 'minion').sort((a,b)=>Math.hypot(a.x-P.x,a.z-P.z)-Math.hypot(b.x-P.x,b.z-P.z))[0]; if (!m) return 1e9; return Math.hypot(m.x-P.x,m.z-P.z); })()`) as number;
    if (d < 900) break;
    await G('G.ff(0.5)');
  }
  await G('G.world.cmdStop(G.player)');
  const mid = await hoverOn(R, "u.kind === 'minion'");
  await holdHover(R, mid, 18);
  await R.snap(`${OUT}/keyframes/03_aram_hover_minion.png`);
  const tid = await hoverOn(R, "u.kind === 'turret'");
  await holdHover(R, tid, 18);
  await R.snap(`${OUT}/keyframes/04_aram_hover_turret.png`);
  console.log('aram stills', { ally: id, minion: mid, turret: tid });
  await R.b.close();
}

async function rift() {
  const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_target_after_rift');
  const { G, p } = R;
  await G('G.world.cmdStop(G.player)');
  await unlockCam(R);
  await G('G.lookAt(G.player.x, G.player.z)');
  await R.hold(0.25, HEAL);
  const id = await hoverOn(R, "u.kind === 'champion' && u.team === G.player.team && u !== G.player", true);
  await holdHover(R, id, 20);
  await R.snap(`${OUT}/after_rift.png`);
  if (id != null) await R.snap(`${OUT}/keyframes/05_rift_hover_ally.png`);
  const mon = await hoverOn(R, "u.kind === 'monster'");
  await holdHover(R, mon, 20);
  await R.snap(`${OUT}/keyframes/06_rift_hover_monster.png`);
  if (mon != null) { await p.mouse.down(); await p.mouse.up(); await p.mouse.move(1100, 80); await R.hold(0.4, HEAL); await R.snap(`${OUT}/keyframes/07_rift_select_monster.png`); }
  const tid = await hoverOn(R, "u.kind === 'turret' && u.team === G.player.team");
  await holdHover(R, tid, 18);
  await R.snap(`${OUT}/keyframes/08_rift_hover_turret.png`);
  console.log('rift stills', { ally: id, monster: mon, turret: tid });
  await R.b.close();
}

await aram();
await rift();
console.log('after stills ok');
