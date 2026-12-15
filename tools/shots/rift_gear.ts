// T-33（德邦 14:08）峡谷设置齿轮命中区检查：齿轮中心 ±21px（8 个方向 + 44×44 方框四角内 1px）点下去命中的是不是齿轮；再真点一下看设置页开没开。
// 用法：PORT=4269 [MAP=map11] npx tsx tools/shots/rift_gear.ts
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
const PORT = process.env.PORT ?? '4269', MAP = process.env.MAP ?? 'map11';
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const r = await S.G(`(() => { const g = document.querySelector('.mh-gear'); const b = g.getBoundingClientRect(); const cx = b.left + b.width / 2, cy = b.top + b.height / 2; const pts = []; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; pts.push([cx + 21 * Math.cos(a), cy + 21 * Math.sin(a)]); }
  const hit = pts.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && (e === g || g.contains(e)); }); return { icon: [Math.round(b.width), Math.round(b.height)], center: [cx, cy], hit }; })()`);
await S.tap(r.center[0] + 19, r.center[1]); await sleep(300);
r.openedByEdgeTap = await S.G(`!!document.querySelector('#rset.on')`);
console.log(JSON.stringify(r)); await S.e.b.close();
