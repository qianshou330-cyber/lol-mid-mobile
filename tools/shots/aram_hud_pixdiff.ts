// T-33 V 项：大乱斗局内 HUD 像素对比（改前端口 BASE vs 改后端口 FLOW；同 URL、同种子、开局不快进，各截 hud / shop 两张）
// 用法：BASE=4268 FLOW=4269 OUT=<目录> npx tsx tools/shots/aram_hud_pixdiff.ts   → <OUT>/shots/{base,after}_map12_{hud,shop}.png + 控制台像素差
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { session, sleep } from './rift_flow_lib';
import cfg from '../../config/champions.json';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_pages/aram_v'; const D = `${OUT}/shots`; mkdirSync(D, { recursive: true });
const CH = (cfg.champions as { id: string }[]).map(c => c.id);
for (const [port, tag] of [[process.env.BASE ?? '4268', 'base'], [process.env.FLOW ?? '4269', 'after']]) {
  const S = await session('i16l', `http://127.0.0.1:${port}/game.html?touch=1&s3tc=0&map=map12&champ=${CH[0]}&blue=${CH.slice(0, 5).join(',')}&red=${CH.slice(5, 10).join(',')}&seed=1&sum=default&capture`);
  for (let i = 0; i < 4000; i++) { const ph = await S.G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
  for (let i = 0; i < 16; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
  await S.p.screenshot({ path: `${D}/${tag}_map12_hud.png`, timeout: 180000 });
  await S.G('G.shop(true)'); for (let i = 0; i < 8; i++) { await S.G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
  await S.p.screenshot({ path: `${D}/${tag}_map12_shop.png`, timeout: 180000 }); await S.e.b.close();
}
console.log(execFileSync('python3', ['-c', `import sys\nfrom PIL import Image, ImageChops\nfor n in ['hud','shop']:\n  a=Image.open('${D}/base_map12_'+n+'.png').convert('RGB'); b=Image.open('${D}/after_map12_'+n+'.png').convert('RGB'); d=ImageChops.difference(a,b).convert('L').point(lambda v: 255 if v else 0); print(n, 'diff_px', sum(1 for v in d.getdata() if v), d.getbbox())`]).toString());
