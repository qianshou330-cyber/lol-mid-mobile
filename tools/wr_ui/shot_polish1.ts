// gap/wr_ui polish1 截图（iPhone 16 横屏 852×393，DPR 2，安全区 59/59/21）：6 个精雕核心页 + 匹配确认（能量环）
//   front：游客 → 01 主菜单（3D 金克丝舞台）→ 底栏「藏品」→ 03 阿木木详情（3D）→ 点「法老阿木木」小图 → 右侧「姿势」→ 点「激进」→ 04 姿势（3D + 传送门）
//          → 返回 → 返回 → 开始 → 选模式进入 → 房间 → 匹配 → 07 匹配确认（能量环）→ 接受 → 选英雄 → 点金克丝 → 02 选英雄
//   end（capture 模式，同 batch3）：快进 600 秒 → G.wrEnd 直出结算 → 05 胜利 → 继续 →「你获得了」→ MVP 投票「继续」→ 06 对局总结
// 用法：PORT=4303 OUT=/workspace/share/aram3d/gaps/wr_ui/polish1/shots_after ONLY=front,end npx tsx tools/wr_ui/shot_polish1.ts
//   精修前（8920057）同一脚本对着临时 worktree 的预览端口跑（没有 3D 舞台时 waitStage 直接跳过）
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from '../rift_only/lib';
const PORT = process.env.PORT ?? '4303', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/wr_ui/polish1/shots_after';
mkdirSync(OUT, { recursive: true }); const res: any = {}; const only = (process.env.ONLY ?? 'front,end').split(',');
if (only.includes('front')) {
  const S = await phone(`http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2&touch=1&seed=1`);
  const { p, G, tapText, tapBtn, waitFor, idle, skel } = S; const r: any = res.front = {};
  const tapN = async (n: string) => {
    const pt = await G(`(() => { const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; const b = [...G.ui.buttons].reverse().find(b => b._name === ${JSON.stringify(n)} && vis(b.obj)); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
    if (!pt) throw new Error('找不到命中区 ' + n); await S.tap(pt[0], pt[1]); await sleep(350); return pt;
  };
  const waitStage = async () => { const has = await G('!!G.flow._wrStage && !!G.flow._wrStage.disp'); if (!has) return 'no-stage'; const ok = await waitFor('!!G.flow._wrStage.view && G.flow._wrStage.ready && !G.flow._wrStage.loading && G.flow._wrStage.disp?.mesh.visible', 90000); return ok ? await G('G.flow._wrStage.unit') : 'timeout'; };
  const shot = async (n: string) => { await idle(); for (let i = 0; i < 60 && (await skel()) > 0; i++) await sleep(250); r['stage3d_' + n] = await waitStage(); await idle(); await sleep(1200); r['skel_' + n] = await skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); r['st_' + n] = await G('G.flow.stage'); console.log('shot', n, r['stage3d_' + n]); };
  await G('G.ready'); await idle();
  await tapText('游客'); await waitFor("G.flow.stage === 'home'"); await idle(); await sleep(400);
  await shot('01_main-menu');
  await tapN('藏品'); await waitFor("G.flow.stage === 'champ' && !!G.flow.H.champ.dd"); await shot('03_amumu-champion');
  await tapN('皮肤1'); await waitFor('G.flow.H.champ.skin === 1'); await tapN('姿势'); await waitFor("G.flow.stage === 'pose'"); await tapN('激进'); await waitFor('G.flow.wrPoseSel === 1');
  await shot('04_champion-pose');
  await tapN('返回'); await waitFor("G.flow.stage === 'champ'"); await tapN('返回'); await waitFor("G.flow.stage === 'home'"); r.backHome = await G('G.flow.stage');
  r.stageFreed = await G('(() => { const s = G.flow._wrStage; return s ? { disp: !!s.disp, rt: !!s.rt, unit: s.unit } : null; })()');
  await tapBtn('G.flow.H.home.start'); await waitFor("G.flow.stage === 'mode'"); await tapBtn('G.flow.H.mode.enter'); await waitFor("G.flow.stage === 'lobby'");
  r.stageAfterLeave = await G('(() => { const s = G.flow._wrStage; return s ? { disp: !!s.disp, rt: !!s.rt, view: !!s.view } : null; })()');
  await G('(G.flow.pos = ["fill", null], G.flow.H.lobby.paintPos2?.(), 0)'); await sleep(200);
  await tapBtn('G.flow.H.lobby.big'); await waitFor("G.flow.stage === 'ready'", 120000);
  await waitFor("/已接受：[4-6]\\//.test(G.flow.H.lobby.rc.count.text.text)", 8000); await idle(); await sleep(300);
  await p.screenshot({ path: `${OUT}/07_match-found-2.png` });
  await tapBtn('G.flow.H.lobby.rc.accept'); await waitFor("G.flow.stage === 'select' && !!G.flow.H.sel?.grid", 120000); await sleep(3500);
  const ids = await G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)') as string[]; const pick = ids.find(x => x === 'Jinx') ?? ids[0];
  const c = await S.uiPt(`F.riftPos("champ", ${JSON.stringify(pick)})`); if (c) await S.tap(...c); await sleep(800); await idle(); await sleep(600);
  await p.screenshot({ path: `${OUT}/02_select-your-champion.png` }); r.pick = pick;
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log('front', JSON.stringify(r));
}
if (only.includes('end')) {
  const S = await phone(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Jinx&blue=Jinx,Garen,Ahri,LeeSin,Thresh&red=Darius,Zed,Lux,Ashe,Amumu&seed=1&sum=default&capture`);
  const { p, G } = S; const r: any = res.end = {};
  for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(50); }
  await G('G.ff(600)'); for (let i = 0; i < 30; i++) await G('(G.step(1/30), 0)');
  const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await G('(G.step(1/30), G.ui.idle?.())'); await sleep(150); } };
  const shot = async (n: string) => { await settle(); for (let i = 0; i < 60 && (await S.skel()) > 0; i++) await settle(2); await G('G.ui.idle(60000)'); await settle(12); await sleep(800); r['skel_' + n] = await S.skel(); await p.screenshot({ path: `${OUT}/${n}.png`, timeout: 180000 }); };
  const tap = async (x: number, y: number) => { await S.tap(x, y); await sleep(300); for (let i = 0; i < 4; i++) await G('(G.step(0), 0)'); await settle(); };
  const btn = (t: string) => G(`(() => { const b = G.ui.buttons.find(b => b.obj.visible && (b.label?.text?.text ?? '') === ${JSON.stringify(t)}); return b ? G.ui.uiToClient(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2) : null; })()`);
  await G(`G.wrEnd({ xpGained: 152, beGained: 125, oeGained: 30, newLevel: 6, lines: [] })`); await settle(); await sleep(500);
  await G(`(() => { for (const id of ['tc-root', 'ra-ban']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden'; } })()`);
  await shot('05_victory');
  await tap(426, 281); await tap(426, 196);
  const c = await btn('继续'); r.vote = c; if (c) await tap(c[0], c[1]);
  await sleep(1500); await shot('06_game-summary');
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log('end', JSON.stringify(r));
}
writeFileSync(`${OUT}/shots_${only.join('_')}.json`, JSON.stringify(res, null, 1));
