// 第 5 项收尾改动前：f040efa，技能栏尚无光泽/闪光，队友栏尚无大招流光。
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/5_abilityatlas';
mkdirSync(OUT, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';
async function shot(query: string, tmp: string, name: string) {
  const R = await open(query, tmp);
  await R.G('G.world.cmdStop(G.player)');
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.G('G.lookAt(G.player.x, G.player.z)');
  await R.G(`(() => { const P = G.player; const q = P.spells[0]; q.rank = Math.max(1, q.rank); q.maxCd = 8; q.cd = 0; const r = P.spells[3]; r.rank = Math.max(1, r.rank); r.maxCd = 20; r.cd = 0; const a = G.world.champions(P.team).find(u => u !== P); if (a) { const u = a.spells[3]; u.rank = Math.max(1, u.rank); u.maxCd = 20; u.cd = 0; } })()`);
  await R.hold(0.35, HEAL);
  await R.snap(`${OUT}/${name}`);
  await R.b.close();
  console.log('ok', name);
}
await shot('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_abatlas_before_aram', 'before_aram.png');
await shot('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_abatlas_before_rift', 'before_rift.png');
