// 第 3 批被动录屏：安妮、伊泽瑞尔、拉克丝、莫甘娜、卢锡安、李青。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/3';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Ezreal,Lux,Morgana,Lucian&red=LeeSin,Garen,Ashe,Darius,Malphite';
const R = await open(q, '/tmp/gap_passives_b3_frames');
const { G } = R;
const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev = G.world.events.filter(e => e.t==='passive' || e.t==='damage' || e.t==='heal').slice(-10).map(e => {
      if (e.t==='passive') return { t:'passive', key:e.key, stacks:e.stacks, on:e.on, amount:e.amount, u:e.u?.def?.id, target:e.target?.def?.id };
      if (e.t==='damage') return { t:'damage', amt:+e.amount.toFixed(1), type:e.type, crit:!!e.crit, atk:!!e.atk, proc:!!e.proc, u:e.u?.def?.id ?? e.u?.kind, src:e.src?.def?.id };
      return { t:e.t, amt:+(e.amount||0).toFixed(1), u:e.u?.def?.id, src:e.src?.def?.id, kind:e.kind };
    });
    const asOf = (id, team) => {
      const u = G.world.units.find(x => x.def?.id===id && x.team===team);
      return u ? +u.attackSpeed.toFixed(3) : null;
    };
    return { t:+G.world.time.toFixed(2), ev, asEz: asOf('Ezreal',100), asLee: asOf('LeeSin',200), mpLee: +(G.world.units.find(x=>x.def?.id==='LeeSin')?.mp ?? 0).toFixed(1) };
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
      if (u) { park(u, mid[0]+(${JSON.stringify(ox)}[i]||0), mid[1]); u.hp=u.maxHp; u.armor=0; u.mr=0; }
    });
    G.lookAt(mid[0], mid[1]);
  })()`);
};

// 1 安妮：开局满层，第一次技能晕两人
await scene([['Annie',100],['Garen',200],['Malphite',200]], [-90, 70, 160]);
R.cap('安妮嗜火：开局满层，下一次伤害技能晕眩（范围目标都会晕）', 3.2);
await R.hold(0.3);
await G(`(() => {
  const w=G.world, P=w.passives, a=w.units.find(x=>x.def?.id==='Annie'&&x.team===100);
  const t1=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  const t2=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  P.tick(0); P.onCast(a,'W');
  P.afterDamage(a,t1,80,'magic',false,'W'); P.afterDamage(a,t2,80,'magic',false,'W');
})()`);
await rec('annie-stun');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/01-annie-stun.png`);

// 2 伊泽瑞尔：叠 5 层攻速
await scene([['Ezreal',100],['Garen',200]]);
R.cap('伊泽瑞尔咒能高涨：技能命中叠攻速，最多 5 层', 2.8);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Ezreal'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  for (let i=0;i<5;i++) P.afterDamage(u,t,40,'magic',false,'Q');
})()`);
await rec('ezreal-stacks');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02-ezreal-stacks.png`);

// 3 拉克丝：挂标记再引爆
await scene([['Lux',100],['Garen',200]]);
R.cap('拉克丝光芒四射：技能挂标记，下一次普攻引爆', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Lux'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  u.ap=100; t.mr=0; t.armor=0;
  P.afterDamage(u,t,50,'magic',false,'Q');
})()`);
await rec('lux-mark');
await R.hold(0.5);
await G(`(() => {
  const w=G.world, t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  const u=w.units.find(x=>x.def?.id==='Lux'&&x.team===100);
  w.attackHit(u,t);
})()`);
await rec('lux-detonate');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/03-lux-detonate.png`);

// 4 莫甘娜：吸 18%
await scene([['Morgana',100],['Garen',200]]);
R.cap('莫甘娜灵魂吸取：技能伤害的 18% 转为自我治疗', 2.8);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Morgana'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  u.hp=u.maxHp*0.4;
  P.afterDamage(u,t,200,'magic',false,'Q');
})()`);
await rec('morgana-drain');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/04-morgana-drain.png`);

// 5 卢锡安：第二发
await scene([['Lucian',100],['Garen',200]]);
R.cap('卢锡安圣光银弹：技能后下一次普攻额外射出第二发（50% 攻击力）', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Lucian'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  u.critChance=0; t.armor=0;
  P.onCast(u,'Q'); w.attackHit(u,t);
})()`);
await rec('lucian-shot');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/05-lucian-shot.png`);

// 6 李青：攻速 + 回能量
await scene([['LeeSin',200],['Annie',100]]);
R.cap('李青疾风骤雨：技能后两下普攻加速，并回复能量（第一下加倍）', 3.2);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='LeeSin'&&x.team===200);
  const t=w.units.find(x=>x.def?.id==='Annie'&&x.team===100);
  u.mp=80; P.onCast(u,'Q');
  w.attackHit(u,t); w.attackHit(u,t);
})()`);
await rec('leesin-flurry');
await R.hold(1.4);
await R.snap(`${OUT}/keyframes/06-leesin-flurry.png`);

writeFileSync(`${OUT}/passives_b3.log.json`, JSON.stringify(log, null, 2));
const r = await R.finish(`${OUT}/passives_b3.mp4`, true);
await R.p.close(); await R.b.close();
console.log(JSON.stringify({ out: `${OUT}/passives_b3.mp4`, frames: r.frames, log: log.map(x => x.tag) }, null, 2));
