// 补缺口线（程序2）录屏公用：127.0.0.1:4233（.gap_assets/vite.gap.config.mjs），截图模式逐帧步进，
// 原版声音按 AudioSys 日志离线混音（tools/audio/mix.py），字幕（说明当前演示的是哪一项）用 libass 烧进画面。
import { chromium, type Page, type Browser } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
export const PORT = Number(process.env.GAP_PORT ?? 4233);
export interface Rec { p: Page; b: Browser; G: (s: string) => Promise<any>; frame: (pre?: string) => Promise<void>; hold: (sec: number, pre?: string) => Promise<void>;
  cap: (text: string, sec?: number) => void; snap: (path: string) => Promise<void>; flush: () => Promise<void>; finish: (out: string, audio?: boolean) => Promise<any>; n: () => number }
export async function open(query: string, tmp: string, W = 1280, H = 720): Promise<Rec> {
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto(`http://127.0.0.1:${PORT}/game.html?${query}`, { timeout: 600000 });
  await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
  const G = (s: string) => p.evaluate(async s => { const G = (window as any).__game; void G; return await eval(s); }, s);
  await G('G.idle()');
  let n = 0; const caps: { a: number; b: number; s: string }[] = []; let t0 = -1;
  const flush = async () => { await G('G.idle()'); await G('G.step(0)'); await G('G.idle()'); };
  const frame = async (pre = '') => {
    if (t0 < 0) t0 = await audioT(G);
    await G(`${pre};G.step(1/30)`);
    if (n % 15 === 0) await G('G.idle()'); // troika 文字 SDF 就绪
    await p.screenshot({ path: `${tmp}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
  };
  const hold = async (sec: number, pre = '') => { for (let i = 0; i < Math.round(sec * 30); i++) await frame(pre); };
  const cap = (s: string, sec = 2) => caps.push({ a: n / 30, b: n / 30 + sec, s });
  const snap = async (path: string) => { await flush(); await p.screenshot({ path, type: 'png' }); };
  const ts = (t: number) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60; return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
  const finish = async (out: string, withAudio = true) => {
    const ass = `${tmp}.ass`;
    writeFileSync(ass, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: D,Noto Serif CJK SC,26,&H00FFFFFF,&H00000000,&H80000000,1,3,2,0,8,20,20,52\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n` +
      caps.map(c => `Dialogue: 0,${ts(c.a)},${ts(c.b)},D,${c.s}`).join('\n') + '\n');
    const silent = withAudio ? `${tmp}.silent.mp4` : out;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${tmp}/%05d.jpg`, '-vf', `ass=${ass}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', silent]);
    let r: any = null; if (withAudio) { r = await muxAudio(G, silent, out, t0, n); rmSync(silent, { force: true }); }
    writeFileSync(out.replace(/\.mp4$/, '.captions.json'), JSON.stringify(caps.map(c => ({ t: +c.a.toFixed(2), text: c.s })), null, 1));
    return { frames: n, mix: r?.mix, audioLog: withAudio ? await G(`window.__audio.log.filter(e => e.k === 'play' && e.t >= ${t0}).map(e => ({ t: +(e.t - ${t0}).toFixed(3), url: e.url, gain: e.gain }))`) : null };
  };
  return { p, b, G, frame, hold, cap, snap, flush, finish, n: () => n };
}
