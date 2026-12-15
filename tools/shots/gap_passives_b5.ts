// 第 5 批被动录屏：锤石灵魂、卡特琳娜匕首、凯特琳射程翻倍、提莫隐身。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/passives/5';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Thresh&blue=Thresh,Katarina,Caitlyn,Teemo,Darius&red=Garen,Annie,Ashe,Lux,Malphite';
const R = await open(q, '/tmp/gap_passives_b5_frames');
const { G } = R;
const log: any[] = [];
const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev = G.world.events.filter(e => e.t==='passive' || e.t==='damage' || e.t==='heal').slice(-12).map(e => {
      if (e.t==='passive') return { t:'passive', key:e.key, stacks:e.stacks, on:e.on, amount:e.amount, u:e.u?.def?.id, target:e.target?.def?.id ?? e.target?.kind };
      if (e.t==='damage') return { t:'damage', amt:+e.amount.toFixed(1), type:e.type, proc:!!e.proc, u:e.u?.def?.id ?? e.u?.kind, src:e.src?.def?.id };
      return { t:e.t, amt:+(e.amount||0).toFixed(1), u:e.u?.def?.id, src:e.src?.def?.id, kind:e.kind };
    });
    const u = (id, team) => G.world.units.find(x => x.def?.id===id && x.team===team);
    const th = u('Thresh',100), k = u('Katarina',100), c = u('Caitlyn',100), tm = u('Teemo',100), g = u('Garen',200);
    return {
      t:+G.world.time.toFixed(2), ev,
      armorThresh: th ? +th.armor.toFixed(1) : null,
      apThresh: th ? +th.ap.toFixed(1) : null,
      threshSouls: th && G.world.passives.thresh ? (G.world.passives.thresh.get(th.id)?.souls ?? 0) : 0,
      kataCdE: k ? +k.spells[2].cd.toFixed(2) : null,
      caitRange: c && g ? { bonus: G.world.passives.attackRangeBonus(c,g), inRange: G.world.inRange(c,g), dist:+Math.hypot(g.x-c.x,g.z-c.z).toFixed(0), range:c.range } : null,
      teemoStealth: tm ? !!tm.stealthed : null,
      teemoAs: tm ? +tm.attackSpeed.toFixed(3) : null,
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
      if (u) { park(u, mid[0]+(${JSON.stringify(ox)}[i]||0), mid[1]); u.hp=u.maxHp; }
    });
    G.lookAt(mid[0], mid[1]);
  })()`);
};

// 1 锤石灵魂
await scene([['Thresh',100],['Garen',200]]);
R.cap('锤石地狱诅咒：敌人死亡掉落灵魂，走近拾取后增加护甲和法强', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Thresh'&&x.team===100);
  const rec=w.units.find(x=>x.def?.id==='Garen'&&x.team===200).rec;
  const m=new (u.constructor)('minion',200,rec);
  m.sub='siege'; m.hp=1; m.maxHp=100; m.alive=true; m.x=u.x+40; m.z=u.z;
  P.onKill(u,m,[]);
})()`);
await rec('thresh-drop');
await R.hold(0.4);
await G(`G.world.passives.tick(0)`);
await rec('thresh-pickup');
await R.hold(1.0);
await R.snap(`${OUT}/keyframes/01-thresh-souls.png`);

// 2 卡特琳娜匕首
await scene([['Katarina',100],['Garen',200]]);
R.cap('卡特琳娜匕首：技能落点留下匕首，拾取后对周围敌人造成魔法伤害', 3.0);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Katarina'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  t.armor=0; t.mr=0; t.hp=t.maxHp;
  for (const s of u.spells) { s.cd=12; s.maxCd=12; }
  P.onSpellLand(u,'Q',t.x,t.z);
  u.x=u.px=t.x; u.z=u.pz=t.z;
  P.tick(0);
})()`);
await rec('kata-pickup');
await R.hold(1.2);
await R.snap(`${OUT}/keyframes/02-kata-dagger.png`);

// 3 凯特琳射程翻倍
await scene([['Caitlyn',100],['Garen',200]], [-200, 580]);
R.cap('凯特琳爆头：对中了夹子的目标射程翻倍，并立刻打出爆头', 3.2);
await R.hold(0.25);
await G(`(() => {
  const w=G.world, P=w.passives, u=w.units.find(x=>x.def?.id==='Caitlyn'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  t.armor=0; t.hp=t.maxHp; u.critChance=0;
  w.applyCc(u,t,{type:'root',amount:0,duration:4});
  w.cmdAttack(u,t);
})()`);
await rec('caitlyn-range');
await R.hold(1.4);
await rec('caitlyn-shot');
await R.snap(`${OUT}/keyframes/03-caitlyn-range.png`);

// 4 提莫隐身
await scene([['Teemo',100],['Garen',200]]);
R.cap('提莫游击队军备：静止 1.5 秒后隐身，离开隐身后获得攻速', 3.6);
await R.hold(0.2);
await G(`(() => {
  const u=G.world.units.find(x=>x.def?.id==='Teemo'&&x.team===100);
  u.px=u.x; u.pz=u.z; u.revealUntil=0; u.inBrush=-1; G.world.cmdStop(u);
})()`);
await rec('teemo-before');
await R.hold(1.7);
await rec('teemo-stealth');
await G(`(() => {
  const w=G.world, u=w.units.find(x=>x.def?.id==='Teemo'&&x.team===100);
  const t=w.units.find(x=>x.def?.id==='Garen'&&x.team===200);
  w.passives.onAttackHit(u,t);
})()`);
await rec('teemo-ambush');
await R.hold(1.0);
await R.snap(`${OUT}/keyframes/04-teemo-stealth.png`);

writeFileSync(`${OUT}/passives_b5.log.json`, JSON.stringify(log, null, 2));
const r = await R.finish(`${OUT}/passives_b5.mp4`, true);
await R.p.close(); await R.b.close();
console.log(JSON.stringify({ out: `${OUT}/passives_b5.mp4`, frames: r.frames, log: log.map(x => x.tag) }, null, 2));
