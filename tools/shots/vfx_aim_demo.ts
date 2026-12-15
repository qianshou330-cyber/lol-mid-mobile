// gap vfx_aim 演示录屏：逐帧步进（G.step(1/30)）真实跑游戏渲染 + 截图，ffmpeg 合成 30fps。
// 用法：PORT=4269 OUT=目录 SEG=desk|phone npx tsx tools/shots/vfx_aim_demo.ts
// 施法全部走真实输入：桌面 = 键盘 Q/E/R 出指示器 + 鼠标移动瞄准 + 左键确认；手机 = CDP 触摸按住技能键拖动（touchHud → SpellTargeting）松手释放。
// 摆拍（只用调试入口，录屏专用，不是游戏代码）：英雄坐标 / 技能等级 / 蓝量、锁血（玩家 ≥ 50%，敌人 ≥ 35%），升级用 W.addXp，治疗用 W.restoreEvt（与技能治疗同一个事件）。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { openGame } from './vfx_aim_lib';
const PORT = process.env.PORT ?? '4269', OUT = process.env.OUT ?? '/tmp/vfx_aim_demo', SEG = process.env.SEG ?? 'desk', Q = process.env.Q ?? '';
const DIR = `${OUT}/${SEG}`; rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
const phone = SEG === 'phone';
const url = `http://127.0.0.1:${PORT}/game.html?map=map11&champ=Lux&blue=Lux,Garen,LeeSin,Jinx,Braum&red=Darius,XinZhao,Ahri,Caitlyn,Soraka&seed=1&capture${phone ? '&touch=1' : '&touch=0'}${Q}`;
const S = await openGame(url, phone ? { mobile: true, dpr: 1.5 } : {}); const { p, G, cdp } = S;
await G('G.ff(3)');
const CX = 7000, CZ = 7000;
await G(`(() => { const W = G.world, P = G.player; G.fog(false);
  for (const u of W.units) if (!u.isStructure && u.alive && u.kind === 'champion') { const b = u.team === 100 ? 600 : 14000; u.x = u.px = b; u.z = u.pz = b; u.path = []; u.dest = null; }
  P.x = P.px = ${CX}; P.z = P.pz = ${CZ}; P.level = 11; P.spells.forEach((s, i) => { s.rank = i === 3 ? 2 : 4; s.cd = 0; }); P.mp = P.maxMp = 3000;
  const es = W.units.filter(u => u.kind === 'champion' && u.team !== P.team).slice(0, 3); es.forEach((e, i) => { e.x = e.px = ${CX} + 700 + i * 170; e.z = e.pz = ${CZ} + 320 - i * 230; e.path = []; e.dest = null; e.hp = e.maxHp; });
  const al = W.units.filter(u => u.kind === 'champion' && u.team === P.team && u !== P).slice(0, 2); al.forEach((a, i) => { a.x = a.px = ${CX} + 150; a.z = a.pz = ${CZ} - 260 - i * 200; a.path = []; a.dest = null; });
  const anchor = [...es, ...al].map(u => [u, u.x, u.z]);
  window.__demoHold = () => { if (P.hp < P.maxHp * 0.5) P.hp = P.maxHp; P.mp = 3000; for (const e of W.units) if (e.kind === 'champion' && e.team !== P.team && e.alive && e.hp < e.maxHp * 0.35) e.hp = e.maxHp * 0.8;
    for (const [u, ax, az] of anchor) { if (!u.alive || u.dash) continue; if (Math.hypot(u.x - ax, u.z - az) > 60) { u.x = u.px = ax; u.z = u.pz = az; } u.path = []; u.dest = null; } };
  G.cam.locked = false; G.cam.dist = ${phone ? 1500 : 1650}; G.lookAt(${CX + 380}, ${CZ + 60}); G.speed(1); return 0; })()`);
