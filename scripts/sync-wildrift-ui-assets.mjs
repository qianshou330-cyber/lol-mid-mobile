#!/usr/bin/env node
/**
 * Syncs authentic official Riot client UI artwork (Summoner's Rift & ARAM painted panoramas,
 * Ready-Check circular portal cutouts, Champion Select golden compass rings, Heraldic Banner rings)
 * from CommunityDragon into public/assets/ui/client/ and rebuilds public/assets/local-manifest.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_ASSETS = path.join(ROOT, 'public/assets');
const OUT_DIR = path.join(PUBLIC_ASSETS, 'ui/client');

const CD_BASE = 'https://raw.communitydragon.org/latest/plugins';

const ASSETS = [
  {
    file: 'sr_gameflow_bg.jpg',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru/img/gameflow-background.jpg`,
  },
  {
    file: 'sr_parties_bg.jpg',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru/img/parties-background.jpg`,
  },
  {
    file: 'sr_ready_check_bg.png',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru/img/ready-check-background.png`,
  },
  {
    file: 'sr_champ_intro.jpg',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru/img/champ-select-planning-intro.jpg`,
  },
  {
    file: 'aram_parties_bg.jpg',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/aram/img/parties-background.jpg`,
  },
  {
    file: 'aram_ready_check_bg.png',
    url: `${CD_BASE}/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/aram/img/ready-check-background.png`,
  },
  {
    file: 'ring_splash_dashed.png',
    url: `${CD_BASE}/rcp-fe-lol-champ-select/global/default/images/champion-ring/ring-splash-dashed.png`,
  },
  {
    file: 'ring_splash_outer.png',
    url: `${CD_BASE}/rcp-fe-lol-champ-select/global/default/images/champion-ring/ring-splash-outer-left.png`,
  },
  {
    file: 'ring_splash_inner.png',
    url: `${CD_BASE}/rcp-fe-lol-champ-select/global/default/images/champion-ring/ring-splash-inner-left.png`,
  },
  {
    file: 'banner_ring_main.png',
    url: `${CD_BASE}/rcp-fe-lol-parties/global/default/banner-ring-main.png`,
  },
  {
    file: 'captain_icon_frame.png',
    url: `${CD_BASE}/rcp-fe-lol-parties/global/default/captain-icon-frame.png`,
  },
  {
    file: 'summoner_icon_ring.png',
    url: `${CD_BASE}/rcp-fe-lol-parties/global/default/summoner-icon-ring.png`,
  },
  {
    file: 'pos_pin.png',
    url: `${CD_BASE}/rcp-fe-lol-champ-select/global/default/images/position-assignment/pin.png`,
  },
];

function walkAssets(dir, prefix = './assets') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'local-manifest.json') continue;
    const full = path.join(dir, ent.name);
    const rel = `${prefix}/${ent.name}`;
    if (ent.isDirectory()) out.push(...walkAssets(full, rel));
    else out.push(rel);
  }
  return out;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let ok = 0;
  for (const item of ASSETS) {
    const dst = path.join(OUT_DIR, item.file);
    const res = await fetch(item.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${item.url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) throw new Error(`Suspiciously small file (${buf.length}B): ${item.file}`);
    fs.writeFileSync(dst, buf);
    ok++;
    console.log(`[OK] ${item.file} (${(buf.length / 1024).toFixed(1)} KB)`);
  }

  const manifestFiles = walkAssets(PUBLIC_ASSETS).sort();
  const manifestPath = path.join(PUBLIC_ASSETS, 'local-manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ generatedAt: new Date().toISOString(), count: manifestFiles.length, files: manifestFiles }, null, 2),
  );
  console.log(`\nSynced ${ok}/${ASSETS.length} official Wild Rift client UI assets.`);
  console.log(`Rebuilt local-manifest.json: ${manifestFiles.length} total assets.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
