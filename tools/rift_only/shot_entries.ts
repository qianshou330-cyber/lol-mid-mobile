// gap/rift_only ① 截图：不带 ?map= 打开 → 默认峡谷；登录 / 大厅主页 / 选模式 / 房间没有大乱斗入口（852×393、393×852、桌面 1280×720）；?map=map12 仍能进大乱斗。
// 用法：PORT=4299 OUT=/workspace/share/aram3d/gaps/rift_only/shots npx tsx tools/rift_only/shot_entries.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { phone, sleep } from './lib';
const PORT = process.env.PORT ?? '4299', OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_only/shots';
mkdirSync(OUT, { recursive: true }); const res: any = {};
const U = (q: string) => `http://127.0.0.1:${PORT}/game.html?s3tc=0&frontpr=2${q}`;
async function run(key: string, url: string, o: any) {
  const S = await phone(url, o); const { p, G, tapText, tapBtn, idle, aramEntries } = S; const r: any = res[key] = { url };
  await G('G.ready'); await idle(); r.classic = await G('G.flow?.classic');
  await p.screenshot({ path: `${OUT}/${key}_0_login.png` }); r.login = await aramEntries();
  await tapText('游客'); await sleep(800); await idle(); r.stage1 = await G('G.flow.stage');
  await p.screenshot({ path: `${OUT}/${key}_1_${r.stage1}.png` }); r.first = await aramEntries();
  if (r.stage1 === 'home') {
    await tapBtn('G.flow.H.home.start'); await sleep(800); await idle(); r.stage2 = await G('G.flow.stage');
    await p.screenshot({ path: `${OUT}/${key}_2_${r.stage2}.png` }); r.second = await aramEntries();
    await tapBtn('G.flow.H.mode.enter'); await sleep(1200); await idle(); r.stage3 = await G('G.flow.stage');
    await p.screenshot({ path: `${OUT}/${key}_3_${r.stage3}.png` }); r.third = await aramEntries();
  }
  r.modes = await G('(G.flow.H.lobby?.modes ?? []).length'); r.switchMode = await G('!!G.flow.c.switchMode'); r.openNet = await G('!!G.flow.c.openNet');
  r.errors = S.errors; r.notFound = [...new Set(S.notFound)]; r.blocked = S.blocked.length; await S.b.close(); console.log(key, JSON.stringify(r));
}
await run('l852', U('&touch=1'), {});
await run('p393', U('&touch=1'), { portrait: true });
await run('desk', U(''), { desktop: true });
await run('aram_map12', U('&touch=1&map=map12'), {});
writeFileSync(`${OUT}/../verify/entries.json`, JSON.stringify(res, null, 1));
