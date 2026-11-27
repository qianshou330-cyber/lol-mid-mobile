import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PUBLIC_DIR = path.resolve(import.meta.dirname, '..', 'public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');
const AUDIO_DIR = path.join(ASSETS_DIR, 'audio');

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function main() {
  const oggs = walk(AUDIO_DIR).filter((p) => p.endsWith('.ogg')).sort();
  if (oggs.length === 0) {
    console.log('[transcode-ios-audio] No .ogg files found to transcode.');
  } else {
    let beforeBytes = 0;
    let afterBytes = 0;
    for (const oggPath of oggs) {
      const mp3Path = oggPath.replace(/\.ogg$/, '.mp3');
      const isBgm = oggPath.includes(`${path.sep}bgm${path.sep}`);
      const args = [
        '-y',
        '-v',
        'error',
        '-i',
        oggPath,
        '-map_metadata',
        '-1',
        '-codec:a',
        'libmp3lame',
        '-ar',
        '44100',
        '-ac',
        isBgm ? '2' : '1',
        '-b:a',
        isBgm ? '96k' : '64k',
        mp3Path,
      ];
      execFileSync('ffmpeg', args, { stdio: 'inherit' });
      const origSize = fs.statSync(oggPath).size;
      const newSize = fs.statSync(mp3Path).size;
      if (newSize < 500) {
        throw new Error(`Transcoded mp3 too small (${newSize}B): ${mp3Path}`);
      }
      beforeBytes += origSize;
      afterBytes += newSize;
      fs.unlinkSync(oggPath);
    }
    console.log(
      `[transcode-ios-audio] Transcoded ${oggs.length} official Riot audio files to iOS-universal .mp3: ${(beforeBytes / 1024 / 1024).toFixed(2)}MB -> ${(afterBytes / 1024 / 1024).toFixed(2)}MB`,
    );
  }

  // Rebuild public/assets/local-manifest.json
  const allAssets = walk(ASSETS_DIR)
    .filter((p) => {
      const bn = path.basename(p);
      return bn !== 'local-manifest.json' && bn !== '.gitkeep';
    })
    .map((p) => path.relative(PUBLIC_DIR, p).replace(/\\/g, '/'))
    .sort();
  const manifestPath = path.join(ASSETS_DIR, 'local-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify({ files: allAssets }, null, 2));
  console.log(`[transcode-ios-audio] Rebuilt local-manifest.json with ${allAssets.length} files.`);
}

main();
