// 第 1 批被动录屏：盖伦坚韧、墨菲特花岗岩护盾、亚索剑意护盾、瑟庄妮冰霜护甲、索拉卡拯救、薇恩暗夜猎手。
// 用法：npx vite --config .gap_assets/vite.gap.config.mjs & npx tsx tools/shots/gap_passives_b1.ts [输出目录]
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/1';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Garen&blue=Garen,Malphite,Yasuo,Soraka,Vayne&red=Sejuani,Annie,Ashe,Ezreal,Darius';
const R = await open(q, '/tmp/gap_passives_b1_frames');
const { G } = R;

await G(`(() => {
  const w = G.world; G.cam.locked = false; G.cam.dist = 1300;
  for (const u of w.units) if (u.kind === 'champion') { u.controlled = true; w.cmdStop(u); }
})()`);

const midOf = `(() => { const w = G.world; const a = w.nexus[100], b = w.nexus[200]; const x = (a.x+b.x)/2, z = (a.z+b.z)/2; const i = w.nav.nearestWalkable(x,z); return i>=0 ? w.nav.center(i) : [x,z]; })()`;

const place = async (id: string, team: number, ox: number, oz: number) => {
  return G(`(() => {
    const w = G.world; const mid = ${midOf};
    const u = w.units.find(x => x.kind==='champion' && x.def?.id==='${id}' && x.team===${team});
    if (!u) return null;
    const i = w.nav.nearestWalkable(mid[0]+${ox}, mid[1]+${oz});
    const [x,z] = i>=0 ? w.nav.center(i) : [mid[0]+${ox}, mid[1]+${oz}];
    u.x=u.px=x; u.z=u.pz=z; u.alive=true; if (u.hp<=0) u.hp=u.maxHp; w.cmdStop(u);
    G.cam.locked = false; G.lookAt(x, z);
    return { id: u.def.id, x, z, hp:u.hp, maxHp:u.maxHp };
  })()`);
};

const parkOthers = async (keep: string[]) => {
  await G(`(() => {
    const w = G.world; const n100 = w.nexus[100], n200 = w.nexus[200];
    const keep = ${JSON.stringify(keep)};
    for (const u of w.units) {
      if (u.kind!=='champion') continue;
      if (keep.includes(u.def.id)) continue;
      const n = u.team===100 ? n100 : n200;
      u.x=u.px=n.x; u.z=u.pz=n.z; w.cmdStop(u);
    }
  })()`);
};

const log: any[] = [];
const snapshot = async (tag: string) => {
  const s = await G(`(() => {
    const w = G.world;
    const sh = (u, who) => (u?.buffs??[]).filter(b => b.kind==='shield' && b.data?.passive===who).reduce((s,b)=>s+b.amount,0);
    const rows = {};
    for (const u of w.units) if (u.kind==='champion') {
      rows[u.def.id] = { team:u.team, hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), ms:+u.moveSpeed.toFixed(1),
        flatMs:u.flatMs, bonusArmor:u.bonusArmor, bonusMr:u.bonusMr,
        shieldM:+sh(u,'Malphite').toFixed(1), shieldY:+sh(u,'Yasuo').toFixed(1),
        yasuoFlow: w.passives?.yasuo?.get(u.id)?.flow ?? null,
        sejuOn: w.passives?.seju?.get(u.id)?.on ?? null,
        garenOn: w.passives?.garen?.get(u.id)?.on ?? null };
    }
    return { t:+w.time.toFixed(2), rows };
  })()`);
  log.push({ tag, ...s });
  return s;
};

