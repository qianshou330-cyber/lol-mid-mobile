#!/usr/bin/env node
/**
 * One-click sync script: downloads official Riot Data Dragon champion avatars,
 * zh_CN Q/W/E/R skill icons, shop item icons, Tencent loading splashes, and
 * CommunityDragon zh_CN champion choose voice lines (.ogg) into public/assets/.
 *
 * Usage: npm run sync-assets
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const HEROES = [
  { id: 'yasuo', ddragonId: 'Yasuo', key: 157, skin: '157000' },
  { id: 'lee_sin', ddragonId: 'LeeSin', key: 64, skin: '64000' },
  { id: 'ezreal', ddragonId: 'Ezreal', key: 81, skin: '81000' },
  { id: 'garen', ddragonId: 'Garen', key: 86, skin: '86000' },
  { id: 'annie', ddragonId: 'Annie', key: 1, skin: '1000' },
  { id: 'lux', ddragonId: 'Lux', key: 99, skin: '99000' },
  { id: 'zed', ddragonId: 'Zed', key: 238, skin: '238000' },
  { id: 'riven', ddragonId: 'Riven', key: 92, skin: '92000' },
  { id: 'darius', ddragonId: 'Darius', key: 122, skin: '122000' },
  { id: 'vayne', ddragonId: 'Vayne', key: 67, skin: '67000' },
];

const ITEM_IDS = ['1055', '1056', '3006', '3071', '3031', '3089'];
const SLOTS = ['q', 'w', 'e', 'r'];
const ROOT = path.resolve(process.cwd(), 'public', 'assets');

async function downloadFile(url, dest) {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buf);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  console.log('[sync-assets] 查询最新 Riot Data Dragon 版本...');
  const verRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
  const versions = await verRes.json();
  const ver = versions[0];
  console.log(`[sync-assets] 当前最新版本: ${ver}`);

  const syncedFiles = [];
  for (const h of HEROES) {
    // Avatar
    const avatarPath = path.join(ROOT, 'ui', 'champions', `${h.id}.png`);
    const avatarOk =
      (await downloadFile(
        `https://ddragon.leagueoflegends.com/cdn/${ver}/img/champion/${h.ddragonId}.png`,
        avatarPath,
      )) ||
      (await downloadFile(
        `https://game.gtimg.cn/images/lol/act/img/champion/${h.ddragonId}.png`,
        avatarPath,
      ));
    if (avatarOk) syncedFiles.push(`./assets/ui/champions/${h.id}.png`);

    // Splash loading card
    const splashOk =
      (await downloadFile(
        `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${h.ddragonId}_0.jpg`,
        path.join(ROOT, 'ui', 'splash', `${h.id}.jpg`),
      )) ||
      (await downloadFile(
        `https://game.gtimg.cn/images/lol/act/img/skinloading/${h.skin}.jpg`,
        path.join(ROOT, 'ui', 'splash', `${h.id}.jpg`),
      ));
    if (splashOk) syncedFiles.push(`./assets/ui/splash/${h.id}.jpg`);

    // Champion Q/W/E/R spell icons from zh_CN JSON
    const jsonRes = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/data/zh_CN/champion/${h.ddragonId}.json`,
    );
    if (jsonRes.ok) {
      const data = await jsonRes.json();
      const spells = data?.data?.[h.ddragonId]?.spells ?? [];
      for (let i = 0; i < 4; i++) {
        const imgName = spells[i]?.image?.full;
        if (!imgName) continue;
        const ok = await downloadFile(
          `https://ddragon.leagueoflegends.com/cdn/${ver}/img/spell/${imgName}`,
          path.join(ROOT, 'ui', 'skills', `${h.id}_${SLOTS[i]}.png`),
        );
        if (ok) syncedFiles.push(`./assets/ui/skills/${h.id}_${SLOTS[i]}.png`);
      }
    }

    // CommunityDragon Chinese choose voice line
    const voOk = await downloadFile(
      `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/champion-choose-vo/${h.key}.ogg`,
      path.join(ROOT, 'audio', 'vo', `${h.id}_choose.ogg`),
    );

    console.log(`  ✓ ${h.id} (${h.ddragonId}) | 头像:${avatarOk ? 'OK' : 'SKIP'} | 选人语音:${voOk ? 'OK' : 'SKIP'}`);
  }

  for (const itemId of ITEM_IDS) {
    const ok = await downloadFile(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/img/item/${itemId}.png`,
      path.join(ROOT, 'ui', 'items', `${itemId}.png`),
    );
    if (ok) syncedFiles.push(`./assets/ui/items/${itemId}.png`);
  }

  await fs.writeFile(
    path.join(ROOT, 'local-manifest.json'),
    JSON.stringify({ synced: true, version: ver, files: syncedFiles }, null, 2),
  );
  console.log(`[sync-assets] 全部 ${syncedFiles.length} 个 2D 图标与选人语音已同步并写入 local-manifest.json！`);
}

main().catch((err) => {
  console.error('[sync-assets] 失败:', err);
  process.exit(1);
});
