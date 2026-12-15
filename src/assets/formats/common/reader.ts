/** 小端二进制读取器（浏览器和 Node 通用，不依赖 three） */
export class BinReader {
  readonly dv: DataView;
  readonly u8a: Uint8Array;
  p = 0;
  constructor(b: Uint8Array) {
    this.u8a = b;
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  get length() { return this.u8a.byteLength; }
  get left() { return this.u8a.byteLength - this.p; }
  u8() { return this.dv.getUint8(this.p++); }
  u16() { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i16() { const v = this.dv.getInt16(this.p, true); this.p += 2; return v; }
  u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  vec3(): [number, number, number] { return [this.f32(), this.f32(), this.f32()]; }
  quat(): [number, number, number, number] { return [this.f32(), this.f32(), this.f32(), this.f32()]; }
  bytes(n: number) { const b = this.u8a.subarray(this.p, this.p + n); this.p += n; return b; }
  /** 定长 ASCII，截断到第一个 \0 */
  fixedStr(n: number) { const b = this.bytes(n); let e = 0; while (e < b.length && b[e]) e++; return latin1(b.subarray(0, e)); }
  /** u16 长度前缀字符串（lolking） */
  str16() { return latin1(this.bytes(this.u16())); }
  cstrAt(off: number) { let e = off; while (e < this.u8a.length && this.u8a[e]) e++; return latin1(this.u8a.subarray(off, e)); }
  seek(p: number) { this.p = p; return this; }
}
export function latin1(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }

/** Riot 关节名哈希（ELF hash，小写） */
export function elfHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 4) + s.toLowerCase().charCodeAt(i)) >>> 0;
    const g = h & 0xf0000000;
    if (g) h ^= g >>> 24;
    h &= ~g >>> 0;
  }
  return h >>> 0;
}
