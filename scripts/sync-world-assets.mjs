#!/usr/bin/env node
/**
 * One-click sync & optimize script for official League of Legends world & VFX assets
 * from CommunityDragon (raw.communitydragon.org):
 *   1. Official 3D Minions (Blue/Red Melee & Caster), Multi-Stage Turrets (Base/Stage1/Stage2/Rubble),
 *      and Annie's Tibbers — converted from official .obj + diffuse .png into compact .glb files.
 *   2. Official Summoner's Rift SRX & Howling Abyss (ARAM) terrain/cliff/base/minimap textures (WebP).
 *   3. Official Riot hand-painted VFX particle/trail/decal textures for all 10 champions (WebP).
 *   4. Official Passive, Recall, and Multi-Stage Recast HUD skill icons (PNG).
 *
 * Usage: npm run sync-world
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CDRAGON = 'https://raw.communitydragon.org/latest/game/';
const ROOT = path.resolve(process.cwd(), 'public', 'assets');
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' };

async function fetchBuf(relOrUrl) {
  const url = relOrUrl.startsWith('http') ? relOrUrl : `${CDRAGON}${relOrUrl}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Resizes and encodes an image buffer using Python Pillow (installed on devbox/CI).
 * Supports 'webp' (for Three.js TextureLoader) and 'png' (for universal glTF 2.0 embedded textures).
 */
function transcodeImage(
  inputBuf,
  { maxSize = 512, format = 'webp', quality = 82, forceOpaque = false, radialEdgeFade = false } = {},
) {
  const py = `
import sys, io, math
from PIL import Image

raw = sys.stdin.buffer.read()
img = Image.open(io.BytesIO(raw))
if ${forceOpaque ? 'True' : 'False'}:
    img = img.convert('RGB')
elif img.mode not in ('RGB', 'RGBA'):
    img = img.convert('RGBA')

max_s = ${maxSize}
w, h = img.size
if max(w, h) > max_s:
    scale = max_s / max(w, h)
    img = img.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.LANCZOS)

if ${radialEdgeFade ? 'True' : 'False'}:
    img = img.convert('RGBA')
    px = img.load()
    w, h = img.size
    for y in range(h):
        ny = (y / max(1, h - 1)) * 2.0 - 1.0
        for x in range(w):
            nx = (x / max(1, w - 1)) * 2.0 - 1.0
            r, g, b, a = px[x, y]
            # Smooth 4-edge fade so non-black-border VFX textures never produce hard quad seams
            fx = max(0.0, min(1.0, (1.0 - abs(nx)) / 0.25))
            fy = max(0.0, min(1.0, (1.0 - abs(ny)) / 0.25))
            fade = (fx * fx * (3.0 - 2.0 * fx)) * (fy * fy * (3.0 - 2.0 * fy))
            px[x, y] = (r, g, b, int(a * fade))

out = io.BytesIO()
fmt = '${format}'
if fmt == 'webp':
    img.save(out, format='WEBP', quality=${quality}, method=5)
elif fmt == 'jpeg':
    img.convert('RGB').save(out, format='JPEG', quality=${quality}, optimize=True)
else:
    if img.mode == 'RGBA':
        # Check if alpha channel is actually used
        extrema = img.getextrema()[3]
        if extrema == (255, 255):
            img = img.convert('RGB')
    img.save(out, format='PNG', optimize=True)
sys.stdout.buffer.write(out.getvalue())
`;
  return execFileSync('python3', ['-c', py], { input: inputBuf, maxBuffer: 32 * 1024 * 1024 });
}

/**
 * Parses one or more Wavefront .obj texts into indexed Float32Arrays (pos, norm, uv) and indices.
 * Supports groundMode: 'minY' | 'zeroY' | 'centerY', underground clamping, and normalization scale.
 */
