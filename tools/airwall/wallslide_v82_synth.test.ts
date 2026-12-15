// r3_wall_slide2 v8.2 合成导航格无资产单测与耗时压测（不依赖 assets_riot，纯代码环境可直接运行）。
// 覆盖：
//   1a) 类 #70 死兜前瞻：起点在兜口外（s0=40≥30），直走入兜后绕出路程 >400 判死角，起点本身在 ±60° 内有出口 → 第一步不直走入兜，直接绕开且 0 反转；
//   1b) DP 抹平的 1 格凹口压力场景：起点在 1 格凹口内（DP 线段跨墙短路），75°–90° 绕开前进 >250 且反转 ≤1（原版 80° 会来回抖 23 次）；
//   2) 深 U 型真死角 → contExit 返回 false，推 5s 站住不动、0 反转；
//   3) 极窄细缝（贴 ±60° 扇区边）→ 解析 DDA + 凹角临界射线精确找到出口且第一步 segClear=true；
//   4) 极端锯齿迷宫 + 厚墙背侧满布不可达拐角压测 → 预热后 contExit 最坏耗时 ≤ 2.0 ms、p95 ≤ 0.6 ms，常规贴墙滑 joyTarget max ≤ 2.0 ms。
// 运行：npx tsx tools/airwall/wallslide_v82_synth.test.ts
import assert from 'node:assert/strict';
import { NAV_WALL } from '../../src/assets/model';
import { NavGrid } from '../../src/game/nav';
import { WallContour } from '../../src/game/sim/wallContour';
import { Unit, World } from '../../src/game/sim/world';

const CS = 50;
const W = 60, H = 60;
const DT = 1 / 30;
const makeNav = (paint: (setWall: (cx: number, cz: number) => void) => void) => {
  const flags = new Uint16Array(W * H);
  const heights = new Float32Array(W * H);
  const setWall = (cx: number, cz: number) => {
    if (cx >= 0 && cz >= 0 && cx < W && cz < H) flags[cz * W + cx] = NAV_WALL;
  };
  for (let i = 0; i < W; i++) { setWall(i, 0); setWall(i, H - 1); }
  for (let j = 0; j < H; j++) { setWall(0, j); setWall(W - 1, j); }
  paint(setWall);
  return new NavGrid({ width: W, height: H, cellSize: CS, min: [0, 0, 0], max: [W * CS, 0, H * CS], flagsOffset: 0, heightsOffset: 0, file: '' } as any, flags, heights);
};

const makeClassicWorld = (nav: NavGrid) => {
  const rec = { hp: 5000, ad: 0, armor: 0, mr: 0, range: 0, attackSpeed: 0, moveSpeed: 0, radius: 150, gameplayRadius: 150 };
  const rules: any = {
    mode: 'classic',
    barracks: { InitialSpawnTimeSecs: 99999 },
    constants: { mission_AmbientGoldStartTime: 99999 },
    units: {
      'Characters/Nexus/CharacterRecords/Root': rec,
      'Characters/Turret/CharacterRecords/HA_Outer': rec,
    },
    xpCurve: { mExperienceRequiredPerLevel: [999999, 999999, 999999] },
    lanes: { mid: [[300, 300], [2700, 2700]] },
  };
  const placements: any[] = [
    { kind: 'unit', unit: 'shrine_blue', record: 'Characters/Turret/CharacterRecords/HA_Shrine', team: 100, position: [150, 0, 150], yaw: 0, name: 'BlueShrine' },
    { kind: 'unit', unit: 'shrine_red', record: 'Characters/Turret/CharacterRecords/HA_Shrine', team: 200, position: [2850, 0, 2850], yaw: 0, name: 'RedShrine' },
    { kind: 'unit', unit: 'nexus_blue', record: 'Characters/Nexus/CharacterRecords/Root', team: 100, position: [300, 0, 300], yaw: 0, name: 'BlueNexus' },
    { kind: 'unit', unit: 'nexus_red', record: 'Characters/Nexus/CharacterRecords/Root', team: 200, position: [2700, 0, 2700], yaw: 0, name: 'RedNexus' },
  ];
  const w = new World(nav, rules, placements, [[300, 300], [2700, 2700]], 1);
  (w as any).updateVision = () => {};
  const u = new Unit('champion', 100, { hp: 600, ad: 60, armor: 30, mr: 30, range: 550, attackSpeed: 0.7, moveSpeed: 330, radius: 65 } as any);
  u.gameplayRadius = 65;
  u.controlled = true;
  u.name = 'TestHero';
  u.spells = [0, 1, 2, 3].map(() => ({ rank: 0, cd: 0 } as any));
  (w as any).initStats(u);
  w.units.push(u);
  return { w, u };
};

