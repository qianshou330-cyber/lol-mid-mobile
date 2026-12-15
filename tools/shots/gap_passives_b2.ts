// 第 2 批被动录屏：易大师、赵信、劫、阿木木、艾希、布隆。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/2';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Ashe&blue=MasterYi,XinZhao,Zed,Amumu,Ashe&red=Garen,Annie,Braum,Lux,Darius';
const R = await open(q, '/tmp/gap_passives_b2_frames');
const { G } = R;
const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev = G.world.events.filter(e => e.t==='passive' || e.t==='damage' || e.t==='heal').slice(-8).map(e => {
      if (e.t==='passive') return { t:'passive', key:e.key, stacks:e.stacks, on:e.on, amount:e.amount, u:e.u?.def?.id, target:e.target?.def?.id };
      if (e.t==='damage') return { t:'damage', amt:+e.amount.toFixed(1), type:e.type, crit:!!e.crit, atk:!!e.atk, u:e.u?.def?.id, src:e.src?.def?.id };
      return { t:e.t, amt:+(e.amount||0).toFixed(1), u:e.u?.def?.id };
    });
    return { t:+G.world.time.toFixed(2), ev };
  })()`);
  log.push({ tag, ...s }); return s;
};

await G(`(() => { G.cam.locked=false; G.cam.dist=1300; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);
const midJs = `(() => { const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z); return i>=0?w.nav.center(i):[x,z]; })()`;

const scene = async (keep: [string, number][], ox: number[] = [-80, 80]) => {
  await G(`(() => {
    const w=G.world, mid=${midJs};
    const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
    const keep=${JSON.stringify(keep)};
    for (const u of w.units) if (u.kind==='champion') {
      const hit=keep.find(([id,team])=>u.def?.id===id && u.team===team);
      if (!hit) park(u, w.nexus[u.team].x, w.nexus[u.team].z);
    }
    keep.forEach(([id,team],i)=>{
      const u=w.units.find(x=>x.def?.id===id&&x.team===team);
      if (u) { park(u, mid[0]+${ox}[i]||0, mid[1]); u.hp=u.maxHp; u.armor=0; u.mr=0; }
    });
    G.lookAt(mid[0], mid[1]);
  })()`);
};

// 1 易大师
await scene([['MasterYi',100],['Garen',200]]);
R.cap('易大师：每第 4 次普攻额外打出 50% 攻击力', 3.2);
await R.hold(0.4);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='MasterYi'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200); t.hp=t.maxHp; t.armor=0; w.events.length=0; for (let i=0;i<4;i++) w.attackHit(u,t); })()`);
await rec('yi-4');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/01_masteryi_double.png`);

// 2 赵信
await scene([['XinZhao',100],['Garen',200]]);
R.cap('赵信：每第 3 次普攻附加 15% 攻击力伤害，并按最大生命回复', 3.2);
await R.hold(0.3);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='XinZhao'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200); t.hp=t.maxHp; t.armor=0; u.hp=u.maxHp*0.5; w.events.length=0; for (let i=0;i<3;i++) w.attackHit(u,t); })()`);
await rec('xin-3');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02_xinzhao_third.png`);

// 3 劫
await scene([['Zed',100],['Garen',200]]);
R.cap('劫：目标生命低于 50% 时，普攻附加 5% 最大生命魔法伤害（每目标 10 秒一次）', 3.4);
await R.hold(0.3);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='Zed'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200); t.armor=0; t.mr=0; t.hp=t.maxHp*0.4; w.events.length=0; w.attackHit(u,t); })()`);
await rec('zed-low');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/03_zed_contempt.png`);

// 4 阿木木
await scene([['Amumu',100],['Garen',200],['Lux',200]], [-90, 70, 140]);
R.cap('阿木木：普攻诅咒目标 3 秒，被诅咒目标受到的魔法伤害附带 10% 真实伤害', 3.6);
await R.hold(0.3);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='Amumu'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200); const lux=w.units.find(x=>x.def?.id==='Lux'&&x.team===200); t.hp=t.maxHp; t.armor=0; t.mr=0; w.events.length=0; w.attackHit(u,t); w.damage(lux,t,100,'magic',false); })()`);
await rec('amumu-curse');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/04_amumu_curse.png`);

// 5 艾希减速 + 增伤
await scene([['Ashe',100],['Annie',200]]);
R.cap('艾希：普攻减速。对被减速目标，伤害随暴击率提高（演示把暴击率设为 50%，伤害 ×1.5）', 4.0);
await R.hold(0.3);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='Ashe'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Annie'&&x.team===200); t.hp=t.maxHp; t.armor=0; u.critChance=0; w.events.length=0; w.attackHit(u,t); })()`);
await rec('ashe-frost');
await R.hold(0.8);
await R.snap(`${OUT}/keyframes/05_ashe_frost.png`);
await G(`(() => { const w=G.world; const u=w.units.find(x=>x.def?.id==='Ashe'&&x.team===100); const t=w.units.find(x=>x.def?.id==='Annie'&&x.team===200); u.critChance=0.5; if (w.crit) w.crit.roll=()=>null; w.events.length=0; w.attackHit(u,t); })()`);
await rec('ashe-bonus');
await R.hold(1.0);
await R.snap(`${OUT}/keyframes/06_ashe_bonus.png`);

// 6 布隆
await scene([['Braum',200],['MasterYi',100],['Darius',200]], [80, -80, 160]);
R.cap('布隆：普攻叠层，友军也能叠。4 层后晕眩并造成魔法伤害', 3.6);
await R.hold(0.3);
await G(`(() => { const w=G.world; const b=w.units.find(x=>x.def?.id==='Braum'&&x.team===200); const d=w.units.find(x=>x.def?.id==='Darius'&&x.team===200); const t=w.units.find(x=>x.def?.id==='MasterYi'&&x.team===100); t.hp=t.maxHp; t.armor=0; t.mr=0; w.events.length=0; w.attackHit(b,t); w.attackHit(d,t); w.attackHit(d,t); w.attackHit(d,t); })()`);
await rec('braum-stun');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/07_braum_stun.png`);

const r = await R.finish(`${OUT}/passives_b2.mp4`, true);
writeFileSync(`${OUT}/passives_b2.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