function parseObjToGeometry(objTextsInput, opts = {}) {
  const objTexts = Array.isArray(objTextsInput) ? objTextsInput : [objTextsInput];
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (const objText of objTexts) {
    const rawV = [];
    const rawVt = [];
    const rawVn = [];
    const triFaces = [];

    for (const line of objText.split(/\r?\n/)) {
      if (line.startsWith('v ')) {
        const p = line.trim().split(/\s+/);
        rawV.push([parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
      } else if (line.startsWith('vt ')) {
        const p = line.trim().split(/\s+/);
        rawVt.push([parseFloat(p[1]), parseFloat(p[2])]);
      } else if (line.startsWith('vn ')) {
        const p = line.trim().split(/\s+/);
        rawVn.push([parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
      } else if (line.startsWith('f ')) {
        const tokens = line.trim().split(/\s+/).slice(1);
        const poly = tokens.map((tok) => {
          const parts = tok.split('/');
          const vi = parseInt(parts[0], 10);
          const ti = parts[1] ? parseInt(parts[1], 10) : 0;
          const ni = parts[2] ? parseInt(parts[2], 10) : 0;
          return [
            vi < 0 ? rawV.length + vi : vi - 1,
            ti < 0 ? rawVt.length + ti : ti - 1,
            ni < 0 ? rawVn.length + ni : ni - 1,
          ];
        });
        for (let i = 1; i + 1 < poly.length; i++) {
          triFaces.push([poly[0], poly[i], poly[i + 1]]);
        }
      }
    }

    const keyToIdx = new Map();
    for (const tri of triFaces) {
      for (const [vi, ti, ni] of tri) {
        const key = `${vi}/${ti}/${ni}`;
        let idx = keyToIdx.get(key);
        if (idx === undefined) {
          idx = positions.length / 3;
          keyToIdx.set(key, idx);
          const v = rawV[vi] ?? [0, 0, 0];
          const t = ti >= 0 && rawVt[ti] ? rawVt[ti] : [0, 0];
          const n = ni >= 0 && rawVn[ni] ? rawVn[ni] : [0, 1, 0];
          positions.push(v[0], v[1], v[2]);
          // CommunityDragon .obj exports retain Riot DirectX top-left UV origin, which already matches glTF 2.0!
          uvs.push(t[0], t[1]);
          const nlen = Math.hypot(n[0], n[1], n[2]) || 1;
          normals.push(n[0] / nlen, n[1] / nlen, n[2] / nlen);
        }
        indices.push(idx);
      }
    }
  }

  // Compute bounds over actually used vertices
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const centerX = opts.fixedCenterX ?? (minX + maxX) * 0.5;
  const centerZ = opts.fixedCenterZ ?? (minZ + maxZ) * 0.5;
  const groundY =
    opts.groundMode === 'zeroY'
      ? 0
      : opts.groundMode === 'centerY'
        ? (minY + maxY) * 0.5
        : (opts.fixedGroundY ?? minY);
  const refHeight =
    opts.fixedHeight ??
    Math.max(1, opts.groundMode === 'centerY' ? maxY - minY : maxY - groundY);
  const scale = (opts.targetHeight ?? 1.2) / refHeight;
  const clampMinRawY = opts.clampMinRawY ?? null;

  const posArr = new Float32Array(positions.length);
  const normArr = new Float32Array(normals);
  const uvArr = new Float32Array(uvs);

  let outMin = [Infinity, Infinity, Infinity];
  let outMax = [-Infinity, -Infinity, -Infinity];

  for (let i = 0; i < positions.length; i += 3) {
    const rawY = clampMinRawY !== null ? Math.max(clampMinRawY, positions[i + 1]) : positions[i + 1];
    const x = (positions[i] - centerX) * scale;
    const y = (rawY - groundY) * scale;
    const z = (positions[i + 2] - centerZ) * scale;
    posArr[i] = x;
    posArr[i + 1] = y;
    posArr[i + 2] = z;
    if (x < outMin[0]) outMin[0] = x;
    if (y < outMin[1]) outMin[1] = y;
    if (z < outMin[2]) outMin[2] = z;
    if (x > outMax[0]) outMax[0] = x;
    if (y > outMax[1]) outMax[1] = y;
    if (z > outMax[2]) outMax[2] = z;
  }

  const useUint16 = posArr.length / 3 < 65535;
  const idxArr = useUint16 ? new Uint16Array(indices) : new Uint32Array(indices);

  return {
    posArr,
    normArr,
    uvArr,
    idxArr,
    useUint16,
    min: outMin,
    max: outMax,
    rawBounds: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}

/**
 * Packs parsed geometry + embedded PNG/JPEG image into a valid binary glTF 2.0 (.glb) buffer.
 */
function buildGlb(geom, imageBuf, mimeType = 'image/jpeg', opts = {}) {
  const pad4 = (buf) => {
    const rem = buf.length % 4;
    if (rem === 0) return buf;
    return Buffer.concat([buf, Buffer.alloc(4 - rem)]);
  };

  const posBuf = pad4(Buffer.from(geom.posArr.buffer, geom.posArr.byteOffset, geom.posArr.byteLength));
  const normBuf = pad4(Buffer.from(geom.normArr.buffer, geom.normArr.byteOffset, geom.normArr.byteLength));
  const uvBuf = pad4(Buffer.from(geom.uvArr.buffer, geom.uvArr.byteOffset, geom.uvArr.byteLength));
  const idxBuf = pad4(Buffer.from(geom.idxArr.buffer, geom.idxArr.byteOffset, geom.idxArr.byteLength));
  const imgBuf = pad4(imageBuf);

  const offsets = [];
  let cursor = 0;
  for (const b of [posBuf, normBuf, uvBuf, idxBuf, imgBuf]) {
    offsets.push(cursor);
    cursor += b.length;
  }
  const binChunk = Buffer.concat([posBuf, normBuf, uvBuf, idxBuf, imgBuf]);

  const vCount = geom.posArr.length / 3;
  const iCount = geom.idxArr.length;

  const gltf = {
    asset: { version: '2.0', generator: 'lol-mid-mobile sync-world-assets' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: opts.name ?? 'Mesh' }],
    meshes: [
      {
        name: opts.name ?? 'Mesh',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
            indices: 3,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        name: 'OfficialMat',
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: opts.metallic ?? 0.08,
          roughnessFactor: opts.roughness ?? 0.78,
        },
        doubleSided: true,
      },
    ],
    textures: [{ sampler: 0, source: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images: [{ bufferView: 4, mimeType }],
    buffers: [{ byteLength: binChunk.length }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: geom.posArr.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: geom.normArr.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: geom.uvArr.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[3], byteLength: geom.idxArr.byteLength, target: 34963 },
      { buffer: 0, byteOffset: offsets[4], byteLength: imageBuf.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vCount, type: 'VEC3', min: geom.min, max: geom.max },
      { bufferView: 1, componentType: 5126, count: vCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: vCount, type: 'VEC2' },
      { bufferView: 3, componentType: geom.useUint16 ? 5123 : 5125, count: iCount, type: 'SCALAR' },
    ],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonRem = jsonBuf.length % 4;
  if (jsonRem !== 0) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(4 - jsonRem, 0x20)]);
  }

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binChunk]);
}

