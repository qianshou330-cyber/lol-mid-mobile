// gameplay1 B2 手游符文 WR5：选符文界面截图（手机横屏 i16l 852×393，同 aram_front_pixdiff 的大乱斗流程进选人页）。
// 用法：PORT=4269 OUT=<目录> npx tsx tools/shots/runes_wr_shots.ts   （只连 127.0.0.1；真机未核实）
import { mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', OUT = process.env.OUT ?? '/tmp/runes_wr_shots'; mkdirSync(OUT, { recursive: true });
(async () => {
  const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map12&capture=1&seed=1`); const { e, p, G, step, tapText, tapBtn, settle } = S;
  const shot = async (n: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${OUT}/${n}.png` }); console.log('shot', n); };
  await G('G.ready'); await step(10); await tapText('游客'); await step(20); await tapText('寻找对局'); await step(45);
  for (let i = 0; i < 2000 && (await G('G.flow.stage')) !== 'ready'; i++) await step(1);
  await step(20); await tapBtn('G.flow.H.lobby.rc.accept');
  for (let i = 0; i < 3000 && !(await G('G.flow.stage === "select" && !!G.flow.H.sel')); i++) { await step(1); if (i % 30 === 0) await sleep(30); }
  await step(30); await shot('m_select_entry');
  console.log('champ', await G('G.flow.myChampNow()'), 'page', JSON.stringify(await G('G.flow.H.sel.rune.page()')));
  await tapBtn('G.flow.H.sel.rune.entry'); await step(3); await shot('m_select_runes_recommended'); // 面板：按英雄定位自动选中的预设
  const CLS: [string, string][] = [['射手', 'Marksman'], ['战士', 'Fighter'], ['法师', 'Mage'], ['坦克', 'Tank'], ['刺客', 'Assassin'], ['辅助', 'Support']];
  for (const [zh, en] of CLS) { await tapBtn(`G.flow.H.sel.rune.cards.get('${en}')`); await step(3); await shot(`m_select_runes_${en}`); console.log(zh, 'page', JSON.stringify(await G('G.flow.runePage'))); }
  console.log('saved', await G("localStorage.getItem('aram3d.runes.aram')"));
  await tapText('确定'); await step(3); await shot('m_select_entry_custom');
  await tapBtn('G.flow.H.sel.rune.entry'); await step(3); await tapText('按英雄自动'); await step(3); await shot('m_select_runes_auto_again'); console.log('after auto', JSON.stringify(await G('G.flow.runePage')), await G("localStorage.getItem('aram3d.runes.aram')"));
  console.log('errors', JSON.stringify(e.errors)); await e.b.close();
})();
