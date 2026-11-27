import { CDRAGON_ZH_VO_BASE } from '../config/constants';
import type { HeroConfig } from '../types/hero';
import { hasLocalAsset, isLocalManifestLoaded } from './AssetManager';

export type SfxName =
  | 'attack_melee'
  | 'attack_ranged'
  | 'skill_slash'
  | 'skill_wind'
  | 'skill_fire'
  | 'skill_laser'
  | 'skill_dash'
  | 'skill_shield'
  | 'skill_impact'
  | 'skill_ult'
  | 'turret_lock'
  | 'turret_shot'
  | 'gold'
  | 'level_up'
  | 'recall'
  | 'summoner_flash'
  | 'summoner_ignite'
  | 'summoner_heal'
  | 'summoner_smite'
  | 'ward_place'
  | 'ping_alert'
  | 'kill'
  | 'match_found'
  | 'match_accept'
  | 'role_assign'
  | 'champ_lock'
  | 'ui_click'
  | 'ui_cancel'
  | 'play_click'
  | 'find_match_click'
  | 'lobby_banner_flare'
  | 'role_primary'
  | 'draft_pick_intro'
  | 'draft_your_turn'
  | 'draft_ally_pick'
  | 'draft_enemy_pick'
  | 'lockin_click'
  | 'eog_nexus_boom'
  | 'eog_victory_burst'
  | 'eog_edge_flare'
  | 'play_again';

export type BgmTrackName =
  | 'home_lobby'
  | 'role_assign'
  | 'champ_select'
  | 'champ_select_pick'
  | 'champ_select_final';

const PRELOAD_SFX_KEYS: SfxName[] = [
  'ui_click',
  'ui_cancel',
  'play_click',
  'find_match_click',
  'lobby_banner_flare',
  'role_primary',
  'match_found',
  'match_accept',
  'role_assign',
  'draft_pick_intro',
  'draft_your_turn',
  'draft_ally_pick',
  'draft_enemy_pick',
  'lockin_click',
  'champ_lock',
  'eog_nexus_boom',
  'eog_victory_burst',
  'eog_edge_flare',
  'play_again',
  'ping_alert',
  'ward_place',
  'summoner_smite',
  'attack_melee',
  'attack_ranged',
  'skill_slash',
  'skill_wind',
  'skill_fire',
  'skill_laser',
  'skill_dash',
  'skill_shield',
  'skill_impact',
  'skill_ult',
  'turret_lock',
  'turret_shot',
  'gold',
  'level_up',
  'recall',
  'summoner_flash',
  'summoner_ignite',
  'summoner_heal',
  'kill',
];

