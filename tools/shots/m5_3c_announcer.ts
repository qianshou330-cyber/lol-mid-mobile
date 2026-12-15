// M5.3c① 峡谷播报 / 公告音录屏（带原版音轨，tools/shots/audioMux.ts 离线混音）。电脑代打（?autoplay），快进（静音）到史诗野怪快倒下 → 逐帧 30fps 实时录到它倒下后 5 秒：
//   虚空幼虫（整窝清完：Horde_Boss 死亡回响）、元素龙（KillDragon 播报 + 死亡回响）、峡谷先锋（死亡回响，女声包无先锋语音）、纳什男爵（KillWorm 播报 + 死亡回响）、
//   拿龙魂那条龙（+ 龙魂到手音效）、远古巨龙（KillDragon + 远古龙死亡回响）。各段拼成 announcer.mp4；每段的播报 / 音效清单写进 video_log.txt
// 用法：npx tsx tools/shots/m5_3c_announcer.ts [输出目录] [端口=4235] [英雄=Sejuani] [blue=…] [red=…] [最长对局分钟=50] [seed] [只要这些:herald,soul,elder]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/announcer'; const PORT = process.argv[3] ?? '4235'; const CH = process.argv[4] ?? 'Sejuani';
const BLUE = process.argv[5] ?? 'Malphite,Sejuani,Annie,Ezreal,Thresh'; const RED = process.argv[6] ?? 'Garen,LeeSin,Katarina,Vayne,Lux'; const MAXMIN = Number(process.argv[7] ?? 50); const SEED = process.argv[8] ?? ''; const ONLY = (process.argv[9] ?? '').split(',').filter(Boolean);
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=${CH}&role=jungle&autoplay&autolevel=1&fog=0&blue=${BLUE}&red=${RED}${SEED ? '&seed=' + SEED : ''}`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');
async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53c_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, cam?: string) => { for (let i = 0; i < n; i++) { if (cam && f % 10 === 0) await G(cam); await G('G.step(1/30)'); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); const T0 = await audioT(G); const a0 = await G('window.__announcer.log.length'); const l0 = await G('window.__audio.log.length');
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`);
  log.push(`[${name}] 播报 ${JSON.stringify(await G(`window.__announcer.log.slice(${a0}).map(l => l.name)`))}`);
  log.push(`[${name}] 公告音 ${JSON.stringify(await G(`(() => { const A = window.__audio; const rev = url => { const m = /audio\\/([^/]+)\\/(\\d+)\\.ogg/.exec(url); if (!m) return url; const ev = A.groups.get(m[1])?.__v?.events || {}; for (const [n, v] of Object.entries(ev)) if (JSON.stringify(v).includes('"w":' + m[2] + ',') || JSON.stringify(v).includes('"w":' + m[2] + '}')) return m[1] + ':' + n; return url; };
    return A.log.slice(${l0}).filter(l => l.k === 'play').map(l => rev(l.url)).filter(s => /reverb|Soul|Announcer/i.test(s)); })()`))}`); flush();
  return f;
}
// 要录的几种：key → 判定（JS 表达式里 c = 营地、m = 还活着的一只、J = jungle）
const WANT: Record<string, { label: string; kind: string; when: string }> = {
  horde: { label: '虚空幼虫（整窝清完）', kind: 'horde', when: `c.units.filter(u => u.alive).length === 1` },
  dragon: { label: '元素龙', kind: 'dragon', when: `c.type !== 'elder' && Math.max(J.dragons[100].length, J.dragons[200].length) < 3` },
  herald: { label: '峡谷先锋', kind: 'herald', when: 'true' },
  baron: { label: '纳什男爵', kind: 'baron', when: 'true' },
  soul: { label: '龙魂（第 4 条元素龙）', kind: 'dragon', when: `c.type !== 'elder' && (by[100] >= by[200] ? J.dragons[100].length : J.dragons[200].length) === 3` },
  elder: { label: '远古巨龙', kind: 'dragon', when: `c.type === 'elder'` },
};
const done = new Set<string>();
const near = (keys: string[]) => `(() => { const J = G.world.jungle; for (const k of ${JSON.stringify(keys)}) { const w = ${JSON.stringify(WANT)}[k];
  for (const c of J.camps) { if (c.def.kind !== w.kind || !c.up) continue; const m = c.units.find(u => u.alive && u.target); if (!m) continue; const by = Object.assign({ 100: 0, 200: 0 }, m.ai.dmgBy || {});
    if (m.hp > m.maxHp * (['horde','herald'].includes(w.kind) ? 0.4 : 0.15)) continue; if (eval(w.when)) return k + '|' + c.def.id; } } return ''; })()`;
