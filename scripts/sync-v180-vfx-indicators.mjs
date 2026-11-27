#!/usr/bin/env node
/**
 * Syncs 100% authentic official Riot Games VFX, Spell Indicators, Jungle Pit Sigils,
 * Minimap Objective/Respawn Icons, and per-champion VFX textures for all 25 new Wild Rift champions
 * from CommunityDragon (latest) into public/assets/, converts textures to compact WebP via Pillow,
 * and regenerates public/assets/local-manifest.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, 'public', 'assets');
const CDRAGON = 'https://raw.communitydragon.org/latest/game';

/** Official Riot spell indicators, recall circles, turret caution rings, and jungle pit/camp runes */
const INDICATOR_TARGETS = [
  // Official Riot Spell Indicator Overlays (assets/shared/spells/overlays/)
  ['vfx/indicators/range_circle.webp', `${CDRAGON}/assets/shared/spells/overlays/directionalcircle.png`, 512],
  ['vfx/indicators/line_body.webp', `${CDRAGON}/assets/shared/spells/overlays/locallinemissilebase.png`, 512],
  ['vfx/indicators/line_tip.webp', `${CDRAGON}/assets/shared/spells/overlays/locallinemissiletarget.png`, 512],
  ['vfx/indicators/cone_overlay.webp', `${CDRAGON}/assets/shared/spells/overlays/sru_plant_dandelion_cone.png`, 512],
  // Official Riot AoE / Target Lock / Turret Caution / Recall Magic Circles
  ['vfx/indicators/aoe_reticle.webp', `${CDRAGON}/assets/shared/particles/base_cas_aoering_01.png`, 512],
  ['vfx/indicators/aoe_ring.webp', `${CDRAGON}/assets/shared/particles/base_aoe_ring.png`, 512],
  ['vfx/indicators/target_lock.webp', `${CDRAGON}/data/particles/circularchampionindicator.png`, 256],
  ['vfx/indicators/turret_caution.webp', `${CDRAGON}/data/particles/towercautionring_minimal_fountain_white.png`, 512],
  ['vfx/indicators/recall_ring.webp', `${CDRAGON}/data/particles/global_summoner_recall_ring.png`, 512],
  ['vfx/indicators/recall_glow.webp', `${CDRAGON}/data/particles/global_summoner_recall_ringglow.png`, 256],
  ['vfx/indicators/recall_beam.webp', `${CDRAGON}/data/particles/global_summoner_recall_skybeam.png`, 256],
  // Official Riot Summoner's Rift Fountain, Buff Camp, Dragon Pit, Baron Pit & Scuttle Shrine Decals
  ['vfx/indicators/fountain_rune.webp', `${CDRAGON}/data/particles/global_ss_teleport_ring.png`, 512],
  ['vfx/indicators/buff_blue_ground.webp', `${CDRAGON}/data/particles/buff-blue-card-ground.png`, 256],
  ['vfx/indicators/buff_red_ground.webp', `${CDRAGON}/data/particles/buff-red-card-ground.png`, 256],
  ['vfx/indicators/dragon_pit_sigil.webp', `${CDRAGON}/assets/maps/particles/sr/srx_dragon_buff_ring.png`, 512],
  ['vfx/indicators/dragon_spawn_ring.webp', `${CDRAGON}/assets/maps/particles/sr/dragon_elder_flame_ring.png`, 512],
  ['vfx/indicators/baron_pit_sigil.webp', `${CDRAGON}/assets/maps/particles/sr/sru_atakhan_base_revive_sigil.png`, 512],
  ['vfx/indicators/baron_spawn_wave.webp', `${CDRAGON}/data/particles/darkstarmode_centerdarkstar_ring01.png`, 512],
  ['vfx/indicators/scuttle_shrine_sigil.webp', `${CDRAGON}/data/particles/sru_waterring.png`, 256],
];

/** Official Riot Minimap Objective / Crab / Respawn Hourglass Icons (PNG for crisp 2D canvas blit) */
const MINIMAP_TARGETS = [
  ['ui/minimap/scuttle.png', `${CDRAGON}/assets/ux/minimap/icons/junglelight.png`],
  ['ui/minimap/small_camp.png', `${CDRAGON}/assets/ux/minimap/icons/smallcamp.png`],
  ['ui/minimap/timer_grey.png', `${CDRAGON}/assets/ux/minimap/icons/timergrey.png`],
  ['ui/minimap/timer_yellow.png', `${CDRAGON}/assets/ux/minimap/icons/timeryellow.png`],
];

