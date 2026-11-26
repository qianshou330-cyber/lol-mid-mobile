#!/usr/bin/env node
/**
 * One-click sync script: downloads ONLY our 10 champions' .lmesh, .lanim, and texture .png
 * files from tengge1/lol-model-viewer into public/assets/lol_models/ so GitHub Pages
 * serves real 3D LoL champion models & skeletal animations 100% self-hosted.
 *
 * Usage: npm run sync-models
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const HERO_KEYS = [
  { id: 'yasuo', key: 157 },
  { id: 'lee_sin', key: 64 },
  { id: 'ezreal', key: 81 },
  { id: 'garen', key: 86 },
  { id: 'annie', key: 1 },
  { id: 'lux', key: 99 },
  { id: 'zed', key: 238 },
  { id: 'riven', key: 92 },
  { id: 'darius', key: 122 },
  { id: 'vayne', key: 67 },
];

const BASE =
  'https://cdn.jsdelivr.net/gh/tengge1/lol-model-viewer@master/LOLModelViewer/LOLModelViewer/resource/';
const OUT = path.resolve(process.cwd(), 'public', 'assets', 'lol_models');

function readLmeshHeaderNames(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 0;
  const magic = view.getUint32(pos, true);
  pos += 4;
  if (magic !== 604210091) return null;
  pos += 4; // version
  const readStr = () => {
    const len = view.getUint16(pos, true);
    pos += 2;
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(pos++));
    return s;
  };
  return { animFile: readStr(), textureFile: readStr() };
}

async function fetchBuf(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  console.log('[sync-models] 开始从 tengge1/lol-model-viewer 同步 10 位英雄的 .lmesh/.lanim/贴图...');
  for (const h of HERO_KEYS) {
    const stem = `${h.key}_0`;
    const meshBuf = await fetchBuf(`${BASE}models/${stem}.lmesh`);
    const meshDest = path.join(OUT, 'models', `${stem}.lmesh`);
    await fs.mkdir(path.dirname(meshDest), { recursive: true });
    await fs.writeFile(meshDest, meshBuf);

    const names = readLmeshHeaderNames(meshBuf);
    if (!names) {
      console.warn(`  ! 跳过无效 lmesh: ${stem}`);
      continue;
    }

    if (names.animFile) {
      const animBuf = await fetchBuf(`${BASE}models/${names.animFile}.lanim`);
      await fs.writeFile(path.join(OUT, 'models', `${names.animFile}.lanim`), animBuf);
    }

    if (names.textureFile) {
      const texBuf = await fetchBuf(`${BASE}textures/${h.key}/${names.textureFile}.png`);
      const texDest = path.join(OUT, 'textures', String(h.key), `${names.textureFile}.png`);
      await fs.mkdir(path.dirname(texDest), { recursive: true });
      await fs.writeFile(texDest, texBuf);
    }

    console.log(
      `  ✓ ${h.id} (${stem}) | anim: ${names.animFile}.lanim | tex: ${names.textureFile}.png`,
    );
  }
  console.log('[sync-models] 完成！现在打包 dist 并推送 GitHub Pages 即可完全自托管真实 3D 英雄模型。');
}

main().catch((err) => {
  console.error('[sync-models] 同步失败:', err);
  process.exit(1);
});
