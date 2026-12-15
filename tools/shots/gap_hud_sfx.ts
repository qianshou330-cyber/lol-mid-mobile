// gap #3 局内界面音效录屏（带声）：镜头锁定/解锁、计分板、技能失败（冷却/法力不足/沉默）、技能加点、敌方塔锁定提示、血包拾取。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_hud_sfx.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud_sfx'; mkdirSync(OUT, { recursive: true });
const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1&t=95', '/tmp/gap_hud_frames');
const { G, p } = R;
// 玩家不动（由录屏脚本摆位），镜头锁在玩家身上
await G(`(() => { const P = G.player; P.controlled = true; G.world.cmdStop(P); G.cam.locked = true; return [P.x, P.z]; })()`);
await p.mouse.move(640, 300);
await R.hold(0.6);
const key = async (k: string, label: string, after = 1.2) => { R.cap(label, after + 0.2); await p.keyboard.press(k); await R.hold(after); };
await key('y', '按 Y：解锁镜头 → Play_sfx_hud_base_camera_unlock');
await key('y', '按 Y：锁定镜头 → Play_sfx_hud_base_camera_lock');
R.cap('按住 Tab：打开计分板 → Play_sfx_hud_base_Score_Open（银行里没有关闭事件）', 1.8);
await p.keyboard.down('Tab'); await R.hold(1.2); await p.keyboard.up('Tab'); await R.hold(0.6);
await G(`(() => { const s = G.player.spells[0]; s.cd = 6; s.maxCd = 6; })()`);
await key('q', 'Q 冷却中 → Play_sfx_hud_base_SpellFail_Cooldown');
await G(`(() => { const P = G.player; P.spells[0].cd = 0; P.mp = 0; })()`);
await key('q', 'Q 法力不足 → Play_sfx_hud_base_SpellFail_NoMana', 1.0);
await G(`(() => { const P = G.player; P.mp = P.maxMp; P.buffs.push({ kind: 'silence', until: G.world.time + 3, amount: 0 }); })()`);
await key('q', 'Q 被沉默 → Play_sfx_hud_base_SpellFail_Silence', 1.0);
await G(`(() => { const P = G.player; P.buffs = P.buffs.filter(b => b.kind !== 'silence'); })()`);
// 技能加点：给经验升一级（自动加点；手动加点见 gaps/manual_levelup）
R.cap('升级并给技能加点 → Play_sfx_levelup_levelup（原有）+ Play_sfx_hud_base_spell_levelup', 1.8);
await G(`(() => { const w = G.world, P = G.player; const req = w.rules.xpCurve.mExperienceRequiredPerLevel; w.addXp(P, req[P.level - 1] - P.xp + 1); })()`);
await R.hold(1.8);
// 敌方外塔锁定：把玩家放到红方外塔射程里（满血、不会死）
const tur = await G(`(() => { const w = G.world, P = G.player; const t = w.units.filter(u => u.kind === 'turret' && u.team !== P.team && u.alive && u.sub !== 'shrine').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
  const dx = P.x - t.x, dz = P.z - t.z, d = Math.hypot(dx, dz); const x = t.x + dx / d * 600, z = t.z + dz / d * 600; P.x = P.px = x; P.z = P.pz = z; w.cmdStop(P);
  for (const m of w.units) if (m.kind === 'minion' && m.alive && Math.hypot(m.x - t.x, m.z - t.z) < 1500) w.kill(m, null); return { id: t.id, x, z }; })()`);
R.cap('走进敌方防御塔射程、塔锁定玩家 → Play_sfx_hud_Turret_targetingwarning', 2.6);
await R.hold(2.6, `(() => { const P = G.player; P.hp = P.maxHp; P.x = P.px = ${tur.x}; P.z = P.pz = ${tur.z}; })()`);
// 血包：等它刷新再走上去
const rel = await G(`(() => { const w = G.world, P = G.player; const r = w.relics.map((r, i) => ({ r, i })).sort((a, b) => Math.hypot(a.r.x - P.x, a.r.z - P.z) - Math.hypot(b.r.x - P.x, b.r.z - P.z))[0];
  r.r.up = false; r.r.availableAt = w.time; const x = r.r.x + 300, z = r.r.z; P.x = P.px = x; P.z = P.pz = z; P.hp = P.maxHp * 0.5; w.cmdStop(P); return { x: r.r.x, z: r.r.z }; })()`);
await R.hold(0.8);
R.cap('拾取血包 → Play_sfx_OdinHealthPack_cast（misc_map12 银行）', 2.2);
await G(`G.world.cmdMove(G.player, ${rel.x}, ${rel.z})`);
await R.hold(2.2);
const r = await R.finish(`${OUT}/hud_sfx.mp4`);
writeFileSync(`${OUT}/hud_sfx.audiolog.json`, JSON.stringify(r, null, 1));
console.log('frames', r.frames, r.mix); console.log(r.audioLog.filter((e: any) => /\/(hud|misc_map12)\//.test(e.url)));
await R.b.close();
