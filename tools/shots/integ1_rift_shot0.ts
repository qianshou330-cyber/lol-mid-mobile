// integ1：镀层 0 块不写数字的显示检查（iPhone 16 横屏 852×393 DPR3）。正常对局里活着的塔不会是 0 块（14:00 脱落默认关），
// 这里只为截图把敌方两座内塔的 u.ai.plates 手动设成 0（只改显示用的字段，测试专用，不是对局状态），对照同屏其它塔的「5」。
// 用法：PORT=4298 OUT=/workspace/share/aram3d/gaps/integ1/shots npx tsx tools/shots/integ1_rift_shot0.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
const PORT = process.env.PORT ?? '4298'; const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/integ1/shots'; mkdirSync(OUT, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture&frontpr=3`;
const S = await session('i16l', url);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
const idle = async (n = 12) => { for (let i = 0; i < n; i++) { await S.G('(G.step(1/30), G.ui.idle?.())'); await sleep(200); } };
await idle(16); await S.G('(G.ff(60), 0)');
const m = await S.G(`(() => { const W = window.__game.world; const P = window.__game.player; const ins = W.units.filter(u => u.kind === 'turret' && u.alive && u.team !== P.team && u.sub === 'inner').slice(0, 2);
  for (const t of ins) t.ai.plates = 0; const mm = document.querySelector('#tc-root .mh-mm').getBoundingClientRect();
  return { time: W.time, zeroed: ins.map(t => ({ x: Math.round(t.x), z: Math.round(t.z) })), mm: { x: mm.x, y: mm.y, w: mm.width, h: mm.height } }; })()`);
await idle(8);
await S.p.screenshot({ path: `${OUT}/D_plates0_minimap.png`, clip: { x: Math.max(0, m.mm.x - 4), y: Math.max(0, m.mm.y - 4), width: m.mm.w + 8, height: m.mm.h + 8 }, timeout: 180000 });
writeFileSync(`${OUT}/D_plates0_meta.json`, JSON.stringify(m, null, 1)); console.log(JSON.stringify(m));
await S.e.b.close();
