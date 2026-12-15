// gap B7：不带装配（?champ= 直接进、没 ?sum=）时桌面 HUD 节点结构签名（类型 / 位置 / 尺寸 / 场景顺序），B6 与 B7 两个 dev server 对比用。
// 用法：npx tsx tools/shots/gap_hud_sig_b7.ts <端口> <输出 json> [额外参数]
import { chromium } from 'playwright-core'; import { writeFileSync } from 'node:fs'; import cfg from '../../config/champions.json';
const [port, out, extra = ''] = process.argv.slice(2); const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); await p.addInitScript('globalThis.__name = (f) => f;');
await p.goto(`http://127.0.0.1:${port}/game.html?champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&autoplay&capture${extra}`, { waitUntil: 'commit', timeout: 600000 });
await p.waitForFunction(() => !!(window as any).__game, null, { timeout: 600000, polling: 1000 });
for (let i = 0; i < 4000; i++) { const ph = await p.evaluate(() => { const G = (window as any).__game; G.step(1 / 30); return G.state.phase; }); if (ph === 'game') break; }
const sig = await p.evaluate(() => { const G = (window as any).__game; const r = (n: number) => Math.round(n * 100) / 100;
  const walk = (o: any, d: number, acc: string[]) => { acc.push(`${d}:${o.type}:${r(o.position.x)},${r(o.position.y)},${r(o.position.z)}:${r(o.scale.x)},${r(o.scale.y)}:${o.visible ? 1 : 0}:${o.children.length}`); for (const c of o.children) walk(c, d + 1, acc); return acc; };
  const nodes = [...G.ui.nodes].map((n: any) => `${n.constructor.name}:${n.rect ? [n.rect.x, n.rect.y, n.rect.w, n.rect.h].map(r).join(',') : ''}:${n.x ?? ''},${n.y ?? ''}`);
  return { tree: walk(G.ui.root, 0, []), nodes, buttons: G.ui.buttons.length, sum: !!G.world.summoners };
});
writeFileSync(out, JSON.stringify(sig)); console.log(out, sig.tree.length, sig.nodes.length, sig.buttons, sig.sum); await b.close();
