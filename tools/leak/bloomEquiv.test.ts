// r3 alloc_p3：src/render/bloom.ts（每帧 new Color / Vector2、ws 数组 + reduce + map、't' + i 拼串 → 实例级复用）对拍。新（src/render/bloom.ts）与旧（tools/leak/ref5223549/bloom.ts = 5223549 原文）
// 用假渲染器记下每一帧的全部调用（setRenderTarget 目标、clear、render 时 quad 的材质和它全部 uniform 的值——贴图按「哪个离屏缓冲」记）、离屏缓冲尺寸、清屏色恢复值，
// 逐帧逐值比较；参数覆盖 mips 1～6、radius / threshold / strength / clamp 多组、画布尺寸变化、enabled 开关。运行：npx tsx tools/leak/bloomEquiv.test.ts
import assert from 'node:assert/strict';
const THREE = await import('three');
const { Bloom: BN } = await import('../../src/render/bloom');
const { Bloom: BO } = await import('./ref5223549/bloom');
function fake(size: { w: number; h: number }, log: any[]) {
  let rt: any = null; const cc = new THREE.Color(0.1, 0.2, 0.3); let ca = 0.7;
  const R: any = { autoClear: true, getDrawingBufferSize: (v: any) => v.set(size.w, size.h), getRenderTarget: () => rt, setRenderTarget: (t: any) => { rt = t; log.push(['rt', t]); },
    getClearColor: (c: any) => c.copy(cc), getClearAlpha: () => ca, setClearColor: (c: any, a: number) => { cc.set(c); ca = a; log.push(['cc', cc.r, cc.g, cc.b, a]); }, clear: (...a: any[]) => log.push(['clear', ...a]),
    render: (s: any, cam: any) => { const q = s.children?.[0]; const m = q?.material; const u: any[] = []; if (m?.uniforms) for (const k of Object.keys(m.uniforms).sort()) { const v = m.uniforms[k].value; u.push(k, v?.isTexture ? v : Array.isArray(v) ? [...v] : v?.isVector2 ? [v.x, v.y] : v); } log.push(['render', s.isScene ? 'quad' : s, cam, m?.fragmentShader?.length ?? null, u]); } };
  return R;
}
const num = (a: any, b: any, w: string) => assert.ok(Object.is(a, b), w + ': ' + a + ' vs ' + b);
function label(B: any, x: any): any { if (x === null || x === undefined) return x; if (x === B.cam) return 'bloomCam'; if (x === B.fx || x === B.fx.texture) return 'fx' + (x.isTexture ? '.tex' : ''); for (let i = 0; i < 6; i++) { for (const [n, arr] of [['a', B.a], ['b', B.b]] as const) { if (x === arr[i]) return n + i; if (x === arr[i].texture) return n + i + '.tex'; } } return x; }
function deep(Ba: any, a: any, Bb: any, b: any, w: string) {
  a = label(Ba, a); b = label(Bb, b);
  if (Array.isArray(a)) { assert.ok(Array.isArray(b), w + ' array'); num(a.length, b.length, w + ' len'); for (let i = 0; i < a.length; i++) deep(Ba, a[i], Bb, b[i], w + '[' + i + ']'); return; }
  if (typeof a === 'number' || typeof a === 'string' || typeof a === 'boolean' || a == null) { num(a, b, w); return; }
  assert.ok(a === b, w + ' 对象不同');
}
let frames = 0, calls = 0;
const roots = [new THREE.Group()]; const scene = new THREE.Scene(); scene.add(roots[0]); const cam = new THREE.PerspectiveCamera();
for (const mips of [1, 2, 3, 4, 5, 6]) for (const radius of [0, 0.35, 1, 0.8123]) for (const [thr, str, clamp] of [[0.6, 0.9, 0], [1.05, 0.33, 4], [0.2, 1.7, 0.5]]) {
  const o = { enabled: true, threshold: thr, strength: str, radius, resolution: 0.5, mips, clamp };
  const size = { w: 1280, h: 720 }; const la: any[] = [], lb: any[] = [];
  const A: any = new BN(fake(size, la) as any, { ...o }), B: any = new BO(fake(size, lb) as any, { ...o });
  for (let f = 0; f < 6; f++) {
    if (f === 2) { size.w = 853; size.h = 393; } if (f === 4) { A.o.enabled = B.o.enabled = false; } if (f === 5) { A.o.enabled = B.o.enabled = true; A.o.radius = B.o.radius = radius / 2; }
    la.length = 0; lb.length = 0; A.render(cam, roots); B.render(cam, roots); frames++;
    num(la.length, lb.length, 'calls'); for (let i = 0; i < la.length; i++) deep(A, la[i], B, lb[i], 'mips' + mips + ' r' + radius + ' f' + f + ' #' + i); calls += la.length;
    for (const k of ['a', 'b']) for (let i = 0; i < 6; i++) { num(A[k][i].width, B[k][i].width, k + i + '.w'); num(A[k][i].height, B[k][i].height, k + i + '.h'); }
    num(A.fx.width, B.fx.width, 'fx.w'); num(A.fx.height, B.fx.height, 'fx.h');
    const wa = A.mComp.uniforms.w.value, wb = B.mComp.uniforms.w.value; for (let i = 0; i < 6; i++) num(wa[i], wb[i], 'w[' + i + ']');
  }
}
console.log('PASS：' + frames + ' 帧（mips 1～6 × radius 4 组 × 阈值 / 强度 / clamp 3 组，含尺寸变化与开关），' + calls + ' 次渲染器调用逐值相同（目标缓冲、清屏、每个 pass 的全部 uniform、合成权重、离屏缓冲尺寸、清屏色恢复）');
process.exit(0);
