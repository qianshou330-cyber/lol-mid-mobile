import * as THREE from 'three';
import type { HeroId } from '../types/hero';

const COMMON_VFX_PATHS = [
  './assets/vfx/common/glow.webp',
  './assets/vfx/common/spark.webp',
  './assets/vfx/common/ring.webp',
  './assets/vfx/common/shockwave.webp',
  './assets/vfx/common/smoke.webp',
  './assets/vfx/common/hit_phys.webp',
  './assets/vfx/common/hit_magic.webp',
  './assets/vfx/common/hit_turret.webp',
  // Official Riot Spell Indicators, Reticles, Recall, Turret Caution & Jungle Pit Sigils
  './assets/vfx/indicators/range_circle.webp',
  './assets/vfx/indicators/line_body.webp',
  './assets/vfx/indicators/line_tip.webp',
  './assets/vfx/indicators/cone_overlay.webp',
  './assets/vfx/indicators/aoe_ring.webp',
  './assets/vfx/indicators/aoe_reticle.webp',
  './assets/vfx/indicators/target_lock.webp',
  './assets/vfx/indicators/turret_caution.webp',
  './assets/vfx/indicators/recall_ring.webp',
  './assets/vfx/indicators/recall_glow.webp',
  './assets/vfx/indicators/recall_beam.webp',
  './assets/vfx/indicators/fountain_rune.webp',
  './assets/vfx/indicators/buff_blue_ground.webp',
  './assets/vfx/indicators/buff_red_ground.webp',
  './assets/vfx/indicators/dragon_pit_sigil.webp',
  './assets/vfx/indicators/dragon_spawn_ring.webp',
  './assets/vfx/indicators/baron_pit_sigil.webp',
  './assets/vfx/indicators/baron_spawn_wave.webp',
  './assets/vfx/indicators/scuttle_shrine_sigil.webp',
  './assets/vfx/indicators/blastcone_indicator.webp',
];

const SCROLLING_VFX_PATHS = new Set<string>([
  './assets/vfx/yasuo/windwall_main.webp',
  './assets/vfx/yasuo/windwall_dust.webp',
  './assets/vfx/yasuo/wind_swirl.webp',
  './assets/vfx/yasuo/tornado_blend.webp',
]);

