// gap/wr_ui polish3 截图（iPhone 16 横屏 852×393，DPR 2）：峡谷手机局内与结算 7 页
//   第 1 段（batch2 流程）：01 技能说明 / 04 商店·鞋子 / 10 开局目标 / 12 一塔播报 / 14 你获得了
//   第 2 段（batch3 流程，G.ff 快进 FF 秒）：20 计分板 / 13 对局总结
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish3/shots_after [ONLY=a|b] npx tsx tools/wr_ui/shot_polish3.ts
// capture 模式：页面不自己跑 rAF，G.step 推进；不改 sim（只调界面 / 调试钩子）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish3/shots_after', FF = Number(process.env.FF ?? 600), ONLY = process.env.ONLY ?? '';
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
if (ONLY !== 'b') {
  const { S, G, settle, shot, tap, btn, hideTouch } = await open();
  for (let i = 0; i < 60; i++) await G('(G.step(1/30), 0)'); await settle(12);
  res.ability = await G(`${T}.wrAbility('Q')`); await shot('01_ability-information'); await G(`${T}.wrAbility()`);
  await G('G.shop(true)'); await settle(); await G(`${RS}.act('tab:boots')`); await G(`(${RS}.sel = '1001', ${RS}.update(), 0)`); await settle(); await sleep(1200);
  await shot('04_boots-item'); await G('G.shop(false)'); await settle();
  res.intro = await G(`${T}.wrIntro(true)`); await shot('10_destroy-the-enemy-nexus'); await G(`${T}.wrIntro(false)`); await settle();
  await G(`(G.banner.push({ id: 'turret:true', pri: 79, text: '我方摧毁了第一座塔！', style: 'text', ally: true, at: G.world.time }), 0)`);
  for (let i = 0; i < 20; i++) await G('(G.step(1/30), 0)');
  await shot('12_first-turret-destroyed');
  // 等播报出队再出结算
  for (let i = 0; i < 150; i++) await G('(G.step(1/30), 0)');
  await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); await settle(); await sleep(500);
  await hideTouch(); await sleep(2500); await settle(); await tap(426, 281); // 胜利入场时间轴走完再点「继续」（同 batch3）
  await shot('14_items-received');
  res.errorsA = S.errors; res.notFoundA = [...new Set(S.notFound)]; res.blockedA = S.blocked.length; await S.b.close();
}
if (ONLY !== 'a') {
  const { S, G, settle, shot, tap, btn, hideTouch } = await open();
  await G(`G.ff(${FF})`); for (let i = 0; i < 30; i++) await G('(G.step(1/30), 0)');
  await G('(G.state.scoreboard = true, 0)'); for (let i = 0; i < 20; i++) await G('(G.step(1/30), 0)'); await sleep(1500);
  await shot('20_scoreboard'); await G('(G.state.scoreboard = false, 0)'); await settle();
  await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); await settle(); await sleep(500); await hideTouch();
  await tap(426, 281); await tap(426, 196);
  const c = await btn('继续'); res.vote = c; if (c) await tap(c[0], c[1]);
  await sleep(1500); await shot('13_game-summary');
  res.errorsB = S.errors; res.notFoundB = [...new Set(S.notFound)]; res.blockedB = S.blocked.length; await S.b.close();
}
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
