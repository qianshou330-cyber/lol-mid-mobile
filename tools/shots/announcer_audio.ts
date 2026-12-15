// 播报员录屏（polish 音频）：分段录（中间静音快进跳过），每段按日志离线混原版 ogg，最后拼接。
// 段：欢迎来到嚎哭深渊 → 全军出击 → 一血 + 多杀（调试钩子让玩家连续击杀，播报规则是原版的）→ 推塔 → 水晶枢纽 → 水晶爆炸 + 胜利
// 用法：npx tsx tools/shots/announcer_audio.ts [输出 mp4] [英雄] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/polish/audio/announcer_audio.mp4';
const CHAMP = process.argv[3] ?? 'Jinx'; const SEED = Number(process.argv[4] ?? 5);
const TMP = '/tmp/announcer_audio'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.routeWebSocket(/.*/, () => {});
p.on('pageerror', e => console.log('[pageerror]', e.message));
await p.goto(`http://127.0.0.1:4230/game.html?capture=1&champ=${CHAMP}&autoplay&fog=0&seed=${SEED}`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; const A = (window as any).__audio; const N = (window as any).__announcer; return await eval(c); }, c);
await G('G.idle()'); console.log('start W.time', await G('G.world.time'), 'A.t', await G('A.t'));
const segs: { dir: string; t0: number; frames: number; name: string }[] = [];
let cur: { dir: string; t0: number; frames: number; name: string } | null = null;
const begin = async (name: string) => { const dir = `${TMP}/${segs.length}_${name}`; mkdirSync(dir, { recursive: true }); cur = { dir, t0: await G('A.t'), frames: 0, name }; segs.push(cur); };
const step = async (n: number) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); await p.screenshot({ path: `${cur!.dir}/${String(cur!.frames++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 }); } };
const enemies = `G.world.units.filter(u => u.kind === 'champion' && u.team === 200 && u.alive)`;
// 1. 欢迎来到嚎哭深渊（开局 1.5 秒）
await begin('welcome'); await step(30 * 5);
// 2. 全军出击（第一波小兵 50 秒）
await G('G.ff(Math.max(0, 48.8 - G.world.time))'); await begin('minions'); await step(30 * 5);
// 3. 一血 + 多杀：静音快进到 55 秒，镜头在玩家；调试钩子让玩家依次击杀 3 个敌方英雄（每次间隔 1.2 秒，在原版 10 秒多杀窗口内）
await G('G.ff(Math.max(0, 55 - G.world.time))'); await begin('kills'); await step(15);
for (let i = 0; i < 3; i++) { await G(`(() => { const e = ${enemies}[0]; if (e) G.world.kill(e, G.player); })()`); await step(36); }
await step(30 * 10);
// 4. 推塔：红方外塔
const look = (kind: string) => G(`(() => { const u = G.world.units.find(u => u.kind === '${kind}' && u.team === 200 && u.alive && u.sub !== 'shrine'); G.cam.locked = false; G.cam.dist = 1700; G.lookAt(u.x, u.z); })()`);
await G('G.ff(3)'); await look('turret'); await begin('turret'); await step(10); await G(`G.destroy('turret', 200, 0)`); await step(30 * 5);
// 5. 水晶枢纽
await look('inhibitor'); await begin('inhibitor'); await step(10); await G(`G.destroy('inhibitor', 200, 0)`); await step(30 * 5);
// 6. 水晶爆炸 + 胜利
await G('G.lookNexus(200)'); await begin('victory'); await step(10); await G(`G.destroy('nexus', 200)`); await step(30 * 9);
const log = await G('JSON.stringify(A.log)'); const vol = await G('JSON.stringify(A.vol)'); const said = await G('JSON.stringify(N.log)');
writeFileSync(`${TMP}/audiolog.json`, log); writeFileSync(`${TMP}/announcer_log.json`, said);
await b.close();
const parts: string[] = [];
for (const s of segs) {
  const v = `${s.dir}.mp4`, w = `${s.dir}.wav`, o = `${s.dir}_a.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${s.dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', v]);
  execFileSync('python3', ['tools/audio/mix.py', `${TMP}/audiolog.json`, w, '--t0', String(s.t0), '--dur', String(s.frames / 30), '--vol', vol]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', v, '-i', w, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', o]); parts.push(o);
}
writeFileSync(`${TMP}/list.txt`, parts.map(f => `file '${f}'`).join('\n'));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${TMP}/list.txt`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', OUT]);
console.log(JSON.stringify({ segs: segs.map(s => ({ name: s.name, t0: s.t0, frames: s.frames })), said: JSON.parse(said), missing: JSON.parse(log).length }));
