// M5.3c 峡谷先锋 / 虚空幼虫（巢虫）特效 + 男爵死亡粒子对照录屏。只读模拟状态挂原版 VFX。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/herald_grub';
const PORT = process.argv[3] ?? '4239';
mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ timeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = []; const flush = () => writeFileSync(`${OUT}/video_log.txt`, log.join('\n') + '\n');
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=LeeSin&role=jungle&autoplay&autolevel=1&fog=0&blue=Malphite,LeeSin,Annie,Ezreal,Thresh&red=Garen,Sejuani,Katarina,Vayne,Lux&seed=3`, { timeout: 600000 });
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; if (!G) throw new Error('__game missing'); return await eval(c); }, c);
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const esc = (s: string) => s.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\\\%');

async function record(name: string, body: (step: (n?: number, cam?: string) => Promise<void>, cap: (s: string) => void) => Promise<void>) {
  const TMP = `/tmp/m5/v53c_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, hold?: string) => { for (let i = 0; i < n; i++) { if (hold) await G(hold); await G('G.step(1/30)'); if (hold) await G(hold); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); await G('G.banner && G.banner.reset()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
  return f;
}

const park = `(() => {
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; h.hp = h.maxHp; }
})()`;
/** 只挪镜头；两边英雄都赶回己方泉水，避免站在敌方塔/水晶上被打死或推掉水晶 */
const holdAt = (x: string, z: string, _r = 140, dist = 1600) => `(() => {
  if (!G || !G.world) return;
  const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
  for (const h of G.world.champions()) { const [hx,hz] = home(h.team); h.x = h.px = hx; h.z = h.pz = hz; h.hp = h.maxHp; h.path = []; h.target = null; }
  G.cam.locked = false; G.cam.dist = ${dist}; G.lookAt(${x}, ${z});
})()`;
const info = `(() => ({ t: G.world.time, jfx: G.jfx && G.jfx.count, miss: (G.svfx && G.svfx.cache && [...(G.svfx.cache.missing||[])].slice(-12)) || [], log: (G.jfx && G.jfx.log && G.jfx.log.slice(-8)) || [], jlog: (G.world.jungle && G.world.jungle.log.slice(-6)) || [] }))()`;

async function ensureCamp(kind: string) {
  const st = await G(`(() => { const J = G.world.jungle;
    const c = J.camps.find(c => c.def.kind === '${kind}');
    if (!c) return { ok: false, why: 'no camp' };
    c.gone = false; if (!c.up) c.nextAt = G.world.time;
    return { ok: true, up: c.up, type: c.type, t: G.world.time, id: c.def.id }; })()`);
  if (!st.up) await G('G.ff(1)');
  return await G(`(() => { const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === '${kind}');
    const ms = (c.units || []).filter(u => u.alive);
    const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player || G.world.champions().find(h => h.alive && h.team === 100);
    if (!ms.length || !k) return { ok: false, why: 'no unit', up: !!c?.up, n: ms.length, type: c && c.type };
    return { ok: true, name: ms[0].name, type: c.type, kind: c.def.kind, n: ms.length, x: ms[0].x, z: ms[0].z, t: G.world.time }; })()`);
}

{
  const st = await G(`(() => ({ ready: !!G.jfx, pack: !!(G.svfx && G.svfx.packs && G.svfx.packs.get && G.svfx.packs.get('jungle')), count: G.jfx && G.jfx.count, t: G.world && G.world.time }))()`);
  log.push('probe ' + JSON.stringify(st)); flush();
  console.log('probe', st);
}

// ---- 1. 峡谷先锋：拿到眼睛 → 放到敌塔旁放出 → 冲撞 ----
{
  const camp = await ensureCamp('herald');
  log.push('herald camp ' + JSON.stringify(camp)); flush();
  await record('herald_summon_charge', async (step, cap) => {
    const r = await G(`(() => {
      const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'herald');
      const ms = (c.units || []).filter(u => u.alive);
      const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player;
      if (!ms.length || !k) return { ok: false, why: 'no unit', n: ms.length };
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
      const m = ms[ms.length - 1];
      k.x = k.px = m.x + 80; k.z = k.pz = m.z + 80;
      for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
      G.world.kill(ms[ms.length - 1], k);
      return { ok: true, killer: k.name, eye: k.ai.heraldEye, x: m.x, z: m.z, t: G.world.time };
    })()`);
    log.push('herald kill ' + JSON.stringify(r)); flush();
    cap(`击杀峡谷先锋 · ${r.killer ?? ''} 拿到先锋之眼 · ${clock(r.t ?? 0)}`);
    // 把持有者放到敌方外塔附近，模拟会自动放出（无引导窗，推断：召唤瞬间播 Summon_Channel）
    const placed = await G(`(() => {
      const k = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const tur = G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable && (u.laneName || u.sub) && !/crystal|shrine|mage/i.test(u.sub||'') && (u.x+u.z) < 22000).sort((a,b)=> (a.x+a.z)-(b.x+b.z))[0]
        || G.world.units.find(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable);
      if (!k || !tur) return { ok: false, why: !k ? 'no eye' : 'no turret' };
      const ang = Math.atan2(tur.x - 8000, tur.z - 8000) || 1;
      // 召唤距离 1600 内、冲撞距离（450+半径）外，好看到引导特效后再走过去冲
      const d = 1200;
      k.x = k.px = tur.x + Math.cos(ang)*d; k.z = k.pz = tur.z + Math.sin(ang)*d; k.path = []; k.target = null;
      for (const h of G.world.champions()) { if (h === k) continue; const n = G.world.units.find(u => u.kind==='nexus' && u.team===h.team); if (n) { h.x = h.px = n.x; h.z = h.pz = n.z; h.path = []; } }
      G.cam.locked = false; G.cam.dist = 1800; G.lookAt(tur.x, tur.z);
      return { ok: true, who: k.name, tur: tur.name, tx: tur.x, tz: tur.z, kx: k.x, kz: k.z, eye: k.ai.heraldEye };
    })()`);
    log.push('place ' + JSON.stringify(placed)); flush();
    cap('持有先锋之眼，靠近敌方外塔（模拟无引导，放出瞬间播 Summon_Channel）');
    const holdTur = holdAt('(__tur = G.world.units.find(u => u.kind===\'turret\' && u.team===200 && u.alive)) ? __tur.x : 0', '(__tur2 = G.world.units.find(u => u.kind===\'turret\' && u.team===200 && u.alive)) ? __tur2.z : 0', 0, 1800);
    // 不要用 holdAt 把持有者拉走；只钉相机和红方回泉水，蓝方除持有者外也回泉水
    const holdHerald = `(() => {
      if (!G || !G.world) return;
      const hld = G.world.jungle.heralds.find(u => u.alive && u.team===100);
      const tur = hld && hld.ai && hld.ai.turret && hld.ai.turret.alive ? hld.ai.turret : G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && (u.x+u.z)<22000)[0];
      const look = hld || tur;
      if (look) { G.cam.locked = false; G.cam.dist = 1800; G.lookAt(look.x, look.z); }
      const holder = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) {
        if (h === holder) { h.path = []; h.target = null; continue; }
        const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.hp = h.maxHp; h.path = []; h.target = null;
      }
    })()`;
    let summoned = false, charged = false;
    for (let i = 0; i < 30 * 16; i++) {
      const st = await G(`(() => {
        const J = G.world.jungle;
        const h = J.heralds.find(u => u.alive && u.team===100);
        const k = G.world.champions().find(ch => ch.alive && ch.ai.heraldEye > G.world.time);
        return { eye: !!(k && k.ai.heraldEye > G.world.time), herald: !!(h && h.alive), charged: !!(h && h.ai.charged), hx: h&&h.x, hz: h&&h.z, n: G.jfx ? G.jfx.count : -1, ev: (J.log.slice(-3).map(e=>e.ev)) };
      })()`);
      if (st.herald && !summoned) { summoned = true; cap('放出峡谷先锋 · SRU_RiftHerald_Summon_Channel（推断：无引导窗，放出瞬间播放）'); }
      if (st.charged && !charged) { charged = true; cap('先锋冲撞防御塔 · SledDash + SledImpact（SledBeam / SledAbsorb 同时播放，时点推断）'); }
      await step(1, holdHerald);
      if (i === 20) await p.screenshot({ path: `${OUT}/screens/herald_summon.png` });
      if (charged && i > 90 && st.charged) {
        if (i === 100) await p.screenshot({ path: `${OUT}/screens/herald_charge.png` });
      }
      if (charged && i > 30 * 6 && st.charged) break;
    }
    const after = await G(info);
    log.push('herald after ' + JSON.stringify(after)); flush();
  });
}

// ---- 2. 巢虫层数对建筑 DoT ----
{
  await G(park);
  await record('grub_dot', async (step, cap) => {
    // 找红方一座外塔作为主镜头，顺便让枢纽/水晶也在附近或切镜头
    const pos = await G(`(() => {
      const tur = G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && !/crystal|shrine|mage/i.test(u.sub||u.name||'') && (u.x+u.z) < 22000).sort((a,b)=>(a.x+a.z)-(b.x+b.z))[0]
        || G.world.units.find(u => u.kind==='turret' && u.team===200 && u.alive);
      if (!tur) return { ok: false };
      const inh = G.world.units.find(u => u.kind==='inhibitor' && u.team===200 && u.alive);
      const nex = G.world.units.find(u => u.kind==='nexus' && u.team===200 && u.alive);
      return { ok: true, x: tur.x, z: tur.z, tur: tur.name, inh: inh && inh.name, nex: nex && nex.name, ix: inh&&inh.x, iz: inh&&inh.z, nx: nex&&nex.x, nz: nex&&nex.z };
    })()`);
    log.push('dot structures ' + JSON.stringify(pos)); flush();
    for (let g = 1; g <= 5; g++) {
      await G(`(() => { G.world.jungle.grubs[100] = ${g}; G.world.jungle.grubs[200] = 0; })()`);
      cap(`虚空之触 ${g} 层 · 敌方防御塔 / 枢纽 / 水晶 DoT_Tar / InhibTar / NexusTar_${g}`);
      // 先看塔 2 秒，再看枢纽/水晶 1.5 秒
      for (let i = 0; i < 30 * 2; i++) await step(1, holdAt(String(pos.x), String(pos.z), 200, 1700));
      if (g === 1) await p.screenshot({ path: `${OUT}/screens/grub_dot_1.png` });
      if (g === 5) await p.screenshot({ path: `${OUT}/screens/grub_dot_5_turret.png` });
      if (pos.ix != null) {
        for (let i = 0; i < 30 * 1.2; i++) await step(1, holdAt(String(pos.ix), String(pos.iz), 220, 1900));
      }
    }
    // 6 层仍用 _5
    await G(`(() => { G.world.jungle.grubs[100] = 6; })()`);
    cap('6 层仍用 DoT_*_5（本包没有 _6）');
    for (let i = 0; i < 30 * 2; i++) await step(1, holdAt(String(pos.x), String(pos.z), 200, 1700));
    const after = await G(info);
    log.push('grub after ' + JSON.stringify(after)); flush();
  });
}

// ---- 3. 男爵死亡粒子 ----
{
  await G(park);
  const camp = await ensureCamp('baron');
  log.push('baron camp ' + JSON.stringify(camp)); flush();
  await record('baron_death', async (step, cap) => {
    const r = await G(`(() => {
      const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'baron');
      const ms = (c.units || []).filter(u => u.alive);
      const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player;
      if (!ms.length || !k) return { ok: false, why: 'no unit', n: ms.length };
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
      const m = ms[ms.length - 1];
      k.x = k.px = m.x + 220; k.z = k.pz = m.z + 220;
      const blu = G.world.champions().filter(h => h.team === 100 && h.alive);
      blu.forEach((h, i) => { const a = (i / blu.length) * Math.PI * 2; h.x = h.px = m.x + Math.cos(a)*320; h.z = h.pz = m.z + Math.sin(a)*320; h.path = []; h.target = null; });
      for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
      G.world.kill(ms[ms.length - 1], k);
      G.cam.locked = false; G.cam.dist = 2000; G.lookAt(m.x, m.z);
      return { ok: true, killer: k.name, x: m.x, z: m.z, t: G.world.time };
    })()`);
    log.push('baron kill ' + JSON.stringify(r)); flush();
    cap(`击杀纳什男爵 · 死亡粒子 SRU_Baron_Base_Death + Death_child · ${r.killer ?? ''}`);
    const holdB = holdAt('G.world.jungle.camps.find(c=>c.def.kind===\'baron\').def.position[0]', 'G.world.jungle.camps.find(c=>c.def.kind===\'baron\').def.position[1]', 320, 2000);
    for (let i = 0; i < 30 * 8; i++) {
      const n = await G('G.jfx ? G.jfx.count : -1');
      if (i === 8) cap(`死亡粒子播放中 · 挂载 ${n}（全队随后还有男爵光环）`);
      await step(1, holdB);
      if (i === 20) await p.screenshot({ path: `${OUT}/screens/baron_death.png` });
    }
    const after = await G(info);
    log.push('baron death after ' + JSON.stringify(after)); flush();
  });
}

await b.close();
flush();
console.log('done', OUT);