// ---- 盖伦 ----
await parkOthers(['Garen']);
await place('Garen', 100, 0, 0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Garen' && x.team===100); u.hp=u.maxHp*0.45; u.hpRegen=0; G.lookAt(u.x,u.z); })()`);
await snapshot('garen-start');
R.cap('盖伦 坚韧：8 秒内未受到伤害后，每秒回复最大生命（1 级 1.5%）', 3.0);
await R.hold(0.8);
await R.snap(`${OUT}/keyframes/01_garen_before.png`);
await G('G.ff(8.2)');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Garen' && x.team===100); G.lookAt(u.x,u.z); })()`);
R.cap('计时结束，生命开始跳回复（绿字，底部血条上涨）', 2.6);
await R.hold(3.4);
await R.snap(`${OUT}/keyframes/02_garen_regen.png`);
await snapshot('garen-regen');

// ---- 墨菲特 ----
await parkOthers(['Malphite']);
await place('Malphite', 100, 0, 0);
R.cap('墨菲特 花岗岩护盾：开局即有 10% 最大生命的护盾（头顶血条外侧）', 2.8);
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/03_malphite_shield.png`);
await snapshot('malph-full');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Malphite' && x.team===100); const e = G.world.units.find(x => x.def?.id==='Annie' && x.team===200); e.x=u.x+160; e.z=u.z; G.world.damage(e, u, 240, 'magic', false); G.lookAt(u.x,u.z); })()`);
R.cap('受到伤害后护盾被削，刷新计时开始（1 级 8 秒）', 2.4);
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/04_malphite_hit.png`);
await snapshot('malph-hit');
await G('G.ff(8.2)');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Malphite' && x.team===100); G.lookAt(u.x,u.z); })()`);
R.cap('8 秒未再受伤，护盾重置为满', 2.4);
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/05_malphite_refresh.png`);
await snapshot('malph-refresh');

// ---- 亚索 ----
await parkOthers(['Yasuo', 'Annie']);
await place('Yasuo', 100, 0, 0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Yasuo' && x.team===100); const st = G.world.passives.yasuo.get(u.id) || (G.world.passives.yasuo.set(u.id,{flow:0,ready:false,shieldOn:false}), G.world.passives.yasuo.get(u.id)); st.flow=100; st.ready=true; G.lookAt(u.x,u.z); })()`);
R.cap('亚索 浪客之道：剑意已满（移动积攒），受到英雄伤害时触发护盾', 2.6);
await R.hold(1.0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Yasuo' && x.team===100); const e = G.world.units.find(x => x.def?.id==='Annie' && x.team===200); e.x=u.x+150; e.z=u.z; e.alive=true; G.world.damage(e, u, 80, 'magic', false); G.lookAt(u.x,u.z); })()`);
R.cap('被英雄打中后触发护盾（持续 1 秒，数值按等级 125→600）', 2.6);
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/06_yasuo_shield.png`);
await snapshot('yasuo-shield');

// ---- 瑟庄妮 ----
await parkOthers(['Sejuani']);
await place('Sejuani', 200, 0, 0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Sejuani' && x.team===200); const st = G.world.passives.seju.get(u.id); if (st) { st.lastCombat = G.world.time - 13; st.lingerUntil = 0; } G.lookAt(u.x,u.z); })()`);
await G('G.ff(0.25)');
R.cap('瑟庄妮 北地之怒：脱战 12 秒后获得冰霜护甲（+10 护甲/魔抗，免疫减速）', 3.0);
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/07_sejuani_frost.png`);
await snapshot('seju-frost');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Sejuani' && x.team===200); const e = G.world.units.find(x => x.def?.id==='Garen' && x.team===100); e.x=u.x-160; e.z=u.z; e.alive=true; G.world.damage(e, u, 70, 'physical', false); G.lookAt(u.x,u.z); })()`);
R.cap('受伤后护甲再保留 3 秒，然后消失', 2.6);
await R.hold(1.0);
await snapshot('seju-linger');
await G('G.ff(3.15)');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Sejuani' && x.team===200); G.lookAt(u.x,u.z); })()`);
await R.hold(0.8);
await R.snap(`${OUT}/keyframes/08_sejuani_dropped.png`);
await snapshot('seju-dropped');
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Sejuani' && x.team===200); const e = G.world.units.find(x => x.def?.id==='Garen' && x.team===100); e.alive=true; e.hp=e.maxHp; e.x=u.x-140; e.z=u.z; G.world.addBuff(e, { kind:'stun', amount:0, until:G.world.time+2, src:u }); const hp0=e.hp; G.world.damage(u, e, 10, 'physical', true); G.lookAt(u.x,u.z); return { hp0, hp:e.hp, ev: G.world.events.filter(x=>x.t==='passive'&&x.key==='Sejuani.shatter').length }; })()`).then((r: any) => { log.push({ tag: 'seju-shatter-raw', r }); });
R.cap('对晕眩的敌人造成伤害会击碎冰冻，附加 10% 最大生命魔法伤害', 2.8);
await R.hold(1.8);
await R.snap(`${OUT}/keyframes/09_sejuani_shatter.png`);
await snapshot('seju-shatter');

// ---- 索拉卡 ----
await parkOthers(['Soraka', 'Garen']);
await place('Garen', 100, 280, 0);
await place('Soraka', 100, -280, 0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Soraka' && x.team===100); const a = G.world.units.find(x => x.def?.id==='Garen' && x.team===100); a.hp=a.maxHp*0.25; a.alive=true; G.world.cmdStop(a); G.world.cmdMove(u, a.x, a.z); G.lookAt((u.x+a.x)/2, (u.z+a.z)/2); })()`);
R.cap('索拉卡 拯救：朝 2500 范围内生命低于 40% 的友军移动时，移速 +90%', 3.0);
await R.hold(2.4);
await R.snap(`${OUT}/keyframes/10_soraka_salvation.png`);
await snapshot('soraka');

// ---- 薇恩 ----
await parkOthers(['Vayne', 'Annie']);
await place('Annie', 200, 320, 0);
await place('Vayne', 100, -320, 0);
await G(`(() => { const u = G.world.units.find(x => x.def?.id==='Vayne' && x.team===100); const e = G.world.units.find(x => x.def?.id==='Annie' && x.team===200); e.alive=true; e.hp=e.maxHp; G.world.cmdStop(e); G.world.cmdMove(u, e.x, e.z); G.lookAt((u.x+e.x)/2, (u.z+e.z)/2); })()`);
R.cap('薇恩 暗夜猎手：朝 2000 范围内可见敌方英雄移动时，移速 +30', 3.0);
await R.hold(2.4);
await R.snap(`${OUT}/keyframes/11_vayne_hunter.png`);
await snapshot('vayne');

const r = await R.finish(`${OUT}/passives_b1.mp4`, true);
writeFileSync(`${OUT}/passives_b1.log.json`, JSON.stringify({ log, frames: r.frames, mix: r.mix }, null, 1));
await R.b.close();
console.log('done frames', r.frames, 'log tags', log.map(x => x.tag));