/** Official Riot Per-Champion VFX textures for ALL 25 Wild Rift Champions (4 signature VFX each = 100 textures!) */
const HERO_VFX_SPEC = {
  malphite: ['malphite', [
    ['ground_crack.webp', 'malphite_base_e_hit_groundcrack.png'],
    ['shield_circle.webp', 'malphite_base_p_shield_circle.png'],
    ['w_shockwave.webp', 'malphite_base_w_shockwave.png'],
    ['q_trail.webp', 'malphite_base_q_mis_trail.png'],
  ]],
  fiora: ['fiora', [
    ['r_healzone.webp', 'fiora_base_r_healzone_ring.png'],
    ['q_slash.webp', 'fiora_base_q_slash.png'],
    ['w_riposte.webp', 'fiora_w_indicator_cc_glow.png'],
    ['vital_hit.webp', 'fiora_base_passive_hit_decal_glow.png'],
  ]],
  jax: ['jax', [
    ['e_smokering.webp', 'jax_base_e_smokering_dissolve.png'],
    ['e_dome.webp', 'jax_base_e_dome_flames.png'],
    ['q_trail.webp', 'jax_base_q_smoketrail.png'],
    ['e_glow.webp', 'jax_base_e_glow05_01.png'],
  ]],
  nasus: ['nasus', [
    ['e_rune.webp', 'nasus_base_e_ground_rune.png'],
    ['r_rune.webp', 'nasus_base_r_ground_rune_slice.png'],
    ['q_waves.webp', 'nasus_base_q_waves.png'],
    ['e_beam.webp', 'nasus_base_e_energy_beam.png'],
  ]],
  ahri: ['ahri', [
    ['orb.webp', 'ahri_base_p_orb.png'],
    ['blastring.webp', 'ahri_base_blastring.png'],
    ['e_charm.webp', 'ahri_base_e_trail_01.png'],
    ['r_aura.webp', 'ahri_base_r_aura_glow.png'],
  ]],
  akali: ['akali', [
    ['w_smoke.webp', 'akali_base_r_smoke_dust.png'],
    ['p_ring.webp', 'akali_base_p_indicator_glow_spin.png'],
    ['q_swipe.webp', 'akali_base_p_swipe_glow.png'],
    ['e_shuriken.webp', 'akali_base_e_target_icon_shuriken_glow.png'],
  ]],
  katarina: ['katarina', [
    ['r_ring.webp', 'katarina_base_r_ring_indicator_v4.png'],
    ['dagger_slash.webp', 'katarina_base_dagger_pickup_slash.png'],
    ['q_crack.webp', 'katarina_base_q_blade_ground_crack.png'],
    ['e_ring.webp', 'katarina_base_e_mis_ring.png'],
  ]],
  fizz: ['fizz', [
    ['r_waterwave.webp', 'fizz_base_r_target_waterwave.png'],
    ['e_ring.webp', 'fizz_base_glowring_blue.png'],
    ['blast_ring.webp', 'fizz_base_blast_ring_01.png'],
    ['e_waves.webp', 'fizz_base_e_waves_color.png'],
  ]],
  master_yi: ['masteryi', [
    ['q_slash.webp', 'masteryi_base_q_slash_scroll_tar.png'],
    ['w_heal.webp', 'masteryi_base_w_heal_sparkles.png'],
    ['e_beam.webp', 'masteryi_base_e_supercharged_glowybeam.png'],
    ['r_ring.webp', 'masteryi_base_r_blastwave_ring.png'],
  ]],
  vi: ['vi', [
    ['q_shockwave.webp', 'vi_slash_shockwave_half.png'],
    ['p_shield.webp', 'vi_base_p_shield_shape.png'],
    ['w_shred.webp', 'vi_e_armorshred_ring.png'],
    ['r_crack.webp', 'vi_base_r_ground_crack.png'],
  ]],
  amumu: ['amumu', [
    ['q_bandage.webp', 'amumu_base_e_bandages.png'],
    ['w_ring.webp', 'amumu_base_p_ring.png'],
    ['r_ringfire.webp', 'amumu_base_r_ringfire.png'],
    ['r_twirl.webp', 'amumu_base_r_auratwirl.png'],
  ]],
  khazix: ['khazix', [
    ['q_slash.webp', 'khazix_base_q_slash.png'],
    ['q_iso.webp', 'khazix_base_q_singleenemy_indicator02_reticle.png'],
    ['e_leap.webp', 'khazix_base_e_shockwave_1.png'],
    ['p_ring.webp', 'khazix_base_p_outerring.png'],
  ]],
  xin_zhao: ['xinzhao', [
    ['e_crack.webp', 'xinzhao_base_e_groundcrack_glow.png'],
    ['r_ring.webp', 'xinzhaorework_base_r_blast_ring.png'],
    ['w_wave.webp', 'xinzhaorework_base_e_wave_texture.png'],
    ['q_glow.webp', 'xinzhaorework_base_q_underglow.png'],
  ]],
  jarvan_iv: ['jarvaniv', [
    ['r_wall.webp', 'jarvan_base_r_wall_tupdate.png'],
    ['r_cracks.webp', 'jarvaniv_base_r_slicegroundcracks.png'],
    ['e_flag.webp', 'jarvaniv_base_e_flag.png'],
    ['w_shield.webp', 'jarvaniv_base_w_template_shockwave_blue.png'],
  ]],
  jinx: ['jinx', [
    ['q_ring.webp', 'jinx_base_q_ringglow.png'],
    ['w_zap.webp', 'jinx_base_w_beam_glow_rgb.png'],
    ['e_trap.webp', 'jinx_base_e_tar_firering.png'],
    ['r_rocket.webp', 'jinx_base_r_tar_firering.png'],
  ]],
  ashe: ['ashe', [
    ['arrow.webp', 'ashe_base_aa_arrowtext.png'],
    ['r_ice.webp', 'ashe_r_ice.png'],
    ['r_trail.webp', 'ashe_r_ice_trail.png'],
    ['q_star.webp', 'ashe_base_q_ready_brightsparks_star.png'],
  ]],
  caitlyn: ['caitlyn', [
    ['q_shot.webp', 'caitlyn_base_q_flamehead.png'],
    ['w_ring.webp', 'caitlyn_base_w_indicator_ring.png'],
    ['w_trap.webp', 'caitlyn_base_w_trap_gadget.png'],
    ['r_lock.webp', 'caitlyn_base_r_decal_01.png'],
  ]],
  miss_fortune: ['missfortune', [
    ['r_cone.webp', 'missfortune_base_aa_glow_cone.png'],
    ['e_ring.webp', 'missfortune_base_e_hit_shockwavering.png'],
    ['e_zone.webp', 'missfortune_base_e_teamring_red.png'],
    ['w_blast.webp', 'missfortune_base_w_blastring01.png'],
  ]],
  lucian: ['lucian', [
    ['q_beam.webp', 'lucian_base_q_mis_beam_bloom.png'],
    ['w_star.webp', 'lucian_base_w_buff_decal.png'],
    ['q_ring.webp', 'lucian_base_q_ringglow.png'],
    ['e_dash.webp', 'lucian_base_e_cas_trail_sacgeo.png'],
  ]],
  blitzcrank: ['blitzcrank', [
    ['q_cone.webp', 'blitzcrank_base_q_conetexture.png'],
    ['p_shield.webp', 'blitzcrank_base_p_cas_shield_outer.png'],
    ['r_ring.webp', 'blitzcrank_base_r_indicatorring_01.png'],
    ['r_lightning.webp', 'blitzcrank_base_r_chainelec_01.png'],
  ]],
  thresh: ['thresh', [
    ['q_hook.webp', 'thresh_base_q_beam_core_color.png'],
    ['w_lantern.webp', 'thresh_base_lantern_ring_01.png'],
    ['e_flay.webp', 'thresh_base_e_wave_01.png'],
    ['r_cracks.webp', 'thresh_base_e_cracks_01.png'],
  ]],
  leona: ['leona', [
    ['w_shield.webp', 'leona_base_w_decalbase.png'],
    ['r_inner.webp', 'leona_base_r_indicator_inside.png'],
    ['r_outer.webp', 'leona_base_r_indicator_outside.png'],
    ['solar_wave.webp', 'leona_base_z_shockwavesolar.png'],
  ]],
  nami: ['nami', [
    ['q_bubble.webp', 'nami_base_q_teamring.png'],
    ['e_splash.webp', 'nami_base_e_splash_ring.png'],
    ['w_water.webp', 'nami_base_glowwater.png'],
    ['r_wave.webp', 'nami_base_r_bubble01.png'],
  ]],
  lulu: ['lulu', [
    ['r_runes.webp', 'lulu_base_r_flowerring_runes.png'],
    ['r_ring.webp', 'lulu_base_r_indicatorring_01.png'],
    ['e_star.webp', 'lulu_base_e_star_1.png'],
    ['q_trail.webp', 'lulu_base_q_trail.png'],
  ]],
  soraka: ['soraka', [
    ['q_star.webp', 'soraka_base_q_star.png'],
    ['e_rune.webp', 'soraka_base_e_decal_star_01.png'],
    ['e_ring.webp', 'soraka_base_e_ringlight.png'],
    ['q_wave.webp', 'soraka_base_q_tar_shockwave.png'],
  ]],
};

