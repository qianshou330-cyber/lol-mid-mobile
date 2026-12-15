// 第 5 项收尾：技能栏光泽 / 闪光、队友大招流光。大乱斗与峡谷。
import { mkdirSync } from 'node:fs';
import { open, type Rec } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/hud/5_abilityatlas';
mkdirSync(`${OUT}/keyframes`, { recursive: true });
const HEAL = '(() => { const P = G.player; if (P.alive) P.hp = P.maxHp; })()';

async function setup(R: Rec) {
  await R.G('G.world.cmdStop(G.player)');
  await R.G('window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }))');
  await R.G('G.lookAt(G.player.x, G.player.z)');
  await R.G(`(() => { const P = G.player; const q = P.spells[0]; q.rank = Math.max(1, q.rank); const r = P.spells[3]; r.rank = Math.max(1, r.rank); })()`);
  await R.hold(0.25, HEAL);
}

async function sheenQ(R: Rec) {
  await R.G(`(() => { const q = G.player.spells[0]; q.rank = Math.max(1, q.rank); q.maxCd = 8; q.cd = 2; })()`);
  await R.hold(0.2, HEAL);
  await R.G('G.player.spells[0].cd = 0');
  await R.hold(0.1, HEAL); // 40fps 动画约第 4 帧，斜向光泽最明显
}

async function glintQ(R: Rec) {
  await R.G(`(() => { const q = G.player.spells[0]; q.rank = Math.max(1, q.rank); q.maxCd = 10; q.cd = 10; })()`);
  await R.hold(0.2, HEAL);
  await R.G('G.player.spells[0].cd = 3');
  await R.hold(0.1, HEAL);
}

async function ultSheen(R: Rec) {
  await R.G(`(() => {
    const P = G.player;
    const a = G.world.champions(P.team).filter(u => u !== P)[0];
    if (!a) return;
    const r = a.spells[3]; r.rank = Math.max(1, r.rank); r.maxCd = 20; r.cd = 2;
  })()`);
  await R.hold(0.2, HEAL);
  await R.G(`(() => { const P = G.player; const a = G.world.champions(P.team).filter(u => u !== P)[0]; if (a) a.spells[3].cd = 0; })()`);
  await R.hold(0.12, HEAL); // 30fps 约第 3–4 帧
}

async function aram() {
  const R = await open('capture=1&champ=Ezreal&map=map12&fog=0&seed=1', '/tmp/gap_hud_abatlas_after_aram');
  await setup(R);
  await sheenQ(R);
  await R.snap(`${OUT}/after_aram.png`);
  await R.snap(`${OUT}/keyframes/01_aram_sheen.png`);
  await glintQ(R);
  await R.snap(`${OUT}/keyframes/02_aram_glint.png`);
  await ultSheen(R);
  await R.snap(`${OUT}/keyframes/03_aram_ultsheen.png`);
  console.log('aram stills ok');
  await R.b.close();
}

async function rift() {
  const R = await open('capture=1&champ=Ezreal&map=map11&fog=0&seed=1&role=jungle', '/tmp/gap_hud_abatlas_after_rift');
  await setup(R);
  await sheenQ(R);
  await R.snap(`${OUT}/after_rift.png`);
  await R.snap(`${OUT}/keyframes/04_rift_sheen.png`);
  await glintQ(R);
  await R.snap(`${OUT}/keyframes/05_rift_glint.png`);
  await ultSheen(R);
  await R.snap(`${OUT}/keyframes/06_rift_ultsheen.png`);
  console.log('rift stills ok');
  await R.b.close();
}

await aram();
await rift();
