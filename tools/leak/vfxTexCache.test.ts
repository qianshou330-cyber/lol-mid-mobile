// r3 alloc_p2：AssetCache.texture（runtime.ts:98）每局创建量实测。运行：npx tsx tools/leak/vfxTexCache.test.ts
// 用真实的 StructureVfx / AssetCache，fetch / document 打桩，造 N 个贴图键；模拟「开局 preload → 回大厅 unloadPacks」重复多局，数 three Texture 构造次数。
import assert from 'node:assert/strict';
const N = 4600;
const tex: Record<string, string> = {}; for (let i = 0; i < N; i++) tex['t/k' + i + '.dds'] = 'u' + i + '.png';
const J = (o: unknown) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => o });
(globalThis as any).fetch = async (u: string) => (String(u).endsWith('assets.json') ? J({ tex, mesh: {}, skinned: {} }) : J({ systems: {}, structures: {} }));
(globalThis as any).document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }) };
(globalThis as any).window = globalThis;
const THREE = await import('three');
let made = 0; // 数 Texture 构造（构造里 this.isTexture = true）
Object.defineProperty(THREE.Texture.prototype, 'isTexture', { set(v) { made++; Object.defineProperty(this, 'isTexture', { value: v, writable: true, configurable: true, enumerable: true }); }, get() { return undefined; }, configurable: true });
const { StructureVfx } = await import('../../src/render/vfx/runtime');
const sv = new StructureVfx(new THREE.Scene(), {} as any);
const per: number[] = [];
for (let r = 0; r < 4; r++) { const m0 = made; await sv.preload(); per.push(made - m0); sv.unloadPacks(); }
console.log('每局（preload + unloadPacks）新建 Texture 数：', per.join(', '), '（键数 ' + N + '）');
assert.equal(per[0], N); assert.deepEqual(per.slice(1), [0, 0, 0]);
console.log('PASS：同一个 AssetCache 里 texture() 按键缓存，第 2 局起不再新建（unload 只 dispose，不清缓存条目）');
process.exit(0);
