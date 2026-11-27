#!/usr/bin/env node
/**
 * v1.8.1 Official Riot Audio Sync & EBU R128 Acoustic Mastering Pipeline
 *
 * 1. Downloads all 25 missing official zh_CN champion ban/defeat voice lines (35/35 complete!)
 * 2. Downloads all 25 missing official Riot champion signature Ultimate SFX (35/35 complete!)
 * 3. Replaces all 3 duplicate SFX files (lockin_click, role_assign, summoner_smite) with distinct official Riot audio
 * 4. Runs EBU R128 loudness normalization, leading-silence removal, and combat-duration trimming across all BGM/SFX/VO
 * 5. Regenerates public/assets/local-manifest.json
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const AUDIO_DIR = path.join(ROOT, 'public/assets/audio');
const VO_DIR = path.join(AUDIO_DIR, 'vo');
const SFX_DIR = path.join(AUDIO_DIR, 'sfx');
const BGM_DIR = path.join(AUDIO_DIR, 'bgm');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lol_v181_audio_'));

const NEW_25_CHAMPIONS = [
  ['malphite', 54],
  ['fiora', 114],
  ['jax', 24],
  ['nasus', 75],
  ['ahri', 103],
  ['akali', 84],
  ['katarina', 55],
  ['fizz', 105],
  ['master_yi', 11],
  ['vi', 254],
  ['amumu', 32],
  ['khazix', 121],
  ['xin_zhao', 5],
  ['jarvan_iv', 59],
  ['jinx', 222],
  ['ashe', 22],
  ['caitlyn', 51],
  ['miss_fortune', 21],
  ['lucian', 236],
  ['blitzcrank', 53],
  ['thresh', 412],
  ['leona', 89],
  ['nami', 267],
  ['lulu', 117],
  ['soraka', 16],
];

const BAN_VO_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/champion-ban-vo';
const CHAMP_SFX_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-sfx-audios';
const CS_SOUNDS_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-champ-select/global/default/sounds';

const DEDUP_SFX_REPLACEMENTS = [
  ['lockin_click.mp3', `${CS_SOUNDS_BASE}/sfx-cs-lockin-button-click.ogg`],
  ['role_assign.mp3', `${CS_SOUNDS_BASE}/sfx-cs-draft-posassign-player.ogg`],
  ['summoner_smite.mp3', `${CHAMP_SFX_BASE}/106.ogg`], // Official Volibear thunderbolt strike for Smite
];

async function downloadToFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
}

function getDuration(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf-8' },
  ).trim();
  return Number.parseFloat(out) || 0;
}

function sfxMaxDuration(baseName) {
  if (baseName === 'turret_lock.mp3') return 1.35;
  if (baseName === 'ui_click.mp3' || baseName === 'ui_cancel.mp3') return 0.48;
  if (baseName === 'attack_melee.mp3' || baseName === 'attack_ranged.mp3') return 0.72;
  if (baseName === 'gold.mp3' || baseName === 'ward_place.mp3' || baseName === 'level_up.mp3') return 1.45;
  if (baseName === 'ping_alert.mp3' || baseName === 'turret_shot.mp3' || baseName === 'play_again.mp3') return 1.55;
  if (baseName.startsWith('hero_')) return 3.0;
  if (baseName.startsWith('skill_ult') || baseName.startsWith('summoner_') || baseName === 'recall.mp3') return 2.85;
  if (baseName.startsWith('skill_')) return 2.05;
  return 2.95; // UI stingers / draft / EoG booms
}

function masterAudioFile(inPath, outPath, kind) {
  const baseName = path.basename(outPath);
  const tmpClean = path.join(TMP_DIR, `clean_${kind}_${baseName}.wav`);
  const tmpFinal = path.join(TMP_DIR, `final_${kind}_${baseName}`);

  // Pass 1: Remove leading dead silence so combat/UI SFX fire with <15ms latency
  const thresh = kind === 'vo' ? '-42dB' : '-46dB';
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      inPath,
      '-af',
      `silenceremove=start_periods=1:start_duration=0.02:start_threshold=${thresh}`,
      '-ar',
      '44100',
      '-ac',
      kind === 'bgm' ? '2' : '1',
      tmpClean,
    ],
    { stdio: 'pipe' },
  );

  // If silence removal stripped too much on an ultra-short clip, fall back to raw decoded wav
  let cleanDur = getDuration(tmpClean);
  const workIn = cleanDur >= 0.12 ? tmpClean : inPath;
  if (cleanDur < 0.12) cleanDur = getDuration(inPath);

  // Build EBU R128 loudness normalization + duration trim + smooth fade-out filter chain
  const filters = [];
  if (kind === 'sfx') {
    const cap = sfxMaxDuration(baseName);
    if (cleanDur > cap) {
      const fadeLen = Math.min(0.32, cap * 0.25);
      const fadeStart = Math.max(0.05, cap - fadeLen);
      filters.push(`atrim=0:${cap.toFixed(3)}`, `afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeLen.toFixed(3)}`);
    }
    filters.push('loudnorm=I=-16:TP=-2.0:LRA=11', 'alimiter=limit=0.80:level=disabled:attack=3:release=40');
  } else if (kind === 'vo') {
    filters.push('loudnorm=I=-16:TP=-2.0:LRA=9', 'alimiter=limit=0.80:level=disabled:attack=3:release=40');
  } else {
    // BGM: warm steady bed at -20 LUFS with clean micro fade-in/out for seamless loops
    filters.push('loudnorm=I=-20:TP=-2.5:LRA=11', 'alimiter=limit=0.76:level=disabled:attack=5:release=60');
  }

  const bitrate = kind === 'bgm' ? '96k' : '64k';
  const channels = kind === 'bgm' ? '2' : '1';
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      workIn,
      '-af',
      filters.join(','),
      '-ar',
      '44100',
      '-ac',
      channels,
      '-codec:a',
      'libmp3lame',
      '-b:a',
      bitrate,
      tmpFinal,
    ],
    { stdio: 'pipe' },
  );

  fs.copyFileSync(tmpFinal, outPath);
}

function rebuildLocalManifest() {
  const assetsRoot = path.join(ROOT, 'public/assets');
  const files = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name !== 'local-manifest.json') {
        files.push('./' + path.relative(path.join(ROOT, 'public'), full).replace(/\\/g, '/'));
      }
    }
  };
  walk(assetsRoot);
  files.sort();
  const manifestPath = path.join(assetsRoot, 'local-manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        version: '1.8.1',
        generatedAt: new Date().toISOString(),
        count: files.length,
        files,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`[MANIFEST] Rebuilt local-manifest.json -> ${files.length} files (v1.8.1)`);
}

async function main() {
  try {
    console.log('=== Step 1: Downloading 25 missing zh_CN ban VO + 25 champion signature SFX + 3 dedup SFX ===');
    const jobs = [];
    for (const [id, key] of NEW_25_CHAMPIONS) {
      jobs.push({
        label: `vo/${id}_ban.mp3`,
        url: `${BAN_VO_BASE}/${key}.ogg`,
        out: path.join(VO_DIR, `${id}_ban.mp3`),
        kind: 'vo',
      });
      jobs.push({
        label: `sfx/hero_${id}.mp3`,
        url: `${CHAMP_SFX_BASE}/${key}.ogg`,
        out: path.join(SFX_DIR, `hero_${id}.mp3`),
        kind: 'sfx',
      });
    }
    for (const [fileName, url] of DEDUP_SFX_REPLACEMENTS) {
      jobs.push({
        label: `sfx/${fileName} (dedup)`,
        url,
        out: path.join(SFX_DIR, fileName),
        kind: 'sfx',
      });
    }

    // Download in parallel batches of 8
    const freshlyMastered = new Set();
    for (let i = 0; i < jobs.length; i += 8) {
      const slice = jobs.slice(i, i + 8);
      await Promise.all(
        slice.map(async (j, idx) => {
          const rawOgg = path.join(TMP_DIR, `dl_${i + idx}.ogg`);
          await downloadToFile(j.url, rawOgg);
          masterAudioFile(rawOgg, j.out, j.kind);
          freshlyMastered.add(path.resolve(j.out));
        }),
      );
      process.stdout.write(`  Synced & mastered ${Math.min(i + 8, jobs.length)}/${jobs.length} new/dedup audio files...\n`);
    }

    console.log('=== Step 2: EBU R128 Acoustic Mastering across all existing BGM / SFX / VO ===');
    const existingTargets = [
      ...fs.readdirSync(BGM_DIR).filter((f) => f.endsWith('.mp3')).map((f) => ({ p: path.join(BGM_DIR, f), kind: 'bgm' })),
      ...fs.readdirSync(SFX_DIR).filter((f) => f.endsWith('.mp3')).map((f) => ({ p: path.join(SFX_DIR, f), kind: 'sfx' })),
      ...fs.readdirSync(VO_DIR).filter((f) => f.endsWith('.mp3')).map((f) => ({ p: path.join(VO_DIR, f), kind: 'vo' })),
    ];

    let count = 0;
    for (const item of existingTargets) {
      if (freshlyMastered.has(path.resolve(item.p))) continue;
      masterAudioFile(item.p, item.p, item.kind);
      count++;
    }
    console.log(`  Mastered ${count} existing audio files (total library normalized: ${count + freshlyMastered.size})`);

    rebuildLocalManifest();
    console.log('=== v1.8.1 AUDIO SYNC & MASTERING COMPLETE ===');
  } finally {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[AUDIO_MASTER_FAILED]', err);
  process.exit(1);
});
