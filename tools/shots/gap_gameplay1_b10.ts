// gameplay1 B10：技能完整性 改前 / 改后截图（iPhone 16 横屏 852×393）。
// 用法：PORT=4268|4269 TAG=before|after SCENE=<名> [OUT=<目录>] npx tsx tools/shots/gap_gameplay1_b10.ts
// 布景只改坐标 / 血蓝 / 技能等级（调试入口，不是游戏代码）；施法全部走指令队列（M.queue.submit 'cast'，与触控 / 键盘同一条路）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { session, sleep } from './rift_flow_lib';
const PORT = process.env.PORT ?? '4269', TAG = process.env.TAG ?? 'after', SCENE = process.env.SCENE ?? 'caitlyn';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/gameplay1/compare'; mkdirSync(OUT, { recursive: true });
type Cast = { slot: 'Q' | 'W' | 'E' | 'R'; dx?: number; dz?: number; at?: 'dummy'; wait: number; shot?: string; dAt?: [number, number] }; // dAt：这次施法后把假人挪到新偏移（莫甘娜拴绳）
type Scene = { map: 'map11' | 'map12'; champ: string; blue: string; red: string; ranks: number[]; along: number; dummy?: string; dummyAt?: [number, number]; casts: Cast[]; keepHp?: boolean };
const RIFT_B = 'blue=Caitlyn,MasterYi,Zed,Jinx,Braum&red=Malphite,XinZhao,Ahri,Darius,Soraka';
const SC: Record<string, Scene> = {
  caitlyn: { map: 'map11', champ: 'Caitlyn', blue: 'Caitlyn,MasterYi,Zed,Jinx,Braum', red: 'Malphite,XinZhao,Ahri,Darius,Soraka', ranks: [1, 1, 0, 0], along: 0.42,
    casts: [{ slot: 'W', dx: 250, dz: -150, wait: 18 }, { slot: 'W', dx: 330, dz: 0, wait: 18 }, { slot: 'W', dx: 250, dz: 150, wait: 18 }, { slot: 'W', dx: 150, dz: 260, wait: 40, shot: 'traps' }] },
  teemo: { map: 'map12', champ: 'Teemo', blue: 'Teemo,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [1, 1, 1, 1], along: 0.45,
    casts: [{ slot: 'R', dx: 300, dz: -200, wait: 12 }, { slot: 'R', dx: 380, dz: 0, wait: 12 }, { slot: 'R', dx: 300, dz: 200, wait: 45, shot: 'mushrooms' }] },
  amumu: { map: 'map12', champ: 'Amumu', blue: 'Amumu,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [1, 0, 0, 0], along: 0.45, dummy: 'Annie', dummyAt: [600, 0],
    casts: [{ slot: 'Q', at: 'dummy', wait: 110 }, { slot: 'Q', at: 'dummy', wait: 110 }, { slot: 'Q', at: 'dummy', wait: 14, shot: 'third_q' }] },
  ahri: { map: 'map11', champ: 'Ahri', blue: 'Ahri,MasterYi,Zed,Jinx,Braum', red: 'Malphite,XinZhao,Caitlyn,Darius,Soraka', ranks: [1, 0, 0, 1], along: 0.42,
    casts: [{ slot: 'R', dx: 450, dz: 0, wait: 40 }, { slot: 'R', dx: 0, dz: 450, wait: 40 }, { slot: 'R', dx: -450, dz: 0, wait: 30, shot: 'r3' }] },
  ahriq: { map: 'map11', champ: 'Ahri', blue: 'Ahri,MasterYi,Zed,Jinx,Braum', red: 'Malphite,XinZhao,Caitlyn,Darius,Soraka', ranks: [1, 0, 0, 0], along: 0.42, dummy: 'Caitlyn', dummyAt: [450, 0],
    casts: [{ slot: 'Q', at: 'dummy', wait: 31, shot: 'q_return' }, { slot: 'E', dx: 0, dz: 0, wait: 30 }] },
  yasuo: { map: 'map12', champ: 'Yasuo', blue: 'Yasuo,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [1, 0, 0, 0], along: 0.45, dummy: 'Annie', dummyAt: [300, 0],
    casts: [{ slot: 'Q', at: 'dummy', wait: 130 }, { slot: 'Q', at: 'dummy', wait: 130 }, { slot: 'Q', at: 'dummy', wait: 12, shot: 'third_q' }] },
  ashe: { map: 'map12', champ: 'Ashe', blue: 'Ashe,Teemo,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [1, 0, 0, 0], along: 0.45,
    casts: [{ slot: 'Q', dx: 300, dz: 0, wait: 20, shot: 'q_no_focus' }] },
  yi: { map: 'map11', champ: 'MasterYi', blue: 'MasterYi,Caitlyn,Zed,Jinx,Braum', red: 'Malphite,XinZhao,Ahri,Darius,Soraka', ranks: [1, 0, 0, 0], along: 0.42, dummy: 'Darius', dummyAt: [350, 0],
    casts: [{ slot: 'Q', at: 'dummy', wait: 22, shot: 'alpha' }] },
  lee: { map: 'map12', champ: 'LeeSin', blue: 'LeeSin,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [1, 0, 0, 0], along: 0.45, dummy: 'Annie', dummyAt: [700, 0],
    casts: [{ slot: 'Q', at: 'dummy', wait: 30 }, { slot: 'Q', at: 'dummy', wait: 16, shot: 'q2' }] },
  sejuani: { map: 'map12', champ: 'Sejuani', blue: 'Sejuani,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [0, 1, 0, 0], along: 0.45, dummy: 'Annie', dummyAt: [300, 0], keepHp: true,
    casts: [{ slot: 'W', at: 'dummy', wait: 26, shot: 'second_lash' }, { slot: 'E', dx: 0, dz: 0, wait: 20 }] },
  xin: { map: 'map11', champ: 'XinZhao', blue: 'XinZhao,MasterYi,Zed,Jinx,Braum', red: 'Malphite,Darius,Ahri,Caitlyn,Soraka', ranks: [0, 1, 0, 0], along: 0.42, dummy: 'Caitlyn', dummyAt: [300, 0],
    casts: [{ slot: 'W', at: 'dummy', wait: 8, shot: 'slash' }] },
  morgana: { map: 'map12', champ: 'Morgana', blue: 'Morgana,Ashe,Ezreal,Darius,Malphite', red: 'Annie,Ashe,Ezreal,Darius,Malphite', ranks: [0, 0, 0, 1], along: 0.45, dummy: 'Annie', dummyAt: [400, 0],
    casts: [{ slot: 'R', dx: 0, dz: 0, wait: 115, dAt: [900, 0], shot: 'tether' }] },
};
void RIFT_B;
const S0 = SC[SCENE]; if (!S0) throw new Error('unknown scene ' + SCENE);
let OFF: [number, number] = S0.dummyAt ?? [0, 0];
const url = `http://127.0.0.1:${PORT}/game.html?touch=1&s3tc=0${S0.map === 'map11' ? '&map=map11' : ''}&champ=${S0.champ}&blue=${S0.blue}&red=${S0.red}&seed=1&sum=default&capture`;
const S = await session('i16l', url); const { p, G } = S;
for (let i = 0; i < 4000; i++) { const ph = await G('(G.step(1/30), G.state.phase)'); if (ph === 'game') break; await sleep(100); }
for (let i = 0; i < 12; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(250); }
await G('G.ff(8)');
// 布景：玩家放到己方水晶→敌方水晶连线的 along 处；技能等级 / 蓝量直接设（只为截图）
await G(`(() => { const W = G.world, P = G.player; const a = W.nexus[100], b = W.nexus[200]; const t = ${S0.along}; P.x = a.x + (b.x - a.x) * t; P.z = a.z + (b.z - a.z) * t; P.path = []; P.dest = null;
  [${S0.ranks.join(',')}].forEach((r, i) => { P.spells[i].rank = Math.max(P.spells[i].rank, r); P.spells[i].cd = 0; }); P.maxMp = Math.max(P.maxMp, 2000); P.mp = P.maxMp; ${S0.keepHp ? '' : 'P.hp = P.maxHp = 99999;'} return 1; })()`);