async function writeFileEnsure(dest, buf) {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
}

async function syncModels(syncedFiles) {
  console.log('\n[1/5] 同步并打包官方 3D 小兵（含炮车）、现代防御塔、塔顶魔晶、泉水方尖碑、提伯斯与魄罗 (.glb)...');

  // 1) Official SR Minions (Melee / Caster / Siege Cannon), Tibbers, Mage Crystals, Fountains & Poro
  const singleModels = [
    {
      out: 'world/minion_blue_melee.glb',
      obj: 'assets/characters/sru_orderminionmelee/skins/base/order_minion_melee/lambert1.obj',
      tex: 'assets/characters/sru_orderminionmelee/skins/base/orderminion_melee_tx_cm.png',
      targetHeight: 1.18,
      texSize: 512,
    },
    {
      out: 'world/minion_blue_caster.glb',
      obj: 'assets/characters/sru_orderminionranged/skins/base/order_minion_caster/lambert1.obj',
      tex: 'assets/characters/sru_orderminionranged/skins/base/orderminion_caster_tx_cm.png',
      targetHeight: 1.14,
      texSize: 512,
    },
    {
      out: 'world/minion_blue_siege.glb',
      obj: [
        'assets/characters/sru_orderminionsiege/skins/base/order_minion_siege/Cannon_Order_Mat.obj',
        'assets/characters/sru_orderminionsiege/skins/base/order_minion_siege/Minion_Order_Mat.obj',
      ],
      tex: 'assets/characters/sru_orderminionsiege/skins/base/order_minion_siege_tx_cm.png',
      targetHeight: 1.62,
      texSize: 512,
    },
    {
      out: 'world/minion_red_melee.glb',
      obj: 'assets/characters/sru_chaosminionmelee/skins/base/chaos_minion_melee/RedMinion_Caster_MD_Default3.obj',
      tex: 'assets/characters/sru_chaosminionmelee/skins/base/chaosminion_melee_tx_cm.png',
      targetHeight: 1.22,
      texSize: 512,
    },
    {
      out: 'world/minion_red_caster.glb',
      obj: 'assets/characters/sru_chaosminionranged/skins/base/chaos_minion_caster/RedMinion_Caster_MD_Default3.obj',
      tex: 'assets/characters/sru_chaosminionranged/skins/base/red_caster_tx_cm.png',
      targetHeight: 1.16,
      texSize: 512,
    },
    {
      out: 'world/minion_red_siege.glb',
      obj: 'assets/characters/sru_chaosminionsiege/skins/base/chaos_minion_siege/Cannon_Chaos_Mat.obj',
      tex: 'assets/characters/sru_chaosminionsiege/skins/base/chaos_minion_siege_tx_cm.png',
      targetHeight: 1.64,
      texSize: 512,
    },
    {
      out: 'world/tibbers.glb',
      obj: 'assets/characters/annietibbers/skins/base/annietibbers/AnnieTibbers_Base_MD_lambert2.obj',
      tex: 'assets/characters/annietibbers/skins/base/annietibbers_cm.png',
      targetHeight: 2.35,
      texSize: 512,
    },
    {
      out: 'world/turret_crystal_blue.glb',
      obj: 'assets/characters/sruap_magecrystal/skins/base/sruap_magecrystal/Crystal.obj',
      tex: 'assets/characters/sruap_magecrystal/skins/base/sruap_magecrystal_tx_cm_blue.png',
      targetHeight: 1.48,
      groundMode: 'centerY',
      texSize: 256,
      roughness: 0.25,
      metallic: 0.25,
    },
    {
      out: 'world/turret_crystal_red.glb',
      obj: 'assets/characters/sruap_magecrystal/skins/base/sruap_magecrystal/Crystal.obj',
      tex: 'assets/characters/sruap_magecrystal/skins/base/sruap_magecrystal_tx_cm.png',
      targetHeight: 1.48,
      groundMode: 'centerY',
      texSize: 256,
      roughness: 0.25,
      metallic: 0.25,
    },
    {
      out: 'world/fountain_blue.glb',
      obj: 'assets/characters/sruap_turret_order5/skins/base/sruap_turret_order5/SRUAP_OrderTurret5.obj',
      tex: 'assets/characters/sruap_turret_order5/skins/base/sruap_turret_pali5.png',
      targetHeight: 4.8,
      fixedGroundY: 180,
      clampMinRawY: 180,
      fixedHeight: 770,
      texSize: 512,
    },
    {
      out: 'world/fountain_red.glb',
      obj: 'assets/characters/sruap_turret_order5/skins/base/sruap_turret_order5/SRUAP_OrderTurret5.obj',
      tex: 'assets/characters/sruap_turret_order5/skins/base/sruap_orderturret5_red.png',
      targetHeight: 4.8,
      fixedGroundY: 180,
      clampMinRawY: 180,
      fixedHeight: 770,
      texSize: 512,
    },
    {
      out: 'world/poro.glb',
      obj: [
        'assets/characters/ha_ap_poro/skins/base/ha_ap_poro/pasted__pasted__pasted__lambert2.obj',
        'assets/characters/ha_ap_poro/skins/base/ha_ap_poro/lambert2.obj',
      ],
      tex: 'assets/characters/ha_ap_poro/skins/base/ha_ap_poro_2.png',
      targetHeight: 0.78,
      texSize: 256,
    },
    {
      out: 'world/inhibitor_blue.glb',
      obj: 'assets/characters/inhibitor/skins/base/inhibitor/pally_inhib_texture.obj',
      tex: 'assets/characters/inhibitor/skins/base/inhibitor_tx_cm.png',
      targetHeight: 3.1,
      texSize: 512,
    },
    {
      out: 'world/inhibitor_red.glb',
      obj: 'assets/characters/inhibitor/skins/base/inhibitor/pally_inhib_texture.obj',
      tex: 'assets/characters/inhibitor/skins/base/inhibitor_tx_cm_red.png',
      targetHeight: 3.1,
      texSize: 512,
    },
    {
      out: 'world/aram_statue.glb',
      obj: 'assets/characters/ha_ap_bridgelanestatue/skins/base/ha_ap_bridgelanestatue/MAT_BLS.obj',
      tex: 'assets/characters/ha_ap_bridgelanestatue/skins/base/ha_ap_bridgelanestatue.png',
      targetHeight: 5.6,
      texSize: 512,
    },
    {
      out: 'world/nexus_blue.glb',
      obj: 'assets/characters/nexus/skins/base/nexus/SRUAP_OrderNexus_Mat.obj',
      tex: 'assets/characters/nexus/skins/base/nexus_tx_cm.png',
      targetHeight: 4.9,
      texSize: 512,
    },
    {
      out: 'world/nexus_red.glb',
      obj: 'assets/characters/nexus/skins/base/nexus/SRUAP_OrderNexus_Mat.obj',
      tex: 'assets/characters/nexus/skins/base/nexus_tx_cm_red.png',
      targetHeight: 4.9,
      texSize: 512,
    },
    {
      out: 'world/minion_blue_super.glb',
      obj: 'assets/characters/sru_orderminionsuper/skins/base/blue_minion_superminion/Order_Mat.obj',
      tex: 'assets/characters/sru_orderminionsuper/skins/base/blue_superminion_tx_cm.png',
      targetHeight: 1.85,
      texSize: 256,
    },
    {
      out: 'world/minion_red_super.glb',
      obj: 'assets/characters/sru_chaosminionsuper/skins/base/red_minion_superminion/Chaos_Mat.obj',
      tex: 'assets/characters/sru_chaosminionsuper/skins/base/red_superminion_tx_cm.png',
      targetHeight: 1.85,
      texSize: 256,
    },
  ];

  for (const m of singleModels) {
    const objUrls = Array.isArray(m.obj) ? m.obj : [m.obj];
    const [objBufs, texRaw] = await Promise.all([
      Promise.all(objUrls.map((u) => fetchBuf(u))),
      fetchBuf(m.tex),
    ]);
    const texJpg = transcodeImage(texRaw, { maxSize: m.texSize, format: 'jpeg', quality: 84, forceOpaque: true });
    const geom = parseObjToGeometry(
      objBufs.map((b) => b.toString('utf8')),
      {
        targetHeight: m.targetHeight,
        groundMode: m.groundMode ?? 'minY',
        fixedGroundY: m.fixedGroundY,
        clampMinRawY: m.clampMinRawY,
        fixedHeight: m.fixedHeight,
      },
    );
    const glb = buildGlb(geom, texJpg, 'image/jpeg', {
      name: path.basename(m.out, '.glb'),
      roughness: m.roughness ?? 0.78,
      metallic: m.metallic ?? 0.08,
    });
    await writeFileEnsure(path.join(ROOT, m.out), glb);
    syncedFiles.push(`./assets/${m.out}`);
    console.log(`  ✓ ${m.out} (${(glb.length / 1024).toFixed(1)} KB, ${geom.idxArr.length / 3} tris)`);
  }

  // 2) Official Turrets:
  //    - Summoner's Rift Blue & Red BOTH use modern SRX turret_skin02 geometry with matching official Blue & Red SRX textures!
  //    - Howling Abyss (ARAM) uses dedicated guardian statue turret_base geometry with snow textures!
  const turretSpecs = [
    {
      prefix: 'blue',
      folder: 'assets/characters/turret/skins/skin02/turret_skin02',
      mainTex: 'assets/characters/turret/skins/skin02/turret_skin02_tx_cm.png',
      rubbleTex: 'assets/characters/turret/skins/skin02/turret_skin02_rubble_tx_cm.png',
      refHeight: 634,
      targetHeight: 5.4,
    },
    {
      prefix: 'red',
      folder: 'assets/characters/turret/skins/skin02/turret_skin02',
      mainTex: 'assets/characters/turret/skins/skin02/sruap_turret_chaos1_tx_cm.png',
      rubbleTex: 'assets/characters/turret/skins/skin02/turret_skin02_rubble_tx_cm.png',
      refHeight: 634,
      targetHeight: 5.4,
    },
    {
      prefix: 'aram',
      folder: 'assets/characters/turret/skins/base/turret_base',
      mainTex: 'assets/characters/turret/skins/skin04/turret_snow_tx_cm.png',
      rubbleTex: 'assets/characters/turret/skins/base/turret_base_rubble_tx_cm.png',
      refHeight: 611,
      targetHeight: 5.5,
    },
  ];

  for (const t of turretSpecs) {
    const [mainTexRaw, rubbleTexRaw] = await Promise.all([fetchBuf(t.mainTex), fetchBuf(t.rubbleTex)]);
    const mainTexJpg = transcodeImage(mainTexRaw, { maxSize: 512, format: 'jpeg', quality: 84, forceOpaque: true });
    const rubbleTexJpg = transcodeImage(rubbleTexRaw, { maxSize: 512, format: 'jpeg', quality: 84, forceOpaque: true });

    const stages = [
      { key: 'base', file: 'Base.obj', tex: mainTexJpg },
      { key: 'stage1', file: 'Stage1.obj', tex: mainTexJpg },
      { key: 'stage2', file: 'Stage2.obj', tex: mainTexJpg },
      { key: 'rubble', file: 'Rubble.obj', tex: rubbleTexJpg },
    ];

    for (const s of stages) {
      const objBuf = await fetchBuf(`${t.folder}/${s.file}`);
      const geom = parseObjToGeometry(objBuf.toString('utf8'), {
        fixedCenterX: 0,
        fixedCenterZ: 0,
        groundMode: 'zeroY',
        fixedHeight: t.refHeight,
        targetHeight: t.targetHeight,
        clampMinRawY: -18,
      });
      const outRel = `world/turret_${t.prefix}_${s.key}.glb`;
      const glb = buildGlb(geom, s.tex, 'image/jpeg', {
        name: `turret_${t.prefix}_${s.key}`,
        roughness: 0.72,
        metallic: 0.16,
      });
      await writeFileEnsure(path.join(ROOT, outRel), glb);
      syncedFiles.push(`./assets/${outRel}`);
      console.log(`  ✓ ${outRel} (${(glb.length / 1024).toFixed(1)} KB, ${geom.idxArr.length / 3} tris)`);
    }
  }
}

