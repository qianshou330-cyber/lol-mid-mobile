// gap/wr_ui polish4 收官：开局目标页（微缩岛）截图 852×393@2x；用法：PORT=4303 OUT=... npx tsx tools/wr_ui/shot_nexus.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish4/shots_after', FF = Number(process.env.FF ?? 600), ONLY = process.env.ONLY ?? '';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const URL_ = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`;
const T = 'window.__touch', RS = 'window.__touch.shop.rift';
async function open() {
  const S = await phone(URL_); const { G } = S;
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
  const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
  const shot = async (n: string) => { await settle(); for (let i = 0; i < 60 && (await S.skel()) > 0; i++) await settle(2); await G('G.ui.idle(60000)'); await settle(); await sleep(800); await S.p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); console.log('shot', n); };
  const tap = async (x: number, y: number) => { await S.tap(x, y); await sleep(300); for (let i = 0; i < 4; i++) await G('(G.step(0), 0)'); await settle(); };
  const btn = (t: string) => G(`(() => { const b = G.ui.buttons.find(b => b.obj.visible && (b.label?.text?.text ?? '') === ${JSON.stringify(t)}); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  const hideTouch = () => G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`);
  return { S, G, settle, shot, tap, btn, hideTouch };
}
const { S, G, settle, shot } = await open();
for (let i = 0; i < 60; i++) await G('(G.step(1/30), 0)'); await settle(12);
res.intro = await G(`${T}.wrIntro(true)`); await settle(4);
for (let i = 0; i < 40 && !(await G("!!document.querySelector('#wr-intro .map.has-isl')")); i++) await sleep(250);
res.hasIsl = await G("!!document.querySelector('#wr-intro .map.has-isl')");
await sleep(Number(process.env.WAIT ?? 1200));
if (process.env.FREEZE !== '0') { // nexus v2：默认停在悬空呼吸的静止基准位（animation:none）截图，便于与原版 1:1 对位；FREEZE=0 保留动画
await G(`(() => { const e = document.querySelector('#wr-intro .isl'); e.style.animation = 'none'; e.style.transform = 'none'; document.querySelectorAll('#wr-intro svg').forEach(s => s.pauseAnimations && s.pauseAnimations()); document.querySelectorAll('#wr-intro *').forEach(x => { x.style.animationPlayState = 'paused'; }); })()`); await sleep(300); }
res.rects = await G(`(() => { const q = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => +v.toFixed(1)); }; return { isl: q('#wr-intro .isl'), pic: q('#wr-intro .isl .pic'), svg: q('#wr-intro .isl svg'), ok: q('#wr-intro .ok b'), ttl: q('#wr-intro .ttl'), lbs: [...document.querySelectorAll('#wr-intro .lb')].map(e => { const r = e.getBoundingClientRect(); const b = e.querySelector('b').getBoundingClientRect(); return [e.textContent.slice(0, 4), +r.left.toFixed(1), +b.top.toFixed(1), +b.bottom.toFixed(1)]; }), lns: [...document.querySelectorAll('#wr-intro .ln')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.height].map(v => +v.toFixed(1)); }) }; })()`);
await shot('10_destroy-the-enemy-nexus');
writeFileSync(`${OUT}/shots_nexus.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res)); await S.b.close();