const jobs = [];
for (const [rel, url, maxDim] of INDICATOR_TARGETS) {
  jobs.push({ rel, url, maxDim, kind: 'webp' });
}
for (const [rel, url] of MINIMAP_TARGETS) {
  jobs.push({ rel, url, maxDim: 128, kind: 'png' });
}
for (const [heroId, [cdName, files]] of Object.entries(HERO_VFX_SPEC)) {
  for (const [outName, srcName] of files) {
    jobs.push({
      rel: `vfx/${heroId}/${outName}`,
      url: `${CDRAGON}/assets/characters/${cdName}/skins/base/particles/${srcName}`,
      maxDim: 256,
      kind: 'webp',
    });
  }
}

console.log(`[sync-v180-vfx] Syncing ${jobs.length} official Riot assets via Python Pillow worker...`);

const pyScript = `
import sys, os, json, urllib.request, concurrent.futures, io
from PIL import Image

assets_dir = sys.argv[1]
jobs = json.loads(sys.stdin.read())
HEADERS = {"User-Agent": "Mozilla/5.0"}

def run_job(j):
    out_path = os.path.join(assets_dir, j["rel"])
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    if os.path.exists(out_path) and os.path.getsize(out_path) > 200:
        return ("skip", j["rel"], os.path.getsize(out_path))
    req = urllib.request.Request(j["url"], headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    img = Image.open(io.BytesIO(raw)).convert("RGBA")
    max_dim = j["maxDim"]
    if max(img.size) > max_dim:
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    if j["kind"] == "webp":
        img.save(out_path, "WEBP", quality=86, method=4)
    else:
        img.save(out_path, "PNG", optimize=True)
    return ("ok", j["rel"], os.path.getsize(out_path))

ok = skip = fail = total_bytes = 0
fails = []
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
    for res in ex.map(lambda j: (j, run_job(j)) if True else None, jobs):
        pass
`;

