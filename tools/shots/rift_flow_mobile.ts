// T-32 峡谷手机大厅流程：逐页截图 + 每页布局检查（命中区 ≥44 / 同层不重叠 / 安全区 / 字号 ≥12）。
// 用法：PORT=4269 TAG=flow [OUT=<目录>] npx tsx tools/shots/rift_flow_mobile.ts
//  流程：游客 → ①选模式 → ②派对房间 → ③位置偏好弹窗（储存）→ ④匹配中 → ⑤接受对战（已接受 n/10）→ ⑥选英雄（全部 / 筛选 / 技能提示）→ ⑦準備開戰 → 加载页
//  旧版（master，没有选模式页 / 新派对房间）也能跑：找不到的页记「无此页」并照常往下走，用来出「改前」截图。
// 截图：<OUT>/shots/<TAG>_<页>.png；日志：<OUT>/logs/flow_<TAG>.json（每页 checkLayout 结果）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, checkLayout, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'flow';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl';
mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { e, p, G, step, tapBtn, tapText, settle } = S;
const log: any = { tag: TAG, port: PORT, at: new Date().toString(), pages: {}, notes: [] as string[] };
const note = (s: string) => { log.notes.push(s); console.log(s); };
log.refReq = [] as string[]; p.on('response', r => { const u = r.url(); if (u.includes('/ref/')) log.refReq.push(`${r.status()} ${u.split('/ref/')[1]}`); }); // 记 /ref/ 裁图实际取了哪个文件（webp / 原图）
log.reqFailed = [] as string[]; p.on('requestfailed', r => log.reqFailed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`)); // 查 pageerror「Failed to fetch」是哪个请求
const shot = async (name: string) => {
  await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/shots/${TAG}_${name}.png` });
  const c = await checkLayout(p); const st = await G('G.flow.stage');
  log.pages[name] = { stage: st, errsSoFar: e.errors.length, ...c }; note(`${name} stage=${st} errs=${e.errors.length} 布局检查 ${c.pass ? '通过' : '不通过'} 命中<44:${c.hit.length} 同层重叠:${c.overlap.length} 安全区外键:${c.safeBtn.length} 小字:${c.smallText.length} 安全区外字:${c.outText.length}`);
};
const waitStage = async (pred: string, max = 3000) => { for (let i = 0; i < max; i++) { if (await G(pred)) return true; await step(1); if (i % 30 === 0) await sleep(30); } return false; };

await G('G.ready'); await step(10);
await tapText('游客'); await step(10);
if ((await G('G.flow.stage')) === 'mode') { await shot('01_mode'); await tapBtn('G.flow.H.mode.enter'); await step(10); } else note('01_mode：无此页（旧版）');
await shot('02_party');
if (await G('!!G.flow.H.lobby.pm')) {
  await tapBtn('G.flow.H.lobby.posBtn'); await step(6); await shot('03_pos');
  await tapBtn('G.flow.H.lobby.pm.save'); await step(4);
} else {
  for (const [k, pos] of [[0, 'mid'], [1, 'top']] as const) { await G(`G.flow.openTray(${k})`); await step(2); await tapBtn(`G.flow.H.lobby.tray.btns[${['top', 'jungle', 'mid', 'bot', 'support', 'fill'].indexOf(pos)}]`); await step(2); }
  note('03_pos：旧版没有弹窗，用托盘选了 中路 / 上路');
}
if (!(await tapBtn('G.flow.H.lobby.big'))) await tapText('寻找对局');
await step(60); await shot('04_queue');
await waitStage('G.flow.stage === "ready"'); await step(30); await shot('05_accept');
if (!(await tapBtn('G.flow.H.lobby.rc.accept'))) await tapText('接受！');
await waitStage('G.flow.stage === "select" && !!G.flow.H.sel?.grid', 6000); await step(15); await shot('06_select_all');
await tapBtn('G.flow.H.sel.filters[3].b'); await step(6); await shot('07_select_filter');
await tapBtn('G.flow.H.sel.filters[0].b'); await step(4);
const ids: string[] = await G('G.flow.H.sel.grid.filter(g => g.id).map(g => g.id)'); log.gridIds = ids;
const pick = ids.includes('Garen') ? 'Garen' : ids[0]; await tapBtn(`G.flow.H.sel.grid.find(g => g.id === ${JSON.stringify(pick)})?.btn`); await step(10);
for (let i = 0; i < 40 && !(await G('!!G.flow.H.sel.spells?.[0]?.btn?.obj.visible')); i++) { await sleep(100); await step(1); }
await shot('08_select_hint');
await tapBtn('G.flow.H.sel.spells[1].btn'); await step(6); await shot('08b_select_spell_tip'); await G('(G.flow.H.sel.showSpell?.(-1), 0)');
await tapBtn('G.flow.H.sel.lock'); await step(6);
await waitStage('G.flow.stage === "final"', 6000); await step(20); await shot('09_plan');
await waitStage('G.flow.stage === "loading"', 6000); await step(10); await shot('10_loading');
log.errors = e.errors; log.blocked = e.blocked.length;
writeFileSync(`${OUT}/logs/flow_${TAG}.json`, JSON.stringify(log, null, 1));
note(`errors=${e.errors.length}`); await e.b.close();
