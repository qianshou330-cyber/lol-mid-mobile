// 德邦 15:28 目标信息框单位名检查（只峡谷）：依次选中 外塔 / 内塔 / 水晶防御塔 / 枢纽防御塔 / 召唤水晶 / 水晶枢纽 / 泉水塔 / 小兵 / 野怪（把自己放到旁边保证可见，截图专用），记录框里名字并截框。
// 用法：PORT=4269 TAG=after [MAP=map11] npx tsx tools/shots/rift_tf.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages'; const D = `${OUT}/shots/tf`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
for (let t = 0; t < 120; t += 30) await G('G.ff(30)');
const pick: [string, string][] = [
  ['outer', `u.kind === 'turret' && u.team === 100 && u.sub === 'outer'`], ['inner', `u.kind === 'turret' && u.team === 100 && u.sub === 'inner'`],
  ['inhibturret', `u.kind === 'turret' && u.team === 100 && u.sub === 'inhibitor'`], ['nexusturret', `u.kind === 'turret' && u.team === 100 && u.sub === 'nexus'`],
  ['shrine', `u.kind === 'turret' && u.team === 100 && u.sub === 'shrine'`], ['inhibitor', `u.kind === 'inhibitor' && u.team === 100`], ['nexus', `u.kind === 'nexus' && u.team === 100`],
  ['minion', `u.kind === 'minion' && u.team === 100 && u.alive`], ['blue', `u.kind === 'monster' && u.sub === 'sru_blue' && u.alive`], ['wolfmini', `u.kind === 'monster' && u.sub === 'sru_murkwolfmini' && u.alive`], ['wolf', `u.kind === 'monster' && u.sub === 'sru_murkwolf' && u.alive`],
];
const res: any = { port: PORT, tag: TAG, map: MAP, names: {} };
for (const [n, cond] of pick) {
  const ok = await G(`(() => { const u = G.world.units.find(u => ${cond}); if (!u) return null; const P = G.player; P.x = u.x - 250; P.z = u.z - 250; window.__touch.extras.selected = u; return u.name; })()`);
  if (!ok) { res.names[n] = null; continue; }
  for (let i = 0; i < 12; i++) await G('(G.step(1/30), 0)');
  await G(`(() => { const u = G.world.units.find(u => ${cond}); if (u) window.__touch.extras.selected = u; })()`);
  for (let i = 0; i < 6; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); }
  const r = await G(`(() => { const f = document.querySelector('.mx-tf'); const nm = f?.querySelector('.nm'); const b = f?.getBoundingClientRect(); return { sim: ${JSON.stringify(ok)}, shown: nm?.textContent, truncated: nm ? nm.scrollWidth > nm.clientWidth : null, on: f?.classList.contains('on'), box: b ? [b.left, b.top, b.width, b.height].map(Math.round) : null }; })()`);
  res.names[n] = r;
  if (['outer', 'inhibitor', 'nexus', 'blue', 'minion'].includes(n) && r.box) await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${n}.png`, clip: { x: Math.max(0, r.box[0] - 6), y: Math.max(0, r.box[1] - 6), width: r.box[2] + 12, height: r.box[3] + 12 } });
}
res.errors = e.errors; writeFileSync(`${OUT}/logs/tf_${TAG}.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await e.b.close();