class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmVolume = 0.3;
  private sfxVolume = 0.65;
  private preloaded = false;
  private bufferCache = new Map<string, AudioBuffer | null>();
  private loadingKeys = new Set<string>();
  private activeVo: HTMLAudioElement | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmTrack: BgmTrackName | null = null;

  private preloadQueue: SfxName[] = [];
  private activePreloads = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.preloaded) {
      this.preloaded = true;
      this.preloadQueue = [...PRELOAD_SFX_KEYS];
      this.pumpPreloadQueue();
    }
    if (this.bgmAudio && this.bgmTrack && !this.muted && this.bgmAudio.paused) {
      void this.bgmAudio.play().catch(() => {});
    }
  }

  private pumpPreloadQueue(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.activePreloads < 3 && this.preloadQueue.length > 0) {
      const key = this.preloadQueue.shift()!;
      if (this.bufferCache.has(key) || this.loadingKeys.has(key)) continue;
      this.loadingKeys.add(key);
      this.activePreloads++;
      void this.tryLoadLocalBuffer(ctx, key).finally(() => {
        this.activePreloads--;
        this.pumpPreloadQueue();
      });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolumes(): { bgm: number; sfx: number } {
    return { bgm: this.bgmVolume, sfx: this.sfxVolume };
  }

  public setBgmVolume(vol: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.bgmVolume;
    }
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.activeVo) {
      this.activeVo.volume = Math.min(1, this.sfxVolume * 1.05);
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m && this.activeVo) {
      this.activeVo.pause();
    }
    if (this.bgmAudio) {
      if (m) this.bgmAudio.pause();
      else if (this.bgmTrack) void this.bgmAudio.play().catch(() => {});
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Plays official Riot Lobby, Role Assignment, or Champion Select BGM using universal iOS-compatible .mp3 */
  public playBgm(track: BgmTrackName | null): void {
    if (track === this.bgmTrack) {
      if (track && this.bgmAudio && !this.muted && this.bgmAudio.paused) {
        void this.bgmAudio.play().catch(() => {});
      }
      return;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.currentTime = 0;
      this.bgmAudio = null;
    }
    this.bgmTrack = track;
    if (!track) return;
    const relMp3 = `./assets/audio/bgm/${track}.mp3`;
    const relOgg = `./assets/audio/bgm/${track}.ogg`;
    const rel =
      !isLocalManifestLoaded() || hasLocalAsset(relMp3)
        ? relMp3
        : hasLocalAsset(relOgg)
          ? relOgg
          : null;
    if (!rel) return;
    const audio = new Audio(rel);
    audio.loop = true;
    audio.volume = this.bgmVolume;
    this.bgmAudio = audio;
    if (!this.muted && this.bgmVolume > 0.01) {
      void audio.play().catch(() => {});
    }
  }

  public stopBgm(): void {
    this.playBgm(null);
  }

  /**
   * Plays an official Riot sound effect from ./assets/audio/sfx/<key>.mp3 (universal iOS/Android/Desktop),
   * falling back to lightweight WebAudio synth only if offline or buffer is still decoding.
   */
  public playSfx(name: SfxName, customKey?: string): void {
    if (this.muted || this.sfxVolume <= 0.01) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const lookupKey = customKey ?? name;
    const cached = this.bufferCache.get(lookupKey);
    if (cached) {
      this.playAudioBuffer(ctx, cached, 0.72 * this.sfxVolume);
      return;
    }

    if (!this.bufferCache.has(lookupKey) && !this.loadingKeys.has(lookupKey)) {
      this.loadingKeys.add(lookupKey);
      void this.tryLoadLocalBuffer(ctx, lookupKey);
    }

    this.synthSfx(ctx, name);
  }

  /**
   * Plays the champion's Chinese selection voice line:
   * Local ./assets/audio/vo/<id>_choose.mp3 (iOS-safe) -> .ogg -> CommunityDragon zh_CN choose-VO -> click chime.
   */
  public playChampionChooseVo(hero: HeroConfig): void {
    if (this.muted || this.sfxVolume <= 0.01) return;
    this.unlock();

    if (this.activeVo) {
      this.activeVo.pause();
      this.activeVo = null;
    }

    const inlineVo = (
      window as unknown as { __INLINE_ASSETS__?: { vo?: Record<string, string> } }
    ).__INLINE_ASSETS__?.vo?.[hero.id];
    const manifestLoaded = isLocalManifestLoaded();
    const candidates: string[] = [];
    if (inlineVo) {
      candidates.push(inlineVo);
    } else {
      const mp3 = `./assets/audio/vo/${hero.id}_choose.mp3`;
      const ogg = `./assets/audio/vo/${hero.id}_choose.ogg`;
      if (!manifestLoaded || hasLocalAsset(mp3)) candidates.push(mp3);
      if (!manifestLoaded || hasLocalAsset(ogg)) candidates.push(ogg);
      candidates.push(`${CDRAGON_ZH_VO_BASE}/${hero.championKey}.ogg`);
    }

    let idx = 0;
    const tryPlay = () => {
      if (idx >= candidates.length || this.muted) {
        this.playSfx('ui_click');
        return;
      }
      const audio = new Audio();
      audio.volume = Math.min(1, this.sfxVolume * 1.0);
      audio.src = candidates[idx++];
      this.activeVo = audio;
      audio.onerror = () => tryPlay();
      void audio.play().catch(() => {
        // Ignore autoplay block silently or try next
      });
    };
    tryPlay();
  }

  /** Plays the champion's official Riot signature audio cue (e.g. on Ultimate cast) */
  public playHeroSignatureSfx(heroId: string): void {
    if (this.muted || this.sfxVolume <= 0.01) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const key = `hero_${heroId}`;
    const cached = this.bufferCache.get(key);
    if (cached) {
      this.playAudioBuffer(ctx, cached, 0.65 * this.sfxVolume);
      return;
    }
    if (!this.bufferCache.has(key) && !this.loadingKeys.has(key)) {
      this.loadingKeys.add(key);
      void this.tryLoadLocalBuffer(ctx, key).then(() => {
        const loaded = this.bufferCache.get(key);
        if (loaded && !this.muted) this.playAudioBuffer(ctx, loaded, 0.65 * this.sfxVolume);
      });
    }
  }

  /** Plays the champion's official Chinese ban/defeat voice line on hero takedown */
  public playChampionBanVo(hero: HeroConfig): void {
    if (this.muted || this.sfxVolume <= 0.01) return;
    this.unlock();
    const relMp3 = `./assets/audio/vo/${hero.id}_ban.mp3`;
    const relOgg = `./assets/audio/vo/${hero.id}_ban.ogg`;
    const rel =
      !isLocalManifestLoaded() || hasLocalAsset(relMp3)
        ? relMp3
        : hasLocalAsset(relOgg)
          ? relOgg
          : null;
    if (!rel) return;
    if (this.activeVo) {
      this.activeVo.pause();
      this.activeVo = null;
    }
    const audio = new Audio(rel);
    audio.volume = Math.min(1, this.sfxVolume * 0.95);
    this.activeVo = audio;
    void audio.play().catch(() => {});
  }

  private async tryLoadLocalBuffer(ctx: AudioContext, key: string): Promise<void> {
    if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) {
      this.bufferCache.set(key, null);
      this.loadingKeys.delete(key);
      return;
    }
    const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
    const manifestLoaded = !isDev && isLocalManifestLoaded();
    for (const ext of ['mp3', 'ogg', 'wav']) {
      const rel = `./assets/audio/sfx/${key}.${ext}`;
      if (manifestLoaded && !hasLocalAsset(rel)) continue;
      try {
        const res = await fetch(rel);
        if (!res.ok) continue;
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) continue;
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        this.bufferCache.set(key, decoded);
        this.loadingKeys.delete(key);
        return;
      } catch {
        // Continue trying next extension
      }
    }
    this.bufferCache.set(key, null);
    this.loadingKeys.delete(key);
  }

  private playAudioBuffer(ctx: AudioContext, buf: AudioBuffer, gainVal: number): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  private synthSfx(ctx: AudioContext, name: SfxName): void {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.connect(ctx.destination);

    switch (name) {
      case 'attack_melee':
      case 'skill_slash': {
        this.noiseBurst(ctx, master, now, 0.16, 1100, 3400, name === 'skill_slash' ? 0.26 : 0.16);
        this.tone(ctx, master, 'sawtooth', now, 0.13, 420, 140, 0.14);
        if (name === 'skill_slash') {
          // Metallic blade ring harmonic
          this.tone(ctx, master, 'triangle', now + 0.01, 0.18, 1680, 1120, 0.09);
        }
        break;
      }
      case 'attack_ranged': {
        this.tone(ctx, master, 'triangle', now, 0.12, 860, 340, 0.14);
        this.noiseBurst(ctx, master, now, 0.08, 1800, 3800, 0.08);
        break;
      }
      case 'skill_wind': {
        this.noiseBurst(ctx, master, now, 0.42, 360, 2200, 0.26);
        this.tone(ctx, master, 'sine', now, 0.36, 220, 680, 0.12);
        this.tone(ctx, master, 'triangle', now + 0.05, 0.28, 520, 940, 0.07);
        break;
      }
      case 'skill_fire': {
        this.noiseBurst(ctx, master, now, 0.32, 160, 1200, 0.28);
        this.tone(ctx, master, 'sawtooth', now, 0.24, 210, 62, 0.18);
        this.tone(ctx, master, 'sine', now, 0.18, 130, 48, 0.16);
        break;
      }
      case 'skill_laser': {
        this.tone(ctx, master, 'sawtooth', now, 0.44, 1240, 260, 0.18);
        this.tone(ctx, master, 'sine', now, 0.44, 620, 130, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.04, 0.38, 1860, 920, 0.1);
        break;
      }
      case 'skill_dash': {
        this.noiseBurst(ctx, master, now, 0.2, 650, 3600, 0.2);
        this.tone(ctx, master, 'sine', now, 0.15, 240, 740, 0.12);
        break;
      }
      case 'skill_shield': {
        this.tone(ctx, master, 'sine', now, 0.26, 520, 920, 0.14);
        this.tone(ctx, master, 'triangle', now + 0.05, 0.22, 780, 1220, 0.11);
        break;
      }
      case 'skill_impact': {
        this.tone(ctx, master, 'sine', now, 0.22, 180, 44, 0.28);
        this.noiseBurst(ctx, master, now, 0.16, 120, 880, 0.2);
        this.tone(ctx, master, 'triangle', now, 0.11, 980, 360, 0.08);
        break;
      }
      case 'skill_ult': {
        this.tone(ctx, master, 'sawtooth', now, 0.5, 240, 640, 0.18);
        this.tone(ctx, master, 'sine', now + 0.05, 0.48, 120, 46, 0.28);
        this.tone(ctx, master, 'triangle', now + 0.08, 0.36, 880, 440, 0.11);
        this.noiseBurst(ctx, master, now, 0.36, 260, 2400, 0.22);
        break;
      }
      case 'turret_lock': {
        this.tone(ctx, master, 'square', now, 0.08, 980, 980, 0.11);
        this.tone(ctx, master, 'square', now + 0.1, 0.09, 1320, 1320, 0.12);
        break;
      }
      case 'turret_shot': {
        this.tone(ctx, master, 'sawtooth', now, 0.22, 460, 105, 0.19);
        this.noiseBurst(ctx, master, now, 0.12, 300, 1400, 0.12);
        break;
      }
      case 'gold': {
        this.tone(ctx, master, 'sine', now, 0.09, 1320, 1320, 0.12);
        this.tone(ctx, master, 'sine', now + 0.07, 0.14, 1760, 1760, 0.12);
        break;
      }
      case 'level_up': {
        this.tone(ctx, master, 'triangle', now, 0.14, 523, 523, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.1, 0.14, 659, 659, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.2, 0.28, 784, 1046, 0.18);
        break;
      }
      case 'recall': {
        this.tone(ctx, master, 'sine', now, 0.45, 360, 540, 0.11);
        this.tone(ctx, master, 'triangle', now + 0.08, 0.38, 720, 1080, 0.07);
        break;
      }
      case 'summoner_flash': {
        // Crisp iconic golden blink shimmer + air snap
        this.noiseBurst(ctx, master, now, 0.14, 1400, 5200, 0.22);
        this.tone(ctx, master, 'sine', now, 0.18, 920, 2150, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.02, 0.22, 1680, 1120, 0.12);
        break;
      }
      case 'summoner_ignite': {
        // Searing flame ignition crackle
        this.noiseBurst(ctx, master, now, 0.34, 420, 2800, 0.28);
        this.tone(ctx, master, 'sawtooth', now, 0.24, 340, 120, 0.15);
        this.tone(ctx, master, 'triangle', now + 0.03, 0.28, 720, 260, 0.1);
        break;
      }
      case 'summoner_heal': {
        // Luminous ascending major chime + soft breeze
        this.tone(ctx, master, 'sine', now, 0.22, 523, 659, 0.15);
        this.tone(ctx, master, 'triangle', now + 0.06, 0.26, 659, 1046, 0.15);
        this.tone(ctx, master, 'sine', now + 0.12, 0.32, 1046, 1318, 0.12);
        break;
      }
      case 'summoner_smite': {
        this.noiseBurst(ctx, master, now, 0.22, 900, 4800, 0.28);
        this.tone(ctx, master, 'sawtooth', now, 0.2, 620, 88, 0.22);
        this.tone(ctx, master, 'sine', now, 0.26, 150, 45, 0.26);
        break;
      }
      case 'ward_place': {
        this.tone(ctx, master, 'sine', now, 0.14, 740, 1180, 0.14);
        this.tone(ctx, master, 'triangle', now + 0.06, 0.16, 1180, 1480, 0.1);
        break;
      }
      case 'ping_alert': {
        this.tone(ctx, master, 'sine', now, 0.11, 1046, 1318, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.09, 0.18, 1318, 1568, 0.14);
        break;
      }
      case 'kill': {
        this.tone(ctx, master, 'sawtooth', now, 0.18, 440, 440, 0.18);
        this.tone(ctx, master, 'sawtooth', now + 0.15, 0.38, 660, 880, 0.2);
        this.tone(ctx, master, 'sine', now + 0.15, 0.42, 110, 55, 0.22);
        break;
      }
      case 'match_found': {
        this.tone(ctx, master, 'triangle', now, 0.16, 440, 440, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.14, 0.28, 660, 880, 0.18);
        break;
      }
      case 'match_accept': {
        this.tone(ctx, master, 'sine', now, 0.12, 587, 880, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.09, 0.22, 880, 1174, 0.16);
        break;
      }
      case 'ui_click': {
        this.tone(ctx, master, 'triangle', now, 0.06, 720, 960, 0.09);
        break;
      }
      case 'role_assign': {
        this.tone(ctx, master, 'triangle', now, 0.14, 520, 780, 0.12);
        break;
      }
      case 'champ_lock': {
        this.tone(ctx, master, 'sawtooth', now, 0.18, 220, 440, 0.12);
        this.tone(ctx, master, 'triangle', now + 0.06, 0.22, 660, 880, 0.12);
        break;
      }
      case 'ui_cancel': {
        this.tone(ctx, master, 'sine', now, 0.08, 420, 240, 0.1);
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    start: number,
    dur: number,
    f0: number,
    f1: number,
    vol: number,
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  private noiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    dur: number,
    lowHz: number,
    highHz: number,
    vol: number,
  ): void {
    const samples = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(highHz, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, lowHz), start + dur);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(start);
  }
}

export const audioManager = new AudioManagerImpl();
