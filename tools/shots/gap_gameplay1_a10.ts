// gameplay1 A10：播报员「塔 / 兵营 / 枢纽正在遭受攻击」检查（峡谷 + 大乱斗对照）。读 __announcer.log（播放日志，不出声也记）。
// 用法：PORT=4269 MAP=map11|map12 npx tsx tools/shots/gap_gameplay1_a10.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', MAP = process.env.MAP ?? 'map11';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/a_rest/a10'; mkdirSync(OUT, { recursive: true });
const S = await session('i16l', `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0&map=${MAP}&champ=Garen&blue=Garen,Ashe,Annie,Ezreal,Malphite&red=Darius,Ahri,Lux,Jinx,Yasuo&seed=1&sum=default&capture`);
const { G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
const run = async (n: number) => { for (let i = 0; i < n; i++) await G('(G.step(1/30), 0)'); };
await run(120);
const log0 = await G('window.__announcer.log.length'); const info: any = { MAP, log0 };
const hitS = (kind: string, team: number, src: string) => G(`(() => { const W = G.world; const u = W.units.find(u => u.kind === '${kind}' && u.team === ${team} && u.alive && u.sub !== 'shrine' && (u.targetable || '${kind}' !== 'turret')); const s = W.champions(${team === 100 ? 200 : 100}).find(c => c.def?.id === '${src}'); if (!u || !s) return 'none';
  // 外塔开局可选 → 真伤害；兵营 / 枢纽开局不可选（targetable 是推算值，不能强改）→ 往事件队列里放一条同形状的 damage 事件，只为走一遍播报员的判断（同一个 onEvent 入口）
  if (u.targetable) W.damage(s, u, 50, 'physical', true); else W.events.push({ t: 'damage', u, amount: 50, type: 'physical', src: s, atk: true, proc: false }); return u.name ?? u.sub; })()`);
const said = async () => G(`JSON.stringify(window.__announcer.log.slice(${log0}).map(x => x.name.replace('Play_vo_Announcer_Female1_', '')))`).then((s: string) => JSON.parse(s));
info.hit1 = await hitS('turret', 100, 'Darius'); await run(120); info.afterTurret1 = await said();
info.hit2 = await hitS('turret', 100, 'Darius'); await run(60); info.afterTurret2_within30s = await said(); // 同类 30 s 内不再报
info.hitEnemyTurret = await hitS('turret', 200, 'Garen'); await run(30); info.afterEnemyTurret = await said(); // 敌方塔被打：不报
info.hitInhib = await hitS('inhibitor', 100, 'Ahri'); await run(240); info.q1 = await G('window.__announcer.q.map(x => x.name)'); info.afterInhib = await said();
info.hitNexus = await hitS('nexus', 100, 'Jinx'); await run(240); info.q2 = await G('window.__announcer.q.map(x => x.name)'); info.afterNexus = await said();
await run(30 * 30); info.hit3 = await hitS('turret', 100, 'Darius'); await run(90); info.afterTurret3_after30s = await said();
info.missing = await G('[...window.__audio.missing].filter(s => /UnderAttack/.test(s))');
writeFileSync(`${OUT}/a10_${MAP}.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