async function syncMapTextures(syncedFiles) {
  console.log('\n[2/5] 同步并压缩官方召唤师峡谷 SRX / 嚎哭深渊地图与官方小地图贴图 (WebP)...');
  const mapTextures = [
    { out: 'world/map/sr_midlane_ground.webp', src: 'assets/maps/kitpieces/srx/base/textures/terrain_midlane_ground_a.png', maxSize: 1024, quality: 82, forceOpaque: true },
    { out: 'world/map/sr_base_blue.webp', src: 'assets/maps/kitpieces/srx/base/textures/terrain_base_south_ground_a.png', maxSize: 1024, quality: 80, forceOpaque: true },
    { out: 'world/map/sr_base_red.webp', src: 'assets/maps/kitpieces/srx/base/textures/terrain_base_north_ground_a.png', maxSize: 1024, quality: 80, forceOpaque: true },
    { out: 'world/map/sr_mid_order_river.webp', src: 'assets/maps/kitpieces/srx/base/textures/order_midlane_river_island_a_1bitalpha.png', maxSize: 1024, quality: 80 },
    { out: 'world/map/sr_mid_chaos_river.webp', src: 'assets/maps/kitpieces/srx/base/textures/chaos_midlane_river_island_a_1bitalpha.png', maxSize: 1024, quality: 80 },
    { out: 'world/map/sr_mid_order_jungle.webp', src: 'assets/maps/kitpieces/srx/base/textures/order_midlane_jungle_island_a_1bitalpha.png', maxSize: 1024, quality: 80 },
    { out: 'world/map/sr_mid_chaos_jungle.webp', src: 'assets/maps/kitpieces/srx/base/textures/chaos_midlane_jungle_island_a_1bitalpha.png', maxSize: 1024, quality: 80 },
    { out: 'world/map/sr_jungle_ground.webp', src: 'assets/maps/kitpieces/srx/base/textures/jungle_south_bluecamp_ground_a.png', maxSize: 1024, quality: 80, forceOpaque: true },
    { out: 'world/map/sr_minimap.webp', src: 'assets/maps/info/map11/2dlevelminimap_base_baron1.png', maxSize: 512, quality: 88, forceOpaque: false },
    { out: 'world/map/aram_minimap.webp', src: 'assets/maps/info/map12/2dlevelminimap.png', maxSize: 512, quality: 88, forceOpaque: false },
    { out: 'world/map/aram_lane_ground.webp', src: 'assets/maps/kitpieces/howling_abyss/textures/structure_lane_ground.png', maxSize: 1024, quality: 84, forceOpaque: true },
    { out: 'world/map/aram_base_ground.webp', src: 'assets/maps/kitpieces/howling_abyss/textures/structure_base_ground.png', maxSize: 1024, quality: 82, forceOpaque: true },
    { out: 'world/map/aram_lane_walls.webp', src: 'assets/maps/kitpieces/howling_abyss/textures/structure_lane_walls.png', maxSize: 1024, quality: 82, forceOpaque: true },
    { out: 'world/map/turret_aram_blue.webp', src: 'assets/characters/turret/skins/skin04/turret_snow_tx_cm.png', maxSize: 512, quality: 84, forceOpaque: true },
    { out: 'world/map/turret_aram_red.webp', src: 'assets/characters/turret/skins/skin04/turret_snow_tx_cm_red.png', maxSize: 512, quality: 84, forceOpaque: true },
  ];

  for (const t of mapTextures) {
    const raw = await fetchBuf(t.src);
    const webp = transcodeImage(raw, { maxSize: t.maxSize, format: 'webp', quality: t.quality, forceOpaque: !!t.forceOpaque });
    await writeFileEnsure(path.join(ROOT, t.out), webp);
    syncedFiles.push(`./assets/${t.out}`);
    console.log(`  ✓ ${t.out} (${(webp.length / 1024).toFixed(1)} KB)`);
  }
}

