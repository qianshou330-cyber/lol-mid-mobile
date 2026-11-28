#!/usr/bin/env node
/**
 * v1.8.2 Official Riot 2021 Coven Animated Lobby Background Video Pipeline
 * Source: https://universe.communitydragon.org/events/2021/coven/videos/
 *
 * Downloads all 7 official 2021 Coven seamless animated splashes (.webm VP9),
 * crops out the 24px event-page top notch on individual hero clips, transcodes
 * to universal iOS Safari / WeChat / Android / Desktop H.264 Main Profile MP4
 * (1280x720, yuv420p, -an silent, +faststart), generates instant JPG posters,
 * and rebuilds public/assets/local-manifest.json (v1.8.2).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_ASSETS = path.join(ROOT, 'public/assets');
const OUT_DIR = path.join(PUBLIC_ASSETS, 'video/coven');
const TMP_DIR = '/tmp/v182_coven_sync';
const BASE_URL = 'https://universe.communitydragon.org/events/2021/coven/videos';

const VIDEOS = [
  { id: 'coven_all', src: 'All.webm', cropTop: 0 },
  { id: 'coven_ahri', src: 'Ahri.webm', cropTop: 24 },
  { id: 'coven_ashe', src: 'Ashe.webm', cropTop: 24 },
  { id: 'coven_malphite', src: 'Malphite.webm', cropTop: 24 },
  { id: 'coven_evelynn', src: 'Evelynn.webm', cropTop: 24 },
  { id: 'coven_cassiopeia', src: 'Cassiopeia.webm', cropTop: 24 },
  { id: 'coven_warwick', src: 'Warwick.webm', cropTop: 24 },
];

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

async function downloadFile(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

function walkAssets(dir, base = PUBLIC_ASSETS, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkAssets(full, base, out);
    } else if (ent.isFile() && ent.name !== 'local-manifest.json') {
      const rel = './assets/' + path.relative(base, full).split(path.sep).join('/');
      out.push(rel);
    }
  }
  return out;
}

async function main() {
  console.log('=== Syncing & Transcoding 7 Official 2021 Coven Animated Lobby Videos ===');
  let totalMp4Bytes = 0;
  let totalPosterBytes = 0;

  for (const item of VIDEOS) {
    const rawPath = path.join(TMP_DIR, item.src);
    const cachedInspect = path.join('/tmp/coven_inspect', item.src);
    if (fs.existsSync(cachedInspect) && fs.statSync(cachedInspect).size > 100000) {
      fs.copyFileSync(cachedInspect, rawPath);
    } else {
      const dlBytes = await downloadFile(`${BASE_URL}/${item.src}`, rawPath);
      console.log(`  Downloaded ${item.src} (${(dlBytes / 1024).toFixed(1)} KB)`);
    }

    const mp4Path = path.join(OUT_DIR, `${item.id}.mp4`);
    const posterPath = path.join(OUT_DIR, `${item.id}_poster.jpg`);

    // Crop top 24px event-header notch on individual hero videos & scale cleanly to 1280x720 16:9
    const vf =
      item.cropTop > 0
        ? `crop=iw:ih-${item.cropTop}:0:${item.cropTop},scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720`
        : 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720';

    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        rawPath,
        '-vf',
        vf,
        '-c:v',
        'libx264',
        '-profile:v',
        'main',
        '-level',
        '3.1',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '23',
        '-preset',
        'medium',
        '-r',
        '25',
        '-g',
        '50',
        '-an',
        '-movflags',
        '+faststart',
        mp4Path,
      ],
      { stdio: 'inherit' },
    );

    // Extract instant first-frame poster (1.0s into loop for vibrant pose)
    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-ss',
        '1.0',
        '-i',
        mp4Path,
        '-frames:v',
        '1',
        '-q:v',
        '4',
        posterPath,
      ],
      { stdio: 'inherit' },
    );

    const mp4Size = fs.statSync(mp4Path).size;
    const jpgSize = fs.statSync(posterPath).size;
    totalMp4Bytes += mp4Size;
    totalPosterBytes += jpgSize;
    console.log(
      `  ✓ ${item.id}.mp4 (${(mp4Size / 1024).toFixed(1)} KB) + ${item.id}_poster.jpg (${(jpgSize / 1024).toFixed(1)} KB)`,
    );
  }

  // Rebuild local-manifest.json
  const files = walkAssets(PUBLIC_ASSETS).sort();
  const manifest = {
    version: '1.8.2',
    generatedAt: new Date().toISOString(),
    count: files.length,
    files,
  };
  fs.writeFileSync(path.join(PUBLIC_ASSETS, 'local-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log(
    `[SUMMARY] 7 MP4s = ${(totalMp4Bytes / 1024 / 1024).toFixed(2)} MB, 7 Posters = ${(totalPosterBytes / 1024).toFixed(1)} KB`,
  );
  console.log(`[MANIFEST] Rebuilt local-manifest.json -> ${files.length} files (v1.8.2)`);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
