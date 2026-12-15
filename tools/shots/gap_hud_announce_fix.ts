// 击杀公告 vs 目标框对照。用法：npx tsx tools/shots/gap_hud_announce_fix.ts before|after [输出目录]
import { mkdirSync } from 'node:fs';
import { open, type Rec } from './gap_lib';

const TAG = process.argv[2] ?? 'after';
const OUT = process.argv[3] ?? '/workspace/share/aram3d/gaps/hud/4_allies/announce_fix';
mkdirSync(OUT, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';

async function hoverAlly(R: Rec): Promise<number | null> {
  const { G, p } = R;
  await G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await G('G.world.cmdStop(G.player)');
  await G('G.lookAt(G.player.x, G.player.z)');
  const ids: number[] = await G(`(() => { const P = G.player; return G.world.units.filter(u => u.alive && u.kind === 'champion' && u.team === P.team && u !== P).sort((a,b)=>Math.hypot(a.x-P.x,a.z-P.z)-Math.hypot(b.x-P.x,b.z-P.z)).map(u => u.id); })()`);
  for (const id of ids) {
    const U = `G.world.units.find(u => u.id === ${id})`;
    for (let k = 0; k < 6; k++) {
      const sc = await G(`(() => { const u = ${U}; return u ? window.__gap7.screenOf(u) : null; })()`);
      if (!sc) break;
      await p.mouse.move(sc[0], sc[1]);
      await G(HEAL + ';G.step(1/30)');
      if (await G(`window.__gap7.selIn.hover?.id === ${id}`)) return id;
    }
  }
  return null;
}

async function holdHover(R: Rec, id: number | null, n: number) {
  if (id == null) return;
  const { G, p } = R;
  for (let i = 0; i < n; i++) {
    const sc = await G(`(() => { const u = G.world.units.find(u => u.id === ${id}); return u ? window.__gap7.screenOf(u) : null; })()`);
    if (sc) await p.mouse.move(sc[0], sc[1]);
    await R.frame(HEAL);
  }
}

async function showDouble(R: Rec, id: number | null) {
  // 用原版双杀横幅（带背景），这是当时压住目标框血量数字的那种
  await R.G(`(() => {
    const P = G.player;
    const a = ${id} != null ? G.world.units.find(u => u.id === ${id}) : null;
    const left = a?.def?.dd?.icon, right = P.def?.dd?.icon;
    G.banner.enqueue({
      id: 'announce-fix-double', pri: 99, text: '双杀!', style: 'two', ally: true,
      bg: '/riot/hud/announce/bg_double_blue.png',
      left: left ? { url: left, ally: true } : undefined,
      right: right ? { url: right, ally: true } : undefined,
    }, G.world.time);
  })()`);
  await R.hold(0.5, HEAL);
  if (id != null) await holdHover(R, id, 8);
}

async function shot(map: 'map12' | 'map11', name: string) {
  const q = map === 'map12'
    ? 'capture=1&champ=Ezreal&map=map12&fog=0&seed=1'
    : 'capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle';
  const R = await open(q, `/tmp/gap_announce_fix_${TAG}_${name}`);
  const id = await hoverAlly(R);
  await holdHover(R, id, 12);
  await showDouble(R, id);
  const cur = await R.G(`G.banner.current && G.banner.current.text`);
  const hover = await R.G(`window.__gap7.selIn.hover && (window.__gap7.selIn.hover.kind + '#' + window.__gap7.selIn.hover.id)`);
  console.log(TAG, name, { cur, hover, id });
  await R.snap(`${OUT}/${TAG}_${name}.png`);
  await R.b.close();
}

await shot('map12', 'aram');
await shot('map11', 'rift');
console.log('announce_fix', TAG, 'ok');
