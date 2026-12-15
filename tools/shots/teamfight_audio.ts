// 带原版音轨的团战 + 兵线交战（小兵死亡）+ 建筑倒塌 + 水晶爆炸录屏（polish 音频）。逐帧步进 30fps；声音按日志离线混音（tools/shots/audioMux.ts）。
// 用法：npx tsx tools/shots/teamfight_audio.ts [输出 mp4] [英雄] [seed]   （需 dev server 在 127.0.0.1:4230）
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/polish/audio/teamfight_audio.mp4';
const CHAMP = process.argv[3] ?? 'Jinx'; const SEED = Number(process.argv[4] ?? 5);
const TMP = '/tmp/teamfight_audio_frames'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.routeWebSocket(/.*/, () => {});
p.on('pageerror', e => console.log('[pageerror]', e.message));
await p.goto(`http://127.0.0.1:4230/game.html?capture=1&champ=${CHAMP}&autoplay&fog=0&seed=${SEED}`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
let f = 0; const pad = (n: number) => String(n).padStart(5, '0');
const step = async (n = 1) => { for (let i = 0; i < n; i++) { await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${pad(f++)}.jpg`, type: 'jpeg', quality: 90 }); } };
await G('G.idle()');
// 快进（静音）到团战：玩家 1400 内至少 2 个敌方英雄、2 个友方英雄
const fight = `(() => { const P = G.player, W = G.world; const n = t => W.units.filter(u => u.kind === 'champion' && u.alive && u.team === t && Math.hypot(u.x - P.x, u.z - P.z) < 1400).length; return P.alive && n(200) >= 2 && n(100) >= 3; })()`;
await G('G.ff(60)'); let tries = 0; while (!(await G(fight)) && tries++ < 240) await G('G.ff(0.5)');
await G('G.ff(0.5)'); await G('G.idle()');
const info: string[] = [`fight at W.time=${(await G('G.world.time')).toFixed(1)} tries=${tries}`];
// 开头 1 帧前开一段新的 BGM 记录点：BGM 已在日志里循环播放，混音时自然带上
const T0 = await audioT(G);
await step(30 * 16); // 团战 16 秒（镜头锁定玩家）
// 兵线交战（小兵死亡声）：镜头移到红蓝小兵距离最近的地方，看 6 秒
info.push('clash ' + (await G(`(() => { const W = G.world; const m = W.units.filter(u => u.kind === 'minion' && u.alive); let best = null, bd = 1e9; for (const a of m) if (a.team === 100) for (const c of m) if (c.team === 200) { const d = Math.hypot(a.x - c.x, a.z - c.z); if (d < bd) { bd = d; best = [(a.x + c.x) / 2, (a.z + c.z) / 2]; } } if (!best) return 'none'; G.cam.locked = false; G.cam.dist = 1500; G.lookAt(best[0], best[1]); return JSON.stringify({ d: Math.round(bd), n: m.length }); })()`)));
await step(30 * 6); await G('G.cam.locked = true');
const look = (kind: string, team: number) => G(`(() => { const u = G.world.units.find(u => u.kind === '${kind}' && u.team === ${team} && u.alive && u.sub !== 'shrine'); G.cam.locked = false; G.cam.dist = 1700; G.lookAt(u.x, u.z); return u.name; })()`);
// 防御塔倒塌（原版 break03）
info.push('turret ' + (await look('turret', 200))); await step(12); await G(`G.destroy('turret', 200, 0)`); await step(30 * 3);
// 水晶枢纽倒塌（原版 inhibitor_death_cast）
info.push('inhibitor ' + (await look('inhibitor', 200))); await step(12); await G(`G.destroy('inhibitor', 200, 0)`); await step(30 * 3.5);
// 基地水晶爆炸 + 胜利
await G(`G.lookNexus(200)`); await step(15); await G(`G.destroy('nexus', 200)`); await step(30 * 8.5);
const vid = '/tmp/aram3d_audio/teamfight_silent.mp4'; mkdirSync('/tmp/aram3d_audio', { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', vid]);
info.push('audio ' + JSON.stringify(await muxAudio(G, vid, OUT, T0, f)), 'missing ' + JSON.stringify(await G('[...window.__audio.missing]')), `frames ${f}`);
await b.close(); console.log(info.join('\n'));
