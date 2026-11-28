import { CDRAGON_ZH_VO_BASE } from '../config/constants';
import type { HeroConfig } from '../types/hero';
import { hasLocalAsset, isLocalManifestLoaded } from './AssetManager';

export type SfxName =
  | 'attack_melee'
  | 'attack_ranged'
  | 'attack_crit'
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
  | 'turret_destroy'
  | 'gold'
  | 'level_up'
  | 'recall'
  | 'summoner_flash'
  | 'summoner_ignite'
  | 'summoner_heal'
  | 'summoner_smite'
  | 'ward_place'
  | 'ping_alert'
  | 'ping_attack'
  | 'ping_retreat'
  | 'ping_omw'
  | 'ping_assist'
  | 'dragon_roar'
  | 'baron_roar'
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
  | 'play_again'
  | 'shop_buy'
  | 'shop_sell'
  | 'turret_plate_break'
  | 'recall_complete'
  | 'stasis_zhonya'
  | 'quicksilver_cleanse'
  | 'protobelt_dash'
  | 'mastery_emote';

export type BgmTrackName =
  | 'home_lobby'
  | 'role_assign'
  | 'champ_select'
  | 'champ_select_pick'
  | 'champ_select_final'
  | 'ingame_sr'
  | 'ingame_aram';

export type AnnouncerKey =
  | 'welcome_sr'
  | 'minions_30s'
  | 'minions_spawned'
  | 'first_blood'
  | 'ally_slain'
  | 'enemy_slain'
  | 'shutdown'
  | 'ace'
  | 'double_kill'
  | 'triple_kill'
  | 'quadra_kill'
  | 'penta_kill'
  | 'killing_spree'
  | 'rampage'
  | 'unstoppable'
  | 'godlike'
  | 'legendary'
  | 'turret_destroyed'
  | 'inhibitor_destroyed'
  | 'inhibitor_respawning'
  | 'dragon_slain'
  | 'herald_slain'
  | 'baron_slain'
  | 'victory'
  | 'defeat';

export type HeroCombatVoKind = 'move' | 'attack' | 'ult' | 'death';
export type MonsterSfxEvent =
  | 'attack'
  | 'aggro'
  | 'death'
  | 'spawn'
  | 'charge'
  | 'hit'
  | 'spell'
  | 'dash'
  | 'spit';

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
  'ping_attack',
  'ping_retreat',
  'ping_omw',
  'ping_assist',
  'ward_place',
  'summoner_smite',
  'attack_melee',
  'attack_ranged',
  'attack_crit',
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
  'turret_destroy',
  'turret_plate_break',
  'dragon_roar',
  'baron_roar',
  'gold',
  'shop_buy',
  'shop_sell',
  'level_up',
  'recall',
  'recall_complete',
  'stasis_zhonya',
  'quicksilver_cleanse',
  'protobelt_dash',
  'mastery_emote',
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
  attack_crit: 70,
  gold: 70,
  shop_buy: 80,
  shop_sell: 80,
  turret_plate_break: 250,
  recall_complete: 300,
  stasis_zhonya: 400,
  quicksilver_cleanse: 300,
  protobelt_dash: 300,
  mastery_emote: 500,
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
  turret_destroy: 300,
  ping_alert: 160,
  ping_attack: 160,
  ping_retreat: 160,
  ping_omw: 160,
  ping_assist: 160,
  dragon_roar: 400,
  baron_roar: 400,
  ward_place: 140,
  recall: 220,
  kill: 150,
};

const COMBAT_VO_COOLDOWN_MS: Record<HeroCombatVoKind, number> = {
  move: 15000,
  attack: 13000,
  ult: 5000,
  death: 2000,
};

const MAX_CONCURRENT_SFX_VOICES = 14;
const MAX_VO_BUFFER_CACHE = 40;
const MAX_SKILL_BUFFER_CACHE = 48;
const MAX_ANNOUNCER_QUEUE = 6;