const camOn = (id: string) => `(() => { const c = G.world.jungle.camps.find(c => c.def.id === '${id}'); const u = c.units.find(u => u.alive); const x = u ? u.x : c.def.position[0], z = u ? u.z : c.def.position[1]; G.cam.locked = false; G.cam.dist = 2100; G.lookAt(x, z); })()`;
const parts: string[] = [];
let lastForce = '';
while (done.size < (ONLY.length || Object.keys(WANT).length)) {
  const keys = Object.keys(WANT).filter(k => !done.has(k) && (!ONLY.length || ONLY.includes(k))); if (!keys.length) break; let hit = '';
  for (let s = 0; !hit; s++) { if (await G('!!G.world.winner') || (await G('G.world.time')) > MAXMIN * 60) break; hit = await G(near(keys)); if (!hit) await G('G.ff(0.5)'); }
  if (!hit && lastForce !== keys.join(',')) {
    lastForce = keys.join(',');
    const setup = await G(`(() => { const J = G.world.jungle; if (!J || G.world.winner) return 'ended';
      const need = ${JSON.stringify(keys)};
      const camp = k => J.camps.find(c => c.def.kind === k);
      const first = need[0];
      if (first === 'soul' && J.dragons[100].length < 3) J.dragons[100] = (J.dragonSeq ?? ['fire', 'earth', 'water']).slice(0, 3);
      if (first === 'elder') J.elderPhase = true;
      const kind = first === 'soul' || first === 'elder' ? 'dragon' : first === 'baron' || first === 'herald' ? first : '';
      const c = kind ? camp(kind) : null;
      if (c && !c.up) { c.gone = false; if (c.def.despawn && G.world.time >= c.def.despawn) c.def.despawn = G.world.time + 90; c.nextAt = G.world.time; }
      return 'forced ' + need.join(',') + (c ? ' ' + c.def.id : '');
    })()`);
    log.push(`超时，尝试补刷：${setup}`); flush();
    if (setup !== 'ended') {
      await G('G.ff(1)');
      await G(`(() => { const J = G.world.jungle; const kinds = ['dragon','baron','herald'];
        for (const kind of kinds) { const c = J.camps.find(c => c.def.kind === kind && c.up); const m = c && c.units.find(u => u.alive); if (!m) continue;
          const hs = G.world.champions().filter(h => h.alive); if (!hs.length) continue;
          hs.slice(0, 6).forEach((h, i) => { const a = i * Math.PI / 3; h.x = h.px = m.x + Math.cos(a) * 220; h.z = h.pz = m.z + Math.sin(a) * 220; h.path = []; h.target = m; });
          m.target = hs[0]; m.hp = Math.min(m.hp, m.maxHp * 0.12); c.aggroAt = G.world.time;
        } return 'staged'; })()`);
      hit = await G(near(keys));
      if (!hit) { for (let s = 0; s < 120 && !hit; s++) { if (await G('!!G.world.winner')) break; hit = await G(near(keys)); if (!hit) await G('G.ff(0.25)'); } }
    }
  }
  if (!hit) { log.push(`对局结束 / 超时，没录到：${keys.join(',')}`); break; }
  const [k, id] = hit.split('|'); const t = await G('G.world.time'); log.push(`== ${k} ${id} ${clock(t)}`); flush();
  const n0 = await G('G.world.jungle.log.length');
  await record(`ann_${k}`, async (step, cap) => {
    let after = -1; let lastHp = -1, still = 0;
    const aStart = await G('window.__announcer.log.length');
    await G(camOn(id));
    for (let i = 0; i < 30 * 25; i++) {
      const st = await G(`(() => { const c = G.world.jungle.camps.find(c => c.def.id === '${id}'); const m = c.units.find(u => u.alive); const L = G.world.jungle.log.slice(${n0});
        const sm = L.find(e => e.ev === 'smite' && e.camp === '${id}' && e.type !== 'hit'); const a = window.__announcer.log.slice(${aStart}).at(-1);
        return { alive: !!m, hp: m ? Math.round(m.hp / m.maxHp * 100) : 0, ret: !!m?.ai.returning, sm: sm ? (sm.team === 100 ? '蓝·' : '红·') + sm.who + (sm.type === 'steal' ? ' 惩戒抢下' : ' 惩戒收掉') : '', ann: a && a.t > 0 ? a.name.replace('Play_vo_Announcer_', '') : '' }; })()`);
      if (after < 0) cap(`${WANT[k].label} · ${st.hp}% · ${clock(t)}`);
      else cap(`${WANT[k].label} 倒下${st.sm ? '（' + st.sm + '）' : ''} · 播报 ${st.ann || '—'}`);
      if (!st.alive && after < 0) after = i;
      if (after < 0 && st.ret) break; // 回窝才中断；血还在掉就录到 25 秒上限
      if (after < 0) { if (st.hp === lastHp) { if (++still > 90) break; } else { still = 0; lastHp = st.hp; } }
      if (after >= 0 && i - after >= 30 * 5) break;
      await step(1, camOn(id));
      if (after >= 0 && i - after === 45) await p.screenshot({ path: `${OUT}/screens/${k}_kill.png` });
    }
    if (after < 0) log.push(`[${k}] 没倒下（回窝 / 超时），重来`);
    else done.add(k);
  });
  if (done.has(k)) parts.push(`${OUT}/ann_${k}.mp4`); else rmSync(`${OUT}/ann_${k}.mp4`, { force: true });
  flush();
}
if (parts.length) {
  writeFileSync('/tmp/m5/v53c_concat.txt', parts.map(f => `file '${f}'`).join('\n') + '\n');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/m5/v53c_concat.txt', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', `${OUT}/announcer.mp4`]);
}
log.push('done ' + [...done].join(',') + ' missing ' + JSON.stringify(await G('[...window.__audio.missing]'))); flush(); console.log(log.join('\n'));
await b.close();
