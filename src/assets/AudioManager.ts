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

/** Per-key minimum interval (ms) preventing combat audio flooding & phase comb distortion */
const SFX_COOLDOWN_MS: Partial<Record<SfxName, number>> = {
  ui_click: 40,
  ui_cancel: 50,
  attack_melee: 65,
  attack_ranged: 65,
  gold: 70,
  skill_slash: 80,
  skill_wind: 85,
  skill_fire: 85,
  skill_laser: 90,
  skill_dash: 80,
  skill_shield: 95,
  skill_impact: 65,
  skill_ult: 120,
  turret_shot: 110,
  turret_lock: 900,
  ping_alert: 160,
  ward_place: 140,
  recall: 220,
  kill: 150,
};

const MAX_CONCURRENT_SFX_VOICES = 12;
const MAX_VO_BUFFER_CACHE = 24;

export interface AudioDiagnostics {
  ctxState: string;
  muted: boolean;
  bgmVolume: number;
  sfxVolume: number;
  bgmTrack: BgmTrackName | null;
  bgmPaused: boolean;
  hasLimiterGraph: boolean;
  cachedSfxCount: number;
  cachedVoCount: number;
  activeSfxVoices: number;
  throttledCount: number;
  voSeq: number;
  lastVoKey: string | null;
  lastSfxKey: string | null;
}

