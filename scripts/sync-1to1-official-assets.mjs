#!/usr/bin/env node
/**
 * Syncs 75+ verified official Riot League of Legends assets from CommunityDragon:
 *  1. Official 3D Destroyed Nexus Ruins, Destroyed Inhibitor Ruins & 3D Shattering Crystal Shards (.obj -> .glb)
 *  2. All 16 Official Nexus Explosion VFX particle/shockwave/blackhole/crackglow/scorch textures
 *  3. Official Client Lobby, Party Room, Champ Select, Lock-In, 4 Keystones & Floating Crit/Gold UI textures
 *  4. Official Client Hextech animated loops & EoG explosion magic (.webm -> iOS-universal H.264 .mp4)
 *  5. Official Client Home Lobby BGM, Champ Select Pick/Finalization BGM & 13 UI/Lock-in/EoG SFX (.ogg -> iOS .mp3)
 *  6. Rebuilds public/assets/local-manifest.json
 */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const CD_GAME = 'https://raw.communitydragon.org/latest/game/';
const CD_PLUG = 'https://raw.communitydragon.org/latest/plugins/';
const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const ROOT = path.join(PUBLIC_DIR, 'assets');
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' };

async function fetchBuf(url, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

async function writeFileEnsure(dest, buf) {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
}

function transcodeImage(inputBuf, { maxSize = 512, format = 'png', quality = 84, forceOpaque = false } = {}) {
  const py = `
import sys, io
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
out = io.BytesIO()
fmt = '${format}'
if fmt == 'webp':
    img.save(out, format='WEBP', quality=${quality}, method=5)
elif fmt == 'jpeg':
    img.convert('RGB').save(out, format='JPEG', quality=${quality}, optimize=True)
else:
    img.save(out, format='PNG', optimize=True)
sys.stdout.buffer.write(out.getvalue())
`;
  return execFileSync('python3', ['-c', py], { input: inputBuf, maxBuffer: 32 * 1024 * 1024 });
}

function parseObjToGeometry(objText, opts = {}) {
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

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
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
        uvs.push(t[0], t[1]);
        const nlen = Math.hypot(n[0], n[1], n[2]) || 1;
        normals.push(n[0] / nlen, n[1] / nlen, n[2] / nlen);
      }
      indices.push(idx);
    }
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const groundY = opts.groundMode === 'centerY' ? (minY + maxY) * 0.5 : minY;
  const refSpan = opts.scaleByWidth
    ? Math.max(1, maxX - minX, maxZ - minZ)
    : Math.max(1, maxY - minY);
  const scale = (opts.targetSpan ?? 2.5) / refSpan;

  const posArr = new Float32Array(positions.length);
  const normArr = new Float32Array(normals);
  const uvArr = new Float32Array(uvs);
  const outMin = [Infinity, Infinity, Infinity];
  const outMax = [-Infinity, -Infinity, -Infinity];

  for (let i = 0; i < positions.length; i += 3) {
    const x = (positions[i] - centerX) * scale;
    const y = (positions[i + 1] - groundY) * scale;
    const z = (positions[i + 2] - centerZ) * scale;
    posArr[i] = x; posArr[i + 1] = y; posArr[i + 2] = z;
    if (x < outMin[0]) outMin[0] = x; if (x > outMax[0]) outMax[0] = x;
    if (y < outMin[1]) outMin[1] = y; if (y > outMax[1]) outMax[1] = y;
    if (z < outMin[2]) outMin[2] = z; if (z > outMax[2]) outMax[2] = z;
  }

  const useUint16 = posArr.length / 3 < 65535;
  const idxArr = useUint16 ? new Uint16Array(indices) : new Uint32Array(indices);
  return { posArr, normArr, uvArr, idxArr, useUint16, min: outMin, max: outMax };
}