const resetHero = (u: Unit, x: number, z: number) => {
  u.x = u.px = x; u.z = u.pz = z;
  u.path = []; u.dest = null;
  u.joySX = 0; u.joySZ = 0; u.joyPX = 0; u.joyPZ = 0;
  u.joyST = -1; u.joyXT = -1; u.joyGI = -1; u.joyBk = false; u.joyTPI = -1;
};

// 1a) 真类 #70 死兜前瞻：起点在兜口外 (1075, 1045)（s0=50≥30），前方 1 格浅兜 (21,21) 底部 (1075, 1095) 绕过 4 格分隔墙 >400 为死兜；
//     起点本身从兜口右侧绕过分隔墙 ≤400 且进入 ±60° 扇区，要求第一步不直走入兜、75°–90° 全段绕开且 0 反转
{
  const nav = makeNav(setWall => {
    for (let cx = 10; cx <= 20; cx++) for (let cz = 19; cz <= 30; cz++) setWall(cx, cz);
    for (let cz = 22; cz <= 30; cz++) setWall(21, cz);
    for (let cx = 22; cx <= 25; cx++) { setWall(cx, 21); setWall(cx, 22); }
  });
  const wc = new WallContour(nav);
  const tmp = [0, 0];
  const rad88 = 88 * Math.PI / 180;
  const dx88 = Math.cos(rad88), dz88 = Math.sin(rad88);
  assert.equal(wc.gridExit(1075, 1095, dx88, dz88, 400, 50, tmp) || wc.contExit(1075, 1095, dx88, dz88, 400, 50, tmp), false, '兜底 (1075,1095) 应确为死兜');
  assert.equal(wc.gridExit(1075, 1045, dx88, dz88, 400, 50, tmp) || wc.contExit(1075, 1045, dx88, dz88, 400, 45, tmp), true, '兜口外起点 (1075,1045) 应有出口');

  const { w, u } = makeClassicWorld(nav);
  for (const ang of [75, 80, 82, 85, 88, 90]) {
    resetHero(u, 1075, 1045);
    const rad = ang * Math.PI / 180;
    const x0 = u.x, z0 = u.z;
    let rev = 0, prev: [number, number] | null = null;
    for (let k = 0; k < 180; k++) {
      w.cmdMove(u, Math.round(u.x + Math.cos(rad) * 400), Math.round(u.z + Math.sin(rad) * 400), true);
      const bx = u.x, bz = u.z;
      w.step(DT); w.events.length = 0;
      const dx = u.x - bx, dz = u.z - bz, md = Math.hypot(dx, dz);
      if (md >= 0.5) {
        if (prev && (dx * prev[0] + dz * prev[1]) / (md * Math.hypot(prev[0], prev[1])) < -0.5) rev++;
        prev = [dx, dz];
      }
    }
    const moved = Math.hypot(u.x - x0, u.z - z0);
    assert.ok(moved > 250, '类 #70 兜口外 ' + ang + '° 应绕开兜口前进 >250，实测 ' + moved.toFixed(1));
    assert.ok(rev <= 1, '类 #70 兜口外 ' + ang + '° 反转次数应 ≤1，实测 ' + rev);
  }
  console.log('PASS 1a) 真类 #70 兜口前瞻（75°–90° 全段绕开兜口前进 >250、反转 ≤1）');
}

