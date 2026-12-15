// T-24 按下态自测：点「头像」（无功能键）→ 立刻截图应有压暗，等 400ms 后应与按前逐像素相同（静态对比不受影响）。
import { lobbySession } from './lobby_lib';
import { execFileSync } from 'node:child_process';
const PORT = process.env.PORT ?? '4291';
const S = await lobbySession(`http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&capture=1&seed=1`);
const { p, G, step, tapText, tapBtn, settle } = S;
await G('G.ready'); await step(10); await tapText('游客'); await step(10); await settle(8);
const shot = async (n: string) => { await p.screenshot({ path: `/tmp/press_${n}.png` }); };
await shot('a');
await tapBtn('G.flow.H.home.profile'); await p.waitForTimeout(30); await shot('b'); await p.waitForTimeout(500); await step(3); await settle(3); await shot('c');
await S.b.close();
const py = `
from PIL import Image, ImageChops
a,b,c=[Image.open('/tmp/press_%s.png'%n).convert('RGB') for n in 'abc']
d1=ImageChops.difference(a,b).getbbox(); d2=ImageChops.difference(a,c).getbbox()
print('pressed vs idle bbox',d1,'| after release vs idle bbox',d2)`;
console.log(execFileSync('python3', ['-c', py]).toString());
