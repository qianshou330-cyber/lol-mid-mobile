// r3 alloc_p2 微基准：真实 ahri_skin0 单位视图的创建分配量（字节/实例）+ 一次 sample 的分配量。运行：node --expose-gc --import tsx --min-semi-space-size=256 --max-semi-space-size=256 tools/leak/bench_unitview_alloc.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';

const ROOT = resolve(import.meta.dirname, '../../assets_riot/public/riot');
const ID = 'ahri_skin0';
if (!existsSync(resolve(ROOT, 'units', ID, 'unit.json'))) { console.log('SKIP：本地没有', ID, '素材'); process.exit(0); }
(globalThis as any).fetch = async (url: string) => {
  const f = resolve(ROOT, url.replace(/^\/riot\//, '')); if (!existsSync(f)) return { ok: false, status: 404 } as any;
  const buf = readFileSync(f); const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return { ok: true, status: 200, arrayBuffer: async () => ab, json: async () => JSON.parse(buf.toString('utf8')) } as any;
};
const { UnitView } = await import('../../src/render/unitView');
const renderer = { extensions: { has: () => true } } as unknown as THREE.WebGLRenderer;
const gc = (globalThis as any).gc as () => void;
const first = await UnitView.create(renderer, ID, 'hero'); // 预热：共享几何 / 材质 / 解码缓存都建好，之后只测「实例」本身
const keep: unknown[] = [first]; gc(); const h0 = process.memoryUsage().heapUsed; const N = 40;
for (let i = 0; i < N; i++) keep.push(await UnitView.create(renderer, ID, 'hero'));
const h1 = process.memoryUsage().heapUsed; console.log('单位视图创建（ahri_skin0，211 骨骼） 字节/实例', ((h1 - h0) / N).toFixed(0));
const v = keep[1] as any; const out = new Float32Array(211 * 10); const fake = { hashes: new Uint32Array(0), frameCount: 1, fps: 30, data: new Float32Array(0) } as any; const map = new Int32Array(0);
for (let i = 0; i < 2000; i++) v.sample(fake, map, 0, out); gc(); const s0 = process.memoryUsage().heapUsed; for (let i = 0; i < 20000; i++) v.sample(fake, map, 0, out); const s1 = process.memoryUsage().heapUsed;
console.log('sample()（仅 rest 拷贝部分，无动作轨道） 字节/次', ((s1 - s0) / 20000).toFixed(1));
process.exit(0);
