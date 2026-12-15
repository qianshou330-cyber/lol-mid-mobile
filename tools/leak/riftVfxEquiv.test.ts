// r3 alloc_p3：ade6bc0（riftVfx/combatFx.ts 每帧 tmp 向量 / seen Set / 光束半径数组 + forEach 闭包复用，aimGlow.end 不再建数组 / 新 stats 对象）对拍。
// 新（src/render/riftVfx/*）与旧（tools/leak/refade6bc0/* = ade6bc0 前原文）喂同一串事件 / 弹道 / 帧：逐帧比较 root 下整棵树（可见性、位置、四元数、缩放、
// 全部 uniform 的数值 / 颜色、丝带几何 position 缓冲）、stats、active()；aimGlow 逐帧比较 stats（数值，含对象是否被原地改写之外的全部读数）与网格。
// 运行：npx tsx tools/leak/riftVfxEquiv.test.ts
import assert from 'node:assert/strict';
const THREE = await import('three');
const N = await import('../../src/render/riftVfx/combatFx');
const O = await import('./refade6bc0/combatFx');
const GN = await import('../../src/render/riftVfx/aimGlow');
const GO = await import('./refade6bc0/aimGlow');
const num = (a: any, b: any, w: string) => assert.ok(Object.is(a, b), w + ': ' + a + ' vs ' + b);
function val(a: any, b: any, w: string) {
  if (a === null || a === undefined || typeof a !== 'object') { num(a, b, w); return; }
  if (a.isColor) { for (const c of ['r', 'g', 'b']) num(a[c], b[c], w + '.' + c); return; }
  if (a.isVector2 || a.isVector3 || a.isVector4) { for (const c of ['x', 'y', 'z', 'w']) if (c in a) num(a[c], b[c], w + '.' + c); return; }
  if (a.isTexture) { num(!!b?.isTexture, true, w); return; }
  if (Array.isArray(a)) { num(a.length, b.length, w + ' len'); a.forEach((x: any, i: number) => val(x, b[i], w + '[' + i + ']')); return; }
}
let objs = 0;
function cmp(a: any, b: any, w: string) {
  num(a.type, b.type, w + ' type'); num(a.visible, b.visible, w + ' visible'); num(a.renderOrder, b.renderOrder, w + ' ro');
  for (const c of ['x', 'y', 'z']) { num(a.position[c], b.position[c], w + '.pos.' + c); num(a.scale[c], b.scale[c], w + '.scale.' + c); }
  for (const c of ['x', 'y', 'z', 'w']) num(a.quaternion[c], b.quaternion[c], w + '.quat.' + c);
  const ua = a.material?.uniforms, ub = b.material?.uniforms; if (ua) for (const k of Object.keys(ua)) val(ua[k].value, ub[k].value, w + ' u.' + k);
  if (a.geometry && (a.type === 'Mesh')) { const pa = a.geometry.getAttribute('position'), pb = b.geometry.getAttribute('position'); num(!!pa, !!pb, w + ' pos attr'); if (pa) { num(pa.array.length, pb.array.length, w + ' pos len'); for (let i = 0; i < pa.array.length; i++) num(pa.array[i], pb.array[i], w + ' pos[' + i + ']'); } }
  num(a.children.length, b.children.length, w + ' children'); for (let i = 0; i < a.children.length; i++) cmp(a.children[i], b.children[i], w + '/' + i); objs++;
}
// ---- combatFx：假单位 / 弹道 / 世界
const ids = ['Lux', 'Jinx', 'Ezreal', 'Annie', 'Yasuo', 'Ahri'];
function mkWorld() {
  const champs = ids.map((id, i) => ({ id: 100 + i, kind: 'champion', def: { id }, team: i % 2 ? 200 : 100, x: 1000 + i * 300, z: 2000 - i * 200, px: 1000 + i * 300, pz: 2000 - i * 200, face: i * 0.7, alive: true, isStructure: false }));
  const tower = { id: 900, kind: 'turret', def: undefined, team: 200, x: 4000, z: 4000, px: 4000, pz: 4000, face: 0, alive: true, isStructure: true };
  return { champs, tower, W: { projectiles: [] as any[] } };
}
function mkFx(M: any) {
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2000, -1500); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const fx = new M.RiftCombatFx({ scene, camera, height: (x: number, z: number) => 10 + x * 0.01 - z * 0.005, visible: (x: number, z: number) => (Math.floor(x / 700) + Math.floor(z / 900)) % 5 !== 0, bodyY: (u: any) => (u.id % 3 ? 150 + u.id : null), mobile: false, playerTeam: () => 100 });
  return { fx, scene, camera };
}
const A = mkFx(N), B = mkFx(O), WA = mkWorld(), WB = mkWorld();
let pid = 1; let frames = 0;
for (let f = 0; f < 900; f++) {
  for (const [Wd, X] of [[WA, A], [WB, B]] as const) {
    const ch = Wd.champs;
    for (const [i, c] of ch.entries()) { c.px = c.x; c.pz = c.z; c.x += Math.sin(f * 0.05 + i) * 12; c.z += Math.cos(f * 0.04 + i) * 9; c.face += 0.01; c.alive = !(f > 400 && f < 460 && i === 2); }
    // 事件：R（拉克丝光束 / 其他冲击环）、技能 / 普攻 / 暴击伤害
    const evs: any[] = [];
    if (f % 97 === 5) evs.push({ t: 'anim', u: ch[(f / 97 | 0) % ch.length], clip: 'R' });
    if (f % 7 === 0) { const s = ch[f % ch.length], t = f % 21 === 0 ? Wd.tower : ch[(f + 1) % ch.length]; evs.push({ t: 'damage', src: s, u: t, amount: 50, slot: f % 14 === 0 ? (f % 28 === 0 ? 'R' : 'Q') : undefined, atk: f % 14 !== 0, crit: f % 35 === 0 }); }
    for (const e of evs) X.fx.onEvent(e);
    // 弹道：每 6 帧一发，活 20～50 帧，偶尔中途 alive=false
    if (f % 6 === 0) { const o = ch[(f / 6 | 0) % ch.length]; Wd.W.projectiles.push({ id: Wd === WA ? pid : pid, owner: f % 30 === 0 ? Wd.tower : o, x: o.x, z: o.z, px: o.x, pz: o.z, y: f % 4 ? 100 : 0, width: (f % 5) * 30, alive: true, born: f, life: 20 + f % 31, vx: Math.sin(f) * 30, vz: Math.cos(f) * 30 }); }
    for (const p of Wd.W.projectiles) { p.px = p.x; p.pz = p.z; p.x += p.vx; p.z += p.vz; if (f - p.born === 15 && p.id % 9 === 0) p.alive = false; }
    Wd.W.projectiles = Wd.W.projectiles.filter((p: any) => f - p.born < p.life);
    X.fx.update(Wd.W as any, 1 / 30, (f % 4) / 4);
  }
  if (f % 6 === 0) pid++;
  frames++;
  cmp(A.fx.root, B.fx.root, 'combat f' + f);
  assert.deepEqual(A.fx.stats, B.fx.stats, 'combat f' + f + ' stats'); assert.deepEqual(A.fx.active(), B.fx.active(), 'combat f' + f + ' active');
  A.fx.applyShake(A.camera, 1 / 30); B.fx.applyShake(B.camera, 1 / 30); for (const c of ['x', 'y', 'z'] as const) num(A.camera.position[c], B.camera.position[c], 'f' + f + ' shake cam.' + c); A.fx.restoreCamera(A.camera); B.fx.restoreCamera(B.camera);
}
const cst = { ...A.fx.stats };
// ---- aimGlow
const pa = new THREE.Group(), pb = new THREE.Group(); const h = (x: number, z: number) => Math.sin(x * 0.001) * 20 + z * 0.002;
const ga = new GN.AimGlow(pa, h), gb = new GO.AimGlow(pb, h); let gframes = 0; const stA = ga.stats;
for (let f = 0; f < 300; f++) {
  for (const g of [ga, gb]) { g.tick(1 / 60); g.begin(); const nl = f % 4, nc = (f >> 2) % 3;
    for (let i = 0; i < nl; i++) g.line(100 * i, 50 * f % 900, Math.cos(f * 0.1 + i), Math.sin(f * 0.1 + i), 60 + i * 20 + (f % 3) * 10, 600 + 50 * i, 90);
    for (let i = 0; i < nc; i++) g.circle(300 + 10 * f, 200 - 7 * i, 150 + 40 * i + (f % 5) * 8, i % 2 ? 'range' : 'aoe');
    if (f % 50 === 49) g.hide(); else g.end(); }
  for (const k of ['lines', 'circles', 'verts'] as const) num((ga.stats as any)[k], (gb.stats as any)[k], 'aim f' + f + ' stats.' + k);
  cmp(pa, pb, 'aim f' + f); gframes++;
}
assert.ok(ga.stats === stA, 'aimGlow.stats 应原地改写（同一个对象）');
console.log('PASS：combatFx ' + frames + ' 帧（光束 ' + cst.beams + '、爆发 ' + cst.bursts + '、贴花 ' + cst.decals + '、丝带 ' + cst.trails + '、屏震 ' + cst.shakes + '）+ aimGlow ' + gframes + ' 帧，对拍 ' + objs + ' 个对象帧（变换 / uniform / 丝带与地面网格缓冲）、stats、active()、屏震相机逐值相同');
process.exit(0);
