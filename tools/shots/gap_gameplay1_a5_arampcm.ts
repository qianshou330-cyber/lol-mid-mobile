// gameplay1 A5：大乱斗声音不变的核对——同 URL 同种子，改前（BASE）/ 改后（FLOW）各跑 15 s，比较 AudioSys 日志里的 play 事件（url / 相对时间 / gain / 标签）是否逐条相同。
import { writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/aram_a5';
const res: Record<string, any[]> = {};
for (const [port, tag] of [[process.env.BASE ?? '4268', 'base'], [process.env.FLOW ?? '4269', 'after']]) {
  const S = await session('i16l', `http://127.0.0.1:${port}/game.html?touch=1&s3tc=0&map=map12&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
  for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  for (let k = 0; k < 450; k++) await S.G('(G.step(1/30), 0)');
  res[tag] = await S.G(`(() => { const l = window.__audio.log.filter(e => e.k === 'play'); const t0 = Math.min(...l.map(e => e.t)); return l.map(e => ({ t: +(e.t - t0).toFixed(3), url: e.url, gain: +(+e.gain).toFixed(4), loop: !!e.loop, bus: e.bus, tag: e.tag })); })()`);
  await S.e.ctx.browser()?.close().catch(() => {});
}
const same = JSON.stringify(res.base) === JSON.stringify(res.after);
writeFileSync(`${OUT}/aram_audio_log.json`, JSON.stringify({ same, n_base: res.base.length, n_after: res.after.length, base: res.base, after: res.after }, null, 1));
console.log('ARAM audio log same =', same, res.base.length, res.after.length); process.exit(0);