const HERO_VFX_PATHS: Partial<Record<HeroId, string[]>> = {
  yasuo: [
    './assets/vfx/yasuo/weapon_trail.webp',
    './assets/vfx/yasuo/wind_swirl.webp',
    './assets/vfx/yasuo/tornado_blend.webp',
    './assets/vfx/yasuo/windwall_main.webp',
    './assets/vfx/yasuo/windwall_dust.webp',
    './assets/vfx/yasuo/windwall_crack.webp',
    './assets/vfx/yasuo/windwall_block.webp',
    './assets/vfx/yasuo/r_blast.webp',
  ],
  lee_sin: [
    './assets/vfx/lee_sin/q_orb.webp',
    './assets/vfx/lee_sin/q_mark.webp',
    './assets/vfx/lee_sin/w_shield.webp',
    './assets/vfx/lee_sin/e_dragon.webp',
    './assets/vfx/lee_sin/r_trail.webp',
  ],
  ezreal: [
    './assets/vfx/ezreal/q_trail.webp',
    './assets/vfx/ezreal/w_ring.webp',
    './assets/vfx/ezreal/w_orb.webp',
    './assets/vfx/ezreal/r_bow.webp',
    './assets/vfx/ezreal/r_glow.webp',
  ],
  garen: [
    './assets/vfx/garen/aa_slash.webp',
    './assets/vfx/garen/q_decal.webp',
    './assets/vfx/garen/e_spin.webp',
    './assets/vfx/garen/r_decal.webp',
    './assets/vfx/garen/r_lightbar.webp',
  ],
  annie: [
    './assets/vfx/annie/q_flames.webp',
    './assets/vfx/annie/w_decal.webp',
    './assets/vfx/annie/flames.webp',
    './assets/vfx/annie/e_circle.webp',
    './assets/vfx/annie/r_nova.webp',
  ],
  lux: [
    './assets/vfx/lux/q_trail.webp',
    './assets/vfx/lux/e_ring.webp',
    './assets/vfx/lux/e_indicator.webp',
    './assets/vfx/lux/e_flare.webp',
    './assets/vfx/lux/r_beam.webp',
    './assets/vfx/lux/r_core.webp',
    './assets/vfx/lux/r_rainbow.webp',
  ],
  zed: [
    './assets/vfx/zed/shuriken.webp',
    './assets/vfx/zed/e_slash.webp',
    './assets/vfx/zed/w_shadow.webp',
    './assets/vfx/zed/r_marker.webp',
    './assets/vfx/zed/ult_swirls.webp',
  ],
  riven: [
    './assets/vfx/riven/q_slash.webp',
    './assets/vfx/riven/slash_green.webp',
    './assets/vfx/riven/q3_cracks.webp',
    './assets/vfx/riven/w_runes.webp',
    './assets/vfx/riven/r_wind.webp',
  ],
  darius: [
    './assets/vfx/darius/q_spin.webp',
    './assets/vfx/darius/q_outer.webp',
    './assets/vfx/darius/bleed_drop.webp',
    './assets/vfx/darius/blood_splat.webp',
    './assets/vfx/darius/r_swipe.webp',
  ],
  vayne: [
    './assets/vfx/vayne/silver_ring.webp',
    './assets/vfx/vayne/e_glow.webp',
    './assets/vfx/vayne/r_ground.webp',
    './assets/vfx/vayne/bats.webp',
  ],
  // === All 25 Wild Rift Champions Official Riot VFX (v1.8.0) ===
  malphite: [
    './assets/vfx/malphite/ground_crack.webp',
    './assets/vfx/malphite/shield_circle.webp',
    './assets/vfx/malphite/w_shockwave.webp',
    './assets/vfx/malphite/q_trail.webp',
  ],
  fiora: [
    './assets/vfx/fiora/r_healzone.webp',
    './assets/vfx/fiora/q_slash.webp',
    './assets/vfx/fiora/w_riposte.webp',
    './assets/vfx/fiora/vital_hit.webp',
  ],
  jax: [
    './assets/vfx/jax/e_smokering.webp',
    './assets/vfx/jax/e_dome.webp',
    './assets/vfx/jax/q_trail.webp',
    './assets/vfx/jax/e_glow.webp',
  ],
  nasus: [
    './assets/vfx/nasus/e_rune.webp',
    './assets/vfx/nasus/r_rune.webp',
    './assets/vfx/nasus/q_waves.webp',
    './assets/vfx/nasus/e_beam.webp',
  ],
  ahri: [
    './assets/vfx/ahri/orb.webp',
    './assets/vfx/ahri/blastring.webp',
    './assets/vfx/ahri/e_charm.webp',
    './assets/vfx/ahri/r_aura.webp',
  ],
  akali: [
    './assets/vfx/akali/w_smoke.webp',
    './assets/vfx/akali/p_ring.webp',
    './assets/vfx/akali/q_swipe.webp',
    './assets/vfx/akali/e_shuriken.webp',
  ],
  katarina: [
    './assets/vfx/katarina/r_ring.webp',
    './assets/vfx/katarina/dagger_slash.webp',
    './assets/vfx/katarina/q_crack.webp',
    './assets/vfx/katarina/e_ring.webp',
  ],
  fizz: [
    './assets/vfx/fizz/r_waterwave.webp',
    './assets/vfx/fizz/e_ring.webp',
    './assets/vfx/fizz/blast_ring.webp',
    './assets/vfx/fizz/e_waves.webp',
  ],
  master_yi: [
    './assets/vfx/master_yi/q_slash.webp',
    './assets/vfx/master_yi/w_heal.webp',
    './assets/vfx/master_yi/e_beam.webp',
    './assets/vfx/master_yi/r_ring.webp',
  ],
  vi: [
    './assets/vfx/vi/q_shockwave.webp',
    './assets/vfx/vi/p_shield.webp',
    './assets/vfx/vi/w_shred.webp',
    './assets/vfx/vi/r_crack.webp',
  ],
  amumu: [
    './assets/vfx/amumu/q_bandage.webp',
    './assets/vfx/amumu/w_ring.webp',
    './assets/vfx/amumu/r_ringfire.webp',
    './assets/vfx/amumu/r_twirl.webp',
  ],
  khazix: [
    './assets/vfx/khazix/q_slash.webp',
    './assets/vfx/khazix/q_iso.webp',
    './assets/vfx/khazix/e_leap.webp',
    './assets/vfx/khazix/p_ring.webp',
  ],
  xin_zhao: [
    './assets/vfx/xin_zhao/e_crack.webp',
    './assets/vfx/xin_zhao/r_ring.webp',
    './assets/vfx/xin_zhao/w_wave.webp',
    './assets/vfx/xin_zhao/q_glow.webp',
  ],
  jarvan_iv: [
    './assets/vfx/jarvan_iv/r_wall.webp',
    './assets/vfx/jarvan_iv/r_cracks.webp',
    './assets/vfx/jarvan_iv/e_flag.webp',
    './assets/vfx/jarvan_iv/w_shield.webp',
  ],
  jinx: [
    './assets/vfx/jinx/q_ring.webp',
    './assets/vfx/jinx/w_zap.webp',
    './assets/vfx/jinx/e_trap.webp',
    './assets/vfx/jinx/r_rocket.webp',
  ],
  ashe: [
    './assets/vfx/ashe/arrow.webp',
    './assets/vfx/ashe/r_ice.webp',
    './assets/vfx/ashe/r_trail.webp',
    './assets/vfx/ashe/q_star.webp',
  ],
  caitlyn: [
    './assets/vfx/caitlyn/q_shot.webp',
    './assets/vfx/caitlyn/w_ring.webp',
    './assets/vfx/caitlyn/w_trap.webp',
    './assets/vfx/caitlyn/r_lock.webp',
  ],
  miss_fortune: [
    './assets/vfx/miss_fortune/r_cone.webp',
    './assets/vfx/miss_fortune/e_ring.webp',
    './assets/vfx/miss_fortune/e_zone.webp',
    './assets/vfx/miss_fortune/w_blast.webp',
  ],
  lucian: [
    './assets/vfx/lucian/q_beam.webp',
    './assets/vfx/lucian/w_star.webp',
    './assets/vfx/lucian/q_ring.webp',
    './assets/vfx/lucian/e_dash.webp',
  ],
  blitzcrank: [
    './assets/vfx/blitzcrank/q_cone.webp',
    './assets/vfx/blitzcrank/p_shield.webp',
    './assets/vfx/blitzcrank/r_ring.webp',
    './assets/vfx/blitzcrank/r_lightning.webp',
  ],
  thresh: [
    './assets/vfx/thresh/q_hook.webp',
    './assets/vfx/thresh/w_lantern.webp',
    './assets/vfx/thresh/e_flay.webp',
    './assets/vfx/thresh/r_cracks.webp',
  ],
  leona: [
    './assets/vfx/leona/w_shield.webp',
    './assets/vfx/leona/r_inner.webp',
    './assets/vfx/leona/r_outer.webp',
    './assets/vfx/leona/solar_wave.webp',
  ],
  nami: [
    './assets/vfx/nami/q_bubble.webp',
    './assets/vfx/nami/e_splash.webp',
    './assets/vfx/nami/w_water.webp',
    './assets/vfx/nami/r_wave.webp',
  ],
  lulu: [
    './assets/vfx/lulu/r_runes.webp',
    './assets/vfx/lulu/r_ring.webp',
    './assets/vfx/lulu/e_star.webp',
    './assets/vfx/lulu/q_trail.webp',
  ],
  soraka: [
    './assets/vfx/soraka/q_star.webp',
    './assets/vfx/soraka/e_rune.webp',
    './assets/vfx/soraka/e_ring.webp',
    './assets/vfx/soraka/q_wave.webp',
  ],
};

