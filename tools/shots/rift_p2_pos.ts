// T-32 P2：位置偏好弹窗（ref_07）+ 派对房间显示所选位置，逐步截图 + 布局检查。
// 用法：PORT=4269 TAG=p2 [OUT=<目录>] npx tsx tools/shots/rift_p2_pos.ts
// 步骤：游客 → 选模式 → 派对房间（未设位置）→ 打开弹窗（预填 上路 / 打野）→ 点填补卡「下路」设为次要 → 点主 / 次互换 → 勾「任何位置」→ 取消勾 → 储存（回房间显示 主 / 次）→ 再开弹窗勾「任何位置」储存（房间显示 任何位置）
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, checkLayout } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'p2';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl/p2';
mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { e, p, G, step, tapBtn, tapText, settle } = S;
const log: any = { tag: TAG, port: PORT, at: new Date().toString(), pages: {}, notes: [] as string[], reqFailed: [] as string[] };
p.on('requestfailed', r => log.reqFailed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
const note = (s: string) => { log.notes.push(s); console.log(s); };
const state = () => G('({ pos: G.flow.pos, draft: G.flow.H.lobby.pm?.draft, any: G.flow.H.lobby.pm?.any, label: G.flow.H.lobby.posLabel?.text?.text, ls: localStorage.getItem("aram3d.positions") })');
const shot = async (name: string) => {
  await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/shots/${TAG}_${name}.png` });
  const c = await checkLayout(p); const st = await state();
  log.pages[name] = { ...st, errsSoFar: e.errors.length, ...c };
  note(`${name} ${JSON.stringify(st)} errs=${e.errors.length} 布局检查 ${c.pass ? '通过' : '不通过'} 命中<44:${c.hit.length} 同层重叠:${c.overlap.length} 安全区外键:${c.safeBtn.length} 小字:${c.smallText.length} 安全区外字:${c.outText.length}`);
};
await G('G.ready'); await step(10);
await tapText('游客'); await step(10);
await tapBtn('G.flow.H.mode.enter'); await step(10);
await shot('01_party_unset');
await tapBtn('G.flow.H.lobby.posBtn'); await step(6); await shot('02_pos_default');
await tapBtn('G.flow.H.lobby.pm.cards[3].btn'); await step(4); await shot('03_pos_fill_to_secondary');
await tapBtn('G.flow.H.lobby.pm.cards[1].btn'); await step(4); await shot('04_pos_swap');
await tapBtn('G.flow.H.lobby.pm.check'); await step(4); await shot('05_pos_any');
await tapBtn('G.flow.H.lobby.pm.check'); await step(4);
await tapBtn('G.flow.H.lobby.pm.save'); await step(6); await shot('06_party_set');
await tapBtn('G.flow.H.lobby.posBtn2'); await step(6); await tapBtn('G.flow.H.lobby.pm.check'); await step(4);
await tapBtn('G.flow.H.lobby.pm.save'); await step(6); await shot('07_party_any');
log.errors = e.errors; writeFileSync(`${OUT}/logs/p2_${TAG}.json`, JSON.stringify(log, null, 1));
note(`errors=${e.errors.length} reqFailed=${log.reqFailed.length}`); await e.b.close();
