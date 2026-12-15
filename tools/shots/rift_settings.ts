// T-33 P-B2 峡谷设置页截图 + DOM 布局检查（只峡谷），iPhone 16 横屏 852×393 DPR 3。
// 用法：PORT=4269 TAG=after [OUT=<目录>] npx tsx tools/shots/rift_settings.ts
// 流程：进对局 → 真点设置齿轮 → 画质页截图 → 真点「低」（Quality.choose，存 aram3d.quality）→ 真点「自动」还原 → 声音页：真拖「音效」滑条到一半（audio.setVol）→ 通用页 → 操作页 → 返回
// 输出：<OUT>/shots/<TAG>_map11_set_{graphics,sound,general,controls}.png，<OUT>/logs/settings_<TAG>.json
import { mkdirSync, writeFileSync } from 'node:fs';
import cfg from '../../config/champions.json';
import { session, sleep, SAFE } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', MAP = 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages';
const D = `${OUT}/shots`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
const RS = 'window.__touch.mobile.rset';
const check = () => G(`(() => { const S = ${JSON.stringify(SAFE)}; const root = document.querySelector('#rset'); const out = { hit: [], safe: [], small: [], n: 0 };
  const m = root.querySelector('.main').getBoundingClientRect();
  for (const el of root.querySelectorAll('[data-act],.sl[data-k]')) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (root.querySelector('.main').contains(el) && (r.bottom <= m.top || r.top >= m.bottom)) continue; out.n++; const a = el.dataset.act || 'slider:' + el.dataset.k;
    if (r.width < 44 - 0.01 || r.height < 44 - 0.01) out.hit.push([a, Math.round(r.width), Math.round(r.height)]);
    if (r.left < S.l - 0.5 || r.right > S.w - S.r + 0.5 || r.bottom > S.h - S.b + 0.5 || r.top < S.t - 0.5) out.safe.push([a, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { if (!t.textContent.trim()) continue; const el = t.parentElement; const r = el.getBoundingClientRect(); if (!r.width) continue; const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 12) out.small.push([t.textContent.trim().slice(0, 12), fs]); }
  out.pass = !out.hit.length && !out.safe.length && !out.small.length; return out; })()`);
const settle = async () => { for (let i = 0; i < 6; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const tapAct = async (act: string) => { const q = await G(`${RS}.pos(${JSON.stringify(act)})`); if (!q) return null; await S.tap(q.x, q.y); await settle(); return [Math.round(q.x), Math.round(q.y)]; };
const shot = async (n: string) => { await settle(); await sleep(300); await p.screenshot({ timeout: 180000, path: `${D}/${TAG}_${MAP}_set_${n}.png` }); return check(); };
const touch = (type: string, x = 0, y = 0) => e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any);
const res: any = { port: PORT, tag: TAG };
const gear = await G(`(() => { const r = document.querySelector('.mh-gear').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; })()`);
await S.tap(gear[0], gear[1]); await settle(); res.gear = gear; res.opened = await G(`!!document.querySelector('#rset.on')`);
res.q0 = await G(`localStorage.getItem('aram3d.quality')`);
res.graphics = await shot('graphics');
res.tapLow = await tapAct('op:0=low'); res.q1 = await G(`localStorage.getItem('aram3d.quality')`); res.label1 = await G(`${RS}.d.quality.label`);
res.tapAuto = await tapAct('op:0=auto'); res.q2 = await G(`localStorage.getItem('aram3d.quality')`);
res.tapSound = await tapAct('sub:sound');
const sp = await G(`${RS}.sliderPos('sfx')`); res.slider = sp;
if (sp) { await touch('touchStart', sp.x0 + 10, sp.y); await sleep(40); for (let k = 1; k <= 5; k++) { await touch('touchMove', sp.x0 + 10 + (sp.x0 + (sp.x1 - sp.x0) * 0.5 - sp.x0 - 10) * k / 5, sp.y); await sleep(30); } await touch('touchEnd'); await settle(); }
res.vol = await G(`JSON.parse(Object.keys(localStorage).filter(k => /vol/i.test(k)).map(k => localStorage.getItem(k))[0] || 'null')`);
res.sound = await shot('sound');
res.tapGeneral = await tapAct('sub:general'); res.general = await shot('general');
res.tapControls = await tapAct('big:controls'); res.controls = await shot('controls');
res.tapNa = await tapAct('na'); res.stillControls = await G(`${RS}.big`);
res.tapBack = await tapAct('close'); res.closed = await G(`!document.querySelector('#rset.on')`);
res.log = await G(`${RS}.log`); res.errors = e.errors; writeFileSync(`${OUT}/logs/settings_${TAG}.json`, JSON.stringify(res, null, 1));
const sum = (c: any) => c && { pass: c.pass, n: c.n, hit: c.hit.slice(0, 4), safe: c.safe.slice(0, 4), small: c.small.slice(0, 4) };
console.log(JSON.stringify({ opened: res.opened, q: [res.q0, res.q1, res.label1, res.q2], vol: res.vol, closed: res.closed, stillControls: res.stillControls, log: res.log, graphics: sum(res.graphics), sound: sum(res.sound), general: sum(res.general), controls: sum(res.controls), gear, errors: e.errors.slice(0, 5) }));
await e.b.close();