function buildGlb(geom, imageBuf, mimeType = 'image/jpeg', opts = {}) {
  const pad4 = (buf) => {
    const rem = buf.length % 4;
    return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - rem)]);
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
    asset: { version: '2.0', generator: 'lol-mid-mobile sync-1to1-official' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: opts.name ?? 'Mesh' }],
    meshes: [{
      name: opts.name ?? 'Mesh',
      primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }],
    }],
    materials: [{
      name: 'OfficialMat',
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: opts.metallic ?? 0.12,
        roughnessFactor: opts.roughness ?? 0.72,
      },
      doubleSided: true,
    }],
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
  const rem = jsonBuf.length % 4;
  if (rem !== 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(4 - rem, 0x20)]);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binChunk]);
}

function walk(dir, out = []) {
  for (const ent of fsSync.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < items.length) {
      const cur = items[idx++];
      await fn(cur);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lol-1to1-'));

  try {
    // =========================================================================
    // 1. OFFICIAL 3D DESTROYED NEXUS, DESTROYED INHIBITOR & 3D CRYSTAL SHARDS
    // =========================================================================
    console.log('[1/5] Syncing Official 3D Destroyed Nexus, Inhibitor Ruins & Crystal Shards (.glb)...');
    const models3d = [
      {
        out: 'world/nexus_blue_destroyed.glb',
        obj: `${CD_GAME}assets/characters/nexus/skins/base/nexus/Destroyed.obj`,
        tex: `${CD_GAME}assets/characters/nexus/skins/base/nexus_destroyed_tx_cm.png`,
        scaleByWidth: true,
        targetSpan: 5.5,
        texSize: 512,
      },
      {
        out: 'world/nexus_red_destroyed.glb',
        obj: `${CD_GAME}assets/characters/nexus/skins/base/nexus/Destroyed.obj`,
        tex: `${CD_GAME}assets/characters/nexus/skins/base/nexus_destroyed_tx_cm_red.png`,
        scaleByWidth: true,
        targetSpan: 5.5,
        texSize: 512,
      },
      {
        out: 'world/nexus_crystal_shards.glb',
        obj: `${CD_GAME}assets/characters/nexus/skins/base/particles/sruap_ordernexus_crystalpieces/pally_inhib_texture.obj`,
        tex: `${CD_GAME}assets/characters/nexus/skins/base/particles/sruap_building_crystals_teamcolor.png`,
        groundMode: 'centerY',
        targetSpan: 1.15,
        texSize: 256,
        roughness: 0.25,
        metallic: 0.35,
      },
      {
        out: 'world/inhibitor_blue_destroyed.glb',
        obj: `${CD_GAME}assets/characters/inhibitor/skins/base/inhibitor/Destroyed.obj`,
        tex: `${CD_GAME}assets/characters/inhibitor/skins/base/inhibitor_destroyed_cm.png`,
        scaleByWidth: true,
        targetSpan: 3.6,
        texSize: 512,
      },
      {
        out: 'world/inhibitor_red_destroyed.glb',
        obj: `${CD_GAME}assets/characters/inhibitor/skins/base/inhibitor/Destroyed.obj`,
        tex: `${CD_GAME}assets/characters/inhibitor/skins/base/inhibitor_destroyed_cm_red.png`,
        scaleByWidth: true,
        targetSpan: 3.6,
        texSize: 512,
      },
    ];
    for (const m of models3d) {
      const [objBuf, texRaw] = await Promise.all([fetchBuf(m.obj), fetchBuf(m.tex)]);
      const texJpg = transcodeImage(texRaw, { maxSize: m.texSize, format: 'jpeg', quality: 85, forceOpaque: true });
      const geom = parseObjToGeometry(objBuf.toString('utf8'), {
        groundMode: m.groundMode ?? 'minY',
        scaleByWidth: m.scaleByWidth,
        targetSpan: m.targetSpan,
      });
      const glb = buildGlb(geom, texJpg, 'image/jpeg', {
        name: path.basename(m.out, '.glb'),
        roughness: m.roughness ?? 0.78,
        metallic: m.metallic ?? 0.1,
      });
      await writeFileEnsure(path.join(ROOT, m.out), glb);
      console.log(`  ✓ ${m.out} (${(glb.length / 1024).toFixed(1)} KB, ${geom.idxArr.length / 3} tris)`);
    }

    // =========================================================================
    // 2. OFFICIAL 16 NEXUS EXPLOSION VFX PARTICLE TEXTURES
    // =========================================================================
    console.log('[2/5] Syncing Official Nexus Explosion VFX Particle Textures...');
    const pBase = `${CD_GAME}assets/characters/nexus/skins/base/particles/`;
    const nexusVfx = [
      ['vfx/nexus/eog_blackhole.png', `${pBase}sru_ordernexus_eog_blackhole.png`, 256],
      ['vfx/nexus/order_crackglow.png', `${pBase}sruap_order_nexus_crackglow.png`, 256],
      ['vfx/nexus/chaos_crackglow.png', `${pBase}sruap_chaos_nexus_crackglow.png`, 256],
      ['vfx/nexus/order_ring.png', `${pBase}sru_order_ringtexture.png`, 256],
      ['vfx/nexus/chaos_ring.png', `${pBase}sru_chaos_ringtexture.png`, 256],
      ['vfx/nexus/distort_shockwave.png', `${pBase}distort-shockwave.png`, 256],
      ['vfx/nexus/order_flash.png', `${pBase}sru_order_flash.png`, 256],
      ['vfx/nexus/chaos_flash.png', `${pBase}sru_chaos_flash.png`, 256],
      ['vfx/nexus/order_smoke.png', `${pBase}sru_order_explosion_smoke.png`, 256],
      ['vfx/nexus/chaos_smoke.png', `${pBase}sru_chaos_explosion_smoke.png`, 256],
      ['vfx/nexus/order_sparks.png', `${pBase}sru_order_brightsparks.png`, 256],
      ['vfx/nexus/chaos_sparks.png', `${pBase}sru_chaos_brightsparks.png`, 256],
      ['vfx/nexus/order_bokeh_4x4.png', `${pBase}sru_ordernexus_bokeh_dots_1_4x4.png`, 256],
      ['vfx/nexus/chaos_bokeh_4x4.png', `${pBase}sru_chaosnexus_bokeh_dots_1_4x4.png`, 256],
      ['vfx/nexus/ground_scorch.png', `${pBase}sru_order_groundscorch.png`, 512],
      ['vfx/nexus/order_runebinding.png', `${pBase}sru_order_runebinding.png`, 256],
      ['vfx/nexus/chaos_runebinding.png', `${pBase}sru_chaos_runebinding.png`, 256],
    ];
    await runPool(nexusVfx, 6, async ([out, url, maxS]) => {
      const raw = await fetchBuf(url);
      const opt = transcodeImage(raw, { maxSize: maxS, format: 'png' });
      await writeFileEnsure(path.join(ROOT, out), opt);
    });
    console.log(`  ✓ ${nexusVfx.length} official Nexus explosion VFX textures synced.`);

    // =========================================================================
    // 3. OFFICIAL CLIENT LOBBY, PARTY, CHAMP SELECT, KEYSTONE & FLOATING UI
    // =========================================================================
    console.log('[3/5] Syncing Official Client Lobby, Party, Champ Select, Runes & EoG UI...');
    const uiAssets = [
      // Home & Party Lobby
      ['ui/client/lobby_home_bg.jpg', `${CD_PLUG}rcp-fe-lol-navigation/global/default/npe-ft-summoner-name-create-bg.jpg`, 1280, 'jpeg'],
      ['ui/client/btn_find_match.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/button-find-match.png`, 512, 'png'],
      ['ui/client/btn_find_match_hover.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/button-find-match-over.png`, 512, 'png'],
      ['ui/client/btn_find_match_down.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/button-find-match-down.png`, 512, 'png'],
      ['ui/client/btn_find_match_disabled.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/button-find-match-disabled.png`, 512, 'png'],
      ['ui/client/btn_lobby_back.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/button-lobbyback-default.png`, 256, 'png'],
      ['ui/client/current_player_banner.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/current-player-banner.png`, 512, 'png'],
      ['ui/client/current_player_ring.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/current-player-ring.png`, 256, 'png'],
      ['ui/client/player_icon_frame.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/player-icon-frame.png`, 256, 'png'],
      ['ui/client/player_empty.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/player_empty.png`, 256, 'png'],
      ['ui/client/player_joined.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/player_joined.png`, 256, 'png'],
      ['ui/client/local_player_highlight.png', `${CD_PLUG}rcp-fe-lol-parties/global/default/local-player-highlight.png`, 256, 'png'],
      ['ui/client/celebration_ring.png', `${CD_PLUG}rcp-fe-lol-uikit/global/default/images/celebration-ring.png`, 512, 'png'],
      ['ui/client/celebration_linework.png', `${CD_PLUG}rcp-fe-lol-uikit/global/default/images/celebration-linework-outer.png`, 512, 'png'],
      // Champion Select (BP)
      ['ui/client/cs_backlight_blue.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/background/blue-background-backlight-bg.png`, 768, 'png'],
      ['ui/client/cs_backlight_red.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/background/red-background-backlight-bg.png`, 768, 'png'],
      ['ui/client/cs_splash_mask.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/background/center-splash-mask.png`, 512, 'png'],
      ['ui/client/btn_lockin.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/action-button/button-lockin.png`, 512, 'png'],
      ['ui/client/btn_lockin_hover.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/action-button/button-lockin-hover.png`, 512, 'png'],
      ['ui/client/btn_lockin_click.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/action-button/button-lockin-click.png`, 512, 'png'],
      ['ui/client/btn_lockin_disable.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/action-button/button-lockin-disable.png`, 512, 'png'],
      ['ui/client/slot_ring.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/player-object-ring.png`, 256, 'png'],
      ['ui/client/slot_spinner_blue.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/player-object-spinner-blue.png`, 256, 'png'],
      ['ui/client/slot_spinner_gold.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/player-object-spinner-gold.png`, 256, 'png'],
      ['ui/client/slot_spinner_red.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/player-object-spinner-red.png`, 256, 'png'],
      ['ui/client/slot_magic_blue.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/background-magic-blue.png`, 256, 'png'],
      ['ui/client/slot_magic_gold.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/background-magic-gold.png`, 256, 'png'],
      ['ui/client/slot_magic_red.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/background-magic-red.png`, 256, 'png'],
      ['ui/client/action_pointer_blue.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/action-pointer-blue.png`, 128, 'png'],
      ['ui/client/action_pointer_red.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/summoner-object/action-pointer-red.png`, 128, 'png'],
      ['ui/client/pos_map_south.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/position-assignment/map-south.png`, 512, 'png'],
      ['ui/client/pos_pin_me.png', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/images/position-assignment/pin_me.png`, 128, 'png'],
      // Official 4 Keystones
      ['ui/runes/conqueror.png', `${CD_PLUG}rcp-be-lol-game-data/global/default/v1/perk-images/styles/precision/conqueror/conqueror.png`, 128, 'png'],
      ['ui/runes/electrocute.png', `${CD_PLUG}rcp-be-lol-game-data/global/default/v1/perk-images/styles/domination/electrocute/electrocute.png`, 128, 'png'],
      ['ui/runes/lethaltempo.png', `${CD_PLUG}rcp-be-lol-game-data/global/default/v1/perk-images/styles/precision/lethaltempo/lethaltempotemp.png`, 128, 'png'],
      ['ui/runes/grasp.png', `${CD_PLUG}rcp-be-lol-game-data/global/default/v1/perk-images/styles/resolve/graspoftheundying/graspoftheundying.png`, 128, 'png'],
      // Official EoG Victory/Defeat crests & In-game Floating Crit/Gold Icons
      ['ui/eog/eog_base.png', `${CD_GAME}assets/ux/endofgame/eog_base.png`, 512, 'png'],
      ['ui/eog/eog_defeat_base.png', `${CD_GAME}assets/ux/endofgame/eog_defeat_base.png`, 512, 'png'],
      ['ui/eog/icon_sr_victory.png', `${CD_PLUG}rcp-fe-lol-postgame/global/default/icon-sr-victory.png`, 256, 'png'],
      ['ui/eog/icon_sr_defeat.png', `${CD_PLUG}rcp-fe-lol-postgame/global/default/icon-sr-defeat.png`, 256, 'png'],
      ['ui/eog/icon_ha_victory.png', `${CD_PLUG}rcp-fe-lol-postgame/global/default/icon-ha-victory.png`, 256, 'png'],
      ['ui/eog/icon_ha_defeat.png', `${CD_PLUG}rcp-fe-lol-postgame/global/default/icon-ha-defeat.png`, 256, 'png'],
      ['ui/floating/crit_phys.png', `${CD_GAME}assets/ux/floatingtext/criticon.png`, 64, 'png'],
      ['ui/floating/crit_magic.png', `${CD_GAME}assets/ux/floatingtext/criticonmagic.png`, 64, 'png'],
      ['ui/floating/crit_true.png', `${CD_GAME}assets/ux/floatingtext/criticontrue.png`, 64, 'png'],
      ['ui/floating/gold_icon.png', `${CD_GAME}assets/ux/floatingtext/goldicon.png`, 64, 'png'],
    ];
    await runPool(uiAssets, 6, async ([out, url, maxS, fmt]) => {
      const raw = await fetchBuf(url);
      const opt = transcodeImage(raw, {
        maxSize: maxS,
        format: fmt,
        quality: 84,
        forceOpaque: fmt === 'jpeg',
      });
      await writeFileEnsure(path.join(ROOT, out), opt);
    });
    console.log(`  ✓ ${uiAssets.length} official Client UI, Rune & Floating-Text icons synced.`);

    // =========================================================================
    // 4. OFFICIAL CLIENT ANIMATED HEX-MAGIC VIDEOS (.webm -> iOS H.264 .mp4)
    // =========================================================================
    console.log('[4/5] Syncing & Transcoding Official Animated Videos to iOS-universal H.264 .mp4...');
    const videos = [
      ['video/lobby_bg_magic.mp4', `${CD_PLUG}rcp-fe-lol-navigation/global/default/eog_looping_bgmagic.webm`, 720],
      ['video/party_status_loop.mp4', `${CD_PLUG}rcp-fe-lol-parties/global/default/party-status-bg-loop.webm`, 720],
      ['video/queue_loop.mp4', `${CD_PLUG}rcp-fe-lol-parties/global/default/queue-delay-bg-loop.webm`, 720],
      ['video/eog_explode_magic.mp4', `${CD_PLUG}rcp-fe-lol-navigation/global/default/eog_explodelarge_magic.webm`, 720],
      ['video/eog_intro_magic.mp4', `${CD_PLUG}rcp-fe-lol-navigation/global/default/eog_intro_magic.webm`, 720],
      ['video/eog_scoreboard_glow.mp4', `${CD_PLUG}rcp-fe-lol-postgame/global/default/eog_scoreboard_team_color.webm`, 720],
      ['video/pos_assign_south.mp4', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/video/position-assignment-intro/map-south-intro.webm`, 640],
    ];
    for (const [out, url, maxW] of videos) {
      const raw = await fetchBuf(url);
      const inPath = path.join(tmpDir, `${path.basename(out, '.mp4')}.webm`);
      const outPath = path.join(ROOT, out);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(inPath, raw);
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-v', 'error',
          '-i', inPath,
          '-an',
          '-vf', `scale='trunc(min(${maxW},iw)/2)*2':-2`,
          '-c:v', 'libx264',
          '-profile:v', 'baseline',
          '-level', '3.1',
          '-pix_fmt', 'yuv420p',
          '-crf', '27',
          '-preset', 'fast',
          '-movflags', '+faststart',
          outPath,
        ],
        { stdio: 'inherit' },
      );
      const sz = (fsSync.statSync(outPath).size / 1024).toFixed(1);
      console.log(`  ✓ ${out} (${sz} KB)`);
    }

    // =========================================================================
    // 5. OFFICIAL CLIENT BGM & SFX (.ogg -> iOS-universal .mp3)
    // =========================================================================
    console.log('[5/5] Syncing & Transcoding Official Client BGM & SFX to iOS-universal .mp3...');
    const audios = [
      // BGM
      ['audio/bgm/home_lobby.mp3', `${CD_PLUG}rcp-fe-lol-navigation/global/default/music-ac-home-main.ogg`, true],
      ['audio/bgm/champ_select_pick.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/music-cs-draft-pick-base-layer-01.ogg`, true],
      ['audio/bgm/champ_select_final.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/music-cs-draft-finalization-01.ogg`, true],
      // SFX
      ['audio/sfx/play_click.mp3', `${CD_PLUG}rcp-fe-lol-postgame/global/default/sfx-nav-button-play-click.ogg`, false],
      ['audio/sfx/find_match_click.mp3', `${CD_PLUG}rcp-fe-lol-parties/global/default/sfx-lobby-button-find-match-click.ogg`, false],
      ['audio/sfx/lobby_banner_flare.mp3', `${CD_PLUG}rcp-fe-lol-parties/global/default/sfx-lobby-banner-intro-flare.ogg`, false],
      ['audio/sfx/role_primary.mp3', `${CD_PLUG}rcp-fe-lol-parties/global/default/sfx-radialmenu-role-primary.ogg`, false],
      ['audio/sfx/draft_pick_intro.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/sfx-cs-draft-pick-intro.ogg`, false],
      ['audio/sfx/draft_your_turn.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/sfx-cs-draft-notif-yourpick.ogg`, false],
      ['audio/sfx/draft_ally_pick.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/sfx-cs-draft-left-pick-single.ogg`, false],
      ['audio/sfx/draft_enemy_pick.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/sfx-cs-draft-right-pick-single.ogg`, false],
      ['audio/sfx/lockin_click.mp3', `${CD_PLUG}rcp-fe-lol-champ-select/global/default/sounds/sfx-cs-lockin-button-click.ogg`, false],
      ['audio/sfx/eog_nexus_boom.mp3', `${CD_PLUG}rcp-fe-lol-postgame/global/default/sfx-eog-chaos-order.ogg`, false],
      ['audio/sfx/eog_victory_burst.mp3', `${CD_PLUG}rcp-fe-lol-postgame/global/default/sfx-eog-ui-gold-burst.ogg`, false],
      ['audio/sfx/eog_edge_flare.mp3', `${CD_PLUG}rcp-fe-lol-postgame/global/default/sfx-eog-ui-edge-flare.ogg`, false],
      ['audio/sfx/play_again.mp3', `${CD_PLUG}rcp-fe-lol-postgame/global/default/sfx-parties-notif-playagain.ogg`, false],
    ];
    for (const [out, url, isBgm] of audios) {
      const raw = await fetchBuf(url);
      const inPath = path.join(tmpDir, `${path.basename(out, '.mp3')}.ogg`);
      const outPath = path.join(ROOT, out);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(inPath, raw);
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-v', 'error',
          '-i', inPath,
          '-map_metadata', '-1',
          '-codec:a', 'libmp3lame',
          '-ar', '44100',
          '-ac', isBgm ? '2' : '1',
          '-b:a', isBgm ? '96k' : '64k',
          outPath,
        ],
        { stdio: 'inherit' },
      );
      const sz = (fsSync.statSync(outPath).size / 1024).toFixed(1);
      console.log(`  ✓ ${out} (${sz} KB)`);
    }

    // Rebuild public/assets/local-manifest.json
    const allAssets = walk(ROOT)
      .filter((p) => {
        const bn = path.basename(p);
        return bn !== 'local-manifest.json' && bn !== '.gitkeep';
      })
      .map((p) => path.relative(PUBLIC_DIR, p).replace(/\\/g, '/'))
      .sort();
    fsSync.writeFileSync(path.join(ROOT, 'local-manifest.json'), JSON.stringify({ files: allAssets }, null, 2));
    console.log(`[DONE] Rebuilt local-manifest.json with ${allAssets.length} total official assets!`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
