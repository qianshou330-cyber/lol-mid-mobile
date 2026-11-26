#!/usr/bin/env node
/**
 * Builds a 100% self-contained single-file HTML artifact directly from the REAL
 * Three.js + TypeScript + Vite project, embedding:
 *   1) Full compiled Three.js + pako + GameWorld TypeScript bundle (IIFE, zero external script)
 *   2) All 66 official Riot 16.23.1 splashes, avatars, Q/W/E/R skill icons & shop item icons
 *   3) All 10 official tengge1/lol-model-viewer 3D champion models (.lmesh gzipped, trimmed
 *      gameplay .lanim skeletal animations, and official champion texture .png)
 *   4) All 10 official CommunityDragon zh_CN champion selection voice lines (.ogg)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, 'public', 'assets');
const OUT_HTML =
  process.argv[2] ||
  path.join(ROOT, 'dist-standalone', 'lol_mid_moba_playable.html');

const HERO_KEYS = [157, 64, 81, 86, 1, 99, 238, 92, 122, 67];
const HERO_IDS = [
  'yasuo', 'lee_sin', 'ezreal', 'garen', 'annie',
  'lux', 'zed', 'riven', 'darius', 'vayne',
];

const KEEP_CLIP_REGEX =
  /^(idle1?|run|run_haste|attack1|attack2|spell1|spell1a|spell2|spell3|spell4|recall|death)$/;

class BinReader {
  constructor(buf) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.pos = 0;
  }
  u8() { return this.view.getUint8(this.pos++); }
  u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i32() { const v = this.view.getInt32(this.pos, true); this.pos += 4; return v; }
  str() {
    const len = this.u16();
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(this.u8());
    return s;
  }
}

/** Trims a .lanim buffer to ONLY core gameplay clips (idle/run/attack/spell1-4/recall/death) */
function trimLanimBuffer(rawBuf) {
  const r = new BinReader(rawBuf);
  const magic = r.u32();
  if (magic !== 604210092) return rawBuf;
  const version = r.u32();
  const bodyBuf = version >= 2 ? zlib.inflateSync(rawBuf.subarray(r.pos)) : rawBuf.subarray(r.pos);
  const br = new BinReader(bodyBuf);
  const numAnims = br.u32();

  const parsedClips = [];
  for (let a = 0; a < numAnims; a++) {
    const startOff = br.pos;
    const name = br.str().toLowerCase();
    br.i32(); // fps
    const numBones = br.u32();
    for (let b = 0; b < numBones; b++) {
      const numFrames = br.u32();
      br.str(); // bone name
      br.u32(); // flags
      const floatsPerFrame = version >= 3 ? 10 : 7;
      br.pos += numFrames * floatsPerFrame * 4;
    }
    const endOff = br.pos;
    parsedClips.push({ name, slice: bodyBuf.subarray(startOff, endOff) });
  }

  let kept = parsedClips.filter((c) => KEEP_CLIP_REGEX.test(c.name));
  // Ensure at least one idle, run, attack, spell clip exists
  const ensure = (re) => {
    if (!kept.some((c) => re.test(c.name))) {
      const hit = parsedClips.find((c) => re.test(c.name));
      if (hit) kept.push(hit);
    }
  };
  ensure(/idle/);
  ensure(/run/);
  ensure(/attack/);
  ensure(/spell1/);
  ensure(/spell2/);
  ensure(/spell3/);
  ensure(/spell4/);
  if (kept.length === 0) kept = parsedClips.slice(0, 6);

  // Deduplicate by name
  const seen = new Set();
  kept = kept.filter((c) => {
    if (seen.has(c.name)) return false;
    seen.add(c.name);
    return true;
  });

  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(kept.length, 0);
  const rebuiltBody = Buffer.concat([countBuf, ...kept.map((c) => c.slice)]);
  const deflated = zlib.deflateSync(rebuiltBody, { level: 9 });

  const hdr = Buffer.alloc(8);
  hdr.writeUInt32LE(604210092, 0);
  hdr.writeUInt32LE(Math.max(2, version), 4);
  return Buffer.concat([hdr, deflated]);
}

function readLmeshTextureName(buf) {
  const r = new BinReader(buf);
  if (r.u32() !== 604210091) return null;
  r.u32(); // version
  r.str(); // animFile
  return r.str(); // textureFile
}

async function walkUiFiles(dir, relPrefix, out) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    const rel = `${relPrefix}/${ent.name}`;
    if (ent.isDirectory()) {
      await walkUiFiles(full, rel, out);
    } else if (/\.(png|jpg|jpeg|webp)$/i.test(ent.name)) {
      const ext = path.extname(ent.name).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      const buf = await fs.readFile(full);
      out[`./assets/${rel}`] = `data:${mime};base64,${buf.toString('base64')}`;
    }
  }
}