await p.evaluate(`(() => { const d = document.createElement('div'); d.id = 'demoCap'; d.style.cssText = 'position:fixed;left:50%;top:${phone ? 46 : 58}px;transform:translateX(-50%);z-index:99999;padding:${phone ? '4px 12px' : '7px 18px'};border-radius:8px;background:rgba(5,12,24,.72);border:1px solid rgba(200,170,110,.7);color:#f0e6d2;font:600 ${phone ? 15 : 22}px "Noto Sans CJK SC","Noto Serif CJK SC",sans-serif;letter-spacing:1px;pointer-events:none;white-space:nowrap'; document.body.appendChild(d); })()`);
const cap = (t: string) => p.evaluate(`document.getElementById('demoCap').textContent = ${JSON.stringify(t)}`);
let fno = 0; const log: any[] = [];
const frame = async (n = 1) => { for (let i = 0; i < n; i++) { await G('(window.__demoHold(), G.step(1/30), 0)'); await p.screenshot({ path: `${DIR}/f${String(fno++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 93 }); } };
const scr = async (x: number, z: number) => (await G(`G.worldToScreen(${x}, ${z}, 0)`)) as { x: number; y: number };
const enemy = async (i: number) => (await G(`(() => { const P = G.player; const es = G.world.units.filter(u => u.kind === 'champion' && u.team !== P.team && u.alive).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); const e = es[Math.min(${i}, es.length - 1)]; return e ? [e.x, e.z] : [${CX + 700}, ${CZ}]; })()`)) as [number, number];
const pl = async () => (await G('[G.player.x, G.player.z]')) as [number, number];
const note = async (k: string) => log.push({ k, f: fno, t: +(fno / 30).toFixed(2), last: await G('window.__gap7.tgt.last'), fx: await G('(() => { const v = G.vfxAim(); return v.fx ? v.fx.active() : null; })()') });

if (!phone) {
  await cap('峡谷 · 技能瞄准指示器 + 战斗特效升级（GLSL / Effekseer）'); await frame(30);
  // ① 直线技能箭头（拉克丝 Q）：鼠标扫一段弧再确认
  await cap('① 直线技能箭头指示器（拉克丝 Q：宽度 / 射程按原版 targeter）');
  let [px, pz] = await pl(); let e = await enemy(0);
  let s = await scr(px + 500, pz - 500); await p.mouse.move(s.x, s.y); await p.keyboard.press('q');
  for (let i = 0; i <= 50; i++) { const a = -0.9 + (Math.atan2(e[1] - pz, e[0] - px) + 0.9) * (i / 50); s = await scr(px + Math.cos(a) * 700, pz + Math.sin(a) * 700); await p.mouse.move(s.x, s.y); await frame(); }
  await note('q_aim'); await cap('② 弹道丝带拖尾 → 爆发受击球 + 地面裂痕 + Effekseer 斩击');
  await p.mouse.click(s.x, s.y); await frame(40); await note('q_hit');
  // ③ AoE 圈 + 最大施法距离圈（拉克丝 E）
  await cap('③ 圆形 AoE 范围圈 + 最大施法距离圈（拉克丝 E）');
  [px, pz] = await pl(); e = await enemy(1);
  s = await scr(px + 300, pz - 200); await p.mouse.move(s.x, s.y); await p.keyboard.press('e');
  for (let i = 0; i <= 50; i++) { const k = i / 50; const tx = px + 300 + (e[0] - px - 300) * k, tz = pz - 200 + (e[1] - pz + 200) * k + Math.sin(k * Math.PI) * 140; s = await scr(tx, tz); await p.mouse.move(s.x, s.y); await frame(); }
  await note('e_aim'); await p.mouse.click(s.x, s.y); await frame(22); await p.keyboard.press('e'); await frame(28); await note('e_hit');
  // ④ 光束大招（拉克丝 R）
  await cap('④ 光束大招：蓄力核心 → 三层光鞘 + 冲击环 + 屏震 / 受击高光');
  [px, pz] = await pl(); e = await enemy(0);
  s = await scr(px + 600, pz + 400); await p.mouse.move(s.x, s.y); await p.keyboard.press('r');
  for (let i = 0; i <= 30; i++) { const a0 = Math.atan2(400, 600), a1 = Math.atan2(e[1] - pz, e[0] - px); const a = a0 + (a1 - a0) * (i / 30); s = await scr(px + Math.cos(a) * 900, pz + Math.sin(a) * 900); await p.mouse.move(s.x, s.y); await frame(); }
  await note('r_aim'); await p.mouse.click(s.x, s.y); await frame(14); await note('r_charge'); await frame(22); await note('r_fire'); await frame(30); await note('r_after');
  // ⑤ 普攻受击（Effekseer）+ 升级光环 + 治疗魔法阵
  await cap('⑤ Effekseer：普攻受击火花 / 升级光环 / 治疗魔法阵');
  e = await enemy(0); s = await scr(e[0], e[1]); await p.mouse.click(s.x, s.y + 0, { button: 'right' }); await frame(40);
  await p.keyboard.press('s'); await G('(() => { const P = G.player; G.cam.dist = 1300; G.lookAt(P.x + 150, P.z + 80); return 0; })()'); await frame(4);
  await G('(() => { const W = G.world, P = G.player; P.hp = P.maxHp * 0.6; const h0 = P.hp; P.hp = Math.min(P.maxHp, P.hp + 350); W.restoreEvt(P, h0, P, "spell"); return 0; })()'); await frame(24); await note('heal');
  await G('(() => { const W = G.world, P = G.player; const req = W.rules.xpCurve.mExperienceRequiredPerLevel; W.addXp(P, Math.max(1, req[P.level - 1] - P.xp + 5)); return P.level; })()'); await frame(62); await note('levelup');
  await G(`(() => { G.cam.dist = 1650; G.lookAt(${CX + 380}, ${CZ + 60}); return 0; })()`);
  // ⑥ 拉远：峡谷团战
  await cap('⑥ 峡谷团战画面（特效全部只读模拟事件，不改逻辑）');
  await G(`(() => { G.cam.dist = 2300; return 0; })()`);
  e = await enemy(1); s = await scr(e[0], e[1]); await p.mouse.click(s.x, s.y, { button: 'right' });
  for (let i = 0; i < 70; i++) { if (i === 20) { const [qx, qz] = await pl(); const ee = await enemy(0); const ss = await scr(ee[0], ee[1]); await p.mouse.move(ss.x, ss.y); await p.keyboard.press('q'); await frame(); await p.mouse.click(ss.x, ss.y); void qx; void qz; } await frame(); }
  await note('end');
} else {
  // 手机：按住技能键拖动 → 实时指示器 → 松手释放
  await cap('手机端：按住技能键拖动瞄准，松手释放（852×393）'); await frame(12);
  const btn = async (slot: string) => (await p.evaluate(`(() => { const b = document.querySelector('.tc-skill[data-slot="${slot}"]'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`)) as [number, number] | null;
  const touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] } as any);
  for (const [slot, dx0, dy0, dx1, dy1] of [['Q', 10, -70, 75, -45], ['E', 60, -20, 30, -75]] as [string, number, number, number, number][]) {
    const b = await btn(slot); if (!b) { log.push({ k: 'noBtn', slot }); continue; }
    await touch('touchStart', b[0], b[1]); await frame(2);
    for (let i = 0; i <= 36; i++) { const k = i / 36; await touch('touchMove', b[0] + dx0 + (dx1 - dx0) * k, b[1] + dy0 + (dy1 - dy0) * k); await frame(); }
    await note(`phone_${slot}_aim`); await touch('touchEnd'); await frame(30); await note(`phone_${slot}_cast`);
  }
}
writeFileSync(`${OUT}/${SEG}_log.json`, JSON.stringify({ url, frames: fno, log, errors: S.errors.slice(0, 40), efk: await G('(() => { const v = G.vfxAim(); return v.efk ? v.efk.info() : null; })()'), info: await G('G.info()') }, null, 1));
console.log('frames', fno, 'errors', S.errors.length);
await S.b.close(); process.exit(0);