async function syncVfxTextures(syncedFiles) {
  console.log('\n[3/5] 同步并压缩 10 位英雄官方 Riot VFX 粒子/刀光/法阵贴图 (WebP)...');
  const EDGE_FADE_VFX = new Set([
    'vfx/lux/r_rainbow.webp',
    'vfx/yasuo/r_blast.webp',
    'vfx/yasuo/windwall_crack.webp',
  ]);
  const vfxList = [
    // Common
    ['vfx/common/glow.webp', 'assets/characters/ezreal/skins/base/particles/common_glow-soft.png'],
    ['vfx/common/spark.webp', 'assets/characters/vayne/skins/base/particles/vayne_base_hit_spark.png'],
    ['vfx/common/ring.webp', 'assets/characters/vayne/skins/base/particles/common_silver-ring.png'],
    ['vfx/common/shockwave.webp', 'assets/characters/annie/skins/base/particles/annie_base_shockwave.png'],
    ['vfx/common/smoke.webp', 'assets/characters/annie/skins/base/particles/annie_base_smoke_01.png'],
    // Yasuo
    ['vfx/yasuo/weapon_trail.webp', 'assets/characters/yasuo/skins/base/yasuo_weapon_trail_tx_cm.png'],
    ['vfx/yasuo/wind_swirl.webp', 'assets/characters/yasuo/skins/base/particles/color_yasuo_wind_swirl.png'],
    ['vfx/yasuo/tornado_blend.webp', 'assets/characters/yasuo/skins/base/particles/color_yasuo_base_e_tonado_blend.png'],
    ['vfx/yasuo/windwall_dust.webp', 'assets/characters/yasuo/skins/base/particles/color_yasuo_w_windwall_dust.png'],
    ['vfx/yasuo/windwall_crack.webp', 'assets/characters/yasuo/skins/base/particles/color_yasuo_base_w_crack_hot.png'],
    ['vfx/yasuo/r_blast.webp', 'assets/characters/yasuo/skins/base/particles/color_yasuo_base_r_wind_blast.png'],
    // Lee Sin
    ['vfx/lee_sin/q_orb.webp', 'assets/characters/leesin/skins/base/particles/base_leesin_q_mis_orb_02.png'],
    ['vfx/lee_sin/q_mark.webp', 'assets/characters/leesin/skins/base/particles/base_leesin_q_mark_floor_01.png'],
    ['vfx/lee_sin/w_shield.webp', 'assets/characters/leesin/skins/base/particles/base_leesin_w_shield_magic.png'],
    ['vfx/lee_sin/e_dragon.webp', 'assets/characters/leesin/skins/base/particles/base_leesin_e_magicdragon.png'],
    ['vfx/lee_sin/r_trail.webp', 'assets/characters/leesin/skins/base/particles/base_leesin_r_trail03.png'],
    // Ezreal
    ['vfx/ezreal/q_trail.webp', 'assets/characters/ezreal/skins/base/particles/ezreal_base_q_mis_trail.png'],
    ['vfx/ezreal/w_ring.webp', 'assets/characters/ezreal/skins/base/particles/ezreal_base_w_ringglow.png'],
    ['vfx/ezreal/w_orb.webp', 'assets/characters/ezreal/skins/base/particles/ezreal_base_w_orb.png'],
    ['vfx/ezreal/r_bow.webp', 'assets/characters/ezreal/skins/base/particles/ezreal_base_r_bow_tex.png'],
    ['vfx/ezreal/r_glow.webp', 'assets/characters/ezreal/skins/base/particles/ezreal_base_r_mis_glow.png'],
    // Garen
    ['vfx/garen/aa_slash.webp', 'assets/characters/garen/skins/base/particles/garen_base_aa_slash.png'],
    ['vfx/garen/q_decal.webp', 'assets/characters/garen/skins/base/particles/garen_base_q_land_ground_decal.png'],
    ['vfx/garen/e_spin.webp', 'assets/characters/garen/skins/base/particles/garen_base_e_spin_topdown.png'],
    ['vfx/garen/r_decal.webp', 'assets/characters/garen/skins/base/particles/garen_base_r_ground_decal.png'],
    ['vfx/garen/r_lightbar.webp', 'assets/characters/garen/skins/base/particles/garen_base_r_lightbar.png'],
    // Annie
    ['vfx/annie/q_flames.webp', 'assets/characters/annie/skins/base/particles/annie_base_q_mis_flames.png'],
    ['vfx/annie/w_decal.webp', 'assets/characters/annie/skins/base/particles/annie_base_w_grounddecalfinal.png'],
    ['vfx/annie/flames.webp', 'assets/characters/annie/skins/base/particles/annie_base_flames2.png'],
    ['vfx/annie/e_circle.webp', 'assets/characters/annie/skins/base/particles/annie_base_e_circle.png'],
    ['vfx/annie/r_nova.webp', 'assets/characters/annie/skins/base/particles/annie_base_nova_mult.png'],
    // Lux
    ['vfx/lux/q_trail.webp', 'assets/characters/lux/skins/base/particles/lux_base_q_trail.png'],
    ['vfx/lux/e_ring.webp', 'assets/characters/lux/skins/base/particles/lux_base_e_flame_ring.png'],
    ['vfx/lux/e_indicator.webp', 'assets/characters/lux/skins/base/particles/lux_base_e_indicator_blue.png'],
    ['vfx/lux/e_flare.webp', 'assets/characters/lux/skins/base/particles/lux_base_e_flare.png'],
    ['vfx/lux/r_beam.webp', 'assets/characters/lux/skins/base/particles/lux_base_r_lazurbeam01.png'],
    ['vfx/lux/r_core.webp', 'assets/characters/lux/skins/base/particles/lux_base_r_beam_core_mult.png'],
    ['vfx/lux/r_rainbow.webp', 'assets/characters/lux/skins/base/particles/lux_base_r_rainbowmult.png'],
    // Zed
    ['vfx/zed/shuriken.webp', 'assets/characters/zed/skins/base/particles/zed_shuriken_tx.png'],
    ['vfx/zed/e_slash.webp', 'assets/characters/zed/skins/base/particles/zed_e_slash.png'],
    ['vfx/zed/w_shadow.webp', 'assets/characters/zed/skins/base/particles/zed_w_groundshadow.png'],
    ['vfx/zed/r_marker.webp', 'assets/characters/zed/skins/base/particles/zed_r_marker.png'],
    ['vfx/zed/ult_swirls.webp', 'assets/characters/zed/skins/base/particles/zed_ultswirls.png'],
    // Riven
    ['vfx/riven/q_slash.webp', 'assets/characters/riven/skins/base/particles/riven_base_q1_slashtext.png'],
    ['vfx/riven/slash_green.webp', 'assets/characters/riven/skins/base/particles/slash_green_01.png'],
    ['vfx/riven/q3_cracks.webp', 'assets/characters/riven/skins/base/particles/riven_base_q_03_detonate_cracksdark.png'],
    ['vfx/riven/w_runes.webp', 'assets/characters/riven/skins/base/particles/riven_base_w_groundrunes.png'],
    ['vfx/riven/r_wind.webp', 'assets/characters/riven/skins/base/particles/riven_base_q_windtext.png'],
    // Darius
    ['vfx/darius/q_spin.webp', 'assets/characters/darius/skins/base/particles/darius_base_q_darius_axe_spin_trail.png'],
    ['vfx/darius/q_outer.webp', 'assets/characters/darius/skins/base/particles/darius_base_q_outterring_blur.png'],
    ['vfx/darius/bleed_drop.webp', 'assets/characters/darius/skins/base/particles/bleed_blood_drop.png'],
    ['vfx/darius/blood_splat.webp', 'assets/characters/darius/skins/base/particles/darius_color-bloodsplats32.png'],
    ['vfx/darius/r_swipe.webp', 'assets/characters/darius/skins/base/particles/darius_base_r_sion_base_w_hit_circle_swipe.png'],
    // Vayne
    ['vfx/vayne/silver_ring.webp', 'assets/characters/vayne/skins/base/particles/common_silver-ring.png'],
    ['vfx/vayne/e_glow.webp', 'assets/characters/vayne/skins/base/particles/vayne_base_e_glow.png'],
    ['vfx/vayne/r_ground.webp', 'assets/characters/vayne/skins/base/particles/vayne_base_r_ground_03.png'],
    ['vfx/vayne/bats.webp', 'assets/characters/vayne/skins/base/particles/common_bats32.png'],
  ];

  let totalBytes = 0;
  for (const [out, src] of vfxList) {
    try {
      const raw = await fetchBuf(src);
      const webp = transcodeImage(raw, {
        maxSize: 256,
        format: 'webp',
        quality: 82,
        radialEdgeFade: EDGE_FADE_VFX.has(out),
      });
      await writeFileEnsure(path.join(ROOT, out), webp);
      syncedFiles.push(`./assets/${out}`);
      totalBytes += webp.length;
    } catch (err) {
      console.warn(`  ! 跳过 ${out}: ${err.message}`);
    }
  }
  console.log(`  ✓ 已同步 ${vfxList.length} 张官方技能 VFX 贴图 (合计 ${(totalBytes / 1024).toFixed(1)} KB)`);
}

