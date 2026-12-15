// gameplay1 A5b：峡谷局内音乐（MUS_Map11，本机银行解码）演示，852×393 带声。
// 流程：开局 → 调试入口把玩家打死（W.damage，真实阵亡事件）→ 阵亡曲 → 把复活时间改到 12 s 后（调试，只为片子短）→ 复活曲 → 把敌方水晶打掉 → 终局胜利曲。
// 声音：AudioSys ?capture 日志 → tools/audio/mix.py 用解码出来的原版 ogg 离线混音（和 A2 / A5 同法）。
// 用法：PORT=4269 TAG=after [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a5b.ts
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { session, sleep } from './rift_flow_lib';
import { muxAudio } from './audioMux';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
const TMP = `/tmp/gp1_a5b_${TAG}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const FPS = 10;
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 30; i++) await G('(G.step(1/30), 0)');
let n = 0; let t0 = -1; const caps: { a: number; b: number; s: string }[] = [];
const frame = async () => { if (t0 < 0) t0 = await G('window.__audio.t'); await G('(G.step(1/30), G.step(1/30), G.step(1/30), 0)'); if (n % 5 === 0) await G('G.ui.idle?.()'); await p.screenshot({ path: `${TMP}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85, scale: 'css' }); };
const hold = async (sec: number) => { for (let i = 0; i < Math.round(sec * FPS); i++) await frame(); };
const cap = (s: string, sec: number) => caps.push({ a: n / FPS, b: n / FPS + sec, s });
await hold(1.0);
cap('玩家阵亡 → Play_mus_map11_player_health_dead（MUS_Map11，13 s 前奏 + 48 s 循环段）', 12);
await G(`(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === 'Darius') ?? W.units.find(u => u.kind === 'champion' && u.team !== P.team); W.damage(D, P, 99999, 'true', false); })()`);
await G(`(() => { const W = G.world, P = G.player; if (!P.alive) P.respawnAt = W.time + 12; })()`); // 调试：复活时间改成 12 s（片子短）
await hold(12.6);
cap('复活 → Play_mus_map11_player_health_revive（12 s），阵亡曲按 wad 的 Stop 过渡 3 s 淡出', 7);
await hold(7);
cap('敌方水晶被摧毁 → 终局 Play_mus_map11_phase_victory_base（map11.bin 默认 victoryMusicID）', 10);
const endInfo = await G(`(() => { const W = G.world, P = G.player; const nx = W.units.find(u => u.kind === 'nexus' && u.team !== P.team); if (!nx) return 'no nexus'; nx.hp = 0; W.kill(nx, P); return { alive: nx.alive, winner: W.winner ?? null }; })()`).catch((x: any) => String(x));
await hold(10);
const W = 852, H = 393; const ts = (t: number) => { const m = Math.floor(t / 60), s = t % 60; return `0:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const ass = `${TMP}.ass`;
writeFileSync(ass, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: D,Noto Serif CJK SC,13,&H00FFFFFF,&H00000000,&H80000000,1,3,2,0,2,10,10,6\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n` + caps.map(c => `Dialogue: 0,${ts(c.a)},${ts(c.b)},D,${c.s}`).join('\n') + '\n');
const silent = `${TMP}.silent.mkv`, out = `${OUT}/a5b_rift_music_${TAG}.mp4`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${TMP}/%05d.jpg`, '-vf', `scale=${W}:${H},ass=${ass}`, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-pix_fmt', 'yuv420p', silent]);
const r = await muxAudio(S.G, silent, out, t0, n, FPS);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', 'pad=852:394:0:0:black', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'copy', `${OUT}/a5b_rift_music_${TAG}_h264.mp4`]);
const audioLog = await G(`window.__audio.log.filter(e => (e.k === 'play' || e.k === 'stop') && e.t >= ${t0}).map(e => ({ k: e.k, t: +(e.t - ${t0}).toFixed(2), id: e.id, url: e.url, gain: e.gain !== undefined ? +(+e.gain).toFixed(3) : undefined, loop: !!e.loop, bus: e.bus, tag: e.tag, fade: e.fade }))`);
const missing = await G('[...(window.__audio?.missing ?? [])]').catch(() => null);
writeFileSync(`${OUT}/a5b_rift_music_${TAG}.audiolog.json`, JSON.stringify({ t0, frames: n, fps: FPS, mix: r.mix, endInfo, captions: caps, missing, audioLog }, null, 1));
console.log('frames', n, r.mix, JSON.stringify(endInfo)); console.log(JSON.stringify(audioLog.filter((x: any) => /mus_/.test(x.url ?? ''))).slice(0, 1500));
await e.ctx.browser()?.close().catch(() => {}); process.exit(0);