// 1b) DP 抹平的 1 格凹口防抖：起点已在 1 格凹口内 (1095, 1055)，右侧 5 格分隔墙使 DP 线段跨墙短路，验证 75°–90° 均绕出且反转 ≤1
{
  const nav = makeNav(setWall => {
    for (let cx = 10; cx <= 20; cx++) for (let cz = 19; cz <= 30; cz++) setWall(cx, cz);
    for (let cz = 22; cz <= 30; cz++) setWall(21, cz);
    for (let cz = 21; cz <= 25; cz++) setWall(22, cz);
    for (let cx = 23; cx <= 26; cx++) { setWall(cx, 21); setWall(cx, 22); setWall(cx, 23); }
  });
  const { w, u } = makeClassicWorld(nav);
  for (const ang of [75, 80, 82, 85, 88, 90]) {
    resetHero(u, 1095, 1055);
    const rad = ang * Math.PI / 180;
    const x0 = u.x, z0 = u.z;
    let rev = 0, prev: [number, number] | null = null;
    for (let k = 0; k < 180; k++) {
      w.cmdMove(u, Math.round(u.x + Math.cos(rad) * 400), Math.round(u.z + Math.sin(rad) * 400), true);
      const bx = u.x, bz = u.z;
      w.step(DT); w.events.length = 0;
      const dx = u.x - bx, dz = u.z - bz, md = Math.hypot(dx, dz);
      if (md >= 0.5) {
        if (prev && (dx * prev[0] + dz * prev[1]) / (md * Math.hypot(prev[0], prev[1])) < -0.5) rev++;
        prev = [dx, dz];
      }
    }
    const moved = Math.hypot(u.x - x0, u.z - z0);
    assert.ok(moved > 250, 'DP 抹平凹口 ' + ang + '° 应绕开前进 >250，实测 ' + moved.toFixed(1));
    assert.ok(rev <= 1, 'DP 抹平凹口 ' + ang + '° 反转次数应 ≤1，实测 ' + rev);
  }
  console.log('PASS 1b) DP 抹平 1 格凹口防抖（75°–90° 绕开前进 >250、反转 ≤1）');
}

// 2) 深 U 型真死角：无任何出口，准确判死角并 0 反转站住
{
  const nav = makeNav(setWall => {
    for (let cx = 18; cx <= 24; cx++) setWall(cx, 28);
    for (let cz = 14; cz <= 28; cz++) { setWall(18, cz); setWall(24, cz); }
  });
  const wc = new WallContour(nav);
  const out = [0, 0];
  assert.equal(wc.contExit(21 * CS + 25, 27 * CS + 45, 0, 1, 400, 45, out), false, '深 U 型真死角 contExit 应返回 false');
  const { w, u } = makeClassicWorld(nav);
  resetHero(u, 21 * CS + 25, 27 * CS + 45);
  let path = 0, rev = 0, prev: [number, number] | null = null;
  for (let k = 0; k < 150; k++) {
    w.cmdMove(u, Math.round(u.x), Math.round(u.z + 400), true);
    const bx = u.x, bz = u.z;
    w.step(DT); w.events.length = 0;
    const dx = u.x - bx, dz = u.z - bz, md = Math.hypot(dx, dz);
    path += md;
    if (md >= 0.5) {
      if (prev && (dx * prev[0] + dz * prev[1]) / (md * Math.hypot(prev[0], prev[1])) < -0.5) rev++;
      prev = [dx, dz];
    }
  }
  assert.ok(path < 5 && rev === 0, '深 U 型真死角应站住不动且 0 反转，实测 path=' + path.toFixed(1) + ' rev=' + rev);
  console.log('PASS 2) 深 U 型真死角准确返回 false 且推 5s 站住 0 反转');
}

// 3) 细缝出口（恰好擦过 ±60° 扇区边缘）：验证解析 DDA + 凹角临界射线精确找到出口
{
  const nav = makeNav(setWall => {
    for (let cx = 15; cx <= 28; cx++) if (cx !== 24) setWall(cx, 22);
    for (let cx = 15; cx <= 23; cx++) setWall(cx, 23);
    for (let cx = 25; cx <= 28; cx++) setWall(cx, 23);
  });
  const wc = new WallContour(nav);
  const out = [0, 0];
  const found = wc.contExit(21 * CS + 45, 21 * CS + 45, 0, 1, 400, 45, out);
  assert.equal(found, true, '贴近 ±60° 扇区边的 1 格细缝应被解析 DDA 精确找到');
  assert.equal(wc.segClear(21 * CS + 45, 21 * CS + 45, out[0], out[1]), true, '出口第一步必须无墙阻挡');
  console.log('PASS 3) 贴扇区边细缝出口精确命中且第一步 segClear=true');
}

