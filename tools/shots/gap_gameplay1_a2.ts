// gameplay1 A2：峡谷手机 HUD 音效演示（852×393，带声）。真触摸（CDP touch）点按键 → 走真实处理函数 → AudioSys 的 ?capture 日志 → tools/audio/mix.py 用原版 ogg 离线混音。
// 用法：PORT=4269 [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_a2.ts
// 没有触发点的几个声音（缴械 / 禁锢失败、地图开关）在字幕里标「试听，游戏内无触发点」，通过动态 import 同一个 hudSound 模块直接调用。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { session, sleep } from './rift_flow_lib';
import { audioT, muxAudio } from './audioMux';
const PORT = process.env.PORT ?? '4269';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
const TMP = '/tmp/gp1_a2_frames'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const FPS = 15;
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=map11&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { e, p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G(`(() => { const P = G.player, W = G.world; P.gold = 12000; if (!P.manualLevel) W.setManualLevel(P, true, true); if (P.points < 3) P.points = 3; })()`);
let n = 0; const caps: { a: number; b: number; s: string }[] = []; let t0 = -1;
const frame = async () => {
  if (t0 < 0) t0 = await audioT(G);
  await G('(G.step(1/30), G.step(1/30), 0)'); if (n % 8 === 0) await G('G.ui.idle?.()');
  await p.screenshot({ path: `${TMP}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88, scale: 'css' });
};
const hold = async (sec: number) => { for (let i = 0; i < Math.round(sec * FPS); i++) await frame(); };
const cap = (s: string, sec: number) => caps.push({ a: n / FPS, b: n / FPS + sec, s });
const center = (sel: string) => p.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`) as Promise<[number, number] | null>;
const touch = async (type: 'touchStart' | 'touchEnd', x = 0, y = 0) => { await e.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any); };
const tap = async (sel: string, down = 0.15) => { const c = await center(sel); if (!c) { console.log('NO ELEMENT', sel); return false; } await touch('touchStart', ...c); await hold(down); await touch('touchEnd'); return true; };
const log: any[] = [];
await hold(0.7);
cap('信号：点「危险」 → Play_sfx_hud_base_Pings_Danger', 1.6); await tap('.rp-btn[data-ping=danger]', 0.1); await hold(1.5);
cap('信号：点「撤退」 → Play_sfx_hud_base_Pings_GetBack', 1.6); await tap('.rp-btn[data-ping=retreat]', 0.1); await hold(1.5);
// 加点：按下（click）→ 0.5 s 后松开（release）；rank 的 spell_levelup 是原有音
cap('加点「+」按下 → LevelUp_click；松开 → LevelUp_release（+ 原有 spell_levelup）', 2.4);
const plus = await center('.tc-plus'); log.push({ plus, points: await G('G.player.points') });
await tap('.tc-plus', 0.6); await hold(1.6);
// 设置齿轮：通用按键音；设置页里切页签 / 关闭
cap('手机按键：齿轮 / 设置页页签 / 返回 → Generic_button_click', 3.0);
await tap('.mh-gear', 0.1); await hold(0.8); await tap('#rset [data-act="sub:sound"]', 0.1); await hold(0.8); await tap('#rset [data-act="close"]', 0.1); await hold(0.8);
// 计分板：开（Score_Open，原有）→ 点面板关（按键音）
cap('计分板：打开 → Score_Open（原有）；点面板关闭 → Generic_button_click', 2.6);
await tap('.mh-sbbtn', 0.1).catch(() => {}); await G('window.__touch.h.scoreboard(true)'); await hold(1.2); await tap('.mh-sb', 0.1); await hold(1.0);
// 商店：开 → 切分类 → 点选 + 买基础 / 部件 / 传说
await G('window.__touch.h.toggleShop()'); await hold(0.8);
const items = await G(`(() => { const S = window.__touch.h.shop.shop(); const cnt = {}; for (const i of S) cnt[i.depth] = (cnt[i.depth] || 0) + 1; const f = (ids) => ids.map(id => S.find(i => i.id === id)).filter(Boolean).map(i => ({ id: i.id, n: i.name, d: i.depth, p: i.price })); return { cnt, b: f(['1038', '2003']), c: f(['3133', '1037']), l: f(['3031', '3089', '3072']) }; })()`);
log.push({ items }); const byDepth = (d: number) => items[d === 1 ? 'b' : d === 2 ? 'c' : 'l'][0];
cap('商店：点分类 → Store_Click；点选装备 → Store_Select', 2.0); await tap('#rs-shop [data-act^="tab:"]:nth-child(3)', 0.1); await hold(0.8);
for (const d of [1, 2, 3]) {
  const it = byDepth(d); if (!it) continue; const name = d === 1 ? '基础' : d === 2 ? '部件' : '传说';
  cap(`买「${it.n}」（配方档 = ${name}）→ ${['', 'buy_basic', 'buy_components', 'buy_legendary'][d]}`, 2.2);
  // 走商店页自己的处理函数（RiftShop.act = 点选装备 / 点「购买」），不是直接调 sim
  await G(`window.__touch.shop.rift.act('item:${it.id}')`); await hold(0.5);
  const ok = await G(`(window.__touch.shop.rift.act('buy'), window.__touch.shop.rift.log.slice(-1)[0])`); log.push({ d, id: it.id, ok });
  await hold(1.8);
}
await G('window.__touch.h.toggleShop()'); await hold(0.8);
// 无触发点：试听
const aud = async (k: string, text: string) => { cap(text, 1.5); await p.evaluate(`import('/src/audio/hudSound.ts').then(m => m.hudSound.play('${k}'))`); await hold(1.4); };
await aud('attackFailDisarm', '试听（游戏内无触发点：sim 没有缴械）→ AttackFail_Disarm');
await aud('spellFailGrounded', '试听（游戏内无触发点：sim 没有禁锢）→ SpellFail_Grounded');
await aud('mapOpen', '试听（游戏内无触发点：没有大地图界面）→ Map_Open');
await aud('mapClose', '试听（同上）→ Map_Close');
await hold(0.4);
// 出片
const W = 852, H = 393; const ts = (t: number) => { const m = Math.floor(t / 60), s = t % 60; return `0:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const ass = `${TMP}.ass`;
writeFileSync(ass, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: D,Noto Serif CJK SC,15,&H00FFFFFF,&H00000000,&H80000000,1,3,2,0,2,10,10,6\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n` + caps.map(c => `Dialogue: 0,${ts(c.a)},${ts(c.b)},D,${c.s}`).join('\n') + '\n');
const silent = `${TMP}.silent.mkv`, out = `${OUT}/a2_hud_sound.mp4`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${TMP}/%05d.jpg`, '-vf', `scale=${W}:${H},ass=${ass}`, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-pix_fmt', 'yuv420p', silent]);
const r = await muxAudio(S.G, silent, `${OUT}/a2_hud_sound.mp4`, t0, n, FPS);
// H.264 兼容版：H.264 要偶数高度，补 1 行黑边 852×394
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', 'pad=852:394:0:0:black', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'copy', `${OUT}/a2_hud_sound_h264.mp4`]);
const audioLog = await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(2), id: e.id, url: e.url, gain: +(+e.gain).toFixed(3) }))`);
writeFileSync(`${OUT}/a2_hud_sound.audiolog.json`, JSON.stringify({ frames: n, fps: FPS, mix: r.mix, captions: caps.map(c => ({ t: +c.a.toFixed(2), s: c.s })), audioLog, log }, null, 1));
console.log('frames', n, r.mix); console.log(audioLog.filter((x: any) => /\/(hud|misc_map12)\//.test(x.url)));
await e.ctx.browser()?.close().catch(() => {}); process.exit(0);
