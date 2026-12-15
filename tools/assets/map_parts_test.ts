// 峡谷手机版 B1：map.bin 分段加载（src/assets/mapParts.ts）的失败重试 / 并发 / 不复制 单测。不起浏览器、不联网：fetch 注入为读本机文件，可按段注入故障。
// 用法：npx tsx tools/assets/map_parts_test.ts [产物 riot 目录=.gap_assets/public/riot] [地图 id=map11]
// 先跑：python3 tools/assets/map_parts.py assets_riot/public/riot .gap_assets/public/riot map11
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { loadMapParts, PART_RETRY_DELAYS, type MapPart } from '../../src/assets/mapParts';

const OUT = process.argv[2] ?? '.gap_assets/public/riot', ID = process.argv[3] ?? 'map11';
const SRC = 'assets_riot/public/riot';
const dir = `${OUT}/map/${ID}`; const m = JSON.parse(readFileSync(`${dir}/map.json`, 'utf8'));
const parts: MapPart[] = m.parts;
let raw = readFileSync(`${SRC}/map/${ID}/map.bin`); if (raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw);
const md5 = (b: Uint8Array) => createHash('md5').update(b).digest('hex');
const files = new Map(parts.map(p => [p.file, readFileSync(`${dir}/${p.file}`)]));

type Fault = (file: string, attempt: number) => 'ok' | 404 | 500 | 'net' | 'trunc';
function harness(fault: Fault = () => 'ok') {
  const calls = new Map<string, number>(); const sleeps: number[] = []; let inflight = 0, maxIn = 0; const retries: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const f = url.split('/').pop()!; const k = (calls.get(f) ?? 0) + 1; calls.set(f, k);
    inflight++; maxIn = Math.max(maxIn, inflight);
    try {
      await new Promise(r => setTimeout(r, 5));
      if ((init?.signal as AbortSignal | undefined)?.aborted) throw new Error('aborted');
      const r = fault(f, k);
      if (r === 'net') throw new TypeError('Failed to fetch');
      if (r === 404 || r === 500) return new Response('x', { status: r });
      const b = files.get(f)!;
      return new Response(r === 'trunc' ? b.subarray(0, b.length >> 1) : b);
    } finally { inflight--; }
  };
  const sleep = async (ms: number) => { sleeps.push(ms); };
  let lastProg = [0, 0];
  return { opts: { fetch, sleep, onProgress: (l: number, t: number) => { lastProg = [l, t]; }, onRetry: (f: string, k: number, e: string) => retries.push(`${f}#${k}:${e}`) }, calls, sleeps, retries, get maxIn() { return maxIn; }, get prog() { return lastProg; } };
}
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const base = `/riot/map/${ID}`;
const total = parts.reduce((a, p) => a + p.gzSize, 0);

