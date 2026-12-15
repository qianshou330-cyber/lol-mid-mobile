// M5.3c 先锋之眼：持有者身上改挂 cdragon/shared 现代 VfxSystemDefinitionData
// （SRU_RiftHerald_Buff_Ready / SRU_RiftHerald_Constant_Buff），红蓝 buff 仍用旧 troybin。
// 只读模拟状态，不改伤害 / 野区逻辑。带对局音效。
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioT, muxAudio } from './audioMux';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.3c/herald_eye';
const PORT = process.argv[3] ?? '4237';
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
  const TMP = `/tmp/m5/v53c_eye_${name}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  let f = 0; const caps: { a: number; text: string }[] = [];
  const cap = (s: string) => { if (caps.at(-1)?.text !== s) { caps.push({ a: f, text: s }); log.push(`[${name}] f${f} ${s}`); console.log(name, f, s); } };
  const step = async (n = 1, hold?: string) => { for (let i = 0; i < n; i++) { if (hold) await G(hold); await G('G.step(1/30)'); if (hold) await G(hold); await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); } };
  await G('G.idle()'); await G('G.banner && G.banner.reset()'); const T0 = await audioT(G);
  await body(step, cap);
  const segs = caps.map((c, i) => ({ ...c, b: (caps[i + 1]?.a ?? f) - 1 }));
  const vf = segs.map(s => `drawtext=fontfile=${font}:text='${esc(s.text)}':x=24:y=40:fontsize=22:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
  const silent = `/tmp/m5/v53c_eye_${name}_silent.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', silent]);
  const r = await muxAudio(G, silent, `${OUT}/${name}.mp4`, T0, f);
  log.push(`[${name}] frames ${f} audio ${JSON.stringify(r)}`); flush();
  return f;
}

const info = `(() => ({ t: G.world.time, jfx: G.jfx && G.jfx.count, miss: (G.svfx && G.svfx.cache && [...(G.svfx.cache.missing||[])].slice(-12)) || [], log: (G.jfx && G.jfx.log && G.jfx.log.slice(-10)) || [], jlog: (G.world.jungle && G.world.jungle.log.slice(-6)) || [] }))()`;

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

{
  const camp = await ensureCamp('herald');
  log.push('herald camp ' + JSON.stringify(camp)); flush();
  await record('herald_eye', async (step, cap) => {
    const r = await G(`(() => {
      const J = G.world.jungle; const c = J.camps.find(c => c.def.kind === 'herald');
      const ms = (c.units || []).filter(u => u.alive);
      const k = G.world.champions().find(h => h.alive && h.team === 100 && h.ai.role === 'jungle') || G.player;
      if (!ms.length || !k) return { ok: false, why: 'no unit', n: ms.length };
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) { const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.path = []; h.target = null; }
      const m = ms[ms.length - 1];
      const pitX = m.x, pitZ = m.z;
      k.x = k.px = pitX + 80; k.z = k.pz = pitZ + 80;
      for (let i = 0; i < ms.length - 1; i++) G.world.kill(ms[i], k);
      G.world.kill(ms[ms.length - 1], k);
      // 尸体挪到远处（kill 后可能已不在 c.units），持有者站到中路平坦地面，好看到身上特效
      for (const u of G.world.units) {
        if (/riftherald/i.test(u.sub || u.name || '')) { u.x = u.px = 20000; u.z = u.pz = 20000; }
      }
      k.x = k.px = 7000; k.z = k.pz = 7000; k.path = []; k.target = null; k.face = 0.6;
      G.cam.locked = false; G.cam.dist = 1000; G.lookAt(k.x, k.z);
      return { ok: true, killer: k.name, eye: k.ai.heraldEye, x: k.x, z: k.z, hx: pitX, hz: pitZ, t: G.world.time };
    })()`);
    log.push('herald kill ' + JSON.stringify(r)); flush();
    cap(`击杀峡谷先锋 · ${r.killer ?? ''} 拿到先锋之眼 · Buff_Ready（一次性）+ Constant_Buff（持续） · ${clock(r.t ?? 0)}`);

    // 持有阶段：钉在先锋坑空地，清路径，避免 AI 走到塔前自动放出
    const holdPit = `(() => {
      if (!G || !G.world) return;
      const holder = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      if (holder) { holder.path = []; holder.target = null; G.cam.locked = false; G.cam.dist = 1100; G.lookAt(holder.x, holder.z); }
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) {
        if (h === holder) continue;
        const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.hp = h.maxHp; h.path = []; h.target = null;
      }
    })()`;
    for (let i = 0; i < 30 * 5; i++) {
      if (i === 8) {
        const st = await G(info);
        log.push('obtain fx ' + JSON.stringify(st)); flush();
        cap('拿到瞬间 · SRU_RiftHerald_Buff_Ready（手部光、地上触须、闪光，现代文件）');
        await p.screenshot({ path: `${OUT}/screens/herald_eye_obtain.png` });
      }
      if (i === 90) {
        cap('持有先锋之眼 · SRU_RiftHerald_Constant_Buff 地上触须（现代文件，cdragon/shared）');
        await p.screenshot({ path: `${OUT}/screens/herald_eye_hold.png` });
      }
      await step(1, holdPit);
    }

    // 先放到召唤距离外（1600），看清身上还挂着 Constant_Buff，再走进去放出
    const placed = await G(`(() => {
      const k = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const tur = G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable && (u.laneName || u.sub) && !/crystal|shrine|mage/i.test(u.sub||'') && (u.x+u.z) < 22000).sort((a,b)=> (a.x+a.z)-(b.x+b.z))[0]
        || G.world.units.find(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable);
      if (!k || !tur) return { ok: false, why: !k ? 'no eye' : 'no turret' };
      // 沿中路靠近红方外塔，距离保持 2000（> 召唤距离 1600）
      k.x = k.px = 7200; k.z = k.pz = 7200; k.path = []; k.target = null;
      k.face = Math.atan2(tur.x - k.x, tur.z - k.z);
      for (const h of G.world.champions()) { if (h === k) continue; const n = G.world.units.find(u => u.kind==='nexus' && u.team===h.team); if (n) { h.x = h.px = n.x; h.z = h.pz = n.z; h.path = []; } }
      const mx = (k.x + tur.x) / 2, mz = (k.z + tur.z) / 2;
      const d = Math.hypot(k.x - tur.x, k.z - tur.z);
      G.cam.locked = false; G.cam.dist = 2200; G.lookAt(mx, mz);
      return { ok: true, who: k.name, tur: tur.name, tx: tur.x, tz: tur.z, kx: k.x, kz: k.z, eye: k.ai.heraldEye, d: d };
    })()`);
    log.push('place outside range ' + JSON.stringify(placed)); flush();
    cap('持有先锋之眼，停在敌方外塔召唤距离外（仍挂 Constant_Buff）');
    const holdOutside = `(() => {
      if (!G || !G.world) return;
      const holder = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const tur = G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && (u.x+u.z)<22000)[0];
      if (holder && tur) { const mx = (holder.x + tur.x) / 2, mz = (holder.z + tur.z) / 2; G.cam.locked = false; G.cam.dist = 2000; G.lookAt(mx, mz); holder.path = []; holder.target = null; }
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) {
        if (h === holder) continue;
        const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.hp = h.maxHp; h.path = []; h.target = null;
      }
    })()`;
    for (let i = 0; i < 30 * 2; i++) {
      if (i === 20) await p.screenshot({ path: `${OUT}/screens/herald_eye_hold_tower.png` });
      await step(1, holdOutside);
    }
    await G(`(() => {
      const k = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const tur = G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable && (u.x+u.z) < 22000).sort((a,b)=> (a.x+a.z)-(b.x+b.z))[0]
        || G.world.units.find(u => u.kind==='turret' && u.team===200 && u.alive && u.targetable);
      if (!k || !tur) return;
      const ang = Math.atan2(k.x - tur.x, k.z - tur.z) || 1;
      const d = 1000;
      k.x = k.px = tur.x + Math.cos(ang)*d; k.z = k.pz = tur.z + Math.sin(ang)*d; k.path = []; k.target = null;
      const mx = (k.x + tur.x) / 2, mz = (k.z + tur.z) / 2;
      G.cam.locked = false; G.cam.dist = 2000; G.lookAt(mx, mz);
    })()`);
    cap('走进召唤距离，放出峡谷先锋');

    const holdHerald = `(() => {
      if (!G || !G.world) return;
      const hld = G.world.jungle.heralds.find(u => u.alive && u.team===100);
      const tur = hld && hld.ai && hld.ai.turret && hld.ai.turret.alive ? hld.ai.turret : G.world.units.filter(u => u.kind==='turret' && u.team===200 && u.alive && (u.x+u.z)<22000)[0];
      const look = hld || tur;
      if (hld && tur) { G.cam.locked = false; G.cam.dist = 2000; G.lookAt((hld.x+tur.x)/2, (hld.z+tur.z)/2); }
      else if (look) { G.cam.locked = false; G.cam.dist = 2000; G.lookAt(look.x, look.z); }
      const holder = G.world.champions().find(h => h.alive && h.ai.heraldEye > G.world.time);
      const home = (t) => { const n = G.world.units.find(u => u.kind==='nexus' && u.team===t); return n ? [n.x, n.z] : (t===100 ? [400, 400] : [14000, 14000]); };
      for (const h of G.world.champions()) {
        if (h === holder) { h.path = []; h.target = null; continue; }
        const [x,z] = home(h.team); h.x = h.px = x; h.z = h.pz = z; h.hp = h.maxHp; h.path = []; h.target = null;
      }
    })()`;
    let summoned = false, charged = false, summonAt = -1, chargeAt = -1;
    for (let i = 0; i < 30 * 16; i++) {
      const st = await G(`(() => {
        const J = G.world.jungle;
        const h = J.heralds.find(u => u.alive && u.team===100);
        const k = G.world.champions().find(ch => ch.alive && ch.ai.heraldEye > G.world.time);
        return { eye: !!(k && k.ai.heraldEye > G.world.time), herald: !!(h && h.alive), charged: !!(h && h.ai.charged), hx: h&&h.x, hz: h&&h.z, n: G.jfx ? G.jfx.count : -1, ev: (J.log.slice(-3).map(e=>e.ev)) };
      })()`);
      if (st.herald && !summoned) {
        summoned = true; summonAt = i;
        cap('放出峡谷先锋 · SRU_RiftHerald_Summon_Channel（推断：无引导窗，放出瞬间播放；持有光环同时结束）');
      }
      if (summoned && summonAt >= 0 && i === summonAt + 4) {
        await p.screenshot({ path: `${OUT}/screens/herald_eye_summon.png` });
      }
      if (st.charged && !charged) {
        charged = true; chargeAt = i;
        cap('先锋冲撞防御塔 · SledDash + SledImpact（SledBeam / SledAbsorb 同时播放，时点推断）');
      }
      if (charged && chargeAt >= 0 && i === chargeAt + 3) {
        await p.screenshot({ path: `${OUT}/screens/herald_eye_charge.png` });
      }
      await step(1, holdHerald);
      if (charged && i > chargeAt + 30 * 3) break;
    }
    const after = await G(info);
    log.push('after ' + JSON.stringify(after)); flush();
  });
}

await b.close();
flush();
console.log('done', OUT);
