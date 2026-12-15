// M5.3b 惩戒录屏（带原版音轨，tools/shots/audioMux.ts 离线混音）。玩家选打野（AI 代打 ?autoplay），逐帧 30fps：
//  1) smite_clear.mp4：1:28 起实时录首轮刷野，直到玩家惩戒 2 次（或 90 秒），镜头跟玩家；结束后截 HUD 召唤师技能栏
//  2) smite_steal.mp4：快进（静音）到小龙/男爵开打且对方打野在坑边 → 实时录到它倒下；被对方打野惩戒抢下才算，否则丢弃重来
// 用法：npx tsx tools/shots/m5_3b_video.ts [输出目录] [端口=4231] [英雄=Sejuani] [blue=…] [red=…] [mode=all|clear|steal]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3b'; const PORT = process.argv[3] ?? '4231'; const CH = process.argv[4] ?? 'Sejuani';
const BLUE = process.argv[5] ?? 'Malphite,Sejuani,Annie,Ezreal,Thresh'; const RED = process.argv[6] ?? 'Garen,LeeSin,Katarina,Vayne,Lux'; const MODE = process.argv[7] ?? 'all';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=${CH}&role=jungle&autoplay&autolevel=1&fog=0&blue=${BLUE}&red=${RED}`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');
async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53b_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, cam?: string) => { for (let i = 0; i < n; i++) { if (cam && f % 10 === 0) await G(cam); await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53b_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f); log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
  return f;
}
const smites = (who: string) => `G.world.jungle.log.filter(e => e.ev === 'smite'${who}).length`;
const follow = `(() => { G.cam.locked = true; G.lookAt(G.player.x, G.player.z); })()`;
if (MODE === 'all' || MODE === 'clear') {
  // 电脑只在满层时惩戒普通营地：第一段 = 开局第一次惩戒（1:50 起），第二段 = 快进到再次满层后的下一次惩戒；两段拼成 smite_clear.mp4
  const seg = async (name: string, maxSec: number, shotAt: number) => record(name, async (step, cap) => {
    let i = 0; const n0 = await G(smites(` && e.who === G.player.name`)); let after = -1;
    while (i < 30 * maxSec) {
      const st = await G(`(() => { const s = G.world.summoners.slots(G.player).find(s => s.id === 'SummonerSmite'); const L = G.world.jungle.log.filter(e => e.ev === 'smite' && e.who === G.player.name); const e = L.at(-1); return { n: L.length, ammo: s.ammo, re: s.rechargeAt === null ? 0 : Math.ceil(s.rechargeAt - G.world.time), last: e ? e.camp + ' ' + (e.type === 'kill' ? '击杀' : e.type) : '' }; })()`);
      const t = clock(await G('G.world.time'));
      if (st.n > n0 && after < 0) after = i;
      cap(after >= 0 ? `惩戒 600 真实伤害：${st.last} · 剩余 ${st.ammo} 层${st.re ? `（${st.re}s 后充能）` : ''} · ${t}` : `打野刷野 · 惩戒 ${st.ammo}/2 层 · ${t}`);
      if (after >= 0 && i - after === shotAt) await p.screenshot({ path: `${OUT}/screens/hud_after_smite_${name}.png` });
      if (after >= 0 && i - after > 30 * 4) break;
      await step(3, follow); i += 3;
    }
  });
  await G('G.ff(110)'); log.push('ff to ' + clock(await G('G.world.time'))); flush();
  await seg('smite_clear_a', 40, 9);
  await p.screenshot({ path: `${OUT}/screens/hud_summoner_bar_full.png` });
  for (let s = 0; s < 400; s++) { if (await G(`G.world.summoners.slots(G.player)[0].ammo >= 2`)) break; await G('G.ff(1)'); }
  log.push('full ammo at ' + clock(await G('G.world.time'))); flush();
  await seg('smite_clear_b', 60, 9);
  writeFileSync('/tmp/m5/v53b_concat.txt', `file '${OUT}/smite_clear_a.mp4'\nfile '${OUT}/smite_clear_b.mp4'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/m5/v53b_concat.txt', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', `${OUT}/smite_clear.mp4`]);
  rmSync(`${OUT}/smite_clear_a.mp4`); rmSync(`${OUT}/smite_clear_b.mp4`);
  // HUD 特写：技能栏区域裁切放大
  const bar = await G('G.state ? null : null'); void bar;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${OUT}/screens/hud_summoner_bar_full.png`, '-vf', 'crop=730:190:275:530,scale=1460:380:flags=neighbor', `${OUT}/screens/hud_summoner_bar_zoom.png`]);
  log.push('smite log ' + JSON.stringify(await G(`G.world.jungle.log.filter(e => e.ev === 'smite').map(e => [e.time ?? Math.round(e.t), e.who, e.camp, e.type])`)));
  log.push('svfx smite ' + JSON.stringify(await G(`G.svfx.log.filter(l => /Smite/i.test(l.system)).length`)) + ' missing ' + JSON.stringify(await G('[...G.svfx.missing]')));
  log.push('audio smite ' + JSON.stringify(await G(`window.__audio.log.filter(l => /Smite|Summoner/i.test(JSON.stringify(l))).slice(0, 6)`))); flush();
}
if (MODE === 'all' || MODE === 'steal') {
  // 只在“快被收掉 + 对方打野在坑边且有惩戒层数”时才开录（逐帧截图很慢，整场团录下来再丢太贵）
  const fight = `(() => { for (const c of G.world.jungle.camps) { if (!['dragon', 'baron'].includes(c.def.kind) || !c.up) continue; const m = c.units.find(u => u.alive); if (!m || m.hp > m.maxHp * 0.4) continue;
    const by = m.ai.dmgBy || {}; const owner = (by[100] || 0) >= (by[200] || 0) ? 100 : 200; if (!(by[owner] > 0)) continue;
    if (!m.target || m.target.team !== owner) continue; const jg = G.world.champions().filter(h => h.alive && h.ai.role === 'jungle' && h.team !== owner && Math.hypot(h.x - m.x, h.z - m.z) < 900 && G.world.summoners.slots(h).some(s => s.ammo > 0)); if (jg.length) return c.def.kind; } return ''; })()`;
  const camOn = (k: string) => `(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${k}'); const u = c.units.find(u => u.alive); const x = u ? u.x : c.def.position[0], z = u ? u.z : c.def.position[1]; G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;
  let got = false;
  for (let attempt = 1; attempt <= 40 && !got; attempt++) {
    let k = ''; for (let s = 0; s < 2 * 40 * 60 && !k; s += 1) { if (await G('!!G.world.winner')) break; k = await G(fight); if (!k) await G('G.ff(0.5)'); }
    if (!k) { log.push('没等到对方打野在坑边的史诗野怪团'); break; }
    const t = await G('G.world.time'); const n0 = await G('G.world.jungle.log.length'); log.push(`attempt ${attempt} ${k} ${clock(t)}`); flush();
    const f = await record(`steal_try`, async (step, cap) => {
      let i = 0; let lastHp = -1, still = 0;
      while (i < 30 * 60) {
        const st = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.kind === '${k}'); const m = c.units.find(u => u.alive); const sm = G.world.jungle.log.slice(${n0}).filter(e => e.ev === 'smite' && e.camp === c.def.id); const near = G.world.champions().filter(h => h.alive && Math.hypot(h.x - c.def.position[0], h.z - c.def.position[1]) < 1500);
          return { hp: m ? Math.round(m.hp) : 0, pct: m ? Math.round(m.hp / m.maxHp * 100) : 0, alive: !!m, ret: !!m?.ai.returning, sm: sm.map(e => e.who + ' ' + e.type), steal: sm.find(e => e.type === 'steal') ?? null, b: near.filter(h => h.team === 100).length, r: near.filter(h => h.team === 200).length, name: m ? m.name : '' }; })()`);
        if (st.steal) cap(`${st.steal.team === 100 ? '蓝方' : '红方'}打野 ${st.steal.who} 惩戒抢下！（${clock(t)} 开打）`);
        else if (st.sm.length) cap(`惩戒：${st.sm.join('，')}`);
        else cap(`${k === 'baron' ? '纳什男爵' : st.name || '小龙'} · ${st.hp} 血（${st.pct}%）· 坑边 蓝 ${st.b} / 红 ${st.r} · 惩戒 1000/600 真实伤害`);
        if (!st.alive) { got = !!st.steal; await step(30 * 4, camOn(k)); break; }
        if (st.ret || st.pct > 60) { await step(15); break; }
        if (st.hp === lastHp) { if (++still > 20) { await step(6); break; } } else { still = 0; lastHp = st.hp; }
        await step(st.pct < 25 ? 2 : 6, camOn(k)); i += st.pct < 25 ? 2 : 6;
      }
      if (got) await p.screenshot({ path: `${OUT}/screens/steal_end.png` });
    });
    log.push(`attempt ${attempt} ${got ? '抢到' : '没抢'} frames ${f} log ${JSON.stringify(await G(`G.world.jungle.log.slice(${n0}).filter(e => ['smite', 'dragon', 'baron'].includes(e.ev)).map(e => [Math.round(e.t), e.ev, e.team, e.who, e.type])`))}`); flush();
    if (!got) await G('G.ff(20)');
    if (got && existsSync(`${OUT}/steal_try.mp4`)) renameSync(`${OUT}/steal_try.mp4`, `${OUT}/smite_steal.mp4`);
  }
  rmSync(`${OUT}/steal_try.mp4`, { force: true });
}
log.push('missing ' + JSON.stringify(await G('[...window.__audio.missing]'))); flush(); console.log(log.join('\n'));
await b.close();