// 1. 正常：5 段同时下，拼回和源 map.bin 逐字节一致，进度累计到 gzTotal，每段视图正好覆盖自己的 buffer（没有多余复制）
{
  const h = harness(); const a = await loadMapParts(base, parts, h.opts);
  const L = m.layout; const keys = ['position', 'uv', 'lmuv', 'color', 'index'] as const;
  const same = keys.every(k => { const v = a[k]; const src = raw.subarray(L[k][0], L[k][0] + L[k][1]); return md5(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) === md5(src); });
  check('正常加载：5 段逐字节等于 map.bin 对应 layout', same);
  check('并发：同时在途最多 5 个、且 5 段同时发出', h.maxIn === 5, `maxInflight=${h.maxIn}`);
  check('进度按 gzSize 累计到总数', h.prog[0] === total && h.prog[1] === total, `${h.prog[0]}/${h.prog[1]}`);
  const noCopy = keys.every(k => a[k].byteOffset === 0 && a[k].byteLength === a[k].buffer.byteLength) && new Set(keys.map(k => a[k].buffer)).size === 5;
  check('不复制第二份：每段 TypedArray 直接包住各自解压结果（offset 0、长度 = buffer）', noCopy);
  check('类型', a.position instanceof Float32Array && a.uv instanceof Float32Array && a.lmuv instanceof Uint16Array && a.color instanceof Uint8Array && a.index instanceof Uint32Array, `vertex=${a.position.length / 3} 期望 ${m.vertexCount}，index=${a.index.length} 期望 ${m.indexCount}`);
  check('顶点数 / 索引数与 map.json 一致', a.position.length / 3 === m.vertexCount && a.index.length === m.indexCount);
}
// 2. 单段 500 两次后成功 → 成功，该段请求 3 次，退避 0.5s、1s
{
  const h = harness((f, k) => (f === 'map.uv.bin' && k <= 2 ? 500 : 'ok'));
  const a = await loadMapParts(base, parts, h.opts);
  check('500 ×2 后成功', a.uv.length * 4 === parts.find(p => p.key === 'uv')!.size && h.calls.get('map.uv.bin') === 3 && h.sleeps.join() === '500,1000', `请求=${h.calls.get('map.uv.bin')} 退避=${h.sleeps}`);
  check('其它段不受影响（各 1 次）', parts.filter(p => p.key !== 'uv').every(p => h.calls.get(p.file) === 1));
}
// 3. 404 不重试，整张地图失败
{
  const h = harness(f => (f === 'map.index.bin' ? 404 : 'ok')); let err = '';
  try { await loadMapParts(base, parts, h.opts); } catch (e) { err = String((e as Error).message); }
  check('404 不重试、整体失败', err.startsWith('404') && h.calls.get('map.index.bin') === 1 && h.sleeps.length === 0, `err=${err} 请求=${h.calls.get('map.index.bin')} 退避=${h.sleeps}`);
}
// 4. 网络错误一直失败：首次 + 重试 3 次（0.5/1/2s）后整体失败，不给半张地图
{
  const h = harness(f => (f === 'map.position.bin' ? 'net' : 'ok')); let err = '', got: unknown = null;
  try { got = await loadMapParts(base, parts, h.opts); } catch (e) { err = String((e as Error).message); }
  check('网络错误：重试 3 次后整体失败', got === null && err.includes('Failed to fetch') && h.calls.get('map.position.bin') === 4 && h.sleeps.join() === PART_RETRY_DELAYS.join(), `请求=${h.calls.get('map.position.bin')} 退避=${h.sleeps} 重试日志=${h.retries.length}`);
}
// 5. 截断（解压后长度不符 / gzip 损坏）→ 算失败并重试，第 2 次好了就成功
{
  const h = harness((f, k) => (f === 'map.color.bin' && k === 1 ? 'trunc' : 'ok'));
  let ok = false; try { await loadMapParts(base, parts, h.opts); ok = true; } catch (e) { console.log(' ', (e as Error).message); }
  check('截断包算失败并重试一次后成功', ok && h.calls.get('map.color.bin') === 2 && h.sleeps.join() === '500', `请求=${h.calls.get('map.color.bin')} 日志=${h.retries.join(' | ').slice(0, 160)}`);
}
// 6. 503 → 503 → 503 → 成功（第 4 次 = 最后一次重试）
{
  const h = harness((f, k) => (f === 'map.lmuv.bin' && k <= 3 ? 500 : 'ok'));
  let ok = false; try { await loadMapParts(base, parts, h.opts); ok = true; } catch { }
  check('第 3 次重试成功（边界）', ok && h.calls.get('map.lmuv.bin') === 4 && h.sleeps.join() === '500,1000,2000');
}
// 7. parts 不是 5 段 → 拒绝
{
  let err = ''; try { await loadMapParts(base, parts.slice(0, 4), harness().opts); } catch (e) { err = (e as Error).message; }
  check('段数不是 5 → 拒绝', err.includes('5 段'), err);
}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${ID}: ${results.length - bad}/${results.length} 通过`);
process.exit(bad ? 1 : 0);