// Better python driver that catches individual failures cleanly
const pyDriver = `
import sys, os, json, urllib.request, concurrent.futures, io
from PIL import Image

assets_dir = sys.argv[1]
jobs = json.loads(sys.stdin.read())
HEADERS = {"User-Agent": "Mozilla/5.0"}

def run_job(j):
    out_path = os.path.join(assets_dir, j["rel"])
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    try:
        req = urllib.request.Request(j["url"], headers=HEADERS)
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
        max_dim = j["maxDim"]
        if max(img.size) > max_dim:
            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        if j["kind"] == "webp":
            img.save(out_path, "WEBP", quality=86, method=4)
        else:
            img.save(out_path, "PNG", optimize=True)
        return ("ok", j["rel"], os.path.getsize(out_path), img.size)
    except Exception as e:
        return ("fail", j["rel"], str(e), None)

ok = fail = total_bytes = 0
with concurrent.futures.ThreadPoolExecutor(max_workers=14) as ex:
    for status, rel, info, sz in ex.map(run_job, jobs):
        if status == "ok":
            ok += 1
            total_bytes += info
        else:
            fail += 1
            print(f"FAIL {rel}: {info}", file=sys.stderr)

print(f"DONE ok={ok} fail={fail} total_kb={total_bytes/1024:.1f}")
if fail > 0:
    sys.exit(1)
`;

const out = execFileSync('python3', ['-c', pyDriver, ASSETS_DIR], {
  input: JSON.stringify(jobs),
  encoding: 'utf8',
  stdio: ['pipe', 'pipe', 'inherit'],
});
console.log(out.trim());

// Regenerate public/assets/local-manifest.json
function walk(dir, base = '') {
  const list = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'local-manifest.json') continue;
    const full = path.join(dir, ent.name);
    const rel = base ? `${base}/${ent.name}` : ent.name;
    if (ent.isDirectory()) list.push(...walk(full, rel));
    else list.push(`./assets/${rel}`);
  }
  return list.sort();
}

const manifestPath = path.join(ASSETS_DIR, 'local-manifest.json');
const existingManifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : {};
const allFiles = walk(ASSETS_DIR);
existingManifest.version = '1.8.0';
existingManifest.updatedAt = new Date().toISOString();
existingManifest.totalFiles = allFiles.length;
existingManifest.files = allFiles;
fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2) + '\n');
console.log(`[sync-v180-vfx] Updated local-manifest.json (${allFiles.length} total files).`);
