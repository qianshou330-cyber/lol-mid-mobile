// gameplay1 A5：峡谷局内环境声 / 音乐 改前 / 改后（852×393，带声，15 s）。开局不动，只录声音；AudioSys 的 ?capture 日志 → tools/audio/mix.py 用原版 ogg 离线混音。
// 用法：PORT=4269 TAG=after [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a5.ts   （改前用 4268 TAG=before）
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { session, sleep } from './rift_flow_lib';
import { muxAudio } from './audioMux';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', SEC = Number(process.env.SEC ?? 15);
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
const TMP = `/tmp/gp1_a5_${TAG}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const FPS = 10;
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
// t0 = 局内第一个声音的虚拟时间（startMap 在进局那一步触发；之前的步数不录）
const first = await G(`(() => { const l = window.__audio.log.filter(e => e.k === 'play'); return l.length ? Math.min(...l.map(e => e.t)) : window.__audio.t; })()`);
const t0 = Math.min(first, await G('window.__audio.t'));
const caps = TAG === 'before'
  ? [{ a: 0, b: SEC, s: '改前 8d136fa：峡谷放大乱斗的 Map12 环境底噪 + 嚎哭深渊音乐（4 s 起淡入）' }]
  : [{ a: 0, b: SEC, s: '改后：Map11 原版环境声 Play_sfx_Env_Map11_Ambience（wad）；音乐 —— 未核实，MUS_Map11 银行本机没有，没放' }];
let n = 0;
for (let k = 0; k < SEC * FPS; k++) { await G('(G.step(1/30), G.step(1/30), G.step(1/30), 0)'); if (k % 5 === 0) await G('G.ui.idle?.()'); await p.screenshot({ path: `${TMP}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85, scale: 'css' }); }
const W = 852, H = 393;
const ts = (t: number) => { const m = Math.floor(t / 60), s = t % 60; return `0:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const ass = `${TMP}.ass`;
writeFileSync(ass, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: D,Noto Serif CJK SC,13,&H00FFFFFF,&H00000000,&H80000000,1,3,2,0,2,10,10,6\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n` + caps.map(c => `Dialogue: 0,${ts(c.a)},${ts(c.b)},D,${c.s}`).join('\n') + '\n');
const silent = `${TMP}.silent.mkv`, out = `${OUT}/a5_${TAG}.mp4`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${TMP}/%05d.jpg`, '-vf', `scale=${W}:${H},ass=${ass}`, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-pix_fmt', 'yuv420p', silent]);
const r = await muxAudio(S.G, silent, out, t0, n, FPS);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', 'pad=852:394:0:0:black', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'copy', `${OUT}/a5_${TAG}_h264.mp4`]);
const audioLog = await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0 - 0.01}).map(e => ({ t: +(e.t - ${t0}).toFixed(2), url: e.url, gain: +(+e.gain).toFixed(3), loop: !!e.loop, bus: e.bus, tag: e.tag }))`);
writeFileSync(`${OUT}/a5_${TAG}.audiolog.json`, JSON.stringify({ t0, frames: n, fps: FPS, mix: r.mix, audioLog }, null, 1));
console.log('t0', t0, 'frames', n, r.mix); console.log(JSON.stringify(audioLog.slice(0, 12)));
await e.ctx.browser()?.close().catch(() => {}); process.exit(0);
