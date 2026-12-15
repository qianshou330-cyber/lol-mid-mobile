// M5.3 野区录屏（带原版音轨，声音按日志离线混音 tools/shots/audioMux.ts）。玩家选打野（李青，AI 代打），逐帧 30fps：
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
const log: string[] = [];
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
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f); log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`);
}
const ZH: Record<string, string> = { buff: '', small: '', crab: '', dragon: '', herald: '', baron: '', horde: '' };
// ---------- 1) 首轮刷野 ----------
await G('G.ff(84)');
await record('jungle_clear_buffs', async (step, cap) => {
  await G('(G.cam.locked = true, G.cam.dist = 1700)');
  const t0 = await G('G.world.time');
  while ((await G('G.world.time')) - t0 < CLEAR) {
    const s = await G(`(() => { const P = G.player, t = P.target; const c = t?.ai?.camp; const J = G.world.jungle; const buffs = P.buffs.filter(b => b.kind === 'monster').map(b => b.data?.type);
      return { camp: c ? c.def.zh : null, side: c ? c.def.side : 0, t: G.world.time, full: !!P.ai.firstClear, buffs, lv: P.level, hp: Math.round(P.hp / P.maxHp * 100) }; })()`);
    const bz = s.buffs.length ? ' · 已获得 ' + s.buffs.map((x: string) => (x === 'red' ? '红 buff' : x === 'blue' ? '蓝 buff' : x)).join('、') : '';
    cap(s.camp ? `打野李青 · 刷 ${s.camp}（${s.side === 100 ? '己方' : s.side === 200 ? '敌方' : '河道'}）${bz}` : `打野李青 · 前往下一个营地${bz}`);
    if (s.full) { await step(60); break; }
    await step(15);
  }
  await p.screenshot({ path: `${OUT}/screens/video_jungle_clear_end.png` });
});
log.push('clear done at ' + clock(await G('G.world.time')) + ' ' + JSON.stringify(await G('G.world.jungle.log.filter(e => e.ev === "clear" || e.ev === "fullclear").map(e => [Math.round(e.t), e.ev, e.team, e.camp, e.who])')));
// ---------- 2) 小龙 + 男爵 ----------
const fighting = (kind: string) => `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}' && c.up); return !!c && c.units.some(u => u.alive && u.target && u.target.kind === 'champion'); })()`;
const camOn = (kind: string) => `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}'); const u = c.units.find(u => u.alive) ; const x = u ? u.x : c.def.position[0], z = u ? u.z : c.def.position[1]; G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;
const ffUntil = async (cond: string, maxSec: number) => { for (let s = 0; s < maxSec; s += 2) { if (await G(cond)) return true; if (await G('!!G.world.winner')) return false; await G('G.ff(2)'); } return false; };
await record('dragon_baron', async (step, cap) => {
  for (const [kind, zh, maxSec] of [['dragon', '小龙', 15 * 60], ['baron', '纳什男爵', 40 * 60]] as const) {
    if (!(await ffUntil(fighting(kind), maxSec))) { log.push(`没等到${zh}团`); continue; }
    const t = await G('G.world.time'); const who = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}'); const m = c.units.find(u => u.alive); return [m.name, [...new Set(G.world.champions().filter(h => h.alive && Math.hypot(h.x - m.x, h.z - m.z) < 1500).map(h => h.team))]]; })()`);
    const name = who[0]; await G(camOn(kind));
    let i = 0; const n0 = await G('G.world.jungle.log.length');
    while (i < 30 * 75) {
      const st = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${kind}'); const m = c.units.find(u => u.alive); const k = G.world.jungle.log.slice(${n0}).find(e => e.ev === '${kind}' || e.ev === 'elder'); return { hp: m ? Math.round(m.hp / m.maxHp * 100) : 0, alive: !!m, k: k ? k.team : 0, ret: !!m?.ai.returning }; })()`);
      cap(st.k ? `${st.k === 100 ? '蓝方' : '红方'}拿下${name}（${clock(t)} 开打）` : `${zh}团 · ${name} 剩余 ${st.hp}%（双方 ${who[1].length > 1 ? '都在场' : '一方在打'}）`);
      if (!st.alive) { await step(30 * 4); break; }
      await step(10, camOn(kind)); i += 10;
    }
    await p.screenshot({ path: `${OUT}/screens/video_${kind}_end.png` });
    log.push(`${zh}: start ${clock(t)} log ${JSON.stringify(await G(`G.world.jungle.log.slice(${n0}).filter(e => ['dragon','baron','elder','soul'].includes(e.ev)).map(e => [Math.round(e.t), e.ev, e.team, e.type, e.who])`))}`);
  }
});
log.push('missing ' + JSON.stringify(await G('[...window.__audio.missing]')));
writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n'); console.log(log.join('\n'));
await b.close();