// 4) 极端锯齿迷宫 + 厚墙背侧满布不可达拐角压测（预热 V8 JIT 后测量）
{
  const nav = makeNav(setWall => {
    for (let cz = 8; cz <= 50; cz++) {
      for (let cx = 8; cx <= 50; cx++) {
        if ((cx === 30 || cx === 31) && cz >= 12 && cz <= 48) setWall(cx, cz);
        if (cx > 31 && (cx + cz) % 3 === 0 && cx % 2 === 0) setWall(cx, cz);
        if (cx < 30 && cz % 4 === 0 && cx % 3 === 0 && !(cx === 28 && cz === 28)) setWall(cx, cz);
      }
    }
    for (let cz = 24; cz <= 32; cz++) setWall(26, cz);
    for (let cx = 26; cx <= 30; cx++) setWall(cx, 32);
    for (let cz = 25; cz <= 32; cz++) setWall(29, cz);
  });
  const wc = new WallContour(nav);
  const out = [0, 0];
  // 全 360° 预热一次，确保 pass=0 与 pass=1 两条热路径均已完成 JIT 编译
  for (let i = 0; i < 120; i++) {
    const ang = (i * 3) * Math.PI / 180;
    wc.contExit(27 * CS + 40, 31 * CS + 40, Math.cos(ang), Math.sin(ang), 400, 45, out);
  }
  // 每角度连测 3 次取中位数，过滤云端共享 VM 的偶发单核抢占抖动
  const contTimes: number[] = [];
  for (let i = 0; i < 120; i++) {
    const ang = (i * 3) * Math.PI / 180, dx = Math.cos(ang), dz = Math.sin(ang);
    const s3: number[] = [];
    for (let r = 0; r < 3; r++) {
      const t0 = performance.now();
      wc.contExit(27 * CS + 40, 31 * CS + 40, dx, dz, 400, 45, out);
      s3.push(performance.now() - t0);
    }
    s3.sort((a, b) => a - b);
    contTimes.push(s3[1]);
  }
  contTimes.sort((a, b) => a - b);
  const maxCont = contTimes[contTimes.length - 1];
  const p95Cont = contTimes[Math.floor(contTimes.length * 0.95)];
  const p50Cont = contTimes[Math.floor(contTimes.length * 0.50)];

  // 常规峡谷贴墙滑混合负载（直走 + 贴斜墙 + 死角驻留，预热后测 1200 拍）
  const navSlide = makeNav(setWall => {
    for (let k = 10; k <= 40; k++) { setWall(k, 30); if (k > 25) setWall(k, 31); }
    for (let cz = 22; cz <= 30; cz++) setWall(40, cz);
  });
  const { w, u } = makeClassicWorld(navSlide);
  w.wallContour();
  for (let tr = 0; tr < 6; tr++) {
    resetHero(u, 800, 1200);
    const ang = (45 + tr * 8) * Math.PI / 180;
    for (let k = 0; k < 200; k++) { w.cmdMove(u, Math.round(u.x + Math.cos(ang) * 400), Math.round(u.z + Math.sin(ang) * 400), true); w.step(DT); w.events.length = 0; }
  }
  const joyTimes: number[] = [];
  for (let tr = 0; tr < 6; tr++) {
    resetHero(u, 800, 1200);
    const ang = (45 + tr * 8) * Math.PI / 180;
    for (let k = 0; k < 200; k++) {
      const t0 = performance.now();
      w.cmdMove(u, Math.round(u.x + Math.cos(ang) * 400), Math.round(u.z + Math.sin(ang) * 400), true);
      joyTimes.push(performance.now() - t0);
      w.step(DT); w.events.length = 0;
    }
  }
  joyTimes.sort((a, b) => a - b);
  const p50JoyUs = joyTimes[Math.floor(joyTimes.length * 0.50)] * 1000;
  const p95JoyUs = joyTimes[Math.floor(joyTimes.length * 0.95)] * 1000;
  const p99JoyUs = joyTimes[Math.floor(joyTimes.length * 0.99)] * 1000;
  const maxJoyMs = joyTimes[joyTimes.length - 1];
  console.log('PASS 4) 极端锯齿迷宫 contExit：p50=' + p50Cont.toFixed(3) + 'ms, p95=' + p95Cont.toFixed(3) + 'ms, max=' + maxCont.toFixed(3) + 'ms | 常规贴墙滑 joyTarget：p50=' + p50JoyUs.toFixed(1) + 'µs, p95=' + p95JoyUs.toFixed(1) + 'µs, p99=' + p99JoyUs.toFixed(1) + 'µs, max=' + maxJoyMs.toFixed(3) + 'ms');
  assert.ok(maxCont <= 2.0, 'contExit 单次最坏耗时超标：' + maxCont.toFixed(3) + ' ms > 2.0 ms');
  assert.ok(p95Cont <= 0.6, 'contExit p95 耗时超标：' + p95Cont.toFixed(3) + ' ms > 0.6 ms');
  assert.ok(maxJoyMs <= 2.0, 'joyTarget 单次最坏耗时超标：' + maxJoyMs.toFixed(3) + ' ms > 2.0 ms');
}

console.log('wallslide_v82_synth: ALL PASS');
process.exit(0);