class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private muted = false;
  private pageHidden = false;
  private bgmVolume = 0.3;
  private sfxVolume = 0.65;
  private preloaded = false;
  private globalUnlockBound = false;

  private bufferCache = new Map<string, AudioBuffer | null>();
  private loadingKeys = new Set<string>();
  private voBufferCache = new Map<string, AudioBuffer | null>();
  private voLoading = new Map<string, Promise<AudioBuffer | null>>();

  private activeVoSource: AudioBufferSourceNode | null = null;
  private activeVoFallback: HTMLAudioElement | null = null;
  private voSeq = 0;

  private bgmAudio: HTMLAudioElement | null = null;
  private bgmMediaNode: MediaElementAudioSourceNode | null = null;
  private bgmTrack: BgmTrackName | null = null;

  private preloadQueue: SfxName[] = [];
  private activePreloads = 0;
  private activeSfxVoices = 0;
  private lastPlayedMs = new Map<string, number>();

  // Telemetry & mute subscribers
  private throttledCount = 0;
  private lastVoKey: string | null = null;
  private lastSfxKey: string | null = null;
  private muteListeners = new Set<(muted: boolean) => void>();

  constructor() {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.bindLifecycleListeners();
    }
  }

  private bindLifecycleListeners(): void {
    if (this.globalUnlockBound) return;
    this.globalUnlockBound = true;

    const gestureUnlock = () => {
      this.unlock();
    };
    window.addEventListener('pointerdown', gestureUnlock, { capture: true, passive: true });
    window.addEventListener('touchstart', gestureUnlock, { capture: true, passive: true });
    window.addEventListener('keydown', gestureUnlock, { capture: true, passive: true });

    document.addEventListener('visibilitychange', () => {
      this.pageHidden = document.hidden;
      this.syncMasterBusGain();
      if (this.pageHidden) {
        if (this.bgmAudio && !this.bgmAudio.paused) {
          this.bgmAudio.pause();
        }
      } else {
        this.unlock();
        if (this.bgmAudio && this.bgmTrack && !this.muted && this.bgmVolume > 0.01 && this.bgmAudio.paused) {
          void this.bgmAudio.play().catch(() => {});
        }
      }
    });
  }

  private ensureAudioGraph(): AudioContext | null {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -8;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.voGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.voGain.connect(this.masterGain);
      this.bgmGain.connect(this.masterGain);
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.syncBusGains();
    }
    return this.ctx;
  }

  private syncMasterBusGain(): void {
    const target = this.muted || this.pageHidden ? 0 : 1;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.015);
    }
  }

  private syncBusGains(): void {
    this.syncMasterBusGain();
    if (this.ctx && this.sfxGain && this.voGain && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.015);
      this.voGain.gain.setTargetAtTime(Math.min(1.0, this.sfxVolume * 1.05), now, 0.015);
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume, now, 0.02);
    }
    if (this.bgmAudio && !this.bgmMediaNode) {
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
    }
    if (this.activeVoFallback) {
      this.activeVoFallback.volume = this.muted ? 0 : Math.min(1, this.sfxVolume * 1.05);
    }
  }

  public unlock(): void {
    const ctx = this.ensureAudioGraph();
    if (ctx) {
      // Handle both standard 'suspended' and iOS Safari's non-standard 'interrupted' state!
      const st = ctx.state as string;
      if (st === 'suspended' || st === 'interrupted') {
        void ctx.resume().catch(() => {});
      }
      if (!this.preloaded) {
        this.preloaded = true;
        this.preloadQueue = [...PRELOAD_SFX_KEYS];
        this.pumpPreloadQueue();
      }
    }
    if (this.bgmAudio && this.bgmTrack && !this.muted && !this.pageHidden && this.bgmVolume > 0.01 && this.bgmAudio.paused) {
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

  public onMuteChange(cb: (muted: boolean) => void): () => void {
    this.muteListeners.add(cb);
    return () => this.muteListeners.delete(cb);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolumes(): { bgm: number; sfx: number } {
    return { bgm: this.bgmVolume, sfx: this.sfxVolume };
  }

  public setBgmVolume(vol: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    this.syncBusGains();
    if (this.bgmAudio && this.bgmTrack) {
      if (this.bgmVolume <= 0.01) {
        this.bgmAudio.pause();
      } else if (!this.muted && !this.pageHidden && this.bgmAudio.paused) {
        void this.bgmAudio.play().catch(() => {});
      }
    }
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    this.syncBusGains();
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    this.syncBusGains();
    if (m) {
      this.stopActiveVo();
      if (this.bgmAudio) this.bgmAudio.pause();
    } else if (this.bgmAudio && this.bgmTrack && !this.pageHidden && this.bgmVolume > 0.01) {
      void this.bgmAudio.play().catch(() => {});
    }
    for (const cb of this.muteListeners) {
      try {
        cb(m);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private stopActiveVo(): void {
    if (this.activeVoSource) {
      try {
        this.activeVoSource.onended = null;
        this.activeVoSource.stop();
        this.activeVoSource.disconnect();
      } catch {
        // Already stopped
      }
      this.activeVoSource = null;
    }
    if (this.activeVoFallback) {
      this.activeVoFallback.pause();
      this.activeVoFallback.currentTime = 0;
      this.activeVoFallback = null;
    }
  }

  /** Plays official Riot Lobby, Role Assignment, or Champion Select BGM routed through WebAudio bgmGain (iOS volume-safe) */
  public playBgm(track: BgmTrackName | null): void {
    if (track === this.bgmTrack) {
      if (track && this.bgmAudio && !this.muted && !this.pageHidden && this.bgmVolume > 0.01 && this.bgmAudio.paused) {
        void this.bgmAudio.play().catch(() => {});
      }
      return;
    }
    if (this.bgmMediaNode) {
      try {
        this.bgmMediaNode.disconnect();
      } catch {}
      this.bgmMediaNode = null;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.currentTime = 0;
      this.bgmAudio.src = '';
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
    audio.preload = 'auto';
    this.bgmAudio = audio;

    // Route BGM through WebAudio bgmGain so volume slider works on iOS Safari (where audio.volume is read-only!)
    const ctx = this.ctx;
    if (ctx && this.bgmGain) {
      try {
        const mediaNode = ctx.createMediaElementSource(audio);
        mediaNode.connect(this.bgmGain);
        this.bgmMediaNode = mediaNode;
        audio.volume = 1.0;
      } catch {
        this.bgmMediaNode = null;
        audio.volume = this.muted ? 0 : this.bgmVolume;
      }
    } else {
      audio.volume = this.muted ? 0 : this.bgmVolume;
    }

    if (!this.muted && !this.pageHidden && this.bgmVolume > 0.01) {
      void audio.play().catch(() => {});
    }
  }

  public stopBgm(): void {
    this.playBgm(null);
  }

  /**
   * Plays an official Riot sound effect from ./assets/audio/sfx/<key>.mp3 (universal iOS/Android/Desktop),
   * with per-key rate-limiting, polyphony cap, optional spatial attenuation (gainScale), and sfxGain routing.
   */
  public playSfx(name: SfxName, customKey?: string, gainScale = 1.0): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01 || gainScale <= 0.02) return;
    const lookupKey = customKey ?? name;

    // Per-key anti-spam cooldown throttle
    const minInterval = SFX_COOLDOWN_MS[name] ?? 55;
    const nowMs = performance.now();
    const prevMs = this.lastPlayedMs.get(lookupKey) ?? -9999;
    if (nowMs - prevMs < minInterval) {
      this.throttledCount++;
      return;
    }

    // Global polyphony cap protecting against combat distortion
    const isLowPriority = name === 'attack_melee' || name === 'attack_ranged' || name === 'skill_impact';
    if (this.activeSfxVoices >= MAX_CONCURRENT_SFX_VOICES && isLowPriority) {
      this.throttledCount++;
      return;
    }

    this.lastPlayedMs.set(lookupKey, nowMs);
    this.lastSfxKey = lookupKey;

    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;

    const clampedScale = Math.max(0.05, Math.min(1.15, gainScale));
    const cached = this.bufferCache.get(lookupKey);
    if (cached) {
      this.playSfxBuffer(ctx, cached, 0.78 * clampedScale);
      return;
    }

    if (!this.bufferCache.has(lookupKey) && !this.loadingKeys.has(lookupKey)) {
      this.loadingKeys.add(lookupKey);
      void this.tryLoadLocalBuffer(ctx, lookupKey);
    }

    this.synthSfx(ctx, name, clampedScale);
  }

  /**
   * Plays the champion's Chinese selection voice line via unlocked WebAudio voGain bus
   * with sequence-token cancellation (prevents rapid hero switching cross-talk & iOS autoplay blocks!).
   */
  public playChampionChooseVo(hero: HeroConfig): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01) return;
    this.unlock();
    const seq = ++this.voSeq;
    this.stopActiveVo();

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

    const voKey = `${hero.id}_choose`;
    this.lastVoKey = voKey;
    void this.playVoWithCandidates(voKey, candidates, seq, 0.96, true);
  }

  /** Plays the champion's official Riot signature audio cue (e.g. on Ultimate cast) with optional spatial gain */
  public playHeroSignatureSfx(heroId: string, gainScale = 1.0): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01 || gainScale <= 0.05) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const key = `hero_${heroId}`;
    const nowMs = performance.now();
    const prevMs = this.lastPlayedMs.get(key) ?? -9999;
    if (nowMs - prevMs < 400) return;
    this.lastPlayedMs.set(key, nowMs);

    const clamped = Math.max(0.1, Math.min(1.0, gainScale));
    const cached = this.bufferCache.get(key);
    if (cached) {
      this.playSfxBuffer(ctx, cached, 0.72 * clamped);
      return;
    }
    if (!this.bufferCache.has(key) && !this.loadingKeys.has(key)) {
      this.loadingKeys.add(key);
      void this.tryLoadLocalBuffer(ctx, key).then(() => {
        const loaded = this.bufferCache.get(key);
        if (loaded && !this.muted && !this.pageHidden && this.ctx) {
          this.playSfxBuffer(this.ctx, loaded, 0.72 * clamped);
        }
      });
    }
  }

  /** Plays the champion's official Chinese ban/defeat voice line on hero takedown (WebAudio iOS-safe!) */
  public playChampionBanVo(hero: HeroConfig): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01) return;
    this.unlock();
    const seq = ++this.voSeq;
    this.stopActiveVo();

    const relMp3 = `./assets/audio/vo/${hero.id}_ban.mp3`;
    const relOgg = `./assets/audio/vo/${hero.id}_ban.ogg`;
    const candidates: string[] = [];
    if (!isLocalManifestLoaded() || hasLocalAsset(relMp3)) candidates.push(relMp3);
    if (!isLocalManifestLoaded() || hasLocalAsset(relOgg)) candidates.push(relOgg);
    if (candidates.length === 0) return;

    const voKey = `${hero.id}_ban`;
    this.lastVoKey = voKey;
    void this.playVoWithCandidates(voKey, candidates, seq, 0.9, false);
  }

  private async playVoWithCandidates(
    cacheKey: string,
    candidates: string[],
    seq: number,
    gainVal: number,
    fallbackClick: boolean,
  ): Promise<void> {
    const ctx = this.ctx;
    if (ctx && this.voGain) {
      const buf = await this.loadVoBuffer(ctx, cacheKey, candidates);
      if (seq !== this.voSeq || this.muted || this.pageHidden) return;
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.value = gainVal;
        src.connect(g);
        g.connect(this.voGain);
        this.activeVoSource = src;
        src.onended = () => {
          try {
            src.disconnect();
            g.disconnect();
          } catch {}
          if (this.activeVoSource === src) this.activeVoSource = null;
        };
        src.start();
        return;
      }
    }

    // Fallback to HTMLAudioElement only if WebAudio decoding failed or AudioContext unavailable
    if (seq !== this.voSeq || this.muted || this.pageHidden) return;
    let idx = 0;
    const tryHtmlAudio = () => {
      if (seq !== this.voSeq || this.muted || this.pageHidden) return;
      if (idx >= candidates.length) {
        if (fallbackClick) this.playSfx('ui_click');
        return;
      }
      const audio = new Audio();
      audio.volume = Math.min(1, this.sfxVolume * gainVal);
      audio.src = candidates[idx++];
      this.activeVoFallback = audio;
      audio.onerror = () => tryHtmlAudio();
      void audio.play().catch(() => {});
    };
    tryHtmlAudio();
  }

  private async loadVoBuffer(
    ctx: AudioContext,
    cacheKey: string,
    candidates: string[],
  ): Promise<AudioBuffer | null> {
    if (this.voBufferCache.has(cacheKey)) {
      return this.voBufferCache.get(cacheKey) ?? null;
    }
    const existing = this.voLoading.get(cacheKey);
    if (existing) return existing;

    const promise = (async (): Promise<AudioBuffer | null> => {
      for (const url of candidates) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const ct = res.headers.get('content-type') ?? '';
          if (ct.includes('text/html')) continue;
          const ab = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(ab);
          // LRU eviction to keep decoded VO memory bounded
          if (this.voBufferCache.size >= MAX_VO_BUFFER_CACHE) {
            const oldestKey = this.voBufferCache.keys().next().value;
            if (oldestKey !== undefined) this.voBufferCache.delete(oldestKey);
          }
          this.voBufferCache.set(cacheKey, decoded);
          return decoded;
        } catch {
          // Try next candidate
        }
      }
      this.voBufferCache.set(cacheKey, null);
      return null;
    })().finally(() => {
      this.voLoading.delete(cacheKey);
    });

    this.voLoading.set(cacheKey, promise);
    return promise;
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

  private playSfxBuffer(ctx: AudioContext, buf: AudioBuffer, gainVal: number): void {
    if (!this.sfxGain) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(this.sfxGain);
    this.activeSfxVoices++;
    src.onended = () => {
      this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
      try {
        src.disconnect();
        gain.disconnect();
      } catch {}
    };
    src.start();
  }

  /** Lightweight fallback synthesizer routed strictly through sfxGain (respects sfxVolume, mute & compressor!) */
  private synthSfx(ctx: AudioContext, name: SfxName, gainScale: number): void {
    if (!this.sfxGain) return;
    const now = ctx.currentTime;
    const localGain = ctx.createGain();
    localGain.gain.value = gainScale;
    localGain.connect(this.sfxGain);

    switch (name) {
      case 'attack_melee':
      case 'skill_slash': {
        this.noiseBurst(ctx, localGain, now, 0.16, 1100, 3400, name === 'skill_slash' ? 0.24 : 0.15);
        this.tone(ctx, localGain, 'sawtooth', now, 0.13, 420, 140, 0.13);
        if (name === 'skill_slash') {
          this.tone(ctx, localGain, 'triangle', now + 0.01, 0.18, 1680, 1120, 0.09);
        }
        break;
      }
      case 'attack_ranged': {
        this.tone(ctx, localGain, 'triangle', now, 0.12, 860, 340, 0.14);
        this.noiseBurst(ctx, localGain, now, 0.08, 1800, 3800, 0.08);
        break;
      }
      case 'skill_wind': {
        this.noiseBurst(ctx, localGain, now, 0.38, 360, 2200, 0.24);
        this.tone(ctx, localGain, 'sine', now, 0.32, 220, 680, 0.12);
        this.tone(ctx, localGain, 'triangle', now + 0.05, 0.26, 520, 940, 0.07);
        break;
      }
      case 'skill_fire': {
        this.noiseBurst(ctx, localGain, now, 0.3, 160, 1200, 0.26);
        this.tone(ctx, localGain, 'sawtooth', now, 0.22, 210, 62, 0.16);
        this.tone(ctx, localGain, 'sine', now, 0.18, 130, 48, 0.15);
        break;
      }
      case 'skill_laser': {
        this.tone(ctx, localGain, 'sawtooth', now, 0.4, 1240, 260, 0.16);
        this.tone(ctx, localGain, 'sine', now, 0.4, 620, 130, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.04, 0.34, 1860, 920, 0.1);
        break;
      }
      case 'skill_dash': {
        this.noiseBurst(ctx, localGain, now, 0.18, 650, 3600, 0.18);
        this.tone(ctx, localGain, 'sine', now, 0.14, 240, 740, 0.12);
        break;
      }
      case 'skill_shield': {
        this.tone(ctx, localGain, 'sine', now, 0.24, 520, 920, 0.14);
        this.tone(ctx, localGain, 'triangle', now + 0.05, 0.2, 780, 1220, 0.11);
        break;
      }
      case 'skill_impact': {
        this.tone(ctx, localGain, 'sine', now, 0.2, 180, 44, 0.26);
        this.noiseBurst(ctx, localGain, now, 0.15, 120, 880, 0.18);
        this.tone(ctx, localGain, 'triangle', now, 0.1, 980, 360, 0.08);
        break;
      }
      case 'skill_ult': {
        this.tone(ctx, localGain, 'sawtooth', now, 0.46, 240, 640, 0.16);
        this.tone(ctx, localGain, 'sine', now + 0.05, 0.44, 120, 46, 0.26);
        this.tone(ctx, localGain, 'triangle', now + 0.08, 0.34, 880, 440, 0.11);
        this.noiseBurst(ctx, localGain, now, 0.34, 260, 2400, 0.2);
        break;
      }
      case 'turret_lock': {
        this.tone(ctx, localGain, 'square', now, 0.08, 980, 980, 0.11);
        this.tone(ctx, localGain, 'square', now + 0.1, 0.09, 1320, 1320, 0.12);
        break;
      }
      case 'turret_shot': {
        this.tone(ctx, localGain, 'sawtooth', now, 0.2, 460, 105, 0.18);
        this.noiseBurst(ctx, localGain, now, 0.12, 300, 1400, 0.12);
        break;
      }
      case 'gold': {
        this.tone(ctx, localGain, 'sine', now, 0.08, 1320, 1320, 0.12);
        this.tone(ctx, localGain, 'sine', now + 0.06, 0.13, 1760, 1760, 0.12);
        break;
      }
      case 'level_up': {
        this.tone(ctx, localGain, 'triangle', now, 0.13, 523, 523, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.09, 0.13, 659, 659, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.18, 0.26, 784, 1046, 0.17);
        break;
      }
      case 'recall': {
        this.tone(ctx, localGain, 'sine', now, 0.42, 360, 540, 0.11);
        this.tone(ctx, localGain, 'triangle', now + 0.08, 0.35, 720, 1080, 0.07);
        break;
      }
      case 'summoner_flash': {
        this.noiseBurst(ctx, localGain, now, 0.14, 1400, 5200, 0.2);
        this.tone(ctx, localGain, 'sine', now, 0.18, 920, 2150, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.02, 0.2, 1680, 1120, 0.11);
        break;
      }
      case 'summoner_ignite': {
        this.noiseBurst(ctx, localGain, now, 0.32, 420, 2800, 0.25);
        this.tone(ctx, localGain, 'sawtooth', now, 0.22, 340, 120, 0.14);
        this.tone(ctx, localGain, 'triangle', now + 0.03, 0.26, 720, 260, 0.1);
        break;
      }
      case 'summoner_heal': {
        this.tone(ctx, localGain, 'sine', now, 0.2, 523, 659, 0.14);
        this.tone(ctx, localGain, 'triangle', now + 0.06, 0.24, 659, 1046, 0.14);
        this.tone(ctx, localGain, 'sine', now + 0.12, 0.3, 1046, 1318, 0.12);
        break;
      }
      case 'summoner_smite': {
        this.noiseBurst(ctx, localGain, now, 0.22, 900, 4800, 0.26);
        this.tone(ctx, localGain, 'sawtooth', now, 0.18, 620, 88, 0.2);
        this.tone(ctx, localGain, 'sine', now, 0.24, 150, 45, 0.24);
        break;
      }
      case 'ward_place': {
        this.tone(ctx, localGain, 'sine', now, 0.13, 740, 1180, 0.14);
        this.tone(ctx, localGain, 'triangle', now + 0.06, 0.15, 1180, 1480, 0.1);
        break;
      }
      case 'ping_alert': {
        this.tone(ctx, localGain, 'sine', now, 0.1, 1046, 1318, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.08, 0.17, 1318, 1568, 0.13);
        break;
      }
      case 'kill': {
        this.tone(ctx, localGain, 'sawtooth', now, 0.16, 440, 440, 0.16);
        this.tone(ctx, localGain, 'sawtooth', now + 0.14, 0.34, 660, 880, 0.18);
        this.tone(ctx, localGain, 'sine', now + 0.14, 0.38, 110, 55, 0.2);
        break;
      }
      case 'match_found':
      case 'draft_your_turn': {
        this.tone(ctx, localGain, 'triangle', now, 0.16, 440, 440, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.14, 0.26, 660, 880, 0.17);
        break;
      }
      case 'match_accept':
      case 'play_click':
      case 'find_match_click':
      case 'play_again': {
        this.tone(ctx, localGain, 'sine', now, 0.11, 587, 880, 0.14);
        this.tone(ctx, localGain, 'triangle', now + 0.08, 0.2, 880, 1174, 0.14);
        break;
      }
      case 'role_assign':
      case 'role_primary':
      case 'lobby_banner_flare':
      case 'draft_pick_intro': {
        this.tone(ctx, localGain, 'triangle', now, 0.14, 520, 780, 0.12);
        this.tone(ctx, localGain, 'sine', now + 0.07, 0.18, 780, 1040, 0.1);
        break;
      }
      case 'draft_ally_pick':
      case 'draft_enemy_pick': {
        const base = name === 'draft_ally_pick' ? 620 : 420;
        this.tone(ctx, localGain, 'triangle', now, 0.12, base, base * 1.25, 0.11);
        break;
      }
      case 'champ_lock':
      case 'lockin_click': {
        this.tone(ctx, localGain, 'sawtooth', now, 0.16, 220, 440, 0.12);
        this.tone(ctx, localGain, 'triangle', now + 0.05, 0.2, 660, 880, 0.12);
        break;
      }
      case 'eog_nexus_boom': {
        this.noiseBurst(ctx, localGain, now, 0.55, 80, 900, 0.3);
        this.tone(ctx, localGain, 'sine', now, 0.55, 115, 34, 0.32);
        break;
      }
      case 'eog_victory_burst':
      case 'eog_edge_flare': {
        this.tone(ctx, localGain, 'triangle', now, 0.18, 523, 784, 0.16);
        this.tone(ctx, localGain, 'sine', now + 0.12, 0.36, 784, 1046, 0.18);
        break;
      }
      case 'ui_cancel': {
        this.tone(ctx, localGain, 'sine', now, 0.08, 420, 240, 0.1);
        break;
      }
      case 'ui_click':
      default: {
        this.tone(ctx, localGain, 'triangle', now, 0.06, 720, 960, 0.09);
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
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {}
    };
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
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      } catch {}
    };
    src.start(start);
  }

  /** Runtime audio diagnostics for automated QA verification */
  public getDiagnostics(): AudioDiagnostics {
    let cachedSfxCount = 0;
    for (const v of this.bufferCache.values()) {
      if (v) cachedSfxCount++;
    }
    let cachedVoCount = 0;
    for (const v of this.voBufferCache.values()) {
      if (v) cachedVoCount++;
    }
    return {
      ctxState: this.ctx?.state ?? 'none',
      muted: this.muted,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      bgmTrack: this.bgmTrack,
      bgmPaused: this.bgmAudio ? this.bgmAudio.paused : true,
      hasLimiterGraph: Boolean(this.compressor && this.masterGain && this.sfxGain && this.voGain && this.bgmGain),
      cachedSfxCount,
      cachedVoCount,
      activeSfxVoices: this.activeSfxVoices,
      throttledCount: this.throttledCount,
      voSeq: this.voSeq,
      lastVoKey: this.lastVoKey,
      lastSfxKey: this.lastSfxKey,
    };
  }
}

export const audioManager = new AudioManagerImpl();
