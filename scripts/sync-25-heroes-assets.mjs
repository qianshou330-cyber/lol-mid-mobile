#!/usr/bin/env node
/**
 * Syncs official Riot assets for all 25 new Wild Rift champions (bringing total roster to 35):
 *  1. Official 3D skeletal models (.lmesh + .lanim + referenced .png texture) from tengge1/lol-model-viewer
 *     into public/assets/lol_models/ (resumable, skips already verified files)
 *  2. Riot Data Dragon official avatars, loading splashes, Q/W/E/R skill icons & passive icons
 *     into public/assets/ui/{champions,splash,skills,passives}/
 *  3. CommunityDragon zh_CN champion choose voiceovers (.ogg -> iOS/WeChat-universal .mp3 via ffmpeg)
 *     into public/assets/audio/vo/<id>_choose.mp3
 *  4. Rebuilds public/assets/local-manifest.json preserving all existing assets + newly synced assets
 *
 * Usage: npm run sync-25-heroes
 */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const NEW_25_HEROES = [
  // Top (+4)
  { id: 'malphite', ddragonId: 'Malphite', key: 54, skin: '54000' },
  { id: 'fiora', ddragonId: 'Fiora', key: 114, skin: '114000' },
  { id: 'jax', ddragonId: 'Jax', key: 24, skin: '24000' },
  { id: 'nasus', ddragonId: 'Nasus', key: 75, skin: '75000' },
  // Mid (+4)
  { id: 'ahri', ddragonId: 'Ahri', key: 103, skin: '103000' },
  { id: 'akali', ddragonId: 'Akali', key: 84, skin: '84000' },
  { id: 'katarina', ddragonId: 'Katarina', key: 55, skin: '55000' },
  { id: 'fizz', ddragonId: 'Fizz', key: 105, skin: '105000' },
  // Jungle (+6)
  { id: 'master_yi', ddragonId: 'MasterYi', key: 11, skin: '11000' },
  { id: 'vi', ddragonId: 'Vi', key: 254, skin: '254000' },
  { id: 'amumu', ddragonId: 'Amumu', key: 32, skin: '32000' },
  { id: 'khazix', ddragonId: 'Khazix', key: 121, skin: '121000' },
  { id: 'xin_zhao', ddragonId: 'XinZhao', key: 5, skin: '5000' },
  { id: 'jarvan_iv', ddragonId: 'JarvanIV', key: 59, skin: '59000' },
  // ADC (+5)
  { id: 'jinx', ddragonId: 'Jinx', key: 222, skin: '222000' },
  { id: 'ashe', ddragonId: 'Ashe', key: 22, skin: '22000' },
  { id: 'caitlyn', ddragonId: 'Caitlyn', key: 51, skin: '51000' },
  { id: 'miss_fortune', ddragonId: 'MissFortune', key: 21, skin: '21000' },
  { id: 'lucian', ddragonId: 'Lucian', key: 236, skin: '236000' },
  // Support (+6)
  { id: 'blitzcrank', ddragonId: 'Blitzcrank', key: 53, skin: '53000' },
  { id: 'thresh', ddragonId: 'Thresh', key: 412, skin: '412000' },
  { id: 'leona', ddragonId: 'Leona', key: 89, skin: '89000' },
  { id: 'nami', ddragonId: 'Nami', key: 267, skin: '267000' },
  { id: 'lulu', ddragonId: 'Lulu', key: 117, skin: '117000' },
  { id: 'soraka', ddragonId: 'Soraka', key: 16, skin: '16000' },
];

const MODEL_BASES = [
  'https://raw.githubusercontent.com/tengge1/lol-model-viewer/master/LOLModelViewer/LOLModelViewer/resource/',
  'https://cdn.jsdelivr.net/gh/tengge1/lol-model-viewer@master/LOLModelViewer/LOLModelViewer/resource/',
];
const CDRAGON_ZH_VO =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/champion-choose-vo';
const CDRAGON_DEFAULT_VO =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-choose-vo';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const ROOT = path.join(PUBLIC_DIR, 'assets');
const MODELS_OUT = path.join(ROOT, 'lol_models');
const SLOTS = ['q', 'w', 'e', 'r'];
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' };
const MAGIC_LMESH = 604210091;