async function main() {
  console.log('[standalone] 1) 使用 esbuild 编译完整 Three.js + TypeScript 应用为单文件 IIFE...');
  const esbuildBin = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
  const tmpJs = path.join(ROOT, 'dist', '_standalone_bundle.js');
  const tmpCss = path.join(ROOT, 'dist', '_standalone_bundle.css');
  await fs.mkdir(path.join(ROOT, 'dist'), { recursive: true });

  execFileSync(
    esbuildBin,
    [
      'src/main.ts',
      '--bundle',
      '--format=iife',
      '--target=es2020',
      '--minify',
      `--outfile=${tmpJs}`,
    ],
    { cwd: ROOT, stdio: 'inherit' },
  );

  const jsCode = await fs.readFile(tmpJs, 'utf8');
  const cssCode = await fs.readFile(tmpCss, 'utf8');

  console.log('[standalone] 2) 内联 66 张官方 Riot 16.23.1 立绘/头像/技能/装备图...');
  const uiMap = {};
  await walkUiFiles(path.join(ASSETS_DIR, 'ui'), 'ui', uiMap);

  console.log('[standalone] 3) 内联 10 位英雄国服中文选人语音...');
  const voMap = {};
  for (const id of HERO_IDS) {
    const voPath = path.join(ASSETS_DIR, 'audio', 'vo', `${id}_choose.ogg`);
    try {
      const buf = await fs.readFile(voPath);
      voMap[id] = `data:audio/ogg;base64,${buf.toString('base64')}`;
    } catch {
      // Optional
    }
  }

  console.log('[standalone] 4) 精简并内联全部 10 位英雄官方 3D 模型 (.lmesh/.lanim/.png)...');
  const lolModels = {};
  let totalRawAnim = 0;
  let totalTrimAnim = 0;
  for (const key of HERO_KEYS) {
    const stem = `${key}_0`;
    const meshPath = path.join(ASSETS_DIR, 'lol_models', 'models', `${stem}.lmesh`);
    const animPath = path.join(ASSETS_DIR, 'lol_models', 'models', `${stem}.lanim`);
    const meshBuf = await fs.readFile(meshPath);
    const animBuf = await fs.readFile(animPath);
    const trimmedAnim = trimLanimBuffer(animBuf);
    totalRawAnim += animBuf.length;
    totalTrimAnim += trimmedAnim.length;

    const texName = readLmeshTextureName(meshBuf);
    let texDataUrl = '';
    if (texName) {
      const texBuf = await fs.readFile(
        path.join(ASSETS_DIR, 'lol_models', 'textures', String(key), `${texName}.png`),
      );
      texDataUrl = `data:image/png;base64,${texBuf.toString('base64')}`;
    }

    const meshGz = zlib.deflateSync(meshBuf, { level: 9 });
    lolModels[stem] = {
      lmeshGzB64: meshGz.toString('base64'),
      lanimB64: trimmedAnim.toString('base64'),
      texDataUrl,
    };
  }
  console.log(
    `[standalone]    骨骼动画精简成果: ${(totalRawAnim / 1048576).toFixed(1)} MB -> ${(totalTrimAnim / 1048576).toFixed(1)} MB`,
  );

  const inlinePayload = JSON.stringify({
    ui: uiMap,
    vo: voMap,
    lolModels,
  });

  const indexHtml = await fs.readFile(path.join(ROOT, 'index.html'), 'utf8');
  const bodyMatch = indexHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const bodyInner = (bodyMatch ? bodyMatch[1] : '').replace(
    /<script\s+type="module"\s+src="\/src\/main\.ts"><\/script>/i,
    '',
  );

  // Escape </script sequences safely
  const safePayload = inlinePayload.replace(/<\/script/gi, '<\\/script');
  const safeJs = jsCode.replace(/<\/script/gi, '<\\/script');

  const finalHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <title>峡谷中路单挑 · 官方素材 3D MOBA 完整试玩版</title>
  <style>${cssCode}</style>
</head>
<body>
${bodyInner}
<script>window.__INLINE_ASSETS__=${safePayload};</script>
<script>${safeJs}</script>
</body>
</html>`;

  await fs.mkdir(path.dirname(OUT_HTML), { recursive: true });
  await fs.writeFile(OUT_HTML, finalHtml, 'utf8');
  const stat = await fs.stat(OUT_HTML);
  console.log(`[standalone] 完成！生成官方原版素材 3D 单文件: ${OUT_HTML} (${(stat.size / 1048576).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('[standalone] 失败:', err);
  process.exit(1);
});