const dummyPos = `(() => { const W = G.world, P = G.player; const D = W.champions(200).find(c => c.def?.id === '${S0.dummy ?? ''}'); if (!D) return null; D.x = P.x + ${S0.dummyAt?.[0] ?? 0}; D.z = P.z + ${S0.dummyAt?.[1] ?? 0}; D.path = []; D.dest = null; D.target = null; D.hp = D.maxHp = 99999; window.__D = D; return [D.x, D.z, D.id]; })()`;
const run = async (n: number) => { for (let i = 0; i < n; i++) { if (S0.dummy) await G(`(() => { const D = window.__D, P = G.player; if (D) { D.x = P.x + ${OFF[0]}; D.z = P.z + ${OFF[1]}; D.path = []; D.dest = null; D.target = null; } return 0; })()`); await G('(G.step(1/30), 0)'); } };
await run(2); if (S0.dummy) await G(dummyPos); await run(6);
const log: any[] = [];
for (const c of S0.casts) {
  if (S0.dummy) await G(dummyPos);
  const r = await G(`(() => { const M = G.match, P = G.player, W = G.world; const D = window.__D; const i = 'QWER'.indexOf('${c.slot}');
    const x = ${c.at === 'dummy' ? 'D.x' : `P.x + ${c.dx ?? 0}`}, z = ${c.at === 'dummy' ? 'D.z' : `P.z + ${c.dz ?? 0}`};
    const res = M.queue.submit(M.seatOf(P), 'cast', { slot: '${c.slot}', x: Math.round(x), z: Math.round(z), target: ${c.at === 'dummy' ? 'D.id' : 'null'} });
    const s = P.spells[i]; return { t: +W.time.toFixed(2), slot: '${c.slot}', res: res ?? null, cd: +s.cd.toFixed(2), ammo: s.ammo ?? null, maxAmmo: s.maxAmmo ?? null, stk: s.stk ?? null, hp: Math.round(P.hp), mp: Math.round(P.mp) }; })()`);
  log.push(r); if (c.dAt) { await run(Math.round(c.wait * 0.3)); OFF = c.dAt; await run(c.wait - Math.round(c.wait * 0.3)); } else await run(c.wait);
  if (c.shot) { await p.screenshot({ timeout: 180000, path: `${OUT}/b10_${SCENE}_${TAG}_${c.shot}.png` }); }
}
const after = await G(`(() => { const P = G.player, D = window.__D; return { spells: P.spells.map(s => ({ rank: s.rank, cd: +s.cd.toFixed(2), ammo: s.ammo ?? null, maxAmmo: s.maxAmmo ?? null })), traps: P.traps ? Object.fromEntries(Object.entries(P.traps).map(([k, v]) => [k, (v || []).filter(x => !x.fired).length])) : null, dummyHp: D ? Math.round(D.hp) : null, dummyBuffs: D ? D.buffs.filter(b => b.until > G.world.time).map(b => b.kind) : null, dummyMax: D ? D.maxHp : null }; })()`);
writeFileSync(`${OUT}/b10_${SCENE}_${TAG}_info.json`, JSON.stringify({ port: PORT, tag: TAG, scene: SCENE, url, casts: log, after }, null, 1));
console.log(JSON.stringify({ casts: log, after }));
await S.e.ctx.browser()?.close().catch(() => {}); process.exit(0);
