// gap/wr_ui batch2 截图（iPhone 16 横屏 852×393，DPR 2，安全区 59/59/21）：峡谷手机局内 5 页
//   01 技能说明（长按技能键的浮层；这里用 __touch.wrAbility 直接显示）  02 局内商店·鞋子页  03 开局目标说明（__touch.wrIntro）
//   04 一塔播报（往 G.banner 队列里推一条首塔公告，走正常的出队 → riftAnnounce.show）  05 「你获得了」（G.wrEnd 带一份奖励出结算，点「继续」）
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/batch2/shots npx tsx tools/wr_ui/shot_batch2.ts
// capture 模式：页面不自己跑 rAF，G.step 推进；不改 sim（只调界面 / 调试钩子）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/batch2/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`);
const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
for (let i = 0; i < 60; i++) await G('(G.step(1/30), 0)');
const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(150); } };
const shot = async (n: string) => { await settle(); await sleep(500); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); };
const T = 'window.__touch', RS = 'window.__touch.shop.rift';
await settle(12);
res.ability = await G(`${T}.wrAbility('Q')`); await shot('01_ability-information'); res.abilityText = await G(`document.querySelector('#wr-abi')?.innerText`); await G(`${T}.wrAbility()`);
await G('G.shop(true)'); await settle(); await G(`${RS}.act('tab:boots')`); await G(`(${RS}.sel = '1001', ${RS}.update(), 0)`); await settle(); await sleep(1200);
await shot('02_boots-item'); res.shop = await G(`[...document.querySelectorAll('#rs-shop .it .nm')].map(e => e.textContent).join(',')`); await G('G.shop(false)'); await settle();
res.intro = await G(`${T}.wrIntro(true)`); await shot('03_destroy-the-enemy-nexus'); await G(`${T}.wrIntro(false)`); await settle();
res.turret = await G(`(G.banner.push({ id: 'turret:true', pri: 79, text: '我方摧毁了第一座塔！', style: 'text', ally: true, at: G.world.time }), 0)`);
for (let i = 0; i < 20; i++) await G('(G.step(1/30), 0)');
await shot('04_first-turret-destroyed'); res.turretLast = await G('G.banner.dom?.last');
await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); await settle(); await sleep(500);
const btn = await G(`(() => { const b = G.ui.buttons.find(b => b.obj.visible && b.label?.text?.text === '继续'); if (!b) return null; return G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2); })()`);
res.cont = btn; if (btn) { await S.tap(btn[0], btn[1]); await sleep(300); for (let i = 0; i < 4; i++) await G('(G.step(0), 0)'); }
await G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`); // 真结算时触屏层已淡出（phase 不是 game），这里是调试直出，手动藏
  await shot('05_items-received');
res.errors = S.errors; res.notFound = [...new Set(S.notFound)]; res.blocked = S.blocked.length;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
await S.b.close();