const loader = new THREE.TextureLoader();

class VfxTextureBankImpl {
  private readonly cache = new Map<string, THREE.Texture | null>();
  private readonly inflight = new Map<string, Promise<THREE.Texture | null>>();
  private readonly loadedHeroes = new Set<HeroId>();

  private loadOne(relPath: string): Promise<THREE.Texture | null> {
    if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) {
      return Promise.resolve(null);
    }
    if (this.cache.has(relPath)) return Promise.resolve(this.cache.get(relPath) ?? null);
    const existing = this.inflight.get(relPath);
    if (existing) return existing;

    const p = new Promise<THREE.Texture | null>((resolve) => {
      loader.load(
        relPath,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          const wrap = SCROLLING_VFX_PATHS.has(relPath) ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
          tex.wrapS = wrap;
          tex.wrapT = wrap;
          tex.userData = { ...(tex.userData ?? {}), shared: true };
          this.cache.set(relPath, tex);
          this.inflight.delete(relPath);
          resolve(tex);
        },
        undefined,
        () => {
          this.cache.set(relPath, null);
          this.inflight.delete(relPath);
          resolve(null);
        },
      );
    });
    this.inflight.set(relPath, p);
    return p;
  }

  public async preloadCommon(): Promise<void> {
    await Promise.all(COMMON_VFX_PATHS.map((p) => this.loadOne(p)));
  }

  public async preloadHero(heroId: HeroId): Promise<void> {
    const paths = HERO_VFX_PATHS[heroId] ?? [];
    await Promise.all(paths.map((p) => this.loadOne(p)));
    this.loadedHeroes.add(heroId);
  }

  /** Frees GPU textures for heroes no longer in the match when hot-swapping. */
  public pruneUnusedHeroes(activeHeroIds: HeroId[]): void {
    const keep = new Set(activeHeroIds);
    for (const heroId of Array.from(this.loadedHeroes)) {
      if (keep.has(heroId)) continue;
      for (const p of HERO_VFX_PATHS[heroId] ?? []) {
        const tex = this.cache.get(p);
        if (tex) tex.dispose();
        this.cache.delete(p);
      }
      this.loadedHeroes.delete(heroId);
    }
  }

  private radialAlphaMap: THREE.CanvasTexture | null = null;
  private edgeFeatherAlphaMap: THREE.CanvasTexture | null = null;

  /**
   * Shared circular soft-edge alphaMap (1.0 center -> smooth 0.0 rim) so Riot square VFX decals,
   * noise clouds, and sprites never render hard rectangular quad borders.
   */
  public getRadialAlphaMap(): THREE.CanvasTexture | null {
    if (this.radialAlphaMap) return this.radialAlphaMap;
    if (typeof document === 'undefined') return null;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const c = size * 0.5;
    const grad = ctx.createRadialGradient(c, c, size * 0.14, c, c, c * 0.98);
    grad.addColorStop(0.0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.82, 'rgba(255,255,255,0.38)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.userData = { shared: true };
    this.radialAlphaMap = tex;
    return tex;
  }

  /**
   * Shared 4-edge feathered alphaMap for ribbons, laser beams, and Yasuo Wind Wall curtains.
   */
  public getEdgeFeatherAlphaMap(): THREE.CanvasTexture | null {
    if (this.edgeFeatherAlphaMap) return this.edgeFeatherAlphaMap;
    if (typeof document === 'undefined') return null;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(size, size);
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    for (let y = 0; y < size; y++) {
      const v = y / (size - 1);
      const fy = smoothstep(0.0, 0.24, v) * smoothstep(1.0, 0.76, v);
      for (let x = 0; x < size; x++) {
        const u = x / (size - 1);
        const fx = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);
        const val = Math.round(fx * fy * 255);
        const idx = (y * size + x) * 4;
        img.data[idx] = val;
        img.data[idx + 1] = val;
        img.data[idx + 2] = val;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.userData = { shared: true };
    this.edgeFeatherAlphaMap = tex;
    return tex;
  }

  /** Synchronously returns a preloaded shared texture (or null while falling back gracefully). */
  public get(relPath: string): THREE.Texture | null {
    const cached = this.cache.get(relPath);
    if (cached !== undefined) return cached;
    // Trigger lazy background load if requested before explicit preload
    void this.loadOne(relPath);
    return null;
  }
}

export const vfxTextureBank = new VfxTextureBankImpl();
