// M5.3 男爵击杀录屏（m5_3_video.ts 的补充：男爵团可能团灭/脱战重置，这里快进到有人开打男爵，打不下来就丢弃这段继续快进，直到录到男爵倒下）。
// 用法：npx tsx tools/shots/m5_3_baron_video.ts [输出目录] [端口=4231] [英雄=LeeSin]
// 原脚本说明：M5.3 野区录屏（带原版音轨，声音按日志离线混音 tools/shots/audioMux.ts）。玩家选打野（李青，AI 代打），逐帧 30fps：
//  1) jungle_clear_buffs.mp4：1:25 起实时录首轮刷野（原版路线：红 buff → 石甲虫 → 六鸟 → 三狼 → 蓝 buff），镜头跟玩家，左上角字幕标营地
//  2) dragon_baron.mp4：快进（静音）到任意一方开打小龙 → 实时录到小龙倒下；再快进到有人开打男爵 → 实时录到男爵倒下
// 用法：npx tsx tools/shots/m5_3_video.ts [输出目录] [端口=4231] [英雄=LeeSin] [刷野最长秒=130]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3'; const PORT = process.argv[3] ?? '4231'; const CH = process.argv[4] ?? 'LeeSin'; const CLEAR = Number(process.argv[5] ?? 130);
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/baron_video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=${CH}&role=jungle&autoplay&fog=0`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, cam?: string) => { for (let i = 0; i < n; i++) { if (cam && f % 10 === 0) await G(cam); await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${s.text.replace(/[:'%]/g, m => '\\' + m)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f); log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
}
const fighting = `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === 'baron' && c.up); return !!c && c.units.some(u => u.alive && u.target && u.target.kind === 'champion'); })()`;
const camOn = `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === 'baron'); const u = c.units.find(u => u.alive); const x = u ? u.x : c.def.position[0], z = u ? u.z : c.def.position[1]; G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;
const ffUntil = async (cond: string, maxSec: number) => { for (let s = 0; s < maxSec; s += 2) { if (await G(cond)) return true; if (await G('!!G.world.winner')) return false; await G('G.ff(2)'); } return false; };
await G('G.ff(19 * 60 + 50)'); log.push('ff to ' + clock(await G('G.world.time'))); flush();
let got = false;
for (let attempt = 1; attempt <= 8 && !got; attempt++) {
  if (!(await ffUntil(fighting, 25 * 60))) { log.push('没等到男爵团'); break; }
  const t = await G('G.world.time'); await G(camOn); const n0 = await G('G.world.jungle.log.length');
  log.push(`attempt ${attempt} start ${clock(t)}`); flush();
  await record('baron_kill', async (step, cap) => {
    let i = 0;
    while (i < 30 * 150) {
      const st = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.kind === 'baron'); const m = c.units.find(u => u.alive); const k = G.world.jungle.log.slice(${n0}).find(e => e.ev === 'baron'); const near = G.world.champions().filter(h => h.alive && Math.hypot(h.x - c.def.position[0], h.z - c.def.position[1]) < 1500); return { hp: m ? Math.round(m.hp / m.maxHp * 100) : 0, alive: !!m, k: k ? k.team : 0, ret: !!m?.ai.returning, b: near.filter(h => h.team === 100).length, r: near.filter(h => h.team === 200).length }; })()`);
      if (st.k) cap(`${st.k === 100 ? '蓝方' : '红方'}拿下纳什男爵（${clock(t)} 开打）`); else cap(`纳什男爵团 · 剩余 ${st.hp}%（坑边 蓝 ${st.b} 人 / 红 ${st.r} 人）`);
      if (!st.alive) { got = true; await step(30 * 5, camOn); break; }
      if (st.ret || (st.hp >= 100 && i > 30 * 10)) { log.push(`attempt ${attempt} 男爵脱战重置（剩余 ${st.hp}%）`); await step(30); break; }
      await step(10, camOn); i += 10;
    }
    await p.screenshot({ path: `${OUT}/screens/video_baron_kill_end.png` });
  });
  log.push(`attempt ${attempt} ${got ? '拿下' : '未拿下'} log ${JSON.stringify(await G(`G.world.jungle.log.slice(${n0}).filter(e => ['baron'].includes(e.ev)).map(e => [Math.round(e.t), e.ev, e.team, e.who])`))}`); flush();
}
log.push('missing ' + JSON.stringify(await G('[...window.__audio.missing]'))); flush(); console.log(log.join('\n'));
await b.close();
