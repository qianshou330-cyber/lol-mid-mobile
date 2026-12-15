// gameplay1 A12：建筑常驻循环声检查。读 __audio.log（capture 模式只记日志不出声）：开局峡谷应有 8 路循环（2 枢纽 + 6 兵营），摧毁一个兵营 → 对应 stop，重生 → 再 play；大乱斗 0 路。
// 用法：PORT=4269 MAP=map11|map12 npx tsx tools/shots/gap_gameplay1_a12.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/a_rest/a12'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
await run(90);
const loops = () => G(`(() => { const A = window.__audio; const pl = A.log.filter(e => e.k === 'play' && e.tag === 'bldLoop'); const st = new Set(A.log.filter(e => e.k === 'stop').map(e => e.id)); return { plays: pl.length, loops: pl.filter(e => e.loop).length, stopped: pl.filter(e => st.has(e.id)).length, urls: [...new Set(pl.map(e => e.url.split('/').pop()))], gains: pl.map(e => e.gain) }; })()`);
const info: any = { MAP, start: await loops() };
info.destroy = await G(`G.destroy('inhibitor', 200, 0)`).then(() => 'ok').catch((x: any) => String(x)); await run(60); info.afterDestroy = await loops();
await G(`G.ff(310)`); await run(60); info.afterRespawn = await loops(); // 兵营 300 秒重生
info.live = await G(`(() => { const W = G.world; return { inhibAlive: W.units.filter(u => u.kind === 'inhibitor' && u.alive).length, nexus: W.units.filter(u => u.kind === 'nexus' && u.alive).length }; })()`);
writeFileSync(`${OUT}/a12_${MAP}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
