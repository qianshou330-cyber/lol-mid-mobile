// 装备第 4 批录屏：玩家按键使用主动、物品栏冷却、AI 使用主动。玩家是安妮，飘字才能显示。
import { writeFileSync, mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/items/4';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const q = 'capture=1&map=map12&fog=0&seed=1&champ=Annie&blue=Annie,Garen,Ashe,Ezreal,Darius&red=Malphite,Lux,Yasuo,Soraka,Vayne';
const R = await open(q, '/tmp/gap_items_b4_frames');
const { G } = R;
const log: any[] = [];

await G(`(() => { G.cam.locked=false; G.cam.dist=1100; for (const u of G.world.units) if (u.kind==='champion') { u.controlled=true; G.world.cmdStop(u); } })()`);

await G(`(() => {
  const w=G.world,a=w.nexus[100],b=w.nexus[200],x=(a.x+b.x)/2,z=(a.z+b.z)/2,i=w.nav.nearestWalkable(x,z);
  const mid=i>=0?w.nav.center(i):[x,z];
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  for (const u of w.units) if (u.kind==='champion') park(u, w.nexus[u.team].x, w.nexus[u.team].z);
  const ann=w.units.find(u=>u.def?.id==='Annie'&&u.team===100);
  const mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200);
  const gar=w.units.find(u=>u.def?.id==='Garen'&&u.team===100);
  park(ann, mid[0]-90, mid[1]); park(mal, mid[0]+90, mid[1]); park(gar, mid[0]-90, mid[1]+120);
  G.lookAt(mid[0], mid[1]);
  window.__mid = mid;
})()`);

const parkFight = `(() => {
  const mid=window.__mid, w=G.world;
  const park=(u,x,z)=>{ const i=w.nav.nearestWalkable(x,z); const p=i>=0?w.nav.center(i):[x,z]; u.x=u.px=p[0]; u.z=u.pz=p[1]; w.cmdStop(u); };
  const ann=G.player, mal=w.units.find(u=>u.def?.id==='Malphite'&&u.team===200);
  const gar=w.units.find(u=>u.def?.id==='Garen'&&u.team===100);
  park(ann, mid[0]-90, mid[1]); park(mal, mid[0]+90, mid[1]); park(gar, mid[0]-90, mid[1]+120);
  G.lookAt(mid[0], mid[1]);
  return true;
})()`;

const buy = (who: 'player' | 'mal', ids: string[]) => `(() => {
  const w=G.world, mid=window.__mid;
  const u=${who === 'player' ? 'G.player' : "w.units.find(x=>x.def?.id==='Malphite'&&x.team===200)"};
  const sh=w.shrine[u.team];
  u.x=u.px=sh.x; u.z=u.pz=sh.z;
  while (u.items.length) { if (!w.sell(u, 0)) { u.items.length=0; break; } }
  if (w.items && w.items.reset) w.items.reset(u);
  for (const k of Object.keys(u.itemStats)) u.itemStats[k]=0;
  w.champStats(u,true);
  u.gold += 20000;
  const got=[];
  for (const id of ${JSON.stringify(ids)}) {
    const it=w.shop.find(s=>s.id===id);
    if (it && w.buy(u, it)) got.push({id, name:it.name});
  }
  const p = mid[0] + (${who === 'player' ? '-90' : '90'});
  u.x=u.px=p; u.z=u.pz=mid[1];
  return { who:'${who}', items:u.items.slice(), hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), ad:+u.ad.toFixed(1) };
})()`;

const rec = async (tag: string) => {
  const s = await G(`(() => {
    const ev=G.world.events.filter(e=>e.t==='damage'||e.t==='item'||e.t==='heal').map(e=>({
      t:e.t, amt:e.amount!=null?+e.amount.toFixed(1):undefined, type:e.type, key:e.key, id:e.id,
      u:e.u?.def?.id, src:e.src?.def?.id, proc:!!e.proc, atk:!!e.atk, on:e.on
    }));
    const u=G.player, mal=G.world.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
    const slot=u.items.indexOf('3077');
    return {
      tag:'${tag}', ev,
      ann:{ hp:+u.hp.toFixed(1), maxHp:+u.maxHp.toFixed(1), items:u.items.slice(), invuln:!!u.invuln, itemCd: slot>=0 ? +(G.world.items.itemCd(u,slot)||0).toFixed(1) : 0 },
      mal:{ hp:+mal.hp.toFixed(1), maxHp:+mal.maxHp.toFixed(1), items:mal.items.slice(), invuln:!!mal.invuln, controlled:!!mal.controlled }
    };
  })()`);
  log.push(s); return s;
};

R.cap('玩家按 1 使用提亚马特：对身边的墨菲特打出主动伤害，物品栏开始冷却', 3.6);
await G(buy('player', ['3077']));
await G(parkFight);
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.ad=100; u.critChance=0; u.buffs=[];
  mal.armor=0; mal.mr=0; mal.hp=mal.maxHp=4000; mal.buffs=[];
  w.events.length=0;
  return { slot:u.items.indexOf('3077'), items:u.items.slice() };
})()`);
await rec('before-tiamat');
// 走和快捷键同一条路径：派发 keydown '1' → World.useItem
await R.p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })));
await rec('player-tiamat-key');
await R.hold(1.6);
await R.snap(`${OUT}/keyframes/01_player_tiamat.png`);

R.cap('使用后物品栏第一格出现冷却数字和转圈（提亚马特冷却 10 秒）', 3.2);
await rec('item-bar-cd');
await R.hold(2.0);
await R.snap(`${OUT}/keyframes/02_item_cd.png`);

R.cap('电脑墨菲特低血时自己使用中娅沙漏：进入金身，安妮的伤害打不出', 3.8);
await G(buy('player', []));
await G(buy('mal', ['3157']));
await G(parkFight);
const ai = await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  u.ad=150; u.critChance=0; u.buffs=[]; u.armor=0; u.mr=0;
  mal.controlled=false; mal.armor=0; mal.mr=0; w.champStats(mal,true);
  mal.hp = mal.maxHp * 0.20; mal.buffs=[]; mal.invuln=false;
  w.events.length=0;
  w.items.aiConsiderActives(mal);
  const ev=w.events.filter(e=>e.t==='item'&&e.id==='3157').map(e=>({key:e.key,on:e.on,amt:e.amount}));
  return { used: ev, invuln:!!mal.invuln, hp:+mal.hp.toFixed(1), cd:+(w.items.itemCd(mal, mal.items.indexOf('3157'))||0).toFixed(1) };
})()`);
log.push({ tag: 'ai-zhonya', ai });
await rec('ai-zhonya');
// 金身中普攻应打不出伤害
await G(`(() => {
  const w=G.world, u=G.player, mal=w.units.find(x=>x.def?.id==='Malphite'&&x.team===200);
  const hp0=mal.hp;
  w.events.length=0;
  w.attackHit(u, mal);
  return { hp0, hp:mal.hp, dmg: w.events.filter(e=>e.t==='damage'&&e.u===mal).reduce((s,e)=>s+e.amount,0), invuln:!!mal.invuln };
})()`).then(s => log.push({ tag: 'ai-zhonya-block', ...s }));
await R.hold(1.8);
await R.snap(`${OUT}/keyframes/03_ai_zhonya.png`);

const r = await R.finish(`${OUT}/items_b4.mp4`, true);
writeFileSync(`${OUT}/items_b4.log.json`, JSON.stringify({ log, frames: r.frames }, null, 1));
await R.b.close();
console.log('done', r.frames, JSON.stringify(log, null, 0));