async function syncExtraHudIcons(syncedFiles) {
  console.log('\n[4/5] 同步官方被动、多段重施、回城、普攻与小地图防御塔图标...');
  const icons = [
    // Passives
    ['ui/passives/yasuo_passive.png', 'assets/characters/yasuo/hud/icons2d/yasuo_passive.png'],
    ['ui/passives/lee_sin_passive.png', 'assets/characters/leesin/hud/icons2d/leesinpassive.png'],
    ['ui/passives/ezreal_passive.png', 'assets/characters/ezreal/hud/icons2d/ezreal_passive.png'],
    ['ui/passives/garen_passive.png', 'assets/characters/garen/hud/icons2d/garen_passive.png'],
    ['ui/passives/annie_passive.png', 'assets/characters/annie/hud/icons2d/annie_passive.png'],
    ['ui/passives/annie_passive_ready.png', 'assets/characters/annie/hud/icons2d/annie_passive2.png'],
    ['ui/passives/lux_passive.png', 'assets/characters/lux/hud/icons2d/luxilluminatingfraulein.png'],
    ['ui/passives/zed_passive.png', 'assets/characters/zed/hud/icons2d/zedp.png'],
    ['ui/passives/riven_passive.png', 'assets/characters/riven/hud/icons2d/rivenrunicblades.png'],
    ['ui/passives/darius_passive.png', 'assets/characters/darius/hud/icons2d/darius_icon_hemorrhage.png'],
    ['ui/passives/darius_passive_ready.png', 'assets/characters/darius/hud/icons2d/darius_passivebuff.png'],
    ['ui/passives/vayne_passive.png', 'assets/characters/vayne/hud/icons2d/vayne_p.png'],
    // Dynamic Recast / State Skill Icons
    ['ui/skills/yasuo_q2.png', 'assets/characters/yasuo/hud/icons2d/yasuo_q2.png'],
    ['ui/skills/yasuo_q3.png', 'assets/characters/yasuo/hud/icons2d/yasuo_q3.png'],
    ['ui/skills/yasuo_r_grey.png', 'assets/characters/yasuo/hud/icons2d/yasuo_r_grey.png'],
    ['ui/skills/lee_sin_q2.png', 'assets/characters/leesin/hud/icons2d/leesinq2.png'],
    ['ui/skills/lee_sin_w2.png', 'assets/characters/leesin/hud/icons2d/leesinw2.png'],
    ['ui/skills/lee_sin_e2.png', 'assets/characters/leesin/hud/icons2d/leesine2.png'],
    ['ui/skills/garen_e2.png', 'assets/characters/garen/hud/icons2d/garen_e2.png'],
    ['ui/skills/annie_r2.png', 'assets/characters/annie/hud/icons2d/annie_r2.png'],
    ['ui/skills/zed_w2.png', 'assets/characters/zed/hud/icons2d/zedw2.png'],
    ['ui/skills/zed_r2.png', 'assets/characters/zed/hud/icons2d/zedr2.png'],
    ['ui/skills/riven_r2.png', 'assets/characters/riven/hud/icons2d/rivenwindscar.png'],
    // Recall, Summoner Spells (Flash / Ignite / Heal), Auto-Attack & Official Minimap Tower Icon
    ['ui/skills/recall.png', 'assets/spells/icons2d/icon_spell_summonerspell_recall_01.png'],
    ['ui/skills/summoner_flash.png', 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerFlash.png'],
    ['ui/skills/summoner_ignite.png', 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerDot.png'],
    ['ui/skills/summoner_heal.png', 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerHeal.png'],
    [
      'ui/skills/attack.png',
      'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/precision/conqueror/conqueror.png',
    ],
    ['ui/minimap/tower.png', 'assets/ux/minimap/icons/icon_ui_tower_minimap.png'],
  ];

  let okCount = 0;
  for (const [out, src] of icons) {
    try {
      const raw = await fetchBuf(src);
      const png = transcodeImage(raw, { maxSize: 128, format: 'png' });
      await writeFileEnsure(path.join(ROOT, out), png);
      syncedFiles.push(`./assets/${out}`);
      okCount++;
    } catch (err) {
      console.warn(`  ! 跳过 ${out}: ${err.message}`);
    }
  }
  console.log(`  ✓ 已同步 ${okCount}/${icons.length} 个官方 HUD / 小地图图标`);
}

async function syncOfficialAudio(syncedFiles) {
  console.log('\n[5/5] 同步 10 位英雄官方标志性技能 SFX 与中文退场/击杀语音...');
  const HERO_AUDIO = [
    ['yasuo', 157],
    ['lee_sin', 64],
    ['ezreal', 81],
    ['garen', 86],
    ['annie', 1],
    ['lux', 99],
    ['zed', 238],
    ['riven', 92],
    ['darius', 122],
    ['vayne', 67],
  ];
  let sfxOk = 0;
  let voOk = 0;
  let totalBytes = 0;
  for (const [id, key] of HERO_AUDIO) {
    try {
      const sfxBuf = await fetchBuf(
        `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-sfx-audios/${key}.ogg`,
      );
      await writeFileEnsure(path.join(ROOT, 'audio', 'sfx', `hero_${id}.ogg`), sfxBuf);
      syncedFiles.push(`./assets/audio/sfx/hero_${id}.ogg`);
      totalBytes += sfxBuf.length;
      sfxOk++;
    } catch (err) {
      console.warn(`  ! 跳过 sfx hero_${id}: ${err.message}`);
    }
    try {
      const voBuf = await fetchBuf(
        `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/champion-ban-vo/${key}.ogg`,
      );
      await writeFileEnsure(path.join(ROOT, 'audio', 'vo', `${id}_ban.ogg`), voBuf);
      syncedFiles.push(`./assets/audio/vo/${id}_ban.ogg`);
      totalBytes += voBuf.length;
      voOk++;
    } catch (err) {
      console.warn(`  ! 跳过 ban_vo ${id}: ${err.message}`);
    }
  }
  console.log(`  ✓ 已同步官方英雄音效 ${sfxOk}/10 + 中文退场语音 ${voOk}/10 (合计 ${(totalBytes / 1024).toFixed(1)} KB)`);
}

async function main() {
  const newFiles = [];
  await syncModels(newFiles);
  await syncMapTextures(newFiles);
  await syncVfxTextures(newFiles);
  await syncExtraHudIcons(newFiles);
  await syncOfficialAudio(newFiles);

  // Merge cleanly into existing local-manifest.json
  const manifestPath = path.join(ROOT, 'local-manifest.json');
  let manifest = { synced: true, version: 'latest', files: [] };
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  } catch {
    // fresh manifest
  }
  const merged = Array.from(new Set([...(manifest.files ?? []), ...newFiles])).sort();
  manifest.files = merged;
  manifest.worldSynced = true;
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

  console.log(`\n[sync-world] 全部官方世界/炮车/魔晶/泉水/魄罗/地图/VFX/音效同步完成！清单总数: ${merged.length}`);
}

main().catch((err) => {
  console.error('[sync-world] 同步失败:', err);
  process.exit(1);
});