export interface AudioDiagnostics {
  ctxState: string;
  muted: boolean;
  bgmVolume: number;
  sfxVolume: number;
  bgmTrack: BgmTrackName | null;
  bgmPaused: boolean;
  bgmDuckMultiplier: number;
  hasLimiterGraph: boolean;
  cachedSfxCount: number;
  cachedVoCount: number;
  cachedSkillSfxCount: number;
  cachedAnnouncerCount: number;
  activeSfxVoices: number;
  throttledCount: number;
  voSeq: number;
  lastVoKey: string | null;
  lastSfxKey: string | null;
  lastStereoPan: number;
  announcerActive: boolean;
  announcerQueueLen: number;
  lastAnnouncerKey: AnnouncerKey | null;
  lastHeroSkillKey: string | null;
  lastHeroCombatVoKey: string | null;
  cachedMonsterSfxCount: number;
  lastMonsterSfxKey: string | null;
  monsterSfxPlayedCount: number;
  monsterSfxFallbackCount: number;
}

class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voGain: GainNode | null = null;
  private announcerGain: GainNode | null = null;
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

  // v2.1.0: Per-champion Q/W/E/R skill SFX + Official zh_CN Announcer caches & FIFO queue
  private skillBufferCache = new Map<string, AudioBuffer | null>();
  private skillLoading = new Map<string, Promise<AudioBuffer | null>>();
  // v2.7.0: Per-species Riot Wwise Jungle Monster SFX cache (10 species, 40 tracks)
  private monsterBufferCache = new Map<string, AudioBuffer | null>();
  private monsterLoading = new Map<string, Promise<AudioBuffer | null>>();
  private announcerBufferCache = new Map<AnnouncerKey, AudioBuffer | null>();
  private announcerLoading = new Map<AnnouncerKey, Promise<AudioBuffer | null>>();
  private announcerQueue: AnnouncerKey[] = [];
  private announcerActive = false;
  private announcerSource: AudioBufferSourceNode | null = null;
  private announcerNextTimer: number | null = null;
  private announcerSeq = 0;

  // BGM Sidechain Ducking state
  private announcerDuckActive = false;
  private combatVoDuckActive = false;
  private bgmDuckMultiplier = 1.0;

  private activeVoSource: AudioBufferSourceNode | null = null;
  private activeVoFallback: HTMLAudioElement | null = null;
  private voSeq = 0;
  private lastCombatVoGlobalMs = -99999;
  private lastCombatVoKindMs = new Map<HeroCombatVoKind, number>();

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
  private lastStereoPan = 0;
  private lastAnnouncerKey: AnnouncerKey | null = null;
  private lastHeroSkillKey: string | null = null;
  private lastHeroCombatVoKey: string | null = null;
  private lastMonsterSfxKey: string | null = null;
  private monsterSfxPlayedCount = 0;
  private monsterSfxFallbackCount = 0;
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
      this.announcerGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.voGain.connect(this.masterGain);
      this.announcerGain.connect(this.masterGain);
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

  private updateBgmDucking(immediate = false): void {
    const mult = this.announcerDuckActive ? 0.5 : this.combatVoDuckActive ? 0.68 : 1.0;
    this.bgmDuckMultiplier = mult;
    const effective = this.bgmVolume * mult;
    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      if (immediate) {
        this.bgmGain.gain.setValueAtTime(effective, now);
      } else {
        // Fast 40ms duck attack, silky ~350ms release recovery!
        const tc = mult < 1.0 ? 0.04 : 0.12;
        this.bgmGain.gain.setTargetAtTime(effective, now, tc);
      }
    }
    if (this.bgmAudio && !this.bgmMediaNode) {
      this.bgmAudio.volume = this.muted ? 0 : effective;
    }
  }

  private syncBusGains(): void {
    this.syncMasterBusGain();
    if (this.ctx && this.sfxGain && this.voGain && this.announcerGain && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.015);
      this.voGain.gain.setTargetAtTime(Math.min(1.0, this.sfxVolume * 1.05), now, 0.015);
      this.announcerGain.gain.setTargetAtTime(Math.min(1.15, this.sfxVolume * 1.12), now, 0.015);
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume * this.bgmDuckMultiplier, now, 0.02);
    }
    if (this.bgmAudio && !this.bgmMediaNode) {
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume * this.bgmDuckMultiplier;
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
      this.clearAnnouncerQueue();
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
    if (this.combatVoDuckActive) {
      this.combatVoDuckActive = false;
      this.updateBgmDucking();
    }
  }

  /** Cancels any active announcer clip, clears the FIFO announcer queue, and restores BGM gain */
  public clearAnnouncerQueue(): void {
    this.announcerSeq++;
    this.announcerQueue.length = 0;
    if (this.announcerNextTimer !== null) {
      window.clearTimeout(this.announcerNextTimer);
      this.announcerNextTimer = null;
    }
    if (this.announcerSource) {
      try {
        this.announcerSource.onended = null;
        this.announcerSource.stop();
        this.announcerSource.disconnect();
      } catch {}
      this.announcerSource = null;
    }
    this.announcerActive = false;
    if (this.announcerDuckActive) {
      this.announcerDuckActive = false;
      this.updateBgmDucking();
    }
  }

  /** Plays official Riot Lobby, Draft, or In-Game BGM routed through WebAudio bgmGain with smooth fade-in */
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

    // Route BGM through WebAudio bgmGain so volume slider & sidechain ducking work on iOS Safari too!
    const ctx = this.ctx;
    if (ctx && this.bgmGain) {
      try {
        const mediaNode = ctx.createMediaElementSource(audio);
        mediaNode.connect(this.bgmGain);
        this.bgmMediaNode = mediaNode;
        audio.volume = 1.0;
        const now = ctx.currentTime;
        this.bgmGain.gain.cancelScheduledValues(now);
        this.bgmGain.gain.setValueAtTime(0.001, now);
        this.bgmGain.gain.setTargetAtTime(this.bgmVolume * this.bgmDuckMultiplier, now, 0.22);
      } catch {
        this.bgmMediaNode = null;
        audio.volume = this.muted ? 0 : this.bgmVolume * this.bgmDuckMultiplier;
      }
    } else {
      audio.volume = this.muted ? 0 : this.bgmVolume * this.bgmDuckMultiplier;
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
   * with per-key rate-limiting, polyphony cap, distance attenuation (gainScale), and StereoPannerNode L/R pan.
   */
  public playSfx(name: SfxName, customKey?: string, gainScale = 1.0, pan = 0): void {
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

    const clampedPan = Math.max(-0.85, Math.min(0.85, Number.isFinite(pan) ? pan : 0));
    this.lastPlayedMs.set(lookupKey, nowMs);
    this.lastSfxKey = lookupKey;
    this.lastStereoPan = Number(clampedPan.toFixed(3));

    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;

    const clampedScale = Math.max(0.05, Math.min(1.15, gainScale));
    const cached = this.bufferCache.get(lookupKey);
    if (cached) {
      this.playSfxBuffer(ctx, cached, 0.78 * clampedScale, clampedPan);
      return;
    }

    if (!this.bufferCache.has(lookupKey) && !this.loadingKeys.has(lookupKey)) {
      this.loadingKeys.add(lookupKey);
      void this.tryLoadLocalBuffer(ctx, lookupKey);
    }

    this.synthSfx(ctx, name, clampedScale, clampedPan);
  }

  /**
   * Preloads the active player's genuine Riot Wwise Q/W/E/R skill SFX + zh_CN combat VO + key announcer lines
   * at match start so cast #1 has 0ms decode latency!
   */
  public preloadHeroAudio(heroId: string): void {
    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    for (const slot of ['q', 'w', 'e', 'r'] as const) {
      void this.loadSkillBuffer(ctx, `${heroId}_${slot}`);
    }
    for (const kind of ['move', 'attack', 'ult', 'death'] as const) {
      const url = `./assets/audio/vo_ingame/${heroId}_${kind}.mp3`;
      if (!isLocalManifestLoaded() || hasLocalAsset(url)) {
        void this.loadVoBuffer(ctx, `combat_${heroId}_${kind}`, [url]);
      }
    }
    const priorityAnnouncers: AnnouncerKey[] = [
      'welcome_sr',
      'minions_spawned',
      'first_blood',
      'enemy_slain',
      'ally_slain',
      'double_kill',
      'turret_destroyed',
    ];
    for (const ak of priorityAnnouncers) {
      void this.loadAnnouncerBuffer(ctx, ak);
    }
  }

  /**
   * Plays a genuine per-champion Q/W/E/R Riot Wwise skill SFX (all 35 champions!), with StereoPannerNode L/R pan.
   * Falls back seamlessly to the generic archetype SFX only while the champion clip is decoding on first cast.
   */
  public playHeroSkillSfx(
    heroId: string,
    slot: 'Q' | 'W' | 'E' | 'R',
    fallbackSfx: SfxName,
    gainScale = 1.0,
    pan = 0,
  ): boolean {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01 || gainScale <= 0.02) return false;
    const key = `${heroId}_${slot.toLowerCase()}`;
    const throttleKey = `hskill_${key}`;
    const nowMs = performance.now();
    const prevMs = this.lastPlayedMs.get(throttleKey) ?? -9999;
    if (nowMs - prevMs < 90) {
      this.throttledCount++;
      return false;
    }

    const clampedScale = Math.max(0.05, Math.min(1.15, gainScale));
    const clampedPan = Math.max(-0.85, Math.min(0.85, Number.isFinite(pan) ? pan : 0));
    this.lastPlayedMs.set(throttleKey, nowMs);
    this.lastStereoPan = Number(clampedPan.toFixed(3));

    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return false;

    const cached = this.skillBufferCache.get(key);
    if (cached) {
      this.lastHeroSkillKey = key;
      this.lastSfxKey = `skill:${key}`;
      this.playSfxBuffer(ctx, cached, (slot === 'R' ? 0.88 : 0.82) * clampedScale, clampedPan);
      return true;
    }

    if (!this.skillBufferCache.has(key)) {
      void this.loadSkillBuffer(ctx, key);
    }
    this.playSfx(fallbackSfx, undefined, clampedScale, clampedPan);
    return false;
  }

  /** Preloads core genuine Riot Wwise jungle monster SFX tracks at match start for instant playback */
  public preloadMonsterAudio(): void {
    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    const keys = [
      'blue_attack', 'blue_aggro', 'blue_death', 'blue_spawn',
      'red_attack', 'red_aggro', 'red_death', 'red_spawn',
      'gromp_attack', 'gromp_aggro', 'gromp_death', 'gromp_spit',
      'wolf_attack', 'wolf_aggro', 'wolf_death',
      'raptor_attack', 'raptor_aggro', 'raptor_death',
      'krug_attack', 'krug_aggro', 'krug_death',
      'crab_attack', 'crab_aggro', 'crab_death', 'crab_dash',
      'dragon_attack', 'dragon_aggro', 'dragon_death', 'dragon_spawn', 'dragon_spell',
      'herald_attack', 'herald_aggro', 'herald_death', 'herald_spawn', 'herald_charge', 'herald_hit',
      'baron_attack', 'baron_aggro', 'baron_death', 'baron_spawn',
    ];
    for (const k of keys) {
      void this.loadMonsterBuffer(ctx, k);
    }
  }

  private async loadMonsterBuffer(ctx: AudioContext, key: string): Promise<AudioBuffer | null> {
    if (this.monsterBufferCache.has(key)) {
      return this.monsterBufferCache.get(key) ?? null;
    }
    const existing = this.monsterLoading.get(key);
    if (existing) return existing;

    const url = `./assets/audio/monsters/${key}.mp3`;
    const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
    if (!isDev && isLocalManifestLoaded() && !hasLocalAsset(url)) {
      this.monsterBufferCache.set(key, null);
      return null;
    }

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          this.monsterBufferCache.set(key, null);
          return null;
        }
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) {
          this.monsterBufferCache.set(key, null);
          return null;
        }
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        this.monsterBufferCache.set(key, decoded);
        return decoded;
      } catch {
        this.monsterBufferCache.set(key, null);
        return null;
      }
    })().finally(() => {
      this.monsterLoading.delete(key);
    });

    this.monsterLoading.set(key, promise);
    return promise;
  }

  /**
   * Plays genuine per-species Riot Wwise jungle monster SFX (`./assets/audio/monsters/<kind>_<event>.mp3`)
   * with spatial stereo pan, distance attenuation, and anti-spam throttling (ZERO oscillator placeholders!).
   */
  public playMonsterSfx(
    campKind: string,
    event: MonsterSfxEvent,
    gainScale = 1.0,
    pan = 0,
  ): boolean {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01 || gainScale <= 0.02) return false;
    const key = `${campKind}_${event}`;
    const throttleKey = `monster:${key}`;
    const minInterval = event === 'attack' || event === 'spit' ? 220 : event === 'aggro' ? 1200 : 350;
    const nowMs = performance.now();
    const prevMs = this.lastPlayedMs.get(throttleKey) ?? -9999;
    if (nowMs - prevMs < minInterval) {
      this.throttledCount++;
      return false;
    }

    const clampedScale = Math.max(0.05, Math.min(1.15, gainScale));
    const clampedPan = Math.max(-0.85, Math.min(0.85, Number.isFinite(pan) ? pan : 0));
    this.lastPlayedMs.set(throttleKey, nowMs);
    this.lastStereoPan = Number(clampedPan.toFixed(3));

    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return false;

    const gainBoost = event === 'spawn' || event === 'death' || event === 'hit' || event === 'charge' ? 0.94 : 0.84;
    const cached = this.monsterBufferCache.get(key);
    if (cached) {
      this.lastMonsterSfxKey = key;
      this.lastSfxKey = `monster:${key}`;
      this.monsterSfxPlayedCount++;
      this.playSfxBuffer(ctx, cached, gainBoost * clampedScale, clampedPan);
      return true;
    }

    // Async decode & play immediately on cold miss (no oscillator placeholder!)
    void this.loadMonsterBuffer(ctx, key).then((buf) => {
      if (buf && !this.muted && !this.pageHidden && this.ctx && this.sfxGain) {
        this.lastMonsterSfxKey = key;
        this.lastSfxKey = `monster:${key}`;
        this.monsterSfxPlayedCount++;
        this.playSfxBuffer(this.ctx, buf, gainBoost * clampedScale, clampedPan);
      } else if (!buf) {
        // Fallback only to species attack if e.g. minor camp lacks dedicated spawn track
        const altKey = `${campKind}_attack`;
        const altBuf = this.monsterBufferCache.get(altKey);
        if (altBuf && !this.muted && !this.pageHidden && this.ctx && this.sfxGain) {
          this.lastMonsterSfxKey = altKey;
          this.monsterSfxPlayedCount++;
          this.playSfxBuffer(this.ctx, altBuf, 0.72 * clampedScale, clampedPan);
        } else {
          this.monsterSfxFallbackCount++;
        }
      }
    });
    return true;
  }

  /**
   * Plays an official Mandarin zh_CN in-game combat voice line (move / attack / ult / death) for any of the 35 champions.
   * Respects tasteful anti-spam cooldowns, never interrupts active Announcer VO, and ducks BGM to 0.68x while speaking.
   */
  public playHeroCombatVo(heroId: string, kind: HeroCombatVoKind, bypassCooldown = false): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01) return;
    if (!bypassCooldown && (this.announcerActive || this.announcerQueue.length > 0)) return;

    const nowMs = performance.now();
    if (!bypassCooldown) {
      const kindCd = COMBAT_VO_COOLDOWN_MS[kind];
      const prevKind = this.lastCombatVoKindMs.get(kind) ?? -99999;
      if (nowMs - prevKind < kindCd) return;
      const globalCd = kind === 'death' ? 1500 : 3500;
      if (nowMs - this.lastCombatVoGlobalMs < globalCd) return;
    }

    const url = `./assets/audio/vo_ingame/${heroId}_${kind}.mp3`;
    if (isLocalManifestLoaded() && !hasLocalAsset(url)) return;

    this.lastCombatVoGlobalMs = nowMs;
    this.lastCombatVoKindMs.set(kind, nowMs);

    this.unlock();
    const seq = ++this.voSeq;
    this.stopActiveVo();

    const cacheKey = `combat_${heroId}_${kind}`;
    this.lastHeroCombatVoKey = `${heroId}_${kind}`;
    this.lastVoKey = this.lastHeroCombatVoKey;
    const gainVal = kind === 'ult' || kind === 'death' ? 0.94 : 0.82;
    void this.playVoWithCandidates(cacheKey, [url], seq, gainVal, false, true);
  }

  /**
   * Queues an official Riot Mandarin zh_CN system announcer voice line into the ordered FIFO announcerQueue
   * with automatic BGM Sidechain Ducking (BGM smoothly drops to 0.50x while announcer speaks).
   */
  public playAnnouncer(key: AnnouncerKey): void {
    if (this.muted || this.pageHidden || this.sfxVolume <= 0.01) return;
    this.unlock();

    // Prevent exact back-to-back duplicate spam in the queue
    const tail = this.announcerQueue[this.announcerQueue.length - 1];
    if (tail === key && this.announcerQueue.length > 0) return;

    if (this.announcerQueue.length >= MAX_ANNOUNCER_QUEUE) {
      // Drop the oldest low-priority kill line to keep milestones (Penta / Baron / Victory) responsive
      const dropIdx = this.announcerQueue.findIndex((k) => k === 'enemy_slain' || k === 'ally_slain');
      if (dropIdx >= 0) this.announcerQueue.splice(dropIdx, 1);
      else this.announcerQueue.shift();
    }
    this.announcerQueue.push(key);

    if (!this.announcerActive) {
      void this.pumpAnnouncerQueue();
    }
  }

  private async pumpAnnouncerQueue(): Promise<void> {
    if (this.announcerActive) return;
    const nextKey = this.announcerQueue.shift();
    if (!nextKey) {
      if (this.announcerDuckActive) {
        this.announcerDuckActive = false;
        this.updateBgmDucking();
      }
      return;
    }

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.announcerGain || this.muted || this.pageHidden) {
      this.announcerQueue.length = 0;
      return;
    }

    const seq = ++this.announcerSeq;
    this.announcerActive = true;
    this.lastAnnouncerKey = nextKey;

    const buf = await this.loadAnnouncerBuffer(ctx, nextKey);
    if (seq !== this.announcerSeq || this.muted || this.pageHidden) {
      this.announcerActive = false;
      if (this.announcerDuckActive) {
        this.announcerDuckActive = false;
        this.updateBgmDucking();
      }
      return;
    }

    if (!buf) {
      this.announcerActive = false;
      void this.pumpAnnouncerQueue();
      return;
    }

    // Duck BGM cleanly while the official announcer speaks!
    this.announcerDuckActive = true;
    this.updateBgmDucking();

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 1.02;
    src.connect(g);
    g.connect(this.announcerGain);
    this.announcerSource = src;

    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
      } catch {}
      if (this.announcerSource === src) this.announcerSource = null;
      if (seq !== this.announcerSeq) return;
      this.announcerActive = false;
      if (this.announcerQueue.length > 0) {
        // Crisp 120ms broadcast cadence gap between queued announcements (e.g. First Blood -> Double Kill!)
        this.announcerNextTimer = window.setTimeout(() => {
          this.announcerNextTimer = null;
          if (seq === this.announcerSeq) {
            void this.pumpAnnouncerQueue();
          }
        }, 120);
      } else {
        this.announcerDuckActive = false;
        this.updateBgmDucking();
      }
    };
    src.start();
  }

  private async loadAnnouncerBuffer(ctx: AudioContext, key: AnnouncerKey): Promise<AudioBuffer | null> {
    if (this.announcerBufferCache.has(key)) {
      return this.announcerBufferCache.get(key) ?? null;
    }
    const existing = this.announcerLoading.get(key);
    if (existing) return existing;

    const promise = (async (): Promise<AudioBuffer | null> => {
      const rel = `./assets/audio/announcer/${key}.mp3`;
      const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
      if (!isDev && isLocalManifestLoaded() && !hasLocalAsset(rel)) {
        this.announcerBufferCache.set(key, null);
        return null;
      }
      try {
        const res = await fetch(rel);
        if (!res.ok) {
          this.announcerBufferCache.set(key, null);
          return null;
        }
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) {
          this.announcerBufferCache.set(key, null);
          return null;
        }
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        this.announcerBufferCache.set(key, decoded);
        return decoded;
      } catch {
        this.announcerBufferCache.set(key, null);
        return null;
      }
    })().finally(() => {
      this.announcerLoading.delete(key);
    });

    this.announcerLoading.set(key, promise);
    return promise;
  }

  private async loadSkillBuffer(ctx: AudioContext, key: string): Promise<AudioBuffer | null> {
    if (this.skillBufferCache.has(key)) {
      return this.skillBufferCache.get(key) ?? null;
    }
    const existing = this.skillLoading.get(key);
    if (existing) return existing;

    const promise = (async (): Promise<AudioBuffer | null> => {
      const rel = `./assets/audio/skills/${key}.mp3`;
      const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
      if (!isDev && isLocalManifestLoaded() && !hasLocalAsset(rel)) {
        this.skillBufferCache.set(key, null);
        return null;
      }
      try {
        const res = await fetch(rel);
        if (!res.ok) {
          this.skillBufferCache.set(key, null);
          return null;
        }
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) {
          this.skillBufferCache.set(key, null);
          return null;
        }
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        if (this.skillBufferCache.size >= MAX_SKILL_BUFFER_CACHE) {
          const oldest = this.skillBufferCache.keys().next().value;
          if (oldest !== undefined) this.skillBufferCache.delete(oldest);
        }
        this.skillBufferCache.set(key, decoded);
        return decoded;
      } catch {
        this.skillBufferCache.set(key, null);
        return null;
      }
    })().finally(() => {
      this.skillLoading.delete(key);
    });

    this.skillLoading.set(key, promise);
    return promise;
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
    void this.playVoWithCandidates(voKey, candidates, seq, 0.96, true, false);
  }

  /** Plays the champion's official Riot signature audio cue (e.g. on Ultimate cast) with optional spatial gain & pan */
  public playHeroSignatureSfx(heroId: string, gainScale = 1.0, pan = 0): void {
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
    const clampedPan = Math.max(-0.85, Math.min(0.85, Number.isFinite(pan) ? pan : 0));
    const cached = this.bufferCache.get(key);
    if (cached) {
      this.playSfxBuffer(ctx, cached, 0.72 * clamped, clampedPan);
      return;
    }
    if (!this.bufferCache.has(key) && !this.loadingKeys.has(key)) {
      this.loadingKeys.add(key);
      void this.tryLoadLocalBuffer(ctx, key).then(() => {
        const loaded = this.bufferCache.get(key);
        if (loaded && !this.muted && !this.pageHidden && this.ctx) {
          this.playSfxBuffer(this.ctx, loaded, 0.72 * clamped, clampedPan);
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
    void this.playVoWithCandidates(voKey, candidates, seq, 0.9, false, false);
  }

  private async playVoWithCandidates(
    cacheKey: string,
    candidates: string[],
    seq: number,
    gainVal: number,
    fallbackClick: boolean,
    duckBgm = false,
  ): Promise<void> {
    const ctx = this.ctx;
    if (ctx && this.voGain) {
      const buf = await this.loadVoBuffer(ctx, cacheKey, candidates);
      if (seq !== this.voSeq || this.muted || this.pageHidden) return;
      if (buf) {
        if (duckBgm) {
          this.combatVoDuckActive = true;
          this.updateBgmDucking();
        }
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
          if (this.activeVoSource === src) {
            this.activeVoSource = null;
            if (this.combatVoDuckActive) {
              this.combatVoDuckActive = false;
              this.updateBgmDucking();
            }
          }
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

  private playSfxBuffer(ctx: AudioContext, buf: AudioBuffer, gainVal: number, pan = 0): void {
    if (!this.sfxGain) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);

    let panner: StereoPannerNode | null = null;
    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      gain.connect(this.sfxGain);
    }

    this.activeSfxVoices++;
    src.onended = () => {
      this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
      try {
        src.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {}
    };
    src.start();
  }

  /** Lightweight fallback synthesizer routed strictly through sfxGain (respects sfxVolume, mute, pan & compressor!) */
  private synthSfx(ctx: AudioContext, name: SfxName, gainScale: number, pan = 0): void {
    if (!this.sfxGain) return;
    const now = ctx.currentTime;
    const localGain = ctx.createGain();
    localGain.gain.value = gainScale;
    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      localGain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      localGain.connect(this.sfxGain);
    }

    switch (name) {
      case 'attack_melee':
      case 'attack_crit':
      case 'skill_slash': {
        this.noiseBurst(ctx, localGain, now, 0.16, 1100, 3400, name === 'attack_melee' ? 0.15 : 0.24);
        this.tone(ctx, localGain, 'sawtooth', now, 0.13, name === 'attack_crit' ? 640 : 420, 140, 0.14);
        if (name === 'skill_slash' || name === 'attack_crit') {
          this.tone(ctx, localGain, 'triangle', now + 0.01, 0.18, 1680, 1120, 0.1);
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
      case 'turret_destroy':
      case 'dragon_roar':
      case 'baron_roar': {
        this.noiseBurst(ctx, localGain, now, 0.48, 90, 950, 0.28);
        this.tone(ctx, localGain, 'sawtooth', now, 0.42, 140, 44, 0.22);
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
      case 'ping_alert':
      case 'ping_attack':
      case 'ping_retreat':
      case 'ping_omw':
      case 'ping_assist': {
        const f0 = name === 'ping_retreat' ? 780 : name === 'ping_attack' ? 1180 : name === 'ping_omw' ? 920 : 1046;
        const f1 = name === 'ping_retreat' ? 520 : f0 * 1.25;
        this.tone(ctx, localGain, 'sine', now, 0.1, f0, f1, 0.15);
        this.tone(ctx, localGain, 'triangle', now + 0.08, 0.17, f1, f1 * 1.15, 0.13);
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
    let cachedSkillSfxCount = 0;
    for (const v of this.skillBufferCache.values()) {
      if (v) cachedSkillSfxCount++;
    }
    let cachedAnnouncerCount = 0;
    for (const v of this.announcerBufferCache.values()) {
      if (v) cachedAnnouncerCount++;
    }
    let cachedMonsterSfxCount = 0;
    for (const v of this.monsterBufferCache.values()) {
      if (v) cachedMonsterSfxCount++;
    }
    return {
      ctxState: this.ctx?.state ?? 'none',
      muted: this.muted,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      bgmTrack: this.bgmTrack,
      bgmPaused: this.bgmAudio ? this.bgmAudio.paused : true,
      bgmDuckMultiplier: this.bgmDuckMultiplier,
      hasLimiterGraph: Boolean(
        this.compressor && this.masterGain && this.sfxGain && this.voGain && this.announcerGain && this.bgmGain,
      ),
      cachedSfxCount,
      cachedVoCount,
      cachedSkillSfxCount,
      cachedAnnouncerCount,
      activeSfxVoices: this.activeSfxVoices,
      throttledCount: this.throttledCount,
      voSeq: this.voSeq,
      lastVoKey: this.lastVoKey,
      lastSfxKey: this.lastSfxKey,
      lastStereoPan: this.lastStereoPan,
      announcerActive: this.announcerActive,
      announcerQueueLen: this.announcerQueue.length,
      lastAnnouncerKey: this.lastAnnouncerKey,
      lastHeroSkillKey: this.lastHeroSkillKey,
      lastHeroCombatVoKey: this.lastHeroCombatVoKey,
      cachedMonsterSfxCount,
      lastMonsterSfxKey: this.lastMonsterSfxKey,
      monsterSfxPlayedCount: this.monsterSfxPlayedCount,
      monsterSfxFallbackCount: this.monsterSfxFallbackCount,
    };
  }
}

export const audioManager = new AudioManagerImpl();
