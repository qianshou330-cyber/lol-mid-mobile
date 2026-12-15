// gap/rift_hud 第 10 轮：撤退键改到参考键位（齿轮下 26.5）后的点按命中复测（iPhone 16 横屏）。
// ① 小地图整块每 2 CSS 一个点（66×66 = 4356 点）elementFromPoint 必须命中小地图；
// ② 齿轮 / 撤退 / 危险 / 小地图在 x 185..240、y 40..190 每 0.5 CSS 扫一遍，统计各自命中面积（CSS²）；
// ③ 同一页面里用 DOM 把撤退键挪回原位、去掉 wr-key（= 改前布局）再扫一遍，对比；④ 真点一下新圆钮中心，看撤退有没有进入选点（armed）。
// 用法：PORT=4295 npx tsx tools/shots/rift_hit_r10.ts > out.json
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
const PORT = process.env.PORT ?? '4295';
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await S.G('(G.step(1/30), G.ui.idle?.())'); await sleep(250); }
const SCAN = `(() => {
  const mm = document.querySelector('.mh-mm'), gear = document.querySelector('.mh-gear'), rt = document.querySelector('.rp-btn[data-ping=retreat]'), dg = document.querySelector('.rp-btn[data-ping=danger]');
  const who = (x, y) => { const e = document.elementFromPoint(x, y); if (!e) return 'none'; for (const [n, el] of [['mm', mm], ['gear', gear], ['retreat', rt], ['danger', dg]]) if (el && (e === el || el.contains(e))) return n; return 'other'; };
  const b = mm.getBoundingClientRect(); let ok = 0, n = 0, miss = [];
  for (let j = 0; j < 66; j++) for (let i = 0; i < 66; i++) { const x = b.left + 1 + 2 * i, y = b.top + 1 + 2 * j; n++; if (who(x, y) === 'mm') ok++; else if (miss.length < 10) miss.push([x, y, who(x, y)]); }
  const area = { mm: 0, gear: 0, retreat: 0, danger: 0, other: 0, none: 0 };
  for (let y = 40; y <= 190; y += 0.5) for (let x = 185; x <= 240; x += 0.5) area[who(x, y)] += 0.25;
  const c = el => { const r = el.getBoundingClientRect(); return [+(r.left + r.width / 2).toFixed(2), +(r.top + r.height / 2).toFixed(2), +(r.width / 2).toFixed(2)]; };
  const ctr = { gear: c(gear), retreat: c(rt), danger: c(dg), mmRight: +b.right.toFixed(2) };
  const centerHit = { gear: who(ctr.gear[0], ctr.gear[1]), retreat: who(ctr.retreat[0], ctr.retreat[1]), retreatTop: who(ctr.retreat[0], ctr.retreat[1] - ctr.retreat[2] + 1), danger: who(ctr.danger[0], ctr.danger[1]) };
  return { grid: { n, ok, miss }, area, ctr, centerHit, wrKey: rt.classList.contains('wr-key'), hxhy: [rt.style.getPropertyValue('--hx'), rt.style.getPropertyValue('--hy')] };
})()`;
const after = await S.G(SCAN);
// 改前布局：把撤退挪回原命中圆心、去掉 wr-key
const before = await S.G(`(() => { const rt = document.querySelector('.rp-btn[data-ping=retreat]'); const r = rt.getBoundingClientRect(); const hx = parseFloat(rt.style.getPropertyValue('--hx')) || 0, hy = parseFloat(rt.style.getPropertyValue('--hy')) || 0;
  const st = { l: rt.style.left, t: rt.style.top }; rt.style.left = (parseFloat(st.l) + hx) + 'px'; rt.style.top = (parseFloat(st.t) + hy) + 'px'; rt.classList.remove('wr-key');
  const out = ${SCAN}; rt.style.left = st.l; rt.style.top = st.t; rt.classList.add('wr-key'); return out; })()`);
// 真点新圆钮中心
await S.tap(after.ctr.retreat[0], after.ctr.retreat[1]); await sleep(300);
const armed = await S.G(`document.querySelector('.rp-btn[data-ping=retreat]').classList.contains('armed')`);
console.log(JSON.stringify({ after, before, tapRetreatIconCenter_armed: armed }, null, 1)); await S.e.b.close();