function readLmeshHeaderNames(buf) {
  if (!buf || buf.byteLength < 16) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 0;
  const magic = view.getUint32(pos, true);
  pos += 4;
  if (magic !== MAGIC_LMESH) return null;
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

async function fetchBuf(url, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 350 * (i + 1)));
    }
  }
  throw lastErr;
}

async function fetchFromCandidates(urls) {
  let lastErr;
  for (const url of urls) {
    try {
      return await fetchBuf(url, 2);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function ensureFile(dest, urls, validator) {
  if (fsSync.existsSync(dest)) {
    const existing = await fs.readFile(dest);
    if (existing.byteLength > 0 && (!validator || validator(existing))) {
      return existing;
    }
  }
  const buf = await fetchFromCandidates(urls);
  if (validator && !validator(buf)) {
    throw new Error(`Validation failed for ${dest}`);
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
  return buf;
}

function walk(dir) {
  const results = [];
  for (const entry of fsSync.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function syncOneHero(h, ddVer, tmpDir) {
  const stem = `${h.key}_0`;

  // 1) 3D .lmesh + .lanim + texture .png
  const meshDest = path.join(MODELS_OUT, 'models', `${stem}.lmesh`);
  const meshBuf = await ensureFile(
    meshDest,
    MODEL_BASES.map((b) => `${b}models/${stem}.lmesh`),
    (b) => readLmeshHeaderNames(b) !== null,
  );
  const names = readLmeshHeaderNames(meshBuf);
  if (!names) throw new Error(`Invalid lmesh header for ${h.id} (${stem})`);

  if (names.animFile) {
    const animDest = path.join(MODELS_OUT, 'models', `${names.animFile}.lanim`);
    await ensureFile(
      animDest,
      MODEL_BASES.map((b) => `${b}models/${names.animFile}.lanim`),
      (b) => b.byteLength > 128,
    );
  }
  if (names.textureFile) {
    const texDest = path.join(MODELS_OUT, 'textures', String(h.key), `${names.textureFile}.png`);
    const cdChar = h.ddragonId.toLowerCase();
    await ensureFile(
      texDest,
      [
        ...MODEL_BASES.map((b) => `${b}textures/${h.key}/${names.textureFile}.png`),
        `https://raw.communitydragon.org/latest/game/assets/characters/${cdChar}/skins/base/${names.textureFile}.png`,
      ],
      (b) => b.byteLength > 128,
    );
  }

  // 2) Data Dragon Avatar + Splash + Q/W/E/R + Passive icons
  await ensureFile(path.join(ROOT, 'ui', 'champions', `${h.id}.png`), [
    `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/champion/${h.ddragonId}.png`,
    `https://game.gtimg.cn/images/lol/act/img/champion/${h.ddragonId}.png`,
  ]);

  await ensureFile(path.join(ROOT, 'ui', 'splash', `${h.id}.jpg`), [
    `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${h.ddragonId}_0.jpg`,
    `https://game.gtimg.cn/images/lol/act/img/skinloading/${h.skin}.jpg`,
  ]);

  const jsonBuf = await fetchBuf(
    `https://ddragon.leagueoflegends.com/cdn/${ddVer}/data/zh_CN/champion/${h.ddragonId}.json`,
  );
  const champJson = JSON.parse(jsonBuf.toString('utf8'));
  const champData = champJson?.data?.[h.ddragonId];
  if (!champData) throw new Error(`Missing Data Dragon champion data for ${h.ddragonId}`);

  const spellFiles = [];
  for (let i = 0; i < 4; i++) {
    const imgName = champData.spells?.[i]?.image?.full;
    if (!imgName) throw new Error(`Missing spell[${i}] image for ${h.ddragonId}`);
    spellFiles.push(imgName);
    await ensureFile(path.join(ROOT, 'ui', 'skills', `${h.id}_${SLOTS[i]}.png`), [
      `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/spell/${imgName}`,
    ]);
  }

  const passiveImg = champData.passive?.image?.full;
  if (!passiveImg) throw new Error(`Missing passive image for ${h.ddragonId}`);
  await ensureFile(path.join(ROOT, 'ui', 'passives', `${h.id}_passive.png`), [
    `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/passive/${passiveImg}`,
  ]);

  // 3) CommunityDragon zh_CN choose VO -> iOS/WeChat universal .mp3
  const voMp3Dest = path.join(ROOT, 'audio', 'vo', `${h.id}_choose.mp3`);
  if (!fsSync.existsSync(voMp3Dest) || fsSync.statSync(voMp3Dest).size < 512) {
    const voOggBuf = await fetchFromCandidates([
      `${CDRAGON_ZH_VO}/${h.key}.ogg`,
      `${CDRAGON_DEFAULT_VO}/${h.key}.ogg`,
    ]);
    const inOgg = path.join(tmpDir, `${h.id}_choose.ogg`);
    await fs.writeFile(inOgg, voOggBuf);
    await fs.mkdir(path.dirname(voMp3Dest), { recursive: true });
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v', 'error',
        '-i', inOgg,
        '-map_metadata', '-1',
        '-codec:a', 'libmp3lame',
        '-ar', '44100',
        '-ac', '1',
        '-b:a', '64k',
        voMp3Dest,
      ],
      { stdio: 'inherit' },
    );
  }

  const meshKB = (meshBuf.byteLength / 1024).toFixed(0);
  const animKB = names.animFile
    ? (fsSync.statSync(path.join(MODELS_OUT, 'models', `${names.animFile}.lanim`)).size / 1024).toFixed(0)
    : '0';
  const voKB = (fsSync.statSync(voMp3Dest).size / 1024).toFixed(0);
  console.log(
    `  ✓ ${h.id.padEnd(13)} (${String(h.key).padStart(3)}) | mesh:${meshKB}KB anim:${animKB}KB tex:${names.textureFile}.png vo:${voKB}KB | spells:[${spellFiles.join(',')}]`,
  );
  return { id: h.id, spellFiles, passiveImg };
}

async function main() {
  console.log('[sync-25-heroes] Fetching latest Riot Data Dragon version...');
  const verBuf = await fetchBuf('https://ddragon.leagueoflegends.com/api/versions.json');
  const ddVer = JSON.parse(verBuf.toString('utf8'))[0];
  console.log(`[sync-25-heroes] Data Dragon version: ${ddVer}`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lol-sync25-'));
  try {
    const queue = [...NEW_25_HEROES];
    const results = [];
    const CONCURRENCY = 4;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (queue.length > 0) {
          const hero = queue.shift();
          if (!hero) break;
          const r = await syncOneHero(hero, ddVer, tmpDir);
          results.push(r);
        }
      }),
    );

    // Rebuild public/assets/local-manifest.json
    const allAssets = walk(ROOT)
      .filter((p) => {
        const bn = path.basename(p);
        return bn !== 'local-manifest.json' && bn !== '.gitkeep';
      })
      .map((p) => path.relative(PUBLIC_DIR, p).replace(/\\/g, '/'))
      .sort();

    await fs.writeFile(
      path.join(ROOT, 'local-manifest.json'),
      JSON.stringify({ files: allAssets }, null, 2),
    );
    console.log(
      `[sync-25-heroes] DONE! Synced ${results.length}/25 new champions; rebuilt local-manifest.json with ${allAssets.length} total official assets.`,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[sync-25-heroes] FAILED:', err);
  process.exit(1);
});
