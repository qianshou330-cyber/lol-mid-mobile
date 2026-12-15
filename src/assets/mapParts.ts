/**
 * 峡谷手机版 B1（程序2）：map.bin 分 5 段并行加载（INTERFACE v1.1 §4）。不依赖 DOM / three，fetch 和 sleep 可注入，方便 tools/assets/map_parts_test.ts 单测。
 * - 5 段同时下（并发 ≤ 5），每段到了立刻解压，直接在解压结果上建最终 TypedArray（不 concat、不 slice，不复制第二份）。
 * - 单段独立重试：首次失败后最多再试 3 次，退避 0.5s / 1s / 2s；HTTP 404 不重试直接失败；解压后字节数和 parts.size 不符也算失败（会重试）。
 * - 任一段最终失败 → 取消其它段（AbortController）并整体 reject：不允许半张地图进局。
 * - 压缩 ArrayBuffer、解压中间结果只活在单次尝试的局部变量里，用完即丢。
 */
import { maybeGunzip } from './gunzip';

export type MapPartKey = 'position' | 'uv' | 'lmuv' | 'color' | 'index';
export interface MapPart { file: string; key: MapPartKey; size: number; gzSize: number }
export interface MapPartArrays { position: Float32Array; uv: Float32Array; lmuv: Uint16Array; color: Uint8Array; index: Uint32Array }
export interface PartLoadOpts {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  /** 进度：按 gzSize 累计（某段下完才计入） */
  onProgress?: (loaded: number, total: number) => void;
  /** 重试日志（测试 / 调试用） */
  onRetry?: (file: string, attempt: number, err: string) => void;
}
export const PART_RETRY_DELAYS = [500, 1000, 2000] as const;
export const MAX_PARALLEL_PARTS = 5;

export class PartHttpError extends Error { constructor(public status: number, url: string) { super(`${status} ${url}`); } }

const CTOR = { position: Float32Array, uv: Float32Array, lmuv: Uint16Array, color: Uint8Array, index: Uint32Array } as const;

/** 下一段：成功返回解压后的 ArrayBuffer（长度已核对） */
async function fetchPart(url: string, part: MapPart, o: Required<Pick<PartLoadOpts, 'fetch' | 'sleep'>> & PartLoadOpts, signal: AbortSignal): Promise<ArrayBuffer> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new Error('aborted');
    try {
      const r = await o.fetch(url, { signal });
      if (!r.ok) throw new PartHttpError(r.status, url);
      const buf = await maybeGunzip(await r.arrayBuffer());
      if (buf.byteLength !== part.size) throw new Error(`size ${buf.byteLength} != ${part.size} ${url}`);
      return buf;
    } catch (e) {
      if (signal.aborted) throw e;
      if (e instanceof PartHttpError && e.status === 404) throw e; // 404：文件就不存在，重试没意义
      if (attempt >= PART_RETRY_DELAYS.length) throw e;
      o.onRetry?.(part.file, attempt + 1, String((e as Error)?.message ?? e));
      await o.sleep(PART_RETRY_DELAYS[attempt]);
    }
  }
}

/** base 不带结尾斜杠，例如 /riot/map/map11 */
export async function loadMapParts(base: string, parts: MapPart[], opts: PartLoadOpts = {}): Promise<MapPartArrays> {
  const o = { fetch: opts.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i)), sleep: opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms))), ...opts } as Required<Pick<PartLoadOpts, 'fetch' | 'sleep'>> & PartLoadOpts;
  const keys = new Set(parts.map(p => p.key));
  if (parts.length !== 5 || keys.size !== 5) throw new Error(`map parts 需要 5 段，实际 ${parts.map(p => p.key).join(',')}`);
  if (parts.length > MAX_PARALLEL_PARTS) throw new Error('parts 超过并发上限');
  const total = parts.reduce((a, p) => a + p.gzSize, 0); let loaded = 0;
  const ac = new AbortController();
  const out: Partial<MapPartArrays> = {};
  try {
    await Promise.all(parts.map(async p => {
      const buf = await fetchPart(`${base}/${p.file}`, p, o, ac.signal);
      const C = CTOR[p.key];
      if (buf.byteLength % C.BYTES_PER_ELEMENT) throw new Error(`${p.file} 字节数不是 ${C.BYTES_PER_ELEMENT} 的倍数`);
      (out as any)[p.key] = new C(buf); // 视图直接包住解压结果：offset 0，天然对齐，不复制
      loaded += p.gzSize; o.onProgress?.(loaded, total);
    }));
  } catch (e) { ac.abort(); throw e; }
  return out as MapPartArrays;
}
