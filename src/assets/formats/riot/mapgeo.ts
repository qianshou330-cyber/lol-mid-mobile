/**
 * Riot .mapgeo（OEGM）解析，支持 v13–v18（嚎哭深渊当前为 v17）。字段顺序参考 LeagueToolkit EnvironmentAsset。
 * 只解析网格段（顶点声明、顶点/索引缓冲、网格、子网格、烘焙光照通道），场景图和平面反射跳过。
 */
import { BinReader } from '../common/reader';

export const enum ElemName { Position = 0, BlendWeight, Normal, FogCoordinate, PrimaryColor, SecondaryColor, BlendIndex, Texcoord0, Texcoord1, Texcoord2, Texcoord3, Texcoord4, Texcoord5, Texcoord6, Texcoord7 }
export const ELEM_FORMAT_SIZE = [4, 8, 12, 16, 4, 4, 4, 4, 8, 8, 2, 3, 4];
export interface VertexDecl { usage: number; elements: { name: number; format: number; offset: number }[]; stride: number }
export interface Channel { texture: string; scale: [number, number]; bias: [number, number] }
export interface MapPrimitive { hash: number; material: string; startIndex: number; indexCount: number; minVertex: number; maxVertex: number }
export interface MapMesh {
  id: number; vertexCount: number; declId: number; vbIds: number[]; indexCount: number; ibId: number;
  visibility: number; visibilityController: number; primitives: MapPrimitive[]; disableBackfaceCulling: boolean;
  bbox: { min: number[]; max: number[] }; transform: number[]; quality: number; layerTransition: number; renderFlags: number;
  bakedLight: Channel; stationaryLight: Channel; textureOverrides: { index: number; texture: string }[]; bakedPaintScale: number[]; bakedPaintBias: number[];
}
export interface MapGeo {
  version: number; samplers: { index: number; name: string }[]; decls: VertexDecl[];
  vertexBuffers: Uint8Array[]; indexBuffers: Uint16Array[]; meshes: MapMesh[];
}

export function parseMapgeo(b: Uint8Array): MapGeo {
  const r = new BinReader(b);
  const sized = () => { const n = r.i32(); return r.fixedStr(n); };
  if (r.fixedStr(4) !== 'OEGM') throw new Error('mapgeo: bad magic');
  const version = r.i32();
  if (version < 13 || version > 18) throw new Error('mapgeo: unsupported version ' + version);
  const samplers: MapGeo['samplers'] = [];
  if (version >= 17) { const n = r.i32(); for (let i = 0; i < n; i++) samplers.push({ index: r.i32(), name: sized() }); }
  else { samplers.push({ index: 0, name: sized() }); samplers.push({ index: 1, name: sized() }); }
  const decls: VertexDecl[] = [];
  const nd = r.u32();
  for (let i = 0; i < nd; i++) {
    const usage = r.u32(), cnt = r.u32(); const elements = []; let off = 0;
    for (let k = 0; k < 15; k++) { const name = r.u32(), format = r.u32(); if (k < cnt) { elements.push({ name, format, offset: off }); off += ELEM_FORMAT_SIZE[format]; } }
    decls.push({ usage, elements, stride: off });
  }
  const vertexBuffers: Uint8Array[] = []; const nvb = r.u32();
  for (let i = 0; i < nvb; i++) { r.u8(); const s = r.u32(); vertexBuffers.push(r.bytes(s)); }
  const indexBuffers: Uint16Array[] = []; const nib = r.u32();
  for (let i = 0; i < nib; i++) { r.u8(); const s = r.i32(); const raw = r.bytes(s); indexBuffers.push(new Uint16Array(raw.slice().buffer)); }
  const meshes: MapMesh[] = []; const nm = r.u32();
  const channel = (): Channel => ({ texture: sized(), scale: [r.f32(), r.f32()], bias: [r.f32(), r.f32()] });
  for (let id = 0; id < nm; id++) {
    const vertexCount = r.i32(); const ndc = r.u32(); const declId = r.i32(); const vbIds: number[] = [];
    for (let i = 0; i < ndc; i++) vbIds.push(r.i32());
    const indexCount = r.u32(), ibId = r.i32();
    const visibility = r.u8();
    if (version >= 18) r.u32();
    const visibilityController = version >= 15 ? r.u32() : 0;
    const primitives: MapPrimitive[] = []; const ns = r.u32();
    for (let i = 0; i < ns; i++) primitives.push({ hash: r.u32(), material: sized(), startIndex: r.i32(), indexCount: r.i32(), minVertex: r.i32(), maxVertex: r.i32() });
    const disableBackfaceCulling = r.u8() !== 0;
    const bbox = { min: r.vec3(), max: r.vec3() };
    const transform: number[] = []; for (let i = 0; i < 16; i++) transform.push(r.f32());
    const quality = r.u8();
    const layerTransition = r.u8(); const renderFlags = version < 16 ? r.u8() : r.u16();
    const bakedLight = channel(), stationaryLight = channel();
    const textureOverrides: MapMesh['textureOverrides'] = []; let bakedPaintScale = [1, 1], bakedPaintBias = [0, 0];
    if (version >= 17) {
      const n = r.i32(); for (let i = 0; i < n; i++) textureOverrides.push({ index: r.i32(), texture: sized() });
      bakedPaintScale = [r.f32(), r.f32()]; bakedPaintBias = [r.f32(), r.f32()];
    } else { const bp = channel(); textureOverrides.push({ index: 0, texture: bp.texture }); bakedPaintScale = bp.scale; bakedPaintBias = bp.bias; }
    meshes.push({ id, vertexCount, declId, vbIds, indexCount, ibId, visibility, visibilityController, primitives, disableBackfaceCulling, bbox, transform, quality, layerTransition, renderFlags, bakedLight, stationaryLight, textureOverrides, bakedPaintScale, bakedPaintBias });
  }
  return { version, samplers, decls, vertexBuffers, indexBuffers, meshes };
}

/** 读取某个网格的一个顶点属性为 Float32Array（只支持 float 和 8888 打包格式） */
export function readAttribute(g: MapGeo, m: MapMesh, name: number): { data: Float32Array; size: number } | null {
  for (let k = 0; k < m.vbIds.length; k++) {
    const decl = g.decls[m.declId + k]; const el = decl.elements.find(e => e.name === name); if (!el) continue;
    const vb = g.vertexBuffers[m.vbIds[k]]; const dv = new DataView(vb.buffer, vb.byteOffset, vb.byteLength);
    const size = el.format <= 3 ? el.format + 1 : 4; const out = new Float32Array(m.vertexCount * size);
    for (let v = 0; v < m.vertexCount; v++) {
      const o = v * decl.stride + el.offset;
      if (el.format <= 3) for (let c = 0; c < size; c++) out[v * size + c] = dv.getFloat32(o + c * 4, true);
      else if (el.format === 4) { out[v * 4] = dv.getUint8(o + 2) / 255; out[v * 4 + 1] = dv.getUint8(o + 1) / 255; out[v * 4 + 2] = dv.getUint8(o) / 255; out[v * 4 + 3] = dv.getUint8(o + 3) / 255; }
      else for (let c = 0; c < 4; c++) out[v * 4 + c] = dv.getUint8(o + c) / 255;
    }
    return { data: out, size };
  }
  return null;
}
