// 开局目标（分路图）时机 + 静止验证：匹配确认 → 弹分路图（3 连帧像素差分）→ 点确认 → 选英雄 → 锁定 → 加载 → 进图不再弹。
// 用法：PORT=4421 OUT=/workspace/share/aram3d/gaps/intro_timing_fix npx tsx tools/wr_ui/shot_intro_timing.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4421', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/intro_timing_fix';
mkdirSync(OUT, { recursive: true }); const res: any = { log: [] as string[] };
const note = (s: string) => { res.log.push(s); console.log(s); };
const S = await phone('http://127.0.0.1:' + PORT + '/game.html?s3tc=0&frontpr=2&touch=1&map=map11&seed=1');
const { p, G, tapText, tapBtn, tap, waitFor, idle } = S;
const introOn = () => p.evaluate("!!document.querySelector('#wr-intro.on')") as Promise<boolean>;
const shot = async (n: string) => { await p.screenshot({ path: OUT + '/' + n + '.png', timeout: 180000 }); };
await G('G.ready'); await idle();
await tapText('游客'); if (!(await waitFor("G.flow.stage === 'home'", 120000))) throw new Error('home'); await idle();
await G('(G.flow.showMode(), 0)'); await idle();
await tapBtn('G.flow.H.mode.enter'); await sleep(800); await idle();
res.stageAtParty = await G('G.flow.stage');
await tapBtn('G.flow.H.lobby.big'); await sleep(1200); await idle(); // 没设过位置偏好会先弹「设定你的位置偏好」
if (await G('G.flow.H.lobby.pm.open')) { await tapBtn('G.flow.H.lobby.pm.saveHit'); await sleep(1000); await idle(); await tapBtn('G.flow.H.lobby.big'); }
if (!(await waitFor("G.flow.stage === 'ready'", 180000))) throw new Error('ready'); note('stage=ready 匹配到了'); await idle();
res.introBeforeAccept = await introOn(); await shot('01_accept');
await tapBtn('G.flow.H.lobby.rc.accept'); note('已点接受');
const t0 = Date.now(); let on = false; while (Date.now() - t0 < 60000) { if (await introOn()) { on = true; break; } await sleep(100); }
res.introAfterAccept = on; res.stageWhenIntro = await G('G.flow.stage'); res.hasSelUi = await G('!!G.flow.H.sel?.grid');
note('分路图弹出=' + on + ' stage=' + res.stageWhenIntro + ' 选英雄UI已建=' + res.hasSelUi);
await sleep(2500); // 等图片 / 字体都稳定
res.imgSettled = await p.evaluate("(() => { const i = document.querySelector('#wr-intro .isl .pic'); return !!i && i.complete && i.naturalWidth > 0; })()");
res.animations = await p.evaluate("document.getAnimations().filter(a => a.effect && document.querySelector('#wr-intro')?.contains(a.effect.target)).map(a => a.animationName || a.constructor.name)");
res.smil = await p.evaluate("document.querySelectorAll('#wr-intro animate, #wr-intro animateTransform').length");
for (let i = 1; i <= 3; i++) { await shot('02_intro_f' + i); if (i < 3) await sleep(500); }
const box = await p.evaluate("(() => { const r = document.querySelector('#wr-intro .ok').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()") as [number, number];
await tap(box[0], box[1]); note('已点确认');
const ok2 = await waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 90000);
res.introAfterConfirm = await introOn(); res.stageAfterConfirm = await G('G.flow.stage'); note('进选英雄=' + ok2 + ' 分路图已收=' + !res.introAfterConfirm);
await idle(); await sleep(1500); await shot('03_select');
const ids: string[] = await G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)');
const pick = ids.includes('Garen') ? 'Garen' : ids[0];
await tapBtn('G.flow.H.sel.grid.find(g => g.id === ' + JSON.stringify(pick) + ')?.btn'); await sleep(1500);
await tapBtn('G.flow.H.sel.lock'); await sleep(800);
if (!(await waitFor("G.flow.stage === 'final'", 120000))) note('没等到 final'); else { await sleep(1500); await shot('04_final'); }
if (await waitFor("G.flow.stage === 'loading'", 120000)) { await sleep(800); await shot('05_loading'); note('加载页'); }
let ph = ''; const tg = Date.now(); while (Date.now() - tg < 600000) { ph = await G('G.state.phase'); if (ph === 'game') break; await sleep(500); }
res.phase = ph; note('phase=' + ph);
res.introOnAtGameStart = false; const tw = Date.now(); while (Date.now() - tw < 9000) { if (await introOn()) res.introOnAtGameStart = true; await sleep(300); }
await sleep(1500); await shot('06_ingame'); note('进图后 9 秒内分路图出现过=' + res.introOnAtGameStart);
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(OUT + '/verify_run.json', JSON.stringify(res, null, 1)); console.log(JSON.stringify({ errors: res.errors, notFound: res.notFound }));
await S.b.close();
