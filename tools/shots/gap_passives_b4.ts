// 第 4 批被动录屏：德莱厄斯、阿狸、金克丝、卡特琳娜冷却、凯特琳。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/4';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Darius&blue=Darius,Ahri,Jinx,Katarina,Caitlyn&red=Garen,Annie,Ashe,Lux,Malphite';
const R = await open(q, '/tmp/gap_passives_b4_frames');
const { G } = R;
const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev = G.world.events.filter(e => e.t==='passive' || e.t==='damage' || e.t==='heal').slice(-10).map(e => {
      if (e.t==='passive') return { t:'passive', key:e.key, stacks:e.stacks, on:e.on, amount:e.amount, u:e.u?.def?.id, target:e.target?.def?.id };
      if (e.t==='damage') return { t:'damage', amt:+e.amount.toFixed(1), type:e.type, proc:!!e.proc, u:e.u?.def?.id ?? e.u?.kind, src:e.src?.def?.id };
      return { t:e.t, amt:+(e.amount||0).toFixed(1), u:e.u?.def?.id, src:e.src?.def?.id, kind:e.kind };
    });
    const u = (id, team) => G.world.units.find(x => x.def?.id===id && x.team===team);
    const j = u('Jinx',100), d = u('Darius',100), k = u('Katarina',100);
    return {
      t:+G.world.time.toFixed(2), ev,
      adDarius: d ? +d.ad.toFixed(1) : null,
      asJinx: j ? +j.attackSpeed.toFixed(3) : null,
      msJinx: j ? +(j.buffs.find(b => b.kind==='ms' && b.data?.passive==='Jinx')?.amount ?? 0).toFixed(3) : null,
      kataCd: k ? k.spells.map(s => +s.cd.toFixed(1)) : null,
    };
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

// 1 德莱厄斯满层激怒
await scene([['Darius',100],['Garen',200]]);
R.cap('德莱厄斯出血：5 层流血后进入激怒，获得额外攻击力', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Darius'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  t.armor=0;
  for (let i=0;i<5;i++) P.onAttackHit(u,t);
})()`);
await rec('darius-might');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/01-darius-might.png`);

// 2 阿狸 9 层治疗
await scene([['Ahri',100],['Garen',200]]);
R.cap('阿狸摄魂夺魄：击杀 9 个小兵后治疗自己', 2.8);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Ahri'&&x.team===100);
  const rec=w.units.find(x=>x.def?.id==='Garen'&&x.team===200).rec;
  u.ap=100; u.hp=u.maxHp*0.4;
  for (let i=0;i<9;i++) {
    const m = new (u.constructor)('minion', 200, rec);
    m.sub='melee'; m.hp=1; m.maxHp=100; m.alive=true;
    P.onKill(u,m,[]);
  }
})()`);
await rec('ahri-heal');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02-ahri-heal.png`);

// 3 金克丝罪恶快感
await scene([['Jinx',100],['Garen',200]]);
R.cap('金克丝罪恶快感：参与击杀后攻速和移动速度显著提升', 2.8);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Jinx'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  P.afterDamage(u,t,20,'physical',true); P.onKill(u,t,[]);
})()`);
await rec('jinx-excited');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/03-jinx-excited.png`);

// 4 卡特琳娜减冷却
await scene([['Katarina',100],['Garen',200]]);
R.cap('卡特琳娜贪婪：参与击杀后所有技能冷却减少 15 秒（匕首本批不做）', 2.8);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Katarina'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  for (const s of u.spells) s.cd=20;
  P.afterDamage(u,t,15,'magic',false,'Q'); P.onKill(u,t,[]);
})()`);
await rec('kata-reset');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/04-kata-reset.png`);

// 5 凯特琳爆头
await scene([['Caitlyn',100],['Garen',200]]);
R.cap('凯特琳爆头：每 5 次普攻附加额外物理伤害（本批不改射程）', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Caitlyn'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  u.critChance=0; t.armor=0; u.inBrush=-1;
  for (let i=0;i<5;i++) P.onAttackHit(u,t);
})()`);
await rec('caitlyn-headshot');
await R.hold(1.3);
await R.snap(`${OUT}/keyframes/05-caitlyn-headshot.png`);

writeFileSync(`${OUT}/passives_b4.log.json`, JSON.stringify(log, null, 2));
const r = await R.finish(`${OUT}/passives_b4.mp4`, true);
await R.p.close(); await R.b.close();
console.log(JSON.stringify({ out: `${OUT}/passives_b4.mp4`, frames: r.frames, log: log.map(x => x.tag) }, null, 2));
