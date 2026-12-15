// gap 头顶血条（原版贴图）录屏 + 关键帧：大乱斗（英雄 自己 / 友方 / 敌方、护盾段、小兵、塔、水晶、底部状态栏）+ 峡谷（小野怪、大野怪、河蟹、小龙、峡谷先锋、男爵、水晶）。
// 演示需要：把单位血量调低（满血的野怪 / 建筑原版不显示血条）、给玩家加一层护盾——只为演示，代码里不存在这段逻辑。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_healthbars.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './gap_lib';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/healthbars'; mkdirSync(`${OUT}/keyframes`, { recursive: true });
const log: any[] = [];
const SESS = process.argv[3] ?? 'ab'; // 分两段跑，避免单次超时
const unlock = (R: any) => R.G("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y' }))"); // 解锁镜头（Y），lookAt 才能移到别的单位
const pick = (cond: string) => `(() => { const P = G.player; return G.world.units.filter(u => u.alive && (${cond})).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; })()`;
async function show(R: any, cond: string, name: string, cap: string, hpPct = 0.62, sec = 1.6) {
  const ok = await R.G(`(() => { const u = ${pick(cond)}; if (!u) return null; if (u !== G.player) u.hp = u.maxHp * ${hpPct}; G.lookAt(u.x, u.z); return { kind: u.kind, sub: u.sub, name: u.name ?? null, hp: Math.round(u.hp), maxHp: Math.round(u.maxHp), team: u.team }; })()`);
  if (!ok) { log.push({ name, missing: cond }); console.log('缺', name); return; }
  R.cap(cap, sec); await R.hold(0.5); await R.snap(`${OUT}/keyframes/${name}.png`); log.push({ name, ...ok }); await R.hold(sec - 0.5);
}
// ---- 大乱斗 ----
if (SESS.includes('a')) {
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hb_a');
  const { G } = R;
  await G('G.ff(65)');
  for (let i = 0; i < 80; i++) { const d = await G(`(() => { const P = G.player, m = ${pick("u.kind === 'minion' && u.team !== G.player.team")}; if (!m) return 1e9; G.world.cmdMove(P, m.x, m.z); return Math.hypot(m.x - P.x, m.z - P.z); })()`); if (d < 700) break; await G('G.ff(0.25)'); }
  await G('G.world.cmdStop(G.player)');
  await G(`(() => { const P = G.player; P.hp = P.maxHp * 0.7; P.mp = P.maxMp * 0.55; })()`);
  await show(R, 'u === G.player', 'a01_champ_self', '自己：绿血条 + 等级块 Self + 名字（ChampBars）', 0.7, 2.2);
  await G(`(() => { const P = G.player; G.world.addBuff(P, { kind: 'shield', amount: 260, until: G.world.time + 6 }); })()`);
  await show(R, 'u === G.player', 'a02_champ_shield', '护盾段：ChampHP_AShieldBarTexture 接在血量后面', 0.7, 2.0);
  await unlock(R);
  // 演示：拍别的单位时让玩家走回己方水晶，免得站在兵线里被打死（底部状态栏那张要活着）
  await G(`(() => { const P = G.player, n = G.world.nexus[P.team]; G.world.cmdMove(P, n.x, n.z); })()`);
  await show(R, "u.kind === 'champion' && u.team === G.player.team && u !== G.player", 'a03_champ_ally', '友方英雄：蓝血条 + 等级块 Blue', 0.55);
  await show(R, "u.kind === 'champion' && u.team !== G.player.team", 'a04_champ_enemy', '敌方英雄：红血条 + 等级块 Red', 0.45);
  await show(R, "u.kind === 'minion' && u.team !== G.player.team", 'a05_minions', '小兵：FHBMinionSmall，贴图 × HudColorData 小兵队伍色', 0.6);
  await show(R, "u.kind === 'turret' && u.team !== G.player.team", 'a06_turret_enemy', '防御塔：FHBStructure（敌方色）', 0.7);
  await show(R, "u.kind === 'turret' && u.team === G.player.team", 'a07_turret_ally', '防御塔：FHBStructure（友方色）', 0.8);
  await show(R, "u.kind === 'nexus' && u.team !== G.player.team", 'a08_nexus', '水晶：FHBEpicStructure', 0.75);
  await G('G.world.cmdStop(G.player)'); await G(`(() => { const P = G.player; if (P.alive) { P.hp = P.maxHp * 0.7; P.mp = P.maxMp * 0.55; } return P.alive; })()`); await unlock(R); await G('G.lookAt(G.player.x, G.player.z)'); R.cap('底部状态栏：原版 PlayerResourceBars 血条 / 蓝条（clarity_hudatlas）', 1.6); await R.hold(0.5); await R.snap(`${OUT}/keyframes/a09_player_frame.png`); await R.hold(1.1);
  await R.finish('/tmp/gap_hb_a.mp4', false); await R.b.close();
}
// ---- 峡谷 ----
if (SESS.includes('b')) {
  const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1', '/tmp/gap_hb_b');
  const { G } = R;
  await G('G.ff(330)'); await unlock(R);
  await show(R, "u.kind === 'monster' && /mini/.test(u.sub)", 'b01_monster_small', '小野怪：FHBMinionSmall（野怪色未核实，先按敌方色）', 0.6);
  await show(R, "u.kind === 'monster' && /gromp|krug$|murkwolf$|razorbeak$|sru_red|sru_blue/.test(u.sub)", 'b02_monster_large', '大野怪：FHBMinionLarge', 0.6);
  await show(R, "u.kind === 'monster' && /crab/.test(u.sub)", 'b03_monster_crab', '河蟹：FHBObj', 0.6);
  await show(R, "u.kind === 'monster' && /dragon/.test(u.sub)", 'b04_epic_dragon', '小龙：FHBEpic', 0.7);
  await show(R, "u.kind === 'inhibitor' && u.team !== G.player.team", 'b05_inhibitor', '水晶枢纽（召唤水晶）：FHBStructure', 0.7);
  await show(R, "u.kind === 'nexus' && u.team !== G.player.team", 'b06_nexus', '峡谷水晶：FHBEpicStructure', 0.75);
  // 出生时间（地图 camps）：虚空幼虫 8:00（14:45 离开）/ 峡谷先锋 15:00（19:45 离开）/ 男爵 20:00
  await G('G.ff(150)');
  await show(R, "u.kind === 'monster' && /horde/.test(u.sub)", 'b07_obj_voidgrub', '虚空幼虫：FHBObj', 0.6);
  await G('G.ff(420)');
  await show(R, "u.kind === 'monster' && /riftherald/.test(u.sub)", 'b08_epic_herald', '峡谷先锋：FHBEpic', 0.7);
  await G('G.ff(300)');
  await show(R, "u.kind === 'monster' && /baron/.test(u.sub)", 'b09_epic_baron', '男爵：FHBEpic（buff 不显示在头顶血条上）', 0.7);
  await R.finish('/tmp/gap_hb_b.mp4', false); await R.b.close();
}
if (SESS === 'b') {
writeFileSync('/tmp/gap_hb_list.txt', "file '/tmp/gap_hb_a.mp4'\nfile '/tmp/gap_hb_b.mp4'\n");
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/tmp/gap_hb_list.txt', '-c', 'copy', `${OUT}/healthbars.mp4`]);
}
writeFileSync(`${OUT}/healthbars.log.${SESS}.json`, JSON.stringify(log, null, 1));
console.log('done', JSON.stringify(log));
process.exit(0);
